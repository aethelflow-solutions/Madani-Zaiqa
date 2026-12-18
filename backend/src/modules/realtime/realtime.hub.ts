import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import {
  type OrderStatusEvent,
  type PrepStation,
  type RealtimeEventEnvelope,
  WsClientAuthFrameSchema,
  WsClientSubscribeFrameSchema,
} from '@kitchenroof/shared-contracts';
import type { FastifyBaseLogger } from 'fastify';
import type { ServerResponse } from 'node:http';
import type { WebSocket } from 'ws';
import type { NotificationAdapter } from '../../adapters/notifications.js';
import type { DbClient } from '../../db/client.js';
import { type AccessTokenClaims, AuthService } from '../auth/auth.service.js';

interface OutboxRow {
  id: string;
  sequence_no: number;
  event_type: RealtimeEventEnvelope['eventType'];
  kitchen_id: string;
  order_id: string | null;
  user_id: string | null;
  prep_station: PrepStation | null;
  correlation_id: string;
  payload_json: string;
  created_at: string;
}

interface SubscriptionScope {
  kitchenId: string | null;
  userId: string | null;
  orderId: string | null;
  kdsStation: PrepStation | null;
}

interface WsClientSession {
  id: string;
  socket: WebSocket;
  auth: AccessTokenClaims | null;
  sub: SubscriptionScope;
}

interface SseClientSession {
  id: string;
  res: ServerResponse;
  auth: AccessTokenClaims | null;
  sub: SubscriptionScope;
  heartbeatTimer: ReturnType<typeof setInterval>;
}

export interface AppendOutboxInput {
  eventType: RealtimeEventEnvelope['eventType'];
  aggregateType: string;
  aggregateId: string;
  kitchenId: string;
  orderId?: string | null;
  userId?: string | null;
  prepStation?: PrepStation | null;
  correlationId: string;
  payload: RealtimeEventEnvelope['payload'];
}

/** Inserts an event into `outbox_events` inside the active ACID transaction. */
export function appendOutboxEvent(tx: DbClient, input: AppendOutboxInput): RealtimeEventEnvelope {
  const row = tx.queryOne<{ nextSeq: number }>(
    'SELECT COALESCE(MAX(sequence_no), 0) + 1 AS nextSeq FROM outbox_events',
  );
  const sequence = row?.nextSeq ?? 1;
  const eventId = `evt_${randomUUID()}`;
  const occurredAt = new Date().toISOString();

  const envelope: RealtimeEventEnvelope = {
    eventId,
    occurredAt,
    kitchenId: input.kitchenId,
    sequence,
    correlationId: input.correlationId,
    eventType: input.eventType,
    payload: input.payload,
  } as RealtimeEventEnvelope;

  tx.execute(
    `INSERT INTO outbox_events (
      id, sequence_no, event_type, aggregate_type, aggregate_id,
      kitchen_id, order_id, user_id, prep_station, correlation_id,
      payload_json, status, attempts, published_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', 0, NULL, ?)`,
    [
      eventId,
      sequence,
      input.eventType,
      input.aggregateType,
      input.aggregateId,
      input.kitchenId,
      input.orderId ?? null,
      input.userId ?? null,
      input.prepStation ?? null,
      input.correlationId,
      JSON.stringify(envelope),
      occurredAt,
    ],
  );

  return envelope;
}

export class RealtimeHub {
  private readonly wsClients = new Map<string, WsClientSession>();
  private readonly sseClients = new Map<string, SseClientSession>();

  constructor(
    private readonly db: DbClient,
    private readonly authService: AuthService,
    private readonly notifications: NotificationAdapter,
    private readonly logger: FastifyBaseLogger,
  ) {}

  public get activeConnectionCount(): number {
    return this.wsClients.size + this.sseClients.size;
  }

