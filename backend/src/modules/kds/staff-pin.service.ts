import { randomUUID } from 'node:crypto';
import {
  type KdsAuditActionType,
  type KdsAuditLog,
  type KdsStaffRole,
  type PrepStation,
  type StaffPinAuthRequest,
  type StaffPinAuthResponse,
} from '@kitchenroof/shared-contracts';
import type { FastifyRequest } from 'fastify';
import { SignJWT, jwtVerify } from 'jose';
import type { AppEnv } from '../../config/env.js';
import type { DbClient } from '../../db/client.js';
import { hmacSha256Hex, verifyStaffPinSecret } from '../../lib/crypto.js';
import { AppError } from '../../lib/errors.js';
import { clampLimit, decodeOffsetCursor, encodeOffsetCursor } from '../../lib/pagination.js';

const STAFF_ACTION_JWT_ISSUER = 'kitchenroof-kds-staff';
const STAFF_ACTION_JWT_AUDIENCE = 'kitchenroof-kds-ops';

export interface StaffActionClaims {
  staffId: string;
  staffName: string;
  role: KdsStaffRole;
  kitchenId: string;
  assignedStation: PrepStation | null;
  deviceId: string | null;
}

interface StaffPinRow {
  id: string;
  kitchen_id: string;
  staff_name: string;
  staff_role: KdsStaffRole;
  assigned_station: PrepStation | null;
  pin_hash: string;
  pin_salt: string;
  pin_lookup_hmac: string;
  failed_attempts: number;
  locked_until: string | null;
  is_active: number;
}

interface AuditLogRow {
  id: string;
  kitchen_id: string;
  staff_id: string | null;
  staff_name: string;
  staff_role: KdsStaffRole | 'SYSTEM';
  device_id: string | null;
  action_type: KdsAuditActionType;
  target_type: string;
  target_id: string;
  reason: string | null;
  metadata_json: string | null;
  occurred_at: string;
}

const STAFF_TOKEN_TTL_SECONDS = 900; // 15 minutes
const MAX_PIN_ATTEMPTS = 5;
const PIN_LOCK_MINUTES = 5;

export class StaffPinService {
  private readonly staffActionKey: Uint8Array;
  private readonly slidingWindowHits = new Map<string, number[]>();

  constructor(
    private readonly db: DbClient,
    private readonly env: AppEnv,
  ) {
    // Domain-separated HKDF-style subkey so staffActionToken cannot validate under JWT_ACCESS_SECRET
    const derivedHex = hmacSha256Hex('kitchenroof:staff-action-jwt:v1', this.env.JWT_ACCESS_SECRET);
    this.staffActionKey = new TextEncoder().encode(derivedHex);
  }

  private enforcePinAttemptRateWindow(rateKey: string): void {
    const now = Date.now();
    const recent = (this.slidingWindowHits.get(rateKey) ?? []).filter((ts) => now - ts < 60_000);
    if (recent.length >= 25) {
      throw new AppError(
        'RATE_LIMITED',
        'Too many staff PIN verification requests. Please wait a minute.',
        429,
        { retryAfterSeconds: 60 },
      );
    }
    recent.push(now);
    this.slidingWindowHits.set(rateKey, recent);
  }

  private recordUnknownPinFailure(
    rateKey: string,
    kitchenId: string,
    staffId: string | undefined,
    deviceId: string | undefined,
  ): { lockedUntil: string | null; retryAfterSeconds: number } {
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const lockCutoffIso = new Date(now - PIN_LOCK_MINUTES * 60 * 1000).toISOString();
    const candidateLockUntil = new Date(now + PIN_LOCK_MINUTES * 60 * 1000).toISOString();

    return this.db.withTransaction((tx) => {
      const existing = tx.queryOne<{
        failed_attempts: number;
        window_started_at: string;
        locked_until: string | null;
      }>(
        `SELECT failed_attempts, window_started_at, locked_until FROM kds_pin_attempts WHERE rate_key = ?`,
        [rateKey],
      );

      if (existing?.locked_until && Date.parse(existing.locked_until) > now) {
        return {
          lockedUntil: existing.locked_until,
          retryAfterSeconds: Math.max(1, Math.ceil((Date.parse(existing.locked_until) - now) / 1000)),
        };
      }

      const resetWindow =
        !existing || existing.window_started_at < lockCutoffIso || Boolean(existing.locked_until);
      const nextAttempts = resetWindow ? 1 : existing.failed_attempts + 1;
      const nextWindowStart = resetWindow ? nowIso : existing.window_started_at;
      const lockedUntil = nextAttempts >= MAX_PIN_ATTEMPTS ? candidateLockUntil : null;

      tx.execute(
        `INSERT INTO kds_pin_attempts (rate_key, kitchen_id, failed_attempts, window_started_at, locked_until, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(rate_key) DO UPDATE SET
           failed_attempts = excluded.failed_attempts,
           window_started_at = excluded.window_started_at,
           locked_until = excluded.locked_until,
           updated_at = excluded.updated_at`,
        [rateKey, kitchenId, nextAttempts, nextWindowStart, lockedUntil, nowIso],
      );

      this.recordAuditLog(tx, {
        kitchenId,
        staffId: staffId ?? null,
        staffName: 'Unknown Operator',
        staffRole: 'SYSTEM',
        deviceId: deviceId ?? null,
        actionType: 'STAFF_PIN_FAILED',
        targetType: 'STAFF_PIN',
        targetId: staffId ?? kitchenId,
        reason: lockedUntil
          ? `PIN attempts locked for ${PIN_LOCK_MINUTES}m after ${MAX_PIN_ATTEMPTS} invalid guesses`
          : 'Invalid staff PIN presented',
        occurredAt: nowIso,
      });

      return {
        lockedUntil,
        retryAfterSeconds: lockedUntil ? PIN_LOCK_MINUTES * 60 : 0,
      };
    });
  }

