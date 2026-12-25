import * as SecureStore from 'expo-secure-store';
import {
  HDNodeWallet,
  Mnemonic,
  decryptKeystoreJson,
  encryptKeystoreJson,
  isKeystoreJson,
} from 'ethers';

import { deriveAddresses, mnemonicEntropy, paths, type DerivedAddresses } from './derivation';
import { normalizeMnemonic } from './mnemonic';

const KEYSTORE_KEY = 'ninjawallet.keystore.v1';
/**
 * Facts about the stored wallet that are not secret and must be readable
 * without unlocking anything. Kept apart from the keystore because a keystore
 * saved behind biometrics cannot even be checked for existence without the
 * system asking for a face — which used to happen at launch, before any
 * screen, and a cancelled prompt read as "secure storage is unavailable".
 */
const META_KEY = 'ninjawallet.meta.v1';
/**
 * Wrong-passcode count and the time before which no attempt is tried. Kept in
 * the keychain, not in memory, so killing the app does not reset the count.
 */
const THROTTLE_KEY = 'ninjawallet.unlock.v1';
/**
 * The passcode, stored behind the device's biometric check, so Face ID or a
 * fingerprint can unlock the wallet without typing it. The system only hands
 * it over after a successful check, and iOS discards it when the enrolled
 * biometrics change. Present only when the owner switched this on.
 */
const QUICK_UNLOCK_KEY = 'ninjawallet.quickunlock.v1';

export interface WalletMeta {
  /**
   * Whether Face ID / fingerprint unlock is really set up. This records what
   * happened, not what was asked for: the request can fail, and the security
   * screen must not claim something that is not there.
   */
  biometricGate: boolean;
  /**
   * False on a wallet saved by an older build, where biometrics guarded the
   * keystore itself and the passcode was still typed every time. Such a
   * wallet is moved to quick unlock after its next passcode unlock.
   */
  quickUnlock: boolean;
  /**
   * Erase the wallet from this device after {@link WIPE_AFTER} wrong
   * passcodes in a row. Off unless the owner switched it on.
   */
  autoWipe: boolean;
}

/**
 * scrypt work factor for the PIN-derived key.
 *
 * ethers defaults to N=2^18, which takes minutes in JavaScript on a phone. We
 * lower it to 2^15 (~0.3s on a mid-range device) and lean on the fact that the
 * ciphertext lives in hardware-backed storage (iOS Keychain / Android Keystore),
 * so an attacker needs physical access AND a compromised device before the work
 * factor matters at all. Users who want a stronger offline margin should choose
 * a passphrase rather than a 6-digit PIN — see MIN_PASSCODE_LENGTH.
 */
const SCRYPT_N = 1 << 15;

/** Shortest passcode we accept. Six digits matches the phone-unlock habit. */
export const MIN_PASSCODE_LENGTH = 6;

export interface UnlockedWallet {
  /** The recovery phrase. Hold it only as long as the session needs it. */
  phrase: string;
  addresses: DerivedAddresses;
}

export class WrongPasscodeError extends Error {
  /**
   * Attempts left before the wallet erases itself, when auto-wipe is on;
   * null when it is off.
   */
  constructor(readonly attemptsLeft: number | null = null) {
    super(
      attemptsLeft === null
        ? 'Wrong passcode.'
        : `Wrong passcode. ${attemptsLeft} ${attemptsLeft === 1 ? 'attempt' : 'attempts'} left before this wallet is erased.`,
    );
    this.name = 'WrongPasscodeError';
  }
}

export class NoWalletError extends Error {
  constructor() {
    super(
      'The encrypted key is not on this device. If Face ID or fingerprint enrolment changed, ' +
        'the system discards keys that were locked to it. Erase the wallet and restore it ' +
        'from your recovery phrase.',
    );
    this.name = 'NoWalletError';
  }
}

/** Reads the wallet's metadata. Null when none was written. */
export async function readWalletMeta(): Promise<WalletMeta | null> {
  const raw = await SecureStore.getItemAsync(META_KEY);
  if (raw === null) return null;
  try {
    const parsed = JSON.parse(raw) as {
      biometricGate?: unknown;
      quickUnlock?: unknown;
      autoWipe?: unknown;
    } | null;
    return {
      biometricGate: parsed?.biometricGate === true,
      quickUnlock: parsed?.quickUnlock === true,
      autoWipe: parsed?.autoWipe === true,
    };
  } catch {
    // Unreadable metadata still means a wallet was saved; assume no gate, the
    // claim that cannot overstate the protection.
    return { biometricGate: false, quickUnlock: false, autoWipe: false };
  }
}