  public get outboxPendingCount(): number {
    const row = this.db.queryOne<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM outbox_events WHERE status = 'PENDING'`,
    );
    return row?.cnt ?? 0;
  }

  public async handleWsConnection(socket: WebSocket, req: IncomingMessage): Promise<void> {
    const clientId = `ws_${randomUUID()}`;
    let initialAuth: AccessTokenClaims | null = null;

    const authHeader = req.headers.authorization;
    if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
      try {
        initialAuth = await this.authService.verifyAccessToken(authHeader.slice(7).trim());
      } catch {
        socket.send(
          JSON.stringify({
            type: 'ERROR',
            code: 'UNAUTHORIZED',
            message: 'Invalid bearer token on WebSocket upgrade.',
          }),
        );
        socket.close(4001, 'Unauthorized');
        return;
      }
    }

    const session: WsClientSession = {
      id: clientId,
      socket,
      auth: initialAuth,
      sub: { kitchenId: null, userId: null, orderId: null, kdsStation: null },
    };
    this.wsClients.set(clientId, session);

    socket.on('message', async (raw) => {
      try {
        const parsed = JSON.parse(raw.toString('utf8')) as { type?: string };

        if (parsed?.type === 'PING') {
          socket.send(JSON.stringify({ type: 'PONG', timestamp: new Date().toISOString() }));
          return;
        }

        const authFrame = WsClientAuthFrameSchema.safeParse(parsed);
        if (authFrame.success) {
          try {
            session.auth = await this.authService.verifyAccessToken(authFrame.data.token);
            socket.send(
              JSON.stringify({
                type: 'AUTH_OK',
                userId: session.auth.sub,
                role: session.auth.role,
              }),
            );
          } catch {
            socket.send(
              JSON.stringify({
                type: 'ERROR',
                code: 'UNAUTHORIZED',
                message: 'Invalid or expired access token.',
              }),
            );
          }
          return;
        }

        const subFrame = WsClientSubscribeFrameSchema.safeParse(parsed);
        if (subFrame.success) {
          const authCheck = this.authorizeSubscription(session.auth, {
            kitchenId: subFrame.data.kitchenId,
            userId: subFrame.data.userId ?? null,
            orderId: subFrame.data.orderId ?? null,
            kdsStation: subFrame.data.kdsStation ?? null,
          });
          if (!authCheck.allowed) {
            socket.send(
              JSON.stringify({
                type: 'ERROR',
                code: 'FORBIDDEN_CHANNEL',
                message: authCheck.reason,
              }),
            );
            return;
          }

          session.sub = {
            kitchenId: subFrame.data.kitchenId,
            userId: subFrame.data.userId ?? null,
            orderId: subFrame.data.orderId ?? null,
            kdsStation: subFrame.data.kdsStation ?? null,
          };

          socket.send(
            JSON.stringify({
              type: 'SUBSCRIBED',
              scope: session.sub,
            }),
          );

          if (typeof subFrame.data.lastSequence === 'number') {
            this.replayMissedToWs(session, subFrame.data.lastSequence);
          }
          return;
        }
      } catch {
        socket.send(
          JSON.stringify({
            type: 'ERROR',
            code: 'BAD_REQUEST',
            message: 'Malformed WebSocket JSON frame.',
          }),
        );
      }
    });

    socket.on('close', () => {
      this.wsClients.delete(clientId);
    });

    socket.on('error', () => {
      this.wsClients.delete(clientId);
    });
  }

  public registerSseClient(
    res: ServerResponse,
    auth: AccessTokenClaims | null,
    scope: SubscriptionScope,
    lastEventId?: number,
  ): { allowed: boolean; reason?: string } {
    const authCheck = this.authorizeSubscription(auth, scope);
    if (!authCheck.allowed) {
      return authCheck;
    }

    const clientId = `sse_${randomUUID()}`;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });
    res.write(`: connected ${clientId}\n\n`);

    const heartbeatTimer = setInterval(() => {
      if (!res.writableEnded) {
        res.write(':ping\n\n');
      }
    }, 20_000);

    const session: SseClientSession = {
      id: clientId,
      res,
      auth,
      sub: scope,
      heartbeatTimer,
    };
    this.sseClients.set(clientId, session);

    if (typeof lastEventId === 'number' && Number.isFinite(lastEventId)) {
      const missed = this.queryReplayEvents(lastEventId);
      for (const row of missed) {
        if (this.matchesSubscription(session.sub, session.auth, row)) {
          res.write(`id: ${row.sequence_no}\nevent: ${row.event_type}\ndata: ${this.serializePayloadForSession(row, session.auth)}\n\n`);
        }
      }
    }

    res.on('close', () => {
      clearInterval(heartbeatTimer);
      this.sseClients.delete(clientId);
    });

    return { allowed: true };
  }

  /** Flushes all pending outbox events to WS/SSE subscribers and notification adapters. */
  public async flushOutbox(): Promise<void> {
    const pending = this.db.queryAll<OutboxRow>(
      `SELECT id, sequence_no, event_type, kitchen_id, order_id, user_id, prep_station,
              correlation_id, payload_json, created_at
       FROM outbox_events
       WHERE status = 'PENDING'
       ORDER BY sequence_no ASC
       LIMIT 100`,
    );

    for (const row of pending) {
      for (const client of this.wsClients.values()) {
        if (
          client.socket.readyState === 1 &&
          this.matchesSubscription(client.sub, client.auth, row)
        ) {
          client.socket.send(this.serializePayloadForSession(row, client.auth));
        }
      }

      for (const sse of this.sseClients.values()) {
        if (!sse.res.writableEnded && this.matchesSubscription(sse.sub, sse.auth, row)) {
          sse.res.write(
            `id: ${row.sequence_no}\nevent: ${row.event_type}\ndata: ${this.serializePayloadForSession(row, sse.auth)}\n\n`,
          );
        }
      }

      if (row.event_type === 'ORDER_STATUS_UPDATED' && row.user_id) {
        await this.dispatchOrderStatusNotification(row);
      }

      this.db.execute(
        `UPDATE outbox_events SET status = 'PUBLISHED', published_at = ?, attempts = attempts + 1 WHERE id = ?`,
        [new Date().toISOString(), row.id],
      );
    }
  }

  public closeAll(): void {
    for (const client of this.wsClients.values()) {
      try {
        client.socket.close();
      } catch {
        // Ignore close errors during shutdown
      }
    }
    this.wsClients.clear();

    for (const sse of this.sseClients.values()) {
      clearInterval(sse.heartbeatTimer);
      if (!sse.res.writableEnded) {
        sse.res.end();
      }
    }
    this.sseClients.clear();
  }

  private authorizeSubscription(
    auth: AccessTokenClaims | null,
    scope: SubscriptionScope,
  ): { allowed: true } | { allowed: false; reason: string } {
    if (scope.kdsStation) {
      if (!auth || (auth.role !== 'KDS_OPERATOR' && auth.role !== 'SUPPORT_ADMIN')) {
        return { allowed: false, reason: 'KDS station stream requires KDS_OPERATOR role.' };
      }
      if (auth.role === 'KDS_OPERATOR') {
        if (!auth.assignedKitchenId || (scope.kitchenId && auth.assignedKitchenId !== scope.kitchenId)) {
          return { allowed: false, reason: 'Operator not assigned to requested kitchen pod.' };
        }
      }
    }
    if (auth?.role === 'KDS_OPERATOR' && scope.kitchenId) {
      if (!auth.assignedKitchenId || auth.assignedKitchenId !== scope.kitchenId) {
        return { allowed: false, reason: 'Operator not authorized for requested kitchen pod.' };
      }
    }
    if (scope.userId) {
      if (!auth || (auth.sub !== scope.userId && auth.role !== 'SUPPORT_ADMIN')) {
        return { allowed: false, reason: 'Not authorized to subscribe to this user channel.' };
      }
    }
    if (scope.orderId) {
      if (!auth) {
        return { allowed: false, reason: 'Order tracking stream requires authentication.' };
      }
      if (auth.role === 'KDS_OPERATOR') {
        const order = this.db.queryOne<{ kitchen_id: string }>(
          'SELECT kitchen_id FROM orders WHERE id = ?',
          [scope.orderId],
        );
        if (!order || !auth.assignedKitchenId || auth.assignedKitchenId !== order.kitchen_id) {
          return { allowed: false, reason: 'Operator not authorized for this kitchen order.' };
        }
      } else if (auth.role !== 'SUPPORT_ADMIN') {
        const order = this.db.queryOne<{ user_id: string }>(
          'SELECT user_id FROM orders WHERE id = ?',
          [scope.orderId],
        );
        if (!order || order.user_id !== auth.sub) {
          return { allowed: false, reason: 'Not authorized to subscribe to this order channel.' };
        }
      }
    }
    return { allowed: true };
  }

  private matchesSubscription(
    sub: SubscriptionScope,
    auth: AccessTokenClaims | null,
    row: OutboxRow,
  ): boolean {
    if (sub.kitchenId && row.kitchen_id !== sub.kitchenId) {
      return false;
    }

    if (
      row.event_type === 'INVENTORY_86_UPDATED' ||
      row.event_type === 'KITCHEN_ETA_UPDATED' ||
      row.event_type === 'KITCHEN_PAUSE_UPDATED'
    ) {
      return sub.kitchenId === row.kitchen_id;
    }

    if (
      row.event_type === 'KDS_NEW_TICKET' ||
      row.event_type === 'KDS_SCHEDULED_FIRED' ||
      row.event_type === 'KDS_TICKET_UPDATED' ||
      row.event_type === 'KDS_TICKET_RECALLED' ||
      row.event_type === 'BOM_STOCK_UPDATED' ||
      row.event_type === 'PRINT_JOB_STATUS'
    ) {
      if (!auth || (auth.role !== 'KDS_OPERATOR' && auth.role !== 'SUPPORT_ADMIN')) {
        return false;
      }
      if (
        auth.role === 'KDS_OPERATOR' &&
        (!auth.assignedKitchenId || auth.assignedKitchenId !== row.kitchen_id)
      ) {
        return false;
      }
      const enforcedStation =
        auth.role === 'KDS_OPERATOR' && auth.assignedPrepStation
          ? auth.assignedPrepStation
          : sub.kdsStation;
      if (enforcedStation && row.prep_station && enforcedStation !== row.prep_station) {
        return false;
      }
      return true;
    }

    if (row.event_type === 'ORDER_STATUS_UPDATED' || row.event_type === 'RIDER_LOCATION_UPDATED') {
      if (auth?.role === 'KDS_OPERATOR') {
        return Boolean(auth.assignedKitchenId && auth.assignedKitchenId === row.kitchen_id);
      }
      if (sub.orderId && row.order_id === sub.orderId) {
        return true;
      }
      if (sub.userId && row.user_id === sub.userId) {
        return true;
      }
      return false;
    }

    return false;
  }

  private serializePayloadForSession(row: OutboxRow, auth: AccessTokenClaims | null): string {
    if (
      row.event_type === 'KITCHEN_PAUSE_UPDATED' &&
      (!auth || (auth.role !== 'KDS_OPERATOR' && auth.role !== 'SUPPORT_ADMIN'))
    ) {
      try {
        const parsed = JSON.parse(row.payload_json) as {
          payload?: { pausedByStaffId?: string | null };
          [key: string]: unknown;
        };
        if (parsed.payload && 'pausedByStaffId' in parsed.payload) {
          parsed.payload.pausedByStaffId = null;
          return JSON.stringify(parsed);
        }
      } catch {
        // Fallback to raw payload if unparseable
      }
    }
    return row.payload_json;
  }

  private queryReplayEvents(lastSequence: number): OutboxRow[] {
    const fiveMinAgo = new Date(Date.now() - 5 * 60 * 1000).toISOString();
    return this.db.queryAll<OutboxRow>(
      `SELECT id, sequence_no, event_type, kitchen_id, order_id, user_id, prep_station,
              correlation_id, payload_json, created_at
       FROM outbox_events
       WHERE sequence_no > ? AND created_at >= ?
       ORDER BY sequence_no ASC
       LIMIT 100`,
      [lastSequence, fiveMinAgo],
    );
  }

  private replayMissedToWs(session: WsClientSession, lastSequence: number): void {
    const missed = this.queryReplayEvents(lastSequence);
    for (const row of missed) {
      if (session.socket.readyState === 1 && this.matchesSubscription(session.sub, session.auth, row)) {
        session.socket.send(this.serializePayloadForSession(row, session.auth));
      }
    }
  }

  private async dispatchOrderStatusNotification(row: OutboxRow): Promise<void> {
    try {
      const envelope = JSON.parse(row.payload_json) as { payload: OrderStatusEvent };
      const status = envelope.payload.newStatus;
      if (
        status !== 'ORDER_ACCEPTED' &&
        status !== 'PACKED_AND_SEALED' &&
        status !== 'ARRIVING' &&
        status !== 'DELIVERED'
      ) {
        return;
      }

      const user = this.db.queryOne<{
        id: string;
        phone_e164: string;
        whatsapp_opt_in: number;
        push_opt_in: number;
      }>('SELECT id, phone_e164, whatsapp_opt_in, push_opt_in FROM users WHERE id = ?', [
        row.user_id!,
      ]);
      if (!user) {
        return;
      }

      let otpHint = '';
      if (status === 'ARRIVING' && row.order_id) {
        const ord = this.db.queryOne<{ delivery_otp: string }>(
          'SELECT delivery_otp FROM orders WHERE id = ?',
          [row.order_id],
        );
        if (ord) {
          otpHint = ` Share OTP ${ord.delivery_otp} after checking seal.`;
        }
      }

      await this.notifications.dispatchOrderNotifications({
        outboxEventId: row.id,
        userId: user.id,
        phoneE164: user.phone_e164,
        whatsappOptIn: user.whatsapp_opt_in === 1,
        pushOptIn: user.push_opt_in === 1,
        title: `Order #${envelope.payload.orderNumber}: ${envelope.payload.milestone.label}`,
        body: `${envelope.payload.milestone.note ?? 'Kitchen milestone updated.'}${otpHint}`,
        orderId: row.order_id,
      });
    } catch (err) {
      this.logger.warn({ err, outboxId: row.id }, 'Failed to dispatch order milestone notification');
    }
  }
}
