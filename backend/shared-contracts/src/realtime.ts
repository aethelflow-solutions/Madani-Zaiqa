import { z } from 'zod';
import { MilliUnitsSchema, PrepStationSchema, StationLoadLevelSchema } from './common.js';
import {
  BomIngredientSchema,
  BomMovementTypeSchema,
  KdsRackSlotSchema,
  KdsStationTicketDTOSchema,
  KitchenPauseStateSchema,
} from './kds.js';
import {
  HoldStatusSchema,
  KdsTicketStateSchema,
  OrderMilestoneSchema,
  OrderStatusSchema,
  RiderLiveSnapshotSchema,
  TamperSealProofSchema,
} from './order.js';

export const OrderStatusEventPayloadSchema = z.object({
  orderId: z.string().min(1),
  orderNumber: z.string().min(1),
  previousStatus: OrderStatusSchema,
  newStatus: OrderStatusSchema,
  brandSegmentId: z.string().nullable(),
  prepStation: PrepStationSchema.nullable(),
  kdsTicketState: KdsTicketStateSchema,
  holdStatus: HoldStatusSchema,
  fireAt: z.string().datetime().nullable(),
  tamperSeal: TamperSealProofSchema.nullable(),
  deliveryOtpRevealed: z.boolean(),
  estimatedDeliveryAt: z.string().datetime().nullable(),
  milestone: OrderMilestoneSchema,
});
export type OrderStatusEvent = z.infer<typeof OrderStatusEventPayloadSchema>;

export const Inventory86UpdatedPayloadSchema = z.object({
  targetType: z.enum(['MENU_ITEM', 'MODIFIER_OPTION', 'COMBO_OFFER', 'INGREDIENT_KEY']),
  targetId: z.string().min(1),
  affectedMenuItemIds: z.array(z.string()),
  affectedModifierOptionIds: z.array(z.string()),
  affectedComboIds: z.array(z.string()).default([]),
  isAvailable: z.boolean(),
  reason: z.string().nullable(),
  auto86UpdatedAt: z.string().datetime(),
});
export type Inventory86UpdatedPayload = z.infer<typeof Inventory86UpdatedPayloadSchema>;

export const KitchenEtaUpdatedPayloadSchema = z.object({
  prepStation: PrepStationSchema,
  affectedBrandIds: z.array(z.string()),
  dynamicEtaMinutes: z.number().int().positive(),
  etaRangeMinutes: z.object({
    min: z.number().int().positive(),
    max: z.number().int().positive(),
  }),
  stationLoadLevel: StationLoadLevelSchema,
  isHighLoad: z.boolean(),
  highLoadExtraMinutes: z.number().int().nonnegative(),
});
export type KitchenEtaUpdatedPayload = z.infer<typeof KitchenEtaUpdatedPayloadSchema>;

export const RiderLocationUpdatedPayloadSchema = z.object({
  orderId: z.string().min(1),
  riderSnapshot: RiderLiveSnapshotSchema,
});
export type RiderLocationUpdatedPayload = z.infer<typeof RiderLocationUpdatedPayloadSchema>;

export const KdsNewTicketPayloadSchema = z.object({
  ticket: KdsStationTicketDTOSchema,
});
export type KdsNewTicketPayload = z.input<typeof KdsNewTicketPayloadSchema>;

export const KdsScheduledFiredPayloadSchema = z.object({
  firedOrderIds: z.array(z.string()),
  firedAt: z.string().datetime(),
  tickets: z.array(KdsStationTicketDTOSchema),
});
export type KdsScheduledFiredPayload = z.input<typeof KdsScheduledFiredPayloadSchema>;

export const KdsTicketUpdatedPayloadSchema = z.object({
  ticket: KdsStationTicketDTOSchema,
  prepStation: PrepStationSchema.nullable(),
  mutationId: z.string().nullable().default(null),
  actorStaffId: z.string().nullable().default(null),
});
export type KdsTicketUpdatedPayload = z.input<typeof KdsTicketUpdatedPayloadSchema>;

export const KdsTicketRecalledPayloadSchema = z.object({
  ticket: KdsStationTicketDTOSchema,
  recalledFromState: KdsTicketStateSchema,
  prepStation: PrepStationSchema.nullable(),
  reason: z.string().nullable(),
  actorStaffId: z.string().nullable(),
  occurredAt: z.string().datetime(),
});
export type KdsTicketRecalledPayload = z.input<typeof KdsTicketRecalledPayloadSchema>;

export const KitchenPauseUpdatedPayloadSchema = KitchenPauseStateSchema;
export type KitchenPauseUpdatedPayload = z.infer<typeof KitchenPauseUpdatedPayloadSchema>;

