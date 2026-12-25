import React, { useState } from 'react';
import { KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';

import { Button, Card, CoinIcon, ScreenBackground, ScreenHeader } from '@/components';
import { Rise } from '@/motion';
import { findCurrency } from '@/wallet/currency';
import {
  buildRampUrl,
  parseRampAmount,
  rampAvailability,
  rampEstimate,
  rampProvider,
  type RampSide,
} from '@/wallet/onramp';
import { formatFiat, nativePriceSymbol } from '@/wallet/prices';
import { usePrices } from '@/wallet/usePrices';
import { useWallet } from '@/wallet/WalletContext';
import { colors, radius, spacing, typography } from '@/theme';

export default function BuyOrSell() {
  const { side } = useLocalSearchParams<{ side?: string }>();
  const [mode, setMode] = useState<RampSide>(side === 'sell' ? 'sell' : 'buy');
  const [input, setInput] = useState('');
  const [opening, setOpening] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { network, addresses, currency } = useWallet();

  const availability = rampAvailability(network);
  const provider = rampProvider();
  const verb = mode === 'buy' ? 'Buy' : 'Sell';
  const coin = network.currencySymbol;
  const fiat = findCurrency(currency) ?? { label: 'USD', symbol: '$' };

  const priceSymbol = nativePriceSymbol(network);
  const { prices, loading, refresh } = usePrices(priceSymbol !== null ? [priceSymbol] : [], currency);
  const price = priceSymbol !== null ? prices[priceSymbol] : undefined;

  const amount = parseRampAmount(input);
  const invalid = input.trim() !== '' && amount === null;
  const estimate = amount !== null && price !== undefined ? rampEstimate(mode, amount, price) : null;
  // Buying, you type what you pay; selling, what you hand over.
  const payLabel = mode === 'buy' ? fiat.label : coin;
  const getLabel = mode === 'buy' ? coin : fiat.label;
  const estimateText =
    estimate === null
      ? '—'
      : mode === 'buy'
        ? estimate < 0.0000001 ? '<0.0000001' : `~${estimate.toFixed(7).replace(/0+$/, '').replace(/\.$/, '')}`
        : `~${formatFiat(estimate, currency)}`;

  const copyAddress = async () => {
    if (addresses === null) return;
    setError(null);
    try {
      if (!await Clipboard.setStringAsync(addresses.evm)) throw new Error();
      setCopied(true);
    } catch {
      setCopied(false);
      setError('Could not copy. Select the address to copy it manually.');
    }
  };

  const open = async () => {
    if (addresses === null || !availability.available || invalid || opening) return;
    setError(null);
    setOpening(true);
    try {
      const url = buildRampUrl({
        side: mode,
        network,
        address: addresses.evm,
        fiatCurrency: currency.toUpperCase(),
        amount: amount === null ? null : input,
      });
      await Linking.openURL(url);
    } catch {
      setError('Could not open the provider. Check your browser and try again.');
    } finally {
      setOpening(false);
    }
  };

  return (
    <ScreenBackground glow>
      <ScreenHeader title={`${verb} ${coin}`} />

      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.segment}>
          {(['buy', 'sell'] as const).map((option) => {
            const selected = option === mode;
            const label = option === 'buy' ? 'Buy' : 'Sell';
            return (
              <Pressable
                key={option}
                accessibilityRole="radio"
                disabled={opening}
                accessibilityState={{ selected }}
                onPress={() => {
                  if (selected) return;
                  setCopied(false);
                  setError(null);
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
            <View style={styles.network}>
              <Ionicons name="globe-outline" color={colors.textMuted} size={18} />
              <Text style={styles.badgeText}>{coin} on {network.name}</Text>
            </View>
            <Rise>
              <Text style={styles.fieldLabel}>{mode === 'buy' ? 'Spend' : 'Sell'} · optional estimate</Text>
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
                  onChangeText={(value) => {
                    setInput(value);
                    setError(null);
                  }}
                  placeholder="0"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="decimal-pad"
                  accessibilityLabel={`Amount in ${payLabel}`}
                  style={styles.amountInput}
                />
              </Card>
              {invalid ? (
                <Text accessibilityRole="alert" style={styles.error}>
                  Use a positive amount with up to 16 characters, or clear the field.
                </Text>
              ) : null}

              <View style={styles.rateRow}>
                <View style={styles.rateLine} />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Refresh price"
                  hitSlop={8}
                  disabled={loading}
                  onPress={refresh}
                  style={styles.ratePill}
                >
                  <Text style={styles.rateText}>
                    {loading ? 'Updating price…' : price !== undefined
                      ? `1 ${coin} = ${formatFiat(price, currency)}`
                      : 'Price unavailable · Retry'}
                  </Text>
                </Pressable>
              </View>

              <Text style={styles.fieldLabel}>
                Estimated amount received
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
              <Text style={styles.estimateNote}>
                At the spot price, before the provider’s fees and spread.
              </Text>
            </Rise>

            <Card style={styles.notice}>
              <Ionicons name="business-outline" size={20} color={colors.textMuted} />
              <Text style={styles.noticeText}>
                {provider?.prefill
                  ? `Opening ${provider.host} shares your public wallet address and order details. `
                  : `On Transak, select ${coin} on ${network.name} and enter your amount. `}
                Check availability, fees and the final quote before you continue.
              </Text>
            </Card>

            {addresses !== null ? (
              <Card style={styles.addressCard}>
                <Text style={styles.addressLabel}>
                  {mode === 'buy' ? 'Your receiving address' : 'Your sending address'}
                </Text>
                <Text selectable style={styles.address}>{addresses.evm}</Text>
                {mode === 'buy' ? (
                  <Button
                    label={copied ? 'Address copied' : 'Copy address'}
                    variant="ghost"
                    onPress={copyAddress}
                  />
                ) : null}
                <Text style={styles.addressNote}>
                  {mode === 'buy'
                    ? 'Check the full receiving address at the provider before you pay.'
                    : 'Use the deposit address in your provider’s order. Check the network and amount before sending.'}
                </Text>
              </Card>
            ) : null}

            <Card style={styles.notice}>
              <Ionicons name="shield-checkmark-outline" size={20} color={colors.positive} />
              <Text style={styles.noticeText}>
                Never share your recovery phrase with a provider.
              </Text>
            </Card>
          </>
        )}
      </ScrollView>
      </KeyboardAvoidingView>
      <View style={styles.footer}>
        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        {availability.available ? (
          <Button
            label={provider?.prefill ? 'Open provider' : `${verb} on Transak`}
            leading={<Ionicons name="open-outline" size={18} color={colors.text} />}
            loading={opening}
            disabled={addresses === null || invalid}
            onPress={open}
          />
        ) : (
          <Button label="View networks" variant="ghost" onPress={() => router.push('/network')} />
        )}
      </View>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  network: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
  error: { ...typography.bodySmall, color: colors.warning, marginTop: spacing.sm },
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
  rateRow: { marginVertical: spacing.lg, alignItems: 'center', justifyContent: 'center' },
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
  addressCard: { gap: spacing.sm, padding: spacing.lg },
  addressLabel: { ...typography.caption, color: colors.textMuted },
  address: { ...typography.body, fontVariant: ['tabular-nums'], color: colors.text },
  addressNote: { ...typography.caption, color: colors.warning },
  footer: { paddingVertical: spacing.lg, gap: spacing.sm },
});