/** True when this device holds an encrypted wallet. */
export async function hasWallet(): Promise<boolean> {
  if ((await readWalletMeta()) !== null) return true;
  // A wallet saved before the metadata existed: fall back to the keystore.
  return (await SecureStore.getItemAsync(KEYSTORE_KEY)) !== null;
}

export interface SavedWallet {
  addresses: DerivedAddresses;
  /** Whether the biometric gate is really in place — see {@link WalletMeta}. */
  biometricGate: boolean;
}

export interface SaveOptions {
  /**
   * Set up Face ID / fingerprint unlock. Needs biometrics enrolled on the
   * device; when that fails the wallet is still saved, passcode-only.
   */
  requireAuthentication?: boolean;
  /** Progress callback for the scrypt run, 0…1. */
  onProgress?: (fraction: number) => void;
}

let saving = false;

/**
 * Only a device without a wallet may finish onboarding. A stale form or
 * second tap must never replace a wallet that has just been saved.
 */
export async function saveWallet(
  phrase: string,
  passcode: string,
  options: SaveOptions = {},
): Promise<SavedWallet> {
  if (saving) throw new Error('Wallet setup is already in progress.');
  saving = true;
  try {
    if (await hasWallet()) {
      throw new Error('This device already has a wallet. Reopen Ninja Wallet to unlock it.');
    }
    return await saveNewWallet(phrase, passcode, options);
  } finally {
    saving = false;
  }
}

async function saveNewWallet(
  phrase: string,
  passcode: string,
  options: SaveOptions,
): Promise<SavedWallet> {
  const normalized = normalizeMnemonic(phrase);
  assertPasscode(passcode);

  if (!Mnemonic.isValidMnemonic(normalized)) {
    throw new Error('Refusing to store an invalid recovery phrase.');
  }

  const addresses = deriveAddresses(normalized);
  const account = HDNodeWallet.fromPhrase(normalized, undefined, paths.evm(0));

  const json = await encryptKeystoreJson(
    {
      address: account.address,
      privateKey: account.privateKey,
      mnemonic: {
        entropy: mnemonicEntropy(normalized),
        path: paths.evm(0),
        locale: 'en',
      },
    },
    passcode,
    { scrypt: { N: SCRYPT_N }, progressCallback: options.onProgress },
  );

  // The keystore itself is never behind biometrics: the passcode always
  // opens it, so a changed fingerprint or a broken sensor cannot lock the
  // owner out of their own wallet.
  await SecureStore.setItemAsync(KEYSTORE_KEY, json, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    requireAuthentication: false,
  });

  // Quick unlock is best-effort: enrolment can change between the check and
  // the write, and some builds cannot use it at all. Recording the outcome
  // keeps the app honest about it.
  await SecureStore.deleteItemAsync(QUICK_UNLOCK_KEY).catch(() => undefined);
  const biometricGate =
    options.requireAuthentication === true ? await storeQuickUnlock(passcode) : false;
  try {
    await writeMeta({ biometricGate, quickUnlock: biometricGate, autoWipe: false });
    return { addresses, biometricGate };
  } catch {
    // The encrypted wallet is already saved. Without a marker the next launch
    // detects it via hasWallet() and offers passcode unlock only.
    if (biometricGate) await SecureStore.deleteItemAsync(QUICK_UNLOCK_KEY);
    return { addresses, biometricGate: false };
  }
}

