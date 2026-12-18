import { Ionicons } from '@expo/vector-icons';
import { type CouponEvaluation, formatInrPaise } from '@kitchenroof/shared-contracts';
import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { AppModal } from '../common/AppModal';

interface CouponDrawerSheetProps {
  visible: boolean;
  coupons: CouponEvaluation[];
  activeCode: string | null;
  onClose: () => void;
  onApplyCode: (code: string) => void;
  onUseBestSavings: () => void;
}

export function CouponDrawerSheet({
  visible,
  coupons,
  activeCode,
  onClose,
  onApplyCode,
  onUseBestSavings,
}: CouponDrawerSheetProps) {
  const { palette } = useTheme();
  const [manualCode, setManualCode] = useState('');
  const [manualError, setManualError] = useState<string | null>(null);

  const eligible = useMemo(
    () =>
      [...coupons]
        .filter((c) => c.isEligible)
        .sort((a, b) => b.savingsPaise - a.savingsPaise),
    [coupons],
  );
  const ineligible = useMemo(() => coupons.filter((c) => !c.isEligible), [coupons]);

  const handleManualSubmit = () => {
    const cleaned = manualCode.trim().toUpperCase();
    if (cleaned.length < 3) {
      setManualError('Enter a valid promo code (min 3 characters).');
      return;
    }
    setManualError(null);
    onApplyCode(cleaned);
    setManualCode('');
    onClose();
  };

  return (
    <AppModal visible={visible} onClose={onClose} variant="sheet">
      <View style={[styles.header, { borderBottomColor: palette.border.subtle }]}>
        <Text style={[TYPOGRAPHY.h2, { color: palette.text.primary }]}>
          Apply Coupon & Savings
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close coupons sheet"
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          onPress={onClose}
        >
          <Ionicons name="close" size={22} color={palette.text.primary} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.inputRow}>
          <TextInput
            value={manualCode}
            onChangeText={(txt) => {
              setManualCode(txt.toUpperCase());
              setManualError(null);
            }}
            autoCapitalize="characters"
            placeholder="Enter Promo Code (e.g. FEAST20)"
            placeholderTextColor={palette.text.tertiary}
            accessibilityLabel="Promo code input"
            style={[
              styles.input,
              {
                color: palette.text.primary,
                backgroundColor: palette.bg.surfaceSubtle,
                borderColor: manualError ? palette.status.errorText : palette.border.control,
              },
            ]}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Apply promo code"
            onPress={handleManualSubmit}
            style={[styles.applyBtn, { backgroundColor: palette.brand.platformPrimary }]}
          >
            <Text style={[TYPOGRAPHY.bodySm, { color: palette.brand.platformPrimaryText, fontWeight: '700' }]}>
              Apply
            </Text>
          </Pressable>
        </View>
        {manualError ? (
          <Text style={[TYPOGRAPHY.caption, { color: palette.status.errorText }]}>
            {manualError}
          </Text>
        ) : null}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Auto-apply best savings coupon"
          onPress={() => {
            onUseBestSavings();
            onClose();
          }}
          style={[styles.autoBestBtn, { backgroundColor: palette.status.successBg }]}
        >
          <Ionicons name="sparkles" size={16} color={palette.status.successText} />
          <Text style={[TYPOGRAPHY.bodySm, { color: palette.status.successText, fontWeight: '700' }]}>
            Auto-Select Best Savings For My Cart
          </Text>
        </Pressable>

        {eligible.length > 0 ? (
          <View style={styles.section}>
            <Text style={[TYPOGRAPHY.micro, { color: palette.text.secondary }]}>
              ELIGIBLE COUPONS ({eligible.length})
            </Text>
            {eligible.map((coupon, index) => {
              const isApplied = activeCode === coupon.code;
              const isBest = index === 0;
              return (
                <View
                  key={coupon.code}
                  style={[
                    styles.couponCard,
                    {
                      backgroundColor: palette.bg.surface,
                      borderColor: isApplied
                        ? palette.status.successText
                        : palette.border.subtle,
                    },
                  ]}
                >
                  <View style={styles.couponTop}>
                    <View style={styles.codeRow}>
                      <View style={[styles.codeTag, { backgroundColor: palette.bg.surfaceSubtle }]}>
                        <Text style={[TYPOGRAPHY.bodySm, { color: palette.text.primary, fontWeight: '800' }]}>
                          {coupon.code}
                        </Text>
                      </View>
                      {isBest ? (
                        <View style={[styles.bestBadge, { backgroundColor: palette.status.successBg }]}>
                          <Text style={[TYPOGRAPHY.micro, { color: palette.status.successText }]}>
                            BEST VALUE
                          </Text>
                        </View>
                      ) : null}
                    </View>

                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={isApplied ? `${coupon.code} applied` : `Apply ${coupon.code}`}
                      onPress={() => {
                        onApplyCode(coupon.code);
                        onClose();
                      }}
                      style={[
                        styles.cardApplyBtn,
                        {
                          backgroundColor: isApplied
                            ? palette.status.successBg
                            : palette.brand.platformPrimary,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          TYPOGRAPHY.caption,
                          {
                            color: isApplied
                              ? palette.status.successText
                              : palette.brand.platformPrimaryText,
                            fontWeight: '700',
                          },
                        ]}
                      >
                        {isApplied ? 'Applied' : `Save ${formatInrPaise(coupon.savingsPaise)}`}
                      </Text>
                    </Pressable>
                  </View>

                  <Text style={[TYPOGRAPHY.bodySm, { color: palette.text.primary, fontWeight: '600' }]}>
                    {coupon.title}
                  </Text>
                  <Text style={[TYPOGRAPHY.caption, { color: palette.text.secondary }]}>
                    {coupon.description}
                  </Text>
                </View>
              );
            })}
          </View>
        ) : null}

        {ineligible.length > 0 ? (
          <View style={styles.section}>
            <Text style={[TYPOGRAPHY.micro, { color: palette.text.secondary }]}>
              UNLOCK MORE OFFERS ({ineligible.length})
            </Text>
            {ineligible.map((coupon) => (
              <View
                key={coupon.code}
                style={[
                  styles.couponCard,
                  {
                    backgroundColor: palette.bg.surfaceSubtle,
                    borderColor: palette.border.subtle,
                  },
                ]}
              >
                <View style={styles.couponTop}>
                  <Text style={[TYPOGRAPHY.bodySm, { color: palette.text.secondary, fontWeight: '800' }]}>
                    {coupon.code}
                  </Text>
                  {coupon.shortfallPaise ? (
                    <Text style={[TYPOGRAPHY.caption, { color: palette.status.warningText, fontWeight: '700' }]}>
                      Add {formatInrPaise(coupon.shortfallPaise)} more
                    </Text>
                  ) : null}
                </View>
                <Text style={[TYPOGRAPHY.bodySm, { color: palette.text.secondary }]}>
                  {coupon.title}
                </Text>
                {coupon.ineligibleReason ? (
                  <Text style={[TYPOGRAPHY.caption, { color: palette.text.tertiary }]}>
                    {coupon.ineligibleReason}
                  </Text>
                ) : null}
              </View>
            ))}
          </View>
        ) : null}
      </ScrollView>
    </AppModal>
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
  inputRow: {
    flexDirection: 'row',
    gap: SPACING[2],
  },
  input: {
    flex: 1,
    height: 48,
    borderRadius: RADII.sm,
    borderWidth: 1,
    paddingHorizontal: SPACING[3],
    fontWeight: '700',
  },
  applyBtn: {
    height: 48,
    paddingHorizontal: SPACING[4],
    borderRadius: RADII.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  autoBestBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING[2],
    minHeight: 44,
    borderRadius: RADII.md,
    paddingHorizontal: SPACING[3],
  },
  section: {
    gap: SPACING[2],
    marginTop: SPACING[1],
  },
  couponCard: {
    borderWidth: 1,
    borderRadius: RADII.md,
    padding: SPACING[3],
    gap: 4,
  },
  couponTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[2],
    marginBottom: 4,
  },
  codeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  codeTag: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: RADII.xs,
  },
  bestBadge: {
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: RADII.xs,
  },
  cardApplyBtn: {
    minHeight: 34,
    paddingHorizontal: SPACING[3],
    borderRadius: RADII.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
