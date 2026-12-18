import { Ionicons } from '@expo/vector-icons';
import { type PaymentMethod, formatInrPaise } from '@kitchenroof/shared-contracts';
import * as Haptics from 'expo-haptics';
import * as Linking from 'expo-linking';
import { useRouter } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ApiError } from '../src/api/client';
import { generateUuidV4 } from '../src/api/config';
import {
  useAddressesQuery,
  useCartQuoteQuery,
  useConfirmPaymentMutation,
  useCreateOrderMutation,
  useScheduledSlotsQuery,
} from '../src/api/hooks';
import { ErrorBanner } from '../src/components/common/ErrorBanner';
import { useAuthStore } from '../src/state/authStore';
import { useCartStore } from '../src/state/cartStore';
import { useTheme } from '../src/theme/ThemeProvider';
import { RADII, SPACING, TYPOGRAPHY } from '../src/theme/tokens';

const PAYMENT_OPTIONS: Array<{
  id: PaymentMethod;
  label: string;
  subtitle: string;
  icon: keyof typeof Ionicons.glyphMap;
}> = [
  { id: 'UPI_INTENT', label: 'UPI Intent (GPay / PhonePe / Paytm)', subtitle: 'Zero convenience fee • Instant confirm', icon: 'flash' },
  ...(Platform.OS === 'ios'
    ? [{ id: 'APPLE_PAY' as const, label: 'Apple Pay', subtitle: 'Face ID / Touch ID', icon: 'logo-apple' as const }]
    : [{ id: 'GPAY' as const, label: 'Google Pay', subtitle: '1-tap UPI', icon: 'logo-google' as const }]),
  { id: 'RAZORPAY_CARD', label: 'Razorpay Cards & Netbanking', subtitle: 'Visa, Mastercard, RuPay', icon: 'card' },
];

