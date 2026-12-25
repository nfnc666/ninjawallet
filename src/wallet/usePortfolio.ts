import { useEffect, useState } from 'react';

import { assetsForNetwork } from './assets';
import { changeFor, fetchMarkets, type MarketCoin } from './markets';
import { fiatValue, portfolioChange, portfolioTotal, type Holding } from './prices';
import { useBalance } from './useBalance';
import { useBitcoin } from './useBitcoin';
import { usePrices } from './usePrices';
import { useTokenBalances } from './useTokenBalances';
import { useWallet } from './WalletContext';

/** The overview and searchable list must agree about which balances could be read. */
export function usePortfolio() {
  const wallet = useWallet();
  const { network, addresses, currency } = wallet;
  const assets = assetsForNetwork(network);
  const native = useBalance(network, addresses?.evm ?? null);
  const bitcoin = useBitcoin(addresses?.bitcoin ?? null);
  const tokens = useTokenBalances(network, addresses?.evm ?? null);
  const spot = usePrices(assets.map((asset) => asset.symbol), currency);

  const [nonce, setNonce] = useState(0);
  const [markets, setMarkets] = useState<{ currency: string; coins: MarketCoin[] } | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetchMarkets(currency)
      .then((coins) => {
        if (!cancelled) setMarkets({ currency, coins });
      })
      .catch(() => {
        if (!cancelled) setMarkets(null);
      });
    return () => { cancelled = true; };
  }, [currency, nonce]);
  const coins = markets?.currency === currency ? markets.coins : [];

  const holdings: Holding[] = [];
  const missing: string[] = [];
  const rows = assets.map((asset) => {
    const { symbol, unit } = asset;
    const btc = symbol === 'BTC';
    const source = btc ? bitcoin : asset.token ? tokens : native;
    const held = btc
      ? bitcoin.balance?.confirmed ?? null
      : asset.token ? tokens.balances[symbol] ?? null : native.value;
    // Bitcoin is always mainnet. Sepolia never contributes to a fiat total.
    const traded = btc || network.isMainnet;
    const price = traded ? spot.prices[symbol] : undefined;
    const value = held !== null && price !== undefined ? fiatValue(held, unit.decimals, price) : null;
    if (held === null) {
      if (!source.loading) missing.push(symbol);
    } else if (traded) {
      holdings.push({ symbol, amount: held, decimals: unit.decimals });
    }
    const change = traded ? changeFor(symbol, coins) : null;
    const note = held === null ? (source.loading ? 'Loading…' : 'Unavailable')
      : traded && price === undefined && !spot.loading ? 'No price' : undefined;
    return { asset, held, value, price, change, note, pending: held === null && source.loading };
  });

  const { total, unpriced } = portfolioTotal(holdings, spot.prices);
  const loading = native.loading || bitcoin.loading || tokens.loading || spot.loading;
  const incomplete = missing.length > 0 || unpriced.length > 0;
  // Never present a loading or wholly unpriced wallet as a $0 balance.
  const hasValue = total > 0 || (!incomplete && holdings.length > 0 && holdings.every((h) => h.amount === 0n));
  const fiat = network.isMainnet && hasValue && !rows.some((row) => row.pending)
    && !(spot.loading && unpriced.length > 0) ? total : null;
  const dayChange = fiat !== null && !incomplete
    ? portfolioChange(holdings, spot.prices,
        Object.fromEntries(rows.map(({ asset, change }) => [asset.symbol, change])))
    : null;

  function refresh() {
    native.refresh();
    bitcoin.refresh();
    tokens.refresh();
    spot.refresh();
    setNonce((value) => value + 1);
  }

  return { wallet, native, rows, fiat, dayChange, missing, unpriced, incomplete,
    priceError: spot.error, loading, refresh };
}

export const HIDDEN = '••••••';
