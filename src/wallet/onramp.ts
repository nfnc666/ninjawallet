import type { NetworkConfig } from './networks';
import { t } from '@/i18n';

/**
 * Fiat on- and off-ramp handoff.
 *
 * Buying and selling with a card means KYC, custody of fiat, and a money
 * transmitter licence — none of which a self-custody wallet does itself. What
 * this build does is hand off to a regulated provider with the destination
 * address filled in, which is what wallets that do not run their own ramp all
 * do. Nothing here touches your keys.
 */
const ONRAMP_URL = process.env.EXPO_PUBLIC_ONRAMP_URL ?? 'https://global.transak.com';

export type RampSide = 'buy' | 'sell';

export interface RampAvailability {
  available: boolean;
  reason?: string;
}

/** Ramps only serve real networks; a testnet has nothing to buy. */
export function rampAvailability(network: NetworkConfig): RampAvailability {
  if (!network.isMainnet) {
    return {
      available: false,
      reason:
        t('{name} coins are free from a faucet and have no market, so there is nothing to buy or sell. Pick a real network under Settings › Network.', { name: network.name }),
    };
  }
  return { available: true };
}

/**
 * Builds the provider URL for a ramp session.
 *
 * The address is passed so funds land in this wallet rather than being pasted
 * by hand — a mistyped address at this step is unrecoverable.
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
  amount?: number | null;
}): string {
  const { side, network, address, fiatCurrency = 'EUR', amount = null } = params;

  const query = new URLSearchParams({
    productsAvailed: side === 'buy' ? 'BUY' : 'SELL',
    cryptoCurrencyCode: network.currencySymbol,
    network: network.rampNetwork ?? 'ethereum',
    walletAddress: address,
    fiatCurrency,
    disableWalletAddressForm: 'true',
  });
  if (amount !== null && amount > 0) {
    query.set(side === 'buy' ? 'fiatAmount' : 'cryptoAmount', plainDecimal(amount));
  }

  return `${ONRAMP_URL}/?${query}`;
}

/** 1e-7 → "0.0000001": providers read plain decimals, not exponents. */
function plainDecimal(value: number): string {
  return value.toFixed(18).replace(/0+$/, '').replace(/\.$/, '');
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
  return side === 'buy' ? amount / price : amount * price;
}
