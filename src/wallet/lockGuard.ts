import type { WalletStatus } from './WalletContext';

export type GuardTarget = '/(onboarding)/unlock' | '/(onboarding)/welcome' | '/(wallet)' | '/';

/**
 * Where the app has to be, given the wallet's state and where it currently is.
 *
 * The tab shell already bounces to the unlock screen when the session locks,
 * but only while it is the focused route. Every screen pushed on top of it —
 * a coin, a send form, the security screen with the recovery phrase revealed —
 * sits outside that shell, so an auto-lock used to leave it on screen with
 * everything it was showing. This decides for every route, not just the tabs.
 *
 * Returns null when the current route is allowed to stay.
 */
export function guardTarget(status: WalletStatus, segments: readonly string[]): GuardTarget | null {
  const [root] = segments;
  const atGate = root === undefined;
  const inOnboarding = root === '(onboarding)';
  const atUnlock = inOnboarding && segments[1] === 'unlock';

  switch (status) {
    case 'unlocked':
      // Onboarding is for a device without a wallet. Leaving an unlocked
      // wallet on the welcome screen would offer to create another one over
      // it, so it goes to the wallet instead.
      return inOnboarding ? '/(wallet)' : null;
    case 'locked':
      // The gate and the unlock screen are where a locked wallet belongs.
      return atGate || atUnlock ? null : '/(onboarding)/unlock';
    case 'no-wallet':
      return atGate || (inOnboarding && !atUnlock) ? null : '/(onboarding)/welcome';
    case 'loading':
    case 'error':
      // Both are the gate's to explain; nothing else should be showing.
      return atGate ? null : '/';
  }
}
