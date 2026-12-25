import React, { useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';

import { CoinIcon, CoinRow, ScreenBackground } from '@/components';
import { PressableScale, Rise, Skeleton, staggerDelay } from '@/motion';
import { assetsForNetwork } from '@/wallet/assets';
import { formatAmount, formatCoin, shortenAddress } from '@/wallet/chain';
import { changeFor, fetchMarkets, type MarketCoin } from '@/wallet/markets';
import {
  fiatValue,
  formatFiat,
  networkHasFiatValue,
  portfolioChange,
  portfolioTotal,
} from '@/wallet/prices';
import { usePrices } from '@/wallet/usePrices';
import { useBalance } from '@/wallet/useBalance';
import { useBitcoin } from '@/wallet/useBitcoin';
import { useTokenBalances } from '@/wallet/useTokenBalances';
import { useWallet } from '@/wallet/WalletContext';
import { colors, radius, spacing, typography } from '@/theme';
import { formatNumber, t } from '@/i18n';

/**
 * figma 249:680 ("get started v2") — balance card over the action row and the
 * asset list.
 *
 * The fiat total is shown only on mainnet. Testnet coins do not trade, so a
 * dollar figure for them would be invented; the card shows the coin amount and
 * says so instead.
 */
export default function Portfolio() {
  const { network, addresses, currency, hideBalances, setHideBalances } = useWallet();
  /** A figure, or dots when balances are hidden. Applied to every amount on this screen. */
  const shown = (text: string) => (hideBalances ? HIDDEN : text);
  const balance = useBalance(network, addresses?.evm ?? null);
  const bitcoin = useBitcoin(addresses?.bitcoin ?? null);
  const tokens = useTokenBalances(network, addresses?.evm ?? null);
  const assets = assetsForNetwork(network);

  const showFiat = networkHasFiatValue(network);
  // Every symbol, on every network: a testnet coin has no market and is
  // dropped by the price feed anyway, while the bitcoin address is derived on
  // mainnet regardless, so its value is real even here.
  const { prices, error: priceError } = usePrices(
    assets.map((asset) => asset.symbol),
    currency,
  );

  /** What this asset's row can actually show, or null when nothing was read. */
  const amountOf = (asset: (typeof assets)[number]): bigint | null => {
    if (asset.symbol === network.currencySymbol) return balance.value;
    if (asset.symbol === 'BTC') return bitcoin.balance?.confirmed ?? null;
    return tokens.balances[asset.symbol] ?? null;
  };

  const holdings = assets
    .map((asset) => ({
      symbol: asset.symbol,
      amount: amountOf(asset),
      decimals: asset.unit.decimals,
    }))
    .filter(
      (holding): holding is { symbol: string; amount: bigint; decimals: number } =>
        holding.amount !== null,
    );

  // The card sums every holding that could be priced and names the rest, so a
  // total is never quietly short of an asset the wallet actually holds.
  const { total, unpriced } = portfolioTotal(holdings, prices);

  // The day's move is a garnish: without market data the card simply has no
  // such line, and it is never built from only some of the holdings.
  const [markets, setMarkets] = useState<{ currency: string; coins: MarketCoin[] } | null>(null);
  useEffect(() => {
    if (!showFiat) return;
    let cancelled = false;
    fetchMarkets(currency)
      .then((coins) => {
        if (!cancelled) setMarkets({ currency, coins });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [currency, showFiat]);
  const coins = markets !== null && markets.currency === currency ? markets.coins : [];
  const dayChange = showFiat
    ? portfolioChange(
        holdings,
        prices,
        Object.fromEntries(
          holdings.map((holding) => [holding.symbol, changeFor(holding.symbol, coins)]),
        ),
      )
    : null;
  const nativeAmount = balance.value;
  const nativeFiat = showFiat && holdings.length > 0 ? total : null;
  const loading = balance.loading || bitcoin.loading || tokens.loading;
  // Every balance was read and every one is zero: a new wallet, on a network
  // where coins can be bought. Nothing is claimed while a balance is unread.
  const isEmpty =
    showFiat &&
    holdings.length === assets.length &&
    holdings.every((holding) => holding.amount === 0n);
  const refreshAll = () => {
    balance.refresh();
    bitcoin.refresh();
    tokens.refresh();
  };

  return (
    <ScreenBackground glow>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={loading} onRefresh={refreshAll} tintColor={colors.text} />
        }
      >
        <View style={styles.topBar}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('Network: {name}. Change network', { name: network.name })}
            hitSlop={8}
            onPress={() => router.push('/network')}
          >
            <Text style={styles.greeting}>{t('Main balance')}</Text>
            <View style={styles.networkRow}>
              <Text style={styles.networkName}>{network.name}</Text>
              <Ionicons name="chevron-down" size={16} color={colors.text} />
            </View>
          </Pressable>
          <View style={styles.topActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('History')}
              hitSlop={12}
              onPress={() => router.push('/history')}
            >
              <Ionicons name="time-outline" size={22} color={colors.text} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('Settings')}
              hitSlop={12}
              onPress={() => router.push('/(wallet)/settings')}
            >
              <Ionicons name="settings-outline" size={22} color={colors.text} />
            </Pressable>
          </View>
        </View>

        <Rise>
          <LinearGradient
            colors={colors.gradientHero}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.balanceCard}
          >
            <View style={styles.balanceHead}>
              <Text style={styles.balanceLabel}>
                {showFiat ? t('Total balance') : t('Test balance — not real money')}
              </Text>
              <Pressable
                accessibilityRole="switch"
                accessibilityState={{ checked: hideBalances }}
                accessibilityLabel={t('Hide balances')}
                hitSlop={12}
                onPress={() => setHideBalances(!hideBalances)}
              >
                <Ionicons
                  name={hideBalances ? 'eye-off-outline' : 'eye-outline'}
                  size={20}
                  color={colors.text}
                />
              </Pressable>
            </View>

            {nativeFiat !== null ? (
              <Text style={styles.balanceValue} accessibilityRole="text">
                {shown(formatFiat(nativeFiat, currency))}
              </Text>
            ) : nativeAmount !== null ? (
              <Text style={styles.balanceValue} accessibilityRole="text">
                {shown(`${formatCoin(nativeAmount, network)} ${network.currencySymbol}`)}
              </Text>
            ) : balance.error !== null ? (
              <Text style={styles.balanceValue}>—</Text>
            ) : (
              // Still loading: a bar the shape of the figure, never a number.
              <Skeleton width={190} height={40} style={styles.balanceSkeleton} />
            )}

            {nativeFiat !== null && dayChange !== null && !hideBalances ? (
              <View style={styles.dayChange}>
                <Ionicons
                  name={dayChange.amount >= 0 ? 'arrow-up' : 'arrow-down'}
                  size={14}
                  color={colors.text}
                />
                <Text style={styles.dayChangeText}>{t('{value} ({percent}%) today', { value: formatFiat(Math.abs(dayChange.amount), currency), percent: formatNumber(Math.abs(dayChange.percent)) })}</Text>
              </View>
            ) : null}

            {nativeFiat !== null && nativeAmount !== null ? (
              <Text style={styles.balanceSub}>
                {shown(`${formatCoin(nativeAmount, network)} ${network.currencySymbol}`)}
              </Text>
            ) : null}

            {showFiat && nativeFiat === null && nativeAmount !== null ? (
              <Text style={styles.balanceSub}>{t('{value} — showing coin amount only', { value: priceError ?? t('Price unavailable') })}</Text>
            ) : null}

            {/* A total that silently drops an asset is worse than one that says
              which asset it dropped. */}
            {nativeFiat !== null && unpriced.length > 0 ? (
              <Text style={styles.balanceSub}>{t('Not counted: {unpriced} — no price available', { unpriced: unpriced.join(', ') })}</Text>
            ) : null}

            {addresses !== null ? (
              <Text style={styles.address}>{shortenAddress(addresses.evm)}</Text>
            ) : null}

            {balance.error !== null ? (
              <Text style={styles.balanceError}>{balance.error}</Text>
            ) : null}
          </LinearGradient>
        </Rise>

        {/* The four everyday actions. Sell, staking, NFTs and markets live in
            the More tab, so this row stays calm instead of two rows of
            differently sized buttons. */}
        <View style={styles.actions}>
          <ActionButton
            icon="arrow-up"
            label={t('Send')}
            onPress={() => router.push(`/send/${network.currencySymbol}`)}
          />
          <ActionButton
            icon="arrow-down"
            label={t('Receive')}
            onPress={() => router.push(`/receive/${network.currencySymbol}`)}
          />
          <ActionButton
            icon="swap-horizontal"
            label={t('Swap')}
            onPress={() => router.push('/(wallet)/swap')}
          />
          <ActionButton icon="card-outline" label={t('Buy')} onPress={() => router.push('/buy')} />
        </View>

        {isEmpty ? (
          <Rise delay={80}>
            <View style={styles.fund} accessibilityRole="summary">
              <View style={styles.fundText}>
                <Text style={styles.fundTitle}>{t('Your wallet is ready')}</Text>
                <Text style={styles.fundBody}>{t('Add your first coins: buy with a card, or receive from another wallet or exchange.')}</Text>
              </View>
              <View style={styles.fundActions}>
                <Pressable
                  style={[styles.fundButton, styles.fundButtonPrimary]}
                  accessibilityRole="button"
                  accessibilityLabel={t('Buy crypto')}
                  onPress={() => router.push('/buy')}
                >
                  <Text style={styles.fundButtonPrimaryText}>{t('Buy crypto')}</Text>
                </Pressable>
                <Pressable
                  style={styles.fundButton}
                  accessibilityRole="button"
                  onPress={() => router.push(`/receive/${network.currencySymbol}`)}
                >
                  <Text style={styles.fundButtonText}>{t('Deposit')}</Text>
                </Pressable>
              </View>
            </View>
          </Rise>
        ) : null}

        <View style={styles.sectionHead}>
          <Text style={styles.sectionTitle}>{t('Assets')}</Text>
          <Pressable accessibilityRole="button" hitSlop={12} onPress={() => router.push('/assets')}>
            <Text style={styles.seeAll}>{t('See all')}</Text>
          </Pressable>
        </View>

        <View style={styles.assets}>
          {assets.map((asset, index) => {
            const held = amountOf(asset);
            const assetPrice = prices[asset.symbol];
            const rowFiat =
              held !== null && assetPrice !== undefined
                ? fiatValue(held, asset.unit.decimals, assetPrice)
                : null;

            return (
              <Rise key={asset.symbol} delay={staggerDelay(index, 120)}>
                <CoinRow
                  symbol={asset.symbol}
                  name={asset.name}
                  balance={
                    held === null
                      ? undefined
                      : shown(`${formatAmount(held, asset.unit)} ${asset.symbol}`)
                  }
                  value={rowFiat !== null ? shown(formatFiat(rowFiat, currency)) : undefined}
                  // The note explains what the row cannot do; once a balance is
                  // real, only the missing half is still worth saying.
                  price={
                    showFiat && assetPrice !== undefined
                      ? formatFiat(assetPrice, currency)
                      : undefined
                  }
                  priceChangePercent={changeFor(asset.symbol, coins)}
                  note={asset.support === 'full' && held !== null ? undefined : asset.note}
                  onPress={() => router.push(`/coin/${asset.symbol}`)}
                />
              </Rise>
            );
          })}
        </View>

        {!network.isMainnet ? (
          <Pressable
            style={styles.faucet}
            onPress={() => router.push('/(wallet)/settings')}
            accessibilityRole="button"
          >
            <CoinIcon symbol={network.currencySymbol} size={28} />
            <Text style={styles.faucetText}>{t('You are on {name}. Coins here have no value — get some free from a faucet to try a transfer.', { name: network.name })}</Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </ScreenBackground>
  );
}

/** What stands in for an amount while balances are hidden. */
const HIDDEN = '••••••';

function ActionButton({
  icon,
  label,
  onPress,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress: () => void;
}) {
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      pressedScale={0.94}
      style={styles.action}
    >
      <View style={styles.actionCircle}>
        <Ionicons name={icon} size={22} color={colors.text} />
      </View>
      <Text style={styles.actionLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
        {label}
      </Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  seeAll: {
    ...typography.bodySmall,
    color: colors.gradient[1],
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xl,
  },
  content: {
    gap: spacing.xl,
    paddingBottom: spacing.xxxl,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  greeting: {
    ...typography.bodySmall,
    color: colors.textMuted,
  },
  networkRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  networkName: {
    ...typography.body,
    color: colors.text,
  },
  balanceCard: {
    gap: spacing.sm,
    padding: spacing.xl,
    borderRadius: radius.sheet,
  },
  dayChange: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(0, 0, 0, 0.22)',
  },
  dayChangeText: { ...typography.caption, color: colors.text },
  balanceHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  balanceLabel: {
    ...typography.bodySmall,
    color: colors.text,
    opacity: 0.9,
  },
  balanceSkeleton: { marginVertical: 2 },
  balanceValue: {
    ...typography.displayLarge,
    color: colors.text,
  },
  balanceSub: {
    ...typography.bodySmall,
    color: colors.text,
    opacity: 0.9,
  },
  address: {
    ...typography.bodySmall,
    color: colors.text,
    opacity: 0.85,
  },
  balanceError: {
    ...typography.caption,
    color: colors.text,
    opacity: 0.9,
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  action: {
    flex: 1,
    alignItems: 'center',
    gap: spacing.sm,
  },
  actionCircle: {
    width: 58,
    height: 58,
    borderRadius: 29,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  actionPressed: {
    backgroundColor: colors.surfacePressed,
  },
  actionLabel: {
    ...typography.bodySmall,
    color: colors.text,
  },
  sectionTitle: {
    ...typography.title,
    color: colors.text,
  },
  assets: {
    gap: spacing.md,
  },
  fund: {
    gap: spacing.lg,
    padding: spacing.lg,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.gradient[0],
  },
  fundText: {
    gap: spacing.xs,
  },
  fundTitle: {
    ...typography.body,
    fontWeight: '700',
    color: colors.text,
  },
  fundBody: {
    ...typography.bodySmall,
    color: colors.textMuted,
  },
  fundActions: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  fundButton: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: spacing.md,
    borderRadius: radius.pill,
    backgroundColor: colors.surfacePressed,
  },
  fundButtonPrimary: {
    backgroundColor: colors.text,
  },
  fundButtonText: {
    ...typography.bodySmall,
    fontWeight: '600',
    color: colors.text,
  },
  fundButtonPrimaryText: {
    ...typography.bodySmall,
    fontWeight: '700',
    color: colors.background,
  },
  faucet: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
  },
  faucetText: {
    ...typography.caption,
    flex: 1,
    color: colors.textMuted,
  },
});
