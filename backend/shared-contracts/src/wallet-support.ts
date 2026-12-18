import { z } from 'zod';
import { HttpsUrlSchema, MoneyPaiseSchema, SignedMoneyPaiseSchema } from './common.js';

export const WalletBucketSchema = z.enum(['REFUND_CREDIT', 'LOYALTY_COIN']);
export type WalletBucket = z.infer<typeof WalletBucketSchema>;

export const WalletEntryTypeSchema = z.enum([
  'EARN',
  'REDEEM',
  'SUPPORT_CREDIT',
  'EXPIRED',
  'REVERSAL',
]);
export type WalletEntryType = z.infer<typeof WalletEntryTypeSchema>;

export const WalletLedgerEntrySchema = z.object({
  id: z.string().min(1),
  userId: z.string().min(1),
  orderId: z.string().nullable(),
  supportTicketId: z.string().nullable(),
  bucket: WalletBucketSchema,
  entryType: WalletEntryTypeSchema,
  deltaPaise: SignedMoneyPaiseSchema,
  balanceAfterBucketPaise: MoneyPaiseSchema,
  description: z.string().min(1),
  expiresAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
});
export type WalletLedgerEntry = z.infer<typeof WalletLedgerEntrySchema>;

export const WalletSummarySchema = z.object({
  userId: z.string().min(1),
  totalBalancePaise: MoneyPaiseSchema,
  refundCreditBalancePaise: MoneyPaiseSchema,
  loyaltyCoinBalancePaise: MoneyPaiseSchema,
  entries: z.array(WalletLedgerEntrySchema),
  nextCursor: z.string().nullable(),
});
export type WalletSummary = z.infer<typeof WalletSummarySchema>;

export const SupportCategorySchema = z.enum([
  'MISSING_ITEM',
  'SPILL_OR_DAMAGED_SEAL',
  'WRONG_ITEM',
  'LATE_DELIVERY',
  'OTHER',
]);
export type SupportCategory = z.infer<typeof SupportCategorySchema>;

export const SupportTicketStatusSchema = z.enum([
  'AUTO_CREDITED',
  'ESCALATED_FOR_REVIEW',
  'RESOLVED',
  'REJECTED',
]);
export type SupportTicketStatus = z.infer<typeof SupportTicketStatusSchema>;

export const CreateSupportTicketBodySchema = z.object({
  orderId: z.string().min(1),
  category: SupportCategorySchema,
  affectedItemIds: z.array(z.string().min(1)).default([]),
  description: z.string().min(5).max(600),
  photoUrl: HttpsUrlSchema.nullable().optional(),
});
export type CreateSupportTicketBody = z.infer<typeof CreateSupportTicketBodySchema>;

export const SupportTicketSchema = z.object({
  id: z.string().min(1),
  userId: z.string().min(1),
  orderId: z.string().min(1),
  category: SupportCategorySchema,
  affectedItemIds: z.array(z.string()),
  description: z.string().min(1),
  photoUrl: z.string().url().nullable(),
  claimedAmountPaise: MoneyPaiseSchema,
  approvedCreditPaise: MoneyPaiseSchema,
  status: SupportTicketStatusSchema,
  resolutionNote: z.string().nullable(),
  createdAt: z.string().datetime(),
  resolvedAt: z.string().datetime().nullable(),
});
export type SupportTicket = z.infer<typeof SupportTicketSchema>;

export const SupportEligibilityItemSchema = z.object({
  orderItemId: z.string().min(1),
  menuItemId: z.string().min(1),
  name: z.string().min(1),
  quantity: z.number().int().positive(),
  claimableAmountPaise: MoneyPaiseSchema,
});
export type SupportEligibilityItem = z.infer<typeof SupportEligibilityItemSchema>;

export const SupportEligibilityResponseSchema = z.object({
  orderId: z.string().min(1),
  isEligible: z.boolean(),
  ineligibleReason: z.string().nullable(),
  remainingAutoCredits30d: z.number().int().nonnegative(),
  autoCreditMaxPaise: MoneyPaiseSchema,
  claimableItems: z.array(SupportEligibilityItemSchema),
  lateDeliveryCompensationPaise: MoneyPaiseSchema,
});
export type SupportEligibilityResponse = z.infer<typeof SupportEligibilityResponseSchema>;
