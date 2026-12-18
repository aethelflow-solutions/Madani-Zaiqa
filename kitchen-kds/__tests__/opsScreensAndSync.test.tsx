import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { BomIngredient, KdsAnalyticsSummary, MenuItem } from '@kitchenroof/shared-contracts';
import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import * as RN from 'react-native';
import { ManualPosModal } from '../src/components/ManualPosModal';
import { PrinterRecoverySheet } from '../src/components/PrinterRecoverySheet';
import { StaffPinModal } from '../src/components/StaffPinModal';
import { kdsLocalRepo } from '../src/db/repository';
import { BomInventoryScreen } from '../src/screens/BomInventoryScreen';
import { ManagerDashboardScreen } from '../src/screens/ManagerDashboardScreen';
import { useKdsAuthStore } from '../src/state/authStore';
import { useKdsStore } from '../src/state/kdsStore';
import { optimisticBumpTicket, syncKdsFullOrDelta } from '../src/sync/syncEngine';
import { KDS_DARK_PALETTE } from '../src/theme/kdsTokens';
import { act } from 'react';

const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

function Wrapper({ children }: { children: React.ReactNode }) {
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

const sampleBom: BomIngredient[] = [
  {
    id: 'ing_chicken_dum',
    kitchenId: 'kitchen_blr_01',
    skuCode: 'CHK-DUM-01',
    name: 'Marinated Dum Chicken',
    unit: 'G',
    currentStockMilli: 4_500_000,
    auto86ThresholdMilli: 500_000,
    reorderLevelMilli: 1_500_000,
    unitCostPaisePerUnit: 32,
    barcodeEan: '8901234560011',
    linkedIngredientKey: 'dum_chicken',
    isAuto86Triggered: false,
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'ing_boiled_egg',
    kitchenId: 'kitchen_blr_01',
    skuCode: 'EGG-BL-01',
    name: 'Boiled Eggs',
    unit: 'PCS',
    currentStockMilli: 12_000,
    auto86ThresholdMilli: 0,
    reorderLevelMilli: 10_000,
    unitCostPaisePerUnit: 900,
    barcodeEan: '8901234560035',
    linkedIngredientKey: 'boiled_egg',
    isAuto86Triggered: false,
    updatedAt: new Date().toISOString(),
  },
];

const sampleMenu: MenuItem[] = [
  {
    id: 'item_biryani_chicken',
    kitchenId: 'kitchen_blr_01',
    brandId: 'brand_biryani',
    brandName: 'Nizam Kettle Biryani',
    name: 'Hyderabadi Chicken Dum Biryani',
    description: 'Slow-cooked dum biryani',
    imageUrl: 'https://images.unsplash.com/photo-1589302168068-964664d93dc0?w=400',
    basePricePaise: 34900,
    fssaiMark: 'NON_VEG',
    spiceLevel: 'MEDIUM',
    dietaryTags: ['HIGH_PROTEIN', 'HALAL'],
    allergens: ['DAIRY'],
    macros: { caloriesKcal: 620, proteinGrams: 34, carbsGrams: 58, fatGrams: 22, servingSizeLabel: '450g' },
    brandSlug: 'nizam-kettle-biryani',
    categoryId: 'cat_biryani',
    slug: 'hyderabadi-chicken-dum-biryani',
    prepMinutes: 18,
    ingredientKey: 'dum_chicken',
    isBestseller: true,
    isLowTicketAddon: false,
    slowCook: false,
    holdForRiderArrival: false,
    isAvailable: true,
    auto86Reason: null,
    auto86UpdatedAt: null,
    modifierGroups: [],
    comboOffer: null,
  },
];

const sampleAnalytics: KdsAnalyticsSummary = {
  kitchenId: 'kitchen_blr_01',
  windowLabel: 'TODAY',
  generatedAt: new Date().toISOString(),
  kpis: {
    activeQueueCount: 4,
    avgKotToStartSeconds: 32,
    p95KotToStartSeconds: 65,
    avgCookTimeSeconds: 420,
    avgReadyToPickupWaitSeconds: 95,
    orderAccuracyPct: 99.2,
    foodCostPct: 28.4,
    totalOrdersCount: 42,
    slaBreachCount: 1,
  },
  stationBottlenecks: [],
  brandProfitability: [
    {
      brandId: 'brand_biryani',
      brandName: 'Nizam Kettle Biryani',
      orderCount: 24,
      grossRevenuePaise: 1200000,
      discountPaise: 50000,
      aggregatorCommissionPaise: null,
      bomCogsPaise: 333500,
      wastageCostPaise: 23000,
      netContributionPaise: null,
      foodCostPct: 31,
    },
  ],
  demandForecast: {
    modelMode: 'HEURISTIC_ML_READY',
    modelLabel: 'Heuristic Velocity Baseline',
    horizonHours: 4,
    generatedAt: new Date().toISOString(),
    hourlyBuckets: [],
  },
};

describe('KDS Operational Screens, Barcode PCS Fix, Offline PIN & Printer Recovery', () => {
  beforeEach(() => {
    useKdsStore.setState({
      kitchenId: 'kitchen_blr_01',
      bomIngredients: sampleBom,
      menuItems: sampleMenu,
      analytics: sampleAnalytics,
      printers: [
        {
          id: 'prt_1',
          kitchenId: 'kitchen_blr_01',
          name: 'Tandoor 80mm KOT',
          role: 'STATION_KOT',
          prepStation: 'STATION_DUM_TANDOOR',
          transport: 'LAN_TCP_9100',
          ipAddress: '192.168.1.51',
          tcpPort: 9100,
          bluetoothMac: null,
          paperWidthMm: 80,
          isDefault: true,
          isEnabled: true,
          lastProbeStatus: 'PAPER_OUT',
          lastProbedAt: new Date().toISOString(),
        },
      ],
    });
  });

  it('resolves PCS barcode label accurately without KG 1000x unit mismatch in BomInventoryScreen', async () => {
    await render(
      <Wrapper>
        <BomInventoryScreen palette={KDS_DARK_PALETTE} />
      </Wrapper>,
    );

    expect(screen.getByText(/Marinated Dum Chicken/)).toBeTruthy();
    expect(screen.getByText(/RECEIVE \+5 KG/)).toBeTruthy();

    await fireEvent.changeText(
      screen.getByPlaceholderText('EAN Barcode (e.g. 8901234560011)'),
      '8901234560035',
    );
    expect(screen.getByText('RECEIVE +5 PCS')).toBeTruthy();
  });

  it('renders ManagerDashboardScreen without hardcoded production PIN hints and renders KPIs', async () => {
    useKdsAuthStore.setState({ staffSession: null });
    const prevFetch = globalThis.fetch;
    globalThis.fetch = jest.fn(async (url: string) => ({
      ok: true,
      status: 200,
      json: async () => {
        if (url.includes('/analytics')) return sampleAnalytics;
        if (url.includes('/printers')) return { printers: useKdsStore.getState().printers, recentJobs: [] };
        if (url.includes('/pause')) return useKdsStore.getState().pauseState;
        return {};
      },
    })) as unknown as typeof fetch;
    const view = await render(
      <Wrapper>
        <ManagerDashboardScreen palette={KDS_DARK_PALETTE} />
      </Wrapper>,
    );
    try {
      expect(screen.getByText(/LIVE BOTTLENECK KPIs/)).toBeTruthy();
      expect(screen.getByText('28.4%')).toBeTruthy();
      expect(screen.getByText(/Verify Owner PIN to view/)).toBeTruthy();
      expect(screen.queryByText(/Verify Owner PIN \(9999\)/)).toBeNull();
    } finally {
      view.unmount();
      globalThis.fetch = prevFetch;
    }
  });

  it('renders ManualPosModal brand filter, dish picker, and SELF_PICKUP toggle', async () => {
    await render(
      <Wrapper>
        <ManualPosModal visible palette={KDS_DARK_PALETTE} onClose={jest.fn()} />
      </Wrapper>,
    );

    expect(screen.getByText(/Manual WhatsApp \/ Phone POS Intake/)).toBeTruthy();
    expect(screen.getByText('SELF_PICKUP')).toBeTruthy();
    expect(screen.getByText(/Hyderabadi Chicken Dum Biryani/)).toBeTruthy();
  });

  it('supports offline cached Staff PIN fallback unlock when API network is down', async () => {
    const onClose = jest.fn();
    useKdsAuthStore.setState({ staffSession: null, offlinePinRecords: [] });
    useKdsAuthStore.getState().setStaffSession(
      {
        staffId: 'stf_mgr_01',
        staffName: 'Manager Vikram',
        role: 'MANAGER',
        assignedStation: null,
        kitchenId: 'kitchen_blr_01',
        staffActionToken: 'tok_online',
        expiresAtMs: Date.now() + 900_000,
      },
      '3333',
    );
    useKdsAuthStore.getState().clearStaffSession();

    const fetchMock = jest.fn(async () => {
      throw new Error('Network unreachable');
    });
    const prevFetch = globalThis.fetch;
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    try {
      await render(
        <Wrapper>
          <StaffPinModal visible palette={KDS_DARK_PALETTE} onClose={onClose} />
        </Wrapper>,
      );

      for (const digit of ['3', '3', '3', '3', 'OK']) {
        await fireEvent.press(screen.getByLabelText(`PIN key ${digit}`));
      }
      expect(useKdsAuthStore.getState().staffSession?.role).toBe('MANAGER');
      expect(useKdsAuthStore.getState().staffSession?.offlineMode).toBe(true);
      expect(onClose).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.fetch = prevFetch;
    }
  });

  it('renders PrinterRecoverySheet with failed print job and same-key retry controls', async () => {
    kdsLocalRepo.enqueueOrGetPrintJob({
      printJobKey: 'ord_fail_1:prt_1:KOT_80MM:1',
      orderId: 'ord_fail_1',
      printerId: 'prt_1',
      jobType: 'KOT_80MM',
      printAttemptGeneration: 1,
      status: 'FAILED',
      attempts: 1,
      payloadBase64: 'AAA=',
      lastError: 'PAPER_OUT',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    useKdsStore.getState().refreshLocalQueues();

    await render(
      <Wrapper>
        <PrinterRecoverySheet visible palette={KDS_DARK_PALETTE} onClose={jest.fn()} />
      </Wrapper>,
    );

    expect(screen.getByText(/Thermal Printer Recovery/)).toBeTruthy();
    expect(screen.getAllByText(/PAPER_OUT/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('RETRY SAME KEY')).toBeTruthy();
  });

  it('exposes responsive 4-tab Phone Portrait layout cleanly under 600dp width', async () => {
    const prev = RN.Dimensions.get('window');
    useKdsAuthStore.setState({ accessToken: 'tok_phone_test' });
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const App = require('../src/App').default as React.ComponentType;
    await act(async () => {
      RN.Dimensions.set({
        window: { width: 390, height: 844, scale: 3, fontScale: 1 },
        screen: { width: 390, height: 844, scale: 3, fontScale: 1 },
      });
    });
    const prevFetch = globalThis.fetch;
    globalThis.fetch = jest.fn(async () => ({
      ok: false,
      status: 503,
      json: async () => ({ error: { code: 'INTERNAL_ERROR', message: 'Offline', statusCode: 503 } }),
    })) as unknown as typeof fetch;
    const view = await render(<App />);
    try {
      expect(screen.getByTestId('phone-bottom-nav')).toBeTruthy();
    } finally {
      view.unmount();
      globalThis.fetch = prevFetch;
      await act(async () => {
        RN.Dimensions.set({ window: prev, screen: prev });
      });
    }
  });

  it('syncEngine handles 409 conflict surfacing, segmentAction READY bump, and delta event replay', async () => {
    useKdsAuthStore.setState({ accessToken: 'tok_sync_test', staffSession: null });
    const baseTicket = {
      orderId: 'ord_sync_1',
      orderNumber: 'KR-SYNC1',
      kitchenId: 'kitchen_blr_01',
      status: 'ORDER_ACCEPTED' as const,
      fireAt: null,
      holdStatus: 'NONE' as const,
      kdsTicketState: 'QUEUED' as const,
      customerDisplayMasked: 'Ananya S. (••••4411)',
      contactlessInstruction: null,
      sealCode: null,
      sealPhotoUrl: null,
      deliveryOtpVerified: false,
      channel: 'D2C' as const,
      createdAt: new Date().toISOString(),
      estimatedDeliveryAt: null,
      brandSegments: [
        {
          id: 'seg_sync_1',
          brandId: 'brand_biryani',
          brandSlug: 'nizam-kettle-biryani',
          brandName: 'Nizam Kettle Biryani',
          brandAccentHex: '#EA580C',
          prepStation: 'STATION_DUM_TANDOOR' as const,
          kdsTicketState: 'QUEUED' as const,
          brandSubtotalPaise: 34900,
          stationEtaMinutes: 18,
          startedAt: null,
          readyAt: null,
          items: [],
        },
      ],
    };

    const prevFetch = globalThis.fetch;
    globalThis.fetch = jest.fn(async (url: string) => {
      if (url.includes('/milestone')) {
        return {
          ok: false,
          status: 409,
          json: async () => ({
            error: {
              code: 'SEAL_PHOTO_REQUIRED',
              message: 'Tamper-proof seal photo required.',
              statusCode: 409,
            },
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          currentSequence: 42,
          resetRequired: false,
          tickets: [],
          bomIngredients: sampleBom,
          rackSlots: [],
          pauseState: useKdsStore.getState().pauseState,
          events: [
            {
              eventId: 'evt_86_sync',
              occurredAt: new Date().toISOString(),
              kitchenId: 'kitchen_blr_01',
              sequence: 42,
              correlationId: 'cor_1',
              eventType: 'INVENTORY_86_UPDATED',
              payload: {
                targetType: 'MENU_ITEM',
                targetId: 'item_biryani_chicken',
                affectedMenuItemIds: ['item_biryani_chicken'],
                affectedModifierOptionIds: [],
                affectedComboIds: [],
                isAvailable: false,
                reason: 'BOM depleted',
                auto86UpdatedAt: new Date().toISOString(),
              },
            },
          ],
        }),
      };
    }) as unknown as typeof fetch;

    try {
      const bumpRes = await optimisticBumpTicket({
        ticket: baseTicket,
        targetStatus: 'PACKED_AND_SEALED',
      });
      expect(bumpRes.ok).toBe(false);
      expect(bumpRes.errorCode).toBe('SEAL_PHOTO_REQUIRED');

      await syncKdsFullOrDelta('kitchen_blr_01');
      expect(useKdsStore.getState().lastSequence).toBe(42);
      expect(useKdsStore.getState().menuItems[0]?.isAvailable).toBe(false);
    } finally {
      globalThis.fetch = prevFetch;
    }
  });
});
