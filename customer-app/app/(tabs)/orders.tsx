import { Ionicons } from '@expo/vector-icons';
import {
  type Order,
  type ReorderPreviewResponse,
  formatInrPaise,
} from '@kitchenroof/shared-contracts';
import { FlashList } from '@shopify/flash-list';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useOrdersQuery, useReorderMutation } from '../../src/api/hooks';
import { EmptyState } from '../../src/components/common/EmptyState';
import { ErrorBanner } from '../../src/components/common/ErrorBanner';
import { GstInvoiceModal } from '../../src/components/sheets/GstInvoiceModal';
import { ReorderConflictSheet } from '../../src/components/sheets/ReorderConflictSheet';
import { useAuthStore } from '../../src/state/authStore';
import { useCartStore } from '../../src/state/cartStore';
import { useTheme } from '../../src/theme/ThemeProvider';
import { RADII, SPACING, TYPOGRAPHY, getElevationStyle } from '../../src/theme/tokens';

const ACTIVE_STATUSES = new Set([
  'PENDING_PAYMENT',
  'SCHEDULED_HELD',
  'ORDER_ACCEPTED',
  'COOKING_AT_STATION',
  'PACKED_AND_SEALED',
  'RIDER_PICKED_UP',
  'ARRIVING',
]);

export default function OrdersScreen() {
  const router = useRouter();
  const { palette, mode } = useTheme();
  const user = useAuthStore((s) => s.user);
  const ordersQuery = useOrdersQuery('ALL');
  const reorderMutation = useReorderMutation();

  const cartItems = useCartStore((s) => s.items);
  const replaceAllItems = useCartStore((s) => s.replaceAllItems);
  const mergeItems = useCartStore((s) => s.mergeItems);

  const [invoiceOrder, setInvoiceOrder] = useState<Order | null>(null);
  const [reorderPreview, setReorderPreview] = useState<ReorderPreviewResponse | null>(null);

  if (!user) {
    return (
      <SafeAreaView edges={['top']} style={[styles.safe, { backgroundColor: palette.bg.canvas }]}>
        <View style={styles.padded}>
          <Text style={[TYPOGRAPHY.h1, { color: palette.text.primary }]}>Your Orders</Text>
          <EmptyState
            icon="receipt-outline"
            title="Sign in to track & reorder meals"
            description="View live kitchen-to-door tracking, tamper-seal photos, GST invoices, and 1-tap reorders."
            actionLabel="Sign in with +91 OTP"
            onAction={() => router.push('/auth/otp?redirectTo=/(tabs)/orders')}
          />
        </View>
      </SafeAreaView>
    );
  }

  const orders = ordersQuery.data?.items ?? [];

  const handleReorder = async (orderId: string) => {
    const preview = await reorderMutation.mutateAsync(orderId);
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

  return (
    <SafeAreaView edges={['top']} style={[styles.safe, { backgroundColor: palette.bg.canvas }]}>
      <View style={styles.header}>
        <Text style={[TYPOGRAPHY.h1, { color: palette.text.primary }]}>Your Orders</Text>
        <Text style={[TYPOGRAPHY.caption, { color: palette.text.secondary }]}>
          Live KDS milestones, GST invoices & 1-tap repeat
        </Text>
      </View>

      {ordersQuery.isError ? (
        <View style={{ paddingHorizontal: SPACING[4] }}>
          <ErrorBanner
            message="Failed to load orders. Tap retry."
            onRetry={() => void ordersQuery.refetch()}
          />
        </View>
      ) : null}

      <FlashList
        data={orders}
        keyExtractor={(o) => o.id}
        getItemType={(o) => (ACTIVE_STATUSES.has(o.status) ? 'active_order' : 'past_order')}
        refreshing={ordersQuery.isRefetching}
        onRefresh={() => void ordersQuery.refetch()}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          ordersQuery.isLoading ? null : (
            <EmptyState
              icon="fast-food-outline"
              title="No orders yet"
              description="Place your first multi-brand order to earn 5% Kitchen Coins automatically."
              actionLabel="Explore Brands"
              onAction={() => router.push('/(tabs)')}
            />
          )
        }
        renderItem={({ item: order }) => {
          const isActive = ACTIVE_STATUSES.has(order.status);
          const brandSummary = order.brandSegments.map((s) => s.brandName).join(' + ');
          const itemCount = order.brandSegments.reduce(
            (sum, s) => sum + s.items.reduce((acc, i) => acc + i.quantity, 0),
            0,
          );

          return (
            <View
              style={[
                styles.orderCard,
                getElevationStyle(mode, 'sm'),
                {
                  backgroundColor: palette.bg.surface,
                  borderColor: isActive ? palette.brand.platformPrimary : palette.border.subtle,
                  borderWidth: isActive ? 1.5 : 1,
                },
              ]}
            >
              <View style={styles.cardTop}>
                <View style={{ flex: 1 }}>
                  <View style={styles.titleRow}>
                    <Text style={[TYPOGRAPHY.h3, { color: palette.text.primary }]}>
                      #{order.orderNumber}
                    </Text>
                    <View
                      style={[
                        styles.statusBadge,
                        {
                          backgroundColor: isActive
                            ? palette.status.infoBg
                            : order.status === 'DELIVERED'
                              ? palette.status.successBg
                              : palette.status.warningBg,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          TYPOGRAPHY.micro,
                          {
                            color: isActive
                              ? palette.status.infoText
                              : order.status === 'DELIVERED'
                                ? palette.status.successText
                                : palette.status.warningText,
                          },
                        ]}
                      >
                        {order.status.replace(/_/g, ' ')}
                      </Text>
                    </View>
                  </View>
                  <Text numberOfLines={1} style={[TYPOGRAPHY.bodySm, { color: palette.text.primary, fontWeight: '600' }]}>
                    {brandSummary}
                  </Text>
                  <Text style={[TYPOGRAPHY.caption, { color: palette.text.secondary }]}>
                    {itemCount} item(s) • {new Date(order.createdAt).toLocaleString('en-IN')}
                  </Text>
                </View>

                <Text
                  style={[
                    TYPOGRAPHY.h3,
                    { color: palette.text.primary, fontVariant: ['tabular-nums'] },
                  ]}
                >
                  {formatInrPaise(order.gstBreakdown.grandTotalPaise)}
                </Text>
              </View>

              {order.tamperSeal ? (
                <View style={[styles.sealStrip, { backgroundColor: palette.status.successBg }]}>
                  <Ionicons name="shield-checkmark" size={14} color={palette.status.successText} />
                  <Text style={[TYPOGRAPHY.caption, { color: palette.status.successText, fontWeight: '700' }]}>
                    Tamper Seal #{order.tamperSeal.sealCode} Verified
                  </Text>
                </View>
              ) : null}

              <View style={styles.actionsRow}>
                {isActive ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Track order ${order.orderNumber}`}
                    onPress={() => router.push(`/tracking/${order.id}`)}
                    style={[styles.primaryAction, { backgroundColor: palette.brand.platformPrimary }]}
                  >
                    <Ionicons name="navigate" size={15} color={palette.brand.platformPrimaryText} />
                    <Text
                      style={[
                        TYPOGRAPHY.bodySm,
                        { color: palette.brand.platformPrimaryText, fontWeight: '700' },
                      ]}
                    >
                      Live Track
                    </Text>
                  </Pressable>
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Reorder ${order.orderNumber}`}
                    onPress={() => void handleReorder(order.id)}
                    style={[styles.primaryAction, { backgroundColor: palette.brand.platformPrimary }]}
                  >
                    <Ionicons name="refresh" size={15} color={palette.brand.platformPrimaryText} />
                    <Text
                      style={[
                        TYPOGRAPHY.bodySm,
                        { color: palette.brand.platformPrimaryText, fontWeight: '700' },
                      ]}
                    >
                      1-Tap Reorder
                    </Text>
                  </Pressable>
                )}

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`View GST invoice for order ${order.orderNumber}`}
                  onPress={() => setInvoiceOrder(order)}
                  style={[styles.secondaryAction, { borderColor: palette.border.control }]}
                >
                  <Text style={[TYPOGRAPHY.caption, { color: palette.text.primary, fontWeight: '700' }]}>
                    GST Invoice
                  </Text>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Help with order ${order.orderNumber}`}
                  onPress={() => router.push(`/support/${order.id}`)}
                  style={[styles.secondaryAction, { borderColor: palette.border.control }]}
                >
                  <Text style={[TYPOGRAPHY.caption, { color: palette.text.primary, fontWeight: '700' }]}>
                    Help
                  </Text>
                </Pressable>
              </View>
            </View>
          );
        }}
      />

      <GstInvoiceModal
        visible={Boolean(invoiceOrder)}
        order={invoiceOrder}
        onClose={() => setInvoiceOrder(null)}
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
  padded: { padding: SPACING[4] },
  header: {
    paddingHorizontal: SPACING[4],
    paddingTop: SPACING[2],
    paddingBottom: SPACING[2],
  },
  listContent: {
    paddingHorizontal: SPACING[4],
    paddingBottom: 112,
  },
  orderCard: {
    borderRadius: RADII.lg,
    padding: SPACING[3],
    marginBottom: SPACING[3],
    gap: SPACING[2],
  },
  cardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: SPACING[2],
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[2],
    marginBottom: 4,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADII.xs,
  },
  sealStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: SPACING[2],
    paddingVertical: 6,
    borderRadius: RADII.sm,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[2],
    marginTop: 4,
  },
  primaryAction: {
    flex: 1,
    minHeight: 42,
    borderRadius: RADII.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  secondaryAction: {
    minHeight: 42,
    paddingHorizontal: SPACING[3],
    borderRadius: RADII.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
