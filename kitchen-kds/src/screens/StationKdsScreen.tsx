import { FlashList } from '@shopify/flash-list';
import type { KdsStationTicketDTO, PrepStation } from '@kitchenroof/shared-contracts';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { KdsApiError, kdsApiClient } from '../api/kdsClient';
import { TicketCard } from '../components/TicketCard';
import {
  dispatchIdempotentKotPrint,
  resolvePrintAttemptGeneration,
} from '../db/printSpooler';
import { kdsLocalRepo } from '../db/repository';
import { computeCrossBrandBatches } from '../engines/batching';
import { computeAllDayPrepCounts } from '../engines/prepCounter';
import { parseKitchenVoiceCommand } from '../engines/voiceParser';
import { kitchenHardwareService } from '../native/KitchenHardwareService';
import { useKdsAuthStore } from '../state/authStore';
import { useKdsStore } from '../state/kdsStore';
import { optimisticBumpTicket, optimisticRecallOrder } from '../sync/syncEngine';
import { KDS_ERGONOMICS, STATION_META, type KdsColorPalette } from '../theme/kdsTokens';

interface StationKdsScreenProps {
  palette: KdsColorPalette;
  heldOnly?: boolean;
}

const STATION_TABS: Array<{ key: PrepStation | 'ALL'; label: string }> = [
  { key: 'ALL', label: 'All Stations' },
  { key: 'STATION_DUM_TANDOOR', label: STATION_META.STATION_DUM_TANDOOR.shortLabel },
  { key: 'STATION_GRILL_FRY', label: STATION_META.STATION_GRILL_FRY.shortLabel },
  { key: 'STATION_WOK', label: STATION_META.STATION_WOK.shortLabel },
  { key: 'STATION_COLD_DESSERT', label: STATION_META.STATION_COLD_DESSERT.shortLabel },
  { key: 'STATION_PACKING', label: STATION_META.STATION_PACKING.shortLabel },
];

