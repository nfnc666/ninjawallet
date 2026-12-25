import {
  Contract,
  formatUnits,
  getAddress,
  Interface,
  isAddress,
  parseUnits,
  type TransactionResponse,
} from 'ethers';

import { getProvider } from './chain';
import { explainSendError } from './sendErrors';
import { ERC20_ABI } from './erc20';
import { deriveEvmWallet } from './derivation';
import { NETWORKS, type NetworkId } from './networks';
import { isNativeToken, networkSupportsSwap, type Token } from './tokens';
import { decimalMark, t } from '@/i18n';

/**
 * Swapping through the KyberSwap aggregator.
 *
 * Its public API needs no key, so swapping works in every build. The service
 * finds the route and writes the calldata; this module does not take its word
 * for what that calldata does. Before a quote is shown, the transaction is
 * decoded and checked: it must go to the pinned router, sell and buy exactly
 * the two tokens asked for, pay the output to the wallet itself, carry a
 * minimum no lower than the chosen slippage allows, and pay a fee to nobody
 * but the configured operator.
 */
const SWAP_API_URL = process.env.EXPO_PUBLIC_SWAP_API_URL ?? 'https://aggregator-api.kyberswap.com';
/** Identifies the app to the service, as its documentation asks. Not a secret. */
const SWAP_CLIENT_ID = 'ninjawallet';

/** The service's name for each network that can swap. */
const SWAP_CHAINS: Partial<Record<NetworkId, string>> = {
  ethereum: 'ethereum',
  arbitrum: 'arbitrum',
  base: 'base',
  optimism: 'optimism',
  polygon: 'polygon',
};

/**
 * KyberSwap's MetaAggregationRouterV2, the same address on every network
 * above. Swaps are sent here and token approvals are granted to it. The API
 * response is not trusted to say so: a tampered or misconfigured endpoint (the
 * URL can be overridden) could otherwise name a contract that takes the
 * approved tokens.
 */
export const SWAP_ROUTER = '0x6131B5fae19EA4f9D964eAc0408E4408b66337b5';

function isRouter(address: string): boolean {
  return address.toLowerCase() === SWAP_ROUTER.toLowerCase();
}

const SWAP_DESCRIPTION =
  '(address srcToken,address dstToken,address[] srcReceivers,uint256[] srcAmounts,' +
  'address[] feeReceivers,uint256[] feeAmounts,address dstReceiver,uint256 amount,' +
  'uint256 minReturnAmount,uint256 flags,bytes permit)';
const SWAP_EXECUTION = `(address callTarget,address approveTarget,bytes targetData,${SWAP_DESCRIPTION} desc,bytes clientData)`;

/** The router's three swap entry points; calldata for anything else is refused. */
const ROUTER_INTERFACE = new Interface([
  `function swap(${SWAP_EXECUTION} execution) payable returns (uint256,uint256)`,
  `function swapGeneric(${SWAP_EXECUTION} execution) payable returns (uint256,uint256)`,
  `function swapSimpleMode(address caller,${SWAP_DESCRIPTION} desc,bytes executorData,bytes clientData) returns (uint256,uint256)`,
]);

interface SwapDescription {
  srcToken: string;
  dstToken: string;
  feeReceivers: string[];
  feeAmounts: bigint[];
  dstReceiver: string;
  amount: bigint;
  minReturnAmount: bigint;
}

/** What the calldata commits to, or null when it is not a router swap. */
function decodeSwap(data: string): SwapDescription | null {
  try {
    const parsed = ROUTER_INTERFACE.parseTransaction({ data });
    if (parsed === null) return null;
    const desc = parsed.name === 'swapSimpleMode' ? parsed.args[1] : parsed.args[0].desc;
    return {
      srcToken: desc.srcToken as string,
      dstToken: desc.dstToken as string,
      feeReceivers: [...(desc.feeReceivers as string[])],
      feeAmounts: [...(desc.feeAmounts as bigint[])],
      dstReceiver: desc.dstReceiver as string,
      amount: desc.amount as bigint,
      minReturnAmount: desc.minReturnAmount as bigint,
    };
  } catch {
    return null;
  }
}

const sameAddress = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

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

