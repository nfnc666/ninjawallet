import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import * as SecureStore from 'expo-secure-store';

import { chooseBitcoinService } from './bitcoinService';
import type { DerivedAddresses } from './derivation';
import {
  deleteWallet as deleteStoredWallet,
  hasWallet,
  readWalletMeta,
  saveWallet,
  setAutoWipe as storeAutoWipe,
  setQuickUnlock,
  unlockWallet,
  unlockWithBiometrics,
  WalletWipedError,
  type SaveOptions,
  type UnlockedWallet,
} from './keystore';
import { DEFAULT_CURRENCY, isCurrencyCode, type CurrencyCode } from './currency';
import { DEFAULT_NETWORK_ID, NETWORKS, type NetworkConfig, type NetworkId } from './networks';
import { clearScannedPayment } from './scanResult';

const NETWORK_PREF_KEY = 'ninjawallet.network.v1';
const CURRENCY_PREF_KEY = 'ninjawallet.currency.v1';
const HIDE_PREF_KEY = 'ninjawallet.hidebalances.v1';

/** Lock the wallet after this long in the background. */
const AUTO_LOCK_MS = 2 * 60 * 1000;

export type WalletStatus = 'loading' | 'no-wallet' | 'locked' | 'unlocked' | 'error';

interface WalletState {
  status: WalletStatus;
  addresses: DerivedAddresses | null;
  network: NetworkConfig;
  /** Display currency for prices. A view setting; it never affects a key. */
  currency: CurrencyCode;
  /** Balances are shown as dots, for using the app where others can see the screen. */
  hideBalances: boolean;
  /** Why `status` is 'error'. Null in every other state. */
  storageError: string | null;
  /**
   * Whether Face ID / fingerprint unlock is really set up. Null when that
   * was never recorded, which is not the same as "off".
   */
  biometricGate: boolean | null;
  /** True when the unlock screen can offer Face ID right now. */
  faceUnlock: boolean;
  /** Whether the wallet erases itself after ten wrong passcodes. */
  autoWipe: boolean;
}

interface WalletActions {
  /**
   * Encrypts and stores a phrase, then leaves the session unlocked. Resolves
   * with whether the biometric gate that was asked for is actually in place.
   */
  createWallet: (
    phrase: string,
    passcode: string,
    options?: SaveOptions,
  ) => Promise<{ biometricGate: boolean }>;
  unlock: (passcode: string) => Promise<void>;
  /** Unlocks after the system's biometric check, without the passcode. */
  unlockWithFace: () => Promise<void>;
  /** Turns Face ID unlock on (needs the passcode) or off. Resolves with the new state. */
  setFaceUnlock: (enabled: boolean, passcode?: string) => Promise<boolean>;
  setAutoWipe: (enabled: boolean) => Promise<void>;
  /** Tell the session the wallet erased itself (a tenth wrong passcode elsewhere). */
  walletWiped: () => void;
  lock: () => void;
  /** Wipes the wallet from the device. */
  forgetWallet: () => Promise<void>;
  setNetwork: (id: NetworkId) => Promise<void>;
  setCurrency: (code: CurrencyCode) => Promise<void>;
  setHideBalances: (hidden: boolean) => Promise<void>;
  /** Re-reads secure storage after an 'error' state. */
  retryLoad: () => void;
  /**
   * Runs `fn` with the decrypted recovery phrase and clears the local
   * reference afterwards. The only sanctioned way to reach the phrase, so
   * signing code never has to hold it in component state.
   */
  withPhrase: <T>(fn: (phrase: string) => Promise<T>) => Promise<T>;
}

type WalletContextValue = WalletState & WalletActions;

