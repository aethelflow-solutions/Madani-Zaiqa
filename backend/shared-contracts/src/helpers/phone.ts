const INDIAN_E164_REGEX = /^\+91[6-9]\d{9}$/;

/** Normalizes 10-digit, 0-prefixed, or +91 Indian mobile strings into `+91XXXXXXXXXX`, or null if invalid. */
export function normalizeIndianPhone(rawInput: string): string | null {
  const digits = rawInput.replace(/[\s\-()]/g, '').replace(/^\+/, '');
  let localTen: string | null = null;

  if (digits.length === 10) {
    localTen = digits;
  } else if (digits.length === 11 && digits.startsWith('0')) {
    localTen = digits.slice(1);
  } else if (digits.length === 12 && digits.startsWith('91')) {
    localTen = digits.slice(2);
  }

  if (!localTen) {
    return null;
  }

  const candidate = `+91${localTen}`;
  return INDIAN_E164_REGEX.test(candidate) ? candidate : null;
}

/** Formats `+919876543210` -> `+91 98765 43210`. */
export function formatIndianPhoneDisplay(phoneE164: string): string {
  const normalized = normalizeIndianPhone(phoneE164);
  if (!normalized) {
    return phoneE164;
  }
  return `+91 ${normalized.slice(3, 8)} ${normalized.slice(8)}`;
}

/** Masks Indian phone for KDS display: `+919876543210` -> `••••3210`. */
export function maskIndianPhone(phoneE164: string): string {
  const normalized = normalizeIndianPhone(phoneE164);
  const digits = normalized ?? phoneE164;
  return `••••${digits.slice(-4)}`;
}
