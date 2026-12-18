import type { AuthUser, KdsStaffRole, PrepStation } from '@kitchenroof/shared-contracts';
import { create } from 'zustand';
import { kdsApiClient } from '../api/kdsClient';
import { kitchenHardwareService } from '../native/KitchenHardwareService';
import { kdsJsonKv, upgradeMmkvWithEncryptionKey } from '../storage/mmkv';

const TERMINAL_PROFILE_KEY = 'kds.terminal.profile.v1';
const SECURE_TOKENS_KEY = 'kds_terminal_tokens_v1';
const SECURE_OFFLINE_PINS_KEY = 'kds_offline_pin_profiles_v1';
const STAFF_TOKEN_TTL_MS = 15 * 60 * 1000;

export interface StaffPinSession {
  staffId: string;
  staffName: string;
  role: KdsStaffRole;
  assignedStation: PrepStation | null;
  kitchenId: string;
  /** Strictly in volatile RAM; never persisted to MMKV or SQLite (SEC-KDS-003). */
  staffActionToken: string;
  expiresAtMs: number;
  offlineMode?: boolean;
}

interface OfflinePinRecord {
  staffId: string;
  staffName: string;
  role: KdsStaffRole;
  assignedStation: PrepStation | null;
  kitchenId: string;
  pinDigest: string;
}

function hashOfflinePin(kitchenId: string, pin: string): string {
  let h1 = 2166136261;
  let h2 = 0x811c9dc5;
  const input = `kr_pin_v1:${kitchenId}:${pin}`;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 16777619);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 16777219);
  }
  return `${(h1 >>> 0).toString(16)}_${(h2 >>> 0).toString(16)}`;
}

interface AuthStoreState {
  accessToken: string | null;
  refreshToken: string | null;
  user: AuthUser | null;
  staffSession: StaffPinSession | null;
  offlinePinRecords: OfflinePinRecord[];
  hydrate: () => Promise<void>;
  setTerminalSession: (params: {
    user: AuthUser;
    accessToken: string;
    refreshToken: string;
  }) => void;
  setStaffSession: (session: StaffPinSession, verifiedPinPlain?: string) => void;
  verifyOfflinePin: (kitchenId: string, pin: string) => StaffPinSession | null;
  clearStaffSession: () => void;
  logoutTerminal: () => void;
  hasStaffRole: (roles: KdsStaffRole[]) => boolean;
}

export const useKdsAuthStore = create<AuthStoreState>((set, get) => ({
  accessToken: null,
  refreshToken: null,
  user: null,
  staffSession: null,
  offlinePinRecords: [],

  hydrate: async () => {
    try {
      const mmkvKey = await kitchenHardwareService.getOrCreateMmkvEncryptionKey();
      upgradeMmkvWithEncryptionKey(mmkvKey);

      const savedProfile = kdsJsonKv.get<AuthUser>(TERMINAL_PROFILE_KEY);
      const rawTokens = await kitchenHardwareService.getSecureItem(SECURE_TOKENS_KEY);
      const parsedTokens = rawTokens
        ? (JSON.parse(rawTokens) as { accessToken?: string; refreshToken?: string })
        : null;

      const rawPins = await kitchenHardwareService.getSecureItem(SECURE_OFFLINE_PINS_KEY);
      const parsedPins = rawPins ? (JSON.parse(rawPins) as OfflinePinRecord[]) : [];

      set((state) => ({
        user: savedProfile ?? state.user,
        accessToken: parsedTokens?.accessToken ?? state.accessToken,
        refreshToken: parsedTokens?.refreshToken ?? state.refreshToken,
        offlinePinRecords:
          Array.isArray(parsedPins) && parsedPins.length > 0
            ? parsedPins
            : state.offlinePinRecords,
        staffSession: state.staffSession,
      }));
    } catch {
      // Preserve in-memory state in headless/test runtimes
    }
  },

  setTerminalSession: ({ user, accessToken, refreshToken }) => {
    kdsJsonKv.set(TERMINAL_PROFILE_KEY, user);
    void kitchenHardwareService.saveSecureItem(
      SECURE_TOKENS_KEY,
      JSON.stringify({ accessToken, refreshToken }),
    );
    set({ user, accessToken, refreshToken });
  },

  setStaffSession: (session, verifiedPinPlain) => {
    set({ staffSession: session });
    if (verifiedPinPlain) {
      const digest = hashOfflinePin(session.kitchenId, verifiedPinPlain);
      const next = [
        ...get().offlinePinRecords.filter((r) => r.staffId !== session.staffId),
        {
          staffId: session.staffId,
          staffName: session.staffName,
          role: session.role,
          assignedStation: session.assignedStation,
          kitchenId: session.kitchenId,
          pinDigest: digest,
        },
      ];
      set({ offlinePinRecords: next });
      void kitchenHardwareService.saveSecureItem(SECURE_OFFLINE_PINS_KEY, JSON.stringify(next));
    }
  },

  verifyOfflinePin: (kitchenId, pin) => {
    const digest = hashOfflinePin(kitchenId, pin);
    const match = get().offlinePinRecords.find(
      (r) => r.kitchenId === kitchenId && r.pinDigest === digest,
    );
    if (!match) {
      return null;
    }
    const offlineSession: StaffPinSession = {
      staffId: match.staffId,
      staffName: match.staffName,
      role: match.role,
      assignedStation: match.assignedStation,
      kitchenId: match.kitchenId,
      staffActionToken: '',
      expiresAtMs: Date.now() + STAFF_TOKEN_TTL_MS,
      offlineMode: true,
    };
    set({ staffSession: offlineSession });
    return offlineSession;
  },

  clearStaffSession: () => {
    set({ staffSession: null });
  },

  logoutTerminal: () => {
    kdsJsonKv.remove(TERMINAL_PROFILE_KEY);
    void kitchenHardwareService.deleteSecureItem(SECURE_TOKENS_KEY);
    void kitchenHardwareService.deleteSecureItem(SECURE_OFFLINE_PINS_KEY);
    set({
      user: null,
      accessToken: null,
      refreshToken: null,
      staffSession: null,
      offlinePinRecords: [],
    });
  },

  hasStaffRole: (roles) => {
    const st = get().staffSession;
    if (!st || st.expiresAtMs <= Date.now()) {
      return false;
    }
    return roles.includes(st.role);
  },
}));

kdsApiClient.bindAuthHooks({
  getAccessToken: () => useKdsAuthStore.getState().accessToken,
  getRefreshToken: () => useKdsAuthStore.getState().refreshToken,
  getStaffActionToken: () => {
    const s = useKdsAuthStore.getState().staffSession;
    if (!s || s.expiresAtMs <= Date.now() || !s.staffActionToken) {
      return null;
    }
    return s.staffActionToken;
  },
  onTokensRefreshed: (tokens) => {
    const current = useKdsAuthStore.getState().user;
    if (current) {
      useKdsAuthStore.getState().setTerminalSession({
        user: current,
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
      });
    } else {
      void kitchenHardwareService.saveSecureItem(SECURE_TOKENS_KEY, JSON.stringify(tokens));
      useKdsAuthStore.setState({
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
      });
    }
  },
  onAuthInvalid: () => {
    useKdsAuthStore.getState().logoutTerminal();
  },
});
