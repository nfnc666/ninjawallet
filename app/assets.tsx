import React, { useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';

import { CoinRow, ScreenBackground, ScreenHeader, TextField } from '@/components';
import { Rise, staggerDelay } from '@/motion';
import { assetsForNetwork, type WalletAsset } from '@/wallet/assets';
import { formatAmount } from '@/wallet/chain';
import { changeFor, fetchMarkets, type MarketCoin } from '@/wallet/markets';
import { fiatValue, formatFiat, networkHasFiatValue } from '@/wallet/prices';
import { useBalance } from '@/wallet/useBalance';
import { useBitcoin } from '@/wallet/useBitcoin';
import { usePrices } from '@/wallet/usePrices';
import { useTokenBalances } from '@/wallet/useTokenBalances';
import { useWallet } from '@/wallet/WalletContext';
import { colors, radius, spacing, typography } from '@/theme';
import { t } from '@/i18n';

/**
 * figma 249:1408 ("assets") — every asset the wallet holds, searchable, with
 * its amount, its value and its 24-hour move.
 *
 * The design's list runs to BNB, PEPE, Avax and more. This lists what this
 * wallet can actually read a balance for; a row for a chain it does not
 * connect to would show a number nobody checked. The filter button narrows
 * the list to what is held.
 */
export default function Assets() {
  const { network, addresses, currency } = useWallet();
  const assets = assetsForNetwork(network);

  const balance = useBalance(network, addresses?.evm ?? null);
  const tokens = useTokenBalances(network, addresses?.evm ?? null);
  const bitcoin = useBitcoin(addresses?.bitcoin ?? null);
  const { prices } = usePrices(
    assets.map((asset) => asset.symbol),
    currency,
  );

  const [markets, setMarkets] = useState<{ currency: string; coins: MarketCoin[] } | null>(null);
  const [query, setQuery] = useState('');
  const [heldOnly, setHeldOnly] = useState(false);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetchMarkets(currency)
      .then((coins) => {
        if (!cancelled) setMarkets({ currency, coins });
      })
      // The move is a garnish on this screen. Without it the rows show a
      // balance and a value, and simply no arrow.
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [currency, nonce]);

  const coins = markets !== null && markets.currency === currency ? markets.coins : [];

  const amountOf = (asset: WalletAsset): bigint | null => {
    if (asset.symbol === network.currencySymbol) return balance.value;
    if (asset.symbol === 'BTC') return bitcoin.balance?.confirmed ?? null;
    return tokens.balances[asset.symbol] ?? null;
  };

  const needle = query.trim().toLowerCase();
  const rows = assets
    .map((asset) => {
      const held = amountOf(asset);
      const price = prices[asset.symbol];
      // Bitcoin's address is on mainnet whatever the EVM side is set to.
      const priced = asset.symbol === 'BTC' || networkHasFiatValue(network);
      const value =
        held !== null && price !== undefined && priced
          ? fiatValue(held, asset.unit.decimals, price)
          : null;
      return { asset, held, value, change: priced ? changeFor(asset.symbol, coins) : null };
    })
    .filter(
      ({ asset }) =>
        needle === '' ||
        asset.symbol.toLowerCase().includes(needle) ||
        asset.name.toLowerCase().includes(needle),
    )
    .filter(({ held }) => !heldOnly || (held !== null && held > 0n))
    // Largest holding first; anything that could not be valued keeps its place
    // after the valued ones rather than sorting as if it were worth zero.
    .sort((a, b) => {
      if (a.value === null) return b.value === null ? 0 : 1;
      if (b.value === null) return -1;
      return b.value - a.value;
    });

  const loading = balance.loading || tokens.loading || bitcoin.loading;

  return (
    <ScreenBackground>
      <ScreenHeader title={t('Assets')} />

      <View style={styles.searchRow}>
        <View style={styles.search}>
          <TextField
            value={query}
            onChangeText={setQuery}
            placeholder={t('Search…')}
            icon="search"
            autoCapitalize="none"
            autoCorrect={false}
          />
        </View>
        <Pressable
          accessibilityRole="switch"
          accessibilityLabel={t('Only show assets I hold')}
          accessibilityState={{ checked: heldOnly }}
          onPress={() => setHeldOnly((value) => !value)}
          style={[styles.filter, heldOnly && styles.filterActive]}
        >
          <Ionicons name="options-outline" size={22} color={colors.text} />
        </Pressable>
      </View>

      {heldOnly ? <Text style={styles.filterNote}>{t('Showing only what you hold')}</Text> : null}

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.list}
        refreshControl={
          <RefreshControl
            refreshing={loading}
            onRefresh={() => {
              balance.refresh();
              tokens.refresh();
              bitcoin.refresh();
              setNonce((n) => n + 1);
            }}
            tintColor={colors.text}
          />
        }
      >
        {rows.length === 0 ? (
          <Text style={styles.empty}>
            {needle !== '' ? t('Nothing matches “{query}”.', { query: query.trim() }) : t('You do not hold anything yet.')}
          </Text>
        ) : (
          rows.map(({ asset, held, value, change }, index) => (
            <Rise key={asset.symbol} delay={staggerDelay(index)}>
              <CoinRow
                symbol={asset.symbol}
                name={asset.name}
                balance={
                  held === null ? undefined : `${formatAmount(held, asset.unit)} ${asset.symbol}`
                }
                value={value !== null ? formatFiat(value, currency) : undefined}
                changePercent={change ?? undefined}
                note={held === null ? t('Loading…') : undefined}
                onPress={() => router.push(`/coin/${asset.symbol}`)}
              />
            </Rise>
          ))
        )}
      </ScrollView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  searchRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  search: { flex: 1 },
  filter: {
    width: 52,
    height: 52,
    borderRadius: radius.input,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterActive: { borderColor: colors.text },
  filterNote: { ...typography.caption, color: colors.textMuted, marginTop: spacing.sm },
  list: { gap: spacing.md, paddingTop: spacing.lg, paddingBottom: spacing.xxxl },
  empty: { ...typography.bodySmall, color: colors.textMuted, textAlign: 'center' },
});
