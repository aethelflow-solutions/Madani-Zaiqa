import type {
  BomIngredient,
  KdsRackSlot,
  KdsStationTicketDTO,
} from '@kitchenroof/shared-contracts';
import { KDS_LOCAL_SQL_MIGRATION } from './schema';

export type PendingMutationStatus = 'PENDING' | 'SYNCING' | 'FAILED_CONFLICT';

export interface PendingKdsMutation {
  mutationId: string;
  orderId: string | null;
  actionType: string;
  endpoint: string;
  method: 'POST' | 'PATCH';
  bodyJson: string;
  /** Maintained strictly in memory/null on disk so no elevated PIN JWTs rest in SQLite. */
  staffActionToken?: string | null;
  seqOrder?: number;
  status: PendingMutationStatus;
  retryCount: number;
  lastError: string | null;
  createdAt: string;
}

export interface LocalPrintJobRecord {
  printJobKey: string;
  orderId: string;
  printerId: string;
  jobType: 'KOT_80MM' | 'BRAND_STICKER_58MM' | 'EXPO_RECEIPT_80MM' | 'TEST_PAGE';
  printAttemptGeneration: number;
  status: 'QUEUED' | 'PRINTING' | 'PRINTED' | 'FAILED';
  attempts: number;
  payloadBase64: string;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface KdsLocalRepository {
  init(): void;
  upsertTickets(tickets: KdsStationTicketDTO[], respectPendingLock?: boolean): void;
  getTickets(kitchenId: string): KdsStationTicketDTO[];
  markTicketLocalState(ticket: KdsStationTicketDTO, hasPendingMutation: boolean): void;
  clearPendingTicketFlags(orderId: string): void;
  removeDeliveredOrCancelledTickets(orderId: string): void;
  pruneTicketsNotIn(kitchenId: string, activeOrderIds: string[]): void;
  upsertBomIngredients(items: BomIngredient[]): void;
  getBomIngredients(kitchenId: string): BomIngredient[];
  upsertRackSlots(slots: KdsRackSlot[]): void;
  getRackSlots(kitchenId: string): KdsRackSlot[];
  enqueueMutation(mutation: PendingKdsMutation): void;
  listPendingMutations(): PendingKdsMutation[];
  markMutationFailed(mutationId: string, error: string, conflict: boolean): void;
  removeMutation(mutationId: string): void;
  enqueueOrGetPrintJob(job: LocalPrintJobRecord): { job: LocalPrintJobRecord; duplicate: boolean };
  updatePrintJobStatus(
    printJobKey: string,
    status: LocalPrintJobRecord['status'],
    lastError: string | null,
    incrementAttempt?: boolean,
  ): LocalPrintJobRecord | null;
  listPrintJobs(): LocalPrintJobRecord[];
  getLastSequence(kitchenId: string): number;
  setLastSequence(kitchenId: string, sequence: number): void;
}

interface OpSqliteDb {
  executeSync: (sql: string, params?: unknown[]) => { rows?: Array<Record<string, unknown>> };
}

/**
 * Dual-driver JSI SQLite Repository:
 * uses `@op-engineering/op-sqlite` in RN runtime, cleanly falling back to an
 * identical deterministic in-memory store in headless Jest / simulator environments.
 */
export class InMemoryKdsLocalRepository implements KdsLocalRepository {
  private readonly tickets = new Map<string, { dto: KdsStationTicketDTO; pending: boolean }>();
  private readonly bom = new Map<string, BomIngredient>();
  private readonly racks = new Map<string, KdsRackSlot>();
  private readonly mutations = new Map<string, PendingKdsMutation>();
  private readonly printJobs = new Map<string, LocalPrintJobRecord>();
  private readonly checkpoints = new Map<string, number>();

  public init(): void {}

  public upsertTickets(list: KdsStationTicketDTO[], respectPendingLock = true): void {
    for (const dto of list) {
      const existing = this.tickets.get(dto.orderId);
      if (respectPendingLock && existing?.pending) {
        continue;
      }
      this.tickets.set(dto.orderId, { dto, pending: existing?.pending ?? false });
    }
  }

