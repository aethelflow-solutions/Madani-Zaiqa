import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens';

export function OfflineBanner({ onRetry }: { onRetry?: () => void }) {
  const { palette } = useTheme();

  return (
    <View
      accessible
      accessibilityRole="alert"
      style={[
        styles.banner,
        {
          backgroundColor: palette.status.warningBg,
          borderColor: palette.status.warningText,
        },
      ]}
    >
      <Ionicons name="cloud-offline-outline" size={16} color={palette.status.warningText} />
      <Text style={[TYPOGRAPHY.caption, styles.text, { color: palette.status.warningText }]}>
        Offline • Showing cached menu & saved cart
      </Text>
      {onRetry ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Retry connection"
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          onPress={onRetry}
        >
          <Text
            style={[
              TYPOGRAPHY.caption,
              { color: palette.status.warningText, fontWeight: '700', textDecorationLine: 'underline' },
            ]}
          >
            Retry
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[2],
    paddingHorizontal: SPACING[3],
    paddingVertical: SPACING[2],
    borderRadius: RADII.md,
    borderWidth: 1,
    marginBottom: SPACING[2],
  },
  text: {
    flex: 1,
    fontWeight: '600',
  },
});
