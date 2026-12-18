import React from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../theme/ThemeProvider';
import { RADII, SPACING, getBreakpoint, getElevationStyle } from '../../theme/tokens';

interface AppModalProps {
  visible: boolean;
  onClose: () => void;
  children: React.ReactNode;
  variant?: 'sheet' | 'center' | 'fullscreen';
}

export function AppModal({
  visible,
  onClose,
  children,
  variant = 'sheet',
}: AppModalProps) {
  const { palette, mode } = useTheme();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const isTablet = getBreakpoint(width) === 'tablet';

  if (variant === 'fullscreen') {
    return (
      <Modal
        visible={visible}
        animationType="fade"
        transparent={false}
        onRequestClose={onClose}
        accessibilityViewIsModal
      >
        <View style={[styles.fullscreen, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
          {children}
        </View>
      </Modal>
    );
  }

  return (
    <Modal
      visible={visible}
      animationType={variant === 'sheet' ? 'slide' : 'fade'}
      transparent
      onRequestClose={onClose}
      accessibilityViewIsModal
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={[
          styles.backdrop,
          variant === 'center' ? styles.centerAlign : styles.sheetAlign,
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close dialog"
          style={StyleSheet.absoluteFill}
          onPress={onClose}
        />
        <View
          style={[
            variant === 'sheet' ? styles.sheetContainer : styles.centerContainer,
            getElevationStyle(mode, 'lg'),
            {
              backgroundColor: palette.bg.surface,
              maxHeight: Math.round(height * 0.92),
              maxWidth: isTablet ? 540 : undefined,
              width: isTablet ? 540 : variant === 'center' ? '92%' : '100%',
              paddingBottom: variant === 'sheet' ? Math.max(insets.bottom, SPACING[4]) : SPACING[4],
            },
          ]}
        >
          {variant === 'sheet' ? (
            <View style={styles.handleWrap}>
              <View style={[styles.handle, { backgroundColor: palette.border.control }]} />
            </View>
          ) : null}
          {children}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fullscreen: {
    flex: 1,
    backgroundColor: '#09090B',
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(9, 9, 11, 0.58)',
  },
  sheetAlign: {
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  centerAlign: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  sheetContainer: {
    borderTopLeftRadius: RADII.sheet,
    borderTopRightRadius: RADII.sheet,
    overflow: 'hidden',
  },
  centerContainer: {
    borderRadius: RADII.lg,
    overflow: 'hidden',
  },
  handleWrap: {
    alignItems: 'center',
    paddingTop: SPACING[2],
    paddingBottom: SPACING[1],
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: RADII.full,
    opacity: 0.45,
  },
});
