import { formatUnits, getAddress, isAddress } from 'ethers';

import { isBitcoinAddress } from './bitcoinSend';
import { NETWORKS, type NetworkConfig } from './networks';
import { isNativeToken, tokensForNetwork, type Token } from './tokens';

/**
 * Parsing what a QR code actually contains.
 *
 * A payment QR is rarely a bare address. Wallets encode EIP-681
 * (`ethereum:0x…@1?value=…`) and BIP-21 (`bitcoin:bc1…?amount=…`), often with
 * an amount and a chain id attached. Treating the whole string as an address
 * would fail; worse, taking the first hex-looking run out of it could pick up
 * a *different* address than the one the payload means.
 *
 * So this parses the forms it recognises and refuses everything else. A QR
 * that cannot be understood is rejected, never guessed at.
 */

export type PaymentChain = 'evm' | 'bitcoin';

export interface PaymentRequest {
  chain: PaymentChain;
  /** Checksummed for EVM, left as written for Bitcoin. */
  address: string;
  /** Requested amount as typed in the URI, in whole coins. Null when absent. */
  amount: string | null;
  /** EIP-681 chain id, when the payload pinned one. */
  chainId: number | null;
  /** Absent for a bare address, null for a native payment, otherwise an allowlisted ERC-20. */
  tokenSymbol?: string | null;
}

export class UnreadablePaymentCodeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnreadablePaymentCodeError';
  }
}

/** Copy still provides a plain address. The QR also specifies network and asset. */
export function evmReceiveCode(address: string, network: NetworkConfig, token?: Token): string {
  if (!token || isNativeToken(token)) return `ethereum:${address}@${network.chainId}`;
  return `ethereum:${token.address}@${network.chainId}/transfer?address=${address}`;
}

/**
 * Bech32 is case-insensitive but never mixed-case, and QR codes often carry it
 * in capitals because uppercase packs smaller. An all-caps bech32 address is
 * lowered; a mixed-case one is left as it is, and so stays invalid.
 */
function normalizeBitcoinAddress(address: string): string {
  return /^(BC1|TB1)[0-9A-Z]+$/.test(address) ? address.toLowerCase() : address;
}

function parseQuery(search: string): URLSearchParams {
  const params = new URLSearchParams(search);
  const seen = new Set<string>();
  params.forEach((_, key) => {
    if (seen.has(key) || key.startsWith('req-')) {
      throw new UnreadablePaymentCodeError('This payment code has duplicate or unsupported required fields.');
    }
    seen.add(key);
  });
  return params;
}

/** Amounts must be plain decimals; anything else is not a number we will use. */
function readAmount(raw: string | null): string | null {
  if (raw === null) return null;
  const cleaned = raw.trim();
  return /^\d*\.?\d+$/.test(cleaned) ? cleaned : null;
}

/** Every EVM chain's native coin has eighteen decimals. */
const NATIVE_DECIMALS = 18;

/**
 * Reads an EIP-681 `value` or token `uint256` into whole coins.
 *
 * `value` is denominated in **wei**, not ether, and the spec allows scientific
 * notation (`2.014e18`). Reading it as whole coins is a factor of 10^18 out:
 * a request for 0.001 ETH would land in the amount field as a quadrillion.
 *
 * The conversion is done on integers. A value that is not a whole number of
 * wei — `0.5`, or `1.5e0` — is not an amount that can exist, so it is dropped
 * rather than rounded.
 */
function readAtomicValue(raw: string | null, decimals: number): string | null {
  if (raw === null) return null;

  const match = /^(\d+)(?:\.(\d+))?(?:[eE](\d+))?$/.exec(raw.trim());
  if (match === null) return null;

  const whole = match[1] ?? '';
  const fraction = match[2] ?? '';
  const exponent = Number(match[3] ?? '0');

  // The exponent has to absorb every fraction digit, or the result is not an
  // integer. The cap keeps a hostile exponent from building a giant string.
  if (!Number.isInteger(exponent) || exponent > 80 || exponent < fraction.length) return null;

  const units = BigInt(whole + fraction + '0'.repeat(exponent - fraction.length));
  if (units === 0n || units >= (1n << 256n)) return null;

  return formatUnits(units, decimals).replace(/\.0$/, '');
}

/**
 * Reads a scanned string into a payment request.
 *
 * @throws UnreadablePaymentCodeError when the payload is not a payment code
 * this build understands.
 */
