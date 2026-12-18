import { z } from 'zod';
import { CartItemInputSchema } from './cart.js';
import {
  HttpsUrlSchema,
  KdsStaffRoleSchema,
  MilliUnitsSchema,
  MoneyPaiseSchema,
  OrderChannelSchema,
  PrepStationSchema,
  SignedMilliUnitsSchema,
} from './common.js';
import {
  HoldStatusSchema,
  KdsTicketStateSchema,
  OrderBrandSegmentSchema,
  OrderStatusSchema,
  PackagingChecklistItemSchema,
} from './order.js';

/** KDS Ops DTO (Prompt 2 `apps/kitchen-kds` & Prompt 1 Simulator). Customer PII strictly masked. */
export const KdsStationTicketDTOSchema = z.object({
  orderId: z.string().min(1),
  orderNumber: z.string().min(1),
  kitchenId: z.string().min(1),
  status: OrderStatusSchema,
  fireAt: z.string().datetime().nullable(),
  holdStatus: HoldStatusSchema,
  kdsTicketState: KdsTicketStateSchema,
  customerDisplayMasked: z.string().min(1),
  contactlessInstruction: z.string().nullable(),
  sealCode: z.string().nullable(),
  sealPhotoUrl: z.string().url().nullable(),
  deliveryOtpVerified: z.boolean(),
  brandSegments: z.array(OrderBrandSegmentSchema),
  createdAt: z.string().datetime(),
  estimatedDeliveryAt: z.string().datetime().nullable(),
  channel: OrderChannelSchema.default('D2C'),
  externalOrderId: z.string().min(1).nullable().default(null),
  externalDisplayId: z.string().min(1).nullable().default(null),
  rackSlot: z.string().min(1).nullable().default(null),
  isGeofenceHotFired: z.boolean().default(false),
  geofenceHotFiredAt: z.string().datetime().nullable().default(null),
  packagingChecklist: z.array(PackagingChecklistItemSchema).default([]),
  recalledAt: z.string().datetime().nullable().default(null),
  recallReason: z.string().max(200).nullable().default(null),
  sequenceNo: z.number().int().nonnegative().optional(),
});
export type KdsStationTicketDTO = z.input<typeof KdsStationTicketDTOSchema>;
export type KdsStationTicketParsed = z.infer<typeof KdsStationTicketDTOSchema>;

export const KdsMilestoneMutationSchema = z.object({
  targetStatus: z.enum([
    'COOKING_AT_STATION',
    'PACKED_AND_SEALED',
    'RIDER_PICKED_UP',
    'ARRIVING',
    'DELIVERED',
  ]),
  prepStation: PrepStationSchema.optional(),
  brandSegmentId: z.string().min(1).optional(),
  segmentAction: z.enum(['START', 'READY']).optional(),
  deliveryOtp: z.string().regex(/^\d{4}$/).optional(),
  contactlessDropOverride: z.boolean().optional(),
  overrideReason: z.enum(['CONTACTLESS_DROP', 'AGGREGATOR_NO_OTP']).optional(),
  note: z.string().max(200).optional(),
  mutationId: z.string().min(8).max(80).optional(),
  packagingChecklist: z.array(PackagingChecklistItemSchema).optional(),
});
export type KdsMilestoneMutation = z.input<typeof KdsMilestoneMutationSchema>;

export const KdsAuto86MutationSchema = z.object({
  kitchenId: z.string().min(1),
  targetType: z.enum(['MENU_ITEM', 'MODIFIER_OPTION', 'COMBO_OFFER', 'INGREDIENT_KEY']),
  targetId: z.string().min(1),
  isAvailable: z.boolean(),
  reason: z.string().max(120).nullable(),
});
export type KdsAuto86Mutation = z.infer<typeof KdsAuto86MutationSchema>;

export const KdsKitchenLoadMutationSchema = z.object({
  kitchenId: z.string().min(1),
  prepStation: PrepStationSchema,
  manualExtraMinutes: z.number().int().min(0).max(60),
});
export type KdsKitchenLoadMutation = z.infer<typeof KdsKitchenLoadMutationSchema>;

