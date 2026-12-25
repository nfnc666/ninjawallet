import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as LocalAuthentication from 'expo-local-authentication';
import { router, useFocusEffect } from 'expo-router';

import { Button, Card, ScreenBackground, ScreenHeader, TextField } from '@/components';
import {
  unlockWallet,
  LockedOutError,
  WalletWipedError,
  WrongPasscodeError,
} from '@/wallet/keystore';
import { useWallet } from '@/wallet/WalletContext';
import { colors, radius, spacing, typography } from '@/theme';
import { useSecretOnScreen } from '@/security/useSecretOnScreen';

/**
 * figma 249:3169 ("security") — the gradient backup card over toggle rows.
 *
 * Two of the design's toggles do not survive contact with this build, and
 * pretending otherwise would be worse than changing them:
 *
 * - "Secure with Passcode" is a switch in the design. Here a passcode is not
 *   optional: it is the key that encrypts the phrase, so there is nothing to
 *   turn off. It is shown as a fact, not a control.
 * - "Legacy Address" toggles a Bitcoin address format this build does not
 *   derive. Rather than a dead switch, the row says what it would do.
 *
 * The biometric row reports what was actually stored, not what the device could
 * do: a switch showing "on" because Face ID is enrolled, when the key was saved
 * without it, would be a false statement about the wallet's protection.
 */
