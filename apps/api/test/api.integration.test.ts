import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { RealtimeEventEnvelopeSchema } from '@kitchenroof/shared-contracts';
import WebSocket from 'ws';
import { createApp, type KitchenAppContext } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { hmacSha256Hex } from '../src/lib/crypto.js';

async function createTestAppContext(): Promise<{
  ctx: KitchenAppContext;
  cleanup: () => Promise<void>;
}> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kr-api-test-'));
  const env = loadEnv({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    PORT: '0',
    DB_DRIVER: 'sqlite',
    SQLITE_DB_PATH: path.join(tmpDir, 'test.db'),
    MEDIA_LOCAL_DIR: path.join(tmpDir, 'uploads'),
    ENABLE_DEV_SIMULATOR: 'true',
    EXPOSE_DEV_OTP_PREVIEW: 'true',
  });
  const ctx = await createApp({ env, seed: true });
  return {
    ctx,
    cleanup: async () => {
      await ctx.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    },
  };
}

async function loginViaOtp(
  ctx: KitchenAppContext,
  phone: string,
): Promise<{ accessToken: string; refreshToken: string; userId: string }> {
  const reqRes = await ctx.app.inject({
    method: 'POST',
    url: '/v1/auth/otp/request',
    payload: { phone },
  });
  assert.equal(reqRes.statusCode, 200);
  const reqJson = reqRes.json<{ challengeId: string; devOtpPreview: string }>();
  assert.ok(reqJson.devOtpPreview);

  const verRes = await ctx.app.inject({
    method: 'POST',
    url: '/v1/auth/otp/verify',
    payload: {
      challengeId: reqJson.challengeId,
      phone,
      otp: reqJson.devOtpPreview,
      deviceInfo: 'integration-test',
    },
  });
  assert.equal(verRes.statusCode, 200);
  const verJson = verRes.json<{
    user: { id: string };
    tokens: { accessToken: string; refreshToken: string };
  }>();
  return {
    accessToken: verJson.tokens.accessToken,
    refreshToken: verJson.tokens.refreshToken,
    userId: verJson.user.id,
  };
}

test('Production env guard rejects dev secrets and simulator flags', () => {
  assert.throws(() =>
    loadEnv({
      NODE_ENV: 'production',
      JWT_ACCESS_SECRET: 'dev-only-access-secret-replace-in-production-32bytes',
      JWT_REFRESH_SECRET: 'a'.repeat(40),
      OTP_PEPPER_SECRET: 'b'.repeat(40),
      RAZORPAY_WEBHOOK_SECRET: 'c'.repeat(40),
      ENABLE_DEV_SIMULATOR: 'false',
      EXPOSE_DEV_OTP_PREVIEW: 'false',
    }),
  );

  assert.throws(() =>
    loadEnv({
      NODE_ENV: 'production',
      JWT_ACCESS_SECRET: 'x'.repeat(40),
      JWT_REFRESH_SECRET: 'y'.repeat(40),
      OTP_PEPPER_SECRET: 'z'.repeat(40),
      RAZORPAY_WEBHOOK_SECRET: 'w'.repeat(40),
      ENABLE_DEV_SIMULATOR: 'true',
      EXPOSE_DEV_OTP_PREVIEW: 'false',
    }),
  );
});

test('Health probes, correlation ID, and metrics work cleanly', async () => {
  const { ctx, cleanup } = await createTestAppContext();
  try {
    const live = await ctx.app.inject({
      method: 'GET',
      url: '/health/live',
      headers: { 'x-correlation-id': 'cor_test_123' },
    });
    assert.equal(live.statusCode, 200);
    assert.equal(live.headers['x-correlation-id'], 'cor_test_123');

    const ready = await ctx.app.inject({ method: 'GET', url: '/health/ready' });
    assert.equal(ready.statusCode, 200);
    assert.equal(ready.json().db, true);

    const metrics = await ctx.app.inject({ method: 'GET', url: '/metrics' });
    assert.equal(metrics.statusCode, 200);
    assert.ok(metrics.json().http_requests_total >= 2);
  } finally {
    await cleanup();
  }
});

