import { isError } from 'ethers';

/**
 * Says in plain words why a transaction was not sent.
 *
 * The library's own messages are long and technical; someone looking at a
 * failed swap needs to know what to do next, not which RPC call failed.
 */
export function explainSendError(error: unknown, feeCoin: string): string {
  if (isError(error, 'INSUFFICIENT_FUNDS')) {
    return `Not enough ${feeCoin} to pay the network fee.`;
  }
  if (isError(error, 'CALL_EXCEPTION')) {
    return 'This would fail right now, so it was not sent. Prices may have moved — get a new quote.';
  }
  if (isError(error, 'NETWORK_ERROR') || isError(error, 'TIMEOUT') || isError(error, 'SERVER_ERROR')) {
    return 'The network could not be reached. Nothing was sent — try again.';
  }
  if (isError(error, 'NONCE_EXPIRED') || isError(error, 'REPLACEMENT_UNDERPRICED')) {
    return 'Another transaction from this wallet is still pending. Wait for it and try again.';
  }
  return error instanceof Error && error.message.length <= 120
    ? error.message
    : 'Something went wrong. Nothing was sent.';
}
