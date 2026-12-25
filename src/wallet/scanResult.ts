import type { PaymentRequest } from './paymentUri';

/**
 * Hands a scanned payment request back to the screen that opened the scanner.
 *
 * A module-level slot rather than a router param, for the same reason the
 * recovery phrase is: params end up in deep-link URLs and navigation state. An
 * address there is not a secret, but it is user data, and there is no reason
 * to leave it lying around in a URL.
 *
 * Read once and cleared, so a stale scan can never be applied to a later send.
 */
let pending: PaymentRequest | null = null;
let pendingKey: string | null = null;
let expiry: ReturnType<typeof setTimeout> | null = null;

function beginHandoff(): void {
  clearScannedPayment();
  // Navigation may be interrupted before the originating screen regains focus.
  expiry = setTimeout(clearScannedPayment, 30_000);
}

export function setScannedPayment(request: PaymentRequest): void {
  beginHandoff();
  pending = request;
}

/** Returns the pending scan and clears it. */
export function takeScannedPayment(): PaymentRequest | null {
  const value = pending;
  clearScannedPayment();
  return value;
}

export function clearScannedPayment(): void {
  if (expiry !== null) clearTimeout(expiry);
  expiry = null;
  pending = null;
  pendingKey = null;
}

/**
 * A scanned private key, for the bitcoin import screen. Kept apart from payment
 * requests so a key can never land in a send form's address field, and read
 * once: whoever takes it is the only holder.
 */
export function setScannedKey(key: string): void {
  beginHandoff();
  pendingKey = key;
}

export function takeScannedKey(): string | null {
  const value = pendingKey;
  clearScannedPayment();
  return value;
}
