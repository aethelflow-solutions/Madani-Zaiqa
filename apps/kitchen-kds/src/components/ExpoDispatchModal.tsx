import type { KdsStationTicketDTO, PackagingChecklistItem } from '@kitchenroof/shared-contracts';
import React, { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { KdsApiError, kdsApiClient } from '../api/kdsClient';
import {
  dispatchIdempotentKotPrint,
  resolvePrintAttemptGeneration,
} from '../db/printSpooler';
import { kdsLocalRepo } from '../db/repository';
import {
  areAllChecklistItemsVerified,
  buildStationProgress,
  resolvePackagingChecklist,
  toggleChecklistItem,
} from '../engines/expoChecklist';
import { kitchenHardwareService } from '../native/KitchenHardwareService';
import { useKdsAuthStore } from '../state/authStore';
import { useKdsStore } from '../state/kdsStore';
import { optimisticBumpTicket } from '../sync/syncEngine';
import { KDS_ERGONOMICS, STATION_META, type KdsColorPalette } from '../theme/kdsTokens';

interface ExpoDispatchModalProps {
  ticket: KdsStationTicketDTO | null;
  palette: KdsColorPalette;
  onClose: () => void;
}

export function ExpoDispatchModal({ ticket, palette, onClose }: ExpoDispatchModalProps) {
  const kitchenId = useKdsStore((s) => s.kitchenId);
  const rackSlots = useKdsStore((s) => s.rackSlots);
  const printers = useKdsStore((s) => s.printers);
  const setRackSlots = useKdsStore((s) => s.setRackSlots);
  const upsertTicket = useKdsStore((s) => s.upsertTicket);
  const staff = useKdsAuthStore((s) => s.staffSession);

  const [checklist, setChecklist] = useState<PackagingChecklistItem[]>([]);
  const [sealCode, setSealCode] = useState('');
  const [sealPhotoUrl, setSealPhotoUrl] = useState<string | null>(null);
  const [otpInput, setOtpInput] = useState('');
  const [overrideReason, setOverrideReason] = useState<'CONTACTLESS_DROP' | 'AGGREGATOR_NO_OTP'>('CONTACTLESS_DROP');
  const [printPreview, setPrintPreview] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!ticket) return;
    setChecklist(resolvePackagingChecklist(ticket));
    setSealCode(ticket.sealCode ?? `SEAL-${ticket.orderNumber.slice(-4)}`);
    setSealPhotoUrl(ticket.sealPhotoUrl ?? null);
    setOtpInput('');
    setPrintPreview(null);
    setStatusMsg(null);
    setErrorMsg(null);
  }, [ticket]);

  if (!ticket) return null;

  const progress = buildStationProgress(ticket);
  const allChecked = areAllChecklistItemsVerified(checklist);
  const hasManagerPin = useKdsAuthStore.getState().hasStaffRole(['MANAGER', 'OWNER']);

  const handleAssignRack = async (slotCode: string, action: 'ASSIGN' | 'RELEASE') => {
    setErrorMsg(null);
    try {
      const res = await kdsApiClient.assignRackSlot(ticket.orderId, {
        kitchenId,
        rackSlotCode: slotCode,
        action,
      });
      upsertTicket({ ...ticket, rackSlot: res.rackSlot });
      const freshRacks = await kdsApiClient.fetchRackSlots(kitchenId);
      setRackSlots(freshRacks.slots);
      setStatusMsg(res.rackSlot ? `Assigned Bag to Rack ${res.rackSlot}` : `Released Rack ${slotCode}`);
    } catch (err) {
      if (err instanceof KdsApiError && err.statusCode === 401) {
        useKdsStore.getState().setPinModalOpen(true);
      }
      setErrorMsg(err instanceof KdsApiError ? err.message : 'Rack update failed.');
    }
  };

  const handleCaptureSealPhoto = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const cap = await kitchenHardwareService.scanBarcodeOrCapturePhoto({
        mode: 'SEAL_PHOTO',
        maxDimensionPx: 1080,
        maxBytes: 307_200,
      });
      if (cap.cancelled || !cap.base64Jpeg) {
        setBusy(false);
        return;
      }
      const mimeType = cap.base64Jpeg.startsWith('iVBOR') ? 'image/png' : 'image/jpeg';
      const uploaded = await kdsApiClient.uploadMediaBase64(
        `seal_${ticket.orderNumber}.${mimeType === 'image/png' ? 'png' : 'jpg'}`,
        mimeType,
        cap.base64Jpeg,
      );
      const sealRes = await kdsApiClient.uploadSealPhoto(
        ticket.orderId,
        sealCode.trim() || `SEAL-${ticket.orderNumber}`,
        uploaded.url,
        `Sealed via Expo KDS (${checklist.length} verified items)`,
      );
      setSealPhotoUrl(sealRes.tamperSeal.sealPhotoUrl);
      upsertTicket({
        ...ticket,
        sealCode: sealRes.tamperSeal.sealCode,
        sealPhotoUrl: sealRes.tamperSeal.sealPhotoUrl,
      });
      setStatusMsg(`Tamper Seal ${sealRes.tamperSeal.sealCode} synced to Customer App.`);
    } catch (err) {
      setErrorMsg(err instanceof KdsApiError ? err.message : 'Seal photo upload failed.');
    } finally {
      setBusy(false);
    }
  };

  const handlePrint = async (jobType: 'KOT_80MM' | 'BRAND_STICKER_58MM') => {
    const preferSimulator = useKdsStore.getState().preferSimulatorPrinter;
    const printer =
      (preferSimulator ? printers.find((p) => p.isEnabled && p.transport === 'SIMULATOR') : undefined) ??
      printers.find((p) =>
        jobType === 'BRAND_STICKER_58MM'
          ? p.role === 'EXPO_STICKER'
          : p.role === 'STATION_KOT' || p.role === 'BACKUP_KOT',
      ) ??
      printers[0];
    if (!printer) {
      setErrorMsg('No printer configured for kitchen.');
      return;
    }
    const isExplicitReprint = kdsLocalRepo
      .listPrintJobs()
      .some(
        (j) =>
          j.orderId === ticket.orderId &&
          j.printerId === printer.id &&
          j.jobType === jobType &&
          j.status === 'PRINTED',
      );
    if (isExplicitReprint && !useKdsAuthStore.getState().hasStaffRole(['EXPO', 'MANAGER', 'OWNER'])) {
      useKdsStore.getState().setPinModalOpen(true);
      setErrorMsg('Expo, Manager, or Owner PIN required for manual reprint.');
      return;
    }
    const gen = resolvePrintAttemptGeneration({
      localJobs: kdsLocalRepo.listPrintJobs(),
      orderId: ticket.orderId,
      printerId: printer.id,
      jobType,
      isExplicitReprint,
    });
    const res = await dispatchIdempotentKotPrint({
      repo: kdsLocalRepo,
      ticket,
      printer,
      jobType,
      printAttemptGeneration: gen,
      sealCode,
      onSyncRemoteJob: async (jobPayload) => {
        await kdsApiClient.syncPrintJob(jobPayload);
      },
    });
    useKdsStore.getState().refreshLocalQueues();
    setPrintPreview(res.previewText);
    if (res.job.status === 'FAILED') {
      useKdsStore.getState().setPrinterAlertOpen(true);
      setErrorMsg(`Printer failed (${res.job.lastError ?? 'OFFLINE'}). Open Recovery Sheet to reroute.`);
      return;
    }
    setStatusMsg(
      res.skippedDuplicate
        ? `Skipped duplicate print (${res.job.printJobKey})`
        : `Printed ${jobType} (${res.job.printJobKey})`,
    );
  };

  const handleHotFire = async () => {
    if (!useKdsAuthStore.getState().hasStaffRole(['EXPO', 'MANAGER', 'OWNER'])) {
      useKdsStore.getState().setPinModalOpen(true);
      setErrorMsg('Expo, Manager, or Owner PIN required to trigger manual hot-fire.');
      return;
    }
    try {
      const res = await kdsApiClient.triggerHotFire(ticket.orderId, {
        kitchenId,
        triggerSource: 'MANUAL_EXPO',
      });
      upsertTicket(res.ticket);
      setStatusMsg(res.newlyFired ? 'Crispy Hot-Fire Alert sent to Fry/Cold stations!' : 'Already hot-fired.');
    } catch (err) {
      setErrorMsg(err instanceof KdsApiError ? err.message : 'Hot-fire trigger failed.');
    }
  };

  const handlePackAndSeal = async () => {
    if (!allChecked) {
      setErrorMsg('Check every item in the Virtual Brand Packaging Checklist first.');
      return;
    }
    if (!sealPhotoUrl && !ticket.sealPhotoUrl) {
      setErrorMsg('Tamper seal photo required before packing. Tap CAPTURE SEAL PHOTO first.');
      return;
    }
    setErrorMsg(null);
    const res = await optimisticBumpTicket({
      ticket,
      targetStatus: 'PACKED_AND_SEALED',
      packagingChecklist: checklist,
    });
    if (!res.ok) {
      setErrorMsg(res.errorMessage ?? 'Unable to mark order PACKED & SEALED.');
      return;
    }
    setStatusMsg('Marked PACKED & SEALED.');
  };

  const handleScanHandoverQr = async () => {
    setErrorMsg(null);
    const scan = await kitchenHardwareService.scanBarcodeOrCapturePhoto({
      mode: 'BARCODE',
      maxDimensionPx: 1080,
      maxBytes: 307_200,
    });
    if (scan.cancelled || !scan.barcodeValue) {
      return;
    }
    const val = scan.barcodeValue.trim();
    const digitsMatch = /\b(\d{4})\b/.exec(val);
    if (digitsMatch?.[1]) {
      setOtpInput(digitsMatch[1]);
      setStatusMsg(`Scanned handover OTP ${digitsMatch[1]}. Tap COMPLETE HANDOVER.`);
      return;
    }
    setStatusMsg(`Scanned QR payload: ${val}. Enter 4-digit OTP or Manager override.`);
  };

  const handleRiderPickupOrDeliver = async (
    target: 'RIDER_PICKED_UP' | 'ARRIVING' | 'DELIVERED',
    contactlessOverride = false,
  ) => {
    setErrorMsg(null);
    if (target === 'DELIVERED' && !contactlessOverride && otpInput.trim().length !== 4) {
      setErrorMsg('Enter valid 4-digit Rider OTP or request explicit Manager Contactless Override.');
      return;
    }
    if (contactlessOverride && !hasManagerPin) {
      useKdsStore.getState().setPinModalOpen(true);
      setErrorMsg('Manager or Owner PIN is required for Contactless Handover Override.');
      return;
    }
    const res = await optimisticBumpTicket({
      ticket,
      targetStatus: target,
      ...(target === 'DELIVERED' && otpInput.trim().length === 4 ? { deliveryOtp: otpInput.trim() } : {}),
      ...(contactlessOverride
        ? {
            contactlessDropOverride: true,
            overrideReason,
            note: `Expo handover override (${overrideReason})`,
          }
        : {}),
    });
    if (!res.ok) {
      if (res.errorCode === 'UNAUTHORIZED' || res.errorCode === 'FORBIDDEN') {
        useKdsStore.getState().setPinModalOpen(true);
      }
      setErrorMsg(res.errorMessage ?? `Failed to update milestone (${target}).`);
      return;
    }
    if (target === 'DELIVERED') {
      onClose();
    } else {
      setStatusMsg(`Order transitioned to ${target}.`);
    }
  };

  return (
    <Modal visible={Boolean(ticket)} transparent animationType="slide" onRequestClose={onClose}>
      <View style={[styles.backdrop, { backgroundColor: palette.bg.scrim }]}>
        <View
          style={[
            styles.card,
            { backgroundColor: palette.bg.surface, borderColor: palette.border.strong },
          ]}
        >
          <View style={styles.header}>
            <View>
              <Text style={[styles.title, { color: palette.text.primary }]}>
                Expo Assembly & Handover • #{ticket.orderNumber}
              </Text>
              <Text style={{ color: palette.text.secondary, fontSize: 13 }}>
                {ticket.channel ?? 'D2C'} • {ticket.customerDisplayMasked} • State: {ticket.status}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              onPress={onClose}
              style={[styles.closeBtn, { backgroundColor: palette.bg.surfaceElevated }]}
            >
              <Text style={{ color: palette.text.primary, fontWeight: '800' }}>CLOSE</Text>
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.body}>
            {/* Geofenced Rider 2-3m Alert */}
            <View
              style={[
                styles.section,
                {
                  backgroundColor: ticket.isGeofenceHotFired
                    ? palette.sla.hotFireBg
                    : palette.bg.canvas,
                  borderColor: ticket.isGeofenceHotFired
                    ? palette.sla.hotFireBorder
                    : palette.border.subtle,
                },
              ]}
            >
              <View style={styles.rowBetween}>
                <Text style={{ color: palette.text.primary, fontWeight: '800', flex: 1 }}>
                  {ticket.isGeofenceHotFired
                    ? '◈ RIDER IN 2–3 MIN GEOFENCE — CRISPY HOT-FIRE ACTIVE'
                    : 'Geofenced Rider Trigger (Fries / Shakes / Tenders)'}
                </Text>
                {!ticket.isGeofenceHotFired ? (
                  <Pressable
                    onPress={() => void handleHotFire()}
                    style={[styles.smallBtn, { backgroundColor: palette.action.warningBg }]}
                  >
                    <Text style={{ color: '#FFF', fontWeight: '800' }}>HOT FIRE NOW</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>

            {/* Station Completion Progress */}
            <Text style={[styles.sectionTitle, { color: palette.text.secondary }]}>
              MULTI-BRAND STATION PROGRESS
            </Text>
            <View style={styles.chipWrap}>
              {progress.map((p) => (
                <View
                  key={p.brandId}
                  style={[
                    styles.stationChip,
                    {
                      backgroundColor: p.done ? palette.sla.greenBg : palette.bg.canvas,
                      borderColor: p.done ? palette.sla.greenBorder : p.brandAccentHex,
                    },
                  ]}
                >
                  <Text style={{ color: palette.text.primary, fontWeight: '800', fontSize: 13 }}>
                    {p.done ? '✓ ' : '◷ '}
                    {p.brandName} ({STATION_META[p.prepStation].shortLabel}): {p.state}
                  </Text>
                </View>
              ))}
            </View>

            {/* Packaging Checklist */}
            <Text style={[styles.sectionTitle, { color: palette.text.secondary }]}>
              PACKAGING CHECKLIST ({checklist.filter((c) => c.isChecked).length}/{checklist.length})
            </Text>
            {checklist.map((item) => (
              <Pressable
                key={item.id}
                onPress={() =>
                  setChecklist((prev) => toggleChecklistItem(prev, item.id, staff?.staffId ?? null))
                }
                style={[
                  styles.checkRow,
                  {
                    backgroundColor: item.isChecked ? palette.sla.greenBg : palette.bg.canvas,
                    borderColor: item.isChecked ? palette.sla.greenBorder : palette.border.subtle,
                  },
                ]}
              >
                <Text style={{ color: palette.text.primary, fontWeight: '800', fontSize: 15 }}>
                  {item.isChecked ? '[✓] ' : '[  ] '}
                  {item.quantity}x {item.itemName} ({item.brandName})
                </Text>
                {item.modifiersSummary ? (
                  <Text style={{ color: palette.text.secondary, fontSize: 12 }}>
                    {item.modifiersSummary}
                  </Text>
                ) : null}
              </Pressable>
            ))}

            {/* Heated & Ambient Rack Assignment */}
            <Text style={[styles.sectionTitle, { color: palette.text.secondary }]}>
              PICKUP RACK SLOT (HEATED H-1..H-4 / AMBIENT B-1..B-4)
            </Text>
            <View style={styles.chipWrap}>
              {rackSlots.map((slot) => {
                const isMine = slot.occupiedOrderId === ticket.orderId;
                const busyOther = Boolean(slot.occupiedOrderId && !isMine);
                return (
                  <Pressable
                    key={slot.slotCode}
                    disabled={busyOther}
                    onPress={() =>
                      void handleAssignRack(slot.slotCode, isMine ? 'RELEASE' : 'ASSIGN')
                    }
                    style={[
                      styles.rackChip,
                      {
                        backgroundColor: isMine
                          ? palette.sla.greenBg
                          : busyOther
                            ? palette.sla.redBg
                            : palette.bg.canvas,
                        borderColor: isMine
                          ? palette.sla.greenBorder
                          : busyOther
                            ? palette.sla.redBorder
                            : palette.border.strong,
                        opacity: busyOther ? 0.55 : 1,
                      },
                    ]}
                  >
                    <Text style={{ color: palette.text.primary, fontWeight: '800' }}>
                      {slot.slotCode} ({slot.zoneType === 'HEATED' ? 'HOT' : 'AMB'})
                    </Text>
                    <Text style={{ color: palette.text.tertiary, fontSize: 11 }}>
                      {isMine ? 'ASSIGNED' : slot.occupiedOrderNumber ?? 'OPEN'}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Printing & Dispatch Seal Proof */}
            <View style={styles.printRow}>
              <Pressable
                onPress={() => void handlePrint('KOT_80MM')}
                style={[styles.secondaryAction, { backgroundColor: palette.bg.surfaceElevated }]}
              >
                <Text style={{ color: palette.text.primary, fontWeight: '800' }}>
                  Print 80mm KOT
                </Text>
              </Pressable>
              <Pressable
                onPress={() => void handlePrint('BRAND_STICKER_58MM')}
                style={[styles.secondaryAction, { backgroundColor: palette.bg.surfaceElevated }]}
              >
                <Text style={{ color: palette.text.primary, fontWeight: '800' }}>
                  Print 58mm Seal Sticker
                </Text>
              </Pressable>
            </View>

            {printPreview ? (
              <View style={[styles.previewBox, { backgroundColor: palette.bg.canvas, borderColor: palette.border.subtle }]}>
                <Text style={{ color: palette.text.secondary, fontFamily: 'monospace', fontSize: 12 }}>
                  {printPreview}
                </Text>
              </View>
            ) : null}

            <View style={styles.sealRow}>
              <TextInput
                value={sealCode}
                onChangeText={setSealCode}
                placeholder="SEAL-4812"
                placeholderTextColor={palette.text.tertiary}
                style={[
                  styles.sealInput,
                  { color: palette.text.primary, backgroundColor: palette.bg.canvas, borderColor: palette.border.strong },
                ]}
              />
              <Pressable
                disabled={busy}
                onPress={() => void handleCaptureSealPhoto()}
                style={[styles.sealBtn, { backgroundColor: palette.action.warningBg }]}
              >
                <Text style={{ color: '#FFF', fontWeight: '900' }}>
                  {sealPhotoUrl ? 'RE-CAPTURE SEAL PHOTO' : '1-TAP SEAL PHOTO PROOF'}
                </Text>
              </Pressable>
            </View>

            {statusMsg ? (
              <Text style={{ color: palette.sla.greenText, fontWeight: '800' }}>{statusMsg}</Text>
            ) : null}
            {errorMsg ? (
              <Text style={{ color: palette.sla.redText, fontWeight: '800' }}>{errorMsg}</Text>
            ) : null}

            {/* Stage Transition Controls */}
            {ticket.status === 'COOKING_AT_STATION' ? (
              <Pressable
                onPress={() => void handlePackAndSeal()}
                style={[styles.primaryAction, { backgroundColor: palette.action.primaryBg }]}
              >
                <Text style={{ color: '#FFF', fontSize: 16, fontWeight: '900' }}>
                  MARK PACKED & SEALED
                </Text>
              </Pressable>
            ) : null}

            {ticket.status === 'PACKED_AND_SEALED' ? (
              <Pressable
                onPress={() => void handleRiderPickupOrDeliver('RIDER_PICKED_UP')}
                style={[styles.primaryAction, { backgroundColor: palette.action.primaryBg }]}
              >
                <Text style={{ color: '#FFF', fontSize: 16, fontWeight: '900' }}>
                  HAND OVER TO RIDER (PICKED UP)
                </Text>
              </Pressable>
            ) : null}

            {ticket.status === 'RIDER_PICKED_UP' || ticket.status === 'ARRIVING' ? (
              <View style={{ gap: 10 }}>
                <View style={styles.otpRow}>
                  {ticket.status === 'RIDER_PICKED_UP' ? (
                    <Pressable
                      onPress={() => void handleRiderPickupOrDeliver('ARRIVING')}
                      style={[styles.secondaryAction, { backgroundColor: palette.action.warningBg }]}
                    >
                      <Text style={{ color: '#FFF', fontWeight: '800' }}>MARK ARRIVING</Text>
                    </Pressable>
                  ) : null}
                  <Pressable
                    onPress={() => void handleScanHandoverQr()}
                    style={[styles.secondaryAction, { backgroundColor: palette.bg.surfaceElevated }]}
                  >
                    <Text style={{ color: palette.text.primary, fontWeight: '800' }}>SCAN QR / OTP</Text>
                  </Pressable>
                  <TextInput
                    value={otpInput}
                    onChangeText={setOtpInput}
                    maxLength={4}
                    keyboardType="number-pad"
                    placeholder="4-Digit OTP"
                    placeholderTextColor={palette.text.tertiary}
                    style={[
                      styles.otpInput,
                      { color: palette.text.primary, backgroundColor: palette.bg.canvas, borderColor: palette.border.strong },
                    ]}
                  />
                  <Pressable
                    onPress={() => void handleRiderPickupOrDeliver('DELIVERED', false)}
                    style={[styles.secondaryAction, { backgroundColor: palette.action.primaryBg }]}
                  >
                    <Text style={{ color: '#FFF', fontWeight: '900' }}>COMPLETE HANDOVER</Text>
                  </Pressable>
                </View>

                <View style={[styles.otpRow, { justifyContent: 'space-between' }]}>
                  {(['CONTACTLESS_DROP', 'AGGREGATOR_NO_OTP'] as const).map((r) => (
                    <Pressable
                      key={r}
                      onPress={() => setOverrideReason(r)}
                      style={[
                        styles.smallBtn,
                        {
                          backgroundColor:
                            overrideReason === r ? palette.sla.amberBg : palette.bg.surfaceElevated,
                        },
                      ]}
                    >
                      <Text style={{ color: palette.text.primary, fontSize: 12, fontWeight: '800' }}>
                        {r}
                      </Text>
                    </Pressable>
                  ))}
                  <Pressable
                    onPress={() => void handleRiderPickupOrDeliver('DELIVERED', true)}
                    style={[styles.smallBtn, { backgroundColor: palette.action.dangerBg }]}
                  >
                    <Text style={{ color: '#FFF', fontWeight: '900', fontSize: 12 }}>
                      MGR OVERRIDE (NO OTP)
                    </Text>
                  </Pressable>
                </View>
              </View>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 16 },
  card: { width: '100%', maxWidth: 820, maxHeight: '92%', borderRadius: 16, borderWidth: 1.5, padding: 18 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  title: { fontSize: 20, fontWeight: '800' },
  closeBtn: { minHeight: KDS_ERGONOMICS.touchSecondaryHeight, paddingHorizontal: 14, borderRadius: 10, justifyContent: 'center' },
  body: { gap: 12, paddingBottom: 24 },
  section: { borderWidth: 1, borderRadius: 10, padding: 12 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  sectionTitle: { fontSize: 12, fontWeight: '800', letterSpacing: 0.6, marginTop: 4 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  stationChip: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8 },
  checkRow: { minHeight: KDS_ERGONOMICS.touchSecondaryHeight, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, justifyContent: 'center' },
  rackChip: { minWidth: 96, minHeight: 56, borderWidth: 1, borderRadius: 10, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 10 },
  smallBtn: { minHeight: KDS_ERGONOMICS.touchSecondaryHeight, borderRadius: 10, paddingHorizontal: 12, justifyContent: 'center' },
  printRow: { flexDirection: 'row', gap: 10 },
  secondaryAction: { flex: 1, minHeight: KDS_ERGONOMICS.touchSecondaryHeight, borderRadius: 10, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12 },
  previewBox: { borderWidth: 1, borderRadius: 8, padding: 10 },
  sealRow: { flexDirection: 'row', gap: 10 },
  sealInput: { width: 140, minHeight: 56, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, fontSize: 16, fontWeight: '800' },
  sealBtn: { flex: 1, minHeight: 56, borderRadius: 10, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12 },
  primaryAction: { minHeight: KDS_ERGONOMICS.touchPrimaryHeight, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  otpRow: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  otpInput: { width: 130, minHeight: 56, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, fontSize: 18, fontWeight: '800', textAlign: 'center' },
});
