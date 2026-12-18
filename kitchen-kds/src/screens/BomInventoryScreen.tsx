import type { BomWastageReason } from '@kitchenroof/shared-contracts';
import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { KdsApiError, kdsApiClient } from '../api/kdsClient';
import { createMutationId } from '../config/env';
import {
  formatMilliUnits,
  getBomStockHealth,
  toMilliUnitsFromDisplay,
} from '../engines/bomEngine';
import { kitchenHardwareService } from '../native/KitchenHardwareService';
import { useKdsAuthStore } from '../state/authStore';
import { useKdsStore } from '../state/kdsStore';
import { KDS_ERGONOMICS, type KdsColorPalette } from '../theme/kdsTokens';

export function BomInventoryScreen({ palette }: { palette: KdsColorPalette }) {
  const kitchenId = useKdsStore((s) => s.kitchenId);
  const bomIngredients = useKdsStore((s) => s.bomIngredients);
  const setBomIngredients = useKdsStore((s) => s.setBomIngredients);
  const menuItems = useKdsStore((s) => s.menuItems);
  const applyAuto86ToMenuItems = useKdsStore((s) => s.applyAuto86ToMenuItems);
  const hasManagerRole = useKdsAuthStore((s) => s.hasStaffRole(['MANAGER', 'OWNER']));
  const hasExpoOrManager = useKdsAuthStore((s) => s.hasStaffRole(['EXPO', 'MANAGER', 'OWNER']));

  const [selectedIngId, setSelectedIngId] = useState<string>('');
  const [barcodeInput, setBarcodeInput] = useState('');
  const [qtyDisplay, setQtyDisplay] = useState('5');
  const [searchQuery, setSearchQuery] = useState('');
  const [stockFilter, setStockFilter] = useState<'ALL' | 'LOW' | 'AUTO86'>('ALL');
  const [wastageReason, setWastageReason] = useState<BomWastageReason>('BURNT');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const selectedIng =
    bomIngredients.find((b) => b.id === selectedIngId) ?? bomIngredients[0];

  const matchedBarcodeIng = barcodeInput.trim()
    ? bomIngredients.find((b) => b.barcodeEan === barcodeInput.trim())
    : undefined;
  const effectiveReceiveIng = matchedBarcodeIng ?? selectedIng;

  const filteredBomIngredients = bomIngredients.filter((ing) => {
    const q = searchQuery.trim().toLowerCase();
    if (q && !ing.name.toLowerCase().includes(q) && !ing.skuCode.toLowerCase().includes(q)) {
      return false;
    }
    if (stockFilter === 'LOW') {
      return ing.currentStockMilli <= ing.reorderLevelMilli;
    }
    if (stockFilter === 'AUTO86') {
      return ing.isAuto86Triggered;
    }
    return true;
  });

  const handleScanBarcode = async () => {
    const res = await kitchenHardwareService.scanBarcodeOrCapturePhoto({
      mode: 'BARCODE',
      maxDimensionPx: 1080,
      maxBytes: 307_200,
    });
    if (!res.cancelled && res.barcodeValue) {
      setBarcodeInput(res.barcodeValue);
      const match = bomIngredients.find((i) => i.barcodeEan === res.barcodeValue);
      if (match) setSelectedIngId(match.id);
      setFeedback(`Scanned EAN: ${res.barcodeValue}`);
    }
  };

  const handleReceive = async () => {
    if (!hasManagerRole) {
      useKdsStore.getState().setPinModalOpen(true);
      setError('Manager or Owner PIN required for BOM stock receiving.');
      return;
    }
    if (!effectiveReceiveIng && !barcodeInput.trim()) return;
    if (barcodeInput.trim() && !matchedBarcodeIng) {
      setError(`Unrecognized barcode EAN "${barcodeInput.trim()}". Select an ingredient row or check EAN.`);
      return;
    }
    const targetIng = effectiveReceiveIng;
    const isKgOrL = targetIng ? targetIng.unit !== 'PCS' : true;
    const milli = toMilliUnitsFromDisplay(Number(qtyDisplay), targetIng?.unit ?? 'G', isKgOrL);
    if (milli <= 0) {
      setError('Enter valid positive receive quantity.');
      return;
    }
    setError(null);
    try {
      const res = await kdsApiClient.receiveBomStock({
        kitchenId,
        ...(barcodeInput.trim() ? { barcodeEan: barcodeInput.trim() } : { ingredientId: selectedIng!.id }),
        quantityMilli: milli,
        supplierInvoiceRef: `RCV-${Date.now().toString().slice(-4)}`,
        mutationId: createMutationId(),
      });
      const fresh = await kdsApiClient.fetchBom(kitchenId);
      setBomIngredients(fresh.ingredients);
      if (res.restoredMenuItemIds.length > 0) {
        applyAuto86ToMenuItems(res.restoredMenuItemIds, true, null);
      }
      setFeedback(
        `Received ${res.ingredient.name}. Restored ${res.restoredMenuItemIds.length} Auto-86 dishes.`,
      );
    } catch (err) {
      setError(err instanceof KdsApiError ? err.message : 'Stock receive failed.');
    }
  };

  const handleWastage = async (ingId: string, defaultQtyMilli: number) => {
    if (!hasManagerRole) {
      useKdsStore.getState().setPinModalOpen(true);
      setError('Manager or Owner PIN required to log wastage.');
      return;
    }
    setError(null);
    try {
      const res = await kdsApiClient.recordBomWastage({
        kitchenId,
        ingredientId: ingId,
        quantityMilli: defaultQtyMilli,
        reasonCode: wastageReason,
        notes: `1-tap KDS wastage (${wastageReason})`,
        mutationId: createMutationId(),
      });
      const fresh = await kdsApiClient.fetchBom(kitchenId);
      setBomIngredients(fresh.ingredients);
      if (res.affectedMenuItemIds.length > 0) {
        applyAuto86ToMenuItems(res.affectedMenuItemIds, false, `Out of ${res.ingredient.name}`);
      }
      setFeedback(
        `Logged wastage on ${res.ingredient.name}${res.auto86Triggered ? ` (Auto-86 triggered on ${res.affectedMenuItemIds.length} items)` : ''}`,
      );
    } catch (err) {
      setError(err instanceof KdsApiError ? err.message : 'Wastage log failed.');
    }
  };

  const handleManualDish86 = async (menuItemId: string, currentlyAvailable: boolean) => {
    if (!hasExpoOrManager) {
      useKdsStore.getState().setPinModalOpen(true);
      setError('Expo, Manager, or Owner PIN required to toggle menu Auto-86.');
      return;
    }
    setError(null);
    try {
      await kdsApiClient.toggleAuto86({
        kitchenId,
        targetType: 'MENU_ITEM',
        targetId: menuItemId,
        isAvailable: !currentlyAvailable,
        reason: !currentlyAvailable ? null : 'Manual kitchen 86 toggle',
      });
      applyAuto86ToMenuItems(
        [menuItemId],
        !currentlyAvailable,
        !currentlyAvailable ? null : 'Manual kitchen 86 toggle',
      );
    } catch (err) {
      setError(err instanceof KdsApiError ? err.message : 'Auto-86 toggle failed.');
    }
  };

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: palette.bg.canvas }]}
      contentContainerStyle={styles.content}
    >
      {/* Stock Receiving & Barcode Card */}
      <View
        style={[
          styles.panel,
          { backgroundColor: palette.bg.surface, borderColor: palette.border.strong },
        ]}
      >
        <Text style={[styles.panelTitle, { color: palette.text.primary }]}>
          Barcode Stock Receiving (BOM Replenish & Auto-Restore)
        </Text>
        <View style={styles.row}>
          <TextInput
            value={barcodeInput}
            onChangeText={setBarcodeInput}
            placeholder="EAN Barcode (e.g. 8901234560011)"
            placeholderTextColor={palette.text.tertiary}
            style={[
              styles.input,
              { flex: 2, color: palette.text.primary, backgroundColor: palette.bg.canvas, borderColor: palette.border.strong },
            ]}
          />
          <TextInput
            value={qtyDisplay}
            onChangeText={setQtyDisplay}
            keyboardType="decimal-pad"
            placeholder="Qty (kg/L/pcs)"
            placeholderTextColor={palette.text.tertiary}
            style={[
              styles.input,
              { flex: 1, color: palette.text.primary, backgroundColor: palette.bg.canvas, borderColor: palette.border.strong },
            ]}
          />
        </View>
        <View style={styles.row}>
          <Pressable
            onPress={() => void handleScanBarcode()}
            style={[styles.btn, { backgroundColor: palette.action.secondaryBg }]}
          >
            <Text style={{ color: palette.text.primary, fontWeight: '800' }}>SCAN BARCODE</Text>
          </Pressable>
          <Pressable
            onPress={() => void handleReceive()}
            style={[styles.btn, { backgroundColor: palette.action.primaryBg }]}
          >
            <Text style={{ color: '#FFF', fontWeight: '900' }}>
              {`RECEIVE +${qtyDisplay} ${
                effectiveReceiveIng?.unit === 'PCS'
                  ? 'PCS'
                  : effectiveReceiveIng?.unit === 'ML'
                    ? 'L'
                    : 'KG'
              }`}
            </Text>
          </Pressable>
        </View>

        <View style={styles.rowWrap}>
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Filter SKU / Ingredient..."
            placeholderTextColor={palette.text.tertiary}
            style={[
              styles.input,
              { flex: 2, color: palette.text.primary, backgroundColor: palette.bg.canvas, borderColor: palette.border.strong },
            ]}
          />
          {(['ALL', 'LOW', 'AUTO86'] as const).map((f) => (
            <Pressable
              key={f}
              onPress={() => setStockFilter(f)}
              style={[
                styles.reasonChip,
                {
                  minHeight: 56,
                  justifyContent: 'center',
                  backgroundColor: stockFilter === f ? palette.action.primaryBg : palette.bg.canvas,
                  borderColor: stockFilter === f ? palette.action.primaryBg : palette.border.subtle,
                },
              ]}
            >
              <Text style={{ color: palette.text.primary, fontWeight: '800', fontSize: 12 }}>{f}</Text>
            </Pressable>
          ))}
        </View>

        <View style={styles.rowWrap}>
          {(['BURNT', 'SPILLED', 'EXPIRED', 'PREP_ERROR'] as const).map((reason) => (
            <Pressable
              key={reason}
              onPress={() => setWastageReason(reason)}
              style={[
                styles.reasonChip,
                {
                  backgroundColor: wastageReason === reason ? palette.sla.amberBg : palette.bg.canvas,
                  borderColor: wastageReason === reason ? palette.sla.amberBorder : palette.border.subtle,
                },
              ]}
            >
              <Text style={{ color: palette.text.primary, fontSize: 12, fontWeight: '800' }}>
                Wastage: {reason}
              </Text>
            </Pressable>
          ))}
        </View>

        {feedback ? <Text style={{ color: palette.sla.greenText, fontWeight: '800' }}>{feedback}</Text> : null}
        {error ? <Text style={{ color: palette.sla.redText, fontWeight: '800' }}>{error}</Text> : null}
      </View>

      {/* BOM Ingredients Ledger */}
      <Text style={[styles.sectionHeader, { color: palette.text.secondary }]}>
        RAW INGREDIENTS & AUTO-86 THRESHOLDS ({filteredBomIngredients.length}/{bomIngredients.length})
      </Text>
      {filteredBomIngredients.map((ing) => {
        const health = getBomStockHealth(ing);
        const healthColors =
          health === 'OUT_86'
            ? { bg: palette.sla.redBg, border: palette.sla.redBorder, text: palette.sla.redText }
            : health === 'LOW'
              ? { bg: palette.sla.amberBg, border: palette.sla.amberBorder, text: palette.sla.amberText }
              : { bg: palette.sla.greenBg, border: palette.sla.greenBorder, text: palette.sla.greenText };
        const stepMilli = ing.unit === 'PCS' ? 2_000 : 250_000;
        const selected = selectedIng?.id === ing.id;

        return (
          <Pressable
            key={ing.id}
            onPress={() => setSelectedIngId(ing.id)}
            style={[
              styles.ingCard,
              {
                backgroundColor: palette.bg.surface,
                borderColor: selected ? palette.border.focus : healthColors.border,
              },
            ]}
          >
            <View style={styles.ingTop}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: palette.text.primary, fontSize: 16, fontWeight: '800' }}>
                  {ing.name}
                </Text>
                <Text style={{ color: palette.text.tertiary, fontSize: 12 }}>
                  SKU {ing.skuCode} • EAN {ing.barcodeEan ?? 'N/A'} • Auto-86 &lt;={' '}
                  {formatMilliUnits(ing.auto86ThresholdMilli, ing.unit)}
                </Text>
              </View>
              <View style={[styles.badge, { backgroundColor: healthColors.bg, borderColor: healthColors.border }]}>
                <Text style={{ color: healthColors.text, fontWeight: '900', fontSize: 13 }}>
                  {formatMilliUnits(ing.currentStockMilli, ing.unit)} • {health}
                </Text>
              </View>
            </View>

            <View style={styles.row}>
              <Pressable
                onPress={() => void handleWastage(ing.id, stepMilli)}
                style={[styles.wasteBtn, { backgroundColor: palette.sla.amberBg, borderColor: palette.sla.amberBorder }]}
              >
                <Text style={{ color: palette.sla.amberText, fontWeight: '800' }}>
                  1-Tap Wastage (-{formatMilliUnits(stepMilli, ing.unit)})
                </Text>
              </Pressable>
            </View>
          </Pressable>
        );
      })}

      {/* Quick Cross-Channel Menu Auto-86 Switchboard */}
      <Text style={[styles.sectionHeader, { color: palette.text.secondary }]}>
        CROSS-CHANNEL MENU AUTO-86 SWITCHBOARD (D2C + AGGREGATORS)
      </Text>
      {menuItems.map((item) => (
        <View
          key={item.id}
          style={[
            styles.menuRow,
            { backgroundColor: palette.bg.surface, borderColor: palette.border.subtle },
          ]}
        >
          <View style={{ flex: 1 }}>
            <Text style={{ color: palette.text.primary, fontWeight: '800', fontSize: 15 }}>
              {item.name}
            </Text>
            <Text style={{ color: palette.text.tertiary, fontSize: 12 }}>
              {item.brandName} • {item.isAvailable ? 'Live on Customer App & Aggregators' : item.auto86Reason ?? 'Sold Out'}
            </Text>
          </View>
          <Pressable
            onPress={() => void handleManualDish86(item.id, item.isAvailable)}
            style={[
              styles.toggle86Btn,
              {
                backgroundColor: item.isAvailable
                  ? palette.action.dangerBg
                  : palette.action.primaryBg,
              },
            ]}
          >
            <Text style={{ color: '#FFF', fontWeight: '900', fontSize: 13 }}>
              {item.isAvailable ? 'MARK 86' : 'RESTORE'}
            </Text>
          </Pressable>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 14, gap: 12, paddingBottom: 32 },
  panel: { borderWidth: 1.5, borderRadius: 14, padding: 14, gap: 10 },
  panelTitle: { fontSize: 17, fontWeight: '800' },
  row: { flexDirection: 'row', gap: 10 },
  rowWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  input: { minHeight: 50, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, fontSize: 15 },
  btn: { flex: 1, minHeight: KDS_ERGONOMICS.touchSecondaryHeight, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  reasonChip: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8 },
  sectionHeader: { fontSize: 12, fontWeight: '900', letterSpacing: 0.6, marginTop: 6 },
  ingCard: { borderWidth: 1.5, borderRadius: 12, padding: 12, gap: 10 },
  ingTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  badge: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
  wasteBtn: { flex: 1, minHeight: KDS_ERGONOMICS.touchSecondaryHeight, borderWidth: 1, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 12, padding: 12 },
  toggle86Btn: { minHeight: KDS_ERGONOMICS.touchSecondaryHeight, minWidth: 106, borderRadius: 10, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12 },
});
