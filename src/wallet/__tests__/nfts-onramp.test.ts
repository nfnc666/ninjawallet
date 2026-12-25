import { fetchNfts } from '../history';
import { buildRampUrl as providerUrl, parseRampAmount, rampAvailability, rampEstimate } from '../onramp';
import { NETWORKS } from '../networks';

const OWNER = '0x9858EfFD232B4033E47d90003D41EC34EcaEda94';
const CONTRACT = '0x6Fac4D18c912343BF86fa7049364Dd4E424Ab9C0';
const originalFetch = global.fetch;
const buildRampUrl = (params: Parameters<typeof providerUrl>[0]) =>
  providerUrl(params, 'https://provider.example/checkout');

function mockFetch(response: { ok?: boolean; status?: number; body?: unknown }) {
  global.fetch = jest.fn().mockResolvedValue({
    ok: response.ok ?? true,
    status: response.status ?? 200,
    json: async () => response.body,
  }) as unknown as typeof fetch;
}

function nft(overrides: Record<string, unknown> = {}) {
  return {
    id: '42',
    token: { address: CONTRACT, name: 'Ninjas', type: 'ERC-721' },
    metadata: { name: 'Ninja #42', image: 'https://example.test/42.png' },
    ...overrides,
  };
}

afterEach(() => {
  global.fetch = originalFetch;
});

describe('fetchNfts', () => {
  it('reads a collectible', async () => {
    mockFetch({ body: { items: [nft()] } });
    const [item] = await fetchNfts(NETWORKS.ethereum, OWNER);
    expect(item).toMatchObject({
      name: 'Ninja #42',
      collection: 'Ninjas',
      tokenId: '42',
      imageUrl: 'https://example.test/42.png',
      standard: 'ERC-721',
    });
  });

  it('rewrites ipfs:// onto a gateway so the image can load', async () => {
    mockFetch({ body: { items: [nft({ metadata: { image: 'ipfs://QmHash/1.png' } })] } });
    const [item] = await fetchNfts(NETWORKS.ethereum, OWNER);
    expect(item?.imageUrl).toBe('https://ipfs.io/ipfs/QmHash/1.png');
  });

  it('drops a non-http image scheme rather than handing it to the loader', async () => {
    // Contract metadata is attacker-controlled; data: and javascript: are not
    // worth rendering.
    mockFetch({
      body: { items: [nft({ metadata: { image: 'javascript:alert(1)' } })] },
    });
    const [item] = await fetchNfts(NETWORKS.ethereum, OWNER);
    expect(item?.imageUrl).toBeNull();
  });

  it('falls back to the token id when metadata has no name', async () => {
    mockFetch({ body: { items: [nft({ metadata: null })] } });
    const [item] = await fetchNfts(NETWORKS.ethereum, OWNER);
    expect(item?.name).toBe('#42');
  });

  it('labels an unnamed collection rather than showing a blank', async () => {
    mockFetch({ body: { items: [nft({ token: { address: CONTRACT, name: '  ' } })] } });
    const [item] = await fetchNfts(NETWORKS.ethereum, OWNER);
    expect(item?.collection).toBe('Unknown collection');
  });

  it('skips an entry with no usable contract address', async () => {
    mockFetch({ body: { items: [nft(), nft({ token: { address: 'nonsense' } })] } });
    await expect(fetchNfts(NETWORKS.ethereum, OWNER)).resolves.toHaveLength(1);
  });

  it('returns nothing for an address the explorer has not seen', async () => {
    mockFetch({ ok: false, status: 404 });
    await expect(fetchNfts(NETWORKS.ethereum, OWNER)).resolves.toEqual([]);
  });

  it('surfaces a server failure rather than an empty gallery', async () => {
    mockFetch({ ok: false, status: 500 });
    await expect(fetchNfts(NETWORKS.ethereum, OWNER)).rejects.toThrow(/500/);
  });
});

describe('rampAvailability', () => {
  it('refuses on a testnet, where the coins have no market', () => {
    const result = rampAvailability(NETWORKS.sepolia);
    expect(result.available).toBe(false);
    expect(result.reason).toMatch(/faucet/i);
  });

  it('is available on mainnet', () => {
    expect(rampAvailability(NETWORKS.ethereum).available).toBe(true);
  });

  it.each(['http://example.com', 'javascript:alert(1)', 'https://example.org?walletAddress=other', 'https://user@provider.example'])(
    'rejects an unsafe provider %s', (url) => {
      expect(rampAvailability(NETWORKS.ethereum, url).available).toBe(false);
      expect(() => providerUrl({ side: 'buy', network: NETWORKS.ethereum, address: OWNER }, url))
        .toThrow(/unavailable/i);
    },
  );

  it('blocks a testnet handoff even outside the UI', () => {
    expect(() => buildRampUrl({ side: 'buy', network: NETWORKS.sepolia, address: OWNER }))
      .toThrow(/unavailable/i);
  });
});

