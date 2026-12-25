# Ninja Wallet

A self-custody crypto wallet for iOS and Android, built with Expo and React
Native from the Ninja Wallet Figma design.

Keys are generated on the device, encrypted with a passcode, and stored in the
platform keychain. There is no account, no server, and no backup service.

> **This wallet has not been security-audited.** It generates real keys and
> broadcasts real transactions. Ethereum mainnet is selected by default.
> For test transfers, switch to Sepolia first. Bitcoin always uses mainnet.

## Running it on a phone

Install **Expo Go** from the App Store or Play Store, then, on a computer on
the same Wi-Fi:

```bash
npm install
npm start          # scan the QR code with Expo Go (iOS: the Camera app)
```

Use a native development or internal build to check permissions, biometric
unlock, secure storage, QR scanning and background locking on a real device.
An Expo Go preview cannot verify the production native configuration.

It starts on Ethereum. To try it without real money, switch to the Sepolia
testnet under Settings › Network and get free test coins from a faucet.

## Building for TestFlight

Expo Go needs a Metro dev server, so it needs a computer on the same network.
Everything below runs in Expo's cloud instead and can be started from a phone
browser — but it needs an **Apple Developer Program** membership
(99 USD/year). Without one you cannot install your own build on your own
iPhone at all: the free 7-day sideload route needs Xcode, which needs a Mac.

From a computer:

```bash
npx eas-cli login
npx eas-cli build --platform ios --profile production --auto-submit
```

Without one, after the project has been linked to an Expo account once
(`eas init`, which writes `extra.eas.projectId` into **app.json**), builds can
be started entirely from a browser:

* **EAS dashboard** — the project's build list has a *Build from GitHub*
  button: pick a branch, a platform and a profile.
* **A pull-request label** — adding `eas-build-ios:production` to a PR starts
  that build and reports it back in the PR's checks.
* **`.eas/workflows/testflight.yml`** — builds for iOS and hands the result to
  TestFlight. It has no `on:` trigger on purpose, so it only ever runs when
  started by hand: every run costs build quota, and every submission puts a
  binary in front of Apple.

### The one step that still needs a computer

Apple's signing credentials — the distribution certificate, the provisioning
profile and an App Store Connect API key — are set up interactively, and every
route Expo documents for that is the CLI:

```bash
npx eas-cli credentials --platform ios
```

It asks for an Apple login with two-factor, which is why no cloud trigger can
do it. Expo also states the GitHub route needs one build that succeeded from a
local machine per platform, for the same reason. Once an **App Store Connect
API key** is assigned to the app, later builds and submissions run
non-interactively — that is the point of the key — so only the first time
needs a machine.

Non-interactive submission also needs the app's App Store Connect ID in the
submit profile:

```json eas.json
{
  "submit": {
    "production": {
      "ios": { "ascAppId": "1234567890" }
    }
  }
}
```

Find it in App Store Connect under **Apps → your app → General → App
Information**, listed as **Apple ID**. It is an identifier, not a secret.

An App Store Connect API key **is** a secret: it belongs in EAS, uploaded
through `eas credentials` or the dashboard, never in this repository and never
in `eas.json` as a file path.

`eas.json` holds the profiles: `preview` builds an internally distributed
build (an `.ipa` for registered devices, an `.apk` on Android), `production`
builds for TestFlight and the App Store. Build numbers are tracked by EAS
(`appVersionSource: remote`), so they are not kept in this repository.

Then in App Store Connect, under the app's TestFlight tab:

* **Internal testing** — your own App Store Connect team, up to 100 testers,
  available as soon as the build finishes processing. **No Beta App Review.**
* **External testing** — up to 10,000 testers, but the group's first build has
  to clear Apple's Beta App Review.

Two things to settle before paying for anything:

* **Apple requires wallet apps to come from an organization.** App Store
  Review Guideline 3.1.5 allows apps that store virtual currency only from
  developers enrolled as an organization, which needs a D-U-N-S number — an
  individual account is not enough. This bites at the App Store and at
  external TestFlight; internal testing is not reviewed. Check the current
  wording at <https://developer.apple.com/app-store/review/guidelines/>
  before enrolling, because this section is revised often.
