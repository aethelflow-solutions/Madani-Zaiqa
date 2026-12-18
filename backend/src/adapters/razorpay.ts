import type { MoneyPaise, PaymentMethod } from '@kitchenroof/shared-contracts';
import type { AppEnv } from '../config/env.js';
import { generateOpaqueToken, hmacSha256Hex, safeEqualHex } from '../lib/crypto.js';

export interface GatewayOrderResult {
  provider: 'RAZORPAY';
  razorpayOrderId: string;
  razorpayKeyId: string;
  upiIntentUri: string | null;
  amountPaise: MoneyPaise;
  currency: 'INR';
  mode: 'LIVE' | 'SANDBOX';
}

export class RazorpayAdapter {
  constructor(private readonly env: AppEnv) {}

  public get isLiveMode(): boolean {
    return this.env.RAZORPAY_KEY_SECRET.trim().length > 0;
  }

  public async createOrder(params: {
    orderId: string;
    orderNumber: string;
    amountPaise: MoneyPaise;
    paymentMethod: PaymentMethod;
  }): Promise<GatewayOrderResult> {
    if (this.isLiveMode) {
      const authHeader = Buffer.from(
        `${this.env.RAZORPAY_KEY_ID}:${this.env.RAZORPAY_KEY_SECRET}`,
      ).toString('base64');

      const response = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${authHeader}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: params.amountPaise,
          currency: 'INR',
          receipt: params.orderNumber,
          notes: { internalOrderId: params.orderId },
        }),
      });

      if (!response.ok) {
        throw new Error(`Razorpay order creation failed with status ${response.status}`);
      }

      const data = (await response.json()) as { id: string };
      return {
        provider: 'RAZORPAY',
        razorpayOrderId: data.id,
        razorpayKeyId: this.env.RAZORPAY_KEY_ID,
        upiIntentUri:
          params.paymentMethod === 'UPI_INTENT' || params.paymentMethod === 'GPAY'
            ? this.buildUpiIntentUri(params.orderNumber, params.amountPaise, data.id)
            : null,
        amountPaise: params.amountPaise,
        currency: 'INR',
        mode: 'LIVE',
      };
    }

    const sandboxOrderId = `order_sbx_${generateOpaqueToken(8)}`;
    return {
      provider: 'RAZORPAY',
      razorpayOrderId: sandboxOrderId,
      razorpayKeyId: this.env.RAZORPAY_KEY_ID,
      upiIntentUri:
        params.paymentMethod === 'UPI_INTENT' || params.paymentMethod === 'GPAY'
          ? this.buildUpiIntentUri(params.orderNumber, params.amountPaise, sandboxOrderId)
          : null,
      amountPaise: params.amountPaise,
      currency: 'INR',
      mode: 'SANDBOX',
    };
  }

  public verifyClientSignature(params: {
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
  }): boolean {
    const secret = this.isLiveMode
      ? this.env.RAZORPAY_KEY_SECRET
      : this.env.RAZORPAY_WEBHOOK_SECRET;
    const expected = hmacSha256Hex(
      `${params.razorpayOrderId}|${params.razorpayPaymentId}`,
      secret,
    );
    return safeEqualHex(expected, params.razorpaySignature);
  }

  public verifyWebhookSignature(rawBody: Buffer, signatureHeader: string | undefined): boolean {
    if (!signatureHeader) {
      return false;
    }
    const expected = hmacSha256Hex(rawBody, this.env.RAZORPAY_WEBHOOK_SECRET);
    return safeEqualHex(expected, signatureHeader);
  }

  private buildUpiIntentUri(orderNumber: string, amountPaise: MoneyPaise, trRef: string): string {
    const amountRupees = (amountPaise / 100).toFixed(2);
    const params = new URLSearchParams({
      pa: 'kitchenroof@icici',
      pn: 'KitchenRoof Cloud Kitchen',
      tr: trRef,
      tn: `Order ${orderNumber}`,
      am: amountRupees,
      cu: 'INR',
    });
    return `upi://pay?${params.toString()}`;
  }
}
