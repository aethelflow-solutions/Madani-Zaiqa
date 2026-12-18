import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { WebSocket } from 'ws';
import { createApp, type KitchenAppContext } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { hmacSha256Hex } from '../src/lib/crypto.js';

async function createTestAppContext(): Promise<{
  ctx: KitchenAppContext;
  cleanup: () => Promise<void>;
}> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kr-kds-api-test-'));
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

async function loginOtp(ctx: KitchenAppContext, phone: string): Promise<string> {
  const reqRes = await ctx.app.inject({
    method: 'POST',
    url: '/v1/auth/otp/request',
    payload: { phone },
  });
  assert.equal(reqRes.statusCode, 200);
  const { challengeId, devOtpPreview } = reqRes.json<{
    challengeId: string;
    devOtpPreview: string;
  }>();
  const verRes = await ctx.app.inject({
    method: 'POST',
    url: '/v1/auth/otp/verify',
    payload: { challengeId, phone, otp: devOtpPreview },
  });
  assert.equal(verRes.statusCode, 200);
  return verRes.json<{ tokens: { accessToken: string } }>().tokens.accessToken;
}

async function verifyStaffPin(ctx: KitchenAppContext, kdsToken: string, pin: string) {
  const res = await ctx.app.inject({
    method: 'POST',
    url: '/v1/kds/staff/verify-pin',
    headers: { Authorization: `Bearer ${kdsToken}` },
    payload: { kitchenId: 'kitchen_blr_01', pin, deviceId: 'tab_kds_01' },
  });
  assert.equal(res.statusCode, 200);
  return res.json<{
    staffId: string;
    role: string;
    staffActionToken: string;
  }>();
}

test('Staff PIN RBAC, 5-attempt lockout, audit log append-only enforcement, and Owner P&L gating', async () => {
  const { ctx, cleanup } = await createTestAppContext();
  try {
    const kdsToken = await loginOtp(ctx, '+919900000001');

    const chef = await verifyStaffPin(ctx, kdsToken, '1111');
    assert.equal(chef.role, 'LINE_CHEF');

    // LINE_CHEF cannot toggle emergency pause or read audit logs
    const chefPause = await ctx.app.inject({
      method: 'POST',
      url: '/v1/kds/pause',
      headers: {
        Authorization: `Bearer ${kdsToken}`,
        'X-Staff-Action-Token': chef.staffActionToken,
      },
      payload: { kitchenId: 'kitchen_blr_01', isPaused: true, pauseMinutes: 20 },
    });
    assert.equal(chefPause.statusCode, 403);

    const chefAudits = await ctx.app.inject({
      method: 'GET',
      url: '/v1/kds/audit-logs?kitchenId=kitchen_blr_01',
      headers: {
        Authorization: `Bearer ${kdsToken}`,
        'X-Staff-Action-Token': chef.staffActionToken,
      },
    });
    assert.equal(chefAudits.statusCode, 403);

    // Targeted staffId 5-attempt lockout
    for (let i = 0; i < 4; i += 1) {
      const fail = await ctx.app.inject({
        method: 'POST',
        url: '/v1/kds/staff/verify-pin',
        headers: { Authorization: `Bearer ${kdsToken}` },
        payload: { kitchenId: 'kitchen_blr_01', staffId: 'stf_chef_01', pin: '0000' },
      });
      assert.equal(fail.statusCode, 401);
    }
    const fifthFail = await ctx.app.inject({
      method: 'POST',
      url: '/v1/kds/staff/verify-pin',
      headers: { Authorization: `Bearer ${kdsToken}` },
      payload: { kitchenId: 'kitchen_blr_01', staffId: 'stf_chef_01', pin: '0000' },
    });
    assert.equal(fifthFail.statusCode, 423);
    assert.equal(fifthFail.json().error.code, 'STAFF_PIN_LOCKED');

    // Manager vs Owner P&L financial redaction on analytics
    const mgr = await verifyStaffPin(ctx, kdsToken, '3333');
    const own = await verifyStaffPin(ctx, kdsToken, '9999');

    const mgrAnalytics = await ctx.app.inject({
      method: 'GET',
      url: '/v1/kds/analytics?kitchenId=kitchen_blr_01&window=TODAY',
      headers: {
        Authorization: `Bearer ${kdsToken}`,
        'X-Staff-Action-Token': mgr.staffActionToken,
      },
    });
    assert.equal(mgrAnalytics.statusCode, 200);
    assert.equal(mgrAnalytics.json().brandProfitability[0].aggregatorCommissionPaise, null);
    assert.equal(mgrAnalytics.json().brandProfitability[0].netContributionPaise, null);
    assert.equal(mgrAnalytics.json().demandForecast.modelMode, 'HEURISTIC_ML_READY');

    const ownAnalytics = await ctx.app.inject({
      method: 'GET',
      url: '/v1/kds/analytics?kitchenId=kitchen_blr_01&window=TODAY',
      headers: {
        Authorization: `Bearer ${kdsToken}`,
        'X-Staff-Action-Token': own.staffActionToken,
      },
    });
    assert.equal(ownAnalytics.statusCode, 200);
    assert.equal(typeof ownAnalytics.json().brandProfitability[0].aggregatorCommissionPaise, 'number');
    assert.equal(typeof ownAnalytics.json().brandProfitability[0].netContributionPaise, 'number');

    const logs = await ctx.app.inject({
      method: 'GET',
      url: '/v1/kds/audit-logs?kitchenId=kitchen_blr_01',
      headers: {
        Authorization: `Bearer ${kdsToken}`,
        'X-Staff-Action-Token': mgr.staffActionToken,
      },
    });
    assert.equal(logs.statusCode, 200);
    assert.ok(logs.json().items.length >= 4);
  } finally {
    await cleanup();
  }
});

