import type { BrandThemeTokens } from '@kitchenroof/shared-contracts';
import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';
import { MMKV_KEYS, mmkv } from '../state/storage';
import {
  DARK_PALETTE,
  LIGHT_PALETTE,
  type ThemeMode,
  type ThemePalette,
  type ThemePreference,
  type VirtualBrandTheme,
  resolveBrandTheme,
} from './tokens';

interface ThemeContextValue {
  mode: ThemeMode;
  isDark: boolean;
  preference: ThemePreference;
  setPreference: (pref: ThemePreference) => void;
  palette: ThemePalette;
  resolveBrand: (
    slug: string,
    serverTokens?: BrandThemeTokens | null,
    displayName?: string,
    brandId?: string,
  ) => VirtualBrandTheme;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function readInitialPreference(): ThemePreference {
  const saved = mmkv.getString(MMKV_KEYS.THEME_PREFERENCE);
  if (saved === 'light' || saved === 'dark' || saved === 'system') {
    return saved;
  }
  return 'system';
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = useColorScheme();
  const [preference, setPreferenceState] = useState<ThemePreference>(readInitialPreference);

  const setPreference = useCallback((next: ThemePreference) => {
    setPreferenceState(next);
    mmkv.set(MMKV_KEYS.THEME_PREFERENCE, next);
  }, []);

  const mode: ThemeMode = useMemo(() => {
    if (preference === 'light' || preference === 'dark') {
      return preference;
    }
    return systemScheme === 'dark' ? 'dark' : 'light';
  }, [preference, systemScheme]);

  const palette = mode === 'dark' ? DARK_PALETTE : LIGHT_PALETTE;

  const resolveBrand = useCallback(
    (
      slug: string,
      serverTokens?: BrandThemeTokens | null,
      displayName?: string,
      brandId?: string,
    ) => resolveBrandTheme(slug, mode, serverTokens, displayName, brandId),
    [mode],
  );

  const value = useMemo<ThemeContextValue>(
    () => ({
      mode,
      isDark: mode === 'dark',
      preference,
      setPreference,
      palette,
      resolveBrand,
    }),
    [mode, preference, setPreference, palette, resolveBrand],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    return {
      mode: 'light',
      isDark: false,
      preference: 'system',
      setPreference: () => undefined,
      palette: LIGHT_PALETTE,
      resolveBrand: (slug, serverTokens, displayName, brandId) =>
        resolveBrandTheme(slug, 'light', serverTokens, displayName, brandId),
    };
  }
  return ctx;
}
