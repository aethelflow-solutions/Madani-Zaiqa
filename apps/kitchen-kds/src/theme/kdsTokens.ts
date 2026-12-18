import type { KdsStaffRole, OrderChannel, PrepStation } from '@kitchenroof/shared-contracts';

export interface KdsColorPalette {
  mode: 'dark' | 'light';
  bg: {
    canvas: string;
    surface: string;
    surfaceElevated: string;
    surfacePressed: string;
    sidebar: string;
    scrim: string;
  };
  border: {
    subtle: string;
    strong: string;
    focus: string;
  };
  text: {
    primary: string;
    secondary: string;
    tertiary: string;
    inverse: string;
  };
  sla: {
    greenBg: string;
    greenBorder: string;
    greenText: string;
    amberBg: string;
    amberBorder: string;
    amberText: string;
    redBg: string;
    redBorder: string;
    redText: string;
    hotFireBg: string;
    hotFireBorder: string;
    hotFireText: string;
    heldBg: string;
    heldBorder: string;
    heldText: string;
  };
  action: {
    primaryBg: string;
    primaryText: string;
    secondaryBg: string;
    secondaryText: string;
    dangerBg: string;
    dangerText: string;
    warningBg: string;
    warningText: string;
  };
  channel: Record<OrderChannel, { label: string; stripe: string; badgeBg: string; badgeText: string }>;
}

const CHANNEL_DARK: KdsColorPalette['channel'] = {
  D2C: { label: 'D2C APP', stripe: '#EA580C', badgeBg: '#431407', badgeText: '#FED7AA' },
  ZOMATO: { label: 'ZOMATO', stripe: '#EF4444', badgeBg: '#450A0A', badgeText: '#FECACA' },
  SWIGGY: { label: 'SWIGGY', stripe: '#F97316', badgeBg: '#431407', badgeText: '#FFEDD5' },
  UBER_EATS: { label: 'UBER EATS', stripe: '#10B981', badgeBg: '#064E3B', badgeText: '#D1FAE5' },
  DOORDASH: { label: 'DOORDASH', stripe: '#F43F5E', badgeBg: '#4C0519', badgeText: '#FFE4E6' },
  ONDC: { label: 'ONDC', stripe: '#06B6D4', badgeBg: '#083344', badgeText: '#CFFAFE' },
  URBANPIPER: { label: 'URBANPIPER', stripe: '#8B5CF6', badgeBg: '#2E1065', badgeText: '#EDE9FE' },
  WHATSAPP_POS: { label: 'WHATSAPP POS', stripe: '#22C55E', badgeBg: '#052E16', badgeText: '#DCFCE7' },
  PHONE_POS: { label: 'PHONE POS', stripe: '#3B82F6', badgeBg: '#172554', badgeText: '#DBEAFE' },
};

const CHANNEL_LIGHT: KdsColorPalette['channel'] = {
  D2C: { label: 'D2C APP', stripe: '#C2410C', badgeBg: '#FFEDD5', badgeText: '#7C2D12' },
  ZOMATO: { label: 'ZOMATO', stripe: '#DC2626', badgeBg: '#FEE2E2', badgeText: '#7F1D1D' },
  SWIGGY: { label: 'SWIGGY', stripe: '#EA580C', badgeBg: '#FFEDD5', badgeText: '#9A3412' },
  UBER_EATS: { label: 'UBER EATS', stripe: '#059669', badgeBg: '#D1FAE5', badgeText: '#064E3B' },
  DOORDASH: { label: 'DOORDASH', stripe: '#E11D48', badgeBg: '#FFE4E6', badgeText: '#881337' },
  ONDC: { label: 'ONDC', stripe: '#0891B2', badgeBg: '#CFFAFE', badgeText: '#164E63' },
  URBANPIPER: { label: 'URBANPIPER', stripe: '#7C3AED', badgeBg: '#EDE9FE', badgeText: '#4C1D95' },
  WHATSAPP_POS: { label: 'WHATSAPP POS', stripe: '#16A34A', badgeBg: '#DCFCE7', badgeText: '#14532D' },
  PHONE_POS: { label: 'PHONE POS', stripe: '#2563EB', badgeBg: '#DBEAFE', badgeText: '#1E3A8A' },
};

