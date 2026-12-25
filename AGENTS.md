# Ninja Wallet – notes for coding agents

This file is for any agent working on this repository (Codex, Claude, others).
It says where the work stands and which rules keep two agents from undoing
each other. Keep it short and current; change it in the same commit as the
thing it describes.

## Where the work is

- Active branch: `claude/ninjawallet-bitcoin-erc20`. It contains everything
  from `codex/ninjawallet-testflight` and `main`. Start from it, not from an
  older branch, or the newer work is lost in the merge.
- Do not force-push and do not rewrite history on a branch another agent uses.
  If a push is rejected, fetch and merge.
- TestFlight builds come from `.eas/workflows/testflight.yml`. Start a build
  with the full 40-character commit SHA; a branch name can pick a stale commit.
  The owner decides when a build is started.

## Before every commit

```
npx tsc --noEmit && npx eslint . && npx jest
```

All three must pass. Do not disable or skip a test to get there. A new rule
counts as tested only after it was broken on purpose once and its test failed.

## Text and languages

The app is in English and German. Every sentence a person can see goes through
`t()` from `@/i18n`, written in English at the place it is used:

```tsx
<Text>{t('Send {symbol}', { symbol })}</Text>
```

- Text in a constant created outside a component is marked with `msg()` and
  passed through `t()` where it is shown.
- Whole sentences only. Do not glue fragments together or pass a word like
  "attempts" as a value: other languages order and inflect differently.
- Each new sentence needs its German entry in `src/i18n/de.ts`.
  `src/i18n/__tests__/i18n.test.ts` fails for a sentence without one and for
  an entry no code uses; `app/__tests__/screens.test.tsx` renders every screen
  and fails for text that bypasses `t()`.
- Coin, token and network names are not translated.
- Numbers and dates: `formatFiat`, `formatNumber`, `decimalMark`, `dateLocale`.
  Never turn a displayed amount back into a number; a German amount has a
  comma in it.

## Security rules that are easy to break

- Keys and the recovery phrase never leave the device and are never logged.
- No secrets, keys or tokens in the repository.
- A swap is only shown after its transaction has been decoded and checked in
  `src/wallet/swap.ts` (router, tokens, amount, recipient, minimum, fee). Do
  not relax those checks or the pinned router address.
- Every external host the app contacts must be listed in
  `src/legal/privacy.ts`; a test enforces it.
- The app has had no independent security audit. No text may claim one.

## Decided by the owner

- No server: no referrals, messages or sync.
- Staking is an information page. No dapp browser.
- The app starts on Ethereum; the Sepolia testnet stays in the network picker.
- No app fee on sending. A swap fee of at most 1% exists and is off unless
  configured (`EXPO_PUBLIC_SWAP_FEE_RECIPIENT`, `EXPO_PUBLIC_SWAP_FEE_BPS`).
