import * as btc from '@scure/btc-signer';
import { getBytes, hexlify, sha256 } from 'ethers';

import { outputScriptFor, type Utxo } from '../bitcoinSend';
import {
  SweepKeyError,
  decodePrivateKey,
  findSweepable,
  planSweep,
  signSweep,
  sweepSources,
  type SweepInput,
} from '../bitcoinSweep';

/** A fixed test key: 0x01…01. Holds nothing on any real chain worth having. */
const KEY_BYTES = new Uint8Array(32).fill(1);
const WIF = btc.WIF(btc.NETWORK).encode(KEY_BYTES);
const OURS = 'bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu';

const freshKey = () => Uint8Array.from(KEY_BYTES);
const reverse = (bytes: Uint8Array) => Uint8Array.from(bytes).reverse();
const dsha = (data: Uint8Array) => getBytes(sha256(sha256(data)));

/**
 * A real, serialised transaction paying `amount` to `script` at output 0.
 * Legacy inputs sign over the whole previous transaction, so a stand-in
 * txid would not do: the library checks the bytes hash to it.
 */
function previousTx(script: Uint8Array, amount: bigint): { txid: string; raw: Uint8Array } {
  const raw = btc.RawTx.encode({
    version: 2,
    segwitFlag: false,
    inputs: [
      {
        txid: new Uint8Array(32).fill(9),
        index: 0,
        finalScriptSig: new Uint8Array(),
        sequence: 0xffffffff,
      },
    ],
    outputs: [{ amount, script }],
    witnesses: [],
    lockTime: 0,
  });
  return { txid: hexlify(reverse(dsha(raw))).slice(2), raw };
}

const utxo = (value: number, over: Partial<Utxo> = {}): Utxo => ({
  txid: 'a'.repeat(64),
  vout: 0,
  value: BigInt(value),
  confirmed: true,
  ...over,
});

describe('decodePrivateKey', () => {
  it('reads a compressed mainnet key', () => {
    expect(hexlify(decodePrivateKey(WIF))).toBe(hexlify(KEY_BYTES));
  });

  it('ignores surrounding whitespace from a paste', () => {
    expect(hexlify(decodePrivateKey(`  ${WIF}\n`))).toBe(hexlify(KEY_BYTES));
  });

  it('names an uncompressed key rather than calling it invalid', () => {
    const uncompressed = '5HueCGU8rMjxEXxiPuD5BDku4MkFqeZyd4dZ1jvhTVqvbTLvyTJ';
    expect(() => decodePrivateKey(uncompressed)).toThrow(/uncompressed/i);
  });

  it('refuses a testnet key', () => {
    const testnet = btc.WIF(btc.TEST_NETWORK).encode(KEY_BYTES);
    expect(() => decodePrivateKey(testnet)).toThrow(/testnet/i);
  });

  it('catches a single mistyped character', () => {
    const typo = WIF.slice(0, -1) + (WIF.endsWith('a') ? 'b' : 'a');
    expect(() => decodePrivateKey(typo)).toThrow(SweepKeyError);
  });

  it('refuses an address pasted where a key belongs', () => {
    expect(() => decodePrivateKey(OURS)).toThrow(SweepKeyError);
  });
});

describe('sweepSources', () => {
  it('gives all four address forms of the key', () => {
    const sources = sweepSources(freshKey());
    expect(sources.p2wpkh.address).toMatch(/^bc1q/);
    expect(sources['p2sh-p2wpkh'].address).toMatch(/^3/);
    expect(sources.p2pkh.address).toMatch(/^1/);
    expect(sources.p2tr.address).toMatch(/^bc1p/);
  });
});

describe('findSweepable', () => {
  it('looks at every address the key controls', async () => {
    const asked: string[] = [];
    await findSweepable(freshKey(), async (address) => {
      asked.push(address);
      return [];
    });
    expect(asked).toHaveLength(4);
  });

  it('takes confirmed coins and reports pending ones apart', async () => {
    const found = await findSweepable(freshKey(), async (address) =>
      address.startsWith('bc1q') ? [utxo(50_000), utxo(7_000, { confirmed: false, vout: 1 })] : [],
    );
    expect(found.inputs).toHaveLength(1);
    expect(found.pending).toBe(7_000n);
  });
});

