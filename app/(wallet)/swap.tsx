import React, { useMemo, useState } from 'react';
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
  executeSwap,
  fetchSwapQuote,
  formatTokenAmount,
  isSwapConfigured,
  needsApproval,
  parseTokenAmount,
  approveExactAmount,
  slippagePercent,
  type SwapQuote,
} from '@/wallet/swap';
import { isNativeToken, networkSupportsSwap, tokensForNetwork, type Token } from '@/wallet/tokens';
import { useBalance } from '@/wallet/useBalance';
import { useTokenBalances } from '@/wallet/useTokenBalances';
import { Pop } from '@/motion';
import { useWallet } from '@/wallet/WalletContext';
import { colors, radius, spacing, typography } from '@/theme';
import { decimalMark, formatNumber, numberLocale, t } from '@/i18n';

type Stage = 'compose' | 'quoted' | 'approving' | 'swapping' | 'done';

/**
 * figma 249:845 ("swap") — from/to cards with the circular flip button between
 * them, extended with the parts a real swap needs: slippage, the token
 * allowance step, and the minimum output the trade actually guarantees.
 */
export default function Swap() {
  const { network } = useWallet();
  // Keyed by network: the tab stays mounted across a network switch, and the
  // selected tokens and any quote belong to the chain they were chosen on.
  return <SwapForm key={network.id} />;
}

