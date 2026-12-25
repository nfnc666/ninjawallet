import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { CoinIcon } from './CoinIcon';
import { PressableScale } from '@/motion';
import { colors, radius, spacing, typography } from '@/theme';
import { formatNumber } from '@/i18n';

interface CoinRowProps {
  symbol: string;
  name: string;
  /** Balance line under the name, already formatted, e.g. "0.6789 BTC". */
  balance?: string;
  /** Right-hand value line, e.g. "$699". */
  value?: string;
  /** Percentage change; positive renders teal with an up arrow. */
  changePercent?: number;
  /**
   * Market price with its 24-hour move, shown under the name in place of the
   * balance; the balance then moves under the value on the right.
   */
  price?: string;
  priceChangePercent?: number | null;
  /** Shown instead of the value when the asset is not fully supported yet. */
  note?: string;
  onPress?: () => void;
}

/**
 * figma (249:1415): 40pt icon, 10pt gap, name 16pt white over a 14pt
 * #8A8F9E balance, right column with change over value.
 */
export function CoinRow({
  symbol,
  name,
  balance,
  value,
  changePercent,
  price,
  priceChangePercent,
  note,
  onPress,
}: CoinRowProps) {
  const isPositive = (changePercent ?? 0) >= 0;

  return (
    <PressableScale
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={`${name}${balance ? `, ${balance}` : ''}`}
      disabled={onPress === undefined}
      onPress={onPress}
      pressedScale={0.98}
      style={styles.row}
    >
      <CoinIcon symbol={symbol} />

      <View style={styles.text}>
        <View style={styles.left}>
          <Text style={styles.name}>{name}</Text>
          {price !== undefined ? (
            <View style={styles.priceLine}>
              <Text style={styles.balance}>{price}</Text>
              {priceChangePercent !== undefined && priceChangePercent !== null ? (
                <Text
                  style={[
                    styles.change,
                    { color: priceChangePercent >= 0 ? colors.positive : colors.negative },
                  ]}
                >
                  {priceChangePercent >= 0 ? '+' : '−'}
                  {formatNumber(Math.abs(priceChangePercent))}%
                </Text>
              ) : null}
            </View>
          ) : balance ? (
            <Text style={styles.balance}>{balance}</Text>
          ) : null}
        </View>

        <View style={styles.right}>
          {changePercent !== undefined ? (
            <Text style={[styles.change, { color: isPositive ? colors.positive : colors.negative }]}>
              {isPositive ? '↑' : '↓'} {formatNumber(Math.abs(changePercent))}%
            </Text>
          ) : null}
          {value ? <Text style={styles.value}>{value}</Text> : null}
          {price !== undefined && balance ? <Text style={styles.balance}>{balance}</Text> : null}
          {note ? <Text style={styles.note}>{note}</Text> : null}
        </View>
      </View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
  },
  pressed: {
    backgroundColor: colors.surfacePressed,
  },
  text: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  left: {
    gap: 2,
    flexShrink: 1,
  },
  right: {
    gap: 2,
    alignItems: 'flex-end',
    flexShrink: 0,
  },
  priceLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  name: {
    ...typography.body,
    color: colors.text,
  },
  balance: {
    ...typography.bodySmall,
    color: colors.textMuted,
  },
  change: {
    ...typography.bodySmall,
  },
  value: {
    ...typography.bodySmall,
    color: colors.text,
    textAlign: 'right',
  },
  note: {
    ...typography.caption,
    color: colors.textMuted,
    textAlign: 'right',
  },
});