/** Kept for the screen: swapping needs no setup any more. */
export function isSwapConfigured(): boolean {
  return true;
}

export interface SwapQuote {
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
    throw new Error(t('Slippage must be a positive whole number of basis points.'));
  }
  if (bps > MAX_SLIPPAGE_BPS) {
    throw new Error(
      t('Slippage above {value}% is refused — it invites a sandwich attack.', { value: MAX_SLIPPAGE_BPS / 100 }),
    );
  }
}

interface RawRoute {
  code?: unknown;
  message?: unknown;
  data?: { routeSummary?: unknown; routerAddress?: unknown } | null;
}

interface RawBuild {
  code?: unknown;
  message?: unknown;
  data?: {
    amountOut?: unknown;
    data?: unknown;
    routerAddress?: unknown;
    transactionValue?: unknown;
    gas?: unknown;
  } | null;
}

function toBigInt(value: unknown, field: string): bigint {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'string' && /^\d+$/.test(value)) return BigInt(value);
  if (typeof value === 'number' && Number.isInteger(value)) return BigInt(value);
  throw new SwapUnavailableError(t('Quote is missing a usable {field}.', { field }));
}

async function readJson<T>(response: Response): Promise<T> {
  // The keyless service limits requests per address; it clears on its own.
  if (response.status === 429) {
    throw new SwapUnavailableError(t('The swap service is busy. Try again in a moment.'));
  }
  try {
    return (await response.json()) as T;
  } catch {
    throw new SwapUnavailableError(t('Quote service returned {status}.', { status: response.status }));
  }
}

