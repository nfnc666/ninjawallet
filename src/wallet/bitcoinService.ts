import { useSyncExternalStore } from 'react';

const customApi = process.env.EXPO_PUBLIC_BITCOIN_API_URL?.trim();
export const canChooseBitcoinService = !customApi;
export type BitcoinService = 'mempool.space' | 'blockstream.info';

let selected: BitcoinService = 'mempool.space';
const listeners = new Set<() => void>();

/** No automatic fallback. Selecting a second explorer discloses public addresses to it. */
export function chooseBitcoinService(next: BitcoinService) {
  if (!canChooseBitcoinService || selected === next) return;
  selected = next;
  listeners.forEach((notify) => notify());
}

export function bitcoinHost() {
  return selected;
}

export function bitcoinApiUrl() {
  return customApi || (selected === 'blockstream.info'
    ? 'https://blockstream.info/api' : 'https://mempool.space/api');
}

function subscribe(notify: () => void) {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
}

export function useBitcoinService() {
  return useSyncExternalStore(subscribe, bitcoinHost, bitcoinHost);
}
