import React, { useEffect, useState } from 'react';
import { Alert, StyleSheet, Switch, Text, View } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import { router } from 'expo-router';

import { Button, Card, ScreenBackground, ScreenHeader, TextField } from '@/components';
import { MIN_PASSCODE_LENGTH } from '@/wallet/keystore';
import { clearDraftPhrase, getDraftPhrase } from '@/wallet/onboardingDraft';
import { useWallet } from '@/wallet/WalletContext';
import { colors, spacing, typography } from '@/theme';
import { t } from '@/i18n';

/** Sets the passcode that encrypts the phrase, then writes the keystore. */
export default function SetPasscode() {
  const { createWallet } = useWallet();
  // Read once, when the screen opens. The draft is cleared the moment the
  // wallet is saved, while this screen can still be mounted under the next
  // one; reading it on every render sent a freshly created wallet back to
  // the welcome screen.
  const [phrase] = useState(getDraftPhrase);

  const [passcode, setPasscode] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [useBiometrics, setUseBiometrics] = useState(false);
  const [biometricsAvailable, setBiometricsAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (phrase === null) router.replace('/(onboarding)/welcome');
  }, [phrase]);

  useEffect(() => {
    (async () => {
      const [hasHardware, isEnrolled] = await Promise.all([
        LocalAuthentication.hasHardwareAsync(),
        LocalAuthentication.isEnrolledAsync(),
      ]);
      const available = hasHardware && isEnrolled;
      setBiometricsAvailable(available);
      setUseBiometrics(available);
    })();
  }, []);

  if (phrase === null) return null;

  const tooShort = passcode.length > 0 && passcode.length < MIN_PASSCODE_LENGTH;
  const mismatch = confirmation.length > 0 && confirmation !== passcode;
  const canSubmit =
    passcode.length >= MIN_PASSCODE_LENGTH && confirmation === passcode && !busy;

  const handleSubmit = async () => {
    setBusy(true);
    setError(null);
    try {
      const saved = await createWallet(phrase, passcode, {
        requireAuthentication: useBiometrics,
      });
      clearDraftPhrase();

      if (useBiometrics && !saved.biometricGate) {
        // Say so now. A wallet that silently lacks the gate its owner switched
        // on is worse than one that never offered it.
        Alert.alert(
          t('Face ID / fingerprint is not active'),
          t('This device or app build would not set up biometric unlock, so the wallet is protected by your passcode only. The Security screen shows the same.'),
          [{ text: t('OK'), onPress: () => router.replace('/(wallet)') }],
          { cancelable: false },
        );
        return;
      }
      router.replace('/(wallet)');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('Could not save the wallet.'));
      setBusy(false);
    }
  };

  return (
    <ScreenBackground>
      <ScreenHeader title={t('Set a passcode')} />

      <View style={styles.body}>
        <Text style={styles.headline}>{t('Lock this wallet')}</Text>
        <Text style={styles.subhead}>{t('The passcode encrypts your recovery phrase on this device. A long passphrase protects you far better than six digits.')}</Text>

        <TextField
          label={t('Passcode')}
          icon="lock-closed-outline"
          value={passcode}
          onChangeText={setPasscode}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          textContentType="newPassword"
          placeholder={t('At least {MIN_PASSCODE_LENGTH} characters', { MIN_PASSCODE_LENGTH })}
          error={tooShort ? t('Use at least {MIN_PASSCODE_LENGTH} characters.', { MIN_PASSCODE_LENGTH }) : undefined}
        />

        <TextField
          label={t('Confirm passcode')}
          icon="lock-closed-outline"
          value={confirmation}
          onChangeText={setConfirmation}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          placeholder={t('Type it again')}
          error={mismatch ? t('The two entries do not match.') : undefined}
        />

        {biometricsAvailable ? (
          <Card style={styles.biometrics}>
            <View style={styles.biometricsText}>
              <Text style={styles.biometricsTitle}>{t('Unlock with Face ID / fingerprint')}</Text>
              <Text style={styles.biometricsBody}>{t('Unlock without typing your passcode. The passcode always works too.')}</Text>
            </View>
            <Switch
              value={useBiometrics}
              onValueChange={setUseBiometrics}
              trackColor={{ true: colors.gradient[0], false: colors.border }}
              thumbColor={colors.text}
            />
          </Card>
        ) : null}

        {error !== null ? <Text style={styles.error}>{error}</Text> : null}
      </View>

      <View style={styles.actions}>
        <Button
          label={t('Create wallet')}
          loading={busy}
          disabled={!canSubmit}
          onPress={handleSubmit}
        />
      </View>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  body: {
    flex: 1,
    gap: spacing.xl,
  },
  headline: {
    ...typography.headline,
    color: colors.text,
  },
  subhead: {
    ...typography.bodySmall,
    color: colors.textMuted,
  },
  biometrics: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
    padding: spacing.lg,
  },
  biometricsText: {
    flex: 1,
    gap: spacing.xs,
  },
  biometricsTitle: {
    ...typography.body,
    color: colors.text,
  },
  biometricsBody: {
    ...typography.caption,
    color: colors.textMuted,
  },
  error: {
    ...typography.bodySmall,
    color: colors.negative,
  },
  actions: {
    paddingBottom: spacing.xl,
  },
});
