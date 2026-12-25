import React, { useEffect } from 'react';
import { Share } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';

import { NETWORKS } from '@/wallet/networks';
import { parsePaymentCode, evmReceiveCode } from '@/wallet/paymentUri';
import { findToken } from '@/wallet/tokens';
import { setScannedPayment, takeScannedPayment, setScannedKey, takeScannedKey, clearScannedPayment } from '@/wallet/scanResult';

const mockUseEffect = useEffect;
const mockParams = { symbol: 'ETH' };
const mockWallet = {
  status: 'unlocked',
  network: NETWORKS.ethereum,
  addresses: {
    evm: '0x9858EfFD232B4033E47d90003D41EC34EcaEda94',
    bitcoin: 'bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu',
  },
  withPhrase: jest.fn((fn) => fn('test-only')),
  hideBalances: false,
};
const mockBalance = { value: 12_000_000_000_000_000n, loading: false, refresh: jest.fn() };
const mockQuote = jest.fn(async () => ({ maxFee: 99n }));
const mockSend = jest.fn(async () => ({ hash: '0xtest' }));
const mockSendToken = jest.fn(async () => ({ hash: '0xtoken' }));
const mockBitcoinCoins = jest.fn();
const mockBroadcast = jest.fn();
const mockCopy = jest.fn(async (_address: string) => true);
const recipient = '0x6Fac4D18c912343BF86fa7049364Dd4E424Ab9C0';
const btcRecipient = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (effect: () => void) => mockUseEffect(effect, [effect]),
}));
jest.mock('@/wallet/WalletContext', () => ({ useWallet: () => mockWallet }));
jest.mock('@/wallet/useBalance', () => ({ useBalance: () => mockBalance }));
jest.mock('@/wallet/useTokenBalances', () => ({
  useTokenBalances: () => ({ balances: { USDC: 50_000_000n }, loading: false, refresh: jest.fn() }),
}));
jest.mock('@/wallet/useBitcoin', () => ({
  useBitcoin: () => ({ balance: { confirmed: 12_345_678n }, refresh: jest.fn() }),
}));
jest.mock('@/wallet/bitcoinSend', () => ({
  ...jest.requireActual('@/wallet/bitcoinSend'),
  fetchFeeRates: jest.fn(async () => ({ normal: 2, slow: 1, fast: 3 })),
  fetchUtxos: () => mockBitcoinCoins(),
  verifyCoins: jest.fn(),
  signSpend: jest.fn(() => ({ hex: '00', txid: 'id' })),
  broadcast: () => mockBroadcast(),
}));
jest.mock('@/wallet/chain', () => ({
  ...jest.requireActual('@/wallet/chain'), quoteTransfer: mockQuote, sendNativeCoin: mockSend,
}));
jest.mock('@/wallet/erc20', () => ({ quoteTokenTransfer: mockQuote, sendToken: mockSendToken }));
jest.mock('react-native-qrcode-svg', () => 'QRCode');
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('expo-clipboard', () => ({ setStringAsync: mockCopy }));

/* eslint-disable @typescript-eslint/no-require-imports */
const Send = require('../app/send/[symbol]').default;
const Receive = require('../app/receive/[symbol]').default;
/* eslint-enable @typescript-eslint/no-require-imports */

let tree: TestRenderer.ReactTestRenderer | undefined;
const mount = async (screen: React.ReactElement) => {
  await act(async () => { tree = TestRenderer.create(screen); });
};
const byLabel = (label: string) => tree!.root.findByProps({ accessibilityLabel: label }).props;
const press = async (label: string) => {
  await act(async () => { await byLabel(label).onPress(); });
};
const visible = () => tree!.root.findAllByType('Text' as never)
  .map((node) => node.children.join('')).join(' | ');

jest.useFakeTimers();
beforeEach(() => {
  jest.clearAllMocks();
  mockWallet.network = NETWORKS.ethereum;
  mockWallet.hideBalances = false;
  mockParams.symbol = 'ETH';
});
afterEach(() => {
  act(() => { tree?.unmount(); });
  tree = undefined;
  clearScannedPayment();
  jest.clearAllTimers();
  jest.restoreAllMocks();
});

it('shows a complete, immutable transfer and prevents two sends on rapid confirmation', async () => {
  setScannedPayment(parsePaymentCode(`ethereum:${recipient}@1?value=1e15`));
  await mount(<Send />);
  await press('Review');
  expect(visible()).toContain(recipient);
  expect(visible()).toContain('0.001 ETH');
  expect(visible()).toContain('0.000000000000000099 ETH');
  expect(visible()).toContain('0.001000000000000099 ETH');
  expect(mockSend).not.toHaveBeenCalled();
  const confirm = byLabel('Confirm and send').onPress;
  await act(async () => { confirm(); confirm(); });
  expect(mockSend).toHaveBeenCalledTimes(1);
  expect(mockSend).toHaveBeenCalledWith(expect.objectContaining({
    to: recipient, networkId: 'ethereum', amount: 10n ** 15n, reviewedMaxFee: 99n,
  }));
  expect(visible()).toContain('Transaction broadcast');
});