test('Auth OTP cooldown, 5-attempt lockout, refresh rotation, and token reuse detection', async () => {
  const { ctx, cleanup } = await createTestAppContext();
  try {
    // 1. Invalid phone rejected
    const badPhone = await ctx.app.inject({
      method: 'POST',
      url: '/v1/auth/otp/request',
      payload: { phone: '1234567890' },
    });
    assert.equal(badPhone.statusCode, 422);

    // 2. Request OTP + immediate resend triggers 429 cooldown
    const first = await ctx.app.inject({
      method: 'POST',
      url: '/v1/auth/otp/request',
      payload: { phone: '9876500011' },
    });
    assert.equal(first.statusCode, 200);
    const { challengeId } = first.json<{ challengeId: string }>();

    const second = await ctx.app.inject({
      method: 'POST',
      url: '/v1/auth/otp/request',
      payload: { phone: '9876500011' },
    });
    assert.equal(second.statusCode, 429);

    // 3. 5 consecutive wrong OTPs trigger 423 LOCKED
    for (let i = 0; i < 4; i += 1) {
      const failRes = await ctx.app.inject({
        method: 'POST',
        url: '/v1/auth/otp/verify',
        payload: { challengeId, phone: '9876500011', otp: '000000' },
      });
      assert.equal(failRes.statusCode, 401);
    }
    const fifthFail = await ctx.app.inject({
      method: 'POST',
      url: '/v1/auth/otp/verify',
      payload: { challengeId, phone: '9876500011', otp: '000000' },
    });
    assert.equal(fifthFail.statusCode, 423);
    assert.equal(fifthFail.json().error.code, 'OTP_LOCKED');

    // 4. Refresh rotation and reuse revocation
    const session = await loginViaOtp(ctx, '+919876543210');
    const rotated = await ctx.app.inject({
      method: 'POST',
      url: '/v1/auth/refresh',
      payload: { refreshToken: session.refreshToken },
    });
    assert.equal(rotated.statusCode, 200);
    const newRefresh = rotated.json<{ tokens: { refreshToken: string } }>().tokens.refreshToken;
    assert.notEqual(newRefresh, session.refreshToken);

    // Replaying old refresh token triggers TOKEN_REUSE_DETECTED and revokes family
    const reuse = await ctx.app.inject({
      method: 'POST',
      url: '/v1/auth/refresh',
      payload: { refreshToken: session.refreshToken },
    });
    assert.equal(reuse.statusCode, 401);
    assert.equal(reuse.json().error.code, 'TOKEN_REUSE_DETECTED');

    const postRevoke = await ctx.app.inject({
      method: 'POST',
      url: '/v1/auth/refresh',
      payload: { refreshToken: newRefresh },
    });
    assert.equal(postRevoke.statusCode, 401);
  } finally {
    await cleanup();
  }
});

test('Catalog filters, unified search, multi-brand quote, best coupon, and two-bucket wallet caps', async () => {
  const { ctx, cleanup } = await createTestAppContext();
  try {
    const home = await ctx.app.inject({ method: 'GET', url: '/v1/catalog/home' });
    assert.equal(home.statusCode, 200);
    assert.equal(home.json().brands.length, 4);

    const vegNoNuts = await ctx.app.inject({
      method: 'GET',
      url: '/v1/brands/nizam-dum-house/menu?vegOnly=true&excludeAllergens=NUTS',
    });
    assert.equal(vegNoNuts.statusCode, 200);
    const vegItems = vegNoNuts.json().categories.flatMap((c: { items: unknown[] }) => c.items);
    assert.ok(vegItems.length >= 1);
    for (const item of vegItems as Array<{ fssaiMark: string; allergens: string[] }>) {
      assert.equal(item.fssaiMark, 'VEG');
      assert.equal(item.allergens.includes('NUTS'), false);
    }

    const search = await ctx.app.inject({
      method: 'GET',
      url: '/v1/menu/search?q=teriyaki&highProteinOnly=true',
    });
    assert.equal(search.statusCode, 200);
    assert.equal(search.json().items[0].id, 'item_wok_teriyaki_bowl');

    const customer = await loginViaOtp(ctx, '+919876543210');

    // Quote across 2 brands >= ₹599 -> FEAST20 (20% max ₹180) beats WELCOME100 (₹100) and COMBO75 (₹75)
    // Also applyWallet=true should consume ₹120 REFUND_CREDIT first + cap LOYALTY_COIN at 25% of taxable food
    const quoteRes = await ctx.app.inject({
      method: 'POST',
      url: '/v1/cart/quote',
      headers: { Authorization: `Bearer ${customer.accessToken}` },
      payload: {
        kitchenId: 'kitchen_blr_01',
        addressId: 'addr_home_01',
        autoApplyBestCoupon: true,
        applyWallet: true,
        items: [
          {
            menuItemId: 'item_biryani_chicken', // ₹349
            quantity: 1,
            selectedModifierOptionIds: ['mo_biryani_chk_single'],
          },
          {
            menuItemId: 'item_burger_truffle', // ₹329
            quantity: 1,
            selectedModifierOptionIds: ['mo_burger_brioche'],
          },
        ],
      },
    });
    assert.equal(quoteRes.statusCode, 200);
    const quote = quoteRes.json();
    assert.equal(quote.brandGroups.length, 2);
    assert.equal(quote.singleDeliveryFeePaise, 0); // ₹678 >= ₹399
    assert.equal(quote.bestCouponApplied.code, 'FEAST20');
    assert.equal(quote.gstBreakdown.foodSubtotalPaise, 67800);
    assert.equal(quote.gstBreakdown.couponDiscountPaise, 13560); // 20% of 67800
    assert.equal(quote.gstBreakdown.taxableFoodPaise, 54240);
    assert.equal(quote.gstBreakdown.packagingFeePaise, 3000); // 2 brands * ₹15
    assert.equal(quote.gstBreakdown.walletRefundCreditUsedPaise, 12000); // ₹120 full refund bucket
    assert.equal(quote.gstBreakdown.walletLoyaltyCoinUsedPaise, Math.floor(54240 * 0.25)); // 13560
  } finally {
    await cleanup();
  }
});

