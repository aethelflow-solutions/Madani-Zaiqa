import { randomUUID } from 'node:crypto';
import {
  type CreatePrintJobBody,
  type KdsAnalyticsSummary,
  type KdsHotFireBody,
  type KdsKitchenPauseBody,
  type KdsPrintJob,
  type KdsPrinterConfig,
  type KdsRackAssignBody,
  type KdsRackSlot,
  type KdsRecallBody,
  type KdsStaffRole,
  type KdsStationTicketDTO,
  type KdsSyncDeltaResponse,
  type KitchenPauseState,
  type ManualPosOrderBody,
  type Order,
  type OrderChannel,
  type OrderStatus,
  type PackagingChecklistItem,
  type PrepStation,
  type RealtimeEventEnvelope,
  calculateGstBreakdown,
  normalizeIndianPhone,
} from '@kitchenroof/shared-contracts';
import type { DbClient } from '../../db/client.js';
import { canonicalJsonStringify, generateNumericOtp, sha256Hex } from '../../lib/crypto.js';
import { AppError } from '../../lib/errors.js';
import type { MetricsRegistry } from '../../lib/metrics.js';
import type { CatalogService } from '../catalog/catalog.service.js';
import type { OrdersService } from '../orders/orders.service.js';
import type { PricingService } from '../pricing/pricing.service.js';
import { appendOutboxEvent, type RealtimeHub } from '../realtime/realtime.hub.js';
import type { BomService } from './bom.service.js';
import type { StaffActionClaims, StaffPinService } from './staff-pin.service.js';

interface KitchenPodOpsRow {
  id: string;
  base_prep_minutes: number;
  high_load_ticket_threshold: number;
  high_load_extra_minutes: number;
  lat: number;
  lng: number;
  city: string;
  is_paused: number;
  paused_at: string | null;
  pause_resume_at: string | null;
  pause_reason: string | null;
  paused_by_staff_id: string | null;
  auto_surge_active: number;
  auto_surge_extra_minutes: number;
  auto_surge_triggered_at: string | null;
}

interface RackSlotRow {
  id: string;
  kitchen_id: string;
  slot_code: string;
  zone_type: 'HEATED' | 'AMBIENT';
  occupied_order_id: string | null;
  occupied_order_number?: string | null;
  assigned_by_staff_id: string | null;
  assigned_at: string | null;
}

interface PrinterRow {
  id: string;
  kitchen_id: string;
  name: string;
  role: 'STATION_KOT' | 'EXPO_STICKER' | 'BACKUP_KOT';
  prep_station: PrepStation | null;
  transport: 'LAN_TCP_9100' | 'BT_SPP' | 'BT_BLE' | 'SIMULATOR';
  ip_address: string | null;
  tcp_port: number;
  bluetooth_mac: string | null;
  paper_width_mm: 80 | 58;
  is_default: number;
  is_enabled: number;
  last_probe_status: 'ONLINE' | 'OFFLINE' | 'PAPER_OUT' | 'COVER_OPEN' | 'UNKNOWN';
  last_probed_at: string | null;
}

interface PrintJobRow {
  id: string;
  kitchen_id: string;
  order_id: string;
  printer_id: string;
  job_type: 'KOT_80MM' | 'BRAND_STICKER_58MM' | 'EXPO_RECEIPT_80MM' | 'TEST_PAGE';
  print_attempt_generation: number;
  print_job_key: string;
  status: 'QUEUED' | 'PRINTING' | 'PRINTED' | 'FAILED';
  attempts: number;
  last_error: string | null;
  payload_base64: string | null;
  created_at: string;
  printed_at: string | null;
}

const ALL_PREP_STATIONS: PrepStation[] = [
  'STATION_DUM_TANDOOR',
  'STATION_GRILL_FRY',
  'STATION_WOK',
  'STATION_COLD_DESSERT',
  'STATION_PACKING',
];

const RECALL_MAX_MS = 5 * 60 * 1000;
const SURGE_HYSTERESIS_MS = 5 * 60 * 1000;

export class OpsService {
  constructor(
    private readonly db: DbClient,
    private readonly catalogService: CatalogService,
    private readonly pricingService: PricingService,
    private readonly ordersService: OrdersService,
    private readonly bomService: BomService,
    private readonly staffPinService: StaffPinService,
    private readonly realtimeHub: RealtimeHub,
    private readonly metrics: MetricsRegistry,
  ) {}

  /** Shared hook called inside TX whenever any order (D2C, Scheduled Fire, POS, Aggregator) enters ORDER_ACCEPTED. */
  public onOrderEnteredKitchenTx(
    tx: DbClient,
    params: {
      orderId: string;
      kitchenId: string;
      correlationId: string;
      actorStaffId?: string | null;
      nowIso?: string;
    },
  ): void {
    this.bomService.deductOrderBomTx(tx, params);
    this.evaluateAutoSurgeTx(tx, params.kitchenId, params.correlationId, params.nowIso);
  }

  public reverseOrderBomTx(
    tx: DbClient,
    params: {
      orderId: string;
      kitchenId: string;
      correlationId: string;
      reason: string;
      actorStaffId?: string | null;
      nowIso?: string;
    },
  ): { restoredMenuItemIds: string[] } {
    return this.bomService.reverseOrderBomTx(tx, params);
  }

  public getStaffPinService(): StaffPinService {
    return this.staffPinService;
  }

  public recordKioskAudit(
    staff: StaffActionClaims,
    params: { kitchenId: string; active: boolean; reason?: string },
  ): string {
    return this.staffPinService.recordAuditLog(this.db, {
      kitchenId: params.kitchenId,
      staffId: staff.staffId,
      staffName: staff.staffName,
      staffRole: staff.role,
      deviceId: staff.deviceId,
      actionType: 'KIOSK_EXIT',
      targetType: 'TERMINAL_KIOSK',
      targetId: params.kitchenId,
      reason: params.reason ?? (params.active ? 'Kiosk mode locked' : 'Kiosk mode unlocked by Manager'),
    });
  }

  public getOrderKitchenId(orderId: string): string | null {
    return (
      this.db.queryOne<{ kitchen_id: string }>(`SELECT kitchen_id FROM orders WHERE id = ?`, [orderId])
        ?.kitchen_id ?? null
    );
  }

  public assertKitchenAcceptingOrders(txOrDb: DbClient, kitchenId: string): void {
    const pod = txOrDb.queryOne<KitchenPodOpsRow>(
      `SELECT * FROM kitchen_pods WHERE id = ? AND is_active = 1`,
      [kitchenId],
    );
    if (!pod) {
      throw new AppError('NOT_FOUND', `Kitchen pod ${kitchenId} not found.`, 404);
    }
    if (pod.is_paused === 1) {
      const nowMs = Date.now();
      if (pod.pause_resume_at && Date.parse(pod.pause_resume_at) <= nowMs) {
        txOrDb.execute(
          `UPDATE kitchen_pods SET is_paused = 0, paused_at = NULL, pause_resume_at = NULL, pause_reason = NULL WHERE id = ?`,
          [kitchenId],
        );
        return;
      }
      throw new AppError(
        'KITCHEN_PAUSED',
        pod.pause_reason
          ? `Kitchen is temporarily paused: ${pod.pause_reason}`
          : 'Kitchen is temporarily paused due to peak rush.',
        409,
        {
          details: { resumeAt: pod.pause_resume_at },
        },
      );
    }
  }

  public getPauseState(kitchenId: string): KitchenPauseState {
    const pod = this.db.queryOne<KitchenPodOpsRow>(
      `SELECT * FROM kitchen_pods WHERE id = ? AND is_active = 1`,
      [kitchenId],
    );
    if (!pod) {
      throw new AppError('NOT_FOUND', `Kitchen pod ${kitchenId} not found.`, 404);
    }
    const pausedItems = this.db.queryAll<{ id: string }>(
      `SELECT id FROM menu_items WHERE kitchen_id = ? AND surge_paused = 1`,
      [kitchenId],
    );
    const activePause =
      pod.is_paused === 1 &&
      (!pod.pause_resume_at || Date.parse(pod.pause_resume_at) > Date.now());

    return {
      kitchenId: pod.id,
      isPaused: activePause,
      pausedAt: activePause ? pod.paused_at : null,
      resumeAt: activePause ? pod.pause_resume_at : null,
      reason: activePause ? pod.pause_reason : null,
      pausedByStaffId: activePause ? pod.paused_by_staff_id : null,
      isAutoSurgeActive: pod.auto_surge_active === 1,
      activeSurgeExtraMinutes: pod.auto_surge_extra_minutes,
      surgePausedItemIds: pausedItems.map((p) => p.id),
    };
  }

