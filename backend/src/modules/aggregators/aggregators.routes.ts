import type { FastifyInstance } from 'fastify';
import type { AggregatorsService } from './aggregators.service.js';

export function registerAggregatorRoutes(
  app: FastifyInstance,
  aggregatorsService: AggregatorsService,
): void {
  // Scoped plugin preserves raw JSON Buffer for HMAC-SHA256 verification
  app.register(async (webhookApp) => {
    webhookApp.addContentTypeParser(
      'application/json',
      { parseAs: 'buffer' },
      (_req, body, done) => {
        done(null, body);
      },
    );

    webhookApp.post('/v1/aggregators/webhooks/:provider', async (request, reply) => {
      const { provider } = request.params as { provider: string };
      const rawBody = Buffer.isBuffer(request.body)
        ? request.body
        : Buffer.from(JSON.stringify(request.body ?? {}), 'utf8');

      const sigHeader =
        typeof request.headers['x-aggregator-signature'] === 'string'
          ? request.headers['x-aggregator-signature']
          : undefined;
      const eventIdHeader =
        typeof request.headers['x-aggregator-event-id'] === 'string'
          ? request.headers['x-aggregator-event-id']
          : undefined;
      const timestampHeader =
        typeof request.headers['x-aggregator-timestamp'] === 'string'
          ? request.headers['x-aggregator-timestamp']
          : undefined;

      const result = await aggregatorsService.processWebhook({
        providerParam: provider,
        rawBody,
        signatureHeader: sigHeader,
        eventIdHeader,
        timestampHeader,
        correlationId: String(request.id),
      });

      return reply.status(200).send(result);
    });
  });
}
