import React, { useEffect } from 'react';
import TestRenderer, { act, type ReactTestInstance } from 'react-test-renderer';
import { parseEther, parseUnits } from 'ethers';

import { NETWORKS } from '@/wallet/networks';

/**
 * Smoke tests for the screens behind the lock. They cannot be reached in a
 * browser — the wallet refuses to run without a device keychain — so without
 * these they would ship having never been rendered once.
 *
 * Each test asserts on visible text, so a screen that renders but shows the
 * wrong figure still fails.
 */

// Babel checks mock factories statically and only allows `mock`-prefixed
// names from module scope, hence the alias.
const mockUseEffect = useEffect;

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn() };
const mockParams = { symbol: 'SepoliaETH' };
const mockWallet = {
  languageChoice: 'system' as 'system' | 'en' | 'de',
  language: 'en' as 'en' | 'de',
  setLanguageChoice: jest.fn(),
  status: 'unlocked' as const,
  addresses: {
    evm: '0x9858EfFD232B4033E47d90003D41EC34EcaEda94',
    bitcoin: 'bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu',
  },
  storageError: null,
  withPhrase: jest.fn(),
  lock: jest.fn(),
  forgetWallet: jest.fn(),
  setNetwork: jest.fn(),
  unlock: jest.fn(),
  unlockWithFace: jest.fn(),
  setFaceUnlock: jest.fn(),
  faceUnlock: false,
  biometricGate: false as boolean | null,
  hideBalances: false,
  setHideBalances: jest.fn(),
  autoWipe: false,
  setAutoWipe: jest.fn(async () => undefined),
  walletWiped: jest.fn(),
  createWallet: jest.fn(),
  retryLoad: jest.fn(),
  network: NETWORKS.sepolia,
  currency: 'usd' as const,
};
const mockBalance = { value: parseEther('1.5'), loading: false, error: null, refresh: jest.fn() };
const mockChart = {
  series: null as unknown,
  loading: false,
  error: null as string | null,
  refresh: jest.fn(),
};
const mockHistory = {
  entries: [] as unknown[],
  loading: false,
  error: null as string | null,
  refresh: jest.fn(),
};
const mockBitcoin = {
  balance: { confirmed: 25_000_000n, pending: 0n, txCount: 2 } as unknown,
  entries: [] as unknown[],
  loading: false,
  error: null as string | null,
  refresh: jest.fn(),
};
const mockTokens = {
  balances: {} as Record<string, bigint>,
  loading: false,
  error: null as string | null,
  refresh: jest.fn(),
};
const mockActivity = {
  items: [] as unknown[],
  failed: [] as string[],
  loading: false,
  refresh: jest.fn(),
};
const mockPrices = {
  prices: { BTC: 40_000 } as Record<string, number>,
  loading: false,
  error: null as string | null,
  refresh: jest.fn(),
};

jest.mock('expo-router', () => ({
  router: mockRouter,
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (effect: () => void) => mockUseEffect(effect, [effect]),
  Redirect: () => null,
  Stack: { Screen: () => null },
  Tabs: Object.assign(() => null, { Screen: () => null }),
}));

jest.mock('@/wallet/WalletContext', () => ({
  useWallet: () => mockWallet,
  WalletProvider: ({ children }: { children: React.ReactNode }) => children,
}));

jest.mock('@/wallet/useBalance', () => ({ useBalance: () => mockBalance }));

jest.mock('@/wallet/useHistory', () => ({ useHistory: () => mockHistory }));

jest.mock('@/wallet/useBitcoin', () => ({ useBitcoin: () => mockBitcoin }));

jest.mock('@/wallet/useActivity', () => ({ useActivity: () => mockActivity }));

// The send form asks the explorer for fee rates on mount; keep it off the network.
jest.mock('@/wallet/bitcoinSend', () => ({
  ...jest.requireActual('@/wallet/bitcoinSend'),
  fetchFeeRates: jest.fn(() => new Promise(() => {})),
}));

jest.mock('@/wallet/usePrices', () => ({ usePrices: () => mockPrices }));

jest.mock('@/wallet/useTokenBalances', () => ({
  ...jest.requireActual('@/wallet/useTokenBalances'),
  useTokenBalances: () => mockTokens,
}));

jest.mock('@/wallet/usePriceSeries', () => ({ usePriceSeries: () => mockChart }));

const mockLockout = { until: null as number | null };
jest.mock('@/wallet/keystore', () => ({
  ...jest.requireActual('@/wallet/keystore'),
  readLockout: jest.fn(async () => mockLockout.until),
}));

const mockMarkets = { coins: [] as { id: string; changePercent24h: number | null }[] };
jest.mock('@/wallet/markets', () => ({
  ...jest.requireActual('@/wallet/markets'),
  // With no market data set up the request simply never answers, so a screen
  // that asks for it is not updated after its test has finished.
  fetchMarkets: jest.fn(() =>
    mockMarkets.coins.length > 0 ? Promise.resolve(mockMarkets.coins) : new Promise(() => {}),
  ),
}));

jest.mock('expo-local-authentication', () => ({
  hasHardwareAsync: jest.fn(async () => true),
  isEnrolledAsync: jest.fn(async () => true),
}));

jest.mock('react-native-qrcode-svg', () => 'QRCode');

const mockClipboard = { value: '', setStringAsync: jest.fn(), getStringAsync: jest.fn() };
jest.mock('expo-clipboard', () => ({
  setStringAsync: (text: string) => {
    mockClipboard.value = text;
    return mockClipboard.setStringAsync(text);
  },
  getStringAsync: () => Promise.resolve(mockClipboard.value),
}));

// The real icon set loads its font asynchronously, which fires a setState
// outside act() and buries the output in warnings. The glyphs are not what
// these tests are checking.
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));

/**
 * Every string rendered anywhere in the tree.
 *
 * Fragments inside one <Text> are joined without a separator — interpolation
 * splits `{amount} {symbol} available` into separate children, and a test
 * looking for that whole phrase should still find it. Separate elements are
 * joined with a delimiter so unrelated labels cannot run together.
 */
function textOf(root: ReactTestInstance): string {
  return root
    .findAllByType('Text' as never, { deep: true })
    .map((node) =>
      node.children.filter((child): child is string => typeof child === 'string').join(''),
    )
    .filter((line) => line.trim() !== '')
    .join(' | ');
}

const mounted: TestRenderer.ReactTestRenderer[] = [];

function render(Screen: React.ComponentType) {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(<Screen />);
  });
  mounted.push(tree);
  return tree;
}

