import { formatInrPaise } from '@kitchenroof/shared-contracts';
import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { KdsApiError, kdsApiClient } from '../api/kdsClient';
import { kitchenHardwareService } from '../native/KitchenHardwareService';
import { useKdsAuthStore } from '../state/authStore';
import { useKdsStore } from '../state/kdsStore';
import { KDS_ERGONOMICS, STATION_META, STAFF_ROLE_LABELS, type KdsColorPalette } from '../theme/kdsTokens';

export function ManagerDashboardScreen({ palette }: { palette: KdsColorPalette }) {
  const kitchenId = useKdsStore((s) => s.kitchenId);
  const analytics = useKdsStore((s) => s.analytics);
  const setAnalytics = useKdsStore((s) => s.setAnalytics);
  const auditLogs = useKdsStore((s) => s.auditLogs);
  const setAuditLogs = useKdsStore((s) => s.setAuditLogs);
  const pauseState = useKdsStore((s) => s.pauseState);
  const setPauseState = useKdsStore((s) => s.setPauseState);
  const printers = useKdsStore((s) => s.printers);
  const remotePrintJobs = useKdsStore((s) => s.remotePrintJobs);
  const kioskActive = useKdsStore((s) => s.kioskActive);
  const setKioskState = useKdsStore((s) => s.setKioskState);
  const staff = useKdsAuthStore((s) => s.staffSession);
  const hasManager = useKdsAuthStore((s) => s.hasStaffRole(['MANAGER', 'OWNER']));

  const [windowLabel, setWindowLabel] = useState<'TODAY' | '7D' | '30D'>('TODAY');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadData = async () => {
    setErrorMsg(null);
    try {
      const [kpiRes, printersRes, pauseRes] = await Promise.all([
        kdsApiClient.fetchAnalytics(kitchenId, windowLabel),
        kdsApiClient.fetchPrintersAndJobs(kitchenId),
        kdsApiClient.fetchPauseState(kitchenId),
      ]);
      if (kpiRes?.kpis) {
        setAnalytics(kpiRes);
      }
      useKdsStore.getState().setPrintersAndJobs(printersRes.printers, printersRes.recentJobs);
      setPauseState(pauseRes);

      if (hasManager) {
        const auditRes = await kdsApiClient.fetchAuditLogs(kitchenId);
        setAuditLogs(auditRes.items);
      }
    } catch (err) {
      setErrorMsg(err instanceof KdsApiError ? err.message : 'Unable to refresh KPIs.');
    }
  };

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [windowLabel, staff?.role]);

  const handleEmergencyPause = async () => {
    if (!hasManager) {
      useKdsStore.getState().setPinModalOpen(true);
      return;
    }
    try {
      const next = await kdsApiClient.toggleKitchenPause({
        kitchenId,
        isPaused: !pauseState.isPaused,
        pauseMinutes: 20,
        reason: pauseState.isPaused ? 'Resumed by Manager' : 'Emergency 20m rush pause',
        notifyAggregators: true,
      });
      setPauseState(next);
      setStatusMsg(next.isPaused ? 'Kitchen paused for 20 mins across D2C & aggregators.' : 'Kitchen live.');
    } catch (err) {
      setErrorMsg(err instanceof KdsApiError ? err.message : 'Pause toggle failed.');
    }
  };

  const handleToggleKiosk = async () => {
    if (!hasManager) {
      useKdsStore.getState().setPinModalOpen(true);
      return;
    }
    const res = await kitchenHardwareService.setLockTaskMode(!kioskActive);
    setKioskState(res.active, res.isDeviceOwner);
    void kdsApiClient.request('/v1/kds/kiosk/audit', {
      method: 'POST',
      body: { kitchenId, active: res.active, reason: res.active ? 'Kiosk enabled' : 'Manager exited kiosk' },
    }).catch(() => undefined);
    setStatusMsg(
      res.supported
        ? `Kiosk Lock Task ${res.active ? 'ENABLED' : 'DISABLED'}`
        : 'Kiosk Lock Task requires enrolled Android tablet hardware.',
    );
  };

  const handleDiscoverPrinters = async () => {
    const discovered = await kitchenHardwareService.discoverPrinters('ALL');
    setStatusMsg(`Hardware scan found ${discovered.length} printer endpoints.`);
  };

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: palette.bg.canvas }]}
      contentContainerStyle={styles.content}
    >
      {/* Emergency Controls & Window Switcher */}
      <View style={[styles.card, { backgroundColor: palette.bg.surface, borderColor: palette.border.strong }]}>
        <View style={styles.rowBetween}>
          <View>
            <Text style={[styles.h1, { color: palette.text.primary }]}>
              Manager & Owner Live Ops
            </Text>
            <Text style={{ color: palette.text.secondary, fontSize: 13 }}>
              {staff
                ? `${staff.staffName} (${STAFF_ROLE_LABELS[staff.role]})`
                : typeof __DEV__ !== 'undefined' && __DEV__
                  ? 'Dev PINs: Manager (3333) / Owner (9999)'
                  : 'Verify Manager or Owner PIN for full controls & P&L'}
            </Text>
          </View>
          <Pressable
            onPress={() => useKdsStore.getState().setPinModalOpen(true)}
            style={[styles.pinBtn, { backgroundColor: palette.action.secondaryBg }]}
          >
            <Text style={{ color: palette.text.primary, fontWeight: '800' }}>SWITCH PIN</Text>
          </Pressable>
        </View>

        <View style={styles.row}>
          {(['TODAY', '7D', '30D'] as const).map((w) => (
            <Pressable
              key={w}
              onPress={() => setWindowLabel(w)}
              style={[
                styles.winChip,
                {
                  backgroundColor: windowLabel === w ? palette.action.primaryBg : palette.bg.canvas,
                  borderColor: windowLabel === w ? palette.action.primaryBg : palette.border.subtle,
                },
              ]}
            >
              <Text style={{ color: palette.text.primary, fontWeight: '800' }}>{w}</Text>
            </Pressable>
          ))}
        </View>

        <Pressable
          onPress={() => void handleEmergencyPause()}
          style={[
            styles.emergencyBtn,
            {
              backgroundColor: pauseState.isPaused
                ? palette.action.primaryBg
                : palette.action.dangerBg,
            },
          ]}
        >
          <Text style={{ color: '#FFF', fontSize: 16, fontWeight: '900' }}>
            {pauseState.isPaused
              ? 'RESUME KITCHEN ORDERS NOW'
              : 'EMERGENCY KITCHEN PAUSE (20 MINS)'}
          </Text>
        </Pressable>

        {statusMsg ? <Text style={{ color: palette.sla.greenText, fontWeight: '700' }}>{statusMsg}</Text> : null}
        {errorMsg ? <Text style={{ color: palette.sla.redText, fontWeight: '700' }}>{errorMsg}</Text> : null}
      </View>

      {/* Bottleneck KPI Grid */}
      {analytics ? (
        <>
          <Text style={[styles.sectionTitle, { color: palette.text.secondary }]}>
            LIVE BOTTLENECK KPIs ({analytics.windowLabel})
          </Text>
          <View style={styles.kpiGrid}>
            {[
              { label: 'Active Queue', val: `${analytics.kpis.activeQueueCount}` },
              { label: 'Avg KOT -> Start', val: `${analytics.kpis.avgKotToStartSeconds}s` },
              { label: 'Avg Cook Time', val: `${analytics.kpis.avgCookTimeSeconds}s` },
              { label: 'Ready -> Pickup', val: `${analytics.kpis.avgReadyToPickupWaitSeconds}s` },
              { label: 'Order Accuracy', val: `${analytics.kpis.orderAccuracyPct}%` },
              { label: 'Food Cost %', val: `${analytics.kpis.foodCostPct}%` },
            ].map((k) => (
              <View
                key={k.label}
                style={[styles.kpiBox, { backgroundColor: palette.bg.surface, borderColor: palette.border.subtle }]}
              >
                <Text style={{ color: palette.text.tertiary, fontSize: 12, fontWeight: '700' }}>
                  {k.label}
                </Text>
                <Text style={[styles.kpiVal, { color: palette.text.primary }]}>{k.val}</Text>
              </View>
            ))}
          </View>

          {/* Station Bottlenecks */}
          <Text style={[styles.sectionTitle, { color: palette.text.secondary }]}>
            STATION QUEUE & AUTO-SURGE LOAD
          </Text>
          {analytics.stationBottlenecks.map((st) => (
            <View
              key={st.prepStation}
              style={[styles.rowCard, { backgroundColor: palette.bg.surface, borderColor: palette.border.subtle }]}
            >
              <Text style={{ color: palette.text.primary, fontWeight: '800', flex: 1 }}>
                {STATION_META[st.prepStation].displayLabel}
              </Text>
              <Text style={{ color: palette.text.secondary, fontWeight: '700' }}>
                {st.activeCount} active • {st.avgCookSeconds}s avg
                {st.isAutoSurgeActive ? ` • SURGE +${st.extraEtaMinutes}m` : ''}
              </Text>
            </View>
          ))}

          {/* Virtual Brand P&L */}
          <Text style={[styles.sectionTitle, { color: palette.text.secondary }]}>
            VIRTUAL BRAND PROFITABILITY
          </Text>
          {analytics.brandProfitability.map((b) => (
            <View
              key={b.brandId}
              style={[styles.card, { backgroundColor: palette.bg.surface, borderColor: palette.border.subtle }]}
            >
              <View style={styles.rowBetween}>
                <Text style={{ color: palette.text.primary, fontSize: 16, fontWeight: '800' }}>
                  {b.brandName}
                </Text>
                <Text style={{ color: palette.sla.greenText, fontWeight: '800' }}>
                  {b.orderCount} orders • {formatInrPaise(b.grossRevenuePaise)} gross
                </Text>
              </View>
              <Text style={{ color: palette.text.secondary, fontSize: 13 }}>
                COGS: {formatInrPaise(b.bomCogsPaise)} ({b.foodCostPct}%) • Net Margin:{' '}
                {b.netContributionPaise !== null
                  ? formatInrPaise(b.netContributionPaise)
                  : 'Verify Owner PIN to view'}
              </Text>
            </View>
          ))}

          {/* Phase 3 AI Demand Forecasting Panel */}
          <Text style={[styles.sectionTitle, { color: palette.text.secondary }]}>
            PREP FORECASTING ({analytics.demandForecast.modelLabel})
          </Text>
          {analytics.demandForecast.hourlyBuckets.slice(0, 2).map((bucket) => (
            <View
              key={bucket.hourLabel}
              style={[styles.card, { backgroundColor: palette.bg.surface, borderColor: palette.sla.heldBorder }]}
            >
              <Text style={{ color: palette.sla.heldText, fontWeight: '900' }}>
                {bucket.hourLabel} • Predicted {bucket.predictedOrders} orders ({bucket.confidenceBand})
              </Text>
              {bucket.topPrepRecommendations.map((rec) => (
                <Text key={rec.menuItemId} style={{ color: palette.text.secondary, fontSize: 13 }}>
                  • {rec.itemName}: prep +{rec.predictedUnits} units ({rec.rawIngredientName}, {rec.deltaVsBaselinePct >= 0 ? `+${rec.deltaVsBaselinePct}%` : `${rec.deltaVsBaselinePct}%`})
                </Text>
              ))}
            </View>
          ))}
        </>
      ) : null}

      {/* Printers & Kiosk Controls */}
      <Text style={[styles.sectionTitle, { color: palette.text.secondary }]}>
        PRINTER SPOOLER ({printers.length} Printers / {remotePrintJobs.length} Recent Jobs) & KIOSK
      </Text>
      <View style={styles.row}>
        <Pressable
          onPress={() => void handleDiscoverPrinters()}
          style={[styles.btn, { backgroundColor: palette.action.secondaryBg }]}
        >
          <Text style={{ color: palette.text.primary, fontWeight: '800' }}>SCAN LAN/BT PRINTERS</Text>
        </Pressable>
        <Pressable
          onPress={() => void handleToggleKiosk()}
          style={[styles.btn, { backgroundColor: kioskActive ? palette.action.warningBg : palette.action.secondaryBg }]}
        >
          <Text style={{ color: palette.text.primary, fontWeight: '800' }}>
            {kioskActive ? 'EXIT KIOSK MODE' : 'ENABLE KIOSK LOCK'}
          </Text>
        </Pressable>
      </View>

      {printers.map((p) => (
        <View
          key={p.id}
          style={[styles.rowCard, { backgroundColor: palette.bg.surface, borderColor: palette.border.subtle }]}
        >
          <Text style={{ color: palette.text.primary, fontWeight: '800', flex: 1 }}>
            {p.name} ({p.paperWidthMm}mm)
          </Text>
          <Text style={{ color: palette.text.tertiary, fontSize: 12 }}>
            {p.transport} • {p.ipAddress ?? p.bluetoothMac ?? 'LOCAL'}
          </Text>
        </View>
      ))}

      {/* Immutable Audit Trail */}
      {auditLogs.length > 0 ? (
        <>
          <Text style={[styles.sectionTitle, { color: palette.text.secondary }]}>
            IMMUTABLE STAFF AUDIT LOGS ({auditLogs.length})
          </Text>
          {auditLogs.slice(0, 10).map((log) => (
            <View
              key={log.id}
              style={[styles.rowCard, { backgroundColor: palette.bg.surface, borderColor: palette.border.subtle }]}
            >
              <View style={{ flex: 1 }}>
                <Text style={{ color: palette.text.primary, fontWeight: '800', fontSize: 13 }}>
                  {log.actionType} • {log.staffName} ({log.staffRole})
                </Text>
                <Text style={{ color: palette.text.tertiary, fontSize: 12 }}>
                  {log.reason ?? log.targetId}
                </Text>
              </View>
            </View>
          ))}
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 14, gap: 10, paddingBottom: 32 },
  card: { borderWidth: 1.5, borderRadius: 14, padding: 14, gap: 10 },
  rowCard: { borderWidth: 1, borderRadius: 10, padding: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  row: { flexDirection: 'row', gap: 10 },
  h1: { fontSize: 19, fontWeight: '900' },
  pinBtn: { minHeight: KDS_ERGONOMICS.touchSecondaryHeight, paddingHorizontal: 14, borderRadius: 10, justifyContent: 'center' },
  winChip: { flex: 1, minHeight: KDS_ERGONOMICS.touchSecondaryHeight, borderWidth: 1, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  emergencyBtn: { minHeight: KDS_ERGONOMICS.touchPrimaryHeight, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  sectionTitle: { fontSize: 12, fontWeight: '900', letterSpacing: 0.6, marginTop: 6 },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  kpiBox: { minWidth: '30%', flexGrow: 1, borderWidth: 1, borderRadius: 12, padding: 12, gap: 4 },
  kpiVal: { fontSize: 24, fontWeight: '900', fontVariant: ['tabular-nums'] },
  btn: { flex: 1, minHeight: KDS_ERGONOMICS.touchSecondaryHeight, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
});
