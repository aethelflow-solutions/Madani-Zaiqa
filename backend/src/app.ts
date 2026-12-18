import { randomUUID } from 'node:crypto';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import Fastify, { type FastifyInstance } from 'fastify';
import { WebSocketServer } from 'ws';
import { z, ZodError } from 'zod';
import { MediaAdapter } from './adapters/media.js';
import { NotificationAdapter } from './adapters/notifications.js';
import { RazorpayAdapter } from './adapters/razorpay.js';
import { type AppEnv, loadEnv } from './config/env.js';
import type { DbClient } from './db/client.js';
import { runMigrations } from './db/migrate.js';
import { seedDatabase } from './db/seed.js';
import { SqliteClient } from './db/sqlite-client.js';
import { AppError, buildErrorEnvelope } from './lib/errors.js';
import { MetricsRegistry } from './lib/metrics.js';
import { registerAddressRoutes } from './modules/addresses/addresses.routes.js';
import { registerAggregatorRoutes } from './modules/aggregators/aggregators.routes.js';
import { AggregatorsService } from './modules/aggregators/aggregators.service.js';
import { registerAuthRoutes } from './modules/auth/auth.routes.js';
import { AuthService } from './modules/auth/auth.service.js';
import { registerCatalogRoutes } from './modules/catalog/catalog.routes.js';
import { CatalogService } from './modules/catalog/catalog.service.js';
import { BomService } from './modules/kds/bom.service.js';
import { registerKdsOpsRoutes } from './modules/kds/kds-ops.routes.js';
import { registerKdsRoutes } from './modules/kds/kds.routes.js';
import { OpsService } from './modules/kds/ops.service.js';
import { StaffPinService } from './modules/kds/staff-pin.service.js';
import { registerMediaRoutes } from './modules/media/media.routes.js';
import { registerOrdersRoutes } from './modules/orders/orders.routes.js';
import { OrdersService } from './modules/orders/orders.service.js';
import { registerPaymentRoutes } from './modules/payments/payments.routes.js';
import { registerPricingRoutes } from './modules/pricing/pricing.routes.js';
import { PricingService } from './modules/pricing/pricing.service.js';
import { RealtimeHub } from './modules/realtime/realtime.hub.js';
import { registerRealtimeRoutes } from './modules/realtime/realtime.routes.js';
import { registerSupportRoutes } from './modules/support/support.routes.js';
import { registerWalletRoutes } from './modules/wallet/wallet.routes.js';

export interface CreateAppOptions {
  env?: AppEnv;
  db?: DbClient;
  seed?: boolean;
}

export interface KitchenAppContext {
  app: FastifyInstance;
  db: DbClient;
  env: AppEnv;
  authService: AuthService;
  realtimeHub: RealtimeHub;
  metrics: MetricsRegistry;
  close: () => Promise<void>;
}