test('Idempotent checkout, Razorpay HMAC webhook capture, KDS seal/OTP delivery, and 5% loyalty award', async () => {
  const { ctx, cleanup } = await createTestAppContext();
  try {
    const customer = await loginViaOtp(ctx, '+919876543210');
    const kds = await loginViaOtp(ctx, '+919900000001');

    // Missing Idempotency-Key -> 400
    const missingKey = await ctx.app.inject({
      method: 'POST',
      url: '/v1/orders',
      headers: { Authorization: `Bearer ${customer.accessToken}` },
      payload: {
        kitchenId: 'kitchen_blr_01',
        addressId: 'addr_hostel_01',
        paymentMethod: 'UPI_INTENT',
        items: [
          {
            menuItemId: 'item_biryani_chicken',
            quantity: 1,
            selectedModifierOptionIds: ['mo_biryani_chk_single'],
          },
          {
            menuItemId: 'item_sweet_brownie_jar',
            quantity: 1,
            selectedModifierOptionIds: [],
          },
        ],
      },
    });
    assert.equal(missingKey.statusCode, 400);

    const idemKey = randomUUID();
    const orderPayload = {
      kitchenId: 'kitchen_blr_01',
      addressId: 'addr_hostel_01',
      paymentMethod: 'UPI_INTENT',
      applyWallet: true,
      autoApplyBestCoupon: true,
      items: [
        {
          menuItemId: 'item_biryani_chicken',
          quantity: 1,
          selectedModifierOptionIds: ['mo_biryani_chk_single'],
        },
        {
          menuItemId: 'item_sweet_brownie_jar',
          quantity: 1,
          selectedModifierOptionIds: [],
        },
      ],
    };

    const create1 = await ctx.app.inject({
      method: 'POST',
      url: '/v1/orders',
      headers: {
        Authorization: `Bearer ${customer.accessToken}`,
        'Idempotency-Key': idemKey,
      },
      payload: orderPayload,
    });
    assert.equal(create1.statusCode, 201);
    const createdBody = create1.json();
    const orderId = createdBody.order.id as string;
    const razorpayOrderId = createdBody.paymentSession.razorpayOrderId as string;
    assert.equal(createdBody.order.status, 'PENDING_PAYMENT');
    assert.ok(createdBody.paymentSession.upiIntentUri.startsWith('upi://pay?'));

    // Exact replay returns 200 with same order ID
    const createReplay = await ctx.app.inject({
      method: 'POST',
      url: '/v1/orders',
      headers: {
        Authorization: `Bearer ${customer.accessToken}`,
        'Idempotency-Key': idemKey,
      },
      payload: orderPayload,
    });
    assert.equal(createReplay.statusCode, 200);
    assert.equal(createReplay.json().order.id, orderId);

    // Different payload with same Idempotency-Key returns 409 IDEMPOTENCY_CONFLICT
    const conflict = await ctx.app.inject({
      method: 'POST',
      url: '/v1/orders',
      headers: {
        Authorization: `Bearer ${customer.accessToken}`,
        'Idempotency-Key': idemKey,
      },
      payload: { ...orderPayload, applyWallet: false },
    });
    assert.equal(conflict.statusCode, 409);
    assert.equal(conflict.json().error.code, 'IDEMPOTENCY_CONFLICT');

    // Webhook invalid signature -> 401
    const webhookBody = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: 'pay_sbx_webhook_01',
            order_id: razorpayOrderId,
            status: 'captured',
          },
        },
      },
    });
    const badSig = await ctx.app.inject({
      method: 'POST',
      url: '/v1/payments/razorpay/webhook',
      headers: {
        'Content-Type': 'application/json',
        'X-Razorpay-Signature': 'deadbeef',
        'X-Razorpay-Event-Id': 'evt_rzp_1',
      },
      payload: webhookBody,
    });
    assert.equal(badSig.statusCode, 401);

    // Valid webhook -> 200 & ORDER_ACCEPTED
    const validSig = hmacSha256Hex(webhookBody, ctx.env.RAZORPAY_WEBHOOK_SECRET);
    const okWebhook = await ctx.app.inject({
      method: 'POST',
      url: '/v1/payments/razorpay/webhook',
      headers: {
        'Content-Type': 'application/json',
        'X-Razorpay-Signature': validSig,
        'X-Razorpay-Event-Id': 'evt_rzp_1',
      },
      payload: webhookBody,
    });
    assert.equal(okWebhook.statusCode, 200);
    assert.equal(okWebhook.json().idempotentReplay, false);

    // Duplicate webhook -> 200 idempotentReplay: true
    const dupWebhook = await ctx.app.inject({
      method: 'POST',
      url: '/v1/payments/razorpay/webhook',
      headers: {
        'Content-Type': 'application/json',
        'X-Razorpay-Signature': validSig,
        'X-Razorpay-Event-Id': 'evt_rzp_1',
      },
      payload: webhookBody,
    });
    assert.equal(dupWebhook.statusCode, 200);
    assert.equal(dupWebhook.json().idempotentReplay, true);

    // Customer cannot call KDS endpoints -> 403
    const forbiddenKds = await ctx.app.inject({
      method: 'POST',
      url: `/v1/kds/orders/${orderId}/milestone`,
      headers: { Authorization: `Bearer ${customer.accessToken}` },
      payload: { targetStatus: 'COOKING_AT_STATION' },
    });
    assert.equal(forbiddenKds.statusCode, 403);

    // KDS advances to COOKING_AT_STATION
    const cookRes = await ctx.app.inject({
      method: 'POST',
      url: `/v1/kds/orders/${orderId}/milestone`,
      headers: { Authorization: `Bearer ${kds.accessToken}` },
      payload: { targetStatus: 'COOKING_AT_STATION' },
    });
    assert.equal(cookRes.statusCode, 200);

    // PACKED_AND_SEALED without seal photo -> 409 SEAL_PHOTO_REQUIRED
    const packNoSeal = await ctx.app.inject({
      method: 'POST',
      url: `/v1/kds/orders/${orderId}/milestone`,
      headers: { Authorization: `Bearer ${kds.accessToken}` },
      payload: { targetStatus: 'PACKED_AND_SEALED' },
    });
    assert.equal(packNoSeal.statusCode, 409);
    assert.equal(packNoSeal.json().error.code, 'SEAL_PHOTO_REQUIRED');

    // Upload seal photo & pack
    const sealRes = await ctx.app.inject({
      method: 'POST',
      url: `/v1/kds/orders/${orderId}/seal-photo`,
      headers: { Authorization: `Bearer ${kds.accessToken}` },
      payload: {
        sealCode: 'SEAL-9911',
        sealPhotoUrl: 'https://images.unsplash.com/photo-1589302168068-964664d93dc0?w=800',
        notes: 'Double tamper sticker intact',
      },
    });
    assert.equal(sealRes.statusCode, 200);

    const packOk = await ctx.app.inject({
      method: 'POST',
      url: `/v1/kds/orders/${orderId}/milestone`,
      headers: { Authorization: `Bearer ${kds.accessToken}` },
      payload: { targetStatus: 'PACKED_AND_SEALED' },
    });
    assert.equal(packOk.statusCode, 200);

    // Before RIDER_PICKED_UP, customer does NOT see deliveryOtp yet
    const prePickupOrder = await ctx.app.inject({
      method: 'GET',
      url: `/v1/orders/${orderId}`,
      headers: { Authorization: `Bearer ${customer.accessToken}` },
    });
    assert.equal(prePickupOrder.json().deliveryOtp, null);

    // Move to RIDER_PICKED_UP -> rider-ping -> ARRIVING
    const pickupRes = await ctx.app.inject({
      method: 'POST',
      url: `/v1/kds/orders/${orderId}/milestone`,
      headers: { Authorization: `Bearer ${kds.accessToken}` },
      payload: { targetStatus: 'RIDER_PICKED_UP' },
    });
    assert.equal(pickupRes.statusCode, 200);

    const pingRes = await ctx.app.inject({
      method: 'POST',
      url: `/v1/kds/orders/${orderId}/rider-ping`,
      headers: { Authorization: `Bearer ${kds.accessToken}` },
      payload: {
        riderId: 'rdr_blr_101',
        lat: 12.965,
        lng: 77.639,
        headingDeg: 120,
        etaMinutes: 5,
        distanceRemainingMeters: 620,
      },
    });
    assert.equal(pingRes.statusCode, 200);

    const arriveRes = await ctx.app.inject({
      method: 'POST',
      url: `/v1/kds/orders/${orderId}/milestone`,
      headers: { Authorization: `Bearer ${kds.accessToken}` },
      payload: { targetStatus: 'ARRIVING' },
    });
    assert.equal(arriveRes.statusCode, 200);

    // Customer now sees 4-digit deliveryOtp and tamperSeal
    const arrivingOrder = await ctx.app.inject({
      method: 'GET',
      url: `/v1/orders/${orderId}`,
      headers: { Authorization: `Bearer ${customer.accessToken}` },
    });
    const orderDetail = arrivingOrder.json();
    assert.match(orderDetail.deliveryOtp, /^\d{4}$/);
    assert.equal(orderDetail.tamperSeal.sealCode, 'SEAL-9911');
    assert.equal(orderDetail.riderSnapshot.distanceRemainingMeters, 620);

    // Wrong OTP fails -> 409 INVALID_DELIVERY_OTP
    const wrongOtp = await ctx.app.inject({
      method: 'POST',
      url: `/v1/kds/orders/${orderId}/milestone`,
      headers: { Authorization: `Bearer ${kds.accessToken}` },
      payload: {
        targetStatus: 'DELIVERED',
        deliveryOtp: orderDetail.deliveryOtp === '0000' ? '1111' : '0000',
      },
    });
    assert.equal(wrongOtp.statusCode, 409);

    // Correct OTP succeeds & awards 5% loyalty coins
    const walletBefore = await ctx.app.inject({
      method: 'GET',
      url: '/v1/wallet',
      headers: { Authorization: `Bearer ${customer.accessToken}` },
    });
    const loyaltyBefore = walletBefore.json().loyaltyCoinBalancePaise as number;

    const deliveredRes = await ctx.app.inject({
      method: 'POST',
      url: `/v1/kds/orders/${orderId}/milestone`,
      headers: { Authorization: `Bearer ${kds.accessToken}` },
      payload: {
        targetStatus: 'DELIVERED',
        deliveryOtp: orderDetail.deliveryOtp,
      },
    });
    assert.equal(deliveredRes.statusCode, 200);

    const walletAfter = await ctx.app.inject({
      method: 'GET',
      url: '/v1/wallet',
      headers: { Authorization: `Bearer ${customer.accessToken}` },
    });
    const expectedEarn = Math.floor(orderDetail.gstBreakdown.taxableFoodPaise * 0.05);
    assert.equal(walletAfter.json().loyaltyCoinBalancePaise, loyaltyBefore + expectedEarn);
  } finally {
    await cleanup();
  }
});

