import { DeviceEventEmitter, PermissionsAndroid, Platform } from 'react-native';
import NativeKitchenHardware, {
  type AlertServiceOptions,
  type CaptureHardwareOptions,
  type CaptureHardwareResult,
  type DiscoveredPrinter,
  type LockTaskStatus,
  type PrintBluetoothOptions,
  type PrintHardwareResult,
  type PrintTcpOptions,
  type VoiceListenOptions,
} from './specs/NativeKitchenHardware';

export interface VoiceEventCallbacks {
  onPartialResult?: (transcript: string) => void;
  onFinalResult?: (transcript: string) => void;
  onError?: (code: number) => void;
  onStateChange?: (state: string) => void;
}

class KitchenHardwareServiceImpl {
  private readonly fallbackSecureStore = new Map<string, string>();
  private fallbackMasterKey: string | null = null;

  public get isNativeHardwareAvailable(): boolean {
    return Platform.OS === 'android' && NativeKitchenHardware !== null && NativeKitchenHardware !== undefined;
  }

  public async ensurePermissions(
    permissions: Array<'CAMERA' | 'RECORD_AUDIO' | 'BLUETOOTH' | 'NOTIFICATIONS'>,
  ): Promise<boolean> {
    if (Platform.OS !== 'android') {
      return true;
    }
    const androidPerms: string[] = [];
    const sdkVersion = typeof Platform.Version === 'number' ? Platform.Version : Number(Platform.Version) || 33;

    for (const req of permissions) {
      if (req === 'CAMERA') {
        androidPerms.push(PermissionsAndroid.PERMISSIONS.CAMERA);
      } else if (req === 'RECORD_AUDIO') {
        androidPerms.push(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
      } else if (req === 'NOTIFICATIONS' && sdkVersion >= 33) {
        androidPerms.push('android.permission.POST_NOTIFICATIONS');
      } else if (req === 'BLUETOOTH' && sdkVersion >= 31) {
        androidPerms.push('android.permission.BLUETOOTH_CONNECT', 'android.permission.BLUETOOTH_SCAN');
      }
    }
    if (androidPerms.length === 0) {
      return true;
    }
    try {
      const result = await PermissionsAndroid.requestMultiple(
        androidPerms as Array<Parameters<typeof PermissionsAndroid.request>[0]>,
      );
      return Object.values(result).every((status) => status === PermissionsAndroid.RESULTS.GRANTED);
    } catch {
      return false;
    }
  }

  public async getOrCreateMmkvEncryptionKey(): Promise<string> {
    if (NativeKitchenHardware?.getOrCreateMasterKey) {
      return NativeKitchenHardware.getOrCreateMasterKey();
    }
    if (!this.fallbackMasterKey) {
      this.fallbackMasterKey = 'kr_kds_dev_only_fallback_key_32b!';
    }
    return this.fallbackMasterKey;
  }

  public async saveSecureItem(key: string, value: string): Promise<boolean> {
    if (NativeKitchenHardware?.saveSecureItem) {
      return NativeKitchenHardware.saveSecureItem(key, value);
    }
    this.fallbackSecureStore.set(key, value);
    return true;
  }

  public async getSecureItem(key: string): Promise<string | null> {
    if (NativeKitchenHardware?.getSecureItem) {
      return NativeKitchenHardware.getSecureItem(key);
    }
    return this.fallbackSecureStore.get(key) ?? null;
  }

  public async deleteSecureItem(key: string): Promise<boolean> {
    if (NativeKitchenHardware?.deleteSecureItem) {
      return NativeKitchenHardware.deleteSecureItem(key);
    }
    this.fallbackSecureStore.delete(key);
    return true;
  }

  public async printTcp(options: PrintTcpOptions): Promise<PrintHardwareResult> {
    if (NativeKitchenHardware) {
      return NativeKitchenHardware.printEscPosTcp(options);
    }
    // Safe fallback for iOS Manager Phone / Simulator / Jest
    return {
      success: true,
      printJobKey: options.printJobKey,
      probeStatus: 'SIMULATED',
      errorCode: null,
      errorMessage: null,
      durationMs: 12,
    };
  }

  public async printBluetooth(options: PrintBluetoothOptions): Promise<PrintHardwareResult> {
    const granted = await this.ensurePermissions(['BLUETOOTH']);
    if (!granted) {
      return {
        success: false,
        printJobKey: options.printJobKey,
        probeStatus: 'PERMISSION_DENIED',
        errorCode: 'BLUETOOTH_PERMISSION_DENIED',
        errorMessage: 'Android Bluetooth permissions are required to print 58mm brand stickers.',
        durationMs: 0,
      };
    }
    if (NativeKitchenHardware) {
      return NativeKitchenHardware.printEscPosBluetooth(options);
    }
    return {
      success: true,
      printJobKey: options.printJobKey,
      probeStatus: 'SIMULATED',
      errorCode: null,
      errorMessage: null,
      durationMs: 18,
    };
  }

  public async discoverPrinters(mode: 'ALL' | 'LAN' | 'BLUETOOTH' = 'ALL'): Promise<DiscoveredPrinter[]> {
    if (mode === 'ALL' || mode === 'BLUETOOTH') {
      await this.ensurePermissions(['BLUETOOTH']);
    }
    if (NativeKitchenHardware) {
      return NativeKitchenHardware.discoverPrinters(mode);
    }
    return [
      {
        id: 'sim_kot_01',
        name: 'Simulated 80mm KOT Printer',
        transport: 'SIMULATOR',
        ipAddress: '127.0.0.1',
        port: 9100,
        bluetoothMac: null,
        isPaired: true,
      },
    ];
  }

  public async keepScreenOn(enabled: boolean): Promise<boolean> {
    if (NativeKitchenHardware) {
      return NativeKitchenHardware.keepScreenOn(enabled);
    }
    return false;
  }

  public async triggerAlert(options: AlertServiceOptions): Promise<boolean> {
    await this.ensurePermissions(['NOTIFICATIONS']);
    if (NativeKitchenHardware) {
      return NativeKitchenHardware.startAlertService(options);
    }
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const notifee = require('@notifee/react-native').default as {
        createChannel: (c: unknown) => Promise<string>;
        displayNotification: (n: unknown) => Promise<string>;
      };
      const channelId = await notifee.createChannel({
        id: 'kds_alerts',
        name: 'KDS Critical Alerts',
        importance: 4,
      });
      await notifee.displayNotification({
        title: options.title,
        body: options.message,
        android: { channelId },
      });
      return true;
    } catch {
      return false;
    }
  }

