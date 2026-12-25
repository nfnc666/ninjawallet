import * as btc from '@scure/btc-signer';
import { pubECDSA, pubSchnorr } from '@scure/btc-signer/utils.js';

import {
  DUST_SATS,
  MAX_FEE_RATE,
  outputScriptFor,
  type SignedSpend,
  type Utxo,
  verifyCoins,
} from './bitcoinSend';
import { t } from '@/i18n';

/**
 * Moving coins from a private key held elsewhere — a paper wallet, a Bitcoin
 * ATM receipt, an old wallet's export — into this wallet ("sweeping"). figma
 * 249:2249 ("add bitcoin").
 *
 * The key is never stored. It is decoded, used to find and sign for its coins,
 * and zeroed. Everything it controls goes out in one transaction to this
 * wallet's own address, so after the sweep the old key holds nothing and its
 * owner does not have to trust whoever else may have seen it.
 *
 * Signing is @scure/btc-signer's. This file decides which addresses to look
 * at, which coins to take, and what the fee is.
 */

/** The address forms one key can have, and where coins may be sitting. */
export type SweepSource = 'p2wpkh' | 'p2sh-p2wpkh' | 'p2pkh' | 'p2tr';

export const SWEEP_SOURCES: readonly SweepSource[] = ['p2wpkh', 'p2sh-p2wpkh', 'p2pkh', 'p2tr'];

/** Virtual bytes each kind of input adds to a transaction. */
const INPUT_VBYTES: Record<SweepSource, number> = {
  p2wpkh: 68,
  'p2sh-p2wpkh': 91,
  p2pkh: 148,
  p2tr: 57.5,
};
const TX_OVERHEAD_VBYTES = 10.5;

export interface SweepInput extends Utxo {
  source: SweepSource;
  address: string;
}

export interface SweepPlan {
  inputs: SweepInput[];
  /** Everything the key controls that can be spent now, in satoshis. */
  total: bigint;
  fee: bigint;
  /** What arrives in this wallet. */
  amount: bigint;
  vsize: number;
  feeRate: number;
  /**
   * Coins worth less than the fee to spend them, left on the key. Their
   * owner must be told: the key is not empty while these remain.
   */
  leftBehind: { count: number; value: bigint };
}

export class SweepKeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SweepKeyError';
  }
}

/**
 * Reads a WIF private key.
 *
 * Only compressed mainnet keys (beginning K or L) are accepted. An
 * uncompressed key (beginning 5, common on very old paper wallets) is refused
 * by name rather than guessed at: the signing library does not support it, and
 * handling it here would mean writing key code of our own.
 */
export function decodePrivateKey(input: string): Uint8Array {
  const wif = input.trim();
  if (wif === '') throw new SweepKeyError(t('Paste or scan a private key.'));
  if (/^5[1-9A-HJ-NP-Za-km-z]{50}$/.test(wif)) {
    throw new SweepKeyError(
      t('That is an uncompressed key (it starts with 5). This wallet can only import compressed keys, which start with K or L.'),
    );
  }
  if (/^[9c][1-9A-HJ-NP-Za-km-z]{50,51}$/.test(wif)) {
    throw new SweepKeyError(t('That is a testnet key. Only mainnet keys can be imported.'));
  }
  try {
    return btc.WIF(btc.NETWORK).decode(wif);
  } catch {
    // The checksum is what catches a mistyped character.
    throw new SweepKeyError(t('That is not a valid private key. Check it was copied completely.'));
  }
}

interface SourceDetails {
  address: string;
  script: Uint8Array;
  redeemScript?: Uint8Array;
  tapInternalKey?: Uint8Array;
}

/** Every address the key controls, with what is needed to spend from each. */
export function sweepSources(privateKey: Uint8Array): Record<SweepSource, SourceDetails> {
  const pub = pubECDSA(privateKey, true);
  const wpkh = btc.p2wpkh(pub, btc.NETWORK);
  const shWpkh = btc.p2sh(btc.p2wpkh(pub, btc.NETWORK), btc.NETWORK);
  const pkh = btc.p2pkh(pub, btc.NETWORK);
  const tr = btc.p2tr(pubSchnorr(privateKey), undefined, btc.NETWORK);

  return {
    p2wpkh: { address: wpkh.address as string, script: wpkh.script },
    'p2sh-p2wpkh': {
      address: shWpkh.address as string,
      script: shWpkh.script,
      redeemScript: shWpkh.redeemScript,
    },
    p2pkh: { address: pkh.address as string, script: pkh.script },
    p2tr: { address: tr.address as string, script: tr.script, tapInternalKey: tr.tapInternalKey },
  };
}

export interface Found {
  inputs: SweepInput[];
  /** Satoshis still waiting to confirm. Not swept, but reported. */
  pending: bigint;
}

