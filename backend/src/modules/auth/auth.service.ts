import { randomUUID } from 'node:crypto';
import {
  type AuthSessionResponse,
  type AuthTokens,
  type AuthUser,
  type OtpRequestResponse,
  type PrepStation,
  type UpdatePreferencesBody,
  type UserRole,
  normalizeIndianPhone,
} from '@kitchenroof/shared-contracts';
import { SignJWT, jwtVerify } from 'jose';
import type { NotificationAdapter } from '../../adapters/notifications.js';
import type { AppEnv } from '../../config/env.js';
import type { DbClient } from '../../db/client.js';
import {
  generateNumericOtp,
  generateOpaqueToken,
  hmacSha256Hex,
  safeEqualHex,
  sha256Hex,
} from '../../lib/crypto.js';
import { AppError } from '../../lib/errors.js';

interface UserRow {
  id: string;
  phone_e164: string;
  name: string | null;
  email: string | null;
  role: UserRole;
  assigned_kitchen_id: string | null;
  assigned_prep_station: PrepStation | null;
  whatsapp_opt_in: number;
  push_opt_in: number;
  is_active: number;
  created_at: string;
  updated_at: string;
}

interface OtpChallengeRow {
  id: string;
  phone_e164: string;
  otp_hash: string;
  otp_salt: string;
  attempt_count: number;
  locked_until: string | null;
  expires_at: string;
  consumed_at: string | null;
  created_at: string;
}

interface SessionRow {
  id: string;
  user_id: string;
  token_family_id: string;
  refresh_token_hash: string;
  device_info: string | null;
  expires_at: string;
  revoked_at: string | null;
  replaced_by_session_id: string | null;
}

export interface AccessTokenClaims {
  sub: string;
  role: UserRole;
  assignedKitchenId: string | null;
  assignedPrepStation: PrepStation | null;
  jti: string;
}

const OTP_TTL_SECONDS = 300;
const OTP_RESEND_COOLDOWN_SECONDS = 30;
const OTP_MAX_REQUESTS_5M = 3;
const OTP_MAX_FAILED_ATTEMPTS = 5;
const OTP_LOCKOUT_SECONDS = 900;

function mapUserRow(row: UserRow): AuthUser {
  return {
    id: row.id,
    phoneE164: row.phone_e164,
    name: row.name,
    email: row.email,
    role: row.role,
    assignedKitchenId: row.assigned_kitchen_id,
    assignedPrepStation: row.assigned_prep_station,
    whatsappOptIn: row.whatsapp_opt_in === 1,
    pushOptIn: row.push_opt_in === 1,
    createdAt: row.created_at,
  };
}

export class AuthService {
  private readonly accessKey: Uint8Array;

  constructor(
    private readonly db: DbClient,
    private readonly env: AppEnv,
    private readonly notifications: NotificationAdapter,
  ) {
    this.accessKey = new TextEncoder().encode(env.JWT_ACCESS_SECRET);
  }