async function writeMeta(meta: WalletMeta): Promise<void> {
  await SecureStore.setItemAsync(META_KEY, JSON.stringify(meta), {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}

/** Changes some of the recorded facts and keeps the rest. */
async function updateMeta(patch: Partial<WalletMeta>): Promise<void> {
  const current = (await readWalletMeta()) ?? {
    biometricGate: false,
    quickUnlock: false,
    autoWipe: false,
  };
  await writeMeta({ ...current, ...patch });
}

/** Wrong passcodes in a row after which an auto-wipe wallet erases itself. */
export const WIPE_AFTER = 10;

/**
 * Switches "erase after ten wrong passcodes" on or off. The wallet stays
 * recoverable from the recovery phrase; only this device's copy is erased.
 */
export async function setAutoWipe(enabled: boolean): Promise<void> {
  await updateMeta({ autoWipe: enabled });
}

/** Thrown by the unlock that erased the wallet: the tenth wrong passcode. */
export class WalletWipedError extends Error {
  constructor() {
    super('Too many wrong passcodes. The wallet was erased from this device.');
    this.name = 'WalletWipedError';
  }
}

/** Puts the passcode behind the biometric check. False when the device refuses. */
async function storeQuickUnlock(passcode: string): Promise<boolean> {
  try {
    await SecureStore.setItemAsync(QUICK_UNLOCK_KEY, passcode, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
      requireAuthentication: true,
    });
    return true;
  } catch {
    return false;
  }
}

/** Thrown when Face ID unlock is not set up, was cancelled, or was invalidated. */
export class QuickUnlockUnavailableError extends Error {
  constructor() {
    super('Face ID unlock is not available. Enter your passcode.');
    this.name = 'QuickUnlockUnavailableError';
  }
}

/**
 * Unlocks with Face ID / fingerprint: the system checks the biometric, hands
 * back the stored passcode, and the normal unlock runs with it — the same
 * path, the same wrong-passcode accounting.
 */
export async function unlockWithBiometrics(
  now: () => number = Date.now,
): Promise<UnlockedWallet> {
  let passcode: string | null;
  try {
    passcode = await SecureStore.getItemAsync(QUICK_UNLOCK_KEY, {
      requireAuthentication: true,
      authenticationPrompt: 'Unlock Ninja Wallet',
    });
  } catch {
    // Cancelled, failed, or the enrolled biometrics changed.
    throw new QuickUnlockUnavailableError();
  }
  if (passcode === null) throw new QuickUnlockUnavailableError();
  return unlockWallet(passcode, undefined, now);
}

/**
 * Switches Face ID unlock on or off. Turning it on needs the passcode, which
 * is verified first: a wrong one must never be stored as the key to the
 * wallet. Returns whether it is on afterwards.
 */
export async function setQuickUnlock(enabled: boolean, passcode?: string): Promise<boolean> {
  if (!enabled) {
    await SecureStore.deleteItemAsync(QUICK_UNLOCK_KEY);
    await updateMeta({ biometricGate: false, quickUnlock: false });
    return false;
  }
  if (passcode === undefined) throw new Error('The passcode is needed to turn this on.');
  await unlockWallet(passcode);
  const stored = await storeQuickUnlock(passcode);
  await updateMeta({ biometricGate: stored, quickUnlock: stored });
  return stored;
}

/**
 * A wallet from an older build kept its keystore behind the biometric check
 * and still asked for the passcode. After a passcode unlock it is moved to
 * quick unlock, which is what its owner asked for when switching Face ID on.
 */
async function migrateLegacyGate(json: string, passcode: string): Promise<void> {
  const meta = await readWalletMeta();
  if (meta === null || !meta.biometricGate || meta.quickUnlock) return;
  await SecureStore.setItemAsync(KEYSTORE_KEY, json, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    requireAuthentication: false,
  });
  const stored = await storeQuickUnlock(passcode);
  await updateMeta({ biometricGate: stored, quickUnlock: stored });
}

/** Wrong passcodes allowed before attempts are spaced out. */
export const FREE_ATTEMPTS = 5;

/**
 * How long to wait after the given number of wrong passcodes. A six-digit PIN
 * has a million values; without a wait, someone holding the phone could try
 * them all in days. With it, the fifth miss costs 30 seconds and every miss
 * from the ninth on costs an hour.
 */
export function lockoutAfter(failures: number): number {
  if (failures < FREE_ATTEMPTS) return 0;
  const steps = [30_000, 60_000, 5 * 60_000, 15 * 60_000];
  return steps[failures - FREE_ATTEMPTS] ?? 60 * 60_000;
}

interface Throttle {
  failures: number;
  /** When the last wrong passcode was entered, ms since the epoch. */
  at: number;
}

/** Thrown instead of trying a passcode while a wait is running. */
export class LockedOutError extends Error {
  constructor(readonly until: number) {
    super('Too many wrong passcodes.');
    this.name = 'LockedOutError';
  }
}

