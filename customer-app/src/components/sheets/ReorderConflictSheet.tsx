import { Ionicons } from '@expo/vector-icons';
import { type ReorderPreviewResponse, formatInrPaise } from '@kitchenroof/shared-contracts';
import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { AppModal } from '../common/AppModal';

interface ReorderConflictSheetProps {
  visible: boolean;
  preview: ReorderPreviewResponse | null;
  hasExistingCartItems: boolean;
  onClose: () => void;
  onReplaceCart: () => void;
  onMergeCart: () => void;
}

export function ReorderConflictSheet({
  visible,
  preview,
  hasExistingCartItems,
  onClose,
  onReplaceCart,
  onMergeCart,
}: ReorderConflictSheetProps) {
  const { palette } = useTheme();

  if (!preview) {
    return null;
  }

  const hasAvailableItems = preview.cartItems.length > 0;

  return (
    <AppModal visible={visible} onClose={onClose} variant="sheet">
      <View style={[styles.header, { borderBottomColor: palette.border.subtle }]}>
        <Text style={[TYPOGRAPHY.h2, { color: palette.text.primary }]}>
          Reorder Availability Check
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close reorder summary"
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          onPress={onClose}
        >
          <Ionicons name="close" size={22} color={palette.text.primary} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.body}>
        {preview.unavailableItems.length > 0 ? (
          <View
            style={[
              styles.alertCard,
              { backgroundColor: palette.status.errorBg, borderColor: palette.status.errorText },
            ]}
          >
            <Text style={[TYPOGRAPHY.bodySm, { color: palette.status.errorText, fontWeight: '700' }]}>
              Sold Out Items (Excluded)
            </Text>
            {preview.unavailableItems.map((u) => (
              <Text key={u.menuItemId} style={[TYPOGRAPHY.caption, { color: palette.status.errorText }]}>
                • {u.name}: {u.reason}
              </Text>
            ))}
          </View>
        ) : null}

        {preview.priceChanges.length > 0 ? (
          <View
            style={[
              styles.alertCard,
              { backgroundColor: palette.status.warningBg, borderColor: palette.status.warningText },
            ]}
          >
            <Text style={[TYPOGRAPHY.bodySm, { color: palette.status.warningText, fontWeight: '700' }]}>
              Menu Price Updates
            </Text>
            {preview.priceChanges.map((p) => (
              <Text key={p.menuItemId} style={[TYPOGRAPHY.caption, { color: palette.status.warningText }]}>
                • {p.name}: {formatInrPaise(p.previousUnitPaise)} → {formatInrPaise(p.currentUnitPaise)}
              </Text>
            ))}
          </View>
        ) : null}

        {hasExistingCartItems ? (
          <View
            style={[
              styles.alertCard,
              { backgroundColor: palette.status.infoBg, borderColor: palette.status.infoText },
            ]}
          >
            <Text style={[TYPOGRAPHY.bodySm, { color: palette.status.infoText, fontWeight: '700' }]}>
              You already have items in your bag
            </Text>
            <Text style={[TYPOGRAPHY.caption, { color: palette.status.infoText }]}>
              Replace your existing bag or merge these {preview.cartItems.length} available item(s)?
            </Text>
          </View>
        ) : null}

        {!hasAvailableItems ? (
          <Text style={[TYPOGRAPHY.body, { color: palette.text.secondary }]}>
            All dishes from this past order are currently sold out (Auto-86).
          </Text>
        ) : null}

        <View style={styles.actions}>
          {hasAvailableItems ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                hasExistingCartItems ? 'Replace current cart' : 'Add available items to cart'
              }
              onPress={onReplaceCart}
              style={[styles.primaryBtn, { backgroundColor: palette.brand.platformPrimary }]}
            >
              <Text style={[TYPOGRAPHY.bodyLg, { color: palette.brand.platformPrimaryText, fontWeight: '700' }]}>
                {hasExistingCartItems
                  ? 'Replace Current Cart'
                  : `Add ${preview.cartItems.length} Available Item(s) to Cart`}
              </Text>
            </Pressable>
          ) : null}

          {hasAvailableItems && hasExistingCartItems ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Merge with current cart"
              onPress={onMergeCart}
              style={[
                styles.secondaryBtn,
                { borderColor: palette.border.control, backgroundColor: palette.bg.surfaceSubtle },
              ]}
            >
              <Text style={[TYPOGRAPHY.bodyLg, { color: palette.text.primary, fontWeight: '700' }]}>
                Merge into Current Cart
              </Text>
            </Pressable>
          ) : null}
        </View>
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
  alertCard: {
    borderWidth: 1,
    borderRadius: RADII.md,
    padding: SPACING[3],
    gap: 4,
  },
  actions: {
    gap: SPACING[2],
    marginTop: SPACING[2],
  },
  primaryBtn: {
    minHeight: 50,
    borderRadius: RADII.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING[4],
  },
  secondaryBtn: {
    minHeight: 48,
    borderRadius: RADII.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING[4],
  },
});