export function StationKdsScreen({ palette, heldOnly = false }: StationKdsScreenProps) {
  const { width } = useWindowDimensions();
  const isTablet = width >= 768;
  const numColumns = width >= 1200 ? 4 : width >= 900 ? 3 : isTablet ? 2 : 1;

  const kitchenId = useKdsStore((s) => s.kitchenId);
  const activeStation = useKdsStore((s) => s.activeStation);
  const setActiveStation = useKdsStore((s) => s.setActiveStation);
  const sidebarOpen = useKdsStore((s) => s.sidebarOpen);
  const setSidebarOpen = useKdsStore((s) => s.setSidebarOpen);
  const tickets = useKdsStore((s) => s.tickets);
  const menuItems = useKdsStore((s) => s.menuItems);
  const printers = useKdsStore((s) => s.printers);
  const nowMs = useKdsStore((s) => s.nowMs);
  const undoBanner = useKdsStore((s) => s.undoBanner);
  const clearUndoBanner = useKdsStore((s) => s.clearUndoBanner);
  const openExpoModal = useKdsStore((s) => s.openExpoModal);
  const voiceListening = useKdsStore((s) => s.voiceListening);
  const setVoiceState = useKdsStore((s) => s.setVoiceState);

  const [voiceInput, setVoiceInput] = useState('');
  const [voiceFeedback, setVoiceFeedback] = useState<string | null>(null);

  const filteredTickets = useMemo(() => {
    return tickets.filter((t) => {
      if (heldOnly) {
        return t.status === 'SCHEDULED_HELD';
      }
      if (t.status === 'SCHEDULED_HELD') {
        return false;
      }
      if (activeStation === 'ALL' || activeStation === 'STATION_PACKING') {
        return true;
      }
      return t.brandSegments.some((s) => s.prepStation === activeStation);
    });
  }, [tickets, heldOnly, activeStation]);

  const smartBatches = useMemo(
    () => (heldOnly ? [] : computeCrossBrandBatches(tickets, activeStation)),
    [tickets, heldOnly, activeStation],
  );

  const allDayPrep = useMemo(
    () => (heldOnly ? [] : computeAllDayPrepCounts(tickets, activeStation)),
    [tickets, heldOnly, activeStation],
  );

  const executeVoiceTranscript = async (transcript: string) => {
    const intent = parseKitchenVoiceCommand(transcript);
    setVoiceState(voiceListening, transcript);
    if (intent.type === 'RECALL_LAST') {
      const target =
        undoBanner?.orderId ??
        tickets.find((t) => t.status === 'PACKED_AND_SEALED' || t.status === 'COOKING_AT_STATION')?.orderId;
      if (target) {
        await optimisticRecallOrder(target, 'Hands-free voice recall');
        setVoiceFeedback(`Voice: Recalled order back to line.`);
      } else {
        setVoiceFeedback('Voice: No active ticket available to recall.');
      }
      return;
    }

    if (intent.type === 'BUMP_ORDER') {
      const matched = tickets.find((t) =>
        t.orderNumber.toUpperCase().includes(intent.orderRef) ||
        (t.externalDisplayId ?? '').toUpperCase().includes(intent.orderRef),
      );
      if (!matched) {
        setVoiceFeedback(`Voice: Order "${intent.orderRef}" not found.`);
        return;
      }
      const nextTarget =
        matched.status === 'ORDER_ACCEPTED' ? 'COOKING_AT_STATION' : 'COOKING_AT_STATION';
      const segmentAction = matched.status === 'ORDER_ACCEPTED' ? 'START' : 'READY';
      await optimisticBumpTicket({
        ticket: matched,
        targetStatus: nextTarget,
        segmentAction,
        ...(activeStation !== 'ALL' ? { prepStation: activeStation } : {}),
      });
      setVoiceFeedback(`Voice: Bumped #${matched.orderNumber} (${segmentAction})`);
      return;
    }

    if (intent.type === 'SWITCH_STATION') {
      setActiveStation(intent.station);
      setVoiceFeedback(`Voice: Switched view to ${intent.station}`);
      return;
    }

    if (intent.type === 'AUTO_86_ITEM') {
      if (!useKdsAuthStore.getState().hasStaffRole(['EXPO', 'MANAGER', 'OWNER'])) {
        useKdsStore.getState().setPinModalOpen(true);
        setVoiceFeedback('Expo/Manager PIN required before voice Auto-86 toggle.');
        return;
      }
      const qLower = intent.itemNameQuery.toLowerCase();
      const matchedDish = menuItems.find((m) => m.name.toLowerCase().includes(qLower));
      if (!matchedDish) {
        setVoiceFeedback(`Voice: Dish "${intent.itemNameQuery}" not found.`);
        return;
      }
      try {
        await kdsApiClient.toggleAuto86({
          kitchenId,
          targetType: 'MENU_ITEM',
          targetId: matchedDish.id,
          isAvailable: intent.available,
          reason: intent.available ? null : 'Hands-free voice Auto-86',
        });
        useKdsStore
          .getState()
          .applyAuto86ToMenuItems(
            [matchedDish.id],
            intent.available,
            intent.available ? null : 'Hands-free voice Auto-86',
          );
        setVoiceFeedback(
          `Voice: ${intent.available ? 'Restored' : 'Marked 86'} ${matchedDish.name}`,
        );
      } catch (err) {
        setVoiceFeedback(err instanceof KdsApiError ? err.message : 'Auto-86 command failed.');
      }
      return;
    }

    setVoiceFeedback(`Voice unrecognized: "${transcript}"`);
  };

  const voiceExecutorRef = useRef(executeVoiceTranscript);
  voiceExecutorRef.current = executeVoiceTranscript;

  useEffect(() => {
    const unsub = kitchenHardwareService.subscribeVoiceEvents({
      onPartialResult: (t) => setVoiceFeedback(`Listening: "${t}"`),
      onFinalResult: (t) => {
        void voiceExecutorRef.current(t);
      },
    });
    return unsub;
  }, []);

  const handleToggleVoiceMic = async () => {
    if (voiceListening) {
      await kitchenHardwareService.stopVoiceListening();
      setVoiceState(false);
    } else {
      const ok = await kitchenHardwareService.startVoiceListening({
        locale: 'en-IN',
        continuous: true,
        partialResults: true,
      });
      setVoiceState(ok);
      if (!ok) {
        setVoiceFeedback('Use quick voice text command box when SpeechRecognizer is unavailable.');
      }
    }
  };

  const handleCardStartOrBump = async (ticket: KdsStationTicketDTO) => {
    const segmentAction: 'START' | 'READY' =
      ticket.status === 'ORDER_ACCEPTED' ? 'START' : 'READY';
    const res = await optimisticBumpTicket({
      ticket,
      targetStatus: 'COOKING_AT_STATION',
      segmentAction,
      ...(activeStation !== 'ALL' ? { prepStation: activeStation } : {}),
    });
    if (!res.ok) {
      setVoiceFeedback(res.errorMessage ?? 'Unable to update station segment.');
    }
  };

  const handlePrintKot = async (ticket: KdsStationTicketDTO) => {
    const targetStation =
      activeStation !== 'ALL'
        ? activeStation
        : ticket.brandSegments[0]?.prepStation ?? 'STATION_DUM_TANDOOR';
    const preferSimulator = useKdsStore.getState().preferSimulatorPrinter;
    const printer =
      (preferSimulator ? printers.find((p) => p.isEnabled && p.transport === 'SIMULATOR') : undefined) ??
      printers.find((p) => p.prepStation === targetStation && p.role === 'STATION_KOT') ??
      printers.find((p) => p.role === 'STATION_KOT') ??
      printers[0];
    if (!printer) return;

    const existingJobs = kdsLocalRepo.listPrintJobs();
    const alreadyPrinted = existingJobs.some(
      (j) =>
        j.orderId === ticket.orderId &&
        j.printerId === printer.id &&
        j.jobType === 'KOT_80MM' &&
        j.status === 'PRINTED',
    );
    if (alreadyPrinted && !useKdsAuthStore.getState().hasStaffRole(['EXPO', 'MANAGER', 'OWNER'])) {
      useKdsStore.getState().setPinModalOpen(true);
      setVoiceFeedback('Expo/Manager PIN required for manual KOT reprint.');
      return;
    }

    const gen = resolvePrintAttemptGeneration({
      localJobs: existingJobs,
      orderId: ticket.orderId,
      printerId: printer.id,
      jobType: 'KOT_80MM',
      isExplicitReprint: alreadyPrinted,
    });
    const res = await dispatchIdempotentKotPrint({
      repo: kdsLocalRepo,
      ticket,
      printer,
      jobType: 'KOT_80MM',
      printAttemptGeneration: gen,
      onSyncRemoteJob: async (jobPayload) => {
        await kdsApiClient.syncPrintJob(jobPayload);
      },
    });
    useKdsStore.getState().refreshLocalQueues();
    if (res.job.status === 'FAILED') {
      useKdsStore.getState().setPrinterAlertOpen(true);
      setVoiceFeedback(`Print FAILED (${res.job.lastError ?? 'Offline'}) — Recovery sheet opened.`);
    }
  };

  const handleFireEarly = async (ticket: KdsStationTicketDTO) => {
    if (!useKdsAuthStore.getState().hasStaffRole(['MANAGER', 'OWNER'])) {
      useKdsStore.getState().setPinModalOpen(true);
      setVoiceFeedback('Manager or Owner PIN required to early-fire scheduled orders.');
      return;
    }
    try {
      await kdsApiClient.fireScheduledOrders(kitchenId, ticket.orderId);
      setVoiceFeedback(`Scheduled order #${ticket.orderNumber} fired to prep stations!`);
    } catch (err) {
      setVoiceFeedback(err instanceof KdsApiError ? err.message : 'Unable to early-fire order.');
    }
  };

  const handleBumpBatch = async (orderIds: string[], station: PrepStation) => {
    let bumped = 0;
    for (const orderId of orderIds) {
      const target = tickets.find((t) => t.orderId === orderId);
      if (!target) continue;
      const res = await optimisticBumpTicket({
        ticket: target,
        targetStatus: 'COOKING_AT_STATION',
        prepStation: station,
        segmentAction: 'READY',
        note: 'Cross-brand smart batch bump',
      });
      if (res.ok) bumped += 1;
    }
    setVoiceFeedback(`Smart Batch bumped ${bumped} tickets at ${STATION_META[station].shortLabel}.`);
  };

  const handleRecallTicket = async (orderId: string, reason: string) => {
    const res = await optimisticRecallOrder(orderId, reason);
    if (!res.ok) {
      if (res.errorCode === 'RECALL_WINDOW_EXPIRED' || res.errorCode === 'UNAUTHORIZED') {
        useKdsStore.getState().setPinModalOpen(true);
      }
      setVoiceFeedback(res.errorMessage ?? 'Unable to recall order.');
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: palette.bg.canvas }]}>
      {/* Station Tabs Row */}
      {!heldOnly ? (
        <View style={[styles.stationRow, { borderBottomColor: palette.border.subtle }]}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.stationScroll}
          >
            {STATION_TABS.map((tab) => {
              const active = activeStation === tab.key;
              return (
                <Pressable
                  key={tab.key}
                  accessibilityRole="button"
                  onPress={() => setActiveStation(tab.key)}
                  style={[
                    styles.stationTab,
                    {
                      backgroundColor: active
                        ? palette.action.primaryBg
                        : palette.bg.surface,
                      borderColor: active
                        ? palette.action.primaryBg
                        : palette.border.subtle,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: active ? palette.action.primaryText : palette.text.primary,
                      fontWeight: '800',
                      fontSize: 14,
                    }}
                  >
                    {tab.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {isTablet ? (
            <Pressable
              onPress={() => setSidebarOpen(!sidebarOpen)}
              style={[
                styles.sidebarToggle,
                { backgroundColor: palette.bg.surfaceElevated, borderColor: palette.border.subtle },
              ]}
            >
              <Text style={{ color: palette.text.primary, fontWeight: '800', fontSize: 12 }}>
                {sidebarOpen ? 'Hide Prep ›' : '‹ All-Day Prep'}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {/* Cross-Brand Smart Batch Bar */}
      {smartBatches.length > 0 ? (
        <View
          style={[
            styles.batchBar,
            { backgroundColor: palette.sla.amberBg, borderColor: palette.sla.amberBorder },
          ]}
        >
          <Text style={[styles.batchPrefix, { color: palette.sla.amberText }]}>
            SMART BATCH:
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
            {smartBatches.map((b) => {
              const uniqueOrderIds = Array.from(new Set(b.orderRefs.map((o) => o.orderId)));
              return (
                <Pressable
                  key={b.batchKey}
                  accessibilityRole="button"
                  onPress={() => void handleBumpBatch(uniqueOrderIds, b.prepStation)}
                  style={[styles.batchChip, { backgroundColor: palette.bg.surface, borderColor: palette.sla.amberBorder }]}
                >
                  <Text style={{ color: palette.text.primary, fontWeight: '800', fontSize: 13 }}>
                    BUMP BATCH ({b.totalQuantity}x {b.itemName}
                    {b.modifierLabel ? ` ${b.modifierLabel}` : ''}) • {uniqueOrderIds.length} orders [
                    {b.orderRefs.map((o) => `#${o.orderNumber}`).join(', ')}]
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      ) : null}

      {/* Main Workspace: Ticket Grid + Collapsible All-Day Prep Counter Sidebar */}
      <View style={styles.workspaceRow}>
        <View style={styles.gridColumn}>
          <FlashList
            data={filteredTickets}
            keyExtractor={(item) => item.orderId}
            numColumns={numColumns}
            contentContainerStyle={styles.gridContent}
            renderItem={({ item }) => (
              <View style={numColumns > 1 ? { flex: 1, paddingHorizontal: 6 } : undefined}>
                <TicketCard
                  ticket={item}
                  palette={palette}
                  activeStation={heldOnly ? 'ALL' : activeStation}
                  nowMs={nowMs}
                  onStartOrBump={(t) => void handleCardStartOrBump(t)}
                  onPrintKot={(t) => void handlePrintKot(t)}
                  onRecall={(t) => void handleRecallTicket(t.orderId, 'Chef recall')}
                  onOpenExpo={(t) => openExpoModal(t.orderId)}
                  onFireEarly={(t) => void handleFireEarly(t)}
                />
              </View>
            )}
            ListEmptyComponent={
              <View style={[styles.emptyBox, { borderColor: palette.border.subtle }]}>
                <Text style={{ color: palette.text.secondary, fontSize: 18, fontWeight: '800' }}>
                  {heldOnly
                    ? 'No scheduled customer orders currently held.'
                    : 'All kitchen tickets cleared for this station.'}
                </Text>
                <Text style={{ color: palette.text.tertiary, marginTop: 4 }}>
                  Incoming D2C, Zomato, Swiggy, ONDC & WhatsApp POS tickets appear live.
                </Text>
              </View>
            }
          />
        </View>

        {isTablet && sidebarOpen && !heldOnly ? (
          <View
            style={[
              styles.sidebar,
              { backgroundColor: palette.bg.sidebar, borderLeftColor: palette.border.subtle },
            ]}
          >
            <Text style={[styles.sidebarTitle, { color: palette.text.primary }]}>
              ALL-DAY PREP COUNTER
            </Text>
            <Text style={{ color: palette.text.tertiary, fontSize: 11, marginBottom: 8 }}>
              Total active units pending cook
            </Text>
            <ScrollView contentContainerStyle={{ gap: 8 }}>
              {allDayPrep.map((row) => (
                <View
                  key={row.key}
                  style={[
                    styles.prepItemRow,
                    { backgroundColor: palette.bg.surface, borderColor: palette.border.subtle },
                  ]}
                >
                  <Text style={[styles.prepQty, { color: palette.sla.greenText }]}>
                    {row.totalQuantity}x
                  </Text>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: palette.text.primary, fontWeight: '700', fontSize: 14 }}>
                      {row.itemName}
                    </Text>
                    <Text style={{ color: palette.text.tertiary, fontSize: 11 }}>
                      {STATION_META[row.prepStation].shortLabel} • {row.orderCount} orders
                    </Text>
                  </View>
                </View>
              ))}
              {allDayPrep.length === 0 ? (
                <Text style={{ color: palette.text.tertiary, fontSize: 13 }}>
                  Zero pending prep units.
                </Text>
              ) : null}
            </ScrollView>
          </View>
        ) : null}
      </View>

      {/* 5-Second 1-Tap Undo Recall Banner */}
      {undoBanner ? (
        <View
          style={[
            styles.undoBar,
            { backgroundColor: palette.action.warningBg, borderColor: palette.sla.amberBorder },
          ]}
        >
          <Text style={{ color: '#FFF', fontWeight: '800', flex: 1, fontSize: 15 }}>
            Bumped #{undoBanner.orderNumber} -&gt; {undoBanner.targetStatusLabel}
          </Text>
          <Pressable
            onPress={() => void handleRecallTicket(undoBanner.orderId, '5s 1-tap undo')}
            style={[styles.undoBtn, { backgroundColor: '#111827' }]}
          >
            <Text style={{ color: '#FDE68A', fontWeight: '900' }}>UNDO / RECALL</Text>
          </Pressable>
          <Pressable onPress={clearUndoBanner} style={{ paddingHorizontal: 10 }}>
            <Text style={{ color: '#FFF', fontWeight: '800' }}>✕</Text>
          </Pressable>
        </View>
      ) : null}

      {/* Hands-Free Kitchen Voice HUD (Android SpeechRecognizer + Command Bar) */}
      <View
        style={[
          styles.voiceWrap,
          { backgroundColor: palette.bg.surface, borderTopColor: palette.border.subtle },
        ]}
      >
        {voiceFeedback ? (
          <Text
            style={{ color: palette.sla.heldText, fontSize: 12, fontWeight: '700', paddingHorizontal: 10, paddingTop: 6 }}
            numberOfLines={2}
          >
            {voiceFeedback}
          </Text>
        ) : null}
        <View style={styles.voiceBar}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Toggle hands-free voice commands"
            onPress={() => void handleToggleVoiceMic()}
            style={[
              styles.voiceMicBtn,
              {
                backgroundColor: voiceListening
                  ? palette.action.dangerBg
                  : palette.bg.surfaceElevated,
              },
            ]}
          >
            <Text style={{ color: palette.text.primary, fontWeight: '800', fontSize: 13 }}>
              {voiceListening ? '● MIC LIVE' : 'MIC VOICE'}
            </Text>
          </Pressable>

          <TextInput
            value={voiceInput}
            onChangeText={setVoiceInput}
            onSubmitEditing={() => {
              if (voiceInput.trim()) {
                void executeVoiceTranscript(voiceInput);
                setVoiceInput('');
              }
            }}
            placeholder='Voice command e.g. "Bump order 4710", "Recall last", "86 Chicken"'
            placeholderTextColor={palette.text.tertiary}
            style={[
              styles.voiceInput,
              { color: palette.text.primary, backgroundColor: palette.bg.canvas, borderColor: palette.border.subtle },
            ]}
          />

          <Pressable
            onPress={() => {
              if (voiceInput.trim()) {
                void executeVoiceTranscript(voiceInput);
                setVoiceInput('');
              }
            }}
            style={[styles.voiceRunBtn, { backgroundColor: palette.action.secondaryBg }]}
          >
            <Text style={{ color: palette.text.primary, fontWeight: '800' }}>RUN</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  stationRow: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, paddingVertical: 8, paddingHorizontal: 10 },
  stationScroll: { gap: 8, paddingRight: 10 },
  stationTab: {
    minHeight: KDS_ERGONOMICS.touchSecondaryHeight,
    paddingHorizontal: 16,
    borderRadius: 10,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sidebarToggle: {
    minHeight: KDS_ERGONOMICS.touchSecondaryHeight,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    justifyContent: 'center',
  },
  batchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderBottomWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  batchPrefix: { fontSize: 12, fontWeight: '900', letterSpacing: 0.6 },
  batchChip: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
  workspaceRow: { flex: 1, flexDirection: 'row' },
  gridColumn: { flex: 1 },
  gridContent: { padding: 10, paddingBottom: 24 },
  emptyBox: { margin: 24, borderWidth: 1, borderStyle: 'dashed', borderRadius: 14, padding: 28, alignItems: 'center' },
  sidebar: { width: 280, borderLeftWidth: 1, padding: 12 },
  sidebarTitle: { fontSize: 13, fontWeight: '900', letterSpacing: 0.5 },
  prepItemRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 10, padding: 10 },
  prepQty: { fontSize: 20, fontWeight: '900', fontVariant: ['tabular-nums'], minWidth: 38 },
  undoBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderTopWidth: 1,
    gap: 10,
  },
  undoBtn: { minHeight: KDS_ERGONOMICS.touchSecondaryHeight, paddingHorizontal: 14, borderRadius: 10, justifyContent: 'center' },
  voiceWrap: { borderTopWidth: 1 },
  voiceBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  voiceMicBtn: { minHeight: KDS_ERGONOMICS.touchPrimaryHeight, paddingHorizontal: 14, borderRadius: 12, justifyContent: 'center' },
  voiceInput: { flex: 1, minHeight: KDS_ERGONOMICS.touchSecondaryHeight, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, fontSize: 14 },
  voiceRunBtn: { minHeight: KDS_ERGONOMICS.touchSecondaryHeight, paddingHorizontal: 16, borderRadius: 10, justifyContent: 'center' },
});
