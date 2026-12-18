import type {
  KdsPrinterConfig,
  KdsStationTicketDTO,
  PrepStation,
} from '@kitchenroof/shared-contracts';
import {
  buildBrandSticker58mmPayload,
  buildKot80mmPayload,
} from '../native/EscPosBuilder';
import { kitchenHardwareService } from '../native/KitchenHardwareService';
import { STATION_META } from '../theme/kdsTokens';
import type { KdsLocalRepository, LocalPrintJobRecord } from './repository';

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function concatBase64Payloads(parts: Uint8Array[]): string {
  const totalLen = parts.reduce((sum, p) => sum + p.length, 0);
  const merged = new Uint8Array(totalLen);
  let offset = 0;
  for (const part of parts) {
    merged.set(part, offset);
    offset += part.length;
  }
  let out = '';
  for (let i = 0; i < merged.length; i += 3) {
    const b0 = merged[i] ?? 0;
    const b1 = merged[i + 1] ?? 0;
    const b2 = merged[i + 2] ?? 0;
    const has1 = i + 1 < merged.length;
    const has2 = i + 2 < merged.length;
    out += BASE64_CHARS[b0 >> 2]!;
    out += BASE64_CHARS[((b0 & 0x03) << 4) | (b1 >> 4)]!;
    out += has1 ? BASE64_CHARS[((b1 & 0x0f) << 2) | (b2 >> 6)]! : '=';
    out += has2 ? BASE64_CHARS[b2 & 0x3f]! : '=';
  }
  return out;
}

export function buildPrintJobKey(params: {
  orderId: string;
  printerId: string;
  jobType: LocalPrintJobRecord['jobType'];
  printAttemptGeneration: number;
}): string {
  return `${params.orderId}:${params.printerId}:${params.jobType}:${params.printAttemptGeneration}`;
}

/**
 * Resolves generation cleanly: retries for a FAILED generation keep the exact same printJobKey
 * (preventing duplicate prints if TCP socket timed out after ESC/POS buffer receipt);
 * only intentional manual reprints after a PRINTED job increment the generation.
 */
export function resolvePrintAttemptGeneration(params: {
  localJobs: LocalPrintJobRecord[];
  orderId: string;
  printerId: string;
  jobType: LocalPrintJobRecord['jobType'];
  isExplicitReprint?: boolean;
}): number {
  const matching = params.localJobs
    .filter(
      (j) =>
        j.orderId === params.orderId &&
        j.printerId === params.printerId &&
        j.jobType === params.jobType,
    )
    .sort((a, b) => b.printAttemptGeneration - a.printAttemptGeneration);

  const latest = matching[0];
  if (!latest) {
    return 1;
  }
  if (latest.status === 'FAILED' || latest.status === 'QUEUED') {
    return latest.printAttemptGeneration;
  }
  if (params.isExplicitReprint) {
    return latest.printAttemptGeneration + 1;
  }
  return latest.printAttemptGeneration;
}

