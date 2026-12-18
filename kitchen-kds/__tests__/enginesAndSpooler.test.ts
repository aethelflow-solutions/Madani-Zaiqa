import type { BomIngredient, KdsPrinterConfig, KdsStationTicketDTO } from '@kitchenroof/shared-contracts';
import {
  buildPrintJobKey,
  dispatchIdempotentKotPrint,
  resolvePrintAttemptGeneration,
} from '../src/db/printSpooler';
import {
  InMemoryKdsLocalRepository,
  JsiSqliteKdsLocalRepository,
} from '../src/db/repository';
import {
  areAllChecklistItemsVerified,
  buildStationProgress,
  resolvePackagingChecklist,
  toggleChecklistItem,
} from '../src/engines/expoChecklist';
import { computeCrossBrandBatches } from '../src/engines/batching';
import { formatMilliUnits, getBomStockHealth } from '../src/engines/bomEngine';
import { computeAllDayPrepCounts } from '../src/engines/prepCounter';
import { parseKitchenVoiceCommand } from '../src/engines/voiceParser';
import { buildBrandSticker58mmPayload, buildKot80mmPayload } from '../src/native/EscPosBuilder';

function makeTicket(overrides: Partial<KdsStationTicketDTO> & { orderId: string; orderNumber: string }): KdsStationTicketDTO {
  return {
    kitchenId: 'kitchen_blr_01',
    status: 'COOKING_AT_STATION',
    fireAt: null,
    holdStatus: 'NONE',
    kdsTicketState: 'IN_PREP',
    customerDisplayMasked: 'Aarav S. (••••3210)',
    contactlessInstruction: null,
    sealCode: null,
    sealPhotoUrl: null,
    deliveryOtpVerified: false,
    channel: 'D2C',
    createdAt: new Date().toISOString(),
    estimatedDeliveryAt: null,
    brandSegments: [
      {
        id: `seg_${overrides.orderId}`,
        brandId: 'brand_burgers',
        brandSlug: 'smash-and-stack',
        brandName: 'Smash & Stack',
        brandAccentHex: '#C83E2B',
        prepStation: 'STATION_GRILL_FRY',
        kdsTicketState: 'IN_PREP',
        brandSubtotalPaise: 25800,
        stationEtaMinutes: 14,
        startedAt: null,
        readyAt: null,
        items: [
          {
            id: `oi_${overrides.orderId}`,
            menuItemId: 'item_burger_peri_fries',
            brandId: 'brand_burgers',
            name: 'Peri-Peri Crinkle Fries',
            fssaiMark: 'VEG',
            quantity: 2,
            selectedModifiers: [],
            comboTitle: null,
            unitPricePaise: 12900,
            lineTotalPaise: 25800,
            specialInstructions: null,
          },
        ],
      },
    ],
    ...overrides,
  };
}