const WalletContext = createContext<WalletContextValue | null>(null);

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<WalletStatus>('loading');
  const [addresses, setAddresses] = useState<DerivedAddresses | null>(null);
  const [networkId, setNetworkId] = useState<NetworkId>(DEFAULT_NETWORK_ID);
  const [currency, setCurrencyState] = useState<CurrencyCode>(DEFAULT_CURRENCY);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [biometricGate, setBiometricGate] = useState<boolean | null>(null);
  const [faceUnlock, setFaceUnlockState] = useState(false);
  const [hideBalances, setHideBalancesState] = useState(false);
  const [autoWipe, setAutoWipeState] = useState(false);
  const [loadNonce, setLoadNonce] = useState(0);

  // The phrase lives in a ref, not state: it must never be a render input, so
  // it cannot leak into a devtools snapshot or an error boundary's props dump.
  const phraseRef = useRef<string | null>(null);
  // An async biometric prompt or passcode check may finish after a lock or
  // erase. Never let an old result reopen the session.
  const session = useRef(0);
  const backgroundedAt = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const [exists, meta, savedNetwork, savedCurrency, savedHide] = await Promise.all([
          hasWallet(),
          readWalletMeta(),
          SecureStore.getItemAsync(NETWORK_PREF_KEY),
          SecureStore.getItemAsync(CURRENCY_PREF_KEY),
          SecureStore.getItemAsync(HIDE_PREF_KEY),
        ]);
        if (cancelled) return;

        setBiometricGate(meta?.biometricGate ?? null);
        setFaceUnlockState(meta?.quickUnlock === true);
        setAutoWipeState(meta?.autoWipe === true);

        if (exists && savedNetwork !== null && Object.hasOwn(NETWORKS, savedNetwork)) {
          setNetworkId(savedNetwork as NetworkId);
        }
        if (savedCurrency !== null && isCurrencyCode(savedCurrency)) {
          setCurrencyState(savedCurrency);
        }
        setHideBalancesState(savedHide === '1');
        setStorageError(null);
        setStatus(exists ? 'locked' : 'no-wallet');
      } catch (caught) {
        if (cancelled) return;
        // Never fall through to 'no-wallet' here: if we cannot read secure
        // storage we do not know whether a wallet exists, and sending the user
        // into onboarding would let a new keystore overwrite the old one.
        setStorageError(
          caught instanceof Error ? caught.message : 'Secure storage is unavailable.',
        );
        setStatus('error');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [loadNonce]);

  const lock = useCallback(() => {
    session.current++;
    clearScannedPayment();
    phraseRef.current = null;
    setAddresses(null);
    setStatus((current) => (current === 'unlocked' ? 'locked' : current));
  }, []);

  // Auto-lock: drop the phrase when the app has been away long enough.
  useEffect(() => {
    const onChange = (next: AppStateStatus) => {
      if (next === 'active') {
        const since = backgroundedAt.current;
        backgroundedAt.current = null;
        const now = Date.now();
        if (since !== null && (now < since || now - since >= AUTO_LOCK_MS)) lock();
      } else if (next === 'background' || next === 'inactive') {
        backgroundedAt.current ??= Date.now();
      }
    };

    const subscription = AppState.addEventListener('change', onChange);
    return () => subscription.remove();
  }, [lock]);

  const createWallet = useCallback(
    async (phrase: string, passcode: string, options?: SaveOptions) => {
      if (status !== 'no-wallet') throw new Error('Wallet setup is unavailable.');
      const started = session.current;
      const saved = await saveWallet(phrase, passcode, options);
      setBiometricGate(saved.biometricGate);
      setFaceUnlockState(saved.biometricGate);
      if (session.current === started) {
        phraseRef.current = phrase;
        setAddresses(saved.addresses);
        setStatus('unlocked');
      } else {
        setStatus('locked');
      }
      return { biometricGate: saved.biometricGate };
    },
    [status],
  );

  /** The wallet erased itself: the session has to forget it too. */
  const afterWipe = useCallback(() => {
    chooseBitcoinService('mempool.space');
    session.current++;
    clearScannedPayment();
    phraseRef.current = null;
    setAddresses(null);
    setBiometricGate(null);
    setFaceUnlockState(false);
    setAutoWipeState(false);
    setNetworkId(DEFAULT_NETWORK_ID);
    SecureStore.deleteItemAsync(NETWORK_PREF_KEY).catch(() => undefined);
    setStatus('no-wallet');
  }, []);

  const openSession = useCallback(async (check: () => Promise<UnlockedWallet>) => {
    const started = session.current;
    let unlocked: UnlockedWallet;
    try {
      unlocked = await check();
    } catch (caught) {
      if (caught instanceof WalletWipedError) afterWipe();
      throw caught;
    }
    // A passcode unlock may have migrated the biometric settings.
    const meta = await readWalletMeta().catch(() => null);
    if (session.current !== started) throw new Error('Session expired. Unlock again.');
    if (meta !== null) {
      setBiometricGate(meta.biometricGate);
      setFaceUnlockState(meta.quickUnlock);
    }
    phraseRef.current = unlocked.phrase;
    setAddresses(unlocked.addresses);
    setStatus('unlocked');
  }, [afterWipe]);

  const unlock = useCallback(
    (passcode: string) => openSession(() => unlockWallet(passcode)),
    [openSession],
  );

  const unlockWithFace = useCallback(() => openSession(unlockWithBiometrics), [openSession]);

  const setFaceUnlock = useCallback(async (enabled: boolean, passcode?: string) => {
    let on;
    try {
      on = await setQuickUnlock(enabled, passcode);
    } catch (caught) {
      if (caught instanceof WalletWipedError) afterWipe();
      throw caught;
    }
    setBiometricGate(on);
    setFaceUnlockState(on);
    return on;
  }, [afterWipe]);

  const forgetWallet = useCallback(async () => {
    // A partial deletion must never leave a signing session behind.
    session.current++;
    phraseRef.current = null;
    try {
      await deleteStoredWallet();
      afterWipe();
    } catch (caught) {
      lock();
      throw caught;
    }
  }, [afterWipe, lock]);

  const setNetwork = useCallback(async (id: NetworkId) => {
    setNetworkId(id);
    // A failed write leaves the last saved selection on the next launch.
    await SecureStore.setItemAsync(NETWORK_PREF_KEY, id).catch(() => undefined);
  }, []);

  const setCurrency = useCallback(async (code: CurrencyCode) => {
    setCurrencyState(code);
    // A display preference: failing to save it must not strand the screen
    // that set it.
    await SecureStore.setItemAsync(CURRENCY_PREF_KEY, code).catch(() => undefined);
  }, []);

  const setAutoWipe = useCallback(async (enabled: boolean) => {
    await storeAutoWipe(enabled);
    setAutoWipeState(enabled);
  }, []);

  const setHideBalances = useCallback(async (hidden: boolean) => {
    setHideBalancesState(hidden);
    await SecureStore.setItemAsync(HIDE_PREF_KEY, hidden ? '1' : '0').catch(() => undefined);
  }, []);

  const withPhrase = useCallback(async <T,>(fn: (phrase: string) => Promise<T>): Promise<T> => {
    const phrase = phraseRef.current;
    if (phrase === null) throw new Error('Wallet is locked.');
    return fn(phrase);
  }, []);

  const retryLoad = useCallback(() => {
    setStatus('loading');
    setStorageError(null);
    setLoadNonce((n) => n + 1);
  }, []);

  const value = useMemo<WalletContextValue>(
    () => ({
      status,
      addresses,
      network: NETWORKS[networkId],
      currency,
      hideBalances,
      storageError,
      biometricGate,
      faceUnlock,
      autoWipe,
      setAutoWipe,
      walletWiped: afterWipe,
      createWallet,
      unlock,
      unlockWithFace,
      setFaceUnlock,
      lock,
      forgetWallet,
      setNetwork,
      setCurrency,
      setHideBalances,
      withPhrase,
      retryLoad,
    }),
    [
      status,
      addresses,
      networkId,
      currency,
      hideBalances,
      storageError,
      biometricGate,
      faceUnlock,
      autoWipe,
      setAutoWipe,
      afterWipe,
      createWallet,
      unlock,
      unlockWithFace,
      setFaceUnlock,
      lock,
      forgetWallet,
      setNetwork,
      setCurrency,
      setHideBalances,
      withPhrase,
      retryLoad,
    ],
  );

  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

export function useWallet(): WalletContextValue {
  const value = useContext(WalletContext);
  if (value === null) throw new Error('useWallet must be used inside a WalletProvider.');
  return value;
}
