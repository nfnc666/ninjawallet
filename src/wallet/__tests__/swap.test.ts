import { Interface } from 'ethers';

import {
  DEFAULT_SLIPPAGE_BPS,
  MAX_SLIPPAGE_BPS,
  assertSlippage,
  fetchSwapQuote,
  formatTokenAmount,
  impliedRate,
  isSwapConfigured,
  needsApproval,
  parseTokenAmount,
  SWAP_ROUTER,
  slippagePercent,
  SwapUnavailableError,
  type SwapQuote,
} from '../swap';
import { findToken, networkSupportsSwap, NATIVE_TOKEN_ADDRESS, type Token } from '../tokens';

const ETH = findToken('ethereum', 'ETH') as Token;
const USDC = findToken('ethereum', 'USDC') as Token;
const TAKER = '0x9858EfFD232B4033E47d90003D41EC34EcaEda94';
const ROUTER = '0x6131B5fae19EA4f9D964eAc0408E4408b66337b5';
const OTHER = '0x000000000000000000000000000000000000dEaD';

const originalFetch = global.fetch;
afterEach(() => {
  global.fetch = originalFetch;
});

const DESC =
  '(address srcToken,address dstToken,address[] srcReceivers,uint256[] srcAmounts,' +
  'address[] feeReceivers,uint256[] feeAmounts,address dstReceiver,uint256 amount,' +
  'uint256 minReturnAmount,uint256 flags,bytes permit)';
const ROUTER_ABI = new Interface([
  `function swap((address callTarget,address approveTarget,bytes targetData,${DESC} desc,bytes clientData) execution) payable returns (uint256,uint256)`,
]);

interface Shape {
  src?: string;
  dst?: string;
  receiver?: string;
  amount?: bigint;
  min?: bigint;
  feeReceivers?: string[];
  feeAmounts?: bigint[];
}

/** Router calldata the way the service builds it, with any field bent. */
function calldata(shape: Shape = {}): string {
  return ROUTER_ABI.encodeFunctionData('swap', [
    {
      callTarget: OTHER,
      approveTarget: OTHER,
      targetData: '0x',
      desc: {
        srcToken: shape.src ?? ETH.address,
        dstToken: shape.dst ?? USDC.address,
        srcReceivers: [],
        srcAmounts: [],
        feeReceivers: shape.feeReceivers ?? [],
        feeAmounts: shape.feeAmounts ?? [],
        dstReceiver: shape.receiver ?? TAKER,
        amount: shape.amount ?? 10n ** 18n,
        minReturnAmount: shape.min ?? 3_168_000_000n,
        flags: 0n,
        permit: '0x',
      },
      clientData: '0x',
    },
  ]);
}

function built(overrides: Record<string, unknown> = {}, shape: Shape = {}) {
  return {
    code: 0,
    data: {
      amountOut: '3200000000',
      data: calldata(shape),
      routerAddress: ROUTER,
      transactionValue: '1000000000000000000',
      gas: '250000',
      ...overrides,
    },
  };
}

const ROUTE = { code: 0, data: { routeSummary: { amountOut: '3200000000' }, routerAddress: ROUTER } };

/** First call answers the route request, the second the build request. */
function mockSwap(build: unknown, options: { route?: unknown; status?: number; buildStatus?: number } = {}) {
  const answer = (body: unknown, status: number) => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  });
  global.fetch = jest
    .fn()
    .mockResolvedValueOnce(answer(options.route ?? ROUTE, options.status ?? 200))
    .mockResolvedValueOnce(answer(build, options.buildStatus ?? 200)) as unknown as typeof fetch;
}

const quoteArgs = {
  networkId: 'ethereum' as const,
  sellToken: ETH,
  buyToken: USDC,
  sellAmount: 10n ** 18n,
  taker: TAKER,
};

