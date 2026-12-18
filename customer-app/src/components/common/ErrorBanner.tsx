import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens';

interface ErrorBannerProps {
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
}

export function ErrorBanner({
  message,
  onRetry,
  retryLabel = 'Retry',
}: ErrorBannerProps) {
  const { palette } = useTheme();

  return (
    <View
      accessible
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={[
        styles.banner,
        {
          backgroundColor: palette.status.errorBg,
          borderColor: palette.status.errorText,
        },
      ]}
    >
      <Ionicons name="alert-circle" size={18} color={palette.status.errorText} />
      <Text style={[TYPOGRAPHY.bodySm, styles.message, { color: palette.status.errorText }]}>
        {message}
      </Text>
      {onRetry ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={retryLabel}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          onPress={onRetry}
          style={[styles.retryBtn, { borderColor: palette.status.errorText }]}
        >
          <Text style={[TYPOGRAPHY.caption, { color: palette.status.errorText, fontWeight: '700' }]}>
            {retryLabel}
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
    paddingVertical: SPACING[3],
    borderRadius: RADII.md,
    borderWidth: 1,
    marginVertical: SPACING[2],
  },
  message: {
    flex: 1,
  },
  retryBtn: {
    paddingHorizontal: SPACING[3],
    paddingVertical: 6,
    borderRadius: RADII.sm,
    borderWidth: 1,
    minHeight: 32,
    justifyContent: 'center',
  },
});
