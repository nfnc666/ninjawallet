import * as btc from '@scure/btc-signer';
import { HDNodeWallet, getBytes } from 'ethers';

import { BITCOIN_API_URL, BitcoinUnavailableError } from './bitcoin';
import { paths } from './derivation';
import { t } from '@/i18n';

/**
 * Spending bitcoin: reading the coins an address holds, choosing which to
 * spend, signing, and broadcasting.
 *
 * Signing is done by @scure/btc-signer, not by code written here. Transaction
 * serialisation and the BIP-143 signature hash are exactly the kind of thing
 * that is easy to get subtly wrong and lose money over, so the only logic this
 * file owns is the arithmetic around it: which coins, how much fee, how much
 * change. The tests check the library's signatures against an independently
 * written BIP-143 hash, so a mismatch between the two would show.
 *
 * Mainnet only, and one address only — the BIP-84 address at index 0, which is
 * also where the change goes. There is no testnet path to rehearse on: the
 * first bitcoin this sends is real.
 */

/** An output below this is uneconomical to spend and nodes will not relay it. */
export const DUST_SATS = 546n;

/**
 * No honest fee market has come near this. A rate above it is a broken
 * estimate or a typo, and signing with it could burn the whole balance.
 */
export const MAX_FEE_RATE = 1000;

/** Virtual sizes, in vbytes, of the parts of a P2WPKH spend. */
const TX_OVERHEAD_VBYTES = 10.5;
const P2WPKH_INPUT_VBYTES = 68;

export interface Utxo {
  txid: string;
  vout: number;
  /** Value in satoshis. */
  value: bigint;
  confirmed: boolean;
}

export interface FeeRates {
  /** sat/vB aimed at the next block. */
  fast: number;
  /** sat/vB aimed at roughly half an hour. */
  normal: number;
  /** sat/vB aimed at roughly an hour or more. */
  slow: number;
}

export interface SpendPlan {
  inputs: Utxo[];
  /** What the recipient receives, in satoshis. */
  amount: bigint;
  /** What the miners receive, in satoshis. */
  fee: bigint;
  /** What comes back to the wallet. Zero when it would have been dust. */
  change: bigint;
  /** Estimated virtual size of the signed transaction. */
  vsize: number;
  feeRate: number;
}

export interface SignedSpend {
  hex: string;
  txid: string;
  /** Virtual size of the transaction as actually signed. */
  vsize: number;
}

function toSats(value: unknown): bigint | null {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return BigInt(value);
  return null;
}

/**
 * The output script for a mainnet address.
 *
 * Decoding against the mainnet parameters is what rejects a testnet address, a
 * mistyped one (the checksum fails) and an address for another coin. Every
 * standard type is accepted: bc1q, bc1p, and the legacy 1… and 3… forms.
 */
export function outputScriptFor(address: string): Uint8Array {
  try {
    return btc.OutScript.encode(btc.Address(btc.NETWORK).decode(address.trim()));
  } catch {
    throw new Error(t('That is not a valid Bitcoin mainnet address.'));
  }
}

/** True when `address` is a mainnet address this wallet can pay. */
export function isBitcoinAddress(address: string): boolean {
  try {
    outputScriptFor(address);
    return true;
  } catch {
    return false;
  }
}

/** Reads the unspent outputs of `address`. */
export async function fetchUtxos(address: string): Promise<Utxo[]> {
  // Any mainnet form, since a swept key can hold coins on 1… and 3… addresses
  // too. Decoding with its checksum is also what keeps the string safe to put
  // in a URL path: only base58 or bech32 characters get through.
  if (!isBitcoinAddress(address)) throw new BitcoinUnavailableError(t('Not a Bitcoin mainnet address.'));
  const body = await request(`/address/${address.trim()}/utxo`);
  const items = Array.isArray(body) ? body : [];

  return items
    .map((item: Record<string, unknown> | null): Utxo | null => {
      const txid = typeof item?.txid === 'string' && /^[0-9a-f]{64}$/i.test(item.txid) ? item.txid : null;
      const vout = typeof item?.vout === 'number' && Number.isInteger(item.vout) ? item.vout : null;
      const value = toSats(item?.value);
      if (txid === null || vout === null || vout < 0 || value === null) return null;

      const status = item?.status as { confirmed?: unknown } | undefined;
      return { txid, vout, value, confirmed: status?.confirmed === true };
    })
    .filter((utxo): utxo is Utxo => utxo !== null);
}