describe('planSweep', () => {
  const sources = sweepSources(freshKey());
  const input = (value: number, source: SweepInput['source'], vout = 0): SweepInput => ({
    ...utxo(value, { vout }),
    source,
    address: sources[source].address,
  });

  it('sends everything, less the fee, to one output', () => {
    const plan = planSweep({ inputs: [input(100_000, 'p2wpkh')], to: OURS, feeRate: 10 });
    // 10.5 + 68 + 31 = 109.5 → 110 vB.
    expect(plan.vsize).toBe(110);
    expect(plan.fee).toBe(1_100n);
    expect(plan.amount + plan.fee).toBe(plan.total);
  });

  it('charges each kind of input what it costs', () => {
    const legacy = planSweep({ inputs: [input(100_000, 'p2pkh')], to: OURS, feeRate: 10 });
    const segwit = planSweep({ inputs: [input(100_000, 'p2wpkh')], to: OURS, feeRate: 10 });
    expect(legacy.fee).toBeGreaterThan(segwit.fee);
  });

  it('leaves behind a coin worth less than its own fee', () => {
    const plan = planSweep({
      inputs: [input(100_000, 'p2wpkh'), input(500, 'p2pkh', 1)],
      to: OURS,
      feeRate: 10,
    });
    expect(plan.inputs).toHaveLength(1);
    // And says so, because the key is not empty while it holds that coin.
    expect(plan.leftBehind).toEqual({ count: 1, value: 500n });
  });

  it('reports nothing left behind when every coin is moved', () => {
    const plan = planSweep({ inputs: [input(100_000, 'p2wpkh')], to: OURS, feeRate: 10 });
    expect(plan.leftBehind).toEqual({ count: 0, value: 0n });
  });

  it('says so when nothing is worth moving', () => {
    expect(() => planSweep({ inputs: [input(600, 'p2pkh')], to: OURS, feeRate: 10 })).toThrow(
      /worth less than the fee/i,
    );
    expect(() => planSweep({ inputs: [], to: OURS, feeRate: 10 })).toThrow(/no confirmed coins/i);
  });

  it('refuses an absurd fee rate', () => {
    expect(() =>
      planSweep({ inputs: [input(100_000_000, 'p2wpkh')], to: OURS, feeRate: 9_999 }),
    ).toThrow(/not signing/i);
  });
});

