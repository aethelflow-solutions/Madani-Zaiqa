import type {
  CartItemInput,
  DeliveryTiming,
  FssaiMark,
  MenuItem,
} from '@kitchenroof/shared-contracts';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { API_CONFIG } from '../api/config';
import { mmkvStorage } from './storage';

export interface CartItemSnapshot {
  menuItemId: string;
  brandId: string;
  brandSlug: string;
  brandName: string;
  name: string;
  imageUrl: string;
  fssaiMark: FssaiMark;
  unitPricePaise: number;
  isAvailable: boolean;
  modifierNames?: string[];
  comboTitle?: string | null;
}

export interface CartReplacementInput {
  menuItemId: string;
  selectedModifierOptionIds?: string[];
  comboUpgradeId?: string | null;
  specialInstructions?: string | null;
  snapshot?: CartItemSnapshot;
}

export interface CartSummary {
  itemCount: number;
  brandCount: number;
  brandIds: string[];
  estimatedSubtotalPaise: number;
}

export function getCartLineKey(
  item: Pick<
    CartItemInput,
    'menuItemId' | 'selectedModifierOptionIds' | 'comboUpgradeId' | 'specialInstructions'
  >,
): string {
  const mods = [...(item.selectedModifierOptionIds ?? [])].sort().join(',');
  const combo = item.comboUpgradeId ?? '';
  const note = (item.specialInstructions ?? '').trim();
  return `${item.menuItemId}::${mods}::${combo}::${note}`;
}

export function buildMenuItemSnapshot(
  item: MenuItem,
  selectedModifierOptionIds: string[] = [],
  comboUpgradeId: string | null = null,
): CartItemSnapshot {
  const modifierNames: string[] = [];
  let modifierDeltaPaise = 0;

  for (const group of item.modifierGroups) {
    for (const option of group.options) {
      if (selectedModifierOptionIds.includes(option.id)) {
        modifierDeltaPaise += option.priceDeltaPaise;
        modifierNames.push(option.name);
      }
    }
  }

  const comboDeltaPaise =
    comboUpgradeId && item.comboOffer?.id === comboUpgradeId
      ? item.comboOffer.bundlePriceDeltaPaise
      : 0;

  return {
    menuItemId: item.id,
    brandId: item.brandId,
    brandSlug: item.brandSlug,
    brandName: item.brandName,
    name: item.name,
    imageUrl: item.imageUrl,
    fssaiMark: item.fssaiMark,
    unitPricePaise: item.basePricePaise + modifierDeltaPaise + comboDeltaPaise,
    isAvailable: item.isAvailable,
    modifierNames,
    comboTitle:
      comboUpgradeId && item.comboOffer?.id === comboUpgradeId ? item.comboOffer.title : null,
  };
}

export function computeCartSummary(
  items: CartItemInput[],
  itemSnapshots: Record<string, CartItemSnapshot>,
): CartSummary {
  let itemCount = 0;
  let estimatedSubtotalPaise = 0;
  const brandSet = new Set<string>();

  for (const line of items) {
    itemCount += line.quantity;
    const snap = itemSnapshots[line.menuItemId];
    if (snap) {
      brandSet.add(snap.brandId);
      estimatedSubtotalPaise += snap.unitPricePaise * line.quantity;
    }
  }

  return {
    itemCount,
    brandCount: brandSet.size,
    brandIds: Array.from(brandSet),
    estimatedSubtotalPaise,
  };
}

export interface CartStoreState {
  kitchenId: string;
  items: CartItemInput[];
  selectedCouponCode: string | null;
  autoApplyBestCoupon: boolean;
  applyWallet: boolean;
  addressId: string | null;
  deliveryTiming: DeliveryTiming;
  scheduledSlotId: string | null;
  groupSessionId: string | null;
  pendingPromoCode: string | null;
  itemSnapshots: Record<string, CartItemSnapshot>;
  unavailableItemIds: string[];
  isOffline: boolean;
  updatedAt: string;

  addItem: (item: CartItemInput, snapshot?: CartItemSnapshot) => void;
  incrementItem: (lineKey: string) => void;
  decrementItem: (lineKey: string) => void;
  removeLine: (lineKey: string) => void;
  removeByMenuItemId: (menuItemId: string) => void;
  swapAuto86Item: (oldMenuItemId: string, replacement: CartReplacementInput) => void;
  replaceAllItems: (
    items: CartItemInput[],
    snapshots?: Record<string, CartItemSnapshot>,
  ) => void;
  mergeItems: (
    items: CartItemInput[],
    snapshots?: Record<string, CartItemSnapshot>,
  ) => void;
  upsertSnapshots: (snapshots: Record<string, CartItemSnapshot>) => void;
  markMenuItemsAvailability: (affectedMenuItemIds: string[], isAvailable: boolean) => void;
  setQuoteUnavailableIds: (unavailableItemIds: string[]) => void;
  setCouponCode: (code: string | null, autoApplyBest?: boolean) => void;
  setPendingPromoCode: (code: string | null) => void;
  setApplyWallet: (apply: boolean) => void;
  setAddressId: (addressId: string | null) => void;
  setDeliveryTiming: (timing: DeliveryTiming, scheduledSlotId?: string | null) => void;
  setOffline: (offline: boolean) => void;
  clearCart: () => void;
}