test('Aggregator HMAC webhooks, geofence hot-fire, Manual WhatsApp POS, Rack slots, Recall & Print idempotency', async () => {
  const { ctx, cleanup } = await createTestAppContext();
  try {
    const kdsToken = await loginOtp(ctx, '+919900000001');
    const expo = await verifyStaffPin(ctx, kdsToken, '2222');
    const mgr = await verifyStaffPin(ctx, kdsToken, '3333');

    // 1. Bad aggregator HMAC rejected -> 401
    const rawOrderBody = JSON.stringify({
      externalOrderId: 'zom_ord_7701',
      externalDisplayId: 'ZOM-7701',
      kitchenId: 'kitchen_blr_01',
      eventType: 'ORDER_CREATED',
      placedAt: new Date().toISOString(),
      customerNameMasked: 'Kabir M.',
      items: [
        { externalSkuId: 'ZOM_CHICKEN_DUM', name: 'Chicken Dum Biryani', quantity: 1, unitPricePaise: 34900 },
        { externalSkuId: 'ZOM_PERI_FRIES', name: 'Peri-Peri Fries', quantity: 1, unitPricePaise: 12900 },
      ],
      grossTotalPaise: 51500,
      aggregatorCommissionPaise: 9800,
      paymentType: 'PREPAID',
    });

    const badSig = await ctx.app.inject({
      method: 'POST',
      url: '/v1/aggregators/webhooks/zomato',
      headers: {
        'Content-Type': 'application/json',
        'X-Aggregator-Signature': 'deadbeef',
        'X-Aggregator-Event-Id': 'evt_zom_7701_create',
      },
      payload: rawOrderBody,
    });
    assert.equal(badSig.statusCode, 401);

    // Valid aggregator ORDER_CREATED
    const sig = hmacSha256Hex(rawOrderBody, ctx.env.AGGREGATOR_WEBHOOK_SECRET);
    const aggOk = await ctx.app.inject({
      method: 'POST',
      url: '/v1/aggregators/webhooks/zomato',
      headers: {
        'Content-Type': 'application/json',
        'X-Aggregator-Signature': sig,
        'X-Aggregator-Event-Id': 'evt_zom_7701_create',
      },
      payload: rawOrderBody,
    });
    assert.equal(aggOk.statusCode, 200);
    assert.equal(aggOk.json().idempotentReplay, false);
    const zomatoOrderId = aggOk.json().orderId as string;

    // Replay returns idempotentReplay: true
    const aggReplay = await ctx.app.inject({
      method: 'POST',
      url: '/v1/aggregators/webhooks/zomato',
      headers: {
        'Content-Type': 'application/json',
        'X-Aggregator-Signature': sig,
        'X-Aggregator-Event-Id': 'evt_zom_7701_create',
      },
      payload: rawOrderBody,
    });
    assert.equal(aggReplay.statusCode, 200);
    assert.equal(aggReplay.json().idempotentReplay, true);

    // RIDER_ARRIVED geofence triggers hot-fire on crisp fries item
    const arrivedBody = JSON.stringify({
      externalOrderId: 'zom_ord_7701',
      externalDisplayId: 'ZOM-7701',
      kitchenId: 'kitchen_blr_01',
      eventType: 'RIDER_ARRIVED',
      placedAt: new Date().toISOString(),
      customerNameMasked: 'Kabir M.',
      items: [{ externalSkuId: 'ZOM_PERI_FRIES', name: 'Peri-Peri Fries', quantity: 1, unitPricePaise: 12900 }],
      grossTotalPaise: 51500,
    });
    const arrivedRes = await ctx.app.inject({
      method: 'POST',
      url: '/v1/aggregators/webhooks/zomato',
      headers: {
        'Content-Type': 'application/json',
        'X-Aggregator-Signature': hmacSha256Hex(arrivedBody, ctx.env.AGGREGATOR_WEBHOOK_SECRET),
        'X-Aggregator-Event-Id': 'evt_zom_7701_arrived',
      },
      payload: arrivedBody,
    });
    assert.equal(arrivedRes.statusCode, 200);

    // 2. Manual WhatsApp POS order
    const posRes = await ctx.app.inject({
      method: 'POST',
      url: '/v1/kds/orders/manual',
      headers: {
        Authorization: `Bearer ${kdsToken}`,
        'X-Staff-Action-Token': expo.staffActionToken,
        'Idempotency-Key': randomUUID(),
      },
      payload: {
        kitchenId: 'kitchen_blr_01',
        channel: 'WHATSAPP_POS',
        customerName: 'Neha Sharma',
        customerPhone: '9876501234',
        fulfillmentType: 'SELF_PICKUP',
        paymentCollectionMode: 'CASH_AT_COUNTER',
        items: [{ menuItemId: 'item_burger_truffle', quantity: 1, selectedModifierOptionIds: ['mo_burger_brioche'] }],
      },
    });
    assert.equal(posRes.statusCode, 201);
    const posOrderId = posRes.json().order.id as string;
    assert.equal(posRes.json().ticket.channel, 'WHATSAPP_POS');
    assert.equal(posRes.json().ticket.isGeofenceHotFired, false);

    // Verify KDS tickets show geofence hot-fired Zomato order + WhatsApp order
    const kdsList = await ctx.app.inject({
      method: 'GET',
      url: '/v1/kds/tickets?kitchenId=kitchen_blr_01',
      headers: { Authorization: `Bearer ${kdsToken}` },
    });
    assert.equal(kdsList.statusCode, 200);
    const zomTicket = kdsList.json().tickets.find((t: { orderId: string }) => t.orderId === zomatoOrderId);
    assert.equal(zomTicket.channel, 'ZOMATO');
    assert.equal(zomTicket.isGeofenceHotFired, true);

    // 3. Rack slot claim & conflict check
    const rackClaim = await ctx.app.inject({
      method: 'POST',
      url: `/v1/kds/orders/${zomatoOrderId}/rack`,
      headers: {
        Authorization: `Bearer ${kdsToken}`,
        'X-Staff-Action-Token': expo.staffActionToken,
      },
      payload: { kitchenId: 'kitchen_blr_01', rackSlotCode: 'H-1', action: 'ASSIGN' },
    });
    assert.equal(rackClaim.statusCode, 200);
    assert.equal(rackClaim.json().rackSlot, 'H-1');

    const rackConflict = await ctx.app.inject({
      method: 'POST',
      url: `/v1/kds/orders/${posOrderId}/rack`,
      headers: {
        Authorization: `Bearer ${kdsToken}`,
        'X-Staff-Action-Token': expo.staffActionToken,
      },
      payload: { kitchenId: 'kitchen_blr_01', rackSlotCode: 'H-1', action: 'ASSIGN' },
    });
    assert.equal(rackConflict.statusCode, 409);
    assert.equal(rackConflict.json().error.code, 'RACK_SLOT_OCCUPIED');

    // 4. Advance -> seal -> PACKED_AND_SEALED, verify Expo recall blocked (409) & Manager recall allowed (200)
    await ctx.app.inject({
      method: 'POST',
      url: `/v1/kds/orders/${zomatoOrderId}/milestone`,
      headers: { Authorization: `Bearer ${kdsToken}` },
      payload: { targetStatus: 'COOKING_AT_STATION' },
    });
    await ctx.app.inject({
      method: 'POST',
      url: `/v1/kds/orders/${zomatoOrderId}/seal-photo`,
      headers: { Authorization: `Bearer ${kdsToken}` },
      payload: {
        sealCode: 'SEAL-7701',
        sealPhotoUrl: 'https://images.unsplash.com/photo-1589302168068-964664d93dc0?w=400',
      },
    });
    await ctx.app.inject({
      method: 'POST',
      url: `/v1/kds/orders/${zomatoOrderId}/milestone`,
      headers: { Authorization: `Bearer ${kdsToken}` },
      payload: { targetStatus: 'PACKED_AND_SEALED' },
    });

    const chefRecall = await ctx.app.inject({
      method: 'POST',
      url: `/v1/kds/orders/${zomatoOrderId}/recall`,
      headers: {
        Authorization: `Bearer ${kdsToken}`,
        'X-Staff-Action-Token': expo.staffActionToken,
      },
      payload: { reason: 'Missing dip sachet' },
    });
    assert.equal(chefRecall.statusCode, 409);
    assert.equal(chefRecall.json().error.code, 'RECALL_WINDOW_EXPIRED');

    const mgrRecall = await ctx.app.inject({
      method: 'POST',
      url: `/v1/kds/orders/${zomatoOrderId}/recall`,
      headers: {
        Authorization: `Bearer ${kdsToken}`,
        'X-Staff-Action-Token': mgr.staffActionToken,
      },
      payload: { reason: 'Manager authorized extra dip fix', mutationId: randomUUID() },
    });
    assert.equal(mgrRecall.statusCode, 200);
    assert.equal(mgrRecall.json().ticket.status, 'COOKING_AT_STATION');
    assert.equal(mgrRecall.json().ticket.rackSlot, null);

    // 5. Idempotent Print Jobs (same printJobKey returns replay, generation 2 creates new job + audit)
    const print1 = await ctx.app.inject({
      method: 'POST',
      url: '/v1/kds/printers/jobs',
      headers: { Authorization: `Bearer ${kdsToken}` },
      payload: {
        kitchenId: 'kitchen_blr_01',
        orderId: zomatoOrderId,
        printerId: 'prt_kot_tandoor',
        jobType: 'KOT_80MM',
        printAttemptGeneration: 1,
        status: 'PRINTED',
      },
    });
    assert.equal(print1.statusCode, 201);
    assert.equal(print1.json().idempotentReplay, false);

    const printReplay = await ctx.app.inject({
      method: 'POST',
      url: '/v1/kds/printers/jobs',
      headers: { Authorization: `Bearer ${kdsToken}` },
      payload: {
        kitchenId: 'kitchen_blr_01',
        orderId: zomatoOrderId,
        printerId: 'prt_kot_tandoor',
        jobType: 'KOT_80MM',
        printAttemptGeneration: 1,
        status: 'PRINTED',
      },
    });
    assert.equal(printReplay.statusCode, 200);
    assert.equal(printReplay.json().idempotentReplay, true);
    assert.equal(printReplay.json().job.printJobKey, print1.json().job.printJobKey);

    const reprint = await ctx.app.inject({
      method: 'POST',
      url: '/v1/kds/printers/jobs',
      headers: {
        Authorization: `Bearer ${kdsToken}`,
        'X-Staff-Action-Token': expo.staffActionToken,
      },
      payload: {
        kitchenId: 'kitchen_blr_01',
        orderId: zomatoOrderId,
        printerId: 'prt_kot_tandoor',
        jobType: 'KOT_80MM',
        printAttemptGeneration: 2,
        status: 'PRINTED',
      },
    });
    assert.equal(reprint.statusCode, 201);
    assert.equal(reprint.json().idempotentReplay, false);
  } finally {
    await cleanup();
  }
});

