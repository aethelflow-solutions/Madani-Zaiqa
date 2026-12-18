import { createHash, createHmac, randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto';

export function sha256Hex(input: string | Buffer): string {
  return createHash('sha256').update(input).digest('hex');
}

export function hmacSha256Hex(input: string | Buffer, secret: string): string {
  return createHmac('sha256', secret).update(input).digest('hex');
}

export function safeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length || bufA.length === 0) {
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

export function generateNumericOtp(digits = 6): string {
  const min = 10 ** (digits - 1);
  const max = 10 ** digits;
  return randomInt(min, max).toString();
}

export function generateOpaqueToken(byteLength = 48): string {
  return randomBytes(byteLength).toString('base64url');
}

/** Deterministic canonical JSON serialization for request hashing / idempotency checks. */
export function canonicalJsonStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJsonStringify(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const sortedKeys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  const entries = sortedKeys.map((k) => `${JSON.stringify(k)}:${canonicalJsonStringify(obj[k])}`);
  return `{${entries.join(',')}}`;
}

/** Hashes a 4-6 digit Staff PIN using salted scrypt plus a per-kitchen keyed HMAC lookup key. */
export function hashStaffPin(
  kitchenId: string,
  pin: string,
  pepperSecret: string,
): { pinHash: string; pinSalt: string; pinLookupHmac: string } {
  const pinSalt = randomBytes(16).toString('hex');
  const pinHash = scryptSync(pin, pinSalt, 32).toString('hex');
  const pinLookupHmac = hmacSha256Hex(`${kitchenId}:${pin}`, pepperSecret);
  return { pinHash, pinSalt, pinLookupHmac };
}

export function verifyStaffPinSecret(pin: string, pinSalt: string, expectedHash: string): boolean {
  const actual = scryptSync(pin, pinSalt, 32).toString('hex');
  return safeEqualHex(actual, expectedHash);
}
