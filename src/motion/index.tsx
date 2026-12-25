import React, { useEffect, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Pressable,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { t } from '@/i18n';

/**
 * Motion for the app, in one place.
 *
 * Built on React Native's own Animated rather than a native animation library:
 * nothing here needs one, and a dependency with native code would be one more
 * thing between this wallet and a build that starts. Everything that can run
 * on the native driver does, so a busy JavaScript thread — scrypt during
 * unlock, say — does not stall it.
 *
 * Every piece honours the system's Reduce Motion setting. Movement is dropped
 * and what remains is at most a fade, because for some people the alternative
 * is nausea, not a matter of taste.
 *
 * One rule the screens follow: a number is never animated through values it
 * does not have. A balance counting up from zero shows, for half a second,
 * amounts the wallet does not hold. Balances fade in; they do not count.
 */

export const durations = {
  /** Feedback on a touch. */
  quick: 120,
  /** An element arriving. */
  base: 260,
  /** A larger surface arriving, or a line being drawn. */
  slow: 700,
} as const;

/** Decelerating: things arrive quickly and settle. */
export const easeOut = Easing.out(Easing.cubic);

/**
 * One Animated.Value for the life of a component. Held in state rather than a
 * ref so it can be read during render, which is where style props need it.
 */
function useAnimatedValue(initial: number): Animated.Value {
  const [value] = useState(() => new Animated.Value(initial));
  return value;
}

/** How far apart list items start, and where the stagger stops growing. */
const STAGGER_MS = 55;
const STAGGER_CAP = 8;

/** Delay for the `index`-th item of a staggered list. */
export function staggerDelay(index: number, base = 0): number {
  return base + Math.min(Math.max(index, 0), STAGGER_CAP) * STAGGER_MS;
}

/** True when the system asks apps to avoid movement. */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (!cancelled) setReduced(value);
      })
      .catch(() => {
        // Unknown is treated as "no preference".
      });

    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => {
      cancelled = true;
      subscription.remove();
    };
  }, []);

  return reduced;
}

interface RiseProps {
  children: React.ReactNode;
  /** Milliseconds to wait before starting. */
  delay?: number;
  /** How far below its place the element starts, in points. */
  distance?: number;
  style?: StyleProp<ViewStyle>;
}

/** An element arriving: fades in while rising a few points into place. */
export function Rise({ children, delay = 0, distance = 14, style }: RiseProps) {
  const reduced = useReducedMotion();
  const progress = useAnimatedValue(0);

  useEffect(() => {
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: durations.base,
      delay,
      easing: easeOut,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [progress, delay]);

  return (
    <Animated.View
      style={[
        style,
        {
          opacity: progress,
          transform: [
            {
              translateY: reduced
                ? 0
                : progress.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] }),
            },
          ],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

interface PopProps {
  children: React.ReactNode;
  delay?: number;
  style?: StyleProp<ViewStyle>;
}

/** A confirmation landing: springs up from slightly small. */
export function Pop({ children, delay = 0, style }: PopProps) {
  const reduced = useReducedMotion();
  const opacity = useAnimatedValue(0);
  const scale = useAnimatedValue(0.6);

  useEffect(() => {
    const animation = Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: durations.base,
        delay,
        useNativeDriver: true,
      }),
      Animated.spring(scale, {
        toValue: 1,
        delay,
        friction: 5,
        tension: 140,
        useNativeDriver: true,
      }),
    ]);
    animation.start();
    return () => animation.stop();
  }, [opacity, scale, delay]);

  return (
    <Animated.View style={[style, { opacity, transform: [{ scale: reduced ? 1 : scale }] }]}>
      {children}
    </Animated.View>
  );
}