export default function Security() {
  const { biometricGate, lock, setFaceUnlock, autoWipe, setAutoWipe, walletWiped } = useWallet();
  const [faceAsking, setFaceAsking] = useState(false);
  const [facePasscode, setFacePasscode] = useState('');
  const [faceError, setFaceError] = useState<string | null>(null);
  const [faceBusy, setFaceBusy] = useState(false);
  const [wipeBusy, setWipeBusy] = useState(false);
  const [revealBusy, setRevealBusy] = useState(false);
  const revealing = useRef(false);
  const revealVersion = useRef(0);
  const busy = faceBusy || wipeBusy || revealBusy;
  const [biometricsAvailable, setBiometricsAvailable] = useState(false);
  const [biometricsEnrolled, setBiometricsEnrolled] = useState(false);
  const [revealOpen, setRevealOpen] = useState(false);
  const [passcode, setPasscode] = useState('');
  const [phrase, setPhrase] = useState<string | null>(null);
  useSecretOnScreen(phrase !== null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [hardware, enrolled] = await Promise.all([
        LocalAuthentication.hasHardwareAsync(),
        LocalAuthentication.isEnrolledAsync(),
      ]);
      if (cancelled) return;
      setBiometricsAvailable(hardware);
      setBiometricsEnrolled(enrolled);
    })().catch(() => {
      if (!cancelled) setBiometricsAvailable(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // A pending passcode check can outlive the card or the screen. Dropping
  // late results keeps the words hidden until the owner asks again.
  const clearBackup = useCallback(() => {
    revealVersion.current++;
    setPasscode('');
    setPhrase(null);
    setError(null);
  }, []);

  useFocusEffect(useCallback(() => {
    const reset = () => {
      clearBackup();
      setRevealOpen(false);
      setFacePasscode('');
      setFaceAsking(false);
      setFaceError(null);
    };
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') reset();
    });
    return () => {
      subscription.remove();
      reset();
    };
  }, [clearBackup]));

  /** A tenth wrong passcode on this screen erases the wallet like anywhere else. */
  const wiped = (caught: unknown): boolean => {
    if (!(caught instanceof WalletWipedError)) return false;
    walletWiped();
    Alert.alert(
      'Wallet erased',
      'Too many wrong passcodes. This device no longer holds the wallet; it can be restored ' +
        'with its recovery phrase.',
    );
    router.replace('/(onboarding)/welcome');
    return true;
  };

  const saveWipe = async (enabled: boolean) => {
    setWipeBusy(true);
    try {
      await setAutoWipe(enabled);
    } catch {
      Alert.alert('Could not change auto-erase', 'Check your settings and try again.');
    } finally {
      setWipeBusy(false);
    }
  };

  const toggleAutoWipe = (next: boolean) => {
    if (!next) {
      void saveWipe(false);
      return;
    }
    Alert.alert(
      'Erase after 10 wrong passcodes?',
      'After ten wrong passcodes in a row, the wallet is erased from this device. Your funds ' +
        'stay on the blockchain, but without your recovery phrase nobody can get back ' +
        'to them. Only turn this on if the phrase is written down and safe.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Turn on',
          style: 'destructive',
          onPress: () => { void saveWipe(true); },
        },
      ],
    );
  };

  const faceOn = biometricGate === true;
  const canUseFace = biometricsAvailable && biometricsEnrolled;

  const toggleFace = async (next: boolean) => {
    setFaceError(null);
    if (next) {
      // Turning it on stores the passcode behind the biometric check, so the
      // passcode has to be proven first.
      setFaceAsking(true);
      return;
    }
    setFaceAsking(false);
    setFacePasscode('');
    if (!faceOn) return;
    setFaceBusy(true);
    try {
      await setFaceUnlock(false);
    } catch {
      Alert.alert('Could not turn off biometric unlock', 'Check your settings and try again.');
    } finally {
      setFaceBusy(false);
    }
  };

  const confirmFace = async () => {
    if (busy || !facePasscode) return;
    setFaceBusy(true);
    setFaceError(null);
    try {
      const on = await setFaceUnlock(true, facePasscode);
      if (on) {
        setFaceAsking(false);
        setFacePasscode('');
      } else {
        setFaceError('This device could not enable biometric unlock. It stays off.');
      }
    } catch (caught) {
      if (wiped(caught)) return;
      setFaceError(
        caught instanceof WrongPasscodeError
          ? caught.message
          : caught instanceof LockedOutError
            ? 'Too many wrong passcodes. Try again later.'
            : 'Could not turn it on.',
      );
    } finally {
      setFaceBusy(false);
    }
  };

  const reveal = async () => {
    if (busy || revealing.current || !passcode) return;
    revealing.current = true;
    const version = revealVersion.current;
    setRevealBusy(true);
    setError(null);
    setPasscode('');
    try {
      const { phrase: recovered } = await unlockWallet(passcode);
      if (version === revealVersion.current) setPhrase(recovered);
    } catch (caught) {
      if (wiped(caught) || version !== revealVersion.current) return;
      setError(
        caught instanceof WrongPasscodeError
          ? caught.message
          : caught instanceof LockedOutError
            ? 'Too many wrong passcodes. Try again later.'
            : 'Could not read the wallet.',
      );
    } finally {
      revealing.current = false;
      setRevealBusy(false);
    }
  };

  return (
    <ScreenBackground>
      <ScreenHeader title="Security" />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.body}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Recovery phrase"
          accessibilityState={{ expanded: revealOpen }}
          onPress={() => {
            setRevealOpen((value) => !value);
            clearBackup();
          }}
        >
          <LinearGradient
            colors={colors.gradientHero}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.backupCard}
          >
            <View style={styles.backupHead}>
              <Ionicons name="shield-checkmark-outline" size={22} color={colors.text} />
              <Text style={styles.backupTitle}>Recovery phrase</Text>
              <Ionicons
                name={revealOpen ? 'chevron-up' : 'chevron-forward'}
                size={20}
                color={colors.text}
              />
            </View>
            <Text style={styles.backupBody}>
              Enter your passcode to see your recovery words. Keep a copy on paper in a safe place.
            </Text>
          </LinearGradient>
        </Pressable>

        {revealOpen ? (
          <Card style={styles.reveal}>
            {phrase === null ? (
              <>
                <TextField
                  value={passcode}
                  accessibilityLabel="Passcode to show recovery phrase"
                  editable={!revealBusy}
                  onChangeText={setPasscode}
                  secureTextEntry
                  autoCapitalize="none"
                  placeholder="Passcode"
                  icon="lock-closed-outline"
                  error={error ?? undefined}
                />
                <Button
                  label="Show phrase"
                  variant="ghost"
                  loading={revealBusy}
                  disabled={busy || passcode.length === 0}
                  onPress={reveal}
                />
              </>
            ) : (
              <>
                <Text style={styles.phrase}>
                  {phrase}
                </Text>
                <Text style={styles.phraseWarning}>
                  Anyone who reads this owns your funds. Close it when you are done.
                </Text>
                <Button label="Hide" variant="ghost" onPress={() => setPhrase(null)} />
              </>
            )}
          </Card>
        ) : null}

        <FactRow
          icon="lock-closed"
          title="Secured with a passcode"
          body="Always on. It encrypts your recovery phrase on this device."
          state="on"
        />

        <Card style={styles.row}>
          <View style={styles.rowHead}>
            <Ionicons name="finger-print" size={20} color={colors.textMuted} />
            <Text style={styles.rowTitle}>Face ID / fingerprint</Text>
            <Switch
              accessibilityLabel="Unlock with Face ID or fingerprint"
              value={faceOn || faceAsking}
              disabled={busy || (!canUseFace && !faceOn && !faceAsking)}
              onValueChange={toggleFace}
              trackColor={{ true: colors.gradient[0], false: colors.surfacePressed }}
              thumbColor={colors.text}
            />
          </View>
          <Text style={styles.rowBody}>
            {faceOn && !canUseFace
              ? 'Biometrics unavailable. Use your passcode or turn off biometric unlock.'
              : !canUseFace
              ? 'Not set up on this device. Add it in the system settings first.'
              : faceOn
                ? 'On. Unlocks the wallet without typing; your passcode still works.'
                : 'Off. Turn on to unlock without typing your passcode.'}
          </Text>
          {faceAsking ? (
            <View style={styles.faceForm}>
              <TextField
                value={facePasscode}
                accessibilityLabel="Passcode to enable biometric unlock"
                editable={!busy}
                onChangeText={(text) => {
                  setFacePasscode(text);
                  setFaceError(null);
                }}
                secureTextEntry
                autoCapitalize="none"
                placeholder="Passcode"
                icon="lock-closed-outline"
                error={faceError ?? undefined}
              />
              <Button
                label="Turn on"
                loading={faceBusy}
                disabled={busy || facePasscode.length === 0}
                onPress={confirmFace}
              />
            </View>
          ) : null}
        </Card>

        <Card style={styles.row}>
          <View style={styles.rowHead}>
            <Ionicons name="trash-bin-outline" size={20} color={colors.textMuted} />
            <Text style={styles.rowTitle}>Erase after 10 wrong passcodes</Text>
            <Switch
              accessibilityLabel="Erase the wallet after 10 wrong passcodes"
              value={autoWipe}
              disabled={busy}
              onValueChange={toggleAutoWipe}
              trackColor={{ true: colors.negative, false: colors.surfacePressed }}
              thumbColor={colors.text}
            />
          </View>
          <Text style={styles.rowBody}>
            {autoWipe
              ? 'On. Ten wrong passcodes in a row erase the wallet from this device.'
              : 'Off. Wrong passcodes only make the next attempt wait longer.'}
          </Text>
        </Card>

        <FactRow
          icon="git-branch"
          title="Legacy Bitcoin address"
          body="This wallet uses a native SegWit address starting with bc1."
          state="off"
        />

        <Card style={styles.notice}>
          <Ionicons name="alert-circle-outline" size={20} color={colors.warning} />
          <Text style={styles.noticeText}>
            Locks itself two minutes after you leave the app.
          </Text>
        </Card>

        <Button
          label="Lock now"
          variant="ghost"
          onPress={lock}
        />
      </ScrollView>
    </ScreenBackground>
  );
}

