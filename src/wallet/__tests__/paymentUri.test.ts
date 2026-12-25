import { NETWORKS } from '../networks';
import { evmReceiveCode, parsePaymentCode, UnreadablePaymentCodeError } from '../paymentUri';
import { findToken, isNativeToken, tokensForNetwork } from '../tokens';

const EVM = '0x9858EfFD232B4033E47d90003D41EC34EcaEda94';
const BTC = 'bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu';

describe('bare addresses', () => {
  it('reads a plain Ethereum address', () => {
    expect(parsePaymentCode(EVM)).toEqual({
      chain: 'evm',
      address: EVM,
      amount: null,
      chainId: null,
    });
  });

  it('checksums a lowercase Ethereum address', () => {
    expect(parsePaymentCode(EVM.toLowerCase()).address).toBe(EVM);
  });

  it('reads a plain Bitcoin address', () => {
    expect(parsePaymentCode(BTC)).toMatchObject({ chain: 'bitcoin', address: BTC });
  });

  it('reads a legacy Bitcoin address', () => {
    expect(parsePaymentCode('1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA').chain).toBe('bitcoin');
  });

  it('ignores surrounding whitespace', () => {
    expect(parsePaymentCode(`  ${EVM}  `).address).toBe(EVM);
  });
});

describe('EIP-681', () => {
  it('round trips the native and token receive codes on every supported chain', () => {
    for (const network of Object.values(NETWORKS)) {
      expect(parsePaymentCode(evmReceiveCode(EVM, network))).toEqual({
        chain: 'evm', chainId: network.chainId, tokenSymbol: null, address: EVM, amount: null,
      });
      for (const token of tokensForNetwork(network.id).filter((item) => !isNativeToken(item))) {
        const code = evmReceiveCode(EVM, network, token);
        expect(parsePaymentCode(code)).toEqual({
          chain: 'evm', chainId: network.chainId, tokenSymbol: token.symbol, address: EVM, amount: null,
        });
        expect(parsePaymentCode(code + '&uint256=25e' + (token.decimals - 1)).amount).toBe('2.5');
      }
    }
  });

  it('rejects contract ambiguity and conflicting amounts', () => {
    const token = findToken('ethereum', 'USDC');
    const code = evmReceiveCode(EVM, NETWORKS.ethereum, token);
    for (const invalid of [
      code.replace('@1/', '@8453/'), code.replace('/transfer', '/approve'),
      code.replace('/transfer', ''), code + '&value=12', code + '&uint256=-1',
      code + '&address=' + EVM, code + '&uint256=1&uint256=2',
      `ethereum:${EVM}@1@10`, `ethereum:${EVM}@`, `ethereum:${EVM}@1e1`,
    ]) {
      expect(() => parsePaymentCode(invalid)).toThrow(UnreadablePaymentCodeError);
    }
  });

  it('reads an address with a scheme', () => {
    expect(parsePaymentCode(`ethereum:${EVM}`)).toMatchObject({ chain: 'evm', address: EVM });
  });

  it('reads the chain id', () => {
    expect(parsePaymentCode(`ethereum:${EVM}@1`).chainId).toBe(1);
  });

  it('reads the requested value as wei, not as whole coins', () => {
    // EIP-681 denominates `value` in wei. Reading it as ether is 10^18 out: a
    // request for 0.001 ETH would fill the amount field with a quadrillion.
    expect(parsePaymentCode(`ethereum:${EVM}@1?value=1000000000000000`).amount).toBe('0.001');
    expect(parsePaymentCode(`ethereum:${EVM}?value=1000000000000000000`).amount).toBe('1');
  });

  it('tolerates the pay- prefix', () => {
    expect(parsePaymentCode(`ethereum:pay-${EVM}`).address).toBe(EVM);
  });

  it('refuses a contract call rather than reading it as a plain transfer', () => {
    // `…/transfer` moves a token. Treating it as a transfer would send ether
    // to the token contract instead.
    expect(() => parsePaymentCode(`ethereum:${EVM}/transfer?address=${EVM}&uint256=1`)).toThrow(
      /contract call/i,
    );
  });

  it('refuses a malformed address', () => {
    expect(() => parsePaymentCode('ethereum:0xdead')).toThrow(/valid Ethereum address/i);
  });

  it('refuses a nonsensical chain id', () => {
    expect(() => parsePaymentCode(`ethereum:${EVM}@abc`)).toThrow(/chain/i);
    expect(() => parsePaymentCode(`ethereum:${EVM}@-1`)).toThrow(/chain/i);
  });

  it('reads the scientific notation the spec allows', () => {
    expect(parsePaymentCode(`ethereum:${EVM}?value=1e18`).amount).toBe('1');
    expect(parsePaymentCode(`ethereum:${EVM}?value=2.014e18`).amount).toBe('2.014');
    expect(parsePaymentCode(`ethereum:${EVM}?value=5E17`).amount).toBe('0.5');
  });

  it('drops a value that is not a whole number of wei', () => {
    // Half a wei cannot exist; rounding it would invent an amount.
    expect(parsePaymentCode(`ethereum:${EVM}?value=0.5`).amount).toBeNull();
    expect(parsePaymentCode(`ethereum:${EVM}?value=1.55e1`).amount).toBeNull();
  });

  it('drops a value it cannot read, a negative one, and zero', () => {
    expect(parsePaymentCode(`ethereum:${EVM}?value=abc`).amount).toBeNull();
    expect(parsePaymentCode(`ethereum:${EVM}?value=-1e18`).amount).toBeNull();
    expect(parsePaymentCode(`ethereum:${EVM}?value=0`).amount).toBeNull();
  });

  it('does not let a hostile exponent build a giant number', () => {
    expect(parsePaymentCode(`ethereum:${EVM}?value=1e999999`).amount).toBeNull();
  });

  it('never falls back to `amount` when `value` is present but unreadable', () => {
    // Otherwise a code could carry a garbage value and a different amount.
    expect(parsePaymentCode(`ethereum:${EVM}?value=abc&amount=5`).amount).toBeNull();
  });

  it('reads the non-standard `amount`, in whole coins, when there is no value', () => {
    expect(parsePaymentCode(`ethereum:${EVM}?amount=0.5`).amount).toBe('0.5');
  });
});

