import {
  fetchActivity,
  filterActivity,
  groupActivity,
  sortActivity,
  type ActivityItem,
} from '../activity';
import type { HistoryEntry } from '../history';
import { NETWORKS } from '../networks';

jest.mock('../history', () => ({
  fetchHistory: jest.fn(),
  fetchTokenTransfers: jest.fn(),
}));
jest.mock('../bitcoin', () => ({
  ...jest.requireActual('../bitcoin'),
  fetchBitcoinHistory: jest.fn(),
}));

/* eslint-disable @typescript-eslint/no-require-imports */
const history = require('../history') as { fetchHistory: jest.Mock; fetchTokenTransfers: jest.Mock };
const bitcoin = require('../bitcoin') as { fetchBitcoinHistory: jest.Mock };
/* eslint-enable @typescript-eslint/no-require-imports */

const EVM = '0x9858EfFD232B4033E47d90003D41EC34EcaEda94';
const BTC = 'bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu';

const entry = (over: Partial<HistoryEntry> = {}): HistoryEntry => ({
  hash: '0xaa',
  direction: 'in',
  value: 1n,
  counterparty: null,
  timestamp: new Date('2026-12-01T10:00:00Z'),
  succeeded: true,
  fee: null,
  ...over,
});

const item = (over: Partial<HistoryEntry> = {}, symbol = 'ETH'): ActivityItem => ({
  key: `${symbol}:${Math.random()}`,
  symbol,
  unit: { symbol, decimals: 18, precision: 6 },
  chain: 'evm',
  entry: entry(over),
});

beforeEach(() => {
  jest.clearAllMocks();
  history.fetchHistory.mockResolvedValue([]);
  history.fetchTokenTransfers.mockResolvedValue([]);
  bitcoin.fetchBitcoinHistory.mockResolvedValue([]);
});

describe('fetchActivity', () => {
  it('reads ether, every token, and bitcoin', async () => {
    await fetchActivity({ network: NETWORKS.ethereum, evm: EVM, bitcoin: BTC });
    expect(history.fetchHistory).toHaveBeenCalledTimes(1);
    expect(history.fetchTokenTransfers).toHaveBeenCalledTimes(4); // USDC, USDT, DAI, WETH
    expect(bitcoin.fetchBitcoinHistory).toHaveBeenCalledWith(BTC);
  });

  it('labels each movement with the asset it moved', async () => {
    history.fetchHistory.mockResolvedValue([entry({ hash: '0x1' })]);
    bitcoin.fetchBitcoinHistory.mockResolvedValue([entry({ hash: 'b1' })]);
    const { items } = await fetchActivity({ network: NETWORKS.ethereum, evm: EVM, bitcoin: BTC });
    expect(items.map((each) => each.symbol).sort()).toEqual(['BTC', 'ETH']);
    expect(items.find((each) => each.symbol === 'BTC')?.unit.decimals).toBe(8);
  });

  it('names a source that failed instead of quietly leaving it out', async () => {
    // Without this, a bitcoin explorer outage reads as "no bitcoin activity".
    bitcoin.fetchBitcoinHistory.mockRejectedValue(new Error('down'));
    history.fetchHistory.mockResolvedValue([entry()]);
    const result = await fetchActivity({ network: NETWORKS.ethereum, evm: EVM, bitcoin: BTC });
    expect(result.failed).toEqual(['BTC']);
    expect(result.items).toHaveLength(1);
  });

  it('gives every row a distinct key, even inside one transaction', async () => {
    // A swap moves two tokens in one transaction hash.
    history.fetchTokenTransfers.mockResolvedValue([entry({ hash: '0xsame' })]);
    const { items } = await fetchActivity({ network: NETWORKS.ethereum, evm: EVM, bitcoin: null });
    expect(new Set(items.map((each) => each.key)).size).toBe(items.length);
  });

  it('reads only bitcoin when there is no EVM address', async () => {
    await fetchActivity({ network: NETWORKS.sepolia, evm: null, bitcoin: BTC });
    expect(history.fetchHistory).not.toHaveBeenCalled();
    expect(bitcoin.fetchBitcoinHistory).toHaveBeenCalled();
  });
});

describe('sortActivity', () => {
  it('puts pending first, then newest first', () => {
    const old = item({ timestamp: new Date('2026-01-01') });
    const recent = item({ timestamp: new Date('2026-12-01') });
    const pending = item({ timestamp: null });
    expect(sortActivity([old, pending, recent])).toEqual([pending, recent, old]);
  });
});

describe('filterActivity', () => {
  const incoming = item({ direction: 'in' });
  const outgoing = item({ direction: 'out' });
  const self = item({ direction: 'self' });

  it('keeps everything for all types', () => {
    expect(filterActivity([incoming, outgoing, self], 'all')).toHaveLength(3);
  });

  it('keeps only what the filter names, plus moves to yourself', () => {
    expect(filterActivity([incoming, outgoing, self], 'in')).toEqual([incoming, self]);
    expect(filterActivity([incoming, outgoing, self], 'out')).toEqual([outgoing, self]);
  });
});

describe('groupActivity', () => {
  const now = new Date('2026-12-06T12:00:00Z');

  it('splits into pending, this month, and earlier months in order', () => {
    const groups = groupActivity(
      [
        item({ timestamp: null }),
        item({ timestamp: new Date('2026-12-02T00:00:00Z') }),
        item({ timestamp: new Date('2026-11-20T00:00:00Z') }),
        item({ timestamp: new Date('2025-08-01T00:00:00Z') }),
      ],
      now,
    );
    expect(groups.map((group) => group.title)).toEqual([
      'Pending',
      'This month',
      'November',
      'August 2025',
    ]);
  });

  it('is empty for an empty list', () => {
    expect(groupActivity([], now)).toEqual([]);
  });
});
