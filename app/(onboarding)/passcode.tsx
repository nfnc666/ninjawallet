import React, { useEffect, useRef, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import { router } from 'expo-router';

import { Button, Card, ScreenBackground, ScreenHeader, TextField } from '@/components';
import { MIN_PASSCODE_LENGTH } from '@/wallet/keystore';
import { clearDraftPhrase, getReadyDraft } from '@/wallet/onboardingDraft';
import { useWallet } from '@/wallet/WalletContext';
import { colors, spacing, typography } from '@/theme';

/** Sets the passcode that encrypts the phrase, then writes the keystore. */
export default function SetPasscode() {
  const { createWallet } = useWallet();
  // Read once, when the screen opens. The draft is cleared the moment the
  // wallet is saved, while this screen can still be mounted under the next
  // one; reading it on every render sent a freshly created wallet back to
  // the welcome screen.
  const [draft] = useState(getReadyDraft);
  const saving = useRef(false);

  const [passcode, setPasscode] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [useBiometrics, setUseBiometrics] = useState(false);
  const [biometricsAvailable, setBiometricsAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (draft === null) router.replace('/(onboarding)/welcome');
  }, [draft]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
    ]).then(([hasHardware, isEnrolled]) => {
      if (cancelled || saving.current) return;
      setBiometricsAvailable(hasHardware && isEnrolled);
      setUseBiometrics(hasHardware && isEnrolled);
    }).catch(() => {
      // Device authentication is optional. Passcode-only setup still works.
    });
    return () => { cancelled = true; };
  }, []);

  if (draft === null) return null;

  const tooShort = passcode.length > 0 && passcode.length < MIN_PASSCODE_LENGTH;
  const mismatch = confirmation.length > 0 && confirmation !== passcode;
  const canSubmit =
    passcode.length >= MIN_PASSCODE_LENGTH && confirmation === passcode && !busy;

  const handleSubmit = async () => {
    if (!canSubmit || saving.current) return;
    if (draft !== getReadyDraft()) {
      router.replace('/(onboarding)/welcome');
      return;
    }
    saving.current = true;
    setBusy(true);
    setError(null);
    try {
      const saved = await createWallet(draft.phrase, passcode, {
        requireAuthentication: useBiometrics,
      });
      clearDraftPhrase();

      if (useBiometrics && !saved.biometricGate) {
        // Say so now. A wallet that silently lacks the gate its owner switched
        // on is worse than one that never offered it.
        Alert.alert(
          'Face ID / fingerprint is not active',
          'This device or app build would not set up biometric unlock, so the ' +
            'wallet is protected by your passcode only. The Security screen shows the same.',
          [{ text: 'OK', onPress: () => router.replace('/(wallet)') }],
          { cancelable: false },
        );
        return;
      }
      router.replace('/(wallet)');
    } catch (caught) {
      saving.current = false;
      setError(caught instanceof Error ? caught.message : 'Could not save the wallet.');
      setBusy(false);
    }
  };

  return (
    <ScreenBackground>
      <ScreenHeader title="Set a passcode" showBack={!busy} />

      <ScrollView
        contentContainerStyle={styles.body}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.headline}>Lock this wallet</Text>
        <Text style={styles.subhead}>
          The passcode encrypts your recovery phrase on this device. A long passphrase protects you
          far better than six digits.
        </Text>

        <TextField
          label="Passcode"
          icon="lock-closed-outline"
          value={passcode}
          editable={!busy}
          onChangeText={setPasscode}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          textContentType="newPassword"
          placeholder={`At least ${MIN_PASSCODE_LENGTH} characters`}
          error={tooShort ? `Use at least ${MIN_PASSCODE_LENGTH} characters.` : undefined}
        />

        <TextField
          label="Confirm passcode"
          icon="lock-closed-outline"
          value={confirmation}
          editable={!busy}
          onChangeText={setConfirmation}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="Type it again"
          error={mismatch ? 'The two entries do not match.' : undefined}
        />

        {biometricsAvailable ? (
          <Card style={styles.biometrics}>
            <View style={styles.biometricsText}>
              <Text style={styles.biometricsTitle}>Unlock with Face ID / fingerprint</Text>
              <Text style={styles.biometricsBody}>
                Unlock without typing your passcode. The passcode always works too.
              </Text>
            </View>
            <Switch
              accessibilityLabel="Unlock with Face ID or fingerprint"
              disabled={busy}
              value={useBiometrics}
              onValueChange={setUseBiometrics}
              trackColor={{ true: colors.gradient[0], false: colors.border }}
              thumbColor={colors.text}
            />
          </Card>
        ) : null}

        {error !== null ? <Text style={styles.error}>{error}</Text> : null}
        <View style={styles.actions}>
          <Button
            label={draft.stage === 'restore' ? 'Restore wallet' : 'Create wallet'}
            loading={busy}
            disabled={!canSubmit}
            onPress={handleSubmit}
          />
        </View>
      </ScrollView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  body: {
    flexGrow: 1,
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
    marginTop: 'auto',
    paddingBottom: spacing.xl,
  },
});
