import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';

import {
  Button,
  Card,
  CoinIcon,
  HistoryRow,
  PriceChart,
  ScreenBackground,
  ScreenHeader,
} from '@/components';
import { Pop, PressableScale, Rise, Skeleton, staggerDelay } from '@/motion';
import { assetsForNetwork } from '@/wallet/assets';
import { bitcoinExplorer } from '@/wallet/bitcoin';
import { formatAmount, shortenAddress, unitOf } from '@/wallet/chain';
import {
  CHART_RANGES,
  DEFAULT_RANGE,
  scaleSeries,
  type ChartRangeId,
  type PricePoint,
} from '@/wallet/chartData';
import { findCurrency } from '@/wallet/currency';
import { fiatValue, formatFiat, networkHasFiatValue } from '@/wallet/prices';
import { openExternal } from '@/wallet/openExternal';
import { HIDDEN } from '@/wallet/usePortfolio';
import { useBalance } from '@/wallet/useBalance';
import { useBitcoin } from '@/wallet/useBitcoin';
import { useHistory } from '@/wallet/useHistory';
import { usePrices } from '@/wallet/usePrices';
import { usePriceSeries } from '@/wallet/usePriceSeries';
import { useTokenBalances } from '@/wallet/useTokenBalances';
import { useWallet } from '@/wallet/WalletContext';
import { colors, radius, spacing, typography } from '@/theme';

type ChartMode = 'price' | 'balance';
type Tab = 'activity' | 'about';

/**
 * figma 249:1768 ("coin view").
 *
 * The chart lives inside the gradient card, as in the design: send and receive
 * pinned to its edges, the price and its move in a band across the top, a
 * price / balance switch, and the range pills at the foot. Under the card sit
 * the holding and its value, the action bar, and the activity.
 *
 * Ether, ERC-20s and bitcoin run through the same screen. They differ only in
 * where the balance and the history are read from.
 *
 * The cog is there for bitcoin, where it opens the bitcoin settings and the
 * private-key import. Two things in the design are not here: the star would
 * need a favourites list this build does not have, and an icon that does
 * nothing is worse than no icon; the "Videos" tab needs videos nobody has
 * made. The screen has Activity and About.
 */
