import * as btc from '@scure/btc-signer';
import { HDNodeWallet, SigningKey, concat, getBytes, hexlify, ripemd160, sha256, toBeHex } from 'ethers';

import {
  DUST_SATS,
  broadcast,
  fetchFeeRates,
  fetchUtxos,
  isBitcoinAddress,
  outputScriptFor,
  planSpend,
  signSpend,
  verifyCoins,
  type Utxo,
} from '../bitcoinSend';
import { paths } from '../derivation';

// The BIP-84 test vector: this phrase, first receiving address.
const PHRASE =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const OURS = 'bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu';
const THEIRS = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';

const TXID_A = 'a'.repeat(64);
const TXID_B = 'b'.repeat(64);

const utxo = (value: number, over: Partial<Utxo> = {}): Utxo => ({
  txid: TXID_A,
  vout: 0,
  value: BigInt(value),
  confirmed: true,
  ...over,
});

const originalFetch = global.fetch;
afterEach(() => {
  global.fetch = originalFetch;
});

function mockFetch(routes: Record<string, { ok?: boolean; status?: number; json?: unknown; text?: string }>) {
  global.fetch = jest.fn(async (url: string) => {
    const match = Object.keys(routes).find((path) => String(url).endsWith(path));
    const route = match === undefined ? { ok: false, status: 404 } : routes[match];
    return {
      ok: route?.ok ?? true,
      status: route?.status ?? 200,
      json: async () => route?.json,
      text: async () => route?.text ?? '',
    };
  }) as unknown as typeof fetch;
}

describe('addresses', () => {
  it('accepts every standard mainnet form', () => {
    expect(isBitcoinAddress(THEIRS)).toBe(true); // P2WPKH
    expect(isBitcoinAddress('bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr')).toBe(true); // P2TR
    expect(isBitcoinAddress('1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN2')).toBe(true); // P2PKH
    expect(isBitcoinAddress('3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy')).toBe(true); // P2SH
  });

  it('refuses a testnet address', () => {
    // Paying a testnet address on mainnet burns the coins.
    expect(isBitcoinAddress('tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx')).toBe(false);
  });

  it('refuses an address with a single mistyped character', () => {
    // The checksum is what stands between a typo and a stranger's wallet.
    expect(isBitcoinAddress(THEIRS.replace(/4$/, '5'))).toBe(false);
  });

  it('refuses an Ethereum address and plain text', () => {
    expect(isBitcoinAddress('0x9858EfFD232B4033E47d90003D41EC34EcaEda94')).toBe(false);
    expect(isBitcoinAddress('hello')).toBe(false);
    expect(() => outputScriptFor('')).toThrow(/valid Bitcoin/);
  });
});

