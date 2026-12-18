import { Ionicons } from '@expo/vector-icons';
import { type Order, formatInrPaise } from '@kitchenroof/shared-contracts';
import React from 'react';
import { Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { AppModal } from '../common/AppModal';

interface GstInvoiceModalProps {
  visible: boolean;
  order: Order | null;
  onClose: () => void;
}

export function GstInvoiceModal({ visible, order, onClose }: GstInvoiceModalProps) {
  const { palette } = useTheme();

  if (!order) {
    return null;
  }

  const gst = order.gstBreakdown;

  const handleShare = async () => {
    const lines = [
      `KitchenRoof Tax Invoice ${order.taxInvoice.invoiceNumber}`,
      `Order: ${order.orderNumber}`,
      `Entity: ${order.taxInvoice.legalEntityName}`,
      `GSTIN: ${order.taxInvoice.gstin} | FSSAI: ${order.taxInvoice.fssaiLicenseNumber}`,
      `Food Subtotal: ${formatInrPaise(gst.foodSubtotalPaise, { forceDecimals: true })}`,
      `Coupon Savings: -${formatInrPaise(gst.couponDiscountPaise, { forceDecimals: true })}`,
      `Food GST (2.5% CGST + 2.5% SGST): ${formatInrPaise(gst.foodGstPaise, { forceDecimals: true })}`,
      `Packaging (${formatInrPaise(gst.packagingFeePaise, { forceDecimals: true })}) + 18% GST: ${formatInrPaise(gst.packagingFeePaise + gst.packagingGstPaise, { forceDecimals: true })}`,
      `Delivery (${formatInrPaise(gst.deliveryFeePaise, { forceDecimals: true })}) + 18% GST: ${formatInrPaise(gst.deliveryFeePaise + gst.deliveryGstPaise, { forceDecimals: true })}`,
      `Wallet Applied: -${formatInrPaise(gst.walletAppliedPaise, { forceDecimals: true })}`,
      `Total Paid: ${formatInrPaise(gst.grandTotalPaise, { forceDecimals: true })}`,
    ];
    await Share.share({
      title: `Tax Invoice ${order.taxInvoice.invoiceNumber}`,
      message: lines.join('\n'),
    }).catch(() => undefined);
  };

  return (
    <AppModal visible={visible} onClose={onClose} variant="sheet">
      <View style={[styles.header, { borderBottomColor: palette.border.subtle }]}>
        <View>
          <Text style={[TYPOGRAPHY.h2, { color: palette.text.primary }]}>GST Tax Invoice</Text>
          <Text style={[TYPOGRAPHY.caption, { color: palette.text.secondary }]}>
            {order.taxInvoice.invoiceNumber} • Order #{order.orderNumber}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close GST tax invoice"
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          onPress={onClose}
        >
          <Ionicons name="close" size={22} color={palette.text.primary} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.body}>
        <View
          style={[
            styles.card,
            { backgroundColor: palette.bg.surfaceSubtle, borderColor: palette.border.subtle },
          ]}
        >
          <Text style={[TYPOGRAPHY.bodySm, { color: palette.text.primary, fontWeight: '700' }]}>
            {order.taxInvoice.legalEntityName}
          </Text>
          <Text style={[TYPOGRAPHY.caption, { color: palette.text.secondary }]}>
            GSTIN: {order.taxInvoice.gstin}
          </Text>
          <Text style={[TYPOGRAPHY.caption, { color: palette.text.secondary }]}>
            FSSAI License: {order.taxInvoice.fssaiLicenseNumber}
          </Text>
          <Text style={[TYPOGRAPHY.caption, { color: palette.text.tertiary }]}>
            Issued: {new Date(order.taxInvoice.issuedAt).toLocaleString('en-IN')}
          </Text>
          {order.taxInvoice.paymentReferenceId ? (
            <Text style={[TYPOGRAPHY.caption, { color: palette.text.tertiary }]}>
              Payment Ref: {order.taxInvoice.paymentReferenceId}
            </Text>
          ) : null}
        </View>

        <View style={[styles.card, { borderColor: palette.border.subtle }]}>
          <Text style={[TYPOGRAPHY.micro, { color: palette.text.secondary }]}>
            ITEMIZED MULTI-BRAND SUMMARY
          </Text>
          {order.brandSegments.map((seg) => (
            <View key={seg.id} style={styles.brandBlock}>
              <Text style={[TYPOGRAPHY.bodySm, { color: palette.text.primary, fontWeight: '700' }]}>
                {seg.brandName}
              </Text>
              {seg.items.map((line) => (
                <View key={line.id} style={styles.row}>
                  <Text style={[TYPOGRAPHY.caption, { color: palette.text.secondary, flex: 1 }]}>
                    {line.quantity}x {line.name}
                  </Text>
                  <Text
                    style={[
                      TYPOGRAPHY.caption,
                      { color: palette.text.primary, fontVariant: ['tabular-nums'] },
                    ]}
                  >
                    {formatInrPaise(line.lineTotalPaise, { forceDecimals: true })}
                  </Text>
                </View>
              ))}
            </View>
          ))}
        </View>

        <View style={[styles.card, { borderColor: palette.border.subtle }]}>
          <Text style={[TYPOGRAPHY.micro, { color: palette.text.secondary }]}>
            GST & TAX BREAKDOWN (SAC 996331 / 996332)
          </Text>
          <InvoiceRow
            label="Food Subtotal"
            value={formatInrPaise(gst.foodSubtotalPaise, { forceDecimals: true })}
          />
          {gst.couponDiscountPaise > 0 ? (
            <InvoiceRow
              label={`Coupon Discount${order.appliedCouponCode ? ` (${order.appliedCouponCode})` : ''}`}
              value={`-${formatInrPaise(gst.couponDiscountPaise, { forceDecimals: true })}`}
              accent={palette.status.successText}
            />
          ) : null}
          <InvoiceRow
            label="Taxable Food Value"
            value={formatInrPaise(gst.taxableFoodPaise, { forceDecimals: true })}
          />
          <InvoiceRow
            label="Food CGST (2.5%)"
            value={formatInrPaise(gst.cgstFoodPaise, { forceDecimals: true })}
          />
          <InvoiceRow
            label="Food SGST (2.5%)"
            value={formatInrPaise(gst.sgstFoodPaise, { forceDecimals: true })}
          />
          <InvoiceRow
            label="Packaging Fee"
            value={formatInrPaise(gst.packagingFeePaise, { forceDecimals: true })}
          />
          <InvoiceRow
            label="Packaging CGST (9%) + SGST (9%)"
            value={`${formatInrPaise(gst.cgstPackagingPaise, { forceDecimals: true })} + ${formatInrPaise(gst.sgstPackagingPaise, { forceDecimals: true })}`}
          />
          <InvoiceRow
            label="Delivery Fee"
            value={formatInrPaise(gst.deliveryFeePaise, { forceDecimals: true })}
          />
          {gst.deliveryGstPaise > 0 ? (
            <InvoiceRow
              label="Delivery CGST (9%) + SGST (9%)"
              value={`${formatInrPaise(gst.cgstDeliveryPaise, { forceDecimals: true })} + ${formatInrPaise(gst.sgstDeliveryPaise, { forceDecimals: true })}`}
            />
          ) : null}
          {gst.walletAppliedPaise > 0 ? (
            <InvoiceRow
              label="Kitchen Wallet Applied"
              value={`-${formatInrPaise(gst.walletAppliedPaise, { forceDecimals: true })}`}
              accent={palette.status.successText}
            />
          ) : null}

          <View style={[styles.divider, { backgroundColor: palette.border.subtle }]} />
          <View style={styles.row}>
            <Text style={[TYPOGRAPHY.h3, { color: palette.text.primary }]}>Total Paid</Text>
            <Text
              style={[
                TYPOGRAPHY.h2,
                { color: palette.text.primary, fontVariant: ['tabular-nums'] },
              ]}
            >
              {formatInrPaise(gst.grandTotalPaise, { forceDecimals: true })}
            </Text>
          </View>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Share GST Tax Invoice"
          onPress={() => void handleShare()}
          style={[styles.shareBtn, { backgroundColor: palette.brand.platformPrimary }]}
        >
          <Ionicons name="share-outline" size={18} color={palette.brand.platformPrimaryText} />
          <Text style={[TYPOGRAPHY.bodyLg, { color: palette.brand.platformPrimaryText, fontWeight: '700' }]}>
            Share Invoice Summary
          </Text>
        </Pressable>
      </ScrollView>
    </AppModal>
  );
}

function InvoiceRow({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent?: string;
}) {
  const { palette } = useTheme();
  return (
    <View style={styles.row}>
      <Text style={[TYPOGRAPHY.caption, { color: palette.text.secondary, flex: 1 }]}>
        {label}
      </Text>
      <Text
        style={[
          TYPOGRAPHY.caption,
          { color: accent ?? palette.text.primary, fontWeight: '600', fontVariant: ['tabular-nums'] },
        ]}
      >
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING[4],
    paddingBottom: SPACING[3],
    borderBottomWidth: 1,
  },
  body: {
    padding: SPACING[4],
    gap: SPACING[3],
  },
  card: {
    borderWidth: 1,
    borderRadius: RADII.md,
    padding: SPACING[3],
    gap: 6,
  },
  brandBlock: {
    gap: 4,
    marginTop: 4,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACING[2],
  },
  divider: {
    height: 1,
    marginVertical: SPACING[1],
  },
  shareBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING[2],
    height: 50,
    borderRadius: RADII.md,
  },
});
