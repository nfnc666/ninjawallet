import { BITCOIN_UNIT, fetchBitcoinHistory } from './bitcoin';
import { unitOf, type CoinUnit } from './chain';
import { fetchHistory, fetchTokenTransfers, type HistoryEntry } from './history';
import type { NetworkConfig } from './networks';
import { isNativeToken, tokensForNetwork } from './tokens';
import { dateLocale, t } from '@/i18n';

/**
 * Every movement in the wallet, across ether, its tokens and bitcoin — what the
 * design's history screen (figma 249:2917) lists in one place.
 */
export interface ActivityItem {
  /** Unique across sources: two assets can move in one transaction. */
  key: string;
  symbol: string;
  unit: CoinUnit;
  chain: 'evm' | 'bitcoin';
  entry: HistoryEntry;
}

export interface ActivityResult {
  items: ActivityItem[];
  /**
   * Sources that could not be read, by symbol. Reported rather than dropped:
   * a list that is silently missing bitcoin reads as "no bitcoin activity".
   */
  failed: string[];
}

export type ActivityFilter = 'all' | 'in' | 'out';

/** Reads every source at once and merges them, newest first, pending on top. */
export async function fetchActivity(params: {
  network: NetworkConfig;
  evm: string | null;
  bitcoin: string | null;
}): Promise<ActivityResult> {
  const { network, evm, bitcoin } = params;

  const sources: {
    symbol: string;
    unit: CoinUnit;
    chain: 'evm' | 'bitcoin';
    load: () => Promise<HistoryEntry[]>;
  }[] = [];
  if (evm !== null) {
    sources.push({
      symbol: network.currencySymbol,
      unit: unitOf(network),
      chain: 'evm',
      load: () => fetchHistory(network, evm),
    });
    for (const token of tokensForNetwork(network.id)) {
      if (isNativeToken(token)) continue;
      sources.push({
        symbol: token.symbol,
        unit: { symbol: token.symbol, decimals: token.decimals, precision: 6 },
        chain: 'evm',
        load: () => fetchTokenTransfers(network, evm, token.address),
      });
    }
  }
  if (bitcoin !== null) {
    sources.push({
      symbol: 'BTC',
      unit: BITCOIN_UNIT,
      chain: 'bitcoin',
      load: () => fetchBitcoinHistory(bitcoin),
    });
  }

  const results = await Promise.allSettled(sources.map((source) => source.load()));

  const items: ActivityItem[] = [];
  const failed: string[] = [];
  results.forEach((result, index) => {
    const source = sources[index];
    if (source === undefined) return;
    if (result.status === 'rejected') {
      failed.push(source.symbol);
      return;
    }
    result.value.forEach((entry, position) => {
      items.push({
        key: `${source.symbol}:${entry.hash}:${position}`,
        symbol: source.symbol,
        unit: source.unit,
        chain: source.chain,
        entry,
      });
    });
  });

  return { items: sortActivity(items), failed };
}

/** Pending first, then newest first. */
export function sortActivity(items: ActivityItem[]): ActivityItem[] {
  return [...items].sort((a, b) => {
    const at = a.entry.timestamp?.getTime() ?? Number.POSITIVE_INFINITY;
    const bt = b.entry.timestamp?.getTime() ?? Number.POSITIVE_INFINITY;
    return bt - at;
  });
}

/** Keeps what the filter asks for. Moving coins to yourself counts as both. */
export function filterActivity(items: ActivityItem[], filter: ActivityFilter): ActivityItem[] {
  if (filter === 'all') return items;
  return items.filter((item) => item.entry.direction === filter || item.entry.direction === 'self');
}

export interface ActivityGroup {
  title: string;
  items: ActivityItem[];
}

/**
 * Splits a sorted list into the design's sections: pending, this month, then
 * one per earlier month. Order within a group is kept.
 */
export function groupActivity(items: ActivityItem[], now: Date = new Date()): ActivityGroup[] {
  const groups: ActivityGroup[] = [];
  const byTitle = new Map<string, ActivityGroup>();

  for (const item of items) {
    const when = item.entry.timestamp;
    let title: string;
    if (when === null) title = 'Pending';
    else if (when.getFullYear() === now.getFullYear() && when.getMonth() === now.getMonth()) {
      title = t('This month');
    } else {
      title = when.toLocaleDateString(dateLocale(), {
        month: 'long',
        year: when.getFullYear() === now.getFullYear() ? undefined : 'numeric',
      });
    }

    let group = byTitle.get(title);
    if (group === undefined) {
      group = { title, items: [] };
      byTitle.set(title, group);
      groups.push(group);
    }
    group.items.push(item);
  }

  return groups;
}