export const KdsSealPhotoMutationSchema = z.object({
  sealCode: z.string().min(4).max(32),
  sealPhotoUrl: HttpsUrlSchema,
  notes: z.string().max(160).nullable().optional(),
});
export type KdsSealPhotoMutation = z.infer<typeof KdsSealPhotoMutationSchema>;

export const KdsRiderPingMutationSchema = z.object({
  riderId: z.string().min(1),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  headingDeg: z.number().min(0).max(360).default(0),
  etaMinutes: z.number().int().min(0).max(180),
  distanceRemainingMeters: z.number().int().min(0).max(50_000),
});
export type KdsRiderPingMutation = z.infer<typeof KdsRiderPingMutationSchema>;

export const KdsFireScheduledBodySchema = z.object({
  kitchenId: z.string().min(1).optional(),
  forceOrderId: z.string().min(1).optional(),
  simulateNowIso: z.string().datetime().optional(),
});
export type KdsFireScheduledBody = z.infer<typeof KdsFireScheduledBodySchema>;

export const KdsFireScheduledResponseSchema = z.object({
  firedCount: z.number().int().nonnegative(),
  firedOrderIds: z.array(z.string()),
});
export type KdsFireScheduledResponse = z.infer<typeof KdsFireScheduledResponseSchema>;

// ── Prompt 2 KDS & Operations Contracts ───────────────────────────────────────

export const StaffPinAuthRequestSchema = z.object({
  kitchenId: z.string().min(1),
  pin: z.string().regex(/^\d{4,6}$/, 'Staff PIN must be 4 to 6 digits'),
  staffId: z.string().min(1).optional(),
  deviceId: z.string().min(1).max(120).optional(),
});
export type StaffPinAuthRequest = z.infer<typeof StaffPinAuthRequestSchema>;

export const StaffPinAuthResponseSchema = z.object({
  staffId: z.string().min(1),
  staffName: z.string().min(1),
  role: KdsStaffRoleSchema,
  assignedStation: PrepStationSchema.nullable(),
  kitchenId: z.string().min(1),
  staffActionToken: z.string().min(1),
  expiresInSeconds: z.number().int().positive(),
  verifiedAt: z.string().datetime(),
});
export type StaffPinAuthResponse = z.infer<typeof StaffPinAuthResponseSchema>;

export const BomUnitSchema = z.enum(['G', 'ML', 'PCS']);
export type BomUnit = z.infer<typeof BomUnitSchema>;

export const BomIngredientSchema = z.object({
  id: z.string().min(1),
  kitchenId: z.string().min(1),
  skuCode: z.string().min(1),
  name: z.string().min(1),
  unit: BomUnitSchema,
  currentStockMilli: MilliUnitsSchema,
  auto86ThresholdMilli: MilliUnitsSchema,
  reorderLevelMilli: MilliUnitsSchema,
  unitCostPaisePerUnit: MoneyPaiseSchema,
  barcodeEan: z.string().nullable(),
  linkedIngredientKey: z.string().nullable(),
  isAuto86Triggered: z.boolean(),
  updatedAt: z.string().datetime(),
});
export type BomIngredient = z.infer<typeof BomIngredientSchema>;

export const MenuItemRecipeLineSchema = z.object({
  id: z.string().min(1),
  kitchenId: z.string().min(1),
  menuItemId: z.string().min(1),
  modifierOptionId: z.string().nullable(),
  ingredientId: z.string().min(1),
  quantityMilli: z.number().int().positive(),
  prepLossBps: z.number().int().min(0).max(5000).default(0),
});
export type MenuItemRecipeLine = z.infer<typeof MenuItemRecipeLineSchema>;

export const BomMovementTypeSchema = z.enum([
  'ORDER_DEDUCT',
  'RECEIVE',
  'WASTAGE',
  'ADJUST',
  'REVERSAL',
]);
export type BomMovementType = z.infer<typeof BomMovementTypeSchema>;

