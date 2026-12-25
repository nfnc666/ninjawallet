/**
 * The privacy policy, in one place: the in-app screen renders it and
 * docs/privacy-policy.md carries the same text for the App Store listing.
 *
 * It states what the code does. The services listed are every host the app
 * contacts by default; a test checks that each default endpoint in the code
 * is named here, so a new service cannot be added without being disclosed.
 */
export const PRIVACY_UPDATED = '22 December 2026';

export const PRIVACY_SUMMARY =
  'Ninja Wallet has no account, no server and no analytics. The developers do not collect, ' +
  'store or receive any of your data.';

export interface PrivacyService {
  name: string;
  host: string;
  purpose: string;
}

/** Every service the app contacts directly from your device, by default. */
export const PRIVACY_SERVICES: PrivacyService[] = [
  { name: 'PublicNode', host: 'publicnode.com', purpose: 'Balances, fees and sending transactions on Ethereum and the other EVM networks' },
  { name: 'Blockscout', host: 'blockscout.com', purpose: 'Transaction and token history, NFTs' },
  { name: 'mempool.space', host: 'mempool.space', purpose: 'Bitcoin balance, history, fees and sending transactions' },
  { name: 'Blockstream', host: 'blockstream.info', purpose: 'Alternative Bitcoin service, only if you switch to it in Bitcoin settings' },
  { name: 'CoinGecko', host: 'coingecko.com', purpose: 'Prices, charts and markets' },
  { name: 'KyberSwap', host: 'kyberswap.com', purpose: 'Swap quotes, only when you ask for one' },
  { name: 'IPFS gateway', host: 'ipfs.io', purpose: 'NFT images' },
];

/** Services that open in your browser only when you tap through to them. */
export const PRIVACY_LINKS: PrivacyService[] = [
  { name: 'Transak', host: 'transak.com', purpose: 'Buying and selling with money, run by Transak under its own policy' },
  { name: 'Etherscan', host: 'etherscan.io', purpose: 'Viewing a transaction or address' },
  { name: 'Arbiscan', host: 'arbiscan.io', purpose: 'Viewing an Arbitrum transaction or address' },
  { name: 'BaseScan', host: 'basescan.org', purpose: 'Viewing a Base transaction or address' },
  { name: 'PolygonScan', host: 'polygonscan.com', purpose: 'Viewing a Polygon transaction or address' },
  { name: 'Sepolia faucet', host: 'sepoliafaucet.com', purpose: 'Free test coins, on the test network only' },
];

export const PRIVACY_SECTIONS = [
  {
    title: 'What stays on your device',
    body:
      'Your recovery phrase and keys are created on this device and stored only in its secure ' +
      'keychain, encrypted with your passcode. Your network and currency settings are stored ' +
      'there too. None of it is sent anywhere, and there is no backup copy held by us.',
  },
  {
    title: 'What the developers collect',
    body:
      'Nothing. There is no account, no sign-up, no analytics, no advertising identifier and no ' +
      'crash reporting built into the app. We cannot see your balances, addresses or activity.',
  },
  {
    title: 'What third parties see',
    body:
      'To show balances and send transactions, the app asks public blockchain services directly ' +
      'from your device. Those services see your public wallet addresses and your IP address, ' +
      'as any website you visit would. Blockchain transactions themselves are public by design.',
  },
  {
    title: 'Camera and Face ID',
    body:
      'The camera reads payment and Bitcoin import QR codes locally. No image is stored or sent. ' +
      'The operating system checks Face ID or your fingerprint. The app ' +
      'never receives your biometric data.',
  },
  {
    title: 'Deleting your data',
    body:
      'Use Erase wallet in Settings to remove wallet keys from this device. Keep your recovery words safe. ' +
      'On iOS, keychain data may survive uninstalling the app. Public blockchain records remain visible.',
  },
  {
    title: 'Children',
    body: 'Ninja Wallet is not intended for anyone under 18.',
  },
] as const;