  public async setKitchenPause(
    body: KdsKitchenPauseBody,
    staff: StaffActionClaims,
    correlationId: string,
  ): Promise<KitchenPauseState> {
    this.catalogService.getKitchenPod(body.kitchenId);
    const nowIso = new Date().toISOString();
    const resumeAt = body.isPaused
      ? new Date(Date.now() + body.pauseMinutes * 60 * 1000).toISOString()
      : null;

    this.db.withTransaction((tx) => {
      tx.execute(
        `UPDATE kitchen_pods
         SET is_paused = ?,
             paused_at = ?,
             pause_resume_at = ?,
             pause_reason = ?,
             paused_by_staff_id = ?
         WHERE id = ?`,
        [
          body.isPaused ? 1 : 0,
          body.isPaused ? nowIso : null,
          resumeAt,
          body.isPaused ? body.reason ?? 'Temporary rush pause' : null,
          body.isPaused ? staff.staffId : null,
          body.kitchenId,
        ],
      );

      this.staffPinService.recordAuditLog(tx, {
        kitchenId: body.kitchenId,
        staffId: staff.staffId,
        staffName: staff.staffName,
        staffRole: staff.role,
        deviceId: staff.deviceId,
        actionType: 'KITCHEN_PAUSE_TOGGLED',
        targetType: 'KITCHEN_POD',
        targetId: body.kitchenId,
        reason: body.isPaused
          ? `Paused for ${body.pauseMinutes}m: ${body.reason ?? 'Emergency pause'}`
          : 'Kitchen resumed by operator',
        metadata: { notifyAggregators: body.notifyAggregators, resumeAt },
        occurredAt: nowIso,
      });

      const state = this.readPauseStateInTx(tx, body.kitchenId);
      appendOutboxEvent(tx, {
        eventType: 'KITCHEN_PAUSE_UPDATED',
        aggregateType: 'KITCHEN_POD',
        aggregateId: body.kitchenId,
        kitchenId: body.kitchenId,
        correlationId,
        payload: state,
      });
    });

    await this.realtimeHub.flushOutbox();
    return this.getPauseState(body.kitchenId);
  }

