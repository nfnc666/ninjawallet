import React from 'react';
import { Text } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';

import { useWallet, WalletProvider, type WalletStatus } from '../WalletContext';
import * as keystore from '../keystore';
import { DEFAULT_NETWORK_ID } from '../networks';
import { setScannedKey, takeScannedKey } from '../scanResult';

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'whenUnlockedThisDeviceOnly',
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const SecureStore = require('expo-secure-store') as {
  getItemAsync: jest.Mock;
  deleteItemAsync: jest.Mock;
};

let wallet: ReturnType<typeof useWallet>;
let tree: TestRenderer.ReactTestRenderer;

afterEach(() => {
  act(() => tree?.unmount());
  jest.restoreAllMocks();
});

/** Renders the provider and reports whatever status it settles on. */
function Probe({ onValue }: { onValue: (value: ReturnType<typeof useWallet>) => void }) {
  const value = useWallet();
  React.useEffect(() => onValue(value), [onValue, value]);
  return <Text>{value.status}</Text>;
}

async function renderProvider(): Promise<WalletStatus[]> {
  const seen: WalletStatus[] = [];
  await act(async () => {
    tree = TestRenderer.create(
      <WalletProvider>
        <Probe onValue={(value) => {
          wallet = value;
          seen.push(value.status);
        }} />
      </WalletProvider>,
    );
  });
  return seen;
}

describe('WalletProvider startup', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('reports no-wallet when secure storage is empty', async () => {
    SecureStore.getItemAsync.mockResolvedValue(null);
    const seen = await renderProvider();
    expect(seen.at(-1)).toBe('no-wallet');
  });

  it('reports locked when a keystore is present', async () => {
    SecureStore.getItemAsync.mockImplementation(async (key: string) =>
      key.includes('keystore') ? '{"version":3}' : null,
    );
    const seen = await renderProvider();
    expect(seen.at(-1)).toBe('locked');
  });

  it('reports error — never no-wallet — when secure storage throws', async () => {
    // The dangerous regression: falling through to 'no-wallet' would walk the
    // user into onboarding, where saving would overwrite an existing keystore.
    SecureStore.getItemAsync.mockRejectedValue(new Error('Keychain unavailable'));
    const seen = await renderProvider();
    expect(seen.at(-1)).toBe('error');
    expect(seen).not.toContain('no-wallet');
  });

  it('starts in loading before storage answers', async () => {
    SecureStore.getItemAsync.mockResolvedValue(null);
    const seen = await renderProvider();
    expect(seen[0]).toBe('loading');
  });

  it.each(['constructor', 'toString', '__proto__'])('ignores an invalid network preference %s', async (saved) => {
    SecureStore.getItemAsync.mockImplementation(async (key: string) =>
      key.includes('network') ? saved : key.includes('meta') ? '{}' : null,
    );
    await renderProvider();
    expect(wallet.network.id).toBe(DEFAULT_NETWORK_ID);
  });

  it('does not start setup while a wallet is locked', async () => {
    const save = jest.spyOn(keystore, 'saveWallet');
    SecureStore.getItemAsync.mockImplementation(async (key: string) =>
      key.includes('meta') ? '{}' : null,
    );
    await renderProvider();
    await expect(wallet.createWallet('test draft', 'test code')).rejects.toThrow(/unavailable/);
    expect(save).not.toHaveBeenCalled();
  });
});

describe('WalletProvider session', () => {
  const demo = { phrase: 'fixture', addresses: { evm: 'evm', bitcoin: 'bitcoin' } };

  beforeEach(async () => {
    SecureStore.getItemAsync.mockImplementation(async (key: string) =>
      key.includes('meta') ? '{"biometricGate":true,"quickUnlock":true}' : null,
    );
    SecureStore.deleteItemAsync.mockResolvedValue(undefined);
    await renderProvider();
  });

  it.each(['biometric', 'passcode'])('ignores a %s result arriving after a new lock', async (method) => {
    jest.spyOn(keystore, 'unlockWithBiometrics').mockResolvedValue(demo);
    jest.spyOn(keystore, 'unlockWallet').mockResolvedValue(demo);
    setScannedKey('fixture');
    await act(async () => {
      const pending = method === 'biometric' ? wallet.unlockWithFace() : wallet.unlock('fixture');
      wallet.lock();
      await expect(pending).rejects.toThrow(/expired/);
    });
    expect(wallet.status).toBe('locked');
    expect(takeScannedKey()).toBeNull();
    expect(wallet.addresses).toBeNull();
    await expect(wallet.withPhrase(async () => true)).rejects.toThrow(/locked/);
  });

  it('drops signing access and addresses even if deletion is interrupted', async () => {
    jest.spyOn(keystore, 'unlockWallet').mockResolvedValue(demo);
    await act(async () => { await wallet.unlock('fixture'); });
    expect(wallet.status).toBe('unlocked');
    expect(wallet.addresses).toEqual(demo.addresses);
    jest.spyOn(keystore, 'deleteWallet').mockRejectedValue(new Error('Interrupted'));
    await act(async () => {
      await expect(wallet.forgetWallet()).rejects.toThrow(/interrupted/i);
    });
    expect(wallet.status).toBe('locked');
    expect(wallet.addresses).toBeNull();
    await expect(wallet.withPhrase(async () => true)).rejects.toThrow(/locked/);
  });

  it('handles auto-erase during biometric unlock too', async () => {
    setScannedKey('fixture');
    jest.spyOn(keystore, 'unlockWithBiometrics').mockRejectedValue(new keystore.WalletWipedError());
    await act(async () => {
      await expect(wallet.unlockWithFace()).rejects.toBeInstanceOf(keystore.WalletWipedError);
    });
    expect(wallet.status).toBe('no-wallet');
    expect(takeScannedKey()).toBeNull();
    expect(wallet.faceUnlock).toBe(false);
    expect(wallet.addresses).toBeNull();
  });
});
