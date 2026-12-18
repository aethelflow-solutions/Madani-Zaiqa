import {
  BomReceiveBodySchema,
  BomWastageBodySchema,
  CreatePrintJobBodySchema,
  KdsHotFireBodySchema,
  KdsKitchenPauseBodySchema,
  KdsRackAssignBodySchema,
  KdsRecallBodySchema,
  ManualPosOrderBodySchema,
  type PrepStation,
  StaffPinAuthRequestSchema,
} from '@kitchenroof/shared-contracts';
import type { FastifyInstance } from 'fastify';
import { AppError, validationError } from '../../lib/errors.js';
import { createRequireAuthHook } from '../auth/auth.middleware.js';
import type { AuthService } from '../auth/auth.service.js';
import type { BomService } from './bom.service.js';
import type { OpsService } from './ops.service.js';
import type { StaffPinService } from './staff-pin.service.js';

function assertKdsKitchenAccess(
  authUser: { role?: string; assignedKitchenId: string | null },
  targetKitchenId: string,
): void {
  if (authUser.role === 'KDS_OPERATOR' && !authUser.assignedKitchenId) {
    throw new AppError('FORBIDDEN', 'Operator has no assigned kitchen pod.', 403);
  }
  if (authUser.assignedKitchenId && authUser.assignedKitchenId !== targetKitchenId) {
    throw new AppError(
      'FORBIDDEN',
      `Operator is assigned to ${authUser.assignedKitchenId}, not ${targetKitchenId}.`,
      403,
    );
  }
}

