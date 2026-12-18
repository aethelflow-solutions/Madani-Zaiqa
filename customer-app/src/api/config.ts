import Constants from 'expo-constants';

interface AppExtraConfig {
  kitchenId?: string;
  apiBaseUrl?: string;
  wsBaseUrl?: string;
}

const extra = (Constants.expoConfig?.extra ?? {}) as AppExtraConfig;

function stripTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

export const API_CONFIG = {
  kitchenId: process.env.EXPO_PUBLIC_KITCHEN_ID ?? extra.kitchenId ?? 'kitchen_blr_01',
  apiBaseUrl: stripTrailingSlash(
    process.env.EXPO_PUBLIC_API_BASE_URL ?? extra.apiBaseUrl ?? 'http://localhost:4000',
  ),
  wsBaseUrl: stripTrailingSlash(
    process.env.EXPO_PUBLIC_WS_BASE_URL ?? extra.wsBaseUrl ?? 'ws://localhost:4000',
  ),
} as const;

/** Generates a UUID v4 string suitable for Idempotency-Key and X-Correlation-ID headers. */
export function generateUuidV4(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const r = Math.floor(Math.random() * 16);
    const v = char === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function generateCorrelationId(): string {
  return `cor_${generateUuidV4().replace(/-/g, '').slice(0, 16)}`;
}