  public evaluateAutoSurgeTx(
    tx: DbClient,
    kitchenId: string,
    correlationId: string,
    nowIso = new Date().toISOString(),
  ): void {
    const pod = tx.queryOne<KitchenPodOpsRow>(
      `SELECT * FROM kitchen_pods WHERE id = ?`,
      [kitchenId],
    );
    if (!pod) {
      return;
    }

    const activeRow = tx.queryOne<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM orders
       WHERE kitchen_id = ? AND status IN ('ORDER_ACCEPTED', 'COOKING_AT_STATION')`,
      [kitchenId],
    );
    const activeCount = activeRow?.cnt ?? 0;

    if (activeCount >= pod.high_load_ticket_threshold && pod.auto_surge_active === 0) {
      const surgeExtra = Math.max(10, pod.high_load_extra_minutes);
      tx.execute(
        `UPDATE kitchen_pods
         SET auto_surge_active = 1, auto_surge_extra_minutes = ?, auto_surge_triggered_at = ?
         WHERE id = ?`,
        [surgeExtra, nowIso, kitchenId],
      );

      const slowItems = tx.queryAll<{ id: string }>(
        `SELECT id FROM menu_items WHERE kitchen_id = ? AND slow_cook = 1 AND is_available = 1`,
        [kitchenId],
      );
      const pausedIds = slowItems.map((s) => s.id);
      if (pausedIds.length > 0) {
        tx.execute(
          `UPDATE menu_items
           SET is_available = 0, surge_paused = 1, auto86_reason = ?, auto86_updated_at = ?, updated_at = ?
           WHERE kitchen_id = ? AND slow_cook = 1 AND is_available = 1`,
          ['Paused during Kitchen Surge (+10m)', nowIso, nowIso, kitchenId],
        );
        appendOutboxEvent(tx, {
          eventType: 'INVENTORY_86_UPDATED',
          aggregateType: 'INVENTORY',
          aggregateId: 'auto_surge',
          kitchenId,
          correlationId,
          payload: {
            targetType: 'INGREDIENT_KEY',
            targetId: 'auto_surge_slow_cook',
            affectedMenuItemIds: pausedIds,
            affectedModifierOptionIds: [],
            affectedComboIds: [],
            isAvailable: false,
            reason: 'Paused during Kitchen Surge (+10m)',
            auto86UpdatedAt: nowIso,
          },
        });
      }

      const brands = tx.queryAll<{ id: string; prep_station: PrepStation }>(
        `SELECT id, prep_station FROM virtual_brands WHERE kitchen_id = ?`,
        [kitchenId],
      );
      for (const b of brands) {
        const dynamicEta = pod.base_prep_minutes + surgeExtra + 8;
        appendOutboxEvent(tx, {
          eventType: 'KITCHEN_ETA_UPDATED',
          aggregateType: 'KITCHEN_LOAD',
          aggregateId: b.prep_station,
          kitchenId,
          prepStation: b.prep_station,
          correlationId,
          payload: {
            prepStation: b.prep_station,
            affectedBrandIds: [b.id],
            dynamicEtaMinutes: dynamicEta,
            etaRangeMinutes: { min: Math.max(12, dynamicEta - 3), max: dynamicEta + 5 },
            stationLoadLevel: 'HIGH_DEMAND',
            isHighLoad: true,
            highLoadExtraMinutes: surgeExtra,
          },
        });
      }

      this.staffPinService.recordAuditLog(tx, {
        kitchenId,
        staffName: 'Auto-Surge Engine',
        staffRole: 'SYSTEM',
        actionType: 'AUTO_SURGE_TRIGGERED',
        targetType: 'KITCHEN_POD',
        targetId: kitchenId,
        reason: `Active queue (${activeCount}) >= threshold (${pod.high_load_ticket_threshold})`,
        metadata: { pausedSlowCookIds: pausedIds, extraMinutes: surgeExtra },
        occurredAt: nowIso,
      });

      appendOutboxEvent(tx, {
        eventType: 'KITCHEN_PAUSE_UPDATED',
        aggregateType: 'KITCHEN_POD',
        aggregateId: kitchenId,
        kitchenId,
        correlationId,
        payload: this.readPauseStateInTx(tx, kitchenId),
      });
      return;
    }

    const recoveryThreshold = Math.max(0, pod.high_load_ticket_threshold - 3);
    const surgeElapsedMs = pod.auto_surge_triggered_at
      ? Date.parse(nowIso) - Date.parse(pod.auto_surge_triggered_at)
      : SURGE_HYSTERESIS_MS;

    if (
      pod.auto_surge_active === 1 &&
      activeCount <= recoveryThreshold &&
      surgeElapsedMs >= SURGE_HYSTERESIS_MS
    ) {
      tx.execute(
        `UPDATE kitchen_pods
         SET auto_surge_active = 0, auto_surge_extra_minutes = 0, auto_surge_triggered_at = NULL
         WHERE id = ?`,
        [kitchenId],
      );

      const pausedRows = tx.queryAll<{ id: string }>(
        `SELECT id FROM menu_items WHERE kitchen_id = ? AND surge_paused = 1`,
        [kitchenId],
      );
      const restoredIds: string[] = [];
      for (const item of pausedRows) {
        const bomDepleted = tx.queryOne<{ cnt: number }>(
          `SELECT COUNT(*) AS cnt FROM menu_item_recipes r
           JOIN bom_ingredients b ON b.id = r.ingredient_id
           WHERE r.menu_item_id = ? AND r.modifier_option_id IS NULL
             AND b.current_stock_milli <= b.auto86_threshold_milli`,
          [item.id],
        );
        if ((bomDepleted?.cnt ?? 0) === 0) {
          tx.execute(
            `UPDATE menu_items SET is_available = 1, surge_paused = 0, auto86_reason = NULL, auto86_updated_at = ?, updated_at = ?
             WHERE id = ?`,
            [nowIso, nowIso, item.id],
          );
          restoredIds.push(item.id);
        } else {
          tx.execute(`UPDATE menu_items SET surge_paused = 0 WHERE id = ?`, [item.id]);
        }
      }

      if (restoredIds.length > 0) {
        appendOutboxEvent(tx, {
          eventType: 'INVENTORY_86_UPDATED',
          aggregateType: 'INVENTORY',
          aggregateId: 'auto_surge_recover',
          kitchenId,
          correlationId,
          payload: {
            targetType: 'INGREDIENT_KEY',
            targetId: 'auto_surge_slow_cook',
            affectedMenuItemIds: restoredIds,
            affectedModifierOptionIds: [],
            affectedComboIds: [],
            isAvailable: true,
            reason: null,
            auto86UpdatedAt: nowIso,
          },
        });
      }

      const recoverBrands = tx.queryAll<{ id: string; prep_station: PrepStation }>(
        `SELECT id, prep_station FROM virtual_brands WHERE kitchen_id = ?`,
        [kitchenId],
      );
      const recoveryLoadLevel = activeCount >= 4 ? 'BUSY' : 'NORMAL';
      for (const b of recoverBrands) {
        const dynamicEta = pod.base_prep_minutes + 8;
        appendOutboxEvent(tx, {
          eventType: 'KITCHEN_ETA_UPDATED',
          aggregateType: 'KITCHEN_LOAD',
          aggregateId: b.prep_station,
          kitchenId,
          prepStation: b.prep_station,
          correlationId,
          payload: {
            prepStation: b.prep_station,
            affectedBrandIds: [b.id],
            dynamicEtaMinutes: dynamicEta,
            etaRangeMinutes: { min: Math.max(12, dynamicEta - 3), max: dynamicEta + 5 },
            stationLoadLevel: recoveryLoadLevel,
            isHighLoad: false,
            highLoadExtraMinutes: 0,
          },
        });
      }

      appendOutboxEvent(tx, {
        eventType: 'KITCHEN_PAUSE_UPDATED',
        aggregateType: 'KITCHEN_POD',
        aggregateId: kitchenId,
        kitchenId,
        correlationId,
        payload: this.readPauseStateInTx(tx, kitchenId),
      });
    }
  }

  public async recallOrder(
    orderId: string,
    body: KdsRecallBody,
    operatorKitchenId: string | null,
    staff: StaffActionClaims | null,
    actorUserId: string,
    correlationId: string,
  ): Promise<{ ticket: KdsStationTicketDTO; auditLogId: string }> {
    if (body.mutationId) {
      const existingIdem = this.db.queryOne<{ response_body_json: string }>(
        `SELECT response_body_json FROM idempotency_keys
         WHERE scope = 'KDS_RECALL' AND endpoint = ? AND idempotency_key = ? AND status = 'COMPLETED'`,
        [orderId, body.mutationId],
      );
      if (existingIdem?.response_body_json) {
        return JSON.parse(existingIdem.response_body_json) as {
          ticket: KdsStationTicketDTO;
          auditLogId: string;
        };
      }
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    const result = this.db.withTransaction((tx) => {
      const order = tx.queryOne<
        Parameters<OrdersService['toKdsTicketDTOFromTx']>[1] & {
          kds_ticket_state: string;
        }
      >(`SELECT * FROM orders WHERE id = ?`, [orderId]);
      if (!order) {
        throw new AppError('NOT_FOUND', 'Order not found.', 404);
      }
      if (!operatorKitchenId || order.kitchen_id !== operatorKitchenId) {
        throw new AppError('FORBIDDEN', 'Operator not authorized for this kitchen.', 403);
      }
      if (
        order.status === 'PENDING_PAYMENT' ||
        order.status === 'PAYMENT_FAILED' ||
        order.status === 'ORDER_ACCEPTED' ||
        order.status === 'CANCELLED' ||
        order.status === 'REFUNDED' ||
        order.status === 'DELIVERED' ||
        order.status === 'RIDER_PICKED_UP' ||
        order.status === 'ARRIVING'
      ) {
        throw new AppError(
          'INVALID_STATE_TRANSITION',
          `Order in ${order.status} cannot be recalled back to kitchen line.`,
          409,
        );
      }

      const startedRow = tx.queryOne<{ first_started: string | null }>(
        `SELECT MIN(started_at) AS first_started FROM order_brand_groups WHERE order_id = ? AND started_at IS NOT NULL`,
        [order.id],
      );
      const anchorIso = startedRow?.first_started ?? order.created_at;
      const elapsedMs = nowMs - Date.parse(anchorIso);
      const isPrivileged = staff?.role === 'MANAGER' || staff?.role === 'OWNER';
      if ((order.status === 'PACKED_AND_SEALED' || elapsedMs > RECALL_MAX_MS) && !isPrivileged) {
        throw new AppError(
          'RECALL_WINDOW_EXPIRED',
          '5-minute recall window expired or order already sealed; Manager/Owner PIN required.',
          409,
        );
      }

      const previousKdsState = order.kds_ticket_state as 'QUEUED' | 'IN_PREP' | 'STATION_READY' | 'PACKED';
      const prevStatus = order.status;

      // Release rack slot if one was claimed
      this.releaseRackSlotForOrderTx(tx, order.id, nowIso);

      tx.execute(
        `UPDATE orders
         SET status = 'COOKING_AT_STATION',
             kds_ticket_state = 'IN_PREP',
             rack_slot = NULL,
             seal_code = CASE WHEN ? = 'PACKED_AND_SEALED' THEN NULL ELSE seal_code END,
             seal_photo_url = CASE WHEN ? = 'PACKED_AND_SEALED' THEN NULL ELSE seal_photo_url END,
             seal_notes = CASE WHEN ? = 'PACKED_AND_SEALED' THEN NULL ELSE seal_notes END,
             sealed_at = CASE WHEN ? = 'PACKED_AND_SEALED' THEN NULL ELSE sealed_at END,
             sealed_by_operator_id = CASE WHEN ? = 'PACKED_AND_SEALED' THEN NULL ELSE sealed_by_operator_id END,
             recalled_at = ?,
             recall_reason = ?,
             updated_at = ?
         WHERE id = ?`,
        [prevStatus, prevStatus, prevStatus, prevStatus, prevStatus, nowIso, body.reason, nowIso, order.id],
      );

      if (body.brandSegmentId) {
        tx.execute(
          `UPDATE order_brand_groups SET kds_ticket_state = 'IN_PREP', ready_at = NULL WHERE id = ? AND order_id = ?`,
          [body.brandSegmentId, order.id],
        );
      } else if (body.prepStation) {
        tx.execute(
          `UPDATE order_brand_groups SET kds_ticket_state = 'IN_PREP', ready_at = NULL WHERE prep_station = ? AND order_id = ?`,
          [body.prepStation, order.id],
        );
      } else {
        tx.execute(
          `UPDATE order_brand_groups SET kds_ticket_state = 'IN_PREP', ready_at = NULL WHERE order_id = ?`,
          [order.id],
        );
      }

      tx.execute(
        `INSERT INTO order_status_history (
          id, order_id, from_status, to_status, actor_user_id, actor_role, note, metadata_json, occurred_at
        ) VALUES (?, ?, ?, 'COOKING_AT_STATION', ?, 'KDS_OPERATOR', ?, NULL, ?)`,
        [`osh_${randomUUID()}`, order.id, prevStatus, actorUserId, `Recalled: ${body.reason}`, nowIso],
      );

      const auditLogId = this.staffPinService.recordAuditLog(tx, {
        kitchenId: order.kitchen_id,
        staffId: staff?.staffId ?? actorUserId,
        staffName: staff?.staffName ?? 'KDS Operator',
        staffRole: staff?.role ?? 'LINE_CHEF',
        deviceId: staff?.deviceId ?? null,
        actionType: 'TICKET_RECALL',
        targetType: 'ORDER',
        targetId: order.id,
        reason: body.reason,
        metadata: { previousStatus: prevStatus, previousKdsState, prepStation: body.prepStation ?? null },
        mutationId: body.mutationId ? `aud_rcl:${body.mutationId}` : null,
        occurredAt: nowIso,
      });

      this.ordersService.emitOrderStatusOutbox(
        tx,
        order.id,
        prevStatus,
        'COOKING_AT_STATION',
        correlationId,
        {
          brandSegmentId: body.brandSegmentId ?? null,
          prepStation: body.prepStation ?? null,
          actorRole: 'KDS_OPERATOR',
          note: `Recalled to kitchen: ${body.reason}`,
        },
      );

      const refreshed = tx.queryOne<Parameters<OrdersService['toKdsTicketDTOFromTx']>[1]>(
        `SELECT * FROM orders WHERE id = ?`,
        [order.id],
      )!;
      const ticket = this.ordersService.toKdsTicketDTOFromTx(tx, refreshed);

      appendOutboxEvent(tx, {
        eventType: 'KDS_TICKET_RECALLED',
        aggregateType: 'ORDER',
        aggregateId: order.id,
        kitchenId: order.kitchen_id,
        orderId: order.id,
        prepStation: body.prepStation ?? null,
        correlationId,
        payload: {
          ticket,
          recalledFromState: previousKdsState,
          prepStation: body.prepStation ?? null,
          reason: body.reason,
          actorStaffId: staff?.staffId ?? null,
          occurredAt: nowIso,
        },
      });

      if (body.mutationId) {
        tx.execute(
          `INSERT OR REPLACE INTO idempotency_keys (
            id, scope, endpoint, idempotency_key, request_hash, status,
            response_status_code, response_body_json, created_at, expires_at
          ) VALUES (?, 'KDS_RECALL', ?, ?, ?, 'COMPLETED', 200, ?, ?, ?)`,
          [
            `idem_${randomUUID()}`,
            order.id,
            body.mutationId,
            sha256Hex(canonicalJsonStringify(body)),
            JSON.stringify({ ticket, auditLogId }),
            nowIso,
            new Date(nowMs + 24 * 3600 * 1000).toISOString(),
          ],
        );
      }

      return { ticket, auditLogId };
    });

    await this.realtimeHub.flushOutbox();
    return result;
  }

  public listRackSlots(kitchenId: string): KdsRackSlot[] {
    const rows = this.db.queryAll<RackSlotRow>(
      `SELECT rs.*, o.order_number AS occupied_order_number
       FROM rack_slots rs
       LEFT JOIN orders o ON o.id = rs.occupied_order_id
       WHERE rs.kitchen_id = ?
       ORDER BY rs.zone_type DESC, rs.slot_code ASC`,
      [kitchenId],
    );
    return rows.map((r) => ({
      slotCode: r.slot_code,
      kitchenId: r.kitchen_id,
      zoneType: r.zone_type,
      occupiedOrderId: r.occupied_order_id,
      occupiedOrderNumber: r.occupied_order_number ?? null,
      assignedAt: r.assigned_at,
    }));
  }

  public async assignRackSlot(
    orderId: string,
    body: KdsRackAssignBody,
    staff: StaffActionClaims,
    correlationId: string,
  ): Promise<{ orderId: string; rackSlot: string | null; slot: KdsRackSlot }> {
    const nowIso = new Date().toISOString();
    const out = this.db.withTransaction((tx) => {
      const order = tx.queryOne<Parameters<OrdersService['toKdsTicketDTOFromTx']>[1]>(
        `SELECT * FROM orders WHERE id = ?`,
        [orderId],
      );
      if (!order) {
        throw new AppError('NOT_FOUND', 'Order not found.', 404);
      }
      if (order.kitchen_id !== body.kitchenId) {
        throw new AppError('FORBIDDEN', 'Order does not belong to requested kitchen.', 403);
      }

      const slot = tx.queryOne<RackSlotRow>(
        `SELECT * FROM rack_slots WHERE kitchen_id = ? AND slot_code = ?`,
        [body.kitchenId, body.rackSlotCode],
      );
      if (!slot) {
        throw new AppError('NOT_FOUND', `Rack slot ${body.rackSlotCode} not found.`, 404);
      }

      if (body.action === 'RELEASE') {
        tx.execute(
          `UPDATE rack_slots SET occupied_order_id = NULL, assigned_by_staff_id = NULL, assigned_at = NULL, updated_at = ?
           WHERE id = ? AND occupied_order_id = ?`,
          [nowIso, slot.id, orderId],
        );
        tx.execute(`UPDATE orders SET rack_slot = NULL, updated_at = ? WHERE id = ?`, [nowIso, orderId]);
      } else {
        if (slot.occupied_order_id && slot.occupied_order_id !== orderId) {
          throw new AppError(
            'RACK_SLOT_OCCUPIED',
            `Rack ${body.rackSlotCode} is currently holding another order.`,
            409,
          );
        }
        // Release any previous rack occupied by this order first
        this.releaseRackSlotForOrderTx(tx, orderId, nowIso);
        tx.execute(
          `UPDATE rack_slots SET occupied_order_id = ?, assigned_by_staff_id = ?, assigned_at = ?, updated_at = ? WHERE id = ?`,
          [orderId, staff.staffId, nowIso, nowIso, slot.id],
        );
        tx.execute(`UPDATE orders SET rack_slot = ?, updated_at = ? WHERE id = ?`, [
          body.rackSlotCode,
          nowIso,
          orderId,
        ]);
      }

      this.staffPinService.recordAuditLog(tx, {
        kitchenId: order.kitchen_id,
        staffId: staff.staffId,
        staffName: staff.staffName,
        staffRole: staff.role,
        deviceId: staff.deviceId,
        actionType: body.action === 'RELEASE' ? 'RACK_RELEASE' : 'RACK_ASSIGN',
        targetType: 'RACK_SLOT',
        targetId: `${body.rackSlotCode}:${orderId}`,
        reason: `${body.action} rack ${body.rackSlotCode}`,
        mutationId: body.mutationId ? `aud_rack:${body.mutationId}` : null,
        occurredAt: nowIso,
      });

      const refreshedOrder = tx.queryOne<Parameters<OrdersService['toKdsTicketDTOFromTx']>[1]>(
        `SELECT * FROM orders WHERE id = ?`,
        [orderId],
      )!;
      const ticket = this.ordersService.toKdsTicketDTOFromTx(tx, refreshedOrder);
      appendOutboxEvent(tx, {
        eventType: 'KDS_TICKET_UPDATED',
        aggregateType: 'ORDER',
        aggregateId: orderId,
        kitchenId: order.kitchen_id,
        orderId,
        prepStation: 'STATION_PACKING',
        correlationId,
        payload: {
          ticket,
          prepStation: 'STATION_PACKING',
          mutationId: body.mutationId ?? null,
          actorStaffId: staff.staffId,
        },
      });

      const refreshedSlot = tx.queryOne<RackSlotRow>(
        `SELECT rs.*, o.order_number AS occupied_order_number
         FROM rack_slots rs LEFT JOIN orders o ON o.id = rs.occupied_order_id
         WHERE rs.id = ?`,
        [slot.id],
      )!;

      return {
        orderId,
        rackSlot: body.action === 'RELEASE' ? null : body.rackSlotCode,
        slot: {
          slotCode: refreshedSlot.slot_code,
          kitchenId: refreshedSlot.kitchen_id,
          zoneType: refreshedSlot.zone_type,
          occupiedOrderId: refreshedSlot.occupied_order_id,
          occupiedOrderNumber: refreshedSlot.occupied_order_number ?? null,
          assignedAt: refreshedSlot.assigned_at,
        },
      };
    });

    await this.realtimeHub.flushOutbox();
    return out;
  }

  public releaseRackSlotForOrderTx(
    tx: DbClient,
    orderId: string,
    nowIso = new Date().toISOString(),
  ): void {
    tx.execute(
      `UPDATE rack_slots SET occupied_order_id = NULL, assigned_by_staff_id = NULL, assigned_at = NULL, updated_at = ?
       WHERE occupied_order_id = ?`,
      [nowIso, orderId],
    );
    tx.execute(`UPDATE orders SET rack_slot = NULL WHERE id = ? AND rack_slot IS NOT NULL`, [orderId]);
  }

  public evaluateGeofenceHotFireTx(
    tx: DbClient,
    params: {
      orderId: string;
      etaMinutes?: number;
      distanceMeters?: number;
      forceManual?: boolean;
      actorStaff?: StaffActionClaims | null;
      correlationId: string;
    },
  ): { ticket: KdsStationTicketDTO; newlyFired: boolean } {
    const order = tx.queryOne<
      Parameters<OrdersService['toKdsTicketDTOFromTx']>[1] & { is_geofence_hot_fired?: number }
    >(`SELECT * FROM orders WHERE id = ?`, [params.orderId]);
    if (!order) {
      throw new AppError('NOT_FOUND', 'Order not found.', 404);
    }

    const alreadyFired = order.is_geofence_hot_fired === 1;
    const withinFence =
      (params.etaMinutes !== undefined && params.etaMinutes <= 3) ||
      (params.distanceMeters !== undefined && params.distanceMeters <= 500);

    const hasHoldCrispItems = Boolean(
      tx.queryOne<{ id: string }>(
        `SELECT oi.id FROM order_items oi
         JOIN menu_items mi ON mi.id = oi.menu_item_id
         WHERE oi.order_id = ? AND mi.hold_for_rider_arrival = 1 LIMIT 1`,
        [order.id],
      ),
    );

    const shouldFire =
      !alreadyFired && (params.forceManual || (withinFence && hasHoldCrispItems));

    if (!shouldFire) {
      return {
        ticket: this.ordersService.toKdsTicketDTOFromTx(tx, order),
        newlyFired: false,
      };
    }

    const nowIso = new Date().toISOString();
    tx.execute(
      `UPDATE orders SET is_geofence_hot_fired = 1, geofence_hot_fired_at = ?, updated_at = ? WHERE id = ?`,
      [nowIso, nowIso, order.id],
    );

    this.staffPinService.recordAuditLog(tx, {
      kitchenId: order.kitchen_id,
      staffId: params.actorStaff?.staffId ?? null,
      staffName: params.actorStaff?.staffName ?? 'Geofence Trigger',
      staffRole: params.actorStaff?.role ?? 'SYSTEM',
      actionType: 'GEOFENCE_HOT_FIRE',
      targetType: 'ORDER',
      targetId: order.id,
      reason: params.forceManual
        ? 'Manual Expo hot-fire triggered'
        : `Rider within ${params.etaMinutes ?? '?'}m / ${params.distanceMeters ?? '?'}m`,
      occurredAt: nowIso,
    });

    const refreshed = tx.queryOne<Parameters<OrdersService['toKdsTicketDTOFromTx']>[1]>(
      `SELECT * FROM orders WHERE id = ?`,
      [order.id],
    )!;
    const ticket = this.ordersService.toKdsTicketDTOFromTx(tx, refreshed);
    appendOutboxEvent(tx, {
      eventType: 'KDS_TICKET_UPDATED',
      aggregateType: 'ORDER',
      aggregateId: order.id,
      kitchenId: order.kitchen_id,
      orderId: order.id,
      prepStation: 'STATION_GRILL_FRY',
      correlationId: params.correlationId,
      payload: {
        ticket,
        prepStation: 'STATION_GRILL_FRY',
        mutationId: null,
        actorStaffId: params.actorStaff?.staffId ?? null,
      },
    });

    return { ticket, newlyFired: true };
  }

  public async triggerHotFire(
    orderId: string,
    body: KdsHotFireBody,
    operatorKitchenId: string | null,
    correlationId: string,
    actorStaff: StaffActionClaims | null = null,
  ): Promise<{ ticket: KdsStationTicketDTO; newlyFired: boolean }> {
    const res = this.db.withTransaction((tx) => {
      const ord = tx.queryOne<{ kitchen_id: string }>(`SELECT kitchen_id FROM orders WHERE id = ?`, [
        orderId,
      ]);
      if (!ord) {
        throw new AppError('NOT_FOUND', 'Order not found.', 404);
      }
      if (!operatorKitchenId || ord.kitchen_id !== operatorKitchenId) {
        throw new AppError('FORBIDDEN', 'Order belongs to another kitchen.', 403);
      }
      return this.evaluateGeofenceHotFireTx(tx, {
        orderId,
        etaMinutes: body.etaMinutes,
        distanceMeters: body.distanceMeters,
        forceManual: body.triggerSource === 'MANUAL_EXPO',
        actorStaff,
        correlationId,
      });
    });

    if (res.newlyFired) {
      await this.realtimeHub.flushOutbox();
    }
    return res;
  }

  public listPrintersAndJobs(kitchenId: string): {
    printers: KdsPrinterConfig[];
    recentJobs: KdsPrintJob[];
  } {
    const printers = this.db.queryAll<PrinterRow>(
      `SELECT * FROM kds_printers WHERE kitchen_id = ? ORDER BY is_default DESC, name ASC`,
      [kitchenId],
    );
    const jobs = this.db.queryAll<PrintJobRow>(
      `SELECT * FROM kds_print_jobs WHERE kitchen_id = ? ORDER BY created_at DESC LIMIT 40`,
      [kitchenId],
    );
    return {
      printers: printers.map((p) => ({
        id: p.id,
        kitchenId: p.kitchen_id,
        name: p.name,
        role: p.role,
        prepStation: p.prep_station,
        transport: p.transport,
        ipAddress: p.ip_address,
        tcpPort: p.tcp_port,
        bluetoothMac: p.bluetooth_mac,
        paperWidthMm: p.paper_width_mm,
        isDefault: p.is_default === 1,
        isEnabled: p.is_enabled === 1,
        lastProbeStatus: p.last_probe_status,
        lastProbedAt: p.last_probed_at,
      })),
      recentJobs: jobs.map((j) => this.mapPrintJob(j)),
    };
  }

  public async createOrUpdatePrintJob(
    body: CreatePrintJobBody,
    staff: StaffActionClaims | null,
    correlationId: string,
  ): Promise<{ job: KdsPrintJob; idempotentReplay: boolean }> {
    const printJobKey = `${body.orderId}:${body.printerId}:${body.jobType}:${body.printAttemptGeneration}`;
    const nowIso = new Date().toISOString();

    const result = this.db.withTransaction((tx) => {
      const printer = tx.queryOne<PrinterRow>(
        `SELECT * FROM kds_printers WHERE id = ? AND kitchen_id = ?`,
        [body.printerId, body.kitchenId],
      );
      if (!printer) {
        throw new AppError('NOT_FOUND', 'Printer configuration not found.', 404);
      }
      const order = tx.queryOne<{ id: string }>(
        `SELECT id FROM orders WHERE id = ? AND kitchen_id = ?`,
        [body.orderId, body.kitchenId],
      );
      if (!order) {
        throw new AppError('NOT_FOUND', 'Order not found for print job.', 404);
      }

      const existing = tx.queryOne<PrintJobRow>(
        `SELECT * FROM kds_print_jobs WHERE print_job_key = ?`,
        [printJobKey],
      );

      if (existing) {
        if (existing.status === 'PRINTED') {
          return { job: this.mapPrintJob(existing), idempotentReplay: true };
        }
        const nextStatus = body.status ?? existing.status;
        const nextAttempts =
          nextStatus !== existing.status || nextStatus === 'FAILED'
            ? existing.attempts + 1
            : existing.attempts;
        const nextLastError =
          body.lastError !== undefined
            ? body.lastError
            : nextStatus === 'QUEUED' || nextStatus === 'PRINTED'
              ? null
              : existing.last_error;
        tx.execute(
          `UPDATE kds_print_jobs
           SET status = ?, attempts = ?, last_error = ?,
               printed_at = CASE WHEN ? = 'PRINTED' THEN COALESCE(printed_at, ?) ELSE printed_at END,
               updated_at = ?
           WHERE id = ?`,
          [
            nextStatus,
            nextAttempts,
            nextLastError,
            nextStatus,
            nowIso,
            nowIso,
            existing.id,
          ],
        );

        const refreshed = tx.queryOne<PrintJobRow>(`SELECT * FROM kds_print_jobs WHERE id = ?`, [
          existing.id,
        ])!;
        appendOutboxEvent(tx, {
          eventType: 'PRINT_JOB_STATUS',
          aggregateType: 'PRINT_JOB',
          aggregateId: refreshed.id,
          kitchenId: body.kitchenId,
          orderId: body.orderId,
          correlationId,
          payload: {
            printJobId: refreshed.id,
            printJobKey: refreshed.print_job_key,
            orderId: refreshed.order_id,
            printerId: refreshed.printer_id,
            status: refreshed.status,
            lastError: refreshed.last_error,
            updatedAt: nowIso,
          },
        });
        return { job: this.mapPrintJob(refreshed), idempotentReplay: true };
      }

      const jobId = `prj_${randomUUID()}`;
      const printedAt = body.status === 'PRINTED' ? nowIso : null;
      tx.execute(
        `INSERT INTO kds_print_jobs (
          id, kitchen_id, order_id, printer_id, job_type, print_attempt_generation,
          print_job_key, status, attempts, last_error, payload_base64, requested_by_staff_id,
          created_at, printed_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          jobId,
          body.kitchenId,
          body.orderId,
          body.printerId,
          body.jobType,
          body.printAttemptGeneration,
          printJobKey,
          body.status,
          body.status === 'QUEUED' ? 0 : 1,
          body.lastError ?? null,
          body.payloadBase64 ?? null,
          staff?.staffId ?? null,
          nowIso,
          printedAt,
          nowIso,
        ],
      );

