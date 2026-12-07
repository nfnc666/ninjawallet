/**
 * Chains the wallet can talk to.
 *
 * Sepolia is the default on purpose: this wallet has not been audited, and a
 * bug on a testnet costs nothing. Mainnet is reachable but the UI makes the
 * user turn it on deliberately (Settings → Network) and warns while it is on.
 */
export interface NetworkConfig {
  readonly id: NetworkId;
  readonly chainId: number;
  readonly name: string;
  /** The native coin's name, as its row is titled. */
  readonly currencyName: string;
  readonly currencySymbol: string;
  readonly currencyDecimals: number;
  readonly rpcUrl: string;
  readonly explorerTxUrl: (hash: string) => string;
  readonly explorerAddressUrl: (address: string) => string;
  /**
   * Blockscout API base for transaction history. Blockscout is used rather
   * than Etherscan because its API needs no key, so history works out of the
   * box instead of behind a signup.
   */
  readonly historyApiUrl: string;
  /** False for testnets — drives the "test funds only" messaging. */
  readonly isMainnet: boolean;
  /** Where users can get free test coins, when there is such a place. */
  readonly faucetUrl?: string;
  /** The fiat ramp's name for this chain; absent when it cannot be bought here. */
  readonly rampNetwork?: string;
}

export type NetworkId = 'sepolia' | 'ethereum' | 'arbitrum' | 'base' | 'optimism' | 'polygon';

/**
 * RPC endpoints. Both default to public nodes so the app runs with no setup;
 * point them at your own node with EXPO_PUBLIC_SEPOLIA_RPC_URL /
 * EXPO_PUBLIC_ETHEREUM_RPC_URL, which is what you want for anything real —
 * a public node sees every address you query.
 */
const SEPOLIA_RPC =
  process.env.EXPO_PUBLIC_SEPOLIA_RPC_URL ?? 'https://ethereum-sepolia-rpc.publicnode.com';
const ETHEREUM_RPC =
  process.env.EXPO_PUBLIC_ETHEREUM_RPC_URL ?? 'https://ethereum-rpc.publicnode.com';

export const NETWORKS: Record<NetworkId, NetworkConfig> = {
  sepolia: {
    id: 'sepolia',
    chainId: 11155111,
    name: 'Sepolia Testnet',
    currencyName: 'Sepolia Ether',
    currencySymbol: 'SepoliaETH',
    currencyDecimals: 18,
    rpcUrl: SEPOLIA_RPC,
    explorerTxUrl: (hash) => `https://sepolia.etherscan.io/tx/${hash}`,
    explorerAddressUrl: (address) => `https://sepolia.etherscan.io/address/${address}`,
    historyApiUrl: 'https://eth-sepolia.blockscout.com/api/v2',
    isMainnet: false,
    faucetUrl: 'https://sepoliafaucet.com',
  },
  ethereum: {
    id: 'ethereum',
    chainId: 1,
    name: 'Ethereum',
    currencyName: 'Ethereum',
    currencySymbol: 'ETH',
    currencyDecimals: 18,
    rpcUrl: ETHEREUM_RPC,
    explorerTxUrl: (hash) => `https://etherscan.io/tx/${hash}`,
    explorerAddressUrl: (address) => `https://etherscan.io/address/${address}`,
    historyApiUrl: 'https://eth.blockscout.com/api/v2',
    isMainnet: true,
    rampNetwork: 'ethereum',
  },
  // Layer-2 networks and Polygon. The same address works on all of them, but
  // each is its own ledger: coins sent on one do not appear on another.
  arbitrum: {
    id: 'arbitrum',
    chainId: 42161,
    name: 'Arbitrum One',
    currencyName: 'Ethereum',
    currencySymbol: 'ETH',
    currencyDecimals: 18,
    rpcUrl: process.env.EXPO_PUBLIC_ARBITRUM_RPC_URL ?? 'https://arbitrum-one-rpc.publicnode.com',
    explorerTxUrl: (hash) => `https://arbiscan.io/tx/${hash}`,
    explorerAddressUrl: (address) => `https://arbiscan.io/address/${address}`,
    historyApiUrl: 'https://arbitrum.blockscout.com/api/v2',
    isMainnet: true,
    rampNetwork: 'arbitrum',
  },
  base: {
    id: 'base',
    chainId: 8453,
    name: 'Base',
    currencyName: 'Ethereum',
    currencySymbol: 'ETH',
    currencyDecimals: 18,
    rpcUrl: process.env.EXPO_PUBLIC_BASE_RPC_URL ?? 'https://base-rpc.publicnode.com',
    explorerTxUrl: (hash) => `https://basescan.org/tx/${hash}`,
    explorerAddressUrl: (address) => `https://basescan.org/address/${address}`,
    historyApiUrl: 'https://base.blockscout.com/api/v2',
    isMainnet: true,
    rampNetwork: 'base',
  },
  optimism: {
    id: 'optimism',
    chainId: 10,
    name: 'Optimism',
    currencyName: 'Ethereum',
    currencySymbol: 'ETH',
    currencyDecimals: 18,
    rpcUrl: process.env.EXPO_PUBLIC_OPTIMISM_RPC_URL ?? 'https://optimism-rpc.publicnode.com',
    explorerTxUrl: (hash) => `https://optimistic.etherscan.io/tx/${hash}`,
    explorerAddressUrl: (address) => `https://optimistic.etherscan.io/address/${address}`,
    historyApiUrl: 'https://optimism.blockscout.com/api/v2',
    isMainnet: true,
    rampNetwork: 'optimism',
  },
  polygon: {
    id: 'polygon',
    chainId: 137,
    name: 'Polygon',
    currencyName: 'Polygon',
    currencySymbol: 'POL',
    currencyDecimals: 18,
    rpcUrl: process.env.EXPO_PUBLIC_POLYGON_RPC_URL ?? 'https://polygon-bor-rpc.publicnode.com',
    explorerTxUrl: (hash) => `https://polygonscan.com/tx/${hash}`,
    explorerAddressUrl: (address) => `https://polygonscan.com/address/${address}`,
    historyApiUrl: 'https://polygon.blockscout.com/api/v2',
    isMainnet: true,
    rampNetwork: 'polygon',
  },
};

export const DEFAULT_NETWORK_ID: NetworkId = 'sepolia';