// Entrance animations and loading pulses keep timers alive. Unmounting stops
// them, so nothing fires into an environment Jest has already torn down.
jest.useFakeTimers();
afterEach(async () => {
  // Let fetches a screen started settle inside act before it is torn down.
  await act(async () => {});
  act(() => {
    mounted.splice(0).forEach((tree) => tree.unmount());
    jest.clearAllTimers();
  });
});

beforeEach(() => {
  jest.clearAllMocks();
  mockParams.symbol = 'SepoliaETH';
  mockBalance.value = parseEther('1.5');
  mockBalance.error = null;
  mockHistory.entries = [];
  mockHistory.error = null;
  mockHistory.loading = false;
  mockBitcoin.balance = { confirmed: 25_000_000n, pending: 0n, txCount: 2 };
  mockBitcoin.entries = [];
  mockBitcoin.error = null;
  mockBitcoin.loading = false;
  mockPrices.prices = { BTC: 40_000 };
  mockActivity.items = [];
  mockActivity.failed = [];
  mockTokens.balances = {};
  mockTokens.error = null;
  mockTokens.loading = false;
  mockWallet.network = NETWORKS.sepolia;
});

describe('portfolio', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Portfolio = () => require('../(wallet)/index').default();

  it('shows the live balance and the network it belongs to', () => {
    const tree = render(Portfolio as React.ComponentType);
    const text = textOf(tree.root);
    expect(text).toContain('1.5 SepoliaETH');
    expect(text).toContain('Sepolia Testnet');
  });

  it('shows no amount anywhere while balances are hidden', () => {
    mockWallet.hideBalances = true;
    const text = textOf(render(Portfolio as React.ComponentType).root);
    mockWallet.hideBalances = false;
    expect(text).toContain('••••••');
    expect(text).not.toContain('1.5');
    expect(text).not.toMatch(/0\.25|\$\d/);
  });

  it('flips the hide-balances setting from the eye on the card', () => {
    const tree = render(Portfolio as React.ComponentType);
    act(() => tree.root.findByProps({ accessibilityLabel: 'Hide balances' }).props.onPress());
    expect(mockWallet.setHideBalances).toHaveBeenCalledWith(true);
  });

  it('labels a testnet balance as not real money', () => {
    const text = textOf(render(Portfolio as React.ComponentType).root);
    expect(text).toMatch(/not real money/i);
  });

  it('shows the real Bitcoin balance', () => {
    const text = textOf(render(Portfolio as React.ComponentType).root);
    expect(text).toContain('0.25 BTC');
  });

  it('shows a placeholder, not a number, while the balance is loading', () => {
    mockBalance.value = null as never;
    const tree = render(Portfolio as React.ComponentType);
    const text = textOf(tree.root);
    // A loading balance must not read as zero, or as anything else.
    expect(text).not.toContain('0 SepoliaETH');
    expect(tree.root.findAllByProps({ accessibilityLabel: 'Loading' }).length).toBeGreaterThan(0);
  });

  it('shows no Bitcoin balance when the explorer could not be reached', () => {
    mockBitcoin.balance = null;
    mockBitcoin.error = 'Bitcoin explorer returned 503.';
    const text = textOf(render(Portfolio as React.ComponentType).root);
    expect(text).not.toContain('0 BTC');
  });

  it('values Bitcoin even on a testnet, because that address is on mainnet', () => {
    // The BIP-84 address is derived on mainnet whatever the EVM side is set
    // to, so the coins behind it are real and so is their value.
    const text = textOf(render(Portfolio as React.ComponentType).root);
    expect(text).toContain('$10,000');
  });

  it('never puts a fiat figure on the testnet coin', () => {
    // Sepolia ether does not trade. Any fiat number for it would be invented.
    mockBitcoin.balance = null;
    mockPrices.prices = {};
    const text = textOf(render(Portfolio as React.ComponentType).root);
    expect(text).not.toContain('$');
  });

  it('shows a dash, not a zero, when the node could not be reached', () => {
    mockBalance.value = null as never;
    mockBalance.error = 'Network request failed' as never;
    const text = textOf(render(Portfolio as React.ComponentType).root);
    expect(text).toContain('Network request failed');
    // A failed read must never read as an empty wallet.
    expect(text).not.toContain('0 SepoliaETH');
  });
});

describe('receive', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Receive = () => require('../receive/[symbol]').default();

  it('shows the EVM address for the native coin', () => {
    const text = textOf(render(Receive as React.ComponentType).root);
    expect(text).toContain(mockWallet.addresses.evm);
  });

  it('shows the Bitcoin address — not the EVM one — for BTC', () => {
    mockParams.symbol = 'BTC';
    const text = textOf(render(Receive as React.ComponentType).root);
    expect(text).toContain(mockWallet.addresses.bitcoin);
    expect(text).not.toContain(mockWallet.addresses.evm);
  });

  it('warns that a testnet address is not the mainnet one', () => {
    const text = textOf(render(Receive as React.ComponentType).root);
    expect(text).toMatch(/only send test coins/i);
  });
});

describe('receive picker', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Receive = () => require('../receive/[symbol]').default();

  it('switches to the bitcoin address when bitcoin is picked', () => {
    const tree = render(Receive as React.ComponentType);
    expect(textOf(tree.root)).toContain(mockWallet.addresses.evm);

    act(() => {
      tree.root.findByProps({ accessibilityLabel: 'Asset: SepoliaETH. Tap to change.' }).props.onPress();
    });
    act(() => {
      tree.root
        .findAll((node) => node.props.accessibilityRole === 'radio' && node.props.onPress)
        .find((node) => textOf(node).includes('Bitcoin'))
        ?.props.onPress();
    });

    const text = textOf(tree.root);
    expect(text).toContain(mockWallet.addresses.bitcoin);
    expect(text).not.toContain(mockWallet.addresses.evm);
  });
});

