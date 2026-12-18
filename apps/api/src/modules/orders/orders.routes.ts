import { CreateOrderRequestSchema } from '@kitchenroof/shared-contracts';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { AppError, validationError } from '../../lib/errors.js';
import { clampLimit } from '../../lib/pagination.js';
import { createRequireAuthHook } from '../auth/auth.middleware.js';
import type { AuthService } from '../auth/auth.service.js';
import type { OrdersService } from './orders.service.js';

const CancelBodySchema = z.object({
  reason: z.string().max(240).optional(),
});

export function registerOrdersRoutes(
  app: FastifyInstance,
  ordersService: OrdersService,
  authService: AuthService,
): void {
  const requireCustomer = createRequireAuthHook(authService, ['CUSTOMER']);
  const requireOrderReader = createRequireAuthHook(authService, [
    'CUSTOMER',
    'SUPPORT_ADMIN',
  ]);

  app.get('/v1/orders/scheduled-slots', async (request, reply) => {
    const query = (request.query ?? {}) as { kitchenId?: string; days?: string };
    const days = query.days ? Number.parseInt(query.days, 10) : 2;
    const slots = ordersService.getScheduledSlots(
      query.kitchenId || 'kitchen_blr_01',
      Number.isFinite(days) ? days : 2,
    );
    return reply.status(200).send({ slots });
  });

  app.post('/v1/orders', { preHandler: requireCustomer }, async (request, reply) => {
    const rawKey = request.headers['idempotency-key'];
    const idempotencyKey = typeof rawKey === 'string' ? rawKey.trim() : '';
    if (idempotencyKey.length < 8) {
      throw new AppError(
        'BAD_REQUEST',
        'Mandatory Idempotency-Key header (min 8 chars) is required on POST /v1/orders.',
        400,
      );
    }

    const parsed = CreateOrderRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      throw validationError('Invalid order checkout payload.', parsed.error);
    }

    const { result, isReplay } = await ordersService.createOrder(
      request.authUser!.sub,
      idempotencyKey,
      parsed.data,
      String(request.id),
    );
    return reply.status(isReplay ? 200 : 201).send(result);
  });

  app.get('/v1/orders', { preHandler: requireCustomer }, async (request, reply) => {
    const QuerySchema = z.object({
      statusGroup: z.enum(['ALL', 'ACTIVE', 'PAST']).default('ALL'),
      cursor: z.string().optional(),
      limit: z.coerce.number().int().optional(),
    });
    const parsed = QuerySchema.safeParse(request.query ?? {});
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', 'Invalid orders query parameters.', 422);
    }
    const limit = clampLimit(parsed.data.limit, 20, 50);
    const result = ordersService.listOrdersForUser(
      request.authUser!.sub,
      parsed.data.statusGroup,
      parsed.data.cursor,
      limit,
    );
    return reply.status(200).send(result);
  });

  app.get('/v1/orders/:id', { preHandler: requireOrderReader }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const order = ordersService.getOrderById(id, request.authUser!.sub, request.authUser!.role);
    return reply.status(200).send(order);
  });

  app.post('/v1/orders/:id/reorder', { preHandler: requireCustomer }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const preview = ordersService.previewReorder(id, request.authUser!.sub);
    return reply.status(200).send(preview);
  });

  app.post('/v1/orders/:id/cancel', { preHandler: requireCustomer }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = CancelBodySchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', 'Invalid cancel request body.', 422);
    }
    const order = await ordersService.cancelOrder(
      id,
      request.authUser!.sub,
      parsed.data.reason,
      String(request.id),
    );
    return reply.status(200).send({ order });
  });
}
