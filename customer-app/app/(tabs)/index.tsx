import { Ionicons } from '@expo/vector-icons';
import {
  type MenuItem,
  type VirtualBrand,
  formatInrPaise,
} from '@kitchenroof/shared-contracts';
import { FlashList } from '@shopify/flash-list';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  useAddressesQuery,
  useHomeCatalogQuery,
  useOrdersQuery,
  useReorderMutation,
} from '../../src/api/hooks';
import { isOfflineError } from '../../src/api/client';
import { EmptyState } from '../../src/components/common/EmptyState';
import { ErrorBanner } from '../../src/components/common/ErrorBanner';
import { OfflineBanner } from '../../src/components/common/OfflineBanner';
import { DishCard } from '../../src/components/menu/DishCard';
import { SkeletonCard } from '../../src/components/menu/SkeletonCard';
import {
  ItemCustomizerSheet,
  type ItemCustomizerSubmitPayload,
} from '../../src/components/sheets/ItemCustomizerSheet';
import { ReorderConflictSheet } from '../../src/components/sheets/ReorderConflictSheet';
import { useAuthStore } from '../../src/state/authStore';
import { buildMenuItemSnapshot, useCartStore } from '../../src/state/cartStore';
import { useTheme } from '../../src/theme/ThemeProvider';
import { RADII, SPACING, TYPOGRAPHY, getElevationStyle } from '../../src/theme/tokens';
import type { ReorderPreviewResponse } from '@kitchenroof/shared-contracts';

type HomeFilterKey = 'VEG' | 'HALAL' | 'HIGH_PROTEIN' | 'VEGAN' | 'NO_NUTS';