describe('planSpend', () => {
  const base = { to: THEIRS, changeAddress: OURS, feeRate: 10 };

  it('pays the amount, a fee, and returns the rest as change', () => {
    const plan = planSpend({ ...base, utxos: [utxo(100_000)], amount: 30_000n });
    expect(plan.inputs).toHaveLength(1);
    expect(plan.amount).toBe(30_000n);
    // Nothing is created or lost: in = amount + fee + change.
    expect(plan.amount + plan.fee + plan.change).toBe(100_000n);
    expect(plan.change).toBeGreaterThan(0n);
  });

  it('charges the fee the rate implies for the size', () => {
    // One P2WPKH input, two P2WPKH outputs: 10.5 + 68 + 31 + 31 = 140.5 → 141 vB.
    const plan = planSpend({ ...base, utxos: [utxo(100_000)], amount: 30_000n });
    expect(plan.vsize).toBe(141);
    expect(plan.fee).toBe(1_410n);
  });

  it('never spends an unconfirmed coin', () => {
    // It can still disappear, and the payment built on it would go with it.
    const utxos = [utxo(500_000, { confirmed: false }), utxo(50_000, { txid: TXID_B })];
    const plan = planSpend({ ...base, utxos, amount: 20_000n });
    expect(plan.inputs.every((input) => input.confirmed)).toBe(true);
  });

  it('says so when the only thing missing is a confirmation', () => {
    const utxos = [utxo(500_000, { confirmed: false })];
    expect(() => planSpend({ ...base, utxos, amount: 20_000n })).toThrow(/unconfirmed/i);
  });

  it('uses as few coins as will do, largest first', () => {
    const utxos = [utxo(10_000), utxo(90_000, { txid: TXID_B }), utxo(20_000, { vout: 1 })];
    const plan = planSpend({ ...base, utxos, amount: 50_000n });
    expect(plan.inputs).toHaveLength(1);
    expect(plan.inputs[0]?.value).toBe(90_000n);
  });

  it('adds coins until the amount and the fee are both covered', () => {
    const utxos = [utxo(30_000), utxo(30_000, { txid: TXID_B })];
    const plan = planSpend({ ...base, utxos, amount: 45_000n });
    expect(plan.inputs).toHaveLength(2);
    expect(plan.amount + plan.fee + plan.change).toBe(60_000n);
  });

  it('leaves change below dust to the fee instead of creating an unrelayable output', () => {
    // 31,400 in, 30,000 out: the 1,400 left cannot fund a fee plus a change
    // output worth relaying, so there is no change output at all.
    const plan = planSpend({ ...base, utxos: [utxo(31_400)], amount: 30_000n });
    expect(plan.change).toBe(0n);
    expect(plan.fee).toBe(1_400n);
    expect(plan.fee).toBeGreaterThanOrEqual(BigInt(plan.vsize) * 10n);
  });

  it('refuses when the coins cover the amount but not the fee', () => {
    expect(() => planSpend({ ...base, utxos: [utxo(30_500)], amount: 30_000n })).toThrow(
      /not enough/i,
    );
  });

  it('refuses an amount below dust', () => {
    expect(() =>
      planSpend({ ...base, utxos: [utxo(100_000)], amount: DUST_SATS - 1n }),
    ).toThrow(/smallest amount/i);
  });

  it('refuses an absurd fee rate rather than burning the balance', () => {
    expect(() =>
      planSpend({ ...base, utxos: [utxo(100_000_000)], amount: 30_000n, feeRate: 50_000 }),
    ).toThrow(/not signing/i);
    expect(() =>
      planSpend({ ...base, utxos: [utxo(100_000)], amount: 30_000n, feeRate: 0 }),
    ).toThrow(/not valid/i);
  });

  it('refuses a recipient it cannot pay', () => {
    expect(() =>
      planSpend({ ...base, to: 'bc1qnope', utxos: [utxo(100_000)], amount: 30_000n }),
    ).toThrow(/valid Bitcoin/);
  });

  it('sizes a larger recipient script correctly', () => {
    // A taproot output is 43 bytes against P2WPKH's 31.
    const taproot = 'bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr';
    const plan = planSpend({ ...base, to: taproot, utxos: [utxo(100_000)], amount: 30_000n });
    expect(plan.vsize).toBe(153);
  });
});

/** Double SHA-256, as bitcoin hashes everything. */
const dsha = (data: Uint8Array) => getBytes(sha256(sha256(data)));
const le = (value: bigint | number, bytes: number) =>
  getBytes(toBeHex(BigInt(value), bytes)).reverse();
const hex = (value: string) => getBytes(`0x${value}`);
const reversed = (value: string) => hex(value).reverse();

/**
 * The BIP-143 signature hash for one P2WPKH input, written here from the BIP
 * rather than taken from the signing library — so the test compares two
 * independent implementations instead of the library with itself.
 */
