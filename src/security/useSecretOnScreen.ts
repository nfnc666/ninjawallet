import { useEffect } from 'react';
import { Alert } from 'react-native';
import * as ScreenCapture from 'expo-screen-capture';
import { t } from '@/i18n';

const KEY = 'ninjawallet.secret-on-screen';

/**
 * While a recovery phrase is visible: block screen recording and mirroring
 * of the app, and if a screenshot is taken anyway, say so straight away.
 *
 * iOS lets no app stop a screenshot outright, so the warning is the honest
 * part of this: a phrase in the photo library is one cloud sync away from
 * someone else. Everything here is best effort — a failure to arm it never
 * hides the phrase from its owner.
 */
export function useSecretOnScreen(visible: boolean): void {
  useEffect(() => {
    if (!visible) return;

    ScreenCapture.preventScreenCaptureAsync(KEY).catch(() => undefined);
    let subscription: { remove: () => void } | null = null;
    try {
      subscription = ScreenCapture.addScreenshotListener(() => {
        Alert.alert(
          t('Screenshot taken'),
          t('Your recovery phrase is now in your photos. Delete the screenshot, and from "Recently Deleted" too — anyone who sees it can take your funds.'),
        );
      });
    } catch {
      subscription = null;
    }

    return () => {
      subscription?.remove();
      ScreenCapture.allowScreenCaptureAsync(KEY).catch(() => undefined);
    };
  }, [visible]);
}
