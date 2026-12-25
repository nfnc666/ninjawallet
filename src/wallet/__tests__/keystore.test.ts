/**
 * The keystore: where the recovery phrase is encrypted and kept. Runs the real
 * scrypt and AES against an in-memory stand-in for the device keychain.
 */
const mockStore = {
  items: new Map<string, string>(),
  /** Options each key was last written with. */
  options: new Map<string, { requireAuthentication?: boolean } | undefined>(),
  /** When true, a write that asks for biometrics is refused. */
  refuseBiometrics: false,
  /** When true, a read that needs the biometric check fails, as a cancel does. */
  faceFails: false,
  refuseMetadata: false,
  reads: [] as string[],
  deletes: [] as string[],
};

jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'whenUnlockedThisDeviceOnly',
  getItemAsync: jest.fn(async (key: string, options?: { requireAuthentication?: boolean }) => {
    mockStore.reads.push(key);
    if (options?.requireAuthentication === true && mockStore.faceFails) {
      throw new Error('User canceled the authentication');
    }
    return mockStore.items.get(key) ?? null;
  }),
  setItemAsync: jest.fn(
    async (key: string, value: string, options?: { requireAuthentication?: boolean }) => {
      if (key === META && mockStore.refuseMetadata) throw new Error('Metadata unavailable');
      if (options?.requireAuthentication === true && mockStore.refuseBiometrics) {
        throw new Error('Biometrics are not available');
      }
      mockStore.items.set(key, value);
      mockStore.options.set(key, options);
    },
  ),
  deleteItemAsync: jest.fn(async (key: string) => {
    mockStore.deletes.push(key);
    mockStore.items.delete(key);
  }),
}));

/* eslint-disable import/first */
import {
  deleteWallet,
  FREE_ATTEMPTS,
  hasWallet,
  LockedOutError,
  lockoutAfter,
  NoWalletError,
  QuickUnlockUnavailableError,
  readLockout,
  readWalletMeta,
  saveWallet,
  setAutoWipe,
  setQuickUnlock,
  unlockWallet,
  unlockWithBiometrics,
  WalletWipedError,
  WIPE_AFTER,
  WrongPasscodeError,
} from '../keystore';
/* eslint-enable import/first */

const PHRASE =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const PASSCODE = 'correct horse';
const KEYSTORE = 'ninjawallet.keystore.v1';
const META = 'ninjawallet.meta.v1';
const THROTTLE = 'ninjawallet.unlock.v1';
const QUICK = 'ninjawallet.quickunlock.v1';

beforeEach(() => {
  mockStore.items.clear();
  mockStore.options.clear();
  mockStore.refuseBiometrics = false;
  mockStore.faceFails = false;
  mockStore.refuseMetadata = false;
  mockStore.reads = [];
  mockStore.deletes = [];
});

// scrypt at the production work factor is slow under Jest.
jest.setTimeout(60_000);

