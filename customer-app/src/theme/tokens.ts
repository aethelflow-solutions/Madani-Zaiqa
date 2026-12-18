import type { BrandThemeTokens } from '@kitchenroof/shared-contracts';
import type { TextStyle, ViewStyle } from 'react-native';

export type BrandSlug =
  | 'nizam-dum-house'
  | 'smash-and-stack'
  | 'wok-and-flame'
  | 'sweet-vault';

export type ThemeMode = 'light' | 'dark';
export type ThemePreference = 'system' | 'light' | 'dark';
export type BreakpointTier = 'compact' | 'standard' | 'large' | 'tablet';

export interface ThemePalette {
  mode: ThemeMode;
  bg: {
    canvas: string;
    surface: string;
    surfaceElevated: string;
    surfaceSubtle: string;
    surfaceInverse: string;
  };
  text: {
    primary: string;
    secondary: string;
    tertiary: string;
    disabled: string;
    inverse: string;
  };
  border: {
    subtle: string;
    control: string;
  };
  brand: {
    platformPrimary: string;
    platformPrimaryText: string;
  };
  status: {
    successBg: string;
    successText: string;
    warningBg: string;
    warningText: string;
    errorBg: string;
    errorText: string;
    infoBg: string;
    infoText: string;
  };
  fssai: {
    veg: string;
    nonVeg: string;
    egg: string;
  };
  cartBar: {
    bg: string;
    text: string;
    ctaBg: string;
    ctaText: string;
  };
  focusRing: string;
}

export interface VirtualBrandTheme {
  brandId: string;
  slug: string;
  displayName: string;
  accentDecorative: string;
  ctaBg: string;
  ctaText: string;
  heroBg: string;
  heroText: string;
  softBg: string;
  softText: string;
}

export const LIGHT_PALETTE: ThemePalette = {
  mode: 'light',
  bg: {
    canvas: '#FAFAFA',
    surface: '#FFFFFF',
    surfaceElevated: '#FFFFFF',
    surfaceSubtle: '#F4F4F5',
    surfaceInverse: '#18181B',
  },
  text: {
    primary: '#18181B',
    secondary: '#52525B',
    tertiary: '#71717A',
    disabled: '#52525B',
    inverse: '#FFFFFF',
  },
  border: {
    subtle: '#E4E4E7',
    control: '#71717A',
  },
  brand: {
    platformPrimary: '#C2410C',
    platformPrimaryText: '#FFFFFF',
  },
  status: {
    successBg: '#DCFCE7',
    successText: '#15803D',
    warningBg: '#FEF3C7',
    warningText: '#92400E',
    errorBg: '#FEE2E2',
    errorText: '#B91C1C',
    infoBg: '#DBEAFE',
    infoText: '#1D4ED8',
  },
  fssai: {
    veg: '#15803D',
    nonVeg: '#B91C1C',
    egg: '#B45309',
  },
  cartBar: {
    bg: '#18181B',
    text: '#FFFFFF',
    ctaBg: '#10B981',
    ctaText: '#052E16',
  },
  focusRing: '#1D4ED8',
};

export const DARK_PALETTE: ThemePalette = {
  mode: 'dark',
  bg: {
    canvas: '#09090B',
    surface: '#141417',
    surfaceElevated: '#1E1E24',
    surfaceSubtle: '#27272A',
    surfaceInverse: '#27272A',
  },
  text: {
    primary: '#FAFAFA',
    secondary: '#A1A1AA',
    tertiary: '#8E8E98',
    disabled: '#A1A1AA',
    inverse: '#09090B',
  },
  border: {
    subtle: '#27272A',
    control: '#71717A',
  },
  brand: {
    platformPrimary: '#FB923C',
    platformPrimaryText: '#09090B',
  },
  status: {
    successBg: '#052E16',
    successText: '#86EFAC',
    warningBg: '#451A03',
    warningText: '#FDE68A',
    errorBg: '#450A0A',
    errorText: '#FCA5A5',
    infoBg: '#172554',
    infoText: '#93C5FD',
  },
  fssai: {
    veg: '#22C55E',
    nonVeg: '#EF4444',
    egg: '#F59E0B',
  },
  cartBar: {
    bg: '#27272A',
    text: '#FAFAFA',
    ctaBg: '#34D399',
    ctaText: '#052E16',
  },
  focusRing: '#60A5FA',
};