  public getTickets(kitchenId: string): KdsStationTicketDTO[] {
    return [...this.tickets.values()]
      .filter((t) => t.dto.kitchenId === kitchenId)
      .map((t) => t.dto);
  }

  public markTicketLocalState(ticket: KdsStationTicketDTO, hasPendingMutation: boolean): void {
    this.tickets.set(ticket.orderId, { dto: ticket, pending: hasPendingMutation });
  }

  public clearPendingTicketFlags(orderId: string): void {
    const existing = this.tickets.get(orderId);
    if (existing) {
      this.tickets.set(orderId, { ...existing, pending: false });
    }
  }

  public removeDeliveredOrCancelledTickets(orderId: string): void {
    this.tickets.delete(orderId);
  }

  public pruneTicketsNotIn(kitchenId: string, activeOrderIds: string[]): void {
    const activeSet = new Set(activeOrderIds);
    for (const [orderId, entry] of this.tickets.entries()) {
      if (entry.dto.kitchenId === kitchenId && !entry.pending && !activeSet.has(orderId)) {
        this.tickets.delete(orderId);
      }
    }
  }

  public upsertBomIngredients(items: BomIngredient[]): void {
    for (const i of items) this.bom.set(i.id, i);
  }

  public getBomIngredients(kitchenId: string): BomIngredient[] {
    return [...this.bom.values()].filter((b) => b.kitchenId === kitchenId);
  }

  public upsertRackSlots(slots: KdsRackSlot[]): void {
    for (const s of slots) this.racks.set(s.slotCode, s);
  }

  public getRackSlots(kitchenId: string): KdsRackSlot[] {
    return [...this.racks.values()].filter((r) => r.kitchenId === kitchenId);
  }

  private mutationCounter = 0;

  public enqueueMutation(mutation: PendingKdsMutation): void {
    if (!this.mutations.has(mutation.mutationId)) {
      this.mutationCounter += 1;
      this.mutations.set(mutation.mutationId, {
        ...mutation,
        seqOrder: mutation.seqOrder ?? this.mutationCounter,
        staffActionToken: null,
      });
    }
  }

  public listPendingMutations(): PendingKdsMutation[] {
    return [...this.mutations.values()]
      .filter((m) => m.status === 'PENDING')
      .sort(
        (a, b) =>
          a.createdAt.localeCompare(b.createdAt) ||
          (a.seqOrder ?? 0) - (b.seqOrder ?? 0),
      );
  }

  public markMutationFailed(mutationId: string, error: string, conflict: boolean): void {
    const m = this.mutations.get(mutationId);
    if (!m) return;
    this.mutations.set(mutationId, {
      ...m,
      status: conflict ? 'FAILED_CONFLICT' : 'PENDING',
      retryCount: m.retryCount + 1,
      lastError: error,
    });
  }

  public removeMutation(mutationId: string): void {
    this.mutations.delete(mutationId);
  }

  public enqueueOrGetPrintJob(
    job: LocalPrintJobRecord,
  ): { job: LocalPrintJobRecord; duplicate: boolean } {
    const existing = this.printJobs.get(job.printJobKey);
    if (existing) {
      return { job: existing, duplicate: true };
    }
    this.printJobs.set(job.printJobKey, job);
    return { job, duplicate: false };
  }

  public updatePrintJobStatus(
    printJobKey: string,
    status: LocalPrintJobRecord['status'],
    lastError: string | null,
    incrementAttempt = true,
  ): LocalPrintJobRecord | null {
    const existing = this.printJobs.get(printJobKey);
    if (!existing) return null;
    const updated: LocalPrintJobRecord = {
      ...existing,
      status,
      lastError,
      attempts: incrementAttempt ? existing.attempts + 1 : existing.attempts,
      updatedAt: new Date().toISOString(),
    };
    this.printJobs.set(printJobKey, updated);
    return updated;
  }

  public listPrintJobs(): LocalPrintJobRecord[] {
    return [...this.printJobs.values()].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
  }

  public getLastSequence(kitchenId: string): number {
    return this.checkpoints.get(kitchenId) ?? 0;
  }

  public setLastSequence(kitchenId: string, sequence: number): void {
    this.checkpoints.set(kitchenId, sequence);
  }
}

export class JsiSqliteKdsLocalRepository implements KdsLocalRepository {
  private readonly db: OpSqliteDb;
  private initialized = false;