function FactRow({
  icon,
  title,
  body,
  state,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  title: string;
  body: string;
  state: 'on' | 'off';
}) {
  return (
    <Card style={styles.row}>
      <View style={styles.rowHead}>
        <Ionicons name={icon} size={20} color={colors.textMuted} />
        <Text style={styles.rowTitle}>{title}</Text>
        <Ionicons
          name={state === 'on' ? 'checkmark-circle' : 'remove-circle-outline'}
          size={20}
          color={state === 'on' ? colors.positive : colors.textMuted}
        />
      </View>
      <Text style={styles.rowBody}>{body}</Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.md, paddingBottom: spacing.xxxl },
  faceForm: { gap: spacing.md, marginTop: spacing.md },
  backupCard: { gap: spacing.md, padding: spacing.xl, borderRadius: radius.sheet },
  backupHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  backupTitle: { ...typography.body, color: colors.text, flex: 1 },
  backupBody: { ...typography.bodySmall, color: colors.text, opacity: 0.92 },
  reveal: { gap: spacing.lg, padding: spacing.lg },
  phrase: { ...typography.body, color: colors.text, lineHeight: 26 },
  phraseWarning: { ...typography.caption, color: colors.warning },
  row: { gap: spacing.sm, padding: spacing.lg },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  rowTitle: { ...typography.body, color: colors.text, flex: 1 },
  rowBody: { ...typography.bodySmall, color: colors.textMuted },
  notice: { flexDirection: 'row', gap: spacing.md, padding: spacing.lg },
  noticeText: { ...typography.bodySmall, flex: 1, color: colors.textMuted },
});
