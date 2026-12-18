import type { WalletLedgerEntry, WalletSummary } from '@kitchenroof/shared-contracts';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { DbClient } from '../../db/client.js';
import { AppError } from '../../lib/errors.js';
import { clampLimit, decodeOffsetCursor, encodeOffsetCursor } from '../../lib/pagination.js';
import { createRequireAuthHook } from '../auth/auth.middleware.js';
import type { AuthService } from '../auth/auth.service.js';
import type { PricingService } from '../pricing/pricing.service.js';

interface WalletLedgerRow {
  id: string;
  user_id: string;
  order_id: string | null;
  support_ticket_id: string | null;
  bucket: 'REFUND_CREDIT' | 'LOYALTY_COIN';
  entry_type: 'EARN' | 'REDEEM' | 'SUPPORT_CREDIT' | 'EXPIRED' | 'REVERSAL';
  delta_paise: number;
  balance_after_bucket_paise: number;
  description: string;
  expires_at: string | null;
  created_at: string;
}

export function registerWalletRoutes(
  app: FastifyInstance,
  db: DbClient,
  pricingService: PricingService,
  authService: AuthService,
): void {
  const requireCustomer = createRequireAuthHook(authService, ['CUSTOMER']);

  app.get('/v1/wallet', { preHandler: requireCustomer }, async (request, reply) => {
    const QuerySchema = z.object({
      cursor: z.string().optional(),
      limit: z.coerce.number().int().optional(),
    });
    const parsed = QuerySchema.safeParse(request.query ?? {});
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', 'Invalid wallet query parameters.', 422);
    }

    const offset = decodeOffsetCursor(parsed.data.cursor);
    const limit = clampLimit(parsed.data.limit, 20, 50);
    const userId = request.authUser!.sub;

    const balances = pricingService.getWalletBalances(userId);
    const rows = db.queryAll<WalletLedgerRow>(
      `SELECT * FROM wallet_ledger
       WHERE user_id = ?
       ORDER BY created_at DESC, rowid DESC
       LIMIT ? OFFSET ?`,
      [userId, limit + 1, offset],
    );

    const hasMore = rows.length > limit;
    const entries: WalletLedgerEntry[] = (hasMore ? rows.slice(0, limit) : rows).map((r) => ({
      id: r.id,
      userId: r.user_id,
      orderId: r.order_id,
      supportTicketId: r.support_ticket_id,
      bucket: r.bucket,
      entryType: r.entry_type,
      deltaPaise: r.delta_paise,
      balanceAfterBucketPaise: r.balance_after_bucket_paise,
      description: r.description,
      expiresAt: r.expires_at,
      createdAt: r.created_at,
    }));

    const summary: WalletSummary = {
      userId,
      totalBalancePaise: balances.refundCreditPaise + balances.loyaltyCoinPaise,
      refundCreditBalancePaise: balances.refundCreditPaise,
      loyaltyCoinBalancePaise: balances.loyaltyCoinPaise,
      entries,
      nextCursor: hasMore ? encodeOffsetCursor(offset + limit) : null,
    };

    return reply.status(200).send(summary);
  });
}
