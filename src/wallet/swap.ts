import {
  Contract,
  Interface,
  formatUnits,
  getAddress,
  isAddress,
  MaxUint256,
  type TransactionResponse,
} from 'ethers';

import { getProvider, parseAmount, verifyRpcChain, type FeeQuote } from './chain';
import { ERC20_ABI, getTokenBalance } from './erc20';
import { deriveEvmWallet } from './derivation';
import { NETWORKS, type NetworkId } from './networks';
import { findToken, isNativeToken, networkSupportsSwap, type Token } from './tokens';

/**
 * Swapping through the 0x aggregator.
 *
 * 0x needs an API key, so there is no keyless default here the way there is for
 * prices and history. Without EXPO_PUBLIC_0X_API_KEY the screen says what is
 * missing instead of offering a button that cannot work — a swap that fails
 * halfway can leave a token approved to a spender for nothing.
 */
const SWAP_API_URL = (process.env.EXPO_PUBLIC_0X_API_URL ?? 'https://api.0x.org').replace(/\/+$/, '');
const SWAP_API_KEY = process.env.EXPO_PUBLIC_0X_API_KEY?.trim();
// Local freshness limit, measured from the request rather than the response.
const MAX_QUOTE_AGE_MS = 30_000;

/**
 * 0x's AllowanceHolder on Ethereum mainnet, from docs.0x.org (core concepts,
 * contracts). Every quote from the allowance-holder endpoint sends its
 * transaction here and asks for approvals to it. The API response is not
 * trusted to say so: a tampered or misconfigured endpoint (the URL can be
 * overridden) could otherwise name a contract that takes the approved tokens.
 */
export const ALLOWANCE_HOLDER = '0x0000000000001fF3684f28c67538d4D072C22734';

function isAllowanceHolder(address: string): boolean {
  return address.toLowerCase() === ALLOWANCE_HOLDER.toLowerCase();
}

/** Slippage choices, in basis points. 100 bps = 1%. */
export const SLIPPAGE_OPTIONS = [50, 100, 300] as const;
export const DEFAULT_SLIPPAGE_BPS = 100;
/**
 * Anything looser than 5% is far more likely to be a mistake than an intent,
 * and it is exactly the setting a sandwich attack feeds on.
 */
export const MAX_SLIPPAGE_BPS = 500;

export class SwapUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SwapUnavailableError';
  }
}

/** Most the operator may take from a swap: 1%. A typo must not become 10%. */
export const MAX_OPERATOR_FEE_BPS = 100;

export interface OperatorFee {
  /** Address the fee is paid to, on the chain the swap happens on. */
  recipient: string;
  /** Share of the trade in basis points (50 = 0.5%). */
  bps: number;
}

/**
 * The wallet operator's cut of a swap, when one is configured.
 *
 * Set EXPO_PUBLIC_SWAP_FEE_RECIPIENT and EXPO_PUBLIC_SWAP_FEE_BPS at build
 * time. The aggregator takes the fee inside the trade and pays it to the
 * recipient; nothing passes through a server. It is off unless both values
 * are valid, and whenever it is on the quote shows it before anything is
 * signed.
 */
export function readOperatorFee(recipient?: string, bps?: string): OperatorFee | null {
  if (recipient === undefined || bps === undefined) return null;
  const share = Number(bps);
  if (!isAddress(recipient)) return null;
  if (!Number.isInteger(share) || share <= 0 || share > MAX_OPERATOR_FEE_BPS) return null;
  return { recipient: getAddress(recipient), bps: share };
}

const OPERATOR_FEE = readOperatorFee(
  process.env.EXPO_PUBLIC_SWAP_FEE_RECIPIENT,
  process.env.EXPO_PUBLIC_SWAP_FEE_BPS,
);

