import React, { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { KdsApiError, kdsApiClient } from '../api/kdsClient';
import { useKdsAuthStore } from '../state/authStore';
import { useKdsStore } from '../state/kdsStore';
import { KDS_ERGONOMICS, STAFF_ROLE_LABELS, type KdsColorPalette } from '../theme/kdsTokens';

interface StaffPinModalProps {
  visible: boolean;
  palette: KdsColorPalette;
  onClose: () => void;
}

const DEV_PIN_CHIPS =
  typeof __DEV__ !== 'undefined' && __DEV__
    ? [
        { label: 'Chef (Dev)', pin: '1111' },
        { label: 'Expo (Dev)', pin: '2222' },
        { label: 'Manager (Dev)', pin: '3333' },
        { label: 'Owner (Dev)', pin: '9999' },
      ]
    : [];

export function StaffPinModal({ visible, palette, onClose }: StaffPinModalProps) {
  const kitchenId = useKdsStore((s) => s.kitchenId);
  const currentStaff = useKdsAuthStore((s) => s.staffSession);
  const setStaffSession = useKdsAuthStore((s) => s.setStaffSession);
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleDigit = (digit: string) => {
    if (pin.length < 6) {
      setError(null);
      setPin((prev) => `${prev}${digit}`);
    }
  };

  const submitPin = async (overridePin?: string) => {
    const candidate = overridePin ?? pin;
    if (candidate.length < 4) {
      setError('Enter 4–6 digit Staff PIN.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await kdsApiClient.verifyStaffPin(kitchenId, candidate);
      setStaffSession(
        {
          staffId: res.staffId,
          staffName: res.staffName,
          role: res.role,
          assignedStation: res.assignedStation,
          kitchenId: res.kitchenId,
          staffActionToken: res.staffActionToken,
          expiresAtMs: Date.now() + res.expiresInSeconds * 1000,
        },
        candidate,
      );
      setPin('');
      onClose();
    } catch (err) {
      if (!(err instanceof KdsApiError) || err.statusCode >= 500) {
        const offlineSession = useKdsAuthStore.getState().verifyOfflinePin(kitchenId, candidate);
        if (offlineSession) {
          setPin('');
          onClose();
          return;
        }
      }
      setError(err instanceof KdsApiError ? err.message : 'Unable to verify Staff PIN (offline PIN cache miss).');
      setPin('');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={[styles.backdrop, { backgroundColor: palette.bg.scrim }]}>
        <View
          style={[
            styles.card,
            { backgroundColor: palette.bg.surface, borderColor: palette.border.strong },
          ]}
        >
          <View style={styles.topRow}>
            <Text style={[styles.title, { color: palette.text.primary }]}>
              Switch Kitchen Staff PIN
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close Staff PIN keypad"
              onPress={onClose}
              style={[styles.closeBtn, { backgroundColor: palette.bg.surfaceElevated }]}
            >
              <Text style={{ color: palette.text.primary, fontWeight: '800' }}>CLOSE</Text>
            </Pressable>
          </View>

          {currentStaff ? (
            <Text style={[styles.currentStaff, { color: palette.sla.greenText }]}>
              Active: {currentStaff.staffName} ({STAFF_ROLE_LABELS[currentStaff.role]})
            </Text>
          ) : (
            <Text style={[styles.currentStaff, { color: palette.text.secondary }]}>
              PIN unlocks role-protected actions (Pause, Wastage, Recall, P&L)
            </Text>
          )}

          <View
            style={[
              styles.pinDisplay,
              { backgroundColor: palette.bg.canvas, borderColor: palette.border.strong },
            ]}
          >
            <Text style={[styles.pinDots, { color: palette.text.primary }]}>
              {pin.length > 0 ? '• '.repeat(pin.length).trim() : 'Enter 4–6 digit PIN'}
            </Text>
          </View>

          {error ? <Text style={{ color: palette.sla.redText, fontWeight: '700' }}>{error}</Text> : null}

          <View style={styles.keypad}>
            {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'CLR', '0', 'OK'].map((k) => (
              <Pressable
                key={k}
                disabled={submitting}
                accessibilityRole="button"
                accessibilityLabel={`PIN key ${k}`}
                onPress={() => {
                  if (k === 'CLR') {
                    setPin('');
                    setError(null);
                  } else if (k === 'OK') {
                    void submitPin();
                  } else {
                    handleDigit(k);
                  }
                }}
                style={[
                  styles.key,
                  {
                    backgroundColor:
                      k === 'OK'
                        ? palette.action.primaryBg
                        : k === 'CLR'
                          ? palette.action.warningBg
                          : palette.bg.surfaceElevated,
                  },
                ]}
              >
                <Text style={[styles.keyText, { color: palette.text.primary }]}>{k}</Text>
              </Pressable>
            ))}
          </View>

          {__DEV__ && DEV_PIN_CHIPS.length > 0 ? (
            <View style={styles.devRow}>
              {DEV_PIN_CHIPS.map((c) => (
                <Pressable
                  key={c.pin}
                  onPress={() => void submitPin(c.pin)}
                  style={[styles.devChip, { backgroundColor: palette.bg.canvas, borderColor: palette.border.subtle }]}
                >
                  <Text style={{ color: palette.text.secondary, fontSize: 12, fontWeight: '700' }}>
                    {c.label}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    borderRadius: 16,
    borderWidth: 1.5,
    padding: 18,
    gap: 12,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  title: {
    fontSize: 19,
    fontWeight: '800',
  },
  closeBtn: {
    minHeight: KDS_ERGONOMICS.touchSecondaryHeight,
    paddingHorizontal: 14,
    borderRadius: 10,
    justifyContent: 'center',
  },
  currentStaff: {
    fontSize: 13,
    fontWeight: '700',
  },
  pinDisplay: {
    minHeight: 56,
    borderRadius: 10,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  pinDots: {
    fontSize: 22,
    fontWeight: '900',
    letterSpacing: 3,
  },
  keypad: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    justifyContent: 'center',
  },
  key: {
    width: '30%',
    minHeight: KDS_ERGONOMICS.touchPrimaryHeight,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  keyText: {
    fontSize: 20,
    fontWeight: '800',
  },
  devRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  devChip: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
});
