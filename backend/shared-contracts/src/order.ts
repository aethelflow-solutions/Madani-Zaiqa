import { z } from 'zod';
import { SavedAddressSchema } from './address.js';
import { CartItemInputSchema, DeliveryTimingSchema } from './cart.js';
import {
  FssaiMarkSchema,
  GstBreakdownSchema,
  MoneyPaiseSchema,
  OrderChannelSchema,
  PrepStationSchema,
} from './common.js';

export const PaymentMethodSchema = z.enum([
  'UPI_INTENT',
  'RAZORPAY_CARD',
  'GPAY',
  'APPLE_PAY',
  'WALLET_ONLY',
  'POS_CASH',
]);
export type PaymentMethod = z.infer<typeof PaymentMethodSchema>;

export const PaymentStatusSchema = z.enum(['PENDING', 'CAPTURED', 'FAILED', 'REFUNDED']);
export type PaymentStatus = z.infer<typeof PaymentStatusSchema>;

export const OrderStatusSchema = z.enum([
  'PENDING_PAYMENT',
  'PAYMENT_FAILED',
  'SCHEDULED_HELD',
  'ORDER_ACCEPTED',
  'COOKING_AT_STATION',
  'PACKED_AND_SEALED',
  'RIDER_PICKED_UP',
  'ARRIVING',
  'DELIVERED',
  'CANCELLED',
  'REFUNDED',
]);
export type OrderStatus = z.infer<typeof OrderStatusSchema>;

export const HoldStatusSchema = z.enum([
  'NONE',
  'HELD_UNTIL_FIRE_AT',
  'FIRED_TO_KDS',
  'CANCELLED_BEFORE_FIRE',
]);
export type HoldStatus = z.infer<typeof HoldStatusSchema>;

export const KdsTicketStateSchema = z.enum([
  'HELD_SCHEDULED',
  'QUEUED',
  'IN_PREP',
  'STATION_READY',
  'PACKED',
]);
export type KdsTicketState = z.infer<typeof KdsTicketStateSchema>;

export const ScheduleSlotSchema = z.object({
  slotId: z.string().min(1),
  dateLabel: z.string().min(1),
  windowLabel: z.string().min(1),
  slotStartAt: z.string().datetime(),
  slotEndAt: z.string().datetime(),
  cutoffAt: z.string().datetime(),
  fireAtPreview: z.string().datetime(),
  remainingCapacity: z.number().int().nonnegative(),
  maxCapacity: z.number().int().positive(),
  isAvailable: z.boolean(),
  unavailableReason: z.string().nullable(),
});
export type ScheduleSlot = z.infer<typeof ScheduleSlotSchema>;

export const TamperSealProofSchema = z.object({
  sealCode: z.string().min(4).max(32),
  sealPhotoUrl: z.string().url(),
  packedByOperatorId: z.string().min(1),
  sealedAt: z.string().datetime(),
  notes: z.string().max(160).nullable(),
});
export type TamperSealProof = z.infer<typeof TamperSealProofSchema>;

export const RiderLiveSnapshotSchema = z.object({
  riderId: z.string().min(1),
  riderNameMasked: z.string().min(1),
  riderPhoneMasked: z.string().min(1),
  vehicleNumberMasked: z.string().min(1),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  headingDeg: z.number().min(0).max(360),
  etaMinutes: z.number().int().nonnegative(),
  distanceRemainingMeters: z.number().int().nonnegative(),
  updatedAt: z.string().datetime(),
});
export type RiderLiveSnapshot = z.infer<typeof RiderLiveSnapshotSchema>;

export const OrderLineItemSchema = z.object({
  id: z.string().min(1),
  menuItemId: z.string().min(1),
  brandId: z.string().min(1),
  name: z.string().min(1),
  fssaiMark: FssaiMarkSchema,
  quantity: z.number().int().positive(),
  selectedModifiers: z.array(
    z.object({
      optionId: z.string().min(1),
      name: z.string().min(1),
      priceDeltaPaise: MoneyPaiseSchema,
    }),
  ),
  comboTitle: z.string().nullable(),
  unitPricePaise: MoneyPaiseSchema,
  lineTotalPaise: MoneyPaiseSchema,
  specialInstructions: z.string().nullable(),
});
export type OrderLineItem = z.infer<typeof OrderLineItemSchema>;

export const OrderBrandSegmentSchema = z.object({
  id: z.string().min(1),
  brandId: z.string().min(1),
  brandSlug: z.string().min(1),
  brandName: z.string().min(1),
  brandAccentHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  prepStation: PrepStationSchema,
  kdsTicketState: KdsTicketStateSchema,
  brandSubtotalPaise: MoneyPaiseSchema,
  stationEtaMinutes: z.number().int().nonnegative(),
  startedAt: z.string().datetime().nullable(),
  readyAt: z.string().datetime().nullable(),
  items: z.array(OrderLineItemSchema),
});
export type OrderBrandSegment = z.infer<typeof OrderBrandSegmentSchema>;

export const OrderMilestoneSchema = z.object({
  status: OrderStatusSchema,
  label: z.string().min(1),
  completedAt: z.string().datetime().nullable(),
  isCurrent: z.boolean(),
  actorRole: z.enum(['SYSTEM', 'CUSTOMER', 'KDS_OPERATOR', 'GATEWAY_WEBHOOK']),
  note: z.string().nullable(),
});
export type OrderMilestone = z.infer<typeof OrderMilestoneSchema>;

