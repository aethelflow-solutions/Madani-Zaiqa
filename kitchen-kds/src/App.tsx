import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React, { useMemo, useState } from 'react';
import { Pressable, StatusBar, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { ExpoDispatchModal } from './components/ExpoDispatchModal';
import { ManualPosModal } from './components/ManualPosModal';
import { PrinterRecoverySheet } from './components/PrinterRecoverySheet';
import { RecallHistoryDrawer } from './components/RecallHistoryDrawer';
import { StaffPinModal } from './components/StaffPinModal';
import { BomInventoryScreen } from './screens/BomInventoryScreen';
import { ManagerDashboardScreen } from './screens/ManagerDashboardScreen';
import { StationKdsScreen } from './screens/StationKdsScreen';
import { TerminalAuthScreen } from './screens/TerminalAuthScreen';
import { useKdsAuthStore } from './state/authStore';
import { useKdsStore } from './state/kdsStore';
import { RealtimeSyncProvider } from './sync/RealtimeSyncProvider';
import {
  KDS_DARK_PALETTE,
  KDS_ERGONOMICS,
  KDS_LIGHT_PALETTE,
  STAFF_ROLE_LABELS,
} from './theme/kdsTokens';

type ActiveTabKey = 'BOARD' | 'HELD' | 'BOM' | 'MANAGER';

const queryClient = new QueryClient();

function KdsShell() {
  const { width } = useWindowDimensions();
  const isPhonePortrait = width < 600;
  const accessToken = useKdsAuthStore((s) => s.accessToken);
  const staff = useKdsAuthStore((s) => s.staffSession);
  const themeMode = useKdsStore((s) => s.themeMode);
  const setThemeMode = useKdsStore((s) => s.setThemeMode);
  const wsConnected = useKdsStore((s) => s.wsConnected);
  const isOffline = useKdsStore((s) => s.isOffline);
  const pendingMutationCount = useKdsStore((s) => s.pendingMutationCount);
  const pauseState = useKdsStore((s) => s.pauseState);
  const tickets = useKdsStore((s) => s.tickets);
  const localPrintJobs = useKdsStore((s) => s.localPrintJobs);
  const printers = useKdsStore((s) => s.printers);
  const selectedExpoOrderId = useKdsStore((s) => s.selectedExpoOrderId);
  const openExpoModal = useKdsStore((s) => s.openExpoModal);
  const pinModalOpen = useKdsStore((s) => s.pinModalOpen);
  const setPinModalOpen = useKdsStore((s) => s.setPinModalOpen);
  const manualPosOpen = useKdsStore((s) => s.manualPosOpen);
  const setManualPosOpen = useKdsStore((s) => s.setManualPosOpen);
  const printerAlertOpen = useKdsStore((s) => s.printerAlertOpen);
  const setPrinterAlertOpen = useKdsStore((s) => s.setPrinterAlertOpen);
  const recallHistoryOpen = useKdsStore((s) => s.recallHistoryOpen);
  const setRecallHistoryOpen = useKdsStore((s) => s.setRecallHistoryOpen);

  const [activeTab, setActiveTab] = useState<ActiveTabKey>('BOARD');
  const palette = themeMode === 'light' ? KDS_LIGHT_PALETTE : KDS_DARK_PALETTE;

  const failedPrintCount = useMemo(
    () => localPrintJobs.filter((j) => j.status === 'FAILED').length,
    [localPrintJobs],
  );
  const faultPrinterCount = useMemo(
    () =>
      printers.filter(
        (p) =>
          p.lastProbeStatus === 'PAPER_OUT' ||
          p.lastProbeStatus === 'COVER_OPEN' ||
          p.lastProbeStatus === 'OFFLINE',
      ).length,
    [printers],
  );

  const selectedExpoTicket = useMemo(
    () => tickets.find((t) => t.orderId === selectedExpoOrderId) ?? null,
    [tickets, selectedExpoOrderId],
  );

  const heldCount = useMemo(
    () => tickets.filter((t) => t.status === 'SCHEDULED_HELD').length,
    [tickets],
  );

  if (!accessToken) {
    return <TerminalAuthScreen palette={palette} />;
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg.canvas }]}>
      <StatusBar
        barStyle={palette.mode === 'dark' ? 'light-content' : 'dark-content'}
      />

      {/* Top Operational Chrome */}
      <View
        style={[
          styles.topBar,
          { backgroundColor: palette.bg.surface, borderBottomColor: palette.border.subtle },
        ]}
      >
        <View style={styles.topLeft}>
          <Text style={[styles.logo, { color: palette.text.primary }]}>KITCHENROOF KDS</Text>
          <View
            style={[
              styles.statusPill,
              {
                backgroundColor: wsConnected && !isOffline ? palette.sla.greenBg : palette.sla.redBg,
                borderColor: wsConnected && !isOffline ? palette.sla.greenBorder : palette.sla.redBorder,
              },
            ]}
          >
            <Text
              style={{
                color: wsConnected && !isOffline ? palette.sla.greenText : palette.sla.redText,
                fontWeight: '800',
                fontSize: 12,
              }}
            >
              {wsConnected && !isOffline ? '● WS LIVE' : '⯃ OFFLINE SQLITE'}
              {pendingMutationCount > 0 ? ` (${pendingMutationCount} queued)` : ''}
            </Text>
          </View>

          {pauseState.isPaused || pauseState.isAutoSurgeActive ? (
            <View
              style={[
                styles.statusPill,
                { backgroundColor: palette.sla.redBg, borderColor: palette.sla.redBorder },
              ]}
            >
              <Text style={{ color: palette.sla.redText, fontWeight: '900', fontSize: 12 }}>
                {pauseState.isPaused ? 'KITCHEN PAUSED' : `SURGE +${pauseState.activeSurgeExtraMinutes}M`}
              </Text>
            </View>
          ) : null}
        </View>

        <View style={styles.topRight}>
          <Pressable
            onPress={() => setManualPosOpen(true)}
            style={[styles.topActionBtn, { backgroundColor: palette.action.primaryBg }]}
          >
            <Text style={{ color: '#FFF', fontWeight: '900', fontSize: 13 }}>+ MANUAL POS</Text>
          </Pressable>

          <Pressable
            onPress={() => setRecallHistoryOpen(true)}
            style={[styles.topActionBtn, { backgroundColor: palette.bg.surfaceElevated }]}
          >
            <Text style={{ color: palette.text.primary, fontWeight: '800', fontSize: 13 }}>
              RECALL
            </Text>
          </Pressable>

          <Pressable
            onPress={() => setPinModalOpen(true)}
            style={[styles.topActionBtn, { backgroundColor: palette.bg.surfaceElevated }]}
          >
            <Text style={{ color: palette.text.primary, fontWeight: '800', fontSize: 13 }}>
              {staff ? `${staff.staffName} (${STAFF_ROLE_LABELS[staff.role]})` : 'PIN LOCK'}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => setThemeMode(themeMode === 'dark' ? 'light' : 'dark')}
            style={[styles.topActionBtn, { backgroundColor: palette.bg.surfaceElevated }]}
          >
            <Text style={{ color: palette.text.primary, fontWeight: '800', fontSize: 13 }}>
              {themeMode === 'dark' ? 'SUN MODE' : 'DARK MODE'}
            </Text>
          </Pressable>
        </View>
      </View>

      {/* Persistent Red Thermal Printer Fault Banner (DEF-KDS-005) */}
      {failedPrintCount > 0 || faultPrinterCount > 0 ? (
        <Pressable
          onPress={() => setPrinterAlertOpen(true)}
          style={[
            styles.printerAlertBar,
            { backgroundColor: palette.sla.redBg, borderBottomColor: palette.sla.redBorder },
          ]}
        >
          <Text style={{ color: palette.sla.redText, fontWeight: '900', flex: 1 }}>
            PRINTER ALERT: {failedPrintCount} failed jobs • {faultPrinterCount} offline/paper-out printers
          </Text>
          <View
            style={{
              backgroundColor: palette.sla.redBorder,
              paddingHorizontal: 10,
              paddingVertical: 6,
              borderRadius: 8,
            }}
          >
            <Text style={{ color: '#FFF', fontWeight: '900', fontSize: 12 }}>RECOVER / REROUTE ›</Text>
          </View>
        </Pressable>
      ) : null}

      {/* Top Navigation Tabs (Tablet Landscape) */}
      {!isPhonePortrait ? (
        <View
          style={[
            styles.navRow,
            { backgroundColor: palette.bg.sidebar, borderBottomColor: palette.border.subtle },
          ]}
        >
          {(
            [
              { key: 'BOARD', label: 'Live KDS Board' },
              { key: 'HELD', label: `Held Scheduled (${heldCount})` },
              { key: 'BOM', label: 'BOM & Auto-86' },
              { key: 'MANAGER', label: 'Manager KPIs & Printers' },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.key;
            return (
              <Pressable
                key={tab.key}
                accessibilityRole="button"
                onPress={() => setActiveTab(tab.key)}
                style={[
                  styles.navBtn,
                  {
                    borderBottomWidth: active ? 3 : 0,
                    borderBottomColor: palette.border.focus,
                    backgroundColor: active ? palette.bg.surface : 'transparent',
                  },
                ]}
              >
                <Text
                  style={{
                    color: active ? palette.text.primary : palette.text.secondary,
                    fontWeight: active ? '900' : '700',
                    fontSize: 14,
                  }}
                >
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      <View style={{ flex: 1 }}>
        {activeTab === 'BOARD' ? <StationKdsScreen palette={palette} /> : null}
        {activeTab === 'HELD' ? <StationKdsScreen palette={palette} heldOnly /> : null}
        {activeTab === 'BOM' ? <BomInventoryScreen palette={palette} /> : null}
        {activeTab === 'MANAGER' ? <ManagerDashboardScreen palette={palette} /> : null}
      </View>

      {/* Responsive <600dp Manager Phone 4-Tab Bottom Navigation */}
      {isPhonePortrait ? (
        <View
          testID="phone-bottom-nav"
          style={[
            styles.bottomNavRow,
            { backgroundColor: palette.bg.surface, borderTopColor: palette.border.strong },
          ]}
        >
          {(
            [
              { key: 'MANAGER', label: 'Live KPIs' },
              { key: 'BOARD', label: 'KDS Pulse' },
              { key: 'BOM', label: 'BOM / 86' },
              { key: 'HELD', label: `Held (${heldCount})` },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.key;
            return (
              <Pressable
                key={tab.key}
                accessibilityRole="button"
                onPress={() => setActiveTab(tab.key)}
                style={[
                  styles.navBtn,
                  {
                    borderTopWidth: active ? 3 : 0,
                    borderTopColor: palette.border.focus,
                    backgroundColor: active ? palette.bg.canvas : 'transparent',
                  },
                ]}
              >
                <Text
                  style={{
                    color: active ? palette.text.primary : palette.text.secondary,
                    fontWeight: active ? '900' : '700',
                    fontSize: 12,
                  }}
                >
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      <ExpoDispatchModal
        ticket={selectedExpoTicket}
        palette={palette}
        onClose={() => openExpoModal(null)}
      />
      <StaffPinModal
        visible={pinModalOpen}
        palette={palette}
        onClose={() => setPinModalOpen(false)}
      />
      <ManualPosModal
        visible={manualPosOpen}
        palette={palette}
        onClose={() => setManualPosOpen(false)}
      />
      <PrinterRecoverySheet
        visible={printerAlertOpen}
        palette={palette}
        onClose={() => setPrinterAlertOpen(false)}
      />
      <RecallHistoryDrawer
        visible={recallHistoryOpen}
        palette={palette}
        onClose={() => setRecallHistoryOpen(false)}
      />
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <RealtimeSyncProvider>
            <KdsShell />
          </RealtimeSyncProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    gap: 8,
  },
  topLeft: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  topRight: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  logo: { fontSize: 18, fontWeight: '900', letterSpacing: 0.5 },
  statusPill: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
  topActionBtn: { minHeight: KDS_ERGONOMICS.touchSecondaryHeight, paddingHorizontal: 14, borderRadius: 10, justifyContent: 'center' },
  printerAlertBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 1, gap: 10 },
  navRow: { flexDirection: 'row', borderBottomWidth: 1 },
  bottomNavRow: { flexDirection: 'row', borderTopWidth: 1 },
  navBtn: { flex: 1, minHeight: KDS_ERGONOMICS.touchSecondaryHeight, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 8 },
});