export const BomStockMovementSchema = z.object({
  id: z.string().min(1),
  kitchenId: z.string().min(1),
  ingredientId: z.string().min(1),
  ingredientName: z.string().min(1),
  orderId: z.string().nullable(),
  movementType: BomMovementTypeSchema,
  deltaMilli: SignedMilliUnitsSchema,
  balanceAfterMilli: MilliUnitsSchema,
  unitCostPaisePerUnit: MoneyPaiseSchema,
  totalCostPaise: MoneyPaiseSchema,
  reasonCode: z.string().nullable(),
  supplierInvoiceRef: z.string().nullable(),
  notes: z.string().nullable(),
  actorStaffId: z.string().nullable(),
  createdAt: z.string().datetime(),
});
export type BomStockMovement = z.infer<typeof BomStockMovementSchema>;

export const BomWastageReasonSchema = z.enum([
  'BURNT',
  'SPILLED',
  'EXPIRED',
  'PREP_ERROR',
  'CUSTOMER_RETURN',
]);
export type BomWastageReason = z.infer<typeof BomWastageReasonSchema>;

export const BomWastageBodySchema = z.object({
  kitchenId: z.string().min(1),
  ingredientId: z.string().min(1),
  quantityMilli: z.number().int().positive().max(1_000_000_000),
  reasonCode: BomWastageReasonSchema,
  notes: z.string().max(200).nullable().optional(),
  mutationId: z.string().min(8).max(80).optional(),
});
export type BomWastageBody = z.infer<typeof BomWastageBodySchema>;

export const BomReceiveBodySchema = z
  .object({
    kitchenId: z.string().min(1),
    ingredientId: z.string().min(1).optional(),
    barcodeEan: z.string().min(4).max(64).nullable().optional(),
    quantityMilli: z.number().int().positive().max(1_000_000_000),
    unitCostPaisePerUnit: MoneyPaiseSchema.optional(),
    supplierInvoiceRef: z.string().max(80).nullable().optional(),
    notes: z.string().max(200).nullable().optional(),
    mutationId: z.string().min(8).max(80).optional(),
  })
  .refine((v) => Boolean(v.ingredientId || v.barcodeEan), {
    message: 'Either ingredientId or barcodeEan is required.',
  });
export type BomReceiveBody = z.infer<typeof BomReceiveBodySchema>;

export const ManualPosOrderBodySchema = z.object({
  kitchenId: z.string().min(1),
  channel: z.enum(['WHATSAPP_POS', 'PHONE_POS']),
  customerName: z.string().trim().min(1).max(80),
  customerPhone: z.string().min(10).max(18),
  fulfillmentType: z.enum(['DELIVERY', 'SELF_PICKUP']).default('DELIVERY'),
  deliveryAddressText: z.string().max(240).nullable().optional(),
  paymentCollectionMode: z.enum(['UPI_COLLECTED', 'CASH_AT_COUNTER', 'PAY_ON_DELIVERY']),
  items: z.array(CartItemInputSchema).min(1).max(50),
  notes: z.string().max(200).nullable().optional(),
  idempotencyKey: z.string().min(8).max(80).optional(),
});
export type ManualPosOrderBody = z.infer<typeof ManualPosOrderBodySchema>;