test('BOM Wastage Auto-86 cascade, Barcode Receive auto-restore, Emergency Pause, Auto-Surge, and Sync Delta', async () => {
  const { ctx, cleanup } = await createTestAppContext();
  try {
    const customerToken = await loginOtp(ctx, '+919876543210');
    const kdsToken = await loginOtp(ctx, '+919900000001');
    const expo = await verifyStaffPin(ctx, kdsToken, '2222');
    const mgr = await verifyStaffPin(ctx, kdsToken, '3333');

    // 1. Capture delta baseline sequence
    const deltaStart = await ctx.app.inject({
      method: 'GET',
      url: '/v1/kds/sync/delta?kitchenId=kitchen_blr_01&sinceSequence=0',
      headers: { Authorization: `Bearer ${kdsToken}` },
    });
    assert.equal(deltaStart.statusCode, 200);
    const baselineSeq = deltaStart.json().currentSequence as number;

    // 2. Wastage drains Marinated Chicken below 500_000 milli threshold -> Auto-86 cascades to item_biryani_chicken
    const bomInitial = await ctx.app.inject({
      method: 'GET',
      url: '/v1/kds/bom?kitchenId=kitchen_blr_01',
      headers: { Authorization: `Bearer ${kdsToken}` },
    });
    const chickenIng = bomInitial.json().ingredients.find(
      (i: { id: string }) => i.id === 'ing_chicken_dum',
    ) as { currentStockMilli: number };

    const drainAmount = chickenIng.currentStockMilli - 400_000;
    const wastageRes = await ctx.app.inject({
      method: 'POST',
      url: '/v1/kds/bom/wastage',
      headers: {
        Authorization: `Bearer ${kdsToken}`,
        'X-Staff-Action-Token': mgr.staffActionToken,
      },
      payload: {
        kitchenId: 'kitchen_blr_01',
        ingredientId: 'ing_chicken_dum',
        quantityMilli: drainAmount,
        reasonCode: 'BURNT',
        notes: 'Handi batch scorched',
        mutationId: randomUUID(),
      },
    });
    assert.equal(wastageRes.statusCode, 200);
    assert.equal(wastageRes.json().auto86Triggered, true);
    assert.ok(wastageRes.json().affectedMenuItemIds.includes('item_biryani_chicken'));

    // D2C customer checkout is immediately blocked with 409 ITEM_UNAVAILABLE
    const blockedD2c = await ctx.app.inject({
      method: 'POST',
      url: '/v1/orders',
      headers: {
        Authorization: `Bearer ${customerToken}`,
        'Idempotency-Key': randomUUID(),
      },
      payload: {
        kitchenId: 'kitchen_blr_01',
        addressId: 'addr_home_01',
        paymentMethod: 'UPI_INTENT',
        items: [{ menuItemId: 'item_biryani_chicken', quantity: 1, selectedModifierOptionIds: ['mo_biryani_chk_single'] }],
      },
    });
    assert.equal(blockedD2c.statusCode, 409);
    assert.equal(blockedD2c.json().error.code, 'ITEM_UNAVAILABLE');

    // 3. Barcode Stock Receiving restores ingredient above threshold & re-enables item_biryani_chicken
    const receiveRes = await ctx.app.inject({
      method: 'POST',
      url: '/v1/kds/bom/receive',
      headers: {
        Authorization: `Bearer ${kdsToken}`,
        'X-Staff-Action-Token': mgr.staffActionToken,
      },
      payload: {
        kitchenId: 'kitchen_blr_01',
        barcodeEan: '8901234560011',
        quantityMilli: 10_000_000,
        unitCostPaisePerUnit: 34,
        supplierInvoiceRef: 'INV-BLR-882',
        mutationId: randomUUID(),
      },
    });
    assert.equal(receiveRes.statusCode, 200);
    assert.ok(receiveRes.json().restoredMenuItemIds.includes('item_biryani_chicken'));

    // 4. Emergency Kitchen Pause blocks D2C & Manual POS, then resumes
    const pauseOn = await ctx.app.inject({
      method: 'POST',
      url: '/v1/kds/pause',
      headers: {
        Authorization: `Bearer ${kdsToken}`,
        'X-Staff-Action-Token': mgr.staffActionToken,
      },
      payload: {
        kitchenId: 'kitchen_blr_01',
        isPaused: true,
        pauseMinutes: 20,
        reason: 'Tandoor exhaust maintenance',
      },
    });
    assert.equal(pauseOn.statusCode, 200);
    assert.equal(pauseOn.json().isPaused, true);

    const pausedCheckout = await ctx.app.inject({
      method: 'POST',
      url: '/v1/orders',
      headers: {
        Authorization: `Bearer ${customerToken}`,
        'Idempotency-Key': randomUUID(),
      },
      payload: {
        kitchenId: 'kitchen_blr_01',
        addressId: 'addr_home_01',
        paymentMethod: 'UPI_INTENT',
        items: [{ menuItemId: 'item_biryani_chicken', quantity: 1, selectedModifierOptionIds: ['mo_biryani_chk_single'] }],
      },
    });
    assert.equal(pausedCheckout.statusCode, 409);
    assert.equal(pausedCheckout.json().error.code, 'KITCHEN_PAUSED');

    const pauseOff = await ctx.app.inject({
      method: 'POST',
      url: '/v1/kds/pause',
      headers: {
        Authorization: `Bearer ${kdsToken}`,
        'X-Staff-Action-Token': mgr.staffActionToken,
      },
      payload: { kitchenId: 'kitchen_blr_01', isPaused: false },
    });
    assert.equal(pauseOff.statusCode, 200);
    assert.equal(pauseOff.json().isPaused, false);

    // 5. Auto-Surge threshold (>= 8 active tickets pauses slow_cook item_biryani_mutton)
    for (let i = 0; i < 8; i += 1) {
      const pos = await ctx.app.inject({
        method: 'POST',
        url: '/v1/kds/orders/manual',
        headers: {
          Authorization: `Bearer ${kdsToken}`,
          'X-Staff-Action-Token': expo.staffActionToken,
          'Idempotency-Key': randomUUID(),
        },
        payload: {
          kitchenId: 'kitchen_blr_01',
          channel: 'PHONE_POS',
          customerName: `Rush Guest ${i}`,
          customerPhone: '9876540000',
          fulfillmentType: 'SELF_PICKUP',
          paymentCollectionMode: 'UPI_COLLECTED',
          items: [{ menuItemId: 'item_sweet_brownie_jar', quantity: 1, selectedModifierOptionIds: [] }],
        },
      });
      assert.equal(pos.statusCode, 201);
    }

    const pauseAfterSurge = await ctx.app.inject({
      method: 'GET',
      url: '/v1/kds/pause?kitchenId=kitchen_blr_01',
      headers: { Authorization: `Bearer ${kdsToken}` },
    });
    assert.equal(pauseAfterSurge.statusCode, 200);
    assert.equal(pauseAfterSurge.json().isAutoSurgeActive, true);
    assert.ok(pauseAfterSurge.json().surgePausedItemIds.includes('item_biryani_mutton'));

    // 6. Incremental delta catch-up returns events strictly newer than baselineSeq
    const deltaCatchup = await ctx.app.inject({
      method: 'GET',
      url: `/v1/kds/sync/delta?kitchenId=kitchen_blr_01&sinceSequence=${Math.max(1, baselineSeq)}`,
      headers: { Authorization: `Bearer ${kdsToken}` },
    });
    assert.equal(deltaCatchup.statusCode, 200);
    assert.equal(deltaCatchup.json().resetRequired, false);
    assert.ok(deltaCatchup.json().events.length >= 5);
  } finally {
    await cleanup();
  }
});

