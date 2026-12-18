import { Ionicons } from '@expo/vector-icons';
import type { SpiceLevel } from '@kitchenroof/shared-contracts';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { TYPOGRAPHY } from '../../theme/tokens';

export function SpicePill({ level }: { level: SpiceLevel }) {
  const { palette } = useTheme();
  if (level === 'NONE') {
    return null;
  }

  const config =
    level === 'MILD'
      ? {
          bg: palette.bg.surfaceSubtle,
          fg: palette.text.secondary,
          label: 'Mild',
          filled: 1,
        }
      : level === 'MEDIUM'
        ? {
            bg: palette.status.warningBg,
            fg: palette.status.warningText,
            label: 'Medium',
            filled: 2,
          }
        : {
            bg: palette.status.errorBg,
            fg: palette.status.errorText,
            label: 'Fiery',
            filled: 3,
          };

  return (
    <View
      accessible
      accessibilityLabel={`Spice level: ${config.label}`}
      style={[styles.pill, { backgroundColor: config.bg }]}
    >
      <View style={styles.flames}>
        {[1, 2, 3].map((idx) => (
          <Ionicons
            key={idx}
            name={idx <= config.filled ? 'flame' : 'flame-outline'}
            size={10}
            color={config.fg}
          />
        ))}
      </View>
      <Text style={[TYPOGRAPHY.caption, styles.label, { color: config.fg }]}>
        {config.label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 6,
    height: 20,
    borderRadius: 6,
  },
  flames: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  label: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '600',
  },
});
