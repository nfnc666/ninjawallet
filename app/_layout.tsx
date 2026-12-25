// Must come first: ethers reaches for crypto.getRandomValues at import time.
import '@/wallet/polyfills';

import React, { useEffect } from 'react';
import { Stack, router, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { PrivacyShield } from '@/components';
import { guardTarget } from '@/wallet/lockGuard';
import { useWallet, WalletProvider } from '@/wallet/WalletContext';
import { colors } from '@/theme';

/**
 * Moves the app to where the wallet's state says it has to be.
 *
 * The tab shell guards itself, but only while it is the focused route; a
 * screen pushed above it would otherwise survive an auto-lock with everything
 * it was showing. Everything above the gate is dismissed first, so nothing
 * that was open is left underneath the unlock screen to swipe back to.
 */
function LockGuard() {
  const { status } = useWallet();
  const segments = useSegments();
  const target = guardTarget(status, segments);

  useEffect(() => {
    if (target === null) return;
    if (router.canDismiss()) router.dismissAll();
    router.replace(target);
  }, [target]);

  return null;
}

/**
 * The screens, rebuilt whenever the language changes: text is looked up while
 * a screen renders, so a fresh render is what makes every screen follow.
 */
function Screens() {
  const { language } = useWallet();
  return (
    <Stack
      key={language}
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.background },
        animation: 'slide_from_right',
      }}
    >
      {/* The gate and the two shells cross-fade: moving between "locked"
          and "unlocked" is a change of state, not a step deeper in. */}
      <Stack.Screen name="index" options={{ animation: 'fade' }} />
      <Stack.Screen name="(onboarding)/intro" options={{ animation: 'fade' }} />
      <Stack.Screen name="(onboarding)/welcome" options={{ animation: 'fade' }} />
      <Stack.Screen name="(onboarding)/unlock" options={{ animation: 'fade' }} />
      <Stack.Screen name="(wallet)" options={{ animation: 'fade' }} />
      <Stack.Screen name="send/[symbol]" options={{ presentation: 'modal' }} />
      <Stack.Screen name="receive/[symbol]" options={{ presentation: 'modal' }} />
      <Stack.Screen name="buy" options={{ presentation: 'modal' }} />
      <Stack.Screen name="scan" options={{ presentation: 'modal' }} />
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <WalletProvider>
        <StatusBar style="light" />
        <Screens />
        <LockGuard />
        <PrivacyShield />
      </WalletProvider>
    </SafeAreaProvider>
  );
}
