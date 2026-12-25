import React, { useEffect, useMemo, useRef, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';

import { Button, Card, CoinIcon, ScreenBackground, ScreenHeader } from '@/components';
import {
  DEFAULT_SLIPPAGE_BPS,
  SLIPPAGE_OPTIONS,
  reviewSwap,
  submitSwapStep,
  SwapUnavailableError,
  fetchSwapQuote,
  formatTokenAmount,
  isSwapConfigured,
  needsApproval,
  parseTokenAmount,
  slippagePercent,
  type SwapReview,
} from '@/wallet/swap';
import { formatCoin } from '@/wallet/chain';
import { useBalance } from '@/wallet/useBalance';
import { useTokenBalances } from '@/wallet/useTokenBalances';
import { isNativeToken, networkSupportsSwap, tokensForNetwork, type Token } from '@/wallet/tokens';
import { Pop } from '@/motion';
import { useWallet } from '@/wallet/WalletContext';
import { colors, radius, spacing, typography } from '@/theme';

type Stage = 'compose' | 'pricing' | 'quoted' | 'approving' | 'swapping' | 'done';

/**
 * figma 249:845 ("swap") — from/to cards with the circular flip button between
 * them, extended with the parts a real swap needs: slippage, the token
 * allowance step, and the minimum output the trade actually guarantees.
 */
export default function Swap() {
  const { network, addresses } = useWallet();
  const { sell, request } = useLocalSearchParams<{ sell?: string; request?: string }>();
  const unsupported = !networkSupportsSwap(network.id);
  if (unsupported || !isSwapConfigured()) {
    return (
      <ScreenBackground glow>
        <ScreenHeader title="Swap" showBack={false} />
        <ScrollView contentContainerStyle={styles.done}>
          <Ionicons name="swap-horizontal" size={52} color={colors.text} />
          <Text style={styles.doneTitle}>Swaps unavailable</Text>
          <Text style={styles.doneBody}>
            {unsupported
              ? `${network.name} has no swap routes. Test coins have no market value.`
              : 'This version cannot request live swap quotes. You can still check prices in Markets.'}
          </Text>
          <Button
            label={unsupported ? 'View networks' : 'View markets'}
            variant="ghost"
            onPress={() => router.push(unsupported ? '/network' : '/market')}
          />
        </ScrollView>
      </ScreenBackground>
    );
  }

  // A tab can stay mounted across wallet, network and asset changes.
  return (
    <SwapForm
      key={`${network.id}:${addresses?.evm}:${sell}:${request}`}
      initialSell={sell}
    />
  );
}

function SwapForm({ initialSell }: { initialSell?: string }) {
  const { network, addresses, withPhrase, hideBalances } = useWallet();
  const tokens = tokensForNetwork(network.id);
  const initial = tokens.find((token) => token.symbol === initialSell) ?? tokens[0]!;
  const [sellToken, setSellToken] = useState<Token>(initial);
  const [buyToken, setBuyToken] = useState<Token>(tokens.find((token) => token !== initial)!);
  const [amount, setAmount] = useState('');
  const [slippageBps, setSlippageBps] = useState<number>(DEFAULT_SLIPPAGE_BPS);
  const [review, setReview] = useState<SwapReview | null>(null);
  const [stage, setStage] = useState<Stage>('compose');
  const [error, setError] = useState<string | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);
  const [picking, setPicking] = useState<'sell' | 'buy' | null>(null);
  const inFlight = useRef(false);
  const quote = review?.quote;
  const busy = stage === 'pricing' || stage === 'approving' || stage === 'swapping';

  const address = hideBalances ? null : addresses?.evm ?? null;
  const native = useBalance(network, address);
  const erc20 = useTokenBalances(network, address);
  const receivedBalance = isNativeToken(buyToken) ? native.value : erc20.balances[buyToken.symbol];
  const balance = isNativeToken(sellToken) ? native.value : erc20.balances[sellToken.symbol];
  const available = hideBalances
    ? '••••••'
    : balance == null ? '—' : formatTokenAmount(balance, sellToken, sellToken.decimals);

  const input = useMemo(() => {
    if (!amount.trim()) return { value: null, error: null };
    try {
      return { value: parseTokenAmount(amount, sellToken), error: null };
    } catch (cause) {
      return { value: null, error: cause instanceof Error ? cause.message : 'Enter a valid amount.' };
    }
  }, [amount, sellToken]);

  const invalidate = () => {
    setReview(null);
    setStage('compose');
    setError(null);
    setTxHash(null);
  };

  useEffect(() => {
    if (!quote || stage !== 'quoted') return;
    const timer = setTimeout(() => {
      if (inFlight.current) return;
      setReview(null);
      setStage('compose');
      setError('Quote expired. Get a new quote to continue.');
    }, Math.max(0, quote.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [quote, stage]);

  const loadReview = async () => {
    if (addresses === null || input.value === null) return;
    if (!hideBalances && balance != null && input.value > balance) {
      setError(`You only have ${available} ${sellToken.symbol}.`);
      setStage('compose');
      return;
    }
    setReview(null);
    setStage('pricing');
    try {
      const next = await fetchSwapQuote({
        networkId: network.id,
        sellToken,
        buyToken,
        sellAmount: input.value,
        taker: addresses.evm,
        slippageBps,
      });
      setReview(await reviewSwap(next));
      setStage('quoted');
    } catch (caught) {
      setError(caught instanceof SwapUnavailableError
        ? caught.message
        : 'Could not verify the swap and network fee. Check the network and try again.');
      setStage('compose');
    }
  };

  // Use a synchronous lock. Two taps can arrive before React renders a busy button.
  const proceed = async () => {
    if (inFlight.current || addresses === null || input.value === null) return;
    inFlight.current = true;
    setError(null);
    setTxHash(null);
    try {
      if (!review || !quote) {
        await loadReview();
        return;
      }
      const approving = needsApproval(quote);
      setStage(approving ? 'approving' : 'swapping');
      const tx = await withPhrase((phrase) =>
        submitSwapStep({ networkId: network.id, phrase, review }),
      );
      setTxHash(tx.hash);
      if (!approving) {
        setStage('done');
        return;
      }
      // A confirmed allowance changes the terms. Never send the swap automatically.
      const receipt = await tx.wait(1, 120_000);
      if (receipt?.status !== 1) throw new Error();
      setTxHash(null);
      await loadReview();
    } catch (caught) {
      setReview(null);
      setStage('compose');
      setError(caught instanceof SwapUnavailableError
        ? caught.message
        : 'Transaction status unknown. Check your history before trying again.');
    } finally {
      inFlight.current = false;
    }
  };

  const openExplorer = () => {
    if (!txHash) return;
    Linking.openURL(network.explorerTxUrl(txHash)).catch(() => {
      setError('Could not open the explorer. Check your transaction in History.');
    });
  };

  const minOut = quote && formatTokenAmount(quote.minBuyAmount, quote.buyToken, quote.buyToken.decimals);

  if (stage === 'done' && txHash !== null) {
    return (
      <ScreenBackground>
        <ScreenHeader title="Swap sent" showBack={false} />
        <ScrollView contentContainerStyle={styles.done}>
          <Pop>
            <Ionicons name="time-outline" size={68} color={colors.positive} />
          </Pop>
          <Text style={styles.doneTitle}>Swap submitted</Text>
          <Text style={styles.doneBody}>
            Waiting for confirmation on {network.name}. A successful swap returns at least {minOut} {quote?.buyToken.symbol}.
          </Text>
          <Text selectable style={styles.doneBody}>{txHash}</Text>
          <Button label="View on explorer" variant="ghost" onPress={openExplorer} />
          {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
        </ScrollView>
        <View style={styles.footer}>
          <Button
            label="Done"
            onPress={() => {
              setAmount('');
              invalidate();
              if (!hideBalances) {
                if (isNativeToken(sellToken)) native.refresh();
                else erc20.refresh();
              }
            }}
          />
        </View>
      </ScreenBackground>
    );
  }

  return (
    <ScreenBackground>
      <ScreenHeader title={quote ? 'Review swap' : 'Swap'} showBack={false} />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.body}
        >
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => router.push('/network')}
            style={styles.network}
          >
            <Ionicons name="globe-outline" size={18} color={colors.textMuted} />
            <Text style={styles.selectorLabel}>{network.name}</Text>
            <Ionicons name="chevron-down" size={14} color={colors.textMuted} />
          </Pressable>

          {quote && review ? (
            <>
              <Card style={styles.quote}>
                <QuoteRow
                  label="You pay"
                  value={`${formatTokenAmount(quote.sellAmount, sellToken, sellToken.decimals)} ${sellToken.symbol}`}
                />
                <QuoteRow
                  label="Expected"
                  value={`${formatTokenAmount(quote.buyAmount, buyToken, buyToken.decimals)} ${buyToken.symbol}`}
                />
                <QuoteRow label="Minimum received" value={`${minOut} ${buyToken.symbol}`} />
                <QuoteRow
                  label="Rate"
                  value={`1 ${sellToken.symbol} ≈ ${quote.rate.toLocaleString('en-US', {
                    maximumSignificantDigits: 7,
                  })} ${buyToken.symbol}`}
                />
                <QuoteRow label="Worst case" value={`−${slippagePercent(quote).toFixed(2)}% vs quote`} />
                {quote.operatorFeeBps > 0 ? (
                  <QuoteRow
                    label="Ninja Wallet fee"
                    value={`${quote.operatorFeeBps / 100}% of the output, included`}
                  />
                ) : null}
                <QuoteRow
                  label={needsApproval(quote) ? 'Approval gas cap' : 'Swap gas cap'}
                  value={`${formatCoin(review.fee.maxFee, network, network.currencyDecimals)} ${network.currencySymbol}`}
                />
              </Card>
              <Text style={styles.quoteNote}>
                {needsApproval(quote)
                  ? quote.resetAllowance
                    ? `Clear the previous ${sellToken.symbol} allowance for KyberSwap. Approval and swap each require another confirmation and fee.`
                    : `Approve KyberSwap to spend exactly ${formatTokenAmount(quote.sellAmount, sellToken, sellToken.decimals)} ${sellToken.symbol}. The swap needs a separate confirmation and fee.`
                  : 'Confirming sends this swap. Network fees may apply even if the swap fails.'}
              </Text>
              {!busy && <Button variant="ghost" label="Edit swap" onPress={invalidate} />}
            </>
          ) : (
            <>
              <TokenCard
                direction="From"
                token={sellToken}
                disabled={busy}
                amount={amount}
                available={available}
                onMax={!hideBalances && !isNativeToken(sellToken) && balance != null && balance > 0n
                  ? () => {
                      if (inFlight.current) return;
                      setAmount(available);
                      invalidate();
                    } : undefined}
                onAmountChange={(text) => {
                  if (inFlight.current) return;
                  setAmount(text);
                  invalidate();
                }}
                onPick={() => setPicking('sell')}
              />

              <View style={styles.flipRow}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Swap direction"
                  disabled={busy}
                  onPress={() => {
                    setSellToken(buyToken);
                    setBuyToken(sellToken);
                    setAmount('');
                    invalidate();
                  }}
                >
                  <LinearGradient
                    colors={colors.gradient}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={styles.flip}
                  >
                    <Ionicons name="swap-vertical" size={20} color={colors.text} />
                  </LinearGradient>
                </Pressable>
              </View>

              <TokenCard
                direction="To"
                token={buyToken}
                disabled={busy}
                amount="—"
                available={hideBalances ? '••••••' : receivedBalance == null ? '—'
                  : formatTokenAmount(receivedBalance, buyToken, buyToken.decimals)}
                onPick={() => setPicking('buy')}
              />

              <View style={styles.slippage}>
                <Text style={styles.slippageLabel}>Max slippage</Text>
                <View style={styles.slippageOptions}>
                  {SLIPPAGE_OPTIONS.map((bps) => (
                    <Pressable
                      key={bps}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: bps === slippageBps }}
                      disabled={busy}
                      onPress={() => {
                        setSlippageBps(bps);
                        invalidate();
                      }}
                      style={[styles.chip, bps === slippageBps && styles.chipActive]}
                    >
                      <Text style={styles.chipText}>{bps / 100}%</Text>
                    </Pressable>
                  ))}
                </View>
                <Text style={styles.tokenName}>
                  Get a quote to review the minimum output and network fee before signing.
                </Text>
              </View>
            </>
          )}
          {txHash && <Button label="View approval" variant="ghost" onPress={openExplorer} />}
        </ScrollView>
      </KeyboardAvoidingView>

      <View style={styles.footer}>
        {(error || input.error) && (
          <Text accessibilityRole="alert" style={styles.error}>{error || input.error}</Text>
        )}
        {busy ? (
          <View style={styles.busy}>
            <ActivityIndicator color={colors.text} />
            <Text style={styles.busyText}>
              {stage === 'approving'
                ? 'Waiting for approval…'
                : stage === 'swapping'
                  ? 'Sending the swap…'
                  : 'Checking quote and fees…'}
            </Text>
          </View>
        ) : (
          <Button
            label={!quote ? 'Get quote' : quote.resetAllowance ? 'Clear allowance' : needsApproval(quote) ? `Approve ${sellToken.symbol}` : 'Confirm swap'}
            disabled={input.value === null || addresses === null}
            onPress={proceed}
          />
        )}
      </View>

      <TokenPicker
        visible={picking !== null}
        tokens={tokens}
        onClose={() => setPicking(null)}
        onSelect={(token) => {
          // Picking the token already on the other side flips the pair rather
          // than leaving a swap from a token into itself.
          if (inFlight.current) return;
          if (picking === 'sell') {
            if (token.symbol !== sellToken.symbol) setAmount('');
            if (token.symbol === buyToken.symbol) setBuyToken(sellToken);
            setSellToken(token);
          } else {
            if (token.symbol === sellToken.symbol) {
              setAmount('');
              setSellToken(buyToken);
            }
            setBuyToken(token);
          }
          setPicking(null);
          invalidate();
        }}
      />
    </ScreenBackground>
  );
}

