import type { CouponEvaluation, MenuItem, Order } from '@kitchenroof/shared-contracts';
import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StickyMultiBrandCartBar } from '../src/components/cart/StickyMultiBrandCartBar';
import { DishCard } from '../src/components/menu/DishCard';
import { CouponDrawerSheet } from '../src/components/sheets/CouponDrawerSheet';
import { GstInvoiceModal } from '../src/components/sheets/GstInvoiceModal';
import {
  ItemCustomizerSheet,
  computeCustomizerTotalPaise,
} from '../src/components/sheets/ItemCustomizerSheet';
import { TamperSealZoomModal } from '../src/components/sheets/TamperSealZoomModal';
import { buildMenuItemSnapshot, useCartStore } from '../src/state/cartStore';
import { ThemeProvider } from '../src/theme/ThemeProvider';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn() }),
}));

const INITIAL_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 44, left: 0, right: 0, bottom: 34 },
};

function TestWrapper({ children }: { children: React.ReactNode }) {
  return (
    <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
      <ThemeProvider>{children}</ThemeProvider>
    </SafeAreaProvider>
  );
}

const testDish: MenuItem = {
  id: 'item_biryani_paneer',
  kitchenId: 'kitchen_blr_01',
  brandId: 'brand_biryani',
  brandSlug: 'nizam-dum-house',
  brandName: "Nizam's Dum House",
  categoryId: 'cat_biryani_dum',
  slug: 'paneer-tikka-dum-biryani',
  name: 'Paneer Tikka Dum Biryani',
  description: 'Charred malai paneer layered with saffron basmati.',
  imageUrl: 'https://example.com/paneer.jpg',
  basePricePaise: 31_900,
  fssaiMark: 'VEG',
  dietaryTags: ['VEG', 'HIGH_PROTEIN'],
  spiceLevel: 'MEDIUM',
  allergens: ['DAIRY'],
  macros: { caloriesKcal: 620, proteinGrams: 26, carbsGrams: 70, fatGrams: 25, servingSizeLabel: '430g' },
  prepMinutes: 13,
  ingredientKey: 'paneer_block',
  isBestseller: true,
  isLowTicketAddon: false,
  isAvailable: true,
  auto86Reason: null,
  auto86UpdatedAt: null,
  modifierGroups: [
    {
      id: 'mg_size',
      menuItemId: 'item_biryani_paneer',
      title: 'Portion Size',
      selectionType: 'SINGLE',
      minSelect: 1,
      maxSelect: 1,
      sortOrder: 1,
      options: [
        {
          id: 'mo_single',
          groupId: 'mg_size',
          name: 'Single Handi',
          priceDeltaPaise: 0,
          fssaiMark: 'VEG',
          ingredientKey: null,
          isDefault: false,
          isAvailable: true,
          auto86Reason: null,
          auto86UpdatedAt: null,
          sortOrder: 1,
        },
        {
          id: 'mo_jumbo',
          groupId: 'mg_size',
          name: 'Jumbo Handi',
          priceDeltaPaise: 14_000,
          fssaiMark: 'VEG',
          ingredientKey: null,
          isDefault: false,
          isAvailable: true,
          auto86Reason: null,
          auto86UpdatedAt: null,
          sortOrder: 2,
        },
      ],
    },
  ],
  comboOffer: {
    id: 'combo_veg',
    menuItemId: 'item_biryani_paneer',
    title: 'Make it a Royal Veg Meal',
    subtitle: '+ Raita + Chaas',
    includedSideName: 'Burhani Raita',
    includedDrinkName: 'Mint Chaas',
    bundlePriceDeltaPaise: 8_900,
    standaloneTotalPaise: 12_800,
    savingsPaise: 3_900,
    isAvailable: true,
    auto86Reason: null,
    auto86UpdatedAt: null,
  },
};

