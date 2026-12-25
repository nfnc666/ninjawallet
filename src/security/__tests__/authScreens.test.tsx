import React from 'react';
import { Alert } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';
import { Mnemonic } from 'ethers';

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn() };
const mockWallet = {
  createWallet: jest.fn(),
  unlock: jest.fn(),
  unlockWithFace: jest.fn(),
  faceUnlock: false,
  forgetWallet: jest.fn(),
  setFaceUnlock: jest.fn(),
  setAutoWipe: jest.fn(),
};
const mockPick = jest.fn();
const mockReveal = jest.fn();
const mockProtect = jest.fn();

jest.mock('expo-router', () => ({
  get router() { return mockRouter; },
  useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]),
}));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('expo-local-authentication', () => ({
  hasHardwareAsync: async () => { throw new Error('Unavailable'); },
  isEnrolledAsync: async () => false,
}));
jest.mock('@/wallet/WalletContext', () => ({ useWallet: () => mockWallet }));
jest.mock('@/wallet/mnemonic', () => ({
  ...jest.requireActual('@/wallet/mnemonic'),
  pickVerificationIndices: () => mockPick(),
}));
jest.mock('@/wallet/keystore', () => ({
  ...jest.requireActual('@/wallet/keystore'),
  readLockout: async () => null,
  unlockWallet: () => mockReveal(),
}));
jest.mock('../useSecretOnScreen', () => ({
  useSecretOnScreen: (visible: boolean) => mockProtect(visible),
}));

/* eslint-disable import/first */
import { clearDraftPhrase, getReadyDraft, setDraftPhrase } from '@/wallet/onboardingDraft';
import { Button, TextField } from '@/components';
import Verify from '../../../app/(onboarding)/verify';
import Restore from '../../../app/(onboarding)/restore';
import Passcode from '../../../app/(onboarding)/passcode';
import Unlock from '../../../app/(onboarding)/unlock';
import Security from '../../../app/security';
/* eslint-enable import/first */

let tree: TestRenderer.ReactTestRenderer;

async function show(Screen: React.ComponentType) {
  await act(async () => {
    tree = TestRenderer.create(<Screen />);
  });
}

function button(label: string) {
  return tree.root.findAllByType(Button).find((node) => node.props.label === label)!.props;
}

jest.useFakeTimers();
beforeEach(() => {
  jest.clearAllMocks();
  mockPick.mockResolvedValue([0, 1, 2]);
});
afterEach(() => {
  act(() => tree.unmount());
  clearDraftPhrase();
  jest.restoreAllMocks();
  jest.clearAllTimers();
});

describe('Setup and restoration', () => {
  it('does not allow the passcode step before backup verification', async () => {
    setDraftPhrase('unverified fixture', 'backup');
    await show(Passcode);
    expect(mockRouter.replace).toHaveBeenCalledWith('/(onboarding)/welcome');
    expect(mockWallet.createWallet).not.toHaveBeenCalled();
  });

  it('recovers from a failed quiz and terminates with repeated words', async () => {
    const fixture = Mnemonic.fromEntropy(new Uint8Array(16)).phrase;
    setDraftPhrase(fixture, 'backup');
    mockPick.mockRejectedValueOnce(new Error('Unavailable'));
    await show(Verify);
    await act(async () => { button('Try again').onPress(); });
    for (let i = 0; i < 3; i++) {
      expect(getReadyDraft()).toBeNull();
      const word = tree.root.findByProps({ accessibilityLabel: fixture.split(' ')[i] });
      act(() => { word.props.onPress(); });
    }
    expect(getReadyDraft()?.stage).toBe('verified');
    expect(mockRouter.push).toHaveBeenCalledWith('/(onboarding)/passcode');
  });

  it.each([16, 32])('restores a %i-byte test vector without biometric hardware', async (length) => {
    const fixture = Mnemonic.fromEntropy(new Uint8Array(length)).phrase;
    await show(Restore);
    expect(mockProtect).toHaveBeenCalledWith(true);
    const input = tree.root.findByType(TextField);
    act(() => input.props.onChangeText(fixture.toUpperCase().split(' ').join('  \n')));
    act(() => button('Continue').onPress());
    expect(getReadyDraft()?.stage).toBe('restore');
    expect(mockRouter.push).toHaveBeenCalledWith('/(onboarding)/passcode');
    act(() => tree.unmount());
    await show(Passcode);
    const [first, second] = tree.root.findAllByType(TextField);
    act(() => first!.props.onChangeText('test code'));
    expect(button('Restore wallet').disabled).toBe(true);
    act(() => second!.props.onChangeText('test code'));
    mockWallet.createWallet.mockResolvedValue({ biometricGate: false });
    const submit = button('Restore wallet').onPress;
    await act(async () => { await Promise.all([submit(), submit()]); });
    expect(mockWallet.createWallet).toHaveBeenCalledTimes(1);
    expect(mockWallet.createWallet).toHaveBeenCalledWith(fixture, 'test code', {
      requireAuthentication: false,
    });
    expect(getReadyDraft()).toBeNull();
  });

  it('rejects an invalid phrase with the right word count', async () => {
    await show(Restore);
    act(() => tree.root.findByType(TextField).props.onChangeText('invalid '.repeat(12)));
    act(() => button('Continue').onPress());
    expect(tree.root.findByType(TextField).props.error).toMatch(/checksum/);
    expect(getReadyDraft()).toBeNull();
    expect(mockRouter.push).not.toHaveBeenCalled();
  });
});

describe('Unlock and recovery', () => {
  it('ignores an empty return and counts a simultaneous submit only once', async () => {
    await show(Unlock);
    const input = tree.root.findByType(TextField);
    act(() => input.props.onSubmitEditing());
    expect(mockWallet.unlock).not.toHaveBeenCalled();
    act(() => input.props.onChangeText('test code'));
    await act(async () => {
      await Promise.all([input.props.onSubmitEditing(), button('Unlock').onPress()]);
    });
    expect(mockWallet.unlock).toHaveBeenCalledTimes(1);
  });

  it('keeps the wallet in place until explicit confirmation and reports storage failure', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    mockWallet.forgetWallet.mockRejectedValueOnce(new Error('Unavailable'));
    await show(Unlock);
    act(() => button('Forgot your passcode?').onPress());
    const confirm = () => alert.mock.calls.at(-1)?.[2]?.find((item) => item.style === 'destructive');
    act(() => { confirm()?.onPress?.(); });
    expect(mockWallet.forgetWallet).not.toHaveBeenCalled();
    await act(async () => { await confirm()?.onPress?.(); });
    expect(alert.mock.calls.at(-1)?.[0]).toMatch(/could not finish erasing/i);
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('does not reveal words from a request that finished after closing the card', async () => {
    await show(Security);
    const toggle = () => tree.root.findByProps({ accessibilityLabel: 'Recovery phrase' }).props.onPress();
    act(toggle);
    act(() => tree.root.findByType(TextField).props.onChangeText('test code'));
    mockReveal.mockResolvedValue({ phrase: 'fixture' });
    await act(async () => {
      const pending = button('Show phrase').onPress();
      toggle();
      await pending;
    });
    act(toggle);
    expect(tree.root.findByType(TextField).props.value).toBe('');
    expect(mockProtect).not.toHaveBeenCalledWith(true);
  });
});
