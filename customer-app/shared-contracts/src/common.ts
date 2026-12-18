import { z } from 'zod';

/** Strict HTTP(S) URL rejecting javascript:, data:, file:, or custom schemes. */
export const HttpsUrlSchema = z
  .string()
  .url()
  .refine((u) => /^https?:\/\//i.test(u), 'URL must use http:// or https://');

/** Non-negative integer INR minor units (100 paise = ₹1). Never use floats for money. */
export const MoneyPaiseSchema = z.number().int().min(0).max(100_000_000);
export type MoneyPaise = z.infer<typeof MoneyPaiseSchema>;

/** Signed integer INR paise used exclusively for immutable wallet ledger deltas. */
export const SignedMoneyPaiseSchema = z.number().int().min(-100_000_000).max(100_000_000);
export type SignedMoneyPaise = z.infer<typeof SignedMoneyPaiseSchema>;

export const FssaiMarkSchema = z.enum(['VEG', 'NON_VEG', 'EGG']);
export type FssaiMark = z.infer<typeof FssaiMarkSchema>;

export const DietaryTagSchema = z.enum([
  'VEG',
  'NON_VEG',
  'EGG',
  'VEGAN',
  'HALAL',
  'HIGH_PROTEIN',
]);
export type DietaryTag = z.infer<typeof DietaryTagSchema>;

export const SpiceLevelSchema = z.enum(['NONE', 'MILD', 'MEDIUM', 'FIERY']);
export type SpiceLevel = z.infer<typeof SpiceLevelSchema>;

export const AllergenSchema = z.enum([
  'NUTS',
  'DAIRY',
  'GLUTEN',
  'SOY',
  'SHELLFISH',
  'EGG',
  'SESAME',
]);
export type Allergen = z.infer<typeof AllergenSchema>;

export const AddressTagSchema = z.enum(['HOME', 'WORK', 'HOSTEL', 'OTHER']);
export type AddressTag = z.infer<typeof AddressTagSchema>;

export const PrepStationSchema = z.enum([
  'STATION_DUM_TANDOOR',
  'STATION_GRILL_FRY',
  'STATION_WOK',
  'STATION_COLD_DESSERT',
  'STATION_PACKING',
]);
export type PrepStation = z.infer<typeof PrepStationSchema>;

export const StationLoadLevelSchema = z.enum(['NORMAL', 'BUSY', 'HIGH_DEMAND']);
export type StationLoadLevel = z.infer<typeof StationLoadLevelSchema>;

export const MacroInfoSchema = z.object({
  caloriesKcal: z.number().int().min(0),
  proteinGrams: z.number().min(0),
  carbsGrams: z.number().min(0),
  fatGrams: z.number().min(0),
  fiberGrams: z.number().min(0).optional(),
  servingSizeLabel: z.string().min(1).max(64),
});
export type MacroInfo = z.infer<typeof MacroInfoSchema>;

export const GstBreakdownSchema = z.object({
  foodSubtotalPaise: MoneyPaiseSchema,
  couponDiscountPaise: MoneyPaiseSchema,
  taxableFoodPaise: MoneyPaiseSchema,
  cgstFoodPaise: MoneyPaiseSchema,
  sgstFoodPaise: MoneyPaiseSchema,
  foodGstPaise: MoneyPaiseSchema,
  packagingFeePaise: MoneyPaiseSchema,
  cgstPackagingPaise: MoneyPaiseSchema,
  sgstPackagingPaise: MoneyPaiseSchema,
  packagingGstPaise: MoneyPaiseSchema,
  deliveryFeePaise: MoneyPaiseSchema,
  cgstDeliveryPaise: MoneyPaiseSchema,
  sgstDeliveryPaise: MoneyPaiseSchema,
  deliveryGstPaise: MoneyPaiseSchema,
  totalTaxPaise: MoneyPaiseSchema,
  grandTotalBeforeWalletPaise: MoneyPaiseSchema,
  walletRefundCreditUsedPaise: MoneyPaiseSchema,
  walletLoyaltyCoinUsedPaise: MoneyPaiseSchema,
  walletAppliedPaise: MoneyPaiseSchema,
  grandTotalPaise: MoneyPaiseSchema,
});
export type GstBreakdown = z.infer<typeof GstBreakdownSchema>;

export const OrderChannelSchema = z.enum([
  'D2C',
  'ZOMATO',
  'SWIGGY',
  'UBER_EATS',
  'DOORDASH',
  'ONDC',
  'URBANPIPER',
  'WHATSAPP_POS',
  'PHONE_POS',
]);
export type OrderChannel = z.infer<typeof OrderChannelSchema>;

export const AggregatorProviderSchema = z.enum([
  'ZOMATO',
  'SWIGGY',
  'UBER_EATS',
  'DOORDASH',
  'ONDC',
  'URBANPIPER',
]);
export type AggregatorProvider = z.infer<typeof AggregatorProviderSchema>;

export const KdsStaffRoleSchema = z.enum(['LINE_CHEF', 'EXPO', 'MANAGER', 'OWNER']);
export type KdsStaffRole = z.infer<typeof KdsStaffRoleSchema>;

/** Integer micro-units (1000 = 1g / 1ml / 1pc). Zero floats for raw inventory BOM. */
export const MilliUnitsSchema = z.number().int().min(0).max(1_000_000_000);
export type MilliUnits = z.infer<typeof MilliUnitsSchema>;

export const SignedMilliUnitsSchema = z.number().int().min(-1_000_000_000).max(1_000_000_000);
export type SignedMilliUnits = z.infer<typeof SignedMilliUnitsSchema>;
