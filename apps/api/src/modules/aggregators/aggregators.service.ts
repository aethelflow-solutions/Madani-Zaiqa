import { randomUUID } from 'node:crypto';
import {
  AggregatorProviderSchema,
  AggregatorWebhookPayloadSchema,
  type AggregatorProvider,
  type AggregatorWebhookPayload,
  type KdsStaffRole,
  type PrepStation,
  calculateGstBreakdown,
} from '@kitchenroof/shared-contracts';
import type { AppEnv } from '../../config/env.js';
import type { DbClient } from '../../db/client.js';
import { generateNumericOtp, hmacSha256Hex, safeEqualHex } from '../../lib/crypto.js';
import { AppError, validationError } from '../../lib/errors.js';
import type { MetricsRegistry } from '../../lib/metrics.js';
import type { CatalogService } from '../catalog/catalog.service.js';
import type { OpsService } from '../kds/ops.service.js';
import type { OrdersService } from '../orders/orders.service.js';
import { type RealtimeHub } from '../realtime/realtime.hub.js';

const CHANNEL_PREFIX: Record<AggregatorProvider, string> = {
  ZOMATO: 'ZOM',
  SWIGGY: 'SWG',
  UBER_EATS: 'UBE',
  DOORDASH: 'DDH',
  ONDC: 'OND',
  URBANPIPER: 'URP',
};

export class AggregatorsService {
  constructor(
    private readonly db: DbClient,
    private readonly env: AppEnv,
    private readonly catalogService: CatalogService,
    private readonly ordersService: OrdersService,
    private readonly opsService: OpsService,
    private readonly realtimeHub: RealtimeHub,
    private readonly metrics: MetricsRegistry,
  ) {}

