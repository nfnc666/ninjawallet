import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as LocalAuthentication from 'expo-local-authentication';
import { router } from 'expo-router';

import { Button, Card, ScreenBackground, ScreenHeader, TextField } from '@/components';
import { unlockWallet, LockedOutError, WrongPasscodeError } from '@/wallet/keystore';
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
  const { biometricGate, lock } = useWallet();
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

  const reveal = async () => {
    setError(null);
    try {
      const { phrase: recovered } = await unlockWallet(passcode);
      setPhrase(recovered);
      setPasscode('');
    } catch (caught) {
      setError(
        caught instanceof WrongPasscodeError
          ? 'Wrong passcode.'
          : caught instanceof LockedOutError
            ? 'Too many wrong passcodes. Try again later.'
            : 'Could not read the wallet.',
      );
    }
  };

  return (
    <ScreenBackground>
      <ScreenHeader title="Security" />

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
              <Text style={styles.backupTitle}>Backup</Text>
              <Ionicons
                name={revealOpen ? 'chevron-up' : 'chevron-forward'}
                size={20}
                color={colors.text}
              />
            </View>
            <Text style={styles.backupBody}>
              Your 12 words are the only way back in. Nobody can restore them for you.
            </Text>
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
                  placeholder="Passcode"
                  icon="lock-closed-outline"
                  error={error ?? undefined}
                />
                <Button
                  label="Show phrase"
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

        <FactRow
          icon="finger-print"
          title="Face ID / fingerprint"
          body={
            biometricGate === true
              ? 'On. Needed before the key can be read.'
              : biometricGate === false
                ? !biometricsAvailable || !biometricsEnrolled
                  ? 'Off. Not set up on this device.'
                  : 'Off. To turn it on, restore the wallet from your phrase.'
                : 'Off. Your passcode protects the key.'
          }
          state={biometricGate === true ? 'on' : 'off'}
        />

        <FactRow
          icon="git-branch"
          title="Legacy Bitcoin address"
          body="Not used. Your address is native SegWit (bc1…), which every wallet accepts."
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