* **Export compliance is yours to declare.** App Store Connect asks whether
  the app uses non-exempt encryption (`ITSAppUsesNonExemptEncryption`). This
  wallet does its own scrypt and AES, so the answer is a legal statement about
  this app's cryptography and is deliberately **not** pre-set in `app.json`.
  Answer it yourself.

Expo embeds `EXPO_PUBLIC_*` values in the app bundle. Only supply public
configuration here. Keep private provider credentials out of the application.

| Variable | Effect |
| --- | --- |
| `EXPO_PUBLIC_SEPOLIA_RPC_URL` / `EXPO_PUBLIC_ETHEREUM_RPC_URL` | Use your own node |
| `EXPO_PUBLIC_PRICE_API_URL` / `EXPO_PUBLIC_PRICE_API_KEY` | Use your own price feed |
| `EXPO_PUBLIC_HISTORY_API_URL` | Use your own Blockscout instance |
| `EXPO_PUBLIC_BITCOIN_API_URL` | Use your own Esplora (mempool.space / Blockstream) instance |
| `EXPO_PUBLIC_SWAP_API_URL` | Use a different KyberSwap-compatible endpoint. Swapping needs no key |
| `EXPO_PUBLIC_SWAP_FEE_RECIPIENT` / `EXPO_PUBLIC_SWAP_FEE_BPS` | Optional operator fee on swaps: your address and the share in basis points (1–100, i.e. at most 1%). Off unless both are valid; shown in the quote before signing |
| `EXPO_PUBLIC_ARBITRUM_RPC_URL` / `…BASE…` / `…OPTIMISM…` / `…POLYGON…` | Use your own node on those networks |
| `EXPO_PUBLIC_ONRAMP_URL` | Use a different fiat ramp provider |
| `EXPO_PUBLIC_MARKETS_API_URL` | Use your own market-data endpoint |

Checks:

```bash
npm test           # 553 tests, incl. BIP-39/44/84 vectors
npm run typecheck
npm run lint
```

## Releasing

See `docs/app-store-checklist.md` for what the app already covers for App
Store review and what only the account holder can fill in, and
`docs/privacy-policy.md` for the privacy policy to publish.

## What works

| Area | State |
| --- | --- |
| Create wallet (BIP-39, 12 words) | Real — platform CSPRNG, checksum-valid |
| Back up and verify the phrase | Real — reveal-on-tap, three-word quiz |
| Restore from a phrase | Real — 12 or 24 words, checksum-validated |
| Passcode encryption + keychain | Real — scrypt + AES via ethers keystore |
| Face ID / fingerprint unlock | Real — a switch in Security; the passcode always works too |
| Erase after 10 wrong passcodes | Real — optional, off by default, counts down on the unlock screen |
| Hide balances, daily move | Real — eye on the balance card; the day's change only when every holding has one |
| Haptic feedback | Real — taps, success and error |
| Auto-lock | Real — clears the key after 2 min backgrounded, and closes every open screen |
| App-switcher cover | Real — the app is covered whenever it is not in the foreground |
| Motion | Real — entrances, press feedback, loading placeholders, chart draw-in; honours Reduce Motion |
| Ethereum balance | Real — live JSON-RPC read |
| Ethereum send | Real — gas estimate, EIP-1559, signed and broadcast |
| ERC-20 balances (USDC, USDT, DAI, WETH) | Real — on-chain `balanceOf`, mainnet only |
| ERC-20 send | Real — gas quoted in the network’s native currency, balance and revert checked first |
| Bitcoin address (BIP-84, `bc1…`) | Real — derived from the same seed |
| Bitcoin balance and history | Esplora for one address. Bitcoin settings allows an explicit switch to Blockstream until restart unless a custom API is configured |
| Bitcoin send | Real — coin selection, chosen fee rate, P2WPKH signing by @scure/btc-signer, mainnet only |
| Bitcoin private-key import | Real sweep — compressed WIF only; moves the coins into this wallet, never stores the key |
| Swap | Real — KyberSwap aggregator, no key needed, real networks only; the transaction is decoded and checked before signing; optional disclosed operator fee |
| Networks | Ethereum, Arbitrum One, Base, Optimism, Polygon, Sepolia testnet — picker under Settings → Network |
| Spot prices and portfolio total | Real — live feed, names what it could not price |
| Price charts | Real — 24H…1Y series, touch to scrub, mainnet only |
| Transaction history (coin and token) | Real — Blockscout, keyless |
| NFT gallery | Real — Blockscout, keyless |
| Buy / sell with fiat | Spot estimate and an external Transak page. Copy the address explicitly and check the network and amount on the provider site |
| Staking | Informational — explains the routes, does not stake for you; the design's per-coin interest rates are not shown, since none are earned here |
| Help | Real — searchable answers to what a support desk would field; no chat |
| Activity across all assets | Real — one list from Blockscout and Esplora, grouped by day, filterable |
| Display currency (USD/EUR/GBP) | Real — re-prices everything, persisted |
| Markets / top gainers | Real — live prices and 24h moves, keyless |
| Security screen | Real — backup, and honest about what is not a toggle |
| Terms | Real — states what the software does and does not do |
| QR scanner for addresses | Real — EIP-681 and BIP-21, refuses what it cannot read |
| Referrals, messages, desktop sync | **Left out on purpose** — each needs a server, and this wallet has none |