/**
 * Asks the aggregator to price a swap and build its transaction.
 *
 * Refuses rather than guessing when the answer is incomplete or does not match
 * what was asked for: every check below is something the user would otherwise
 * be signing on trust.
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
  /** Reads the current allowance; replaceable so tests need no node. */
  allowanceOf?: typeof readAllowance;
}): Promise<SwapQuote> {
  const { networkId, sellToken, buyToken, sellAmount, taker } = params;
  const slippageBps = params.slippageBps ?? DEFAULT_SLIPPAGE_BPS;

  assertSlippage(slippageBps);
  if (sellAmount <= 0n) throw new Error(t('Amount must be greater than zero.'));
  if (sameAddress(sellToken.address, buyToken.address)) {
    throw new Error(t('Pick two different tokens.'));
  }
  const chain = SWAP_CHAINS[networkId];
  if (!networkSupportsSwap(networkId) || chain === undefined) {
    throw new SwapUnavailableError(
      t('Swapping is not available on {name}. Pick a real network under Settings › Network.', { name: NETWORKS[networkId].name }),
    );
  }

  const operatorFee = params.operatorFee === undefined ? OPERATOR_FEE : params.operatorFee;
  const query = new URLSearchParams({
    tokenIn: sellToken.address,
    tokenOut: buyToken.address,
    amountIn: sellAmount.toString(),
  });
  if (operatorFee !== null) {
    query.set('feeReceiver', operatorFee.recipient);
    query.set('feeAmount', String(operatorFee.bps));
    query.set('isInBps', 'true');
    // Taken from what is bought, so the amount sold is exactly what was typed.
    query.set('chargeFeeBy', 'currency_out');
  }

  const base = `${SWAP_API_URL}/${chain}/api/v1`;
  const headers = { accept: 'application/json', 'x-client-id': SWAP_CLIENT_ID };

  const routeResponse = await fetch(`${base}/routes?${query}`, { headers });
  const route = await readJson<RawRoute>(routeResponse);
  if (!routeResponse.ok || route.code !== 0 || route.data == null) {
    // The service answers an unroutable pair or amount with an error code.
    if (routeResponse.ok || routeResponse.status === 400 || routeResponse.status === 404) {
      throw new SwapUnavailableError(t('No route with enough liquidity for that amount.'));
    }
    throw new SwapUnavailableError(t('Quote service returned {status}.', { status: routeResponse.status }));
  }
  if (route.data.routeSummary == null || typeof route.data.routeSummary !== 'object') {
    throw new SwapUnavailableError(t('Quote did not include a route.'));
  }

  const buildResponse = await fetch(`${base}/route/build`, {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({
      routeSummary: route.data.routeSummary,
      sender: taker,
      recipient: taker,
      slippageTolerance: slippageBps,
    }),
  });
  const built = await readJson<RawBuild>(buildResponse);
  if (!buildResponse.ok || built.code !== 0 || built.data == null) {
    throw new SwapUnavailableError(
      buildResponse.ok
        ? t('The route could not be turned into a transaction. Try again.')
        : t('Quote service returned {status}.', { status: buildResponse.status }),
    );
  }

  const raw = built.data;
  if (typeof raw.routerAddress !== 'string' || typeof raw.data !== 'string') {
    throw new SwapUnavailableError(t('Quote did not include a transaction to sign.'));
  }
  if (!isRouter(raw.routerAddress)) {
    throw new SwapUnavailableError(t('Quote targets an unknown contract — refusing to sign it.'));
  }

  const swap = decodeSwap(raw.data);
  if (swap === null) {
    throw new SwapUnavailableError(t('Quote carries a transaction this wallet cannot read — refusing it.'));
  }
  if (
    !sameAddress(swap.srcToken, sellToken.address) ||
    !sameAddress(swap.dstToken, buyToken.address) ||
    swap.amount !== sellAmount
  ) {
    throw new SwapUnavailableError(t('Quote does not match what was asked for — refusing to sign it.'));
  }
  if (!sameAddress(swap.dstReceiver, taker)) {
    throw new SwapUnavailableError(t('Quote would pay someone else — refusing to sign it.'));
  }

  // Nobody is paid a fee except the operator this build names, and no more
  // than the share it names.
  const feeIsExpected =
    operatorFee === null
      ? swap.feeReceivers.length === 0 && swap.feeAmounts.length === 0
      : swap.feeReceivers.length === 1 &&
        swap.feeAmounts.length === 1 &&
        sameAddress(swap.feeReceivers[0] as string, operatorFee.recipient) &&
        swap.feeAmounts[0] === BigInt(operatorFee.bps);
  if (!feeIsExpected) {
    throw new SwapUnavailableError(t('Quote carries a fee this wallet did not ask for — refusing it.'));
  }

  const buyAmount = toBigInt(raw.amountOut, t('output amount'));
  const minBuyAmount = swap.minReturnAmount;

  // The floor is read from the calldata itself. It must sit at or under the
  // expected output, and no lower than the chosen slippage allows.
  const lowestAllowed = (buyAmount * BigInt(10_000 - slippageBps)) / 10_000n;
  if (minBuyAmount > buyAmount || minBuyAmount + 1n < lowestAllowed || minBuyAmount === 0n) {
    throw new SwapUnavailableError(t('Quote is inconsistent — refusing to sign it.'));
  }

  // Selling the native coin sends exactly that much with the call; selling a
  // token sends none.
  const value = toBigIntOrZero(raw.transactionValue);
  if (value !== (isNativeToken(sellToken) ? sellAmount : 0n)) {
    throw new SwapUnavailableError(t('Quote sends the wrong amount — refusing to sign it.'));
  }

  let allowanceShortfall: bigint | null = null;
  if (!isNativeToken(sellToken)) {
    const granted = await (params.allowanceOf ?? readAllowance)({
      networkId,
      token: sellToken,
      owner: taker,
      spender: SWAP_ROUTER,
    });
    if (granted < sellAmount) allowanceShortfall = sellAmount;
  }

  return {
    sellToken,
    buyToken,
    sellAmount,
    buyAmount,
    minBuyAmount,
    slippageBps,
    operatorFeeBps: operatorFee?.bps ?? 0,
    allowanceTarget: isNativeToken(sellToken) ? null : SWAP_ROUTER,
    allowanceShortfall,
    transaction: {
      to: SWAP_ROUTER,
      data: raw.data,
      value,
      gas: tryBigInt(raw.gas),
    },
    rate: impliedRate(sellAmount, buyAmount, sellToken, buyToken),
  };
}

function toBigIntOrZero(value: unknown): bigint {
  return tryBigInt(value) ?? 0n;
}

