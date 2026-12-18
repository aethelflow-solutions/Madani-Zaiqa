import type { KdsPrinterConfig } from '@kitchenroof/shared-contracts';
import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { kdsApiClient } from '../api/kdsClient';
import { dispatchIdempotentKotPrint } from '../db/printSpooler';
import { kdsLocalRepo, type LocalPrintJobRecord } from '../db/repository';
import { useKdsStore } from '../state/kdsStore';
import { KDS_ERGONOMICS, type KdsColorPalette } from '../theme/kdsTokens';

interface PrinterRecoverySheetProps {
  visible: boolean;
  palette: KdsColorPalette;
  onClose: () => void;
}

export function PrinterRecoverySheet({ visible, palette, onClose }: PrinterRecoverySheetProps) {
  const kitchenId = useKdsStore((s) => s.kitchenId);
  const printers = useKdsStore((s) => s.printers);
  const localJobs = useKdsStore((s) => s.localPrintJobs);
  const tickets = useKdsStore((s) => s.tickets);
  const preferSimulatorPrinter = useKdsStore((s) => s.preferSimulatorPrinter);
  const setPreferSimulatorPrinter = useKdsStore((s) => s.setPreferSimulatorPrinter);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const failedJobs = localJobs.filter((j) => j.status === 'FAILED');
  const faultPrinters = printers.filter(
    (p) => p.lastProbeStatus === 'PAPER_OUT' || p.lastProbeStatus === 'COVER_OPEN' || p.lastProbeStatus === 'OFFLINE',
  );
  const backupPrinters = printers.filter((p) => p.isEnabled && (p.role === 'BACKUP_KOT' || p.role === 'STATION_KOT'));
  const simulatorPrinter = printers.find((p) => p.isEnabled && p.transport === 'SIMULATOR');
  const isHealthy = failedJobs.length === 0 && faultPrinters.length === 0;

  const retryWithPrinter = async (job: LocalPrintJobRecord, targetPrinter: KdsPrinterConfig) => {
    const ticket = tickets.find((t) => t.orderId === job.orderId);
    if (!ticket) {
      // Clear orphaned failed job for completed/archived ticket so alert does not stay stuck
      kdsLocalRepo.updatePrintJobStatus(job.printJobKey, 'PRINTED', null, false);
      useKdsStore.getState().refreshLocalQueues();
      setStatusMsg(`Cleared orphaned job ${job.printJobKey} (order no longer on active board).`);
      return;
    }
    setBusyKey(job.printJobKey);
    try {
      const samePrinter = targetPrinter.id === job.printerId;
      const res = await dispatchIdempotentKotPrint({
        repo: kdsLocalRepo,
        ticket,
        printer: targetPrinter,
        jobType: job.jobType === 'BRAND_STICKER_58MM' ? 'BRAND_STICKER_58MM' : 'KOT_80MM',
        // Exact same printAttemptGeneration preserves printJobKey on retry to avoid duplicates
        printAttemptGeneration: samePrinter ? job.printAttemptGeneration : 1,
        onSyncRemoteJob: async (payload) => {
          await kdsApiClient.syncPrintJob(payload);
        },
      });
      if (!samePrinter && res.job.status === 'PRINTED') {
        // Mark the original failed printer job resolved once backup/simulator print succeeded
        kdsLocalRepo.updatePrintJobStatus(job.printJobKey, 'PRINTED', null, false);
        if (targetPrinter.transport === 'SIMULATOR') {
          setPreferSimulatorPrinter(true);
        }
      }
      useKdsStore.getState().refreshLocalQueues();
      setStatusMsg(
        res.job.status === 'PRINTED'
          ? `Recovered: ${res.job.printJobKey} -> ${targetPrinter.name}`
          : `Print still failing (${res.job.lastError ?? 'Offline'})`,
      );
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={[styles.backdrop, { backgroundColor: palette.bg.scrim }]}>
        <View
          style={[
            styles.card,
            {
              backgroundColor: palette.bg.surface,
              borderColor: isHealthy ? palette.sla.greenBorder : palette.sla.redBorder,
            },
          ]}
        >
          <View style={styles.header}>
            <Text style={[styles.title, { color: isHealthy ? palette.sla.greenText : palette.sla.redText }]}>
              {isHealthy
                ? 'Thermal Printers Ready'
                : `Thermal Printer Recovery (${failedJobs.length} Failed)`}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={onClose}
              style={[styles.closeBtn, { backgroundColor: palette.bg.surfaceElevated }]}
            >
              <Text style={{ color: palette.text.primary, fontWeight: '800' }}>CLOSE</Text>
            </Pressable>
          </View>

          {simulatorPrinter ? (
            <View
              style={[
                styles.simRow,
                {
                  backgroundColor: preferSimulatorPrinter ? palette.sla.greenBg : palette.bg.canvas,
                  borderColor: preferSimulatorPrinter ? palette.sla.greenBorder : palette.border.subtle,
                },
              ]}
            >
              <View style={{ flex: 1 }}>
                <Text style={{ color: palette.text.primary, fontWeight: '800', fontSize: 13 }}>
                  {preferSimulatorPrinter ? 'Local Simulator Mode Active' : 'Physical LAN/BT Printers Active'}
                </Text>
                <Text style={{ color: palette.text.secondary, fontSize: 11 }}>
                  {preferSimulatorPrinter
                    ? 'KOT & 58mm jobs route to Local Simulator (no LAN hardware required).'
                    : 'Routes to 192.168.1.51:9100 / paired BT. Switch if testing without printer hardware.'}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                onPress={() => setPreferSimulatorPrinter(!preferSimulatorPrinter)}
                style={[
                  styles.simToggleBtn,
                  {
                    backgroundColor: preferSimulatorPrinter
                      ? palette.bg.surfaceElevated
                      : palette.action.primaryBg,
                  },
                ]}
              >
                <Text
                  style={{
                    color: preferSimulatorPrinter ? palette.text.primary : '#FFF',
                    fontWeight: '900',
                    fontSize: 12,
                  }}
                >
                  {preferSimulatorPrinter ? 'USE HARDWARE' : 'USE SIMULATOR'}
                </Text>
              </Pressable>
            </View>
          ) : null}

          <ScrollView contentContainerStyle={{ gap: 10 }}>
            {faultPrinters.map((fp) => (
              <View
                key={fp.id}
                style={[styles.box, { backgroundColor: palette.sla.redBg, borderColor: palette.sla.redBorder }]}
              >
                <Text style={{ color: palette.sla.redText, fontWeight: '900' }}>
                  {fp.name} ({fp.transport}): {fp.lastProbeStatus}
                </Text>
                <Text style={{ color: palette.text.secondary, fontSize: 12 }}>
                  Check thermal paper roll / latch or reroute failed jobs to backup printer.
                </Text>
              </View>
            ))}

            {failedJobs.map((job) => {
              const origPrinter = printers.find((p) => p.id === job.printerId);
              const backupPrinter =
                backupPrinters.find((p) => p.id !== job.printerId && p.role === 'BACKUP_KOT') ??
                backupPrinters.find((p) => p.id !== job.printerId);

              return (
                <View
                  key={job.printJobKey}
                  style={[styles.box, { backgroundColor: palette.bg.canvas, borderColor: palette.border.strong }]}
                >
                  <Text style={{ color: palette.text.primary, fontWeight: '800' }}>
                    {job.jobType} • Gen #{job.printAttemptGeneration} • {origPrinter?.name ?? job.printerId}
                  </Text>
                  <Text style={{ color: palette.sla.redText, fontSize: 12 }}>
                    Key: {job.printJobKey} • Error: {job.lastError ?? 'Connection failed'}
                  </Text>
                  <View style={styles.btnRow}>
                    {origPrinter ? (
                      <Pressable
                        disabled={busyKey === job.printJobKey}
                        onPress={() => void retryWithPrinter(job, origPrinter)}
                        style={[styles.actionBtn, { backgroundColor: palette.action.primaryBg }]}
                      >
                        <Text style={{ color: '#FFF', fontWeight: '900', fontSize: 13, textAlign: 'center' }}>
                          RETRY SAME KEY
                        </Text>
                      </Pressable>
                    ) : null}
                    {backupPrinter ? (
                      <Pressable
                        disabled={busyKey === job.printJobKey}
                        onPress={() => void retryWithPrinter(job, backupPrinter)}
                        style={[styles.actionBtn, { backgroundColor: palette.action.warningBg }]}
                      >
                        <Text style={{ color: '#FFF', fontWeight: '900', fontSize: 13, textAlign: 'center' }}>
                          {`REROUTE: ${backupPrinter.name.toUpperCase()}`}
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                </View>
              );
            })}

            {isHealthy ? (
              <Text style={{ color: palette.sla.greenText, fontWeight: '800', paddingVertical: 14 }}>
                All thermal printers for {kitchenId} are healthy. Zero failed print jobs.
              </Text>
            ) : null}

            {statusMsg ? (
              <Text style={{ color: palette.sla.amberText, fontWeight: '800' }}>{statusMsg}</Text>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 16 },
  card: { width: '100%', maxWidth: 680, maxHeight: '88%', borderRadius: 16, borderWidth: 1.5, padding: 16, gap: 12 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  title: { fontSize: 19, fontWeight: '900', flex: 1 },
  closeBtn: { minHeight: KDS_ERGONOMICS.touchSecondaryHeight, paddingHorizontal: 16, borderRadius: 10, justifyContent: 'center' },
  simRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 10, padding: 10 },
  simToggleBtn: { minHeight: 40, paddingHorizontal: 12, borderRadius: 8, justifyContent: 'center', alignItems: 'center' },
  box: { borderWidth: 1.5, borderRadius: 12, padding: 12, gap: 8 },
  btnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  actionBtn: { flex: 1, minWidth: 140, minHeight: KDS_ERGONOMICS.touchSecondaryHeight, borderRadius: 10, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 8 },
});