export default function CoinDetail() {
  const { symbol } = useLocalSearchParams<{ symbol: string }>();
  const { network, addresses, currency, hideBalances } = useWallet();

  const asset = assetsForNetwork(network).find((candidate) => candidate.symbol === symbol);
  const isNative = symbol === network.currencySymbol;
  const isBitcoin = symbol === 'BTC';
  const token = asset?.token;
  const address = isBitcoin ? addresses?.bitcoin : addresses?.evm;

  const evm = addresses?.evm ?? null;
  const balance = useBalance(network, isNative ? evm : null);
  const tokens = useTokenBalances(network, token !== undefined ? evm : null);
  const history = useHistory(network, isNative || token !== undefined ? evm : null, token);
  const bitcoin = useBitcoin(isBitcoin ? (addresses?.bitcoin ?? null) : null, true);

  const [range, setRange] = useState<ChartRangeId>(DEFAULT_RANGE);
  const [selectedMode, setMode] = useState<ChartMode>('price');
  const mode = hideBalances ? 'price' : selectedMode;
  const [tab, setTab] = useState<Tab>('activity');
  const [scrubbed, setScrubbed] = useState<PricePoint | null>(null);

  // The bitcoin address is derived on mainnet whatever EVM network is selected,
  // so its balance is real money and carries a real fiat value even while the
  // Ethereum side is on a testnet.
  const showFiat = isBitcoin || networkHasFiatValue(network);
  const unit = asset?.unit ?? unitOf(network);

  const spot = usePrices(showFiat && asset ? [symbol] : [], currency);
  const chart = usePriceSeries(showFiat && asset ? symbol : null, range, currency);
  const price = spot.prices[symbol];

  const held = isBitcoin
    ? (bitcoin.balance?.confirmed ?? null)
    : token !== undefined
      ? (tokens.balances[symbol] ?? null)
      : balance.value;
  const holdingFiat =
    held !== null && price !== undefined ? fiatValue(held, unit.decimals, price) : null;

  // The balance view draws the holding at past prices, so it needs a holding.
  const heldCoins = held !== null ? Number(formatAmount(held, { ...unit, precision: 18 })) : null;
  const series = useMemo(() => {
    if (chart.series === null) return null;
    if (mode === 'price') return chart.series;
    return heldCoins === null ? null : scaleSeries(chart.series, heldCoins);
  }, [chart.series, mode, heldCoins]);

  // Bitcoin is read from its own explorer; everything else on the EVM side
  // shares the balance and history hooks.
  const loading = isBitcoin
    ? bitcoin.loading
    : balance.loading || tokens.loading || history.loading;
  const balanceError = isBitcoin ? bitcoin.error : token
    ? tokens.error ?? (!tokens.loading && held === null ? 'Token balance unavailable.' : null)
    : balance.error;
  const entries = isBitcoin ? bitcoin.entries : history.entries;
  const historyError = isBitcoin ? bitcoin.error : history.error;
  const refresh = () => {
    if (showFiat) {
      spot.refresh();
      chart.refresh();
    }
    if (isBitcoin) {
      bitcoin.refresh();
      return;
    }
    if (isNative) balance.refresh();
    if (token) tokens.refresh();
    history.refresh();
  };
  const pending = bitcoin.balance?.pending ?? 0n;
  const currencyLabel = findCurrency(currency)?.label ?? currency.toUpperCase();

  // What the band across the top of the card shows: the point under the finger
  // while scrubbing, otherwise now.
  const headline =
    scrubbed !== null ? scrubbed.price : mode === 'balance' ? holdingFiat : (price ?? null);
  const change = series?.changePercent ?? null;

  if (!asset) {
    return (
      <ScreenBackground>
        <ScreenHeader title="Asset unavailable" />
        <Text style={styles.activityText}>This asset is unavailable on {network.name}.</Text>
        <Button label="View supported assets" onPress={() => router.replace('/assets')} />
      </ScreenBackground>
    );
  }

  return (
    <ScreenBackground glow>
      <ScreenHeader
        title={`${asset?.name ?? symbol} (${symbol})`}
        right={
          isBitcoin ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Bitcoin settings"
              hitSlop={12}
              onPress={() => router.push('/bitcoin/settings')}
            >
              <Ionicons name="settings-outline" size={22} color={colors.text} />
            </Pressable>
          ) : undefined
        }
      />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.body}
        scrollEnabled={scrubbed === null}
        refreshControl={
          <RefreshControl refreshing={loading || spot.loading || chart.loading} onRefresh={refresh} tintColor={colors.text} />
        }
      >
        <View style={styles.cardWrap}>
          <Pop style={styles.halo}>
            <View style={[styles.ring, styles.ringOuter]} />
            <View style={[styles.ring, styles.ringInner]} />
            <View style={styles.iconBorder}>
              <CoinIcon symbol={symbol} size={72} />
            </View>
          </Pop>

          <Rise delay={60}>
            <LinearGradient
              colors={colors.gradientHero}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 1 }}
              style={styles.card}
            >
              <View style={styles.edgeRow}>
                <EdgePill
                  side="left"
                  label="Send"
                  icon="trending-up"
                  onPress={() => router.push(`/send/${symbol}`)}
                />
                <EdgePill
                  side="right"
                  label="Receive"
                  icon="trending-down"
                  onPress={() => router.push(`/receive/${symbol}`)}
                />
              </View>

              <View style={styles.band}>
                {showFiat ? (
                  <>
                    <Text style={styles.bandLabel}>
                      {scrubbed !== null
                        ? new Date(scrubbed.timestamp).toLocaleString()
                        : mode === 'balance'
                          ? `Your ${symbol}`
                          : 'Current Coin Price'}
                      <Text style={styles.bandDot}> ● </Text>
                      in {currencyLabel}
                    </Text>
                    {headline !== null ? (
                      <Text style={styles.bandValue}>{formatFiat(headline, currency)}</Text>
                    ) : (
                      spot.loading || (mode === 'balance' && loading) ? (
                        <Skeleton width={150} height={36} style={styles.bandSkeleton} />
                      ) : (
                        <Text style={styles.onCardText}>{mode === 'balance' && held === null
                          ? 'Balance unavailable' : 'Price unavailable'}</Text>
                      )
                    )}
                  </>
                ) : (
                  <>
                    <Text style={styles.bandLabel}>Test coins</Text>
                    <Text style={styles.bandValue}>No market price</Text>
                  </>
                )}
              </View>

              {showFiat ? (
                <>
                  {change !== null ? (
                    <View
                      style={styles.changePill}
                      accessibilityLabel={`${change >= 0 ? 'Up' : 'Down'} ${Math.abs(change).toFixed(2)} percent over ${range}`}
                    >
                      <Ionicons
                        name={change >= 0 ? 'arrow-up' : 'arrow-down'}
                        size={18}
                        color={colors.textInverse}
                      />
                      <Text style={styles.changeText}>{Math.abs(change).toFixed(2)}%</Text>
                    </View>
                  ) : null}

                  {!hideBalances ? <View style={styles.segment}>
                    {(['price', 'balance'] as const).map((option) => (
                      <Pressable
                        key={option}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: option === mode }}
                        onPress={() => setMode(option)}
                        style={[styles.segmentItem, option === mode && styles.segmentActive]}
                      >
                        <Text style={styles.segmentText}>
                          {option === 'price' ? 'Price' : 'Balance'}
                        </Text>
                      </Pressable>
                    ))}
                  </View> : null}

                  <View style={styles.chartArea}>
                    {chart.error !== null ? (
                      <View style={styles.chartMessage}>
                        <Text style={styles.onCardText}>{chart.error}</Text>
                        <Button label="Try again" variant="glass" onPress={chart.refresh} />
                      </View>
                    ) : mode === 'balance' && heldCoins === null ? (
                      <View style={styles.chartMessage}>
                        <Text style={styles.onCardText}>
                          {balanceError ?? 'Waiting for your balance…'}
                        </Text>
                      </View>
                    ) : series !== null ? (
                      <PriceChart
                        series={series}
                        currency={currency}
                        height={150}
                        variant="card"
                        onScrub={setScrubbed}
                      />
                    ) : (
                      <View style={styles.chartMessage}>
                        <ActivityIndicator color={colors.text} />
                      </View>
                    )}
                  </View>

                  {mode === 'balance' ? (
                    <Text style={styles.chartNote}>
                      What you hold now, at each past price — not a record of past balances.
                    </Text>
                  ) : null}

                  <View style={styles.ranges}>
                    {CHART_RANGES.map((entry) => (
                      <Pressable
                        key={entry.id}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: entry.id === range }}
                        onPress={() => setRange(entry.id)}
                        style={[styles.rangePill, entry.id === range && styles.rangePillActive]}
                      >
                        <Text style={styles.rangeText}>{entry.id}</Text>
                      </Pressable>
                    ))}
                  </View>
                </>
              ) : (
                <Text style={[styles.onCardText, styles.testnetNote]}>
                  {network.name} coins are free and have no market, so there is no price to chart.
                  Pick a real network under Settings › Network to see real prices.
                </Text>
              )}
            </LinearGradient>
          </Rise>
        </View>

        <Rise delay={140}>
          <View
            style={styles.holding}
            accessible
            accessibilityLabel={
              hideBalances ? 'Balance hidden' : held !== null ? `${formatAmount(held, unit)} ${symbol}` : 'Balance unavailable'
            }
          >
            <View style={styles.holdingSide}>
              {hideBalances || held !== null ? (
                <Text style={styles.holdingAmount} adjustsFontSizeToFit numberOfLines={1}>
                  {hideBalances || held === null ? HIDDEN : formatAmount(held, unit)}
                </Text>
              ) : loading && balanceError === null ? (
                // A grey bar while it loads: not a zero, and not a guess.
                <Skeleton width={90} height={28} />
              ) : (
                <Text style={styles.holdingAmount}>—</Text>
              )}
              <Text style={styles.holdingLabel}>{symbol}</Text>
            </View>
            <View style={styles.holdingDivider} />
            <View style={styles.holdingSide}>
              <Text style={styles.holdingValue} adjustsFontSizeToFit numberOfLines={1}>
                {hideBalances ? HIDDEN : holdingFiat !== null ? formatFiat(holdingFiat, currency) : '—'}
              </Text>
              <Text style={styles.holdingLabel}>Value</Text>
            </View>
          </View>
        </Rise>

        {/* Unconfirmed coins are called out, never folded into the balance:
            a transaction in the mempool can still be replaced or dropped. */}
        {isBitcoin && !hideBalances && pending !== 0n ? (
          <Text style={styles.pending}>
            {pending > 0n ? '+' : '−'}
            {formatAmount(pending < 0n ? -pending : pending, unit)} {symbol} unconfirmed
          </Text>
        ) : null}

        {balanceError !== null ? <Text style={styles.error}>{balanceError}</Text> : null}

        {isBitcoin ? (
          <Card style={styles.notice}>
            <Ionicons name="information-circle-outline" size={20} color={colors.textMuted} />
            <Text style={styles.noticeText}>
              Read live from the bitcoin chain, for the one address shown under Receive. This is
              mainnet: real money, whatever network the Ethereum side is on.
            </Text>
          </Card>
        ) : (
          network.isMainnet ? <ActionBar symbol={symbol} native={isNative} /> : null
        )}

        {token !== undefined ? (
          <Card style={styles.notice}>
            <Ionicons name="information-circle-outline" size={20} color={colors.textMuted} />
            <Text style={styles.noticeText}>
              {symbol} is an ERC-20 on {network.name}. Sending it still costs gas in{' '}
              {network.currencySymbol}, which is deducted from your {network.currencySymbol}{' '}
              balance, not from your {symbol}.
            </Text>
          </Card>
        ) : null}

        <View style={styles.tabs}>
          {(['activity', 'about'] as const).map((option) => (
            <Pressable
              key={option}
              accessibilityRole="tab"
              accessibilityState={{ selected: option === tab }}
              onPress={() => setTab(option)}
              style={[styles.tab, option === tab && styles.tabActive]}
            >
              <Text style={[styles.tabText, option === tab && styles.tabTextActive]}>
                {option === 'activity' ? 'ACTIVITY' : 'ABOUT'}
              </Text>
            </Pressable>
          ))}
        </View>

        {tab === 'about' ? (
          <About
            name={asset?.name ?? symbol}
            symbol={symbol}
            networkName={isBitcoin ? 'Bitcoin mainnet' : network.name}
            contract={token?.address ?? null}
            decimals={unit.decimals}
            address={address ?? null}
            explorerUrl={
              address === undefined || address === null
                ? null
                : isBitcoin
                  ? bitcoinExplorer.address(address)
                  : token !== undefined
                    ? network.explorerAddressUrl(token.address)
                    : network.explorerAddressUrl(address)
            }
          />
        ) : historyError !== null ? (
          <Card style={styles.activity}>
            <Text style={styles.activityText}>{historyError}</Text>
            <Button label="Try again" variant="ghost" onPress={refresh} />
          </Card>
        ) : loading && entries.length === 0 ? (
          <Card style={styles.activity}>
            <ActivityIndicator color={colors.text} />
          </Card>
        ) : entries.length === 0 ? (
          <Text style={styles.activityEmpty}>
            You don’t have any {symbol} activity yet. Anything you send or receive will show up
            here.
          </Text>
        ) : (
          <View style={styles.historyList}>
            {entries.map((entry, index) => (
              // Several transfers can share one transaction, so the hash alone
              // is not a unique key.
              <Rise key={`${entry.hash}-${index}`} delay={staggerDelay(index)}>
                <HistoryRow
                  entry={entry}
                  hidden={hideBalances}
                  unit={unit}
                  onPress={() =>
                    openExternal(
                      isBitcoin
                        ? bitcoinExplorer.tx(entry.hash)
                        : network.explorerTxUrl(entry.hash),
                    )
                  }
                />
              </Rise>
            ))}
          </View>
        )}
      </ScrollView>
    </ScreenBackground>
  );
}