describe('BIP-21', () => {
  it('rejects ambiguous amounts, unsupported required fields and broken checksums', () => {
    for (const invalid of [
      `${BTC}?amount=2&amount=3`, `${BTC}?amount=0.000000001`,
      `${BTC}?req-future=true`, BTC.slice(0, -1) + 'x',
    ]) {
      expect(() => parsePaymentCode('bitcoin:' + invalid)).toThrow(UnreadablePaymentCodeError);
    }
  });

  it('reads an address with a scheme', () => {
    expect(parsePaymentCode(`bitcoin:${BTC}`)).toMatchObject({ chain: 'bitcoin', address: BTC });
  });

  it('reads a requested amount', () => {
    expect(parsePaymentCode(`bitcoin:${BTC}?amount=0.25&label=Coffee`).amount).toBe('0.25');
  });

  it('refuses a malformed address', () => {
    expect(() => parsePaymentCode('bitcoin:not-an-address')).toThrow(/valid Bitcoin address/i);
  });
});

describe('rejections', () => {
  it('refuses an empty code', () => {
    expect(() => parsePaymentCode('   ')).toThrow(/empty/i);
  });

  it('names an unsupported scheme rather than guessing', () => {
    expect(() => parsePaymentCode('solana:abc123')).toThrow(/solana/i);
  });

  it('refuses a plain URL', () => {
    expect(() => parsePaymentCode('https://example.test/pay')).toThrow(
      UnreadablePaymentCodeError,
    );
  });

  it('refuses arbitrary text that merely contains an address', () => {
    // Picking the address out of surrounding text risks lifting a different
    // address than the payload actually means.
    expect(() => parsePaymentCode(`Send to ${EVM} please`)).toThrow(UnreadablePaymentCodeError);
  });

  it('refuses a code with no address at all', () => {
    expect(() => parsePaymentCode('hello world')).toThrow(/does not contain an address/i);
  });
});

describe('uppercase bitcoin codes', () => {
  // Wallets often put BIP-21 in capitals, because an uppercase QR is smaller.
  it('reads an all-caps BIP-21 address', () => {
    expect(
      parsePaymentCode('BITCOIN:BC1QW508D6QEJXTDG4Y5R3ZARVARY0C5XW7KV8F3T4?amount=0.01'),
    ).toMatchObject({ chain: 'bitcoin', address: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4', amount: '0.01' });
  });

  it('still refuses a mixed-case bech32 address', () => {
    expect(() => parsePaymentCode('bitcoin:bc1QW508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4')).toThrow();
  });
});
