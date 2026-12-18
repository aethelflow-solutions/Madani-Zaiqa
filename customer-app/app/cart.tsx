import { Ionicons } from '@expo/vector-icons';
import {
  FREE_DELIVERY_THRESHOLD_PAISE,
  formatInrPaise,
} from '@kitchenroof/shared-contracts';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useCartAddonsQuery, useCartQuoteQuery } from '../src/api/hooks';
import { EmptyState } from '../src/components/common/EmptyState';
import { ErrorBanner } from '../src/components/common/ErrorBanner';
import { OfflineBanner } from '../src/components/common/OfflineBanner';
import { FssaiMark } from '../src/components/dietary/FssaiMark';
import { CouponDrawerSheet } from '../src/components/sheets/CouponDrawerSheet';
import { useAuthStore } from '../src/state/authStore';
import { getCartLineKey, useCartStore } from '../src/state/cartStore';
import { useTheme } from '../src/theme/ThemeProvider';
import { RADII, SPACING, TYPOGRAPHY } from '../src/theme/tokens';

export default function CartScreen() {
  const router = useRouter();
  const { palette } = useTheme();
  const user = useAuthStore((s) => s.user);

  const items = useCartStore((s) => s.items);
  const itemSnapshots = useCartStore((s) => s.itemSnapshots);
  const pendingPromoCode = useCartStore((s) => s.pendingPromoCode);
  const selectedCouponCode = useCartStore((s) => s.selectedCouponCode);
  const isOffline = useCartStore((s) => s.isOffline);
  const addItem = useCartStore((s) => s.addItem);
  const incrementItem = useCartStore((s) => s.incrementItem);
  const decrementItem = useCartStore((s) => s.decrementItem);
  const removeByMenuItemId = useCartStore((s) => s.removeByMenuItemId);
  const swapAuto86Item = useCartStore((s) => s.swapAuto86Item);
  const setCouponCode = useCartStore((s) => s.setCouponCode);
  const clearCart = useCartStore((s) => s.clearCart);

  const [couponSheetOpen, setCouponSheetOpen] = useState(false);

  const quoteQuery = useCartQuoteQuery();
  const quote = quoteQuery.data;

  const inCartBrandIds = quote?.brandGroups.map((g) => g.brandId) ?? [];
  const inCartItemIds = items.map((i) => i.menuItemId);
  const addonsQuery = useCartAddonsQuery(inCartBrandIds, inCartItemIds);
  const addons = quote?.lowTicketAddons ?? addonsQuery.data?.addons ?? [];

  if (items.length === 0) {
    return (
      <SafeAreaView edges={['top', 'bottom']} style={[styles.safe, { backgroundColor: palette.bg.canvas }]}>
        <View style={styles.topBar}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Go back"
            onPress={() => router.back()}
            style={styles.iconBtn}
          >
            <Ionicons name="arrow-back" size={22} color={palette.text.primary} />
          </Pressable>
          <Text style={[TYPOGRAPHY.h1, { color: palette.text.primary }]}>Your Multi-Brand Cart</Text>
        </View>

        <View style={{ padding: SPACING[4] }}>
          {pendingPromoCode ? (
            <View
              style={[
                styles.promoBanner,
                { backgroundColor: palette.status.successBg, borderColor: palette.status.successText },
              ]}
            >
              <Ionicons name="pricetag" size={16} color={palette.status.successText} />
              <Text style={[TYPOGRAPHY.bodySm, { color: palette.status.successText, fontWeight: '700', flex: 1 }]}>
                Promo {pendingPromoCode} saved! Add dishes to apply it automatically.
              </Text>
            </View>
          ) : null}

          <EmptyState
            icon="bag-handle-outline"
            title="Your multi-brand bag is empty"
            description="Combine Biryani, Smash Burgers, Wok Bowls, and Shakes in one bag with a single delivery fee."
            actionLabel="Explore Virtual Brands"
            onAction={() => router.replace('/(tabs)')}
          />
        </View>
      </SafeAreaView>
    );
  }

  const handleCheckout = () => {
    if (quote?.hasUnavailableItems) return;
    if (!user) {
      router.push('/auth/otp?redirectTo=/checkout');
      return;
    }
    router.push('/checkout');
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={[styles.safe, { backgroundColor: palette.bg.canvas }]}>
      <View style={[styles.topBar, { borderBottomColor: palette.border.subtle }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Go back"
          onPress={() => router.back()}
          style={styles.iconBtn}
        >
          <Ionicons name="arrow-back" size={22} color={palette.text.primary} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={[TYPOGRAPHY.h2, { color: palette.text.primary }]}>Your Multi-Brand Cart</Text>
          <Text style={[TYPOGRAPHY.caption, { color: palette.text.secondary }]}>
            {quote ? `${quote.brandGroups.length} brand(s) • 1 checkout • 1 delivery fee` : 'Syncing live kitchen pricing...'}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Clear cart"
          onPress={clearCart}
        >
          <Text style={[TYPOGRAPHY.caption, { color: palette.status.errorText, fontWeight: '700' }]}>
            Clear
          </Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.scrollBody}>
        {isOffline ? <OfflineBanner onRetry={() => void quoteQuery.refetch()} /> : null}
        {quoteQuery.isError ? (
          <ErrorBanner
            message="Could not fetch live quote. Showing saved local items."
            onRetry={() => void quoteQuery.refetch()}
          />
        ) : null}

        {/* Free Delivery Progress Bar */}
        {quote ? (
          <View
            style={[
              styles.deliveryProgress,
              {
                backgroundColor:
                  quote.amountToFreeDeliveryPaise === 0
                    ? palette.status.successBg
                    : palette.status.infoBg,
              },
            ]}
          >
            <Ionicons
              name={quote.amountToFreeDeliveryPaise === 0 ? 'checkmark-circle' : 'bicycle'}
              size={18}
              color={
                quote.amountToFreeDeliveryPaise === 0
                  ? palette.status.successText
                  : palette.status.infoText
              }
            />
            <Text
              style={[
                TYPOGRAPHY.bodySm,
                {
                  flex: 1,
                  fontWeight: '700',
                  color:
                    quote.amountToFreeDeliveryPaise === 0
                      ? palette.status.successText
                      : palette.status.infoText,
                },
              ]}
            >
              {quote.amountToFreeDeliveryPaise === 0
                ? 'FREE single delivery unlocked across all brands!'
                : `Add ${formatInrPaise(quote.amountToFreeDeliveryPaise)} more to unlock FREE delivery (above ${formatInrPaise(FREE_DELIVERY_THRESHOLD_PAISE)})`}
            </Text>
          </View>
        ) : null}

        {/* Auto-86 Conflict Recovery Alert */}
        {quote?.hasUnavailableItems ? (
          <View
            accessibilityRole="alert"
            style={[
              styles.conflictCard,
              { backgroundColor: palette.status.errorBg, borderColor: palette.status.errorText },
            ]}
          >
            <Text style={[TYPOGRAPHY.bodySm, { color: palette.status.errorText, fontWeight: '800' }]}>
              {quote.unavailableItemIds.length} item(s) just sold out in the kitchen (Auto-86)
            </Text>
            <Text style={[TYPOGRAPHY.caption, { color: palette.status.errorText }]}>
              Remove or swap unavailable items below to proceed to checkout.
            </Text>
          </View>
        ) : null}

        {/* Grouped by Virtual Brand */}
        {quote
          ? quote.brandGroups.map((group) => (
              <View
                key={group.brandId}
                style={[
                  styles.brandGroupCard,
                  { backgroundColor: palette.bg.surface, borderColor: palette.border.subtle },
                ]}
              >
                <View style={[styles.brandGroupHeader, { borderBottomColor: palette.border.subtle }]}>
                  <View style={[styles.brandDot, { backgroundColor: group.brandAccentHex }]} />
                  <Text style={[TYPOGRAPHY.h3, { color: palette.text.primary, flex: 1 }]}>
                    {group.brandName}
                  </Text>
                  <Text
                    style={[
                      TYPOGRAPHY.bodySm,
                      { color: palette.text.secondary, fontWeight: '700', fontVariant: ['tabular-nums'] },
                    ]}
                  >
                    {formatInrPaise(group.brandSubtotalPaise)}
                  </Text>
                </View>

                {group.items.map((line) => {
                  const substitutes = quote.similarSubstitutesByItemId[line.menuItemId] ?? [];
                  return (
                    <View key={line.lineKey} style={styles.lineItemBlock}>
                      <View style={styles.lineRow}>
                        <FssaiMark mark={line.fssaiMark} />
                        <View style={{ flex: 1 }}>
                          <Text
                            style={[
                              TYPOGRAPHY.bodySm,
                              {
                                color: line.isAvailable ? palette.text.primary : palette.text.disabled,
                                fontWeight: '700',
                                textDecorationLine: line.isAvailable ? 'none' : 'line-through',
                              },
                            ]}
                          >
                            {line.name}
                          </Text>
                          {line.selectedModifiers.length > 0 ? (
                            <Text style={[TYPOGRAPHY.caption, { color: palette.text.secondary }]}>
                              {line.selectedModifiers.map((m) => m.name).join(', ')}
                            </Text>
                          ) : null}
                          {line.comboUpgrade ? (
                            <Text style={[TYPOGRAPHY.caption, { color: palette.status.successText }]}>
                              + {line.comboUpgrade.title}
                            </Text>
                          ) : null}
                          {!line.isAvailable ? (
                            <Text style={[TYPOGRAPHY.caption, { color: palette.status.errorText, fontWeight: '700' }]}>
                              {line.unavailableReasons[0] ?? 'Sold Out (Auto-86)'}
                            </Text>
                          ) : null}
                        </View>

                        <View style={styles.lineRight}>
                          <View style={[styles.stepper, { borderColor: palette.border.control }]}>
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel={`Decrease quantity of ${line.name}`}
                              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                              onPress={() => decrementItem(line.lineKey)}
                              style={styles.stepBtn}
                            >
                              <Text style={[TYPOGRAPHY.h3, { color: palette.text.primary }]}>-</Text>
                            </Pressable>
                            <Text
                              style={[
                                TYPOGRAPHY.bodySm,
                                { color: palette.text.primary, fontWeight: '700', fontVariant: ['tabular-nums'] },
                              ]}
                            >
                              {line.quantity}
                            </Text>
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel={`Increase quantity of ${line.name}`}
                              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                              onPress={() => incrementItem(line.lineKey)}
                              style={styles.stepBtn}
                            >
                              <Text style={[TYPOGRAPHY.h3, { color: palette.text.primary }]}>+</Text>
                            </Pressable>
                          </View>
                          <Text
                            style={[
                              TYPOGRAPHY.bodySm,
                              { color: palette.text.primary, fontWeight: '700', fontVariant: ['tabular-nums'] },
                            ]}
                          >
                            {formatInrPaise(line.lineTotalPaise)}
                          </Text>
                        </View>
                      </View>

                      {!line.isAvailable ? (
                        <View style={styles.recoveryRow}>
                          <Pressable
                            accessibilityRole="button"
                            onPress={() => removeByMenuItemId(line.menuItemId)}
                            style={[styles.recoveryBtn, { borderColor: palette.status.errorText }]}
                          >
                            <Text style={[TYPOGRAPHY.caption, { color: palette.status.errorText, fontWeight: '700' }]}>
                              Remove
                            </Text>
                          </Pressable>
                          {substitutes.slice(0, 2).map((sub) => (
                            <Pressable
                              key={sub.menuItemId}
                              accessibilityRole="button"
                              onPress={() =>
                                swapAuto86Item(line.menuItemId, {
                                  menuItemId: sub.menuItemId,
                                  snapshot: {
                                    menuItemId: sub.menuItemId,
                                    brandId: sub.brandId,
                                    brandSlug: sub.brandSlug,
                                    brandName: sub.brandName,
                                    name: sub.name,
                                    imageUrl: sub.imageUrl,
                                    fssaiMark: sub.fssaiMark,
                                    unitPricePaise: sub.basePricePaise,
                                    isAvailable: true,
                                  },
                                })
                              }
                              style={[styles.recoveryBtn, { borderColor: palette.brand.platformPrimary }]}
                            >
                              <Text
                                style={[
                                  TYPOGRAPHY.caption,
                                  { color: palette.brand.platformPrimary, fontWeight: '700' },
                                ]}
                              >
                                Swap: {sub.name} ({formatInrPaise(sub.basePricePaise)})
                              </Text>
                            </Pressable>
                          ))}
                        </View>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            ))
          : items.map((line) => {
              const snap = itemSnapshots[line.menuItemId];
              const key = getCartLineKey(line);
              return (
                <View
                  key={key}
                  style={[
                    styles.brandGroupCard,
                    { backgroundColor: palette.bg.surface, borderColor: palette.border.subtle },
                  ]}
                >
                  <View style={styles.lineRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={[TYPOGRAPHY.bodySm, { color: palette.text.primary, fontWeight: '700' }]}>
                        {snap?.name ?? line.menuItemId}
                      </Text>
                      <Text style={[TYPOGRAPHY.caption, { color: palette.text.secondary }]}>
                        Qty: {line.quantity}
                      </Text>
                    </View>
                    <Pressable onPress={() => decrementItem(key)}>
                      <Text style={[TYPOGRAPHY.caption, { color: palette.status.errorText }]}>Remove 1</Text>
                    </Pressable>
                  </View>
                </View>
              );
            })}

        {/* Best Savings Applied Coupon Banner */}
        {quote ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="View all coupons and savings"
            onPress={() => setCouponSheetOpen(true)}
            style={[
              styles.couponBanner,
              { backgroundColor: palette.bg.surface, borderColor: palette.border.subtle },
            ]}
          >
            <Ionicons name="pricetag" size={18} color={palette.status.successText} />
            <View style={{ flex: 1 }}>
              <Text style={[TYPOGRAPHY.bodySm, { color: palette.text.primary, fontWeight: '700' }]}>
                {quote.bestCouponApplied
                  ? `Best Savings Applied: ${quote.bestCouponApplied.code} (-${formatInrPaise(quote.bestCouponApplied.savingsPaise)})`
                  : 'Apply Promo Coupon'}
              </Text>
              {quote.couponAutoSwappedNotice ? (
                <Text style={[TYPOGRAPHY.caption, { color: palette.status.warningText }]}>
                  {quote.couponAutoSwappedNotice}
                </Text>
              ) : (
                <Text style={[TYPOGRAPHY.caption, { color: palette.text.secondary }]}>
                  Tap to view all eligible offers & codes
                </Text>
              )}
            </View>
            <Ionicons name="chevron-forward" size={18} color={palette.text.tertiary} />
          </Pressable>
        ) : null}

        {/* Low-Ticket Cross-Brand Add-Ons Strip */}
        {addons.length > 0 ? (
          <View style={styles.addonsSection}>
            <Text style={[TYPOGRAPHY.h3, { color: palette.text.primary }]}>
              Complete Your Meal (Add-Ons ≤ ₹99)
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.addonsRow}>
              {addons.map((addon) => (
                <View
                  key={addon.menuItemId}
                  style={[
                    styles.addonCard,
                    { backgroundColor: palette.bg.surface, borderColor: palette.border.subtle },
                  ]}
                >
                  <Image source={{ uri: addon.imageUrl }} contentFit="cover" style={styles.addonImg} />
                  <Text numberOfLines={1} style={[TYPOGRAPHY.caption, { color: palette.text.primary, fontWeight: '700' }]}>
                    {addon.name}
                  </Text>
                  <Text numberOfLines={1} style={[TYPOGRAPHY.micro, { color: palette.text.secondary }]}>
                    {addon.brandName}
                  </Text>
                  <View style={styles.addonFooter}>
                    <Text style={[TYPOGRAPHY.bodySm, { color: palette.text.primary, fontWeight: '700' }]}>
                      {formatInrPaise(addon.pricePaise)}
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Add ${addon.name} for ${formatInrPaise(addon.pricePaise)}`}
                      onPress={() =>
                        addItem(
                          { menuItemId: addon.menuItemId, quantity: 1, selectedModifierOptionIds: [], comboUpgradeId: null },
                          {
                            menuItemId: addon.menuItemId,
                            brandId: addon.brandId,
                            brandSlug: addon.brandSlug,
                            brandName: addon.brandName,
                            name: addon.name,
                            imageUrl: addon.imageUrl,
                            fssaiMark: addon.fssaiMark,
                            unitPricePaise: addon.pricePaise,
                            isAvailable: addon.isAvailable,
                          },
                        )
                      }
                      style={[styles.addonBtn, { borderColor: palette.brand.platformPrimary }]}
                    >
                      <Text style={[TYPOGRAPHY.caption, { color: palette.brand.platformPrimary, fontWeight: '800' }]}>
                        + Add
                      </Text>
                    </Pressable>
                  </View>
                </View>
              ))}
            </ScrollView>
          </View>
        ) : null}

        {/* Authoritative Bill Preview */}
        {quote ? (
          <View
            style={[
              styles.billCard,
              { backgroundColor: palette.bg.surface, borderColor: palette.border.subtle },
            ]}
          >
            <Text style={[TYPOGRAPHY.micro, { color: palette.text.secondary }]}>BILL SUMMARY</Text>
            <View style={styles.billRow}>
              <Text style={[TYPOGRAPHY.bodySm, { color: palette.text.secondary }]}>Item Total</Text>
              <Text style={[TYPOGRAPHY.bodySm, { color: palette.text.primary, fontVariant: ['tabular-nums'] }]}>
                {formatInrPaise(quote.gstBreakdown.foodSubtotalPaise, { forceDecimals: true })}
              </Text>
            </View>
            {quote.gstBreakdown.couponDiscountPaise > 0 ? (
              <View style={styles.billRow}>
                <Text style={[TYPOGRAPHY.bodySm, { color: palette.status.successText }]}>
                  Coupon Savings ({quote.bestCouponApplied?.code})
                </Text>
                <Text style={[TYPOGRAPHY.bodySm, { color: palette.status.successText, fontVariant: ['tabular-nums'] }]}>
                  -{formatInrPaise(quote.gstBreakdown.couponDiscountPaise, { forceDecimals: true })}
                </Text>
              </View>
            ) : null}
            <View style={styles.billRow}>
              <Text style={[TYPOGRAPHY.bodySm, { color: palette.text.secondary }]}>
                Single Delivery Fee ({quote.brandGroups.length} brand roof)
              </Text>
              <Text style={[TYPOGRAPHY.bodySm, { color: palette.text.primary, fontVariant: ['tabular-nums'] }]}>
                {quote.singleDeliveryFeePaise === 0
                  ? 'FREE'
                  : formatInrPaise(quote.singleDeliveryFeePaise, { forceDecimals: true })}
              </Text>
            </View>
            <View style={styles.billRow}>
              <Text style={[TYPOGRAPHY.bodySm, { color: palette.text.secondary }]}>
                Packaging + GST (Food 5% + Pkg 18%)
              </Text>
              <Text style={[TYPOGRAPHY.bodySm, { color: palette.text.primary, fontVariant: ['tabular-nums'] }]}>
                {formatInrPaise(
                  quote.gstBreakdown.packagingFeePaise + quote.gstBreakdown.totalTaxPaise,
                  { forceDecimals: true },
                )}
              </Text>
            </View>
            <View style={[styles.billRow, styles.billTotal, { borderTopColor: palette.border.subtle }]}>
              <Text style={[TYPOGRAPHY.h3, { color: palette.text.primary }]}>To Pay</Text>
              <Text style={[TYPOGRAPHY.h2, { color: palette.text.primary, fontVariant: ['tabular-nums'] }]}>
                {formatInrPaise(quote.gstBreakdown.grandTotalPaise, { forceDecimals: true })}
              </Text>
            </View>
          </View>
        ) : null}
      </ScrollView>

      <View
        style={[
          styles.footerBar,
          { backgroundColor: palette.bg.surfaceElevated, borderTopColor: palette.border.subtle },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: Boolean(quote?.hasUnavailableItems || isOffline) }}
          disabled={Boolean(quote?.hasUnavailableItems || isOffline)}
          onPress={handleCheckout}
          style={[
            styles.checkoutBtn,
            {
              backgroundColor:
                quote?.hasUnavailableItems || isOffline
                  ? palette.bg.surfaceSubtle
                  : palette.brand.platformPrimary,
            },
          ]}
        >
          <Text
            style={[
              TYPOGRAPHY.bodyLg,
              {
                color:
                  quote?.hasUnavailableItems || isOffline
                    ? palette.text.disabled
                    : palette.brand.platformPrimaryText,
                fontWeight: '800',
              },
            ]}
          >
            {isOffline
              ? 'Reconnect to Checkout'
              : quote?.hasUnavailableItems
                ? 'Resolve Sold-Out Items Above'
                : 'Proceed to Checkout'}
          </Text>
        </Pressable>
      </View>

      <CouponDrawerSheet
        visible={couponSheetOpen}
        coupons={quote?.couponEvaluations ?? []}
        activeCode={quote?.bestCouponApplied?.code ?? selectedCouponCode}
        onClose={() => setCouponSheetOpen(false)}
        onApplyCode={(code) => setCouponCode(code, false)}
        onUseBestSavings={() => setCouponCode(null, true)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[3],
    paddingHorizontal: SPACING[4],
    paddingVertical: SPACING[3],
    borderBottomWidth: 1,
  },
  iconBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollBody: {
    padding: SPACING[4],
    gap: SPACING[3],
    paddingBottom: 32,
  },
  promoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[2],
    padding: SPACING[3],
    borderRadius: RADII.md,
    borderWidth: 1,
  },
  deliveryProgress: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[2],
    padding: SPACING[3],
    borderRadius: RADII.md,
  },
  conflictCard: {
    padding: SPACING[3],
    borderRadius: RADII.md,
    borderWidth: 1,
    gap: 4,
  },
  brandGroupCard: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    padding: SPACING[3],
    gap: SPACING[3],
  },
  brandGroupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[2],
    paddingBottom: SPACING[2],
    borderBottomWidth: 1,
  },
  brandDot: {
    width: 10,
    height: 10,
    borderRadius: RADII.full,
  },
  lineItemBlock: {
    gap: SPACING[2],
  },
  lineRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING[2],
  },
  lineRight: {
    alignItems: 'flex-end',
    gap: 4,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: RADII.sm,
    minHeight: 34,
    paddingHorizontal: 6,
    gap: 8,
  },
  stepBtn: {
    width: 22,
    alignItems: 'center',
  },
  recoveryRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING[2],
  },
  recoveryBtn: {
    paddingHorizontal: SPACING[2],
    paddingVertical: 6,
    borderRadius: RADII.sm,
    borderWidth: 1,
  },
  couponBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[3],
    padding: SPACING[3],
    borderRadius: RADII.md,
    borderWidth: 1,
  },
  addonsSection: {
    gap: SPACING[2],
  },
  addonsRow: {
    gap: SPACING[2],
  },
  addonCard: {
    width: 148,
    borderRadius: RADII.md,
    borderWidth: 1,
    padding: SPACING[2],
    gap: 4,
  },
  addonImg: {
    width: '100%',
    height: 76,
    borderRadius: RADII.sm,
  },
  addonFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  addonBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: RADII.sm,
    borderWidth: 1,
  },
  billCard: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    padding: SPACING[3],
    gap: SPACING[2],
  },
  billRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  billTotal: {
    borderTopWidth: 1,
    paddingTop: SPACING[2],
    marginTop: SPACING[1],
  },
  footerBar: {
    borderTopWidth: 1,
    padding: SPACING[4],
  },
  checkoutBtn: {
    minHeight: 52,
    borderRadius: RADII.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
