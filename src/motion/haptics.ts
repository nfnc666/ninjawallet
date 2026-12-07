import * as Haptics from 'expo-haptics';

/**
 * Touch feedback. Every call is best effort: a device without a haptic
 * engine, or with system haptics off, simply stays still.
 */
const quiet = (work: Promise<unknown>) => {
  work.catch(() => undefined);
};

/** A button was pressed. */
export function hapticTap(): void {
  quiet(Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light));
}

/** Something finished: a transaction was broadcast, a wallet was created. */
export function hapticSuccess(): void {
  quiet(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
}

/** Something was refused: a wrong passcode, a rejected address. */
export function hapticError(): void {
  quiet(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error));
}