export const BomStockUpdatedPayloadSchema = z.object({
  kitchenId: z.string().min(1),
  ingredientId: z.string().min(1),
  ingredientKey: z.string().nullable(),
  name: z.string().min(1),
  previousStockMilli: MilliUnitsSchema,
  newStockMilli: MilliUnitsSchema,
  auto86ThresholdMilli: MilliUnitsSchema,
  movementType: BomMovementTypeSchema,
  auto86Triggered: z.boolean(),
  updatedAt: z.string().datetime(),
});
export type BomStockUpdatedPayload = z.infer<typeof BomStockUpdatedPayloadSchema>;

export const PrintJobStatusPayloadSchema = z.object({
  printJobId: z.string().min(1),
  printJobKey: z.string().min(1),
  orderId: z.string().min(1),
  printerId: z.string().min(1),
  status: z.enum(['QUEUED', 'PRINTING', 'PRINTED', 'FAILED']),
  lastError: z.string().nullable(),
  updatedAt: z.string().datetime(),
});
export type PrintJobStatusPayload = z.infer<typeof PrintJobStatusPayloadSchema>;

const BaseEnvelope = {
  eventId: z.string().min(1),
  occurredAt: z.string().datetime(),
  kitchenId: z.string().min(1),
  sequence: z.number().int().nonnegative(),
  correlationId: z.string().min(1),
};

export const RealtimeEventEnvelopeSchema = z.discriminatedUnion('eventType', [
  z.object({
    ...BaseEnvelope,
    eventType: z.literal('ORDER_STATUS_UPDATED'),
    payload: OrderStatusEventPayloadSchema,
  }),
  z.object({
    ...BaseEnvelope,
    eventType: z.literal('INVENTORY_86_UPDATED'),
    payload: Inventory86UpdatedPayloadSchema,
  }),
  z.object({
    ...BaseEnvelope,
    eventType: z.literal('KITCHEN_ETA_UPDATED'),
    payload: KitchenEtaUpdatedPayloadSchema,
  }),
  z.object({
    ...BaseEnvelope,
    eventType: z.literal('RIDER_LOCATION_UPDATED'),
    payload: RiderLocationUpdatedPayloadSchema,
  }),
  z.object({
    ...BaseEnvelope,
    eventType: z.literal('KDS_NEW_TICKET'),
    payload: KdsNewTicketPayloadSchema,
  }),
  z.object({
    ...BaseEnvelope,
    eventType: z.literal('KDS_SCHEDULED_FIRED'),
    payload: KdsScheduledFiredPayloadSchema,
  }),
  z.object({
    ...BaseEnvelope,
    eventType: z.literal('KDS_TICKET_UPDATED'),
    payload: KdsTicketUpdatedPayloadSchema,
  }),
  z.object({
    ...BaseEnvelope,
    eventType: z.literal('KDS_TICKET_RECALLED'),
    payload: KdsTicketRecalledPayloadSchema,
  }),
  z.object({
    ...BaseEnvelope,
    eventType: z.literal('KITCHEN_PAUSE_UPDATED'),
    payload: KitchenPauseUpdatedPayloadSchema,
  }),
  z.object({
    ...BaseEnvelope,
    eventType: z.literal('BOM_STOCK_UPDATED'),
    payload: BomStockUpdatedPayloadSchema,
  }),
  z.object({
    ...BaseEnvelope,
    eventType: z.literal('PRINT_JOB_STATUS'),
    payload: PrintJobStatusPayloadSchema,
  }),
]);
export type RealtimeEventEnvelope = z.input<typeof RealtimeEventEnvelopeSchema>;

export const WsClientAuthFrameSchema = z.object({
  type: z.literal('AUTH'),
  token: z.string().min(1),
});

export const WsClientSubscribeFrameSchema = z.object({
  type: z.literal('SUBSCRIBE'),
  kitchenId: z.string().min(1),
  userId: z.string().min(1).nullable().optional(),
  orderId: z.string().min(1).nullable().optional(),
  kdsStation: PrepStationSchema.nullable().optional(),
  lastSequence: z.number().int().nonnegative().optional(),
});

export const KdsSyncDeltaResponseSchema = z.object({
  currentSequence: z.number().int().nonnegative(),
  resetRequired: z.boolean(),
  tickets: z.array(KdsStationTicketDTOSchema),
  bomIngredients: z.array(BomIngredientSchema),
  rackSlots: z.array(KdsRackSlotSchema),
  pauseState: KitchenPauseStateSchema,
  events: z.array(RealtimeEventEnvelopeSchema),
});
export type KdsSyncDeltaResponse = z.input<typeof KdsSyncDeltaResponseSchema>;
export type KdsSyncDeltaResponseParsed = z.infer<typeof KdsSyncDeltaResponseSchema>;
