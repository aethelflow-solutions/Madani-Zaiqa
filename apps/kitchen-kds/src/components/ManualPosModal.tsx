import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { KdsApiError, kdsApiClient } from '../api/kdsClient';
import { createMutationId } from '../config/env';
import { useKdsAuthStore } from '../state/authStore';
import { useKdsStore } from '../state/kdsStore';
import { KDS_ERGONOMICS, type KdsColorPalette } from '../theme/kdsTokens';

interface ManualPosModalProps {
  visible: boolean;
  palette: KdsColorPalette;
  onClose: () => void;
}

export function ManualPosModal({ visible, palette, onClose }: ManualPosModalProps) {
  const kitchenId = useKdsStore((s) => s.kitchenId);
  const menuItems = useKdsStore((s) => s.menuItems);
  const upsertTicket = useKdsStore((s) => s.upsertTicket);
  const hasExpoOrMgr = useKdsAuthStore((s) => s.hasStaffRole(['EXPO', 'MANAGER', 'OWNER']));

  const [channel, setChannel] = useState<'WHATSAPP_POS' | 'PHONE_POS'>('WHATSAPP_POS');
  const [fulfillment, setFulfillment] = useState<'DELIVERY' | 'SELF_PICKUP'>('DELIVERY');
  const [paymentMode, setPaymentMode] = useState<'UPI_COLLECTED' | 'CASH_AT_COUNTER' | 'PAY_ON_DELIVERY'>('UPI_COLLECTED');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [addressText, setAddressText] = useState('');
  const [brandFilter, setBrandFilter] = useState<string>('ALL');
  const [selectedItemId, setSelectedItemId] = useState<string>('');
  const [qty, setQty] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const brandList = Array.from(new Set(menuItems.map((m) => m.brandName))).filter(Boolean);
  const availableDishes = menuItems.filter(
    (m) => m.isAvailable && (brandFilter === 'ALL' || m.brandName === brandFilter),
  );
  const activeDish =
    availableDishes.find((d) => d.id === selectedItemId) ?? availableDishes[0];

  const handleSubmit = async () => {
    if (!hasExpoOrMgr) {
      useKdsStore.getState().setPinModalOpen(true);
      setError('Verify Expo, Manager, or Owner Staff PIN first.');
      return;
    }
    if (!activeDish || !name.trim() || phone.trim().length < 10) {
      setError('Enter customer name, 10-digit Indian phone, and pick a dish.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const defaultMods = activeDish.modifierGroups
        .filter((g) => g.minSelect > 0)
        .map((g) => g.options.find((o) => o.isDefault && o.isAvailable)?.id ?? g.options[0]?.id)
        .filter((id): id is string => Boolean(id));

      const res = await kdsApiClient.createManualPosOrder(
        {
          kitchenId,
          channel,
          customerName: name.trim(),
          customerPhone: phone.trim(),
          fulfillmentType: fulfillment,
          deliveryAddressText: fulfillment === 'DELIVERY' ? addressText.trim() || null : null,
          paymentCollectionMode: paymentMode,
          items: [
            {
              menuItemId: activeDish.id,
              quantity: qty,
              selectedModifierOptionIds: defaultMods,
              comboUpgradeId: null,
            },
          ],
        },
        createMutationId(),
      );
      upsertTicket(res.ticket);
      setName('');
      setPhone('');
      setAddressText('');
      setQty(1);
      onClose();
    } catch (err) {
      setError(err instanceof KdsApiError ? err.message : 'Failed to create POS order.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={[styles.backdrop, { backgroundColor: palette.bg.scrim }]}>
        <View
          style={[
            styles.card,
            { backgroundColor: palette.bg.surface, borderColor: palette.border.strong },
          ]}
        >
          <View style={styles.header}>
            <Text style={[styles.title, { color: palette.text.primary }]}>
              Manual WhatsApp / Phone POS Intake
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={onClose}
              style={[styles.closeBtn, { backgroundColor: palette.bg.surfaceElevated }]}
            >
              <Text style={{ color: palette.text.primary, fontWeight: '800' }}>CLOSE</Text>
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.body}>
            <View style={styles.pillRow}>
              {(['WHATSAPP_POS', 'PHONE_POS'] as const).map((c) => (
                <Pressable
                  key={c}
                  onPress={() => setChannel(c)}
                  style={[
                    styles.toggleBtn,
                    {
                      backgroundColor:
                        channel === c ? palette.channel[c].badgeBg : palette.bg.canvas,
                      borderColor:
                        channel === c ? palette.channel[c].stripe : palette.border.subtle,
                    },
                  ]}
                >
                  <Text style={{ color: palette.text.primary, fontWeight: '800' }}>{c}</Text>
                </Pressable>
              ))}
            </View>

            <View style={styles.pillRow}>
              {(['DELIVERY', 'SELF_PICKUP'] as const).map((f) => (
                <Pressable
                  key={f}
                  onPress={() => setFulfillment(f)}
                  style={[
                    styles.toggleBtn,
                    {
                      backgroundColor:
                        fulfillment === f ? palette.sla.heldBg : palette.bg.canvas,
                      borderColor:
                        fulfillment === f ? palette.sla.heldBorder : palette.border.subtle,
                    },
                  ]}
                >
                  <Text style={{ color: palette.text.primary, fontWeight: '700' }}>{f}</Text>
                </Pressable>
              ))}
            </View>

            <View style={styles.pillRow}>
              {(['UPI_COLLECTED', 'CASH_AT_COUNTER', 'PAY_ON_DELIVERY'] as const).map((p) => (
                <Pressable
                  key={p}
                  onPress={() => setPaymentMode(p)}
                  style={[
                    styles.toggleBtn,
                    {
                      backgroundColor:
                        paymentMode === p ? palette.sla.greenBg : palette.bg.canvas,
                      borderColor:
                        paymentMode === p ? palette.sla.greenBorder : palette.border.subtle,
                    },
                  ]}
                >
                  <Text style={{ color: palette.text.primary, fontSize: 12, fontWeight: '700' }}>
                    {p.replaceAll('_', ' ')}
                  </Text>
                </Pressable>
              ))}
            </View>

            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="Customer Name"
              placeholderTextColor={palette.text.tertiary}
              style={[
                styles.input,
                { color: palette.text.primary, backgroundColor: palette.bg.canvas, borderColor: palette.border.strong },
              ]}
            />
            <TextInput
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
              placeholder="+91 98765 43210"
              placeholderTextColor={palette.text.tertiary}
              style={[
                styles.input,
                { color: palette.text.primary, backgroundColor: palette.bg.canvas, borderColor: palette.border.strong },
              ]}
            />
            {fulfillment === 'DELIVERY' ? (
              <TextInput
                value={addressText}
                onChangeText={setAddressText}
                placeholder="Street / Hostel / Drop landmark"
                placeholderTextColor={palette.text.tertiary}
                style={[
                  styles.input,
                  { color: palette.text.primary, backgroundColor: palette.bg.canvas, borderColor: palette.border.strong },
                ]}
              />
            ) : null}

            <Text style={{ color: palette.text.secondary, fontWeight: '700', marginTop: 4 }}>
              Select Brand & Dish ({qty}x):
            </Text>
            {brandList.length > 1 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {(['ALL', ...brandList] as const).map((bn) => (
                  <Pressable
                    key={bn}
                    onPress={() => setBrandFilter(bn)}
                    style={[
                      styles.dishChip,
                      {
                        backgroundColor: brandFilter === bn ? palette.action.secondaryBg : palette.bg.canvas,
                        borderColor: brandFilter === bn ? palette.border.focus : palette.border.subtle,
                      },
                    ]}
                  >
                    <Text style={{ color: palette.text.primary, fontSize: 12, fontWeight: '800' }}>{bn}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            ) : null}
            <View style={styles.dishWrap}>
              {availableDishes.map((d) => {
                const selected = activeDish?.id === d.id;
                return (
                  <Pressable
                    key={d.id}
                    onPress={() => setSelectedItemId(d.id)}
                    style={[
                      styles.dishChip,
                      {
                        backgroundColor: selected ? palette.action.primaryBg : palette.bg.canvas,
                        borderColor: selected ? palette.action.primaryBg : palette.border.subtle,
                      },
                    ]}
                  >
                    <Text style={{ color: palette.text.primary, fontWeight: '700', fontSize: 13 }}>
                      {d.name} (₹{Math.round(d.basePricePaise / 100)})
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.qtyRow}>
              <Pressable
                onPress={() => setQty((q) => Math.max(1, q - 1))}
                style={[styles.qtyBtn, { backgroundColor: palette.bg.surfaceElevated }]}
              >
                <Text style={{ color: palette.text.primary, fontSize: 22, fontWeight: '900' }}>-</Text>
              </Pressable>
              <Text style={{ color: palette.text.primary, fontSize: 20, fontWeight: '800' }}>{qty}</Text>
              <Pressable
                onPress={() => setQty((q) => Math.min(20, q + 1))}
                style={[styles.qtyBtn, { backgroundColor: palette.bg.surfaceElevated }]}
              >
                <Text style={{ color: palette.text.primary, fontSize: 22, fontWeight: '900' }}>+</Text>
              </Pressable>
            </View>

            {error ? <Text style={{ color: palette.sla.redText, fontWeight: '700' }}>{error}</Text> : null}

            <Pressable
              disabled={submitting}
              accessibilityRole="button"
              accessibilityLabel="Fire Manual POS Order to KDS"
              onPress={() => void handleSubmit()}
              style={[styles.submitBtn, { backgroundColor: palette.action.primaryBg }]}
            >
              <Text style={{ color: palette.action.primaryText, fontSize: 17, fontWeight: '900' }}>
                {submitting ? 'SENDING TO KITCHEN...' : 'SEND TO KDS STATIONS'}
              </Text>
            </Pressable>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 18 },
  card: {
    width: '100%',
    maxWidth: 620,
    maxHeight: '90%',
    borderRadius: 16,
    borderWidth: 1.5,
    padding: 18,
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  title: { fontSize: 20, fontWeight: '800' },
  closeBtn: { minHeight: KDS_ERGONOMICS.touchSecondaryHeight, paddingHorizontal: 14, borderRadius: 10, justifyContent: 'center' },
  body: { gap: 10, paddingBottom: 16 },
  pillRow: { flexDirection: 'row', gap: 8 },
  toggleBtn: {
    flex: 1,
    minHeight: KDS_ERGONOMICS.touchSecondaryHeight,
    borderWidth: 1,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 8,
  },
  input: {
    minHeight: 52,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 14,
    fontSize: 16,
  },
  dishWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  dishChip: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  qtyRow: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 4 },
  qtyBtn: { width: 56, height: 56, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  submitBtn: {
    minHeight: KDS_ERGONOMICS.touchPrimaryHeight,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 8,
  },
});
