import { getRandomValues } from 'expo-crypto';
import { randomBytes } from 'ethers';

/**
 * Hands ethers the platform CSPRNG directly.
 *
 * ethers' browser build reads `globalThis.crypto` once, when it is first
 * loaded, and refuses every random request afterwards if it was missing then
 * ("platform does not support secure random numbers"). The entry file loads
 * the polyfill first, but this does not depend on that order: wallet
 * creation and keystore encryption draw from this function either way.
 */
randomBytes.register((length: number) => {
  const bytes = new Uint8Array(length);
  getRandomValues(bytes);
  return bytes;
});
