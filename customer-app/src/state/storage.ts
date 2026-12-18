import * as SecureStore from 'expo-secure-store';
import { MMKV } from 'react-native-mmkv';
import type { StateStorage } from 'zustand/middleware';

/**
 * Synchronous JSI-backed MMKV instance for non-sensitive client state
 * (multi-brand cart, theme preference, cached catalog, recent searches).
 * JWT tokens are strictly isolated in expo-secure-store.
 */
export const mmkv = new MMKV({ id: 'kitchenroof-storage' });

export const mmkvStorage: StateStorage = {
  getItem: (name: string): string | null => {
    const value = mmkv.getString(name);
    return value ?? null;
  },
  setItem: (name: string, value: string): void => {
    mmkv.set(name, value);
  },
  removeItem: (name: string): void => {
    mmkv.delete(name);
  },
};

export const MMKV_KEYS = {
  THEME_PREFERENCE: 'kitchenroof.theme.preference',
  RECENT_SEARCHES: 'kitchenroof.search.recent',
  HOME_CATALOG_CACHE: 'kitchenroof.catalog.home',
  BRAND_MENU_CACHE_PREFIX: 'kitchenroof.catalog.brand.',
} as const;

export function readMmkvJson<T>(key: string): T | null {
  try {
    const raw = mmkv.getString(key);
    if (!raw) {
      return null;
    }
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function writeMmkvJson<T>(key: string, value: T): void {
  try {
    mmkv.set(key, JSON.stringify(value));
  } catch {
    // Best-effort offline cache write
  }
}

const SECURE_KEYS = {
  ACCESS_TOKEN: 'kitchenroof_access_token',
  REFRESH_TOKEN: 'kitchenroof_refresh_token',
  USER_JSON: 'kitchenroof_auth_user',
} as const;

export interface StoredSecureSession {
  accessToken: string | null;
  refreshToken: string | null;
  userJson: string | null;
}

/** SecureStore adapter exclusively for JWT access/refresh tokens and auth user profile. */
export const secureTokenStorage = {
  async loadSession(): Promise<StoredSecureSession> {
    const [accessToken, refreshToken, userJson] = await Promise.all([
      SecureStore.getItemAsync(SECURE_KEYS.ACCESS_TOKEN),
      SecureStore.getItemAsync(SECURE_KEYS.REFRESH_TOKEN),
      SecureStore.getItemAsync(SECURE_KEYS.USER_JSON),
    ]);
    return { accessToken, refreshToken, userJson };
  },

  async saveSession(accessToken: string, refreshToken: string, userJson: string): Promise<void> {
    await Promise.all([
      SecureStore.setItemAsync(SECURE_KEYS.ACCESS_TOKEN, accessToken),
      SecureStore.setItemAsync(SECURE_KEYS.REFRESH_TOKEN, refreshToken),
      SecureStore.setItemAsync(SECURE_KEYS.USER_JSON, userJson),
    ]);
  },

  async saveTokens(accessToken: string, refreshToken: string): Promise<void> {
    await Promise.all([
      SecureStore.setItemAsync(SECURE_KEYS.ACCESS_TOKEN, accessToken),
      SecureStore.setItemAsync(SECURE_KEYS.REFRESH_TOKEN, refreshToken),
    ]);
  },

  async saveUser(userJson: string): Promise<void> {
    await SecureStore.setItemAsync(SECURE_KEYS.USER_JSON, userJson);
  },

  async clearSession(): Promise<void> {
    await Promise.all([
      SecureStore.deleteItemAsync(SECURE_KEYS.ACCESS_TOKEN),
      SecureStore.deleteItemAsync(SECURE_KEYS.REFRESH_TOKEN),
      SecureStore.deleteItemAsync(SECURE_KEYS.USER_JSON),
    ]);
  },
};
