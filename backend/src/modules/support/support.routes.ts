import { randomUUID } from 'node:crypto';
import {
  CreateSupportTicketBodySchema,
  type SupportCategory,
  type SupportEligibilityResponse,
  type SupportTicket,
  type SupportTicketStatus,
} from '@kitchenroof/shared-contracts';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppEnv } from '../../config/env.js';
import type { DbClient } from '../../db/client.js';
import { AppError, validationError } from '../../lib/errors.js';
import { clampLimit, decodeOffsetCursor, encodeOffsetCursor } from '../../lib/pagination.js';
import { createRequireAuthHook } from '../auth/auth.middleware.js';
import type { AuthService } from '../auth/auth.service.js';
import { appendWalletLedgerEntry } from '../orders/orders.service.js';

interface SupportTicketRow {
  id: string;
  user_id: string;
  order_id: string;
  category: SupportCategory;
  affected_item_ids_json: string;
  description: string;
  photo_url: string | null;
  claimed_amount_paise: number;
  approved_credit_paise: number;
  status: SupportTicketStatus;
  resolution_note: string | null;
  created_at: string;
  resolved_at: string | null;
}

const LATE_DELIVERY_COMP_PAISE = 7_500;

function mapTicketRow(row: SupportTicketRow): SupportTicket {
  return {
    id: row.id,
    userId: row.user_id,
    orderId: row.order_id,
    category: row.category,
    affectedItemIds: JSON.parse(row.affected_item_ids_json) as string[],
    description: row.description,
    photoUrl: row.photo_url,
    claimedAmountPaise: row.claimed_amount_paise,
    approvedCreditPaise: row.approved_credit_paise,
    status: row.status,
    resolutionNote: row.resolution_note,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at,
  };
}

