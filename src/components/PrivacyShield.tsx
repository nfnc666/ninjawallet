import React, { useEffect, useState } from 'react';
import { Animated, AppState, StyleSheet, type AppStateStatus } from 'react-native';

import { NinjaLogo } from './NinjaLogo';
import { durations } from '@/motion';
import { colors } from '@/theme';

/**
 * Covers the whole app whenever it is not in the foreground.
 *
 * The system photographs an app as it leaves the screen and shows that picture
 * in the app switcher. Without a cover, that picture is whatever was open:
 * balances, addresses, or the recovery phrase on the backup screen. It appears
 * the moment the app goes inactive — instantly, since the snapshot will not
 * wait for a fade — and fades away on return.
 */
export function PrivacyShield() {
  const [covered, setCovered] = useState(AppState.currentState !== 'active');
  const [opacity] = useState(() => new Animated.Value(AppState.currentState !== 'active' ? 1 : 0));

  useEffect(() => {
    const onChange = (next: AppStateStatus) => {
      if (next === 'active') {
        Animated.timing(opacity, {
          toValue: 0,
          duration: durations.base,
          useNativeDriver: true,
        }).start(({ finished }) => {
          if (finished) setCovered(false);
        });
      } else {
        opacity.stopAnimation();
        opacity.setValue(1);
        setCovered(true);
      }
    };

    const subscription = AppState.addEventListener('change', onChange);
    return () => subscription.remove();
  }, [opacity]);

  if (!covered) return null;

  return (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.cover, { opacity }]}
    >
      <NinjaLogo size={96} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  cover: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
    zIndex: 1000,
    elevation: 1000,
  },
});