describe('send', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Send = () => require('../send/[symbol]').default();

  it('offers a scan button, so an address never has to be typed', () => {
    const tree = render(Send as React.ComponentType);
    expect(
      tree.root.findAllByProps({ accessibilityLabel: 'Scan a QR code' }).length,
    ).toBeGreaterThan(0);
  });

  it('offers the transfer form for the native coin', () => {
    const text = textOf(render(Send as React.ComponentType).root);
    expect(text).toContain('Recipient address');
    expect(text).toContain('1.5 SepoliaETH available');
  });

  it('offers a Bitcoin form that says it is real money', () => {
    mockParams.symbol = 'BTC';
    const text = textOf(render(Send as React.ComponentType).root);
    expect(text).toContain('Recipient address');
    expect(text).toContain('0.25 BTC confirmed');
    // The Ethereum side is on a testnet here; bitcoin is still mainnet.
    expect(text).toMatch(/mainnet — real money/i);
  });

  it('lets the sender choose the bitcoin fee rate', () => {
    mockParams.symbol = 'BTC';
    const text = textOf(render(Send as React.ComponentType).root);
    expect(text).toContain('Slow');
    expect(text).toContain('Normal');
    expect(text).toContain('Fast');
  });

  it('refuses an asset the wallet does not hold rather than showing a form', () => {
    mockParams.symbol = 'DOGE';
    const text = textOf(render(Send as React.ComponentType).root);
    expect(text).toMatch(/not an asset this wallet holds/i);
    expect(text).not.toContain('Recipient address');
  });
});

/**
 * The holding under the coin card is two separate lines — the amount, then
 * the ticker — so it is read through the label that speaks it as one.
 */
function holdingOf(root: ReactTestInstance): string | null {
  const [node] = root.findAll(
    (candidate) =>
      candidate.props.accessible === true &&
      typeof candidate.props.accessibilityLabel === 'string' &&
      candidate.props.accessibilityRole === undefined,
  );
  return (node?.props.accessibilityLabel as string | undefined) ?? null;
}

describe('coin detail', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Coin = () => require('../coin/[symbol]').default();

  it('shows the balance for the native coin', () => {
    expect(holdingOf(render(Coin as React.ComponentType).root)).toBe('1.5 SepoliaETH');
  });

  it('says the list is empty rather than showing nothing at all', () => {
    const text = textOf(render(Coin as React.ComponentType).root);
    expect(text).toMatch(/don.t have any SepoliaETH activity yet/i);
  });

  it('says a testnet coin has no price rather than charting one', () => {
    const text = textOf(render(Coin as React.ComponentType).root);
    expect(text).toContain('No market price');
    expect(text).not.toContain('$');
  });

  it('offers activity and facts about the asset', () => {
    const text = textOf(render(Coin as React.ComponentType).root);
    expect(text).toContain('ACTIVITY');
    expect(text).toContain('ABOUT');
  });

  it('surfaces a history failure instead of showing it as an empty history', () => {
    mockHistory.error = 'Explorer returned 500.';
    const text = textOf(render(Coin as React.ComponentType).root);
    expect(text).toContain('Explorer returned 500.');
    expect(text).not.toMatch(/activity yet/i);
  });

  it('lists transactions when there are some', () => {
    mockHistory.entries = [
      {
        hash: '0xabc',
        direction: 'out',
        value: parseEther('0.25'),
        counterparty: '0x6Fac4D18c912343BF86fa7049364Dd4E424Ab9C0',
        timestamp: new Date(Date.now() - 120_000),
        succeeded: true,
        fee: 1n,
      },
    ];
    const text = textOf(render(Coin as React.ComponentType).root);
    expect(text).toContain('Sent');
    expect(text).toContain('0.25 SepoliaETH');
  });

  it('shows the real Bitcoin balance, read from the bitcoin chain', () => {
    mockParams.symbol = 'BTC';
    const tree = render(Coin as React.ComponentType);
    expect(holdingOf(tree.root)).toBe('0.25 BTC');
    // Mainnet bitcoin keeps a real value even while Ethereum is on a testnet.
    expect(textOf(tree.root)).toContain('$10,000');
  });

  it('says the Bitcoin balance is mainnet money even on a testnet', () => {
    mockParams.symbol = 'BTC';
    const text = textOf(render(Coin as React.ComponentType).root);
    expect(text).toMatch(/real money/i);
  });

  it('keeps unconfirmed bitcoin out of the balance and says so', () => {
    mockParams.symbol = 'BTC';
    mockBitcoin.balance = { confirmed: 25_000_000n, pending: 5_000_000n, txCount: 3 };
    const tree = render(Coin as React.ComponentType);
    expect(holdingOf(tree.root)).toBe('0.25 BTC');
    expect(textOf(tree.root)).toMatch(/\+0\.05 BTC unconfirmed/);
  });

  it('lists bitcoin transactions in BTC, not in ether', () => {
    mockParams.symbol = 'BTC';
    mockBitcoin.entries = [
      {
        hash: 'ff',
        direction: 'in',
        value: 12_000_000n,
        counterparty: 'bc1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3qccfmv3',
        timestamp: new Date(Date.now() - 120_000),
        succeeded: true,
        fee: null,
      },
    ];
    const text = textOf(render(Coin as React.ComponentType).root);
    expect(text).toContain('0.12 BTC');
    expect(text).toContain('Received');
  });

  it('surfaces a bitcoin explorer failure instead of an empty history', () => {
    mockParams.symbol = 'BTC';
    mockBitcoin.balance = null;
    mockBitcoin.error = 'Bitcoin explorer is rate limiting. Try again shortly.';
    const text = textOf(render(Coin as React.ComponentType).root);
    expect(text).toMatch(/rate limiting/i);
    expect(text).not.toMatch(/no transactions yet/i);
  });
});

