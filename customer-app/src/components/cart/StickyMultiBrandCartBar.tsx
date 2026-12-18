import { Ionicons } from '@expo/vector-icons';
import {
  FREE_DELIVERY_THRESHOLD_PAISE,
  formatInrPaise,
} from '@kitchenroof/shared-contracts';
import { useRouter } from 'expo-router';
import React, { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { computeCartSummary, useCartStore } from '../../state/cartStore';
import { useTheme } from '../../theme/ThemeProvider';
import { RADII, SPACING, TYPOGRAPHY, getElevationStyle } from '../../theme/tokens';

interface StickyMultiBrandCartBarProps {
  bottomOffset?: number;
}

export function StickyMultiBrandCartBar({ bottomOffset = 0 }: StickyMultiBrandCartBarProps) {
  const router = useRouter();
  const { palette, mode } = useTheme();
  const isReducedMotion = useReducedMotion();

  const items = useCartStore((s) => s.items);
  const itemSnapshots = useCartStore((s) => s.itemSnapshots);
  const unavailableCount = useCartStore((s) => s.unavailableItemIds.length);
  const summary = computeCartSummary(items, itemSnapshots);

  const translateY = useSharedValue(summary.itemCount > 0 ? 0 : 96);
  const opacity = useSharedValue(summary.itemCount > 0 ? 1 : 0);

  useEffect(() => {
    if (summary.itemCount > 0) {
      opacity.value = withTiming(1, { duration: 150 });
      translateY.value = isReducedMotion
        ? 0
        : withSpring(0, { damping: 20, stiffness: 240 });
    } else {
      opacity.value = withTiming(0, { duration: 120 });
      translateY.value = isReducedMotion ? 96 : withTiming(96, { duration: 140 });
    }
  }, [isReducedMotion, opacity, summary.itemCount, translateY]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
    opacity: opacity.value,
  }));

  if (summary.itemCount === 0) {
    return null;
  }

  const brandCount = Math.max(1, summary.brandCount);
  const brandLabel = brandCount === 1 ? '1 Brand' : `${brandCount} Brands`;
  const itemLabel = summary.itemCount === 1 ? '1 Item' : `${summary.itemCount} Items`;
  const remainingForFree = Math.max(
    0,
    FREE_DELIVERY_THRESHOLD_PAISE - summary.estimatedSubtotalPaise,
  );
  const progressRatio = Math.min(
    1,
    summary.estimatedSubtotalPaise / FREE_DELIVERY_THRESHOLD_PAISE,
  );

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[
        styles.wrapper,
        { bottom: bottomOffset + SPACING[2] },
        animatedStyle,
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`View cart. ${brandLabel}, ${itemLabel}, subtotal ${formatInrPaise(summary.estimatedSubtotalPaise)}.`}
        onPress={() => router.push('/cart')}
        style={({ pressed }) => [
          styles.bar,
          getElevationStyle(mode, 'md'),
          {
            backgroundColor: palette.cartBar.bg,
            opacity: pressed ? 0.94 : 1,
          },
        ]}
      >
        <View style={styles.topRow}>
          <View style={styles.infoCol}>
            <Text style={[TYPOGRAPHY.caption, { color: palette.cartBar.text, opacity: 0.9 }]}>
              {brandLabel} • {itemLabel}
              {unavailableCount > 0 ? ` • ${unavailableCount} sold out` : ''}
            </Text>
            <View style={styles.amountRow}>
              <Text
                style={[
                  TYPOGRAPHY.h3,
                  { color: palette.cartBar.text, fontVariant: ['tabular-nums'] },
                ]}
              >
                {formatInrPaise(summary.estimatedSubtotalPaise)}
              </Text>
              <Text style={[TYPOGRAPHY.micro, { color: palette.cartBar.ctaBg }]}>
                1 Delivery Fee
              </Text>
            </View>
          </View>

          <View style={[styles.ctaPill, { backgroundColor: palette.cartBar.ctaBg }]}>
            <Text style={[TYPOGRAPHY.bodySm, { color: palette.cartBar.ctaText, fontWeight: '800' }]}>
              View Cart
            </Text>
            <Ionicons name="arrow-forward" size={16} color={palette.cartBar.ctaText} />
          </View>
        </View>

        <View style={styles.progressWrap}>
          <View style={styles.progressTrack}>
            <View
              style={[
                styles.progressFill,
                {
                  backgroundColor: palette.cartBar.ctaBg,
                  width: `${Math.round(progressRatio * 100)}%`,
                },
              ]}
            />
          </View>
          <Text style={[TYPOGRAPHY.micro, { color: palette.cartBar.text, opacity: 0.85 }]}>
            {remainingForFree === 0
              ? 'Free Delivery Unlocked!'
              : `Add ${formatInrPaise(remainingForFree)} more for Free Delivery`}
          </Text>
        </View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: SPACING[3],
    right: SPACING[3],
    zIndex: 40,
  },
  bar: {
    borderRadius: RADII.xl,
    paddingHorizontal: SPACING[4],
    paddingVertical: SPACING[3],
    gap: SPACING[2],
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[3],
  },
  infoCol: {
    flex: 1,
    gap: 2,
  },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[2],
  },
  ctaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: SPACING[4],
    borderRadius: RADII.full,
  },
  progressWrap: {
    gap: 4,
  },
  progressTrack: {
    height: 4,
    borderRadius: RADII.full,
    backgroundColor: 'rgba(255,255,255,0.18)',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: RADII.full,
  },
});
