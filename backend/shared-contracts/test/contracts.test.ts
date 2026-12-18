import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AggregatorWebhookPayloadSchema,
  BomWastageBodySchema,
  calculateGstBreakdown,
  CartQuoteRequestSchema,
  CreatePrintJobBodySchema,
  formatIndianPhoneDisplay,
  formatInrPaise,
  KdsStationTicketDTOSchema,
  maskIndianPhone,
  normalizeIndianPhone,
  RealtimeEventEnvelopeSchema,
  StaffPinAuthRequestSchema,
} from '@kitchenroof/shared-contracts';

test('normalizeIndianPhone handles valid and invalid Indian numbers', () => {
  assert.equal(normalizeIndianPhone('9876543210'), '+919876543210');
  assert.equal(normalizeIndianPhone('+91 98765-43210'), '+919876543210');
  assert.equal(normalizeIndianPhone('09876543210'), '+919876543210');
  assert.equal(normalizeIndianPhone('5876543210'), null);
  assert.equal(normalizeIndianPhone('12345'), null);
  assert.equal(formatIndianPhoneDisplay('+919876543210'), '+91 98765 43210');
  assert.equal(maskIndianPhone('+919876543210'), '••••3210');
});

test('formatInrPaise formats Indian rupee groupings accurately', () => {
  assert.equal(formatInrPaise(124900), '₹1,249');
  assert.equal(formatInrPaise(124950), '₹1,249.50');
  assert.equal(formatInrPaise(14900, { includeSign: true }), '+₹149');
  assert.equal(formatInrPaise(-8000), '-₹80');
});

test('calculateGstBreakdown enforces GST splits and two-bucket wallet caps', () => {
  const breakdown = calculateGstBreakdown({
    foodSubtotalPaise: 60000,
    couponDiscountPaise: 10000,
    distinctBrandCount: 2,
    distanceKm: 4.5,
    applyWallet: true,
    availableRefundCreditPaise: 15000,
    availableLoyaltyCoinPaise: 25000,
  });

  assert.equal(breakdown.taxableFoodPaise, 50000);
  assert.equal(breakdown.foodGstPaise, 2500);
  assert.equal(breakdown.cgstFoodPaise + breakdown.sgstFoodPaise, 2500);
  assert.equal(breakdown.packagingFeePaise, 3000);
  assert.equal(breakdown.packagingGstPaise, 540);
  assert.equal(breakdown.deliveryFeePaise, 0);
  assert.equal(breakdown.grandTotalBeforeWalletPaise, 56040);
  assert.equal(breakdown.walletRefundCreditUsedPaise, 15000);
  assert.equal(breakdown.walletLoyaltyCoinUsedPaise, 12500);
  assert.equal(breakdown.walletAppliedPaise, 27500);
  assert.equal(breakdown.grandTotalPaise, 28540);
});

test('CartQuoteRequestSchema rejects negative quantities and parses valid payloads', () => {
  const valid = CartQuoteRequestSchema.safeParse({
    kitchenId: 'kitchen_blr_01',
    items: [{ menuItemId: 'item_biryani_01', quantity: 2, selectedModifierOptionIds: ['mod_1'] }],
  });
  assert.equal(valid.success, true);

  const invalid = CartQuoteRequestSchema.safeParse({
    kitchenId: 'kitchen_blr_01',
    items: [{ menuItemId: 'item_biryani_01', quantity: 0 }],
  });
  assert.equal(invalid.success, false);
});

test('RealtimeEventEnvelopeSchema validates INVENTORY_86_UPDATED discriminated event', () => {
  const parsed = RealtimeEventEnvelopeSchema.safeParse({
    eventId: 'evt_1',
    occurredAt: '2026-12-17T18:00:00.000Z',
    kitchenId: 'kitchen_blr_01',
    sequence: 12,
    correlationId: 'cor_1',
    eventType: 'INVENTORY_86_UPDATED',
    payload: {
      targetType: 'MENU_ITEM',
      targetId: 'item_1',
      affectedMenuItemIds: ['item_1'],
      affectedModifierOptionIds: [],
      isAvailable: false,
      reason: 'Ingredient out of stock',
      auto86UpdatedAt: '2026-12-17T18:00:00.000Z',
    },
  });
  assert.equal(parsed.success, true);
});

test('Prompt 2 KDS & Operations contracts validate aggregator, print, PIN, BOM, and ticket defaults', () => {
  const pin = StaffPinAuthRequestSchema.safeParse({ kitchenId: 'kitchen_blr_01', pin: '4829' });
  assert.equal(pin.success, true);

  const badPin = StaffPinAuthRequestSchema.safeParse({ kitchenId: 'kitchen_blr_01', pin: '12' });
  assert.equal(badPin.success, false);

  const ticket = KdsStationTicketDTOSchema.parse({
    orderId: 'ord_1',
    orderNumber: 'KR-1001',
    kitchenId: 'kitchen_blr_01',
    status: 'ORDER_ACCEPTED',
    fireAt: null,
    holdStatus: 'NONE',
    kdsTicketState: 'QUEUED',
    customerDisplayMasked: 'Aarav S. (••••3210)',
    contactlessInstruction: null,
    sealCode: null,
    sealPhotoUrl: null,
    deliveryOtpVerified: false,
    brandSegments: [],
    createdAt: '2026-12-18T00:00:00.000Z',
    estimatedDeliveryAt: null,
  });
  assert.equal(ticket.channel, 'D2C');
  assert.equal(ticket.isGeofenceHotFired, false);
  assert.deepEqual(ticket.packagingChecklist, []);

  const agg = AggregatorWebhookPayloadSchema.safeParse({
    externalOrderId: 'zom_9911',
    externalDisplayId: 'ZOM-9911',
    eventType: 'ORDER_CREATED',
    placedAt: '2026-12-18T00:00:00.000Z',
    customerNameMasked: 'Rohan K.',
    items: [{ externalSkuId: 'ZOM_CHICKEN_DUM', name: 'Chicken Dum Biryani', quantity: 1, unitPricePaise: 34900 }],
    grossTotalPaise: 34900,
  });
  assert.equal(agg.success, true);

  const job = CreatePrintJobBodySchema.parse({
    kitchenId: 'kitchen_blr_01',
    orderId: 'ord_1',
    printerId: 'prt_kot_01',
    jobType: 'KOT_80MM',
  });
  assert.equal(job.printAttemptGeneration, 1);

  const wastage = BomWastageBodySchema.safeParse({
    kitchenId: 'kitchen_blr_01',
    ingredientId: 'ing_chicken',
    quantityMilli: 250000,
    reasonCode: 'BURNT',
  });
  assert.equal(wastage.success, true);

  const bomEvt = RealtimeEventEnvelopeSchema.safeParse({
    eventId: 'evt_bom_1',
    occurredAt: '2026-12-18T00:00:00.000Z',
    kitchenId: 'kitchen_blr_01',
    sequence: 44,
    correlationId: 'cor_bom_1',
    eventType: 'BOM_STOCK_UPDATED',
    payload: {
      kitchenId: 'kitchen_blr_01',
      ingredientId: 'ing_chicken',
      ingredientKey: 'MARINATED_CHICKEN',
      name: 'Marinated Biryani Chicken',
      previousStockMilli: 500000,
      newStockMilli: 0,
      auto86ThresholdMilli: 50000,
      movementType: 'ORDER_DEDUCT',
      auto86Triggered: true,
      updatedAt: '2026-12-18T00:00:00.000Z',
    },
  });
  assert.equal(bomEvt.success, true);
});
