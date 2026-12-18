jest.mock('react-native-mmkv', () => {
  class MockMMKV {
    private store = new Map<string, string | number | boolean>();
    getString(key: string) {
      const v = this.store.get(key);
      return typeof v === 'string' ? v : undefined;
    }
    set(key: string, value: string | number | boolean) {
      this.store.set(key, value);
    }
    delete(key: string) {
      this.store.delete(key);
    }
    clearAll() {
      this.store.clear();
    }
    recrypt() {}
  }
  return { MMKV: MockMMKV, createMMKV: () => new MockMMKV() };
});

jest.mock('@op-engineering/op-sqlite', () => ({
  open: jest.fn(() => ({
    executeSync: jest.fn(() => ({ rows: [] })),
    execute: jest.fn(async () => ({ rows: [] })),
    close: jest.fn(),
  })),
}));

jest.mock('@notifee/react-native', () => ({
  __esModule: true,
  default: {
    createChannel: jest.fn(async () => 'kds_alerts'),
    displayNotification: jest.fn(async () => 'notif_1'),
    cancelNotification: jest.fn(async () => undefined),
  },
  AndroidImportance: { HIGH: 4 },
}));

jest.mock('react-native-vision-camera', () => {
  const { View } = require('react-native');
  return {
    Camera: View,
    useCameraDevice: () => ({ id: 'back' }),
    useCameraPermission: () => ({ hasPermission: true, requestPermission: jest.fn(async () => true) }),
    useCodeScanner: () => ({}),
  };
});

jest.mock('react-native-worklets', () => ({
  createSerializable: (v: unknown) => v,
  runOnJS: (fn: unknown) => fn,
  runOnUI: (fn: unknown) => fn,
}));

jest.mock('react-native-reanimated', () => {
  const { View, Text, ScrollView, Pressable } = require('react-native');
  return {
    __esModule: true,
    default: {
      View,
      Text,
      ScrollView,
      createAnimatedComponent: (Comp: unknown) => Comp,
    },
    View,
    Text,
    ScrollView,
    Pressable,
    useSharedValue: (init: unknown) => ({ value: init }),
    useAnimatedStyle: (fn: () => unknown) => fn(),
    useReducedMotion: () => false,
    withTiming: (v: unknown) => v,
    withSpring: (v: unknown) => v,
    withSequence: (...vals: unknown[]) => vals[vals.length - 1],
    withRepeat: (v: unknown) => v,
    cancelAnimation: jest.fn(),
  };
});

jest.mock('react-native-gesture-handler', () => {
  const { View } = require('react-native');
  return {
    GestureHandlerRootView: View,
  };
});

jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native');
  return {
    SafeAreaProvider: ({ children }: { children: unknown }) => children,
    SafeAreaView: View,
    useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
  };
});