export default function HomeScreen() {
  const router = useRouter();
  const { palette, mode, resolveBrand } = useTheme();
  const user = useAuthStore((s) => s.user);
  const homeQuery = useHomeCatalogQuery();
  const addressesQuery = useAddressesQuery();
  const ordersQuery = useOrdersQuery('PAST');
  const reorderMutation = useReorderMutation();

  const cartItems = useCartStore((s) => s.items);
  const selectedAddressId = useCartStore((s) => s.addressId);
  const isOffline = useCartStore((s) => s.isOffline);
  const addItem = useCartStore((s) => s.addItem);
  const incrementItem = useCartStore((s) => s.incrementItem);
  const decrementItem = useCartStore((s) => s.decrementItem);
  const replaceAllItems = useCartStore((s) => s.replaceAllItems);
  const mergeItems = useCartStore((s) => s.mergeItems);

  const [activeFilters, setActiveFilters] = useState<HomeFilterKey[]>([]);
  const [customizerItem, setCustomizerItem] = useState<MenuItem | null>(null);
  const [reorderPreview, setReorderPreview] = useState<ReorderPreviewResponse | null>(null);

  const activeAddress = useMemo(() => {
    const list = addressesQuery.data?.addresses ?? [];
    if (selectedAddressId) {
      const matched = list.find((a) => a.id === selectedAddressId);
      if (matched) return matched;
    }
    return list.find((a) => a.isDefault) ?? list[0] ?? null;
  }, [addressesQuery.data, selectedAddressId]);

  const brands = homeQuery.data?.brands ?? [];
  const fastestEta = useMemo(() => {
    if (brands.length === 0) return { min: 18, max: 26, isHighLoad: false };
    const min = Math.min(...brands.map((b) => b.etaRangeMinutes.min));
    const max = Math.max(...brands.map((b) => b.etaRangeMinutes.max));
    const isHighLoad = brands.some((b) => b.isHighLoad);
    return { min, max, isHighLoad };
  }, [brands]);

  const qtyByMenuItemId = useMemo(() => {
    const map: Record<string, { qty: number; firstLineKey: string }> = {};
    for (const line of cartItems) {
      const mods = [...(line.selectedModifierOptionIds ?? [])].sort().join(',');
      const combo = line.comboUpgradeId ?? '';
      const note = (line.specialInstructions ?? '').trim();
      const key = `${line.menuItemId}::${mods}::${combo}::${note}`;
      const prev = map[line.menuItemId];
      map[line.menuItemId] = {
        qty: (prev?.qty ?? 0) + line.quantity,
        firstLineKey: prev?.firstLineKey ?? key,
      };
    }
    return map;
  }, [cartItems]);

  const filteredItems = useMemo(() => {
    const all = homeQuery.data?.featuredItems ?? [];
    return all.filter((item) => {
      if (activeFilters.includes('VEG') && item.fssaiMark !== 'VEG') return false;
      if (activeFilters.includes('HALAL') && !item.dietaryTags.includes('HALAL')) return false;
      if (activeFilters.includes('VEGAN') && !item.dietaryTags.includes('VEGAN')) return false;
      if (activeFilters.includes('HIGH_PROTEIN') && item.macros.proteinGrams < 25) return false;
      if (activeFilters.includes('NO_NUTS') && item.allergens.includes('NUTS')) return false;
      return true;
    });
  }, [activeFilters, homeQuery.data]);

  const lastDeliveredOrder = ordersQuery.data?.items[0] ?? null;

  const toggleFilter = (key: HomeFilterKey) => {
    setActiveFilters((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  };

  const handleQuickAdd = useCallback(
    (item: MenuItem) => {
      addItem(
        {
          menuItemId: item.id,
          quantity: 1,
          selectedModifierOptionIds: [],
          comboUpgradeId: null,
        },
        buildMenuItemSnapshot(item, [], null),
      );
    },
    [addItem],
  );

  const handleCustomizerSubmit = useCallback(
    (payload: ItemCustomizerSubmitPayload) => {
      addItem(
        {
          menuItemId: payload.item.id,
          quantity: payload.quantity,
          selectedModifierOptionIds: payload.selectedModifierOptionIds,
          comboUpgradeId: payload.comboUpgradeId,
          specialInstructions: payload.specialInstructions,
        },
        buildMenuItemSnapshot(
          payload.item,
          payload.selectedModifierOptionIds,
          payload.comboUpgradeId,
        ),
      );
    },
    [addItem],
  );

  const handleTapReorder = async () => {
    if (!lastDeliveredOrder) return;
    const preview = await reorderMutation.mutateAsync(lastDeliveredOrder.id);
    if (
      preview.unavailableItems.length === 0 &&
      preview.priceChanges.length === 0 &&
      cartItems.length === 0
    ) {
      replaceAllItems(preview.cartItems);
      router.push('/cart');
      return;
    }
    setReorderPreview(preview);
  };

  const renderHeader = () => (
    <View style={styles.headerBlock}>
      {isOffline || isOfflineError(homeQuery.error) ? (
        <OfflineBanner onRetry={() => void homeQuery.refetch()} />
      ) : null}

      {homeQuery.isError && !homeQuery.data ? (
        <ErrorBanner
          message="Could not load KitchenRoof brands. Tap retry to refresh."
          onRetry={() => void homeQuery.refetch()}
        />
      ) : null}

      {/* Location + Dynamic Kitchen Load ETA Strip */}
      <View style={styles.topLocationRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Change delivery address"
          onPress={() => router.push(user ? '/addresses' : '/auth/otp?redirectTo=/addresses')}
          style={[styles.locationPill, { backgroundColor: palette.bg.surface, borderColor: palette.border.subtle }]}
        >
          <Ionicons name="location" size={18} color={palette.brand.platformPrimary} />
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text style={[TYPOGRAPHY.caption, { color: palette.brand.platformPrimary, fontWeight: '700' }]}>
                {activeAddress ? activeAddress.tag : 'INDIRANAGAR POD'}
              </Text>
              <Ionicons name="chevron-down" size={14} color={palette.text.secondary} />
            </View>
            <Text numberOfLines={1} style={[TYPOGRAPHY.bodySm, { color: palette.text.primary, fontWeight: '600' }]}>
              {activeAddress
                ? `${activeAddress.flatRoomFloor}, ${activeAddress.buildingHostelName}`
                : 'Tap to pin Home / Work / Hostel'}
            </Text>
          </View>
        </Pressable>

        <View
          accessible
          accessibilityLabel={`Live kitchen ETA ${fastestEta.min} to ${fastestEta.max} minutes`}
          style={[
            styles.etaBadge,
            {
              backgroundColor: fastestEta.isHighLoad
                ? palette.status.warningBg
                : palette.status.successBg,
            },
          ]}
        >
          <Ionicons
            name="flash"
            size={14}
            color={
              fastestEta.isHighLoad ? palette.status.warningText : palette.status.successText
            }
          />
          <Text
            style={[
              TYPOGRAPHY.caption,
              {
                fontWeight: '700',
                color: fastestEta.isHighLoad
                  ? palette.status.warningText
                  : palette.status.successText,
              },
            ]}
          >
            {fastestEta.isHighLoad ? 'Busy Hour' : 'Fast Prep'}
          </Text>
          <Text
            style={[
              TYPOGRAPHY.micro,
              {
                color: fastestEta.isHighLoad
                  ? palette.status.warningText
                  : palette.status.successText,
              },
            ]}
          >
            {fastestEta.min}–{fastestEta.max}m
          </Text>
        </View>
      </View>

      {/* Unified Multi-Brand Roof Banner */}
      <View
        style={[
          styles.roofBanner,
          { backgroundColor: palette.bg.surfaceInverse },
        ]}
      >
        <View style={{ flex: 1 }}>
          <Text style={[TYPOGRAPHY.micro, { color: palette.cartBar.ctaBg }]}>
            1 KITCHEN ROOF • ZERO AGGREGATOR FEES
          </Text>
          <Text style={[TYPOGRAPHY.h3, { color: palette.cartBar.text, marginTop: 2 }]}>
            Mix Biryani, Burgers, Wok & Shakes in 1 Cart
          </Text>
          <Text style={[TYPOGRAPHY.caption, { color: '#D4D4D8', marginTop: 2 }]}>
            One checkout, one delivery fee (Free above ₹399) + Tamper Seal proof
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Search across all brands"
          onPress={() => router.push('/(tabs)/search')}
          style={[styles.searchShortcut, { backgroundColor: 'rgba(255,255,255,0.14)' }]}
        >
          <Ionicons name="search" size={18} color="#FFFFFF" />
        </Pressable>
      </View>

      {/* 1-Tap Repeat Reorder Banner */}
      {lastDeliveredOrder ? (
        <View
          style={[
            styles.reorderCard,
            getElevationStyle(mode, 'sm'),
            { backgroundColor: palette.bg.surface, borderColor: palette.border.subtle },
          ]}
        >
          <View style={{ flex: 1 }}>
            <Text style={[TYPOGRAPHY.micro, { color: palette.brand.platformPrimary }]}>
              1-TAP REPEAT • #{lastDeliveredOrder.orderNumber}
            </Text>
            <Text numberOfLines={1} style={[TYPOGRAPHY.bodySm, { color: palette.text.primary, fontWeight: '700' }]}>
              {lastDeliveredOrder.brandSegments.map((s) => s.brandName).join(' + ')}
            </Text>
            <Text style={[TYPOGRAPHY.caption, { color: palette.text.secondary }]}>
              {formatInrPaise(lastDeliveredOrder.gstBreakdown.grandTotalPaise)} • Live Auto-86 checked
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Reorder last meal in one tap"
            onPress={() => void handleTapReorder()}
            style={[styles.reorderBtn, { backgroundColor: palette.brand.platformPrimary }]}
          >
            <Text style={[TYPOGRAPHY.bodySm, { color: palette.brand.platformPrimaryText, fontWeight: '700' }]}>
              {reorderMutation.isPending ? 'Checking...' : 'Reorder'}
            </Text>
          </Pressable>
        </View>
      ) : null}

      {/* Horizontal Virtual Brand Switcher */}
      <Text style={[TYPOGRAPHY.h2, styles.sectionTitle, { color: palette.text.primary }]}>
        Virtual Brands Under This Roof
      </Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.brandScroll}
      >
        {brands.map((brand: VirtualBrand) => {
          const bTheme = resolveBrand(brand.slug, brand.themeTokens, brand.name, brand.id);
          return (
            <Pressable
              key={brand.id}
              accessibilityRole="button"
              accessibilityLabel={`Open ${brand.name} storefront. ${brand.isOpen ? `${brand.etaRangeMinutes.min} to ${brand.etaRangeMinutes.max} minutes` : 'Currently closed'}`}
              onPress={() => router.push(`/brand/${brand.slug}`)}
              style={({ pressed }) => [
                styles.brandCard,
                getElevationStyle(mode, 'sm'),
                {
                  backgroundColor: palette.bg.surface,
                  borderColor: bTheme.accentDecorative,
                  opacity: pressed ? 0.92 : 1,
                },
              ]}
            >
              <Image
                source={{ uri: brand.bannerUrl }}
                contentFit="cover"
                style={styles.brandBanner}
              />
              <View style={[styles.brandAccentBar, { backgroundColor: bTheme.ctaBg }]} />
              <View style={styles.brandBody}>
                <Text numberOfLines={1} style={[TYPOGRAPHY.h3, { color: palette.text.primary }]}>
                  {brand.name}
                </Text>
                <Text numberOfLines={1} style={[TYPOGRAPHY.caption, { color: palette.text.secondary }]}>
                  {brand.cuisineSummary}
                </Text>
                <View style={styles.brandMetaRow}>
                  <View style={[styles.ratingPill, { backgroundColor: bTheme.softBg }]}>
                    <Ionicons name="star" size={11} color={bTheme.softText} />
                    <Text style={[TYPOGRAPHY.micro, { color: bTheme.softText }]}>
                      {brand.rating.toFixed(1)}
                    </Text>
                  </View>
                  <Text style={[TYPOGRAPHY.caption, { color: palette.text.secondary, fontWeight: '600' }]}>
                    {brand.isOpen
                      ? `${brand.etaRangeMinutes.min}–${brand.etaRangeMinutes.max}m`
                      : 'Closed'}
                  </Text>
                </View>
              </View>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Dietary, Macro & Allergen Filter Chips */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterRow}
      >
        {(
          [
            { key: 'VEG', label: 'Veg Only' },
            { key: 'HIGH_PROTEIN', label: 'High-Protein (25g+)' },
            { key: 'HALAL', label: 'Halal' },
            { key: 'VEGAN', label: 'Vegan' },
            { key: 'NO_NUTS', label: 'No Nuts' },
          ] as Array<{ key: HomeFilterKey; label: string }>
        ).map((chip) => {
          const selected = activeFilters.includes(chip.key);
          return (
            <Pressable
              key={chip.key}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => toggleFilter(chip.key)}
              style={[
                styles.filterChip,
                {
                  backgroundColor: selected
                    ? palette.brand.platformPrimary
                    : palette.bg.surface,
                  borderColor: selected
                    ? palette.brand.platformPrimary
                    : palette.border.control,
                },
              ]}
            >
              <Text
                style={[
                  TYPOGRAPHY.caption,
                  {
                    color: selected
                      ? palette.brand.platformPrimaryText
                      : palette.text.primary,
                    fontWeight: '700',
                  },
                ]}
              >
                {chip.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <Text style={[TYPOGRAPHY.h2, styles.sectionTitle, { color: palette.text.primary }]}>
        Trending Across All Brands
      </Text>
    </View>
  );

  return (
    <SafeAreaView edges={['top']} style={[styles.safe, { backgroundColor: palette.bg.canvas }]}>
      {homeQuery.isLoading && !homeQuery.data ? (
        <ScrollView contentContainerStyle={styles.listContent}>
          {renderHeader()}
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </ScrollView>
      ) : (
        <FlashList
          data={filteredItems}
          keyExtractor={(item) => item.id}
          getItemType={() => 'dish_card'}
          drawDistance={450}
          contentContainerStyle={styles.listContent}
          ListHeaderComponent={renderHeader}
          ListEmptyComponent={
            <EmptyState
              title="No matching dishes"
              description="Try removing one of your dietary or allergen filters to explore all brands."
              actionLabel="Clear Filters"
              onAction={() => setActiveFilters([])}
            />
          }
          renderItem={({ item }) => {
            const cartEntry = qtyByMenuItemId[item.id];
            return (
              <DishCard
                item={item}
                showBrandBadge
                cartQuantity={cartEntry?.qty ?? 0}
                onPressCard={(dish) => setCustomizerItem(dish)}
                onQuickAdd={handleQuickAdd}
                onIncrement={(dish) => {
                  const key = qtyByMenuItemId[dish.id]?.firstLineKey;
                  if (key) incrementItem(key);
                }}
                onDecrement={(dish) => {
                  const key = qtyByMenuItemId[dish.id]?.firstLineKey;
                  if (key) decrementItem(key);
                }}
                onPressBrand={(slug) => router.push(`/brand/${slug}`)}
                onSeeSimilar={(dish) =>
                  router.push({ pathname: '/(tabs)/search', params: { brandSlug: dish.brandSlug } })
                }
              />
            );
          }}
        />
      )}

      <ItemCustomizerSheet
        visible={Boolean(customizerItem)}
        item={customizerItem}
        onClose={() => setCustomizerItem(null)}
        onSubmit={handleCustomizerSubmit}
      />

      <ReorderConflictSheet
        visible={Boolean(reorderPreview)}
        preview={reorderPreview}
        hasExistingCartItems={cartItems.length > 0}
        onClose={() => setReorderPreview(null)}
        onReplaceCart={() => {
          if (reorderPreview) {
            replaceAllItems(reorderPreview.cartItems);
            setReorderPreview(null);
            router.push('/cart');
          }
        }}
        onMergeCart={() => {
          if (reorderPreview) {
            mergeItems(reorderPreview.cartItems);
            setReorderPreview(null);
            router.push('/cart');
          }
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  listContent: {
    paddingHorizontal: SPACING[4],
    paddingBottom: 112,
  },
  headerBlock: {
    paddingTop: SPACING[2],
    marginBottom: SPACING[2],
  },
  topLocationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[2],
    marginBottom: SPACING[3],
  },
  locationPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[2],
    paddingHorizontal: SPACING[3],
    paddingVertical: SPACING[2],
    borderRadius: RADII.md,
    borderWidth: 1,
    minHeight: 48,
  },
  etaBadge: {
    paddingHorizontal: SPACING[3],
    paddingVertical: SPACING[2],
    borderRadius: RADII.md,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
  },
  roofBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[3],
    padding: SPACING[4],
    borderRadius: RADII.lg,
    marginBottom: SPACING[3],
  },
  searchShortcut: {
    width: 44,
    height: 44,
    borderRadius: RADII.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reorderCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[3],
    padding: SPACING[3],
    borderRadius: RADII.md,
    borderWidth: 1,
    marginBottom: SPACING[3],
  },
  reorderBtn: {
    minHeight: 40,
    paddingHorizontal: SPACING[4],
    borderRadius: RADII.md,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sectionTitle: {
    marginTop: SPACING[2],
    marginBottom: SPACING[2],
  },
  brandScroll: {
    gap: SPACING[3],
    paddingBottom: SPACING[2],
  },
  brandCard: {
    width: 172,
    borderRadius: RADII.lg,
    borderWidth: 1.5,
    overflow: 'hidden',
  },
  brandBanner: {
    width: '100%',
    height: 82,
  },
  brandAccentBar: {
    height: 4,
    width: '100%',
  },
  brandBody: {
    padding: SPACING[3],
    gap: 4,
  },
  brandMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  ratingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: RADII.xs,
  },
  filterRow: {
    gap: SPACING[2],
    paddingVertical: SPACING[2],
  },
  filterChip: {
    minHeight: 38,
    paddingHorizontal: SPACING[3],
    borderRadius: RADII.full,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
