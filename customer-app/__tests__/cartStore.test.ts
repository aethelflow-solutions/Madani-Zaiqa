import type { MenuItem } from '@kitchenroof/shared-contracts';
import {
  buildMenuItemSnapshot,
  computeCartSummary,
  getCartLineKey,
  useCartStore,
} from '../src/state/cartStore';

const sampleBiryani: MenuItem = {
  id: 'item_biryani_chicken',
  kitchenId: 'kitchen_blr_01',
  brandId: 'brand_biryani',
  brandSlug: 'nizam-dum-house',
  brandName: "Nizam's Dum House",
  categoryId: 'cat_biryani_dum',
  slug: 'hyderabadi-chicken-dum-biryani',
  name: 'Hyderabadi Chicken Dum Biryani',
  description: 'Saffron dum biryani',
  imageUrl: 'https://example.com/biryani.jpg',
  basePricePaise: 34_900,
  fssaiMark: 'NON_VEG',
  dietaryTags: ['NON_VEG', 'HALAL'],
  spiceLevel: 'MEDIUM',
  allergens: ['DAIRY'],
  macros: { caloriesKcal: 680, proteinGrams: 34, carbsGrams: 74, fatGrams: 24, servingSizeLabel: '450g' },
  prepMinutes: 14,
  ingredientKey: 'basmati_chicken',
  isBestseller: true,
  isLowTicketAddon: false,
  isAvailable: true,
  auto86Reason: null,
  auto86UpdatedAt: null,
  modifierGroups: [],
  comboOffer: {
    id: 'combo_biryani_chk',
    menuItemId: 'item_biryani_chicken',
    title: 'Make it a Royal Meal',
    subtitle: '+ Raita + Drink',
    includedSideName: 'Raita',
    includedDrinkName: 'Thums Up',
    bundlePriceDeltaPaise: 9_900,
    standaloneTotalPaise: 14_000,
    savingsPaise: 4_100,
    isAvailable: true,
    auto86Reason: null,
    auto86UpdatedAt: null,
  },
};

const sampleBrownie: MenuItem = {
  ...sampleBiryani,
  id: 'item_sweet_brownie_jar',
  brandId: 'brand_desserts',
  brandSlug: 'sweet-vault',
  brandName: 'Sweet Vault',
  name: 'Molten Belgian Brownie Jar',
  basePricePaise: 14_900,
  fssaiMark: 'EGG',
  comboOffer: null,
};

describe('cartStore multi-brand cart state & Auto-86 recovery', () => {
  beforeEach(() => {
    useCartStore.getState().clearCart();
  });

  it('tracks multiple virtual brands in one cart and computes combined totals', () => {
    const store = useCartStore.getState();
    store.addItem(
      {
        menuItemId: sampleBiryani.id,
        quantity: 1,
        selectedModifierOptionIds: [],
        comboUpgradeId: sampleBiryani.comboOffer!.id,
      },
      buildMenuItemSnapshot(sampleBiryani, [], sampleBiryani.comboOffer!.id),
    );
    store.addItem(
      {
        menuItemId: sampleBrownie.id,
        quantity: 2,
        selectedModifierOptionIds: [],
        comboUpgradeId: null,
      },
      buildMenuItemSnapshot(sampleBrownie, [], null),
    );

    const next = useCartStore.getState();
    const summary = computeCartSummary(next.items, next.itemSnapshots);
    expect(summary.brandCount).toBe(2);
    expect(summary.itemCount).toBe(3);
    // (34900 + 9900) + 2 * 14900 = 44800 + 29800 = 74600
    expect(summary.estimatedSubtotalPaise).toBe(74_600);
  });

  it('flags Auto-86 items in cart and swaps cleanly while preserving quantity', () => {
    const store = useCartStore.getState();
    store.addItem(
      { menuItemId: sampleBiryani.id, quantity: 2, selectedModifierOptionIds: [], comboUpgradeId: null },
      buildMenuItemSnapshot(sampleBiryani),
    );

    store.markMenuItemsAvailability([sampleBiryani.id], false);
    expect(useCartStore.getState().unavailableItemIds).toEqual([sampleBiryani.id]);

    store.swapAuto86Item(sampleBiryani.id, {
      menuItemId: sampleBrownie.id,
      snapshot: buildMenuItemSnapshot(sampleBrownie),
    });

    const after = useCartStore.getState();
    expect(after.unavailableItemIds).toEqual([]);
    expect(after.items).toHaveLength(1);
    expect(after.items[0]?.menuItemId).toBe(sampleBrownie.id);
    expect(after.items[0]?.quantity).toBe(2);
  });

  it('applies pending deep-link promo code once an item enters the cart', () => {
    const store = useCartStore.getState();
    store.setPendingPromoCode('feast20');
    store.addItem(
      { menuItemId: sampleBrownie.id, quantity: 1, selectedModifierOptionIds: [], comboUpgradeId: null },
      buildMenuItemSnapshot(sampleBrownie),
    );

    const next = useCartStore.getState();
    expect(next.selectedCouponCode).toBe('FEAST20');
    expect(next.autoApplyBestCoupon).toBe(false);
    expect(
      getCartLineKey({
        menuItemId: sampleBrownie.id,
        selectedModifierOptionIds: [],
        comboUpgradeId: null,
      }),
    ).toContain(sampleBrownie.id);
  });
});
