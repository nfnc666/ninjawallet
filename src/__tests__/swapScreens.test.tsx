import React from 'react';
import { Linking } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';

import { NETWORKS } from '@/wallet/networks';
import { findToken } from '@/wallet/tokens';
import Swap from '../../app/(wallet)/swap';
import Buy from '../../app/buy';
import Stake from '../../app/stake';

const mockParams: { sell?: string; request?: string } = {};
const mockWallet = {
  network: NETWORKS.ethereum,
  addresses: { evm: '0x9858EfFD232B4033E47d90003D41EC34EcaEda94' },
  currency: 'usd',
  hideBalances: false,
  withPhrase: jest.fn((use: (phrase: string) => unknown) => use('unused')),
};
const mockConfigured = jest.fn();
const mockQuote = jest.fn();
const mockSubmit = jest.fn();
const mockOpen = jest.spyOn(Linking, 'openURL');
const mockPush = jest.fn();
const mockCopy = jest.fn();

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockParams,
  router: { push: (route: string) => mockPush(route) },
}));
jest.mock('expo-clipboard', () => ({ setStringAsync: (value: string) => mockCopy(value) }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('@/wallet/WalletContext', () => ({ useWallet: () => mockWallet }));
jest.mock('@/wallet/useBalance', () => ({ useBalance: () => ({ value: 1234000000000000000n }) }));
jest.mock('@/wallet/useTokenBalances', () => ({
  useTokenBalances: () => ({ balances: { USDC: 5678000n } }),
}));
jest.mock('@/wallet/usePrices', () => ({ usePrices: () => ({ prices: { ETH: 2_000 } }) }));
jest.mock('@/wallet/swap', () => ({
  ...jest.requireActual('@/wallet/swap'),
  isSwapConfigured: () => mockConfigured(),
  fetchSwapQuote: (args: unknown) => mockQuote(args),
  reviewSwap: async (quote: unknown) => ({ quote, fee: { maxFee: 100000000000n } }),
  submitSwapStep: (args: unknown) => mockSubmit(args),
}));

let tree: TestRenderer.ReactTestRenderer;
const mount = (Screen: React.ComponentType) => {
  act(() => { tree = TestRenderer.create(<Screen />); });
};
const button = (label: string) => tree.root.findByProps({ label }).props;
const field = (accessibilityLabel: string) => tree.root.findByProps({ accessibilityLabel }).props;
const content = () => tree.root.findAllByType('Text' as never)
  .map((node) => node.children.join('')).join(' | ');

function quote() {
  return {
    sellToken: findToken('ethereum', 'ETH'),
    buyToken: findToken('ethereum', 'USDC'),
    sellAmount: 1000000000000000000n,
    buyAmount: 1000000n,
    minBuyAmount: 990000n,
    rate: 1,
    allowanceTarget: null,
    allowanceShortfall: null,
    expiresAt: Date.now() + 30_000,
  };
}

jest.useFakeTimers();
beforeEach(() => {
  jest.clearAllMocks();
  mockWallet.network = NETWORKS.ethereum;
  mockWallet.hideBalances = false;
  delete mockParams.sell;
  delete mockParams.request;
  mockOpen.mockResolvedValue(true);
  mockConfigured.mockReturnValue(true);
  mockQuote.mockResolvedValue(quote());
  mockSubmit.mockResolvedValue({ hash: 'test-transaction' });
});
afterEach(() => {
  act(() => {
    tree?.unmount();
    jest.clearAllTimers();
  });
});

it('shows working alternatives on testnet or when swapping is not configured', () => {
  mockConfigured.mockReturnValue(false);
  mount(Swap);
  act(() => button('View markets').onPress());
  expect(mockPush).toHaveBeenCalledWith('/market');
  mockWallet.network = NETWORKS.sepolia;
  act(() => tree.update(<Swap />));
  act(() => button('View networks').onPress());
  expect(mockPush).toHaveBeenCalledWith('/network');
  expect(mockQuote).not.toHaveBeenCalled();
});

it('prefills the selected sell token, protects hidden balances and clears stale amounts', () => {
  mockParams.sell = 'USDC';
  mockWallet.hideBalances = true;
  mount(Swap);
  expect(content()).toContain('Available •••••• USDC');
  expect(content()).not.toContain('5.678');
  act(() => field('From amount').onChangeText('0.0000001'));
  expect(button('Get quote').disabled).toBe(true);
  act(() => field('Swap direction').onPress());
  expect(field('From amount').value).toBe('');
  expect(content()).toContain('Available •••••• ETH');
  mockParams.request = 'new-request';
  mockWallet.hideBalances = false;
  act(() => tree.update(<Swap />));
  expect(content()).toContain('Available 5.678 USDC');
});

it('keeps the pair and amount fixed during pricing and retires expired quotes', async () => {
  let resolve!: (data: unknown) => void;
  mockQuote.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
  mount(Swap);
  act(() => field('From amount').onChangeText('1'));
  act(() => { void button('Get quote').onPress(); });
  expect(field('From amount').editable).toBe(false);
  expect(field('Swap direction').disabled).toBe(true);
  expect(field('From token: ETH').disabled).toBe(true);
  await act(async () => { resolve(quote()); });
  expect(content()).toContain('0.99 USDC');
  expect(content()).toContain('0.0000001 ETH');
  act(() => { jest.advanceTimersByTime(30_001); });
  expect(content()).toMatch(/Quote expired/);
  expect(button('Get quote').disabled).toBe(false);
  expect(mockSubmit).not.toHaveBeenCalled();
});

it('handles a double tap as one submission and labels the result as pending', async () => {
  mount(Swap);
  act(() => field('From amount').onChangeText('1'));
  await act(async () => { await button('Get quote').onPress(); });
  const submit = button('Confirm swap').onPress;
  await act(async () => { await Promise.all([submit(), submit()]); });
  expect(mockSubmit).toHaveBeenCalledTimes(1);
  expect(content()).toContain('Waiting for confirmation on Ethereum');
});

it('requires another confirmation after the separate approval has landed', async () => {
  mockParams.sell = 'USDC';
  const sale = {
    ...quote(),
    sellToken: findToken('ethereum', 'USDC'),
    buyToken: findToken('ethereum', 'ETH'),
    sellAmount: 1000000n,
  };
  mockQuote.mockResolvedValueOnce({ ...sale, allowanceTarget: 'mock', allowanceShortfall: 1n })
    .mockResolvedValueOnce(sale);
  mockSubmit.mockResolvedValueOnce({ hash: 'approval', wait: async () => ({ status: 1 }) });
  mount(Swap);
  act(() => field('From amount').onChangeText('1'));
  await act(async () => { await button('Get quote').onPress(); });
  await act(async () => { await button('Approve USDC').onPress(); });
  expect(mockQuote).toHaveBeenCalledTimes(2);
  expect(mockSubmit).toHaveBeenCalledTimes(1);
  expect(button('Confirm swap').disabled).toBe(false);
});

it('requires separate confirmations for a reset, an approval and the swap', async () => {
  mockParams.sell = 'USDC';
  const sale = {
    ...quote(), sellToken: findToken('ethereum', 'USDC'), buyToken: findToken('ethereum', 'ETH'),
    sellAmount: 1000000n,
  };
  const approval = { ...sale, allowanceTarget: 'mock', allowanceShortfall: 1n };
  mockQuote.mockResolvedValueOnce({ ...approval, resetAllowance: true })
    .mockResolvedValueOnce(approval).mockResolvedValueOnce(sale);
  mockSubmit.mockResolvedValue({ hash: 'test', wait: async () => ({ status: 1 }) });
  mount(Swap);
  act(() => field('From amount').onChangeText('1'));
  await act(async () => { await button('Get quote').onPress(); });
  expect(mockSubmit).not.toHaveBeenCalled();
  await act(async () => { await button('Clear allowance').onPress(); });
  expect(mockSubmit).toHaveBeenCalledTimes(1);
  await act(async () => { await button('Approve USDC').onPress(); });
  expect(mockSubmit).toHaveBeenCalledTimes(2);
  expect(button('Confirm swap').disabled).toBe(false);
});

it('blocks invalid fiat amounts and opens the public provider without disclosing wallet data', async () => {
  mount(Buy);
  act(() => field('Amount in USD').onChangeText('1.2.3'));
  expect(button('Buy on Transak').disabled).toBe(true);
  await act(async () => { await button('Buy on Transak').onPress(); });
  expect(mockOpen).not.toHaveBeenCalled();
  act(() => field('Amount in USD').onChangeText('150'));
  mockOpen.mockRejectedValueOnce(new Error('no browser'));
  await act(async () => { await button('Buy on Transak').onPress(); });
  expect(mockOpen).toHaveBeenCalledWith('https://transak.com/buy/eth');
  expect(mockCopy).not.toHaveBeenCalled();
  expect(content()).toContain('Could not open the provider');
  mockCopy.mockResolvedValueOnce(true);
  await act(async () => { await button('Copy address').onPress(); });
  expect(mockCopy).toHaveBeenCalledWith(mockWallet.addresses.evm);
});

it('shows Ethereum staking as a guide even on Polygon and recovers from failed links', async () => {
  mockWallet.network = NETWORKS.polygon;
  mount(Stake);
  expect(content()).toContain('Your wallet is on Polygon');
  mockOpen.mockRejectedValueOnce(new Error('no browser'));
  await act(async () => { field('Liquid staking on ethereum.org').onPress(); });
  expect(content()).toContain('https://ethereum.org/en/staking/pools/');
});