export const AggregatorWebhookPayloadSchema = z.object({
  externalOrderId: z.string().min(1),
  externalDisplayId: z.string().min(1),
  kitchenId: z.string().min(1).default('kitchen_blr_01'),
  eventType: z.enum(['ORDER_CREATED', 'ORDER_CANCELLED', 'RIDER_ASSIGNED', 'RIDER_ARRIVED']),
  placedAt: z.string().datetime(),
  promisedDeliveryAt: z.string().datetime().nullable().optional(),
  customerNameMasked: z.string().min(1).max(80),
  customerPhoneMasked: z.string().max(32).optional(),
  deliveryAddressText: z.string().max(240).nullable().optional(),
  contactlessInstruction: z.string().max(180).nullable().optional(),
  items: z
    .array(
      z.object({
        externalSkuId: z.string().min(1),
        name: z.string().min(1),
        quantity: z.number().int().positive(),
        unitPricePaise: MoneyPaiseSchema,
        modifiers: z
          .array(
            z.object({
              externalModifierId: z.string().min(1).optional(),
              name: z.string().min(1),
              priceDeltaPaise: MoneyPaiseSchema.default(0),
            }),
          )
          .default([]),
        specialInstructions: z.string().max(160).nullable().optional(),
      }),
    )
    .min(1),
  grossTotalPaise: MoneyPaiseSchema,
  aggregatorCommissionPaise: MoneyPaiseSchema.default(0),
  paymentType: z.enum(['PREPAID', 'COD']).default('PREPAID'),
  riderEtaMinutes: z.number().int().min(0).max(180).optional(),
  riderDistanceMeters: z.number().int().min(0).max(50_000).optional(),
  rawSignatureTimestamp: z.string().optional(),
});
export type AggregatorWebhookPayload = z.infer<typeof AggregatorWebhookPayloadSchema>;

export const KdsRecallBodySchema = z.object({
  prepStation: PrepStationSchema.optional(),
  brandSegmentId: z.string().min(1).optional(),
  reason: z.string().min(2).max(200).default('Operator recall'),
  mutationId: z.string().min(8).max(80).optional(),
});
export type KdsRecallBody = z.infer<typeof KdsRecallBodySchema>;

export const KdsRackAssignBodySchema = z.object({
  kitchenId: z.string().min(1),
  rackSlotCode: z.string().regex(/^[HB]-\d{1,2}$/, 'Rack slot must follow H-1 or B-1 format'),
  action: z.enum(['ASSIGN', 'RELEASE']).default('ASSIGN'),
  mutationId: z.string().min(8).max(80).optional(),
});
export type KdsRackAssignBody = z.infer<typeof KdsRackAssignBodySchema>;

export const KdsRackSlotSchema = z.object({
  slotCode: z.string().min(1),
  kitchenId: z.string().min(1),
  zoneType: z.enum(['HEATED', 'AMBIENT']),
  occupiedOrderId: z.string().nullable(),
  occupiedOrderNumber: z.string().nullable(),
  assignedAt: z.string().datetime().nullable(),
});
export type KdsRackSlot = z.infer<typeof KdsRackSlotSchema>;

export const KdsHotFireBodySchema = z.object({
  kitchenId: z.string().min(1).optional(),
  triggerSource: z.enum(['GEOFENCE_RIDER', 'MANUAL_EXPO']).default('GEOFENCE_RIDER'),
  etaMinutes: z.number().int().min(0).max(60).optional(),
  distanceMeters: z.number().int().min(0).max(5000).optional(),
  mutationId: z.string().min(8).max(80).optional(),
});
export type KdsHotFireBody = z.infer<typeof KdsHotFireBodySchema>;

export const KdsKitchenPauseBodySchema = z.object({
  kitchenId: z.string().min(1),
  isPaused: z.boolean(),
  pauseMinutes: z.number().int().min(5).max(240).default(20),
  reason: z.string().min(3).max(200).optional(),
  notifyAggregators: z.boolean().default(true),
});
export type KdsKitchenPauseBody = z.infer<typeof KdsKitchenPauseBodySchema>;

export const KitchenPauseStateSchema = z.object({
  kitchenId: z.string().min(1),
  isPaused: z.boolean(),
  pausedAt: z.string().datetime().nullable(),
  resumeAt: z.string().datetime().nullable(),
  reason: z.string().nullable(),
  pausedByStaffId: z.string().nullable(),
  isAutoSurgeActive: z.boolean().default(false),
  activeSurgeExtraMinutes: z.number().int().nonnegative().default(0),
  surgePausedItemIds: z.array(z.string()).default([]),
});
export type KitchenPauseState = z.input<typeof KitchenPauseStateSchema>;
export type KitchenPauseStateParsed = z.infer<typeof KitchenPauseStateSchema>;

