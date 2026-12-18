import { Platform } from 'react-native';

const IS_DEV_RUNTIME = typeof __DEV__ !== 'undefined' ? __DEV__ : true;

const envObj =
  typeof process !== 'undefined' && process.env
    ? (process.env as Record<string, string | undefined>)
    : {};

function resolveAndroidDevHost(): string {
  const constants = (Platform.constants ?? {}) as {
    Fingerprint?: string;
    Model?: string;
    Brand?: string;
  };
  const sig = `${constants.Fingerprint ?? ''} ${constants.Model ?? ''} ${constants.Brand ?? ''}`.toLowerCase();
  const isEmulator =
    sig.includes('generic') ||
    sig.includes('emulator') ||
    sig.includes('sdk_gphone') ||
    sig.includes('goldfish') ||
    sig.includes('ranchu');
  return isEmulator ? '10.0.2.2' : 'localhost';
}

const configuredApiUrl =
  envObj.KDS_API_BASE_URL ??
  (IS_DEV_RUNTIME
    ? Platform.OS === 'android'
      ? `http://${resolveAndroidDevHost()}:4000`
      : 'http://localhost:4000'
    : 'https://api.kitchenroof.in');

const configuredWsUrl =
  envObj.KDS_WS_BASE_URL ??
  (IS_DEV_RUNTIME
    ? Platform.OS === 'android'
      ? `ws://${resolveAndroidDevHost()}:4000`
      : 'ws://localhost:4000'
    : 'wss://api.kitchenroof.in');

if (!IS_DEV_RUNTIME && (!configuredApiUrl.startsWith('https://') || !configuredWsUrl.startsWith('wss://'))) {
  throw new Error('Release builds require TLS (https:// and wss://) endpoints for Kitchen KDS.');
}

export const KDS_ENV = {
  kitchenId: envObj.KDS_KITCHEN_ID ?? 'kitchen_blr_01',
  apiBaseUrl: configuredApiUrl,
  wsBaseUrl: configuredWsUrl,
  defaultDeviceId: `tab_kds_${Platform.OS}_01`,
};

export function createCorrelationId(): string {
  const rand = Math.random().toString(16).slice(2, 10);
  return `kds_${Date.now().toString(36)}_${rand}`;
}

export function createMutationId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `mut_${Date.now().toString(36)}_${rand}`;
}