export function registerSupportRoutes(
  app: FastifyInstance,
  db: DbClient,
  env: AppEnv,
  authService: AuthService,
): void {
  const requireCustomer = createRequireAuthHook(authService, ['CUSTOMER']);
  const requireCustomerOrAdmin = createRequireAuthHook(authService, ['CUSTOMER', 'SUPPORT_ADMIN']);

  app.get(
    '/v1/orders/:id/support-eligibility',
    { preHandler: requireCustomer },
    async (request, reply) => {
      const { id: orderId } = request.params as { id: string };
      const userId = request.authUser!.sub;

      const order = db.queryOne<{
        id: string;
        user_id: string;
        status: string;
        delivered_at: string | null;
        estimated_delivery_at: string | null;
      }>(
        `SELECT id, user_id, status, delivered_at, estimated_delivery_at FROM orders WHERE id = ?`,
        [orderId],
      );
      if (!order) {
        throw new AppError('NOT_FOUND', 'Order not found.', 404);
      }
      if (order.user_id !== userId) {
        throw new AppError('FORBIDDEN', 'Order does not belong to current user.', 403);
      }

      const items = db.queryAll<{
        id: string;
        menu_item_id: string;
        item_name_snapshot: string;
        quantity: number;
        line_total_paise: number;
      }>(`SELECT id, menu_item_id, item_name_snapshot, quantity, line_total_paise FROM order_items WHERE order_id = ?`, [
        orderId,
      ]);

      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString();
      const autoCountRow = db.queryOne<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt FROM support_tickets
         WHERE user_id = ? AND status = 'AUTO_CREDITED' AND created_at >= ?`,
        [userId, thirtyDaysAgo],
      );
      const usedCount = autoCountRow?.cnt ?? 0;
      const remainingAutoCredits30d = Math.max(0, env.SUPPORT_AUTO_CREDIT_MAX_PER_30D - usedCount);

      const nowMs = Date.now();
      let isEligible = false;
      let ineligibleReason: string | null = null;

      if (order.status === 'DELIVERED' && order.delivered_at) {
        const hoursSinceDelivered = (nowMs - Date.parse(order.delivered_at)) / 3600_000;
        if (hoursSinceDelivered <= 24) {
          isEligible = true;
        } else {
          ineligibleReason = 'Self-service claim window (24 hours post-delivery) has expired.';
        }
      } else if (
        order.estimated_delivery_at &&
        nowMs - Date.parse(order.estimated_delivery_at) > 20 * 60_000 &&
        !['CANCELLED', 'REFUNDED', 'PAYMENT_FAILED'].includes(order.status)
      ) {
        isEligible = true;
      } else {
        ineligibleReason =
          'Self-service claims open after delivery (within 24h) or if delayed > 20 mins.';
      }

      const response: SupportEligibilityResponse = {
        orderId,
        isEligible,
        ineligibleReason,
        remainingAutoCredits30d,
        autoCreditMaxPaise: env.SUPPORT_AUTO_CREDIT_MAX_PAISE,
        claimableItems: items.map((i) => ({
          orderItemId: i.id,
          menuItemId: i.menu_item_id,
          name: i.item_name_snapshot,
          quantity: i.quantity,
          claimableAmountPaise: i.line_total_paise,
        })),
        lateDeliveryCompensationPaise: LATE_DELIVERY_COMP_PAISE,
      };

      return reply.status(200).send(response);
    },
  );

  app.post('/v1/support/tickets', { preHandler: requireCustomer }, async (request, reply) => {
    const parsed = CreateSupportTicketBodySchema.safeParse(request.body);
    if (!parsed.success) {
      throw validationError('Invalid support ticket payload.', parsed.error);
    }

    const userId = request.authUser!.sub;
    const body = parsed.data;

    if (
      (body.category === 'SPILL_OR_DAMAGED_SEAL' || body.category === 'WRONG_ITEM') &&
      !body.photoUrl
    ) {
      throw new AppError(
        'VALIDATION_ERROR',
        `Photo evidence is required for ${body.category.replace(/_/g, ' ').toLowerCase()}.`,
        422,
      );
    }

    const order = db.queryOne<{
      id: string;
      order_number: string;
      user_id: string;
      status: string;
      payment_status: string;
      delivered_at: string | null;
      estimated_delivery_at: string | null;
      grand_total_paise: number;
      taxable_food_paise: number;
    }>(
      `SELECT id, order_number, user_id, status, payment_status, delivered_at,
              estimated_delivery_at, grand_total_paise, taxable_food_paise
       FROM orders WHERE id = ?`,
      [body.orderId],
    );
    if (!order) {
      throw new AppError('NOT_FOUND', 'Order not found.', 404);
    }
    if (order.user_id !== userId) {
      throw new AppError('FORBIDDEN', 'Cannot create support ticket for another user order.', 403);
    }

    if (order.payment_status !== 'CAPTURED') {
      throw new AppError(
        'INVALID_STATE_TRANSITION',
        'Support claims can only be filed for paid orders.',
        409,
      );
    }

    const nowMs = Date.now();
    const isDeliveredEligible =
      order.status === 'DELIVERED' &&
      Boolean(order.delivered_at) &&
      (nowMs - Date.parse(order.delivered_at!)) / 3600_000 <= 24;
    const isLateActiveEligible =
      !['DELIVERED', 'CANCELLED', 'REFUNDED', 'PAYMENT_FAILED', 'PENDING_PAYMENT'].includes(
        order.status,
      ) &&
      Boolean(order.estimated_delivery_at) &&
      nowMs - Date.parse(order.estimated_delivery_at!) > 20 * 60_000;

    if (!isDeliveredEligible && !isLateActiveEligible) {
      throw new AppError(
        'INVALID_STATE_TRANSITION',
        'Order is not eligible for a self-service claim yet (must be delivered within 24h or delayed > 20 mins).',
        409,
      );
    }

    const existingSameCat = db.queryOne<{ id: string }>(
      `SELECT id FROM support_tickets WHERE order_id = ? AND category = ?`,
      [body.orderId, body.category],
    );
    if (existingSameCat) {
      throw new AppError(
        'IDEMPOTENCY_CONFLICT',
        'A support ticket for this issue category already exists on this order.',
        409,
      );
    }

    const orderItems = db.queryAll<{
      id: string;
      menu_item_id: string;
      line_total_paise: number;
    }>(`SELECT id, menu_item_id, line_total_paise FROM order_items WHERE order_id = ?`, [
      body.orderId,
    ]);

    let claimedAmountPaise = 0;
    if (body.category === 'LATE_DELIVERY') {
      claimedAmountPaise = LATE_DELIVERY_COMP_PAISE;
    } else if (body.affectedItemIds.length > 0) {
      const affectedSet = new Set(body.affectedItemIds);
      for (const item of orderItems) {
        if (affectedSet.has(item.id) || affectedSet.has(item.menu_item_id)) {
          claimedAmountPaise += item.line_total_paise;
        }
      }
      if (claimedAmountPaise === 0) {
        throw new AppError(
          'VALIDATION_ERROR',
          'Selected affected items do not belong to this order.',
          422,
        );
      }
    } else {
      claimedAmountPaise = Math.min(
        order.taxable_food_paise || order.grand_total_paise,
        env.SUPPORT_AUTO_CREDIT_MAX_PAISE + 1,
      );
    }

    const ticketId = `sup_${randomUUID()}`;
    const nowIso = new Date().toISOString();
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString();

    db.withTransaction((tx) => {
      const autoCountRow = tx.queryOne<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt FROM support_tickets
         WHERE user_id = ? AND status = 'AUTO_CREDITED' AND created_at >= ?`,
        [userId, thirtyDaysAgo],
      );
      const recentAutoCount = autoCountRow?.cnt ?? 0;

      const eligibleForAutoCredit =
        claimedAmountPaise > 0 &&
        claimedAmountPaise <= env.SUPPORT_AUTO_CREDIT_MAX_PAISE &&
        recentAutoCount < env.SUPPORT_AUTO_CREDIT_MAX_PER_30D;

      const status: SupportTicketStatus = eligibleForAutoCredit
        ? 'AUTO_CREDITED'
        : 'ESCALATED_FOR_REVIEW';
      const approvedCreditPaise = eligibleForAutoCredit ? claimedAmountPaise : 0;
      const resolutionNote = eligibleForAutoCredit
        ? `Instant wallet refund credit of ₹${(approvedCreditPaise / 100).toFixed(0)} applied.`
        : claimedAmountPaise > env.SUPPORT_AUTO_CREDIT_MAX_PAISE
          ? 'Claim exceeds instant auto-credit limit (₹250). Support team reviewing within 2 hours.'
          : 'Monthly instant auto-credit limit reached. Support team reviewing within 2 hours.';

      tx.execute(
        `INSERT INTO support_tickets (
          id, user_id, order_id, category, affected_item_ids_json, description, photo_url,
          claimed_amount_paise, approved_credit_paise, status, resolution_note, created_at, resolved_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          ticketId,
          userId,
          body.orderId,
          body.category,
          JSON.stringify(body.affectedItemIds),
          body.description,
          body.photoUrl ?? null,
          claimedAmountPaise,
          approvedCreditPaise,
          status,
          resolutionNote,
          nowIso,
          eligibleForAutoCredit ? nowIso : null,
        ],
      );

      if (eligibleForAutoCredit) {
        appendWalletLedgerEntry(tx, {
          userId,
          orderId: body.orderId,
          supportTicketId: ticketId,
          bucket: 'REFUND_CREDIT',
          entryType: 'SUPPORT_CREDIT',
          deltaPaise: approvedCreditPaise,
          idempotencyRef: `support:${ticketId}`,
          description: `Instant Support Credit • Order #${order.order_number}`,
        });
      }
    });

    const created = db.queryOne<SupportTicketRow>(`SELECT * FROM support_tickets WHERE id = ?`, [
      ticketId,
    ])!;
    return reply.status(201).send({ ticket: mapTicketRow(created) });
  });

  app.get(
    '/v1/support/tickets',
    { preHandler: requireCustomerOrAdmin },
    async (request, reply) => {
      const QuerySchema = z.object({
        orderId: z.string().optional(),
        cursor: z.string().optional(),
        limit: z.coerce.number().int().optional(),
      });
      const parsed = QuerySchema.safeParse(request.query ?? {});
      if (!parsed.success) {
        throw new AppError('VALIDATION_ERROR', 'Invalid support tickets query.', 422);
      }

      const offset = decodeOffsetCursor(parsed.data.cursor);
      const limit = clampLimit(parsed.data.limit, 20, 50);
      const isAdmin = request.authUser!.role === 'SUPPORT_ADMIN';

      const params: (string | number)[] = [];
      const clauses: string[] = [];
      if (!isAdmin) {
        clauses.push('user_id = ?');
        params.push(request.authUser!.sub);
      }
      if (parsed.data.orderId) {
        clauses.push('order_id = ?');
        params.push(parsed.data.orderId);
      }
      const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
      params.push(limit + 1, offset);

      const rows = db.queryAll<SupportTicketRow>(
        `SELECT * FROM support_tickets ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
        params,
      );

      const hasMore = rows.length > limit;
      return reply.status(200).send({
        items: (hasMore ? rows.slice(0, limit) : rows).map(mapTicketRow),
        nextCursor: hasMore ? encodeOffsetCursor(offset + limit) : null,
      });
    },
  );
}