export const KdsPrinterConfigSchema = z.object({
  id: z.string().min(1),
  kitchenId: z.string().min(1),
  name: z.string().min(1),
  role: z.enum(['STATION_KOT', 'EXPO_STICKER', 'BACKUP_KOT']),
  prepStation: PrepStationSchema.nullable(),
  transport: z.enum(['LAN_TCP_9100', 'BT_SPP', 'BT_BLE', 'SIMULATOR']),
  ipAddress: z.string().nullable(),
  tcpPort: z.number().int().min(1).max(65535).default(9100),
  bluetoothMac: z.string().nullable(),
  paperWidthMm: z.union([z.literal(80), z.literal(58)]),
  isDefault: z.boolean(),
  isEnabled: z.boolean(),
  lastProbeStatus: z.enum(['ONLINE', 'OFFLINE', 'PAPER_OUT', 'COVER_OPEN', 'UNKNOWN']).default('UNKNOWN'),
  lastProbedAt: z.string().datetime().nullable(),
});
export type KdsPrinterConfig = z.input<typeof KdsPrinterConfigSchema>;
export type KdsPrinterConfigParsed = z.infer<typeof KdsPrinterConfigSchema>;

export const KdsPrintJobSchema = z.object({
  id: z.string().min(1),
  kitchenId: z.string().min(1),
  orderId: z.string().min(1),
  printerId: z.string().min(1),
  jobType: z.enum(['KOT_80MM', 'BRAND_STICKER_58MM', 'EXPO_RECEIPT_80MM', 'TEST_PAGE']),
  printAttemptGeneration: z.number().int().positive(),
  /** Canonical idempotency key: `${orderId}:${printerId}:${jobType}:${printAttemptGeneration}` */
  printJobKey: z.string().min(1),
  status: z.enum(['QUEUED', 'PRINTING', 'PRINTED', 'FAILED']),
  attempts: z.number().int().nonnegative(),
  lastError: z.string().nullable(),
  payloadBase64: z.string().optional(),
  createdAt: z.string().datetime(),
  printedAt: z.string().datetime().nullable(),
});
export type KdsPrintJob = z.infer<typeof KdsPrintJobSchema>;

export const CreatePrintJobBodySchema = z.object({
  kitchenId: z.string().min(1),
  orderId: z.string().min(1),
  printerId: z.string().min(1),
  jobType: z.enum(['KOT_80MM', 'BRAND_STICKER_58MM', 'EXPO_RECEIPT_80MM', 'TEST_PAGE']),
  printAttemptGeneration: z.number().int().positive().max(50).default(1),
  status: z.enum(['QUEUED', 'PRINTING', 'PRINTED', 'FAILED']).default('QUEUED'),
  lastError: z.string().max(240).nullable().optional(),
  payloadBase64: z.string().max(1_000_000).optional(),
});
export type CreatePrintJobBody = z.infer<typeof CreatePrintJobBodySchema>;