describe('Transak public handoff', () => {
  it('opens the correct public page without disclosing the amount or address', () => {
    expect(providerUrl({ side: 'buy', network: NETWORKS.base, address: OWNER, amount: 10 }))
      .toBe('https://transak.com/buy/eth');
    expect(providerUrl({ side: 'sell', network: NETWORKS.polygon, address: OWNER, amount: 50 }))
      .toBe('https://transak.com/sell/pol');
  });

  it('uses the public page even when the old widget host was configured', () => {
    expect(providerUrl(
      { side: 'buy', network: NETWORKS.ethereum, address: OWNER }, 'https://global.transak.com',
    )).toBe('https://transak.com/buy/eth');
  });
});

describe('buildRampUrl', () => {
  it('fills in the destination address, so it is never typed by hand', () => {
    const url = buildRampUrl({ side: 'buy', network: NETWORKS.ethereum, address: OWNER });
    expect(url).toContain(`walletAddress=${OWNER}`);
    expect(url).toContain('productsAvailed=BUY');
    expect(url).toContain('cryptoCurrencyCode=ETH');
  });

  it('switches the product for a sale', () => {
    const url = buildRampUrl({ side: 'sell', network: NETWORKS.ethereum, address: OWNER });
    expect(url).toContain('productsAvailed=SELL');
  });

  it('locks the address field so the prefill cannot be edited away', () => {
    const url = buildRampUrl({ side: 'buy', network: NETWORKS.ethereum, address: OWNER });
    expect(url).toContain('disableWalletAddressForm=true');
  });
});

describe('ramp amounts', () => {
  it.each(['0,1', 0.1, '.1'])('sends %s without floating-point residue', (amount) => {
    const url = buildRampUrl({ side: 'sell', network: NETWORKS.base, address: OWNER, amount });
    expect(new URL(url).searchParams.get('cryptoAmount')).toBe('0.1');
    expect(new URL(url).searchParams.get('network')).toBe('base');
    expect(new URL(url).pathname).toBe('/checkout');
  });

  it('rejects invalid amounts and addresses before any handoff', () => {
    expect(() => buildRampUrl({ side: 'sell', network: NETWORKS.base, address: OWNER, amount: '0' }))
      .toThrow(/amount/i);
    expect(() => buildRampUrl({ side: 'buy', network: NETWORKS.base, address: 'bad' }))
      .toThrow(/address/i);
  });

  it('starts a purchase at the fiat amount typed, and a sale at the coins typed', () => {
    const buy = buildRampUrl({ side: 'buy', network: NETWORKS.ethereum, address: OWNER, amount: 150 });
    expect(buy).toContain('fiatAmount=150');
    expect(buy).not.toContain('cryptoAmount');
    const sell = buildRampUrl({ side: 'sell', network: NETWORKS.ethereum, address: OWNER, amount: 0.5 });
    expect(sell).toContain('cryptoAmount=0.5');
    expect(sell).not.toContain('fiatAmount');
  });

  it('passes a tiny amount as a plain decimal, never in exponent form', () => {
    const url = buildRampUrl({ side: 'sell', network: NETWORKS.ethereum, address: OWNER, amount: 0.0000001 });
    expect(url).toContain('cryptoAmount=0.0000001');
  });

  it('leaves the amount to the provider when none was typed', () => {
    const url = buildRampUrl({ side: 'buy', network: NETWORKS.ethereum, address: OWNER, amount: null });
    expect(url).not.toMatch(/Amount=/);
  });

  it('reads a typed amount, with either decimal mark', () => {
    expect(parseRampAmount('150')).toBe(150);
    expect(parseRampAmount(' 12,5 ')).toBe(12.5);
    expect(parseRampAmount('.25')).toBe(0.25);
    expect(parseRampAmount('3.')).toBe(3);
  });

  it('refuses what is not a plain positive amount', () => {
    for (const bad of ['', '0', '-5', '1e3', '1.2.3', 'abc', '12345678901234567']) {
      expect(parseRampAmount(bad)).toBeNull();
    }
  });

  it('estimates the other side at the spot price', () => {
    expect(rampEstimate('buy', 150, 30_000)).toBeCloseTo(0.005);
    expect(rampEstimate('sell', 0.5, 2_000)).toBe(1_000);
    expect(rampEstimate('buy', 150, 0)).toBeNull();
    expect(rampEstimate('buy', 150, Number.NaN)).toBeNull();
  });
});
