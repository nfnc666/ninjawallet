import { formatAmount, formatCoin, parseAmount, parseCoin, shortenAddress, unitOf } from '../chain';
import { DEFAULT_NETWORK_ID, NETWORKS } from '../networks';

const network = NETWORKS.sepolia;

describe('formatCoin', () => {
  it('formats whole coins', () => {
    expect(formatCoin(10n ** 18n, network)).toBe('1');
  });

  it('formats a fractional balance', () => {
    expect(formatCoin(1_500_000_000_000_000_000n, network)).toBe('1.5');
  });

  it('trims trailing zeroes rather than padding', () => {
    expect(formatCoin(1_200_000_000_000_000_000n, network)).toBe('1.2');
  });

  it('truncates below the requested precision instead of rounding up', () => {
    // 0.1234567 ETH with 6 digits must not read as 0.123457 — never round a
    // balance upward, it makes people think they can send more than they have.
    expect(formatCoin(123_456_700_000_000_000n, network, 6)).toBe('0.123456');
  });

  it('formats a zero balance as a bare zero', () => {
    expect(formatCoin(0n, network)).toBe('0');
  });

  it('keeps dust visible rather than collapsing it to zero', () => {
    expect(formatCoin(1_000_000_000_000n, network)).toBe('0.000001');
    expect(formatCoin(1n, network)).toBe('0.000000000000000001');
    expect(formatCoin(-99n, network)).toBe('-0.000000000000000099');
  });
});

describe('parseCoin', () => {
  it('parses a whole number', () => {
    expect(parseCoin('1', network)).toBe(10n ** 18n);
  });

  it('parses a decimal', () => {
    expect(parseCoin('0.5', network)).toBe(500_000_000_000_000_000n);
  });

  it('accepts a comma as the decimal separator', () => {
    expect(parseCoin('0,5', network)).toBe(500_000_000_000_000_000n);
  });

  it('ignores surrounding whitespace', () => {
    expect(parseCoin('  2.5 ', network)).toBe(2_500_000_000_000_000_000n);
  });

  it('round-trips through formatCoin', () => {
    const wei = parseCoin('3.14159', network);
    expect(formatCoin(wei, network)).toBe('3.14159');
  });

  it.each(['', 'abc', '1.2.3', '-1', '1e18', '0x10'])('rejects %p', (input) => {
    expect(() => parseCoin(input, network)).toThrow(/valid amount/i);
  });
});

describe('shortenAddress', () => {
  const address = '0x9858EfFD232B4033E47d90003D41EC34EcaEda94';

  it('keeps the leading and trailing characters', () => {
    expect(shortenAddress(address)).toBe('0x9858…da94');
  });

  it('leaves a short string untouched', () => {
    expect(shortenAddress('0x1234')).toBe('0x1234');
  });
});

describe('NETWORKS', () => {
  it('defaults every explorer link to the matching chain', () => {
    expect(NETWORKS.sepolia.explorerTxUrl('0xabc')).toContain('sepolia.etherscan.io');
    expect(NETWORKS.ethereum.explorerTxUrl('0xabc')).toContain('//etherscan.io');
  });

  it('starts on Ethereum, with one test network to try things out', () => {
    const testnets = Object.values(NETWORKS).filter((entry) => !entry.isMainnet);
    expect(testnets.map((entry) => entry.id)).toEqual(['sepolia']);
    expect(DEFAULT_NETWORK_ID).toBe('ethereum');
  });

  it('gives every network its own chain id, the registered one', () => {
    // A wrong chain id signs a transaction for a different chain.
    expect(
      Object.fromEntries(Object.values(NETWORKS).map((entry) => [entry.id, entry.chainId])),
    ).toEqual({
      sepolia: 11155111,
      ethereum: 1,
      arbitrum: 42161,
      base: 8453,
      optimism: 10,
      polygon: 137,
    });
  });

  it('reaches every network over https and keys it by its own id', () => {
    for (const [id, entry] of Object.entries(NETWORKS)) {
      expect(entry.id).toBe(id);
      expect(entry.rpcUrl).toMatch(/^https:\/\//);
      expect(entry.historyApiUrl).toMatch(/^https:\/\//);
      expect(entry.explorerTxUrl('0xabc')).toMatch(/^https:\/\/.+\/tx\/0xabc$/);
    }
  });
});

describe('parseAmount and formatAmount', () => {
  const usdc = { symbol: 'USDC', decimals: 6, precision: 6 };

  it('parses into the asset\'s own units', () => {
    expect(parseAmount('2.5', usdc)).toBe(2_500_000n);
    expect(parseAmount('2.5', unitOf(network))).toBe(2_500_000_000_000_000_000n);
  });

  it('refuses more precision than the asset has, rather than rounding it', () => {
    // 0.0000001 USDC is not an amount that can exist; sending a rounded
    // version would send a different number than the one typed.
    expect(() => parseAmount('0.0000001', usdc)).toThrow(/decimals/i);
  });

  it('refuses anything that is not a plain positive decimal', () => {
    expect(() => parseAmount('0,00', usdc)).toThrow(/greater than zero/i);
    expect(() => parseAmount('-1', usdc)).toThrow(/valid amount/i);
    expect(() => parseAmount('1e6', usdc)).toThrow(/valid amount/i);
  });

  it('truncates for display rather than rounding up', () => {
    // Rounding 0.9999999 up to 1 would show a balance the wallet lacks.
    expect(formatAmount(999_999n, { ...usdc, precision: 4 })).toBe('0.9999');
  });
});