describe('tokens on mainnet', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const Portfolio = () => require('../(wallet)/index').default();
  const Coin = () => require('../coin/[symbol]').default();
  const Send = () => require('../send/[symbol]').default();
  /* eslint-enable @typescript-eslint/no-require-imports */

  beforeEach(() => {
    mockWallet.network = NETWORKS.ethereum;
    mockTokens.balances = { USDC: parseUnits('250', 6) };
    mockPrices.prices = { ETH: 2_000, USDC: 1, BTC: 40_000 };
  });

  it('shows what the portfolio moved today when every holding has a known move', async () => {
    mockBitcoin.balance = { confirmed: 0n, pending: 0n, txCount: 0 };
    mockMarkets.coins = [
      { id: 'ethereum', changePercent24h: 10 },
      { id: 'usd-coin', changePercent24h: 0 },
    ];
    const tree = render(Portfolio as React.ComponentType);
    await act(async () => {});
    mockMarkets.coins = [];
    // 1.5 ETH at 2,000 after +10%: worth 3,000 now, 2,727.27 a day ago.
    expect(textOf(tree.root)).toMatch(/\$272\.73 \(\s*9\.16%\) today/);
  });

  it('shows each coin’s market price and daily move under its name', async () => {
    mockMarkets.coins = [{ id: 'ethereum', changePercent24h: 4.4 }];
    const tree = render(Portfolio as React.ComponentType);
    await act(async () => {});
    mockMarkets.coins = [];
    const text = textOf(tree.root);
    expect(text).toContain('$2,000.00');
    expect(text).toMatch(/\+\s*4\.40%/);
  });

  it('greets a wallet that holds nothing with ways to add coins', () => {
    mockBalance.value = 0n;
    mockTokens.balances = { USDC: 0n, USDT: 0n, DAI: 0n, WETH: 0n };
    mockBitcoin.balance = { confirmed: 0n, pending: 0n, txCount: 0 };
    const tree = render(Portfolio as React.ComponentType);
    expect(textOf(tree.root)).toContain('Your wallet is ready');
    act(() => tree.root.findByProps({ accessibilityLabel: 'Buy crypto' }).props.onPress());
    expect(mockRouter.push).toHaveBeenCalledWith('/buy');
  });

  it('does not call a wallet empty while a balance is still unread, or when it holds coins', () => {
    // Holding coins: the default fixtures.
    expect(textOf(render(Portfolio as React.ComponentType).root)).not.toContain(
      'Your wallet is ready',
    );
    // Everything read is zero, but the token balances have not arrived.
    mockBalance.value = 0n;
    mockTokens.balances = {};
    mockBitcoin.balance = { confirmed: 0n, pending: 0n, txCount: 0 };
    expect(textOf(render(Portfolio as React.ComponentType).root)).not.toContain(
      'Your wallet is ready',
    );
  });

  it('shows no daily move when one holding has none, rather than a partial figure', async () => {
    mockMarkets.coins = [{ id: 'ethereum', changePercent24h: 10 }];
    const tree = render(Portfolio as React.ComponentType);
    await act(async () => {});
    mockMarkets.coins = [];
    expect(textOf(tree.root)).not.toMatch(/today/);
  });

  it('lists an ERC-20 with its own decimals, not ether\'s', () => {
    const text = textOf(render(Portfolio as React.ComponentType).root);
    expect(text).toContain('250 USDC');
  });

  it('totals ether, tokens and bitcoin together', () => {
    // 1.5 ETH at 2000 + 250 USDC + 0.25 BTC at 40000 = 13,250.
    const text = textOf(render(Portfolio as React.ComponentType).root);
    expect(text).toContain('$13,250');
  });

  it('names an asset it could not price rather than counting it as zero', () => {
    mockPrices.prices = { ETH: 2_000 };
    const text = textOf(render(Portfolio as React.ComponentType).root);
    expect(text).toMatch(/not counted:.*USDC/i);
    expect(text).toMatch(/not counted:.*BTC/i);
  });

  it('shows the token balance on its own screen', () => {
    mockParams.symbol = 'USDC';
    const tree = render(Coin as React.ComponentType);
    expect(holdingOf(tree.root)).toBe('250 USDC');
    expect(textOf(tree.root)).toContain('$250');
  });

  it('says gas is paid in ether, not in the token being sent', () => {
    mockParams.symbol = 'USDC';
    const text = textOf(render(Coin as React.ComponentType).root);
    expect(text).toMatch(/still costs gas in/i);
  });

  it('offers a real transfer form for a token', () => {
    mockParams.symbol = 'USDC';
    const text = textOf(render(Send as React.ComponentType).root);
    expect(text).toContain('Recipient address');
    expect(text).toContain('250 USDC available');
  });

  it('shows no token balance when the read failed, rather than zero', () => {
    mockTokens.balances = {};
    mockTokens.error = 'Could not read token balances.';
    const text = textOf(render(Portfolio as React.ComponentType).root);
    expect(text).not.toContain('0 USDC');
  });
});

describe('history', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const History = () => require('../history').default();

  it('says there is nothing yet rather than showing an empty page', () => {
    mockActivity.items = [];
    const text = textOf(render(History as React.ComponentType).root);
    expect(text).toMatch(/no activity yet/i);
  });

  it('groups movements and shows each in the coin that moved', () => {
    mockActivity.items = [
      {
        key: 'a',
        symbol: 'BTC',
        unit: { symbol: 'BTC', decimals: 8, precision: 8 },
        chain: 'bitcoin',
        entry: {
          hash: 'ff',
          direction: 'in',
          value: 12_000_000n,
          counterparty: null,
          timestamp: null,
          succeeded: true,
          fee: null,
        },
      },
    ];
    const text = textOf(render(History as React.ComponentType).root);
    expect(text).toContain('PENDING…');
    expect(text).toContain('+0.12 BTC');
  });

  it('names a source it could not read instead of hiding the gap', () => {
    mockActivity.failed = ['BTC'];
    const text = textOf(render(History as React.ComponentType).root);
    expect(text).toMatch(/could not read BTC/i);
  });
});

describe('assets', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Assets = () => require('../assets').default();

  it('lists what the wallet holds with its amount', () => {
    const text = textOf(render(Assets as React.ComponentType).root);
    expect(text).toContain('1.5 SepoliaETH');
    expect(text).toContain('0.25 BTC');
  });

  it('values bitcoin but never the testnet coin', () => {
    const text = textOf(render(Assets as React.ComponentType).root);
    expect(text).toContain('$10,000');
    expect(text.match(/\$/g)?.length).toBe(1);
  });

  it('can narrow the list to what is held', () => {
    mockBitcoin.balance = { confirmed: 0n, pending: 0n, txCount: 0 };
    const tree = render(Assets as React.ComponentType);
    act(() => {
      tree.root.findByProps({ accessibilityLabel: 'Only show assets I hold' }).props.onPress();
    });
    const text = textOf(tree.root);
    expect(text).toContain('SepoliaETH');
    expect(text).not.toContain('Bitcoin');
  });
});

