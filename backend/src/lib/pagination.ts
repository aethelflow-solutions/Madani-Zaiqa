import { AppError } from './errors.js';

export function encodeOffsetCursor(offset: number): string {
  return Buffer.from(JSON.stringify({ offset }), 'utf8').toString('base64url');
}

export function decodeOffsetCursor(cursor: string | undefined): number {
  if (!cursor) {
    return 0;
  }
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as {
      offset?: unknown;
    };
    if (typeof parsed.offset === 'number' && Number.isInteger(parsed.offset) && parsed.offset >= 0) {
      return parsed.offset;
    }
  } catch {
    // Fall through to validation error
  }
  throw new AppError('VALIDATION_ERROR', 'Invalid pagination cursor', 422);
}

export function clampLimit(rawLimit: number | undefined, defaultLimit = 20, maxLimit = 50): number {
  if (rawLimit === undefined) {
    return defaultLimit;
  }
  if (!Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > maxLimit) {
    throw new AppError('VALIDATION_ERROR', `limit must be between 1 and ${maxLimit}`, 422);
  }
  return rawLimit;
}
