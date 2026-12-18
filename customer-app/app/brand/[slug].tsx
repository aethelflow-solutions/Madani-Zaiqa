import { Ionicons } from '@expo/vector-icons';
import type { MenuItem } from '@kitchenroof/shared-contracts';
import { FlashList } from '@shopify/flash-list';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useBrandMenuQuery } from '../../src/api/hooks';
import { StickyMultiBrandCartBar } from '../../src/components/cart/StickyMultiBrandCartBar';
import { EmptyState } from '../../src/components/common/EmptyState';
import { ErrorBanner } from '../../src/components/common/ErrorBanner';
import { DishCard } from '../../src/components/menu/DishCard';
import { SkeletonCard } from '../../src/components/menu/SkeletonCard';
import {
  ItemCustomizerSheet,
  type ItemCustomizerSubmitPayload,
} from '../../src/components/sheets/ItemCustomizerSheet';
import { buildMenuItemSnapshot, useCartStore } from '../../src/state/cartStore';
import { useTheme } from '../../src/theme/ThemeProvider';
import { RADII, SPACING, TYPOGRAPHY } from '../../src/theme/tokens';

type StorefrontRow =
  | { type: 'category_header'; id: string; title: string; subtitle: string | null }
  | { type: 'dish'; id: string; item: MenuItem };

