import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

export interface PrintTcpOptions {
  ip: string;
  port: number;
  payloadBase64: string;
  timeoutMs: number;
  printJobKey: string;
}

export interface PrintBluetoothOptions {
  macAddress: string;
  transport: string;
  payloadBase64: string;
  printJobKey: string;
}

export interface PrintHardwareResult {
  success: boolean;
  printJobKey: string;
  probeStatus: string;
  errorCode: string | null;
  errorMessage: string | null;
  durationMs: number;
}

export interface DiscoveredPrinter {
  id: string;
  name: string;
  transport: string;
  ipAddress: string | null;
  port: number;
  bluetoothMac: string | null;
  isPaired: boolean;
}

export interface AlertServiceOptions {
  title: string;
  message: string;
  alertType: string;
  playChime: boolean;
  repeatChime: boolean;
}

export interface LockTaskStatus {
  supported: boolean;
  active: boolean;
  isDeviceOwner: boolean;
}

export interface VoiceListenOptions {
  locale: string;
  continuous: boolean;
  partialResults: boolean;
}

export interface CaptureHardwareOptions {
  mode: string;
  maxDimensionPx: number;
  maxBytes: number;
}

export interface CaptureHardwareResult {
  cancelled: boolean;
  mode: string;
  barcodeValue: string | null;
  localFileUri: string | null;
  base64Jpeg: string | null;
  width: number;
  height: number;
  byteSize: number;
}

export interface Spec extends TurboModule {
  printEscPosTcp(options: PrintTcpOptions): Promise<PrintHardwareResult>;
  printEscPosBluetooth(options: PrintBluetoothOptions): Promise<PrintHardwareResult>;
  discoverPrinters(mode: string): Promise<DiscoveredPrinter[]>;
  keepScreenOn(enabled: boolean): Promise<boolean>;
  startAlertService(options: AlertServiceOptions): Promise<boolean>;
  stopAlertService(): Promise<boolean>;
  setLockTaskMode(enabled: boolean): Promise<LockTaskStatus>;
  startVoiceListening(options: VoiceListenOptions): Promise<boolean>;
  stopVoiceListening(): Promise<boolean>;
  scanBarcodeOrCapturePhoto(options: CaptureHardwareOptions): Promise<CaptureHardwareResult>;
  getOrCreateMasterKey(): Promise<string>;
  saveSecureItem(key: string, value: string): Promise<boolean>;
  getSecureItem(key: string): Promise<string | null>;
  deleteSecureItem(key: string): Promise<boolean>;
}

export default TurboModuleRegistry.get<Spec>('KitchenHardware');