export const VIRTUAL_BRAND_THEMES: Record<
  ThemeMode,
  Record<BrandSlug, VirtualBrandTheme>
> = {
  light: {
    'nizam-dum-house': {
      brandId: 'brand_biryani',
      slug: 'nizam-dum-house',
      displayName: "Nizam's Dum House",
      accentDecorative: '#D97706',
      ctaBg: '#B45309',
      ctaText: '#FFFFFF',
      heroBg: '#450A0A',
      heroText: '#FEF3C7',
      softBg: '#FEF3C7',
      softText: '#92400E',
    },
    'smash-and-stack': {
      brandId: 'brand_burgers',
      slug: 'smash-and-stack',
      displayName: 'Smash & Stack',
      accentDecorative: '#DC2626',
      ctaBg: '#DC2626',
      ctaText: '#FFFFFF',
      heroBg: '#18181B',
      heroText: '#FCA5A5',
      softBg: '#FEE2E2',
      softText: '#B91C1C',
    },
    'wok-and-flame': {
      brandId: 'brand_asian',
      slug: 'wok-and-flame',
      displayName: 'Wok & Flame',
      accentDecorative: '#0D9488',
      ctaBg: '#0F766E',
      ctaText: '#FFFFFF',
      heroBg: '#042F2E',
      heroText: '#99F6E4',
      softBg: '#CCFBF1',
      softText: '#115E59',
    },
    'sweet-vault': {
      brandId: 'brand_desserts',
      slug: 'sweet-vault',
      displayName: 'Sweet Vault',
      accentDecorative: '#9333EA',
      ctaBg: '#9333EA',
      ctaText: '#FFFFFF',
      heroBg: '#FFFBEB',
      heroText: '#581C87',
      softBg: '#F3E8FF',
      softText: '#6B21A8',
    },
  },
  dark: {
    'nizam-dum-house': {
      brandId: 'brand_biryani',
      slug: 'nizam-dum-house',
      displayName: "Nizam's Dum House",
      accentDecorative: '#F59E0B',
      ctaBg: '#F59E0B',
      ctaText: '#18181B',
      heroBg: '#2A0808',
      heroText: '#FEF3C7',
      softBg: '#2A1608',
      softText: '#FCD34D',
    },
    'smash-and-stack': {
      brandId: 'brand_burgers',
      slug: 'smash-and-stack',
      displayName: 'Smash & Stack',
      accentDecorative: '#F87171',
      ctaBg: '#B91C1C',
      ctaText: '#FFFFFF',
      heroBg: '#0F0F12',
      heroText: '#FCA5A5',
      softBg: '#2D0C0C',
      softText: '#FCA5A5',
    },
    'wok-and-flame': {
      brandId: 'brand_asian',
      slug: 'wok-and-flame',
      displayName: 'Wok & Flame',
      accentDecorative: '#2DD4BF',
      ctaBg: '#2DD4BF',
      ctaText: '#09090B',
      heroBg: '#031E1D',
      heroText: '#99F6E4',
      softBg: '#082623',
      softText: '#5EEAD4',
    },
    'sweet-vault': {
      brandId: 'brand_desserts',
      slug: 'sweet-vault',
      displayName: 'Sweet Vault',
      accentDecorative: '#C084FC',
      ctaBg: '#C084FC',
      ctaText: '#09090B',
      heroBg: '#220E36',
      heroText: '#F3E8FF',
      softBg: '#220E36',
      softText: '#D8B4FE',
    },
  },
};

function isKnownBrandSlug(slug: string): slug is BrandSlug {
  return (
    slug === 'nizam-dum-house' ||
    slug === 'smash-and-stack' ||
    slug === 'wok-and-flame' ||
    slug === 'sweet-vault'
  );
}

/**
 * Resolves accessible WCAG 2.1 AA theme tokens for a Virtual Brand.
 * Prefers server-supplied `BrandThemeTokens` when provided, falling back to
 * static verified brand presets or platform defaults for unknown slugs.
 */