export const PackagingChecklistItemSchema = z.object({
  id: z.string().min(1),
  orderBrandGroupId: z.string().min(1),
  brandId: z.string().min(1),
  brandName: z.string().min(1),
  menuItemId: z.string().min(1),
  itemName: z.string().min(1),
  quantity: z.number().int().positive(),
  fssaiMark: FssaiMarkSchema,
  modifiersSummary: z.string().nullable().default(null),
  isChecked: z.boolean().default(false),
  checkedAt: z.string().datetime().nullable().default(null),
  checkedByStaffId: z.string().nullable().default(null),
});
export type PackagingChecklistItem = z.input<typeof PackagingChecklistItemSchema>;

export const OrderSchema = z.object({
  id: z.string().min(1),
  orderNumber: z.string().min(1),
  kitchenId: z.string().min(1),
  userId: z.string().min(1),
  groupSessionId: z.string().nullable(),
  status: OrderStatusSchema,
  paymentMethod: PaymentMethodSchema,
  paymentStatus: PaymentStatusSchema,
  deliveryTiming: DeliveryTimingSchema,
  scheduledSlot: ScheduleSlotSchema.nullable(),
  fireAt: z.string().datetime().nullable(),
  cancelCutoffAt: z.string().datetime().nullable(),
  holdStatus: HoldStatusSchema,
  kdsTicketState: KdsTicketStateSchema,
  tamperSeal: TamperSealProofSchema.nullable(),
  sealPhotoUrl: z.string().url().nullable(),
  deliveryOtp: z.string().length(4).nullable(),
  contactlessInstruction: z.string().nullable(),
  deliveryAddressSnapshot: SavedAddressSchema.omit({ isDefault: true, createdAt: true }),
  brandSegments: z.array(OrderBrandSegmentSchema),
  gstBreakdown: GstBreakdownSchema,
  appliedCouponCode: z.string().nullable(),
  milestones: z.array(OrderMilestoneSchema),
  riderSnapshot: RiderLiveSnapshotSchema.nullable(),
  taxInvoice: z.object({
    invoiceNumber: z.string().min(1),
    legalEntityName: z.string().min(1),
    gstin: z.string().min(15),
    fssaiLicenseNumber: z.string().min(14),
    issuedAt: z.string().datetime(),
    paymentReferenceId: z.string().nullable(),
  }),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  estimatedDeliveryAt: z.string().datetime().nullable(),
  deliveredAt: z.string().datetime().nullable(),
  cancelledAt: z.string().datetime().nullable(),
  channel: OrderChannelSchema.default('D2C'),
  externalOrderId: z.string().min(1).nullable().default(null),
  externalDisplayId: z.string().min(1).nullable().default(null),
  rackSlot: z.string().min(1).nullable().default(null),
  isGeofenceHotFired: z.boolean().default(false),
  packagingChecklist: z.array(PackagingChecklistItemSchema).default([]),
});
export type Order = z.input<typeof OrderSchema>;
export type OrderParsed = z.infer<typeof OrderSchema>;

export const CreateOrderRequestSchema = z.object({
  kitchenId: z.string().min(1),
  addressId: z.string().min(1),
  items: z.array(CartItemInputSchema).min(1).max(50),
  couponCode: z.string().trim().min(1).max(32).nullable().optional(),
  autoApplyBestCoupon: z.boolean().default(true),
  applyWallet: z.boolean().default(false),
  paymentMethod: PaymentMethodSchema,
  deliveryTiming: DeliveryTimingSchema.default('ASAP'),
  scheduledSlotId: z.string().min(1).nullable().optional(),
  contactlessInstruction: z.string().max(180).nullable().optional(),
  expectedTotalPaise: MoneyPaiseSchema.optional(),
  groupSessionId: z.string().min(1).nullable().optional(),
});
export type CreateOrderRequest = z.infer<typeof CreateOrderRequestSchema>;

export const PaymentSessionSchema = z.object({
  provider: z.enum(['RAZORPAY', 'WALLET_ONLY']),
  razorpayOrderId: z.string().nullable(),
  razorpayKeyId: z.string().nullable(),
  upiIntentUri: z.string().nullable(),
  amountPaise: MoneyPaiseSchema,
  currency: z.literal('INR'),
  mode: z.enum(['LIVE', 'SANDBOX']),
});
export type PaymentSession = z.infer<typeof PaymentSessionSchema>;

export const CreateOrderResponseSchema = z.object({
  order: OrderSchema,
  paymentSession: PaymentSessionSchema,
});
export type CreateOrderResponse = z.input<typeof CreateOrderResponseSchema>;

export const ConfirmRazorpayBodySchema = z.object({
  orderId: z.string().min(1),
  razorpayOrderId: z.string().min(1),
  razorpayPaymentId: z.string().min(1),
  razorpaySignature: z.string().min(1),
  sandboxOutcome: z.enum(['SUCCESS', 'FAILED']).optional(),
});
export type ConfirmRazorpayBody = z.infer<typeof ConfirmRazorpayBodySchema>;

export const ReorderPreviewResponseSchema = z.object({
  sourceOrderId: z.string().min(1),
  cartItems: z.array(CartItemInputSchema),
  unavailableItems: z.array(
    z.object({
      menuItemId: z.string().min(1),
      name: z.string().min(1),
      reason: z.string().min(1),
    }),
  ),
  priceChanges: z.array(
    z.object({
      menuItemId: z.string().min(1),
      name: z.string().min(1),
      previousUnitPaise: MoneyPaiseSchema,
      currentUnitPaise: MoneyPaiseSchema,
    }),
  ),
});
export type ReorderPreviewResponse = z.infer<typeof ReorderPreviewResponseSchema>;
