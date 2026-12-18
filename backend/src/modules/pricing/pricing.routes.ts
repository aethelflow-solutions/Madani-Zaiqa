import { CartQuoteRequestSchema } from '@kitchenroof/shared-contracts';
import type { FastifyInstance } from 'fastify';
import { validationError } from '../../lib/errors.js';
import { createOptionalAuthHook } from '../auth/auth.middleware.js';
import type { AuthService } from '../auth/auth.service.js';
import type { PricingService } from './pricing.service.js';

export function registerPricingRoutes(
  app: FastifyInstance,
  pricingService: PricingService,
  authService: AuthService,
): void {
  const optionalAuth = createOptionalAuthHook(authService);

  app.post('/v1/cart/quote', { preHandler: optionalAuth }, async (request, reply) => {
    const parsed = CartQuoteRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      throw validationError('Invalid cart quote request payload.', parsed.error);
    }
    const quote = pricingService.computeQuote(parsed.data, request.authUser?.sub ?? null);
    return reply.status(200).send(quote);
  });

  app.get('/v1/cart/addons', async (request, reply) => {
    const query = (request.query ?? {}) as {
      kitchenId?: string;
      inCartBrandIds?: string;
      inCartItemIds?: string;
      limit?: string;
    };

    const inCartBrandIds = query.inCartBrandIds
      ? query.inCartBrandIds.split(',').map((s) => s.trim()).filter(Boolean)
      : [];
    const inCartItemIds = query.inCartItemIds
      ? query.inCartItemIds.split(',').map((s) => s.trim()).filter(Boolean)
      : [];
    const limit = query.limit ? Number.parseInt(query.limit, 10) : 8;

    const addons = pricingService.getLowTicketAddons({
      kitchenId: query.kitchenId || 'kitchen_blr_01',
      inCartBrandIds,
      inCartItemIds,
      limit: Number.isFinite(limit) ? limit : 8,
    });
    return reply.status(200).send({ addons });
  });
}
