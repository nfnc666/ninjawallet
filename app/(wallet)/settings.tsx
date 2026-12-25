import React, { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';

import { Button, Card, ScreenBackground, ScreenHeader, TextField } from '@/components';
import { shortenAddress } from '@/wallet/chain';
import { findCurrency } from '@/wallet/currency';
import {
  LockedOutError,
  unlockWallet,
  WalletWipedError,
  WrongPasscodeError,
} from '@/wallet/keystore';
import { useWallet } from '@/wallet/WalletContext';
import { colors, radius, spacing, typography } from '@/theme';
import { useSecretOnScreen } from '@/security/useSecretOnScreen';
import { LANGUAGES, t } from '@/i18n';

/** figma 249:3595 ("setting") — grouped rows on the dark surface. */
export default function Settings() {
  const { network, addresses, currency, languageChoice, lock, forgetWallet, walletWiped } =
    useWallet();
  const [revealPasscode, setRevealPasscode] = useState('');
  const [revealedPhrase, setRevealedPhrase] = useState<string | null>(null);
  useSecretOnScreen(revealedPhrase !== null);
  const [revealError, setRevealError] = useState<string | null>(null);
  const [revealOpen, setRevealOpen] = useState(false);

  const handleReveal = async () => {
    setRevealError(null);
    try {
      const { phrase } = await unlockWallet(revealPasscode);
      setRevealedPhrase(phrase);
      setRevealPasscode('');
    } catch (caught) {
      if (caught instanceof WalletWipedError) {
        // The tenth wrong passcode, with auto-erase on: the wallet is gone.
        walletWiped();
        router.replace('/(onboarding)/welcome');
        return;
      }
      setRevealError(
        caught instanceof WrongPasscodeError
          ? t('Wrong passcode.')
          : caught instanceof LockedOutError
            ? t('Too many wrong passcodes. Try again later.')
            : t('Could not read the wallet.'),
      );
    }
  };

  const handleErase = () => {
    Alert.alert(
      t('Erase this wallet?'),
      t('The encrypted key is deleted from this device. Without your recovery phrase the funds are gone for good.'),
      [
        { text: t('Cancel'), style: 'cancel' },
        {
          text: t('Erase'),
          style: 'destructive',
          onPress: async () => {
            await forgetWallet();
            router.replace('/(onboarding)/welcome');
          },
        },
      ],
    );
  };

  return (
    <ScreenBackground>
      <ScreenHeader title={t('Settings')} />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.body}>
        <Section title={t('Display')}>
          <Pressable
            style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
            onPress={() => router.push('/language')}
            accessibilityRole="button"
          >
            <View style={styles.rowText}>
              <Text style={styles.rowTitle}>{t('Language')}</Text>
              <Text style={styles.rowSubtitle}>
                {languageChoice === 'system'
                  ? t('Device language')
                  : (LANGUAGES.find((entry) => entry.code === languageChoice)?.name ?? '')}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
          </Pressable>

          <Pressable
            style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
            onPress={() => router.push('/currency')}
            accessibilityRole="button"
          >
            <View style={styles.rowText}>
              <Text style={styles.rowTitle}>{t('Currency')}</Text>
              <Text style={styles.rowSubtitle}>
                {t(findCurrency(currency)?.name ?? currency.toUpperCase())}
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
              <Text style={styles.rowTitle}>{t('Markets')}</Text>
              <Text style={styles.rowSubtitle}>{t('Prices and 24-hour movers')}</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
          </Pressable>
        </Section>

        <Section title={t('Addresses')}>
          <AddressRow label={t('Ethereum')} value={addresses?.evm ?? null} />
          <AddressRow label={t('Bitcoin')} value={addresses?.bitcoin ?? null} />
        </Section>

        <Section title={t('Security')}>
          <Pressable
            style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
            onPress={() => router.push('/security')}
            accessibilityRole="button"
          >
            <View style={styles.rowText}>
              <Text style={styles.rowTitle}>{t('Security')}</Text>
              <Text style={styles.rowSubtitle}>{t('Backup, passcode and lock')}</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
          </Pressable>

          <Pressable
            style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
            onPress={() => {
              setRevealOpen((open) => !open);
              setRevealedPhrase(null);
              setRevealError(null);
            }}
            accessibilityRole="button"
          >
            <View style={styles.rowText}>
              <Text style={styles.rowTitle}>{t('Show recovery phrase')}</Text>
              <Text style={styles.rowSubtitle}>{t('Requires your passcode')}</Text>
            </View>
            <Ionicons
              name={revealOpen ? 'chevron-up' : 'chevron-down'}
              size={20}
              color={colors.textMuted}
            />
          </Pressable>

          {revealOpen ? (
            <Card style={styles.reveal}>
              {revealedPhrase === null ? (
                <>
                  <TextField
                    value={revealPasscode}
                    onChangeText={setRevealPasscode}
                    secureTextEntry
                    autoCapitalize="none"
                    placeholder={t('Passcode')}
                    icon="lock-closed-outline"
                    error={revealError ?? undefined}
                  />
                  <Button
                    label={t('Reveal')}
                    variant="ghost"
                    disabled={revealPasscode.length === 0}
                    onPress={handleReveal}
                  />
                </>
              ) : (
                <>
                  <Text style={styles.phrase} selectable>
                    {revealedPhrase}
                  </Text>
                  <Text style={styles.phraseWarning}>{t('Anyone who sees this owns your funds. Close this screen when you are done.')}</Text>
                  <Button label={t('Hide')} variant="ghost" onPress={() => setRevealedPhrase(null)} />
                </>
              )}
            </Card>
          ) : null}

          <Pressable
            style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
            onPress={() => {
              lock();
              router.replace('/(onboarding)/unlock');
            }}
            accessibilityRole="button"
          >
            <View style={styles.rowText}>
              <Text style={styles.rowTitle}>{t('Lock now')}</Text>
              <Text style={styles.rowSubtitle}>{t('Clears the key from memory')}</Text>
            </View>
            <Ionicons name="lock-closed-outline" size={20} color={colors.textMuted} />
          </Pressable>
        </Section>

        <Section title={t('Support')}>
          <Pressable
            style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
            onPress={() => router.push('/support')}
            accessibilityRole="button"
          >
            <View style={styles.rowText}>
              <Text style={styles.rowTitle}>{t('Help')}</Text>
              <Text style={styles.rowSubtitle}>{t('What can and cannot be recovered')}</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
          </Pressable>

          <Pressable
            style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
            onPress={() => router.push('/terms')}
            accessibilityRole="button"
          >
            <View style={styles.rowText}>
              <Text style={styles.rowTitle}>{t('Terms')}</Text>
              <Text style={styles.rowSubtitle}>{t('What this software does and does not do')}</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
          </Pressable>

          <Pressable
            style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
            onPress={() => router.push('/privacy')}
            accessibilityRole="button"
          >
            <View style={styles.rowText}>
              <Text style={styles.rowTitle}>{t('Privacy')}</Text>
              <Text style={styles.rowSubtitle}>{t('Nothing is collected about you')}</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
          </Pressable>
        </Section>

        <Section title={t('Network')}>
          <Pressable
            style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
            onPress={() => router.push('/network')}
            accessibilityRole="button"
          >
            <View style={styles.rowText}>
              <Text style={styles.rowTitle}>{network.name}</Text>
              <Text style={styles.rowSubtitle}>
                {network.isMainnet ? t('Tap to change network') : t('Test funds, no value')}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
          </Pressable>
        </Section>

        <Button label={t('Erase wallet from this device')} variant="danger" onPress={handleErase} />

        <Text style={styles.disclaimer}>{t('Ninja Wallet is unaudited software. Keys are generated and stored only on this device; there is no backup service and no way to recover a lost recovery phrase.')}</Text>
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
        <Text style={styles.rowSubtitle}>{value === null ? t('Locked') : shortenAddress(value, 10, 8)}</Text>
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
  reveal: {
    gap: spacing.lg,
    padding: spacing.lg,
  },
  phrase: {
    ...typography.body,
    color: colors.text,
    lineHeight: 26,
  },
  phraseWarning: {
    ...typography.caption,
    color: colors.warning,
  },
  disclaimer: {
    ...typography.caption,
    color: colors.textMuted,
  },
});