const MAX_ITEM_QTY = 25;

export const useCartStore = create<CartStoreState>()(
  persist(
    (set, get) => ({
      kitchenId: API_CONFIG.kitchenId,
      items: [],
      selectedCouponCode: null,
      autoApplyBestCoupon: true,
      applyWallet: false,
      addressId: null,
      deliveryTiming: 'ASAP',
      scheduledSlotId: null,
      groupSessionId: null,
      pendingPromoCode: null,
      itemSnapshots: {},
      unavailableItemIds: [],
      isOffline: false,
      updatedAt: new Date().toISOString(),

      addItem: (item, snapshot) => {
        const normalized: CartItemInput = {
          menuItemId: item.menuItemId,
          quantity: Math.min(MAX_ITEM_QTY, Math.max(1, item.quantity)),
          selectedModifierOptionIds: [...(item.selectedModifierOptionIds ?? [])].sort(),
          comboUpgradeId: item.comboUpgradeId ?? null,
          specialInstructions: item.specialInstructions?.trim() || null,
        };
        const targetKey = getCartLineKey(normalized);

        set((state) => {
          const nextItems = [...state.items];
          const existingIdx = nextItems.findIndex((i) => getCartLineKey(i) === targetKey);
          if (existingIdx >= 0) {
            const existing = nextItems[existingIdx];
            if (existing) {
              nextItems[existingIdx] = {
                ...existing,
                quantity: Math.min(MAX_ITEM_QTY, existing.quantity + normalized.quantity),
              };
            }
          } else {
            nextItems.push(normalized);
          }

          const nextSnapshots = snapshot
            ? { ...state.itemSnapshots, [item.menuItemId]: snapshot }
            : state.itemSnapshots;

          const nextCoupon =
            state.pendingPromoCode && !state.selectedCouponCode
              ? state.pendingPromoCode
              : state.selectedCouponCode;

          return {
            items: nextItems,
            itemSnapshots: nextSnapshots,
            selectedCouponCode: nextCoupon,
            autoApplyBestCoupon:
              state.pendingPromoCode && !state.selectedCouponCode
                ? false
                : state.autoApplyBestCoupon,
            unavailableItemIds: state.unavailableItemIds.filter((id) => id !== item.menuItemId),
            updatedAt: new Date().toISOString(),
          };
        });
      },

      incrementItem: (lineKey) => {
        set((state) => ({
          items: state.items.map((item) =>
            getCartLineKey(item) === lineKey
              ? { ...item, quantity: Math.min(MAX_ITEM_QTY, item.quantity + 1) }
              : item,
          ),
          updatedAt: new Date().toISOString(),
        }));
      },

      decrementItem: (lineKey) => {
        set((state) => {
          const nextItems: CartItemInput[] = [];
          for (const item of state.items) {
            if (getCartLineKey(item) === lineKey) {
              if (item.quantity > 1) {
                nextItems.push({ ...item, quantity: item.quantity - 1 });
              }
            } else {
              nextItems.push(item);
            }
          }
          return {
            items: nextItems,
            updatedAt: new Date().toISOString(),
          };
        });
      },

      removeLine: (lineKey) => {
        set((state) => ({
          items: state.items.filter((item) => getCartLineKey(item) !== lineKey),
          updatedAt: new Date().toISOString(),
        }));
      },

      removeByMenuItemId: (menuItemId) => {
        set((state) => ({
          items: state.items.filter((item) => item.menuItemId !== menuItemId),
          unavailableItemIds: state.unavailableItemIds.filter((id) => id !== menuItemId),
          updatedAt: new Date().toISOString(),
        }));
      },

      swapAuto86Item: (oldMenuItemId, replacement) => {
        const currentItems = get().items;
        const removedQty = currentItems
          .filter((item) => item.menuItemId === oldMenuItemId)
          .reduce((acc, item) => acc + item.quantity, 0);

        const targetQty = Math.min(MAX_ITEM_QTY, Math.max(1, removedQty));

        set((state) => {
          const filtered = state.items.filter((item) => item.menuItemId !== oldMenuItemId);
          const nextReplacement: CartItemInput = {
            menuItemId: replacement.menuItemId,
            quantity: targetQty,
            selectedModifierOptionIds: [...(replacement.selectedModifierOptionIds ?? [])].sort(),
            comboUpgradeId: replacement.comboUpgradeId ?? null,
            specialInstructions: replacement.specialInstructions ?? null,
          };
          const replacementKey = getCartLineKey(nextReplacement);
          const existingIdx = filtered.findIndex((i) => getCartLineKey(i) === replacementKey);
          if (existingIdx >= 0) {
            const existing = filtered[existingIdx];
            if (existing) {
              filtered[existingIdx] = {
                ...existing,
                quantity: Math.min(MAX_ITEM_QTY, existing.quantity + targetQty),
              };
            }
          } else {
            filtered.push(nextReplacement);
          }

          const nextSnapshots = replacement.snapshot
            ? { ...state.itemSnapshots, [replacement.menuItemId]: replacement.snapshot }
            : state.itemSnapshots;

          return {
            items: filtered,
            itemSnapshots: nextSnapshots,
            unavailableItemIds: state.unavailableItemIds.filter((id) => id !== oldMenuItemId),
            updatedAt: new Date().toISOString(),
          };
        });
      },

      replaceAllItems: (items, snapshots) => {
        set((state) => ({
          items: items.map((item) => ({
            ...item,
            selectedModifierOptionIds: [...(item.selectedModifierOptionIds ?? [])].sort(),
            comboUpgradeId: item.comboUpgradeId ?? null,
          })),
          itemSnapshots: snapshots
            ? { ...state.itemSnapshots, ...snapshots }
            : state.itemSnapshots,
          unavailableItemIds: [],
          updatedAt: new Date().toISOString(),
        }));
      },

      mergeItems: (items, snapshots) => {
        for (const item of items) {
          get().addItem(item, snapshots?.[item.menuItemId]);
        }
      },

      upsertSnapshots: (snapshots) => {
        set((state) => ({
          itemSnapshots: { ...state.itemSnapshots, ...snapshots },
        }));
      },

      markMenuItemsAvailability: (affectedMenuItemIds, isAvailable) => {
        const affectedSet = new Set(affectedMenuItemIds);
        set((state) => {
          const nextSnapshots = { ...state.itemSnapshots };
          for (const id of affectedMenuItemIds) {
            const existing = nextSnapshots[id];
            if (existing) {
              nextSnapshots[id] = { ...existing, isAvailable };
            }
          }

          const nextUnavailable = new Set(state.unavailableItemIds);
          for (const id of affectedMenuItemIds) {
            if (isAvailable) {
              nextUnavailable.delete(id);
            } else if (state.items.some((line) => line.menuItemId === id)) {
              nextUnavailable.add(id);
            }
          }

          return {
            itemSnapshots: nextSnapshots,
            unavailableItemIds: Array.from(nextUnavailable).filter((id) =>
              state.items.some((line) => line.menuItemId === id) || affectedSet.has(id)
                ? !isAvailable || state.items.some((line) => line.menuItemId === id)
                : false,
            ),
          };
        });
      },

      setQuoteUnavailableIds: (unavailableItemIds) => {
        set({ unavailableItemIds });
      },

      setCouponCode: (code, autoApplyBest = false) => {
        set({
          selectedCouponCode: code ? code.trim().toUpperCase() : null,
          autoApplyBestCoupon: code ? autoApplyBest : true,
          pendingPromoCode: null,
          updatedAt: new Date().toISOString(),
        });
      },

      setPendingPromoCode: (code) => {
        const cleaned = code ? code.trim().toUpperCase() : null;
        set((state) => ({
          pendingPromoCode: cleaned,
          selectedCouponCode:
            cleaned && state.items.length > 0 ? cleaned : state.selectedCouponCode,
          autoApplyBestCoupon:
            cleaned && state.items.length > 0 ? false : state.autoApplyBestCoupon,
          updatedAt: new Date().toISOString(),
        }));
      },

      setApplyWallet: (apply) => {
        set({ applyWallet: apply, updatedAt: new Date().toISOString() });
      },

      setAddressId: (addressId) => {
        set({ addressId, updatedAt: new Date().toISOString() });
      },

      setDeliveryTiming: (deliveryTiming, scheduledSlotId = null) => {
        set({
          deliveryTiming,
          scheduledSlotId: deliveryTiming === 'SCHEDULED' ? scheduledSlotId : null,
          updatedAt: new Date().toISOString(),
        });
      },

      setOffline: (isOffline) => {
        if (get().isOffline !== isOffline) {
          set({ isOffline });
        }
      },

      clearCart: () => {
        set({
          items: [],
          selectedCouponCode: null,
          autoApplyBestCoupon: true,
          pendingPromoCode: null,
          unavailableItemIds: [],
          deliveryTiming: 'ASAP',
          scheduledSlotId: null,
          updatedAt: new Date().toISOString(),
        });
      },
    }),
    {
      name: 'kitchenroof-cart-v1',
      storage: createJSONStorage(() => mmkvStorage),
      partialize: (state) => ({
        kitchenId: state.kitchenId,
        items: state.items,
        selectedCouponCode: state.selectedCouponCode,
        autoApplyBestCoupon: state.autoApplyBestCoupon,
        applyWallet: state.applyWallet,
        addressId: state.addressId,
        deliveryTiming: state.deliveryTiming,
        scheduledSlotId: state.scheduledSlotId,
        groupSessionId: state.groupSessionId,
        pendingPromoCode: state.pendingPromoCode,
        itemSnapshots: state.itemSnapshots,
        unavailableItemIds: state.unavailableItemIds,
        updatedAt: state.updatedAt,
      }),
    },
  ),
);