describe('tokens', () => {
  it('offers no swap route on a testnet, where there is no real liquidity', () => {
    expect(networkSupportsSwap('sepolia')).toBe(false);
    expect(networkSupportsSwap('ethereum')).toBe(true);
  });

  it('marks the native coin with the aggregator pseudo-address', () => {
    expect(ETH.address).toBe(NATIVE_TOKEN_ADDRESS);
  });

  it('carries the right decimals per token', () => {
    expect(USDC.decimals).toBe(6);
    expect(ETH.decimals).toBe(18);
  });
});

describe('assertSlippage', () => {
  it('accepts the offered settings', () => {
    expect(() => assertSlippage(DEFAULT_SLIPPAGE_BPS)).not.toThrow();
    expect(() => assertSlippage(50)).not.toThrow();
  });

  it('refuses a setting loose enough to invite a sandwich attack', () => {
    expect(() => assertSlippage(MAX_SLIPPAGE_BPS + 1)).toThrow(/sandwich/i);
  });

  it('refuses zero and negative settings', () => {
    expect(() => assertSlippage(0)).toThrow();
    expect(() => assertSlippage(-100)).toThrow();
  });

  it('refuses a fractional basis point', () => {
    expect(() => assertSlippage(12.5)).toThrow();
  });
});

describe('fetchSwapQuote', () => {
  it('needs no key: swapping works in every build', () => {
    expect(isSwapConfigured()).toBe(true);
    expect(SWAP_ROUTER).toBe(ROUTER);
  });

  it('refuses on a chain with no swap route', async () => {
    await expect(
      fetchSwapQuote({ ...quoteArgs, networkId: 'sepolia' }),
    ).rejects.toThrow(/not available on/i);
    await expect(
      fetchSwapQuote({ ...quoteArgs, networkId: 'sepolia' }),
    ).rejects.toThrow(SwapUnavailableError);
  });

  it('refuses a zero amount', async () => {
    await expect(fetchSwapQuote({ ...quoteArgs, sellAmount: 0n })).rejects.toThrow(
      /greater than zero/i,
    );
  });

  it('refuses selling a token for itself', async () => {
    await expect(fetchSwapQuote({ ...quoteArgs, buyToken: ETH })).rejects.toThrow(
      /two different tokens/i,
    );
  });

  it('validates slippage before spending a request on it', async () => {
    global.fetch = jest.fn() as unknown as typeof fetch;
    await expect(fetchSwapQuote({ ...quoteArgs, slippageBps: 9999 })).rejects.toThrow(/sandwich/i);
    expect(global.fetch).not.toHaveBeenCalled();
  });
});

