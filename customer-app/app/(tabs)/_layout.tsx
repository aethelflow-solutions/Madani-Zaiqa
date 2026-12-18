import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import React from 'react';
import { Platform, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StickyMultiBrandCartBar } from '../../src/components/cart/StickyMultiBrandCartBar';
import { useTheme } from '../../src/theme/ThemeProvider';

export default function TabsLayout() {
  const { palette } = useTheme();
  const insets = useSafeAreaInsets();
  const tabBarHeight = 58 + Math.max(insets.bottom, Platform.OS === 'ios' ? 14 : 8);

  return (
    <View style={{ flex: 1, backgroundColor: palette.bg.canvas }}>
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: palette.brand.platformPrimary,
          tabBarInactiveTintColor: palette.text.tertiary,
          tabBarStyle: {
            backgroundColor: palette.bg.surfaceElevated,
            borderTopColor: palette.border.subtle,
            height: tabBarHeight,
            paddingTop: 6,
            paddingBottom: Math.max(insets.bottom, 8),
          },
          tabBarLabelStyle: {
            fontSize: 11,
            fontWeight: '600',
          },
        }}
      >
        <Tabs.Screen
          name="index"
          options={{
            title: 'Home',
            tabBarIcon: ({ color, size }) => (
              <Ionicons name="restaurant" size={size} color={typeof color === 'string' ? color : palette.text.tertiary} />
            ),
          }}
        />
        <Tabs.Screen
          name="search"
          options={{
            title: 'Search',
            tabBarIcon: ({ color, size }) => (
              <Ionicons name="search" size={size} color={typeof color === 'string' ? color : palette.text.tertiary} />
            ),
          }}
        />
        <Tabs.Screen
          name="orders"
          options={{
            title: 'Orders',
            tabBarIcon: ({ color, size }) => (
              <Ionicons name="receipt" size={size} color={typeof color === 'string' ? color : palette.text.tertiary} />
            ),
          }}
        />
        <Tabs.Screen
          name="wallet"
          options={{
            title: 'Wallet',
            tabBarIcon: ({ color, size }) => (
              <Ionicons name="wallet" size={size} color={typeof color === 'string' ? color : palette.text.tertiary} />
            ),
          }}
        />
      </Tabs>

      <StickyMultiBrandCartBar bottomOffset={tabBarHeight} />
    </View>
  );
}
