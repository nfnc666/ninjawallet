import React, { useEffect, useState } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import Svg, { Path } from 'react-native-svg';

import { NinjaLogo, ScreenBackground } from '@/components';
import { PortfolioRow } from '@/components/PortfolioRow';
import { PressableScale, Rise, Skeleton, staggerDelay } from '@/motion';
import { canChooseBitcoinService } from '@/wallet/bitcoinService';
import { formatCoin, shortenAddress } from '@/wallet/chain';
import { formatFiat } from '@/wallet/prices';
import { HIDDEN, usePortfolio } from '@/wallet/usePortfolio';
import { colors, radius, spacing, typography } from '@/theme';

export default function Portfolio() {
  const { wallet, native, rows, fiat, dayChange, missing, unpriced, incomplete,
    priceError, loading, refresh } = usePortfolio();
  const { network, addresses, currency, hideBalances, setHideBalances } = wallet;
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);

  async function copyAddress() {
    if (!addresses) return;
    try {
      if (await Clipboard.setStringAsync(addresses.evm) === false) throw new Error();
      setCopied(true);
    } catch {
      Alert.alert('Could not copy address', 'Open Receive to view and share your full address.');
    }
  }

  const isEmpty = network.isMainnet && !hideBalances && !loading && rows.every((row) => row.held === 0n);
  const title = !network.isMainnet ? 'Test balance — not real money'
    : fiat === null && native.value !== null ? network.currencySymbol + ' balance'
    : incomplete ? 'Partial balance' : 'Total balance';
  const amount = fiat !== null ? formatFiat(fiat, currency) : native.value !== null
    ? `${formatCoin(native.value, network)} ${network.currencySymbol}` : null;

  return (
    <ScreenBackground glow>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={refresh} tintColor={colors.text} />}
      >
        <View style={styles.topBar}>
          <NinjaLogo size={44} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Network: ${network.name}. Change network`}
            onPress={() => router.push('/network')}
            style={styles.network}
          >
            <View style={styles.networkRow}>
              <Text style={styles.networkName}>{network.name}</Text>
              <Ionicons name="chevron-down" size={15} color={colors.textMuted} />
            </View>
            <Text style={styles.caption}>{network.isMainnet ? 'Mainnet' : 'Test network'}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="History" style={styles.tool}
            onPress={() => router.push('/history')}>
            <Ionicons name="time-outline" size={23} color={colors.text} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Settings" style={styles.tool}
            onPress={() => router.push('/(wallet)/settings')}>
            <Ionicons name="settings-outline" size={22} color={colors.text} />
          </Pressable>
        </View>

        <Rise>
          <LinearGradient
            colors={['#482185', '#83268D', '#B33365', '#F88746']}
            locations={[0, 0.51, 0.78, 1]}
            start={{ x: 0, y: 0.22 }} end={{ x: 1, y: 0.85 }}
            style={styles.card}
          >
            <View pointerEvents="none" style={StyleSheet.absoluteFill}>
              <Svg width="100%" height="100%" viewBox="0 0 360 184" preserveAspectRatio="none">
                {Array.from({ length: 17 }, (_, i) => (
                  <Path key={i}
                    d={`M ${118 + i * 6} 210 C 270 ${173 + i * 3}, ${220 + i * 8} ${60 + i * 6}, 395 ${29 + i * 6}`}
                    stroke="#FFF2D4" strokeWidth={0.9} opacity={0.18 + i * 0.012} fill="none" />
                ))}
              </Svg>
            </View>
            <View style={styles.head}>
              <Text style={styles.label}>{title}</Text>
              <Pressable
                accessibilityRole="switch" accessibilityState={{ checked: hideBalances }}
                accessibilityLabel="Hide balances" hitSlop={12}
                onPress={() => setHideBalances(!hideBalances)}
              >
                <Ionicons name={hideBalances ? 'eye-off-outline' : 'eye-outline'} size={22} color={colors.text} />
              </Pressable>
            </View>
            {amount !== null || hideBalances || native.error ? (
              <Text style={[styles.value, amount && amount.length > 12 && styles.longValue]}>
                {hideBalances ? HIDDEN : amount ?? '—'}
              </Text>
            ) : <Skeleton width={184} height={42} />}

            {dayChange !== null && !hideBalances ? (
              <View style={styles.move}>
                <Ionicons name={dayChange.amount >= 0 ? 'arrow-up' : 'arrow-down'} size={14} color={colors.text} />
                <Text style={styles.moveText}>
                  {formatFiat(Math.abs(dayChange.amount), currency)} ({Math.abs(dayChange.percent).toFixed(2)}%) · 24h
                </Text>
              </View>
            ) : (
              <Text style={styles.scope}>
                {!network.isMainnet ? 'Bitcoin still uses real funds'
                  : incomplete ? 'Some values are unavailable' : `${network.name} + Bitcoin`}
              </Text>
            )}

            {addresses !== null ? (
              <Pressable style={styles.address} accessibilityRole="button" hitSlop={6}
                accessibilityLabel={`Copy ${network.name} address`} onPress={copyAddress}>
                <Text accessibilityLiveRegion="polite" style={styles.moveText}>
                  {copied ? 'Address copied' : shortenAddress(addresses.evm)}
                </Text>
                <Ionicons name={copied ? 'checkmark' : 'copy-outline'} size={14} color={colors.text} />
              </Pressable>
            ) : null}
          </LinearGradient>
        </Rise>

        {!loading && (incomplete || priceError || native.error) ? (
          <Pressable accessibilityRole="button" onPress={refresh} style={styles.notice}>
            <Ionicons name="alert-circle-outline" size={20} color={colors.warning} />
            <View style={styles.network}>
              {native.error ? <Text style={styles.noticeText}>{native.error}</Text> : null}
              {missing.length ? <Text style={styles.noticeText}>Unavailable: {missing.join(', ')}</Text> : null}
              {unpriced.length && !hideBalances ? (
                <Text style={styles.noticeText}>Not counted: {unpriced.join(', ')} — no price available</Text>
              ) : priceError ? <Text style={styles.noticeText}>Prices unavailable</Text> : null}
              <Text style={styles.link}>Try again</Text>
            </View>
          </Pressable>
        ) : null}

        {!loading && missing.includes('BTC') && canChooseBitcoinService ? (
          <Pressable accessibilityRole="button" hitSlop={8} onPress={() => router.push('/bitcoin/settings')}>
            <Text style={styles.link}>Change Bitcoin service</Text>
          </Pressable>
        ) : null}

        <View style={styles.actions}>
          <ActionButton icon="arrow-up" label="Send" onPress={() => router.push(`/send/${network.currencySymbol}`)} />
          <ActionButton icon="arrow-down" label="Receive" onPress={() => router.push(`/receive/${network.currencySymbol}`)} />
          <ActionButton icon="swap-horizontal" label="Swap" onPress={() => router.push('/(wallet)/swap')} />
          <ActionButton icon="card-outline" label="Buy" onPress={() => router.push('/buy')} />
        </View>

        {isEmpty ? (
          <Rise delay={80}>
            <View style={styles.fund} accessibilityRole="summary">
              <View style={styles.fundText}>
                <Text style={styles.fundTitle}>Your wallet is ready</Text>
                <Text style={styles.fundBody}>
                  Buy with a card or receive coins from another wallet or
                  exchange.
                </Text>
              </View>
              <View style={styles.fundActions}>
                <Pressable
                  style={[styles.fundButton, styles.fundButtonPrimary]}
                  accessibilityRole="button"
                  accessibilityLabel="Buy crypto"
                  onPress={() => router.push('/buy')}
                >
                  <Text style={styles.fundButtonPrimaryText}>Buy crypto</Text>
                </Pressable>
                <Pressable
                  style={styles.fundButton}
                  accessibilityRole="button"
                  onPress={() => router.push(`/receive/${network.currencySymbol}`)}
                >
                  <Text style={styles.fundButtonText}>Deposit</Text>
                </Pressable>
              </View>
            </View>
          </Rise>
        ) : null}

        <View style={styles.list}>
          <View style={styles.head}>
            <Text style={styles.sectionTitle}>Assets</Text>
            <Pressable accessibilityRole="button" hitSlop={12} onPress={() => router.push('/assets')}>
              <Text style={styles.link}>See all</Text>
            </Pressable>
          </View>
          {rows.map((row, index) => (
            <Rise key={row.asset.symbol} delay={staggerDelay(index, 80)}>
              <PortfolioRow row={row} wallet={wallet} />
            </Rise>
          ))}
        </View>

        {!network.isMainnet ? (
          <Pressable style={styles.notice} onPress={() => router.push('/network')} accessibilityRole="button">
            <Ionicons name="flask-outline" size={22} color={colors.warning} />
            <Text style={styles.noticeText}>Get free Sepolia test coins</Text>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </Pressable>
        ) : null}
      </ScrollView>
    </ScreenBackground>
  );
}

function ActionButton({ icon, label, onPress }: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress: () => void;
}) {
  return (
    <PressableScale accessibilityRole="button" accessibilityLabel={label}
      onPress={onPress} pressedScale={0.94} style={styles.action}>
      <View style={styles.circle}>
        <Ionicons name={icon} size={24} color={colors.text} />
      </View>
      <Text style={styles.label}>{label}</Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  content: { gap: spacing.xl, paddingTop: spacing.sm, paddingBottom: spacing.xxl },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  network: { flex: 1, gap: 2 },
  networkRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  networkName: { ...typography.body, fontWeight: '600', color: colors.text, flexShrink: 1 },
  caption: { ...typography.caption, color: colors.textMuted },
  tool: { width: 44, height: 44, borderRadius: 22, alignItems: 'center',
    justifyContent: 'center', backgroundColor: colors.surface },
  card: { gap: 6, padding: spacing.xl, borderRadius: radius.sheet, overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  label: { ...typography.bodySmall, color: colors.text, flexShrink: 1 },
  value: { ...typography.displayLarge, letterSpacing: -1, color: colors.text, fontVariant: ['tabular-nums'] },
  longValue: { fontSize: 25, lineHeight: 34, letterSpacing: -0.4 },
  move: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  moveText: { ...typography.bodySmall, flexShrink: 1, color: colors.text },
  scope: { ...typography.bodySmall, color: '#F4DFF7' },
  address: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: spacing.sm,
    paddingHorizontal: 12, minHeight: 34, borderRadius: radius.pill, marginTop: spacing.sm,
    backgroundColor: 'rgba(15, 7, 29, 0.32)' },
  notice: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg,
    backgroundColor: colors.surface, borderRadius: radius.card },
  noticeText: { ...typography.bodySmall, color: colors.textMuted, flexShrink: 1 },
  actions: { flexDirection: 'row', justifyContent: 'space-between' },
  action: { flex: 1, alignItems: 'center', gap: spacing.sm },
  circle: { width: 54, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#352443', borderWidth: 1, borderColor: colors.border },
  sectionTitle: { ...typography.title, color: colors.text },
  link: { ...typography.bodySmall, color: colors.accent },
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
  list: { gap: spacing.sm },
});