export default function BrandStorefrontScreen() {
  const router = useRouter();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { palette, resolveBrand } = useTheme();

  const [vegOnly, setVegOnly] = useState(false);
  const [highProteinOnly, setHighProteinOnly] = useState(false);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [customizerItem, setCustomizerItem] = useState<MenuItem | null>(null);

  const menuQuery = useBrandMenuQuery(slug ?? '', { vegOnly, highProteinOnly });

  const cartItems = useCartStore((s) => s.items);
  const addItem = useCartStore((s) => s.addItem);
  const incrementItem = useCartStore((s) => s.incrementItem);
  const decrementItem = useCartStore((s) => s.decrementItem);

  const brand = menuQuery.data?.brand;
  const brandTheme = resolveBrand(
    brand?.slug ?? slug ?? 'nizam-dum-house',
    brand?.themeTokens,
    brand?.name,
    brand?.id,
  );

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

  const rows: StorefrontRow[] = useMemo(() => {
    const categories = menuQuery.data?.categories ?? [];
    const list: StorefrontRow[] = [];
    for (const cat of categories) {
      if (selectedCategoryId && cat.id !== selectedCategoryId) {
        continue;
      }
      if (cat.items.length === 0) continue;
      list.push({
        type: 'category_header',
        id: `cat_${cat.id}`,
        title: cat.name,
        subtitle: cat.description,
      });
      for (const item of cat.items) {
        list.push({ type: 'dish', id: item.id, item });
      }
    }
    return list;
  }, [menuQuery.data, selectedCategoryId]);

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

  const renderHeader = () => (
    <View style={styles.heroWrap}>
      <View style={[styles.heroCard, { backgroundColor: brandTheme.heroBg }]}>
        <View style={styles.topActions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back to home"
            onPress={() => router.back()}
            style={styles.backCircle}
          >
            <Ionicons name="arrow-back" size={20} color="#FFFFFF" />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Search in all brands"
            onPress={() => router.push({ pathname: '/(tabs)/search', params: { brandSlug: slug } })}
            style={styles.backCircle}
          >
            <Ionicons name="search" size={18} color="#FFFFFF" />
          </Pressable>
        </View>

        {brand ? (
          <View style={styles.brandHeroBody}>
            <Image source={{ uri: brand.logoUrl }} contentFit="cover" style={styles.brandLogo} />
            <View style={{ flex: 1 }}>
              <Text style={[TYPOGRAPHY.display, { color: brandTheme.heroText }]}>{brand.name}</Text>
              <Text style={[TYPOGRAPHY.bodySm, { color: brandTheme.heroText, opacity: 0.9 }]}>
                {brand.tagline}
              </Text>
              <View style={styles.heroMetaRow}>
                <View style={[styles.metaChip, { backgroundColor: brandTheme.softBg }]}>
                  <Ionicons name="star" size={12} color={brandTheme.softText} />
                  <Text style={[TYPOGRAPHY.caption, { color: brandTheme.softText, fontWeight: '700' }]}>
                    {brand.rating.toFixed(1)} ({brand.ratingCount})
                  </Text>
                </View>
                <View style={[styles.metaChip, { backgroundColor: brandTheme.softBg }]}>
                  <Ionicons name="time-outline" size={12} color={brandTheme.softText} />
                  <Text style={[TYPOGRAPHY.caption, { color: brandTheme.softText, fontWeight: '700' }]}>
                    {brand.etaRangeMinutes.min}–{brand.etaRangeMinutes.max} mins
                    {brand.isHighLoad ? ' • Busy' : ''}
                  </Text>
                </View>
              </View>
            </View>
          </View>
        ) : null}
      </View>

      {/* Unified Roof Trust Strip */}
      <View style={[styles.trustBar, { backgroundColor: brandTheme.softBg }]}>
        <Ionicons name="layers" size={16} color={brandTheme.softText} />
        <Text style={[TYPOGRAPHY.caption, { color: brandTheme.softText, fontWeight: '700', flex: 1 }]}>
          1 Kitchen Roof • Combine items from any brand with 1 delivery fee
        </Text>
      </View>

      {brand && !brand.isOpen ? (
        <View style={[styles.closedBanner, { backgroundColor: palette.status.errorBg }]}>
          <Ionicons name="moon" size={16} color={palette.status.errorText} />
          <Text style={[TYPOGRAPHY.bodySm, { color: palette.status.errorText, fontWeight: '700' }]}>
            Currently Closed • Opens at {brand.opensAt ?? '11:00 IST'}
          </Text>
        </View>
      ) : null}

      {/* Category & Dietary Strip */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterRow}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: vegOnly }}
          onPress={() => setVegOnly((v) => !v)}
          style={[
            styles.chip,
            {
              backgroundColor: vegOnly ? brandTheme.ctaBg : palette.bg.surface,
              borderColor: vegOnly ? brandTheme.ctaBg : palette.border.control,
            },
          ]}
        >
          <Text
            style={[
              TYPOGRAPHY.caption,
              { color: vegOnly ? brandTheme.ctaText : palette.text.primary, fontWeight: '700' },
            ]}
          >
            Veg Only
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: highProteinOnly }}
          onPress={() => setHighProteinOnly((v) => !v)}
          style={[
            styles.chip,
            {
              backgroundColor: highProteinOnly ? brandTheme.ctaBg : palette.bg.surface,
              borderColor: highProteinOnly ? brandTheme.ctaBg : palette.border.control,
            },
          ]}
        >
          <Text
            style={[
              TYPOGRAPHY.caption,
              {
                color: highProteinOnly ? brandTheme.ctaText : palette.text.primary,
                fontWeight: '700',
              },
            ]}
          >
            High-Protein
          </Text>
        </Pressable>

        {(menuQuery.data?.categories ?? []).map((cat) => {
          const active = selectedCategoryId === cat.id;
          return (
            <Pressable
              key={cat.id}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => setSelectedCategoryId(active ? null : cat.id)}
              style={[
                styles.chip,
                {
                  backgroundColor: active ? brandTheme.softBg : palette.bg.surface,
                  borderColor: active ? brandTheme.accentDecorative : palette.border.subtle,
                },
              ]}
            >
              <Text
                style={[
                  TYPOGRAPHY.caption,
                  { color: active ? brandTheme.softText : palette.text.secondary, fontWeight: '700' },
                ]}
              >
                {cat.name}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {menuQuery.isError ? (
        <ErrorBanner
          message="Could not load brand menu. Tap retry."
          onRetry={() => void menuQuery.refetch()}
        />
      ) : null}
    </View>
  );

  return (
    <SafeAreaView edges={['top']} style={[styles.safe, { backgroundColor: palette.bg.canvas }]}>
      {menuQuery.isLoading && !menuQuery.data ? (
        <ScrollView contentContainerStyle={styles.listContent}>
          {renderHeader()}
          <SkeletonCard />
          <SkeletonCard />
        </ScrollView>
      ) : (
        <FlashList<StorefrontRow>
          data={rows}
          keyExtractor={(row) => row.id}
          getItemType={(row) => row.type}
          drawDistance={450}
          contentContainerStyle={styles.listContent}
          ListHeaderComponent={renderHeader}
          ListEmptyComponent={
            <EmptyState
              title="No dishes match active filters"
              description="Clear Veg/High-Protein or category filter to browse the complete menu."
              actionLabel="Reset Filters"
              onAction={() => {
                setVegOnly(false);
                setHighProteinOnly(false);
                setSelectedCategoryId(null);
              }}
            />
          }
          renderItem={({ item: row }) => {
            if (row.type === 'category_header') {
              return (
                <View style={styles.catHeader}>
                  <Text style={[TYPOGRAPHY.h2, { color: palette.text.primary }]}>{row.title}</Text>
                  {row.subtitle ? (
                    <Text style={[TYPOGRAPHY.caption, { color: palette.text.secondary }]}>
                      {row.subtitle}
                    </Text>
                  ) : null}
                </View>
              );
            }

            const cartEntry = qtyByMenuItemId[row.item.id];
            return (
              <DishCard
                item={row.item}
                brandTheme={brandTheme}
                showBrandBadge={false}
                brandClosed={brand ? !brand.isOpen : false}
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
                onSeeSimilar={() => router.push('/(tabs)/search')}
              />
            );
          }}
        />
      )}

      <StickyMultiBrandCartBar />

      <ItemCustomizerSheet
        visible={Boolean(customizerItem)}
        item={customizerItem}
        brandTheme={brandTheme}
        onClose={() => setCustomizerItem(null)}
        onSubmit={handleCustomizerSubmit}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  listContent: {
    paddingHorizontal: SPACING[4],
    paddingBottom: 108,
  },
  heroWrap: {
    paddingTop: SPACING[2],
    gap: SPACING[2],
    marginBottom: SPACING[2],
  },
  heroCard: {
    borderRadius: RADII.lg,
    padding: SPACING[4],
    gap: SPACING[3],
  },
  topActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  backCircle: {
    width: 40,
    height: 40,
    borderRadius: RADII.full,
    backgroundColor: 'rgba(0,0,0,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandHeroBody: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[3],
  },
  brandLogo: {
    width: 64,
    height: 64,
    borderRadius: RADII.md,
  },
  heroMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING[2],
    marginTop: SPACING[2],
  },
  metaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: RADII.xs,
  },
  trustBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[2],
    paddingHorizontal: SPACING[3],
    paddingVertical: SPACING[2],
    borderRadius: RADII.md,
  },
  closedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[2],
    padding: SPACING[3],
    borderRadius: RADII.md,
  },
  filterRow: {
    gap: SPACING[2],
    paddingVertical: SPACING[1],
  },
  chip: {
    minHeight: 36,
    paddingHorizontal: SPACING[3],
    borderRadius: RADII.full,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  catHeader: {
    marginTop: SPACING[3],
    marginBottom: SPACING[2],
  },
});
