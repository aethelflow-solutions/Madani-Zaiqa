import { z } from 'zod';

export const ApiErrorCodeSchema = z.enum([
  'BAD_REQUEST',
  'UNAUTHORIZED',
  'INVALID_OTP',
  'OTP_LOCKED',
  'TOKEN_REUSE_DETECTED',
  'INVALID_WEBHOOK_SIGNATURE',
  'STALE_WEBHOOK_TIMESTAMP',
  'UNMAPPED_AGGREGATOR_SKU',
  'FORBIDDEN',
  'FORBIDDEN_CHANNEL',
  'NOT_FOUND',
  'BRAND_NOT_FOUND',
  'ADDRESS_NOT_FOUND',
  'ITEM_UNAVAILABLE',
  'SLOT_UNAVAILABLE',
  'PRICE_CHANGED',
  'OUT_OF_SERVICE_RADIUS',
  'PAYMENT_FAILED',
  'INVALID_STATE_TRANSITION',
  'SEAL_PHOTO_REQUIRED',
  'INVALID_DELIVERY_OTP',
  'CANCELLATION_CUTOFF_PASSED',
  'IDEMPOTENCY_CONFLICT',
  'VALIDATION_ERROR',
  'RATE_LIMITED',
  'INTERNAL_ERROR',
  'KITCHEN_PAUSED',
  'INVALID_STAFF_PIN',
  'STAFF_PIN_LOCKED',
  'RECALL_WINDOW_EXPIRED',
  'RACK_SLOT_OCCUPIED',
  'INSUFFICIENT_BOM_STOCK',
  'PRINTER_ERROR',
]);
export type ApiErrorCode = z.infer<typeof ApiErrorCodeSchema>;

export const ApiErrorEnvelopeSchema = z.object({
  error: z.object({
    code: ApiErrorCodeSchema,
    message: z.string().min(1),
    statusCode: z.number().int().min(400).max(599),
    correlationId: z.string().min(1),
    details: z.record(z.string(), z.unknown()).optional(),
    retryAfterSeconds: z.number().int().nonnegative().nullable().optional(),
  }),
});
export type ApiErrorEnvelope = z.infer<typeof ApiErrorEnvelopeSchema>;