/** Looks for coins on every address the key controls. */
export async function findSweepable(
  privateKey: Uint8Array,
  fetchUtxos: (address: string) => Promise<Utxo[]>,
): Promise<Found> {
  const sources = sweepSources(privateKey);
  const perSource = await Promise.all(
    SWEEP_SOURCES.map(async (source) => {
      const { address } = sources[source];
      return (await fetchUtxos(address)).map((utxo): SweepInput => ({ ...utxo, source, address }));
    }),
  );

  const all = perSource.flat();
  return {
    inputs: all.filter((utxo) => utxo.confirmed),
    pending: all.filter((utxo) => !utxo.confirmed).reduce((total, utxo) => total + utxo.value, 0n),
  };
}

/**
 * Works out the sweep: every confirmed coin in, one output to `to`.
 *
 * A coin that costs more in fee to spend than it is worth is left behind
 * rather than eaten by the fee. Throws when what is left cannot pay the fee
 * and still leave an output nodes will relay.
 */
export function planSweep(params: {
  inputs: SweepInput[];
  to: string;
  feeRate: number;
}): SweepPlan {
  const { to, feeRate } = params;
  if (!Number.isFinite(feeRate) || feeRate < 1) throw new Error(t('The fee rate is not valid.'));
  if (feeRate > MAX_FEE_RATE) {
    throw new Error(t('A fee rate of {feeRate} sat/vB is far above anything real. Not signing.', { feeRate }));
  }

  const outputScript = outputScriptFor(to);
  const worthSpending = params.inputs.filter(
    (input) => input.value > BigInt(Math.ceil(INPUT_VBYTES[input.source] * feeRate)),
  );
  if (worthSpending.length === 0) {
    throw new Error(
      params.inputs.length === 0
        ? t('There are no confirmed coins on this key.')
        : t('The coins on this key are worth less than the fee to move them.'),
    );
  }

  const vsize = Math.ceil(
    TX_OVERHEAD_VBYTES +
      worthSpending.reduce((total, input) => total + INPUT_VBYTES[input.source], 0) +
      9 +
      outputScript.length,
  );
  const fee = BigInt(Math.ceil(vsize * feeRate));
  const total = worthSpending.reduce((sum, input) => sum + input.value, 0n);
  const amount = total - fee;

  if (amount < DUST_SATS) {
    throw new Error(
      t('After the {fee} satoshi fee, less than {DUST_SATS} satoshis would arrive, which the network does not relay.', { fee, DUST_SATS }),
    );
  }

  const dust = params.inputs.filter((input) => !worthSpending.includes(input));
  const leftBehind = {
    count: dust.length,
    value: dust.reduce((sum, input) => sum + input.value, 0n),
  };
  return { inputs: worthSpending, total, fee, amount, vsize, feeRate, leftBehind };
}

/**
 * Signs the sweep.
 *
 * Legacy (1…) inputs sign over the whole previous transaction, so those are
 * fetched first. The fee the library computes from what it serialised has to
 * be the fee that was reviewed, or nothing is returned. The key is zeroed
 * before this returns, whatever happens.
 */
export async function signSweep(params: {
  privateKey: Uint8Array;
  plan: SweepPlan;
  to: string;
  fetchRawTransaction: (txid: string) => Promise<Uint8Array>;
}): Promise<SignedSpend> {
  const { privateKey, plan, to, fetchRawTransaction } = params;

  try {
    const sources = sweepSources(privateKey);
    const tx = new btc.Transaction();

    for (const input of plan.inputs) {
      const details = sources[input.source];
      if (details.address !== input.address) {
        throw new Error(t('A coin in the plan is not on an address this key controls.'));
      }
      if (input.source === 'p2pkh') {
        tx.addInput({
          txid: input.txid,
          index: input.vout,
          nonWitnessUtxo: await fetchRawTransaction(input.txid),
        });
      } else {
        // Taproot signatures commit to every input's value; segwit v0 ones
        // do not, so those values are checked against their transactions.
        if (input.source !== 'p2tr') {
          await verifyCoins([input], () => details.script, fetchRawTransaction);
        }
        tx.addInput({
          txid: input.txid,
          index: input.vout,
          witnessUtxo: { script: details.script, amount: input.value },
          ...(details.redeemScript !== undefined ? { redeemScript: details.redeemScript } : {}),
          ...(details.tapInternalKey !== undefined
            ? { tapInternalKey: details.tapInternalKey }
            : {}),
        });
      }
    }
    tx.addOutputAddress(to.trim(), plan.amount, btc.NETWORK);

    tx.sign(privateKey);
    tx.finalize();

    if (tx.fee !== plan.fee) {
      throw new Error(t('The signed transaction pays a different fee than the one reviewed.'));
    }
    return { hex: tx.hex, txid: tx.id, vsize: tx.vsize };
  } finally {
    privateKey.fill(0);
  }
}

/** Fetches a transaction's raw bytes, for signing a legacy input. */
export { fetchRawTransaction } from './bitcoinSend';
