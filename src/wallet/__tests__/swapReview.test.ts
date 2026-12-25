import { Interface, toBeHex } from 'ethers';

import { ERC20_ABI } from '../erc20';
import { SWAP_ROUTER, reviewSwap, submitSwapStep, type SwapQuote } from '../swap';
import { findToken } from '../tokens';

const mockTaker = '0x9858EfFD232B4033E47d90003D41EC34EcaEda94';
const mockProvider = {
  estimateGas: jest.fn(),
  getFeeData: jest.fn(),
  getBalance: jest.fn(),
  call: jest.fn(),
};
const mockVerify = jest.fn();
const mockSend = jest.fn();
const mockDerive = jest.fn();

jest.mock('../chain', () => ({
  getProvider: () => mockProvider,
  verifyRpcChain: (id: string) => mockVerify(id),
}));
jest.mock('../derivation', () => ({
  deriveEvmWallet: () => mockDerive(),
}));

const eth = findToken('ethereum', 'ETH')!;
const usdc = findToken('ethereum', 'USDC')!;
const native: SwapQuote = {
  networkId: 'ethereum',
  taker: mockTaker,
  expiresAt: 0,
  sellToken: eth,
  sellAmount: 10n ** 18n,
  buyToken: usdc,
  buyAmount: 1_000_000n,
  minBuyAmount: 990_000n,
  allowanceTarget: null,
  allowanceShortfall: null,
  operatorFeeBps: 0,
  slippageBps: 100,
  transaction: { to: SWAP_ROUTER, data: '0xdeadbeef', value: 10n ** 18n, gas: 999_999_999n },
  rate: 1,
};

beforeEach(() => {
  jest.resetAllMocks();
  native.expiresAt = Date.now() + 30_000;
  mockVerify.mockResolvedValue(undefined);
  mockProvider.estimateGas.mockResolvedValue(100_000n);
  mockProvider.getFeeData.mockResolvedValue({ maxFeePerGas: 100n, maxPriorityFeePerGas: 5n });
  mockProvider.getBalance.mockResolvedValue(2n * 10n ** 18n);
  mockDerive.mockReturnValue({
    connect: () => ({ address: mockTaker, sendTransaction: mockSend }),
  });
});

it('derives a local gas cap and uses only the reviewed fee, even with a huge route hint', async () => {
  const review = await reviewSwap(native);
  expect(review.fee.maxFee).toBe(12_000_000n);
  expect(mockDerive).not.toHaveBeenCalled();
  await submitSwapStep({ review, networkId: 'ethereum', phrase: 'unused' });
  expect(mockVerify).toHaveBeenCalledTimes(2);
  expect(mockSend).toHaveBeenCalledWith({
    to: SWAP_ROUTER,
    data: native.transaction.data,
    value: native.sellAmount,
    gasLimit: 120_000n,
    maxFeePerGas: 100n,
    maxPriorityFeePerGas: 5n,
    chainId: 1,
  });
});

it('prices the exact approval and cannot submit the swap in the same step', async () => {
  const quote = {
    ...native,
    sellToken: usdc,
    buyToken: eth,
    sellAmount: 123n,
    allowanceTarget: SWAP_ROUTER,
    allowanceShortfall: 123n,
    transaction: { ...native.transaction, value: 0n },
  };
  mockProvider.call.mockImplementation(async ({ data }: { data: string }) =>
    toBeHex(data.startsWith('0x70a08231') ? 123n : 0n, 32));
  const review = await reviewSwap(quote);
  const approval = {
    to: usdc.address,
    data: new Interface(ERC20_ABI).encodeFunctionData('approve', [SWAP_ROUTER, 123n]),
    value: 0n,
  };
  expect(mockProvider.estimateGas).toHaveBeenCalledWith({ ...approval, from: mockTaker });
  await submitSwapStep({ review, networkId: 'ethereum', phrase: 'unused' });
  expect(mockSend).toHaveBeenCalledTimes(1);
  expect(mockSend).toHaveBeenCalledWith(expect.objectContaining(approval));
});

it('reviews a separate zero approval for a leftover allowance and rejects a changed state', async () => {
  const quote = {
    ...native, sellToken: usdc, buyToken: eth, sellAmount: 123n,
    allowanceTarget: SWAP_ROUTER, allowanceShortfall: 123n, resetAllowance: true,
    transaction: { ...native.transaction, value: 0n },
  };
  mockProvider.call.mockImplementation(async ({ data }: { data: string }) =>
    toBeHex(data.startsWith('0x70a08231') ? 123n : 50n, 32));
  const review = await reviewSwap(quote);
  expect(mockSend).not.toHaveBeenCalled();
  await submitSwapStep({ review, networkId: 'ethereum', phrase: 'unused' });
  expect(mockSend).toHaveBeenCalledTimes(1);
  expect(mockSend).toHaveBeenCalledWith(expect.objectContaining({
    to: usdc.address,
    data: new Interface(ERC20_ABI).encodeFunctionData('approve', [SWAP_ROUTER, 0n]),
  }));
  mockProvider.call.mockImplementation(async ({ data }: { data: string }) =>
    toBeHex(data.startsWith('0x70a08231') ? 123n : 0n, 32));
  await expect(reviewSwap(quote)).rejects.toThrow(/approval changed/i);
});

it('rejects insufficient gas funds even if the balance covers the sale itself', async () => {
  mockProvider.getBalance.mockResolvedValue(native.sellAmount);
  await expect(reviewSwap(native)).rejects.toThrow(/network fees/i);
  expect(mockDerive).not.toHaveBeenCalled();
});

it('rejects stale, wrong-network and changed RPC state before deriving a signer', async () => {
  const review = await reviewSwap(native);
  const params = { networkId: 'ethereum' as const, phrase: 'unused', review };
  await expect(submitSwapStep({ ...params, networkId: 'polygon' })).rejects.toThrow(/network changed/i);
  mockVerify.mockRejectedValueOnce(new Error('RPC mismatch'));
  await expect(submitSwapStep(params)).rejects.toThrow(/RPC mismatch/i);
  review.quote.expiresAt = Date.now() - 1;
  await expect(submitSwapStep(params)).rejects.toThrow(/expired/i);
  expect(mockDerive).not.toHaveBeenCalled();
  expect(mockSend).not.toHaveBeenCalled();
});