export function resolveBrandTheme(
  slug: string,
  mode: ThemeMode,
  serverTokens?: BrandThemeTokens | null,
  displayName?: string,
  brandId?: string,
): VirtualBrandTheme {
  const known = isKnownBrandSlug(slug) ? VIRTUAL_BRAND_THEMES[mode][slug] : null;
  if (serverTokens) {
    const isLight = mode === 'light';
    return {
      brandId: brandId ?? known?.brandId ?? slug,
      slug,
      displayName: displayName ?? known?.displayName ?? slug,
      accentDecorative: isLight
        ? serverTokens.accentDecorativeLightHex
        : serverTokens.accentDecorativeDarkHex,
      ctaBg: isLight ? serverTokens.ctaBgLightHex : serverTokens.ctaBgDarkHex,
      ctaText: isLight ? serverTokens.ctaTextLightHex : serverTokens.ctaTextDarkHex,
      heroBg: isLight ? serverTokens.heroBgLightHex : serverTokens.heroBgDarkHex,
      heroText: isLight ? serverTokens.heroTextLightHex : serverTokens.heroTextDarkHex,
      softBg: isLight ? serverTokens.softBgLightHex : serverTokens.softBgDarkHex,
      softText: isLight ? serverTokens.softTextLightHex : serverTokens.softTextDarkHex,
    };
  }

  if (known) {
    return {
      ...known,
      brandId: brandId ?? known.brandId,
      displayName: displayName ?? known.displayName,
    };
  }

  const palette = mode === 'light' ? LIGHT_PALETTE : DARK_PALETTE;
  return {
    brandId: brandId ?? slug,
    slug,
    displayName: displayName ?? 'KitchenRoof Brand',
    accentDecorative: palette.brand.platformPrimary,
    ctaBg: palette.brand.platformPrimary,
    ctaText: palette.brand.platformPrimaryText,
    heroBg: mode === 'light' ? '#27272A' : '#18181B',
    heroText: '#FAFAFA',
    softBg: palette.bg.surfaceSubtle,
    softText: palette.text.primary,
  };
}

export const SPACING = {
  0: 0,
  1: 4,
  2: 8,
  3: 12,
  4: 16,
  5: 20,
  6: 24,
  8: 32,
  10: 40,
  12: 48,
  16: 64,
} as const;

export const RADII = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  sheet: 24,
  full: 9999,
} as const;

export const TYPOGRAPHY: Record<
  'monoOtp' | 'display' | 'h1' | 'h2' | 'h3' | 'bodyLg' | 'body' | 'bodySm' | 'caption' | 'micro',
  TextStyle
> = {
  monoOtp: {
    fontSize: 32,
    lineHeight: 40,
    fontWeight: '700',
    letterSpacing: 6,
    fontVariant: ['tabular-nums'],
  },
  display: {
    fontSize: 26,
    lineHeight: 32,
    fontWeight: '800',
    letterSpacing: -0.4,
    fontVariant: ['tabular-nums'],
  },
  h1: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  h2: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  h3: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '600',
    letterSpacing: -0.1,
  },
  bodyLg: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '500',
    letterSpacing: 0,
  },
  body: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '400',
    letterSpacing: 0,
  },
  bodySm: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
    letterSpacing: 0,
  },
  caption: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    letterSpacing: 0.1,
  },
  micro: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '600',
    letterSpacing: 0.3,
  },
};

export function getElevationStyle(mode: ThemeMode, level: 'sm' | 'md' | 'lg'): ViewStyle {
  if (mode === 'dark') {
    return {
      borderWidth: 1,
      borderColor: level === 'lg' ? '#3F3F46' : '#27272A',
      elevation: level === 'sm' ? 1 : level === 'md' ? 3 : 6,
    };
  }
  if (level === 'sm') {
    return {
      shadowColor: '#18181B',
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.06,
      shadowRadius: 3,
      elevation: 2,
    };
  }
  if (level === 'md') {
    return {
      shadowColor: '#18181B',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.12,
      shadowRadius: 10,
      elevation: 6,
    };
  }
  return {
    shadowColor: '#18181B',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.14,
    shadowRadius: 16,
    elevation: 12,
  };
}

export function getBreakpoint(width: number): BreakpointTier {
  if (width < 360) return 'compact';
  if (width < 430) return 'standard';
  if (width < 600) return 'large';
  return 'tablet';
}
