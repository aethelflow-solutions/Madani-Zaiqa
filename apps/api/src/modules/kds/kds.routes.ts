import { randomUUID } from 'node:crypto';
import {
  type KdsStationTicketDTO,
  type KdsTicketState,
  type OrderStatus,
  type PrepStation,
  type RiderLiveSnapshot,
  KdsAuto86MutationSchema,
  KdsFireScheduledBodySchema,
  KdsKitchenLoadMutationSchema,
  KdsMilestoneMutationSchema,
  KdsRiderPingMutationSchema,
  KdsSealPhotoMutationSchema,
} from '@kitchenroof/shared-contracts';
import type { FastifyInstance } from 'fastify';
import type { AppEnv } from '../../config/env.js';
import type { DbClient } from '../../db/client.js';
import { AppError, validationError } from '../../lib/errors.js';
import { createRequireAuthHook } from '../auth/auth.middleware.js';
import type { AuthService } from '../auth/auth.service.js';
import type { CatalogService } from '../catalog/catalog.service.js';
import { appendWalletLedgerEntry, type OrdersService } from '../orders/orders.service.js';
import { appendOutboxEvent, type RealtimeHub } from '../realtime/realtime.hub.js';

const NEXT_STAGE_MAP: Partial<Record<OrderStatus, OrderStatus[]>> = {
  ORDER_ACCEPTED: ['COOKING_AT_STATION'],
  COOKING_AT_STATION: ['COOKING_AT_STATION', 'PACKED_AND_SEALED'],
  PACKED_AND_SEALED: ['RIDER_PICKED_UP'],
  RIDER_PICKED_UP: ['ARRIVING'],
  ARRIVING: ['DELIVERED'],
};

const KDS_TICKET_STATE_FOR_STATUS: Record<
  'COOKING_AT_STATION' | 'PACKED_AND_SEALED' | 'RIDER_PICKED_UP' | 'ARRIVING' | 'DELIVERED',
  KdsTicketState
> = {
  COOKING_AT_STATION: 'IN_PREP',
  PACKED_AND_SEALED: 'PACKED',
  RIDER_PICKED_UP: 'PACKED',
  ARRIVING: 'PACKED',
  DELIVERED: 'PACKED',
};

function assertKdsKitchenAccess(
  authUser: { role?: string; assignedKitchenId: string | null },
  targetKitchenId: string,
): void {
  if (authUser.role === 'KDS_OPERATOR' && !authUser.assignedKitchenId) {
    throw new AppError('FORBIDDEN', 'Operator has no assigned kitchen pod.', 403);
  }
  if (authUser.assignedKitchenId && authUser.assignedKitchenId !== targetKitchenId) {
    throw new AppError(
      'FORBIDDEN',
      `Operator is assigned to ${authUser.assignedKitchenId}, not ${targetKitchenId}.`,
      403,
    );
  }
}

