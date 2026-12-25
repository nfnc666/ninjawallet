/**
 * Holds the recovery phrase while the user walks through create → back up →
 * verify → set passcode.
 *
 * Deliberately a module-level variable rather than a router param: params end
 * up in deep-link URLs, navigation state, and crash reports, and a recovery
 * phrase must not appear in any of them. Cleared the moment onboarding
 * finishes or is abandoned.
 */

type Stage = 'backup' | 'verified' | 'restore';
let draft: { phrase: string; stage: Stage } | null = null;

export function setDraftPhrase(phrase: string, stage: Stage = 'verified'): void {
  draft = { phrase, stage };
}

/** Returns the pending phrase, or null when onboarding is not in progress. */
export function getDraftPhrase(): string | null {
  return draft?.phrase ?? null;
}

/** A link to the passcode screen must not skip the backup check. */
export function getReadyDraft() {
  return draft?.stage === 'backup' ? null : draft;
}

export function clearDraftPhrase(): void {
  draft = null;
}