it('discards reviews across chains even when the currency symbol is unchanged', async () => {
  setScannedPayment(parsePaymentCode(`ethereum:${recipient}@1?value=1e15`));
  await mount(<Send />);
  await press('Review');
  mockWallet.network = NETWORKS.base;
  act(() => tree!.update(<Send />));
  expect(visible()).toContain('Base');
  expect(visible()).not.toContain('Confirm and send');
  expect(byLabel('Recipient address').value).toBe('');
  expect(mockSend).not.toHaveBeenCalled();
});

it('rejects a token payment on the native form and never fills the contract as recipient', async () => {
  const code = evmReceiveCode(recipient, NETWORKS.ethereum, findToken('ethereum', 'USDC'));
  setScannedPayment(parsePaymentCode(code));
  await mount(<Send />);
  expect(visible()).toContain('requests USDC');
  expect(byLabel('Recipient address').value).toBe('');
});

it('submits the displayed token amount and caps the fee in native units', async () => {
  mockParams.symbol = 'USDC';
  const code = evmReceiveCode(recipient, NETWORKS.ethereum, findToken('ethereum', 'USDC'));
  setScannedPayment(parsePaymentCode(code + '&uint256=2300000'));
  await mount(<Send />);
  await press('Review');
  expect(visible()).toContain('2.3 USDC');
  expect(visible()).toContain('0.000000000000000099 ETH');
  await press('Confirm and send');
  expect(mockSendToken).toHaveBeenCalledWith(expect.objectContaining({
    to: recipient, amount: 2_300_000n, reviewedMaxFee: 99n,
  }));
  expect(mockSend).not.toHaveBeenCalled();
});

it('honours the privacy setting and refuses a scan for a different network', async () => {
  mockWallet.hideBalances = true;
  setScannedPayment(parsePaymentCode(`ethereum:${recipient}@8453`));
  await mount(<Send />);
  expect(visible()).not.toContain('0.012 ETH');
  expect(visible()).toContain('chain 8453');
  expect(byLabel('Recipient address').value).toBe('');
});

it('makes a changed Bitcoin spend go through confirmation again', async () => {
  mockParams.symbol = 'BTC';
  const coin = { txid: 'a'.repeat(64), vout: 0, value: 1_200_000n, confirmed: true };
  mockBitcoinCoins.mockResolvedValueOnce([coin]).mockResolvedValue([{ ...coin, value: 1_300_000n }]);
  mockBroadcast.mockResolvedValue('id');
  setScannedPayment(parsePaymentCode(`bitcoin:${btcRecipient}?amount=0.01`));
  await mount(<Send />);
  await press('Review');
  expect(visible()).toContain(btcRecipient);
  await press('Confirm and send');
  expect(visible()).toContain('The available coins changed');
  expect(mockWallet.withPhrase).not.toHaveBeenCalled();
  expect(mockBroadcast).not.toHaveBeenCalled();
  await press('Confirm and send');
  expect(mockBroadcast).toHaveBeenCalledTimes(1);
  expect(visible()).toContain('Transaction broadcast');
});

it('copies a raw address, shares its context and embeds the token and chain in the QR', async () => {
  mockParams.symbol = 'USDC';
  mockWallet.network = NETWORKS.base;
  const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: Share.sharedAction });
  await mount(<Receive />);
  const code = tree!.root.findByType('QRCode' as never).props.value;
  expect(parsePaymentCode(code)).toMatchObject({
    address: mockWallet.addresses.evm, chainId: 8453, tokenSymbol: 'USDC',
  });
  await press('Copy USDC address');
  expect(mockCopy).toHaveBeenCalledWith(mockWallet.addresses.evm);
  await press('Share address');
  expect(share).toHaveBeenCalledWith({ message: `USDC · Base\n${mockWallet.addresses.evm}` });
});

it('shows neither an address nor a QR on an unsupported receive route', async () => {
  mockParams.symbol = 'DOGE';
  await mount(<Receive />);
  expect(visible()).toContain('unavailable on Ethereum');
  expect(visible()).not.toContain(mockWallet.addresses.evm);
  expect(tree!.root.findAllByType('QRCode' as never)).toHaveLength(0);
});

it('expires interrupted handoffs and clears scans on wallet lock', () => {
  setScannedPayment(parsePaymentCode(recipient));
  jest.advanceTimersByTime(30_000);
  expect(takeScannedPayment()).toBeNull();
  setScannedKey('placeholder');
  clearScannedPayment();
  expect(takeScannedKey()).toBeNull();
});
