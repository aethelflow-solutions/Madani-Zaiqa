import type { PrepStation } from '@kitchenroof/shared-contracts';
import type { FastifyInstance } from 'fastify';
import type { AppEnv } from '../../config/env.js';
import { AppError } from '../../lib/errors.js';
import { extractBearerToken } from '../auth/auth.middleware.js';
import type { AuthService } from '../auth/auth.service.js';
import type { RealtimeHub } from './realtime.hub.js';

export function registerRealtimeRoutes(
  app: FastifyInstance,
  hub: RealtimeHub,
  authService: AuthService,
  env: AppEnv,
): void {
  app.get('/v1/realtime/sse', async (request, reply) => {
    const query = (request.query ?? {}) as {
      kitchenId?: string;
      userId?: string;
      orderId?: string;
      kdsStation?: PrepStation;
    };

    const token = extractBearerToken(request);
    const auth = token ? await authService.verifyAccessToken(token) : null;
    const lastEventRaw = request.headers['last-event-id'];
    const lastEventId =
      typeof lastEventRaw === 'string' && /^\d+$/.test(lastEventRaw)
        ? Number.parseInt(lastEventRaw, 10)
        : undefined;

    reply.hijack();
    const res = reply.raw;
    const result = hub.registerSseClient(
      res,
      auth,
      {
        kitchenId: query.kitchenId ?? 'kitchen_blr_01',
        userId: query.userId ?? null,
        orderId: query.orderId ?? null,
        kdsStation: query.kdsStation ?? null,
      },
      lastEventId,
    );

    if (!result.allowed) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          error: {
            code: 'FORBIDDEN_CHANNEL',
            message: result.reason ?? 'Forbidden realtime channel subscription.',
            statusCode: 403,
            correlationId: request.id,
          },
        }),
      );
      return;
    }
  });

  app.get('/v1/realtime/status', async (request, reply) => {
    if (env.NODE_ENV === 'production') {
      const token = extractBearerToken(request);
      if (!token) {
        throw new AppError('UNAUTHORIZED', 'Operator auth required in production.', 401);
      }
      const claims = await authService.verifyAccessToken(token);
      if (claims.role !== 'KDS_OPERATOR' && claims.role !== 'SUPPORT_ADMIN') {
        throw new AppError('FORBIDDEN', 'Insufficient role for realtime status.', 403);
      }
    }
    return reply.status(200).send({
      activeConnections: hub.activeConnectionCount,
      outboxPendingCount: hub.outboxPendingCount,
    });
  });
}
