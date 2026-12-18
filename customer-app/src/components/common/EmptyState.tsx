import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens';

interface EmptyStateProps {
  icon?: keyof typeof Ionicons.glyphMap;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function EmptyState({
  icon = 'restaurant-outline',
  title,
  description,
  actionLabel,
  onAction,
}: EmptyStateProps) {
  const { palette } = useTheme();

  return (
    <View style={[styles.container, { backgroundColor: palette.bg.surface, borderColor: palette.border.subtle }]}>
      <View style={[styles.iconWrap, { backgroundColor: palette.bg.surfaceSubtle }]}>
        <Ionicons name={icon} size={28} color={palette.brand.platformPrimary} />
      </View>
      <Text style={[TYPOGRAPHY.h3, styles.title, { color: palette.text.primary }]}>{title}</Text>
      <Text style={[TYPOGRAPHY.body, styles.desc, { color: palette.text.secondary }]}>
        {description}
      </Text>
      {actionLabel && onAction ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
          onPress={onAction}
          style={({ pressed }) => [
            styles.cta,
            {
              backgroundColor: palette.brand.platformPrimary,
              opacity: pressed ? 0.9 : 1,
            },
          ]}
        >
          <Text style={[TYPOGRAPHY.bodyLg, { color: palette.brand.platformPrimaryText, fontWeight: '700' }]}>
            {actionLabel}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    padding: SPACING[6],
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: SPACING[4],
  },
  iconWrap: {
    width: 56,
    height: 56,
    borderRadius: RADII.full,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING[3],
  },
  title: {
    textAlign: 'center',
    marginBottom: SPACING[2],
  },
  desc: {
    textAlign: 'center',
    maxWidth: 320,
    marginBottom: SPACING[4],
  },
  cta: {
    minHeight: 48,
    paddingHorizontal: SPACING[5],
    borderRadius: RADII.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
