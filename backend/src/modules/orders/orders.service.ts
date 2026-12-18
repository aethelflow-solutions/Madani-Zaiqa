import { randomUUID } from 'node:crypto';
import {
  type ConfirmRazorpayBody,
  type CreateOrderRequest,
  type CreateOrderResponse,
  type HoldStatus,
  type KdsStationTicketDTO,
  type KdsTicketState,
  type Order,
  type OrderBrandSegment,
  type OrderChannel,
  type OrderLineItem,
  type OrderMilestone,
  type OrderStatus,
  type PackagingChecklistItem,
  type PaymentMethod,
  type PaymentStatus,
  type PrepStation,
  type ReorderPreviewResponse,
  type RiderLiveSnapshot,
  type SavedAddress,
  type ScheduleSlot,
  type TamperSealProof,
  maskIndianPhone,
} from '@kitchenroof/shared-contracts';
import type { RazorpayAdapter } from '../../adapters/razorpay.js';
import type { AppEnv } from '../../config/env.js';
import type { DbClient } from '../../db/client.js';
import { canonicalJsonStringify, generateNumericOtp, sha256Hex } from '../../lib/crypto.js';
import { AppError } from '../../lib/errors.js';
import type { MetricsRegistry } from '../../lib/metrics.js';
import { clampLimit, decodeOffsetCursor, encodeOffsetCursor } from '../../lib/pagination.js';
import type { CatalogService, MenuItemRow } from '../catalog/catalog.service.js';
import type { PricingService } from '../pricing/pricing.service.js';
import { type RealtimeHub, appendOutboxEvent } from '../realtime/realtime.hub.js';

interface OrderRow {
  id: string;
  order_number: string;
  kitchen_id: string;
  user_id: string;
  group_session_id: string | null;
  status: OrderStatus;
  payment_method: PaymentMethod;
  payment_status: PaymentStatus;
  gateway_order_id: string | null;
  gateway_payment_id: string | null;
  delivery_timing: 'ASAP' | 'SCHEDULED';
  slot_id: string | null;
  slot_window_label: string | null;
  slot_start_at: string | null;
  slot_end_at: string | null;
  fire_at: string | null;
  cancel_cutoff_at: string | null;
  hold_status: HoldStatus;
  kds_ticket_state: KdsTicketState;
  food_subtotal_paise: number;
  coupon_code: string | null;
  coupon_discount_paise: number;
  taxable_food_paise: number;
  cgst_food_paise: number;
  sgst_food_paise: number;
  food_gst_paise: number;
  packaging_fee_paise: number;
  cgst_packaging_paise: number;
  sgst_packaging_paise: number;
  packaging_gst_paise: number;
  delivery_fee_paise: number;
  cgst_delivery_paise: number;
  sgst_delivery_paise: number;
  delivery_gst_paise: number;
  wallet_refund_used_paise: number;
  wallet_loyalty_used_paise: number;
  grand_total_paise: number;
  address_snapshot_json: string;
  contactless_instruction: string | null;
  delivery_otp: string;
  delivery_otp_verified_at: string | null;
  seal_code: string | null;
  seal_photo_url: string | null;
  seal_notes: string | null;
  sealed_at: string | null;
  sealed_by_operator_id: string | null;
  rider_snapshot_json: string | null;
  loyalty_settled_at: string | null;
  estimated_delivery_at: string | null;
  delivered_at: string | null;
  cancelled_at: string | null;
  created_at: string;
  updated_at: string;
  channel?: OrderChannel;
  external_order_id?: string | null;
  external_display_id?: string | null;
  rack_slot?: string | null;
  is_geofence_hot_fired?: number;
  geofence_hot_fired_at?: string | null;
  packaging_checklist_json?: string;
  recalled_at?: string | null;
  recall_reason?: string | null;
}

interface OrderBrandGroupRow {
  id: string;
  order_id: string;
  brand_id: string;
  brand_slug: string;
  brand_name: string;
  brand_accent_hex: string;
  prep_station: PrepStation;
  kds_ticket_state: KdsTicketState;
  brand_subtotal_paise: number;
  station_eta_minutes: number;
  started_at: string | null;
  ready_at: string | null;
}

interface OrderItemRow {
  id: string;
  order_id: string;
  order_brand_group_id: string;
  menu_item_id: string;
  item_name_snapshot: string;
  fssai_mark: 'VEG' | 'NON_VEG' | 'EGG';
  quantity: number;
  selected_modifiers_json: string;
  combo_offer_id: string | null;
  combo_title_snapshot: string | null;
  unit_price_paise: number;
  line_total_paise: number;
  special_instructions: string | null;
}

interface OrderHistoryRow {
  id: string;
  order_id: string;
  from_status: OrderStatus | null;
  to_status: OrderStatus;
  actor_user_id: string | null;
  actor_role: 'SYSTEM' | 'CUSTOMER' | 'KDS_OPERATOR' | 'GATEWAY_WEBHOOK';
  note: string | null;
  occurred_at: string;
}

const MILESTONE_LABELS: Record<OrderStatus, string> = {
  PENDING_PAYMENT: 'Awaiting Payment',
  PAYMENT_FAILED: 'Payment Failed',
  SCHEDULED_HELD: 'Scheduled (Hold & Fire)',
  ORDER_ACCEPTED: 'Order Accepted',
  COOKING_AT_STATION: 'Cooking at Station',
  PACKED_AND_SEALED: 'Packed & Sealed',
  RIDER_PICKED_UP: 'Rider Picked Up',
  ARRIVING: 'Arriving Soon',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
  REFUNDED: 'Refunded',
};

const SLOT_PREP_LEAD_MINUTES = 25;
const SLOT_CUTOFF_MINUTES = 45;
const CANCEL_CUTOFF_MINUTES = 15;

function formatIstTime(dateMs: number): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(dateMs));
}

function getIstDateKey(dateMs: number): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(dateMs));
}