export function parsePaymentCode(input: string): PaymentRequest {
  const raw = input.trim();
  if (raw === '') throw new UnreadablePaymentCodeError('That QR code is empty.');

  const colon = raw.indexOf(':');
  const scheme = colon === -1 ? null : raw.slice(0, colon).toLowerCase();

  if (scheme === 'ethereum') return parseEip681(raw.slice(colon + 1));
  if (scheme === 'bitcoin') return parseBip21(raw.slice(colon + 1));
  if (scheme !== null) {
    throw new UnreadablePaymentCodeError(`“${scheme}:” is not a payment code this wallet reads.`);
  }

  // No scheme: accept a bare address of either kind.
  if (isAddress(raw)) {
    return { chain: 'evm', address: getAddress(raw), amount: null, chainId: null };
  }
  if (isBitcoinAddress(normalizeBitcoinAddress(raw))) {
    return { chain: 'bitcoin', address: normalizeBitcoinAddress(raw), amount: null, chainId: null };
  }

  throw new UnreadablePaymentCodeError('That QR code does not contain an address.');
}

/** `ethereum:0xabc…@1?value=1e18` (value in wei) — also tolerates the `pay-` prefix. */
function parseEip681(body: string): PaymentRequest {
  const withoutPrefix = body.startsWith('pay-') ? body.slice('pay-'.length) : body;

  const queryStart = withoutPrefix.indexOf('?');
  const target = queryStart === -1 ? withoutPrefix : withoutPrefix.slice(0, queryStart);
  const query = parseQuery(queryStart === -1 ? '' : withoutPrefix.slice(queryStart));

  const [addressPart, ...rest] = target.split('/');
  const [address, chainPart, ...extra] = (addressPart ?? '').split('@');
  if (address === undefined || !isAddress(address)) {
    throw new UnreadablePaymentCodeError('That code does not contain a valid Ethereum address.');
  }

  let chainId: number | null = null;
  if (chainPart !== undefined) {
    const parsed = Number(chainPart);
    if (extra.length || !/^\d+$/.test(chainPart) || !Number.isSafeInteger(parsed) || parsed <= 0) {
      throw new UnreadablePaymentCodeError('That code names a chain this wallet cannot read.');
    }
    chainId = parsed;
  }

  // Rebuild only simple transfers for listed deployments. Never pass a QR's
  // arbitrary calldata to the signer or mistake a contract for the payee.
  if (rest.length > 0) {
    const network = Object.values(NETWORKS).find((item) => item.chainId === chainId);
    const token = network && tokensForNetwork(network.id).find(
      (item) => !isNativeToken(item) && item.address === getAddress(address),
    );
    const recipient = query.get('address');
    if (rest.length !== 1 || rest[0] !== 'transfer' || !token || !recipient ||
        !isAddress(recipient) || query.has('value') || query.has('amount')) {
      throw new UnreadablePaymentCodeError('This contract call is not a supported token transfer.');
    }
    const amount = readAtomicValue(query.get('uint256'), token.decimals);
    if (query.has('uint256') && amount === null) {
      throw new UnreadablePaymentCodeError('Invalid token amount in payment code.');
    }
    return { chain: 'evm', address: getAddress(recipient), tokenSymbol: token.symbol, amount, chainId };
  }
  if (query.has('address') || query.has('uint256')) {
    throw new UnreadablePaymentCodeError('This payment code is missing its token transfer instruction.');
  }

  return {
    chain: 'evm',
    tokenSymbol: null,
    address: getAddress(address),
    // `value` is the spec's field and is in wei. `amount`, in whole coins, is
    // not in EIP-681 but some wallets emit it; it is read only as a fallback.
    amount: query.has('value')
      ? readAtomicValue(query.get('value'), NATIVE_DECIMALS)
      : readAmount(query.get('amount')),
    chainId,
  };
}

/** `bitcoin:bc1…?amount=0.5&label=…` */
function parseBip21(body: string): PaymentRequest {
  const queryStart = body.indexOf('?');
  const address = normalizeBitcoinAddress(queryStart === -1 ? body : body.slice(0, queryStart));
  const query = parseQuery(queryStart === -1 ? '' : body.slice(queryStart));

  if (!isBitcoinAddress(address)) {
    throw new UnreadablePaymentCodeError('That code does not contain a valid Bitcoin address for mainnet.');
  }

  const amount = readAmount(query.get('amount'));
  if (query.has('amount') && (amount === null || (amount.split('.')[1]?.length ?? 0) > 8)) {
    throw new UnreadablePaymentCodeError('Invalid Bitcoin amount in payment code.');
  }
  return {
    chain: 'bitcoin',
    address,
    amount,
    chainId: null,
  };
}