  public async stopAlert(): Promise<boolean> {
    if (NativeKitchenHardware) {
      return NativeKitchenHardware.stopAlertService();
    }
    return true;
  }

  public async setLockTaskMode(enabled: boolean): Promise<LockTaskStatus> {
    if (NativeKitchenHardware) {
      return NativeKitchenHardware.setLockTaskMode(enabled);
    }
    return { supported: false, active: false, isDeviceOwner: false };
  }

  public subscribeVoiceEvents(callbacks: VoiceEventCallbacks): () => void {
    const subs = [
      DeviceEventEmitter.addListener('onVoicePartialResult', (e: { transcript?: string }) => {
        if (e.transcript) callbacks.onPartialResult?.(e.transcript);
      }),
      DeviceEventEmitter.addListener('onVoiceFinalResult', (e: { transcript?: string }) => {
        if (e.transcript) callbacks.onFinalResult?.(e.transcript);
      }),
      DeviceEventEmitter.addListener('onVoiceError', (e: { code?: number }) => {
        if (typeof e.code === 'number') callbacks.onError?.(e.code);
      }),
      DeviceEventEmitter.addListener('onVoiceStateChanged', (e: { state?: string }) => {
        if (e.state) callbacks.onStateChange?.(e.state);
      }),
    ];
    return () => {
      for (const s of subs) s.remove();
    };
  }

  public async startVoiceListening(options: VoiceListenOptions): Promise<boolean> {
    const granted = await this.ensurePermissions(['RECORD_AUDIO']);
    if (!granted) {
      return false;
    }
    if (NativeKitchenHardware) {
      return NativeKitchenHardware.startVoiceListening(options);
    }
    return false;
  }

  public async stopVoiceListening(): Promise<boolean> {
    if (NativeKitchenHardware) {
      return NativeKitchenHardware.stopVoiceListening();
    }
    return true;
  }

  public async scanBarcodeOrCapturePhoto(
    options: CaptureHardwareOptions,
  ): Promise<CaptureHardwareResult> {
    const granted = await this.ensurePermissions(['CAMERA']);
    if (!granted) {
      return {
        cancelled: true,
        mode: options.mode,
        barcodeValue: null,
        localFileUri: null,
        base64Jpeg: null,
        width: 0,
        height: 0,
        byteSize: 0,
      };
    }
    if (NativeKitchenHardware) {
      return NativeKitchenHardware.scanBarcodeOrCapturePhoto(options);
    }
    return {
      cancelled: false,
      mode: options.mode,
      barcodeValue: options.mode === 'BARCODE' ? '8901234560011' : null,
      localFileUri: null,
      base64Jpeg:
        options.mode === 'SEAL_PHOTO'
          ? 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII='
          : null,
      width: 1,
      height: 1,
      byteSize: 68,
    };
  }
}

export const kitchenHardwareService = new KitchenHardwareServiceImpl();
