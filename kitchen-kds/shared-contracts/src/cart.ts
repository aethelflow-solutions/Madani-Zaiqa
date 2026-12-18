import { z } from 'zod';
import {
  FssaiMarkSchema,
  GstBreakdownSchema,
  MoneyPaiseSchema,
  PrepStationSchema,
  StationLoadLevelSchema,
} from './common.js';

export const DeliveryTimingSchema = z.enum(['ASAP', 'SCHEDULED']);
export type DeliveryTiming = z.infer<typeof DeliveryTimingSchema>;

export const CartItemInputSchema = z.object({
  menuItemId: z.string().min(1),
  quantity: z.number().int().min(1).max(25),
  selectedModifierOptionIds: z.array(z.string().min(1)).default([]),
  comboUpgradeId: z.string().min(1).nullable().default(null),
  specialInstructions: z.string().max(160).nullable().optional(),
});
export type CartItemInput = z.infer<typeof CartItemInputSchema>;

/** Local MMKV + synced Cart state. Holds NO authoritative totals. */
export const CartSchema = z.object({
  kitchenId: z.string().min(1),
  items: z.array(CartItemInputSchema),
  selectedCouponCode: z.string().min(1).max(32).nullable(),
  autoApplyBestCoupon: z.boolean(),
  applyWallet: z.boolean(),
  addressId: z.string().min(1).nullable(),
  deliveryTiming: DeliveryTimingSchema,
  scheduledSlotId: z.string().min(1).nullable(),
  groupSessionId: z.string().min(1).nullable(),
  updatedAt: z.string().datetime(),
});
export type Cart = z.infer<typeof CartSchema>;

export const CartLineItemSchema = z.object({
  lineKey: z.string().min(1),
  menuItemId: z.string().min(1),
  brandId: z.string().min(1),
  name: z.string().min(1),
  imageUrl: z.string().url(),
  fssaiMark: FssaiMarkSchema,
  quantity: z.number().int().min(1),
  selectedModifiers: z.array(
    z.object({
      optionId: z.string().min(1),
      name: z.string().min(1),
      priceDeltaPaise: MoneyPaiseSchema,
      isAvailable: z.boolean(),
    }),
  ),
  comboUpgrade: z
    .object({
      id: z.string().min(1),
      title: z.string().min(1),
      priceDeltaPaise: MoneyPaiseSchema,
      savingsPaise: MoneyPaiseSchema,
      isAvailable: z.boolean(),
    })
    .nullable(),
  unitPricePaise: MoneyPaiseSchema,
  lineTotalPaise: MoneyPaiseSchema,
  isAvailable: z.boolean(),
  unavailableReasons: z.array(z.string()),
  specialInstructions: z.string().nullable(),
});
export type CartLineItem = z.infer<typeof CartLineItemSchema>;

export const CartBrandGroupSchema = z.object({
  brandId: z.string().min(1),
  brandSlug: z.string().min(1),
  brandName: z.string().min(1),
  brandAccentHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  prepStation: PrepStationSchema,
  isOpen: z.boolean(),
  brandSubtotalPaise: MoneyPaiseSchema,
  items: z.array(CartLineItemSchema),
});
export type CartBrandGroup = z.infer<typeof CartBrandGroupSchema>;

export const CouponEvaluationSchema = z.object({
  code: z.string().min(1),
  title: z.string().min(1),
  description: z.string().min(1),
  isEligible: z.boolean(),
  savingsPaise: MoneyPaiseSchema,
  ineligibleReason: z.string().nullable(),
  shortfallPaise: MoneyPaiseSchema.nullable(),
});
export type CouponEvaluation = z.infer<typeof CouponEvaluationSchema>;

export const LowTicketAddonSchema = z.object({
  menuItemId: z.string().min(1),
  brandId: z.string().min(1),
  brandSlug: z.string().min(1),
  brandName: z.string().min(1),
  name: z.string().min(1),
  imageUrl: z.string().url(),
  fssaiMark: FssaiMarkSchema,
  pricePaise: MoneyPaiseSchema,
  isAvailable: z.boolean(),
});
export type LowTicketAddon = z.infer<typeof LowTicketAddonSchema>;

export const SimilarSubstituteItemSchema = z.object({
  menuItemId: z.string().min(1),
  brandId: z.string().min(1),
  brandSlug: z.string().min(1),
  brandName: z.string().min(1),
  name: z.string().min(1),
  imageUrl: z.string().url(),
  fssaiMark: FssaiMarkSchema,
  basePricePaise: MoneyPaiseSchema,
});
export type SimilarSubstituteItem = z.infer<typeof SimilarSubstituteItemSchema>;

/** Zero-trust request: NEVER accepts client prices, discounts, tax, or totals. */
export const CartQuoteRequestSchema = z.object({
  kitchenId: z.string().min(1),
  items: z.array(CartItemInputSchema).max(50),
  couponCode: z.string().trim().min(1).max(32).nullable().optional(),
  autoApplyBestCoupon: z.boolean().default(true),
  applyWallet: z.boolean().default(false),
  addressId: z.string().min(1).nullable().optional(),
  deliveryLat: z.number().min(-90).max(90).optional(),
  deliveryLng: z.number().min(-180).max(180).optional(),
  deliveryTiming: DeliveryTimingSchema.default('ASAP'),
  scheduledSlotId: z.string().min(1).nullable().optional(),
  groupSessionId: z.string().min(1).nullable().optional(),
});
export type CartQuoteRequest = z.infer<typeof CartQuoteRequestSchema>;

export const CartQuoteResponseSchema = z.object({
  kitchenId: z.string().min(1),
  currency: z.literal('INR'),
  brandGroups: z.array(CartBrandGroupSchema),
  hasUnavailableItems: z.boolean(),
  unavailableItemIds: z.array(z.string()),
  similarSubstitutesByItemId: z.record(z.string(), z.array(SimilarSubstituteItemSchema)),
  bestCouponApplied: CouponEvaluationSchema.nullable(),
  couponAutoSwappedNotice: z.string().nullable(),
  couponEvaluations: z.array(CouponEvaluationSchema),
  walletCoinsUsed: z.object({
    refundCreditUsedPaise: MoneyPaiseSchema,
    loyaltyCoinUsedPaise: MoneyPaiseSchema,
    totalWalletUsedPaise: MoneyPaiseSchema,
    availableRefundCreditPaise: MoneyPaiseSchema,
    availableLoyaltyCoinPaise: MoneyPaiseSchema,
  }),
  gstBreakdown: GstBreakdownSchema,
  singleDeliveryFeePaise: MoneyPaiseSchema,
  freeDeliveryThresholdPaise: MoneyPaiseSchema,
  amountToFreeDeliveryPaise: MoneyPaiseSchema,
  lowTicketAddons: z.array(LowTicketAddonSchema),
  etaSnapshot: z.object({
    minMinutes: z.number().int().positive(),
    maxMinutes: z.number().int().positive(),
    stationLoadLevel: StationLoadLevelSchema,
    isHighLoad: z.boolean(),
    highLoadMessage: z.string().nullable(),
  }),
  serviceability: z.object({
    isServiceable: z.boolean(),
    distanceKm: z.number().nonnegative().nullable(),
    reason: z.string().nullable(),
  }),
  quoteHash: z.string().min(1),
  quotedAt: z.string().datetime(),
});
export type CartQuoteResponse = z.infer<typeof CartQuoteResponseSchema>;