describe('intro', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Intro = () => require('../(onboarding)/intro').default();

  it('opens on the brand with a continue button', () => {
    const tree = render(Intro as React.ComponentType);
    expect(textOf(tree.root)).toContain('CONTINUE');
    expect(tree.root.findAllByProps({ accessibilityLabel: 'Continue' }).length).toBeGreaterThan(0);
  });

  it('walks through the slides and ends at the welcome screen', () => {
    const tree = render(Intro as React.ComponentType);
    act(() => {
      tree.root.findAllByProps({ accessibilityLabel: 'Continue' })[0]?.props.onPress();
    });
    expect(textOf(tree.root)).toContain('Effortless to Exchange');

    // Two more "Continue"s, then "Get started".
    for (let step = 0; step < 2; step += 1) {
      act(() => {
        tree.root
          .findAll((node) => node.props.accessibilityRole === 'button' && node.props.onPress)
          .find((node) => textOf(node).includes('Continue'))
          ?.props.onPress();
      });
    }
    expect(textOf(tree.root)).toContain('Your keys stay with you');
    act(() => {
      tree.root
        .findAll((node) => node.props.accessibilityRole === 'button' && node.props.onPress)
        .find((node) => textOf(node).includes('Get started'))
        ?.props.onPress();
    });
    expect(mockRouter.replace).toHaveBeenCalledWith('/(onboarding)/welcome');
  });

  it('can be skipped', () => {
    const tree = render(Intro as React.ComponentType);
    act(() => {
      tree.root.findAllByProps({ accessibilityLabel: 'Continue' })[0]?.props.onPress();
    });
    act(() => {
      tree.root
        .findAll((node) => node.props.accessibilityRole === 'button' && node.props.onPress)
        .find((node) => textOf(node) === 'Skip')
        ?.props.onPress();
    });
    expect(mockRouter.replace).toHaveBeenCalledWith('/(onboarding)/welcome');
  });
});

describe('bitcoin import', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const Settings = () => require('../bitcoin/settings').default();
  const Import = () => require('../bitcoin/import').default();
  /* eslint-enable @typescript-eslint/no-require-imports */

  it('opens from the bitcoin coin screen', () => {
    mockParams.symbol = 'BTC';
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Coin = () => require('../coin/[symbol]').default();
    const tree = render(Coin as React.ComponentType);
    act(() => {
      tree.root.findByProps({ accessibilityLabel: 'Bitcoin settings' }).props.onPress();
    });
    expect(mockRouter.push).toHaveBeenCalledWith('/bitcoin/settings');
  });

  it('says what each address option is, without switches that do nothing', () => {
    const tree = render(Settings as React.ComponentType);
    const text = textOf(tree.root);
    expect(text).toContain('Add Bitcoin from private keys');
    expect(text).toMatch(/Taproot address/);
    expect(tree.root.findAll((node) => node.props.accessibilityRole === 'switch')).toHaveLength(0);
  });

  it('does not let Import be pressed with no key', () => {
    const tree = render(Import as React.ComponentType);
    const button = tree.root
      .findAll((node) => node.props.accessibilityRole === 'button' && node.props.onPress)
      .find((node) => textOf(node) === 'Import');
    expect(button?.props.disabled).toBe(true);
  });

  it('never shows a pasted key, and clears it from the clipboard', async () => {
    const key = 'KwDiBf89QgGbjEhKnhXJuH7LrciVrZi3qYjgd9M7rFU73sVHnoWn';
    mockClipboard.value = key;
    const tree = render(Import as React.ComponentType);

    await act(async () => {
      await tree.root.findByProps({ accessibilityLabel: 'Paste private key' }).props.onPress();
    });

    const text = textOf(tree.root);
    expect(text).not.toContain(key);
    expect(text).toContain(key.slice(-4));
    // Other apps can read the clipboard; a key must not be left in it.
    expect(mockClipboard.value).toBe('');
  });
});

describe('help', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Support = () => require('../support').default();

  it('greets as the design does and lists the design\'s questions', () => {
    const text = textOf(render(Support as React.ComponentType).root);
    expect(text).toContain('How can we help?');
    expect(text).toContain('Why is my transaction pending?');
    expect(text).toContain('Does Ninja Wallet have transaction fees to send or receive?');
  });

  it('narrows the questions to the search', () => {
    const tree = render(Support as React.ComponentType);
    act(() => {
      tree.root.findByProps({ placeholder: 'Search for help' }).props.onChangeText('phrase');
    });
    const text = textOf(tree.root);
    expect(text).toContain('I lost my recovery phrase. Can you restore my wallet?');
    expect(text).not.toContain('How do I refresh my wallet?');
  });

  it('opens with no chat to type into', () => {
    const text = textOf(render(Support as React.ComponentType).root);
    expect(text).toMatch(/no live support chat/i);
  });
});

describe('unlock', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Unlock = () => require('../(onboarding)/unlock').default();

  afterEach(() => {
    mockLockout.until = null;
    mockWallet.faceUnlock = false;
  });

  it('asks for the face once on arrival when Face ID unlock is on', async () => {
    mockWallet.faceUnlock = true;
    mockWallet.unlockWithFace.mockResolvedValue(undefined);
    const tree = render(Unlock as React.ComponentType);
    await act(async () => {});
    await act(async () => {});
    expect(mockWallet.unlockWithFace).toHaveBeenCalledTimes(1);
    expect(mockRouter.replace).toHaveBeenCalledWith('/(wallet)');
    expect(textOf(tree.root)).toContain('Unlock with Face ID');
  });

  it('leaves the passcode field usable when the face check is cancelled', async () => {
    mockWallet.faceUnlock = true;
    mockWallet.unlockWithFace.mockRejectedValue(new Error('cancelled'));
    const tree = render(Unlock as React.ComponentType);
    await act(async () => {});
    await act(async () => {});
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(textOf(tree.root)).not.toMatch(/wrong|error/i);
  });

  it('does not ask for the face while a wrong-passcode wait runs', async () => {
    mockWallet.faceUnlock = true;
    mockLockout.until = Date.now() + 29_000;
    render(Unlock as React.ComponentType);
    await act(async () => {});
    await act(async () => {});
    expect(mockWallet.unlockWithFace).not.toHaveBeenCalled();
  });

  it('says how many attempts are left before the wallet erases itself', async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { WrongPasscodeError } = require('@/wallet/keystore') as typeof import('@/wallet/keystore');
    mockWallet.unlock.mockRejectedValue(new WrongPasscodeError(3));
    const tree = render(Unlock as React.ComponentType);
    await act(async () => {});
    act(() => {
      tree.root.findByProps({ placeholder: 'Enter your passcode' }).props.onChangeText('123456');
    });
    const button = tree.root.findAll(
      (node) => node.props.label === 'Unlock' && typeof node.props.onPress === 'function',
    )[0];
    await act(async () => {
      await button?.props.onPress();
    });
    expect(textOf(tree.root)).toContain('3 attempts left before this wallet is erased');
  });

  it('goes back to the start once the wallet has erased itself', async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { WalletWipedError } = require('@/wallet/keystore') as typeof import('@/wallet/keystore');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Alert } = require('react-native') as typeof import('react-native');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    mockWallet.unlock.mockRejectedValue(new WalletWipedError());
    const tree = render(Unlock as React.ComponentType);
    await act(async () => {});
    act(() => {
      tree.root.findByProps({ placeholder: 'Enter your passcode' }).props.onChangeText('123456');
    });
    const button = tree.root.findAll(
      (node) => node.props.label === 'Unlock' && typeof node.props.onPress === 'function',
    )[0];
    await act(async () => {
      await button?.props.onPress();
    });
    expect(alert).toHaveBeenCalledWith('Wallet erased', expect.stringMatching(/recovery phrase/));
    expect(mockRouter.replace).toHaveBeenCalledWith('/(onboarding)/welcome');
    alert.mockRestore();
  });

  it('offers no Face ID when it is not set up', async () => {
    const tree = render(Unlock as React.ComponentType);
    await act(async () => {});
    expect(textOf(tree.root)).not.toContain('Unlock with Face ID');
    expect(mockWallet.unlockWithFace).not.toHaveBeenCalled();
  });

  it('refuses to try a passcode while the wait runs, and counts it down', async () => {
    jest.setSystemTime(1_700_000_000_000);
    mockLockout.until = Date.now() + 29_000;
    const tree = render(Unlock as React.ComponentType);
    await act(async () => {});
    act(() => {
      tree.root.findByProps({ placeholder: 'Enter your passcode' }).props.onChangeText('123456');
    });
    expect(textOf(tree.root)).toContain('Too many wrong passcodes. Try again in 0:29.');
    const button = tree.root.findAll(
      (node) => node.props.accessibilityLabel === 'Unlock' || node.props.label === 'Unlock',
    )[0];
    expect(button?.props.disabled).toBe(true);

    act(() => {
      jest.advanceTimersByTime(29_000);
    });
    expect(textOf(tree.root)).not.toContain('Too many wrong passcodes');
  });

  it('lets a passcode be tried when there is no wait', async () => {
    const tree = render(Unlock as React.ComponentType);
    await act(async () => {});
    expect(textOf(tree.root)).not.toContain('Too many wrong passcodes');
  });
});

