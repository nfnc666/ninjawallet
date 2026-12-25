import React from 'react';
import { router } from 'expo-router';

import { CoinRow } from './CoinRow';
import { formatAmount } from '@/wallet/chain';
import { formatFiat } from '@/wallet/prices';
import { HIDDEN, type usePortfolio } from '@/wallet/usePortfolio';

type Portfolio = ReturnType<typeof usePortfolio>;

export function PortfolioRow({ row, wallet }: {
  row: Portfolio['rows'][number];
  wallet: Portfolio['wallet'];
}) {
  const { asset, held, value, price, change, note } = row;
  const { hideBalances, currency, network } = wallet;
  const { symbol } = asset;
  return (
    <CoinRow
      symbol={symbol}
      name={symbol === 'BTC' && !network.isMainnet ? 'Bitcoin · Mainnet' : asset.name}
      balance={hideBalances ? HIDDEN : held !== null ? `${formatAmount(held, asset.unit)} ${symbol}` : undefined}
      value={hideBalances ? HIDDEN : value !== null ? formatFiat(value, currency) : undefined}
      price={!hideBalances && network.isMainnet && price !== undefined ? formatFiat(price, currency) : undefined}
      priceChangePercent={change}
      changePercent={!network.isMainnet || price === undefined || hideBalances ? change ?? undefined : undefined}
      note={note}
      onPress={() => router.push(`/coin/${symbol}`)}
    />
  );
}
