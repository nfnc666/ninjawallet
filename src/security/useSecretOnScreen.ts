import { useEffect, useId } from 'react';
import { Alert } from 'react-native';
import * as ScreenCapture from 'expo-screen-capture';

/**
 * Each screen needs its own key so that closing one screen does not lift
 * another screen's protection during a navigation transition.
 */
export function useSecretOnScreen(visible: boolean): void {
  const key = useId();
  useEffect(() => {
    if (!visible) return;

    ScreenCapture.preventScreenCaptureAsync(key).catch(() => undefined);
    let subscription: { remove: () => void } | null = null;
    try {
      subscription = ScreenCapture.addScreenshotListener(() => {
        Alert.alert(
          'Screenshot taken',
          'Your screenshot may contain recovery words. Delete the screenshot from your ' +
            'photos and Recently Deleted.',
        );
      });
    } catch {
      subscription = null;
    }

    return () => {
      subscription?.remove();
      ScreenCapture.allowScreenCaptureAsync(key).catch(() => undefined);
    };
  }, [visible, key]);
}
