import {
  type AuthSessionResponse,
  type AuthTokens,
  AuthTokensSchema,
  type AuthUser,
  AuthUserSchema,
} from '@kitchenroof/shared-contracts';
import { create } from 'zustand';
import { API_CONFIG, generateCorrelationId } from '../api/config';
import { secureTokenStorage } from './storage';

interface AuthState {
  user: AuthUser | null;
  accessToken: string | null;
  refreshToken: string | null;
  isHydrated: boolean;
  isRefreshing: boolean;
  hydrate: () => Promise<void>;
  setSession: (session: AuthSessionResponse) => Promise<void>;
  updateUser: (user: AuthUser) => Promise<void>;
  refreshSession: () => Promise<string | null>;
  logout: (notifyServer?: boolean) => Promise<void>;
}

let inFlightRefresh: Promise<string | null> | null = null;

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  accessToken: null,
  refreshToken: null,
  isHydrated: false,
  isRefreshing: false,

  hydrate: async () => {
    try {
      const stored = await secureTokenStorage.loadSession();
      let parsedUser: AuthUser | null = null;
      if (stored.userJson) {
        const parsed = AuthUserSchema.safeParse(JSON.parse(stored.userJson));
        if (parsed.success) {
          parsedUser = parsed.data;
        }
      }
      set({
        accessToken: stored.accessToken,
        refreshToken: stored.refreshToken,
        user: parsedUser,
        isHydrated: true,
      });
    } catch {
      set({
        accessToken: null,
        refreshToken: null,
        user: null,
        isHydrated: true,
      });
    }
  },

  setSession: async (session: AuthSessionResponse) => {
    await secureTokenStorage.saveSession(
      session.tokens.accessToken,
      session.tokens.refreshToken,
      JSON.stringify(session.user),
    );
    set({
      user: session.user,
      accessToken: session.tokens.accessToken,
      refreshToken: session.tokens.refreshToken,
      isHydrated: true,
    });
  },

  updateUser: async (user: AuthUser) => {
    await secureTokenStorage.saveUser(JSON.stringify(user));
    set({ user });
  },

  refreshSession: async () => {
    if (inFlightRefresh) {
      return inFlightRefresh;
    }

    const currentRefreshToken = get().refreshToken;
    if (!currentRefreshToken) {
      return null;
    }

    inFlightRefresh = (async () => {
      set({ isRefreshing: true });
      try {
        const response = await fetch(`${API_CONFIG.apiBaseUrl}/v1/auth/refresh`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Correlation-ID': generateCorrelationId(),
          },
          body: JSON.stringify({ refreshToken: currentRefreshToken }),
        });

        if (!response.ok) {
          await get().logout(false);
          return null;
        }

        const json = (await response.json()) as { tokens?: AuthTokens };
        const parsedTokens = AuthTokensSchema.safeParse(json.tokens);
        if (!parsedTokens.success) {
          await get().logout(false);
          return null;
        }

        await secureTokenStorage.saveTokens(
          parsedTokens.data.accessToken,
          parsedTokens.data.refreshToken,
        );
        set({
          accessToken: parsedTokens.data.accessToken,
          refreshToken: parsedTokens.data.refreshToken,
        });
        return parsedTokens.data.accessToken;
      } catch {
        return null;
      } finally {
        set({ isRefreshing: false });
        inFlightRefresh = null;
      }
    })();

    return inFlightRefresh;
  },

  logout: async (notifyServer = true) => {
    const { accessToken, refreshToken } = get();
    if (notifyServer && accessToken) {
      try {
        await fetch(`${API_CONFIG.apiBaseUrl}/v1/auth/logout`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
            'X-Correlation-ID': generateCorrelationId(),
          },
          body: JSON.stringify({ refreshToken: refreshToken ?? undefined }),
        });
      } catch {
        // Always proceed with local credential purge on logout
      }
    }

    await secureTokenStorage.clearSession();
    set({
      user: null,
      accessToken: null,
      refreshToken: null,
      isRefreshing: false,
    });
  },
}));