async function readThrottle(): Promise<Throttle> {
  const raw = await SecureStore.getItemAsync(THROTTLE_KEY);
  if (raw === null) return { failures: 0, at: 0 };
  try {
    const parsed = JSON.parse(raw) as Partial<Throttle>;
    const failures = Number(parsed.failures);
    const at = Number(parsed.at);
    if (Number.isInteger(failures) && failures >= 0 && Number.isFinite(at)) {
      return { failures, at };
    }
  } catch {
    // Fall through: an unreadable record must not hand out a fresh set of
    // free attempts, so the next miss is already one that costs a wait.
  }
  return { failures: FREE_ATTEMPTS, at: 0 };
}

/**
 * When the next passcode may be tried, or null if it may be tried now. A clock
 * set back before the last miss restarts the wait rather than ending it.
 */
export async function readLockout(now: number = Date.now()): Promise<number | null> {
  const { failures, at } = await readThrottle();
  const wait = lockoutAfter(failures);
  if (wait === 0) return null;
  const from = now < at ? now : at;
  const until = from + wait;
  return now < until ? until : null;
}

/**
 * Decrypts the stored wallet. Throws {@link WrongPasscodeError} on a bad
 * passcode and {@link NoWalletError} when nothing is stored.
 */
/**
 * Attempts run one at a time. Each one checks the wait, spends ~0.3s in
 * scrypt, then records a miss; run side by side, every attempt would pass the
 * check before any miss was recorded and the wait would stop nothing.
 */
let attempts: Promise<unknown> = Promise.resolve();

export function unlockWallet(
  passcode: string,
  onProgress?: (fraction: number) => void,
  now: () => number = Date.now,
): Promise<UnlockedWallet> {
  const run = attempts.then(() => tryUnlock(passcode, onProgress, now));
  attempts = run.catch(() => undefined);
  return run;
}

async function tryUnlock(
  passcode: string,
  onProgress: ((fraction: number) => void) | undefined,
  now: () => number,
): Promise<UnlockedWallet> {
  const until = await readLockout(now());
  if (until !== null) throw new LockedOutError(until);

  const json = await SecureStore.getItemAsync(KEYSTORE_KEY);
  if (json === null) throw new NoWalletError();
  if (!isKeystoreJson(json)) {
    throw new Error('Stored wallet is corrupt. Restore from your recovery phrase.');
  }

  let account;
  try {
    account = await decryptKeystoreJson(json, passcode, onProgress);
  } catch (error) {
    // ethers reports a bad password as an "invalid password" error; anything
    // else is a real fault we should not mask as a typo.
    if (isInvalidPasswordError(error)) {
      const { failures } = await readThrottle();
      await SecureStore.setItemAsync(
        THROTTLE_KEY,
        JSON.stringify({ failures: failures + 1, at: now() }),
        { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY },
      );
      const meta = await readWalletMeta();
      if (meta?.autoWipe === true) {
        if (failures + 1 >= WIPE_AFTER) {
          await deleteWallet();
          throw new WalletWipedError();
        }
        throw new WrongPasscodeError(WIPE_AFTER - (failures + 1));
      }
      throw new WrongPasscodeError();
    }
    throw error;
  }
  await SecureStore.deleteItemAsync(THROTTLE_KEY).catch(() => undefined);
  await migrateLegacyGate(json, passcode).catch(() => undefined);

  // decryptKeystoreJson hands back a KeystoreAccount, which carries the
  // mnemonic as entropy rather than words — rebuild the phrase from it.
  const entropy = account.mnemonic?.entropy;
  if (entropy === undefined) {
    throw new Error('Stored wallet has no recovery phrase attached.');
  }

  const phrase = Mnemonic.fromEntropy(entropy).phrase;
  return { phrase, addresses: deriveAddresses(phrase) };
}

/**
 * Wipes the wallet from this device. Irreversible without the recovery phrase —
 * the caller is responsible for warning the user first.
 */
export async function deleteWallet(): Promise<void> {
  // The key first: if the second delete fails, what is left is a marker with
  // no key behind it, never a key with no marker.
  await SecureStore.deleteItemAsync(KEYSTORE_KEY);
  await SecureStore.deleteItemAsync(META_KEY);
  await SecureStore.deleteItemAsync(THROTTLE_KEY);
  await SecureStore.deleteItemAsync(QUICK_UNLOCK_KEY);
}

function assertPasscode(passcode: string): void {
  if (passcode.length < MIN_PASSCODE_LENGTH) {
    throw new Error(`Passcode must be at least ${MIN_PASSCODE_LENGTH} characters.`);
  }
}

function isInvalidPasswordError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /incorrect password|invalid password/i.test(message);
}