describe('menu', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Menu = () => require('../(wallet)/menu').default();

  it('reaches every screen off the tab bar, and offers nothing without a server', () => {
    const tree = render(Menu as React.ComponentType);
    const text = textOf(tree.root);
    for (const label of ['Assets', 'NFTs', 'Staking', 'Security', 'History', 'Settings', 'Support']) {
      expect(text).toContain(label);
    }
    expect(text).not.toMatch(/refer/i);
  });

  it('opens settings from the Setting shortcut', () => {
    const tree = render(Menu as React.ComponentType);
    act(() => {
      tree.root.findByProps({ accessibilityLabel: 'Settings' }).props.onPress();
    });
    expect(mockRouter.push).toHaveBeenCalledWith('/(wallet)/settings');
  });
});

describe('buy and sell', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Buy = () => require('../buy').default();

  beforeEach(() => {
    mockWallet.network = NETWORKS.ethereum;
    mockPrices.prices = { ETH: 2_000 };
  });

  it('estimates the coins for the amount typed, at the spot price', () => {
    const tree = render(Buy as React.ComponentType);
    act(() => {
      tree.root.findByProps({ accessibilityLabel: 'Amount in USD' }).props.onChangeText('150');
    });
    const text = textOf(tree.root);
    expect(text).toContain('~0.075');
    expect(text).toContain('1 ETH = $2,000.00');
    expect(text).toMatch(/before the provider’s fees/);
  });

  it('switches to selling, asks for coins and clears the dollar amount', () => {
    const tree = render(Buy as React.ComponentType);
    act(() => {
      tree.root.findByProps({ accessibilityLabel: 'Amount in USD' }).props.onChangeText('150');
    });
    const sell = tree.root.findAll(
      (node) => node.props.accessibilityRole === 'radio' && typeof node.props.onPress === 'function',
    )[1];
    act(() => sell?.props.onPress());
    const field = tree.root.findByProps({ accessibilityLabel: 'Amount in ETH' });
    expect(field.props.value).toBe('');
    act(() => field.props.onChangeText('0.5'));
    expect(textOf(tree.root)).toContain('~$1,000.00');
  });
});

describe('set passcode', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const SetPasscode = () => require('../(onboarding)/passcode').default();
  const draft = require('@/wallet/onboardingDraft') as typeof import('@/wallet/onboardingDraft');
  /* eslint-enable @typescript-eslint/no-require-imports */
  const PHRASE =
    'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

  afterEach(() => draft.clearDraftPhrase());

  it('goes to the new wallet and stays there, even after the draft is cleared', async () => {
    draft.setDraftPhrase(PHRASE);
    mockWallet.createWallet.mockResolvedValue({ biometricGate: true });
    const tree = render(SetPasscode as React.ComponentType);
    await act(async () => {});

    const inputs = tree.root.findAll(
      (node) => typeof node.props.onChangeText === 'function' && node.props.secureTextEntry,
    );
    act(() => {
      inputs[0]?.props.onChangeText('correct horse battery');
      inputs[1]?.props.onChangeText('correct horse battery');
    });
    const create = tree.root.findAll(
      (node) => node.props.label === 'Create wallet' && typeof node.props.onPress === 'function',
    )[0];
    await act(async () => {
      await create?.props.onPress();
    });
    // The wallet context re-renders every screen once the wallet is saved.
    act(() => tree.update(React.createElement(SetPasscode as React.ComponentType)));
    await act(async () => {});

    expect(mockWallet.createWallet).toHaveBeenCalledWith(PHRASE, 'correct horse battery', {
      requireAuthentication: true,
    });
    expect(mockRouter.replace).toHaveBeenCalledWith('/(wallet)');
    expect(mockRouter.replace).not.toHaveBeenCalledWith('/(onboarding)/welcome');
  });

  it('starts over when opened with no phrase in progress', async () => {
    render(SetPasscode as React.ComponentType);
    await act(async () => {});
    expect(mockRouter.replace).toHaveBeenCalledWith('/(onboarding)/welcome');
  });
});