export function registerKdsOpsRoutes(
  app: FastifyInstance,
  authService: AuthService,
  staffPinService: StaffPinService,
  bomService: BomService,
  opsService: OpsService,
): void {
  const requireKdsOperator = createRequireAuthHook(authService, ['KDS_OPERATOR', 'SUPPORT_ADMIN']);

  app.post('/v1/kds/staff/verify-pin', { preHandler: requireKdsOperator }, async (request, reply) => {
    const parsed = StaffPinAuthRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      throw validationError('Invalid staff PIN request.', parsed.error);
    }
    assertKdsKitchenAccess(request.authUser!, parsed.data.kitchenId);
    const session = await staffPinService.verifyPin(parsed.data, {
      ip: request.ip,
      userId: request.authUser!.sub,
    });
    return reply.status(200).send(session);
  });

  app.post('/v1/kds/orders/manual', { preHandler: requireKdsOperator }, async (request, reply) => {
    const parsed = ManualPosOrderBodySchema.safeParse(request.body);
    if (!parsed.success) {
      throw validationError('Invalid manual POS order payload.', parsed.error);
    }
    assertKdsKitchenAccess(request.authUser!, parsed.data.kitchenId);
    const staff = await staffPinService.requireStaffRoles(request, parsed.data.kitchenId, [
      'EXPO',
      'MANAGER',
      'OWNER',
    ]);
    const headerKey =
      typeof request.headers['idempotency-key'] === 'string'
        ? request.headers['idempotency-key'].trim()
        : undefined;
    const idemKey = headerKey || parsed.data.idempotencyKey;
    if (!idemKey || idemKey.length < 8) {
      throw new AppError(
        'BAD_REQUEST',
        'Idempotency-Key header (or idempotencyKey >= 8 chars) is required for manual POS orders.',
        400,
      );
    }

    const result = await opsService.createManualPosOrder(
      parsed.data,
      request.authUser!.sub,
      staff,
      idemKey,
      String(request.id),
    );
    return reply.status(result.idempotentReplay ? 200 : 201).send(result);
  });

  app.post('/v1/kds/orders/:id/recall', { preHandler: requireKdsOperator }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = KdsRecallBodySchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      throw validationError('Invalid ticket recall payload.', parsed.error);
    }
    assertKdsKitchenAccess(request.authUser!, request.authUser!.assignedKitchenId ?? '');
    const orderKitchenId = opsService.getOrderKitchenId(id);
    if (orderKitchenId) {
      assertKdsKitchenAccess(request.authUser!, orderKitchenId);
    }
    const staff = orderKitchenId
      ? await staffPinService.tryExtractStaffToken(request, orderKitchenId)
      : null;
    const result = await opsService.recallOrder(
      id,
      parsed.data,
      request.authUser!.assignedKitchenId,
      staff,
      request.authUser!.sub,
      String(request.id),
    );
    return reply.status(200).send(result);
  });

  app.get('/v1/kds/rack', { preHandler: requireKdsOperator }, async (request, reply) => {
    const query = (request.query ?? {}) as { kitchenId?: string };
    const kitchenId = query.kitchenId || request.authUser!.assignedKitchenId || 'kitchen_blr_01';
    assertKdsKitchenAccess(request.authUser!, kitchenId);
    return reply.status(200).send({ slots: opsService.listRackSlots(kitchenId) });
  });

  app.post('/v1/kds/orders/:id/rack', { preHandler: requireKdsOperator }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = KdsRackAssignBodySchema.safeParse(request.body);
    if (!parsed.success) {
      throw validationError('Invalid rack slot assignment payload.', parsed.error);
    }
    assertKdsKitchenAccess(request.authUser!, parsed.data.kitchenId);
    const staff = await staffPinService.requireStaffRoles(request, parsed.data.kitchenId, [
      'EXPO',
      'MANAGER',
      'OWNER',
    ]);
    const res = await opsService.assignRackSlot(id, parsed.data, staff, String(request.id));
    return reply.status(200).send(res);
  });

  app.post('/v1/kds/orders/:id/hot-fire', { preHandler: requireKdsOperator }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = KdsHotFireBodySchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      throw validationError('Invalid geofence hot-fire payload.', parsed.error);
    }
    const orderKitchenId = opsService.getOrderKitchenId(id);
    if (orderKitchenId) {
      assertKdsKitchenAccess(request.authUser!, orderKitchenId);
    }
    let staff = null;
    if (parsed.data.triggerSource === 'MANUAL_EXPO' && orderKitchenId) {
      staff = await staffPinService.requireStaffRoles(request, orderKitchenId, [
        'EXPO',
        'MANAGER',
        'OWNER',
      ]);
    }
    const res = await opsService.triggerHotFire(
      id,
      parsed.data,
      request.authUser!.assignedKitchenId,
      String(request.id),
      staff,
    );
    return reply.status(200).send(res);
  });

  app.get('/v1/kds/bom', { preHandler: requireKdsOperator }, async (request, reply) => {
    const query = (request.query ?? {}) as { kitchenId?: string; lowStockOnly?: string };
    const kitchenId = query.kitchenId || request.authUser!.assignedKitchenId || 'kitchen_blr_01';
    assertKdsKitchenAccess(request.authUser!, kitchenId);
    const staff = await staffPinService.tryExtractStaffToken(request, kitchenId);
    const canViewCosts = staff?.role === 'MANAGER' || staff?.role === 'OWNER';
    const data = bomService.listBom(kitchenId, query.lowStockOnly === 'true');
    if (canViewCosts) {
      return reply.status(200).send(data);
    }
    return reply.status(200).send({
      ingredients: data.ingredients.map((i) => ({ ...i, unitCostPaisePerUnit: 0 })),
      recipes: data.recipes,
      recentMovements: data.recentMovements.map((m) => ({
        ...m,
        unitCostPaisePerUnit: 0,
        totalCostPaise: 0,
        supplierInvoiceRef: null,
      })),
    });
  });

  app.post('/v1/kds/bom/receive', { preHandler: requireKdsOperator }, async (request, reply) => {
    const parsed = BomReceiveBodySchema.safeParse(request.body);
    if (!parsed.success) {
      throw validationError('Invalid BOM stock receive payload.', parsed.error);
    }
    assertKdsKitchenAccess(request.authUser!, parsed.data.kitchenId);
    const staff = await staffPinService.requireStaffRoles(request, parsed.data.kitchenId, [
      'MANAGER',
      'OWNER',
    ]);
    const res = await bomService.receiveStock(parsed.data, staff, String(request.id));
    return reply.status(200).send(res);
  });

  app.post('/v1/kds/bom/wastage', { preHandler: requireKdsOperator }, async (request, reply) => {
    const parsed = BomWastageBodySchema.safeParse(request.body);
    if (!parsed.success) {
      throw validationError('Invalid BOM wastage payload.', parsed.error);
    }
    assertKdsKitchenAccess(request.authUser!, parsed.data.kitchenId);
    const staff = await staffPinService.requireStaffRoles(request, parsed.data.kitchenId, [
      'MANAGER',
      'OWNER',
    ]);
    const res = await bomService.recordWastage(parsed.data, staff, String(request.id));
    return reply.status(200).send(res);
  });

  app.get('/v1/kds/pause', { preHandler: requireKdsOperator }, async (request, reply) => {
    const query = (request.query ?? {}) as { kitchenId?: string };
    const kitchenId = query.kitchenId || request.authUser!.assignedKitchenId || 'kitchen_blr_01';
    assertKdsKitchenAccess(request.authUser!, kitchenId);
    return reply.status(200).send(opsService.getPauseState(kitchenId));
  });

  app.post('/v1/kds/pause', { preHandler: requireKdsOperator }, async (request, reply) => {
    const parsed = KdsKitchenPauseBodySchema.safeParse(request.body);
    if (!parsed.success) {
      throw validationError('Invalid kitchen pause payload.', parsed.error);
    }
    assertKdsKitchenAccess(request.authUser!, parsed.data.kitchenId);
    const staff = await staffPinService.requireStaffRoles(request, parsed.data.kitchenId, [
      'MANAGER',
      'OWNER',
    ]);
    const state = await opsService.setKitchenPause(parsed.data, staff, String(request.id));
    return reply.status(200).send(state);
  });

  app.get('/v1/kds/printers', { preHandler: requireKdsOperator }, async (request, reply) => {
    const query = (request.query ?? {}) as { kitchenId?: string };
    const kitchenId = query.kitchenId || request.authUser!.assignedKitchenId || 'kitchen_blr_01';
    assertKdsKitchenAccess(request.authUser!, kitchenId);
    return reply.status(200).send(opsService.listPrintersAndJobs(kitchenId));
  });

  app.post('/v1/kds/printers/jobs', { preHandler: requireKdsOperator }, async (request, reply) => {
    const parsed = CreatePrintJobBodySchema.safeParse(request.body);
    if (!parsed.success) {
      throw validationError('Invalid thermal print job payload.', parsed.error);
    }
    assertKdsKitchenAccess(request.authUser!, parsed.data.kitchenId);
    const staff =
      parsed.data.printAttemptGeneration > 1 || parsed.data.jobType === 'TEST_PAGE'
        ? await staffPinService.requireStaffRoles(request, parsed.data.kitchenId, [
            'EXPO',
            'MANAGER',
            'OWNER',
          ])
        : await staffPinService.tryExtractStaffToken(request, parsed.data.kitchenId);
    const res = await opsService.createOrUpdatePrintJob(parsed.data, staff, String(request.id));
    return reply.status(res.idempotentReplay ? 200 : 201).send(res);
  });

  app.get('/v1/kds/analytics', { preHandler: requireKdsOperator }, async (request, reply) => {
    const query = (request.query ?? {}) as {
      kitchenId?: string;
      window?: 'TODAY' | '7D' | '30D';
    };
    const kitchenId = query.kitchenId || request.authUser!.assignedKitchenId || 'kitchen_blr_01';
    assertKdsKitchenAccess(request.authUser!, kitchenId);
    const staff = await staffPinService.requireStaffRoles(request, kitchenId, [
      'MANAGER',
      'OWNER',
    ]);
    const summary = opsService.getAnalyticsSummary({
      kitchenId,
      windowLabel: query.window === '7D' || query.window === '30D' ? query.window : 'TODAY',
      staff,
    });
    return reply.status(200).send(summary);
  });

  app.get('/v1/kds/audit-logs', { preHandler: requireKdsOperator }, async (request, reply) => {
    const query = (request.query ?? {}) as {
      kitchenId?: string;
      actionType?: string;
      staffId?: string;
      cursor?: string;
      limit?: string;
    };
    const kitchenId = query.kitchenId || request.authUser!.assignedKitchenId || 'kitchen_blr_01';
    assertKdsKitchenAccess(request.authUser!, kitchenId);
    await staffPinService.requireStaffRoles(request, kitchenId, ['MANAGER', 'OWNER']);
    return reply.status(200).send(
      staffPinService.listAuditLogs({
        kitchenId,
        actionType: query.actionType,
        staffId: query.staffId,
        cursor: query.cursor,
        limit: query.limit ? Number.parseInt(query.limit, 10) : undefined,
      }),
    );
  });

  app.post('/v1/kds/kiosk/audit', { preHandler: requireKdsOperator }, async (request, reply) => {
    const body = (request.body ?? {}) as { kitchenId?: string; active?: boolean; reason?: string };
    const kitchenId = body.kitchenId || request.authUser!.assignedKitchenId || 'kitchen_blr_01';
    assertKdsKitchenAccess(request.authUser!, kitchenId);
    const staff = await staffPinService.requireStaffRoles(request, kitchenId, ['MANAGER', 'OWNER']);
    const auditLogId = opsService.recordKioskAudit(staff, {
      kitchenId,
      active: Boolean(body.active),
      reason: body.reason,
    });
    return reply.status(200).send({ auditLogId });
  });

  app.get('/v1/kds/sync/delta', { preHandler: requireKdsOperator }, async (request, reply) => {
    const query = (request.query ?? {}) as {
      kitchenId?: string;
      sinceSequence?: string;
      prepStation?: PrepStation;
    };
    const kitchenId = query.kitchenId || request.authUser!.assignedKitchenId || 'kitchen_blr_01';
    assertKdsKitchenAccess(request.authUser!, kitchenId);
    const staff = await staffPinService.tryExtractStaffToken(request, kitchenId);
    const sinceSequence = Math.max(0, Number.parseInt(query.sinceSequence ?? '0', 10) || 0);
    return reply.status(200).send(
      opsService.getSyncDelta({
        kitchenId,
        sinceSequence,
        prepStation: query.prepStation,
        staff,
      }),
    );
  });
}
