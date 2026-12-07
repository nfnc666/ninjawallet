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

import type { DerivedAddresses } from './derivation';
import {
  deleteWallet as deleteStoredWallet,
  hasWallet,
  readWalletMeta,
  saveWallet,
  setQuickUnlock,
  unlockWallet,
  unlockWithBiometrics,
  type SaveOptions,
} from './keystore';
import { DEFAULT_CURRENCY, isCurrencyCode, type CurrencyCode } from './currency';
import { DEFAULT_NETWORK_ID, NETWORKS, type NetworkConfig, type NetworkId } from './networks';

const NETWORK_PREF_KEY = 'ninjawallet.network.v1';
const CURRENCY_PREF_KEY = 'ninjawallet.currency.v1';

/** Lock the wallet after this long in the background. */
const AUTO_LOCK_MS = 2 * 60 * 1000;

export type WalletStatus = 'loading' | 'no-wallet' | 'locked' | 'unlocked' | 'error';

interface WalletState {
  status: WalletStatus;
  addresses: DerivedAddresses | null;
  network: NetworkConfig;
  /** Display currency for prices. A view setting; it never affects a key. */
  currency: CurrencyCode;
  /** Why `status` is 'error'. Null in every other state. */
  storageError: string | null;
  /**
   * Whether Face ID / fingerprint unlock is really set up. Null when that
   * was never recorded, which is not the same as "off".
   */
  biometricGate: boolean | null;
  /** True when the unlock screen can offer Face ID right now. */
  faceUnlock: boolean;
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
  lock: () => void;
  /** Wipes the wallet from the device. */
  forgetWallet: () => Promise<void>;
  setNetwork: (id: NetworkId) => Promise<void>;
  setCurrency: (code: CurrencyCode) => Promise<void>;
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
  const [loadNonce, setLoadNonce] = useState(0);

  // The phrase lives in a ref, not state: it must never be a render input, so
  // it cannot leak into a devtools snapshot or an error boundary's props dump.
  const phraseRef = useRef<string | null>(null);
  const backgroundedAt = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const [exists, meta, savedNetwork, savedCurrency] = await Promise.all([
          hasWallet(),
          readWalletMeta(),
          SecureStore.getItemAsync(NETWORK_PREF_KEY),
          SecureStore.getItemAsync(CURRENCY_PREF_KEY),
        ]);
        if (cancelled) return;

        setBiometricGate(meta?.biometricGate ?? null);
        setFaceUnlockState(meta?.quickUnlock === true);

        if (savedNetwork !== null && savedNetwork in NETWORKS) {
          setNetworkId(savedNetwork as NetworkId);
        }
        if (savedCurrency !== null && isCurrencyCode(savedCurrency)) {
          setCurrencyState(savedCurrency);
        }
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
    phraseRef.current = null;
    setStatus((current) => (current === 'unlocked' ? 'locked' : current));
  }, []);

  // Auto-lock: drop the phrase when the app has been away long enough.
  useEffect(() => {
    const onChange = (next: AppStateStatus) => {
      if (next === 'active') {
        const since = backgroundedAt.current;
        backgroundedAt.current = null;
        if (since !== null && Date.now() - since >= AUTO_LOCK_MS) lock();
      } else if (next === 'background' || next === 'inactive') {
        backgroundedAt.current ??= Date.now();
      }
    };

    const subscription = AppState.addEventListener('change', onChange);
    return () => subscription.remove();
  }, [lock]);

  const createWallet = useCallback(
    async (phrase: string, passcode: string, options?: SaveOptions) => {
      const saved = await saveWallet(phrase, passcode, options);
      phraseRef.current = phrase;
      setAddresses(saved.addresses);
      setBiometricGate(saved.biometricGate);
      setFaceUnlockState(saved.biometricGate);
      setStatus('unlocked');
      return { biometricGate: saved.biometricGate };
    },
    [],
  );

  const unlock = useCallback(async (passcode: string) => {
    const { phrase, addresses: derived } = await unlockWallet(passcode);
    phraseRef.current = phrase;
    setAddresses(derived);
    setStatus('unlocked');
    // A wallet from an older build is moved to Face ID unlock by this.
    const meta = await readWalletMeta().catch(() => null);
    if (meta !== null) {
      setBiometricGate(meta.biometricGate);
      setFaceUnlockState(meta.quickUnlock);
    }
  }, []);

  const unlockWithFace = useCallback(async () => {
    const { phrase, addresses: derived } = await unlockWithBiometrics();
    phraseRef.current = phrase;
    setAddresses(derived);
    setStatus('unlocked');
  }, []);

  const setFaceUnlock = useCallback(async (enabled: boolean, passcode?: string) => {
    const on = await setQuickUnlock(enabled, passcode);
    setBiometricGate(on);
    setFaceUnlockState(on);
    return on;
  }, []);

  const forgetWallet = useCallback(async () => {
    await deleteStoredWallet();
    phraseRef.current = null;
    setAddresses(null);
    setBiometricGate(null);
    setFaceUnlockState(false);
    // Back to the testnet default. A wallet created after an erase must not
    // inherit mainnet from the one before it: the app ships on a testnet on
    // purpose, and that has to hold for every new wallet, not only the first.
    setNetworkId(DEFAULT_NETWORK_ID);
    await SecureStore.deleteItemAsync(NETWORK_PREF_KEY).catch(() => undefined);
    setStatus('no-wallet');
  }, []);

  const setNetwork = useCallback(async (id: NetworkId) => {
    setNetworkId(id);
    // Best effort. If it cannot be saved, the next launch falls back to the
    // testnet default, which is the safe direction to fail in.
    await SecureStore.setItemAsync(NETWORK_PREF_KEY, id).catch(() => undefined);
  }, []);

  const setCurrency = useCallback(async (code: CurrencyCode) => {
    setCurrencyState(code);
    // A display preference: failing to save it must not strand the screen
    // that set it.
    await SecureStore.setItemAsync(CURRENCY_PREF_KEY, code).catch(() => undefined);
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
      storageError,
      biometricGate,
      faceUnlock,
      createWallet,
      unlock,
      unlockWithFace,
      setFaceUnlock,
      lock,
      forgetWallet,
      setNetwork,
      setCurrency,
      withPhrase,
      retryLoad,
    }),
    [
      status,
      addresses,
      networkId,
      currency,
      storageError,
      biometricGate,
      faceUnlock,
      createWallet,
      unlock,
      unlockWithFace,
      setFaceUnlock,
      lock,
      forgetWallet,
      setNetwork,
      setCurrency,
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
