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
  setAutoWipe as storeAutoWipe,
  setQuickUnlock,
  unlockWallet,
  unlockWithBiometrics,
  WalletWipedError,
  type SaveOptions,
} from './keystore';
import { DEFAULT_CURRENCY, isCurrencyCode, type CurrencyCode } from './currency';
import { DEFAULT_NETWORK_ID, NETWORKS, type NetworkConfig, type NetworkId } from './networks';
import {
  resolveLanguage,
  setActiveLanguage,
  t,
  type Language,
  type LanguageChoice,
} from '@/i18n';

const NETWORK_PREF_KEY = 'ninjawallet.network.v1';
const CURRENCY_PREF_KEY = 'ninjawallet.currency.v1';
const HIDE_PREF_KEY = 'ninjawallet.hidebalances.v1';
const LANGUAGE_PREF_KEY = 'ninjawallet.language.v1';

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
  /** What the user picked for the app's language; "system" follows the device. */
  languageChoice: LanguageChoice;
  /** The language in use right now. */
  language: Language;
  setLanguageChoice: (choice: LanguageChoice) => Promise<void>;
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
  const [languageChoice, setLanguageChoiceState] = useState<LanguageChoice>('system');
  const [storageError, setStorageError] = useState<string | null>(null);
  const [biometricGate, setBiometricGate] = useState<boolean | null>(null);
  const [faceUnlock, setFaceUnlockState] = useState(false);
  const [hideBalances, setHideBalancesState] = useState(false);
  const [autoWipe, setAutoWipeState] = useState(false);
  const [loadNonce, setLoadNonce] = useState(0);

  // The phrase lives in a ref, not state: it must never be a render input, so
  // it cannot leak into a devtools snapshot or an error boundary's props dump.
  const phraseRef = useRef<string | null>(null);
  const backgroundedAt = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const [exists, meta, savedNetwork, savedCurrency, savedHide, savedLanguage] = await Promise.all([
          hasWallet(),
          readWalletMeta(),
          SecureStore.getItemAsync(NETWORK_PREF_KEY),
          SecureStore.getItemAsync(CURRENCY_PREF_KEY),
          SecureStore.getItemAsync(HIDE_PREF_KEY),
          SecureStore.getItemAsync(LANGUAGE_PREF_KEY),
        ]);
        if (cancelled) return;

        setBiometricGate(meta?.biometricGate ?? null);
        setFaceUnlockState(meta?.quickUnlock === true);
        setAutoWipeState(meta?.autoWipe === true);

        if (savedNetwork !== null && savedNetwork in NETWORKS) {
          setNetworkId(savedNetwork as NetworkId);
        }
        if (savedCurrency !== null && isCurrencyCode(savedCurrency)) {
          setCurrencyState(savedCurrency);
        }
        setHideBalancesState(savedHide === '1');
        if (savedLanguage === 'en' || savedLanguage === 'de') {
          setActiveLanguage(savedLanguage);
          setLanguageChoiceState(savedLanguage);
        }
        setStorageError(null);
        setStatus(exists ? 'locked' : 'no-wallet');
      } catch (caught) {
        if (cancelled) return;
        // Never fall through to 'no-wallet' here: if we cannot read secure
        // storage we do not know whether a wallet exists, and sending the user
        // into onboarding would let a new keystore overwrite the old one.
        setStorageError(
          caught instanceof Error ? caught.message : t('Secure storage is unavailable.'),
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

  /** The wallet erased itself: the session has to forget it too. */
  const afterWipe = useCallback(() => {
    phraseRef.current = null;
    setAddresses(null);
    setBiometricGate(null);
    setFaceUnlockState(false);
    setAutoWipeState(false);
    setNetworkId(DEFAULT_NETWORK_ID);
    SecureStore.deleteItemAsync(NETWORK_PREF_KEY).catch(() => undefined);
    setStatus('no-wallet');
  }, []);

  const unlock = useCallback(async (passcode: string) => {
    let unlocked;
    try {
      unlocked = await unlockWallet(passcode);
    } catch (caught) {
      if (caught instanceof WalletWipedError) afterWipe();
      throw caught;
    }
    const { phrase, addresses: derived } = unlocked;
    phraseRef.current = phrase;
    setAddresses(derived);
    setStatus('unlocked');
    // A wallet from an older build is moved to Face ID unlock by this.
    const meta = await readWalletMeta().catch(() => null);
    if (meta !== null) {
      setBiometricGate(meta.biometricGate);
      setFaceUnlockState(meta.quickUnlock);
    }
  }, [afterWipe]);

  const unlockWithFace = useCallback(async () => {
    const { phrase, addresses: derived } = await unlockWithBiometrics();
    phraseRef.current = phrase;
    setAddresses(derived);
    setStatus('unlocked');
  }, []);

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
    await deleteStoredWallet();
    phraseRef.current = null;
    setAddresses(null);
    setBiometricGate(null);
    setFaceUnlockState(false);
    setAutoWipeState(false);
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

  const setLanguageChoice = useCallback(async (choice: LanguageChoice) => {
    // The table is switched before the state, so the render this causes
    // already reads the new language.
    setActiveLanguage(resolveLanguage(choice));
    setLanguageChoiceState(choice);
    await (choice === 'system'
      ? SecureStore.deleteItemAsync(LANGUAGE_PREF_KEY)
      : SecureStore.setItemAsync(LANGUAGE_PREF_KEY, choice)
    ).catch(() => undefined);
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
    if (phrase === null) throw new Error(t('Wallet is locked.'));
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
      languageChoice,
      language: resolveLanguage(languageChoice),
      setLanguageChoice,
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
      languageChoice,
      setLanguageChoice,
      setHideBalances,
      withPhrase,
      retryLoad,
    ],
  );

  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

export function useWallet(): WalletContextValue {
  const value = useContext(WalletContext);
  if (value === null) throw new Error(t('useWallet must be used inside a WalletProvider.'));
  return value;
}