interface PressableScaleProps extends Omit<PressableProps, 'style'> {
  style?: StyleProp<ViewStyle>;
  /** Scale while held. */
  pressedScale?: number;
  children: React.ReactNode;
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/**
 * A pressable that gives under the finger and springs back.
 *
 * One element, not a pressable wrapped around an animated view: the style a
 * caller passes — `flex: 1` in a row of buttons, say — has to land on the
 * element the parent lays out, or the row stops sharing its width.
 */
export function PressableScale({
  style,
  pressedScale = 0.97,
  onPressIn,
  onPressOut,
  children,
  ...rest
}: PressableScaleProps) {
  const reduced = useReducedMotion();
  const scale = useAnimatedValue(1);

  const to = (value: number) =>
    Animated.spring(scale, {
      toValue: value,
      friction: 7,
      tension: 300,
      useNativeDriver: true,
    }).start();

  return (
    <AnimatedPressable
      onPressIn={(event) => {
        if (!reduced) to(pressedScale);
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        if (!reduced) to(1);
        onPressOut?.(event);
      }}
      style={[style, { transform: [{ scale }] }]}
      {...rest}
    >
      {children}
    </AnimatedPressable>
  );
}

interface SkeletonProps {
  width: number | `${number}%`;
  height: number;
  radius?: number;
  style?: StyleProp<ViewStyle>;
}

/**
 * A placeholder for something still loading.
 *
 * It has the shape of what is coming and breathes so it reads as "working",
 * not "empty". It is never a number: a loading balance is a grey bar, not a
 * zero and not a guess.
 */
export function Skeleton({ width, height, radius = 8, style }: SkeletonProps) {
  const reduced = useReducedMotion();
  const pulse = useAnimatedValue(0.35);

  useEffect(() => {
    if (reduced) return;
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.8, duration: 800, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.35, duration: 800, useNativeDriver: true }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [pulse, reduced]);

  return (
    <Animated.View
      accessibilityLabel={t('Loading')}
      style={[
        {
          width,
          height,
          borderRadius: radius,
          backgroundColor: 'rgba(255,255,255,0.14)',
          opacity: pulse,
        },
        style,
      ]}
    />
  );
}

interface ShakeProps {
  children: React.ReactNode;
  /** Shakes once each time this changes to a new non-zero value. */
  trigger: number;
  style?: StyleProp<ViewStyle>;
}

/** The sideways "no" of a rejected entry, such as a wrong passcode. */
export function Shake({ children, trigger, style }: ShakeProps) {
  const reduced = useReducedMotion();
  const offset = useAnimatedValue(0);

  useEffect(() => {
    if (trigger === 0 || reduced) return;
    const step = (toValue: number) =>
      Animated.timing(offset, { toValue, duration: 55, useNativeDriver: true });
    const animation = Animated.sequence([step(-9), step(9), step(-6), step(6), step(-3), step(0)]);
    animation.start();
    return () => animation.stop();
  }, [trigger, reduced, offset]);

  return (
    <Animated.View style={[style, { transform: [{ translateX: offset }] }]}>
      {children}
    </Animated.View>
  );
}

/**
 * A value running 0 → 1 once, for drawing things in. Not on the native driver,
 * because it is meant for props the native driver cannot animate (SVG strokes).
 * With Reduce Motion it starts at 1.
 */
export function useDrawIn(key: unknown, duration: number = durations.slow): Animated.Value {
  const reduced = useReducedMotion();
  const progress = useAnimatedValue(0);

  useEffect(() => {
    if (reduced) {
      progress.setValue(1);
      return;
    }
    progress.setValue(0);
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration,
      easing: Easing.inOut(Easing.cubic),
      useNativeDriver: false,
    });
    animation.start();
    return () => animation.stop();
  }, [key, reduced, duration, progress]);

  return progress;
}

/**
 * A value looping 0 → 1 forever, on the native driver. Stays at 0 with Reduce
 * Motion, so whatever it drives simply holds still.
 */
export function useLoop(duration: number): Animated.Value {
  const reduced = useReducedMotion();
  const progress = useAnimatedValue(0);

  useEffect(() => {
    if (reduced) {
      progress.setValue(0);
      return;
    }
    const animation = Animated.loop(
      Animated.timing(progress, {
        toValue: 1,
        duration,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    animation.start();
    return () => animation.stop();
  }, [duration, reduced, progress]);

  return progress;
}