function SwapForm() {
  const { network, addresses, withPhrase } = useWallet();
  const tokens = tokensForNetwork(network.id);

  const [sellToken, setSellToken] = useState<Token | null>(tokens[0] ?? null);
  const [buyToken, setBuyToken] = useState<Token | null>(tokens[1] ?? null);
  const [amount, setAmount] = useState('');
  const [slippageBps, setSlippageBps] = useState<number>(DEFAULT_SLIPPAGE_BPS);
  const [quote, setQuote] = useState<SwapQuote | null>(null);
  const [stage, setStage] = useState<Stage>('compose');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);
  const [picking, setPicking] = useState<'sell' | 'buy' | null>(null);

  const unsupported = !networkSupportsSwap(network.id);
  const unconfigured = !isSwapConfigured();
  const blocked = unsupported || unconfigured;

  const invalidate = () => {
    setQuote(null);
    setStage('compose');
    setError(null);
  };

  const native = useBalance(network, addresses?.evm ?? null);
  const held = useTokenBalances(network, addresses?.evm ?? null);
  /** What the wallet holds of a token, or null while that is unread. */
  const balanceOf = (token: Token | null): bigint | null => {
    if (token === null) return null;
    return isNativeToken(token) ? native.value : (held.balances[token.symbol] ?? null);
  };
  const sellBalance = balanceOf(sellToken);

  const handleQuote = async () => {
    if (sellToken === null || buyToken === null || addresses === null) return;
    setBusy(true);
    setError(null);
    try {
      // Checked here rather than left to the chain: a quote for more than the
      // wallet holds can only end in a failed transaction.
      if (sellBalance !== null && parseTokenAmount(amount, sellToken) > sellBalance) {
        throw new Error(t('You only have {amount} {symbol}.', { amount: formatTokenAmount(sellBalance, sellToken), symbol: sellToken.symbol }));
      }
      const next = await fetchSwapQuote({
        networkId: network.id,
        sellToken,
        buyToken,
        sellAmount: parseTokenAmount(amount, sellToken),
        taker: addresses.evm,
        slippageBps,
      });
      setQuote(next);
      setStage('quoted');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('Could not price that swap.'));
    } finally {
      setBusy(false);
    }
  };

  const handleApprove = async () => {
    if (quote === null || quote.allowanceTarget === null) return;
    setBusy(true);
    setStage('approving');
    setError(null);
    try {
      const tx = await withPhrase((phrase) =>
        approveExactAmount({
          networkId: network.id,
          phrase,
          token: quote.sellToken,
          spender: quote.allowanceTarget as string,
          amount: quote.sellAmount,
        }),
      );
      await tx.wait();
      // The allowance has moved, so the quote's view of it is stale. Drop it
      // before re-quoting: if the re-quote fails, the old quote would still be
      // on screen asking for an approval that has already been paid for.
      setQuote(null);
      setStage('compose');
      await handleQuote();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('Approval failed.'));
      setStage('compose');
    } finally {
      setBusy(false);
    }
  };

  const handleSwap = async () => {
    if (quote === null) return;
    setBusy(true);
    setStage('swapping');
    setError(null);
    try {
      const tx = await withPhrase((phrase) =>
        executeSwap({ networkId: network.id, phrase, quote }),
      );
      setTxHash(tx.hash);
      setStage('done');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('The swap was not sent.'));
      setStage('quoted');
    } finally {
      setBusy(false);
    }
  };

  const minOut = useMemo(
    () => (quote !== null ? formatTokenAmount(quote.minBuyAmount, quote.buyToken) : null),
    [quote],
  );

  if (stage === 'done' && txHash !== null) {
    return (
      <ScreenBackground>
        <ScreenHeader title={t('Swap sent')} showBack={false} />
        <View style={styles.done}>
          <Pop>
            <Ionicons name="checkmark-circle" size={72} color={colors.positive} />
          </Pop>
          <Text style={styles.doneTitle}>{t('Swap broadcast')}</Text>
          <Text style={styles.doneBody}>{t('The route is locked to at least {minOut} {symbol}. If the price moves past that before it confirms, the trade reverts rather than filling worse.', { minOut: minOut ?? '', symbol: quote?.buyToken.symbol ?? '' })}</Text>
          <Button
            label={t('View on explorer')}
            variant="ghost"
            onPress={() => Linking.openURL(network.explorerTxUrl(txHash))}
          />
        </View>
        <View style={styles.footer}>
          <Button
            label={t('Done')}
            onPress={() => {
              setTxHash(null);
              setAmount('');
              invalidate();
            }}
          />
        </View>
      </ScreenBackground>
    );
  }

  return (
    <ScreenBackground>
      <ScreenHeader title={t('Swap')} showBack={false} />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.body}>
          {blocked ? (
            <Card style={styles.notice}>
              <Ionicons name="information-circle-outline" size={20} color={colors.warning} />
              <Text style={styles.noticeText}>
                {unsupported
                  ? t('Swapping is not available on {name}. Pick a real network under Settings › Network to swap.', { name: network.name })
                  : t('Swapping is not available in this version yet. Your other features work as usual.')}
              </Text>
            </Card>
          ) : null}

          <TokenCard
            direction={t('From')}
            token={sellToken}
            editable={!blocked}
            amount={amount}
            onAmountChange={(text) => {
              setAmount(text);
              invalidate();
            }}
            onPick={() => setPicking('sell')}
            balance={sellBalance}
            onMax={
              // The native coin also pays the network fee, so "all of it"
              // cannot be sold; the button is offered for tokens only.
              sellToken !== null && !isNativeToken(sellToken) && sellBalance !== null && sellBalance > 0n
                ? () => {
                    setAmount(formatTokenAmount(sellBalance, sellToken, sellToken.decimals));
                    invalidate();
                  }
                : undefined
            }
          />

          <View style={styles.flipRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('Swap direction')}
              disabled={blocked}
              onPress={() => {
                setSellToken(buyToken);
                setBuyToken(sellToken);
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
            direction={t('To')}
            token={buyToken}
            editable={false}
            amount={
              quote !== null ? formatTokenAmount(quote.buyAmount, quote.buyToken) : ''
            }
            onPick={() => setPicking('buy')}
            balance={balanceOf(buyToken)}
          />

          <View style={styles.slippage}>
            <Text style={styles.slippageLabel}>{t('Max slippage')}</Text>
            <View style={styles.slippageOptions}>
              {SLIPPAGE_OPTIONS.map((bps) => (
                <Pressable
                  key={bps}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: bps === slippageBps }}
                  disabled={blocked}
                  onPress={() => {
                    setSlippageBps(bps);
                    invalidate();
                  }}
                  style={[styles.chip, bps === slippageBps && styles.chipActive]}
                >
                  <Text style={styles.chipText}>{String(bps / 100).replace('.', decimalMark())}%</Text>
                </Pressable>
              ))}
            </View>
          </View>

          {quote !== null ? (
            <Card style={styles.quote}>
              <QuoteRow
                label={t('Rate')}
                value={`1 ${quote.sellToken.symbol} ≈ ${quote.rate.toLocaleString(numberLocale(), {
                  maximumFractionDigits: 6,
                })} ${quote.buyToken.symbol}`}
              />
              <QuoteRow
                label={t('Minimum received')}
                value={`${minOut} ${quote.buyToken.symbol}`}
              />
              <QuoteRow
                label={t('Worst case')}
                value={t('−{quote}% vs quote', { quote: formatNumber(slippagePercent(quote)) })}
              />
              {quote.operatorFeeBps > 0 ? (
                <QuoteRow
                  label={t('Ninja Wallet fee')}
                  value={t('{value}% of what you receive, already included', { value: String(quote.operatorFeeBps / 100).replace('.', decimalMark()) })}
                />
              ) : null}
              <Text style={styles.quoteNote}>{t('Only the minimum is guaranteed. Anything better is the route doing well, not a promise.')}</Text>
            </Card>
          ) : null}

          {error !== null ? <Text style={styles.error}>{error}</Text> : null}
        </ScrollView>
      </KeyboardAvoidingView>

      <View style={styles.footer}>
        {busy ? (
          <View style={styles.busy}>
            <ActivityIndicator color={colors.text} />
            <Text style={styles.busyText}>
              {stage === 'approving'
                ? t('Waiting for the approval to confirm…')
                : stage === 'swapping'
                  ? t('Sending the swap…')
                  : t('Pricing…')}
            </Text>
          </View>
        ) : quote !== null && needsApproval(quote) ? (
          <Button
            label={t('Approve {symbol}', { symbol: quote.sellToken.symbol })}
            onPress={handleApprove}
          />
        ) : quote !== null ? (
          <Button label={t('Swap')} onPress={handleSwap} />
        ) : (
          <Button
            label={t('Get quote')}
            disabled={blocked || amount.trim() === '' || sellToken === null || buyToken === null}
            onPress={handleQuote}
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
          if (picking === 'sell') {
            if (token.symbol === buyToken?.symbol) setBuyToken(sellToken);
            setSellToken(token);
          } else {
            if (token.symbol === sellToken?.symbol) setSellToken(buyToken);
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
  editable,
  onAmountChange,
  onPick,
  balance,
  onMax,
}: {
  /** What the wallet holds of this token; omitted or null while unread. */
  balance?: bigint | null;
  onMax?: () => void;
  direction: string;
  token: Token | null;
  amount: string;
  editable: boolean;
  onAmountChange?: (text: string) => void;
  onPick: () => void;
}) {
  return (
    <Card style={styles.swapCard}>
      <Text style={styles.direction}>{direction}</Text>
      <View style={styles.swapRow}>
        {editable ? (
          // A bare number, like the To side, rather than a boxed field inside
          // the card. It takes what the selector leaves and never more.
          <TextInput
            value={amount}
            onChangeText={onAmountChange}
            placeholder={`0${decimalMark()}0`}
            placeholderTextColor={colors.textMuted}
            selectionColor={colors.gradient[0]}
            keyboardType="decimal-pad"
            accessibilityLabel={t('{direction} amount', { direction })}
            style={styles.amountInput}
          />
        ) : (
          <Text style={[styles.amount, amount !== '' && styles.amountFilled]}>
            {amount === '' ? `0${decimalMark()}0` : amount}
          </Text>
        )}

        <Pressable accessibilityRole="button" onPress={onPick} style={styles.selector}>
          <CoinIcon symbol={token?.symbol ?? '?'} size={28} />
          <Text style={styles.selectorLabel}>{token?.symbol ?? t('Select')}</Text>
          <Ionicons name="chevron-down" size={16} color={colors.text} />
        </Pressable>
      </View>
      {token !== null && balance !== null && balance !== undefined ? (
        <View style={styles.balanceRow}>
          <Text style={styles.balanceText}>{t('Balance: {amount} {symbol}', { amount: formatTokenAmount(balance, token), symbol: token.symbol })}</Text>
          {onMax !== undefined ? (
            <Pressable accessibilityRole="button" accessibilityLabel={t('Use maximum')} hitSlop={8} onPress={onMax}>
              <Text style={styles.maxText}>{t('Max')}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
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
          <Text style={styles.sheetTitle}>{t('Select a token')}</Text>
          {tokens.length === 0 ? (
            <Text style={styles.noticeText}>{t('No swappable tokens on this network.')}</Text>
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
  balanceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  balanceText: {
    ...typography.caption,
    color: colors.textMuted,
  },
  maxText: {
    ...typography.caption,
    fontWeight: '700',
    color: colors.gradient[1],
  },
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
  amountFilled: { opacity: 1 },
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
  slippageOptions: { flexDirection: 'row', gap: spacing.sm },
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
  quoteLabel: { ...typography.bodySmall, color: colors.textMuted },
  quoteValue: { ...typography.bodySmall, color: colors.text, flexShrink: 1, textAlign: 'right' },
  quoteNote: { ...typography.caption, color: colors.warning },
  notice: { flexDirection: 'row', gap: spacing.md, padding: spacing.lg },
  noticeText: { ...typography.bodySmall, flex: 1, color: colors.textMuted },
  error: { ...typography.bodySmall, color: colors.negative },
  footer: { paddingVertical: spacing.xl },
  busy: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.md },
  busyText: { ...typography.bodySmall, color: colors.textMuted },
  done: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.lg },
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