Nothing in the "not implemented" rows is faked in the UI. A balance you cannot
verify is worse than no balance, so those screens say what they cannot do.

## Tests

`npm test` covers three things worth calling out:

- **Derivation against the published vectors.** BIP-39 phrase generation and
  the BIP-44 / BIP-84 addresses are checked against the specs' own test
  vectors. If these ever drift, phrases created here stop restoring in other
  wallets — the worst bug this codebase can have.
- **The money path.** `chain-transfer.test.ts` runs the real quoting and
  signing logic against a fake node: the balance guard at the exact boundary
  and one wei past it, the pre-EIP-1559 gasPrice fallback, refusing to guess a
  fee when the node returns none, chain-id pinning, and that a short balance or
  a malformed recipient never reaches a broadcast.
- **The screens behind the lock.** Portfolio, send, receive and coin detail
  cannot be opened in a browser, because the wallet refuses to run without a
  device keychain. `tests/screens.test.tsx` renders them against a
  mocked wallet and asserts on visible text, so they are not shipped unseen.

## Security notes

Decisions worth knowing about before trusting this with anything:

- **The recovery phrase is never a render input.** It lives in a ref inside
  `WalletContext` and is reached only through `withPhrase()`, so it cannot land
  in a devtools snapshot or an error-boundary props dump. It is never passed as
  a router param either — those end up in deep-link URLs.
- **scrypt is tuned down.** ethers defaults to N=2^18, which takes minutes in
  JavaScript on a phone. `keystore.ts` uses 2^15 and leans on the hardware-backed
  keychain for the rest. A long passphrase beats a 6-digit PIN here.
- **A broken RNG aborts wallet creation.** `assertSecureRandomAvailable()` and
  the all-zero entropy check in `generateMnemonic` refuse rather than produce a
  predictable, drainable wallet.
- **Secure storage failure is not treated as "no wallet".** If the keychain
  cannot be read, the app shows an error with a retry. Falling through to
  onboarding would let a fresh keystore overwrite the existing one.
- **Public RPC endpoints are the default.** They see every address you query.
  Set `EXPO_PUBLIC_SEPOLIA_RPC_URL` / `EXPO_PUBLIC_ETHEREUM_RPC_URL` to your own
  node for anything real.
- **Testnet balances never get a fiat figure.** Sepolia ether does not trade, so
  there is no honest dollar value for it; the card shows the coin amount and
  says the funds are not real money. A test asserts a `$` never appears there.
- **A missing price is not a price of zero.** An asset the feed did not return
  is left blank rather than defaulted, and a non-finite value is rejected before
  it can reach a balance line.
