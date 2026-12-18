interface SimpleKvStorage {
  getString(key: string): string | undefined;
  set(key: string, value: string): void;
  delete(key: string): void;
  recrypt?: (encryptionKey: string | undefined) => void;
}

class MemoryKvStorage implements SimpleKvStorage {
  private readonly map = new Map<string, string>();
  public getString(key: string): string | undefined {
    return this.map.get(key);
  }
  public set(key: string, value: string): void {
    this.map.set(key, value);
  }
  public delete(key: string): void {
    this.map.delete(key);
  }
}

function createMmkvInstance(id: string, encryptionKey?: string): SimpleKvStorage {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('react-native-mmkv') as {
      MMKV?: new (opts: { id: string; encryptionKey?: string }) => SimpleKvStorage;
      createMMKV?: (opts: { id: string; encryptionKey?: string }) => SimpleKvStorage;
    };
    if (typeof mod.createMMKV === 'function') {
      return mod.createMMKV(encryptionKey ? { id, encryptionKey } : { id });
    }
    if (typeof mod.MMKV === 'function') {
      return new mod.MMKV(encryptionKey ? { id, encryptionKey } : { id });
    }
  } catch {
    // Headless or web fallback
  }
  return new MemoryKvStorage();
}

export let kdsKvStorage: SimpleKvStorage = createMmkvInstance('kitchenroof-kds-store');

/** Upgrades non-secret settings KV store to Android Keystore-backed AES encryption once Keystore is ready. */
export function upgradeMmkvWithEncryptionKey(encryptionKey: string): void {
  try {
    if (typeof kdsKvStorage.recrypt === 'function') {
      kdsKvStorage.recrypt(encryptionKey);
      return;
    }
    const encrypted = createMmkvInstance('kitchenroof-kds-store-v2', encryptionKey);
    if (!(encrypted instanceof MemoryKvStorage)) {
      kdsKvStorage = encrypted;
    }
  } catch {
    // Preserve active storage handle in headless/test contexts
  }
}

export const kdsJsonKv = {
  get<T>(key: string): T | null {
    const raw = kdsKvStorage.getString(key);
    if (!raw) {
      return null;
    }
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  },
  set<T>(key: string, val: T): void {
    kdsKvStorage.set(key, JSON.stringify(val));
  },
  remove(key: string): void {
    kdsKvStorage.delete(key);
  },
};