function bip143Digest(params: {
  inputs: Utxo[];
  sequences: number[];
  outputs: { amount: bigint; script: Uint8Array }[];
  index: number;
  pubkeyHash: Uint8Array;
  version: number;
  lockTime: number;
}): Uint8Array {
  const { inputs, sequences, outputs, index, pubkeyHash, version, lockTime } = params;
  const outpoint = (utxo: Utxo) => concat([reversed(utxo.txid), le(utxo.vout, 4)]);

  const hashPrevouts = dsha(getBytes(concat(inputs.map(outpoint))));
  const hashSequence = dsha(getBytes(concat(sequences.map((sequence) => le(sequence, 4)))));
  const hashOutputs = dsha(
    getBytes(
      concat(
        outputs.map((output) =>
          concat([le(output.amount, 8), new Uint8Array([output.script.length]), output.script]),
        ),
      ),
    ),
  );
  const input = inputs[index] as Utxo;
  const scriptCode = concat([hex('1976a914'), pubkeyHash, hex('88ac')]);

  return dsha(
    getBytes(
      concat([
        le(version, 4),
        hashPrevouts,
        hashSequence,
        outpoint(input),
        scriptCode,
        le(input.value, 8),
        le(sequences[index] as number, 4),
        hashOutputs,
        le(lockTime, 4),
        le(1, 4), // SIGHASH_ALL
      ]),
    ),
  );
}

/** Splits a DER signature into r and s. */
function derToRs(der: Uint8Array): { r: string; s: string } {
  const rLength = der[3] as number;
  const r = der.slice(4, 4 + rLength);
  const sLength = der[5 + rLength] as number;
  const s = der.slice(6 + rLength, 6 + rLength + sLength);
  const pad = (bytes: Uint8Array) => hexlify(bytes).slice(2).replace(/^00/, '').padStart(64, '0');
  return { r: `0x${pad(r)}`, s: `0x${pad(s)}` };
}

describe('signSpend', () => {
  const node = HDNodeWallet.fromPhrase(PHRASE, undefined, paths.bitcoin(0));
  const publicKey = getBytes(node.publicKey);
  const pubkeyHash = getBytes(ripemd160(sha256(publicKey)));

  const inputs = [utxo(60_000), utxo(50_000, { txid: TXID_B, vout: 3 })];
  const plan = planSpend({
    utxos: inputs,
    to: THEIRS,
    changeAddress: OURS,
    amount: 80_000n,
    feeRate: 5,
  });

  it('derives the address the BIP-84 vector gives for this phrase', () => {
    expect(btc.p2wpkh(publicKey, btc.NETWORK).address).toBe(OURS);
  });

  it('produces signatures that verify against an independent BIP-143 hash', () => {
    const signed = signSpend({ phrase: PHRASE, plan, to: THEIRS, fromAddress: OURS });
    const decoded = btc.RawTx.decode(hex(signed.hex));

    expect(decoded.inputs).toHaveLength(plan.inputs.length);
    const sequences = decoded.inputs.map((input) => input.sequence);

    decoded.witnesses?.forEach((witness, index) => {
      const [signature, witnessKey] = witness as [Uint8Array, Uint8Array];
      // The witness names the key; it has to be ours.
      expect(hexlify(witnessKey)).toBe(hexlify(publicKey));
      // The last byte is the sighash type.
      expect(signature[signature.length - 1]).toBe(1);

      const digest = bip143Digest({
        inputs: plan.inputs,
        sequences,
        outputs: decoded.outputs,
        index,
        pubkeyHash,
        version: decoded.version,
        lockTime: decoded.lockTime,
      });

      const { r, s } = derToRs(signature.slice(0, -1));
      const recovered = [27, 28].map((v) =>
        SigningKey.recoverPublicKey(digest, { r, s, v }),
      );
      expect(recovered).toContain(SigningKey.computePublicKey(publicKey, false));
    });
  });

  it('pays exactly the outputs the plan shows, and nothing else', () => {
    const signed = signSpend({ phrase: PHRASE, plan, to: THEIRS, fromAddress: OURS });
    const decoded = btc.RawTx.decode(hex(signed.hex));

    expect(decoded.outputs).toHaveLength(2);
    expect(decoded.outputs[0]?.amount).toBe(plan.amount);
    expect(hexlify(decoded.outputs[0]?.script as Uint8Array)).toBe(hexlify(outputScriptFor(THEIRS)));
    expect(decoded.outputs[1]?.amount).toBe(plan.change);
    expect(hexlify(decoded.outputs[1]?.script as Uint8Array)).toBe(hexlify(outputScriptFor(OURS)));
  });

  it('comes out at the size the fee was estimated for', () => {
    // If the estimate were low, the transaction would underpay its rate.
    const signed = signSpend({ phrase: PHRASE, plan, to: THEIRS, fromAddress: OURS });
    expect(signed.vsize).toBeLessThanOrEqual(plan.vsize);
    expect(plan.vsize - signed.vsize).toBeLessThanOrEqual(2);
  });

  it('omits the change output when the plan has none', () => {
    const exact = planSpend({
      utxos: [utxo(31_400)],
      to: THEIRS,
      changeAddress: OURS,
      amount: 30_000n,
      feeRate: 10,
    });
    const signed = signSpend({ phrase: PHRASE, plan: exact, to: THEIRS, fromAddress: OURS });
    expect(btc.RawTx.decode(hex(signed.hex)).outputs).toHaveLength(1);
  });

  it('refuses to sign for an address the key does not control', () => {
    expect(() => signSpend({ phrase: PHRASE, plan, to: OURS, fromAddress: THEIRS })).toThrow(
      /does not match/i,
    );
  });

  it('refuses a plan whose numbers do not add up', () => {
    const doctored = { ...plan, fee: plan.fee + 1n };
    expect(() =>
      signSpend({ phrase: PHRASE, plan: doctored, to: THEIRS, fromAddress: OURS }),
    ).toThrow(/does not add up/i);
  });

  it('is deterministic, so a retry cannot produce a second, different payment', () => {
    const first = signSpend({ phrase: PHRASE, plan, to: THEIRS, fromAddress: OURS });
    const second = signSpend({ phrase: PHRASE, plan, to: THEIRS, fromAddress: OURS });
    expect(second.txid).toBe(first.txid);
  });
});

