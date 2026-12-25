import { guardTarget } from '../lockGuard';

describe('guardTarget', () => {
  it('leaves an unlocked wallet wherever it is', () => {
    expect(guardTarget('unlocked', ['(wallet)'])).toBeNull();
    expect(guardTarget('unlocked', ['security'])).toBeNull();
    expect(guardTarget('unlocked', ['send', '[symbol]'])).toBeNull();
  });

  it('moves an unlocked wallet off the onboarding screens', () => {
    // A wallet that was just created must not be left on the welcome screen,
    // which would offer to create another one over it.
    expect(guardTarget('unlocked', ['(onboarding)', 'welcome'])).toBe('/(wallet)');
    expect(guardTarget('unlocked', ['(onboarding)', 'passcode'])).toBe('/(wallet)');
    expect(guardTarget('unlocked', ['(onboarding)', 'unlock'])).toBe('/(wallet)');
  });

  it('pulls a locked wallet off a screen pushed above the tabs', () => {
    // The security screen can be showing the recovery phrase. An auto-lock
    // that leaves it on screen has locked nothing.
    expect(guardTarget('locked', ['security'])).toBe('/(onboarding)/unlock');
    expect(guardTarget('locked', ['coin', '[symbol]'])).toBe('/(onboarding)/unlock');
    expect(guardTarget('locked', ['send', '[symbol]'])).toBe('/(onboarding)/unlock');
    expect(guardTarget('locked', ['scan'])).toBe('/(onboarding)/unlock');
  });

  it('pulls a locked wallet out of the tabs too', () => {
    expect(guardTarget('locked', ['(wallet)'])).toBe('/(onboarding)/unlock');
    expect(guardTarget('locked', ['(wallet)', 'settings'])).toBe('/(onboarding)/unlock');
  });

  it('does not redirect the unlock screen to itself', () => {
    expect(guardTarget('locked', ['(onboarding)', 'unlock'])).toBeNull();
  });

  it.each(['intro', 'welcome', 'create', 'restore', 'backup', 'verify', 'passcode'])(
    'keeps a locked wallet out of the %s screen even via a deep link',
    (route) => {
      expect(guardTarget('locked', ['(onboarding)', route])).toBe('/(onboarding)/unlock');
    },
  );

  it('leaves the unlock screen when the device no longer has a wallet', () => {
    expect(guardTarget('no-wallet', ['(onboarding)', 'unlock'])).toBe('/(onboarding)/welcome');
  });

  it('leaves the entry gate alone, which routes by itself', () => {
    expect(guardTarget('locked', [])).toBeNull();
    expect(guardTarget('no-wallet', [])).toBeNull();
    expect(guardTarget('loading', [])).toBeNull();
    expect(guardTarget('error', [])).toBeNull();
  });

  it('sends an erased wallet to onboarding from anywhere', () => {
    expect(guardTarget('no-wallet', ['(wallet)'])).toBe('/(onboarding)/welcome');
    expect(guardTarget('no-wallet', ['security'])).toBe('/(onboarding)/welcome');
    expect(guardTarget('no-wallet', ['(onboarding)', 'create'])).toBeNull();
  });

  it('hands a storage failure back to the gate, which explains it', () => {
    expect(guardTarget('error', ['(wallet)'])).toBe('/');
    expect(guardTarget('loading', ['coin', '[symbol]'])).toBe('/');
  });
});
