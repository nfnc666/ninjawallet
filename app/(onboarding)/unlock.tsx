import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Platform, ScrollView, StyleSheet } from 'react-native';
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
import { EraseWalletButton } from '@/security/EraseWalletButton';
import { hapticError } from '@/motion/haptics';

/**
 * figma 249:2834 — the sign-in screen, reworked: this wallet has no account to
 * sign into, so the same layout unlocks the local keystore instead.
 */
export default function Unlock() {
  const { unlock, unlockWithFace, faceUnlock } = useWallet();
  const inProgress = useRef(false);
  const [checking, setChecking] = useState(true);
  const [passcode, setPasscode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rejections, setRejections] = useState(0);
  const [lockedUntil, setLockedUntil] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());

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

  const attempt = useCallback(async (check: () => Promise<void>, biometric: boolean) => {
    // Both the system keyboard and the button can submit before a render.
    if (inProgress.current) return;
    inProgress.current = true;
    setBusy(true);
    setError(null);
    try {
      await check();
      router.replace('/(wallet)');
    } catch (caught) {
      if (caught instanceof WalletWipedError) {
        Alert.alert(
          'Wallet erased',
          'Too many wrong passcodes. Restore this wallet with your recovery phrase.',
        );
        router.replace('/(onboarding)/welcome');
        return;
      }
      setNow(Date.now());
      if (caught instanceof LockedOutError) {
        setLockedUntil(caught.until);
      } else if (caught instanceof WrongPasscodeError) {
        setRejections((count) => count + 1);
        setPasscode('');
        hapticError();
        setLockedUntil(await readLockout().catch(() => null));
        setError(caught.message);
      } else if (biometric) {
        setError('Enter your passcode to unlock.');
      } else {
        setError(caught instanceof Error ? caught.message : 'Could not unlock the wallet.');
      }
      inProgress.current = false;
      setBusy(false);
    }
  }, []);

  // Check the persisted wait once before prompting for a face or accepting input.
  useEffect(() => {
    let cancelled = false;
    readLockout().then((until) => {
      if (cancelled) return;
      setLockedUntil(until);
      setChecking(false);
      if (faceUnlock && until === null) void attempt(unlockWithFace, true);
    }).catch(() => {
      if (!cancelled) setChecking(false);
    });
    return () => { cancelled = true; };
  }, [attempt, faceUnlock, unlockWithFace]);

  const handleUnlock = () => {
    if (checking || waiting || busy || !passcode) return;
    return attempt(() => unlock(passcode), false);
  };

  return (
    <ScreenBackground glow>
      <ScrollView
        contentContainerStyle={styles.body}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
      >
        <Pop style={styles.brand}>
          <NinjaWordmark width={230} />
        </Pop>

        <Rise delay={120} style={styles.form}>
          <Shake trigger={rejections}>
            <TextField
              label="Passcode"
              icon="lock-closed-outline"
              value={passcode}
              editable={!busy}
              onChangeText={(text) => {
                setPasscode(text);
                setError(null);
              }}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              autoFocus={!faceUnlock}
              textContentType="password"
              placeholder="Enter your passcode"
              onSubmitEditing={handleUnlock}
              returnKeyType="go"
              error={
                waiting
                  ? `${error ?? 'Too many wrong passcodes.'} Try again in ${formatWait(lockedUntil - now)}.`
                  : (error ?? undefined)
              }
            />
          </Shake>

          <Button
            label="Unlock"
            loading={busy}
            disabled={passcode.length === 0 || waiting || checking}
            onPress={handleUnlock}
          />
          {faceUnlock ? (
            <Button
              label={Platform.OS === 'android' ? 'Unlock with biometrics' : 'Unlock with Face ID'}
              variant="ghost"
              disabled={busy || waiting || checking}
              leading={<Ionicons name="scan-outline" size={20} color={colors.text} />}
              onPress={() => attempt(unlockWithFace, true)}
            />
          ) : null}
        </Rise>
        <EraseWalletButton locked disabled={busy || checking} />
      </ScrollView>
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
    flexGrow: 1,
    paddingVertical: spacing.xl,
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
});
