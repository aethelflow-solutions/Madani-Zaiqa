import React, { useEffect, useState } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useTheme } from '../../theme/ThemeProvider';
import { RADII, SPACING } from '../../theme/tokens';

export function SkeletonCard() {
  const { palette, mode } = useTheme();
  const reanimatedReduced = useReducedMotion();
  const [osReduced, setOsReduced] = useState(false);
  const pulse = useSharedValue(0.55);

  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (mounted) setOsReduced(enabled);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const isReducedMotion = reanimatedReduced || osReduced;

  useEffect(() => {
    if (isReducedMotion) {
      cancelAnimation(pulse);
      pulse.value = 0.8;
      return;
    }
    pulse.value = withRepeat(withTiming(1, { duration: 1200 }), -1, true);
    return () => {
      cancelAnimation(pulse);
    };
  }, [isReducedMotion, pulse]);

  const shimmerStyle = useAnimatedStyle(() => ({
    opacity: isReducedMotion ? 1 : pulse.value,
  }));

  const blockColor = mode === 'dark' ? '#27272A' : '#E4E4E7';

  return (
    <View
      accessible
      accessibilityLabel="Loading dish"
      style={[
        styles.card,
        {
          backgroundColor: palette.bg.surface,
          borderColor: palette.border.subtle,
        },
      ]}
    >
      <View style={styles.leftCol}>
        <Animated.View style={[styles.badgeLine, shimmerStyle, { backgroundColor: blockColor }]} />
        <Animated.View style={[styles.titleLine, shimmerStyle, { backgroundColor: blockColor }]} />
        <Animated.View style={[styles.descLine, shimmerStyle, { backgroundColor: blockColor }]} />
        <Animated.View style={[styles.priceLine, shimmerStyle, { backgroundColor: blockColor }]} />
      </View>
      <Animated.View style={[styles.thumb, shimmerStyle, { backgroundColor: blockColor }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    borderRadius: RADII.md,
    borderWidth: 1,
    padding: SPACING[3],
    marginBottom: SPACING[3],
    gap: SPACING[3],
  },
  leftCol: {
    flex: 1,
    gap: SPACING[2],
  },
  badgeLine: {
    width: '45%',
    height: 14,
    borderRadius: RADII.xs,
  },
  titleLine: {
    width: '85%',
    height: 18,
    borderRadius: RADII.xs,
  },
  descLine: {
    width: '92%',
    height: 14,
    borderRadius: RADII.xs,
  },
  priceLine: {
    width: '35%',
    height: 16,
    borderRadius: RADII.xs,
    marginTop: SPACING[1],
  },
  thumb: {
    width: 100,
    height: 100,
    borderRadius: RADII.md,
  },
});