describe('signSweep', () => {
  const sources = sweepSources(freshKey());
  const legacyPrev = previousTx(sources.p2pkh.script, 40_000n);
  const segwitPrev = previousTx(sources.p2wpkh.script, 30_000n);
  const wrappedPrev = previousTx(sources['p2sh-p2wpkh'].script, 20_000n);
  const raws = new Map([legacyPrev, segwitPrev, wrappedPrev].map((t) => [t.txid, t.raw]));
  const rawFor = async (txid: string) => {
    const raw = raws.get(txid);
    if (raw === undefined) throw new Error(`unexpected ${txid}`);
    return raw;
  };

  const inputs: SweepInput[] = [
    {
      ...utxo(30_000, { txid: segwitPrev.txid }),
      source: 'p2wpkh',
      address: sources.p2wpkh.address,
    },
    {
      ...utxo(20_000, { txid: wrappedPrev.txid }),
      source: 'p2sh-p2wpkh',
      address: sources['p2sh-p2wpkh'].address,
    },
    { ...utxo(40_000, { txid: legacyPrev.txid }), source: 'p2pkh', address: sources.p2pkh.address },
    { ...utxo(25_000, { txid: 'd'.repeat(64) }), source: 'p2tr', address: sources.p2tr.address },
  ];
  const plan = planSweep({ inputs, to: OURS, feeRate: 5 });
  const fetchRaw = rawFor;

  it('spends from all four address forms in one transaction', async () => {
    const signed = await signSweep({
      privateKey: freshKey(),
      plan,
      to: OURS,
      fetchRawTransaction: fetchRaw,
    });
    const decoded = btc.RawTx.decode(getBytes(`0x${signed.hex}`));
    expect(decoded.inputs).toHaveLength(4);

    const witnesses = decoded.witnesses ?? [];
    // SegWit: signature and key. Wrapped SegWit: the same, plus a redeem script
    // in scriptSig. Legacy: everything in scriptSig. Taproot: one 64-byte signature.
    expect(witnesses[0]).toHaveLength(2);
    expect(witnesses[1]).toHaveLength(2);
    expect(decoded.inputs[1]?.finalScriptSig.length).toBeGreaterThan(0);
    expect(witnesses[2]).toHaveLength(0);
    expect(decoded.inputs[2]?.finalScriptSig.length).toBeGreaterThan(100);
    expect(witnesses[3]).toHaveLength(1);
    expect(witnesses[3]?.[0]).toHaveLength(64);
  });

  it('pays one output, to this wallet, of exactly the reviewed amount', async () => {
    const signed = await signSweep({
      privateKey: freshKey(),
      plan,
      to: OURS,
      fetchRawTransaction: fetchRaw,
    });
    const decoded = btc.RawTx.decode(getBytes(`0x${signed.hex}`));
    expect(decoded.outputs).toHaveLength(1);
    expect(decoded.outputs[0]?.amount).toBe(plan.amount);
    expect(hexlify(decoded.outputs[0]?.script as Uint8Array)).toBe(hexlify(outputScriptFor(OURS)));
  });

  it('comes out no larger than the size the fee was set for', async () => {
    const signed = await signSweep({
      privateKey: freshKey(),
      plan,
      to: OURS,
      fetchRawTransaction: fetchRaw,
    });
    expect(signed.vsize).toBeLessThanOrEqual(plan.vsize);
    expect(plan.vsize - signed.vsize).toBeLessThanOrEqual(4);
  });

  it('zeroes the key afterwards, whether or not signing worked', async () => {
    const key = freshKey();
    await signSweep({ privateKey: key, plan, to: OURS, fetchRawTransaction: fetchRaw });
    expect(key.every((byte) => byte === 0)).toBe(true);

    const failing = freshKey();
    await expect(
      signSweep({
        privateKey: failing,
        plan,
        to: OURS,
        fetchRawTransaction: async () => {
          throw new Error('offline');
        },
      }),
    ).rejects.toThrow(/offline/);
    expect(failing.every((byte) => byte === 0)).toBe(true);
  });

  it('refuses a plan for coins the key does not control', async () => {
    const foreign: SweepInput[] = [{ ...inputs[0], address: OURS } as SweepInput];
    const doctored = { ...plan, inputs: foreign };
    await expect(
      signSweep({
        privateKey: freshKey(),
        plan: doctored,
        to: OURS,
        fetchRawTransaction: fetchRaw,
      }),
    ).rejects.toThrow(/not on an address this key controls/i);
  });

  it('refuses when the fee it would pay is not the one reviewed', async () => {
    const doctored = { ...plan, fee: plan.fee + 1n };
    await expect(
      signSweep({
        privateKey: freshKey(),
        plan: doctored,
        to: OURS,
        fetchRawTransaction: fetchRaw,
      }),
    ).rejects.toThrow(/different fee/i);
  });
});

