import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';

import { Button, NinjaWordmark, ScreenBackground, TextField } from '@/components';
import { Pop, Rise, Shake } from '@/motion';
import {
  LockedOutError,
  readLockout,
  WalletWipedError,
  WrongPasscodeError,
} from '@/wallet/keystore';
import { useWallet } from '@/wallet/WalletContext';
import { colors, spacing } from '@/theme';
import { hapticError } from '@/motion/haptics';
import { t } from '@/i18n';

/**
 * figma 249:2834 — the sign-in screen, reworked: this wallet has no account to
 * sign into, so the same layout unlocks the local keystore instead.
 */
export default function Unlock() {
  const { unlock, unlockWithFace, faceUnlock, forgetWallet } = useWallet();
  const [passcode, setPasscode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rejections, setRejections] = useState(0);
  const [lockedUntil, setLockedUntil] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());

  // The wait outlives the app: it is read from the keychain on every visit.
  useEffect(() => {
    readLockout()
      .then(setLockedUntil)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (lockedUntil === null) return;
    const timer = setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= lockedUntil) setLockedUntil(null);
    }, 1000);
    return () => clearInterval(timer);
  }, [lockedUntil]);

  const waiting = lockedUntil !== null && lockedUntil > now;

  const handleFace = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      await unlockWithFace();
      router.replace('/(wallet)');
    } catch {
      // Cancelled or failed: nothing is wrong, the passcode field is right there.
      setBusy(false);
    }
  }, [unlockWithFace]);

  // Ask for the face once, on arrival — as the lock screen of the phone does.
  const asked = useRef(false);
  useEffect(() => {
    if (!faceUnlock || asked.current) return;
    asked.current = true;
    readLockout()
      .then((until) => {
        if (until === null) return handleFace();
      })
      .catch(() => undefined);
  }, [faceUnlock, handleFace]);

  const handleUnlock = async () => {
    if (waiting || busy) return;
    setBusy(true);
    setError(null);
    try {
      await unlock(passcode);
      router.replace('/(wallet)');
    } catch (caught) {
      if (caught instanceof WalletWipedError) {
        // The tenth wrong passcode, with the owner's own setting on.
        Alert.alert(
          t('Wallet erased'),
          t('Too many wrong passcodes. This device no longer holds the wallet; it can be restored with its recovery phrase.'),
        );
        router.replace('/(onboarding)/welcome');
        return;
      }
      setRejections((count) => count + 1);
      hapticError();
      setNow(Date.now());
      if (caught instanceof LockedOutError) setLockedUntil(caught.until);
      if (caught instanceof WrongPasscodeError) {
        setLockedUntil(await readLockout().catch(() => null));
      }
      setError(
        caught instanceof LockedOutError
          ? null
          : caught instanceof WrongPasscodeError
            ? caught.attemptsLeft === null
              ? t('Wrong passcode.')
              : caught.attemptsLeft === 1
                ? t('Wrong passcode. 1 attempt left before this wallet is erased.')
                : t('Wrong passcode. {attemptsLeft} attempts left before this wallet is erased.', { attemptsLeft: caught.attemptsLeft })
            : caught instanceof Error
              ? caught.message
              : t('Could not unlock the wallet.'),
      );
      setBusy(false);
    }
  };

  const handleForget = () => {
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
    <ScreenBackground glow>
      <KeyboardAvoidingView
        style={styles.body}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Pop style={styles.brand}>
          <NinjaWordmark width={230} />
        </Pop>

        <Rise delay={120} style={styles.form}>
          <Shake trigger={rejections}>
            <TextField
              label={t('Passcode')}
              icon="lock-closed-outline"
              value={passcode}
              onChangeText={(text) => {
                setPasscode(text);
                setError(null);
              }}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              autoFocus={!faceUnlock}
              textContentType="password"
              placeholder={t('Enter your passcode')}
              onSubmitEditing={handleUnlock}
              returnKeyType="go"
              error={
                waiting
                  ? t('Too many wrong passcodes. Try again in {value}.', { value: formatWait(lockedUntil - now) })
                  : (error ?? undefined)
              }
            />
          </Shake>

          <Button
            label={t('Unlock')}
            loading={busy}
            disabled={passcode.length === 0 || waiting}
            onPress={handleUnlock}
          />
          {faceUnlock ? (
            <Button
              label={t('Unlock with Face ID')}
              variant="ghost"
              disabled={busy || waiting}
              leading={<Ionicons name="scan-outline" size={20} color={colors.text} />}
              onPress={handleFace}
            />
          ) : null}
        </Rise>
      </KeyboardAvoidingView>

      <View style={styles.footer}>
        <Button label={t('Erase and start over')} variant="danger" onPress={handleForget} />
      </View>
    </ScreenBackground>
  );
}

/** 29000 → "0:29", 3600000 → "60:00". */
function formatWait(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

const styles = StyleSheet.create({
  body: {
    flex: 1,
    justifyContent: 'center',
    gap: spacing.xl,
  },
  form: {
    gap: spacing.xl,
  },
  brand: {
    alignItems: 'center',
    gap: spacing.lg,
    marginBottom: spacing.xl,
  },
  footer: {
    paddingBottom: spacing.xl,
  },
});