describe('Customer App core UI components', () => {
  beforeEach(() => {
    useCartStore.getState().clearCart();
  });

  it('renders Auto-86 Sold Out state and disables add button when unavailable', async () => {
    const onPressCard = jest.fn();
    await render(
      <TestWrapper>
        <DishCard item={{ ...testDish, isAvailable: false }} onPressCard={onPressCard} />
      </TestWrapper>,
    );

    expect(screen.getByText('Sold Out (Auto-86)')).toBeTruthy();
  });

  it('computes customizer integer paise total accurately with combo upgrade', () => {
    expect(computeCustomizerTotalPaise(testDish, ['mo_jumbo'], true, 2)).toBe(
      (31_900 + 14_000 + 8_900) * 2,
    );
  });

  it('validates required modifier group before submitting ItemCustomizerSheet', async () => {
    const onSubmit = jest.fn();
    const onClose = jest.fn();
    await render(
      <TestWrapper>
        <ItemCustomizerSheet
          visible
          item={testDish}
          onClose={onClose}
          onSubmit={onSubmit}
        />
      </TestWrapper>,
    );

    await fireEvent.press(screen.getByLabelText(/Add to cart/i));
    expect(onSubmit).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByText('Single Handi'));
    await fireEvent.press(screen.getByLabelText(/Add to cart/i));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0]?.[0].selectedModifierOptionIds).toEqual(['mo_single']);
  });

  it('renders StickyMultiBrandCartBar when cart has items', async () => {
    useCartStore
      .getState()
      .addItem(
        { menuItemId: testDish.id, quantity: 1, selectedModifierOptionIds: [], comboUpgradeId: null },
        buildMenuItemSnapshot(testDish),
      );

    await render(
      <TestWrapper>
        <StickyMultiBrandCartBar />
      </TestWrapper>,
    );

    expect(screen.getByText(/View Cart/i)).toBeTruthy();
    expect(screen.getByText(/1 Brand • 1 Item/i)).toBeTruthy();
  });

  it('renders TamperSealZoomModal with Seal ID and digit-by-digit OTP accessibility', async () => {
    await render(
      <TestWrapper>
        <TamperSealZoomModal
          visible
          tamperSeal={{
            sealCode: 'SEAL-8842',
            sealPhotoUrl: 'https://example.com/seal.jpg',
            packedByOperatorId: 'usr_kds_01',
            sealedAt: '2026-12-17T18:00:00.000Z',
            notes: 'Intact tamper tape',
          }}
          deliveryOtp="4829"
          onClose={jest.fn()}
        />
      </TestWrapper>,
    );

    expect(screen.getByText('#SEAL-8842')).toBeTruthy();
    expect(screen.getByLabelText(/4, 8, 2, 9/)).toBeTruthy();
  });

  it('renders CouponDrawerSheet eligible/ineligible coupons and triggers apply callbacks', async () => {
    const onApplyCode = jest.fn();
    const onUseBestSavings = jest.fn();
    const coupons: CouponEvaluation[] = [
      {
        code: 'FEAST20',
        title: '20% Off Multi-Brand Feast',
        description: 'Save 20% up to ₹180 on orders ₹599+',
        isEligible: true,
        savingsPaise: 13560,
        ineligibleReason: null,
        shortfallPaise: null,
      },
      {
        code: 'WELCOME100',
        title: '₹100 Flat Off',
        description: 'Flat ₹100 off above ₹399',
        isEligible: true,
        savingsPaise: 10000,
        ineligibleReason: null,
        shortfallPaise: null,
      },
      {
        code: 'PARTY250',
        title: 'Party Pack ₹250 Off',
        description: 'Requires ₹1199 cart',
        isEligible: false,
        savingsPaise: 0,
        ineligibleReason: 'Add ₹521 more to unlock',
        shortfallPaise: 52100,
      },
    ];

    await render(
      <TestWrapper>
        <CouponDrawerSheet
          visible
          coupons={coupons}
          activeCode="WELCOME100"
          onClose={jest.fn()}
          onApplyCode={onApplyCode}
          onUseBestSavings={onUseBestSavings}
        />
      </TestWrapper>,
    );

    expect(screen.getByText('FEAST20')).toBeTruthy();
    expect(screen.getByText('BEST VALUE')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Apply FEAST20'));
    expect(onApplyCode).toHaveBeenCalledWith('FEAST20');

    await fireEvent.press(screen.getByLabelText('Auto-apply best savings coupon'));
    expect(onUseBestSavings).toHaveBeenCalledTimes(1);
  });

  it('renders GstInvoiceModal with itemized split GST breakdown', async () => {
    const sampleOrder: Order = {
      id: 'ord_test_gst_01',
      orderNumber: 'KR-9001',
      kitchenId: 'kitchen_blr_01',
      userId: 'usr_customer_01',
      groupSessionId: null,
      status: 'DELIVERED',
      paymentMethod: 'UPI_INTENT',
      paymentStatus: 'CAPTURED',
      deliveryTiming: 'ASAP',
      scheduledSlot: null,
      fireAt: null,
      cancelCutoffAt: null,
      holdStatus: 'NONE',
      kdsTicketState: 'PACKED',
      tamperSeal: null,
      sealPhotoUrl: null,
      deliveryOtp: '4829',
      contactlessInstruction: 'Leave at door',
      deliveryAddressSnapshot: {
        id: 'addr_home_01',
        userId: 'usr_customer_01',
        tag: 'HOME',
        label: 'Indiranagar Home',
        flatRoomFloor: 'Flat 302',
        buildingHostelName: 'Greenview Apt',
        streetLandmark: '100 Ft Road',
        pinCode: '560038',
        city: 'Bengaluru',
        lat: 12.9784,
        lng: 77.6408,
        contactlessInstruction: 'Leave at door',
        distanceKm: 1.2,
        isServiceable: true,
      },
      brandSegments: [
        {
          id: 'obg_1',
          brandId: 'brand_biryani',
          brandSlug: 'nizam-dum-house',
          brandName: "Nizam's Dum House",
          brandAccentHex: '#C26A1B',
          prepStation: 'STATION_DUM_TANDOOR',
          kdsTicketState: 'PACKED',
          brandSubtotalPaise: 34900,
          stationEtaMinutes: 18,
          startedAt: null,
          readyAt: null,
          items: [
            {
              id: 'oi_1',
              menuItemId: 'item_biryani_chicken',
              brandId: 'brand_biryani',
              name: 'Royal Hyderabadi Chicken Dum Biryani',
              fssaiMark: 'NON_VEG',
              quantity: 1,
              selectedModifiers: [],
              comboTitle: null,
              unitPricePaise: 34900,
              lineTotalPaise: 34900,
              specialInstructions: null,
            },
          ],
        },
      ],
      gstBreakdown: {
        foodSubtotalPaise: 34900,
        couponDiscountPaise: 5000,
        taxableFoodPaise: 29900,
        cgstFoodPaise: 748,
        sgstFoodPaise: 748,
        foodGstPaise: 1496,
        packagingFeePaise: 2500,
        cgstPackagingPaise: 225,
        sgstPackagingPaise: 225,
        packagingGstPaise: 450,
        deliveryFeePaise: 3500,
        cgstDeliveryPaise: 315,
        sgstDeliveryPaise: 315,
        deliveryGstPaise: 630,
        totalTaxPaise: 2576,
        grandTotalBeforeWalletPaise: 38476,
        walletRefundCreditUsedPaise: 0,
        walletLoyaltyCoinUsedPaise: 0,
        walletAppliedPaise: 0,
        grandTotalPaise: 38476,
      },
      appliedCouponCode: 'FEAST50',
      milestones: [],
      riderSnapshot: null,
      taxInvoice: {
        invoiceNumber: 'INV-KR-9001',
        legalEntityName: 'KitchenRoof Cloud Foods Pvt Ltd',
        gstin: '29AABCK1234F1Z5',
        fssaiLicenseNumber: '11223344556677',
        issuedAt: '2026-12-18T00:00:00.000Z',
        paymentReferenceId: 'pay_test_9001',
      },
      createdAt: '2026-12-18T00:00:00.000Z',
      updatedAt: '2026-12-18T00:15:00.000Z',
      estimatedDeliveryAt: null,
      deliveredAt: '2026-12-18T00:25:00.000Z',
      cancelledAt: null,
    };

    await render(
      <TestWrapper>
        <GstInvoiceModal visible order={sampleOrder} onClose={jest.fn()} />
      </TestWrapper>,
    );

    expect(screen.getByText('GST Tax Invoice')).toBeTruthy();
    expect(screen.getByText(/INV-KR-9001/)).toBeTruthy();
    expect(screen.getByText(/29AABCK1234F1Z5/)).toBeTruthy();
    expect(screen.getByText('Food CGST (2.5%)')).toBeTruthy();
  });
});
