import { Ionicons } from '@expo/vector-icons';
import type { MacroInfo } from '@kitchenroof/shared-contracts';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { TYPOGRAPHY } from '../../theme/tokens';

export function MacroBadge({
  macros,
  compact = true,
}: {
  macros: MacroInfo;
  compact?: boolean;
}) {
  const { palette } = useTheme();
  const isHighProtein = macros.proteinGrams >= 25;
  const bg = isHighProtein ? palette.status.infoBg : palette.bg.surfaceSubtle;
  const fg = isHighProtein ? palette.status.infoText : palette.text.secondary;

  return (
    <View
      accessible
      accessibilityLabel={`${Math.round(macros.proteinGrams)} grams protein, ${macros.caloriesKcal} calories`}
      style={[styles.pill, { backgroundColor: bg }]}
    >
      <Ionicons name="barbell-outline" size={11} color={fg} />
      <Text style={[TYPOGRAPHY.caption, styles.text, { color: fg }]}>
        {compact
          ? `${Math.round(macros.proteinGrams)}g Protein • ${macros.caloriesKcal} kcal`
          : `${Math.round(macros.proteinGrams)}g P • ${Math.round(macros.carbsGrams)}g C • ${Math.round(macros.fatGrams)}g F • ${macros.caloriesKcal} kcal`}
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
  text: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '600',
  },
});