describe('security', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Security = () => require('../security').default();

  it('locks the wallet when asked to, rather than only showing the unlock screen', async () => {
    const tree = render(Security as React.ComponentType);
    await act(async () => {});
    const lockNow = tree.root.findAll(
      (node) => node.props.label === 'Lock now' && typeof node.props.onPress === 'function',
    )[0];
    act(() => lockNow?.props.onPress());
    expect(mockWallet.lock).toHaveBeenCalledTimes(1);
  });

  it('turns Face ID on only after the passcode is entered', async () => {
    mockWallet.setFaceUnlock.mockResolvedValue(true);
    const tree = render(Security as React.ComponentType);
    await act(async () => {});
    const toggle = tree.root.findByProps({
      accessibilityLabel: 'Unlock with Face ID or fingerprint',
    });
    await act(async () => {
      await toggle.props.onValueChange(true);
    });
    // Flipping the switch alone stores nothing.
    expect(mockWallet.setFaceUnlock).not.toHaveBeenCalled();

    act(() => {
      tree.root.findByProps({ placeholder: 'Passcode' }).props.onChangeText('correct horse');
    });
    const turnOn = tree.root.findAll(
      (node) => node.props.label === 'Turn on' && typeof node.props.onPress === 'function',
    )[0];
    await act(async () => {
      await turnOn?.props.onPress();
    });
    expect(mockWallet.setFaceUnlock).toHaveBeenCalledWith(true, 'correct horse');
  });

  it('turns erase-after-ten on only after a warning is accepted', async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Alert } = require('react-native') as typeof import('react-native');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const tree = render(Security as React.ComponentType);
    await act(async () => {});
    act(() => {
      tree.root
        .findByProps({ accessibilityLabel: 'Erase the wallet after 10 wrong passcodes' })
        .props.onValueChange(true);
    });
    // Nothing is switched on by the toggle alone.
    expect(mockWallet.setAutoWipe).not.toHaveBeenCalled();
    const [title, message, buttons] = alert.mock.calls[0] as [
      string,
      string,
      { text: string; onPress?: () => void }[],
    ];
    expect(title).toMatch(/10 wrong passcodes/);
    expect(message).toMatch(/recovery phrase/);
    act(() => buttons.find((button) => button.text === 'Turn on')?.onPress?.());
    expect(mockWallet.setAutoWipe).toHaveBeenCalledWith(true);
    alert.mockRestore();
  });

  it('turns Face ID off without asking for anything', async () => {
    mockWallet.biometricGate = true;
    mockWallet.setFaceUnlock.mockResolvedValue(false);
    const tree = render(Security as React.ComponentType);
    await act(async () => {});
    await act(async () => {
      await tree.root
        .findByProps({ accessibilityLabel: 'Unlock with Face ID or fingerprint' })
        .props.onValueChange(false);
    });
    expect(mockWallet.setFaceUnlock).toHaveBeenCalledWith(false);
    mockWallet.biometricGate = false;
  });
});

describe('network picker', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Picker = () => require('../network').default();
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Alert } = require('react-native') as typeof import('react-native');

  const press = (tree: TestRenderer.ReactTestRenderer, name: string) =>
    act(() => {
      tree.root
        .findAll(
          (node) =>
            node.props.accessibilityRole === 'radio' && node.props.accessibilityLabel === name,
        )[0]
        ?.props.onPress();
    });

  it('offers every network', () => {
    const text = textOf(render(Picker as React.ComponentType).root);
    for (const name of ['Ethereum', 'Arbitrum One', 'Base', 'Optimism', 'Polygon', 'Sepolia Testnet']) {
      expect(text).toContain(name);
    }
  });

  it('warns before leaving the test network for real money', () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const tree = render(Picker as React.ComponentType);
    press(tree, 'Base');
    expect(mockWallet.setNetwork).not.toHaveBeenCalled();
    expect(alert.mock.calls[0]?.[0]).toBe('Switch to Base?');
    alert.mockRestore();
  });

  it('switches between real networks without asking again', () => {
    mockWallet.network = NETWORKS.ethereum;
    mockWallet.setNetwork.mockResolvedValue(undefined);
    const tree = render(Picker as React.ComponentType);
    press(tree, 'Polygon');
    expect(mockWallet.setNetwork).toHaveBeenCalledWith('polygon');
  });
});

