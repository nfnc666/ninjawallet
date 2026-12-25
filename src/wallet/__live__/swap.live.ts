import { fetchSwapQuote } from '../swap';
import { findToken, type Token } from '../tokens';
import type { NetworkId } from '../networks';

const TAKER = '0x52908400098527886E0F7030069857D2E4169EE7';
jest.setTimeout(60000);

// Real requests through curl, which follows this machine's proxy settings.
beforeAll(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { execFileSync } = require('child_process') as typeof import('child_process');
  global.fetch = (async (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => {
    const args = ['-s', '-m', '30', '-w', '\n%{http_code}', '-X', init?.method ?? 'GET'];
    for (const [k, v] of Object.entries(init?.headers ?? {})) args.push('-H', `${k}: ${v}`);
    if (init?.body) args.push('--data-binary', init.body);
    const out = execFileSync('curl', [...args, url], { encoding: 'utf8', maxBuffer: 1 << 26 });
    const cut = out.lastIndexOf('\n');
    const status = Number(out.slice(cut + 1));
    return { ok: status >= 200 && status < 300, status, json: async () => JSON.parse(out.slice(0, cut)) };
  }) as unknown as typeof fetch;
});

describe('live quotes', () => {
  for (const networkId of ['ethereum', 'arbitrum', 'base', 'optimism', 'polygon'] as NetworkId[]) {
    it(`native to USDC on ${networkId}`, async () => {
      const native = (findToken(networkId, 'ETH') ?? findToken(networkId, 'POL')) as Token;
      const quote = await fetchSwapQuote({
        networkId, sellToken: native, buyToken: findToken(networkId, 'USDC') as Token,
        sellAmount: 10n ** 17n, taker: TAKER, operatorFee: null,
      });
      console.log(networkId, quote.buyAmount, quote.minBuyAmount);
      expect(quote.minBuyAmount).toBeLessThanOrEqual(quote.buyAmount);
    });
  }
  it('token sale with a fee, allowance missing', async () => {
    const quote = await fetchSwapQuote({
      networkId: 'ethereum', sellToken: findToken('ethereum', 'USDC') as Token,
      buyToken: findToken('ethereum', 'DAI') as Token, sellAmount: 100_000_000n, taker: TAKER,
      slippageBps: 50, operatorFee: { recipient: '0x9858EfFD232B4033E47d90003D41EC34EcaEda94', bps: 80 },
      allowanceOf: async () => 0n,
    });
    console.log('fee', quote.buyAmount, quote.minBuyAmount, quote.allowanceShortfall);
    expect(quote.allowanceShortfall).toBe(100_000_000n);
    expect(quote.operatorFeeBps).toBe(80);
  });
});
