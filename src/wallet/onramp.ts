import { isAddress, ZeroAddress } from 'ethers';

import type { NetworkConfig } from './networks';

/**
 * Fiat on- and off-ramp handoff.
 *
 * Transak's embedded widget requires a signed, single-use backend session.
 * This app has no backend, so open the public buy/sell page without putting
 * the wallet address or amount in a URL. Custom HTTPS providers can still
 * support the wallet's original prefill parameters.
 * https://docs.transak.com/guides/migration-to-api-based-transak-widget-url
 */
const ONRAMP_URL = process.env.EXPO_PUBLIC_ONRAMP_URL ?? 'https://transak.com';

export function rampProvider(baseUrl = ONRAMP_URL) {
  try {
    const url = new URL(baseUrl);
    if (url.protocol !== 'https:' || !url.host || url.username || url.password || url.search || url.hash) {
      return null;
    }
    if (url.hostname === 'transak.com' || url.hostname.endsWith('.transak.com')) {
      return { host: 'transak.com', prefill: false };
    }
    return { host: url.host, prefill: true };
  } catch {
    return null;
  }
}

export type RampSide = 'buy' | 'sell';

export interface RampAvailability {
  available: boolean;
  reason?: string;
}

/** Ramps only serve real networks; a testnet has nothing to buy. */
export function rampAvailability(network: NetworkConfig, baseUrl = ONRAMP_URL): RampAvailability {
  if (!network.isMainnet) {
    return {
      available: false,
      reason: `${network.name} uses free test coins. Open Network to find the faucet.`,
    };
  }
  if (!network.rampNetwork || !rampProvider(baseUrl)) {
    return { available: false, reason: `Buying and selling are unavailable on ${network.name}.` };
  }
  return { available: true };
}

/**
 * Builds the provider URL for a ramp session.
 *
 * A prefill is only sent to a configured compatible provider.
 */
export function buildRampUrl(params: {
  side: RampSide;
  network: NetworkConfig;
  address: string;
  fiatCurrency?: string;
  /**
   * What the user typed: fiat to spend when buying, coins to sell when
   * selling. Only a starting value — the provider shows and charges its own.
   */
  amount?: string | number | null;
}, baseUrl = ONRAMP_URL): string {
  const { side, network, address, fiatCurrency = 'EUR', amount = null } = params;
  const provider = rampProvider(baseUrl);
  if (!network.isMainnet || !network.rampNetwork || !provider) {
    throw new Error('Provider unavailable for this network.');
  }
  if (!isAddress(address) || address === ZeroAddress) throw new Error('Invalid wallet address.');
  const decimal = amount === null ? null : plainDecimal(amount);

  if (!provider.prefill) {
    return `https://transak.com/${side}/${network.currencySymbol.toLowerCase()}`;
  }

  const query = new URLSearchParams({
    productsAvailed: side === 'buy' ? 'BUY' : 'SELL',
    cryptoCurrencyCode: network.currencySymbol,
    network: network.rampNetwork,
    walletAddress: address,
    fiatCurrency,
    disableWalletAddressForm: 'true',
  });
  if (decimal !== null) {
    query.set(side === 'buy' ? 'fiatAmount' : 'cryptoAmount', decimal);
  }
  const url = new URL(baseUrl);
  url.search = query.toString();
  return url.toString();
}

/** Preserve typed decimals exactly, including comma input and small amounts. */
function plainDecimal(value: number | string): string {
  const text = typeof value === 'number' && value > 0 && value < 1e-6
    ? value.toFixed(18).replace(/0+$/, '')
    : String(value).trim().replace(',', '.');
  if (parseRampAmount(text) === null) throw new Error('Invalid amount.');
  return text.replace(/^\./, '0.').replace(/\.$/, '');
}

/** Longest amount accepted, in characters: far past any real purchase. */
const MAX_AMOUNT_LENGTH = 16;

/**
 * Reads a typed amount. Accepts a comma or a point as the decimal mark;
 * anything that is not a plain positive number is null rather than a guess.
 */
export function parseRampAmount(input: string): number | null {
  const cleaned = input.trim().replace(',', '.');
  if (cleaned.length === 0 || cleaned.length > MAX_AMOUNT_LENGTH) return null;
  if (!/^\d*\.?\d+$|^\d+\.$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * The other side of the trade at the spot price: coins for a fiat amount when
 * buying, fiat for coins when selling. Before fees and spread, which only the
 * provider knows — the screen says so next to it.
 */
export function rampEstimate(side: RampSide, amount: number, price: number): number | null {
  if (!(amount > 0) || !(price > 0) || !Number.isFinite(amount) || !Number.isFinite(price)) {
    return null;
  }
  const result = side === 'buy' ? amount / price : amount * price;
  return Number.isFinite(result) && result > 0 ? result : null;
}