export async function createApp(options: CreateAppOptions = {}): Promise<KitchenAppContext> {
  const env = options.env ?? loadEnv();
  if (options.seed && env.NODE_ENV === 'production') {
    throw new Error('Refusing to run development seed inside NODE_ENV=production.');
  }
  const db = options.db ?? new SqliteClient(env.SQLITE_DB_PATH);

  runMigrations(db);
  const shouldSeed = env.NODE_ENV !== 'production' && options.seed !== false;
  if (shouldSeed) {
    seedDatabase(db, env.OTP_PEPPER_SECRET);
  }

  const app = Fastify({
    trustProxy: env.NODE_ENV === 'production' ? process.env.TRUST_PROXY === 'true' : true,
    genReqId: (req) => {
      const incoming = req.headers['x-correlation-id'];
      return typeof incoming === 'string' && incoming.trim().length > 0
        ? incoming.trim()
        : `cor_${randomUUID()}`;
    },
    logger: {
      level: env.LOG_LEVEL,
      redact: {
        paths: [
          'req.headers.authorization',
          'req.headers["x-razorpay-signature"]',
          'req.headers["x-aggregator-signature"]',
          'req.headers["x-staff-action-token"]',
          'req.body.otp',
          'req.body.pin',
          'req.body.refreshToken',
          'req.body.deliveryOtp',
          'res.payload.deliveryOtp',
          '*.accessToken',
          '*.refreshToken',
          '*.staffActionToken',
          '*.devOtpPreview',
        ],
        censor: '[REDACTED]',
      },
    },
  });

  const allowedOrigins = env.CORS_ORIGIN.split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  await app.register(cors, {
    origin: env.NODE_ENV === 'production' ? allowedOrigins : true,
    credentials: true,
  });

  await app.register(helmet, {
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  });

  const metrics = new MetricsRegistry();
  const notifications = new NotificationAdapter(env, db, app.log);
  const razorpay = new RazorpayAdapter(env);
  const mediaAdapter = new MediaAdapter(env);
  const authService = new AuthService(db, env, notifications);
  const catalogService = new CatalogService(db);
  const pricingService = new PricingService(db, catalogService);
  const realtimeHub = new RealtimeHub(db, authService, notifications, app.log);
  const ordersService = new OrdersService(
    db,
    env,
    catalogService,
    pricingService,
    razorpay,
    realtimeHub,
    metrics,
  );
  const staffPinService = new StaffPinService(db, env);
  const bomService = new BomService(db, realtimeHub, staffPinService);
  const opsService = new OpsService(
    db,
    catalogService,
    pricingService,
    ordersService,
    bomService,
    staffPinService,
    realtimeHub,
    metrics,
  );
  ordersService.setOpsHooks(opsService);
  const aggregatorsService = new AggregatorsService(
    db,
    env,
    catalogService,
    ordersService,
    opsService,
    realtimeHub,
    metrics,
  );

  metrics.bindSuppliers({
    wsActiveConnections: () => realtimeHub.activeConnectionCount,
    outboxPendingCount: () => realtimeHub.outboxPendingCount,
  });

  app.addHook('onRequest', async (request, reply) => {
    (request as { startTimeMs?: number }).startTimeMs = Date.now();
    reply.header('X-Correlation-ID', String(request.id));
  });

  app.addHook('onResponse', async (request) => {
    const started = (request as { startTimeMs?: number }).startTimeMs ?? Date.now();
    metrics.recordHttpRequest(Date.now() - started);
  });

  app.setErrorHandler((err, request, reply) => {
    const correlationId = String(request.id);
    if (err instanceof AppError) {
      if (typeof err.retryAfterSeconds === 'number' && err.retryAfterSeconds > 0) {
        reply.header('Retry-After', String(err.retryAfterSeconds));
      }
      return reply.status(err.statusCode).send(buildErrorEnvelope(err, correlationId));
    }

    if (err instanceof ZodError) {
      return reply.status(422).send(
        buildErrorEnvelope(
          {
            code: 'VALIDATION_ERROR',
            message: 'Validation failed.',
            statusCode: 422,
            details: { issues: z.flattenError(err) },
          },
          correlationId,
        ),
      );
    }

    if ((err as { statusCode?: number }).statusCode === 413) {
      return reply.status(413).send(
        buildErrorEnvelope(
          {
            code: 'VALIDATION_ERROR',
            message: 'Request payload exceeds maximum allowed size.',
            statusCode: 413,
          },
          correlationId,
        ),
      );
    }

    if ((err as { statusCode?: number }).statusCode === 400) {
      return reply.status(400).send(
        buildErrorEnvelope(
          {
            code: 'BAD_REQUEST',
            message: (err as Error).message || 'Malformed request.',
            statusCode: 400,
          },
          correlationId,
        ),
      );
    }

    request.log.error({ err, correlationId }, 'Unhandled server error');
    return reply.status(500).send(
      buildErrorEnvelope(
        {
          code: 'INTERNAL_ERROR',
          message: 'An unexpected internal error occurred.',
          statusCode: 500,
        },
        correlationId,
      ),
    );
  });

  // Health & Metrics Probes
  app.get('/health/live', async (_req, reply) => {
    return reply.status(200).send({
      status: 'ok',
      uptimeSeconds: Math.floor(process.uptime()),
    });
  });

  app.get('/health/ready', async (_req, reply) => {
    const dbReady = db.ping();
    if (!dbReady) {
      return reply.status(503).send({ status: 'degraded', db: false });
    }
    return reply.status(200).send({
      status: 'ready',
      db: true,
      outboxPendingCount: realtimeHub.outboxPendingCount,
      wsActiveConnections: realtimeHub.activeConnectionCount,
    });
  });

  app.get('/metrics', async (request, reply) => {
    if (env.NODE_ENV === 'production') {
      const authHeader = request.headers.authorization;
      const token = authHeader?.toLowerCase().startsWith('bearer ')
        ? authHeader.slice(7).trim()
        : null;
      if (!token) {
        throw new AppError('UNAUTHORIZED', 'Metrics endpoint requires operator authentication in production.', 401);
      }
      const claims = await authService.verifyAccessToken(token);
      if (claims.role !== 'KDS_OPERATOR' && claims.role !== 'SUPPORT_ADMIN') {
        throw new AppError('FORBIDDEN', 'Insufficient role for metrics endpoint.', 403);
      }
    }
    if (request.headers.accept?.includes('text/plain')) {
      return reply
        .header('Content-Type', 'text/plain; version=0.0.4')
        .status(200)
        .send(metrics.toPrometheusText());
    }
    return reply.status(200).send(metrics.snapshot());
  });

  // Register Domain Routes
  registerAuthRoutes(app, authService);
  registerCatalogRoutes(app, catalogService);
  registerPricingRoutes(app, pricingService, authService);
  registerOrdersRoutes(app, ordersService, authService);
  registerPaymentRoutes(app, ordersService, authService);
  registerAddressRoutes(app, db, catalogService, authService);
  registerWalletRoutes(app, db, pricingService, authService);
  registerSupportRoutes(app, db, env, authService);
  registerMediaRoutes(app, mediaAdapter, authService);
  registerKdsRoutes(app, db, env, catalogService, ordersService, realtimeHub, authService, opsService);
  registerKdsOpsRoutes(app, authService, staffPinService, bomService, opsService);
  registerAggregatorRoutes(app, aggregatorsService);
  registerRealtimeRoutes(app, realtimeHub, authService, env);

  // Attach WebSocket Upgrade Server
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  app.server.on('upgrade', (request, socket, head) => {
    const reqUrl = new URL(request.url ?? '/', 'http://localhost');
    if (reqUrl.pathname === '/v1/realtime/ws') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        void realtimeHub.handleWsConnection(ws, request);
      });
    } else {
      socket.destroy();
    }
  });

  return {
    app,
    db,
    env,
    authService,
    realtimeHub,
    metrics,
    close: async () => {
      realtimeHub.closeAll();
      wss.close();
      await app.close();
      db.close();
    },
  };
}