export function appendWalletLedgerEntry(
  tx: DbClient,
  params: {
    userId: string;
    orderId: string | null;
    supportTicketId: string | null;
    bucket: 'REFUND_CREDIT' | 'LOYALTY_COIN';
    entryType: 'EARN' | 'REDEEM' | 'SUPPORT_CREDIT' | 'EXPIRED' | 'REVERSAL';
    deltaPaise: number;
    idempotencyRef: string;
    description: string;
  },
): void {
  const existing = tx.queryOne<{ id: string }>(
    `SELECT id FROM wallet_ledger WHERE idempotency_ref = ?`,
    [params.idempotencyRef],
  );
  if (existing) {
    return;
  }

  const latest = tx.queryOne<{ balance_after_bucket_paise: number }>(
    `SELECT balance_after_bucket_paise FROM wallet_ledger
     WHERE user_id = ? AND bucket = ?
     ORDER BY created_at DESC, rowid DESC LIMIT 1`,
    [params.userId, params.bucket],
  );
  const currentBalance = latest?.balance_after_bucket_paise ?? 0;
  const nextBalance = currentBalance + params.deltaPaise;
  if (nextBalance < 0) {
    throw new AppError(
      'BAD_REQUEST',
      `Insufficient ${params.bucket} wallet balance.`,
      409,
    );
  }

  tx.execute(
    `INSERT INTO wallet_ledger (
      id, user_id, order_id, support_ticket_id, bucket, entry_type,
      delta_paise, balance_after_bucket_paise, idempotency_ref, description,
      expires_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
    [
      `wl_${randomUUID()}`,
      params.userId,
      params.orderId,
      params.supportTicketId,
      params.bucket,
      params.entryType,
      params.deltaPaise,
      nextBalance,
      params.idempotencyRef,
      params.description,
      new Date().toISOString(),
    ],
  );
}

export interface OrdersOpsHooks {
  assertKitchenAcceptingOrders(txOrDb: DbClient, kitchenId: string): void;
  onOrderEnteredKitchenTx(
    tx: DbClient,
    params: {
      orderId: string;
      kitchenId: string;
      correlationId: string;
      actorStaffId?: string | null;
      nowIso?: string;
    },
  ): void;
}

export class OrdersService {
  private opsHooks: OrdersOpsHooks | null = null;

  constructor(
    private readonly db: DbClient,
    private readonly env: AppEnv,
    private readonly catalogService: CatalogService,
    private readonly pricingService: PricingService,
    private readonly razorpay: RazorpayAdapter,
    private readonly realtimeHub: RealtimeHub,
    private readonly metrics: MetricsRegistry,
  ) {}

  public setOpsHooks(hooks: OrdersOpsHooks): void {
    this.opsHooks = hooks;
  }

  public getScheduledSlots(kitchenId = 'kitchen_blr_01', days = 2): ScheduleSlot[] {
    const pod = this.catalogService.getKitchenPod(kitchenId);
    const nowMs = Date.now();
    const todayKey = getIstDateKey(nowMs);
    const tomorrowKey = getIstDateKey(nowMs + 24 * 3600 * 1000);

    const activeCounts = new Map<string, number>();
    const rows = this.db.queryAll<{ slot_id: string; cnt: number }>(
      `SELECT slot_id, COUNT(*) AS cnt FROM orders
       WHERE kitchen_id = ?
         AND slot_id IS NOT NULL
         AND status NOT IN ('PAYMENT_FAILED', 'CANCELLED', 'REFUNDED')
       GROUP BY slot_id`,
      [kitchenId],
    );
    for (const r of rows) {
      activeCounts.set(r.slot_id, r.cnt);
    }

    const halfHourMs = 30 * 60 * 1000;
    // Next half-hour boundary is always 1ms..30m ahead (< 45m cutoff) so slot[0] reliably models cutoff protection
    const immediateStart = Math.floor(nowMs / halfHourMs) * halfHourMs + halfHourMs;
    const slots: ScheduleSlot[] = [];
    const totalOffsets = Math.max(12, Math.min(36, days * 12));

    for (let i = 0; i < totalOffsets; i += 1) {
      const startMs = immediateStart + i * halfHourMs;
      const endMs = startMs + halfHourMs;
      const cutoffMs = startMs - SLOT_CUTOFF_MINUTES * 60 * 1000;
      const fireMs = startMs - SLOT_PREP_LEAD_MINUTES * 60 * 1000;
      const slotEpochMin = Math.floor(startMs / 60_000);
      const slotId = `slot_${slotEpochMin}`;
      const used = activeCounts.get(slotId) ?? 0;
      const remaining = Math.max(0, pod.max_orders_per_slot - used);
      const pastCutoff = nowMs > cutoffMs;
      const isAvailable = !pastCutoff && remaining > 0;

      const dateKey = getIstDateKey(startMs);
      const dateLabel =
        dateKey === todayKey ? 'Today' : dateKey === tomorrowKey ? 'Tomorrow' : dateKey;

      slots.push({
        slotId,
        dateLabel,
        windowLabel: `${formatIstTime(startMs)} – ${formatIstTime(endMs)}`,
        slotStartAt: new Date(startMs).toISOString(),
        slotEndAt: new Date(endMs).toISOString(),
        cutoffAt: new Date(cutoffMs).toISOString(),
        fireAtPreview: new Date(fireMs).toISOString(),
        remainingCapacity: remaining,
        maxCapacity: pod.max_orders_per_slot,
        isAvailable,
        unavailableReason: pastCutoff
          ? 'Kitchen prep cutoff passed (< 45 mins before slot)'
          : remaining === 0
            ? 'Kitchen slot capacity full'
            : null,
      });

      // Keep Today & Tomorrow slots concise after first 12 upcoming windows
      if (i >= 10 && dateKey === tomorrowKey && slots.length >= 14) {
        break;
      }
    }

    return slots;
  }

  public async createOrder(
    userId: string,
    idempotencyKey: string,
    request: CreateOrderRequest,
    correlationId: string,
  ): Promise<{ result: CreateOrderResponse; isReplay: boolean }> {
    const requestHash = sha256Hex(canonicalJsonStringify(request));
    const lockState = this.db.withTransaction((tx) => {
      const existingIdem = tx.queryOne<{
        request_hash: string;
        status: string;
        response_body_json: string | null;
      }>(
        `SELECT request_hash, status, response_body_json
         FROM idempotency_keys
         WHERE scope = ? AND endpoint = 'POST:/v1/orders' AND idempotency_key = ?`,
        [userId, idempotencyKey],
      );

      if (existingIdem) {
        if (existingIdem.request_hash !== requestHash) {
          throw new AppError(
            'IDEMPOTENCY_CONFLICT',
            'Idempotency-Key reused with a different checkout payload.',
            409,
          );
        }
        if (existingIdem.response_body_json) {
          return {
            replay: JSON.parse(existingIdem.response_body_json) as CreateOrderResponse,
          };
        }
        throw new AppError(
          'IDEMPOTENCY_CONFLICT',
          'A checkout request with this Idempotency-Key is currently in progress.',
          409,
        );
      }

      const nowLockIso = new Date().toISOString();
      tx.execute(
        `INSERT INTO idempotency_keys (
          id, scope, endpoint, idempotency_key, request_hash, status,
          response_status_code, response_body_json, created_at, expires_at
        ) VALUES (?, ?, 'POST:/v1/orders', ?, ?, 'IN_PROGRESS', NULL, NULL, ?, ?)`,
        [
          `idem_${randomUUID()}`,
          userId,
          idempotencyKey,
          requestHash,
          nowLockIso,
          new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
        ],
      );
      return { replay: null };
    });

    if (lockState.replay) {
      return { result: lockState.replay, isReplay: true };
    }

    try {
      return await this.createOrderInternal(userId, idempotencyKey, requestHash, request, correlationId);
    } catch (err) {
      this.db.execute(
        `DELETE FROM idempotency_keys
         WHERE scope = ? AND endpoint = 'POST:/v1/orders' AND idempotency_key = ? AND status = 'IN_PROGRESS'`,
        [userId, idempotencyKey],
      );
      throw err;
    }
  }

  private async createOrderInternal(
    userId: string,
    idempotencyKey: string,
    requestHash: string,
    request: CreateOrderRequest,
    correlationId: string,
  ): Promise<{ result: CreateOrderResponse; isReplay: boolean }> {
    this.opsHooks?.assertKitchenAcceptingOrders(this.db, request.kitchenId);

    const quote = this.pricingService.computeQuote(
      {
        kitchenId: request.kitchenId,
        items: request.items,
        couponCode: request.couponCode ?? null,
        autoApplyBestCoupon: request.autoApplyBestCoupon ?? true,
        applyWallet: request.applyWallet ?? false,
        addressId: request.addressId,
        deliveryTiming: request.deliveryTiming ?? 'ASAP',
        scheduledSlotId: request.scheduledSlotId ?? null,
        groupSessionId: request.groupSessionId ?? null,
      },
      userId,
    );

    if (!quote.serviceability.isServiceable) {
      throw new AppError(
        'OUT_OF_SERVICE_RADIUS',
        quote.serviceability.reason ?? 'Address is outside kitchen delivery radius.',
        409,
      );
    }

    if (quote.hasUnavailableItems) {
      throw new AppError(
        'ITEM_UNAVAILABLE',
        'One or more items in your cart are sold out (Auto-86) or brand closed.',
        409,
        { details: { unavailableItemIds: quote.unavailableItemIds } },
      );
    }

    if (
      request.expectedTotalPaise !== undefined &&
      request.expectedTotalPaise !== quote.gstBreakdown.grandTotalPaise
    ) {
      throw new AppError(
        'PRICE_CHANGED',
        `Order total changed to ₹${(quote.gstBreakdown.grandTotalPaise / 100).toFixed(2)}. Please review before paying.`,
        409,
        {
          details: {
            expectedTotalPaise: request.expectedTotalPaise,
            currentTotalPaise: quote.gstBreakdown.grandTotalPaise,
          },
        },
      );
    }

    let resolvedSlot: ScheduleSlot | null = null;
    if (request.deliveryTiming === 'SCHEDULED') {
      if (!request.scheduledSlotId) {
        throw new AppError('VALIDATION_ERROR', 'scheduledSlotId is required for SCHEDULED delivery.', 422);
      }
      resolvedSlot = this.resolveSlotOrThrow(request.kitchenId, request.scheduledSlotId);
    }

    const isWalletOnly = request.paymentMethod === 'WALLET_ONLY';
    if (isWalletOnly && quote.gstBreakdown.grandTotalPaise > 0) {
      throw new AppError(
        'VALIDATION_ERROR',
        'WALLET_ONLY payment requires full coverage by wallet balance.',
        422,
      );
    }

    const addressRow = this.db.queryOne<{
      id: string;
      user_id: string;
      tag: 'HOME' | 'WORK' | 'HOSTEL' | 'OTHER';
      label: string;
      flat_room_floor: string;
      building_hostel_name: string;
      street_landmark: string;
      pin_code: string;
      city: string;
      lat: number;
      lng: number;
      contactless_instruction: string | null;
      distance_km: number;
      is_serviceable: number;
    }>(`SELECT * FROM addresses WHERE id = ? AND user_id = ?`, [request.addressId, userId]);
    if (!addressRow) {
      throw new AppError('ADDRESS_NOT_FOUND', 'Delivery address not found.', 404);
    }

    const addressSnapshot: Omit<SavedAddress, 'isDefault' | 'createdAt'> = {
      id: addressRow.id,
      userId: addressRow.user_id,
      tag: addressRow.tag,
      label: addressRow.label,
      flatRoomFloor: addressRow.flat_room_floor,
      buildingHostelName: addressRow.building_hostel_name,
      streetLandmark: addressRow.street_landmark,
      pinCode: addressRow.pin_code,
      city: addressRow.city,
      lat: addressRow.lat,
      lng: addressRow.lng,
      contactlessInstruction:
        request.contactlessInstruction !== undefined
          ? request.contactlessInstruction
          : addressRow.contactless_instruction,
      distanceKm: addressRow.distance_km,
      isServiceable: addressRow.is_serviceable === 1,
    };

    const orderId = `ord_${randomUUID()}`;
    const orderNumber = `KR-${generateNumericOtp(4)}`;
    const deliveryOtp = generateNumericOtp(4);
    const nowIso = new Date().toISOString();

    const gatewayOrder = isWalletOnly
      ? null
      : await this.razorpay.createOrder({
          orderId,
          orderNumber,
          amountPaise: quote.gstBreakdown.grandTotalPaise,
          paymentMethod: request.paymentMethod,
        });

    const initialStatus: OrderStatus = isWalletOnly
      ? resolvedSlot
        ? 'SCHEDULED_HELD'
        : 'ORDER_ACCEPTED'
      : 'PENDING_PAYMENT';
    const paymentStatus: PaymentStatus = isWalletOnly ? 'CAPTURED' : 'PENDING';
    const holdStatus: HoldStatus = resolvedSlot ? 'HELD_UNTIL_FIRE_AT' : 'NONE';
    const kdsTicketState: KdsTicketState = resolvedSlot ? 'HELD_SCHEDULED' : 'QUEUED';
    const fireAt = resolvedSlot ? resolvedSlot.fireAtPreview : null;
    const cancelCutoffAt = fireAt
      ? new Date(Date.parse(fireAt) - CANCEL_CUTOFF_MINUTES * 60 * 1000).toISOString()
      : null;
    const estimatedDeliveryAt = resolvedSlot
      ? resolvedSlot.slotEndAt
      : new Date(Date.now() + quote.etaSnapshot.maxMinutes * 60 * 1000).toISOString();

    this.db.withTransaction((tx) => {
      // Re-verify slot capacity and item Auto-86 availability atomically inside TX
      if (resolvedSlot) {
        this.assertSlotAvailableInTx(tx, request.kitchenId, resolvedSlot);
      }
      for (const line of request.items) {
        const mi = tx.queryOne<{ is_available: number }>(
          `SELECT is_available FROM menu_items WHERE id = ?`,
          [line.menuItemId],
        );
        if (!mi || mi.is_available !== 1) {
          throw new AppError(
            'ITEM_UNAVAILABLE',
            'Item just sold out in the kitchen before order placement.',
            409,
            { details: { unavailableItemIds: [line.menuItemId] } },
          );
        }
      }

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
          cancelled_at, created_at, updated_at
        ) VALUES (
          ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?,
          ?, ?, ?, ?,
          ?, ?, ?, ?,
          ?, ?, ?,
          ?, ?, ?, ?,
          ?, ?, ?, ?,
          ?, ?, ?,
          ?, ?, ?, NULL,
          NULL, NULL, NULL, NULL, NULL,
          NULL, NULL, ?, NULL,
          NULL, ?, ?
        )`,
        [
          orderId,
          orderNumber,
          request.kitchenId,
          userId,
          request.groupSessionId ?? null,
          initialStatus,
          request.paymentMethod,
          paymentStatus,
          gatewayOrder?.razorpayOrderId ?? null,
          isWalletOnly ? `wallet_${orderId}` : null,
          request.deliveryTiming ?? 'ASAP',
          resolvedSlot?.slotId ?? null,
          resolvedSlot?.windowLabel ?? null,
          resolvedSlot?.slotStartAt ?? null,
          resolvedSlot?.slotEndAt ?? null,
          fireAt,
          cancelCutoffAt,
          holdStatus,
          kdsTicketState,
          quote.gstBreakdown.foodSubtotalPaise,
          quote.bestCouponApplied?.code ?? null,
          quote.gstBreakdown.couponDiscountPaise,
          quote.gstBreakdown.taxableFoodPaise,
          quote.gstBreakdown.cgstFoodPaise,
          quote.gstBreakdown.sgstFoodPaise,
          quote.gstBreakdown.foodGstPaise,
          quote.gstBreakdown.packagingFeePaise,
          quote.gstBreakdown.cgstPackagingPaise,
          quote.gstBreakdown.sgstPackagingPaise,
          quote.gstBreakdown.packagingGstPaise,
          quote.gstBreakdown.deliveryFeePaise,
          quote.gstBreakdown.cgstDeliveryPaise,
          quote.gstBreakdown.sgstDeliveryPaise,
          quote.gstBreakdown.deliveryGstPaise,
          quote.gstBreakdown.walletRefundCreditUsedPaise,
          quote.gstBreakdown.walletLoyaltyCoinUsedPaise,
          quote.gstBreakdown.grandTotalPaise,
          JSON.stringify(addressSnapshot),
          addressSnapshot.contactlessInstruction,
          deliveryOtp,
          estimatedDeliveryAt,
          nowIso,
          nowIso,
        ],
      );

      const initialChecklist: PackagingChecklistItem[] = [];
      for (const bg of quote.brandGroups) {
        bg.items.forEach((it, idx) => {
          initialChecklist.push({
            id: `pkg_${orderId}_${bg.brandId}_${idx}`,
            orderBrandGroupId: `obg_${bg.brandId}`,
            brandId: bg.brandId,
            brandName: bg.brandName,
            menuItemId: it.menuItemId,
            itemName: it.name,
            quantity: it.quantity,
            fssaiMark: it.fssaiMark,
            modifiersSummary: it.selectedModifiers.map((m) => m.name).join(', ') || null,
            isChecked: false,
            checkedAt: null,
            checkedByStaffId: null,
          });
        });
      }
      tx.execute(`UPDATE orders SET packaging_checklist_json = ? WHERE id = ?`, [
        JSON.stringify(initialChecklist),
        orderId,
      ]);

      if (quote.gstBreakdown.walletRefundCreditUsedPaise > 0) {
        appendWalletLedgerEntry(tx, {
          userId,
          orderId,
          supportTicketId: null,
          bucket: 'REFUND_CREDIT',
          entryType: 'REDEEM',
          deltaPaise: -quote.gstBreakdown.walletRefundCreditUsedPaise,
          idempotencyRef: `redeem:REFUND_CREDIT:${orderId}`,
          description: `Applied Refund Credit on Order #${orderNumber}`,
        });
      }

      if (quote.gstBreakdown.walletLoyaltyCoinUsedPaise > 0) {
        appendWalletLedgerEntry(tx, {
          userId,
          orderId,
          supportTicketId: null,
          bucket: 'LOYALTY_COIN',
          entryType: 'REDEEM',
          deltaPaise: -quote.gstBreakdown.walletLoyaltyCoinUsedPaise,
          idempotencyRef: `redeem:LOYALTY_COIN:${orderId}`,
          description: `Redeemed Kitchen Coins on Order #${orderNumber}`,
        });
      }

      for (const bg of quote.brandGroups) {
        const obgId = `obg_${randomUUID()}`;
        tx.execute(
          `INSERT INTO order_brand_groups (
            id, order_id, brand_id, brand_slug, brand_name, brand_accent_hex,
            prep_station, kds_ticket_state, brand_subtotal_paise, station_eta_minutes,
            started_at, ready_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)`,
          [
            obgId,
            orderId,
            bg.brandId,
            bg.brandSlug,
            bg.brandName,
            bg.brandAccentHex,
            bg.prepStation,
            kdsTicketState,
            bg.brandSubtotalPaise,
            quote.etaSnapshot.maxMinutes,
          ],
        );

        for (const item of bg.items) {
          tx.execute(
            `INSERT INTO order_items (
              id, order_id, order_brand_group_id, menu_item_id, item_name_snapshot,
              fssai_mark, quantity, selected_modifiers_json, combo_offer_id,
              combo_title_snapshot, unit_price_paise, line_total_paise, special_instructions
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              `oi_${randomUUID()}`,
              orderId,
              obgId,
              item.menuItemId,
              item.name,
              item.fssaiMark,
              item.quantity,
              JSON.stringify(
                item.selectedModifiers.map((m) => ({
                  optionId: m.optionId,
                  name: m.name,
                  priceDeltaPaise: m.priceDeltaPaise,
                })),
              ),
              item.comboUpgrade?.id ?? null,
              item.comboUpgrade?.title ?? null,
              item.unitPricePaise,
              item.lineTotalPaise,
              item.specialInstructions,
            ],
          );
        }
      }

      tx.execute(
        `INSERT INTO order_status_history (
          id, order_id, from_status, to_status, actor_user_id, actor_role, note, metadata_json, occurred_at
        ) VALUES (?, ?, NULL, ?, ?, 'CUSTOMER', ?, NULL, ?)`,
        [
          `osh_${randomUUID()}`,
          orderId,
          initialStatus,
          userId,
          isWalletOnly
            ? 'Paid via Kitchen Wallet balance'
            : `Order created (${request.paymentMethod})`,
          nowIso,
        ],
      );

      if (isWalletOnly) {
        this.emitOrderAcceptanceOutbox(tx, orderId, correlationId, 'WALLET_ONLY');
      }
    });

    const createdOrder = this.getOrderById(orderId, userId, 'CUSTOMER');
    const responsePayload: CreateOrderResponse = {
      order: createdOrder,
      paymentSession: gatewayOrder
        ? gatewayOrder
        : {
            provider: 'WALLET_ONLY',
            razorpayOrderId: null,
            razorpayKeyId: null,
            upiIntentUri: null,
            amountPaise: 0,
            currency: 'INR',
            mode: 'SANDBOX',
          },
    };

    this.db.execute(
      `INSERT OR REPLACE INTO idempotency_keys (
        id, scope, endpoint, idempotency_key, request_hash, status,
        response_status_code, response_body_json, created_at, expires_at
      ) VALUES (?, ?, 'POST:/v1/orders', ?, ?, 'COMPLETED', 201, ?, ?, ?)`,
      [
        `idem_${randomUUID()}`,
        userId,
        idempotencyKey,
        requestHash,
        JSON.stringify(responsePayload),
        nowIso,
        new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
      ],
    );

    this.metrics.incrementOrdersCreated();
    await this.realtimeHub.flushOutbox();

    return { result: responsePayload, isReplay: false };
  }

  public async confirmRazorpayClientPayment(
    userId: string,
    body: ConfirmRazorpayBody,
    correlationId: string,
  ): Promise<Order> {
    const order = this.db.queryOne<OrderRow>(`SELECT * FROM orders WHERE id = ?`, [body.orderId]);
    if (!order) {
      throw new AppError('NOT_FOUND', 'Order not found.', 404);
    }
    if (order.user_id !== userId) {
      throw new AppError('FORBIDDEN', 'You cannot confirm payment for another user order.', 403);
    }
    if (order.gateway_order_id && order.gateway_order_id !== body.razorpayOrderId) {
      throw new AppError('VALIDATION_ERROR', 'Razorpay order ID mismatch.', 422);
    }

    const devSandboxAllowed =
      this.env.ENABLE_DEV_SIMULATOR && this.env.NODE_ENV !== 'production';

    if (body.sandboxOutcome === 'FAILED') {
      if (!devSandboxAllowed) {
        throw new AppError('FORBIDDEN', 'Sandbox failure simulation is disabled in production.', 403);
      }
      this.markPaymentFailed(order.id, 'Customer cancelled or failed payment in checkout.');
      throw new AppError('PAYMENT_FAILED', 'Payment was not completed. Your cart is preserved.', 409);
    }

    const signatureValid = this.razorpay.verifyClientSignature({
      razorpayOrderId: body.razorpayOrderId,
      razorpayPaymentId: body.razorpayPaymentId,
      razorpaySignature: body.razorpaySignature,
    });

    if (!signatureValid && !(devSandboxAllowed && body.sandboxOutcome === 'SUCCESS')) {
      throw new AppError('INVALID_WEBHOOK_SIGNATURE', 'Invalid Razorpay payment signature.', 401);
    }

    return this.capturePaymentForOrder({
      orderId: order.id,
      gatewayPaymentId: body.razorpayPaymentId,
      actorRole: 'CUSTOMER',
      correlationId,
    });
  }

  public async processRazorpayWebhook(params: {
    rawBody: Buffer;
    signatureHeader: string | undefined;
    eventIdHeader: string | undefined;
    correlationId: string;
  }): Promise<{ received: true; idempotentReplay: boolean }> {
    if (!this.razorpay.verifyWebhookSignature(params.rawBody, params.signatureHeader)) {
      throw new AppError('INVALID_WEBHOOK_SIGNATURE', 'Invalid Razorpay webhook signature.', 401);
    }

    let payload: {
      event?: string;
      payload?: {
        payment?: {
          entity?: {
            id?: string;
            order_id?: string;
            status?: string;
            amount?: number;
            currency?: string;
          };
        };
      };
    };
    try {
      payload = JSON.parse(params.rawBody.toString('utf8'));
    } catch {
      throw new AppError('BAD_REQUEST', 'Malformed webhook JSON payload.', 400);
    }

    if (payload.event !== 'payment.captured' && payload.event !== 'payment.failed') {
      return { received: true, idempotentReplay: false };
    }

    const paymentEntity = payload.payload?.payment?.entity;
    const gatewayOrderId = paymentEntity?.order_id;
    const gatewayPaymentId = paymentEntity?.id;
    if (!gatewayOrderId || !gatewayPaymentId) {
      throw new AppError('VALIDATION_ERROR', 'Missing Razorpay payment entity identifiers.', 422);
    }

    const eventKey = params.eventIdHeader || `${payload.event}:${gatewayPaymentId}`;
    const existingWebhook = this.db.queryOne<{ id: string }>(
      `SELECT id FROM idempotency_keys
       WHERE scope = 'GATEWAY_WEBHOOK' AND endpoint = 'RAZORPAY_WEBHOOK' AND idempotency_key = ?`,
      [eventKey],
    );
    if (existingWebhook) {
      return { received: true, idempotentReplay: true };
    }

    const order = this.db.queryOne<OrderRow>(
      `SELECT * FROM orders WHERE gateway_order_id = ?`,
      [gatewayOrderId],
    );
    if (!order) {
      throw new AppError('NOT_FOUND', `Order for gateway order ${gatewayOrderId} not found.`, 404);
    }

    if (order.gateway_payment_id === gatewayPaymentId && order.payment_status === 'CAPTURED') {
      return { received: true, idempotentReplay: true };
    }

    if (payload.event === 'payment.captured') {
      if (paymentEntity.status && paymentEntity.status !== 'captured') {
        throw new AppError('PAYMENT_FAILED', 'Webhook payment status is not captured.', 422);
      }
      if (
        typeof paymentEntity.amount === 'number' &&
        paymentEntity.amount !== order.grand_total_paise
      ) {
        throw new AppError(
          'VALIDATION_ERROR',
          'Captured payment amount does not match authoritative order total.',
          422,
        );
      }
      if (paymentEntity.currency && paymentEntity.currency !== 'INR') {
        throw new AppError('VALIDATION_ERROR', 'Unsupported webhook currency.', 422);
      }
    }

    const nowIso = new Date().toISOString();
    if (payload.event === 'payment.failed') {
      this.markPaymentFailed(order.id, 'Razorpay reported payment failure.');
    } else {
      try {
        await this.capturePaymentForOrder({
          orderId: order.id,
          gatewayPaymentId,
          actorRole: 'GATEWAY_WEBHOOK',
          correlationId: params.correlationId,
        });
      } catch (err) {
        if (err instanceof AppError && err.code === 'ITEM_UNAVAILABLE') {
          // Webhook accepts 200 after marking order REFUNDED so Razorpay does not infinitely retry
          this.db.execute(
            `INSERT OR IGNORE INTO idempotency_keys (
              id, scope, endpoint, idempotency_key, request_hash, status,
              response_status_code, response_body_json, created_at, expires_at
            ) VALUES (?, 'GATEWAY_WEBHOOK', 'RAZORPAY_WEBHOOK', ?, ?, 'COMPLETED', 200, '{"received":true}', ?, ?)`,
            [
              `idem_${randomUUID()}`,
              eventKey,
              sha256Hex(params.rawBody),
              nowIso,
              new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
            ],
          );
          return { received: true, idempotentReplay: false };
        }
        throw err;
      }
    }

    this.db.execute(
      `INSERT OR IGNORE INTO idempotency_keys (
        id, scope, endpoint, idempotency_key, request_hash, status,
        response_status_code, response_body_json, created_at, expires_at
      ) VALUES (?, 'GATEWAY_WEBHOOK', 'RAZORPAY_WEBHOOK', ?, ?, 'COMPLETED', 200, '{"received":true}', ?, ?)`,
      [
        `idem_${randomUUID()}`,
        eventKey,
        sha256Hex(params.rawBody),
        nowIso,
        new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
      ],
    );

    return { received: true, idempotentReplay: false };
  }

  public listOrdersForUser(
    userId: string,
    statusGroup: 'ALL' | 'ACTIVE' | 'PAST' = 'ALL',
    cursor?: string,
    limit = 20,
  ): { items: Order[]; nextCursor: string | null } {
    const offset = decodeOffsetCursor(cursor);
    const clamped = clampLimit(limit, 20, 50);

    let whereClause = 'WHERE user_id = ?';
    if (statusGroup === 'ACTIVE') {
      whereClause += ` AND status IN ('PENDING_PAYMENT','SCHEDULED_HELD','ORDER_ACCEPTED','COOKING_AT_STATION','PACKED_AND_SEALED','RIDER_PICKED_UP','ARRIVING')`;
    } else if (statusGroup === 'PAST') {
      whereClause += ` AND status IN ('DELIVERED','CANCELLED','REFUNDED','PAYMENT_FAILED')`;
    }

    const rows = this.db.queryAll<OrderRow>(
      `SELECT * FROM orders ${whereClause} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
      [userId, clamped + 1, offset],
    );

    const hasMore = rows.length > clamped;
    const pageRows = hasMore ? rows.slice(0, clamped) : rows;
    return {
      items: pageRows.map((row) => this.hydrateOrder(row, 'CUSTOMER')),
      nextCursor: hasMore ? encodeOffsetCursor(offset + clamped) : null,
    };
  }

  public getOrderById(
    orderId: string,
    requesterUserId: string,
    requesterRole: 'CUSTOMER' | 'KDS_OPERATOR' | 'SUPPORT_ADMIN',
  ): Order {
    const row = this.db.queryOne<OrderRow>(`SELECT * FROM orders WHERE id = ?`, [orderId]);
    if (!row) {
      throw new AppError('NOT_FOUND', 'Order not found.', 404);
    }
    if (requesterRole === 'CUSTOMER' && row.user_id !== requesterUserId) {
      throw new AppError('FORBIDDEN', 'You do not have access to this order.', 403);
    }
    return this.hydrateOrder(row, requesterRole);
  }

  public previewReorder(orderId: string, userId: string): ReorderPreviewResponse {
    const order = this.db.queryOne<OrderRow>(`SELECT * FROM orders WHERE id = ?`, [orderId]);
    if (!order) {
      throw new AppError('NOT_FOUND', 'Order not found.', 404);
    }
    if (order.user_id !== userId) {
      throw new AppError('FORBIDDEN', 'Cannot reorder another user order.', 403);
    }

    const items = this.db.queryAll<OrderItemRow>(`SELECT * FROM order_items WHERE order_id = ?`, [
      orderId,
    ]);
    const cartItems: ReorderPreviewResponse['cartItems'] = [];
    const unavailableItems: ReorderPreviewResponse['unavailableItems'] = [];
    const priceChanges: ReorderPreviewResponse['priceChanges'] = [];

    for (const line of items) {
      const menuRow = this.db.queryOne<MenuItemRow>(
        `SELECT mi.*, vb.slug AS brand_slug, vb.name AS brand_name
         FROM menu_items mi
         JOIN virtual_brands vb ON vb.id = mi.brand_id
         WHERE mi.id = ?`,
        [line.menu_item_id],
      );
      if (!menuRow) {
        unavailableItems.push({
          menuItemId: line.menu_item_id,
          name: line.item_name_snapshot,
          reason: 'Item discontinued from menu',
        });
        continue;
      }
      const hydrated = this.catalogService.hydrateMenuItems([menuRow])[0]!;
      const brandRow = this.db.queryOne<{ is_open: number }>(
        `SELECT is_open FROM virtual_brands WHERE id = ?`,
        [hydrated.brandId],
      );

      if (!hydrated.isAvailable || brandRow?.is_open !== 1) {
        unavailableItems.push({
          menuItemId: hydrated.id,
          name: hydrated.name,
          reason:
            brandRow?.is_open !== 1
              ? `${hydrated.brandName} is currently closed`
              : hydrated.auto86Reason ?? 'Sold Out (Auto-86)',
        });
        continue;
      }

      const selectedMods = JSON.parse(line.selected_modifiers_json) as Array<{
        optionId: string;
      }>;
      const validModIds: string[] = [];
      let modDelta = 0;
      let modUnavailable = false;
      for (const sm of selectedMods) {
        const matchedOpt = hydrated.modifierGroups
          .flatMap((g) => g.options)
          .find((o) => o.id === sm.optionId);
        if (!matchedOpt || !matchedOpt.isAvailable) {
          modUnavailable = true;
          break;
        }
        validModIds.push(matchedOpt.id);
        modDelta += matchedOpt.priceDeltaPaise;
      }

      if (modUnavailable) {
        unavailableItems.push({
          menuItemId: hydrated.id,
          name: hydrated.name,
          reason: 'A selected customization option is sold out',
        });
        continue;
      }

      let comboId: string | null = line.combo_offer_id;
      let comboDelta = 0;
      if (comboId) {
        if (!hydrated.comboOffer || hydrated.comboOffer.id !== comboId || !hydrated.comboOffer.isAvailable) {
          comboId = null;
        } else {
          comboDelta = hydrated.comboOffer.bundlePriceDeltaPaise;
        }
      }

      const currentUnitPaise = hydrated.basePricePaise + modDelta + comboDelta;
      if (currentUnitPaise !== line.unit_price_paise) {
        priceChanges.push({
          menuItemId: hydrated.id,
          name: hydrated.name,
          previousUnitPaise: line.unit_price_paise,
          currentUnitPaise,
        });
      }

      cartItems.push({
        menuItemId: hydrated.id,
        quantity: line.quantity,
        selectedModifierOptionIds: validModIds,
        comboUpgradeId: comboId,
        specialInstructions: line.special_instructions,
      });
    }

    return {
      sourceOrderId: order.id,
      cartItems,
      unavailableItems,
      priceChanges,
    };
  }

  public async cancelOrder(
    orderId: string,
    userId: string,
    reason: string | undefined,
    correlationId: string,
  ): Promise<Order> {
    const order = this.db.queryOne<OrderRow>(`SELECT * FROM orders WHERE id = ?`, [orderId]);
    if (!order) {
      throw new AppError('NOT_FOUND', 'Order not found.', 404);
    }
    if (order.user_id !== userId) {
      throw new AppError('FORBIDDEN', 'Cannot cancel another user order.', 403);
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    if (order.status === 'PENDING_PAYMENT') {
      this.db.withTransaction((tx) => {
        this.reverseWalletInTx(tx, order, 'Order cancelled prior to payment');
        tx.execute(
          `UPDATE orders SET status = 'CANCELLED', cancelled_at = ?, updated_at = ? WHERE id = ?`,
          [nowIso, nowIso, order.id],
        );
        tx.execute(
          `INSERT INTO order_status_history (
            id, order_id, from_status, to_status, actor_user_id, actor_role, note, metadata_json, occurred_at
          ) VALUES (?, ?, ?, 'CANCELLED', ?, 'CUSTOMER', ?, NULL, ?)`,
          [`osh_${randomUUID()}`, order.id, order.status, userId, reason ?? 'Cancelled by customer', nowIso],
        );
      });
      return this.getOrderById(order.id, userId, 'CUSTOMER');
    }

    if (order.status === 'SCHEDULED_HELD') {
      if (order.cancel_cutoff_at && nowMs > Date.parse(order.cancel_cutoff_at)) {
        throw new AppError(
          'CANCELLATION_CUTOFF_PASSED',
          'Cancellation cutoff (< 15 mins before kitchen fire time) has passed.',
          409,
        );
      }

      this.db.withTransaction((tx) => {
        this.reverseWalletInTx(tx, order, 'Scheduled order cancelled prior to kitchen fire');
        tx.execute(
          `UPDATE orders SET status = 'REFUNDED', payment_status = 'REFUNDED', hold_status = 'CANCELLED_BEFORE_FIRE',
                  cancelled_at = ?, updated_at = ? WHERE id = ?`,
          [nowIso, nowIso, order.id],
        );
        tx.execute(
          `INSERT INTO order_status_history (
            id, order_id, from_status, to_status, actor_user_id, actor_role, note, metadata_json, occurred_at
          ) VALUES (?, ?, 'SCHEDULED_HELD', 'REFUNDED', ?, 'CUSTOMER', ?, NULL, ?)`,
          [
            `osh_${randomUUID()}`,
            order.id,
            userId,
            reason ?? 'Cancelled before kitchen fire window; refund initiated',
            nowIso,
          ],
        );
        this.emitOrderStatusOutbox(tx, order.id, 'SCHEDULED_HELD', 'REFUNDED', correlationId, {
          actorRole: 'CUSTOMER',
          note: 'Scheduled order cancelled & refunded',
        });
      });

      await this.realtimeHub.flushOutbox();
      return this.getOrderById(order.id, userId, 'CUSTOMER');
    }

    throw new AppError(
      'CANCELLATION_CUTOFF_PASSED',
      'Order has already entered kitchen preparation. Use In-App Support for help.',
      409,
    );
  }

  public async capturePaymentForOrder(params: {
    orderId: string;
    gatewayPaymentId: string;
    actorRole: 'CUSTOMER' | 'GATEWAY_WEBHOOK';
    correlationId: string;
  }): Promise<Order> {
    const order = this.db.queryOne<OrderRow>(`SELECT * FROM orders WHERE id = ?`, [params.orderId]);
    if (!order) {
      throw new AppError('NOT_FOUND', 'Order not found.', 404);
    }

    if (order.status !== 'PENDING_PAYMENT') {
      if (order.payment_status === 'CAPTURED' && order.gateway_payment_id === params.gatewayPaymentId) {
        return this.hydrateOrder(order, 'CUSTOMER');
      }
      throw new AppError(
        'INVALID_STATE_TRANSITION',
        `Order is ${order.status} and cannot capture payment.`,
        409,
      );
    }

    const nowIso = new Date().toISOString();
    const orderItems = this.db.queryAll<OrderItemRow>(
      `SELECT * FROM order_items WHERE order_id = ?`,
      [order.id],
    );
    const unavailableIds: string[] = [];
    for (const oi of orderItems) {
      const mi = this.db.queryOne<{ is_available: number }>(
        `SELECT is_available FROM menu_items WHERE id = ?`,
        [oi.menu_item_id],
      );
      if (!mi || mi.is_available !== 1) {
        unavailableIds.push(oi.menu_item_id);
      }
    }

    if (unavailableIds.length > 0) {
      this.db.withTransaction((tx) => {
        this.reverseWalletInTx(tx, order, 'Auto-refunded due to Auto-86 during payment authorization');
        tx.execute(
          `UPDATE orders SET status = 'REFUNDED', payment_status = 'REFUNDED', gateway_payment_id = ?,
                  cancelled_at = ?, updated_at = ? WHERE id = ?`,
          [params.gatewayPaymentId, nowIso, nowIso, order.id],
        );
        tx.execute(
          `INSERT INTO order_status_history (
            id, order_id, from_status, to_status, actor_user_id, actor_role, note, metadata_json, occurred_at
          ) VALUES (?, ?, ?, 'REFUNDED', NULL, ?, 'Auto-86 race detected; instant refund issued', NULL, ?)`,
          [`osh_${randomUUID()}`, order.id, order.status, params.actorRole, nowIso],
        );
        this.emitOrderStatusOutbox(tx, order.id, order.status, 'REFUNDED', params.correlationId, {
          actorRole: params.actorRole,
          note: 'Auto-86 race refund initiated',
        });
      });

      await this.realtimeHub.flushOutbox();
      throw new AppError(
        'ITEM_UNAVAILABLE',
        'Item just sold out in the kitchen during payment. Automatic refund initiated.',
        409,
        { details: { unavailableItemIds: unavailableIds, refunded: true } },
      );
    }

    const nextStatus: OrderStatus =
      order.delivery_timing === 'SCHEDULED' ? 'SCHEDULED_HELD' : 'ORDER_ACCEPTED';
    const nextHold: HoldStatus =
      order.delivery_timing === 'SCHEDULED' ? 'HELD_UNTIL_FIRE_AT' : 'NONE';
    const nextKds: KdsTicketState =
      order.delivery_timing === 'SCHEDULED' ? 'HELD_SCHEDULED' : 'QUEUED';

    this.db.withTransaction((tx) => {
      tx.execute(
        `UPDATE orders SET
          status = ?, payment_status = 'CAPTURED', gateway_payment_id = ?,
          hold_status = ?, kds_ticket_state = ?, updated_at = ?
         WHERE id = ?`,
        [nextStatus, params.gatewayPaymentId, nextHold, nextKds, nowIso, order.id],
      );
      tx.execute(
        `UPDATE order_brand_groups SET kds_ticket_state = ? WHERE order_id = ?`,
        [nextKds, order.id],
      );
      tx.execute(
        `INSERT INTO order_status_history (
          id, order_id, from_status, to_status, actor_user_id, actor_role, note, metadata_json, occurred_at
        ) VALUES (?, ?, ?, ?, NULL, ?, ?, NULL, ?)`,
        [
          `osh_${randomUUID()}`,
          order.id,
          order.status,
          nextStatus,
          params.actorRole,
          nextStatus === 'SCHEDULED_HELD'
            ? `Scheduled order confirmed; kitchen holds until ${order.fire_at}`
            : 'Payment captured; order accepted by kitchen pod',
          nowIso,
        ],
      );

      this.emitOrderAcceptanceOutbox(tx, order.id, params.correlationId, params.actorRole);
    });

    await this.realtimeHub.flushOutbox();
    return this.getOrderById(order.id, order.user_id, 'CUSTOMER');
  }

  public emitOrderAcceptanceOutbox(
    tx: DbClient,
    orderId: string,
    correlationId: string,
    actorRole: 'SYSTEM' | 'CUSTOMER' | 'KDS_OPERATOR' | 'GATEWAY_WEBHOOK' | 'WALLET_ONLY',
  ): void {
    const row = tx.queryOne<OrderRow>(`SELECT * FROM orders WHERE id = ?`, [orderId])!;
    if (row.status === 'ORDER_ACCEPTED') {
      this.opsHooks?.onOrderEnteredKitchenTx(tx, {
        orderId: row.id,
        kitchenId: row.kitchen_id,
        correlationId,
      });
    }
    const mappedRole = actorRole === 'WALLET_ONLY' ? 'CUSTOMER' : actorRole;

    this.emitOrderStatusOutbox(tx, orderId, 'PENDING_PAYMENT', row.status, correlationId, {
      actorRole: mappedRole,
      note:
        row.status === 'SCHEDULED_HELD'
          ? 'Scheduled for later slot'
          : 'Order accepted by KitchenRoof pod',
    });

    const ticket = this.toKdsTicketDTOFromTx(tx, row);
    const firstStation = ticket.brandSegments[0]?.prepStation ?? 'STATION_PACKING';
    appendOutboxEvent(tx, {
      eventType: 'KDS_NEW_TICKET',
      aggregateType: 'ORDER',
      aggregateId: row.id,
      kitchenId: row.kitchen_id,
      orderId: row.id,
      userId: row.user_id,
      prepStation: firstStation,
      correlationId,
      payload: { ticket },
    });
  }

  public emitOrderStatusOutbox(
    tx: DbClient,
    orderId: string,
    previousStatus: OrderStatus,
    newStatus: OrderStatus,
    correlationId: string,
    opts: {
      brandSegmentId?: string | null;
      prepStation?: PrepStation | null;
      actorRole: 'SYSTEM' | 'CUSTOMER' | 'KDS_OPERATOR' | 'GATEWAY_WEBHOOK';
      note?: string | null;
    },
  ): void {
    const row = tx.queryOne<OrderRow>(`SELECT * FROM orders WHERE id = ?`, [orderId])!;
    const tamperSeal: TamperSealProof | null =
      row.seal_code && row.seal_photo_url && row.sealed_at && row.sealed_by_operator_id
        ? {
            sealCode: row.seal_code,
            sealPhotoUrl: row.seal_photo_url,
            packedByOperatorId: row.sealed_by_operator_id,
            sealedAt: row.sealed_at,
            notes: row.seal_notes,
          }
        : null;

    const milestone: OrderMilestone = {
      status: newStatus,
      label: MILESTONE_LABELS[newStatus],
      completedAt: new Date().toISOString(),
      isCurrent: true,
      actorRole: opts.actorRole,
      note: opts.note ?? null,
    };

    appendOutboxEvent(tx, {
      eventType: 'ORDER_STATUS_UPDATED',
      aggregateType: 'ORDER',
      aggregateId: row.id,
      kitchenId: row.kitchen_id,
      orderId: row.id,
      userId: row.user_id,
      prepStation: opts.prepStation ?? null,
      correlationId,
      payload: {
        orderId: row.id,
        orderNumber: row.order_number,
        previousStatus,
        newStatus,
        brandSegmentId: opts.brandSegmentId ?? null,
        prepStation: opts.prepStation ?? null,
        kdsTicketState: row.kds_ticket_state,
        holdStatus: row.hold_status,
        fireAt: row.fire_at,
        tamperSeal,
        deliveryOtpRevealed: newStatus === 'RIDER_PICKED_UP' || newStatus === 'ARRIVING',
        estimatedDeliveryAt: row.estimated_delivery_at,
        milestone,
      },
    });
  }

  public hydrateOrder(
    row: OrderRow,
    requesterRole: 'CUSTOMER' | 'KDS_OPERATOR' | 'SUPPORT_ADMIN',
  ): Order {
    const brandGroups = this.db.queryAll<OrderBrandGroupRow>(
      `SELECT * FROM order_brand_groups WHERE order_id = ?`,
      [row.id],
    );
    const items = this.db.queryAll<OrderItemRow>(`SELECT * FROM order_items WHERE order_id = ?`, [
      row.id,
    ]);
    const history = this.db.queryAll<OrderHistoryRow>(
      `SELECT * FROM order_status_history WHERE order_id = ? ORDER BY occurred_at ASC`,
      [row.id],
    );
    const pod = this.catalogService.getKitchenPod(row.kitchen_id);

    const itemsByGroup = new Map<string, OrderLineItem[]>();
    for (const item of items) {
      const list = itemsByGroup.get(item.order_brand_group_id) ?? [];
      list.push({
        id: item.id,
        menuItemId: item.menu_item_id,
        brandId:
          brandGroups.find((g) => g.id === item.order_brand_group_id)?.brand_id ?? '',
        name: item.item_name_snapshot,
        fssaiMark: item.fssai_mark,
        quantity: item.quantity,
        selectedModifiers: JSON.parse(item.selected_modifiers_json),
        comboTitle: item.combo_title_snapshot,
        unitPricePaise: item.unit_price_paise,
        lineTotalPaise: item.line_total_paise,
        specialInstructions: item.special_instructions,
      });
      itemsByGroup.set(item.order_brand_group_id, list);
    }

    const brandSegments: OrderBrandSegment[] = brandGroups.map((bg) => ({
      id: bg.id,
      brandId: bg.brand_id,
      brandSlug: bg.brand_slug,
      brandName: bg.brand_name,
      brandAccentHex: bg.brand_accent_hex,
      prepStation: bg.prep_station,
      kdsTicketState: bg.kds_ticket_state,
      brandSubtotalPaise: bg.brand_subtotal_paise,
      stationEtaMinutes: bg.station_eta_minutes,
      startedAt: bg.started_at,
      readyAt: bg.ready_at,
      items: itemsByGroup.get(bg.id) ?? [],
    }));

    const milestones = this.buildMilestones(row, history);
    const revealOtp =
      requesterRole === 'CUSTOMER' &&
      (row.status === 'RIDER_PICKED_UP' || row.status === 'ARRIVING');

    const tamperSeal: TamperSealProof | null =
      row.seal_code && row.seal_photo_url && row.sealed_at && row.sealed_by_operator_id
        ? {
            sealCode: row.seal_code,
            sealPhotoUrl: row.seal_photo_url,
            packedByOperatorId: row.sealed_by_operator_id,
            sealedAt: row.sealed_at,
            notes: row.seal_notes,
          }
        : null;

    const scheduledSlot: ScheduleSlot | null =
      row.slot_id && row.slot_start_at && row.slot_end_at && row.slot_window_label
        ? {
            slotId: row.slot_id,
            dateLabel: getIstDateKey(Date.parse(row.slot_start_at)),
            windowLabel: row.slot_window_label,
            slotStartAt: row.slot_start_at,
            slotEndAt: row.slot_end_at,
            cutoffAt: new Date(
              Date.parse(row.slot_start_at) - SLOT_CUTOFF_MINUTES * 60 * 1000,
            ).toISOString(),
            fireAtPreview: row.fire_at ?? row.slot_start_at,
            remainingCapacity: 1,
            maxCapacity: pod.max_orders_per_slot,
            isAvailable: true,
            unavailableReason: null,
          }
        : null;

    const totalTaxPaise =
      row.food_gst_paise + row.packaging_gst_paise + row.delivery_gst_paise;
    const walletAppliedPaise =
      row.wallet_refund_used_paise + row.wallet_loyalty_used_paise;
    const grandTotalBeforeWalletPaise =
      row.taxable_food_paise +
      row.packaging_fee_paise +
      row.delivery_fee_paise +
      totalTaxPaise;

    return {
      id: row.id,
      orderNumber: row.order_number,
      kitchenId: row.kitchen_id,
      userId: row.user_id,
      groupSessionId: row.group_session_id,
      status: row.status,
      paymentMethod: row.payment_method,
      paymentStatus: row.payment_status,
      deliveryTiming: row.delivery_timing,
      scheduledSlot,
      fireAt: row.fire_at,
      cancelCutoffAt: row.cancel_cutoff_at,
      holdStatus: row.hold_status,
      kdsTicketState: row.kds_ticket_state,
      tamperSeal,
      sealPhotoUrl: row.seal_photo_url,
      deliveryOtp: revealOtp ? row.delivery_otp : null,
      contactlessInstruction: row.contactless_instruction,
      deliveryAddressSnapshot: JSON.parse(row.address_snapshot_json),
      brandSegments,
      gstBreakdown: {
        foodSubtotalPaise: row.food_subtotal_paise,
        couponDiscountPaise: row.coupon_discount_paise,
        taxableFoodPaise: row.taxable_food_paise,
        cgstFoodPaise: row.cgst_food_paise,
        sgstFoodPaise: row.sgst_food_paise,
        foodGstPaise: row.food_gst_paise,
        packagingFeePaise: row.packaging_fee_paise,
        cgstPackagingPaise: row.cgst_packaging_paise,
        sgstPackagingPaise: row.sgst_packaging_paise,
        packagingGstPaise: row.packaging_gst_paise,
        deliveryFeePaise: row.delivery_fee_paise,
        cgstDeliveryPaise: row.cgst_delivery_paise,
        sgstDeliveryPaise: row.sgst_delivery_paise,
        deliveryGstPaise: row.delivery_gst_paise,
        totalTaxPaise,
        grandTotalBeforeWalletPaise,
        walletRefundCreditUsedPaise: row.wallet_refund_used_paise,
        walletLoyaltyCoinUsedPaise: row.wallet_loyalty_used_paise,
        walletAppliedPaise,
        grandTotalPaise: row.grand_total_paise,
      },
      appliedCouponCode: row.coupon_code,
      milestones,
      riderSnapshot: row.rider_snapshot_json
        ? (JSON.parse(row.rider_snapshot_json) as RiderLiveSnapshot)
        : null,
      taxInvoice: {
        invoiceNumber: `INV-${row.order_number}`,
        legalEntityName: pod.legal_entity_name,
        gstin: pod.gstin,
        fssaiLicenseNumber: pod.fssai_license_number,
        issuedAt: row.created_at,
        paymentReferenceId: row.gateway_payment_id ?? row.gateway_order_id,
      },
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      estimatedDeliveryAt: row.estimated_delivery_at,
      deliveredAt: row.delivered_at,
      cancelledAt: row.cancelled_at,
      channel: row.channel ?? 'D2C',
      externalOrderId: row.external_order_id ?? null,
      externalDisplayId: row.external_display_id ?? null,
      rackSlot: row.rack_slot ?? null,
      isGeofenceHotFired: row.is_geofence_hot_fired === 1,
      packagingChecklist: row.packaging_checklist_json
        ? (JSON.parse(row.packaging_checklist_json) as PackagingChecklistItem[])
        : [],
    };
  }

  public toKdsTicketDTOFromTx(tx: DbClient, row: OrderRow): KdsStationTicketDTO {
    const user = tx.queryOne<{ name: string | null; phone_e164: string }>(
      `SELECT name, phone_e164 FROM users WHERE id = ?`,
      [row.user_id],
    );
    let displayMasked = '';
    if ((row.channel ?? 'D2C') !== 'D2C') {
      const snap = JSON.parse(row.address_snapshot_json) as { flatRoomFloor?: string };
      const rawName = (snap.flatRoomFloor ?? 'Guest').trim();
      const parts = rawName.split(/\s+/);
      const shortName = parts.length > 1 ? `${parts[0]} ${parts[1]![0]}.` : rawName;
      displayMasked = `${shortName} (${row.channel})`;
    } else {
      const firstPart = user?.name?.trim().split(' ')[0] ?? 'Customer';
      const lastInitial = user?.name?.trim().split(' ')[1]?.[0];
      displayMasked = `${firstPart}${lastInitial ? ` ${lastInitial}.` : ''} (${maskIndianPhone(user?.phone_e164 ?? '+910000000000')})`;
    }

    const brandGroups = tx.queryAll<OrderBrandGroupRow>(
      `SELECT * FROM order_brand_groups WHERE order_id = ?`,
      [row.id],
    );
    const items = tx.queryAll<OrderItemRow>(`SELECT * FROM order_items WHERE order_id = ?`, [
      row.id,
    ]);

    const itemsByGroup = new Map<string, OrderLineItem[]>();
    for (const item of items) {
      const list = itemsByGroup.get(item.order_brand_group_id) ?? [];
      list.push({
        id: item.id,
        menuItemId: item.menu_item_id,
        brandId:
          brandGroups.find((g) => g.id === item.order_brand_group_id)?.brand_id ?? '',
        name: item.item_name_snapshot,
        fssaiMark: item.fssai_mark,
        quantity: item.quantity,
        selectedModifiers: JSON.parse(item.selected_modifiers_json),
        comboTitle: item.combo_title_snapshot,
        unitPricePaise: item.unit_price_paise,
        lineTotalPaise: item.line_total_paise,
        specialInstructions: item.special_instructions,
      });
      itemsByGroup.set(item.order_brand_group_id, list);
    }

    return {
      orderId: row.id,
      orderNumber: row.order_number,
      kitchenId: row.kitchen_id,
      status: row.status,
      fireAt: row.fire_at,
      holdStatus: row.hold_status,
      kdsTicketState: row.kds_ticket_state,
      customerDisplayMasked: displayMasked,
      contactlessInstruction: row.contactless_instruction,
      sealCode: row.seal_code,
      sealPhotoUrl: row.seal_photo_url,
      deliveryOtpVerified: row.delivery_otp_verified_at !== null,
      brandSegments: brandGroups.map((bg) => ({
        id: bg.id,
        brandId: bg.brand_id,
        brandSlug: bg.brand_slug,
        brandName: bg.brand_name,
        brandAccentHex: bg.brand_accent_hex,
        prepStation: bg.prep_station,
        kdsTicketState: bg.kds_ticket_state,
        brandSubtotalPaise: bg.brand_subtotal_paise,
        stationEtaMinutes: bg.station_eta_minutes,
        startedAt: bg.started_at,
        readyAt: bg.ready_at,
        items: itemsByGroup.get(bg.id) ?? [],
      })),
      createdAt: row.created_at,
      estimatedDeliveryAt: row.estimated_delivery_at,
      channel: row.channel ?? 'D2C',
      externalOrderId: row.external_order_id ?? null,
      externalDisplayId: row.external_display_id ?? null,
      rackSlot: row.rack_slot ?? null,
      isGeofenceHotFired: row.is_geofence_hot_fired === 1,
      geofenceHotFiredAt: row.geofence_hot_fired_at ?? null,
      packagingChecklist: row.packaging_checklist_json
        ? (JSON.parse(row.packaging_checklist_json) as PackagingChecklistItem[])
        : [],
      recalledAt: row.recalled_at ?? null,
      recallReason: row.recall_reason ?? null,
    };
  }

  private resolveSlotOrThrow(kitchenId: string, slotId: string): ScheduleSlot {
    const slots = this.getScheduledSlots(kitchenId, 2);
    const found = slots.find((s) => s.slotId === slotId);
    if (found) {
      if (!found.isAvailable) {
        throw new AppError(
          'SLOT_UNAVAILABLE',
          found.unavailableReason ?? 'Selected delivery slot is unavailable.',
          409,
        );
      }
      return found;
    }

    // Fallback parse `slot_<epochMinutes>` if test requests a specific future timestamp
    const match = /^slot_(\d+)$/.exec(slotId);
    if (!match) {
      throw new AppError('SLOT_UNAVAILABLE', 'Selected scheduled slot does not exist.', 409);
    }
    const startMs = Number.parseInt(match[1]!, 10) * 60_000;
    const cutoffMs = startMs - SLOT_CUTOFF_MINUTES * 60 * 1000;
    if (Date.now() > cutoffMs) {
      throw new AppError(
        'SLOT_UNAVAILABLE',
        'Kitchen cutoff (< 45 mins) passed for selected slot.',
        409,
      );
    }
    const pod = this.catalogService.getKitchenPod(kitchenId);
    const endMs = startMs + 30 * 60 * 1000;
    const fireMs = startMs - SLOT_PREP_LEAD_MINUTES * 60 * 1000;
    return {
      slotId,
      dateLabel: getIstDateKey(startMs),
      windowLabel: `${formatIstTime(startMs)} – ${formatIstTime(endMs)}`,
      slotStartAt: new Date(startMs).toISOString(),
      slotEndAt: new Date(endMs).toISOString(),
      cutoffAt: new Date(cutoffMs).toISOString(),
      fireAtPreview: new Date(fireMs).toISOString(),
      remainingCapacity: pod.max_orders_per_slot,
      maxCapacity: pod.max_orders_per_slot,
      isAvailable: true,
      unavailableReason: null,
    };
  }

  private assertSlotAvailableInTx(tx: DbClient, kitchenId: string, slot: ScheduleSlot): void {
    if (Date.now() > Date.parse(slot.cutoffAt)) {
      throw new AppError('SLOT_UNAVAILABLE', 'Scheduled slot cutoff passed.', 409);
    }
    const pod = this.catalogService.getKitchenPod(kitchenId);
    const cntRow = tx.queryOne<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM orders
       WHERE kitchen_id = ? AND slot_id = ? AND status NOT IN ('PAYMENT_FAILED','CANCELLED','REFUNDED')`,
      [kitchenId, slot.slotId],
    );
    if ((cntRow?.cnt ?? 0) >= pod.max_orders_per_slot) {
      throw new AppError('SLOT_UNAVAILABLE', 'Selected delivery slot just filled up.', 409);
    }
  }

  private reverseWalletInTx(tx: DbClient, order: OrderRow, description: string): void {
    if (order.wallet_refund_used_paise > 0) {
      appendWalletLedgerEntry(tx, {
        userId: order.user_id,
        orderId: order.id,
        supportTicketId: null,
        bucket: 'REFUND_CREDIT',
        entryType: 'REVERSAL',
        deltaPaise: order.wallet_refund_used_paise,
        idempotencyRef: `reversal:REFUND_CREDIT:${order.id}`,
        description,
      });
    }
    if (order.wallet_loyalty_used_paise > 0) {
      appendWalletLedgerEntry(tx, {
        userId: order.user_id,
        orderId: order.id,
        supportTicketId: null,
        bucket: 'LOYALTY_COIN',
        entryType: 'REVERSAL',
        deltaPaise: order.wallet_loyalty_used_paise,
        idempotencyRef: `reversal:LOYALTY_COIN:${order.id}`,
        description,
      });
    }
  }

  private markPaymentFailed(orderId: string, reason: string): void {
    const order = this.db.queryOne<OrderRow>(`SELECT * FROM orders WHERE id = ?`, [orderId]);
    if (!order || order.status !== 'PENDING_PAYMENT') {
      return;
    }
    const nowIso = new Date().toISOString();
    this.db.withTransaction((tx) => {
      this.reverseWalletInTx(tx, order, 'Wallet hold released after payment failure');
      tx.execute(
        `UPDATE orders SET status = 'PAYMENT_FAILED', payment_status = 'FAILED', updated_at = ? WHERE id = ?`,
        [nowIso, order.id],
      );
      tx.execute(
        `INSERT INTO order_status_history (
          id, order_id, from_status, to_status, actor_user_id, actor_role, note, metadata_json, occurred_at
        ) VALUES (?, ?, 'PENDING_PAYMENT', 'PAYMENT_FAILED', NULL, 'CUSTOMER', ?, NULL, ?)`,
        [`osh_${randomUUID()}`, order.id, reason, nowIso],
      );
    });
  }

  private buildMilestones(row: OrderRow, history: OrderHistoryRow[]): OrderMilestone[] {
    const canonicalStages: OrderStatus[] =
      row.delivery_timing === 'SCHEDULED'
        ? [
            'SCHEDULED_HELD',
            'ORDER_ACCEPTED',
            'COOKING_AT_STATION',
            'PACKED_AND_SEALED',
            'RIDER_PICKED_UP',
            'ARRIVING',
            'DELIVERED',
          ]
        : [
            'ORDER_ACCEPTED',
            'COOKING_AT_STATION',
            'PACKED_AND_SEALED',
            'RIDER_PICKED_UP',
            'ARRIVING',
            'DELIVERED',
          ];

    const historyByStatus = new Map<OrderStatus, OrderHistoryRow>();
    for (const h of history) {
      historyByStatus.set(h.to_status, h);
    }

    const stages: OrderMilestone[] = canonicalStages.map((stage) => {
      const hit = historyByStatus.get(stage);
      return {
        status: stage,
        label: MILESTONE_LABELS[stage],
        completedAt: hit?.occurred_at ?? null,
        isCurrent: row.status === stage,
        actorRole: hit?.actor_role ?? 'SYSTEM',
        note: hit?.note ?? null,
      };
    });

    if (
      row.status === 'PENDING_PAYMENT' ||
      row.status === 'PAYMENT_FAILED' ||
      row.status === 'CANCELLED' ||
      row.status === 'REFUNDED'
    ) {
      const hit = historyByStatus.get(row.status);
      return [
        {
          status: row.status,
          label: MILESTONE_LABELS[row.status],
          completedAt: hit?.occurred_at ?? row.updated_at,
          isCurrent: true,
          actorRole: hit?.actor_role ?? 'SYSTEM',
          note: hit?.note ?? null,
        },
      ];
    }

    return stages;
  }
}