function TokenCard({
  direction,
  token,
  amount,
  disabled,
  available,
  onMax,
  onAmountChange,
  onPick,
}: {
  direction: string;
  token: Token;
  amount: string;
  disabled: boolean;
  available?: string;
  onMax?: () => void;
  onAmountChange?: (text: string) => void;
  onPick: () => void;
}) {
  return (
    <Card style={styles.swapCard}>
      <Text style={styles.direction}>{direction}</Text>
      <View style={styles.swapRow}>
        {onAmountChange ? (
          // A bare number, like the To side, rather than a boxed field inside
          // the card. It takes what the selector leaves and never more.
          <TextInput
            editable={!disabled}
            value={amount}
            onChangeText={onAmountChange}
            placeholder="0.0"
            placeholderTextColor={colors.textMuted}
            selectionColor={colors.gradient[0]}
            keyboardType="decimal-pad"
            accessibilityLabel={`${direction} amount`}
            style={styles.amountInput}
          />
        ) : (
          <Text style={styles.amount}>{amount === '' ? '0.0' : amount}</Text>
        )}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${direction} token: ${token.symbol}`}
          disabled={disabled}
          onPress={onPick}
          style={styles.selector}
        >
          <CoinIcon symbol={token.symbol} size={28} />
          <Text style={styles.selectorLabel}>{token.symbol}</Text>
          <Ionicons name="chevron-down" size={16} color={colors.text} />
        </Pressable>
      </View>
      {available !== undefined && (
        <View style={styles.balanceRow}>
          <Text style={[styles.tokenName, { flexShrink: 1 }]}>Available {available} {token.symbol}</Text>
          {onMax ? (
            <Pressable accessibilityRole="button" disabled={disabled} accessibilityLabel="Use maximum" onPress={onMax} hitSlop={8}>
              <Text style={styles.max}>Max</Text>
            </Pressable>
          ) : null}
        </View>
      )}
    </Card>
  );
}

function TokenPicker({
  visible,
  tokens,
  onClose,
  onSelect,
}: {
  visible: boolean;
  tokens: Token[];
  onClose: () => void;
  onSelect: (token: Token) => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <View style={styles.sheet}>
          <Text style={styles.sheetTitle}>Select a token</Text>
          {tokens.length === 0 ? (
            <Text style={styles.noticeText}>No swappable tokens on this network.</Text>
          ) : (
            tokens.map((token) => (
              <Pressable
                key={token.address}
                accessibilityRole="button"
                onPress={() => onSelect(token)}
                style={({ pressed }) => [styles.tokenRow, pressed && styles.tokenRowPressed]}
              >
                <CoinIcon symbol={token.symbol} size={32} />
                <View style={styles.tokenText}>
                  <Text style={styles.selectorLabel}>{token.symbol}</Text>
                  <Text style={styles.tokenName}>{token.name}</Text>
                </View>
              </Pressable>
            ))
          )}
        </View>
      </Pressable>
    </Modal>
  );
}

function QuoteRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.quoteRow}>
      <Text style={styles.quoteLabel}>{label}</Text>
      <Text style={styles.quoteValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  balanceRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm },
  max: { ...typography.bodySmall, color: colors.accent },
  flex: { flex: 1 },
  body: { gap: spacing.md, paddingBottom: spacing.xxl },
  swapCard: { gap: spacing.md, padding: spacing.xl },
  direction: { ...typography.bodySmall, color: colors.textMuted },
  swapRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  amount: { ...typography.headline, flex: 1, color: colors.text, opacity: 0.55 },
  amountInput: { ...typography.headline, flex: 1, minWidth: 0, padding: 0, color: colors.text },
  selector: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    backgroundColor: colors.surfacePressed,
  },
  selectorLabel: { ...typography.bodySmall, color: colors.text },
  network: {
    flexDirection: 'row', alignSelf: 'center', alignItems: 'center',
    paddingVertical: spacing.md, gap: spacing.sm,
  },
  flipRow: { alignItems: 'center', marginVertical: -spacing.xs },
  flip: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  slippage: { gap: spacing.sm, marginTop: spacing.sm },
  slippageLabel: { ...typography.bodySmall, color: colors.textMuted },
  slippageOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipActive: { borderColor: colors.gradient[0], backgroundColor: colors.surfacePressed },
  chipText: { ...typography.bodySmall, color: colors.text },
  quote: { gap: spacing.md, padding: spacing.lg },
  quoteRow: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.lg },
  quoteLabel: { ...typography.bodySmall, maxWidth: '43%', color: colors.textMuted },
  quoteValue: { ...typography.bodySmall, color: colors.text, flexShrink: 1, textAlign: 'right' },
  quoteNote: { ...typography.caption, color: colors.warning },
  noticeText: { ...typography.bodySmall, flex: 1, color: colors.textMuted },
  error: { ...typography.bodySmall, color: colors.warning },
  footer: { paddingVertical: spacing.lg, gap: spacing.md },
  busy: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.md },
  busyText: { ...typography.bodySmall, color: colors.textMuted },
  done: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.lg },
  doneTitle: { ...typography.headline, color: colors.text, textAlign: 'center' },
  doneBody: { ...typography.bodySmall, color: colors.textMuted, textAlign: 'center' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  sheet: {
    gap: spacing.md,
    padding: spacing.xl,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    backgroundColor: colors.backgroundElevated,
  },
  sheetTitle: { ...typography.title, color: colors.text },
  tokenRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
  },
  tokenRowPressed: { backgroundColor: colors.surfacePressed },
  tokenText: { gap: 2 },
  tokenName: { ...typography.caption, color: colors.textMuted },
});