- **Approvals are for the exact amount, never unlimited.** Infinite approvals
  are convenient and are also how a later contract bug drains a wallet months
  after the trade. A remaining insufficient allowance can also require a reset.
- **Slippage above 5% is refused.** Looser than that is far more likely to be a
  mistake than an intent, and it is exactly what a sandwich attack feeds on.
- **An incoherent quote is not signed.** A quote whose minimum output exceeds
  its expected output, or whose minimum cannot be read at all, is rejected —
  signing one would mean agreeing to any output whatsoever.
- **A QR code is parsed, never scraped.** Payment codes are read as EIP-681 or
  BIP-21; anything else is refused rather than guessed at. Lifting the first
  address-shaped run out of arbitrary text risks picking up a different address
  than the payload means, and a contract call (`…/transfer`) is rejected
  outright — reading one as a plain transfer would send ether to a token
  contract.
- **Bitcoin is always mainnet.** The bitcoin address is derived on mainnet
  whatever the Ethereum side is set to, so there is no testnet to rehearse a
  bitcoin send on: the first one moves real money. Signing is done by
  `@scure/btc-signer`, not by code in this repository, and the tests check its
  signatures against a BIP-143 hash written independently from the BIP. Only
  confirmed coins are spent, and the transaction is re-planned immediately
  before signing — if the fee or the change moved, it goes back to review.
  Each coin's value is checked against the transaction that created it
  before signing, because a segwit signature commits only to its own
  input's value and an explorer that lied about values could otherwise
  inflate the fee.
- **A lock closes everything.** Screens pushed above the tabs — a coin, a send
  form, the security screen with the phrase revealed — used to survive an
  auto-lock. The root layout now dismisses them and shows the unlock screen.
- **The app is covered outside the foreground.** The system's app-switcher
  snapshot would otherwise show whatever was open, the recovery phrase
  included.
- **The biometric row reports what was stored.** Whether the key sits behind
  Face ID is recorded when the wallet is saved, including when the attempt
  failed. It is not inferred from the device having Face ID enrolled.
- **A scanned `value` is wei.** EIP-681 denominates it in the smallest unit; it
  is converted exactly, and a code that pins a different chain id than the
  wallet is on is refused rather than paid on the wrong chain.
- **Third-party APIs see your addresses.** The default price and history
  endpoints are public services; every lookup tells them which addresses you
  hold. `EXPO_PUBLIC_PRICE_API_URL`, `EXPO_PUBLIC_HISTORY_API_URL` and
  `EXPO_PUBLIC_BITCOIN_API_URL` point them at your own instance.
- **Wrong passcodes cost time.** After five misses each attempt waits — 30
  seconds, then a minute, five, fifteen, and an hour from the ninth on. The
  count is kept in the keychain, so restarting the app does not reset it, and
  setting the clock back restarts the wait instead of ending it. It is a speed
  bump for someone holding an unlocked phone, not protection against a device
  whose keychain has been extracted.
- **A copied recovery phrase is wiped from the clipboard after 60 seconds.** It
  cannot reach a copy the system already synced to another device, which the
  warning before copying says.
- **Swaps use the pinned KyberSwap router.** Each quote expires after 30 seconds.
  The wallet checks the tokens, amount, receiver, minimum return, fee recipient
  and router, and estimates gas on the selected network. A residual allowance
  that needs resetting, a new approval and the swap each require separate
  confirmation.
- **Face ID unlocks, the passcode always works.** With Face ID on, the
  passcode is kept in the keychain behind the system's biometric check and
  handed over only after it passes. The keystore itself is never behind
  biometrics, so a changed fingerprint cannot lock the owner out. This trades
  a second factor for convenience, as other wallets do; it is off unless
  switched on, and switching it on needs the passcode.
- **Optional: erase after ten wrong passcodes.** Off by default. When on, the
  tenth wrong passcode in a row erases the wallet from the device; the unlock
  screen counts the remaining attempts down. The funds remain recoverable
  with the recovery phrase, and only with it.
- **The recovery phrase cannot be recorded.** While it is on screen, screen
  recording and mirroring of the app are blocked, and a screenshot triggers
  an immediate warning to delete it.