test('WebSocket channel RBAC, live Auto-86 broadcast, scheduled hold-and-fire, and support auto-credit', async () => {
  const { ctx, cleanup } = await createTestAppContext();
  await ctx.app.listen({ port: 0, host: '127.0.0.1' });
  const address = ctx.app.server.address();
  const port = typeof address === 'object' && address ? address.port : 0;

  try {
    const customer = await loginViaOtp(ctx, '+919876543210');
    const kds = await loginViaOtp(ctx, '+919900000001');

    // Connect live WebSocket client as Customer
    const ws = new WebSocket(`ws://127.0.0.1:${port}/v1/realtime/ws`, {
      headers: { Authorization: `Bearer ${customer.accessToken}` },
    });

    const receivedEvents: unknown[] = [];
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });

    ws.on('message', (data) => {
      receivedEvents.push(JSON.parse(data.toString('utf8')));
    });

    // Customer trying to subscribe to kdsStation receives FORBIDDEN_CHANNEL
    ws.send(
      JSON.stringify({
        type: 'SUBSCRIBE',
        kitchenId: 'kitchen_blr_01',
        kdsStation: 'STATION_DUM_TANDOOR',
      }),
    );
    await new Promise((r) => setTimeout(r, 50));
    assert.ok(
      receivedEvents.some(
        (e: unknown) => (e as { code?: string }).code === 'FORBIDDEN_CHANNEL',
      ),
    );

    // Valid customer subscription
    ws.send(
      JSON.stringify({
        type: 'SUBSCRIBE',
        kitchenId: 'kitchen_blr_01',
        userId: customer.userId,
      }),
    );
    await new Promise((r) => setTimeout(r, 50));

    // KDS marks truffle burger Auto-86 -> Customer WS receives INVENTORY_86_UPDATED
    const auto86 = await ctx.app.inject({
      method: 'POST',
      url: '/v1/kds/inventory/86',
      headers: { Authorization: `Bearer ${kds.accessToken}` },
      payload: {
        kitchenId: 'kitchen_blr_01',
        targetType: 'MENU_ITEM',
        targetId: 'item_burger_truffle',
        isAvailable: false,
        reason: 'Brioche buns sold out',
      },
    });
    assert.equal(auto86.statusCode, 200);
    await new Promise((r) => setTimeout(r, 80));

    const invEvent = receivedEvents.find(
      (e: unknown) => (e as { eventType?: string }).eventType === 'INVENTORY_86_UPDATED',
    );
    assert.ok(invEvent);
    assert.equal(RealtimeEventEnvelopeSchema.safeParse(invEvent).success, true);

    // Checkout with 86'd item is rejected -> 409 ITEM_UNAVAILABLE
    const blockedOrder = await ctx.app.inject({
      method: 'POST',
      url: '/v1/orders',
      headers: {
        Authorization: `Bearer ${customer.accessToken}`,
        'Idempotency-Key': randomUUID(),
      },
      payload: {
        kitchenId: 'kitchen_blr_01',
        addressId: 'addr_home_01',
        paymentMethod: 'UPI_INTENT',
        items: [{ menuItemId: 'item_burger_truffle', quantity: 1, selectedModifierOptionIds: ['mo_burger_brioche'] }],
      },
    });
    assert.equal(blockedOrder.statusCode, 409);
    assert.equal(blockedOrder.json().error.code, 'ITEM_UNAVAILABLE');

    // Scheduled Hold-and-Fire flow
    const slotsRes = await ctx.app.inject({
      method: 'GET',
      url: '/v1/orders/scheduled-slots?kitchenId=kitchen_blr_01',
    });
    const slots = slotsRes.json().slots as Array<{ slotId: string; isAvailable: boolean; fireAtPreview: string }>;
    const closedSlot = slots.find((s) => !s.isAvailable);
    const openSlot = slots.find((s) => s.isAvailable);
    assert.ok(closedSlot && openSlot);

    // Cutoff slot rejected
    const cutoffOrder = await ctx.app.inject({
      method: 'POST',
      url: '/v1/orders',
      headers: {
        Authorization: `Bearer ${customer.accessToken}`,
        'Idempotency-Key': randomUUID(),
      },
      payload: {
        kitchenId: 'kitchen_blr_01',
        addressId: 'addr_home_01',
        paymentMethod: 'UPI_INTENT',
        deliveryTiming: 'SCHEDULED',
        scheduledSlotId: closedSlot.slotId,
        items: [{ menuItemId: 'item_biryani_paneer', quantity: 1, selectedModifierOptionIds: ['mo_biryani_pan_single'] }],
      },
    });
    assert.equal(cutoffOrder.statusCode, 409);
    assert.equal(cutoffOrder.json().error.code, 'SLOT_UNAVAILABLE');

    // Valid scheduled slot -> confirm payment -> SCHEDULED_HELD -> fire-scheduled -> ORDER_ACCEPTED
    const schedOrderRes = await ctx.app.inject({
      method: 'POST',
      url: '/v1/orders',
      headers: {
        Authorization: `Bearer ${customer.accessToken}`,
        'Idempotency-Key': randomUUID(),
      },
      payload: {
        kitchenId: 'kitchen_blr_01',
        addressId: 'addr_home_01',
        paymentMethod: 'UPI_INTENT',
        deliveryTiming: 'SCHEDULED',
        scheduledSlotId: openSlot.slotId,
        items: [{ menuItemId: 'item_biryani_paneer', quantity: 1, selectedModifierOptionIds: ['mo_biryani_pan_single'] }],
      },
    });
    assert.equal(schedOrderRes.statusCode, 201);
    const schedOrderId = schedOrderRes.json().order.id as string;
    const schedRzpOrderId = schedOrderRes.json().paymentSession.razorpayOrderId as string;

    const confirmSched = await ctx.app.inject({
      method: 'POST',
      url: '/v1/payments/razorpay/confirm',
      headers: { Authorization: `Bearer ${customer.accessToken}` },
      payload: {
        orderId: schedOrderId,
        razorpayOrderId: schedRzpOrderId,
        razorpayPaymentId: 'pay_sched_01',
        razorpaySignature: 'sbx',
        sandboxOutcome: 'SUCCESS',
      },
    });
    assert.equal(confirmSched.statusCode, 200);
    assert.equal(confirmSched.json().order.status, 'SCHEDULED_HELD');

    const fireRes = await ctx.app.inject({
      method: 'POST',
      url: '/v1/kds/orders/fire-scheduled',
      headers: { Authorization: `Bearer ${kds.accessToken}` },
      payload: { forceOrderId: schedOrderId },
    });
    assert.equal(fireRes.statusCode, 200);
    assert.deepEqual(fireRes.json().firedOrderIds, [schedOrderId]);

    // Support auto-credit (<= ₹250) vs escalation (> ₹250) on seeded delivered order
    const supAuto = await ctx.app.inject({
      method: 'POST',
      url: '/v1/support/tickets',
      headers: { Authorization: `Bearer ${customer.accessToken}` },
      payload: {
        orderId: 'ord_seed_delivered_01',
        category: 'MISSING_ITEM',
        affectedItemIds: ['oi_seed_02'], // ₹149 Molten Brownie Jar
        description: 'Molten Brownie Jar was missing from sealed bag',
      },
    });
    assert.equal(supAuto.statusCode, 201);
    assert.equal(supAuto.json().ticket.status, 'AUTO_CREDITED');
    assert.equal(supAuto.json().ticket.approvedCreditPaise, 14900);

    const supEscalate = await ctx.app.inject({
      method: 'POST',
      url: '/v1/support/tickets',
      headers: { Authorization: `Bearer ${customer.accessToken}` },
      payload: {
        orderId: 'ord_seed_delivered_01',
        category: 'WRONG_ITEM',
        affectedItemIds: ['oi_seed_01'], // ₹349 > ₹250 cap
        photoUrl: 'https://images.unsplash.com/photo-1589302168068-964664d93dc0?w=400',
        description: 'Received veg biryani instead of chicken dum biryani',
      },
    });
    assert.equal(supEscalate.statusCode, 201);
    assert.equal(supEscalate.json().ticket.status, 'ESCALATED_FOR_REVIEW');

    ws.close();
  } finally {
    await cleanup();
  }
});

