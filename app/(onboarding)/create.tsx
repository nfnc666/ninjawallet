import React, { useCallback, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';

import { Button, Card, ScreenBackground, ScreenHeader } from '@/components';
import { generateMnemonic } from '@/wallet/mnemonic';
import { assertSecureRandomAvailable } from '@/wallet/polyfills';
import { setDraftPhrase } from '@/wallet/onboardingDraft';
import { colors, spacing, typography } from '@/theme';

const POINTS = [
  {
    icon: 'key-outline',
    title: 'Your phrase is your wallet',
    body: 'Twelve words that unlock everything. Whoever has them owns your funds.',
  },
  {
    icon: 'cloud-offline-outline',
    title: 'It never leaves this device',
    body: 'No account, no server. Nothing is uploaded.',
  },
  {
    icon: 'warning-outline',
    title: 'Nobody can reset it',
    body: 'Write your words down in order. If you lose this device, you’ll need them to restore your wallet.',
  },
] as const;

/** Generates the recovery phrase, after making the stakes explicit. */
export default function CreateWallet() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const generating = useRef(false);
  useFocusEffect(useCallback(() => {
    setBusy(false);
    return () => {
      generating.current = false;
    };
  }, []));

  const handleGenerate = async () => {
    if (generating.current) return;
    generating.current = true;
    setBusy(true);
    setError(null);
    try {
      // Refuse to continue if the runtime's RNG looks broken — a predictable
      // phrase is worse than no wallet.
      assertSecureRandomAvailable();
      const phrase = await generateMnemonic(12);
      if (!generating.current) return;
      setDraftPhrase(phrase, 'backup');
      router.replace('/(onboarding)/backup');
    } catch (caught) {
      generating.current = false;
      setError(caught instanceof Error ? caught.message : 'Could not create a wallet.');
      setBusy(false);
    }
  };

  return (
    <ScreenBackground glow>
      <ScreenHeader title="Create wallet" />

      <ScrollView contentContainerStyle={styles.body}>
        <Text style={styles.headline}>Before you start</Text>

        <View style={styles.points}>
          {POINTS.map((point) => (
            <Card key={point.title} style={styles.point}>
              <Ionicons name={point.icon} size={22} color={colors.gradient[1]} />
              <View style={styles.pointText}>
                <Text style={styles.pointTitle}>{point.title}</Text>
                <Text style={styles.pointBody}>{point.body}</Text>
              </View>
            </Card>
          ))}
        </View>
      </ScrollView>

      {error !== null ? <Text style={styles.error}>{error}</Text> : null}

      <View style={styles.actions}>
        <Button label="Generate recovery phrase" loading={busy} onPress={handleGenerate} />
      </View>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  body: {
    paddingBottom: spacing.lg,
    gap: spacing.xxl,
  },
  headline: {
    ...typography.headline,
    color: colors.text,
  },
  points: {
    gap: spacing.lg,
  },
  point: {
    flexDirection: 'row',
    gap: spacing.lg,
    padding: spacing.lg,
  },
  pointText: {
    flex: 1,
    gap: spacing.xs,
  },
  pointTitle: {
    ...typography.body,
    color: colors.text,
  },
  pointBody: {
    ...typography.bodySmall,
    color: colors.textMuted,
  },
  error: {
    ...typography.bodySmall,
    color: colors.negative,
    marginBottom: spacing.lg,
  },
  actions: {
    paddingBottom: spacing.xl,
  },
});