describe('Kitchen KDS Pure Engines, Offline SQLite Repo & Idempotent ESC/POS Spooler', () => {
  it('groups identical items into Cross-Brand Smart Batch while isolating allergy special instructions', () => {
    const t1 = makeTicket({ orderId: 'ord_1', orderNumber: 'KR-102' });
    const t2 = makeTicket({
      orderId: 'ord_2',
      orderNumber: 'ZOM-105',
      channel: 'ZOMATO',
      brandSegments: [
        {
          id: 'seg_2',
          brandId: 'brand_asian',
          brandSlug: 'wok-and-flame',
          brandName: 'Wok & Flame',
          brandAccentHex: '#0D9488',
          prepStation: 'STATION_GRILL_FRY',
          kdsTicketState: 'QUEUED',
          brandSubtotalPaise: 38700,
          stationEtaMinutes: 14,
          startedAt: null,
          readyAt: null,
          items: [
            {
              id: 'oi_2',
              menuItemId: 'item_burger_peri_fries',
              brandId: 'brand_asian',
              name: 'Peri-Peri Crinkle Fries',
              fssaiMark: 'VEG',
              quantity: 3,
              selectedModifiers: [],
              comboTitle: null,
              unitPricePaise: 12900,
              lineTotalPaise: 38700,
              specialInstructions: null,
            },
            {
              id: 'oi_2_allergy',
              menuItemId: 'item_burger_peri_fries',
              brandId: 'brand_asian',
              name: 'Peri-Peri Crinkle Fries',
              fssaiMark: 'VEG',
              quantity: 1,
              selectedModifiers: [],
              comboTitle: null,
              unitPricePaise: 12900,
              lineTotalPaise: 12900,
              specialInstructions: 'NO SALT - ALLERGY',
            },
          ],
        },
      ],
    });

    const batches = computeCrossBrandBatches([t1, t2], 'STATION_GRILL_FRY');
    expect(batches).toHaveLength(1);
    expect(batches[0]?.totalQuantity).toBe(5);
    expect(batches[0]?.orderRefs).toHaveLength(2);

    const prep = computeAllDayPrepCounts([t1, t2], 'STATION_GRILL_FRY');
    expect(prep[0]?.totalQuantity).toBe(6);
    expect(prep[0]?.orderCount).toBe(2);
  });

  it('builds sanitized 80mm KOT and 58mm Seal Sticker ESC/POS payloads and enforces printJobKey idempotency', async () => {
    const repo = new InMemoryKdsLocalRepository();
    const ticket = makeTicket({ orderId: 'ord_p1', orderNumber: 'ZOM-901', isGeofenceHotFired: true });
    const printer: KdsPrinterConfig = {
      id: 'prt_1',
      kitchenId: 'kitchen_blr_01',
      name: 'Backup Sim',
      role: 'BACKUP_KOT',
      prepStation: 'STATION_GRILL_FRY',
      transport: 'SIMULATOR',
      ipAddress: '127.0.0.1',
      tcpPort: 9100,
      bluetoothMac: null,
      paperWidthMm: 80,
      isDefault: true,
      isEnabled: true,
      lastProbeStatus: 'ONLINE',
      lastProbedAt: null,
    };

    const kot = buildKot80mmPayload({ ticket, stationLabel: 'Fryer & Smash' });
    expect(kot.bytes[0]).toBe(0x1b);
    expect(kot.previewText).toContain('HOT FIRE');

    const sticker = buildBrandSticker58mmPayload({
      ticket,
      brandName: 'Smash & Stack',
      bagIndex: 1,
      totalBags: 1,
      sealCode: 'SEAL-0901',
    });
    expect(sticker.previewText).toContain('SEAL: SEAL-0901');

    const r1 = await dispatchIdempotentKotPrint({
      repo,
      ticket,
      printer,
      jobType: 'KOT_80MM',
      printAttemptGeneration: 1,
    });
    expect(r1.skippedDuplicate).toBe(false);
    expect(r1.job.status).toBe('PRINTED');

    // Same printJobKey MUST skip duplicate print
    const rDup = await dispatchIdempotentKotPrint({
      repo,
      ticket,
      printer,
      jobType: 'KOT_80MM',
      printAttemptGeneration: 1,
    });
    expect(rDup.skippedDuplicate).toBe(true);
    expect(rDup.job.printJobKey).toBe(buildPrintJobKey({
      orderId: 'ord_p1',
      printerId: 'prt_1',
      jobType: 'KOT_80MM',
      printAttemptGeneration: 1,
    }));

    // Explicit reprint generation=2 executes cleanly
    const r2 = await dispatchIdempotentKotPrint({
      repo,
      ticket,
      printer,
      jobType: 'KOT_80MM',
      printAttemptGeneration: 2,
    });
    expect(r2.skippedDuplicate).toBe(false);
  });

  it('parses kitchen voice commands and evaluates integer milliUnits BOM health cleanly', () => {
    expect(parseKitchenVoiceCommand('Bump order #KR-4812')).toEqual({
      type: 'BUMP_ORDER',
      orderRef: 'KR-4812',
    });
    expect(parseKitchenVoiceCommand('Recall last order')).toEqual({ type: 'RECALL_LAST' });
    expect(parseKitchenVoiceCommand('86 Chicken Tikka')).toEqual({
      type: 'AUTO_86_ITEM',
      itemNameQuery: 'Chicken Tikka',
      available: false,
    });
    expect(parseKitchenVoiceCommand('Show fryer station')).toEqual({
      type: 'SWITCH_STATION',
      station: 'STATION_GRILL_FRY',
    });

    const ing: BomIngredient = {
      id: 'ing_1',
      kitchenId: 'kitchen_blr_01',
      skuCode: 'CHK-1',
      name: 'Chicken',
      unit: 'G',
      currentStockMilli: 450_000,
      auto86ThresholdMilli: 500_000,
      reorderLevelMilli: 1_500_000,
      unitCostPaisePerUnit: 32,
      barcodeEan: '8901234560011',
      linkedIngredientKey: 'dum_chicken',
      isAuto86Triggered: true,
      updatedAt: new Date().toISOString(),
    };
    expect(formatMilliUnits(ing.currentStockMilli, 'G')).toBe('450 g');
    expect(formatMilliUnits(2_500_000, 'G')).toBe('2.5 kg');
    expect(getBomStockHealth(ing)).toBe('OUT_86');
  });

  it('preserves local pending mutations over stale server sync until cleared', () => {
    const repo = new InMemoryKdsLocalRepository();
    const localTicket = makeTicket({ orderId: 'ord_lock', orderNumber: 'KR-777', status: 'PACKED_AND_SEALED' });
    repo.markTicketLocalState(localTicket, true);

    const staleServer = makeTicket({ orderId: 'ord_lock', orderNumber: 'KR-777', status: 'ORDER_ACCEPTED' });
    repo.upsertTickets([staleServer], true);

    expect(repo.getTickets('kitchen_blr_01')[0]?.status).toBe('PACKED_AND_SEALED');

    repo.clearPendingTicketFlags('ord_lock');
    repo.upsertTickets([staleServer], true);
    expect(repo.getTickets('kitchen_blr_01')[0]?.status).toBe('ORDER_ACCEPTED');
  });

  it('reuses exact printJobKey generation on FAILED retry, prints 1..N 58mm multi-brand stickers, and prunes zombies', async () => {
    const repo = new InMemoryKdsLocalRepository();
    const multiTicket = makeTicket({
      orderId: 'ord_mb_1',
      orderNumber: 'KR-909',
      brandSegments: [
        makeTicket({ orderId: 'x', orderNumber: 'x' }).brandSegments[0]!,
        {
          ...makeTicket({ orderId: 'y', orderNumber: 'y' }).brandSegments[0]!,
          id: 'seg_2',
          brandId: 'brand_biryani',
          brandName: 'Dum Biryani Co',
          prepStation: 'STATION_DUM_TANDOOR',
        },
      ],
    });

    repo.enqueueOrGetPrintJob({
      printJobKey: 'ord_mb_1:prt_kds:KOT_80MM:1',
      orderId: 'ord_mb_1',
      printerId: 'prt_kds',
      jobType: 'KOT_80MM',
      printAttemptGeneration: 1,
      status: 'FAILED',
      attempts: 1,
      payloadBase64: 'AAA=',
      lastError: 'PAPER_OUT',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    const retryGen = resolvePrintAttemptGeneration({
      localJobs: repo.listPrintJobs(),
      orderId: 'ord_mb_1',
      printerId: 'prt_kds',
      jobType: 'KOT_80MM',
      isExplicitReprint: true,
    });
    expect(retryGen).toBe(1);

    const stickerRes = await dispatchIdempotentKotPrint({
      repo,
      ticket: multiTicket,
      printer: {
        id: 'prt_stk',
        kitchenId: 'kitchen_blr_01',
        name: 'Expo 58mm BT',
        role: 'EXPO_STICKER',
        prepStation: 'STATION_PACKING',
        transport: 'SIMULATOR',
        ipAddress: null,
        tcpPort: 9100,
        bluetoothMac: null,
        paperWidthMm: 58,
        isDefault: true,
        isEnabled: true,
        lastProbeStatus: 'ONLINE',
        lastProbedAt: null,
      },
      jobType: 'BRAND_STICKER_58MM',
      sealCode: 'SEAL-909',
    });
    expect(stickerRes.previewText).toContain('BAG 1/2');
    expect(stickerRes.previewText).toContain('BAG 2/2');

    // Prune delivered tickets absent from active server delta while keeping pending ones
    const pendingOrd = makeTicket({ orderId: 'ord_pend', orderNumber: 'KR-P1' });
    repo.markTicketLocalState(pendingOrd, true);
    const zombieOrd = makeTicket({ orderId: 'ord_dead', orderNumber: 'KR-D1', status: 'DELIVERED' });
    repo.markTicketLocalState(zombieOrd, false);
    repo.pruneTicketsNotIn('kitchen_blr_01', []);
    expect(repo.getTickets('kitchen_blr_01').map((t) => t.orderId)).toEqual(['ord_pend']);

    // Expo packaging checklist toggle & station progress
    const progress = buildStationProgress(multiTicket);
    expect(progress.length).toBe(2);
    const list = resolvePackagingChecklist(multiTicket);
    expect(areAllChecklistItemsVerified(list)).toBe(false);
    const toggled = toggleChecklistItem(list, list[0]!.id, 'stf_expo_01');
    expect(toggled[0]!.isChecked).toBe(true);
    const bothChecked = list[1] ? toggleChecklistItem(toggled, list[1].id, 'stf_expo_01') : toggled;
    expect(areAllChecklistItemsVerified(bothChecked)).toBe(true);

    // Exercise JsiSqliteKdsLocalRepository DDL + seq_order + prune SQL directly
    const calls: string[] = [];
    const jsi = new JsiSqliteKdsLocalRepository({
      executeSync: (sql) => {
        calls.push(sql.trim());
        return { rows: [] };
      },
    });
    jsi.enqueueMutation({
      mutationId: 'm_sql_1',
      orderId: 'ord_sql_1',
      actionType: 'MILESTONE:COOKING_AT_STATION',
      endpoint: '/v1/kds/orders/ord_sql_1/milestone',
      method: 'POST',
      bodyJson: '{}',
      status: 'PENDING',
      retryCount: 0,
      lastError: null,
      createdAt: new Date().toISOString(),
    });
    jsi.pruneTicketsNotIn('kitchen_blr_01', ['ord_sql_1']);
    expect(calls.some((c) => c.includes('CREATE TABLE IF NOT EXISTS local_kds_tickets'))).toBe(true);
    expect(calls.some((c) => c.includes('INSERT OR IGNORE INTO pending_mutations'))).toBe(true);
    expect(calls.some((c) => c.includes('DELETE FROM local_kds_tickets'))).toBe(true);
  });
});
