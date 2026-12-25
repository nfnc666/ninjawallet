
import { msg } from '@/i18n';/**
 * The privacy policy, in one place: the in-app screen renders it and
 * docs/privacy-policy.md carries the same text for the App Store listing.
 *
 * It states what the code does. The services listed are every host the app
 * contacts by default; a test checks that each default endpoint in the code
 * is named here, so a new service cannot be added without being disclosed.
 */
export const PRIVACY_UPDATED = msg('25 December 2026');

export const PRIVACY_SUMMARY =
  msg('Ninja Wallet has no account, no server and no analytics. The developers do not collect, store or receive any of your data.');

export interface PrivacyService {
  name: string;
  host: string;
  purpose: string;
}

/** Every service the app contacts directly from your device, by default. */
export const PRIVACY_SERVICES: PrivacyService[] = [
  { name: 'PublicNode', host: 'publicnode.com', purpose: msg('Balances, fees and sending transactions on Ethereum and the other EVM networks') },
  { name: 'Blockscout', host: 'blockscout.com', purpose: msg('Transaction and token history, NFTs') },
  { name: 'mempool.space', host: 'mempool.space', purpose: msg('Bitcoin balance, history, fees and sending transactions') },
  { name: 'CoinGecko', host: 'coingecko.com', purpose: msg('Prices, charts and markets') },
  { name: 'KyberSwap', host: 'kyberswap.com', purpose: msg('Swap quotes, only when you ask for one') },
  { name: msg('IPFS gateway'), host: 'ipfs.io', purpose: msg('NFT images') },
];

/** Services that open in your browser only when you tap through to them. */
export const PRIVACY_LINKS: PrivacyService[] = [
  { name: 'Transak', host: 'transak.com', purpose: msg('Buying and selling with money, run by Transak under its own policy') },
  { name: 'Etherscan', host: 'etherscan.io', purpose: msg('Viewing a transaction or address') },
  { name: 'Arbiscan', host: 'arbiscan.io', purpose: msg('Viewing an Arbitrum transaction or address') },
  { name: 'BaseScan', host: 'basescan.org', purpose: msg('Viewing a Base transaction or address') },
  { name: 'PolygonScan', host: 'polygonscan.com', purpose: msg('Viewing a Polygon transaction or address') },
  { name: msg('Sepolia faucet'), host: 'sepoliafaucet.com', purpose: msg('Free test coins, on the test network only') },
];

export const PRIVACY_SECTIONS = [
  {
    title: msg('What stays on your device'),
    body:
      msg('Your recovery phrase and keys are created on this device and stored only in its secure keychain, encrypted with your passcode. Your network and currency settings are stored there too. None of it is sent anywhere, and there is no backup copy held by us.'),
  },
  {
    title: msg('What the developers collect'),
    body:
      msg('Nothing. There is no account, no sign-up, no analytics, no advertising identifier and no crash reporting built into the app. We cannot see your balances, addresses or activity.'),
  },
  {
    title: msg('What third parties see'),
    body:
      msg('To show balances and send transactions, the app asks public blockchain services directly from your device. Those services see your public wallet addresses and your IP address, as any website you visit would. Blockchain transactions themselves are public by design.'),
  },
  {
    title: msg('Camera and Face ID'),
    body:
      msg('The camera is used only to read a payment QR code while the scanner is open; no image is stored or sent. Face ID or fingerprint is checked by the operating system; the app never receives your biometric data.'),
  },
  {
    title: msg('Deleting your data'),
    body:
      msg('Erase the wallet in Settings, or delete the app, and everything it stored on the device is removed. Since we hold nothing, there is nothing for us to delete.'),
  },
  {
    title: msg('Children'),
    body: msg('Ninja Wallet is not intended for anyone under 18.'),
  },
] as const;