- **An imported private key is swept, not kept.** The key is used once to sign
  a transaction that moves its coins to this wallet's own address, then zeroed.
  A pasted key is cleared from the clipboard and only its last four characters
  are shown. The fee on the signed transaction must equal the one reviewed.
- **The bitcoin balance covers one address.** The wallet reads the BIP-84
  address at index 0 — the one it shows under Receive — not the whole account
  xpub. Coins sent to another index derived from the same phrase are still
  yours and still recoverable from the phrase, but they are not counted in the
  figure this app shows.

## Layout

```
app/                      expo-router routes
  index.tsx               entry gate: onboarding / unlock / wallet
  (onboarding)/           welcome, create, backup, verify, passcode, restore, unlock
  (wallet)/               tabs: portfolio, swap, more (menu); settings under the menu
  coin/[symbol].tsx       asset detail
  send/[symbol].tsx       transfer: compose, review the real fee, sign, broadcast
  receive/[symbol].tsx    QR + address, with an asset picker
  history.tsx             activity across every asset
  assets.tsx              every supported asset
  bitcoin/                bitcoin settings, private-key sweep
  support.tsx             help: search, answers, no chat
src/
  theme/                  design tokens read out of the Figma file
  components/             Button, Card, CoinRow, CoinIcon, TextField, …
  motion/                 Reduce-Motion-aware entrances, press feedback, placeholders
  wallet/                 mnemonic, derivation, keystore, chain, erc20, bitcoin, context
```

## Design fidelity

Built from Figma file `YNkaMjKBBi046LgXOj3VIJ`, section
*orange-2.0 Update 8-29-2024*. Colours, type scale, radii and spacing are read
from the file's variables and node properties — see the `figma:` comments in
`src/theme/index.ts`.

Both brand marks are the real artwork, machine-traced. `NinjaLogo` is the mark
on its black disc; `NinjaWordmark` is the full lockup with the drawn wordmark —
use it rather than pairing the mark with a text label, since "Ninja Wallet" is
drawn type, not a system font.

`src/components/NinjaLogo.tsx` and `NinjaWordmark.tsx` are **generated**. Edit
the PNGs, not the path data:

```bash
pip install pillow numpy potracer
python3 scripts/trace-logo.py           # regenerate both components
python3 scripts/trace-logo.py --check   # fail if they are out of sync
python3 scripts/make-icons.py           # regenerate launcher/splash/favicon assets
```

Positioning note: the mark is centred on its **white block** — the wallet and
banknotes — not on all of its ink. The eye centres a mark on its visual mass,
so the orange swoosh and the sparkles count as overhang. Two other rules were
tried and rejected: the full ink bounding box and the artwork's smallest
enclosing circle both let those outliers drag the wallet off centre inside the
disc. `trace-logo.py` also asserts the ink clears the disc edge, so new artwork
fails loudly rather than getting silently clipped, and `make-icons.py` anchors
the launcher icons the same way so they cannot drift from the in-app logo.

Coin icons are constructed rather than exported, since the network policy also
blocks the Figma icon assets: Bitcoin and Tether are typographic (₿, ₮),
Ethereum, Binance and Solana are polygons, Cardano is its generated dot
lattice, USDC its dollar glyph. A symbol with no mark falls back to a branded
monogram — that fallback is a placeholder, not a design, so add the geometry in
`CoinIcon.tsx` when a new asset starts being listed.

Referrals, device sync, and the in-app support chat are the remaining design
screens that are not built. The chat is deliberate: there is no support desk behind this build,
and a chat box that goes nowhere is worst at exactly the moment someone is
panicking about funds. `app/support.tsx` answers those questions directly
instead, and says plainly that anyone contacting you as "Ninja Wallet support"
is an impostor.

Staking is informational for the same kind of reason. Every route sends funds
into someone else's contract or custody, this build is unaudited, and the
design's headline yields are numbers no honest build can quote without a live
source — so it explains the trade-offs and hands off rather than printing an
APR someone might act on.
