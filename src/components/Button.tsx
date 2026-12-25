import React from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  View,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import { PressableScale } from '@/motion';
import { hapticTap } from '@/motion/haptics';
import { colors, layout, radius, typography } from '@/theme';

export type ButtonVariant = 'primary' | 'light' | 'glass' | 'ghost' | 'danger';

interface ButtonProps extends Omit<PressableProps, 'style' | 'children'> {
  label: string;
  /**
   * `primary` is the violet-to-orange gradient CTA, `light` the white pill from
   * the welcome screen, `glass` its translucent sibling, `ghost` a plain row.
   */
  variant?: ButtonVariant;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
  /** Rendered to the left of the label — an icon, usually. */
  leading?: React.ReactNode;
}

/** figma: 62pt tall, fully rounded (radius 100), centred 16pt Inter Medium. */
export function Button({
  label,
  variant = 'primary',
  loading = false,
  disabled,
  style,
  leading,
  onPress,
  ...rest
}: ButtonProps) {
  const isDisabled = disabled === true || loading;
  // A disabled primary is a flat neutral pill, not a faded gradient: the
  // gradient at half opacity read as a muddy brown rather than "not yet".
  // While loading it keeps its gradient, since the action is under way.
  const inert = disabled === true && !loading;
  const labelColor =
    inert && variant === 'primary'
      ? colors.textMuted
      : variant === 'light'
        ? colors.textInverse
        : variant === 'danger'
          ? colors.negative
          : colors.text;

  const content = (
    <View style={styles.content}>
      {loading ? (
        <ActivityIndicator color={labelColor} />
      ) : (
        <>
          {leading}
          <Text style={[styles.label, { color: labelColor }]}>
            {label}
          </Text>
        </>
      )}
    </View>
  );

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      style={[
        styles.base,
        variant === 'light' && styles.light,
        variant === 'glass' && styles.glass,
        variant === 'ghost' && styles.ghost,
        variant === 'danger' && styles.danger,
        inert && variant === 'primary' ? styles.inertPrimary : isDisabled && styles.disabled,
        style,
      ]}
      onPress={(event) => {
        hapticTap();
        onPress?.(event);
      }}
      {...rest}
    >
      {variant === 'primary' && !inert ? (
        <LinearGradient
          colors={['#8723A5', '#C14C2C']}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      {content}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: layout.buttonHeight,
    borderRadius: radius.pill,
    overflow: 'hidden',
    justifyContent: 'center',
  },
  light: {
    backgroundColor: colors.text,
  },
  glass: {
    backgroundColor: colors.glass,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  ghost: {
    backgroundColor: colors.surface,
  },
  danger: {
    backgroundColor: 'rgba(255, 69, 58, 0.10)',
    borderWidth: 1,
    borderColor: 'rgba(255, 69, 58, 0.35)',
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  label: {
    ...typography.body,
    flexShrink: 1,
    fontWeight: '600',
    textAlign: 'center',
  },
  disabled: {
    opacity: 0.45,
  },
  inertPrimary: {
    backgroundColor: colors.surface,
  },
});
