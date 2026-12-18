import { Ionicons } from '@expo/vector-icons';
import type { Allergen, MenuItem, SpiceLevel } from '@kitchenroof/shared-contracts';
import { FlashList } from '@shopify/flash-list';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useMenuSearchQuery } from '../../src/api/hooks';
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

const ALLERGEN_OPTIONS: Allergen[] = ['NUTS', 'DAIRY', 'GLUTEN', 'SOY'];

export default function SearchScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ brandSlug?: string }>();
  const { palette } = useTheme();

  const [rawQuery, setRawQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [brandSlug, setBrandSlug] = useState<string | null>(params.brandSlug ?? null);
  const [vegOnly, setVegOnly] = useState(false);
  const [veganOnly, setVeganOnly] = useState(false);
  const [halalOnly, setHalalOnly] = useState(false);
  const [highProteinOnly, setHighProteinOnly] = useState(false);
  const [spiceLevel, setSpiceLevel] = useState<SpiceLevel | null>(null);
  const [excludedAllergens, setExcludedAllergens] = useState<Allergen[]>([]);
  const [customizerItem, setCustomizerItem] = useState<MenuItem | null>(null);

  const cartItems = useCartStore((s) => s.items);
  const addItem = useCartStore((s) => s.addItem);
  const incrementItem = useCartStore((s) => s.incrementItem);
  const decrementItem = useCartStore((s) => s.decrementItem);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(rawQuery.trim());
    }, 220);
    return () => clearTimeout(timer);
  }, [rawQuery]);

  const hasFilters = Boolean(
    brandSlug ||
      vegOnly ||
      veganOnly ||
      halalOnly ||
      highProteinOnly ||
      spiceLevel ||
      excludedAllergens.length > 0,
  );

  const canSearch = debouncedQuery.length >= 2 || debouncedQuery.length === 0 || hasFilters;

  const searchQuery = useMenuSearchQuery(
    {
      q: debouncedQuery.length >= 2 ? debouncedQuery : undefined,
      brandSlug,
      vegOnly,
      veganOnly,
      halalOnly,
      highProteinOnly,
      spiceLevel,
      excludeAllergens: excludedAllergens,
      limit: 40,
    },
    canSearch,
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

  const clearAll = () => {
    setRawQuery('');
    setDebouncedQuery('');
    setBrandSlug(null);
    setVegOnly(false);
    setVeganOnly(false);
    setHalalOnly(false);
    setHighProteinOnly(false);
    setSpiceLevel(null);
    setExcludedAllergens([]);
  };

  const toggleAllergen = (a: Allergen) => {
    setExcludedAllergens((prev) =>
      prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a],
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

  const results = searchQuery.data?.items ?? [];

  return (
    <SafeAreaView edges={['top']} style={[styles.safe, { backgroundColor: palette.bg.canvas }]}>
      <View style={styles.searchHeader}>
        <Text style={[TYPOGRAPHY.h1, { color: palette.text.primary }]}>
          Search All Kitchen Brands
        </Text>

        <View
          style={[
            styles.inputWrap,
            { backgroundColor: palette.bg.surface, borderColor: palette.border.control },
          ]}
        >
          <Ionicons name="search" size={18} color={palette.text.tertiary} />
          <TextInput
            value={rawQuery}
            onChangeText={setRawQuery}
            placeholder="Search biryani, paneer, smash burger, brownie..."
            placeholderTextColor={palette.text.tertiary}
            accessibilityLabel="Unified cross-brand search input"
            style={[styles.input, { color: palette.text.primary }]}
          />
          {rawQuery.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear search query"
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              onPress={() => setRawQuery('')}
            >
              <Ionicons name="close-circle" size={18} color={palette.text.tertiary} />
            </Pressable>
          ) : null}
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipRow}
        >
          {[
            { label: 'Veg', active: vegOnly, onToggle: () => setVegOnly((v) => !v) },
            { label: 'Vegan', active: veganOnly, onToggle: () => setVeganOnly((v) => !v) },
            { label: 'Halal', active: halalOnly, onToggle: () => setHalalOnly((v) => !v) },
            {
              label: 'High-Protein',
              active: highProteinOnly,
              onToggle: () => setHighProteinOnly((v) => !v),
            },
            {
              label: 'Mild Spice',
              active: spiceLevel === 'MILD',
              onToggle: () => setSpiceLevel((s) => (s === 'MILD' ? null : 'MILD')),
            },
            {
              label: 'Fiery',
              active: spiceLevel === 'FIERY',
              onToggle: () => setSpiceLevel((s) => (s === 'FIERY' ? null : 'FIERY')),
            },
          ].map((f) => (
            <Pressable
              key={f.label}
              accessibilityRole="button"
              accessibilityState={{ selected: f.active }}
              onPress={f.onToggle}
              style={[
                styles.chip,
                {
                  backgroundColor: f.active ? palette.brand.platformPrimary : palette.bg.surface,
                  borderColor: f.active ? palette.brand.platformPrimary : palette.border.control,
                },
              ]}
            >
              <Text
                style={[
                  TYPOGRAPHY.caption,
                  {
                    color: f.active ? palette.brand.platformPrimaryText : palette.text.primary,
                    fontWeight: '700',
                  },
                ]}
              >
                {f.label}
              </Text>
            </Pressable>
          ))}

          {ALLERGEN_OPTIONS.map((a) => {
            const active = excludedAllergens.includes(a);
            return (
              <Pressable
                key={a}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => toggleAllergen(a)}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? palette.status.warningBg : palette.bg.surface,
                    borderColor: active ? palette.status.warningText : palette.border.control,
                  },
                ]}
              >
                <Text
                  style={[
                    TYPOGRAPHY.caption,
                    {
                      color: active ? palette.status.warningText : palette.text.primary,
                      fontWeight: '700',
                    },
                  ]}
                >
                  No {a.charAt(0) + a.slice(1).toLowerCase()}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {searchQuery.isError ? (
          <ErrorBanner
            message="Search request failed. Check your connection and retry."
            onRetry={() => void searchQuery.refetch()}
          />
        ) : null}
      </View>

      {searchQuery.isLoading && results.length === 0 ? (
        <View style={styles.listContent}>
          <SkeletonCard />
          <SkeletonCard />
        </View>
      ) : (
        <FlashList
          data={results}
          keyExtractor={(item) => item.id}
          getItemType={() => 'search_dish_card'}
          drawDistance={450}
          contentContainerStyle={styles.listContent}
          ListHeaderComponent={
            <Text style={[TYPOGRAPHY.caption, { color: palette.text.secondary, marginBottom: SPACING[2] }]}>
              {searchQuery.data?.totalMatched ?? results.length} dish(es) across KitchenRoof brands
            </Text>
          }
          ListEmptyComponent={
            <EmptyState
              icon="search-outline"
              title="No matching dishes found"
              description="Try a broader search or clear your active dietary & allergen exclusions."
              actionLabel="Clear All Filters"
              onAction={clearAll}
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
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  searchHeader: {
    paddingHorizontal: SPACING[4],
    paddingTop: SPACING[2],
    gap: SPACING[2],
  },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[2],
    minHeight: 48,
    paddingHorizontal: SPACING[3],
    borderRadius: RADII.md,
    borderWidth: 1.5,
  },
  input: {
    flex: 1,
    ...TYPOGRAPHY.body,
  },
  chipRow: {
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
  listContent: {
    paddingHorizontal: SPACING[4],
    paddingTop: SPACING[2],
    paddingBottom: 112,
  },
});