  public async processWebhook(params: {
    providerParam: string;
    rawBody: Buffer;
    signatureHeader: string | undefined;
    eventIdHeader: string | undefined;
    timestampHeader?: string | undefined;
    correlationId: string;
  }): Promise<{ received: true; idempotentReplay: boolean; orderId?: string }> {
    const providerKey = params.providerParam.trim().toUpperCase();
    const providerParsed = AggregatorProviderSchema.safeParse(providerKey);
    if (!providerParsed.success) {
      throw new AppError('NOT_FOUND', `Unsupported aggregator provider "${params.providerParam}".`, 404);
    }
    const provider = providerParsed.data;

    const envRecord = this.env as unknown as Record<string, string | undefined>;
    const secret =
      envRecord[`AGGREGATOR_WEBHOOK_SECRET_${provider}`] || this.env.AGGREGATOR_WEBHOOK_SECRET;
    if (!secret || !params.signatureHeader) {
      throw new AppError(
        'INVALID_WEBHOOK_SIGNATURE',
        'Missing aggregator webhook signature or secret configuration.',
        401,
      );
    }

    if (params.timestampHeader) {
      const tsSec = Number(params.timestampHeader);
      const tsMs = Number.isFinite(tsSec)
        ? tsSec > 1e12
          ? tsSec
          : tsSec * 1000
        : Date.parse(params.timestampHeader);
      if (!Number.isFinite(tsMs) || Math.abs(Date.now() - tsMs) > 5 * 60 * 1000) {
        throw new AppError('STALE_WEBHOOK_TIMESTAMP', 'Aggregator webhook timestamp expired.', 401);
      }
      const signedWithTs = hmacSha256Hex(`${params.timestampHeader}.${params.rawBody.toString('utf8')}`, secret);
      const rawFallback = hmacSha256Hex(params.rawBody, secret);
      if (!safeEqualHex(signedWithTs, params.signatureHeader.trim()) && !safeEqualHex(rawFallback, params.signatureHeader.trim())) {
        throw new AppError('INVALID_WEBHOOK_SIGNATURE', 'Invalid aggregator HMAC signature.', 401);
      }
    } else {
      const expected = hmacSha256Hex(params.rawBody, secret);
      if (!safeEqualHex(expected, params.signatureHeader.trim())) {
        throw new AppError('INVALID_WEBHOOK_SIGNATURE', 'Invalid aggregator HMAC signature.', 401);
      }
    }

    let rawJson: unknown;
    try {
      rawJson = JSON.parse(params.rawBody.toString('utf8'));
    } catch {
      throw new AppError('BAD_REQUEST', 'Malformed aggregator webhook JSON.', 400);
    }

    const parsed = AggregatorWebhookPayloadSchema.safeParse(rawJson);
    if (!parsed.success) {
      throw validationError('Invalid aggregator webhook payload.', parsed.error);
    }
    const payload: AggregatorWebhookPayload = parsed.data;

    // Anti-replay timestamp freshness check on signed body timestamp/placedAt (<= 15m for creations, <= 5m for state events)
    const bodyTsIso = payload.rawSignatureTimestamp ?? payload.placedAt;
    const bodyTsMs = Date.parse(bodyTsIso);
    const maxSkewMs = payload.eventType === 'ORDER_CREATED' ? 15 * 60 * 1000 : 5 * 60 * 1000;
    if (!Number.isFinite(bodyTsMs) || Math.abs(Date.now() - bodyTsMs) > maxSkewMs) {
      throw new AppError('STALE_WEBHOOK_TIMESTAMP', 'Webhook placedAt/signature timestamp outside replay window.', 401);
    }

    const bodyDigest = hmacSha256Hex(params.rawBody, secret).slice(0, 16);
    const eventId =
      params.eventIdHeader?.trim() || `${provider}:${payload.eventType}:${payload.externalOrderId}:${bodyDigest}`;
    const nowIso = new Date().toISOString();

    const existingEvent = this.db.queryOne<{ order_id: string | null; processing_status: string }>(
      `SELECT order_id, processing_status FROM aggregator_webhook_events WHERE provider = ? AND external_event_id = ?`,
      [provider, eventId],
    );
    if (existingEvent) {
      return {
        received: true,
        idempotentReplay: true,
        ...(existingEvent.order_id ? { orderId: existingEvent.order_id } : {}),
      };
    }

    // Also guard against forged unsigned X-Aggregator-Event-Id replays of identical signed JSON bodies
    const duplicateSignedPayload = this.db.queryOne<{ order_id: string | null }>(
      `SELECT order_id FROM aggregator_webhook_events
       WHERE provider = ? AND external_order_id = ? AND raw_payload_json = ? AND processing_status = 'PROCESSED'
       LIMIT 1`,
      [provider, payload.externalOrderId, params.rawBody.toString('utf8')],
    );
    if (duplicateSignedPayload) {
      return {
        received: true,
        idempotentReplay: true,
        ...(duplicateSignedPayload.order_id ? { orderId: duplicateSignedPayload.order_id } : {}),
      };
    }

    if (payload.eventType === 'ORDER_CREATED') {
      const result = this.handleOrderCreated(provider, eventId, payload, params.rawBody, nowIso, params.correlationId);
      await this.realtimeHub.flushOutbox();
      return result;
    }

    if (payload.eventType === 'RIDER_ASSIGNED' || payload.eventType === 'RIDER_ARRIVED') {
      const existingOrder = this.db.queryOne<{ id: string; kitchen_id: string }>(
        `SELECT id, kitchen_id FROM orders WHERE channel = ? AND external_order_id = ?`,
        [provider, payload.externalOrderId],
      );
      if (!existingOrder) {
        throw new AppError('NOT_FOUND', 'Order for aggregator rider event not found.', 404);
      }
      this.db.withTransaction((tx) => {
        this.opsService.evaluateGeofenceHotFireTx(tx, {
          orderId: existingOrder.id,
          etaMinutes:
            payload.eventType === 'RIDER_ARRIVED' ? 1 : payload.riderEtaMinutes,
          distanceMeters:
            payload.eventType === 'RIDER_ARRIVED' ? 50 : payload.riderDistanceMeters,
          correlationId: params.correlationId,
        });
        tx.execute(
          `INSERT INTO aggregator_webhook_events (
            id, provider, external_event_id, external_order_id, kitchen_id,
            signature_valid, processing_status, order_id, raw_payload_json, error_message, received_at, processed_at
          ) VALUES (?, ?, ?, ?, ?, 1, 'PROCESSED', ?, ?, NULL, ?, ?)`,
          [
            `agw_${randomUUID()}`,
            provider,
            eventId,
            payload.externalOrderId,
            existingOrder.kitchen_id,
            existingOrder.id,
            params.rawBody.toString('utf8'),
            nowIso,
            nowIso,
          ],
        );
      });
      await this.realtimeHub.flushOutbox();
      return { received: true, idempotentReplay: false, orderId: existingOrder.id };
    }

    // ORDER_CANCELLED
    const target = this.db.queryOne<{ id: string; status: string; kitchen_id: string }>(
      `SELECT id, status, kitchen_id FROM orders WHERE channel = ? AND external_order_id = ?`,
      [provider, payload.externalOrderId],
    );
    if (target) {
      this.db.withTransaction((tx) => {
        if (
          target.status === 'SCHEDULED_HELD' ||
          target.status === 'ORDER_ACCEPTED' ||
          target.status === 'COOKING_AT_STATION'
        ) {
          this.opsService.releaseRackSlotForOrderTx(tx, target.id, nowIso);
          tx.execute(
            `UPDATE orders SET status = 'CANCELLED', cancelled_at = ?, updated_at = ? WHERE id = ?`,
            [nowIso, nowIso, target.id],
          );
          tx.execute(
            `UPDATE order_brand_groups SET kds_ticket_state = 'PACKED' WHERE order_id = ?`,
            [target.id],
          );
          if (target.status !== 'SCHEDULED_HELD') {
            this.opsService.reverseOrderBomTx(tx, {
              orderId: target.id,
              kitchenId: target.kitchen_id,
              correlationId: params.correlationId,
              reason: `BOM reversal after ${provider} webhook cancellation`,
              nowIso,
            });
          }
          this.ordersService.emitOrderStatusOutbox(
            tx,
            target.id,
            target.status as Parameters<OrdersService['emitOrderStatusOutbox']>[2],
            'CANCELLED',
            params.correlationId,
            { actorRole: 'SYSTEM', note: `Cancelled via ${provider} webhook` },
          );
        }
        tx.execute(
          `INSERT INTO aggregator_webhook_events (
            id, provider, external_event_id, external_order_id, kitchen_id,
            signature_valid, processing_status, order_id, raw_payload_json, error_message, received_at, processed_at
          ) VALUES (?, ?, ?, ?, ?, 1, 'PROCESSED', ?, ?, NULL, ?, ?)`,
          [
            `agw_${randomUUID()}`,
            provider,
            eventId,
            payload.externalOrderId,
            target.kitchen_id,
            target.id,
            params.rawBody.toString('utf8'),
            nowIso,
            nowIso,
          ],
        );
      });
      await this.realtimeHub.flushOutbox();
      return { received: true, idempotentReplay: false, orderId: target.id };
    }

    this.db.execute(
      `INSERT OR IGNORE INTO aggregator_webhook_events (
        id, provider, external_event_id, external_order_id, kitchen_id,
        signature_valid, processing_status, order_id, raw_payload_json, error_message, received_at, processed_at
      ) VALUES (?, ?, ?, ?, ?, 1, 'REJECTED', NULL, ?, ?, ?, ?)`,
      [
        `agw_${randomUUID()}`,
        provider,
        eventId,
        payload.externalOrderId,
        payload.kitchenId,
        params.rawBody.toString('utf8'),
        'Target order not found for aggregator cancellation webhook',
        nowIso,
        nowIso,
      ],
    );
    return { received: true, idempotentReplay: false };
  }

