import { z } from 'zod';
import {
  AllergenSchema,
  DietaryTagSchema,
  FssaiMarkSchema,
  MacroInfoSchema,
  MoneyPaiseSchema,
  OrderChannelSchema,
  PrepStationSchema,
  SpiceLevelSchema,
  StationLoadLevelSchema,
} from './common.js';

const HexColorSchema = z.string().regex(/^#[0-9A-Fa-f]{6}$/);

export const BrandThemeTokensSchema = z.object({
  primaryHex: HexColorSchema,
  secondaryHex: HexColorSchema,
  accentHex: HexColorSchema,
  surfaceTintLightHex: HexColorSchema,
  surfaceTintDarkHex: HexColorSchema,
  badgeTextHex: HexColorSchema,
  // WCAG 2.1 AA separated decorative & accessible CTA tokens (light + dark)
  accentDecorativeLightHex: HexColorSchema,
  accentDecorativeDarkHex: HexColorSchema,
  ctaBgLightHex: HexColorSchema,
  ctaTextLightHex: HexColorSchema,
  ctaBgDarkHex: HexColorSchema,
  ctaTextDarkHex: HexColorSchema,
  heroBgLightHex: HexColorSchema,
  heroTextLightHex: HexColorSchema,
  heroBgDarkHex: HexColorSchema,
  heroTextDarkHex: HexColorSchema,
  softBgLightHex: HexColorSchema,
  softTextLightHex: HexColorSchema,
  softBgDarkHex: HexColorSchema,
  softTextDarkHex: HexColorSchema,
});
export type BrandThemeTokens = z.infer<typeof BrandThemeTokensSchema>;

export const KitchenPodPublicSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  legalEntityName: z.string().min(1),
  gstin: z.string().min(15),
  fssaiLicenseNumber: z.string().min(14),
  addressLine: z.string().min(1),
  city: z.string().min(1),
  lat: z.number(),
  lng: z.number(),
  serviceRadiusKm: z.number().positive(),
  basePrepMinutes: z.number().int().positive(),
});
export type KitchenPodPublic = z.infer<typeof KitchenPodPublicSchema>;

export const VirtualBrandSchema = z.object({
  id: z.string().min(1),
  kitchenId: z.string().min(1),
  slug: z.string().min(1),
  name: z.string().min(1),
  tagline: z.string().min(1),
  cuisineSummary: z.string().min(1),
  themeTokens: BrandThemeTokensSchema,
  prepStation: PrepStationSchema,
  logoUrl: z.string().url(),
  bannerUrl: z.string().url(),
  isOpen: z.boolean(),
  opensAt: z.string().nullable(),
  dynamicEtaMinutes: z.number().int().positive(),
  etaRangeMinutes: z.object({
    min: z.number().int().positive(),
    max: z.number().int().positive(),
  }),
  stationLoadLevel: StationLoadLevelSchema,
  isHighLoad: z.boolean(),
  highLoadExtraMinutes: z.number().int().nonnegative(),
  rating: z.number().min(1).max(5),
  ratingCount: z.number().int().nonnegative(),
  sortOrder: z.number().int().nonnegative(),
});
export type VirtualBrand = z.infer<typeof VirtualBrandSchema>;

export const ModifierOptionSchema = z.object({
  id: z.string().min(1),
  groupId: z.string().min(1),
  name: z.string().min(1),
  priceDeltaPaise: MoneyPaiseSchema,
  fssaiMark: FssaiMarkSchema,
  ingredientKey: z.string().nullable(),
  isDefault: z.boolean(),
  isAvailable: z.boolean(),
  auto86Reason: z.string().nullable(),
  auto86UpdatedAt: z.string().datetime().nullable(),
  sortOrder: z.number().int().nonnegative(),
});
export type ModifierOption = z.infer<typeof ModifierOptionSchema>;

export const ModifierGroupSchema = z.object({
  id: z.string().min(1),
  menuItemId: z.string().min(1),
  title: z.string().min(1),
  selectionType: z.enum(['SINGLE', 'MULTI']),
  minSelect: z.number().int().min(0),
  maxSelect: z.number().int().min(1),
  sortOrder: z.number().int().nonnegative(),
  options: z.array(ModifierOptionSchema),
});
export type ModifierGroup = z.infer<typeof ModifierGroupSchema>;

export const ComboUpgradeSchema = z.object({
  id: z.string().min(1),
  menuItemId: z.string().min(1),
  title: z.string().min(1),
  subtitle: z.string().min(1),
  includedSideName: z.string().min(1),
  includedDrinkName: z.string().min(1),
  bundlePriceDeltaPaise: MoneyPaiseSchema,
  standaloneTotalPaise: MoneyPaiseSchema,
  savingsPaise: MoneyPaiseSchema,
  isAvailable: z.boolean(),
  auto86Reason: z.string().nullable(),
  auto86UpdatedAt: z.string().datetime().nullable(),
});
export type ComboUpgrade = z.infer<typeof ComboUpgradeSchema>;

export const MenuItemSchema = z.object({
  id: z.string().min(1),
  kitchenId: z.string().min(1),
  brandId: z.string().min(1),
  brandSlug: z.string().min(1),
  brandName: z.string().min(1),
  categoryId: z.string().min(1),
  slug: z.string().min(1),
  name: z.string().min(1),
  description: z.string().min(1),
  imageUrl: z.string().url(),
  basePricePaise: MoneyPaiseSchema,
  fssaiMark: FssaiMarkSchema,
  dietaryTags: z.array(DietaryTagSchema),
  spiceLevel: SpiceLevelSchema,
  allergens: z.array(AllergenSchema),
  macros: MacroInfoSchema,
  prepMinutes: z.number().int().positive(),
  ingredientKey: z.string().nullable(),
  isBestseller: z.boolean(),
  isLowTicketAddon: z.boolean(),
  isAvailable: z.boolean(),
  auto86Reason: z.string().nullable(),
  auto86UpdatedAt: z.string().datetime().nullable(),
  modifierGroups: z.array(ModifierGroupSchema),
  comboOffer: ComboUpgradeSchema.nullable(),
  channel: OrderChannelSchema.optional(),
  slowCook: z.boolean().default(false),
  holdForRiderArrival: z.boolean().default(false),
  surgePaused: z.boolean().default(false),
  aggregatorSkuMap: z.record(z.string(), z.string()).default({}),
});
export type MenuItem = z.input<typeof MenuItemSchema>;
export type MenuItemParsed = z.infer<typeof MenuItemSchema>;

export const MenuCategorySchema = z.object({
  id: z.string().min(1),
  brandId: z.string().min(1),
  name: z.string().min(1),
  description: z.string().nullable(),
  sortOrder: z.number().int().nonnegative(),
  items: z.array(MenuItemSchema),
});
export type MenuCategory = z.input<typeof MenuCategorySchema>;

export const MenuSchema = z.object({
  brand: VirtualBrandSchema,
  categories: z.array(MenuCategorySchema),
  lastSyncedAt: z.string().datetime(),
});
export type Menu = z.input<typeof MenuSchema>;

export const MenuSearchResponseSchema = z.object({
  items: z.array(MenuItemSchema),
  totalMatched: z.number().int().nonnegative(),
  nextCursor: z.string().nullable(),
});
export type MenuSearchResponse = z.input<typeof MenuSearchResponseSchema>;