describe('saving and unlocking', () => {
  it('refuses to replace a wallet on a second submission, including a concurrent one', async () => {
    const first = saveWallet(PHRASE, PASSCODE);
    await expect(saveWallet(PHRASE, 'different passcode')).rejects.toThrow(/in progress/);
    await first;
    const saved = mockStore.items.get(KEYSTORE);
    await expect(saveWallet(PHRASE, 'different passcode')).rejects.toThrow(/already has a wallet/);
    expect(mockStore.items.get(KEYSTORE)).toBe(saved);
    mockStore.items.delete(META);
    await expect(saveWallet(PHRASE, 'different passcode')).rejects.toThrow(/already has a wallet/);
    expect(mockStore.items.get(KEYSTORE)).toBe(saved);
  });

  it('keeps a saved wallet usable if writing optional settings fails', async () => {
    mockStore.refuseMetadata = true;
    const saved = await saveWallet(PHRASE, PASSCODE, { requireAuthentication: true });
    expect(saved.biometricGate).toBe(false);
    expect(mockStore.items.has(QUICK)).toBe(false);
    expect(await hasWallet()).toBe(true);
    expect((await unlockWallet(PASSCODE)).addresses).toEqual(saved.addresses);
  });

  it('gives back the same phrase and addresses it was given', async () => {
    const saved = await saveWallet(PHRASE, PASSCODE);
    const unlocked = await unlockWallet(PASSCODE);

    expect(unlocked.phrase).toBe(PHRASE);
    expect(unlocked.addresses).toEqual(saved.addresses);
    // The BIP-44 vector for this phrase: a wrong address here means funds
    // sent to the wallet could not be recovered in any other wallet.
    expect(saved.addresses.evm).toBe('0x9858EfFD232B4033E47d90003D41EC34EcaEda94');
  });

  it('never writes the phrase or the passcode in the clear', async () => {
    await saveWallet(PHRASE, PASSCODE);
    const stored = [...mockStore.items.values()].join('\n');
    expect(stored).not.toContain('abandon');
    expect(stored).not.toContain(PASSCODE);
  });

  it('refuses a wrong passcode, and says that is what it was', async () => {
    await saveWallet(PHRASE, PASSCODE);
    await expect(unlockWallet('not the passcode')).rejects.toBeInstanceOf(WrongPasscodeError);
  });

  it('refuses to store a phrase with a bad checksum', async () => {
    const broken = PHRASE.replace(/about$/, 'abandon');
    await expect(saveWallet(broken, PASSCODE)).rejects.toThrow(/invalid recovery phrase/i);
    expect(mockStore.items.size).toBe(0);
  });

  it('refuses a passcode shorter than the minimum', async () => {
    await expect(saveWallet(PHRASE, '12345')).rejects.toThrow(/at least 6/);
    expect(mockStore.items.size).toBe(0);
  });

  it('normalises the phrase before storing it', async () => {
    await saveWallet(`  ${PHRASE.toUpperCase().replace(/ /g, '   ')} `, PASSCODE);
    expect((await unlockWallet(PASSCODE)).phrase).toBe(PHRASE);
  });

  it('explains a key that has gone missing rather than calling it a typo', async () => {
    await saveWallet(PHRASE, PASSCODE);
    // What iOS does to a biometric-bound key when enrolment changes.
    mockStore.items.delete(KEYSTORE);
    await expect(unlockWallet(PASSCODE)).rejects.toBeInstanceOf(NoWalletError);
  });

  it('refuses a stored blob that is not a keystore', async () => {
    mockStore.items.set(KEYSTORE, 'not json');
    await expect(unlockWallet(PASSCODE)).rejects.toThrow(/corrupt/i);
  });
});

describe('Face ID unlock', () => {
  it('stores the passcode behind biometrics when asked and able', async () => {
    const saved = await saveWallet(PHRASE, PASSCODE, { requireAuthentication: true });
    expect(saved.biometricGate).toBe(true);
    expect(mockStore.options.get(QUICK)?.requireAuthentication).toBe(true);
    expect(await readWalletMeta()).toEqual({ biometricGate: true, quickUnlock: true, autoWipe: false });
  });

  it('never puts the keystore itself behind biometrics', async () => {
    // A changed fingerprint or a broken sensor must not lock the owner out:
    // the passcode always opens the wallet.
    await saveWallet(PHRASE, PASSCODE, { requireAuthentication: true });
    expect(mockStore.options.get(KEYSTORE)?.requireAuthentication).toBe(false);
    mockStore.faceFails = true;
    expect((await unlockWallet(PASSCODE)).phrase).toBe(PHRASE);
  });

  it('unlocks with the biometric check alone', async () => {
    await saveWallet(PHRASE, PASSCODE, { requireAuthentication: true });
    expect((await unlockWithBiometrics()).phrase).toBe(PHRASE);
  });

  it('refuses when the biometric check fails or is cancelled', async () => {
    await saveWallet(PHRASE, PASSCODE, { requireAuthentication: true });
    mockStore.faceFails = true;
    await expect(unlockWithBiometrics()).rejects.toBeInstanceOf(QuickUnlockUnavailableError);
  });

  it('refuses when it was never switched on', async () => {
    await saveWallet(PHRASE, PASSCODE);
    expect(mockStore.items.has(QUICK)).toBe(false);
    await expect(unlockWithBiometrics()).rejects.toBeInstanceOf(QuickUnlockUnavailableError);
  });

  it('records the truth when it could not be set up', async () => {
    // The wallet is still created, but nothing may claim Face ID is on.
    mockStore.refuseBiometrics = true;
    const saved = await saveWallet(PHRASE, PASSCODE, { requireAuthentication: true });

    expect(saved.biometricGate).toBe(false);
    expect(mockStore.items.has(QUICK)).toBe(false);
    expect(await readWalletMeta()).toEqual({ biometricGate: false, quickUnlock: false, autoWipe: false });
    expect((await unlockWallet(PASSCODE)).phrase).toBe(PHRASE);
  });

  it('does not set it up for a wallet that did not ask for it', async () => {
    const saved = await saveWallet(PHRASE, PASSCODE);
    expect(saved.biometricGate).toBe(false);
  });

  it('never puts the metadata itself behind biometrics', async () => {
    await saveWallet(PHRASE, PASSCODE, { requireAuthentication: true });
    expect(mockStore.options.get(META)?.requireAuthentication).toBeUndefined();
  });

  it('reads unparseable metadata as off, never as on', async () => {
    mockStore.items.set(META, '{{{');
    expect(await readWalletMeta()).toEqual({ biometricGate: false, quickUnlock: false, autoWipe: false });
  });

  it('can be switched on later, only with the right passcode', async () => {
    await saveWallet(PHRASE, PASSCODE);
    await expect(setQuickUnlock(true, 'wrong passcode')).rejects.toBeInstanceOf(
      WrongPasscodeError,
    );
    // A wrong passcode must never be stored as the key to the wallet.
    expect(mockStore.items.has(QUICK)).toBe(false);

    expect(await setQuickUnlock(true, PASSCODE)).toBe(true);
    expect((await unlockWithBiometrics()).phrase).toBe(PHRASE);
  }, 30_000);

  it('can be switched off, which removes the stored passcode', async () => {
    await saveWallet(PHRASE, PASSCODE, { requireAuthentication: true });
    expect(await setQuickUnlock(false)).toBe(false);
    expect(mockStore.items.has(QUICK)).toBe(false);
    expect(await readWalletMeta()).toEqual({ biometricGate: false, quickUnlock: false, autoWipe: false });
    await expect(unlockWithBiometrics()).rejects.toBeInstanceOf(QuickUnlockUnavailableError);
  });

  it('moves a wallet from an older build to Face ID unlock after a passcode unlock', async () => {
    await saveWallet(PHRASE, PASSCODE);
    // As an older build left it: Face ID on, but guarding the keystore.
    mockStore.items.set(META, JSON.stringify({ biometricGate: true }));
    await unlockWallet(PASSCODE);
    expect(await readWalletMeta()).toEqual({ biometricGate: true, quickUnlock: true, autoWipe: false });
    expect((await unlockWithBiometrics()).phrase).toBe(PHRASE);
  }, 30_000);
});