describe('quote checking', () => {
  const quoteOf = (build: unknown, overrides: Partial<Parameters<typeof fetchSwapQuote>[0]> = {}) => {
    mockSwap(build);
    return fetchSwapQuote({ ...quoteArgs, operatorFee: null, ...overrides });
  };

  it('reads the expected output and the floor written into the transaction', async () => {
    const quote = await quoteOf(built());
    expect(quote.buyAmount).toBe(3_200_000_000n);
    expect(quote.minBuyAmount).toBe(3_168_000_000n);
    expect(quote.transaction.to).toBe(ROUTER);
    expect(quote.transaction.value).toBe(10n ** 18n);
  });

  it('asks for the route on the network in use, then builds it for this wallet', async () => {
    await quoteOf(built());
    const calls = (global.fetch as jest.Mock).mock.calls;
    expect(String(calls[0][0])).toContain('/ethereum/api/v1/routes?');
    expect(String(calls[1][0])).toContain('/ethereum/api/v1/route/build');
    const body = JSON.parse(calls[1][1].body as string);
    expect(body.sender).toBe(TAKER);
    expect(body.recipient).toBe(TAKER);
    expect(body.slippageTolerance).toBe(DEFAULT_SLIPPAGE_BPS);
  });

  it('refuses a transaction to any contract but the pinned router', async () => {
    await expect(quoteOf(built({ routerAddress: OTHER }))).rejects.toThrow(/unknown contract/i);
  });

  it('refuses calldata that is not a router swap', async () => {
    await expect(quoteOf(built({ data: '0xdeadbeef' }))).rejects.toThrow(/cannot read/i);
  });

  it('refuses a swap that would pay the output to someone else', async () => {
    await expect(quoteOf(built({}, { receiver: OTHER }))).rejects.toThrow(/pay someone else/i);
  });

  it('refuses a swap of other tokens or another amount than asked for', async () => {
    await expect(quoteOf(built({}, { dst: OTHER }))).rejects.toThrow(/does not match/i);
    await expect(quoteOf(built({}, { src: USDC.address }))).rejects.toThrow(/does not match/i);
    await expect(quoteOf(built({}, { amount: 2n * 10n ** 18n }))).rejects.toThrow(/does not match/i);
  });

  it('refuses a floor lower than the chosen slippage allows', async () => {
    // 1% slippage on 3,200 allows no less than 3,168; 3,000 is a 6% haircut.
    await expect(quoteOf(built({}, { min: 3_000_000_000n }))).rejects.toThrow(/inconsistent/i);
    await expect(quoteOf(built({}, { min: 0n }))).rejects.toThrow(/inconsistent/i);
  });

  it('refuses a floor above the expected output', async () => {
    await expect(quoteOf(built({}, { min: 3_300_000_000n }))).rejects.toThrow(/inconsistent/i);
  });

  it('refuses a fee nobody configured', async () => {
    await expect(
      quoteOf(built({}, { feeReceivers: [OTHER], feeAmounts: [50n] })),
    ).rejects.toThrow(/fee this wallet did not ask for/i);
  });

  it('refuses when the call would send a different amount of coin than is sold', async () => {
    await expect(quoteOf(built({ transactionValue: '2000000000000000000' }))).rejects.toThrow(
      /wrong amount/i,
    );
  });

  it('says so when there is no route', async () => {
    mockSwap(built(), { route: { code: 4008, message: 'route not found' } });
    await expect(fetchSwapQuote(quoteArgs)).rejects.toThrow(/liquidity/i);
  });

  it('reports a service failure with its status, and a busy service plainly', async () => {
    mockSwap(built(), { route: {}, status: 502 });
    await expect(fetchSwapQuote(quoteArgs)).rejects.toThrow(/502/);
    mockSwap(built(), { buildStatus: 429 });
    await expect(fetchSwapQuote({ ...quoteArgs, operatorFee: null })).rejects.toThrow(/busy/i);
  });

  const tokenSale = { sellToken: USDC, buyToken: ETH, sellAmount: 100_000_000n };
  const tokenBuild = () =>
    built(
      { transactionValue: '0', amountOut: '32000000000000000' },
      { src: USDC.address, dst: ETH.address, amount: 100_000_000n, min: 31_700_000_000_000_000n },
    );

  it('asks for an approval to the router when the allowance is short', async () => {
    const allowanceOf = jest.fn().mockResolvedValue(0n);
    const quote = await quoteOf(tokenBuild(), { ...tokenSale, allowanceOf });
    expect(allowanceOf).toHaveBeenCalledWith(
      expect.objectContaining({ owner: TAKER, spender: ROUTER }),
    );
    expect(quote.allowanceTarget).toBe(ROUTER);
    expect(quote.allowanceShortfall).toBe(100_000_000n);
    expect(needsApproval(quote)).toBe(true);
  });

  it('requires a separate reset when a leftover allowance is too small', async () => {
    const quote = await quoteOf(tokenBuild(), { ...tokenSale, allowanceOf: async () => 1n });
    expect(quote.resetAllowance).toBe(true);
    expect(needsApproval(quote)).toBe(true);
  });

  it('asks for no approval once the allowance covers the sale', async () => {
    const quote = await quoteOf(tokenBuild(), {
      ...tokenSale,
      allowanceOf: async () => 100_000_000n,
    });
    expect(needsApproval(quote)).toBe(false);
  });

  it('never asks for an allowance when selling the native coin', async () => {
    const allowanceOf = jest.fn();
    const quote = await quoteOf(built(), { allowanceOf });
    expect(allowanceOf).not.toHaveBeenCalled();
    expect(quote.allowanceTarget).toBeNull();
    expect(needsApproval(quote)).toBe(false);
  });
});

