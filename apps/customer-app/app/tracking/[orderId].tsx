import { Ionicons } from '@expo/vector-icons';
import { type Order, formatInrPaise } from '@kitchenroof/shared-contracts';
import { Image } from 'expo-image';
import * as Linking from 'expo-linking';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useCancelOrderMutation, useOrderDetailQuery } from '../../src/api/hooks';
import { ErrorBanner } from '../../src/components/common/ErrorBanner';
import { GstInvoiceModal } from '../../src/components/sheets/GstInvoiceModal';
import { TamperSealZoomModal } from '../../src/components/sheets/TamperSealZoomModal';
import { useRealtime } from '../../src/realtime/RealtimeProvider';
import { useTheme } from '../../src/theme/ThemeProvider';
import { RADII, SPACING, TYPOGRAPHY } from '../../src/theme/tokens';

export default function LiveTrackingScreen() {
  const router = useRouter();
  const { orderId } = useLocalSearchParams<{ orderId: string }>();
  const { palette } = useTheme();
  const { connectionState, subscribeToOrder } = useRealtime();

  const orderQuery = useOrderDetailQuery(orderId ?? '', 20_000);
  const cancelOrder = useCancelOrderMutation();

  const [sealModalOpen, setSealModalOpen] = useState(false);
  const [invoiceOpen, setInvoiceOpen] = useState(false);

  useEffect(() => {
    if (orderId) {
      subscribeToOrder(orderId);
    }
    return () => {
      subscribeToOrder(null);
    };
  }, [orderId, subscribeToOrder]);

  const order: Order | undefined = orderQuery.data;

  const otpDigits = order?.deliveryOtp ? order.deliveryOtp.split('') : null;
  const otpSpoken = otpDigits ? otpDigits.join(', ') : null;

  return (
    <SafeAreaView edges={['top', 'bottom']} style={[styles.safe, { backgroundColor: palette.bg.canvas }]}>
      <View style={[styles.topBar, { borderBottomColor: palette.border.subtle }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to orders"
          onPress={() => router.replace('/(tabs)/orders')}
          style={styles.iconBtn}
        >
          <Ionicons name="arrow-back" size={22} color={palette.text.primary} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={[TYPOGRAPHY.h2, { color: palette.text.primary }]}>
            {order ? `Tracking #${order.orderNumber}` : 'Live Kitchen Tracking'}
          </Text>
          <Text style={[TYPOGRAPHY.caption, { color: palette.text.secondary }]}>
            {connectionState === 'connected'
              ? 'Live Kitchen Sync Connected'
              : 'Reconnecting live updates...'}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Need help with this order"
          onPress={() => order && router.push(`/support/${order.id}`)}
        >
          <Text style={[TYPOGRAPHY.bodySm, { color: palette.brand.platformPrimary, fontWeight: '700' }]}>
            Help
          </Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.scrollBody}>
        {orderQuery.isError ? (
          <ErrorBanner
            message="Unable to load live tracking status."
            onRetry={() => void orderQuery.refetch()}
          />
        ) : null}

        {order ? (
          <>
            {/* Scheduled Hold-and-Fire Status Banner */}
            {order.status === 'SCHEDULED_HELD' ? (
              <View style={[styles.holdBanner, { backgroundColor: palette.status.infoBg }]}>
                <Ionicons name="calendar" size={18} color={palette.status.infoText} />
                <View style={{ flex: 1 }}>
                  <Text style={[TYPOGRAPHY.bodySm, { color: palette.status.infoText, fontWeight: '800' }]}>
                    Scheduled for {order.scheduledSlot?.windowLabel}
                  </Text>
                  <Text style={[TYPOGRAPHY.caption, { color: palette.status.infoText }]}>
                    Kitchen holds preparation until{' '}
                    {order.fireAt
                      ? new Date(order.fireAt).toLocaleTimeString('en-IN', {
                          hour: 'numeric',
                          minute: '2-digit',
                        })
                      : 'slot window'}
                  </Text>
                </View>
                {!order.cancelCutoffAt || Date.now() <= Date.parse(order.cancelCutoffAt) ? (
                  <Pressable
                    onPress={() => void cancelOrder.mutateAsync({ orderId: order.id })}
                    style={[styles.cancelBtn, { borderColor: palette.status.infoText }]}
                  >
                    <Text style={[TYPOGRAPHY.caption, { color: palette.status.infoText, fontWeight: '700' }]}>
                      {cancelOrder.isPending ? '...' : 'Cancel'}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}

            {/* 4-Digit Delivery OTP Card */}
            {otpDigits ? (
              <View
                accessible
                accessibilityLabel={`Delivery OTP is ${otpSpoken}. Share only after verifying tamper seal number ${order.tamperSeal?.sealCode ?? ''}.`}
                style={[styles.otpCard, { backgroundColor: palette.bg.surfaceInverse }]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={[TYPOGRAPHY.micro, { color: palette.cartBar.ctaBg }]}>
                    4-DIGIT DELIVERY HANDOVER PIN
                  </Text>
                  <Text style={[TYPOGRAPHY.caption, { color: '#D4D4D8', marginTop: 2 }]}>
                    Share with rider only after matching bag seal #{order.tamperSeal?.sealCode ?? 'SEAL'}
                  </Text>
                </View>
                <View style={styles.otpDigitsRow}>
                  {otpDigits.map((digit, idx) => (
                    <View key={`${idx}-${digit}`} style={styles.otpBox}>
                      <Text style={[TYPOGRAPHY.h1, { color: '#FFFFFF', fontVariant: ['tabular-nums'] }]}>
                        {digit}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            ) : null}

            {/* Tamper-Proof Seal & Photo Verification Badge */}
            {order.tamperSeal ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`View tamper-proof seal photo ${order.tamperSeal.sealCode}`}
                onPress={() => setSealModalOpen(true)}
                style={[
                  styles.sealCard,
                  { backgroundColor: palette.status.successBg, borderColor: palette.status.successText },
                ]}
              >
                <Image
                  source={{ uri: order.tamperSeal.sealPhotoUrl }}
                  contentFit="cover"
                  style={styles.sealThumb}
                />
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Ionicons name="shield-checkmark" size={16} color={palette.status.successText} />
                    <Text style={[TYPOGRAPHY.bodySm, { color: palette.status.successText, fontWeight: '800' }]}>
                      Tamper-Proof Seal Verified
                    </Text>
                  </View>
                  <Text style={[TYPOGRAPHY.caption, { color: palette.status.successText }]}>
                    Seal ID #{order.tamperSeal.sealCode} • Tap photo to inspect
                  </Text>
                </View>
                <Ionicons name="expand-outline" size={18} color={palette.status.successText} />
              </Pressable>
            ) : null}

            {/* Live Rider Map & Telemetry Card */}
            {order.riderSnapshot ? (
              <View
                style={[
                  styles.card,
                  { backgroundColor: palette.bg.surface, borderColor: palette.border.subtle },
                ]}
              >
                <View style={styles.riderHeader}>
                  <Ionicons name="navigate-circle" size={24} color={palette.brand.platformPrimary} />
                  <View style={{ flex: 1 }}>
                    <Text style={[TYPOGRAPHY.h3, { color: palette.text.primary }]}>
                      {order.riderSnapshot.riderNameMasked} • Arriving in{' '}
                      {order.riderSnapshot.etaMinutes} mins
                    </Text>
                    <Text style={[TYPOGRAPHY.caption, { color: palette.text.secondary }]}>
                      {order.riderSnapshot.vehicleNumberMasked} •{' '}
                      {(order.riderSnapshot.distanceRemainingMeters / 1000).toFixed(2)} km away
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Call delivery rider via masked number"
                    onPress={() =>
                      void Linking.openURL(
                        `tel:${order.riderSnapshot?.riderPhoneMasked.replace(/[^\d+]/g, '') || '+918040008842'}`,
                      ).catch(() => undefined)
                    }
                    style={[styles.callRiderBtn, { borderColor: palette.brand.platformPrimary }]}
                  >
                    <Ionicons name="call" size={14} color={palette.brand.platformPrimary} />
                    <Text style={[TYPOGRAPHY.micro, { color: palette.brand.platformPrimary }]}>
                      Call
                    </Text>
                  </Pressable>
                </View>
                <View style={[styles.mapBox, { backgroundColor: palette.bg.surfaceSubtle }]}>
                  <View style={styles.routeTrack}>
                    <View style={[styles.routeNode, { backgroundColor: palette.status.successText }]} />
                    <View style={[styles.routeTrackLine, { backgroundColor: palette.brand.platformPrimary }]} />
                    <Ionicons name="bicycle" size={18} color={palette.brand.platformPrimary} />
                    <View style={[styles.routeTrackLine, { backgroundColor: palette.border.control }]} />
                    <View style={[styles.routeNode, { backgroundColor: palette.brand.platformPrimary }]} />
                  </View>
                  <Text style={[TYPOGRAPHY.caption, { color: palette.text.secondary, fontWeight: '700' }]}>
                    Live GPS Ping: {order.riderSnapshot.lat.toFixed(4)}, {order.riderSnapshot.lng.toFixed(4)}
                  </Text>
                  <Text style={[TYPOGRAPHY.micro, { color: palette.text.tertiary }]}>
                    Pod → {order.deliveryAddressSnapshot.label} ({order.deliveryAddressSnapshot.tag})
                  </Text>
                </View>
                {order.contactlessInstruction ? (
                  <Text style={[TYPOGRAPHY.caption, { color: palette.status.infoText, fontWeight: '700' }]}>
                    Contactless Drop: {order.contactlessInstruction}
                  </Text>
                ) : null}
              </View>
            ) : null}

            {/* 6-Stage Granular KDS Milestone Stepper */}
            <View
              accessible
              accessibilityLiveRegion="polite"
              style={[
                styles.card,
                { backgroundColor: palette.bg.surface, borderColor: palette.border.subtle },
              ]}
            >
              <Text style={[TYPOGRAPHY.micro, { color: palette.text.secondary }]}>
                LIVE KITCHEN-TO-DOOR MILESTONES
              </Text>
              {order.milestones.map((m, idx) => {
                const isDone = Boolean(m.completedAt);
                return (
                  <View key={m.status} style={styles.milestoneRow}>
                    <View style={styles.stepIndicatorCol}>
                      <View
                        style={[
                          styles.stepCircle,
                          {
                            backgroundColor: m.isCurrent
                              ? palette.brand.platformPrimary
                              : isDone
                                ? palette.status.successText
                                : palette.bg.surfaceSubtle,
                          },
                        ]}
                      >
                        <Ionicons
                          name={isDone ? 'checkmark' : 'ellipse-outline'}
                          size={12}
                          color={isDone || m.isCurrent ? '#FFFFFF' : palette.text.tertiary}
                        />
                      </View>
                      {idx < order.milestones.length - 1 ? (
                        <View
                          style={[
                            styles.stepLine,
                            {
                              backgroundColor: isDone
                                ? palette.status.successText
                                : palette.border.subtle,
                            },
                          ]}
                        />
                      ) : null}
                    </View>
                    <View style={{ flex: 1, paddingBottom: SPACING[3] }}>
                      <Text
                        style={[
                          TYPOGRAPHY.bodySm,
                          {
                            color: m.isCurrent || isDone ? palette.text.primary : palette.text.tertiary,
                            fontWeight: m.isCurrent ? '800' : '600',
                          },
                        ]}
                      >
                        {m.label}
                      </Text>
                      {m.note ? (
                        <Text style={[TYPOGRAPHY.caption, { color: palette.text.secondary }]}>
                          {m.note}
                        </Text>
                      ) : null}
                    </View>
                    {m.completedAt ? (
                      <Text style={[TYPOGRAPHY.micro, { color: palette.text.tertiary }]}>
                        {new Date(m.completedAt).toLocaleTimeString('en-IN', {
                          hour: 'numeric',
                          minute: '2-digit',
                        })}
                      </Text>
                    ) : null}
                  </View>
                );
              })}
            </View>

            {/* Per-Brand Station Prep Status Chips */}
            <View
              style={[
                styles.card,
                { backgroundColor: palette.bg.surface, borderColor: palette.border.subtle },
              ]}
            >
              <Text style={[TYPOGRAPHY.micro, { color: palette.text.secondary }]}>
                MULTI-BRAND STATION STATUS ({order.brandSegments.length} BRANDS)
              </Text>
              {order.brandSegments.map((seg) => (
                <View key={seg.id} style={styles.stationRow}>
                  <View style={[styles.brandDot, { backgroundColor: seg.brandAccentHex }]} />
                  <View style={{ flex: 1 }}>
                    <Text style={[TYPOGRAPHY.bodySm, { color: palette.text.primary, fontWeight: '700' }]}>
                      {seg.brandName}
                    </Text>
                    <Text style={[TYPOGRAPHY.caption, { color: palette.text.secondary }]}>
                      {seg.items.map((i) => `${i.quantity}x ${i.name}`).join(', ')}
                    </Text>
                  </View>
                  <View style={[styles.stateChip, { backgroundColor: palette.bg.surfaceSubtle }]}>
                    <Text style={[TYPOGRAPHY.micro, { color: palette.text.primary }]}>
                      {seg.kdsTicketState.replace(/_/g, ' ')}
                    </Text>
                  </View>
                </View>
              ))}
              <Pressable
                accessibilityRole="button"
                onPress={() => setInvoiceOpen(true)}
                style={[styles.invoiceBtn, { borderColor: palette.border.control }]}
              >
                <Text style={[TYPOGRAPHY.bodySm, { color: palette.text.primary, fontWeight: '700' }]}>
                  View GST Tax Invoice ({formatInrPaise(order.gstBreakdown.grandTotalPaise)})
                </Text>
              </Pressable>
            </View>
          </>
        ) : null}
      </ScrollView>

      <TamperSealZoomModal
        visible={sealModalOpen}
        tamperSeal={order?.tamperSeal ?? null}
        fallbackPhotoUrl={order?.sealPhotoUrl}
        deliveryOtp={order?.deliveryOtp}
        onClose={() => setSealModalOpen(false)}
      />

      <GstInvoiceModal
        visible={invoiceOpen}
        order={order ?? null}
        onClose={() => setInvoiceOpen(false)}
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
  iconBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  scrollBody: { padding: SPACING[4], gap: SPACING[3], paddingBottom: 32 },
  holdBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[2],
    padding: SPACING[3],
    borderRadius: RADII.md,
  },
  cancelBtn: {
    paddingHorizontal: SPACING[3],
    paddingVertical: 6,
    borderRadius: RADII.sm,
    borderWidth: 1,
  },
  otpCard: {
    borderRadius: RADII.lg,
    padding: SPACING[4],
    gap: SPACING[3],
  },
  otpDigitsRow: { flexDirection: 'row', gap: SPACING[2] },
  otpBox: {
    flex: 1,
    minHeight: 50,
    borderRadius: RADII.md,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sealCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[3],
    padding: SPACING[3],
    borderRadius: RADII.md,
    borderWidth: 1,
  },
  sealThumb: { width: 52, height: 52, borderRadius: RADII.sm },
  card: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    padding: SPACING[3],
    gap: SPACING[2],
  },
  riderHeader: { flexDirection: 'row', alignItems: 'center', gap: SPACING[2] },
  callRiderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADII.sm,
    borderWidth: 1,
    minHeight: 34,
  },
  routeTrack: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  routeNode: { width: 10, height: 10, borderRadius: RADII.full },
  routeTrackLine: { flex: 1, height: 2 },
  mapBox: {
    padding: SPACING[3],
    borderRadius: RADII.md,
    gap: 4,
  },
  milestoneRow: { flexDirection: 'row', gap: SPACING[3] },
  stepIndicatorCol: { alignItems: 'center', width: 22 },
  stepCircle: {
    width: 22,
    height: 22,
    borderRadius: RADII.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepLine: { width: 2, flex: 1, minHeight: 18 },
  stationRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING[2], paddingVertical: 4 },
  brandDot: { width: 10, height: 10, borderRadius: RADII.full },
  stateChip: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: RADII.xs },
  invoiceBtn: {
    minHeight: 44,
    borderRadius: RADII.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: SPACING[2],
  },
});
