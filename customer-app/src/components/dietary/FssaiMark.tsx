import { Ionicons } from '@expo/vector-icons';
import type { DietaryTag, FssaiMark as FssaiMarkType } from '@kitchenroof/shared-contracts';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens';

interface FssaiMarkProps {
  mark: FssaiMarkType;
  size?: number;
}

const FSSAI_LABELS: Record<FssaiMarkType, string> = {
  VEG: 'Vegetarian',
  NON_VEG: 'Non-Vegetarian',
  EGG: 'Contains Egg',
};

/**
 * FSSAI 2021-compliant dietary geometry:
 * - VEG: green circle inside square
 * - NON_VEG: red upward equilateral triangle inside square
 * - EGG: amber circle inside square
 */
export function FssaiMark({ mark, size = 14 }: FssaiMarkProps) {
  const { palette } = useTheme();
  const color =
    mark === 'VEG'
      ? palette.fssai.veg
      : mark === 'NON_VEG'
        ? palette.fssai.nonVeg
        : palette.fssai.egg;

  const triangleHalf = Math.round(size * 0.25);
  const triangleHeight = Math.round(size * 0.44);
  const circleSize = Math.round(size * 0.43);

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={FSSAI_LABELS[mark]}
      style={[
        styles.box,
        {
          width: size,
          height: size,
          borderColor: color,
        },
      ]}
    >
      {mark === 'NON_VEG' ? (
        <View
          style={{
            width: 0,
            height: 0,
            borderLeftWidth: triangleHalf,
            borderRightWidth: triangleHalf,
            borderBottomWidth: triangleHeight,
            borderLeftColor: 'transparent',
            borderRightColor: 'transparent',
            borderBottomColor: color,
          }}
        />
      ) : (
        <View
          style={{
            width: circleSize,
            height: circleSize,
            borderRadius: circleSize / 2,
            backgroundColor: color,
          }}
        />
      )}
    </View>
  );
}

export function getFssaiLabel(mark: FssaiMarkType): string {
  return FSSAI_LABELS[mark];
}

export function DietaryTagPill({ tag }: { tag: DietaryTag }) {
  const { palette } = useTheme();
  if (tag !== 'VEGAN' && tag !== 'HALAL') {
    return null;
  }

  const label = tag === 'VEGAN' ? 'Vegan' : 'Halal Certified';
  const shortText = tag === 'VEGAN' ? 'Vegan' : 'Halal';
  const iconName = tag === 'VEGAN' ? 'leaf-outline' : 'shield-checkmark-outline';

  return (
    <View
      accessible
      accessibilityLabel={label}
      style={[
        styles.pill,
        {
          backgroundColor: palette.status.successBg,
        },
      ]}
    >
      <Ionicons name={iconName} size={11} color={palette.status.successText} />
      <Text style={[TYPOGRAPHY.caption, styles.pillText, { color: palette.status.successText }]}>
        {shortText}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    borderWidth: 1.5,
    borderRadius: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    height: 20,
    borderRadius: 6,
  },
  pillText: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '600',
  },
});
