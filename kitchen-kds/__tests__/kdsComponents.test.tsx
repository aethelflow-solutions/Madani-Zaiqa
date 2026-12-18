import type { KdsStationTicketDTO } from '@kitchenroof/shared-contracts';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import * as RN from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ExpoDispatchModal } from '../src/components/ExpoDispatchModal';
import { TicketCard } from '../src/components/TicketCard';
import { StationKdsScreen } from '../src/screens/StationKdsScreen';
import { useKdsStore } from '../src/state/kdsStore';
import { KDS_DARK_PALETTE } from '../src/theme/kdsTokens';

const INITIAL_METRICS = {
  frame: { x: 0, y: 0, width: 1024, height: 768 },
  insets: { top: 24, left: 0, right: 0, bottom: 24 },
};

function TestWrapper({ children }: { children: React.ReactNode }) {
  return <SafeAreaProvider initialMetrics={INITIAL_METRICS}>{children}</SafeAreaProvider>;
}

const sampleTicket: KdsStationTicketDTO = {
  orderId: 'ord_ui_1',
  orderNumber: 'ZOM-4812',
  kitchenId: 'kitchen_blr_01',
  status: 'COOKING_AT_STATION',
  fireAt: null,
  holdStatus: 'NONE',
  kdsTicketState: 'IN_PREP',
  customerDisplayMasked: 'Kabir M. (ZOMATO)',
  contactlessInstruction: null,
  sealCode: null,
  sealPhotoUrl: null,
  deliveryOtpVerified: false,
  channel: 'ZOMATO',
  rackSlot: 'H-2',
  isGeofenceHotFired: true,
  createdAt: new Date(Date.now() - 120_000).toISOString(),
  estimatedDeliveryAt: null,
  brandSegments: [
    {
      id: 'obg_ui_1',
      brandId: 'brand_biryani',
      brandSlug: 'nizam-dum-house',
      brandName: "Nizam's Dum House",
      brandAccentHex: '#B45309',
      prepStation: 'STATION_DUM_TANDOOR',
      kdsTicketState: 'IN_PREP',
      brandSubtotalPaise: 69800,
      stationEtaMinutes: 14,
      startedAt: null,
      readyAt: null,
      items: [
        {
          id: 'oi_ui_1',
          menuItemId: 'item_biryani_chicken',
          brandId: 'brand_biryani',
          name: 'Hyderabadi Chicken Dum Biryani',
          fssaiMark: 'NON_VEG',
          quantity: 2,
          selectedModifiers: [{ optionId: 'mo_1', name: 'Jumbo Handi', priceDeltaPaise: 16000 }],
          comboTitle: 'Royal Feast Meal',
          unitPricePaise: 34900,
          lineTotalPaise: 69800,
          specialInstructions: 'Extra roasted onions',
        },
      ],
    },
  ],
};

describe('Kitchen KDS Tablet Components & Screens', () => {
  beforeEach(() => {
    useKdsStore.setState({
      tickets: [sampleTicket],
      activeStation: 'ALL',
      rackSlots: [
        {
          slotCode: 'H-1',
          kitchenId: 'kitchen_blr_01',
          zoneType: 'HEATED',
          occupiedOrderId: null,
          occupiedOrderNumber: null,
          assignedAt: null,
        },
      ],
    });
  });

  it('renders TicketCard with channel badge, Rack slot, Hot-Fire indicator, modifiers, and invokes callbacks', async () => {
    const onOpenExpo = jest.fn();
    const onPrintKot = jest.fn();

    await render(
      <TestWrapper>
        <TicketCard
          ticket={sampleTicket}
          palette={KDS_DARK_PALETTE}
          activeStation="ALL"
          nowMs={Date.now()}
          onStartOrBump={jest.fn()}
          onPrintKot={onPrintKot}
          onRecall={jest.fn()}
          onOpenExpo={onOpenExpo}
          onFireEarly={jest.fn()}
        />
      </TestWrapper>,
    );

    expect(screen.getByText('#ZOM-4812')).toBeTruthy();
    expect(screen.getByText('ZOMATO')).toBeTruthy();
    expect(screen.getByText('RACK H-2')).toBeTruthy();
    expect(screen.getByText('◈ HOT FIRE')).toBeTruthy();
    expect(screen.getByText(/Hyderabadi Chicken Dum Biryani/)).toBeTruthy();
    expect(screen.getByText('+ Jumbo Handi')).toBeTruthy();
    expect(screen.getByText('NOTE: Extra roasted onions')).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('OPEN EXPO & SEAL order ZOM-4812'));
    expect(onOpenExpo).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByLabelText('Print 80mm KOT for ZOM-4812'));
    expect(onPrintKot).toHaveBeenCalledTimes(1);
  });

  it('renders StationKdsScreen in 1024dp tablet mode with station tabs, All-Day Prep Counter sidebar, and voice bar', async () => {
    const prevWin = RN.Dimensions.get('window');
    await act(async () => {
      RN.Dimensions.set({
        window: { width: 1024, height: 768, scale: 2, fontScale: 1 },
        screen: { width: 1024, height: 768, scale: 2, fontScale: 1 },
      });
    });
    try {
      await render(
        <TestWrapper>
          <StationKdsScreen palette={KDS_DARK_PALETTE} />
        </TestWrapper>,
      );

      expect(screen.getByText('All Stations')).toBeTruthy();
      expect(screen.getByText('ALL-DAY PREP COUNTER')).toBeTruthy();
      expect(screen.getByText('2x')).toBeTruthy();
      expect(screen.getByText('#ZOM-4812')).toBeTruthy();
      expect(screen.getByLabelText('Toggle hands-free voice commands')).toBeTruthy();
    } finally {
      await act(async () => {
        RN.Dimensions.set({ window: prevWin, screen: prevWin });
      });
    }
  });

  it('renders ExpoDispatchModal checklist and geofence hot-fire banner', async () => {
    await render(
      <TestWrapper>
        <ExpoDispatchModal
          ticket={sampleTicket}
          palette={KDS_DARK_PALETTE}
          onClose={jest.fn()}
        />
      </TestWrapper>,
    );

    expect(screen.getByText(/Expo Assembly & Handover/)).toBeTruthy();
    expect(screen.getByText(/RIDER IN 2–3 MIN GEOFENCE/)).toBeTruthy();
    expect(screen.getByText(/PACKAGING CHECKLIST/)).toBeTruthy();
    expect(screen.getByText(/MARK PACKED & SEALED/)).toBeTruthy();
  });
});