export function isSwapConfigured(): boolean {
  return Boolean(SWAP_API_KEY) && /^https:\/\/[^/?#@\s]+(?:\/[^?#\s]*)?$/i.test(SWAP_API_URL);
}

export interface SwapQuote {
  networkId: NetworkId;
  taker: string;
  expiresAt: number;
  sellToken: Token;
  buyToken: Token;
  sellAmount: bigint;
  /** Expected output at the quoted route. */
  buyAmount: bigint;
  /** Worst acceptable output after slippage — what the trade actually promises. */
  minBuyAmount: bigint;
  slippageBps: number;
  /** The operator's share of this trade in basis points; 0 when there is none. */
  operatorFeeBps: number;
  /** Contract the sell token must be approved to, when it is an ERC-20. */
  allowanceTarget: string | null;
  /** Allowance the taker is currently short by, if any. */
  allowanceShortfall: bigint | null;
  transaction: { to: string; data: string; value: bigint; gas: bigint | null };
  /** Route's implied price, as buy units per sell unit. */
  rate: number;
}

/** Validates a slippage setting before it reaches a quote. */
export function assertSlippage(bps: number): void {
  if (!Number.isInteger(bps) || bps <= 0) {
    throw new Error('Slippage must be a positive whole number of basis points.');
  }
  if (bps > MAX_SLIPPAGE_BPS) {
    throw new Error(
      `Slippage above ${MAX_SLIPPAGE_BPS / 100}% is refused — it invites a sandwich attack.`,
    );
  }
}

interface RawQuote {
  sellToken?: unknown;
  buyToken?: unknown;
  sellAmount?: unknown;
  chainId?: unknown;
  allowanceTarget?: unknown;
  buyAmount?: unknown;
  minBuyAmount?: unknown;
  transaction?: { to?: unknown; data?: unknown; value?: unknown; gas?: unknown } | null;
  issues?: {
    allowance?: { actual?: unknown; spender?: unknown } | null;
    balance?: unknown;
  } | null;
  liquidityAvailable?: unknown;
}

function toBigInt(value: unknown, field: string): bigint {
  if (typeof value === 'string' && /^\d{1,78}$/.test(value)) value = BigInt(value);
  if (typeof value === 'number' && Number.isSafeInteger(value)) value = BigInt(value);
  if (typeof value === 'bigint' && value >= 0n && value <= MaxUint256) return value;
  throw new SwapUnavailableError(`Quote is missing a usable ${field}.`);
}

function assertKnownToken(networkId: NetworkId, token: Token): void {
  const known = findToken(networkId, token.symbol);
  if (known?.address !== token.address || known.decimals !== token.decimals) {
    throw new SwapUnavailableError('This token does not match the selected network.');
  }
}

async function requestQuote(query: URLSearchParams): Promise<RawQuote> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(`${SWAP_API_URL}/swap/allowance-holder/quote?${query}`, {
      headers: {
        accept: 'application/json',
        '0x-api-key': SWAP_API_KEY as string,
        '0x-version': 'v2',
      },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new SwapUnavailableError(`Quote service returned ${response.status}. Try again later.`);
    }
    const raw = await response.json();
    if (raw === null || typeof raw !== 'object') throw new Error();
    return raw as RawQuote;
  } catch (error) {
    if (error instanceof SwapUnavailableError) throw error;
    throw new SwapUnavailableError('Could not load a quote. Check your connection and try again.');
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Asks the aggregator to price a swap.
 *
 * Refuses rather than guessing when the response is incomplete: a quote whose
 * `minBuyAmount` cannot be read has no floor, and signing that means agreeing
 * to any output at all.
 */
export async function fetchSwapQuote(params: {
  networkId: NetworkId;
  sellToken: Token;
  buyToken: Token;
  sellAmount: bigint;
  taker: string;
  slippageBps?: number;
  /** The operator's cut. Defaults to the build's configuration; null for none. */
  operatorFee?: OperatorFee | null;
}): Promise<SwapQuote> {
  const { networkId, sellToken, buyToken, sellAmount, taker } = params;
  const slippageBps = params.slippageBps ?? DEFAULT_SLIPPAGE_BPS;

  assertSlippage(slippageBps);
  if (sellAmount <= 0n) throw new Error('Amount must be greater than zero.');
  if (sellAmount > MaxUint256 || !isAddress(taker)) throw new Error('Invalid amount or address.');
  if (sellToken.address.toLowerCase() === buyToken.address.toLowerCase()) {
    throw new Error('Pick two different tokens.');
  }
  if (!networkSupportsSwap(networkId)) {
    throw new SwapUnavailableError(
      `Swapping is not available on ${NETWORKS[networkId].name}.`,
    );
  }
  assertKnownToken(networkId, sellToken);
  assertKnownToken(networkId, buyToken);
  if (!isSwapConfigured()) {
    throw new SwapUnavailableError(
      'Swapping is not available in this version yet.',
    );
  }

  const query = new URLSearchParams({
    chainId: String(NETWORKS[networkId].chainId),
    sellToken: sellToken.address,
    buyToken: buyToken.address,
    sellAmount: sellAmount.toString(),
    taker,
    slippagePpm: String(slippageBps * 100),
    // Route ETH/WETH via the same verified contract as the other pairs.
    wrapUnwrapMode: 'settler',
  });
  const operatorFee = params.operatorFee === undefined ? OPERATOR_FEE : params.operatorFee;
  if (operatorFee !== null) {
    query.set('swapFeeRecipient', operatorFee.recipient);
    query.set('swapFeeBps', String(operatorFee.bps));
    // Taken from what is bought, so the amount sold is exactly what was typed.
    query.set('swapFeeToken', buyToken.address);
  }

  const expiresAt = Date.now() + MAX_QUOTE_AGE_MS;
  const raw = await requestQuote(query);

  if (raw.liquidityAvailable !== true) {
    throw new SwapUnavailableError('No route with enough liquidity for that amount.');
  }
  if (raw.transaction == null || typeof raw.transaction.to !== 'string'
    || typeof raw.transaction.data !== 'string') {
    throw new SwapUnavailableError('Quote did not include a transaction to sign.');
  }

  if (!isAllowanceHolder(raw.transaction.to)) {
    throw new SwapUnavailableError('Quote targets an unknown contract — refusing to sign it.');
  }

  const buyAmount = toBigInt(raw.buyAmount, 'output amount');
  const minBuyAmount = toBigInt(raw.minBuyAmount, 'minimum output');

  // A floor above the expected output is incoherent; refuse rather than sign it.
  if (minBuyAmount === 0n || minBuyAmount > buyAmount) {
    throw new SwapUnavailableError('Quote is inconsistent — refusing to sign it.');
  }

  const allowance = raw.issues?.allowance ?? null;
  const spender = typeof allowance?.spender === 'string' ? allowance.spender : null;
  if ((allowance !== null && (spender === null || !isAllowanceHolder(spender))) ||
      (raw.allowanceTarget != null && (typeof raw.allowanceTarget !== 'string' ||
        !isAllowanceHolder(raw.allowanceTarget)))) {
    throw new SwapUnavailableError('Quote asks to approve an unknown contract — refusing it.');
  }
  if (raw.issues?.balance != null) {
    throw new SwapUnavailableError(`Not enough ${sellToken.symbol} for this swap.`);
  }
  if (typeof raw.sellToken !== 'string' || raw.sellToken.toLowerCase() !== sellToken.address.toLowerCase() ||
      typeof raw.buyToken !== 'string' || raw.buyToken.toLowerCase() !== buyToken.address.toLowerCase() ||
      toBigInt(raw.sellAmount, 'sell amount') !== sellAmount ||
      (raw.chainId != null && toBigInt(raw.chainId, 'chain ID') !== BigInt(NETWORKS[networkId].chainId))) {
    throw new SwapUnavailableError('The quote does not match this swap. Request a new quote.');
  }
  const value = toBigInt(raw.transaction.value ?? '0', 'transaction value');
  if (value !== (isNativeToken(sellToken) ? sellAmount : 0n)) {
    throw new SwapUnavailableError('The transaction value does not match the amount being sold.');
  }
  if (!/^0x(?:[0-9a-fA-F]{2}){4,}$/.test(raw.transaction.data)) {
    throw new SwapUnavailableError('The quote contains invalid transaction data.');
  }
  // The selected limit is a hard ceiling on the loss vs the displayed
  // output. Integer division rounds the minimum down to the next base unit.
  if (minBuyAmount < (buyAmount * BigInt(10_000 - slippageBps)) / 10_000n) {
    throw new SwapUnavailableError('The minimum received is below your slippage limit.');
  }
  const actual = allowance === null ? sellAmount : toBigInt(allowance.actual, 'token allowance');
  const shortfall = !isNativeToken(sellToken) && actual < sellAmount ? sellAmount - actual : null;

  return {
    networkId,
    taker,
    expiresAt,
    sellToken,
    buyToken,
    sellAmount,
    buyAmount,
    minBuyAmount,
    slippageBps,
    operatorFeeBps: operatorFee?.bps ?? 0,
    allowanceTarget: shortfall === null ? null : ALLOWANCE_HOLDER,
    allowanceShortfall: shortfall,
    transaction: {
      to: ALLOWANCE_HOLDER,
      data: raw.transaction.data,
      value,
      gas: raw.transaction.gas == null ? null : toBigInt(raw.transaction.gas, 'gas'),
    },
    rate: impliedRate(sellAmount, buyAmount, sellToken, buyToken),
  };
}

/** Buy units per one sell unit, for display only. */
export function impliedRate(
  sellAmount: bigint,
  buyAmount: bigint,
  sellToken: Token,
  buyToken: Token,
): number {
  if (sellAmount === 0n) return 0;
  const sold = Number(formatUnits(sellAmount, sellToken.decimals));
  const bought = Number(formatUnits(buyAmount, buyToken.decimals));
  return sold === 0 ? 0 : bought / sold;
}

/** How much worse than the quote the trade may end up, as a percentage. */
export function slippagePercent(quote: SwapQuote): number {
  if (quote.buyAmount === 0n) return 0;
  const shortfall = quote.buyAmount - quote.minBuyAmount;
  return (Number(shortfall) / Number(quote.buyAmount)) * 100;
}

/** True when the sell token still needs an allowance for this quote. */
export function needsApproval(quote: SwapQuote): boolean {
  return quote.allowanceTarget !== null && quote.allowanceShortfall !== null;
}

/** Current allowance the taker has granted `spender` for `token`. */
export async function readAllowance(params: {
  networkId: NetworkId;
  token: Token;
  owner: string;
  spender: string;
}): Promise<bigint> {
  const { networkId, token, owner, spender } = params;
  if (isNativeToken(token)) return 0n;

  const erc20 = new Contract(token.address, ERC20_ABI, getProvider(networkId));
  const allowance = erc20.getFunction('allowance');
  return (await allowance(owner, spender)) as bigint;
}

export interface SwapReview {
  quote: SwapQuote;
  fee: FeeQuote;
}

function checkFresh(quote: SwapQuote): void {
  const remaining = quote.expiresAt - Date.now();
  if (!(remaining > 0 && remaining <= MAX_QUOTE_AGE_MS)) {
    throw new SwapUnavailableError('Quote expired. Request a new quote to continue.');
  }
}

/** The approval and the swap are separate transactions, each reviewed once. */
function nextTransaction(quote: SwapQuote) {
  checkFresh(quote);
  const { networkId, sellToken, sellAmount, transaction } = quote;
  assertKnownToken(networkId, sellToken);
  assertKnownToken(networkId, quote.buyToken);
  if (!isAllowanceHolder(transaction.to) || sellAmount <= 0n ||
      transaction.value !== (isNativeToken(sellToken) ? sellAmount : 0n)) {
    throw new SwapUnavailableError('Invalid swap transaction.');
  }
  if (!needsApproval(quote)) {
    return { to: ALLOWANCE_HOLDER, data: transaction.data, value: transaction.value };
  }
  if (isNativeToken(sellToken) || quote.allowanceTarget !== ALLOWANCE_HOLDER) {
    throw new SwapUnavailableError('Invalid approval request.');
  }
  return {
    to: sellToken.address,
    data: new Interface(ERC20_ABI).encodeFunctionData('approve', [ALLOWANCE_HOLDER, sellAmount]),
    value: 0n,
  };
}

/** Price the actual next step on the selected RPC, independently of the route's gas hint. */
export async function reviewSwap(quote: SwapQuote): Promise<SwapReview> {
  const tx = nextTransaction(quote);
  const { networkId, taker, sellToken, sellAmount } = quote;
  const provider = getProvider(networkId);
  const [nativeBalance, tokenBalance, allowance, feeData] = await Promise.all([
    provider.getBalance(taker),
    isNativeToken(sellToken) ? null : getTokenBalance(networkId, sellToken, taker),
    readAllowance({ networkId, token: sellToken, owner: taker, spender: ALLOWANCE_HOLDER }),
    provider.getFeeData(),
    verifyRpcChain(networkId),
  ]);
  if ((tokenBalance ?? nativeBalance) < sellAmount) {
    throw new SwapUnavailableError(`Not enough ${sellToken.symbol} for this swap.`);
  }
  if (tokenBalance !== null && (allowance < sellAmount) !== needsApproval(quote)) {
    throw new SwapUnavailableError('Token approval changed. Request a new quote.');
  }
  const maxFeePerGas = feeData.maxFeePerGas ?? feeData.gasPrice;
  if (maxFeePerGas === null || maxFeePerGas <= 0n) {
    throw new SwapUnavailableError('Network fee unavailable. Try again later.');
  }
  // Leave room for changes in contract state between simulation and inclusion.
  const estimated = await provider.estimateGas({ ...tx, from: taker });
  const gasLimit = (estimated * 120n + 99n) / 100n;
  const maxFee = maxFeePerGas * gasLimit;
  if (nativeBalance < tx.value + maxFee) {
    throw new SwapUnavailableError(`Not enough ${NETWORKS[networkId].currencySymbol} for network fees.`);
  }
  checkFresh(quote);
  return {
    quote,
    fee: { gasLimit, maxFeePerGas, maxPriorityFeePerGas: feeData.maxPriorityFeePerGas ?? 0n, maxFee },
  };
}

/** Use the exact gas limit and fee cap shown during review. */
export async function submitSwapStep(params: {
  networkId: NetworkId;
  phrase: string;
  accountIndex?: number;
  review: SwapReview;
}): Promise<TransactionResponse> {
  const { networkId, phrase, accountIndex = 0, review: { quote, fee } } = params;
  if (quote.networkId !== networkId) {
    throw new SwapUnavailableError('Network changed. Request a new quote.');
  }
  await verifyRpcChain(networkId);
  const tx = nextTransaction(quote);
  const signer = deriveEvmWallet(phrase, accountIndex).connect(getProvider(networkId));
  if (getAddress(quote.taker) !== signer.address) {
    throw new SwapUnavailableError('Wallet changed. Request a new quote.');
  }
  return signer.sendTransaction({
    ...tx,
    gasLimit: fee.gasLimit,
    maxFeePerGas: fee.maxFeePerGas,
    maxPriorityFeePerGas: fee.maxPriorityFeePerGas,
    chainId: NETWORKS[networkId].chainId,
  });
}

/** Parses a user-typed token amount into base units. */
export function parseTokenAmount(input: string, token: Token): bigint {
  if (input.length > 96) throw new Error('Enter a valid amount.');
  return parseAmount(input, { ...token, precision: token.decimals });
}

/** Formats base units for display, trimmed. */
export function formatTokenAmount(amount: bigint, token: Token, decimals = 6): string {
  const full = formatUnits(amount, token.decimals);
  const [whole, fraction = ''] = full.split('.');
  if (fraction === '' || decimals === 0) return whole ?? '0';
  const trimmed = fraction.slice(0, decimals).replace(/0+$/, '');
  return trimmed === '' ? (whole ?? '0') : `${whole}.${trimmed}`;
}
