# App Store release checklist – Ninja Wallet

What the app already does for review, and what only the account holder can
decide or fill in. Nothing here is submitted automatically.

## Already in the app

| Requirement | Where |
| --- | --- |
| Privacy policy reachable in the app | Settings › Privacy (`app/privacy.tsx`) |
| Privacy policy text for the listing | `docs/privacy-policy.md` – host it and use its URL |
| Camera purpose string | `app.json` › expo-camera plugin |
| Face ID purpose string | `app.json` › expo-local-authentication / expo-secure-store |
| Launches on iOS 27 (scene lifecycle) | `app.json` › expo-build-properties `enableSceneSupport` |
| No account, so no account-deletion flow needed | Erasing the wallet removes everything it stored |
| No developer-facing messages shown to users | Swap shows a plain notice when it is not configured |
| Recovery phrase protected on screen | Screen recording blocked, screenshot warning (`src/security`) |
| Passcode brute force slowed | Waits after 5 wrong attempts, kept across restarts |
| App-switcher snapshot hidden | `src/components/PrivacyShield.tsx` |

## Decisions and fields only you can fill in

1. **Developer account type (Guideline 3.1.5(b)).** Apps that store
   cryptocurrency must be published by a developer enrolled as an
   **organization**, not an individual. Internal TestFlight works either way;
   the App Store and external TestFlight do not.
2. **Export compliance.** The app encrypts the recovery phrase with scrypt and
   AES (via ethers) and uses HTTPS. Answer the encryption questions in App
   Store Connect yourself; this repository deliberately does not pre-set
   `ITSAppUsesNonExemptEncryption`.
3. **App Privacy ("nutrition label").** The app sends nothing to the
   developer. Third-party services see wallet addresses and IP addresses (see
   the privacy policy). Choose the answers in App Store Connect with that in
   mind; "Data Not Collected" describes the developer's side.
4. **Age rating.** Answer the questionnaire; the privacy policy states the app
   is not intended for anyone under 18.
5. **Support URL and privacy policy URL.** Both must be public web pages.
6. **Network default.** Decided: the app starts on Ethereum. The Sepolia
   test network stays available under Settings › Network.
7. **Swap.** Works without any key, through the KyberSwap aggregator.
8. **Fiat purchases.** "Buy" and "Sell" open Transak in the browser. Check
   that this is allowed in every country you release in.
9. **Screenshots and description.** Required sizes for the iPhone 6.9" class.
   Do not claim audits or "military-grade" security that has not been
   independently verified.

## Still open before real money

- **Independent security audit** of key handling and signing. The reviews
  done so far are the developer's own (automated tests and code review), not
  a third-party audit.
- **Test on a real device** of every flow with small amounts on mainnet.

## Operator fee on swaps

Off by default. To earn on swaps, set both `EXPO_PUBLIC_SWAP_FEE_RECIPIENT`
(an address you control) and `EXPO_PUBLIC_SWAP_FEE_BPS` (1–100) as EAS
environment variables for the production build. The quote then shows a
"Ninja Wallet fee" row before anything is signed. Before turning it on:
mention the fee in the App Store description and the terms, and check with a
tax adviser how this income is treated where you live. Plain sends carry no
app fee; only the network fee applies. Decided by the owner: no fee on
sending, for any coin.

## Ready-made material

- `docs/app-store-listing.md` – draft name, description, keywords, review notes.
- `docs/store-screenshots/` – six screenshots at 1320 × 2868 (iPhone 6.9"),
  rendered from the app's own code with sample balances. They have no status
  bar; replace them with captures from a real iPhone if you prefer.
- German versions of all of the above: the German section of
  `docs/app-store-listing.md`, `docs/store-screenshots/de/`,
  `docs/site/privacy.de.html` and `docs/site/support.de.html` (put the support
  email into `docs/support.de.md` as well).
- `docs/site/privacy.html` and `docs/site/support.html` – pages to host
  anywhere public; their addresses are the privacy and support URLs. Put your
  support email into `docs/support.md` first, then run
  `node scripts/build-site.js`.