describe('swap', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Swap = () => require('../(wallet)/swap').default();
  const originalFetch = global.fetch;

  beforeEach(() => {
    mockWallet.network = NETWORKS.ethereum;
    mockTokens.balances = { USDC: parseUnits('250', 6) };
    global.fetch = jest.fn() as unknown as typeof fetch;
  });
  afterEach(() => {
    global.fetch = originalFetch;
  });

  const typeAmount = (tree: TestRenderer.ReactTestRenderer, amount: string) =>
    act(() => tree.root.findByProps({ accessibilityLabel: 'From amount' }).props.onChangeText(amount));
  const pressQuote = async (tree: TestRenderer.ReactTestRenderer) => {
    await act(async () => {
      tree.root.findByProps({ label: 'Get quote' }).props.onPress();
    });
  };

  it('shows what the wallet holds of the coin being sold', () => {
    expect(textOf(render(Swap as React.ComponentType).root)).toContain('Balance: 1.5 ETH');
  });

  it('refuses an amount above the balance before asking for a quote', async () => {
    const tree = render(Swap as React.ComponentType);
    typeAmount(tree, '2');
    await pressQuote(tree);
    expect(textOf(tree.root)).toContain('You only have 1.5 ETH.');
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('offers Max for a token but not for the coin that pays the network fee', () => {
    const tree = render(Swap as React.ComponentType);
    expect(tree.root.findAllByProps({ accessibilityLabel: 'Use maximum' })).toHaveLength(0);
    act(() => tree.root.findByProps({ accessibilityLabel: 'Swap direction' }).props.onPress());
    act(() => tree.root.findAllByProps({ accessibilityLabel: 'Use maximum' })[0]?.props.onPress());
    expect(tree.root.findByProps({ accessibilityLabel: 'From amount' }).props.value).toBe('250');
  });
});

describe('every screen speaks the chosen language', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { setActiveLanguage } = require('@/i18n') as typeof import('@/i18n');
  const SCREENS: [string, () => React.ComponentType, (() => void)?][] = [
    ['intro', () => require('../(onboarding)/intro').default],
    ['welcome', () => require('../(onboarding)/welcome').default],
    ['create', () => require('../(onboarding)/create').default],
    ['restore', () => require('../(onboarding)/restore').default],
    ['backup', () => require('../(onboarding)/backup').default],
    ['verify', () => require('../(onboarding)/verify').default],
    ['passcode', () => require('../(onboarding)/passcode').default],
    ['unlock', () => require('../(onboarding)/unlock').default],
    ['home', () => require('../(wallet)/index').default],
    ['home on the testnet', () => require('../(wallet)/index').default, () => (mockWallet.network = NETWORKS.sepolia)],
    ['menu', () => require('../(wallet)/menu').default],
    ['settings', () => require('../(wallet)/settings').default],
    ['swap', () => require('../(wallet)/swap').default],
    ['swap on the testnet', () => require('../(wallet)/swap').default, () => (mockWallet.network = NETWORKS.sepolia)],
    ['assets', () => require('../assets').default],
    ['bitcoin import', () => require('../bitcoin/import').default],
    ['bitcoin settings', () => require('../bitcoin/settings').default],
    ['buy', () => require('../buy').default],
    ['buy on the testnet', () => require('../buy').default, () => (mockWallet.network = NETWORKS.sepolia)],
    ['coin', () => require('../coin/[symbol]').default, () => (mockParams.symbol = 'ETH')],
    ['coin: bitcoin', () => require('../coin/[symbol]').default, () => (mockParams.symbol = 'BTC')],
    ['coin on the testnet', () => require('../coin/[symbol]').default, () => (mockWallet.network = NETWORKS.sepolia)],
    ['currency', () => require('../currency').default],
    ['history', () => require('../history').default],
    ['language', () => require('../language').default],
    ['market', () => require('../market').default],
    ['network', () => require('../network').default],
    ['nfts', () => require('../nfts').default],
    ['privacy', () => require('../privacy').default],
    ['receive', () => require('../receive/[symbol]').default, () => (mockParams.symbol = 'ETH')],
    ['receive: bitcoin', () => require('../receive/[symbol]').default, () => (mockParams.symbol = 'BTC')],
    ['security', () => require('../security').default],
    ['send', () => require('../send/[symbol]').default, () => (mockParams.symbol = 'ETH')],
    ['send: bitcoin', () => require('../send/[symbol]').default, () => (mockParams.symbol = 'BTC')],
    ['stake', () => require('../stake').default],
    ['support', () => require('../support').default],
    ['terms', () => require('../terms').default],
  ];
  /* eslint-enable @typescript-eslint/no-require-imports */

  // Names that are the same in every language: coins, networks, brands, units.
  const SAME_EVERYWHERE = new RegExp(
    '^(' +
      [
        'Ethereum|Bitcoin|Sepolia|Testnet|SepoliaETH|Ether|Tether|Dai|Coin|Wrapped|Polygon|Arbitrum|One',
        'Base|Optimism|Ninja|Wallet|Transak|KyberSwap|CoinGecko|Blockscout|PublicNode|mempool|space',
        'IPFS|gateway|Face|Deutsch|English|SegWit|sat|BIP|ETH|BTC|USD|USDC|USDT|DAI|WETH|POL|EUR|GBP',
        'Dogecoin|Solana|Cardano|XRP|DOGE|SOL|ADA|NFT|QR|Dec|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov',
      ].join('|') +
      ')$',
    'i',
  );

  const untranslated = (text: string): string[] => {
    let rest = text;
    // Innermost marks first, so a translated sentence inside another is handled.
    for (let previous = ''; previous !== rest; ) {
      previous = rest;
      rest = rest.replace(/⟦[^⟦⟧]*⟧/g, ' ');
    }
    rest = rest.replace(/\b(0x[0-9a-fA-F.…]+|bc1[0-9a-z.…]+|https?:\S+|[\w-]+\.(com|io|org|space))\b/g, ' ');
    return (rest.match(/[A-Za-zÀ-ÿ]{3,}/g) ?? []).filter((word) => !SAME_EVERYWHERE.test(word));
  };

  afterEach(() => setActiveLanguage('en'));

  it.each(SCREENS)('%s', (_name, load, arrange) => {
    mockWallet.network = NETWORKS.ethereum;
    mockTokens.balances = { USDC: parseUnits('250', 6) };
    mockPrices.prices = { ETH: 2_000, USDC: 1, BTC: 40_000 };
    arrange?.();
    setActiveLanguage('pseudo');
    const tree = render(load());
    const missed: string[] = [];
    for (const node of tree.root.findAll(() => true)) {
      const strings: string[] = [];
      if ((node.type as unknown) === 'Text') {
        strings.push(node.children.filter((child): child is string => typeof child === 'string').join(''));
      }
      for (const prop of ['accessibilityLabel', 'placeholder', 'accessibilityHint']) {
        if (typeof node.props[prop] === 'string') strings.push(node.props[prop] as string);
      }
      for (const text of strings) if (untranslated(text).length > 0) missed.push(text);
    }
    expect([...new Set(missed)]).toEqual([]);
  });

  it.each(SCREENS)('%s renders in German', (_name, load, arrange) => {
    mockWallet.network = NETWORKS.ethereum;
    mockTokens.balances = { USDC: parseUnits('250', 6) };
    mockPrices.prices = { ETH: 2_000, USDC: 1, BTC: 40_000 };
    arrange?.();
    setActiveLanguage('de');
    // Nothing a screen does may depend on the wording: it has to come up in
    // German exactly as it does in English.
    expect(() => render(load())).not.toThrow();
  });
});

describe('language', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { setActiveLanguage } = require('@/i18n') as typeof import('@/i18n');
  const Language = () => require('../language').default();
  const Portfolio = () => require('../(wallet)/index').default();
  /* eslint-enable @typescript-eslint/no-require-imports */

  afterEach(() => setActiveLanguage('en'));

  it('offers the device language and each language under its own name', () => {
    const text = textOf(render(Language as React.ComponentType).root);
    expect(text).toContain('Device language');
    expect(text).toContain('English');
    expect(text).toContain('Deutsch');
  });

  it('saves the language that was picked', () => {
    const tree = render(Language as React.ComponentType);
    act(() => tree.root.findByProps({ accessibilityLabel: 'Deutsch' }).props.onPress());
    expect(mockWallet.setLanguageChoice).toHaveBeenCalledWith('de');
  });

  it('shows the wallet in German, with German numbers, once German is active', () => {
    mockWallet.network = NETWORKS.ethereum;
    mockPrices.prices = { ETH: 2_000, BTC: 40_000 };
    setActiveLanguage('de');
    const text = textOf(render(Portfolio as React.ComponentType).root);
    expect(text).toContain('Gesamtguthaben');
    expect(text).toContain('Senden');
    expect(text).toContain('1,5 ETH');
    expect(text).toMatch(/3\.000,00\s\$/);
    expect(text).not.toContain('Total balance');
  });
});
