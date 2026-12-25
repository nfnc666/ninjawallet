import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';

import { ScreenBackground, ScreenHeader } from '@/components';
import { shortenAddress } from '@/wallet/chain';
import { findCurrency } from '@/wallet/currency';
import { EraseWalletButton } from '@/security/EraseWalletButton';
import { useWallet } from '@/wallet/WalletContext';
import { colors, radius, spacing, typography } from '@/theme';

/** figma 249:3595 ("setting") — grouped rows on the dark surface. */
export default function Settings() {
  const { network, addresses, currency, lock } = useWallet();

  return (
    <ScreenBackground>
      <ScreenHeader title="Settings" />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.body}>
        <Section title="Display">
          <Pressable
            style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
            onPress={() => router.push('/currency')}
            accessibilityRole="button"
          >
            <View style={styles.rowText}>
              <Text style={styles.rowTitle}>Currency</Text>
              <Text style={styles.rowSubtitle}>
                {findCurrency(currency)?.name ?? currency.toUpperCase()}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
          </Pressable>

          <Pressable
            style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
            onPress={() => router.push('/market')}
            accessibilityRole="button"
          >
            <View style={styles.rowText}>
              <Text style={styles.rowTitle}>Markets</Text>
              <Text style={styles.rowSubtitle}>Prices and 24-hour movers</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
          </Pressable>
        </Section>

        <Section title="Addresses">
          <AddressRow label={network.name} value={addresses?.evm ?? null} />
          <AddressRow label="Bitcoin mainnet" value={addresses?.bitcoin ?? null} />
        </Section>

        <Section title="Security">
          <Pressable
            style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
            onPress={() => router.push('/security')}
            accessibilityRole="button"
          >
            <View style={styles.rowText}>
              <Text style={styles.rowTitle}>Security</Text>
              <Text style={styles.rowSubtitle}>Recovery phrase, biometrics and auto-erase</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
          </Pressable>

          <Pressable
            style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
            onPress={lock}
            accessibilityRole="button"
          >
            <View style={styles.rowText}>
              <Text style={styles.rowTitle}>Lock now</Text>
              <Text style={styles.rowSubtitle}>Clears the key from memory</Text>
            </View>
            <Ionicons name="lock-closed-outline" size={20} color={colors.textMuted} />
          </Pressable>
        </Section>

        <Section title="Support">
          <Pressable
            style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
            onPress={() => router.push('/support')}
            accessibilityRole="button"
          >
            <View style={styles.rowText}>
              <Text style={styles.rowTitle}>Help</Text>
              <Text style={styles.rowSubtitle}>What can and cannot be recovered</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
          </Pressable>

          <Pressable
            style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
            onPress={() => router.push('/terms')}
            accessibilityRole="button"
          >
            <View style={styles.rowText}>
              <Text style={styles.rowTitle}>Terms</Text>
              <Text style={styles.rowSubtitle}>What this software does and does not do</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
          </Pressable>

          <Pressable
            style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
            onPress={() => router.push('/privacy')}
            accessibilityRole="button"
          >
            <View style={styles.rowText}>
              <Text style={styles.rowTitle}>Privacy</Text>
              <Text style={styles.rowSubtitle}>How Ninja Wallet uses your data</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
          </Pressable>
        </Section>

        <Section title="Network">
          <Pressable
            style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
            onPress={() => router.push('/network')}
            accessibilityRole="button"
          >
            <View style={styles.rowText}>
              <Text style={styles.rowTitle}>{network.name}</Text>
              <Text style={styles.rowSubtitle}>
                {network.isMainnet ? 'Tap to change network' : 'Test funds, no value'}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
          </Pressable>
        </Section>

        <EraseWalletButton />

        <Text style={styles.disclaimer}>
          Ninja Wallet is unaudited software. Keys are generated and stored only on this device;
          there is no backup service and no way to recover a lost recovery phrase.
        </Text>
      </ScrollView>
    </ScreenBackground>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <View style={styles.sectionBody}>{children}</View>
    </View>
  );
}

function AddressRow({ label, value }: { label: string; value: string | null }) {
  return (
    <View style={styles.row}>
      <View style={styles.rowText}>
        <Text style={styles.rowTitle}>{label}</Text>
        <Text style={styles.rowSubtitle}>{value === null ? 'Locked' : shortenAddress(value, 10, 8)}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  body: {
    gap: spacing.xxl,
    paddingBottom: spacing.xxxl,
  },
  section: {
    gap: spacing.md,
  },
  sectionTitle: {
    ...typography.bodySmall,
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 1,
  },
  sectionBody: {
    gap: spacing.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
  },
  rowPressed: {
    backgroundColor: colors.surfacePressed,
  },
  rowText: {
    flex: 1,
    gap: spacing.xs,
  },
  rowTitle: {
    ...typography.body,
    color: colors.text,
  },
  rowSubtitle: {
    ...typography.caption,
    color: colors.textMuted,
  },
  disclaimer: {
    ...typography.caption,
    color: colors.textMuted,
  },
});
