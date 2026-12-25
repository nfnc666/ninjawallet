import React, { useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams } from 'expo-router';

import { Button, Card, CoinIcon, ScreenBackground, ScreenHeader } from '@/components';
import { Rise } from '@/motion';
import { findCurrency } from '@/wallet/currency';
import {
  buildRampUrl,
  parseRampAmount,
  rampAvailability,
  rampEstimate,
  type RampSide,
} from '@/wallet/onramp';
import { shortenAddress } from '@/wallet/chain';
import { formatFiat, nativePriceSymbol } from '@/wallet/prices';
import { usePrices } from '@/wallet/usePrices';
import { useWallet } from '@/wallet/WalletContext';
import { colors, radius, spacing, typography } from '@/theme';
import { decimalMark, t } from '@/i18n';

/**
 * figma 249:2370 ("buy coins") and 249:2438 ("sell coins").
 *
 * Both sides hand off to a regulated ramp provider rather than pretending this
 * wallet can take a card payment: doing that for real means KYC, holding fiat,
 * and a money transmitter licence. The destination address is filled in for
 * you, because a mistyped address at this step cannot be undone.
 */
export default function BuyOrSell() {
  const { side } = useLocalSearchParams<{ side?: string }>();
  const [mode, setMode] = useState<RampSide>(side === 'sell' ? 'sell' : 'buy');
  const [input, setInput] = useState('');
  const { network, addresses, currency } = useWallet();

  const availability = rampAvailability(network);
  const verb = mode === 'buy' ? t('Buy') : t('Sell');
  const coin = network.currencySymbol;
  const fiat = findCurrency(currency) ?? { label: 'USD', symbol: '$' };

  const priceSymbol = nativePriceSymbol(network);
  const { prices } = usePrices(priceSymbol !== null ? [priceSymbol] : [], currency);
  const price = priceSymbol !== null ? prices[priceSymbol] : undefined;

  const amount = parseRampAmount(input);
  const estimate = amount !== null && price !== undefined ? rampEstimate(mode, amount, price) : null;
  // Buying, you type what you pay; selling, what you hand over.
  const payLabel = mode === 'buy' ? fiat.label : coin;
  const getLabel = mode === 'buy' ? coin : fiat.label;
  const estimateText =
    estimate === null
      ? '—'
      : mode === 'buy'
        ? `~${estimate.toFixed(7).replace(/0+$/, '').replace(/\.$/, '').replace('.', decimalMark())}`
        : `~${formatFiat(estimate, currency)}`;

  const open = () => {
    if (addresses === null) return;
    Linking.openURL(
      buildRampUrl({
        side: mode,
        network,
        address: addresses.evm,
        // The currency chosen in Settings, not a fixed one.
        fiatCurrency: currency.toUpperCase(),
        amount,
      }),
    );
  };

  return (
    <ScreenBackground glow>
      <ScreenHeader title={mode === 'buy' ? t('Buy {coin}', { coin }) : t('Sell {coin}', { coin })} />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.segment}>
          {(['buy', 'sell'] as const).map((option) => {
            const selected = option === mode;
            const label = option === 'buy' ? t('Buy') : t('Sell');
            return (
              <Pressable
                key={option}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                onPress={() => {
                  setMode(option);
                  // An amount in dollars is not an amount in coins.
                  setInput('');
                }}
                style={styles.segmentItem}
              >
                {selected ? (
                  <LinearGradient
                    colors={colors.gradientHero}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 0 }}
                    style={StyleSheet.absoluteFill}
                  />
                ) : null}
                <Text style={styles.segmentText}>{label}</Text>
              </Pressable>
            );
          })}
        </View>

        {!availability.available ? (
          <Card style={styles.notice}>
            <Ionicons name="information-circle-outline" size={20} color={colors.warning} />
            <Text style={styles.noticeText}>{availability.reason}</Text>
          </Card>
        ) : (
          <>
            <Rise>
              <Text style={styles.fieldLabel}>{mode === 'buy' ? t('I have') : t('I sell')}</Text>
              <Card style={styles.amountCard}>
                <View style={styles.badge}>
                  {mode === 'buy' ? (
                    <View style={styles.fiatIcon}>
                      <Text style={styles.fiatSymbol}>{fiat.symbol}</Text>
                    </View>
                  ) : (
                    <CoinIcon symbol={coin} size={36} />
                  )}
                  <Text style={styles.badgeText}>{payLabel}</Text>
                </View>
                <TextInput
                  value={input}
                  onChangeText={setInput}
                  placeholder="0"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="decimal-pad"
                  accessibilityLabel={t('Amount in {payLabel}', { payLabel })}
                  style={styles.amountInput}
                />
              </Card>

              <View style={styles.rateRow}>
                <View style={styles.rateLine} />
                <View style={styles.ratePill}>
                  <Text style={styles.rateText}>
                    {price !== undefined
                      ? `1 ${coin} = ${formatFiat(price, currency)}`
                      : t('Price unavailable')}
                  </Text>
                </View>
              </View>

              <Text style={styles.fieldLabel}>
                {mode === 'buy' ? t('I want {coin}', { coin }) : t('I get about')}
              </Text>
              <Card style={styles.amountCard}>
                <View style={styles.badge}>
                  {mode === 'buy' ? (
                    <CoinIcon symbol={coin} size={36} />
                  ) : (
                    <View style={styles.fiatIcon}>
                      <Text style={styles.fiatSymbol}>{fiat.symbol}</Text>
                    </View>
                  )}
                  <Text style={styles.badgeText}>{getLabel}</Text>
                </View>
                <Text style={styles.estimate} numberOfLines={1} adjustsFontSizeToFit>
                  {estimateText}
                </Text>
              </Card>
              <Text style={styles.estimateNote}>{t('At the spot price, before the provider’s fees and spread. They quote the final amount before you pay.')}</Text>
            </Rise>

            <Card style={styles.notice}>
              <Ionicons name="business-outline" size={20} color={colors.textMuted} />
              <Text style={styles.noticeText}>
                {mode === 'buy'
                  ? t('The purchase happens at a licensed provider, not in this app. They handle payment and identity checks, then send the coins straight to your address.')
                  : t('The sale happens at a licensed provider. You send them coins from this wallet and they pay out to your bank — this app never holds your funds.')}
              </Text>
            </Card>

            {addresses !== null ? (
              <Card style={styles.addressCard}>
                <Text style={styles.addressLabel}>
                  {mode === 'buy' ? t('Coins will arrive at') : t('Selling from')}
                </Text>
                <Text style={styles.address}>{shortenAddress(addresses.evm, 12, 10)}</Text>
                <Text style={styles.addressNote}>{t('Filled in for you — check it matches before you pay.')}</Text>
              </Card>
            ) : null}

            <Card style={styles.notice}>
              <Ionicons name="shield-checkmark-outline" size={20} color={colors.positive} />
              <Text style={styles.noticeText}>{t('Your recovery phrase never leaves this device and is never shared with the provider. No legitimate provider will ever ask for it.')}</Text>
            </Card>
          </>
        )}
      </ScrollView>

      <View style={styles.footer}>
        <Button
          label={verb}
          disabled={!availability.available || addresses === null}
          onPress={open}
        />
      </View>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.lg, paddingBottom: spacing.xxl },
  segment: {
    flexDirection: 'row',
    height: 62,
    padding: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
  },
  segmentItem: {
    flex: 1,
    borderRadius: radius.pill,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentText: { ...typography.body, color: colors.text },
  fieldLabel: {
    ...typography.bodySmall,
    color: colors.textMuted,
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },
  amountCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 92,
    paddingHorizontal: spacing.lg,
  },
  badge: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  badgeText: { ...typography.bodySmall, color: colors.text },
  fiatIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.gradient[0],
    alignItems: 'center',
    justifyContent: 'center',
  },
  fiatSymbol: { ...typography.body, color: colors.text, fontWeight: '700' },
  amountInput: {
    ...typography.headline,
    flex: 1,
    minWidth: 0,
    textAlign: 'right',
    color: colors.text,
    padding: 0,
  },
  estimate: { ...typography.headline, flex: 1, textAlign: 'right', color: colors.text },
  estimateNote: { ...typography.caption, color: colors.textMuted, marginTop: spacing.sm },
  rateRow: { marginTop: spacing.lg, alignItems: 'center', justifyContent: 'center' },
  rateLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
  },
  ratePill: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.text,
  },
  rateText: { ...typography.caption, color: colors.textInverse, fontWeight: '700' },
  notice: { flexDirection: 'row', gap: spacing.md, padding: spacing.lg },
  noticeText: { ...typography.bodySmall, flex: 1, color: colors.textMuted },
  addressCard: { gap: spacing.xs, padding: spacing.lg },
  addressLabel: { ...typography.caption, color: colors.textMuted },
  address: { ...typography.body, color: colors.text },
  addressNote: { ...typography.caption, color: colors.warning },
  footer: { paddingVertical: spacing.xl },
});