  public async verifyPin(
    body: StaffPinAuthRequest,
    actorContext?: { ip?: string; userId?: string },
  ): Promise<StaffPinAuthResponse> {
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    // Anchor rate-limiting to authenticated operator & source IP rather than client-controlled deviceId (SEC-KDS-001)
    const clientKey = `${actorContext?.userId ?? 'anon'}:${actorContext?.ip ?? 'local'}`;
    const ipWindowKey = `ip:${body.kitchenId}:${actorContext?.ip ?? 'local'}`;
    this.enforcePinAttemptRateWindow(ipWindowKey);

    const rateKey = body.staffId
      ? `pin:${body.kitchenId}:${body.staffId}:${clientKey}`
      : `pin:${body.kitchenId}:anon:${clientKey}`;

    const preLock = this.db.queryOne<{ locked_until: string | null }>(
      `SELECT locked_until FROM kds_pin_attempts WHERE rate_key = ?`,
      [rateKey],
    );
    if (preLock?.locked_until && Date.parse(preLock.locked_until) > now) {
      const retryAfterSeconds = Math.max(1, Math.ceil((Date.parse(preLock.locked_until) - now) / 1000));
      throw new AppError(
        'STAFF_PIN_LOCKED',
        `Too many invalid PIN attempts. Retry in ${retryAfterSeconds}s.`,
        423,
        { retryAfterSeconds },
      );
    }

    const lookupHmac = hmacSha256Hex(
      `${body.kitchenId}:${body.pin}`,
      this.env.OTP_PEPPER_SECRET,
    );

    const row = body.staffId
      ? this.db.queryOne<StaffPinRow>(
          `SELECT * FROM kds_staff_pins WHERE id = ? AND kitchen_id = ? AND is_active = 1`,
          [body.staffId, body.kitchenId],
        )
      : this.db.queryOne<StaffPinRow>(
          `SELECT * FROM kds_staff_pins WHERE kitchen_id = ? AND pin_lookup_hmac = ? AND is_active = 1`,
          [body.kitchenId, lookupHmac],
        );

    if (!row) {
      const lockState = this.recordUnknownPinFailure(
        rateKey,
        body.kitchenId,
        body.staffId,
        body.deviceId,
      );
      if (lockState.lockedUntil) {
        throw new AppError(
          'STAFF_PIN_LOCKED',
          `PIN locked for ${PIN_LOCK_MINUTES} minutes after ${MAX_PIN_ATTEMPTS} failed attempts.`,
          423,
          { retryAfterSeconds: lockState.retryAfterSeconds },
        );
      }
      throw new AppError('INVALID_STAFF_PIN', 'Invalid staff PIN for this kitchen.', 401);
    }

    if (row.locked_until && Date.parse(row.locked_until) > now) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((Date.parse(row.locked_until) - now) / 1000),
      );
      throw new AppError(
        'STAFF_PIN_LOCKED',
        `Too many invalid PIN attempts for ${row.staff_name}. Retry in ${retryAfterSeconds}s.`,
        423,
        { retryAfterSeconds },
      );
    }

    const valid = verifyStaffPinSecret(body.pin, row.pin_salt, row.pin_hash);
    if (!valid) {
      const candidateLock = new Date(now + PIN_LOCK_MINUTES * 60 * 1000).toISOString();
      const lockedAfterFail = this.db.withTransaction((tx) => {
        tx.execute(
          `UPDATE kds_staff_pins
           SET failed_attempts = CASE
                 WHEN locked_until IS NOT NULL AND locked_until <= ? THEN 1
                 ELSE failed_attempts + 1
               END,
               locked_until = CASE
                 WHEN (CASE WHEN locked_until IS NOT NULL AND locked_until <= ? THEN 1 ELSE failed_attempts + 1 END) >= ?
                 THEN ?
                 ELSE NULL
               END,
               updated_at = ?
           WHERE id = ?`,
          [nowIso, nowIso, MAX_PIN_ATTEMPTS, candidateLock, nowIso, row.id],
        );
        const updatedRow = tx.queryOne<{ locked_until: string | null }>(
          `SELECT locked_until FROM kds_staff_pins WHERE id = ?`,
          [row.id],
        );
        this.recordAuditLog(tx, {
          kitchenId: body.kitchenId,
          staffId: row.id,
          staffName: row.staff_name,
          staffRole: row.staff_role,
          deviceId: body.deviceId ?? null,
          actionType: 'STAFF_PIN_FAILED',
          targetType: 'STAFF_PIN',
          targetId: row.id,
          reason: updatedRow?.locked_until ? 'PIN locked after 5 failed attempts' : 'Wrong PIN',
          occurredAt: nowIso,
        });
        return updatedRow?.locked_until ?? null;
      });
      if (lockedAfterFail) {
        throw new AppError(
          'STAFF_PIN_LOCKED',
          `PIN locked for ${PIN_LOCK_MINUTES} minutes after 5 failed attempts.`,
          423,
          { retryAfterSeconds: PIN_LOCK_MINUTES * 60 },
        );
      }
      throw new AppError('INVALID_STAFF_PIN', 'Invalid staff PIN.', 401);
    }

    this.db.withTransaction((tx) => {
      tx.execute(
        `UPDATE kds_staff_pins SET failed_attempts = 0, locked_until = NULL, updated_at = ? WHERE id = ?`,
        [nowIso, row.id],
      );
      tx.execute(`DELETE FROM kds_pin_attempts WHERE rate_key = ? OR rate_key = ?`, [
        rateKey,
        `pin:${body.kitchenId}:anon:${clientKey}`,
      ]);
    });

    const staffActionToken = await new SignJWT({
      typ: 'staff_action',
      staffId: row.id,
      staffName: row.staff_name,
      role: row.staff_role,
      kitchenId: row.kitchen_id,
      assignedStation: row.assigned_station,
      deviceId: body.deviceId ?? null,
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(row.id)
      .setIssuer(STAFF_ACTION_JWT_ISSUER)
      .setAudience(STAFF_ACTION_JWT_AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(`${STAFF_TOKEN_TTL_SECONDS}s`)
      .sign(this.staffActionKey);

    this.recordAuditLog(this.db, {
      kitchenId: row.kitchen_id,
      staffId: row.id,
      staffName: row.staff_name,
      staffRole: row.staff_role,
      deviceId: body.deviceId ?? null,
      actionType: 'STAFF_PIN_VERIFIED',
      targetType: 'STAFF_PIN',
      targetId: row.id,
      reason: `Verified ${row.staff_role} PIN session`,
    });

    return {
      staffId: row.id,
      staffName: row.staff_name,
      role: row.staff_role,
      assignedStation: row.assigned_station,
      kitchenId: row.kitchen_id,
      staffActionToken,
      expiresInSeconds: STAFF_TOKEN_TTL_SECONDS,
      verifiedAt: nowIso,
    };
  }

  public async verifyStaffToken(
    token: string,
    expectedKitchenId?: string,
    allowedRoles?: KdsStaffRole[],
  ): Promise<StaffActionClaims> {
    try {
      const { payload } = await jwtVerify(token, this.staffActionKey, {
        algorithms: ['HS256'],
        issuer: STAFF_ACTION_JWT_ISSUER,
        audience: STAFF_ACTION_JWT_AUDIENCE,
      });
      if (
        payload.typ !== 'staff_action' ||
        typeof payload.staffId !== 'string' ||
        typeof payload.staffName !== 'string' ||
        typeof payload.role !== 'string' ||
        typeof payload.kitchenId !== 'string'
      ) {
        throw new AppError('UNAUTHORIZED', 'Invalid staff action token.', 401);
      }

      if (expectedKitchenId && payload.kitchenId !== expectedKitchenId) {
        throw new AppError(
          'FORBIDDEN',
          `Staff PIN token belongs to ${payload.kitchenId}, not ${expectedKitchenId}.`,
          403,
        );
      }

      const role = payload.role as KdsStaffRole;
      if (allowedRoles && !allowedRoles.includes(role)) {
        throw new AppError(
          'FORBIDDEN',
          `Action requires staff PIN role [${allowedRoles.join(', ')}]; current role is ${role}.`,
          403,
        );
      }

      return {
        staffId: payload.staffId,
        staffName: payload.staffName,
        role,
        kitchenId: payload.kitchenId,
        assignedStation: (payload.assignedStation as PrepStation | null | undefined) ?? null,
        deviceId: typeof payload.deviceId === 'string' ? payload.deviceId : null,
      };
    } catch (err) {
      if (err instanceof AppError) {
        throw err;
      }
      throw new AppError('UNAUTHORIZED', 'Expired or invalid X-Staff-Action-Token.', 401);
    }
  }

  public async requireStaffRoles(
    request: FastifyRequest,
    expectedKitchenId: string,
    allowedRoles: KdsStaffRole[],
  ): Promise<StaffActionClaims> {
    const rawHeader = request.headers['x-staff-action-token'];
    const token = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
    if (!token || !token.trim()) {
      throw new AppError(
        'UNAUTHORIZED',
        `X-Staff-Action-Token header (verified PIN for [${allowedRoles.join(', ')}]) is required.`,
        401,
      );
    }
    return this.verifyStaffToken(token.trim(), expectedKitchenId, allowedRoles);
  }

  public async tryExtractStaffToken(
    request: FastifyRequest,
    expectedKitchenId: string,
  ): Promise<StaffActionClaims | null> {
    const rawHeader = request.headers['x-staff-action-token'];
    const token = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
    if (!token || !token.trim()) {
      return null;
    }
    return this.verifyStaffToken(token.trim(), expectedKitchenId);
  }

  public recordAuditLog(
    txOrDb: DbClient,
    params: {
      kitchenId: string;
      staffId?: string | null;
      staffName: string;
      staffRole: KdsStaffRole | 'SYSTEM';
      deviceId?: string | null;
      actionType: KdsAuditActionType;
      targetType: string;
      targetId: string;
      reason?: string | null;
      metadata?: Record<string, unknown> | null;
      mutationId?: string | null;
      occurredAt?: string;
    },
  ): string {
    const id = `aud_${randomUUID()}`;
    const occurredAt = params.occurredAt ?? new Date().toISOString();
    txOrDb.execute(
      `INSERT OR IGNORE INTO kds_audit_logs (
        id, kitchen_id, staff_id, staff_name, staff_role, device_id,
        action_type, target_type, target_id, reason, metadata_json, mutation_id, occurred_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        params.kitchenId,
        params.staffId ?? null,
        params.staffName,
        params.staffRole,
        params.deviceId ?? null,
        params.actionType,
        params.targetType,
        params.targetId,
        params.reason ?? null,
        params.metadata ? JSON.stringify(params.metadata) : null,
        params.mutationId ?? null,
        occurredAt,
      ],
    );
    return id;
  }

  public listAuditLogs(params: {
    kitchenId: string;
    actionType?: string;
    staffId?: string;
    cursor?: string;
    limit?: number;
  }): { items: KdsAuditLog[]; nextCursor: string | null } {
    const limit = clampLimit(params.limit, 25, 100);
    const offset = decodeOffsetCursor(params.cursor);
    const clauses: string[] = ['kitchen_id = ?'];
    const values: (string | number)[] = [params.kitchenId];

    if (params.actionType) {
      clauses.push('action_type = ?');
      values.push(params.actionType);
    }
    if (params.staffId) {
      clauses.push('staff_id = ?');
      values.push(params.staffId);
    }

    const rows = this.db.queryAll<AuditLogRow>(
      `SELECT * FROM kds_audit_logs
       WHERE ${clauses.join(' AND ')}
       ORDER BY occurred_at DESC
       LIMIT ? OFFSET ?`,
      [...values, limit + 1, offset],
    );

    const hasMore = rows.length > limit;
    const sliced = hasMore ? rows.slice(0, limit) : rows;
    return {
      items: sliced.map((r) => ({
        id: r.id,
        kitchenId: r.kitchen_id,
        staffId: r.staff_id,
        staffName: r.staff_name,
        staffRole: r.staff_role,
        deviceId: r.device_id,
        actionType: r.action_type,
        targetType: r.target_type,
        targetId: r.target_id,
        reason: r.reason,
        metadata: r.metadata_json ? (JSON.parse(r.metadata_json) as Record<string, unknown>) : null,
        occurredAt: r.occurred_at,
      })),
      nextCursor: hasMore ? encodeOffsetCursor(offset + limit) : null,
    };
  }
}