describe('needsApproval', () => {
  it('is false for the native coin, which has no allowance concept', () => {
    const quote = { allowanceTarget: null, allowanceShortfall: null } as SwapQuote;
    expect(needsApproval(quote)).toBe(false);
  });
});

describe('slippagePercent', () => {
  it('reports the gap between quote and floor', () => {
    const quote = { buyAmount: 1000n, minBuyAmount: 990n } as SwapQuote;
    expect(slippagePercent(quote)).toBeCloseTo(1, 6);
  });

  it('is zero when the floor equals the quote', () => {
    expect(slippagePercent({ buyAmount: 1000n, minBuyAmount: 1000n } as SwapQuote)).toBe(0);
  });

  it('does not divide by zero on an empty quote', () => {
    expect(slippagePercent({ buyAmount: 0n, minBuyAmount: 0n } as SwapQuote)).toBe(0);
  });
});

describe('impliedRate', () => {
  it('reports buy units per sell unit across differing decimals', () => {
    // 1 ETH (18dp) for 3200 USDC (6dp).
    expect(impliedRate(10n ** 18n, 3_200_000_000n, ETH, USDC)).toBeCloseTo(3200, 6);
  });

  it('is zero rather than Infinity for a zero input', () => {
    expect(impliedRate(0n, 1n, ETH, USDC)).toBe(0);
  });
});

describe('token amounts', () => {
  it('parses against the token’s own decimals', () => {
    expect(parseTokenAmount('1', USDC)).toBe(1_000_000n);
    expect(parseTokenAmount('1', ETH)).toBe(10n ** 18n);
  });

  it('accepts a comma as the decimal separator', () => {
    expect(parseTokenAmount('1,5', USDC)).toBe(1_500_000n);
  });

  it.each(['', 'abc', '1.2.3', '-1', '1e6'])('rejects %p', (input) => {
    expect(() => parseTokenAmount(input, USDC)).toThrow(/valid amount/i);
  });

  it('formats without trailing zeroes', () => {
    expect(formatTokenAmount(1_500_000n, USDC)).toBe('1.5');
    expect(formatTokenAmount(1_000_000n, USDC)).toBe('1');
  });

  it('truncates rather than rounding up', () => {
    expect(formatTokenAmount(1_234_567n, USDC, 4)).toBe('1.2345');
  });
});