describe('hasWallet', () => {
  it('is false on an empty device', async () => {
    expect(await hasWallet()).toBe(false);
  });

  it('answers from the metadata without touching the key', async () => {
    // Reading a biometric-bound key makes the system ask for a face. Launch
    // must be able to tell a wallet exists without triggering that.
    await saveWallet(PHRASE, PASSCODE, { requireAuthentication: true });
    mockStore.reads = [];

    expect(await hasWallet()).toBe(true);
    expect(mockStore.reads).not.toContain(KEYSTORE);
  });

  it('still finds a wallet saved before the metadata existed', async () => {
    await saveWallet(PHRASE, PASSCODE);
    mockStore.items.delete(META);
    expect(await hasWallet()).toBe(true);
  });
});

describe('deleteWallet', () => {
  it('removes the key and the metadata', async () => {
    await saveWallet(PHRASE, PASSCODE);
    await deleteWallet();
    expect(mockStore.items.size).toBe(0);
    expect(await hasWallet()).toBe(false);
  });

  it('deletes the key before the marker', async () => {
    // If the second delete fails, what remains must be a marker with no key,
    // never a key the app no longer knows it has.
    await saveWallet(PHRASE, PASSCODE);
    await deleteWallet();
    expect(mockStore.deletes.slice(-4)).toEqual([KEYSTORE, META, THROTTLE, QUICK]);
  });
});

