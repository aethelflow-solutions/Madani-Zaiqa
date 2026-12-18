import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as Notifications from 'expo-notifications';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { registerPushToken } from '../src/api/endpoints';
import { RealtimeProvider } from '../src/realtime/RealtimeProvider';
import { useAuthStore } from '../src/state/authStore';
import { ThemeProvider, useTheme } from '../src/theme/ThemeProvider';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnReconnect: true,
    },
  },
});

function PushTokenRegistrar() {
  const user = useAuthStore((s) => s.user);
  const accessToken = useAuthStore((s) => s.accessToken);
  const registeredForUserRef = useRef<string | null>(null);

  useEffect(() => {
    if (!user || !accessToken || !user.pushOptIn) {
      return;
    }
    if (registeredForUserRef.current === user.id) {
      return;
    }

    let cancelled = false;
    const syncPushToken = async () => {
      try {
        const perm = await Notifications.getPermissionsAsync();
        let finalStatus = perm.status;
        if (finalStatus !== 'granted') {
          const req = await Notifications.requestPermissionsAsync();
          finalStatus = req.status;
        }
        if (finalStatus !== 'granted' || cancelled) {
          return;
        }
        const tokenData = await Notifications.getExpoPushTokenAsync();
        if (!tokenData?.data || cancelled) {
          return;
        }
        const platform =
          Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web';
        await registerPushToken({
          expoPushToken: tokenData.data,
          platform,
        });
        registeredForUserRef.current = user.id;
      } catch {
        // Ignore push registration errors on unsupported simulators
      }
    };

    void syncPushToken();
    return () => {
      cancelled = true;
    };
  }, [accessToken, user]);

  return null;
}

function RootNavigator() {
  const { mode, palette } = useTheme();

  useEffect(() => {
    void useAuthStore.getState().hydrate();
  }, []);

  return (
    <>
      <StatusBar style={mode === 'dark' ? 'light' : 'dark'} />
      <PushTokenRegistrar />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: palette.bg.canvas },
          animation: 'slide_from_right',
        }}
      >
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="brand/[slug]" />
        <Stack.Screen name="cart" />
        <Stack.Screen name="checkout" />
        <Stack.Screen name="tracking/[orderId]" />
        <Stack.Screen name="addresses" options={{ presentation: 'modal' }} />
        <Stack.Screen name="auth/otp" options={{ presentation: 'modal' }} />
        <Stack.Screen name="support/[orderId]" />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <ThemeProvider>
            <RealtimeProvider>
              <RootNavigator />
            </RealtimeProvider>
          </ThemeProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