export const KDS_DARK_PALETTE: KdsColorPalette = {
  mode: 'dark',
  bg: {
    canvas: '#0B0F14',
    surface: '#131A22',
    surfaceElevated: '#1A232E',
    surfacePressed: '#243140',
    sidebar: '#0F151C',
    scrim: 'rgba(6, 9, 13, 0.82)',
  },
  border: {
    subtle: '#233040',
    strong: '#384B63',
    focus: '#38BDF8',
  },
  text: {
    primary: '#F8FAFC',
    secondary: '#CBD5E1',
    tertiary: '#A8B5C8',
    inverse: '#090D12',
  },
  sla: {
    greenBg: '#064E3B',
    greenBorder: '#10B981',
    greenText: '#A7F3D0',
    amberBg: '#451A03',
    amberBorder: '#F59E0B',
    amberText: '#FDE68A',
    redBg: '#450A0A',
    redBorder: '#EF4444',
    redText: '#FECACA',
    hotFireBg: '#431407',
    hotFireBorder: '#FB923C',
    hotFireText: '#FED7AA',
    heldBg: '#083344',
    heldBorder: '#06B6D4',
    heldText: '#A5F3FC',
  },
  action: {
    primaryBg: '#16A34A',
    primaryText: '#FFFFFF',
    secondaryBg: '#1E293B',
    secondaryText: '#F8FAFC',
    dangerBg: '#DC2626',
    dangerText: '#FFFFFF',
    warningBg: '#D97706',
    warningText: '#FFFFFF',
  },
  channel: CHANNEL_DARK,
};

export const KDS_LIGHT_PALETTE: KdsColorPalette = {
  mode: 'light',
  bg: {
    canvas: '#F1F5F9',
    surface: '#FFFFFF',
    surfaceElevated: '#E2E8F0',
    surfacePressed: '#CBD5E1',
    sidebar: '#E8EEF5',
    scrim: 'rgba(15, 23, 42, 0.72)',
  },
  border: {
    subtle: '#CBD5E1',
    strong: '#64748B',
    focus: '#0284C7',
  },
  text: {
    primary: '#020617',
    secondary: '#334155',
    tertiary: '#475569',
    inverse: '#FFFFFF',
  },
  sla: {
    greenBg: '#DCFCE7',
    greenBorder: '#15803D',
    greenText: '#14532D',
    amberBg: '#FEF3C7',
    amberBorder: '#B45309',
    amberText: '#78350F',
    redBg: '#FEE2E2',
    redBorder: '#B91C1C',
    redText: '#7F1D1D',
    hotFireBg: '#FFEDD5',
    hotFireBorder: '#C2410C',
    hotFireText: '#7C2D12',
    heldBg: '#CFFAFE',
    heldBorder: '#0E7490',
    heldText: '#164E63',
  },
  action: {
    primaryBg: '#15803D',
    primaryText: '#FFFFFF',
    secondaryBg: '#E2E8F0',
    secondaryText: '#0F172A',
    dangerBg: '#B91C1C',
    dangerText: '#FFFFFF',
    warningBg: '#B45309',
    warningText: '#FFFFFF',
  },
  channel: CHANNEL_LIGHT,
};

export const STATION_META: Record<
  PrepStation,
  { shortLabel: string; displayLabel: string; slaTargetSeconds: number }
> = {
  STATION_DUM_TANDOOR: { shortLabel: 'Grill / Tandoor', displayLabel: 'Grill & Dum Tandoor', slaTargetSeconds: 900 },
  STATION_GRILL_FRY: { shortLabel: 'Fryer / Smash', displayLabel: 'Fryer & Smash Grill', slaTargetSeconds: 720 },
  STATION_WOK: { shortLabel: 'Curry / Wok', displayLabel: 'Curry & High-Flame Wok', slaTargetSeconds: 780 },
  STATION_COLD_DESSERT: { shortLabel: 'Cold / Dessert', displayLabel: 'Cold Bar & Shakes', slaTargetSeconds: 420 },
  STATION_PACKING: { shortLabel: 'Expo / Packing', displayLabel: 'Expo & Seal Dispatch', slaTargetSeconds: 300 },
};

export const STAFF_ROLE_LABELS: Record<KdsStaffRole, string> = {
  LINE_CHEF: 'Line Chef',
  EXPO: 'Expo Lead',
  MANAGER: 'Shift Manager',
  OWNER: 'Kitchen Owner',
};

export const KDS_ERGONOMICS = {
  touchPrimaryHeight: 64,
  touchSecondaryHeight: 56,
  buttonGap: 10,
  cardRadius: 12,
  badgeRadius: 6,
} as const;
