import { useCallback, useEffect, useState } from 'react';

import { fetchActivity, type ActivityItem } from './activity';
import { useBitcoinService } from './bitcoinService';
import type { NetworkConfig } from './networks';

export interface ActivityState {
  items: ActivityItem[];
  failed: string[];
  loading: boolean;
  refresh: () => void;
}

interface Loaded {
  key: string;
  items: ActivityItem[];
  failed: string[];
}

const EMPTY: ActivityItem[] = [];
const NONE: string[] = [];

/**
 * Loads the whole wallet's activity. Keyed by network and both addresses, so a
 * list read for one account can never be shown under another.
 */
export function useActivity(
  network: NetworkConfig,
  evm: string | null,
  bitcoin: string | null,
): ActivityState {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [nonce, setNonce] = useState(0);

  const service = useBitcoinService();
  const key = evm === null && bitcoin === null ? null : `${network.id}:${evm}:${bitcoin}:${service}`;

  const refresh = useCallback(() => {
    setRefreshing(true);
    setNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    if (key === null) return;
    let cancelled = false;

    fetchActivity({ network, evm, bitcoin })
      .then((result) => {
        if (!cancelled) setLoaded({ key, ...result });
      })
      .finally(() => {
        if (!cancelled) setRefreshing(false);
      });

    return () => {
      cancelled = true;
    };
    // `network` is keyed by its id; see useHistory.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [network.id, evm, bitcoin, key, nonce]);

  const current = loaded !== null && loaded.key === key ? loaded : null;

  return {
    items: current?.items ?? EMPTY,
    failed: current?.failed ?? NONE,
    loading: key !== null && (current === null || refreshing),
    refresh,
  };
}
