import { ConfirmRazorpayBodySchema } from '@kitchenroof/shared-contracts';
import type { FastifyInstance } from 'fastify';
import { validationError } from '../../lib/errors.js';
import { createRequireAuthHook } from '../auth/auth.middleware.js';
import type { AuthService } from '../auth/auth.service.js';
import type { OrdersService } from '../orders/orders.service.js';

export function registerPaymentRoutes(
  app: FastifyInstance,
  ordersService: OrdersService,
  authService: AuthService,
): void {
  const requireCustomer = createRequireAuthHook(authService, ['CUSTOMER']);

  app.post(
    '/v1/payments/razorpay/confirm',
    { preHandler: requireCustomer },
    async (request, reply) => {
      const parsed = ConfirmRazorpayBodySchema.safeParse(request.body);
      if (!parsed.success) {
        throw validationError('Invalid Razorpay payment confirmation payload.', parsed.error);
      }

      const order = await ordersService.confirmRazorpayClientPayment(
        request.authUser!.sub,
        parsed.data,
        String(request.id),
      );
      return reply.status(200).send({ order });
    },
  );

  // Isolated scoped plugin so raw JSON Buffer is preserved strictly for Razorpay HMAC-SHA256 verification
  app.register(async (webhookApp) => {
    webhookApp.addContentTypeParser(
      'application/json',
      { parseAs: 'buffer' },
      (_req, body, done) => {
        done(null, body);
      },
    );

    webhookApp.post('/v1/payments/razorpay/webhook', async (request, reply) => {
      const rawBody = Buffer.isBuffer(request.body)
        ? request.body
        : Buffer.from(JSON.stringify(request.body ?? {}), 'utf8');

      const sigHeader =
        typeof request.headers['x-razorpay-signature'] === 'string'
          ? request.headers['x-razorpay-signature']
          : undefined;
      const eventIdHeader =
        typeof request.headers['x-razorpay-event-id'] === 'string'
          ? request.headers['x-razorpay-event-id']
          : undefined;

      const result = await ordersService.processRazorpayWebhook({
        rawBody,
        signatureHeader: sigHeader,
        eventIdHeader,
        correlationId: String(request.id),
      });

      return reply.status(200).send(result);
    });
  });
}