describe('the operator fee', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { readOperatorFee, MAX_OPERATOR_FEE_BPS } = require('../swap') as typeof import('../swap');
  /* eslint-enable @typescript-eslint/no-require-imports */
  const RECIPIENT = '0x52908400098527886E0F7030069857D2E4169EE7';

  it('is off unless both a valid address and a share are configured', () => {
    expect(readOperatorFee(undefined, undefined)).toBeNull();
    expect(readOperatorFee(RECIPIENT, undefined)).toBeNull();
    expect(readOperatorFee(undefined, '50')).toBeNull();
    expect(readOperatorFee('0x1234', '50')).toBeNull();
    expect(readOperatorFee(RECIPIENT, '50')).toEqual({ recipient: RECIPIENT, bps: 50 });
  });

  it('refuses a share that is not a whole number between 1 and the cap', () => {
    for (const bad of ['0', '-5', '0.5', 'abc', '', String(MAX_OPERATOR_FEE_BPS + 1), '1000']) {
      expect(readOperatorFee(RECIPIENT, bad)).toBeNull();
    }
    expect(readOperatorFee(RECIPIENT, String(MAX_OPERATOR_FEE_BPS))?.bps).toBe(100);
  });

  const feeBuild = (receivers: string[], amounts: bigint[]) =>
    built({}, { feeReceivers: receivers, feeAmounts: amounts });
  const queryOf = () =>
    new URL((global.fetch as jest.Mock).mock.calls[0]?.[0] as string).searchParams;

  it('asks the aggregator for nothing extra when there is no fee', async () => {
    mockSwap(built());
    const quote = await fetchSwapQuote({ ...quoteArgs, operatorFee: null });
    expect(queryOf().has('feeAmount')).toBe(false);
    expect(queryOf().has('feeReceiver')).toBe(false);
    expect(quote.operatorFeeBps).toBe(0);
  });

  it('passes the fee to the aggregator and reports it on the quote', async () => {
    mockSwap(feeBuild([RECIPIENT], [50n]));
    const quote = await fetchSwapQuote({
      ...quoteArgs,
      operatorFee: { recipient: RECIPIENT, bps: 50 },
    });
    expect(queryOf().get('feeReceiver')).toBe(RECIPIENT);
    expect(queryOf().get('feeAmount')).toBe('50');
    expect(queryOf().get('isInBps')).toBe('true');
    expect(queryOf().get('chargeFeeBy')).toBe('currency_out');
    // What the screen shows before anything is signed.
    expect(quote.operatorFeeBps).toBe(50);
  });

  it('refuses a transaction that pays the fee elsewhere or takes more than configured', async () => {
    const fee = { recipient: RECIPIENT, bps: 50 };
    mockSwap(feeBuild([OTHER], [50n]));
    await expect(fetchSwapQuote({ ...quoteArgs, operatorFee: fee })).rejects.toThrow(/fee/i);
    mockSwap(feeBuild([RECIPIENT], [500n]));
    await expect(fetchSwapQuote({ ...quoteArgs, operatorFee: fee })).rejects.toThrow(/fee/i);
    mockSwap(feeBuild([RECIPIENT, OTHER], [50n, 50n]));
    await expect(fetchSwapQuote({ ...quoteArgs, operatorFee: fee })).rejects.toThrow(/fee/i);
  });
});

describe('approvalSteps', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { approvalSteps } = require('../swap') as typeof import('../swap');
  /* eslint-enable @typescript-eslint/no-require-imports */

  it('approves in one step from zero', () => {
    expect(approvalSteps(0n, 100n)).toEqual([100n]);
  });

  it('clears a leftover allowance first, since some tokens refuse to change one', () => {
    expect(approvalSteps(40n, 100n)).toEqual([0n, 100n]);
    expect(approvalSteps(500n, 100n)).toEqual([0n, 100n]);
  });
});

describe('explainSendError', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { explainSendError } = require('../sendErrors') as typeof import('../sendErrors');
  const { makeError } = require('ethers') as typeof import('ethers');
  /* eslint-enable @typescript-eslint/no-require-imports */

  it('names the coin that is short for the network fee', () => {
    const error = makeError('insufficient funds', 'INSUFFICIENT_FUNDS', { transaction: {} as never });
    expect(explainSendError(error, 'POL')).toBe('Not enough POL to pay the network fee.');
  });

  it('says a trade that would revert was not sent', () => {
    const error = makeError('execution reverted', 'CALL_EXCEPTION', {
      action: 'estimateGas', data: null, reason: null, transaction: { to: null, data: '0x' },
      invocation: null, revert: null,
    });
    expect(explainSendError(error, 'ETH')).toMatch(/not sent.*new quote/i);
  });

  it('never shows a long technical message', () => {
    expect(explainSendError(new Error('x'.repeat(400)), 'ETH')).toBe(
      'Something went wrong. Nothing was sent.',
    );
    expect(explainSendError(new Error('Approve the token before swapping.'), 'ETH')).toBe(
      'Approve the token before swapping.',
    );
  });
});
