import { Ionicons } from '@expo/vector-icons';
import type { Allergen } from '@kitchenroof/shared-contracts';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { TYPOGRAPHY } from '../../theme/tokens';

const ALLERGEN_NAMES: Record<Allergen, string> = {
  NUTS: 'Nuts',
  DAIRY: 'Dairy',
  GLUTEN: 'Gluten',
  SOY: 'Soy',
  SHELLFISH: 'Shellfish',
  EGG: 'Egg',
  SESAME: 'Sesame',
};

export function formatAllergenName(allergen: Allergen): string {
  return ALLERGEN_NAMES[allergen];
}

export function AllergenPill({ allergen }: { allergen: Allergen }) {
  const { palette, mode } = useTheme();
  const name = ALLERGEN_NAMES[allergen];
  const borderColor = mode === 'dark' ? '#F59E0B' : '#D97706';

  return (
    <View
      accessible
      accessibilityLabel={`Contains allergen: ${name}`}
      style={[
        styles.pill,
        {
          backgroundColor: palette.status.warningBg,
          borderColor,
        },
      ]}
    >
      <Ionicons name="warning-outline" size={11} color={palette.status.warningText} />
      <Text style={[TYPOGRAPHY.micro, { color: palette.status.warningText }]}>{name}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    height: 20,
    borderRadius: 6,
    borderWidth: 1,
  },
});