  private handleOrderCreated(
    provider: AggregatorProvider,
    eventId: string,
    payload: AggregatorWebhookPayload,
    rawBody: Buffer,
    nowIso: string,
    correlationId: string,
  ): { received: true; idempotentReplay: boolean; orderId: string } {
    const existingByExternal = this.db.queryOne<{ id: string }>(
      `SELECT id FROM orders WHERE channel = ? AND external_order_id = ?`,
      [provider, payload.externalOrderId],
    );
    if (existingByExternal) {
      return { received: true, idempotentReplay: true, orderId: existingByExternal.id };
    }

    this.opsService.assertKitchenAcceptingOrders(this.db, payload.kitchenId);
    const pod = this.catalogService.getKitchenPod(payload.kitchenId);
    const allKitchenItems = this.db.queryAll<{
      id: string;
      brand_id: string;
      name: string;
      fssai_mark: 'VEG' | 'NON_VEG' | 'EGG';
      base_price_paise: number;
      is_available: number;
      auto86_reason: string | null;
      aggregator_sku_map_json: string;
    }>(
      `SELECT id, brand_id, name, fssai_mark, base_price_paise, is_available, auto86_reason, aggregator_sku_map_json
       FROM menu_items WHERE kitchen_id = ?`,
      [payload.kitchenId],
    );

    const brands = this.catalogService.listBrands(payload.kitchenId);
    const brandMap = new Map(brands.map((b) => [b.id, b]));

    const grouped = new Map<
      string,
      {
        brandId: string;
        brandSlug: string;
        brandName: string;
        brandAccentHex: string;
        prepStation: PrepStation;
        brandSubtotalPaise: number;
        items: Array<{
          menuItemId: string;
          name: string;
          fssaiMark: 'VEG' | 'NON_VEG' | 'EGG';
          quantity: number;
          selectedModifiers: Array<{ optionId: string; name: string; priceDeltaPaise: number }>;
          comboUpgrade: null;
          unitPricePaise: number;
          lineTotalPaise: number;
          specialInstructions: string | null;
        }>;
      }
    >();

    for (const reqItem of payload.items) {
      const matched = allKitchenItems.find((mi) => {
        if (mi.id === reqItem.externalSkuId) {
          return true;
        }
        const skuMap = JSON.parse(mi.aggregator_sku_map_json || '{}') as Record<string, string>;
        return skuMap[provider] === reqItem.externalSkuId;
      });

      if (!matched) {
        this.db.execute(
          `INSERT OR IGNORE INTO aggregator_webhook_events (
            id, provider, external_event_id, external_order_id, kitchen_id,
            signature_valid, processing_status, order_id, raw_payload_json, error_message, received_at, processed_at
          ) VALUES (?, ?, ?, ?, ?, 1, 'REJECTED', NULL, ?, ?, ?, ?)`,
          [
            `agw_${randomUUID()}`,
            provider,
            eventId,
            payload.externalOrderId,
            payload.kitchenId,
            rawBody.toString('utf8'),
            `Unmapped ${provider} SKU: ${reqItem.externalSkuId}`,
            nowIso,
            nowIso,
          ],
        );
        throw new AppError(
          'UNMAPPED_AGGREGATOR_SKU',
          `Unmapped ${provider} SKU "${reqItem.externalSkuId}" in kitchen ${payload.kitchenId}.`,
          422,
        );
      }

      if (matched.is_available !== 1) {
        this.db.execute(
          `INSERT OR IGNORE INTO aggregator_webhook_events (
            id, provider, external_event_id, external_order_id, kitchen_id,
            signature_valid, processing_status, order_id, raw_payload_json, error_message, received_at, processed_at
          ) VALUES (?, ?, ?, ?, ?, 1, 'REJECTED', NULL, ?, ?, ?, ?)`,
          [
            `agw_${randomUUID()}`,
            provider,
            eventId,
            payload.externalOrderId,
            payload.kitchenId,
            rawBody.toString('utf8'),
            `Item ${matched.id} is Auto-86 out of stock: ${matched.auto86_reason ?? 'Unavailable'}`,
            nowIso,
            nowIso,
          ],
        );
        throw new AppError(
          'ITEM_UNAVAILABLE',
          `${matched.name} is currently Out of Stock (${matched.auto86_reason ?? 'Auto-86'}).`,
          409,
        );
      }

      const brand = brandMap.get(matched.brand_id) ?? brands[0]!;
      const modTotal = reqItem.modifiers.reduce((s, m) => s + m.priceDeltaPaise, 0);
      const unitPaise = reqItem.unitPricePaise + modTotal;
      const lineTotal = unitPaise * reqItem.quantity;

      const entry = grouped.get(brand.id) ?? {
        brandId: brand.id,
        brandSlug: brand.slug,
        brandName: brand.name,
        brandAccentHex: brand.themeTokens.primaryHex,
        prepStation: brand.prepStation,
        brandSubtotalPaise: 0,
        items: [],
      };
      entry.brandSubtotalPaise += lineTotal;
      entry.items.push({
        menuItemId: matched.id,
        name: reqItem.name || matched.name,
        fssaiMark: matched.fssai_mark,
        quantity: reqItem.quantity,
        selectedModifiers: reqItem.modifiers.map((m, idx) => ({
          optionId: m.externalModifierId ?? `agg_mod_${idx}`,
          name: m.name,
          priceDeltaPaise: m.priceDeltaPaise,
        })),
        comboUpgrade: null,
        unitPricePaise: unitPaise,
        lineTotalPaise: lineTotal,
        specialInstructions: reqItem.specialInstructions ?? null,
      });
      grouped.set(brand.id, entry);
    }

    const brandGroups = [...grouped.values()];
    const foodSubtotal = brandGroups.reduce((s, bg) => s + bg.brandSubtotalPaise, 0);
    const gst = calculateGstBreakdown({
      foodSubtotalPaise: foodSubtotal,
      couponDiscountPaise: 0,
      distinctBrandCount: brandGroups.length,
      distanceKm: 2.5,
      applyWallet: false,
      availableRefundCreditPaise: 0,
      availableLoyaltyCoinPaise: 0,
    });

    const orderId = `ord_${randomUUID()}`;
    const prefix = CHANNEL_PREFIX[provider];
    const orderNumber = payload.externalDisplayId || `${prefix}-${generateNumericOtp(4)}`;
    const deliveryOtp = generateNumericOtp(4);
    const estimatedDeliveryAt =
      payload.promisedDeliveryAt ??
      new Date(Date.now() + 28 * 60 * 1000).toISOString();

    const addressSnapshot = {
      id: `addr_agg_${orderId}`,
      userId: 'usr_pos_guest_01',
      tag: 'OTHER',
      label: `${provider} Dispatch`,
      flatRoomFloor: payload.customerNameMasked,
      buildingHostelName: `${provider} Order #${orderNumber}`,
      streetLandmark: payload.deliveryAddressText ?? pod.address_line,
      pinCode: '560038',
      city: pod.city,
      lat: pod.lat,
      lng: pod.lng,
      contactlessInstruction: payload.contactlessInstruction ?? null,
      distanceKm: 2.5,
      isServiceable: true,
    };

    const checklist = this.opsService.buildInitialChecklist(orderId, brandGroups);

    this.db.withTransaction((tx) => {
      tx.execute(
        `INSERT INTO orders (
          id, order_number, kitchen_id, user_id, group_session_id,
          status, payment_method, payment_status, gateway_order_id, gateway_payment_id,
          delivery_timing, slot_id, slot_window_label, slot_start_at, slot_end_at,
          fire_at, cancel_cutoff_at, hold_status, kds_ticket_state,
          food_subtotal_paise, coupon_code, coupon_discount_paise, taxable_food_paise,
          cgst_food_paise, sgst_food_paise, food_gst_paise,
          packaging_fee_paise, cgst_packaging_paise, sgst_packaging_paise, packaging_gst_paise,
          delivery_fee_paise, cgst_delivery_paise, sgst_delivery_paise, delivery_gst_paise,
          wallet_refund_used_paise, wallet_loyalty_used_paise, grand_total_paise,
          address_snapshot_json, contactless_instruction, delivery_otp, delivery_otp_verified_at,
          seal_code, seal_photo_url, seal_notes, sealed_at, sealed_by_operator_id,
          rider_snapshot_json, loyalty_settled_at, estimated_delivery_at, delivered_at,
          cancelled_at, created_at, updated_at,
          channel, external_order_id, external_display_id, aggregator_commission_paise,
          rack_slot, is_geofence_hot_fired, geofence_hot_fired_at, packaging_checklist_json,
          recalled_at, recall_reason
        ) VALUES (
          ?, ?, ?, 'usr_pos_guest_01', NULL,
          'ORDER_ACCEPTED', ?, ?, NULL, NULL,
          'ASAP', NULL, NULL, NULL, NULL,
          NULL, NULL, 'NONE', 'QUEUED',
          ?, NULL, 0, ?,
          ?, ?, ?,
          ?, ?, ?, ?,
          ?, ?, ?, ?,
          0, 0, ?,
          ?, ?, ?, NULL,
          NULL, NULL, NULL, NULL, NULL,
          NULL, NULL, ?, NULL,
          NULL, ?, ?,
          ?, ?, ?, ?,
          NULL, 0, NULL, ?,
          NULL, NULL
        )`,
        [
          orderId,
          orderNumber,
          payload.kitchenId,
          payload.paymentType === 'COD' ? 'POS_CASH' : 'UPI_INTENT',
          payload.paymentType === 'PREPAID' ? 'CAPTURED' : 'PENDING',
          gst.foodSubtotalPaise,
          gst.taxableFoodPaise,
          gst.cgstFoodPaise,
          gst.sgstFoodPaise,
          gst.foodGstPaise,
          gst.packagingFeePaise,
          gst.cgstPackagingPaise,
          gst.sgstPackagingPaise,
          gst.packagingGstPaise,
          gst.deliveryFeePaise,
          gst.cgstDeliveryPaise,
          gst.sgstDeliveryPaise,
          gst.deliveryGstPaise,
          payload.grossTotalPaise > 0 ? payload.grossTotalPaise : gst.grandTotalPaise,
          JSON.stringify(addressSnapshot),
          payload.contactlessInstruction ?? null,
          deliveryOtp,
          estimatedDeliveryAt,
          nowIso,
          nowIso,
          provider,
          payload.externalOrderId,
          payload.externalDisplayId,
          payload.aggregatorCommissionPaise,
          JSON.stringify(checklist),
        ],
      );

      this.opsService.insertOrderBrandGroupsAndItemsTx(tx, orderId, brandGroups, payload.kitchenId);

      tx.execute(
        `INSERT INTO order_status_history (
          id, order_id, from_status, to_status, actor_user_id, actor_role, note, metadata_json, occurred_at
        ) VALUES (?, ?, NULL, 'ORDER_ACCEPTED', NULL, 'SYSTEM', ?, NULL, ?)`,
        [`osh_${randomUUID()}`, orderId, `Ingested ${provider} order #${orderNumber}`, nowIso],
      );

      this.opsService.onOrderEnteredKitchenTx(tx, {
        orderId,
        kitchenId: payload.kitchenId,
        correlationId,
        nowIso,
      });

      this.ordersService.emitOrderAcceptanceOutbox(tx, orderId, correlationId, 'SYSTEM');

      tx.execute(
        `INSERT INTO aggregator_webhook_events (
          id, provider, external_event_id, external_order_id, kitchen_id,
          signature_valid, processing_status, order_id, raw_payload_json, error_message, received_at, processed_at
        ) VALUES (?, ?, ?, ?, ?, 1, 'PROCESSED', ?, ?, NULL, ?, ?)`,
        [
          `agw_${randomUUID()}`,
          provider,
          eventId,
          payload.externalOrderId,
          payload.kitchenId,
          orderId,
          rawBody.toString('utf8'),
          nowIso,
          nowIso,
        ],
      );
    });

    this.metrics.incrementOrdersCreated();
    return { received: true, idempotentReplay: false, orderId };
  }
}

export type StaffRoleGuard = KdsStaffRole;
