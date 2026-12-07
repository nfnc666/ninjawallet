// The app's real entry point. Order matters and is the whole point of this
// file: the secure-random polyfill has to be installed before any module that
// reads `globalThis.crypto` is evaluated. ethers and @noble/hashes both look
// it up once, when they load, and expo-router loads every screen — and with
// them ethers — before the root layout's own imports run. Installing it from
// the layout was too late on a phone and only looked fine where a browser or
// Node already had `crypto`.
import './src/wallet/polyfills';
import './src/wallet/ethersRandom';
import 'expo-router/entry';