/** figma: the black Send / Receive pills that sit flush on the card's edges. */
function EdgePill({
  side,
  label,
  icon,
  onPress,
}: {
  side: 'left' | 'right';
  label: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  onPress: () => void;
}) {
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={[styles.edgePill, side === 'left' ? styles.edgeLeft : styles.edgeRight]}
    >
      {side === 'right' ? <Ionicons name={icon} size={18} color={colors.text} /> : null}
      <Text style={styles.edgeText}>{label}</Text>
      {side === 'left' ? <Ionicons name={icon} size={18} color={colors.text} /> : null}
    </PressableScale>
  );
}

/**
 * figma: the gradient bar of round actions under the card.
 *
 * The design's third action is "Shop", which this wallet has no shop behind;
 * the slot sells instead, which is the other half of what the ramp does.
 */
function ActionBar({ symbol, native }: { symbol: string; native: boolean }) {
  const actions = [
    { label: 'Swap', icon: 'repeat', onPress: () => router.push({
      pathname: '/(wallet)/swap', params: { sell: symbol, request: String(Date.now()) },
    }) },
    { label: 'Buy', icon: 'logo-usd', onPress: () => router.push('/buy') },
    {
      label: 'Sell',
      icon: 'cash-outline',
      onPress: () => router.push({ pathname: '/buy', params: { side: 'sell' } }),
    },
  ] as const;
  const available = native ? actions : actions.slice(0, 1);

  return (
    <View style={styles.actionsBlock}>
      <LinearGradient
        colors={colors.gradientHero}
        start={{ x: 0, y: 0.5 }}
        end={{ x: 1, y: 0.5 }}
        style={styles.actionBar}
      >
        {available.map((action, index) => (
          <React.Fragment key={action.label}>
            {index > 0 ? <View style={styles.actionDivider} /> : null}
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={`${action.label} ${symbol}`}
              onPress={action.onPress}
              pressedScale={0.9}
              style={styles.actionButton}
            >
              <Ionicons name={action.icon} size={24} color={colors.text} />
            </PressableScale>
          </React.Fragment>
        ))}
      </LinearGradient>
      <View style={styles.actionLabels}>
        {available.map((action) => (
          <Text key={action.label} style={styles.actionLabel}>
            {action.label}
          </Text>
        ))}
      </View>
    </View>
  );
}

