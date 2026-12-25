import React, { useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';

import { Card, CoinIcon, ScreenBackground, ScreenHeader } from '@/components';
import { PressableScale, Rise, staggerDelay } from '@/motion';
import {
  filterActivity,
  groupActivity,
  type ActivityFilter,
  type ActivityItem,
} from '@/wallet/activity';
import { bitcoinExplorer } from '@/wallet/bitcoin';
import { formatAmount, shortenAddress } from '@/wallet/chain';
import { openExternal } from '@/wallet/openExternal';
import { HIDDEN } from '@/wallet/usePortfolio';
import { useActivity } from '@/wallet/useActivity';
import { useWallet } from '@/wallet/WalletContext';
import { colors, radius, spacing, typography } from '@/theme';

const FILTERS: { id: ActivityFilter; label: string }[] = [
  { id: 'all', label: 'All types' },
  { id: 'in', label: 'Received' },
  { id: 'out', label: 'Sent' },
];

/**
 * figma 249:2917 ("history") — every movement in the wallet, ether, tokens and
 * bitcoin together, grouped into pending, this month and earlier months.
 *
 * The design's rows show a fiat value beside each amount. That would be today's
 * price applied to a past transfer — a number that was never true at any one
 * moment — so rows show what moved, in the coin that moved. The design also has
 * a "Swapped" type; telling a swap apart needs the transaction decoded against
 * the router it went through, which this build does not do, so a swap appears
 * as the transfers it is made of.
 */
export default function History() {
  const { network, addresses, hideBalances } = useWallet();
  const activity = useActivity(network, addresses?.evm ?? null, addresses?.bitcoin ?? null);
  const [filter, setFilter] = useState<ActivityFilter>('all');

  const groups = groupActivity(filterActivity(activity.items, filter));
  const nextFilter = () => {
    const index = FILTERS.findIndex((entry) => entry.id === filter);
    setFilter((FILTERS[(index + 1) % FILTERS.length] as (typeof FILTERS)[number]).id);
  };
  const filterLabel = FILTERS.find((entry) => entry.id === filter)?.label ?? 'All types';

  let row = 0;

  return (
    <ScreenBackground>
      <ScreenHeader title="History" />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.body}
        refreshControl={
          <RefreshControl
            refreshing={activity.loading}
            onRefresh={activity.refresh}
            tintColor={colors.text}
          />
        }
      >
        <View style={styles.toolbar}>
          <Text style={styles.toolbarText}>{network.name} and Bitcoin</Text>
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel={`Filter: ${filterLabel}. Tap to change.`}
            onPress={nextFilter}
          >
            <LinearGradient
              colors={colors.gradient}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={styles.filter}
            >
              <Text style={styles.filterText}>{filterLabel}</Text>
              <View style={styles.filterChevron}>
                <Ionicons name="chevron-down" size={14} color={colors.gradient[1]} />
              </View>
            </LinearGradient>
          </PressableScale>
        </View>

        {activity.failed.length > 0 ? (
          <Card style={styles.notice}>
            <Ionicons name="alert-circle-outline" size={20} color={colors.warning} />
            <Text style={styles.noticeText}>
              Could not read {activity.failed.join(', ')}. What is shown below is missing those.
              Pull down to try again.
            </Text>
          </Card>
        ) : null}

        {activity.loading && activity.items.length === 0 ? (
          <ActivityIndicator color={colors.text} style={styles.spinner} />
        ) : groups.length === 0 && activity.failed.length ? null : groups.length === 0 ? (
          <Card style={styles.notice}>
            <Ionicons name="time-outline" size={20} color={colors.textMuted} />
            <Text style={styles.noticeText}>
              {filter === 'all'
                ? 'No activity yet. Anything you send or receive will show up here.'
                : `Nothing ${filter === 'in' ? 'received' : 'sent'} yet.`}
            </Text>
          </Card>
        ) : (
          groups.map((group) => (
            <View key={group.title} style={styles.group}>
              <Text style={styles.groupTitle}>
                {group.title === 'Pending' ? 'PENDING…' : group.title.toUpperCase()}
              </Text>
              {group.items.map((item) => {
                const delay = staggerDelay(row);
                row += 1;
                return (
                  <Rise key={item.key} delay={delay}>
                    <ActivityCard
                      item={item}
                      hidden={hideBalances}
                      onPress={() =>
                        openExternal(
                          item.chain === 'bitcoin'
                            ? bitcoinExplorer.tx(item.entry.hash)
                            : network.explorerTxUrl(item.entry.hash),
                        )
                      }
                    />
                  </Rise>
                );
              })}
            </View>
          ))
        )}
      </ScrollView>
    </ScreenBackground>
  );
}

