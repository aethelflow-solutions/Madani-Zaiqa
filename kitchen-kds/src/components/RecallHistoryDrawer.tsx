import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useKdsAuthStore } from '../state/authStore';
import { useKdsStore } from '../state/kdsStore';
import { optimisticRecallOrder } from '../sync/syncEngine';
import { KDS_ERGONOMICS, type KdsColorPalette } from '../theme/kdsTokens';

interface RecallHistoryDrawerProps {
  visible: boolean;
  palette: KdsColorPalette;
  onClose: () => void;
}

export function RecallHistoryDrawer({ visible, palette, onClose }: RecallHistoryDrawerProps) {
  const tickets = useKdsStore((s) => s.tickets);
  const recallHistory = useKdsStore((s) => s.recallHistory);
  const hasManager = useKdsAuthStore((s) => s.hasStaffRole(['MANAGER', 'OWNER']));
  const [msg, setMsg] = useState<string | null>(null);

  const packOrCookingTickets = tickets.filter(
    (t) => t.status === 'PACKED_AND_SEALED' || t.status === 'COOKING_AT_STATION',
  );

  const handleRecall = async (orderId: string, isSealed: boolean) => {
    setMsg(null);
    if (isSealed && !hasManager) {
      useKdsStore.getState().setPinModalOpen(true);
      setMsg('Manager or Owner PIN required to recall a PACKED & SEALED order.');
      return;
    }
    const res = await optimisticRecallOrder(orderId, 'Operator Recall Drawer');
    if (!res.ok) {
      if (res.errorCode === 'RECALL_WINDOW_EXPIRED' || res.errorCode === 'UNAUTHORIZED') {
        useKdsStore.getState().setPinModalOpen(true);
      }
      setMsg(res.errorMessage ?? 'Unable to recall ticket.');
      return;
    }
    setMsg('Recalled ticket back to prep line.');
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={[styles.backdrop, { backgroundColor: palette.bg.scrim }]}>
        <View style={[styles.card, { backgroundColor: palette.bg.surface, borderColor: palette.border.strong }]}>
          <View style={styles.header}>
            <Text style={[styles.title, { color: palette.text.primary }]}>
              Recall & Bumped History Drawer
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={onClose}
              style={[styles.closeBtn, { backgroundColor: palette.bg.surfaceElevated }]}
            >
              <Text style={{ color: palette.text.primary, fontWeight: '800' }}>CLOSE</Text>
            </Pressable>
          </View>

          {msg ? <Text style={{ color: palette.sla.amberText, fontWeight: '800' }}>{msg}</Text> : null}

          <ScrollView contentContainerStyle={{ gap: 10 }}>
            <Text style={[styles.section, { color: palette.text.secondary }]}>
              ELIGIBLE ACTIVE & SEALED TICKETS ({packOrCookingTickets.length})
            </Text>
            {packOrCookingTickets.map((t) => {
              const isSealed = t.status === 'PACKED_AND_SEALED';
              return (
                <View
                  key={t.orderId}
                  style={[styles.rowCard, { backgroundColor: palette.bg.canvas, borderColor: palette.border.strong }]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: palette.text.primary, fontWeight: '900', fontSize: 15 }}>
                      #{t.orderNumber} • {t.status}
                    </Text>
                    <Text style={{ color: palette.text.tertiary, fontSize: 12 }}>
                      {t.brandSegments.map((b) => b.brandName).join(' + ')}
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => void handleRecall(t.orderId, isSealed)}
                    style={[
                      styles.recallBtn,
                      { backgroundColor: isSealed ? palette.action.warningBg : palette.action.secondaryBg },
                    ]}
                  >
                    <Text style={{ color: '#FFF', fontWeight: '900', fontSize: 13 }}>
                      {isSealed ? 'MGR RECALL' : 'RECALL'}
                    </Text>
                  </Pressable>
                </View>
              );
            })}

            <Text style={[styles.section, { color: palette.text.secondary }]}>
              SESSION RECALL LOG ({recallHistory.length})
            </Text>
            {recallHistory.map((h) => (
              <View
                key={`${h.orderId}-${h.recalledAt}`}
                style={[styles.rowCard, { backgroundColor: palette.bg.canvas, borderColor: palette.border.subtle }]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={{ color: palette.text.primary, fontWeight: '800' }}>
                    #{h.orderNumber} recalled
                  </Text>
                  <Text style={{ color: palette.text.tertiary, fontSize: 12 }}>
                    {h.reason} • {new Date(h.recalledAt).toLocaleTimeString('en-IN')}
                  </Text>
                </View>
              </View>
            ))}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 16 },
  card: { width: '100%', maxWidth: 640, maxHeight: '88%', borderRadius: 16, borderWidth: 1.5, padding: 16, gap: 10 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  title: { fontSize: 19, fontWeight: '900' },
  closeBtn: { minHeight: KDS_ERGONOMICS.touchSecondaryHeight, paddingHorizontal: 16, borderRadius: 10, justifyContent: 'center' },
  section: { fontSize: 12, fontWeight: '900', letterSpacing: 0.6, marginTop: 4 },
  rowCard: { borderWidth: 1, borderRadius: 12, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
  recallBtn: { minHeight: KDS_ERGONOMICS.touchSecondaryHeight, paddingHorizontal: 14, borderRadius: 10, justifyContent: 'center' },
});