  public async requestOtp(phoneRaw: string, ipAddress?: string): Promise<OtpRequestResponse> {
    const phoneE164 = normalizeIndianPhone(phoneRaw);
    if (!phoneE164) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Enter a valid 10-digit Indian +91 mobile number starting with 6-9.',
        422,
      );
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    const activeLock = this.db.queryOne<{ locked_until: string }>(
      `SELECT locked_until FROM otp_challenges
       WHERE phone_e164 = ? AND locked_until IS NOT NULL AND locked_until > ?
       ORDER BY created_at DESC LIMIT 1`,
      [phoneE164, nowIso],
    );
    if (activeLock) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((Date.parse(activeLock.locked_until) - nowMs) / 1000),
      );
      throw new AppError(
        'OTP_LOCKED',
        'Too many incorrect OTP attempts. Please try again after lockout expires.',
        423,
        { retryAfterSeconds },
      );
    }

    const latestChallenge = this.db.queryOne<{ created_at: string }>(
      `SELECT created_at FROM otp_challenges WHERE phone_e164 = ? ORDER BY created_at DESC LIMIT 1`,
      [phoneE164],
    );
    if (latestChallenge) {
      const elapsedSec = (nowMs - Date.parse(latestChallenge.created_at)) / 1000;
      if (elapsedSec < OTP_RESEND_COOLDOWN_SECONDS) {
        const retryAfterSeconds = Math.max(1, Math.ceil(OTP_RESEND_COOLDOWN_SECONDS - elapsedSec));
        throw new AppError(
          'RATE_LIMITED',
          `Please wait ${retryAfterSeconds}s before requesting another OTP.`,
          429,
          { retryAfterSeconds },
        );
      }
    }

    const fiveMinAgoIso = new Date(nowMs - 5 * 60 * 1000).toISOString();
    const recentCount = this.db.queryOne<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM otp_challenges WHERE phone_e164 = ? AND created_at >= ?`,
      [phoneE164, fiveMinAgoIso],
    );
    if ((recentCount?.cnt ?? 0) >= OTP_MAX_REQUESTS_5M) {
      throw new AppError(
        'RATE_LIMITED',
        'Maximum 3 OTP requests allowed within 5 minutes. Please wait before retrying.',
        429,
        { retryAfterSeconds: 300 },
      );
    }

    if (ipAddress) {
      const ipRecent = this.db.queryOne<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt FROM otp_challenges WHERE ip_address = ? AND created_at >= ?`,
        [ipAddress, fiveMinAgoIso],
      );
      if ((ipRecent?.cnt ?? 0) >= 15) {
        throw new AppError(
          'RATE_LIMITED',
          'Too many OTP requests from this network. Please retry shortly.',
          429,
          { retryAfterSeconds: 300 },
        );
      }
    }

    const otp = generateNumericOtp(6);
    const otpSalt = generateOpaqueToken(16);
    const otpHash = hmacSha256Hex(`${otpSalt}:${otp}`, this.env.OTP_PEPPER_SECRET);
    const challengeId = `otp_${randomUUID()}`;
    const expiresAt = new Date(nowMs + OTP_TTL_SECONDS * 1000).toISOString();

    this.db.execute(
      `INSERT INTO otp_challenges (
        id, phone_e164, otp_hash, otp_salt, attempt_count, locked_until,
        expires_at, consumed_at, ip_address, created_at
      ) VALUES (?, ?, ?, ?, 0, NULL, ?, NULL, ?, ?)`,
      [challengeId, phoneE164, otpHash, otpSalt, expiresAt, ipAddress ?? null, nowIso],
    );

    await this.notifications.sendSmsOtp(phoneE164, otp);

    const showPreview = this.env.EXPOSE_DEV_OTP_PREVIEW && this.env.NODE_ENV !== 'production';
    return {
      challengeId,
      phoneE164,
      expiresInSeconds: OTP_TTL_SECONDS,
      resendAfterSeconds: OTP_RESEND_COOLDOWN_SECONDS,
      ...(showPreview ? { devOtpPreview: otp } : {}),
    };
  }

  public async verifyOtp(input: {
    challengeId: string;
    phone: string;
    otp: string;
    deviceInfo?: string;
  }): Promise<AuthSessionResponse> {
    const phoneE164 = normalizeIndianPhone(input.phone);
    if (!phoneE164) {
      throw new AppError('VALIDATION_ERROR', 'Invalid Indian mobile number.', 422);
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    const activeLock = this.db.queryOne<{ locked_until: string }>(
      `SELECT locked_until FROM otp_challenges
       WHERE phone_e164 = ? AND locked_until IS NOT NULL AND locked_until > ?
       ORDER BY created_at DESC LIMIT 1`,
      [phoneE164, nowIso],
    );
    if (activeLock) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((Date.parse(activeLock.locked_until) - nowMs) / 1000),
      );
      throw new AppError(
        'OTP_LOCKED',
        'Account OTP verification temporarily locked due to 5 failed attempts.',
        423,
        { retryAfterSeconds },
      );
    }

    const challenge = this.db.queryOne<OtpChallengeRow>(
      `SELECT * FROM otp_challenges WHERE id = ? AND phone_e164 = ?`,
      [input.challengeId, phoneE164],
    );
    if (!challenge || challenge.consumed_at !== null) {
      throw new AppError('INVALID_OTP', 'OTP challenge is invalid or already used.', 401);
    }
    if (Date.parse(challenge.expires_at) <= nowMs) {
      throw new AppError('INVALID_OTP', 'OTP has expired. Request a new code.', 401);
    }

    const candidateHash = hmacSha256Hex(
      `${challenge.otp_salt}:${input.otp}`,
      this.env.OTP_PEPPER_SECRET,
    );
    const isMatch = safeEqualHex(candidateHash, challenge.otp_hash);

    if (!isMatch) {
      const nextAttempts = challenge.attempt_count + 1;
      if (nextAttempts >= OTP_MAX_FAILED_ATTEMPTS) {
        const lockedUntil = new Date(nowMs + OTP_LOCKOUT_SECONDS * 1000).toISOString();
        this.db.execute(
          `UPDATE otp_challenges SET attempt_count = ?, locked_until = ? WHERE id = ?`,
          [nextAttempts, lockedUntil, challenge.id],
        );
        throw new AppError(
          'OTP_LOCKED',
          '5 consecutive wrong OTP attempts. Locked for 15 minutes.',
          423,
          { retryAfterSeconds: OTP_LOCKOUT_SECONDS },
        );
      }

      this.db.execute(`UPDATE otp_challenges SET attempt_count = ? WHERE id = ?`, [
        nextAttempts,
        challenge.id,
      ]);
      throw new AppError(
        'INVALID_OTP',
        `Incorrect OTP. ${OTP_MAX_FAILED_ATTEMPTS - nextAttempts} attempt(s) remaining.`,
        401,
      );
    }

    const { user, isNewUser, sessionId, refreshToken } = this.db.withTransaction((tx) => {
      const consumedRes = tx.execute(
        `UPDATE otp_challenges SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL`,
        [nowIso, challenge.id],
      );
      if (consumedRes.changes !== 1) {
        throw new AppError('INVALID_OTP', 'OTP challenge is invalid or already used.', 401);
      }

      let existingUser = tx.queryOne<UserRow>(`SELECT * FROM users WHERE phone_e164 = ?`, [
        phoneE164,
      ]);
      let created = false;
      if (!existingUser) {
        created = true;
        const userId = `usr_${randomUUID()}`;
        tx.execute(
          `INSERT INTO users (
            id, phone_e164, name, email, role, assigned_kitchen_id, assigned_prep_station,
            whatsapp_opt_in, push_opt_in, is_active, created_at, updated_at
          ) VALUES (?, ?, NULL, NULL, 'CUSTOMER', NULL, NULL, 0, 1, 1, ?, ?)`,
          [userId, phoneE164, nowIso, nowIso],
        );
        existingUser = tx.queryOne<UserRow>(`SELECT * FROM users WHERE id = ?`, [userId])!;
      }

      if (existingUser.is_active !== 1) {
        throw new AppError('FORBIDDEN', 'Account is deactivated.', 403);
      }

      const rawRefreshToken = generateOpaqueToken(48);
      const refreshHash = sha256Hex(rawRefreshToken);
      const newSessionId = `ses_${randomUUID()}`;
      const familyId = `fam_${randomUUID()}`;
      const refreshExpiresAt = new Date(
        nowMs + this.env.REFRESH_TOKEN_TTL_SECONDS * 1000,
      ).toISOString();

      tx.execute(
        `INSERT INTO sessions (
          id, user_id, token_family_id, refresh_token_hash, device_info,
          expires_at, revoked_at, replaced_by_session_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, ?)`,
        [
          newSessionId,
          existingUser.id,
          familyId,
          refreshHash,
          input.deviceInfo ?? null,
          refreshExpiresAt,
          nowIso,
        ],
      );

      return {
        user: mapUserRow(existingUser),
        isNewUser: created,
        sessionId: newSessionId,
        refreshToken: rawRefreshToken,
      };
    });

    const tokens = await this.issueTokens(user, refreshToken, sessionId);
    return { user, tokens, isNewUser };
  }

  public async refreshTokens(refreshToken: string): Promise<{ tokens: AuthTokens }> {
    const refreshHash = sha256Hex(refreshToken);
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    const session = this.db.queryOne<SessionRow>(
      `SELECT * FROM sessions WHERE refresh_token_hash = ?`,
      [refreshHash],
    );
    if (!session) {
      throw new AppError('UNAUTHORIZED', 'Invalid refresh token.', 401);
    }

    if (session.revoked_at !== null || session.replaced_by_session_id !== null) {
      // Refresh token reuse detected -> revoke entire token family immediately!
      this.db.execute(
        `UPDATE sessions SET revoked_at = COALESCE(revoked_at, ?) WHERE token_family_id = ?`,
        [nowIso, session.token_family_id],
      );
      throw new AppError(
        'TOKEN_REUSE_DETECTED',
        'Refresh token reuse detected. Session family has been revoked.',
        401,
      );
    }

    if (Date.parse(session.expires_at) <= nowMs) {
      this.db.execute(`UPDATE sessions SET revoked_at = ? WHERE id = ?`, [nowIso, session.id]);
      throw new AppError('UNAUTHORIZED', 'Refresh token expired. Please sign in again.', 401);
    }

    const userRow = this.db.queryOne<UserRow>(`SELECT * FROM users WHERE id = ?`, [
      session.user_id,
    ]);
    if (!userRow || userRow.is_active !== 1) {
      throw new AppError('UNAUTHORIZED', 'User session is inactive.', 401);
    }

    const nextRefreshToken = generateOpaqueToken(48);
    const nextRefreshHash = sha256Hex(nextRefreshToken);
    const nextSessionId = `ses_${randomUUID()}`;
    const nextExpiresAt = new Date(
      nowMs + this.env.REFRESH_TOKEN_TTL_SECONDS * 1000,
    ).toISOString();

    this.db.withTransaction((tx) => {
      tx.execute(
        `UPDATE sessions SET revoked_at = ?, replaced_by_session_id = ? WHERE id = ?`,
        [nowIso, nextSessionId, session.id],
      );
      tx.execute(
        `INSERT INTO sessions (
          id, user_id, token_family_id, refresh_token_hash, device_info,
          expires_at, revoked_at, replaced_by_session_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, ?)`,
        [
          nextSessionId,
          userRow.id,
          session.token_family_id,
          nextRefreshHash,
          session.device_info,
          nextExpiresAt,
          nowIso,
        ],
      );
    });

    const tokens = await this.issueTokens(mapUserRow(userRow), nextRefreshToken, nextSessionId);
    return { tokens };
  }

  public logout(userId: string, refreshToken?: string): void {
    const nowIso = new Date().toISOString();
    if (refreshToken) {
      const hash = sha256Hex(refreshToken);
      const session = this.db.queryOne<{ token_family_id: string }>(
        `SELECT token_family_id FROM sessions WHERE refresh_token_hash = ? AND user_id = ?`,
        [hash, userId],
      );
      if (session) {
        this.db.execute(
          `UPDATE sessions SET revoked_at = COALESCE(revoked_at, ?) WHERE token_family_id = ?`,
          [nowIso, session.token_family_id],
        );
        return;
      }
    }
    this.db.execute(
      `UPDATE sessions SET revoked_at = COALESCE(revoked_at, ?) WHERE user_id = ?`,
      [nowIso, userId],
    );
  }

  public getUserById(userId: string): AuthUser {
    const row = this.db.queryOne<UserRow>(`SELECT * FROM users WHERE id = ?`, [userId]);
    if (!row) {
      throw new AppError('NOT_FOUND', 'User not found.', 404);
    }
    return mapUserRow(row);
  }

  public updatePreferences(userId: string, body: UpdatePreferencesBody): AuthUser {
    const current = this.db.queryOne<UserRow>(`SELECT * FROM users WHERE id = ?`, [userId]);
    if (!current) {
      throw new AppError('NOT_FOUND', 'User not found.', 404);
    }
    const nowIso = new Date().toISOString();
    this.db.execute(
      `UPDATE users SET
        name = ?,
        email = ?,
        whatsapp_opt_in = ?,
        push_opt_in = ?,
        updated_at = ?
       WHERE id = ?`,
      [
        body.name !== undefined ? body.name : current.name,
        body.email !== undefined ? body.email : current.email,
        body.whatsappOptIn !== undefined
          ? body.whatsappOptIn
            ? 1
            : 0
          : current.whatsapp_opt_in,
        body.pushOptIn !== undefined ? (body.pushOptIn ? 1 : 0) : current.push_opt_in,
        nowIso,
        userId,
      ],
    );
    return this.getUserById(userId);
  }

  public registerPushToken(
    userId: string,
    expoPushToken: string,
    platform: 'ios' | 'android' | 'web',
  ): void {
    const nowIso = new Date().toISOString();
    this.db.execute(
      `INSERT INTO push_devices (id, user_id, expo_push_token, platform, is_active, updated_at, created_at)
       VALUES (?, ?, ?, ?, 1, ?, ?)
       ON CONFLICT(expo_push_token) DO UPDATE SET
         user_id = excluded.user_id,
         platform = excluded.platform,
         is_active = 1,
         updated_at = excluded.updated_at`,
      [`pdev_${randomUUID()}`, userId, expoPushToken, platform, nowIso, nowIso],
    );
  }

  public async issueTokens(
    user: AuthUser,
    refreshToken: string,
    jti: string = randomUUID(),
  ): Promise<AuthTokens> {
    const accessToken = await new SignJWT({
      typ: 'access',
      role: user.role,
      assignedKitchenId: user.assignedKitchenId,
      assignedPrepStation: user.assignedPrepStation,
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(user.id)
      .setJti(jti)
      .setIssuedAt()
      .setExpirationTime(`${this.env.ACCESS_TOKEN_TTL_SECONDS}s`)
      .sign(this.accessKey);

    return {
      accessToken,
      refreshToken,
      tokenType: 'Bearer',
      expiresInSeconds: this.env.ACCESS_TOKEN_TTL_SECONDS,
      refreshExpiresInSeconds: this.env.REFRESH_TOKEN_TTL_SECONDS,
    };
  }

  public async verifyAccessToken(token: string): Promise<AccessTokenClaims> {
    try {
      const { payload } = await jwtVerify(token, this.accessKey, {
        algorithms: ['HS256'],
      });
      if (
        !payload.sub ||
        typeof payload.role !== 'string' ||
        (payload.typ !== undefined && payload.typ !== 'access')
      ) {
        throw new AppError('UNAUTHORIZED', 'Invalid token claims.', 401);
      }
      return {
        sub: payload.sub,
        role: payload.role as UserRole,
        assignedKitchenId:
          typeof payload.assignedKitchenId === 'string' ? payload.assignedKitchenId : null,
        assignedPrepStation:
          typeof payload.assignedPrepStation === 'string'
            ? (payload.assignedPrepStation as PrepStation)
            : null,
        jti: typeof payload.jti === 'string' ? payload.jti : '',
      };
    } catch (err) {
      if (err instanceof AppError) {
        throw err;
      }
      throw new AppError('UNAUTHORIZED', 'Access token is missing, invalid, or expired.', 401);
    }
  }
}