function kindOf(item: ActivityItem): {
  label: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  tone: string;
} {
  const { entry } = item;
  if (!entry.succeeded)
    return { label: 'Failed', icon: 'close-circle-outline', tone: colors.negative };
  if (entry.timestamp === null && entry.direction === 'out') {
    return { label: 'Sending', icon: 'paper-plane-outline', tone: colors.text };
  }
  if (entry.direction === 'self')
    return { label: 'To yourself', icon: 'repeat', tone: colors.text };
  if (entry.direction === 'out')
    return { label: 'Sent', icon: 'arrow-up-circle-outline', tone: colors.text };
  return { label: 'Received', icon: 'checkmark-circle-outline', tone: colors.positive };
}

/** figma: type and date on top, coin and amount in the middle, detail below. */
function ActivityCard({ item, hidden, onPress }: { item: ActivityItem; hidden: boolean; onPress: () => void }) {
  const { entry, symbol, unit } = item;
  const kind = kindOf(item);
  const outgoing = entry.direction === 'out';
  // A failed transfer still cost a fee, but its amount never moved.
  const sign = !entry.succeeded ? '' : outgoing ? '−' : entry.direction === 'in' ? '+' : '';
  const amount = hidden ? `${HIDDEN} ${symbol}` : `${sign}${formatAmount(entry.value, unit)} ${symbol}`;

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`${kind.label}, ${amount}`}
      pressedScale={0.98}
      onPress={onPress}
      style={styles.card}
    >
      <View style={styles.cardHead}>
        <View style={styles.kind}>
          <Ionicons name={kind.icon} size={16} color={colors.textMuted} />
          <Text style={styles.kindText}>{kind.label}</Text>
        </View>
        <Text style={styles.date}>
          {entry.timestamp === null
            ? 'Unconfirmed'
            : entry.timestamp.toLocaleDateString('en-GB', {
                day: 'numeric',
                month: 'short',
                year: 'numeric',
              })}
        </Text>
      </View>

      <View style={styles.cardBody}>
        <CoinIcon symbol={symbol} size={36} />
        <View style={styles.cardText}>
          <Text style={styles.party} numberOfLines={1}>
            {entry.counterparty === null
              ? outgoing
                ? 'Sent'
                : 'Received'
              : `${outgoing ? 'To' : 'From'} ${shortenAddress(entry.counterparty)}`}
          </Text>
          <Text style={styles.fee}>
            {!hidden && entry.fee !== null && entry.fee > 0n && item.chain === 'bitcoin'
              ? `Fee ${formatAmount(entry.fee, unit)} ${symbol}`
              : item.chain === 'bitcoin'
                ? 'Bitcoin'
                : symbol}
          </Text>
        </View>
        <Text
          adjustsFontSizeToFit
          style={[styles.amount, { color: kind.tone }, !entry.succeeded && styles.amountFailed]}
          numberOfLines={1}
        >
          {amount}
        </Text>
      </View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.xl, paddingBottom: spacing.xxxl },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  toolbarText: { ...typography.caption, color: colors.textMuted, flexShrink: 1 },
  filter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    height: 40,
    paddingLeft: spacing.lg,
    paddingRight: spacing.sm,
    borderRadius: radius.pill,
  },
  filterText: { ...typography.bodySmall, color: colors.text },
  filterChevron: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.text,
  },
  notice: { flexDirection: 'row', gap: spacing.md, padding: spacing.lg },
  noticeText: { ...typography.bodySmall, flex: 1, color: colors.textMuted },
  spinner: { marginTop: spacing.xxxl },
  group: { gap: spacing.md },
  groupTitle: { ...typography.bodySmall, color: colors.text, letterSpacing: 1 },
  card: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
  },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  kind: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  kindText: { ...typography.caption, color: colors.textMuted },
  date: { ...typography.caption, color: colors.textMuted },
  cardBody: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  cardText: { flex: 1, gap: 2 },
  party: { ...typography.body, color: colors.text },
  fee: { ...typography.caption, color: colors.textMuted },
  amount: { ...typography.body, fontVariant: ['tabular-nums'], maxWidth: '53%' },
  amountFailed: { color: colors.textMuted, textDecorationLine: 'line-through' },
});