export default function CheckoutScreen() {
  const router = useRouter();
  const { palette } = useTheme();
  const user = useAuthStore((s) => s.user);

  const items = useCartStore((s) => s.items);
  const kitchenId = useCartStore((s) => s.kitchenId);
  const selectedCouponCode = useCartStore((s) => s.selectedCouponCode);
  const autoApplyBestCoupon = useCartStore((s) => s.autoApplyBestCoupon);
  const applyWallet = useCartStore((s) => s.applyWallet);
  const addressId = useCartStore((s) => s.addressId);
  const deliveryTiming = useCartStore((s) => s.deliveryTiming);
  const scheduledSlotId = useCartStore((s) => s.scheduledSlotId);
  const setAddressId = useCartStore((s) => s.setAddressId);
  const setApplyWallet = useCartStore((s) => s.setApplyWallet);
  const setDeliveryTiming = useCartStore((s) => s.setDeliveryTiming);
  const clearCart = useCartStore((s) => s.clearCart);

  const addressesQuery = useAddressesQuery();
  const slotsQuery = useScheduledSlotsQuery(2);
  const quoteQuery = useCartQuoteQuery();
  const createOrder = useCreateOrderMutation();
  const confirmPayment = useConfirmPaymentMutation();

  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('UPI_INTENT');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => generateUuidV4());
  const [pendingSession, setPendingSession] = useState<{
    orderId: string;
    razorpayOrderId: string;
    amountPaise: number;
    mode: 'LIVE' | 'SANDBOX';
    upiIntentUri: string | null;
  } | null>(null);

  const addresses = addressesQuery.data?.addresses ?? [];
  const selectedAddress = useMemo(() => {
    if (addressId) {
      const hit = addresses.find((a) => a.id === addressId);
      if (hit) return hit;
    }
    return addresses.find((a) => a.isDefault) ?? addresses[0] ?? null;
  }, [addressId, addresses]);

  useEffect(() => {
    if (!addressId && selectedAddress) {
      setAddressId(selectedAddress.id);
    }
  }, [addressId, selectedAddress, setAddressId]);

  useEffect(() => {
    if (!user) {
      router.replace('/auth/otp?redirectTo=/checkout');
    }
  }, [router, user]);

  const quote = quoteQuery.data;
  const slots = slotsQuery.data?.slots ?? [];
  const gst = quote?.gstBreakdown;
  const isZeroPayable = (gst?.grandTotalPaise ?? 0) === 0 && applyWallet;
  const effectiveMethod: PaymentMethod = isZeroPayable ? 'WALLET_ONLY' : paymentMethod;

  const canPay =
    Boolean(selectedAddress?.isServiceable) &&
    items.length > 0 &&
    !quote?.hasUnavailableItems &&
    (deliveryTiming === 'ASAP' || Boolean(scheduledSlotId)) &&
    !createOrder.isPending &&
    !confirmPayment.isPending;

  const handlePlaceOrder = async () => {
    if (!selectedAddress || !quote) return;
    setErrorMsg(null);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);

    try {
      const created = await createOrder.mutateAsync({
        idempotencyKey,
        body: {
          kitchenId,
          addressId: selectedAddress.id,
          items,
          couponCode: quote.bestCouponApplied?.code ?? selectedCouponCode ?? null,
          autoApplyBestCoupon,
          applyWallet,
          paymentMethod: effectiveMethod,
          deliveryTiming,
          scheduledSlotId: deliveryTiming === 'SCHEDULED' ? scheduledSlotId : null,
          contactlessInstruction: selectedAddress.contactlessInstruction,
          expectedTotalPaise: quote.gstBreakdown.grandTotalPaise,
        },
      });

      let finalOrder = created.order;

      if (created.paymentSession.provider === 'RAZORPAY' && created.paymentSession.razorpayOrderId) {
        if (created.paymentSession.upiIntentUri && effectiveMethod === 'UPI_INTENT') {
          const supported = await Linking.canOpenURL(created.paymentSession.upiIntentUri).catch(() => false);
          if (supported) {
            await Linking.openURL(created.paymentSession.upiIntentUri).catch(() => undefined);
          }
        }
        setPendingSession({
          orderId: created.order.id,
          razorpayOrderId: created.paymentSession.razorpayOrderId,
          amountPaise: created.paymentSession.amountPaise,
          mode: created.paymentSession.mode,
          upiIntentUri: created.paymentSession.upiIntentUri,
        });
        return;
      }

      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      clearCart();
      router.replace(`/tracking/${created.order.id}`);
    } catch (err) {
      // Generate fresh idempotency key for new attempt if server rejected previous payload/slot/price
      setIdempotencyKey(generateUuidV4());
      if (err instanceof ApiError) {
        setErrorMsg(err.message);
        if (err.code === 'ITEM_UNAVAILABLE' || err.code === 'PRICE_CHANGED') {
          void quoteQuery.refetch();
        }
        if (err.code === 'SLOT_UNAVAILABLE') {
          void slotsQuery.refetch();
        }
      } else {
        setErrorMsg('Checkout failed. Your cart and wallet remain untouched.');
      }
    }
  };

  const handleConfirmPendingPayment = async (outcome: 'SUCCESS' | 'FAILED') => {
    if (!pendingSession) return;
    setErrorMsg(null);
    try {
      const confirmed = await confirmPayment.mutateAsync({
        body: {
          orderId: pendingSession.orderId,
          razorpayOrderId: pendingSession.razorpayOrderId,
          razorpayPaymentId: `pay_${pendingSession.mode.toLowerCase()}_${Date.now()}`,
          razorpaySignature:
            pendingSession.mode === 'SANDBOX' ? 'sandbox_authorized' : 'live_sdk_signature',
          sandboxOutcome: pendingSession.mode === 'SANDBOX' ? outcome : undefined,
        },
      });
      setPendingSession(null);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      clearCart();
      router.replace(`/tracking/${confirmed.order.id}`);
    } catch (err) {
      setPendingSession(null);
      setIdempotencyKey(generateUuidV4());
      if (err instanceof ApiError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg('Payment was cancelled or failed. Your cart & slot remain saved—tap Pay to retry.');
      }
    }
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={[styles.safe, { backgroundColor: palette.bg.canvas }]}>
      <View style={[styles.topBar, { borderBottomColor: palette.border.subtle }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to cart"
          onPress={() => router.back()}
          style={styles.iconBtn}
        >
          <Ionicons name="arrow-back" size={22} color={palette.text.primary} />
        </Pressable>
        <Text style={[TYPOGRAPHY.h2, { color: palette.text.primary }]}>Checkout & Pay</Text>
      </View>

      <ScrollView contentContainerStyle={styles.scrollBody}>
        {errorMsg ? <ErrorBanner message={errorMsg} onRetry={() => void quoteQuery.refetch()} /> : null}

        {pendingSession ? (
          <View
            style={[
              styles.card,
              {
                backgroundColor: palette.status.infoBg,
                borderColor: palette.status.infoText,
              },
            ]}
          >
            <Text style={[TYPOGRAPHY.h3, { color: palette.status.infoText }]}>
              Complete {pendingSession.mode === 'SANDBOX' ? 'Sandbox UPI / Razorpay' : 'Payment'} ({formatInrPaise(pendingSession.amountPaise, { forceDecimals: true })})
            </Text>
            <Text style={[TYPOGRAPHY.caption, { color: palette.status.infoText }]}>
              Gateway Order: {pendingSession.razorpayOrderId}. Authorize or simulate payment cancellation below.
            </Text>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
              <Pressable
                accessibilityRole="button"
                disabled={confirmPayment.isPending}
                onPress={() => void handleConfirmPendingPayment('SUCCESS')}
                style={[styles.timingBtn, { backgroundColor: palette.status.successText, borderColor: palette.status.successText }]}
              >
                <Text style={[TYPOGRAPHY.bodySm, { color: '#FFFFFF', fontWeight: '700' }]}>
                  {confirmPayment.isPending ? 'Verifying...' : 'Authorize Payment'}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={confirmPayment.isPending}
                onPress={() => void handleConfirmPendingPayment('FAILED')}
                style={[styles.timingBtn, { backgroundColor: palette.bg.surface, borderColor: palette.status.errorText }]}
              >
                <Text style={[TYPOGRAPHY.bodySm, { color: palette.status.errorText, fontWeight: '700' }]}>
                  Cancel / Fail
                </Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {/* Delivery Address */}
        <View style={[styles.card, { backgroundColor: palette.bg.surface, borderColor: palette.border.subtle }]}>
          <View style={styles.cardHeaderRow}>
            <Text style={[TYPOGRAPHY.micro, { color: palette.text.secondary }]}>DELIVER TO</Text>
            <Pressable onPress={() => router.push('/addresses')}>
              <Text style={[TYPOGRAPHY.caption, { color: palette.brand.platformPrimary, fontWeight: '700' }]}>
                {selectedAddress ? 'Change' : '+ Add Address'}
              </Text>
            </Pressable>
          </View>

          {selectedAddress ? (
            <>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={[styles.tagPill, { backgroundColor: palette.status.infoBg }]}>
                  <Text style={[TYPOGRAPHY.micro, { color: palette.status.infoText }]}>
                    {selectedAddress.tag}
                  </Text>
                </View>
                <Text style={[TYPOGRAPHY.bodySm, { color: palette.text.primary, fontWeight: '700' }]}>
                  {selectedAddress.label} ({selectedAddress.distanceKm.toFixed(1)} km)
                </Text>
              </View>
              <Text style={[TYPOGRAPHY.caption, { color: palette.text.secondary }]}>
                {selectedAddress.flatRoomFloor}, {selectedAddress.buildingHostelName},{' '}
                {selectedAddress.streetLandmark} • {selectedAddress.pinCode}
              </Text>
              {selectedAddress.contactlessInstruction ? (
                <Text style={[TYPOGRAPHY.caption, { color: palette.status.successText, fontWeight: '600' }]}>
                  Drop note: {selectedAddress.contactlessInstruction}
                </Text>
              ) : null}
              {!selectedAddress.isServiceable ? (
                <Text style={[TYPOGRAPHY.caption, { color: palette.status.errorText, fontWeight: '700' }]}>
                  Outside 7 km kitchen delivery radius. Please pick another address.
                </Text>
              ) : null}
            </>
          ) : (
            <Pressable
              onPress={() => router.push('/addresses')}
              style={[styles.addAddrBtn, { borderColor: palette.brand.platformPrimary }]}
            >
              <Text style={[TYPOGRAPHY.bodySm, { color: palette.brand.platformPrimary, fontWeight: '700' }]}>
                Pin Delivery Address (Home / Work / Hostel)
              </Text>
            </Pressable>
          )}
        </View>

        {/* Delivery Timing: Deliver Now vs Scheduled Hold-and-Fire */}
        <View style={[styles.card, { backgroundColor: palette.bg.surface, borderColor: palette.border.subtle }]}>
          <Text style={[TYPOGRAPHY.micro, { color: palette.text.secondary }]}>
            KITCHEN TIMING (HOLD & FIRE SYNC)
          </Text>
          <View style={styles.timingRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: deliveryTiming === 'ASAP' }}
              onPress={() => setDeliveryTiming('ASAP', null)}
              style={[
                styles.timingBtn,
                {
                  backgroundColor:
                    deliveryTiming === 'ASAP' ? palette.brand.platformPrimary : palette.bg.surfaceSubtle,
                  borderColor:
                    deliveryTiming === 'ASAP' ? palette.brand.platformPrimary : palette.border.control,
                },
              ]}
            >
              <Text
                style={[
                  TYPOGRAPHY.bodySm,
                  {
                    color:
                      deliveryTiming === 'ASAP' ? palette.brand.platformPrimaryText : palette.text.primary,
                    fontWeight: '700',
                  },
                ]}
              >
                Deliver Now ({quote ? `${quote.etaSnapshot.minMinutes}–${quote.etaSnapshot.maxMinutes}m` : 'ASAP'})
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: deliveryTiming === 'SCHEDULED' }}
              onPress={() => {
                const firstOpen = slots.find((s) => s.isAvailable);
                setDeliveryTiming('SCHEDULED', firstOpen?.slotId ?? null);
              }}
              style={[
                styles.timingBtn,
                {
                  backgroundColor:
                    deliveryTiming === 'SCHEDULED'
                      ? palette.brand.platformPrimary
                      : palette.bg.surfaceSubtle,
                  borderColor:
                    deliveryTiming === 'SCHEDULED'
                      ? palette.brand.platformPrimary
                      : palette.border.control,
                },
              ]}
            >
              <Text
                style={[
                  TYPOGRAPHY.bodySm,
                  {
                    color:
                      deliveryTiming === 'SCHEDULED'
                        ? palette.brand.platformPrimaryText
                        : palette.text.primary,
                    fontWeight: '700',
                  },
                ]}
              >
                Schedule Later
              </Text>
            </Pressable>
          </View>

          {deliveryTiming === 'SCHEDULED' ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.slotList}>
              {slots.map((slot) => {
                const selected = scheduledSlotId === slot.slotId;
                return (
                  <Pressable
                    key={slot.slotId}
                    disabled={!slot.isAvailable}
                    onPress={() => setDeliveryTiming('SCHEDULED', slot.slotId)}
                    style={[
                      styles.slotCard,
                      {
                        backgroundColor: !slot.isAvailable
                          ? palette.bg.surfaceSubtle
                          : selected
                            ? palette.status.infoBg
                            : palette.bg.surface,
                        borderColor: selected ? palette.status.infoText : palette.border.subtle,
                        opacity: slot.isAvailable ? 1 : 0.55,
                      },
                    ]}
                  >
                    <Text style={[TYPOGRAPHY.micro, { color: palette.text.secondary }]}>
                      {slot.dateLabel}
                    </Text>
                    <Text style={[TYPOGRAPHY.caption, { color: palette.text.primary, fontWeight: '700' }]}>
                      {slot.windowLabel}
                    </Text>
                    <Text style={[TYPOGRAPHY.micro, { color: slot.isAvailable ? palette.status.successText : palette.status.errorText }]}>
                      {slot.isAvailable ? `${slot.remainingCapacity} slots left` : 'Cutoff passed'}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : null}
        </View>

        {/* Cross-Brand Kitchen Wallet Toggle */}
        {quote ? (
          <View style={[styles.card, { backgroundColor: palette.bg.surface, borderColor: palette.border.subtle }]}>
            <View style={styles.walletRow}>
              <View style={{ flex: 1 }}>
                <Text style={[TYPOGRAPHY.bodySm, { color: palette.text.primary, fontWeight: '700' }]}>
                  Use Kitchen Wallet Balance
                </Text>
                <Text style={[TYPOGRAPHY.caption, { color: palette.text.secondary }]}>
                  Available: {formatInrPaise(quote.walletCoinsUsed.availableRefundCreditPaise)} Refund Credit +{' '}
                  {formatInrPaise(quote.walletCoinsUsed.availableLoyaltyCoinPaise)} Coins
                </Text>
              </View>
              <Switch
                accessibilityLabel="Apply Kitchen Wallet balance"
                value={applyWallet}
                onValueChange={setApplyWallet}
                trackColor={{ true: palette.brand.platformPrimary, false: palette.border.control }}
              />
            </View>
          </View>
        ) : null}

        {/* Itemized GST & Payable Breakdown */}
        {gst ? (
          <View style={[styles.card, { backgroundColor: palette.bg.surface, borderColor: palette.border.subtle }]}>
            <Text style={[TYPOGRAPHY.micro, { color: palette.text.secondary }]}>
              TRANSPARENT GST & BILL BREAKDOWN
            </Text>
            <View style={styles.row}>
              <Text style={[TYPOGRAPHY.bodySm, { color: palette.text.secondary }]}>Food Subtotal</Text>
              <Text style={[TYPOGRAPHY.bodySm, { color: palette.text.primary, fontVariant: ['tabular-nums'] }]}>
                {formatInrPaise(gst.foodSubtotalPaise, { forceDecimals: true })}
              </Text>
            </View>
            {gst.couponDiscountPaise > 0 ? (
              <View style={styles.row}>
                <Text style={[TYPOGRAPHY.bodySm, { color: palette.status.successText }]}>
                  Promo Discount ({quote?.bestCouponApplied?.code})
                </Text>
                <Text style={[TYPOGRAPHY.bodySm, { color: palette.status.successText, fontVariant: ['tabular-nums'] }]}>
                  -{formatInrPaise(gst.couponDiscountPaise, { forceDecimals: true })}
                </Text>
              </View>
            ) : null}
            <View style={styles.row}>
              <Text style={[TYPOGRAPHY.bodySm, { color: palette.text.secondary }]}>
                Food GST (2.5% CGST + 2.5% SGST)
              </Text>
              <Text style={[TYPOGRAPHY.bodySm, { color: palette.text.primary, fontVariant: ['tabular-nums'] }]}>
                {formatInrPaise(gst.foodGstPaise, { forceDecimals: true })}
              </Text>
            </View>
            <View style={styles.row}>
              <Text style={[TYPOGRAPHY.bodySm, { color: palette.text.secondary }]}>
                Packaging Fee + 18% GST
              </Text>
              <Text style={[TYPOGRAPHY.bodySm, { color: palette.text.primary, fontVariant: ['tabular-nums'] }]}>
                {formatInrPaise(gst.packagingFeePaise + gst.packagingGstPaise, { forceDecimals: true })}
              </Text>
            </View>
            <View style={styles.row}>
              <Text style={[TYPOGRAPHY.bodySm, { color: palette.text.secondary }]}>
                Single Delivery Fee + 18% GST
              </Text>
              <Text style={[TYPOGRAPHY.bodySm, { color: palette.text.primary, fontVariant: ['tabular-nums'] }]}>
                {gst.deliveryFeePaise === 0
                  ? 'FREE'
                  : formatInrPaise(gst.deliveryFeePaise + gst.deliveryGstPaise, { forceDecimals: true })}
              </Text>
            </View>
            {gst.walletAppliedPaise > 0 ? (
              <View style={styles.row}>
                <Text style={[TYPOGRAPHY.bodySm, { color: palette.status.successText }]}>
                  Wallet Applied (Refund + Coins)
                </Text>
                <Text style={[TYPOGRAPHY.bodySm, { color: palette.status.successText, fontVariant: ['tabular-nums'] }]}>
                  -{formatInrPaise(gst.walletAppliedPaise, { forceDecimals: true })}
                </Text>
              </View>
            ) : null}
            <View style={[styles.row, styles.totalLine, { borderTopColor: palette.border.subtle }]}>
              <Text style={[TYPOGRAPHY.h3, { color: palette.text.primary }]}>Authoritative Payable</Text>
              <Text style={[TYPOGRAPHY.h2, { color: palette.text.primary, fontVariant: ['tabular-nums'] }]}>
                {formatInrPaise(gst.grandTotalPaise, { forceDecimals: true })}
              </Text>
            </View>
          </View>
        ) : null}

        {/* Payment Rail Selector */}
        {!isZeroPayable ? (
          <View style={[styles.card, { backgroundColor: palette.bg.surface, borderColor: palette.border.subtle }]}>
            <Text style={[TYPOGRAPHY.micro, { color: palette.text.secondary }]}>PAYMENT METHOD</Text>
            {PAYMENT_OPTIONS.map((opt) => {
              const selected = paymentMethod === opt.id;
              return (
                <Pressable
                  key={opt.id}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  onPress={() => setPaymentMethod(opt.id)}
                  style={[
                    styles.payOption,
                    {
                      borderColor: selected ? palette.brand.platformPrimary : palette.border.subtle,
                      backgroundColor: selected ? palette.bg.surfaceSubtle : palette.bg.surface,
                    },
                  ]}
                >
                  <Ionicons name={opt.icon} size={20} color={palette.brand.platformPrimary} />
                  <View style={{ flex: 1 }}>
                    <Text style={[TYPOGRAPHY.bodySm, { color: palette.text.primary, fontWeight: '700' }]}>
                      {opt.label}
                    </Text>
                    <Text style={[TYPOGRAPHY.caption, { color: palette.text.secondary }]}>
                      {opt.subtitle}
                    </Text>
                  </View>
                  <Ionicons
                    name={selected ? 'radio-button-on' : 'radio-button-off'}
                    size={20}
                    color={selected ? palette.brand.platformPrimary : palette.border.control}
                  />
                </Pressable>
              );
            })}
          </View>
        ) : null}
      </ScrollView>

      <View
        style={[
          styles.footer,
          { backgroundColor: palette.bg.surfaceElevated, borderTopColor: palette.border.subtle },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: !canPay }}
          disabled={!canPay}
          onPress={() => void handlePlaceOrder()}
          style={[
            styles.payBtn,
            { backgroundColor: canPay ? palette.brand.platformPrimary : palette.bg.surfaceSubtle },
          ]}
        >
          <Text
            style={[
              TYPOGRAPHY.bodyLg,
              {
                color: canPay ? palette.brand.platformPrimaryText : palette.text.disabled,
                fontWeight: '800',
              },
            ]}
          >
            {createOrder.isPending || confirmPayment.isPending
              ? 'Processing Secure Checkout...'
              : gst
                ? `Pay ${formatInrPaise(gst.grandTotalPaise, { forceDecimals: true })}`
                : 'Pay Now'}
          </Text>
        </Pressable>
      </View>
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
  iconBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  scrollBody: { padding: SPACING[4], gap: SPACING[3], paddingBottom: 32 },
  card: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    padding: SPACING[3],
    gap: SPACING[2],
  },
  cardHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  tagPill: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: RADII.xs },
  addAddrBtn: {
    minHeight: 44,
    borderRadius: RADII.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timingRow: { flexDirection: 'row', gap: SPACING[2] },
  timingBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: RADII.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING[2],
  },
  slotList: { gap: SPACING[2], paddingTop: SPACING[1] },
  slotCard: {
    padding: SPACING[2],
    borderRadius: RADII.md,
    borderWidth: 1,
    minWidth: 144,
    gap: 2,
  },
  walletRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING[2] },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  totalLine: { borderTopWidth: 1, paddingTop: SPACING[2], marginTop: SPACING[1] },
  payOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[3],
    padding: SPACING[3],
    borderRadius: RADII.md,
    borderWidth: 1,
  },
  footer: { borderTopWidth: 1, padding: SPACING[4] },
  payBtn: {
    minHeight: 52,
    borderRadius: RADII.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
