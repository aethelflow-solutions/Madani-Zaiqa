import { randomUUID } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import type { AppEnv } from '../config/env.js';
import type { DbClient } from '../db/client.js';

export interface NotificationDispatchInput {
  outboxEventId: string;
  userId: string;
  phoneE164: string;
  whatsappOptIn: boolean;
  pushOptIn: boolean;
  title: string;
  body: string;
  orderId?: string | null;
  data?: Record<string, unknown>;
}

export class NotificationAdapter {
  constructor(
    private readonly env: AppEnv,
    private readonly db: DbClient,
    private readonly logger: FastifyBaseLogger,
  ) {}

  public async sendSmsOtp(phoneE164: string, otp: string): Promise<void> {
    if (this.env.SMS_PROVIDER === 'msg91' && this.env.MSG91_AUTH_KEY) {
      try {
        await fetch('https://control.msg91.com/api/v5/otp', {
          method: 'POST',
          headers: {
            authkey: this.env.MSG91_AUTH_KEY,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            template_id: this.env.MSG91_DLT_TEMPLATE_ID,
            mobile: phoneE164.replace('+', ''),
            otp,
          }),
        });
        return;
      } catch (err) {
        this.logger.warn({ err, provider: 'msg91' }, 'SMS OTP live dispatch failed');
      }
    }
    this.logger.info(
      { channel: 'SMS', provider: this.env.SMS_PROVIDER, phoneMasked: `••••${phoneE164.slice(-4)}` },
      'OTP SMS queued via sandbox adapter',
    );
  }

  public async dispatchOrderNotifications(input: NotificationDispatchInput): Promise<void> {
    const now = new Date().toISOString();

    if (input.pushOptIn) {
      const devices = this.db.queryAll<{ expo_push_token: string }>(
        'SELECT expo_push_token FROM push_devices WHERE user_id = ? AND is_active = 1',
        [input.userId],
      );

      let providerMessageId = `sbx_push_${randomUUID()}`;
      let status = 'SANDBOX_LOGGED';

      if (this.env.PUSH_PROVIDER === 'expo' && devices.length > 0) {
        try {
          const messages = devices.map((d) => ({
            to: d.expo_push_token,
            sound: 'default',
            title: input.title,
            body: input.body,
            data: input.data ?? { orderId: input.orderId },
          }));
          const headers: Record<string, string> = { 'Content-Type': 'application/json' };
          if (this.env.EXPO_ACCESS_TOKEN) {
            headers.Authorization = `Bearer ${this.env.EXPO_ACCESS_TOKEN}`;
          }
          const resp = await fetch('https://exp.host/--/api/v2/push/send', {
            method: 'POST',
            headers,
            body: JSON.stringify(messages),
          });
          status = resp.ok ? 'SENT' : `ERROR_${resp.status}`;
          providerMessageId = `expo_${randomUUID()}`;
        } catch {
          status = 'DELIVERY_FAILED';
        }
      }

      this.db.execute(
        `INSERT OR IGNORE INTO notification_dispatch_logs (
          id, outbox_event_id, channel, recipient_user_id, status, provider_message_id, payload_json, created_at
        ) VALUES (?, ?, 'PUSH', ?, ?, ?, ?, ?)`,
        [
          `ndl_${randomUUID()}`,
          input.outboxEventId,
          input.userId,
          status,
          providerMessageId,
          JSON.stringify({ title: input.title, body: input.body, deviceCount: devices.length }),
          now,
        ],
      );
    }

    if (input.whatsappOptIn) {
      let providerMessageId = `sbx_wa_${randomUUID()}`;
      let status = 'SANDBOX_LOGGED';

      if (
        this.env.WHATSAPP_PROVIDER === 'meta' &&
        this.env.WHATSAPP_PHONE_NUMBER_ID &&
        this.env.WHATSAPP_ACCESS_TOKEN
      ) {
        try {
          const resp = await fetch(
            `https://graph.facebook.com/v20.0/${this.env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${this.env.WHATSAPP_ACCESS_TOKEN}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                messaging_product: 'whatsapp',
                to: input.phoneE164.replace('+', ''),
                type: 'text',
                text: { body: `${input.title}: ${input.body}` },
              }),
            },
          );
          status = resp.ok ? 'SENT' : `ERROR_${resp.status}`;
          providerMessageId = `wa_${randomUUID()}`;
        } catch {
          status = 'DELIVERY_FAILED';
        }
      }

      this.db.execute(
        `INSERT OR IGNORE INTO notification_dispatch_logs (
          id, outbox_event_id, channel, recipient_user_id, status, provider_message_id, payload_json, created_at
        ) VALUES (?, ?, 'WHATSAPP', ?, ?, ?, ?, ?)`,
        [
          `ndl_${randomUUID()}`,
          input.outboxEventId,
          input.userId,
          status,
          providerMessageId,
          JSON.stringify({ title: input.title, body: input.body }),
          now,
        ],
      );
    }
  }
}