describe('reading coins and fees', () => {
  it('reads unspent outputs', async () => {
    mockFetch({
      '/utxo': {
        json: [
          { txid: TXID_A, vout: 1, value: 5000, status: { confirmed: true } },
          { txid: TXID_B, vout: 0, value: 7000, status: { confirmed: false } },
        ],
      },
    });
    const utxos = await fetchUtxos(OURS);
    expect(utxos).toEqual([
      { txid: TXID_A, vout: 1, value: 5000n, confirmed: true },
      { txid: TXID_B, vout: 0, value: 7000n, confirmed: false },
    ]);
  });

  it('drops a malformed entry rather than spending something it cannot identify', async () => {
    mockFetch({
      '/utxo': {
        json: [
          { txid: 'nothex', vout: 0, value: 1 },
          { txid: TXID_A, vout: -1, value: 1 },
          { txid: TXID_A, vout: 0, value: 1.5 },
          null,
          { txid: TXID_A, vout: 0, value: 900, status: { confirmed: true } },
        ],
      },
    });
    expect(await fetchUtxos(OURS)).toHaveLength(1);
  });

  it('reads recommended fee rates, rounded up', async () => {
    mockFetch({ '/v1/fees/recommended': { json: { fastestFee: 12.2, halfHourFee: 8, hourFee: 3 } } });
    expect(await fetchFeeRates()).toEqual({ fast: 13, normal: 8, slow: 3 });
  });

  it('falls back to the plain Esplora estimate', async () => {
    mockFetch({
      '/v1/fees/recommended': { ok: false, status: 404 },
      '/fee-estimates': { json: { '1': 20.1, '3': 11, '6': 4.5 } },
    });
    expect(await fetchFeeRates()).toEqual({ fast: 21, normal: 11, slow: 5 });
  });

  it('never invents a fee rate', async () => {
    mockFetch({
      '/v1/fees/recommended': { json: { fastestFee: 'lots' } },
      '/fee-estimates': { json: {} },
    });
    await expect(fetchFeeRates()).rejects.toThrow(/fee rates/i);
  });

  it('keeps slow from exceeding normal, and normal from exceeding fast', async () => {
    mockFetch({ '/v1/fees/recommended': { json: { fastestFee: 5, halfHourFee: 9, hourFee: 12 } } });
    expect(await fetchFeeRates()).toEqual({ fast: 5, normal: 5, slow: 5 });
  });
});