test('Phase 5 security & QA regressions: RBAC, payment lifecycle, webhook validation, media magic bytes, Auto-86 modifier isolation', async () => {
  const { ctx, cleanup } = await createTestAppContext();
  try {
    const customer = await loginViaOtp(ctx, '+919876543210');
    const kds = await loginViaOtp(ctx, '+919900000001');

    // 1. SEC-006: Guest cart quote with private addressId must be rejected with 401
    const guestQuoteWithAddr = await ctx.app.inject({
      method: 'POST',
      url: '/v1/cart/quote',
      payload: {
        kitchenId: 'kitchen_blr_01',
        addressId: 'addr_home_01',
        items: [{ menuItemId: 'item_biryani_chicken', quantity: 1, selectedModifierOptionIds: ['mo_biryani_chk_single'] }],
      },
    });
    assert.equal(guestQuoteWithAddr.statusCode, 401);

    // 2. Malformed JSON yields 400 (never masked into 500)
    const malformedJson = await ctx.app.inject({
      method: 'POST',
      url: '/v1/cart/quote',
      headers: { 'Content-Type': 'application/json' },
      payload: '{',
    });
    assert.equal(malformedJson.statusCode, 400);

    // 3. Create PENDING_PAYMENT wallet-subsidized order
    const walletBefore = (
      await ctx.app.inject({
        method: 'GET',
        url: '/v1/wallet',
        headers: { Authorization: `Bearer ${customer.accessToken}` },
      })
    ).json();

    const createRes = await ctx.app.inject({
      method: 'POST',
      url: '/v1/orders',
      headers: {
        Authorization: `Bearer ${customer.accessToken}`,
        'Idempotency-Key': randomUUID(),
      },
      payload: {
        kitchenId: 'kitchen_blr_01',
        addressId: 'addr_home_01',
        paymentMethod: 'UPI_INTENT',
        applyWallet: true,
        autoApplyBestCoupon: true,
        items: [
          {
            menuItemId: 'item_biryani_chicken',
            quantity: 1,
            selectedModifierOptionIds: ['mo_biryani_chk_single'],
          },
        ],
      },
    });
    assert.equal(createRes.statusCode, 201);
    const pendingOrder = createRes.json().order as { id: string; gstBreakdown: { grandTotalPaise: number } };
    const rzpOrderId = createRes.json().paymentSession.razorpayOrderId as string;

    // SEC-001: Support ticket on PENDING_PAYMENT order must be rejected with 409
    const ticketOnUnpaid = await ctx.app.inject({
      method: 'POST',
      url: '/v1/support/tickets',
      headers: { Authorization: `Bearer ${customer.accessToken}` },
      payload: {
        orderId: pendingOrder.id,
        category: 'MISSING_ITEM',
        description: 'Cannot claim auto-credit before payment capture',
      },
    });
    assert.equal(ticketOnUnpaid.statusCode, 409);
    assert.equal(ticketOnUnpaid.json().error.code, 'INVALID_STATE_TRANSITION');

    // SEC-003: KDS operator cannot access customer order detail (pii/otp scoping) -> 403
    const kdsGetOrder = await ctx.app.inject({
      method: 'GET',
      url: `/v1/orders/${pendingOrder.id}`,
      headers: { Authorization: `Bearer ${kds.accessToken}` },
    });
    assert.equal(kdsGetOrder.statusCode, 403);

    // SEC-009: Webhook with mismatched payment amount returns 422
    const mismatchPayload = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: 'pay_mismatch_01',
            order_id: rzpOrderId,
            status: 'captured',
            amount: pendingOrder.gstBreakdown.grandTotalPaise + 100,
            currency: 'INR',
          },
        },
      },
    });
    const mismatchSig = hmacSha256Hex(mismatchPayload, ctx.env.RAZORPAY_WEBHOOK_SECRET);
    const mismatchRes = await ctx.app.inject({
      method: 'POST',
      url: '/v1/payments/razorpay/webhook',
      headers: {
        'Content-Type': 'application/json',
        'X-Razorpay-Signature': mismatchSig,
        'X-Razorpay-Event-Id': 'evt_mismatch_01',
      },
      payload: mismatchPayload,
    });
    assert.equal(mismatchRes.statusCode, 422);

    // Cancel pending order -> wallet restored
    const cancelRes = await ctx.app.inject({
      method: 'POST',
      url: `/v1/orders/${pendingOrder.id}/cancel`,
      headers: { Authorization: `Bearer ${customer.accessToken}` },
      payload: { reason: 'Changed mind before paying' },
    });
    assert.equal(cancelRes.statusCode, 200);
    assert.equal(cancelRes.json().order.status, 'CANCELLED');

    const walletAfterCancel = (
      await ctx.app.inject({
        method: 'GET',
        url: '/v1/wallet',
        headers: { Authorization: `Bearer ${customer.accessToken}` },
      })
    ).json();
    assert.equal(walletAfterCancel.refundCreditBalancePaise, walletBefore.refundCreditBalancePaise);
    assert.equal(walletAfterCancel.loyaltyCoinBalancePaise, walletBefore.loyaltyCoinBalancePaise);

    // SEC-002: Confirming payment on cancelled order is blocked -> 409 INVALID_STATE_TRANSITION
    const clientSigSecret = ctx.env.RAZORPAY_KEY_SECRET || ctx.env.RAZORPAY_WEBHOOK_SECRET;
    const rzpSig = hmacSha256Hex(`${rzpOrderId}|pay_late_capture_01`, clientSigSecret);
    const lateConfirm = await ctx.app.inject({
      method: 'POST',
      url: '/v1/payments/razorpay/confirm',
      headers: { Authorization: `Bearer ${customer.accessToken}` },
      payload: {
        orderId: pendingOrder.id,
        razorpayOrderId: rzpOrderId,
        razorpayPaymentId: 'pay_late_capture_01',
        razorpaySignature: rzpSig,
      },
    });
    assert.equal(lateConfirm.statusCode, 409);
    assert.equal(lateConfirm.json().error.code, 'INVALID_STATE_TRANSITION');

    // 4. SEC-003: contactlessDropOverride rejected when order has no contactlessInstruction
    const createNoContactless = await ctx.app.inject({
      method: 'POST',
      url: '/v1/orders',
      headers: {
        Authorization: `Bearer ${customer.accessToken}`,
        'Idempotency-Key': randomUUID(),
      },
      payload: {
        kitchenId: 'kitchen_blr_01',
        addressId: 'addr_work_01',
        paymentMethod: 'UPI_INTENT',
        applyWallet: false,
        autoApplyBestCoupon: false,
        contactlessInstruction: null,
        items: [{ menuItemId: 'item_biryani_paneer', quantity: 1, selectedModifierOptionIds: ['mo_biryani_pan_single'] }],
      },
    });
    assert.equal(createNoContactless.statusCode, 201);
    const noClOrderId = createNoContactless.json().order.id as string;
    const noClRzpId = createNoContactless.json().paymentSession.razorpayOrderId as string;
    const noClConfirm = await ctx.app.inject({
      method: 'POST',
      url: '/v1/payments/razorpay/confirm',
      headers: { Authorization: `Bearer ${customer.accessToken}` },
      payload: {
        orderId: noClOrderId,
        razorpayOrderId: noClRzpId,
        razorpayPaymentId: 'pay_nocl_01',
        razorpaySignature: hmacSha256Hex(`${noClRzpId}|pay_nocl_01`, clientSigSecret),
      },
    });
    assert.equal(noClConfirm.statusCode, 200);

    await ctx.app.inject({
      method: 'POST',
      url: `/v1/kds/orders/${noClOrderId}/milestone`,
      headers: { Authorization: `Bearer ${kds.accessToken}` },
      payload: { targetStatus: 'COOKING_AT_STATION' },
    });
    await ctx.app.inject({
      method: 'POST',
      url: `/v1/kds/orders/${noClOrderId}/seal-photo`,
      headers: { Authorization: `Bearer ${kds.accessToken}` },
      payload: {
        sealCode: 'SEAL-7788',
        sealPhotoUrl: 'https://images.unsplash.com/photo-1589302168068-964664d93dc0?w=800',
      },
    });
    await ctx.app.inject({
      method: 'POST',
      url: `/v1/kds/orders/${noClOrderId}/milestone`,
      headers: { Authorization: `Bearer ${kds.accessToken}` },
      payload: { targetStatus: 'PACKED_AND_SEALED' },
    });
    await ctx.app.inject({
      method: 'POST',
      url: `/v1/kds/orders/${noClOrderId}/milestone`,
      headers: { Authorization: `Bearer ${kds.accessToken}` },
      payload: { targetStatus: 'RIDER_PICKED_UP' },
    });
    await ctx.app.inject({
      method: 'POST',
      url: `/v1/kds/orders/${noClOrderId}/milestone`,
      headers: { Authorization: `Bearer ${kds.accessToken}` },
      payload: { targetStatus: 'ARRIVING' },
    });

    const overrideDenied = await ctx.app.inject({
      method: 'POST',
      url: `/v1/kds/orders/${noClOrderId}/milestone`,
      headers: { Authorization: `Bearer ${kds.accessToken}` },
      payload: { targetStatus: 'DELIVERED', contactlessDropOverride: true },
    });
    assert.equal(overrideDenied.statusCode, 409);
    assert.equal(overrideDenied.json().error.code, 'INVALID_DELIVERY_OTP');

    // 5. SEC-011: Media magic bytes validation & unsafe photoUrl rejection
    const bogusMedia = await ctx.app.inject({
      method: 'POST',
      url: '/v1/media/upload',
      headers: { Authorization: `Bearer ${customer.accessToken}` },
      payload: {
        filename: 'fake.png',
        mimeType: 'image/png',
        base64Data: Buffer.from('not a real png file').toString('base64'),
      },
    });
    assert.equal(bogusMedia.statusCode, 422);

    const png1x1Base64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
    const validMedia = await ctx.app.inject({
      method: 'POST',
      url: '/v1/media/upload',
      headers: { Authorization: `Bearer ${customer.accessToken}` },
      payload: {
        filename: 'evidence.png',
        mimeType: 'image/png',
        base64Data: png1x1Base64,
      },
    });
    assert.equal(validMedia.statusCode, 201);
    assert.ok(validMedia.json().url.includes('/uploads/'));

    const unsafeUrlTicket = await ctx.app.inject({
      method: 'POST',
      url: '/v1/support/tickets',
      headers: { Authorization: `Bearer ${customer.accessToken}` },
      payload: {
        orderId: 'ord_seed_delivered_01',
        category: 'QUALITY_ISSUE',
        photoUrl: 'javascript:alert(1)',
        description: 'Testing scheme validation',
      },
    });
    assert.equal(unsafeUrlTicket.statusCode, 422);

    // 6. DEF-001: MODIFIER_OPTION Auto-86 must NOT disable parent MenuItem
    const mod86 = await ctx.app.inject({
      method: 'POST',
      url: '/v1/kds/inventory/86',
      headers: { Authorization: `Bearer ${kds.accessToken}` },
      payload: {
        kitchenId: 'kitchen_blr_01',
        targetType: 'MODIFIER_OPTION',
        targetId: 'mo_biryani_extra_salan',
        isAvailable: false,
        reason: 'Salan peanut batch finished',
      },
    });
    assert.equal(mod86.statusCode, 200);
    assert.deepEqual(mod86.json().affectedMenuItemIds, []);
    assert.deepEqual(mod86.json().affectedModifierOptionIds, ['mo_biryani_extra_salan']);

    const biryaniMenu = await ctx.app.inject({
      method: 'GET',
      url: '/v1/brands/nizam-dum-house/menu',
    });
    assert.equal(biryaniMenu.statusCode, 200);
    const allItems = biryaniMenu.json().categories.flatMap((c: { items: Array<{ id: string; isAvailable: boolean }> }) => c.items);
    const parentDish = allItems.find((i: { id: string }) => i.id === 'item_biryani_chicken');
    assert.ok(parentDish);
    assert.equal(parentDish.isAvailable, true);
  } finally {
    await cleanup();
  }
});