export function registerKdsRoutes(
  app: FastifyInstance,
  db: DbClient,
  env: AppEnv,
  catalogService: CatalogService,
  ordersService: OrdersService,
  realtimeHub: RealtimeHub,
  authService: AuthService,
  opsService?: import('./ops.service.js').OpsService,
): void {
  const requireKdsOperator = createRequireAuthHook(authService, ['KDS_OPERATOR']);

  app.get('/v1/kds/tickets', { preHandler: requireKdsOperator }, async (request, reply) => {
    const query = (request.query ?? {}) as {
      kitchenId?: string;
      prepStation?: PrepStation;
      includeHeld?: string;
    };
    const kitchenId = query.kitchenId || request.authUser!.assignedKitchenId || 'kitchen_blr_01';
    assertKdsKitchenAccess(request.authUser!, kitchenId);
    const includeHeld = query.includeHeld !== 'false';

    const allowedStatuses = includeHeld
      ? "('SCHEDULED_HELD','ORDER_ACCEPTED','COOKING_AT_STATION','PACKED_AND_SEALED','RIDER_PICKED_UP','ARRIVING')"
      : "('ORDER_ACCEPTED','COOKING_AT_STATION','PACKED_AND_SEALED','RIDER_PICKED_UP','ARRIVING')";

    const rows = db.queryAll<Parameters<OrdersService['toKdsTicketDTOFromTx']>[1]>(
      `SELECT * FROM orders
       WHERE kitchen_id = ? AND status IN ${allowedStatuses}
       ORDER BY COALESCE(fire_at, created_at) ASC`,
      [kitchenId],
    );

    let tickets: KdsStationTicketDTO[] = rows.map((row) =>
      ordersService.toKdsTicketDTOFromTx(db, row),
    );
    if (query.prepStation) {
      tickets = tickets.filter((t) =>
        t.brandSegments.some((s) => s.prepStation === query.prepStation),
      );
    }

    return reply.status(200).send({ tickets });
  });

  app.post(
    '/v1/kds/orders/:id/seal-photo',
    { preHandler: requireKdsOperator },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = KdsSealPhotoMutationSchema.safeParse(request.body);
      if (!parsed.success) {
        throw validationError('Invalid tamper seal photo payload.', parsed.error);
      }

      const order = db.queryOne<{ id: string; kitchen_id: string; status: OrderStatus }>(
        `SELECT id, kitchen_id, status FROM orders WHERE id = ?`,
        [id],
      );
      if (!order) {
        throw new AppError('NOT_FOUND', 'Order not found.', 404);
      }
      assertKdsKitchenAccess(request.authUser!, order.kitchen_id);

      const nowIso = new Date().toISOString();
      db.execute(
        `UPDATE orders SET
          seal_code = ?, seal_photo_url = ?, seal_notes = ?,
          sealed_at = ?, sealed_by_operator_id = ?, updated_at = ?
         WHERE id = ?`,
        [
          parsed.data.sealCode,
          parsed.data.sealPhotoUrl,
          parsed.data.notes ?? null,
          nowIso,
          request.authUser!.sub,
          nowIso,
          id,
        ],
      );

      return reply.status(200).send({
        orderId: id,
        tamperSeal: {
          sealCode: parsed.data.sealCode,
          sealPhotoUrl: parsed.data.sealPhotoUrl,
          packedByOperatorId: request.authUser!.sub,
          sealedAt: nowIso,
          notes: parsed.data.notes ?? null,
        },
      });
    },
  );

  app.post(
    '/v1/kds/orders/:id/milestone',
    { preHandler: requireKdsOperator },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = KdsMilestoneMutationSchema.safeParse(request.body);
      if (!parsed.success) {
        throw validationError('Invalid KDS milestone mutation payload.', parsed.error);
      }

      const body = parsed.data;
      const nowIso = new Date().toISOString();
      const headerIdemKey =
        typeof request.headers['idempotency-key'] === 'string'
          ? request.headers['idempotency-key'].trim()
          : undefined;
      const mutationId = body.mutationId || headerIdemKey;

      if (mutationId) {
        const replay = db.queryOne<{ response_body_json: string }>(
          `SELECT response_body_json FROM idempotency_keys
           WHERE scope = 'KDS_MILESTONE' AND endpoint = ? AND idempotency_key = ? AND status = 'COMPLETED'`,
          [id, mutationId],
        );
        if (replay?.response_body_json) {
          return reply.status(200).send(JSON.parse(replay.response_body_json));
        }
      }

      const preCheck = db.queryOne<{
        kitchen_id: string;
        status: OrderStatus;
        channel: string | null;
        delivery_otp: string | null;
        contactless_instruction: string | null;
      }>(`SELECT kitchen_id, status, channel, delivery_otp, contactless_instruction FROM orders WHERE id = ?`, [id]);
      if (!preCheck) {
        throw new AppError('NOT_FOUND', 'Order not found.', 404);
      }
      assertKdsKitchenAccess(request.authUser!, preCheck.kitchen_id);

      const staffPinSvc = opsService?.getStaffPinService();
      let staffClaims = staffPinSvc
        ? await staffPinSvc.tryExtractStaffToken(request, preCheck.kitchen_id)
        : null;

      if (body.targetStatus === 'DELIVERED') {
        const otpMatches =
          typeof body.deliveryOtp === 'string' && body.deliveryOtp === preCheck.delivery_otp;
        const aggregatorNoOtpOverride =
          Boolean(body.contactlessDropOverride) &&
          Boolean(preCheck.channel && preCheck.channel !== 'D2C') &&
          body.overrideReason === 'AGGREGATOR_NO_OTP';
        const validContactlessOverride =
          Boolean(body.contactlessDropOverride) &&
          (Boolean(preCheck.contactless_instruction?.trim()) || aggregatorNoOtpOverride);
        if (!otpMatches && !validContactlessOverride) {
          throw new AppError(
            'INVALID_DELIVERY_OTP',
            'Valid 4-digit delivery OTP is required (contactless override requires a customer drop instruction or aggregator no-OTP reason).',
            409,
          );
        }
        if (!otpMatches && validContactlessOverride && staffPinSvc) {
          staffClaims = await staffPinSvc.requireStaffRoles(request, preCheck.kitchen_id, [
            'MANAGER',
            'OWNER',
          ]);
        }
      }

      const updatedTicket = db.withTransaction((tx) => {
        const order = tx.queryOne<Parameters<OrdersService['toKdsTicketDTOFromTx']>[1]>(
          `SELECT * FROM orders WHERE id = ?`,
          [id],
        );
        if (!order) {
          throw new AppError('NOT_FOUND', 'Order not found.', 404);
        }
        assertKdsKitchenAccess(request.authUser!, order.kitchen_id);

        const allowedNext = NEXT_STAGE_MAP[order.status] ?? [];
        if (!allowedNext.includes(body.targetStatus)) {
          throw new AppError(
            'INVALID_STATE_TRANSITION',
            `Cannot transition order from ${order.status} to ${body.targetStatus}.`,
            409,
          );
        }

        if (body.targetStatus === 'PACKED_AND_SEALED' && !order.seal_photo_url) {
          throw new AppError(
            'SEAL_PHOTO_REQUIRED',
            'Tamper-proof seal photo must be uploaded before marking order PACKED_AND_SEALED.',
            409,
          );
        }

        let usedContactlessOverride = false;
        let usedOtpVerification = false;
        if (body.targetStatus === 'DELIVERED') {
          const otpMatches =
            typeof body.deliveryOtp === 'string' && body.deliveryOtp === order.delivery_otp;
          const aggregatorNoOtpOverride =
            Boolean(body.contactlessDropOverride) &&
            Boolean(order.channel && order.channel !== 'D2C') &&
            body.overrideReason === 'AGGREGATOR_NO_OTP';
          const validContactlessOverride =
            Boolean(body.contactlessDropOverride) &&
            (Boolean(order.contactless_instruction?.trim()) || aggregatorNoOtpOverride);
          if (!otpMatches && !validContactlessOverride) {
            throw new AppError(
              'INVALID_DELIVERY_OTP',
              'Valid 4-digit delivery OTP is required (contactless override requires a customer drop instruction or aggregator no-OTP reason).',
              409,
            );
          }
          usedOtpVerification = otpMatches;
          usedContactlessOverride = !otpMatches && validContactlessOverride;
        }

        const nextKdsState = KDS_TICKET_STATE_FOR_STATUS[body.targetStatus];
        const segmentState: KdsTicketState =
          body.targetStatus === 'COOKING_AT_STATION'
            ? body.segmentAction === 'READY'
              ? 'STATION_READY'
              : 'IN_PREP'
            : nextKdsState;

        let riderJson = order.rider_snapshot_json;
        if (body.targetStatus === 'RIDER_PICKED_UP' && !riderJson) {
          const pod = catalogService.getKitchenPod(order.kitchen_id);
          const defaultRider: RiderLiveSnapshot = {
            riderId: 'rdr_blr_101',
            riderNameMasked: 'Karthik M.',
            riderPhoneMasked: '+91 98••••4410',
            vehicleNumberMasked: 'KA-01-••-8842',
            lat: pod.lat,
            lng: pod.lng,
            headingDeg: 145,
            etaMinutes: 14,
            distanceRemainingMeters: 2100,
            updatedAt: nowIso,
          };
          riderJson = JSON.stringify(defaultRider);
        }

        const isDelivered = body.targetStatus === 'DELIVERED';
        const checklistJson = body.packagingChecklist
          ? JSON.stringify(body.packagingChecklist)
          : null;
        if (body.targetStatus === 'RIDER_PICKED_UP' || isDelivered) {
          opsService?.releaseRackSlotForOrderTx(tx, order.id, nowIso);
        }

        if (body.brandSegmentId) {
          tx.execute(
            `UPDATE order_brand_groups SET
              kds_ticket_state = ?,
              started_at = COALESCE(started_at, ?),
              ready_at = CASE
                WHEN ? IN ('STATION_READY', 'PACKED') THEN COALESCE(ready_at, ?)
                ELSE ready_at
              END
             WHERE id = ? AND order_id = ?`,
            [segmentState, nowIso, segmentState, nowIso, body.brandSegmentId, order.id],
          );
        } else if (body.prepStation) {
          tx.execute(
            `UPDATE order_brand_groups SET
              kds_ticket_state = ?,
              started_at = COALESCE(started_at, ?),
              ready_at = CASE
                WHEN ? IN ('STATION_READY', 'PACKED') THEN COALESCE(ready_at, ?)
                ELSE ready_at
              END
             WHERE prep_station = ? AND order_id = ?`,
            [segmentState, nowIso, segmentState, nowIso, body.prepStation, order.id],
          );
        } else {
          tx.execute(
            `UPDATE order_brand_groups SET
              kds_ticket_state = ?,
              started_at = COALESCE(started_at, ?),
              ready_at = CASE WHEN ? = 'PACKED' THEN COALESCE(ready_at, ?) ELSE ready_at END
             WHERE order_id = ?`,
            [nextKdsState, nowIso, nextKdsState, nowIso, order.id],
          );
        }

        // If every segment in this order is now STATION_READY while cooking, promote overall ticket kds_ticket_state
        let resolvedOrderKdsState = nextKdsState;
        if (body.targetStatus === 'COOKING_AT_STATION' && body.segmentAction === 'READY') {
          const notReadyCount = tx.queryOne<{ cnt: number }>(
            `SELECT COUNT(*) AS cnt FROM order_brand_groups
             WHERE order_id = ? AND kds_ticket_state NOT IN ('STATION_READY', 'PACKED')`,
            [order.id],
          );
          if ((notReadyCount?.cnt ?? 0) === 0) {
            resolvedOrderKdsState = 'STATION_READY';
          }
        }

        tx.execute(
          `UPDATE orders SET
            status = ?,
            kds_ticket_state = ?,
            rider_snapshot_json = ?,
            packaging_checklist_json = COALESCE(?, packaging_checklist_json),
            delivery_otp_verified_at = COALESCE(delivery_otp_verified_at, ?),
            delivered_at = COALESCE(delivered_at, ?),
            loyalty_settled_at = COALESCE(loyalty_settled_at, ?),
            updated_at = ?
           WHERE id = ?`,
          [
            body.targetStatus,
            resolvedOrderKdsState,
            riderJson,
            checklistJson,
            isDelivered ? nowIso : null,
            isDelivered ? nowIso : null,
            isDelivered ? nowIso : null,
            nowIso,
            order.id,
          ],
        );

        tx.execute(
          `INSERT INTO order_status_history (
            id, order_id, from_status, to_status, actor_user_id, actor_role, note, metadata_json, occurred_at
          ) VALUES (?, ?, ?, ?, ?, 'KDS_OPERATOR', ?, NULL, ?)`,
          [
            `osh_${randomUUID()}`,
            order.id,
            order.status,
            body.targetStatus,
            request.authUser!.sub,
            body.note ?? `Order moved to ${body.targetStatus}`,
            nowIso,
          ],
        );

        if (staffPinSvc) {
          staffPinSvc.recordAuditLog(tx, {
            kitchenId: order.kitchen_id,
            staffId: staffClaims?.staffId ?? request.authUser!.sub,
            staffName: staffClaims?.staffName ?? 'KDS Operator',
            staffRole: staffClaims?.role ?? 'LINE_CHEF',
            deviceId: staffClaims?.deviceId ?? null,
            actionType: usedContactlessOverride
              ? 'HANDOVER_OVERRIDE'
              : usedOtpVerification
                ? 'HANDOVER_VERIFIED'
                : 'TICKET_BUMP',
            targetType: 'ORDER',
            targetId: order.id,
            reason: usedContactlessOverride
              ? `${body.overrideReason ?? 'CONTACTLESS_DROP'}: ${body.note ?? 'Contactless handover override'}`
              : body.note ?? `${body.targetStatus}${body.segmentAction ? `:${body.segmentAction}` : ''}`,
            metadata: {
              fromStatus: order.status,
              toStatus: body.targetStatus,
              prepStation: body.prepStation ?? null,
              segmentAction: body.segmentAction ?? null,
            },
            mutationId: mutationId ? `aud_ms:${mutationId}` : null,
            occurredAt: nowIso,
          });
        }

        if (isDelivered) {
          const earnPaise = Math.floor((order.taxable_food_paise * env.LOYALTY_EARN_BPS) / 10_000);
          if (earnPaise > 0) {
            appendWalletLedgerEntry(tx, {
              userId: order.user_id,
              orderId: order.id,
              supportTicketId: null,
              bucket: 'LOYALTY_COIN',
              entryType: 'EARN',
              deltaPaise: earnPaise,
              idempotencyRef: `loyalty:${order.id}`,
              description: `5% Cashback Coins • Order #${order.order_number}`,
            });
          }
        }
        if (body.targetStatus === 'PACKED_AND_SEALED' || isDelivered) {
          opsService?.evaluateAutoSurgeTx(tx, order.kitchen_id, String(request.id), nowIso);
        }

        ordersService.emitOrderStatusOutbox(
          tx,
          order.id,
          order.status,
          body.targetStatus,
          String(request.id),
          {
            brandSegmentId: body.brandSegmentId ?? null,
            prepStation: body.prepStation ?? null,
            actorRole: 'KDS_OPERATOR',
            note: body.note ?? `Moved to ${body.targetStatus}`,
          },
        );

        const refreshed = tx.queryOne<Parameters<OrdersService['toKdsTicketDTOFromTx']>[1]>(
          `SELECT * FROM orders WHERE id = ?`,
          [id],
        )!;
        const ticketDto = ordersService.toKdsTicketDTOFromTx(tx, refreshed);

        if (body.segmentAction === 'READY') {
          appendOutboxEvent(tx, {
            eventType: 'KDS_TICKET_UPDATED',
            aggregateType: 'ORDER',
            aggregateId: order.id,
            kitchenId: order.kitchen_id,
            orderId: order.id,
            prepStation: body.prepStation ?? null,
            correlationId: String(request.id),
            payload: {
              ticket: ticketDto,
              prepStation: body.prepStation ?? null,
              mutationId: mutationId ?? null,
              actorStaffId: staffClaims?.staffId ?? request.authUser!.sub,
            },
          });
        }

        if (mutationId) {
          tx.execute(
            `INSERT OR REPLACE INTO idempotency_keys (
              id, scope, endpoint, idempotency_key, request_hash, status,
              response_status_code, response_body_json, created_at, expires_at
            ) VALUES (?, 'KDS_MILESTONE', ?, ?, ?, 'COMPLETED', 200, ?, ?, ?)`,
            [
              `idem_${randomUUID()}`,
              id,
              mutationId,
              mutationId,
              JSON.stringify({ order: ticketDto }),
              nowIso,
              new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
            ],
          );
        }

        return ticketDto;
      });

      await realtimeHub.flushOutbox();
      return reply.status(200).send({ order: updatedTicket });
    },
  );

  app.post('/v1/kds/inventory/86', { preHandler: requireKdsOperator }, async (request, reply) => {
    const parsed = KdsAuto86MutationSchema.safeParse(request.body);
    if (!parsed.success) {
      throw validationError('Invalid Auto-86 mutation payload.', parsed.error);
    }

    const body = parsed.data;
    assertKdsKitchenAccess(request.authUser!, body.kitchenId);
    catalogService.getKitchenPod(body.kitchenId);
    const staffPinSvc = opsService?.getStaffPinService();
    const hasStaffHeader = Boolean(request.headers['x-staff-action-token']);
    const staffClaims =
      staffPinSvc && (hasStaffHeader || env.NODE_ENV === 'production')
        ? await staffPinSvc.requireStaffRoles(request, body.kitchenId, ['EXPO', 'MANAGER', 'OWNER'])
        : null;

    const nowIso = new Date().toISOString();
    const availInt = body.isAvailable ? 1 : 0;
    const reason = body.isAvailable ? null : body.reason ?? 'Sold Out (Auto-86)';

    const { affectedMenuItemIds, affectedModifierOptionIds, affectedComboIds } = db.withTransaction((tx) => {
      const menuIds = new Set<string>();
      const modIds = new Set<string>();
      const comboIds = new Set<string>();

      if (body.targetType === 'MENU_ITEM') {
        const res = tx.execute(
          `UPDATE menu_items SET is_available = ?, auto86_reason = ?, auto86_updated_at = ?, updated_at = ?
           WHERE id = ? AND kitchen_id = ?`,
          [availInt, reason, nowIso, nowIso, body.targetId, body.kitchenId],
        );
        if (res.changes === 0) {
          throw new AppError('NOT_FOUND', `Menu item ${body.targetId} not found in kitchen.`, 404);
        }
        menuIds.add(body.targetId);
      } else if (body.targetType === 'MODIFIER_OPTION') {
        const res = tx.execute(
          `UPDATE modifier_options SET is_available = ?, auto86_reason = ?, auto86_updated_at = ?
           WHERE id = ?
             AND group_id IN (
               SELECT mg.id FROM modifier_groups mg
               JOIN menu_items mi ON mi.id = mg.menu_item_id
               WHERE mi.kitchen_id = ?
             )`,
          [availInt, reason, nowIso, body.targetId, body.kitchenId],
        );
        if (res.changes === 0) {
          throw new AppError('NOT_FOUND', `Modifier option ${body.targetId} not found in kitchen.`, 404);
        }
        modIds.add(body.targetId);
      } else if (body.targetType === 'COMBO_OFFER') {
        const res = tx.execute(
          `UPDATE combo_offers SET is_available = ?, auto86_reason = ?, auto86_updated_at = ?
           WHERE id = ?
             AND menu_item_id IN (SELECT id FROM menu_items WHERE kitchen_id = ?)`,
          [availInt, reason, nowIso, body.targetId, body.kitchenId],
        );
        if (res.changes === 0) {
          throw new AppError('NOT_FOUND', `Combo offer ${body.targetId} not found in kitchen.`, 404);
        }
        comboIds.add(body.targetId);
      } else {
        const matchingItems = tx.queryAll<{ id: string }>(
          `SELECT id FROM menu_items WHERE kitchen_id = ? AND ingredient_key = ?`,
          [body.kitchenId, body.targetId],
        );
        tx.execute(
          `UPDATE menu_items SET is_available = ?, auto86_reason = ?, auto86_updated_at = ?, updated_at = ?
           WHERE kitchen_id = ? AND ingredient_key = ?`,
          [availInt, reason, nowIso, nowIso, body.kitchenId, body.targetId],
        );
        for (const m of matchingItems) menuIds.add(m.id);

        const matchingMods = tx.queryAll<{ id: string }>(
          `SELECT mo.id FROM modifier_options mo
           JOIN modifier_groups mg ON mg.id = mo.group_id
           JOIN menu_items mi ON mi.id = mg.menu_item_id
           WHERE mi.kitchen_id = ? AND mo.ingredient_key = ?`,
          [body.kitchenId, body.targetId],
        );
        for (const mo of matchingMods) {
          tx.execute(
            `UPDATE modifier_options SET is_available = ?, auto86_reason = ?, auto86_updated_at = ?
             WHERE id = ?`,
            [availInt, reason, nowIso, mo.id],
          );
          modIds.add(mo.id);
        }

        const matchingCombos = tx.queryAll<{ id: string }>(
          `SELECT co.id FROM combo_offers co
           JOIN menu_items mi ON mi.id = co.menu_item_id
           WHERE mi.kitchen_id = ? AND co.ingredient_key = ?`,
          [body.kitchenId, body.targetId],
        );
        for (const c of matchingCombos) {
          tx.execute(
            `UPDATE combo_offers SET is_available = ?, auto86_reason = ?, auto86_updated_at = ?
             WHERE id = ?`,
            [availInt, reason, nowIso, c.id],
          );
          comboIds.add(c.id);
        }
      }

      if (staffPinSvc) {
        staffPinSvc.recordAuditLog(tx, {
          kitchenId: body.kitchenId,
          staffId: staffClaims?.staffId ?? request.authUser!.sub,
          staffName: staffClaims?.staffName ?? 'KDS Operator',
          staffRole: staffClaims?.role ?? 'EXPO',
          deviceId: staffClaims?.deviceId ?? null,
          actionType: 'AUTO_86_TOGGLED',
          targetType: body.targetType,
          targetId: body.targetId,
          reason: body.isAvailable ? 'Restored availability' : reason ?? 'Manual Auto-86',
          metadata: { isAvailable: body.isAvailable, affectedMenuCount: menuIds.size },
          occurredAt: nowIso,
        });
      }

      const menuList = Array.from(menuIds);
      const modList = Array.from(modIds);
      const comboList = Array.from(comboIds);

      appendOutboxEvent(tx, {
        eventType: 'INVENTORY_86_UPDATED',
        aggregateType: 'INVENTORY',
        aggregateId: body.targetId,
        kitchenId: body.kitchenId,
        correlationId: String(request.id),
        payload: {
          targetType: body.targetType,
          targetId: body.targetId,
          affectedMenuItemIds: menuList,
          affectedModifierOptionIds: modList,
          affectedComboIds: comboList,
          isAvailable: body.isAvailable,
          reason,
          auto86UpdatedAt: nowIso,
        },
      });

      return {
        affectedMenuItemIds: menuList,
        affectedModifierOptionIds: modList,
        affectedComboIds: comboList,
      };
    });

    await realtimeHub.flushOutbox();
    return reply.status(200).send({
      affectedMenuItemIds,
      affectedModifierOptionIds,
      affectedComboIds,
      isAvailable: body.isAvailable,
      auto86UpdatedAt: nowIso,
    });
  });

  app.post('/v1/kds/kitchen-load', { preHandler: requireKdsOperator }, async (request, reply) => {
    const parsed = KdsKitchenLoadMutationSchema.safeParse(request.body);
    if (!parsed.success) {
      throw validationError('Invalid kitchen load mutation payload.', parsed.error);
    }

    const body = parsed.data;
    assertKdsKitchenAccess(request.authUser!, body.kitchenId);
    catalogService.getKitchenPod(body.kitchenId);
    const nowIso = new Date().toISOString();

    const affectedBrandIds = db.withTransaction((tx) => {
      tx.execute(
        `INSERT INTO kitchen_station_loads (kitchen_id, prep_station, manual_extra_minutes, updated_by_user_id, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(kitchen_id, prep_station) DO UPDATE SET
           manual_extra_minutes = excluded.manual_extra_minutes,
           updated_by_user_id = excluded.updated_by_user_id,
           updated_at = excluded.updated_at`,
        [body.kitchenId, body.prepStation, body.manualExtraMinutes, request.authUser!.sub, nowIso],
      );

      const brands = tx.queryAll<{ id: string }>(
        `SELECT id FROM virtual_brands WHERE kitchen_id = ? AND prep_station = ?`,
        [body.kitchenId, body.prepStation],
      );
      return brands.map((b) => b.id);
    });

    const eta = catalogService.getStationEta(body.kitchenId, body.prepStation);
    db.withTransaction((tx) => {
      appendOutboxEvent(tx, {
        eventType: 'KITCHEN_ETA_UPDATED',
        aggregateType: 'KITCHEN_LOAD',
        aggregateId: body.prepStation,
        kitchenId: body.kitchenId,
        prepStation: body.prepStation,
        correlationId: String(request.id),
        payload: {
          prepStation: body.prepStation,
          affectedBrandIds,
          dynamicEtaMinutes: eta.dynamicEtaMinutes,
          etaRangeMinutes: eta.etaRangeMinutes,
          stationLoadLevel: eta.stationLoadLevel,
          isHighLoad: eta.isHighLoad,
          highLoadExtraMinutes: eta.highLoadExtraMinutes,
        },
      });
    });

    await realtimeHub.flushOutbox();
    return reply.status(200).send({
      prepStation: body.prepStation,
      dynamicEtaMinutes: eta.dynamicEtaMinutes,
      isHighLoad: eta.isHighLoad,
      affectedBrandIds,
    });
  });

  app.post(
    '/v1/kds/orders/:id/rider-ping',
    { preHandler: requireKdsOperator },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = KdsRiderPingMutationSchema.safeParse(request.body);
      if (!parsed.success) {
        throw validationError('Invalid rider ping payload.', parsed.error);
      }

      const order = db.queryOne<{
        id: string;
        kitchen_id: string;
        user_id: string;
        status: OrderStatus;
        rider_snapshot_json: string | null;
      }>(
        `SELECT id, kitchen_id, user_id, status, rider_snapshot_json FROM orders WHERE id = ?`,
        [id],
      );
      if (!order) {
        throw new AppError('NOT_FOUND', 'Order not found.', 404);
      }
      assertKdsKitchenAccess(request.authUser!, order.kitchen_id);
      if (order.status !== 'RIDER_PICKED_UP' && order.status !== 'ARRIVING') {
        throw new AppError(
          'INVALID_STATE_TRANSITION',
          'Rider pings are only allowed after RIDER_PICKED_UP.',
          409,
        );
      }

      const existing = order.rider_snapshot_json
        ? (JSON.parse(order.rider_snapshot_json) as RiderLiveSnapshot)
        : null;
      const nowIso = new Date().toISOString();
      const riderSnapshot: RiderLiveSnapshot = {
        riderId: parsed.data.riderId,
        riderNameMasked: existing?.riderNameMasked ?? 'Karthik M.',
        riderPhoneMasked: existing?.riderPhoneMasked ?? '+91 98••••4410',
        vehicleNumberMasked: existing?.vehicleNumberMasked ?? 'KA-01-••-8842',
        lat: parsed.data.lat,
        lng: parsed.data.lng,
        headingDeg: parsed.data.headingDeg,
        etaMinutes: parsed.data.etaMinutes,
        distanceRemainingMeters: parsed.data.distanceRemainingMeters,
        updatedAt: nowIso,
      };

      db.withTransaction((tx) => {
        tx.execute(
          `UPDATE orders SET rider_snapshot_json = ?, updated_at = ? WHERE id = ?`,
          [JSON.stringify(riderSnapshot), nowIso, order.id],
        );
        opsService?.evaluateGeofenceHotFireTx(tx, {
          orderId: order.id,
          etaMinutes: parsed.data.etaMinutes,
          distanceMeters: parsed.data.distanceRemainingMeters,
          correlationId: String(request.id),
        });
        appendOutboxEvent(tx, {
          eventType: 'RIDER_LOCATION_UPDATED',
          aggregateType: 'ORDER',
          aggregateId: order.id,
          kitchenId: order.kitchen_id,
          orderId: order.id,
          userId: order.user_id,
          correlationId: String(request.id),
          payload: {
            orderId: order.id,
            riderSnapshot,
          },
        });
      });

      await realtimeHub.flushOutbox();
      return reply.status(200).send({ orderId: order.id, riderSnapshot });
    },
  );

  app.post(
    '/v1/kds/orders/fire-scheduled',
    { preHandler: requireKdsOperator },
    async (request, reply) => {
      const parsed = KdsFireScheduledBodySchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw new AppError('VALIDATION_ERROR', 'Invalid fire-scheduled payload.', 422);
      }

      const simAllowed = env.ENABLE_DEV_SIMULATOR && env.NODE_ENV !== 'production';
      if (parsed.data.simulateNowIso && !simAllowed) {
        throw new AppError(
          'FORBIDDEN',
          'Time simulation overrides are disabled in production.',
          403,
        );
      }

      const kitchenId = parsed.data.kitchenId || request.authUser!.assignedKitchenId || 'kitchen_blr_01';
      assertKdsKitchenAccess(request.authUser!, kitchenId);
      const staffPinSvc = opsService?.getStaffPinService();
      if (parsed.data.forceOrderId && staffPinSvc && (Boolean(request.headers['x-staff-action-token']) || env.NODE_ENV === 'production')) {
        await staffPinSvc.requireStaffRoles(request, kitchenId, ['MANAGER', 'OWNER']);
      }
      const effectiveNowIso = parsed.data.simulateNowIso || new Date().toISOString();
      const actualNowIso = new Date().toISOString();

      const dueOrders = parsed.data.forceOrderId
        ? db.queryAll<Parameters<OrdersService['toKdsTicketDTOFromTx']>[1]>(
            `SELECT * FROM orders WHERE id = ? AND kitchen_id = ? AND status = 'SCHEDULED_HELD'`,
            [parsed.data.forceOrderId, kitchenId],
          )
        : db.queryAll<Parameters<OrdersService['toKdsTicketDTOFromTx']>[1]>(
            `SELECT * FROM orders
             WHERE kitchen_id = ? AND status = 'SCHEDULED_HELD' AND fire_at IS NOT NULL AND fire_at <= ?`,
            [kitchenId, effectiveNowIso],
          );

      if (dueOrders.length === 0) {
        return reply.status(200).send({ firedCount: 0, firedOrderIds: [] });
      }

      const firedOrderIds: string[] = [];
      db.withTransaction((tx) => {
        const tickets: KdsStationTicketDTO[] = [];
        for (const ord of dueOrders) {
          tx.execute(
            `UPDATE orders SET
              status = 'ORDER_ACCEPTED', hold_status = 'FIRED_TO_KDS', kds_ticket_state = 'QUEUED',
              updated_at = ?
             WHERE id = ?`,
            [actualNowIso, ord.id],
          );
          tx.execute(
            `UPDATE order_brand_groups SET kds_ticket_state = 'QUEUED' WHERE order_id = ?`,
            [ord.id],
          );
          tx.execute(
            `INSERT INTO order_status_history (
              id, order_id, from_status, to_status, actor_user_id, actor_role, note, metadata_json, occurred_at
            ) VALUES (?, ?, 'SCHEDULED_HELD', 'ORDER_ACCEPTED', ?, 'KDS_OPERATOR', 'Scheduled hold-and-fire window reached', NULL, ?)`,
            [`osh_${randomUUID()}`, ord.id, request.authUser!.sub, actualNowIso],
          );

          opsService?.onOrderEnteredKitchenTx(tx, {
            orderId: ord.id,
            kitchenId: ord.kitchen_id,
            correlationId: String(request.id),
            nowIso: actualNowIso,
          });

          ordersService.emitOrderStatusOutbox(
            tx,
            ord.id,
            'SCHEDULED_HELD',
            'ORDER_ACCEPTED',
            String(request.id),
            {
              actorRole: 'KDS_OPERATOR',
              note: 'Fired to kitchen stations per scheduled slot',
            },
          );

          const refreshed = tx.queryOne<Parameters<OrdersService['toKdsTicketDTOFromTx']>[1]>(
            `SELECT * FROM orders WHERE id = ?`,
            [ord.id],
          )!;
          tickets.push(ordersService.toKdsTicketDTOFromTx(tx, refreshed));
          firedOrderIds.push(ord.id);
        }

        appendOutboxEvent(tx, {
          eventType: 'KDS_SCHEDULED_FIRED',
          aggregateType: 'KITCHEN_POD',
          aggregateId: kitchenId,
          kitchenId,
          correlationId: String(request.id),
          payload: {
            firedOrderIds,
            firedAt: actualNowIso,
            tickets,
          },
        });
      });

      await realtimeHub.flushOutbox();
      return reply.status(200).send({
        firedCount: firedOrderIds.length,
        firedOrderIds,
      });
    },
  );
}