describe('signatures, checked independently', () => {
  // Hashes written here from BIP-143 and the legacy sighash rules, so the
  // signatures are checked against something other than the library that made
  // them. Taproot (BIP-341) is checked only for shape above.
  const { SigningKey, concat, ripemd160, toBeHex } = jest.requireActual(
    'ethers',
  ) as typeof import('ethers');
  const le = (value: bigint | number, bytes: number) =>
    reverse(getBytes(toBeHex(BigInt(value), bytes)));
  const varint = (n: number) => new Uint8Array([n]);
  const SIGHASH_ALL = 1;

  const sources = sweepSources(freshKey());
  const pub = getBytes(SigningKey.computePublicKey(hexlify(KEY_BYTES), true));
  const pubkeyHash = getBytes(ripemd160(sha256(pub)));
  const legacyPrev = previousTx(sources.p2pkh.script, 40_000n);
  const segwitPrev = previousTx(sources.p2wpkh.script, 30_000n);
  const wrappedPrev = previousTx(sources['p2sh-p2wpkh'].script, 20_000n);
  const raws = new Map([legacyPrev, segwitPrev, wrappedPrev].map((t) => [t.txid, t.raw]));
  const rawFor = async (txid: string) => {
    const raw = raws.get(txid);
    if (raw === undefined) throw new Error(`unexpected ${txid}`);
    return raw;
  };

  const inputs: SweepInput[] = [
    {
      ...utxo(30_000, { txid: segwitPrev.txid }),
      source: 'p2wpkh',
      address: sources.p2wpkh.address,
    },
    {
      ...utxo(20_000, { txid: wrappedPrev.txid }),
      source: 'p2sh-p2wpkh',
      address: sources['p2sh-p2wpkh'].address,
    },
    { ...utxo(40_000, { txid: legacyPrev.txid }), source: 'p2pkh', address: sources.p2pkh.address },
  ];
  const plan = planSweep({ inputs, to: OURS, feeRate: 5 });

  function recovers(digest: Uint8Array, der: Uint8Array): boolean {
    const rLen = der[3] as number;
    const r = der.slice(4, 4 + rLen);
    const sLen = der[5 + rLen] as number;
    const s = der.slice(6 + rLen, 6 + rLen + sLen);
    const pad = (bytes: Uint8Array) =>
      `0x${hexlify(bytes).slice(2).replace(/^00/, '').padStart(64, '0')}`;
    return [27, 28].some(
      (v) =>
        SigningKey.recoverPublicKey(digest, { r: pad(r), s: pad(s), v }) ===
        SigningKey.computePublicKey(pub, false),
    );
  }

  /** Reads the DER signature out of a push-only script: <sig> <pubkey>. */
  const firstPush = (script: Uint8Array) => script.slice(1, 1 + (script[0] as number));

  it('signs the segwit and wrapped-segwit inputs over a correct BIP-143 hash', async () => {
    const signed = await signSweep({
      privateKey: freshKey(),
      plan,
      to: OURS,
      fetchRawTransaction: rawFor,
    });
    const tx = btc.RawTx.decode(getBytes(`0x${signed.hex}`));
    // The decoder holds txids in display order; on the wire, and in the
    // hash, they are reversed.
    const outpoint = (i: number) =>
      concat([reverse(tx.inputs[i]?.txid as Uint8Array), le(tx.inputs[i]?.index as number, 4)]);

    const hashPrevouts = dsha(getBytes(concat(tx.inputs.map((_, i) => outpoint(i)))));
    const hashSequence = dsha(getBytes(concat(tx.inputs.map((input) => le(input.sequence, 4)))));
    const hashOutputs = dsha(
      getBytes(
        concat(tx.outputs.map((o) => concat([le(o.amount, 8), varint(o.script.length), o.script]))),
      ),
    );
    const scriptCode = concat([getBytes('0x1976a914'), pubkeyHash, getBytes('0x88ac')]);

    for (const index of [0, 1]) {
      const input = plan.inputs[index] as SweepInput;
      const digest = dsha(
        getBytes(
          concat([
            le(tx.version, 4),
            hashPrevouts,
            hashSequence,
            outpoint(index),
            scriptCode,
            le(input.value, 8),
            le(tx.inputs[index]?.sequence as number, 4),
            hashOutputs,
            le(tx.lockTime, 4),
            le(SIGHASH_ALL, 4),
          ]),
        ),
      );
      const sig = (tx.witnesses?.[index]?.[0] as Uint8Array).slice(0, -1);
      expect(recovers(digest, sig)).toBe(true);
    }
  });

  it('signs the legacy input over a correct pre-segwit hash', async () => {
    const signed = await signSweep({
      privateKey: freshKey(),
      plan,
      to: OURS,
      fetchRawTransaction: rawFor,
    });
    const tx = btc.RawTx.decode(getBytes(`0x${signed.hex}`));
    const index = 2;

    // The legacy rule: every input script blanked, the one being signed
    // replaced by the script it spends, no witness data, sighash appended.
    const preimage = btc.RawTx.encode({
      version: tx.version,
      segwitFlag: false,
      inputs: tx.inputs.map((input, i) => ({
        ...input,
        finalScriptSig: i === index ? sources.p2pkh.script : new Uint8Array(),
      })),
      outputs: tx.outputs,
      witnesses: [],
      lockTime: tx.lockTime,
    });
    const digest = dsha(getBytes(concat([preimage, le(SIGHASH_ALL, 4)])));
    const sig = firstPush(tx.inputs[index]?.finalScriptSig as Uint8Array).slice(0, -1);
    expect(recovers(digest, sig)).toBe(true);
  });
});
