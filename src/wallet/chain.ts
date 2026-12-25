import {
  JsonRpcProvider,
  Network,
  formatUnits,
  isAddress,
  parseUnits,
  type TransactionResponse,
} from 'ethers';

import { deriveEvmWallet } from './derivation';
import { NETWORKS, type NetworkConfig, type NetworkId } from './networks';
import { decimalMark, t } from '@/i18n';

const providers = new Map<NetworkId, JsonRpcProvider>();

/**
 * Returns a cached provider for `networkId`.
 *
 * `staticNetwork` pins the chain id we expect, so a provider that silently
 * answers for a different chain is rejected instead of us signing a
 * transaction against the wrong network.
 */
export function getProvider(networkId: NetworkId): JsonRpcProvider {
  const cached = providers.get(networkId);
  if (cached) return cached;

  const config = NETWORKS[networkId];
  const provider = new JsonRpcProvider(config.rpcUrl, config.chainId, {
    staticNetwork: Network.from(config.chainId),
  });
  providers.set(networkId, provider);
  return provider;
}

/** Native-coin balance, in wei. */
export async function getBalance(networkId: NetworkId, address: string): Promise<bigint> {
  return getProvider(networkId).getBalance(address);
}

export interface FeeQuote {
  /** Units of gas the transaction is expected to consume. */
  gasLimit: bigint;
  maxFeePerGas: bigint;
  maxPriorityFeePerGas: bigint;
  /** Worst-case fee: gasLimit × maxFeePerGas. */
  maxFee: bigint;
}

/**
 * Prices a native-coin transfer without sending it.
 *
 * Throws when the recipient is malformed or the account cannot cover
 * amount + worst-case fee, so the confirm screen can say why up front rather
 * than letting the node reject the broadcast.
 */
export async function quoteTransfer(params: {
  networkId: NetworkId;
  from: string;
  to: string;
  amount: bigint;
}): Promise<FeeQuote> {
  const { networkId, from, to, amount } = params;
  if (!isAddress(to)) throw new Error(t('That is not a valid address.'));

  const provider = getProvider(networkId);
  const [gasLimit, feeData, balance] = await Promise.all([
    provider.estimateGas({ from, to, value: amount }),
    provider.getFeeData(),
    provider.getBalance(from),
  ]);

  const maxFeePerGas = feeData.maxFeePerGas ?? feeData.gasPrice;
  const maxPriorityFeePerGas = feeData.maxPriorityFeePerGas ?? 0n;
  if (maxFeePerGas === null) {
    throw new Error(t('The node did not return a gas price. Try again in a moment.'));
  }

  const maxFee = gasLimit * maxFeePerGas;
  if (balance < amount + maxFee) {
    throw new Error(
      t('Not enough {currencySymbol} to cover the amount plus network fee.', { currencySymbol: NETWORKS[networkId].currencySymbol }),
    );
  }

  return { gasLimit, maxFeePerGas, maxPriorityFeePerGas, maxFee };
}

/**
 * Signs and broadcasts a native-coin transfer.
 *
 * `phrase` is used to derive the signing key for the length of this call and is
 * never stored or logged. Re-quotes the fee immediately before signing so a
 * stale quote from the confirm screen cannot underprice the transaction.
 */
export async function sendNativeCoin(params: {
  networkId: NetworkId;
  phrase: string;
  accountIndex?: number;
  to: string;
  amount: bigint;
}): Promise<TransactionResponse> {
  const { networkId, phrase, accountIndex = 0, to, amount } = params;
  if (!isAddress(to)) throw new Error(t('That is not a valid address.'));
  if (amount <= 0n) throw new Error(t('Amount must be greater than zero.'));

  const provider = getProvider(networkId);
  const signer = deriveEvmWallet(phrase, accountIndex).connect(provider);

  const quote = await quoteTransfer({
    networkId,
    from: signer.address,
    to,
    amount,
  });

  return signer.sendTransaction({
    to,
    value: amount,
    gasLimit: quote.gasLimit,
    maxFeePerGas: quote.maxFeePerGas,
    maxPriorityFeePerGas: quote.maxPriorityFeePerGas,
    chainId: NETWORKS[networkId].chainId,
  });
}

/**
 * A coin as far as display is concerned: what to call it, how its smallest
 * unit scales, and how much of the fraction is worth showing.
 *
 * Bitcoin is read through the same rows as ether, and the two differ only in
 * these three numbers, so the components take a unit rather than a network.
 */
export interface CoinUnit {
  symbol: string;
  /** Smallest-unit exponent: 18 for ether, 8 for bitcoin. */
  decimals: number;
  /** Fraction digits to show; the rest are truncated, never rounded up. */
  precision: number;
}

/** The unit of a network's native coin. */
export function unitOf(network: NetworkConfig): CoinUnit {
  return { symbol: network.currencySymbol, decimals: network.currencyDecimals, precision: 6 };
}

/**
 * Formats a smallest-unit amount for display.
 *
 * Truncates rather than rounding: rounding 0.9999999 up to 1 would show a
 * balance the wallet does not have.
 */
export function formatAmount(value: bigint, unit: CoinUnit, precision = unit.precision): string {
  const full = formatUnits(value, unit.decimals);
  const [whole, fraction = ''] = full.split('.');
  if (fraction === '' || precision === 0) return whole ?? '0';
  const trimmed = fraction.slice(0, precision).replace(/0+$/, '');
  return trimmed === '' ? (whole ?? '0') : `${whole}${decimalMark()}${trimmed}`;
}

/** Formats wei for display, trimmed to `decimals` fraction digits. */
export function formatCoin(value: bigint, config: NetworkConfig, decimals = 6): string {
  return formatAmount(value, unitOf(config), decimals);
}

/**
 * Parses a user-typed amount into the asset's smallest unit.
 * Throws on anything that is not a plain positive decimal.
 */
export function parseAmount(input: string, unit: CoinUnit): bigint {
  const cleaned = input.trim().replace(',', '.');
  if (!/^\d*\.?\d+$/.test(cleaned)) throw new Error(t('Enter a valid amount.'));
  try {
    return parseUnits(cleaned, unit.decimals);
  } catch {
    // parseUnits rejects more fraction digits than the asset has — 0.0000001
    // USDC is not an amount that can exist, and rounding it for the user would
    // send a different number than they typed.
    throw new Error(t('{symbol} has {decimals} decimals; that is more precision.', { symbol: unit.symbol, decimals: unit.decimals }));
  }
}

/**
 * Parses a user-typed amount into wei.
 * Throws on anything that is not a plain positive decimal.
 */
export function parseCoin(input: string, config: NetworkConfig): bigint {
  return parseAmount(input, unitOf(config));
}

/** Shortens an address for display: 0x1234…abcd. */
export function shortenAddress(address: string, lead = 6, tail = 4): string {
  if (address.length <= lead + tail + 1) return address;
  return `${address.slice(0, lead)}…${address.slice(-tail)}`;
}