function tryBigInt(value: unknown): bigint | null {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'string' && /^\d+$/.test(value)) return BigInt(value);
  if (typeof value === 'number' && Number.isInteger(value)) return BigInt(value);
  return null;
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

/**
 * Approves exactly the amount being sold, not an unlimited allowance.
 *
 * Infinite approvals are convenient and are also how a later contract bug or a
 * malicious upgrade drains a wallet months after the swap. The cost is one
 * approval per trade.
 */
export async function approveExactAmount(params: {
  networkId: NetworkId;
  phrase: string;
  accountIndex?: number;
  token: Token;
  spender: string;
  amount: bigint;
}): Promise<TransactionResponse> {
  const { networkId, phrase, accountIndex = 0, token, spender, amount } = params;
  if (isNativeToken(token)) throw new Error(t('The native coin does not need approval.'));
  if (amount <= 0n) throw new Error(t('Approval amount must be greater than zero.'));

  const provider = getProvider(networkId);
  const signer = deriveEvmWallet(phrase, accountIndex).connect(provider);
  const erc20 = new Contract(token.address, ERC20_ABI, signer);

  // getFunction rather than the dynamic property: ethers types the latter as
  // possibly undefined, and a silent no-op here would leave the swap stuck.
  const approve = erc20.getFunction('approve');
  try {
    const current = (await erc20.getFunction('allowance')(signer.address, spender)) as bigint;
    const steps = approvalSteps(current, amount);
    for (const step of steps.slice(0, -1)) {
      const reset = (await approve(spender, step)) as TransactionResponse;
      await reset.wait();
    }
    return (await approve(spender, steps[steps.length - 1])) as TransactionResponse;
  } catch (caught) {
    throw new Error(explainSendError(caught, NETWORKS[networkId].currencySymbol));
  }
}

/**
 * The allowances to set, in order, to end at `amount`.
 *
 * Some tokens, Tether on Ethereum among them, refuse to change an allowance
 * that is not zero. A leftover from an earlier, unfinished swap would then
 * block every later approval, so it is cleared first.
 */
export function approvalSteps(current: bigint, amount: bigint): bigint[] {
  return current > 0n && current !== amount ? [0n, amount] : [amount];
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

/**
 * Signs and broadcasts the aggregator's swap calldata.
 *
 * The quote is passed whole rather than re-derived, because the calldata and
 * the minimum output belong together — pairing fresh calldata with a stale
 * floor is how a swap silently executes at a worse price.
 */
export async function executeSwap(params: {
  networkId: NetworkId;
  phrase: string;
  accountIndex?: number;
  quote: SwapQuote;
}): Promise<TransactionResponse> {
  const { networkId, phrase, accountIndex = 0, quote } = params;

  if (needsApproval(quote)) {
    throw new Error(t('Approve the token before swapping.'));
  }

  const provider = getProvider(networkId);
  const signer = deriveEvmWallet(phrase, accountIndex).connect(provider);

  try {
    return await signer.sendTransaction({
      to: quote.transaction.to,
      data: quote.transaction.data,
      value: quote.transaction.value,
      // No gas limit is passed: estimating it runs the swap against the current
      // chain state first, so a trade that would revert is refused before it
      // costs anything.
      chainId: NETWORKS[networkId].chainId,
    });
  } catch (caught) {
    throw new Error(explainSendError(caught, NETWORKS[networkId].currencySymbol));
  }
}

/** Parses a user-typed token amount into base units. */
export function parseTokenAmount(input: string, token: Token): bigint {
  const cleaned = input.trim().replace(',', '.');
  if (!/^\d*\.?\d+$/.test(cleaned)) throw new Error(t('Enter a valid amount.'));
  return parseUnits(cleaned, token.decimals);
}

/** Formats base units for display, trimmed. */
export function formatTokenAmount(amount: bigint, token: Token, decimals = 6): string {
  const full = formatUnits(amount, token.decimals);
  const [whole, fraction = ''] = full.split('.');
  if (fraction === '' || decimals === 0) return whole ?? '0';
  const trimmed = fraction.slice(0, decimals).replace(/0+$/, '');
  return trimmed === '' ? (whole ?? '0') : `${whole}${decimalMark()}${trimmed}`;
}
