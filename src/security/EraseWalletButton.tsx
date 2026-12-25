import React, { useRef, useState } from 'react';
import { Alert } from 'react-native';
import { router } from 'expo-router';

import { Button } from '@/components';
import { useWallet } from '@/wallet/WalletContext';

/** Use the same warning and error handling in Settings and on the lock screen. */
export function EraseWalletButton({ locked = false, disabled = false }) {
  const { forgetWallet } = useWallet();
  const [busy, setBusy] = useState(false);
  const deleting = useRef(false);

  const erase = async () => {
    if (deleting.current) return;
    deleting.current = true;
    setBusy(true);
    try {
      await forgetWallet();
      router.replace('/(onboarding)/welcome');
    } catch {
      Alert.alert(
        'Could not finish erasing',
        'Keep your recovery phrase safe. Reopen Ninja Wallet to check secure storage and try again.',
      );
      deleting.current = false;
      setBusy(false);
    }
  };

  const confirm = () => {
    Alert.alert(
      'Erase this wallet?',
      'This deletes the wallet from this device. You can only recover your funds with your original recovery phrase. Make sure you have a written copy before you continue.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Erase wallet', style: 'destructive', onPress: erase },
      ],
    );
  };

  const explainRecovery = () => {
    Alert.alert(
      'Forgot your passcode?',
      'You can restore your wallet with its 12 or 24 recovery words. If you don’t have them, keep this wallet on your device and try unlocking again.',
      [
        { text: 'Back to unlock', style: 'cancel' },
        { text: 'Erase and start over…', style: 'destructive', onPress: confirm },
      ],
    );
  };

  return (
    <Button
      label={locked ? 'Forgot your passcode?' : 'Erase wallet from this device'}
      variant={locked ? 'ghost' : 'danger'}
      loading={busy}
      disabled={disabled}
      onPress={locked ? explainRecovery : confirm}
    />
  );
}