describe('broadcast', () => {
  it('checks the returned id against the local one and never retries automatically', async () => {
    mockFetch({ '/tx': { text: TXID_B } });
    await expect(broadcast('0200', TXID_A)).rejects.toThrow(/check Bitcoin activity/i);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('reports uncertain submission on network failure', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('offline'));
    await expect(broadcast('0200', TXID_A)).rejects.toThrow(/check Bitcoin activity/i);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('returns the transaction id the network gives back', async () => {
    mockFetch({ '/tx': { text: TXID_A } });
    expect(await broadcast('0200', TXID_A)).toBe(TXID_A);
  });

  it('passes on the node\'s own reason for a rejection', async () => {
    mockFetch({ '/tx': { ok: false, status: 400, text: 'min relay fee not met' } });
    await expect(broadcast('0200', TXID_A)).rejects.toThrow(/min relay fee not met/);
  });

  it('refuses to post something that is not a transaction', async () => {
    global.fetch = jest.fn() as unknown as typeof fetch;
    await expect(broadcast('hello', TXID_A)).rejects.toThrow(/serialised/);
    expect(global.fetch).not.toHaveBeenCalled();
  });
});

describe('verifyCoins', () => {
  const script = outputScriptFor(OURS);

  function funding(amount: bigint, to: Uint8Array = script) {
    const raw = btc.RawTx.encode({
      version: 2,
      segwitFlag: false,
      inputs: [
        {
          txid: new Uint8Array(32).fill(7),
          index: 0,
          finalScriptSig: new Uint8Array(),
          sequence: 0xffffffff,
        },
      ],
      outputs: [
        { amount: 1_000n, script: to },
        { amount, script: to },
      ],
      witnesses: [],
      lockTime: 0,
    });
    const txid = hexlify(getBytes(sha256(sha256(raw))).reverse()).slice(2);
    return { txid, raw };
  }

  it('accepts a coin the funding transaction really pays', async () => {
    const prev = funding(50_000n);
    await expect(
      verifyCoins(
        [{ txid: prev.txid, vout: 1, value: 50_000n }],
        () => script,
        async () => prev.raw,
      ),
    ).resolves.toBeUndefined();
  });

  it('refuses a coin whose value the explorer misreported', async () => {
    const prev = funding(50_000n);
    await expect(
      verifyCoins(
        [{ txid: prev.txid, vout: 1, value: 5_000n }],
        () => script,
        async () => prev.raw,
      ),
    ).rejects.toThrow(/not what the explorer reported/);
  });

  it('refuses a coin paid to a different script', async () => {
    const prev = funding(50_000n, outputScriptFor(THEIRS));
    await expect(
      verifyCoins(
        [{ txid: prev.txid, vout: 1, value: 50_000n }],
        () => script,
        async () => prev.raw,
      ),
    ).rejects.toThrow(/not what the explorer reported/);
  });

  it('refuses bytes that do not hash to the coin’s txid', async () => {
    const real = funding(50_000n);
    const forged = funding(90_000n);
    await expect(
      verifyCoins(
        [{ txid: real.txid, vout: 1, value: 90_000n }],
        () => script,
        async () => forged.raw,
      ),
    ).rejects.toThrow(/different transaction/);
  });

  it('refuses an output index the transaction does not have', async () => {
    const prev = funding(50_000n);
    await expect(
      verifyCoins(
        [{ txid: prev.txid, vout: 5, value: 50_000n }],
        () => script,
        async () => prev.raw,
      ),
    ).rejects.toThrow(/not what the explorer reported/);
  });
});