describe('wrong-passcode throttle', () => {
  const T0 = 1_700_000_000_000;

  async function miss(times: number, at: number) {
    for (let i = 0; i < times; i += 1) {
      await expect(unlockWallet('wrong passcode', undefined, () => at)).rejects.toBeInstanceOf(
        WrongPasscodeError,
      );
    }
  }

  it('spaces attempts out, longer each time', () => {
    expect(lockoutAfter(FREE_ATTEMPTS - 1)).toBe(0);
    expect(lockoutAfter(FREE_ATTEMPTS)).toBe(30_000);
    expect(lockoutAfter(FREE_ATTEMPTS + 3)).toBe(15 * 60_000);
    expect(lockoutAfter(50)).toBe(60 * 60_000);
  });

  it('refuses even the right passcode while a wait runs', async () => {
    await saveWallet(PHRASE, PASSCODE);
    await miss(FREE_ATTEMPTS, T0);
    await expect(unlockWallet(PASSCODE, undefined, () => T0 + 29_000)).rejects.toEqual(
      new LockedOutError(T0 + 30_000),
    );
    const unlocked = await unlockWallet(PASSCODE, undefined, () => T0 + 30_000);
    expect(unlocked.phrase).toBe(PHRASE);
  }, 30_000);

  it('survives a restart, because the count is in the keychain', async () => {
    await saveWallet(PHRASE, PASSCODE);
    await miss(FREE_ATTEMPTS, T0);
    expect(mockStore.items.has(THROTTLE)).toBe(true);
    expect(await readLockout(T0 + 1_000)).toBe(T0 + 30_000);
  }, 30_000);

  it('restarts the wait when the clock is set back', async () => {
    await saveWallet(PHRASE, PASSCODE);
    await miss(FREE_ATTEMPTS, T0);
    expect(await readLockout(T0 - 86_400_000)).toBe(T0 - 86_400_000 + 30_000);
  }, 30_000);

  it('clears the count after the right passcode', async () => {
    await saveWallet(PHRASE, PASSCODE);
    await miss(FREE_ATTEMPTS - 1, T0);
    await unlockWallet(PASSCODE, undefined, () => T0);
    expect(mockStore.items.has(THROTTLE)).toBe(false);
    await miss(FREE_ATTEMPTS - 1, T0);
    expect(await readLockout(T0)).toBeNull();
  }, 30_000);

  it('counts attempts made at the same time, one after another', async () => {
    await saveWallet(PHRASE, PASSCODE);
    const results = await Promise.allSettled(
      Array.from({ length: FREE_ATTEMPTS + 2 }, () =>
        unlockWallet('wrong passcode', undefined, () => T0),
      ),
    );
    const lockedOut = results.filter(
      (result) => result.status === 'rejected' && result.reason instanceof LockedOutError,
    );
    expect(lockedOut).toHaveLength(2);
  }, 30_000);

  it('does not hand out fresh attempts for an unreadable record', async () => {
    await saveWallet(PHRASE, PASSCODE);
    mockStore.items.set(THROTTLE, 'not json');
    await miss(1, T0);
    expect(await readLockout(T0)).not.toBeNull();
  }, 30_000);
});

describe('erase after ten wrong passcodes', () => {
  const T0 = 1_700_000_000_000;
  const HOUR = 60 * 60_000;

  /** One wrong passcode per two hours, so no wait is ever in the way. */
  async function missAt(index: number) {
    return unlockWallet('wrong passcode', undefined, () => T0 + index * 2 * HOUR);
  }

  it('is off unless switched on: ten misses leave the wallet in place', async () => {
    await saveWallet(PHRASE, PASSCODE);
    for (let i = 0; i < WIPE_AFTER + 2; i += 1) {
      await expect(missAt(i)).rejects.toBeInstanceOf(WrongPasscodeError);
    }
    expect(await hasWallet()).toBe(true);
    const unlocked = await unlockWallet(PASSCODE, undefined, () => T0 + 100 * HOUR);
    expect(unlocked.phrase).toBe(PHRASE);
  }, 60_000);

  it('erases everything on the tenth miss when switched on, and counts down to it', async () => {
    await saveWallet(PHRASE, PASSCODE, { requireAuthentication: true });
    await setAutoWipe(true);
    expect((await readWalletMeta())?.autoWipe).toBe(true);

    for (let i = 0; i < WIPE_AFTER - 1; i += 1) {
      const error = await missAt(i).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(WrongPasscodeError);
      expect((error as WrongPasscodeError).attemptsLeft).toBe(WIPE_AFTER - 1 - i);
    }
    expect(await hasWallet()).toBe(true);

    await expect(missAt(WIPE_AFTER)).rejects.toBeInstanceOf(WalletWipedError);
    expect(mockStore.items.size).toBe(0);
    expect(await hasWallet()).toBe(false);
  }, 60_000);

  it('starts the count again after a right passcode', async () => {
    await saveWallet(PHRASE, PASSCODE);
    await setAutoWipe(true);
    for (let i = 0; i < 4; i += 1) await missAt(i).catch(() => undefined);
    await unlockWallet(PASSCODE, undefined, () => T0 + 50 * HOUR);
    const error = await unlockWallet('wrong passcode', undefined, () => T0 + 60 * HOUR).catch(
      (caught: unknown) => caught,
    );
    expect((error as WrongPasscodeError).attemptsLeft).toBe(WIPE_AFTER - 1);
  }, 60_000);

  it('survives changing Face ID: the setting is kept', async () => {
    await saveWallet(PHRASE, PASSCODE);
    await setAutoWipe(true);
    await setQuickUnlock(true, PASSCODE);
    await setQuickUnlock(false);
    expect((await readWalletMeta())?.autoWipe).toBe(true);
  }, 60_000);
});
