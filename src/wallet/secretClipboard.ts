import * as Clipboard from 'expo-clipboard';

/** How long a copied secret stays on the clipboard. */
export const SECRET_CLIPBOARD_MS = 60_000;

let pending: ReturnType<typeof setTimeout> | null = null;

/**
 * Copies a secret and empties the clipboard again after a minute, so a
 * recovery phrase pasted once does not sit there for every app that reads the
 * clipboard later. The timer is not tied to a screen: leaving the screen does
 * not cancel it.
 *
 * It cannot reach a copy the system already synced to another device or kept
 * in a clipboard-history app; the warning before copying says so.
 */
export async function copySecret(text: string, ms: number = SECRET_CLIPBOARD_MS): Promise<void> {
  await Clipboard.setStringAsync(text);
  if (pending !== null) clearTimeout(pending);
  pending = setTimeout(() => {
    pending = null;
    Clipboard.setStringAsync('').catch(() => undefined);
  }, ms);
}
