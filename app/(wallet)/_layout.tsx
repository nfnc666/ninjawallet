import React from 'react';
import { Redirect, Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useWallet } from '@/wallet/WalletContext';
import { colors, typography } from '@/theme';
import { t } from '@/i18n';

/** Icon, label and breathing room, before the device's bottom inset. */
const TAB_BAR_HEIGHT = 64;

/** Tab shell for the unlocked wallet. Bounces to unlock if the session locks. */
export default function WalletLayout() {
  const { status } = useWallet();
  const insets = useSafeAreaInsets();

  if (status === 'locked') return <Redirect href="/(onboarding)/unlock" />;
  if (status === 'no-wallet') return <Redirect href="/(onboarding)/welcome" />;
  // 'loading' and 'error' belong to the entry gate, which owns that messaging.
  if (status !== 'unlocked') return <Redirect href="/" />;

  return (
    <Tabs
      // Settings is reached from the menu and the portfolio, not the bar, so
      // its back arrow has to return where it came from.
      backBehavior="history"
      screenOptions={{
        headerShown: false,
        // Tabs slide a little as they change, so a switch reads as moving
        // sideways between peers rather than as a cut.
        animation: 'shift',
        sceneStyle: { backgroundColor: colors.background },
        tabBarStyle: {
          backgroundColor: colors.backgroundElevated,
          borderTopColor: colors.border,
          // Sized for this app's 12pt label; the default bar is built for 10pt.
          height: TAB_BAR_HEIGHT + insets.bottom,
          paddingTop: 8,
          paddingBottom: insets.bottom + 8,
        },
        tabBarActiveTintColor: colors.text,
        tabBarInactiveTintColor: colors.textMuted,
        // The bar's column squeezes the label before the icon, and the label
        // hides its overflow, so a shrunk label is a clipped one: "Wallet"
        // rendered as the top half of its letters. It is not allowed to shrink.
        tabBarLabelStyle: { ...typography.caption, flexShrink: 0 },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t('Wallet'),
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="wallet-outline" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="swap"
        options={{
          title: t('Swap'),
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="swap-horizontal-outline" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="menu"
        options={{
          title: t('More'),
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="grid-outline" size={size} color={color} />
          ),
        }}
      />
      {/* figma 249:3595 has a back arrow: settings sits under the menu. */}
      <Tabs.Screen name="settings" options={{ title: t('Settings'), href: null }} />
    </Tabs>
  );
}