function validRate(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * Current fee rates, in sat/vB.
 *
 * Tries the mempool.space recommendation first and the plain Esplora estimate
 * second, so a self-hosted Esplora without the former still works. A rate is
 * never invented: with neither answer, this throws.
 */
export async function fetchFeeRates(): Promise<FeeRates> {
  try {
    const body = (await request('/v1/fees/recommended')) as Record<string, unknown> | null;
    const fast = validRate(body?.fastestFee);
    const normal = validRate(body?.halfHourFee);
    const slow = validRate(body?.hourFee);
    if (fast !== null && normal !== null && slow !== null) return clampRates({ fast, normal, slow });
  } catch {
    // Fall through to the Esplora endpoint.
  }

  const body = (await request('/fee-estimates')) as Record<string, unknown> | null;
  const fast = validRate(body?.['1']) ?? validRate(body?.['2']);
  const normal = validRate(body?.['3']) ?? validRate(body?.['6']);
  const slow = validRate(body?.['6']) ?? validRate(body?.['12']);
  if (fast === null || normal === null || slow === null) {
    throw new BitcoinUnavailableError(t('The explorer did not return fee rates. Try again shortly.'));
  }
  return clampRates({ fast, normal, slow });
}

function clampRates(rates: FeeRates): FeeRates {
  // Rounded up: paying a hair over the estimate confirms, a hair under may not.
  const fix = (rate: number) => Math.max(1, Math.ceil(rate));
  const fast = fix(rates.fast);
  const normal = Math.min(fix(rates.normal), fast);
  const slow = Math.min(fix(rates.slow), normal);
  return { fast, normal, slow };
}

function estimateVsize(inputCount: number, outputScripts: Uint8Array[]): number {
  // An output is its 8-byte value, a 1-byte script length, and the script.
  const outputs = outputScripts.reduce((total, script) => total + 9 + script.length, 0);
  return Math.ceil(TX_OVERHEAD_VBYTES + inputCount * P2WPKH_INPUT_VBYTES + outputs);
}

/**
 * Chooses which coins to spend and works out the fee and the change.
 *
 * - Only confirmed coins are spent. An unconfirmed one can still vanish, and a
 *   payment built on it would vanish with it.
 * - Largest first, which keeps the input count — and so the fee — low.
 * - Change smaller than dust is not sent back: an output nodes refuse to relay
 *   would sink the whole transaction, so it is left to the fee and reported.
 *
 * Throws, naming the shortfall, when the coins cannot cover amount plus fee.
 */
export function planSpend(params: {
  utxos: Utxo[];
  to: string;
  changeAddress: string;
  amount: bigint;
  feeRate: number;
}): SpendPlan {
  const { utxos, to, changeAddress, amount, feeRate } = params;

  if (!Number.isFinite(feeRate) || feeRate < 1) throw new Error(t('The fee rate is not valid.'));
  if (feeRate > MAX_FEE_RATE) {
    throw new Error(t('A fee rate of {feeRate} sat/vB is far above anything real. Not signing.', { feeRate }));
  }
  if (amount < DUST_SATS) {
    throw new Error(t('The smallest amount the network relays is {DUST_SATS} satoshis.', { DUST_SATS }));
  }

  const toScript = outputScriptFor(to);
  const changeScript = outputScriptFor(changeAddress);

  const spendable = utxos
    .filter((utxo) => utxo.confirmed)
    .sort((a, b) => (a.value === b.value ? 0 : a.value > b.value ? -1 : 1));

  const feeFor = (inputCount: number, withChange: boolean) => {
    const vsize = estimateVsize(inputCount, withChange ? [toScript, changeScript] : [toScript]);
    return { vsize, fee: BigInt(Math.ceil(vsize * feeRate)) };
  };

  const inputs: Utxo[] = [];
  let total = 0n;

  for (const utxo of spendable) {
    inputs.push(utxo);
    total += utxo.value;

    const withChange = feeFor(inputs.length, true);
    const change = total - amount - withChange.fee;
    if (change >= DUST_SATS) {
      return { inputs: [...inputs], amount, fee: withChange.fee, change, vsize: withChange.vsize, feeRate };
    }

    // Not enough for a change output worth having: see whether the coins
    // cover the payment without one, with the remainder going to the fee.
    const withoutChange = feeFor(inputs.length, false);
    if (total >= amount + withoutChange.fee) {
      return {
        inputs: [...inputs],
        amount,
        fee: total - amount,
        change: 0n,
        vsize: withoutChange.vsize,
        feeRate,
      };
    }
  }

  const needed = amount + feeFor(Math.max(spendable.length, 1), false).fee;
  const pending = utxos.some((utxo) => !utxo.confirmed);
  throw new Error(
    t('Not enough confirmed bitcoin: this needs {needed} satoshis including the fee, and {total} are spendable.', { needed, total }) +
      (pending ? ` ${t('Some of your coins are still unconfirmed and cannot be spent yet.')}` : ''),
  );
}

/**
 * Signs a planned spend with the key at the wallet's bitcoin path.
 *
 * Before signing, the address the key controls is re-derived and compared with
 * the address the coins were read from. If they differ, the plan is for
 * somebody else's coins or the derivation has drifted; either way signing
 * would be wrong, so it stops.
 */
export function signSpend(params: {
  phrase: string;
  plan: SpendPlan;
  to: string;
  fromAddress: string;
}): SignedSpend {
  const { phrase, plan, to, fromAddress } = params;

  const node = HDNodeWallet.fromPhrase(phrase, undefined, paths.bitcoin(0));
  const privateKey = getBytes(node.privateKey);
  const publicKey = getBytes(node.publicKey);

  try {
    const payment = btc.p2wpkh(publicKey, btc.NETWORK);
    if (payment.address !== fromAddress) {
      throw new Error(t('The signing key does not match the address being spent from.'));
    }

    const spent = plan.inputs.reduce((total, utxo) => total + utxo.value, 0n);
    if (spent !== plan.amount + plan.fee + plan.change) {
      throw new Error(t('The spend plan does not add up. Not signing.'));
    }

    const tx = new btc.Transaction();
    for (const utxo of plan.inputs) {
      tx.addInput({
        txid: utxo.txid,
        index: utxo.vout,
        witnessUtxo: { script: payment.script, amount: utxo.value },
      });
    }
    tx.addOutputAddress(to.trim(), plan.amount, btc.NETWORK);
    if (plan.change > 0n) tx.addOutputAddress(fromAddress, plan.change, btc.NETWORK);

    tx.sign(privateKey);
    tx.finalize();

    // The library computes the fee from the inputs and outputs it actually
    // serialised. It has to be the fee that was shown on the review screen.
    if (tx.fee !== plan.fee) {
      throw new Error(t('The signed transaction pays a different fee than the one reviewed.'));
    }

    return { hex: tx.hex, txid: tx.id, vsize: tx.vsize };
  } finally {
    privateKey.fill(0);
  }
}

/** Fetches a transaction's raw bytes from the explorer. */
export async function fetchRawTransaction(txid: string): Promise<Uint8Array> {
  if (!/^[0-9a-f]{64}$/i.test(txid)) throw new Error(t('Not a transaction id.'));

  let response: Response;
  try {
    response = await fetch(`${BITCOIN_API_URL}/tx/${txid}/hex`);
  } catch (caught) {
    throw new BitcoinUnavailableError(
      caught instanceof Error ? caught.message : t('Could not reach the bitcoin explorer.'),
    );
  }
  if (!response.ok)
    throw new BitcoinUnavailableError(t('Bitcoin explorer returned {status}.', { status: response.status }));

  const hex = (await response.text()).trim();
  if (!/^([0-9a-f]{2})+$/i.test(hex)) {
    throw new BitcoinUnavailableError(t('The explorer returned something that is not a transaction.'));
  }
  return Uint8Array.from(hex.match(/../g) as string[], (byte) => parseInt(byte, 16));
}

/**
 * Checks each coin's value and script against the transaction that created
 * it, rather than taking the explorer's word.
 *
 * A segwit v0 signature commits to the value of its own input only. An
 * explorer that lies about values can collect two signatures over the same
 * spend, each believing a different coin is smaller, and combine them into a
 * transaction that pays far more fee than was reviewed. The previous
 * transaction is hashed here and must match the txid, so its outputs cannot
 * be invented.
 */
export async function verifyCoins(
  coins: readonly Pick<Utxo, 'txid' | 'vout' | 'value'>[],
  scriptFor: (coin: Pick<Utxo, 'txid' | 'vout' | 'value'>) => Uint8Array,
  fetchRaw: (txid: string) => Promise<Uint8Array> = fetchRawTransaction,
): Promise<void> {
  for (const coin of coins) {
    // A failed fetch keeps its own message; only bytes that will not parse
    // are reported as a failed check.
    const raw = await fetchRaw(coin.txid);
    let previous: btc.Transaction;
    try {
      previous = btc.Transaction.fromRaw(raw, {
        allowUnknownOutputs: true,
        allowUnknownInputs: true,
        disableScriptCheck: true,
      });
    } catch {
      throw new Error(t('A coin could not be checked against its transaction. Not signing.'));
    }
    if (previous.id !== coin.txid.toLowerCase()) {
      throw new Error(t('The explorer sent a different transaction than the coin names. Not signing.'));
    }
    const output = coin.vout < previous.outputsLength ? previous.getOutput(coin.vout) : null;
    const expected = scriptFor(coin);
    if (
      output === null ||
      output.amount !== coin.value ||
      output.script === undefined ||
      output.script.length !== expected.length ||
      output.script.some((byte, i) => byte !== expected[i])
    ) {
      throw new Error(t('A coin is not what the explorer reported. Not signing.'));
    }
  }
}

/** Broadcasts a signed transaction and returns its id. */
export async function broadcast(hex: string): Promise<string> {
  if (!/^[0-9a-f]+$/i.test(hex)) throw new Error(t('Not a serialised transaction.'));

  let response: Response;
  try {
    response = await fetch(`${BITCOIN_API_URL}/tx`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: hex,
    });
  } catch (caught) {
    throw new BitcoinUnavailableError(
      caught instanceof Error ? caught.message : t('Could not reach the bitcoin explorer.'),
    );
  }

  const text = (await response.text()).trim();
  if (!response.ok) {
    // The node's own reason — "min relay fee not met", "bad-txns-inputs-
    // missingorspent" — is the useful part, so it is passed on.
    throw new BitcoinUnavailableError(t('The network rejected the transaction: {value}', { value: text || response.status }));
  }
  if (!/^[0-9a-f]{64}$/i.test(text)) {
    throw new BitcoinUnavailableError(t('The explorer accepted the transaction but returned no id.'));
  }
  return text;
}

async function request(path: string): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`${BITCOIN_API_URL}${path}`, { headers: { accept: 'application/json' } });
  } catch (caught) {
    throw new BitcoinUnavailableError(
      caught instanceof Error ? caught.message : t('Could not reach the bitcoin explorer.'),
    );
  }
  if (response.status === 429) {
    throw new BitcoinUnavailableError(t('Bitcoin explorer is rate limiting. Try again shortly.'));
  }
  if (!response.ok) {
    throw new BitcoinUnavailableError(t('Bitcoin explorer returned {status}.', { status: response.status }));
  }
  return response.json();
}