export const KdsAnalyticsSummarySchema = z.object({
  kitchenId: z.string().min(1),
  windowLabel: z.enum(['TODAY', '7D', '30D']),
  generatedAt: z.string().datetime(),
  kpis: z.object({
    activeQueueCount: z.number().int().nonnegative(),
    avgKotToStartSeconds: z.number().int().nonnegative(),
    p95KotToStartSeconds: z.number().int().nonnegative(),
    avgCookTimeSeconds: z.number().int().nonnegative(),
    avgReadyToPickupWaitSeconds: z.number().int().nonnegative(),
    orderAccuracyPct: z.number().min(0).max(100),
    foodCostPct: z.number().min(0).max(200),
    totalOrdersCount: z.number().int().nonnegative(),
    slaBreachCount: z.number().int().nonnegative(),
  }),
  stationBottlenecks: z.array(
    z.object({
      prepStation: PrepStationSchema,
      activeCount: z.number().int().nonnegative(),
      avgCookSeconds: z.number().int().nonnegative(),
      slaBreachCount: z.number().int().nonnegative(),
      isAutoSurgeActive: z.boolean(),
      extraEtaMinutes: z.number().int().nonnegative(),
    }),
  ),
  brandProfitability: z.array(
    z.object({
      brandId: z.string().min(1),
      brandName: z.string().min(1),
      orderCount: z.number().int().nonnegative(),
      grossRevenuePaise: MoneyPaiseSchema,
      discountPaise: MoneyPaiseSchema,
      /** Redacted (`null`) unless verified OWNER staffActionToken is present. */
      aggregatorCommissionPaise: MoneyPaiseSchema.nullable(),
      bomCogsPaise: MoneyPaiseSchema,
      wastageCostPaise: MoneyPaiseSchema,
      /** Redacted (`null`) unless verified OWNER staffActionToken is present. */
      netContributionPaise: z.number().int().nullable(),
      foodCostPct: z.number().min(0).max(200),
    }),
  ),
  demandForecast: z.object({
    modelMode: z.enum(['HEURISTIC_ML_READY', 'ML_LIVE']).default('HEURISTIC_ML_READY'),
    modelLabel: z.string().min(1),
    horizonHours: z.number().int().positive(),
    generatedAt: z.string().datetime(),
    hourlyBuckets: z.array(
      z.object({
        hourLabel: z.string().min(1),
        windowStartIso: z.string().datetime(),
        predictedOrders: z.number().int().nonnegative(),
        confidenceBand: z.enum(['HIGH', 'MEDIUM', 'LOW']),
        topPrepRecommendations: z.array(
          z.object({
            menuItemId: z.string().min(1),
            itemName: z.string().min(1),
            predictedUnits: z.number().int().nonnegative(),
            deltaVsBaselinePct: z.number().int(),
            rawIngredientName: z.string().min(1),
            recommendedPrepMilli: z.number().int().nonnegative(),
            unit: BomUnitSchema,
          }),
        ),
      }),
    ),
  }),
});
export type KdsAnalyticsSummary = z.input<typeof KdsAnalyticsSummarySchema>;
export type KdsAnalyticsSummaryParsed = z.infer<typeof KdsAnalyticsSummarySchema>;

export const KdsAuditActionTypeSchema = z.enum([
  'STAFF_PIN_VERIFIED',
  'STAFF_PIN_FAILED',
  'TICKET_BUMP',
  'TICKET_RECALL',
  'RACK_ASSIGN',
  'RACK_RELEASE',
  'GEOFENCE_HOT_FIRE',
  'SEAL_PHOTO_UPLOADED',
  'HANDOVER_VERIFIED',
  'HANDOVER_OVERRIDE',
  'AUTO_86_TOGGLED',
  'BOM_RECEIVE',
  'BOM_WASTAGE',
  'KITCHEN_PAUSE_TOGGLED',
  'AUTO_SURGE_TRIGGERED',
  'PRINT_REPRINT',
  'KIOSK_EXIT',
]);
export type KdsAuditActionType = z.infer<typeof KdsAuditActionTypeSchema>;

export const KdsAuditLogSchema = z.object({
  id: z.string().min(1),
  kitchenId: z.string().min(1),
  staffId: z.string().nullable(),
  staffName: z.string().min(1),
  staffRole: z.union([KdsStaffRoleSchema, z.literal('SYSTEM')]),
  deviceId: z.string().nullable(),
  actionType: KdsAuditActionTypeSchema,
  targetType: z.string().min(1),
  targetId: z.string().min(1),
  reason: z.string().nullable(),
  metadata: z.record(z.string(), z.unknown()).nullable(),
  occurredAt: z.string().datetime(),
});
export type KdsAuditLog = z.infer<typeof KdsAuditLogSchema>;
