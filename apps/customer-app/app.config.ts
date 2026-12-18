import type { ConfigContext, ExpoConfig } from 'expo/config';
import { AndroidConfig, withAndroidManifest } from 'expo/config-plugins';

export default ({ config }: ConfigContext): ExpoConfig => {
  const baseConfig: ExpoConfig = {
    ...config,
    name: 'KitchenRoof',
    slug: 'kitchenroof-customer',
    version: '1.0.0',
    orientation: 'portrait',
    scheme: 'kitchenroof',
    userInterfaceStyle: 'automatic',
    // Note: New Architecture (Fabric/TurboModules) is enabled by default in Expo SDK 58.
    ios: {
      supportsTablet: true,
      bundleIdentifier: 'in.kitchenroof.customer',
      associatedDomains: ['applinks:kitchenroof.in'],
      infoPlist: {
        NSLocationWhenInUseUsageDescription:
          'KitchenRoof uses your location to pin your delivery address and check 7 km kitchen serviceability.',
      },
    },
    android: {
      package: 'in.kitchenroof.customer',
      adaptiveIcon: {
        backgroundColor: '#C2410C',
      },
    permissions: [
      'ACCESS_COARSE_LOCATION',
      'ACCESS_FINE_LOCATION',
      'POST_NOTIFICATIONS',
    ],
    intentFilters: [
      {
        action: 'VIEW',
        autoVerify: true,
        data: [
          {
            scheme: 'https',
            host: 'kitchenroof.in',
            pathPrefix: '/brand',
          },
          {
            scheme: 'https',
            host: 'kitchenroof.in',
            pathPrefix: '/order',
          },
          {
            scheme: 'https',
            host: 'kitchenroof.in',
            pathPrefix: '/cart',
          },
        ],
        category: ['BROWSABLE', 'DEFAULT'],
      },
    ],
  },
  plugins: [
    'expo-router',
    'expo-secure-store',
    'expo-image',
    [
      'expo-location',
      {
        locationWhenInUsePermission:
          'Allow KitchenRoof to detect your delivery location for accurate ETAs.',
      },
    ],
    [
      'expo-notifications',
      {
        color: '#C2410C',
      },
    ],
  ],
  experiments: {
    typedRoutes: true,
  },
    extra: {
      kitchenId: process.env.EXPO_PUBLIC_KITCHEN_ID ?? 'kitchen_blr_01',
      apiBaseUrl: process.env.EXPO_PUBLIC_API_BASE_URL ?? 'http://localhost:4000',
      wsBaseUrl: process.env.EXPO_PUBLIC_WS_BASE_URL ?? 'ws://localhost:4000',
    },
  };

  return withAndroidManifest(baseConfig, (cfg) => {
    const mainApp = AndroidConfig.Manifest.getMainApplicationOrThrow(cfg.modResults);
    mainApp.$['android:usesCleartextTraffic'] = 'false';
    return cfg;
  });
};