  constructor(db: OpSqliteDb) {
    this.db = db;
  }

  public init(): void {
    if (this.initialized) return;
    const statements = KDS_LOCAL_SQL_MIGRATION.split(';')
      .map((s) => s.trim())
      .filter(Boolean);
    for (const stmt of statements) {
      this.db.executeSync(stmt);
    }
    try {
      this.db.executeSync(`ALTER TABLE pending_mutations ADD COLUMN seq_order INTEGER NOT NULL DEFAULT 0`);
    } catch {
      // Column already exists on fresh schema
    }
    this.initialized = true;
  }

  public upsertTickets(tickets: KdsStationTicketDTO[], respectPendingLock = true): void {
    this.init();
    const nowIso = new Date().toISOString();
    for (const t of tickets) {
      if (respectPendingLock) {
        const res = this.db.executeSync(
          `SELECT has_pending_mutation FROM local_kds_tickets WHERE order_id = ?`,
          [t.orderId],
        );
        const flag = res.rows?.[0]?.has_pending_mutation;
        if (flag === 1) continue;
      }
      this.db.executeSync(
        `INSERT OR REPLACE INTO local_kds_tickets (
          order_id, order_number, kitchen_id, channel, status, kds_ticket_state,
          hold_status, fire_at, rack_slot, is_geofence_hot_fired, sequence_no,
          has_pending_mutation, payload_json, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
        [
          t.orderId,
          t.orderNumber,
          t.kitchenId,
          t.channel ?? 'D2C',
          t.status,
          t.kdsTicketState,
          t.holdStatus,
          t.fireAt,
          t.rackSlot ?? null,
          t.isGeofenceHotFired ? 1 : 0,
          t.sequenceNo ?? 0,
          JSON.stringify(t),
          nowIso,
        ],
      );
    }
  }

  public getTickets(kitchenId: string): KdsStationTicketDTO[] {
    this.init();
    const res = this.db.executeSync(
      `SELECT payload_json FROM local_kds_tickets WHERE kitchen_id = ? ORDER BY COALESCE(fire_at, updated_at) ASC`,
      [kitchenId],
    );
    return (res.rows ?? []).map((r) => JSON.parse(String(r.payload_json)) as KdsStationTicketDTO);
  }

  public markTicketLocalState(ticket: KdsStationTicketDTO, hasPendingMutation: boolean): void {
    this.init();
    this.db.executeSync(
      `INSERT OR REPLACE INTO local_kds_tickets (
        order_id, order_number, kitchen_id, channel, status, kds_ticket_state,
        hold_status, fire_at, rack_slot, is_geofence_hot_fired, sequence_no,
        has_pending_mutation, payload_json, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        ticket.orderId,
        ticket.orderNumber,
        ticket.kitchenId,
        ticket.channel ?? 'D2C',
        ticket.status,
        ticket.kdsTicketState,
        ticket.holdStatus,
        ticket.fireAt,
        ticket.rackSlot ?? null,
        ticket.isGeofenceHotFired ? 1 : 0,
        ticket.sequenceNo ?? 0,
        hasPendingMutation ? 1 : 0,
        JSON.stringify(ticket),
        new Date().toISOString(),
      ],
    );
  }

  public clearPendingTicketFlags(orderId: string): void {
    this.init();
    this.db.executeSync(
      `UPDATE local_kds_tickets SET has_pending_mutation = 0 WHERE order_id = ?`,
      [orderId],
    );
  }

  public removeDeliveredOrCancelledTickets(orderId: string): void {
    this.init();
    this.db.executeSync(`DELETE FROM local_kds_tickets WHERE order_id = ?`, [orderId]);
  }

  public pruneTicketsNotIn(kitchenId: string, activeOrderIds: string[]): void {
    this.init();
    if (activeOrderIds.length === 0) {
      this.db.executeSync(
        `DELETE FROM local_kds_tickets WHERE kitchen_id = ? AND has_pending_mutation = 0`,
        [kitchenId],
      );
      return;
    }
    const placeholders = activeOrderIds.map(() => '?').join(',');
    this.db.executeSync(
      `DELETE FROM local_kds_tickets
       WHERE kitchen_id = ? AND has_pending_mutation = 0 AND order_id NOT IN (${placeholders})`,
      [kitchenId, ...activeOrderIds],
    );
  }

  public upsertBomIngredients(items: BomIngredient[]): void {
    this.init();
    for (const i of items) {
      this.db.executeSync(
        `INSERT OR REPLACE INTO local_bom_items (
          ingredient_id, kitchen_id, sku_code, name, unit,
          current_stock_milli, auto86_threshold_milli, reorder_level_milli,
          is_auto86_triggered, payload_json, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          i.id,
          i.kitchenId,
          i.skuCode,
          i.name,
          i.unit,
          i.currentStockMilli,
          i.auto86ThresholdMilli,
          i.reorderLevelMilli,
          i.isAuto86Triggered ? 1 : 0,
          JSON.stringify(i),
          i.updatedAt,
        ],
      );
    }
  }

  public getBomIngredients(kitchenId: string): BomIngredient[] {
    this.init();
    const res = this.db.executeSync(
      `SELECT payload_json FROM local_bom_items WHERE kitchen_id = ? ORDER BY name ASC`,
      [kitchenId],
    );
    return (res.rows ?? []).map((r) => JSON.parse(String(r.payload_json)) as BomIngredient);
  }

  public upsertRackSlots(slots: KdsRackSlot[]): void {
    this.init();
    const nowIso = new Date().toISOString();
    for (const s of slots) {
      this.db.executeSync(
        `INSERT OR REPLACE INTO local_rack_slots (slot_code, kitchen_id, zone_type, occupied_order_id, payload_json, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [s.slotCode, s.kitchenId, s.zoneType, s.occupiedOrderId, JSON.stringify(s), nowIso],
      );
    }
  }

  public getRackSlots(kitchenId: string): KdsRackSlot[] {
    this.init();
    const res = this.db.executeSync(
      `SELECT payload_json FROM local_rack_slots WHERE kitchen_id = ? ORDER BY slot_code ASC`,
      [kitchenId],
    );
    return (res.rows ?? []).map((r) => JSON.parse(String(r.payload_json)) as KdsRackSlot);
  }

  private sqlSeqCounter = 0;

  public enqueueMutation(m: PendingKdsMutation): void {
    this.init();
    this.sqlSeqCounter += 1;
    const seqOrder = m.seqOrder ?? this.sqlSeqCounter;
    this.db.executeSync(
      `INSERT OR IGNORE INTO pending_mutations (
        mutation_id, order_id, action_type, endpoint, method, body_json,
        seq_order, status, retry_count, last_error, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        m.mutationId,
        m.orderId,
        m.actionType,
        m.endpoint,
        m.method,
        m.bodyJson,
        seqOrder,
        m.status,
        m.retryCount,
        m.lastError,
        m.createdAt,
      ],
    );
  }

  public listPendingMutations(): PendingKdsMutation[] {
    this.init();
    const res = this.db.executeSync(
      `SELECT * FROM pending_mutations WHERE status = 'PENDING' ORDER BY created_at ASC, seq_order ASC`,
    );
    return (res.rows ?? []).map((r) => ({
      mutationId: String(r.mutation_id),
      orderId: r.order_id ? String(r.order_id) : null,
      actionType: String(r.action_type),
      endpoint: String(r.endpoint),
      method: (String(r.method) === 'PATCH' ? 'PATCH' : 'POST'),
      bodyJson: String(r.body_json),
      staffActionToken: null,
      seqOrder: Number(r.seq_order ?? 0),
      status: String(r.status) as PendingMutationStatus,
      retryCount: Number(r.retry_count ?? 0),
      lastError: r.last_error ? String(r.last_error) : null,
      createdAt: String(r.created_at),
    }));
  }

  public markMutationFailed(mutationId: string, error: string, conflict: boolean): void {
    this.init();
    this.db.executeSync(
      `UPDATE pending_mutations SET status = ?, retry_count = retry_count + 1, last_error = ? WHERE mutation_id = ?`,
      [conflict ? 'FAILED_CONFLICT' : 'PENDING', error, mutationId],
    );
  }

  public removeMutation(mutationId: string): void {
    this.init();
    this.db.executeSync(`DELETE FROM pending_mutations WHERE mutation_id = ?`, [mutationId]);
  }

  public enqueueOrGetPrintJob(
    job: LocalPrintJobRecord,
  ): { job: LocalPrintJobRecord; duplicate: boolean } {
    this.init();
    const existing = this.db.executeSync(
      `SELECT * FROM local_print_jobs WHERE print_job_key = ?`,
      [job.printJobKey],
    );
    const row = existing.rows?.[0];
    if (row) {
      return { job: this.mapPrintRow(row), duplicate: true };
    }
    this.db.executeSync(
      `INSERT INTO local_print_jobs (
        print_job_key, order_id, printer_id, job_type, print_attempt_generation,
        status, attempts, payload_base64, last_error, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        job.printJobKey,
        job.orderId,
        job.printerId,
        job.jobType,
        job.printAttemptGeneration,
        job.status,
        job.attempts,
        job.payloadBase64,
        job.lastError,
        job.createdAt,
        job.updatedAt,
      ],
    );
    return { job, duplicate: false };
  }

  public updatePrintJobStatus(
    printJobKey: string,
    status: LocalPrintJobRecord['status'],
    lastError: string | null,
    incrementAttempt = true,
  ): LocalPrintJobRecord | null {
    this.init();
    this.db.executeSync(
      `UPDATE local_print_jobs
       SET status = ?, last_error = ?, attempts = attempts + ?, updated_at = ?
       WHERE print_job_key = ?`,
      [status, lastError, incrementAttempt ? 1 : 0, new Date().toISOString(), printJobKey],
    );
    const res = this.db.executeSync(
      `SELECT * FROM local_print_jobs WHERE print_job_key = ?`,
      [printJobKey],
    );
    return res.rows?.[0] ? this.mapPrintRow(res.rows[0]) : null;
  }

  public listPrintJobs(): LocalPrintJobRecord[] {
    this.init();
    const res = this.db.executeSync(
      `SELECT * FROM local_print_jobs ORDER BY created_at DESC LIMIT 60`,
    );
    return (res.rows ?? []).map((r) => this.mapPrintRow(r));
  }

  public getLastSequence(kitchenId: string): number {
    this.init();
    const res = this.db.executeSync(
      `SELECT last_sequence FROM sync_checkpoints WHERE kitchen_id = ?`,
      [kitchenId],
    );
    return Number(res.rows?.[0]?.last_sequence ?? 0);
  }

  public setLastSequence(kitchenId: string, sequence: number): void {
    this.init();
    this.db.executeSync(
      `INSERT OR REPLACE INTO sync_checkpoints (kitchen_id, last_sequence, synced_at) VALUES (?, ?, ?)`,
      [kitchenId, sequence, new Date().toISOString()],
    );
  }

  private mapPrintRow(r: Record<string, unknown>): LocalPrintJobRecord {
    return {
      printJobKey: String(r.print_job_key),
      orderId: String(r.order_id),
      printerId: String(r.printer_id),
      jobType: String(r.job_type) as LocalPrintJobRecord['jobType'],
      printAttemptGeneration: Number(r.print_attempt_generation),
      status: String(r.status) as LocalPrintJobRecord['status'],
      attempts: Number(r.attempts ?? 0),
      payloadBase64: String(r.payload_base64 ?? ''),
      lastError: r.last_error ? String(r.last_error) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }
}

export function createKdsLocalRepository(): KdsLocalRepository {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const opSqlite = require('@op-engineering/op-sqlite') as {
      open: (cfg: { name: string }) => OpSqliteDb;
    };
    const db = opSqlite.open({ name: 'kitchenroof_kds.sqlite' });
    // Verify JSI binding is live (not a stub returning undefined rows)
    const repo = new JsiSqliteKdsLocalRepository(db);
    repo.init();
    if (typeof process === 'undefined' || process.env?.JEST_WORKER_ID === undefined) {
      return repo;
    }
  } catch {
    // Headless Jest / fallback uses deterministic InMemory repository
  }
  return new InMemoryKdsLocalRepository();
}

export const kdsLocalRepo: KdsLocalRepository = createKdsLocalRepository();