export async function dispatchIdempotentKotPrint(params: {
  repo: KdsLocalRepository;
  ticket: KdsStationTicketDTO;
  printer: KdsPrinterConfig;
  jobType: 'KOT_80MM' | 'BRAND_STICKER_58MM';
  printAttemptGeneration?: number;
  sealCode?: string;
  onSyncRemoteJob?: (job: {
    kitchenId: string;
    orderId: string;
    printerId: string;
    jobType: 'KOT_80MM' | 'BRAND_STICKER_58MM';
    printAttemptGeneration: number;
    status: 'QUEUED' | 'PRINTING' | 'PRINTED' | 'FAILED';
    lastError: string | null;
    payloadBase64: string;
  }) => Promise<void>;
}): Promise<{ job: LocalPrintJobRecord; skippedDuplicate: boolean; previewText: string }> {
  const gen = params.printAttemptGeneration ?? 1;
  const printJobKey = buildPrintJobKey({
    orderId: params.ticket.orderId,
    printerId: params.printer.id,
    jobType: params.jobType,
    printAttemptGeneration: gen,
  });

  const firstStation: PrepStation =
    params.printer.prepStation ??
    params.ticket.brandSegments[0]?.prepStation ??
    'STATION_PACKING';

  let payloadBase64 = '';
  let previewText = '';

  if (params.jobType === 'BRAND_STICKER_58MM') {
    // Emit 1..N 58mm tamper-seal stickers covering every brand container in a multi-brand bag
    const segments =
      params.ticket.brandSegments.length > 0
        ? params.ticket.brandSegments
        : [{ brandName: 'KitchenRoof' }];
    const byteChunks: Uint8Array[] = [];
    const previews: string[] = [];
    for (let i = 0; i < segments.length; i += 1) {
      const sticker = buildBrandSticker58mmPayload({
        ticket: params.ticket,
        brandName: segments[i]!.brandName,
        bagIndex: i + 1,
        totalBags: segments.length,
        sealCode: params.sealCode ?? params.ticket.sealCode ?? 'SEAL-PENDING',
      });
      byteChunks.push(sticker.bytes);
      previews.push(sticker.previewText);
    }
    payloadBase64 = concatBase64Payloads(byteChunks);
    previewText = previews.join('\n--- BAG BREAK ---\n');
  } else {
    const built = buildKot80mmPayload({
      ticket: params.ticket,
      stationLabel: STATION_META[firstStation].displayLabel,
      reprintNumber: gen,
    });
    payloadBase64 = built.base64;
    previewText = built.previewText;
  }

  const nowIso = new Date().toISOString();
  const { job, duplicate } = params.repo.enqueueOrGetPrintJob({
    printJobKey,
    orderId: params.ticket.orderId,
    printerId: params.printer.id,
    jobType: params.jobType,
    printAttemptGeneration: gen,
    status: 'QUEUED',
    attempts: 0,
    payloadBase64,
    lastError: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  // Never auto-print twice if already printed for the exact same printJobKey
  if (duplicate && job.status === 'PRINTED') {
    return { job, skippedDuplicate: true, previewText };
  }

  let hwResult;
  if (params.printer.transport === 'LAN_TCP_9100' && params.printer.ipAddress) {
    hwResult = await kitchenHardwareService.printTcp({
      ip: params.printer.ipAddress,
      port: params.printer.tcpPort ?? 9100,
      payloadBase64,
      timeoutMs: 3000,
      printJobKey,
    });
  } else if (
    (params.printer.transport === 'BT_SPP' || params.printer.transport === 'BT_BLE') &&
    params.printer.bluetoothMac
  ) {
    hwResult = await kitchenHardwareService.printBluetooth({
      macAddress: params.printer.bluetoothMac,
      transport: params.printer.transport,
      payloadBase64,
      printJobKey,
    });
  } else {
    hwResult = {
      success: true,
      printJobKey,
      probeStatus: 'SIMULATED',
      errorCode: null,
      errorMessage: null,
      durationMs: 5,
    };
  }

  const nextStatus: LocalPrintJobRecord['status'] = hwResult.success ? 'PRINTED' : 'FAILED';
  const nextError = hwResult.success ? null : hwResult.errorMessage ?? hwResult.probeStatus;
  const updated =
    params.repo.updatePrintJobStatus(
      printJobKey,
      nextStatus,
      nextError,
      true,
    ) ?? job;

  if (params.onSyncRemoteJob) {
    await params.onSyncRemoteJob({
      kitchenId: params.ticket.kitchenId,
      orderId: params.ticket.orderId,
      printerId: params.printer.id,
      jobType: params.jobType,
      printAttemptGeneration: gen,
      status: nextStatus,
      lastError: nextError,
      payloadBase64,
    }).catch(() => undefined);
  }

  return { job: updated, skippedDuplicate: false, previewText };
}

export async function autoPrintKotOnTicketArrival(params: {
  repo: KdsLocalRepository;
  ticket: KdsStationTicketDTO;
  printers: KdsPrinterConfig[];
  onSyncRemoteJob?: Parameters<typeof dispatchIdempotentKotPrint>[0]['onSyncRemoteJob'];
}): Promise<void> {
  if (params.ticket.status !== 'ORDER_ACCEPTED' || params.printers.length === 0) {
    return;
  }
  const primaryStation = params.ticket.brandSegments[0]?.prepStation;
  const kotPrinter =
    params.printers.find(
      (p) => p.isEnabled && p.role === 'STATION_KOT' && p.prepStation === primaryStation,
    ) ??
    params.printers.find((p) => p.isEnabled && p.role === 'STATION_KOT') ??
    params.printers.find((p) => p.isEnabled && p.role === 'BACKUP_KOT');
  if (!kotPrinter) {
    return;
  }
  await dispatchIdempotentKotPrint({
    repo: params.repo,
    ticket: params.ticket,
    printer: kotPrinter,
    jobType: 'KOT_80MM',
    printAttemptGeneration: 1,
    onSyncRemoteJob: params.onSyncRemoteJob,
  });
}
