import * as btc from '@scure/btc-signer';
import { pubECDSA, pubSchnorr } from '@scure/btc-signer/utils.js';

import { BITCOIN_API_URL, BitcoinUnavailableError } from './bitcoin';
import {
  DUST_SATS,
  MAX_FEE_RATE,
  outputScriptFor,
  type SignedSpend,
  type Utxo,
} from './bitcoinSend';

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
  if (wif === '') throw new SweepKeyError('Paste or scan a private key.');
  if (/^5[1-9A-HJ-NP-Za-km-z]{50}$/.test(wif)) {
    throw new SweepKeyError(
      'That is an uncompressed key (it starts with 5). This wallet can only import compressed keys, which start with K or L.',
    );
  }
  if (/^[9c][1-9A-HJ-NP-Za-km-z]{50,51}$/.test(wif)) {
    throw new SweepKeyError('That is a testnet key. Only mainnet keys can be imported.');
  }
  try {
    return btc.WIF(btc.NETWORK).decode(wif);
  } catch {
    // The checksum is what catches a mistyped character.
    throw new SweepKeyError('That is not a valid private key. Check it was copied completely.');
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
  if (!Number.isFinite(feeRate) || feeRate < 1) throw new Error('The fee rate is not valid.');
  if (feeRate > MAX_FEE_RATE) {
    throw new Error(`A fee rate of ${feeRate} sat/vB is far above anything real. Not signing.`);
  }

  const outputScript = outputScriptFor(to);
  const worthSpending = params.inputs.filter(
    (input) => input.value > BigInt(Math.ceil(INPUT_VBYTES[input.source] * feeRate)),
  );
  if (worthSpending.length === 0) {
    throw new Error(
      params.inputs.length === 0
        ? 'There are no confirmed coins on this key.'
        : 'The coins on this key are worth less than the fee to move them.',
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
      `After the ${fee} satoshi fee, less than ${DUST_SATS} satoshis would arrive, which the network does not relay.`,
    );
  }

  return { inputs: worthSpending, total, fee, amount, vsize, feeRate };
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
        throw new Error('A coin in the plan is not on an address this key controls.');
      }
      if (input.source === 'p2pkh') {
        tx.addInput({
          txid: input.txid,
          index: input.vout,
          nonWitnessUtxo: await fetchRawTransaction(input.txid),
        });
      } else {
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
      throw new Error('The signed transaction pays a different fee than the one reviewed.');
    }
    return { hex: tx.hex, txid: tx.id, vsize: tx.vsize };
  } finally {
    privateKey.fill(0);
  }
}

/** Fetches a transaction's raw bytes, for signing a legacy input. */
export async function fetchRawTransaction(txid: string): Promise<Uint8Array> {
  if (!/^[0-9a-f]{64}$/i.test(txid)) throw new Error('Not a transaction id.');

  let response: Response;
  try {
    response = await fetch(`${BITCOIN_API_URL}/tx/${txid}/hex`);
  } catch (caught) {
    throw new BitcoinUnavailableError(
      caught instanceof Error ? caught.message : 'Could not reach the bitcoin explorer.',
    );
  }
  if (!response.ok)
    throw new BitcoinUnavailableError(`Bitcoin explorer returned ${response.status}.`);

  const hex = (await response.text()).trim();
  if (!/^([0-9a-f]{2})+$/i.test(hex)) {
    throw new BitcoinUnavailableError('The explorer returned something that is not a transaction.');
  }
  return Uint8Array.from(hex.match(/../g) as string[], (byte) => parseInt(byte, 16));
}
