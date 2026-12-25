import React, { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as LocalAuthentication from 'expo-local-authentication';
import { router } from 'expo-router';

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
import { t } from '@/i18n';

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
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /** A tenth wrong passcode on this screen erases the wallet like anywhere else. */
  const wiped = (caught: unknown): boolean => {
    if (!(caught instanceof WalletWipedError)) return false;
    walletWiped();
    Alert.alert(
      t('Wallet erased'),
      t('Too many wrong passcodes. This device no longer holds the wallet; it can be restored with its recovery phrase.'),
    );
    router.replace('/(onboarding)/welcome');
    return true;
  };

  const toggleAutoWipe = (next: boolean) => {
    if (!next) {
      setAutoWipe(false).catch(() => undefined);
      return;
    }
    Alert.alert(
      t('Erase after 10 wrong passcodes?'),
      t('After ten wrong passcodes in a row, the wallet is erased from this device. Your funds stay on the blockchain, but without your 12-word recovery phrase nobody can get back to them. Only turn this on if the phrase is written down and safe.'),
      [
        { text: t('Cancel'), style: 'cancel' },
        {
          text: t('Turn on'),
          style: 'destructive',
          onPress: () => {
            setAutoWipe(true).catch(() => undefined);
          },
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
    await setFaceUnlock(false).catch(() => undefined);
  };

  const confirmFace = async () => {
    setFaceBusy(true);
    setFaceError(null);
    try {
      const on = await setFaceUnlock(true, facePasscode);
      if (on) {
        setFaceAsking(false);
        setFacePasscode('');
      } else {
        setFaceError(t('This device would not store it behind Face ID. It stays off.'));
      }
    } catch (caught) {
      if (wiped(caught)) return;
      setFaceError(
        caught instanceof WrongPasscodeError
          ? t('Wrong passcode.')
          : caught instanceof LockedOutError
            ? t('Too many wrong passcodes. Try again later.')
            : t('Could not turn it on.'),
      );
    } finally {
      setFaceBusy(false);
    }
  };

  const reveal = async () => {
    setError(null);
    try {
      const { phrase: recovered } = await unlockWallet(passcode);
      setPhrase(recovered);
      setPasscode('');
    } catch (caught) {
      if (wiped(caught)) return;
      setError(
        caught instanceof WrongPasscodeError
          ? t('Wrong passcode.')
          : caught instanceof LockedOutError
            ? t('Too many wrong passcodes. Try again later.')
            : t('Could not read the wallet.'),
      );
    }
  };

  return (
    <ScreenBackground>
      <ScreenHeader title={t('Security')} />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.body}>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            setRevealOpen((value) => !value);
            setPhrase(null);
            setError(null);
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
              <Text style={styles.backupTitle}>{t('Backup')}</Text>
              <Ionicons
                name={revealOpen ? 'chevron-up' : 'chevron-forward'}
                size={20}
                color={colors.text}
              />
            </View>
            <Text style={styles.backupBody}>{t('Your 12 words are the only way back in. Nobody can restore them for you.')}</Text>
          </LinearGradient>
        </Pressable>

        {revealOpen ? (
          <Card style={styles.reveal}>
            {phrase === null ? (
              <>
                <TextField
                  value={passcode}
                  onChangeText={setPasscode}
                  secureTextEntry
                  autoCapitalize="none"
                  placeholder={t('Passcode')}
                  icon="lock-closed-outline"
                  error={error ?? undefined}
                />
                <Button
                  label={t('Show phrase')}
                  variant="ghost"
                  disabled={passcode.length === 0}
                  onPress={reveal}
                />
              </>
            ) : (
              <>
                <Text style={styles.phrase} selectable>
                  {phrase}
                </Text>
                <Text style={styles.phraseWarning}>{t('Anyone who reads this owns your funds. Close it when you are done.')}</Text>
                <Button label={t('Hide')} variant="ghost" onPress={() => setPhrase(null)} />
              </>
            )}
          </Card>
        ) : null}

        <FactRow
          icon="lock-closed"
          title={t('Secured with a passcode')}
          body={t('Always on. It encrypts your recovery phrase on this device.')}
          state="on"
        />

        <Card style={styles.row}>
          <View style={styles.rowHead}>
            <Ionicons name="finger-print" size={20} color={colors.textMuted} />
            <Text style={styles.rowTitle}>{t('Face ID / fingerprint')}</Text>
            <Switch
              accessibilityLabel={t('Unlock with Face ID or fingerprint')}
              value={faceOn || faceAsking}
              disabled={!canUseFace || faceBusy}
              onValueChange={toggleFace}
              trackColor={{ true: colors.gradient[0], false: colors.surfacePressed }}
              thumbColor={colors.text}
            />
          </View>
          <Text style={styles.rowBody}>
            {!canUseFace
              ? t('Not set up on this device. Add it in the system settings first.')
              : faceOn
                ? t('On. Unlocks the wallet without typing; your passcode still works.')
                : t('Off. Turn on to unlock without typing your passcode.')}
          </Text>
          {faceAsking ? (
            <View style={styles.faceForm}>
              <TextField
                value={facePasscode}
                onChangeText={(text) => {
                  setFacePasscode(text);
                  setFaceError(null);
                }}
                secureTextEntry
                autoCapitalize="none"
                placeholder={t('Passcode')}
                icon="lock-closed-outline"
                error={faceError ?? undefined}
              />
              <Button
                label={t('Turn on')}
                loading={faceBusy}
                disabled={facePasscode.length === 0}
                onPress={confirmFace}
              />
            </View>
          ) : null}
        </Card>

        <Card style={styles.row}>
          <View style={styles.rowHead}>
            <Ionicons name="trash-bin-outline" size={20} color={colors.textMuted} />
            <Text style={styles.rowTitle}>{t('Erase after 10 wrong passcodes')}</Text>
            <Switch
              accessibilityLabel={t('Erase the wallet after 10 wrong passcodes')}
              value={autoWipe}
              onValueChange={toggleAutoWipe}
              trackColor={{ true: colors.negative, false: colors.surfacePressed }}
              thumbColor={colors.text}
            />
          </View>
          <Text style={styles.rowBody}>
            {autoWipe
              ? t('On. Ten wrong passcodes in a row erase the wallet from this device.')
              : t('Off. Wrong passcodes only make the next attempt wait longer.')}
          </Text>
        </Card>

        <FactRow
          icon="git-branch"
          title={t('Legacy Bitcoin address')}
          body={t('Not used. Your address is native SegWit (bc1…), which every wallet accepts.')}
          state="off"
        />

        <Card style={styles.notice}>
          <Ionicons name="alert-circle-outline" size={20} color={colors.warning} />
          <Text style={styles.noticeText}>{t('Locks itself two minutes after you leave the app.')}</Text>
        </Card>

        <Button
          label={t('Lock now')}
          variant="ghost"
          onPress={() => {
            // Lock first: showing the unlock screen over a wallet that is
            // still unlocked locks nothing — the phrase stayed in memory.
            lock();
            router.replace('/(onboarding)/unlock');
          }}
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