/** Facts about the asset that can be checked against an explorer. */
function About({
  name,
  symbol,
  networkName,
  contract,
  decimals,
  address,
  explorerUrl,
}: {
  name: string;
  symbol: string;
  networkName: string;
  contract: string | null;
  decimals: number;
  address: string | null;
  explorerUrl: string | null;
}) {
  const [copied, setCopied] = useState(false);

  const rows: [string, string][] = [
    ['Asset', `${name} (${symbol})`],
    ['Network', networkName],
    ['Type', contract === null ? 'Native coin' : 'ERC-20 token'],
    ...(contract !== null
      ? ([['Contract', shortenAddress(contract, 10, 8)]] as [string, string][])
      : []),
    ['Decimals', String(decimals)],
  ];

  return (
    <Card style={styles.about}>
      {rows.map(([label, value]) => (
        <View key={label} style={styles.aboutRow}>
          <Text style={styles.aboutLabel}>{label}</Text>
          <Text style={styles.aboutValue}>{value}</Text>
        </View>
      ))}

      {address !== null ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Copy your ${symbol} address`}
          onPress={async () => {
            try {
              if (await Clipboard.setStringAsync(address) === false) throw new Error();
              setCopied(true);
            } catch {
              Alert.alert('Could not copy address', 'Try again or use the Receive screen.');
            }
          }}
          style={styles.aboutRow}
        >
          <Text style={styles.aboutLabel}>Your address</Text>
          <Text style={styles.aboutValue}>{copied ? 'Copied' : shortenAddress(address, 8, 6)}</Text>
        </Pressable>
      ) : null}

      {explorerUrl !== null ? (
        <Button
          label="Open in explorer"
          variant="ghost"
          onPress={() => openExternal(explorerUrl)}
        />
      ) : null}
    </Card>
  );
}

/** figma: halo 214pt across, sitting over the card's top edge. */
const HALO = 150;
const CARD_OVERLAP = 46;

const styles = StyleSheet.create({
  body: {
    gap: spacing.xl,
    paddingBottom: spacing.xxxl,
  },
  cardWrap: {
    alignItems: 'stretch',
  },
  halo: {
    alignSelf: 'center',
    width: HALO,
    height: HALO,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: -CARD_OVERLAP - HALO / 2 + 44,
    zIndex: 2,
  },
  ring: {
    position: 'absolute',
    borderWidth: 1,
    borderColor: 'rgba(240, 122, 36, 0.35)',
  },
  ringOuter: { width: HALO, height: HALO, borderRadius: HALO / 2 },
  ringInner: {
    width: HALO * 0.74,
    height: HALO * 0.74,
    borderRadius: HALO * 0.37,
    borderColor: 'rgba(176, 47, 203, 0.45)',
  },
  iconBorder: {
    borderRadius: 50,
    borderWidth: 4,
    borderColor: colors.text,
  },
  card: {
    borderRadius: radius.sheet + 4,
    paddingTop: 44,
    paddingBottom: spacing.lg,
    overflow: 'hidden',
    gap: spacing.md,
  },
  edgeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  edgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    height: 46,
    paddingHorizontal: spacing.lg,
    backgroundColor: '#101010',
  },
  edgeLeft: {
    borderTopRightRadius: radius.pill,
    borderBottomRightRadius: radius.pill,
  },
  edgeRight: {
    borderTopLeftRadius: radius.pill,
    borderBottomLeftRadius: radius.pill,
  },
  edgeText: {
    ...typography.bodySmall,
    color: colors.text,
  },
  band: {
    alignItems: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.lg,
    backgroundColor: 'rgba(0, 0, 0, 0.18)',
  },
  bandLabel: {
    ...typography.bodySmall,
    color: colors.text,
    textAlign: 'center',
  },
  bandDot: {
    color: colors.gradient[1],
  },
  bandValue: {
    ...typography.headline,
    fontSize: 34,
    lineHeight: 42,
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  bandSkeleton: {
    marginVertical: 3,
  },
  changePill: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    height: 40,
    marginTop: -spacing.xxl,
    paddingHorizontal: spacing.xl,
    borderRadius: radius.pill,
    backgroundColor: colors.text,
  },
  changeText: {
    ...typography.bodySmall,
    color: colors.textInverse,
    fontVariant: ['tabular-nums'],
  },
  segment: {
    alignSelf: 'center',
    flexDirection: 'row',
    padding: 3,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(0, 0, 0, 0.22)',
  },
  segmentItem: {
    height: 38,
    paddingHorizontal: spacing.xl,
    borderRadius: radius.pill,
    justifyContent: 'center',
  },
  segmentActive: {
    backgroundColor: '#101010',
  },
  segmentText: {
    ...typography.bodySmall,
    color: colors.text,
  },
  chartArea: {
    minHeight: 196,
    justifyContent: 'center',
  },
  chartMessage: {
    height: 196,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.lg,
    paddingHorizontal: spacing.xl,
  },
  onCardText: {
    ...typography.bodySmall,
    color: colors.text,
    textAlign: 'center',
  },
  chartNote: {
    ...typography.caption,
    color: colors.text,
    opacity: 0.85,
    textAlign: 'center',
    paddingHorizontal: spacing.lg,
  },
  testnetNote: {
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.xl,
  },
  ranges: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
  },
  rangePill: {
    flex: 1,
    minHeight: 42,
    borderRadius: radius.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rangePillActive: {
    backgroundColor: '#101010',
  },
  rangeText: {
    ...typography.bodySmall,
    color: colors.text,
  },
  holding: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  holdingSide: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  holdingDivider: {
    width: 1,
    height: 44,
    backgroundColor: colors.border,
  },
  holdingAmount: {
    ...typography.title,
    color: colors.gradient[1],
    fontVariant: ['tabular-nums'],
  },
  holdingValue: {
    ...typography.title,
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  holdingLabel: {
    ...typography.bodySmall,
    color: colors.textMuted,
  },
  pending: {
    ...typography.bodySmall,
    color: colors.textMuted,
    textAlign: 'center',
  },
  error: {
    ...typography.bodySmall,
    color: colors.negative,
    textAlign: 'center',
  },
  actionsBlock: {
    gap: spacing.md,
  },
  actionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 72,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  actionButton: {
    flex: 1,
    height: 72,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionDivider: {
    width: 1,
    height: 28,
    backgroundColor: 'rgba(255, 255, 255, 0.35)',
  },
  actionLabels: {
    flexDirection: 'row',
  },
  actionLabel: {
    ...typography.bodySmall,
    flex: 1,
    color: colors.textMuted,
    textAlign: 'center',
  },
  notice: {
    flexDirection: 'row',
    gap: spacing.md,
    padding: spacing.lg,
  },
  noticeText: {
    ...typography.bodySmall,
    flex: 1,
    color: colors.textMuted,
  },
  tabs: {
    flexDirection: 'row',
    gap: spacing.xl,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  tab: {
    paddingVertical: spacing.md,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
    marginBottom: -1,
  },
  tabActive: {
    borderBottomColor: colors.text,
  },
  tabText: {
    ...typography.body,
    color: colors.textMuted,
  },
  tabTextActive: {
    color: colors.text,
  },
  activity: {
    gap: spacing.lg,
    padding: spacing.lg,
  },
  activityText: {
    ...typography.bodySmall,
    color: colors.textMuted,
  },
  activityEmpty: {
    ...typography.bodySmall,
    color: colors.textMuted,
  },
  historyList: {
    gap: spacing.md,
  },
  about: {
    gap: spacing.md,
    padding: spacing.lg,
  },
  aboutRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.lg,
  },
  aboutLabel: {
    ...typography.bodySmall,
    color: colors.textMuted,
  },
  aboutValue: {
    ...typography.bodySmall,
    color: colors.text,
    flexShrink: 1,
    textAlign: 'right',
  },
});