      if (body.printAttemptGeneration > 1) {
        this.staffPinService.recordAuditLog(tx, {
          kitchenId: body.kitchenId,
          staffId: staff?.staffId ?? null,
          staffName: staff?.staffName ?? 'KDS Operator',
          staffRole: staff?.role ?? 'EXPO',
          actionType: 'PRINT_REPRINT',
          targetType: 'PRINT_JOB',
          targetId: printJobKey,
          reason: `Reprint generation ${body.printAttemptGeneration} (${body.jobType})`,
          occurredAt: nowIso,
        });
      }

      appendOutboxEvent(tx, {
        eventType: 'PRINT_JOB_STATUS',
        aggregateType: 'PRINT_JOB',
        aggregateId: jobId,
        kitchenId: body.kitchenId,
        orderId: body.orderId,
        correlationId,
        payload: {
          printJobId: jobId,
          printJobKey,
          orderId: body.orderId,
          printerId: body.printerId,
          status: body.status,
          lastError: body.lastError ?? null,
          updatedAt: nowIso,
        },
      });

      const created = tx.queryOne<PrintJobRow>(`SELECT * FROM kds_print_jobs WHERE id = ?`, [jobId])!;
      return { job: this.mapPrintJob(created), idempotentReplay: false };
    });

    await this.realtimeHub.flushOutbox();
    return result;
  }

  public async createManualPosOrder(
    body: ManualPosOrderBody,
    actorUserId: string,
    staff: StaffActionClaims,
    idempotencyKey: string | undefined,
    correlationId: string,
  ): Promise<{ order: Order; ticket: KdsStationTicketDTO; idempotentReplay: boolean }> {
    const idemKey = idempotencyKey || body.idempotencyKey;
    const reqHash = sha256Hex(canonicalJsonStringify(body));
    if (idemKey) {
      const replay = this.db.queryOne<{ request_hash: string; response_body_json: string }>(
        `SELECT request_hash, response_body_json FROM idempotency_keys
         WHERE scope = 'MANUAL_POS' AND endpoint = ? AND idempotency_key = ? AND status = 'COMPLETED'`,
        [body.kitchenId, idemKey],
      );
      if (replay?.response_body_json) {
        if (replay.request_hash !== reqHash) {
          throw new AppError(
            'IDEMPOTENCY_CONFLICT',
            'Idempotency-Key reused with different manual POS payload.',
            409,
          );
        }
        const parsed = JSON.parse(replay.response_body_json) as {
          order: Order;
          ticket: KdsStationTicketDTO;
        };
        return { ...parsed, idempotentReplay: true };
      }
    }

    this.assertKitchenAcceptingOrders(this.db, body.kitchenId);
    const normalizedPhone = normalizeIndianPhone(body.customerPhone);
    if (!normalizedPhone) {
      throw new AppError('VALIDATION_ERROR', 'Invalid customer Indian phone number.', 422);
    }

    const pod = this.catalogService.getKitchenPod(body.kitchenId);
    const quote = this.pricingService.computeQuote(
      {
        kitchenId: body.kitchenId,
        items: body.items,
        autoApplyBestCoupon: false,
        applyWallet: false,
        deliveryTiming: 'ASAP',
      },
      null,
    );
    if (quote.hasUnavailableItems) {
      throw new AppError('ITEM_UNAVAILABLE', 'Selected item is out of stock (Auto-86).', 409, {
        details: { unavailableItemIds: quote.unavailableItemIds },
      });
    }

    // Recompute GST cleanly for fulfillmentType (self-pickup = 0 delivery fee)
    const isSelfPickup = body.fulfillmentType === 'SELF_PICKUP';
    const gst = calculateGstBreakdown({
      foodSubtotalPaise: quote.gstBreakdown.foodSubtotalPaise,
      couponDiscountPaise: 0,
      distinctBrandCount: quote.brandGroups.length,
      distanceKm: isSelfPickup ? 0 : 2.0,
      isSelfPickup,
      applyWallet: false,
      availableRefundCreditPaise: 0,
      availableLoyaltyCoinPaise: 0,
    });

    const orderId = `ord_${randomUUID()}`;
    const prefix = body.channel === 'WHATSAPP_POS' ? 'WA' : 'PH';
    const orderNumber = `${prefix}-${generateNumericOtp(4)}`;
    const deliveryOtp = generateNumericOtp(4);
    const nowIso = new Date().toISOString();
    const paymentStatus = body.paymentCollectionMode === 'UPI_COLLECTED' ? 'CAPTURED' : 'PENDING';
    const paymentMethod = body.paymentCollectionMode === 'UPI_COLLECTED' ? 'UPI_INTENT' : 'POS_CASH';
    const estimatedDeliveryAt = new Date(
      Date.now() + quote.etaSnapshot.maxMinutes * 60 * 1000,
    ).toISOString();

    const addressSnapshot = {
      id: `addr_pos_${orderId}`,
      userId: 'usr_pos_guest_01',
      tag: 'OTHER',
      label: body.fulfillmentType === 'SELF_PICKUP' ? 'Self-Pickup Counter' : `${body.channel} Delivery`,
      flatRoomFloor: body.customerName,
      buildingHostelName: body.fulfillmentType === 'SELF_PICKUP' ? 'Kitchen Pickup Counter' : normalizedPhone,
      streetLandmark: body.deliveryAddressText ?? pod.address_line,
      pinCode: '560038',
      city: pod.city,
      lat: pod.lat,
      lng: pod.lng,
      contactlessInstruction: body.notes ?? null,
      distanceKm: body.fulfillmentType === 'SELF_PICKUP' ? 0 : 2.0,
      isServiceable: true,
    };

    this.db.withTransaction((tx) => {
      const checklist = this.buildInitialChecklist(orderId, quote.brandGroups);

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
          ?, NULL, ?, 0,
          NULL, 0, NULL, ?,
          NULL, NULL
        )`,
        [
          orderId,
          orderNumber,
          body.kitchenId,
          paymentMethod,
          paymentStatus,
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
          gst.grandTotalPaise,
          JSON.stringify(addressSnapshot),
          body.notes ?? null,
          deliveryOtp,
          estimatedDeliveryAt,
          nowIso,
          nowIso,
          body.channel,
          orderNumber,
          JSON.stringify(checklist),
        ],
      );

      this.insertOrderBrandGroupsAndItemsTx(tx, orderId, quote.brandGroups, body.kitchenId);

      tx.execute(
        `INSERT INTO order_status_history (
          id, order_id, from_status, to_status, actor_user_id, actor_role, note, metadata_json, occurred_at
        ) VALUES (?, ?, NULL, 'ORDER_ACCEPTED', ?, 'KDS_OPERATOR', ?, NULL, ?)`,
        [
          `osh_${randomUUID()}`,
          orderId,
          actorUserId,
          `${body.channel} POS order entered by ${staff.staffName}`,
          nowIso,
        ],
      );

      this.onOrderEnteredKitchenTx(tx, {
        orderId,
        kitchenId: body.kitchenId,
        correlationId,
        actorStaffId: staff.staffId,
        nowIso,
      });

      this.ordersService.emitOrderAcceptanceOutbox(tx, orderId, correlationId, 'KDS_OPERATOR');

      if (idemKey) {
        const orderDto = this.ordersService.getOrderById(orderId, 'usr_pos_guest_01', 'SUPPORT_ADMIN');
        const ticketDto = this.ordersService.toKdsTicketDTOFromTx(
          tx,
          tx.queryOne<Parameters<OrdersService['toKdsTicketDTOFromTx']>[1]>(
            `SELECT * FROM orders WHERE id = ?`,
            [orderId],
          )!,
        );
        tx.execute(
          `INSERT OR REPLACE INTO idempotency_keys (
            id, scope, endpoint, idempotency_key, request_hash, status,
            response_status_code, response_body_json, created_at, expires_at
          ) VALUES (?, 'MANUAL_POS', ?, ?, ?, 'COMPLETED', 201, ?, ?, ?)`,
          [
            `idem_${randomUUID()}`,
            body.kitchenId,
            idemKey,
            sha256Hex(canonicalJsonStringify(body)),
            JSON.stringify({ order: orderDto, ticket: ticketDto }),
            nowIso,
            new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
          ],
        );
      }
    });

    this.metrics.incrementOrdersCreated();
    await this.realtimeHub.flushOutbox();
    const order = this.ordersService.getOrderById(orderId, 'usr_pos_guest_01', 'SUPPORT_ADMIN');
    const ticket = this.ordersService.toKdsTicketDTOFromTx(
      this.db,
      this.db.queryOne<Parameters<OrdersService['toKdsTicketDTOFromTx']>[1]>(
        `SELECT * FROM orders WHERE id = ?`,
        [orderId],
      )!,
    );
    return { order, ticket, idempotentReplay: false };
  }

  public getAnalyticsSummary(params: {
    kitchenId: string;
    windowLabel: 'TODAY' | '7D' | '30D';
    staff: StaffActionClaims | null;
  }): KdsAnalyticsSummary {
    const days = params.windowLabel === 'TODAY' ? 1 : params.windowLabel === '7D' ? 7 : 30;
    const sinceIso = new Date(Date.now() - days * 24 * 3600 * 1000).toISOString();
    const isOwner = params.staff?.role === 'OWNER';

    const orders = this.db.queryAll<{
      id: string;
      status: OrderStatus;
      food_subtotal_paise: number;
      coupon_discount_paise: number;
      aggregator_commission_paise: number;
      recalled_at: string | null;
      created_at: string;
      delivered_at: string | null;
    }>(
      `SELECT id, status, food_subtotal_paise, coupon_discount_paise, aggregator_commission_paise, recalled_at, created_at, delivered_at
       FROM orders
       WHERE kitchen_id = ? AND created_at >= ? AND status NOT IN ('PENDING_PAYMENT', 'PAYMENT_FAILED', 'CANCELLED')`,
      [params.kitchenId, sinceIso],
    );

    const kotToStartVals: number[] = [];
    const cookVals: number[] = [];
    const readyToPickupVals: number[] = [];

    for (const o of orders) {
      const history = this.db.queryAll<{ to_status: string; occurred_at: string }>(
        `SELECT to_status, occurred_at FROM order_status_history WHERE order_id = ? ORDER BY occurred_at ASC`,
        [o.id],
      );
      const t = new Map<string, number>();
      for (const h of history) {
        if (!t.has(h.to_status)) {
          t.set(h.to_status, Date.parse(h.occurred_at));
        }
      }
      const acc = t.get('ORDER_ACCEPTED');
      const cook = t.get('COOKING_AT_STATION');
      const pack = t.get('PACKED_AND_SEALED');
      const pick = t.get('RIDER_PICKED_UP');
      if (acc && cook && cook >= acc) {
        kotToStartVals.push(Math.round((cook - acc) / 1000));
      }
      if (cook && pack && pack >= cook) {
        cookVals.push(Math.round((pack - cook) / 1000));
      }
      if (pack && pick && pick >= pack) {
        readyToPickupVals.push(Math.round((pick - pack) / 1000));
      }
    }

    const avg = (arr: number[]) =>
      arr.length > 0 ? Math.round(arr.reduce((s, v) => s + v, 0) / arr.length) : 0;
    const sortedKot = [...kotToStartVals].sort((a, b) => a - b);
    const p95Kot =
      sortedKot.length > 0 ? (sortedKot[Math.floor(sortedKot.length * 0.95)] ?? sortedKot[sortedKot.length - 1]!) : 0;

    const activeRow = this.db.queryOne<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM orders
       WHERE kitchen_id = ? AND status IN ('ORDER_ACCEPTED', 'COOKING_AT_STATION', 'PACKED_AND_SEALED')`,
      [params.kitchenId],
    );

    const recalledCount = orders.filter((o) => o.recalled_at !== null).length;
    const slaBreachCount = orders.filter(
      (o) =>
        o.status !== 'DELIVERED' &&
        o.status !== 'PACKED_AND_SEALED' &&
        Date.now() - Date.parse(o.created_at) > 25 * 60 * 1000,
    ).length;

    const cogsRow = this.db.queryOne<{ sum_paise: number }>(
      `SELECT COALESCE(SUM(total_cost_paise), 0) AS sum_paise FROM bom_stock_movements
       WHERE kitchen_id = ? AND movement_type IN ('ORDER_DEDUCT', 'WASTAGE') AND created_at >= ?`,
      [params.kitchenId, sinceIso],
    );
    const totalFoodRev = orders.reduce((s, o) => s + Math.max(0, o.food_subtotal_paise - o.coupon_discount_paise), 0);
    const totalCogs = cogsRow?.sum_paise ?? 0;
    const foodCostPct = totalFoodRev > 0 ? Math.round((totalCogs / totalFoodRev) * 1000) / 10 : 28.4;

    const pause = this.getPauseState(params.kitchenId);
    const stationBottlenecks = ALL_PREP_STATIONS.map((st) => {
      const segs = this.db.queryAll<{
        kds_ticket_state: string;
        started_at: string | null;
        ready_at: string | null;
        order_status: string;
        order_created_at: string;
      }>(
        `SELECT obg.kds_ticket_state, obg.started_at, obg.ready_at, o.status AS order_status, o.created_at AS order_created_at
         FROM order_brand_groups obg
         JOIN orders o ON o.id = obg.order_id
         WHERE o.kitchen_id = ? AND obg.prep_station = ? AND o.created_at >= ?`,
        [params.kitchenId, st, sinceIso],
      );
      const activeCount = segs.filter((s) => s.kds_ticket_state === 'QUEUED' || s.kds_ticket_state === 'IN_PREP').length;
      const durations = segs
        .filter((s) => s.started_at && s.ready_at)
        .map((s) => Math.max(0, Math.round((Date.parse(s.ready_at!) - Date.parse(s.started_at!)) / 1000)));
      const stationSlaBreaches = segs.filter(
        (s) =>
          (s.kds_ticket_state === 'QUEUED' || s.kds_ticket_state === 'IN_PREP') &&
          s.order_status !== 'DELIVERED' &&
          s.order_status !== 'CANCELLED' &&
          Date.now() - Date.parse(s.started_at ?? s.order_created_at) > 25 * 60 * 1000,
      ).length;
      const eta = this.catalogService.getStationEta(params.kitchenId, st);
      return {
        prepStation: st,
        activeCount,
        avgCookSeconds: avg(durations),
        slaBreachCount: stationSlaBreaches,
        isAutoSurgeActive: pause.isAutoSurgeActive || eta.isHighLoad,
        extraEtaMinutes: eta.highLoadExtraMinutes,
      };
    });

    const totalNetRev = orders.reduce((s, o) => s + Math.max(0, o.food_subtotal_paise - o.coupon_discount_paise), 0);
    const totalWastageRow = this.db.queryOne<{ sum_paise: number }>(
      `SELECT COALESCE(SUM(total_cost_paise), 0) AS sum_paise FROM bom_stock_movements
       WHERE kitchen_id = ? AND movement_type = 'WASTAGE' AND created_at >= ?`,
      [params.kitchenId, sinceIso],
    );
    const totalDeductRow = this.db.queryOne<{ sum_paise: number }>(
      `SELECT COALESCE(SUM(total_cost_paise), 0) AS sum_paise FROM bom_stock_movements
       WHERE kitchen_id = ? AND movement_type = 'ORDER_DEDUCT' AND created_at >= ?`,
      [params.kitchenId, sinceIso],
    );
    const actualWastageTotal = totalWastageRow?.sum_paise ?? 0;
    const actualDeductTotal = totalDeductRow?.sum_paise ?? 0;

    const brands = this.catalogService.listBrands(params.kitchenId);
    const brandProfitability = brands.map((brand) => {
      const brandSegs = this.db.queryAll<{
        order_id: string;
        brand_subtotal_paise: number;
        coupon_discount_paise: number;
        food_subtotal_paise: number;
        aggregator_commission_paise: number;
      }>(
        `SELECT obg.order_id, obg.brand_subtotal_paise, o.coupon_discount_paise,
                o.food_subtotal_paise, o.aggregator_commission_paise
         FROM order_brand_groups obg
         JOIN orders o ON o.id = obg.order_id
         WHERE o.kitchen_id = ? AND obg.brand_id = ? AND o.created_at >= ?
           AND o.status NOT IN ('PENDING_PAYMENT', 'PAYMENT_FAILED', 'CANCELLED')`,
        [params.kitchenId, brand.id, sinceIso],
      );

      const grossRevenuePaise = brandSegs.reduce((s, r) => s + r.brand_subtotal_paise, 0);
      const discountPaise = brandSegs.reduce(
        (s, r) =>
          s +
          (r.food_subtotal_paise > 0
            ? Math.round((r.coupon_discount_paise * r.brand_subtotal_paise) / r.food_subtotal_paise)
            : 0),
        0,
      );
      const commPaise = brandSegs.reduce(
        (s, r) =>
          s +
          (r.food_subtotal_paise > 0
            ? Math.round((r.aggregator_commission_paise * r.brand_subtotal_paise) / r.food_subtotal_paise)
            : 0),
        0,
      );
      const netRev = Math.max(0, grossRevenuePaise - discountPaise);
      const brandShare = totalNetRev > 0 ? netRev / totalNetRev : 0;
      const brandCogs = actualDeductTotal > 0 ? Math.round(actualDeductTotal * brandShare) : Math.round(netRev * 0.29);
      const brandWaste = actualWastageTotal > 0 ? Math.round(actualWastageTotal * brandShare) : Math.round(netRev * 0.02);
      const netContrib = netRev - brandCogs - brandWaste - commPaise;

      return {
        brandId: brand.id,
        brandName: brand.name,
        orderCount: brandSegs.length,
        grossRevenuePaise,
        discountPaise,
        aggregatorCommissionPaise: isOwner ? commPaise : null,
        bomCogsPaise: brandCogs,
        wastageCostPaise: brandWaste,
        netContributionPaise: isOwner ? netContrib : null,
        foodCostPct: netRev > 0 ? Math.round(((brandCogs + brandWaste) / netRev) * 1000) / 10 : 0,
      };
    });

    const now = Date.now();
    const hourOffsets = [1, 2, 3, 4];
    const topItems = this.db.queryAll<{ id: string; name: string }>(
      `SELECT id, name FROM menu_items WHERE kitchen_id = ? AND is_bestseller = 1 LIMIT 2`,
      [params.kitchenId],
    );
    const hourlyBuckets = hourOffsets.map((offset, idx) => {
      const startMs = now + offset * 3600 * 1000;
      const d = new Date(startMs + 330 * 60 * 1000);
      const hh = d.getUTCHours();
      const isPeakWindow = (hh >= 12 && hh <= 14) || (hh >= 19 && hh <= 22);
      const predictedOrders = isPeakWindow ? 24 + idx * 3 : 11 + idx * 2;
      return {
        hourLabel: `${hh.toString().padStart(2, '0')}:00 IST`,
        windowStartIso: new Date(startMs).toISOString(),
        predictedOrders,
        confidenceBand: (idx <= 1 ? 'HIGH' : 'MEDIUM') as 'HIGH' | 'MEDIUM',
        topPrepRecommendations: topItems.map((it, mIdx) => ({
          menuItemId: it.id,
          itemName: it.name,
          predictedUnits: isPeakWindow ? 14 - mIdx * 3 : 7 - mIdx * 2,
          deltaVsBaselinePct: isPeakWindow ? 28 : 5,
          rawIngredientName: mIdx === 0 ? 'Marinated Biryani Chicken' : 'Brioche Burger Buns',
          recommendedPrepMilli: (isPeakWindow ? 2400 : 1200) * 1000,
          unit: (mIdx === 0 ? 'G' : 'PCS') as 'G' | 'PCS',
        })),
      };
    });

    return {
      kitchenId: params.kitchenId,
      windowLabel: params.windowLabel,
      generatedAt: new Date(now).toISOString(),
      kpis: {
        activeQueueCount: activeRow?.cnt ?? 0,
        avgKotToStartSeconds: avg(kotToStartVals),
        p95KotToStartSeconds: p95Kot,
        avgCookTimeSeconds: avg(cookVals),
        avgReadyToPickupWaitSeconds: avg(readyToPickupVals),
        orderAccuracyPct:
          orders.length > 0
            ? Math.max(0, Math.round(((orders.length - recalledCount) / orders.length) * 1000) / 10)
            : 100,
        foodCostPct,
        totalOrdersCount: orders.length,
        slaBreachCount,
      },
      stationBottlenecks,
      brandProfitability,
      demandForecast: {
        modelMode: 'HEURISTIC_ML_READY',
        modelLabel: 'Heuristic Velocity Baseline (ML-Ready)',
        horizonHours: 4,
        generatedAt: new Date(now).toISOString(),
        hourlyBuckets,
      },
    };
  }

  public getSyncDelta(params: {
    kitchenId: string;
    sinceSequence: number;
    prepStation?: PrepStation;
    staff?: StaffActionClaims | null;
  }): KdsSyncDeltaResponse {
    const seqRow = this.db.queryOne<{ max_seq: number }>(
      `SELECT COALESCE(MAX(sequence_no), 0) AS max_seq FROM outbox_events`,
    );
    const currentSequence = seqRow?.max_seq ?? 0;
    const resetRequired = params.sinceSequence === 0 || currentSequence - params.sinceSequence > 500;

    const rows = this.db.queryAll<Parameters<OrdersService['toKdsTicketDTOFromTx']>[1]>(
      `SELECT * FROM orders
       WHERE kitchen_id = ?
         AND status IN ('SCHEDULED_HELD','ORDER_ACCEPTED','COOKING_AT_STATION','PACKED_AND_SEALED','RIDER_PICKED_UP','ARRIVING')
       ORDER BY COALESCE(fire_at, created_at) ASC`,
      [params.kitchenId],
    );

    let tickets = rows.map((r) => ({
      ...this.ordersService.toKdsTicketDTOFromTx(this.db, r),
      sequenceNo: currentSequence,
    }));
    if (params.prepStation) {
      tickets = tickets.filter((t) =>
        t.brandSegments.some((s) => s.prepStation === params.prepStation),
      );
    }

    const eventsRaw = resetRequired
      ? []
      : this.db.queryAll<{
          id: string;
          sequence_no: number;
          event_type: RealtimeEventEnvelope['eventType'];
          kitchen_id: string;
          correlation_id: string;
          payload_json: string;
          created_at: string;
        }>(
          `SELECT id, sequence_no, event_type, kitchen_id, correlation_id, payload_json, created_at
           FROM outbox_events
           WHERE kitchen_id = ? AND sequence_no > ?
             AND (? IS NULL OR prep_station IS NULL OR prep_station = ?)
             AND event_type IN (
               'ORDER_STATUS_UPDATED','INVENTORY_86_UPDATED','KITCHEN_ETA_UPDATED',
               'RIDER_LOCATION_UPDATED','KDS_NEW_TICKET','KDS_SCHEDULED_FIRED',
               'KDS_TICKET_UPDATED','KDS_TICKET_RECALLED','KITCHEN_PAUSE_UPDATED',
               'BOM_STOCK_UPDATED','PRINT_JOB_STATUS'
             )
           ORDER BY sequence_no ASC LIMIT 500`,
          [params.kitchenId, params.sinceSequence, params.prepStation ?? null, params.prepStation ?? null],
        );

    const events = eventsRaw.map((e) => {
      const outer = JSON.parse(e.payload_json) as { payload?: unknown };
      return {
        eventId: e.id,
        occurredAt: e.created_at,
        kitchenId: e.kitchen_id,
        sequence: e.sequence_no,
        correlationId: e.correlation_id,
        eventType: e.event_type,
        payload: outer.payload !== undefined ? outer.payload : outer,
      };
    }) as RealtimeEventEnvelope[];

    const canViewBomCosts = params.staff?.role === 'MANAGER' || params.staff?.role === 'OWNER';
    const rawBom = this.bomService.listIngredients(params.kitchenId);
    const bomIngredients = canViewBomCosts
      ? rawBom
      : rawBom.map((i) => ({ ...i, unitCostPaisePerUnit: 0 }));

    return {
      currentSequence,
      resetRequired,
      tickets,
      bomIngredients,
      rackSlots: this.listRackSlots(params.kitchenId),
      pauseState: this.getPauseState(params.kitchenId),
      events,
    };
  }

  public buildInitialChecklist(
    orderId: string,
    brandGroups: Array<{
      brandId: string;
      brandName: string;
      items: Array<{
        menuItemId: string;
        name: string;
        quantity: number;
        fssaiMark: 'VEG' | 'NON_VEG' | 'EGG';
        selectedModifiers: Array<{ name: string }>;
      }>;
    }>,
  ): PackagingChecklistItem[] {
    const list: PackagingChecklistItem[] = [];
    for (const bg of brandGroups) {
      for (let i = 0; i < bg.items.length; i += 1) {
        const it = bg.items[i]!;
        const modNames = it.selectedModifiers.map((m) => m.name).join(', ');
        list.push({
          id: `pkg_${orderId}_${bg.brandId}_${i}`,
          orderBrandGroupId: `obg_${bg.brandId}`,
          brandId: bg.brandId,
          brandName: bg.brandName,
          menuItemId: it.menuItemId,
          itemName: it.name,
          quantity: it.quantity,
          fssaiMark: it.fssaiMark,
          modifiersSummary: modNames || null,
          isChecked: false,
          checkedAt: null,
          checkedByStaffId: null,
        });
      }
    }
    return list;
  }

  public insertOrderBrandGroupsAndItemsTx(
    tx: DbClient,
    orderId: string,
    brandGroups: Array<{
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
        comboUpgrade: { id: string; title: string } | null;
        unitPricePaise: number;
        lineTotalPaise: number;
        specialInstructions: string | null;
      }>;
    }>,
    kitchenId = 'kitchen_blr_01',
  ): void {
    for (const bg of brandGroups) {
      const obgId = `obg_${randomUUID()}`;
      const eta = this.catalogService.getStationEta(kitchenId, bg.prepStation);
      tx.execute(
        `INSERT INTO order_brand_groups (
          id, order_id, brand_id, brand_slug, brand_name, brand_accent_hex,
          prep_station, kds_ticket_state, brand_subtotal_paise, station_eta_minutes,
          started_at, ready_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'QUEUED', ?, ?, NULL, NULL)`,
        [
          obgId,
          orderId,
          bg.brandId,
          bg.brandSlug,
          bg.brandName,
          bg.brandAccentHex,
          bg.prepStation,
          bg.brandSubtotalPaise,
          eta.dynamicEtaMinutes,
        ],
      );

      for (const item of bg.items) {
        tx.execute(
          `INSERT INTO order_items (
            id, order_id, order_brand_group_id, menu_item_id, item_name_snapshot,
            fssai_mark, quantity, selected_modifiers_json, combo_offer_id, combo_title_snapshot,
            unit_price_paise, line_total_paise, special_instructions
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
  }

  private readPauseStateInTx(tx: DbClient, kitchenId: string): KitchenPauseState {
    const pod = tx.queryOne<KitchenPodOpsRow>(`SELECT * FROM kitchen_pods WHERE id = ?`, [kitchenId])!;
    const pausedItems = tx.queryAll<{ id: string }>(
      `SELECT id FROM menu_items WHERE kitchen_id = ? AND surge_paused = 1`,
      [kitchenId],
    );
    return {
      kitchenId: pod.id,
      isPaused: pod.is_paused === 1,
      pausedAt: pod.paused_at,
      resumeAt: pod.pause_resume_at,
      reason: pod.pause_reason,
      pausedByStaffId: pod.paused_by_staff_id,
      isAutoSurgeActive: pod.auto_surge_active === 1,
      activeSurgeExtraMinutes: pod.auto_surge_extra_minutes,
      surgePausedItemIds: pausedItems.map((p) => p.id),
    };
  }

  private mapPrintJob(j: PrintJobRow): KdsPrintJob {
    return {
      id: j.id,
      kitchenId: j.kitchen_id,
      orderId: j.order_id,
      printerId: j.printer_id,
      jobType: j.job_type,
      printAttemptGeneration: j.print_attempt_generation,
      printJobKey: j.print_job_key,
      status: j.status,
      attempts: j.attempts,
      lastError: j.last_error,
      createdAt: j.created_at,
      printedAt: j.printed_at,
    };
  }
}