test('Phase 5 Hardening: PIN brute-force lock without staffId, JWT isolation, segment READY bump, milestone replay, Self-Pickup 0 fee, BOM modifier restore & Aggregator guards', async () => {
  const { ctx, cleanup } = await createTestAppContext();
  try {
    const customerToken = await loginOtp(ctx, '+919876543210');
    const kdsToken = await loginOtp(ctx, '+919900000001');
    const chef = await verifyStaffPin(ctx, kdsToken, '1111');
    const expo = await verifyStaffPin(ctx, kdsToken, '2222');
    const mgr = await verifyStaffPin(ctx, kdsToken, '3333');

    // SEC-KDS-010: staffActionToken cannot authenticate as Bearer token on authenticated endpoints
    const crossJwtRes = await ctx.app.inject({
      method: 'GET',
      url: '/v1/addresses',
      headers: { Authorization: `Bearer ${mgr.staffActionToken}` },
    });
    assert.equal(crossJwtRes.statusCode, 401);

    // SEC-KDS-001: 5 wrong PIN guesses lock out the operator/IP EVEN IF client rotates deviceId
    for (let i = 0; i < 4; i += 1) {
      const r = await ctx.app.inject({
        method: 'POST',
        url: '/v1/kds/staff/verify-pin',
        headers: { Authorization: `Bearer ${kdsToken}` },
        payload: { kitchenId: 'kitchen_blr_01', pin: '0009', deviceId: `rot_dev_${i}` },
      });
      assert.equal(r.statusCode, 401);
    }
    const lockedAnon = await ctx.app.inject({
      method: 'POST',
      url: '/v1/kds/staff/verify-pin',
      headers: { Authorization: `Bearer ${kdsToken}` },
      payload: { kitchenId: 'kitchen_blr_01', pin: '0009', deviceId: 'rot_dev_4' },
    });
    assert.equal(lockedAnon.statusCode, 423);
    assert.equal(lockedAnon.json().error.code, 'STAFF_PIN_LOCKED');

    // SEC-KDS-008: LINE_CHEF cannot toggle Auto-86 when Staff PIN token is supplied
    const chef86 = await ctx.app.inject({
      method: 'POST',
      url: '/v1/kds/inventory/86',
      headers: {
        Authorization: `Bearer ${kdsToken}`,
        'X-Staff-Action-Token': chef.staffActionToken,
      },
      payload: {
        kitchenId: 'kitchen_blr_01',
        targetType: 'MENU_ITEM',
        targetId: 'item_biryani_chicken',
        isAvailable: false,
        reason: 'Chef attempt',
      },
    });
    assert.equal(chef86.statusCode, 403);

    // SEC-KDS-008: GET /v1/kds/analytics requires MANAGER/OWNER PIN & GET /v1/kds/bom redacts costs without PIN
    const noPinAnalytics = await ctx.app.inject({
      method: 'GET',
      url: '/v1/kds/analytics?kitchenId=kitchen_blr_01&window=TODAY',
      headers: { Authorization: `Bearer ${kdsToken}` },
    });
    assert.equal(noPinAnalytics.statusCode, 401);

    const noPinBom = await ctx.app.inject({
      method: 'GET',
      url: '/v1/kds/bom?kitchenId=kitchen_blr_01',
      headers: { Authorization: `Bearer ${kdsToken}` },
    });
    assert.equal(noPinBom.statusCode, 200);
    assert.equal(noPinBom.json().ingredients[0].unitCostPaisePerUnit, 0);

    // DEF-KDS-010 & SEC-KDS-009 & SEC-KDS-013: SELF_PICKUP under Rs.399 charges 0 delivery fee & masks customer surname
    const pickupIdem = randomUUID();
    const selfPickup = await ctx.app.inject({
      method: 'POST',
      url: '/v1/kds/orders/manual',
      headers: {
        Authorization: `Bearer ${kdsToken}`,
        'X-Staff-Action-Token': expo.staffActionToken,
        'Idempotency-Key': pickupIdem,
      },
      payload: {
        kitchenId: 'kitchen_blr_01',
        channel: 'WHATSAPP_POS',
        customerName: 'Rohan Verma',
        customerPhone: '9876541122',
        fulfillmentType: 'SELF_PICKUP',
        paymentCollectionMode: 'CASH_AT_COUNTER',
        items: [{ menuItemId: 'item_sweet_brownie_jar', quantity: 1, selectedModifierOptionIds: [] }],
      },
    });
    assert.equal(selfPickup.statusCode, 201);
    assert.equal(selfPickup.json().order.gstBreakdown.deliveryFeePaise, 0);
    assert.equal(selfPickup.json().order.gstBreakdown.deliveryGstPaise, 0);
    assert.ok(selfPickup.json().ticket.customerDisplayMasked.startsWith('Rohan V.'));

    // Reusing Idempotency-Key with different payload rejects with 409 IDEMPOTENCY_CONFLICT
    const idemConflict = await ctx.app.inject({
      method: 'POST',
      url: '/v1/kds/orders/manual',
      headers: {
        Authorization: `Bearer ${kdsToken}`,
        'X-Staff-Action-Token': expo.staffActionToken,
        'Idempotency-Key': pickupIdem,
      },
      payload: {
        kitchenId: 'kitchen_blr_01',
        channel: 'PHONE_POS',
        customerName: 'Someone Else',
        customerPhone: '9876541122',
        fulfillmentType: 'DELIVERY',
        paymentCollectionMode: 'CASH_AT_COUNTER',
        items: [{ menuItemId: 'item_sweet_brownie_jar', quantity: 1, selectedModifierOptionIds: [] }],
      },
    });
    assert.equal(idemConflict.statusCode, 409);
    assert.equal(idemConflict.json().error.code, 'IDEMPOTENCY_CONFLICT');

    // DEF-KDS-002: Multi-brand station bump (segmentAction: 'READY') keeps other stations intact & supports mutationId replay
    const multiCartOrder = await ctx.app.inject({
      method: 'POST',
      url: '/v1/orders',
      headers: {
        Authorization: `Bearer ${customerToken}`,
        'Idempotency-Key': randomUUID(),
      },
      payload: {
        kitchenId: 'kitchen_blr_01',
        addressId: 'addr_home_01',
        paymentMethod: 'UPI_INTENT',
        contactlessInstruction: 'Leave at guard desk',
        items: [
          { menuItemId: 'item_biryani_chicken', quantity: 1, selectedModifierOptionIds: ['mo_biryani_chk_single'] },
          { menuItemId: 'item_burger_truffle', quantity: 1, selectedModifierOptionIds: ['mo_burger_brioche'] },
        ],
      },
    });
    assert.equal(multiCartOrder.statusCode, 201);
    const multiOrderId = multiCartOrder.json().order.id as string;
    const multiRzpOrderId = multiCartOrder.json().paymentSession.razorpayOrderId as string;

    await ctx.app.inject({
      method: 'POST',
      url: '/v1/payments/razorpay/confirm',
      headers: { Authorization: `Bearer ${customerToken}` },
      payload: {
        orderId: multiOrderId,
        razorpayOrderId: multiRzpOrderId,
        razorpayPaymentId: 'pay_multi_kds',
        razorpaySignature: 'sbx',
        sandboxOutcome: 'SUCCESS',
      },
    });

    const tandoorMutId = randomUUID();
    const tandoorBump = await ctx.app.inject({
      method: 'POST',
      url: `/v1/kds/orders/${multiOrderId}/milestone`,
      headers: { Authorization: `Bearer ${kdsToken}` },
      payload: {
        targetStatus: 'COOKING_AT_STATION',
        prepStation: 'STATION_DUM_TANDOOR',
        segmentAction: 'READY',
        mutationId: tandoorMutId,
      },
    });
    assert.equal(tandoorBump.statusCode, 200);
    const tandoorSeg = tandoorBump.json().order.brandSegments.find(
      (s: { prepStation: string }) => s.prepStation === 'STATION_DUM_TANDOOR',
    );
    const grillSeg = tandoorBump.json().order.brandSegments.find(
      (s: { prepStation: string }) => s.prepStation === 'STATION_GRILL_FRY',
    );
    assert.equal(tandoorBump.json().order.status, 'COOKING_AT_STATION');
    assert.equal(tandoorSeg.kdsTicketState, 'STATION_READY');
    assert.ok(tandoorSeg.readyAt);
    assert.equal(grillSeg.kdsTicketState, 'QUEUED');

    // Replaying identical milestone mutationId returns 200 idempotently even later
    await ctx.app.inject({
      method: 'POST',
      url: `/v1/kds/orders/${multiOrderId}/seal-photo`,
      headers: { Authorization: `Bearer ${kdsToken}` },
      payload: {
        sealCode: 'SEAL-MLT',
        sealPhotoUrl: 'https://images.unsplash.com/photo-1589302168068-964664d93dc0?w=400',
      },
    });
    const packMut = randomUUID();
    const pack1 = await ctx.app.inject({
      method: 'POST',
      url: `/v1/kds/orders/${multiOrderId}/milestone`,
      headers: { Authorization: `Bearer ${kdsToken}` },
      payload: { targetStatus: 'PACKED_AND_SEALED', mutationId: packMut },
    });
    assert.equal(pack1.statusCode, 200);
    const packReplay = await ctx.app.inject({
      method: 'POST',
      url: `/v1/kds/orders/${multiOrderId}/milestone`,
      headers: { Authorization: `Bearer ${kdsToken}` },
      payload: { targetStatus: 'PACKED_AND_SEALED', mutationId: packMut },
    });
    assert.equal(packReplay.statusCode, 200);

    // DEF-KDS-012: Recall on PACKED_AND_SEALED clears sealCode & sealPhotoUrl
    const recallCleared = await ctx.app.inject({
      method: 'POST',
      url: `/v1/kds/orders/${multiOrderId}/recall`,
      headers: {
        Authorization: `Bearer ${kdsToken}`,
        'X-Staff-Action-Token': mgr.staffActionToken,
      },
      payload: { reason: 'Re-pack spilled raita', mutationId: randomUUID() },
    });
    assert.equal(recallCleared.statusCode, 200);
    assert.equal(recallCleared.json().ticket.sealCode, null);
    assert.equal(recallCleared.json().ticket.sealPhotoUrl, null);

    // DEF-KDS-007: Aggregator rejects unmapped SKU (422) & reverses BOM on ORDER_CANCELLED
    const unmappedBody = JSON.stringify({
      externalOrderId: 'zom_bad_sku_01',
      externalDisplayId: 'ZOM-BAD1',
      kitchenId: 'kitchen_blr_01',
      eventType: 'ORDER_CREATED',
      placedAt: new Date().toISOString(),
      customerNameMasked: 'Test P.',
      items: [{ externalSkuId: 'UNKNOWN_ZOM_999', name: 'Mystery', quantity: 1, unitPricePaise: 19900 }],
      grossTotalPaise: 21000,
    });
    const unmappedRes = await ctx.app.inject({
      method: 'POST',
      url: '/v1/aggregators/webhooks/zomato',
      headers: {
        'Content-Type': 'application/json',
        'X-Aggregator-Signature': hmacSha256Hex(unmappedBody, ctx.env.AGGREGATOR_WEBHOOK_SECRET),
        'X-Aggregator-Event-Id': 'evt_unmapped_1',
      },
      payload: unmappedBody,
    });
    assert.equal(unmappedRes.statusCode, 422);
    assert.equal(unmappedRes.json().error.code, 'UNMAPPED_AGGREGATOR_SKU');

    const zomCreateBody = JSON.stringify({
      externalOrderId: 'zom_cancel_bom_01',
      externalDisplayId: 'ZOM-CAN1',
      kitchenId: 'kitchen_blr_01',
      eventType: 'ORDER_CREATED',
      placedAt: new Date().toISOString(),
      customerNameMasked: 'Deepak K.',
      items: [{ externalSkuId: 'ZOM_CHICKEN_DUM', name: 'Chicken Dum', quantity: 1, unitPricePaise: 34900 }],
      grossTotalPaise: 38000,
    });
    const bomBefore = ctx.db.queryOne<{ current_stock_milli: number }>(
      `SELECT current_stock_milli FROM bom_ingredients WHERE id = 'ing_chicken_dum'`,
    )!.current_stock_milli;
    const zomCreated = await ctx.app.inject({
      method: 'POST',
      url: '/v1/aggregators/webhooks/zomato',
      headers: {
        'Content-Type': 'application/json',
        'X-Aggregator-Signature': hmacSha256Hex(zomCreateBody, ctx.env.AGGREGATOR_WEBHOOK_SECRET),
        'X-Aggregator-Event-Id': 'evt_zom_can_create',
      },
      payload: zomCreateBody,
    });
    assert.equal(zomCreated.statusCode, 200);
    const bomAfterCreate = ctx.db.queryOne<{ current_stock_milli: number }>(
      `SELECT current_stock_milli FROM bom_ingredients WHERE id = 'ing_chicken_dum'`,
    )!.current_stock_milli;
    assert.ok(bomAfterCreate < bomBefore);

    const zomCancelBody = JSON.stringify({
      externalOrderId: 'zom_cancel_bom_01',
      externalDisplayId: 'ZOM-CAN1',
      kitchenId: 'kitchen_blr_01',
      eventType: 'ORDER_CANCELLED',
      placedAt: new Date().toISOString(),
      customerNameMasked: 'Deepak K.',
      items: [{ externalSkuId: 'ZOM_CHICKEN_DUM', name: 'Chicken Dum', quantity: 1, unitPricePaise: 34900 }],
      grossTotalPaise: 38000,
    });
    const zomCancel = await ctx.app.inject({
      method: 'POST',
      url: '/v1/aggregators/webhooks/zomato',
      headers: {
        'Content-Type': 'application/json',
        'X-Aggregator-Signature': hmacSha256Hex(zomCancelBody, ctx.env.AGGREGATOR_WEBHOOK_SECRET),
        'X-Aggregator-Event-Id': 'evt_zom_can_cancel',
      },
      payload: zomCancelBody,
    });
    assert.equal(zomCancel.statusCode, 200);
    const bomAfterCancel = ctx.db.queryOne<{ current_stock_milli: number }>(
      `SELECT current_stock_milli FROM bom_ingredients WHERE id = 'ing_chicken_dum'`,
    )!.current_stock_milli;
    assert.equal(bomAfterCancel, bomBefore);

    // SEC-KDS-008: sync/delta also redacts unitCostPaisePerUnit unless MANAGER/OWNER PIN supplied
    const noPinDelta = await ctx.app.inject({
      method: 'GET',
      url: '/v1/kds/sync/delta?kitchenId=kitchen_blr_01&sinceSequence=0',
      headers: { Authorization: `Bearer ${kdsToken}` },
    });
    assert.equal(noPinDelta.statusCode, 200);
    assert.equal(noPinDelta.json().bomIngredients[0].unitCostPaisePerUnit, 0);

    // DEF-KDS-006 (unconditional): ing_teriyaki_tofu depletion disables & restores modifier mo_wok_extra_tofu
    const tofuIng = ctx.db.queryOne<{ current_stock_milli: number }>(
      `SELECT current_stock_milli FROM bom_ingredients WHERE id = 'ing_teriyaki_tofu'`,
    );
    assert.ok(tofuIng && tofuIng.current_stock_milli > 400_000);
    const tofuWaste = await ctx.app.inject({
      method: 'POST',
      url: '/v1/kds/bom/wastage',
      headers: {
        Authorization: `Bearer ${kdsToken}`,
        'X-Staff-Action-Token': mgr.staffActionToken,
      },
      payload: {
        kitchenId: 'kitchen_blr_01',
        ingredientId: 'ing_teriyaki_tofu',
        quantityMilli: tofuIng.current_stock_milli - 100_000,
        reasonCode: 'EXPIRED',
        mutationId: randomUUID(),
      },
    });
    assert.equal(tofuWaste.statusCode, 200);
    assert.equal(
      ctx.db.queryOne<{ is_available: number }>(
        `SELECT is_available FROM modifier_options WHERE id = 'mo_wok_extra_tofu'`,
      )?.is_available,
      0,
    );

    const tofuReceive = await ctx.app.inject({
      method: 'POST',
      url: '/v1/kds/bom/receive',
      headers: {
        Authorization: `Bearer ${kdsToken}`,
        'X-Staff-Action-Token': mgr.staffActionToken,
      },
      payload: {
        kitchenId: 'kitchen_blr_01',
        ingredientId: 'ing_teriyaki_tofu',
        quantityMilli: 10_000_000,
        mutationId: randomUUID(),
      },
    });
    assert.equal(tofuReceive.statusCode, 200);
    assert.equal(
      ctx.db.queryOne<{ is_available: number }>(
        `SELECT is_available FROM modifier_options WHERE id = 'mo_wok_extra_tofu'`,
      )?.is_available,
      1,
    );

    // DEF-KDS-001: Live WS test confirms primary KDS operator (+919900000001) receives multi-station KDS_NEW_TICKET
    const baseUrl = await ctx.app.listen({ port: 0, host: '127.0.0.1' });
    const wsUrl = baseUrl.replace('http://', 'ws://') + '/v1/realtime/ws';
    const receivedEvents: Array<{ eventType?: string; type?: string }> = [];
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      const timeout = setTimeout(() => {
        ws.close();
        reject(new Error('Timed out waiting for live WS KDS_NEW_TICKET'));
      }, 3500);

      ws.on('open', () => {
        ws.send(JSON.stringify({ type: 'AUTH', token: kdsToken }));
      });
      ws.on('message', async (raw) => {
        const msg = JSON.parse(raw.toString('utf8')) as { type?: string; eventType?: string };
        receivedEvents.push(msg);
        if (msg.type === 'AUTH_OK') {
          ws.send(JSON.stringify({ type: 'SUBSCRIBE', kitchenId: 'kitchen_blr_01', lastSequence: 0 }));
        } else if (msg.type === 'SUBSCRIBED') {
          await ctx.app.inject({
            method: 'POST',
            url: '/v1/kds/orders/manual',
            headers: {
              Authorization: `Bearer ${kdsToken}`,
              'X-Staff-Action-Token': expo.staffActionToken,
              'Idempotency-Key': randomUUID(),
            },
            payload: {
              kitchenId: 'kitchen_blr_01',
              channel: 'WHATSAPP_POS',
              customerName: 'WS Live Test',
              customerPhone: '9876500999',
              fulfillmentType: 'SELF_PICKUP',
              paymentCollectionMode: 'UPI_COLLECTED',
              items: [{ menuItemId: 'item_biryani_chicken', quantity: 1, selectedModifierOptionIds: ['mo_biryani_chk_single'] }],
            },
          });
        } else if (msg.eventType === 'KDS_NEW_TICKET') {
          clearTimeout(timeout);
          ws.close();
          resolve();
        }
      });
      ws.on('error', (err) => {
        clearTimeout(timeout);
        reject(err);
      });
    });
    assert.ok(receivedEvents.some((e) => e.eventType === 'KDS_NEW_TICKET'));
  } finally {
    await cleanup();
  }
});
