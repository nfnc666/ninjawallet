import React, { useCallback, useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { isAddress } from 'ethers';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';

import { Button, Card, CoinIcon, ScreenBackground, ScreenHeader, TextField } from '@/components';
import { Pop, Rise, Skeleton } from '@/motion';
import { assetsForNetwork } from '@/wallet/assets';
import { BITCOIN_UNIT, bitcoinExplorer } from '@/wallet/bitcoin';
import {
  broadcast,
  fetchFeeRates,
  fetchUtxos,
  isBitcoinAddress,
  planSpend,
  signSpend,
  outputScriptFor,
  verifyCoins,
  type FeeRates,
  type SpendPlan,
} from '@/wallet/bitcoinSend';
import {
  formatAmount,
  formatCoin,
  parseAmount,
  quoteTransfer,
  sendNativeCoin,
  unitOf,
  type FeeQuote,
} from '@/wallet/chain';
import { quoteTokenTransfer, sendToken } from '@/wallet/erc20';
import { takeScannedPayment } from '@/wallet/scanResult';
import { useBalance } from '@/wallet/useBalance';
import { useBitcoin } from '@/wallet/useBitcoin';
import { useTokenBalances } from '@/wallet/useTokenBalances';
import { explainSendError } from '@/wallet/sendErrors';
import { useWallet } from '@/wallet/WalletContext';
import { colors, radius, spacing, typography } from '@/theme';
import { hapticSuccess } from '@/motion/haptics';

type Stage = 'compose' | 'review' | 'sent';

/**
 * figma 249:2327 ("send btc"), reworked into a real transfer flow: compose,
 * review the actual on-chain fee, then sign and broadcast.
 *
 * Ether and ERC-20s share one form; bitcoin has its own, because what has to be
 * reviewed is different — a fee rate chosen by the sender, coins selected, and
 * change coming back — and squeezing that into the EVM form would hide it.
 */
export default function SendScreen() {
  const { symbol } = useLocalSearchParams<{ symbol: string }>();
  return symbol === 'BTC' ? <BitcoinSend /> : <EvmSend symbol={symbol} />;
}

function EvmSend({ symbol }: { symbol: string }) {
  const { network, addresses, withPhrase } = useWallet();

  const asset = assetsForNetwork(network).find((candidate) => candidate.symbol === symbol);
  const token = asset?.token;
  const unit = asset?.unit ?? unitOf(network);
  const isNative = symbol === network.currencySymbol;

  const balance = useBalance(network, addresses?.evm ?? null);
  const tokens = useTokenBalances(network, token !== undefined ? (addresses?.evm ?? null) : null);
  const available = token !== undefined ? (tokens.balances[symbol] ?? null) : balance.value;

  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [stage, setStage] = useState<Stage>('compose');
  const [quote, setQuote] = useState<FeeQuote | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const chainId = network.chainId;
  const networkName = network.name;

  // Picked up when the scanner closes. Reading it here rather than through a
  // router param keeps the address out of the navigation URL.
  useFocusEffect(
    useCallback(() => {
      const scanned = takeScannedPayment();
      if (scanned === null) return;

      // A code can pin the chain it wants paying on. The same address exists
      // on every EVM chain, so paying it on a different one "succeeds" — into
      // an account the recipient may not control there. Refuse, and say why.
      if (scanned.chainId !== null && scanned.chainId !== chainId) {
        setError(
          `That code asks to be paid on chain ${scanned.chainId}, but this wallet is on ` +
            `${networkName} (chain ${chainId}). Nothing was filled in.`,
        );
        return;
      }

      setTo(scanned.address);
      setStage('compose');
      setError(null);
      // A payment code may request an amount; honour it, but never silently —
      // it lands in the field the user still has to confirm. The amount in a
      // code is in the native coin, so it is not applied to a token send.
      if (scanned.amount !== null && isNative) setAmount(scanned.amount);
      // The setters are stable, so this runs once per focus either way; they
      // are listed because the compiler infers them and refuses to optimise a
      // callback whose declared dependencies do not match.
    }, [chainId, networkName, isNative, setTo, setStage, setError, setAmount]),
  );

  if (!isNative && token === undefined) {
    return (
      <ScreenBackground>
        <ScreenHeader title={`Send ${symbol}`} />
        <Card style={styles.notice}>
          <Ionicons name="information-circle-outline" size={22} color={colors.warning} />
          <Text style={styles.noticeText}>
            {symbol} is not an asset this wallet holds on {network.name}.
          </Text>
        </Card>
      </ScreenBackground>
    );
  }

  const handleReview = async () => {
    setBusy(true);
    setError(null);
    try {
      const value = parseAmount(amount, unit);
      if (addresses === null) throw new Error('Wallet is locked.');

      const fee =
        token !== undefined
          ? await quoteTokenTransfer({
              networkId: network.id,
              token,
              from: addresses.evm,
              to: to.trim(),
              amount: value,
            })
          : await quoteTransfer({
              networkId: network.id,
              from: addresses.evm,
              to: to.trim(),
              amount: value,
            });
      setQuote(fee);
      setStage('review');
    } catch (caught) {
      setError(explainSendError(caught, network.currencySymbol));
    } finally {
      setBusy(false);
    }
  };

  const handleSend = async () => {
    setBusy(true);
    setError(null);
    try {
      const value = parseAmount(amount, unit);
      const tx = await withPhrase((phrase) =>
        token !== undefined
          ? sendToken({ networkId: network.id, phrase, token, to: to.trim(), amount: value })
          : sendNativeCoin({ networkId: network.id, phrase, to: to.trim(), amount: value }),
      );
      setTxHash(tx.hash);
      setStage('sent');
      hapticSuccess();
      balance.refresh();
      tokens.refresh();
    } catch (caught) {
      setError(explainSendError(caught, network.currencySymbol));
      setStage('compose');
    } finally {
      setBusy(false);
    }
  };

  if (stage === 'sent' && txHash !== null) {
    return <Sent explorerUrl={network.explorerTxUrl(txHash)} />;
  }

  const recipientValid = isAddress(to.trim());
  const canReview = recipientValid && amount.trim() !== '' && !busy;

  return (
    <ScreenBackground>
      <ScreenHeader title={`Send ${symbol}`} />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.body}
          keyboardShouldPersistTaps="handled"
        >
          <Rise style={styles.hero}>
            <CoinIcon symbol={symbol} size={72} />
            {available !== null ? (
              <Text style={styles.available}>
                {formatAmount(available, unit)} {symbol} available
              </Text>
            ) : (
              <Skeleton width={150} height={16} />
            )}
          </Rise>

          <TextField
            label="Recipient address"
            icon="wallet-outline"
            value={to}
            onChangeText={(text) => {
              setTo(text);
              setStage('compose');
              setError(null);
            }}
            placeholder="0x…"
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            error={
              to.trim() !== '' && !recipientValid ? 'That is not a valid address.' : undefined
            }
            trailing={<ScanButton chain="evm" />}
          />

          <TextField
            label={`Amount (${symbol})`}
            icon="cash-outline"
            value={amount}
            onChangeText={(text) => {
              setAmount(text);
              setStage('compose');
              setError(null);
            }}
            placeholder="0.0"
            keyboardType="decimal-pad"
          />

          {stage === 'review' && quote !== null ? (
            <Rise>
              <Card style={styles.review}>
                <Text style={styles.reviewTitle}>Review</Text>
                <ReviewRow label="Amount" value={`${amount} ${symbol}`} />
                <ReviewRow label="Network" value={network.name} />
                {/* Gas is always paid in the native coin, never in the token
                    being sent — labelling it with the token's ticker would
                    misstate what the transfer costs. */}
                <ReviewRow
                  label="Max network fee"
                  value={`${formatCoin(quote.maxFee, network)} ${network.currencySymbol}`}
                />
                <ReviewRow label="Gas limit" value={quote.gasLimit.toString()} />
                <Text style={styles.reviewNote}>
                  Sending is final. There is no way to reverse a confirmed transaction, and an
                  address typo sends the coins to a stranger.
                </Text>
              </Card>
            </Rise>
          ) : null}

          {error !== null ? <Text style={styles.error}>{error}</Text> : null}
        </ScrollView>
      </KeyboardAvoidingView>

      <View style={styles.actions}>
        {stage === 'review' ? (
          <Button label={`Send ${amount} ${symbol}`} loading={busy} onPress={handleSend} />
        ) : (
          <Button label="Review" disabled={!canReview} loading={busy} onPress={handleReview} />
        )}
      </View>
    </ScreenBackground>
  );
}

const SPEEDS = [
  { id: 'slow', label: 'Slow', hint: 'about an hour' },
  { id: 'normal', label: 'Normal', hint: 'about 30 min' },
  { id: 'fast', label: 'Fast', hint: 'next block' },
] as const;

type SpeedId = (typeof SPEEDS)[number]['id'];

/**
 * Sending bitcoin. Always mainnet: the address is derived there whatever the
 * Ethereum side is set to, so this is real money on every network setting, and
 * the screen says so before anything is signed.
 */
function BitcoinSend() {
  const { addresses, withPhrase } = useWallet();
  const from = addresses?.bitcoin ?? null;
  const account = useBitcoin(from);

  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [speed, setSpeed] = useState<SpeedId>('normal');
  const [rates, setRates] = useState<FeeRates | null>(null);
  const [ratesError, setRatesError] = useState<string | null>(null);
  const [ratesNonce, setRatesNonce] = useState(0);
  const [stage, setStage] = useState<Stage>('compose');
  const [plan, setPlan] = useState<SpendPlan | null>(null);
  const [txid, setTxid] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchFeeRates()
      .then((next) => {
        if (cancelled) return;
        setRates(next);
        setRatesError(null);
      })
      .catch((caught: unknown) => {
        if (cancelled) return;
        setRatesError(caught instanceof Error ? caught.message : 'Could not load fee rates.');
      });
    return () => {
      cancelled = true;
    };
  }, [ratesNonce]);

  useFocusEffect(
    useCallback(() => {
      const scanned = takeScannedPayment();
      if (scanned === null) return;
      setTo(scanned.address);
      setStage('compose');
      setError(null);
      if (scanned.amount !== null) setAmount(scanned.amount);
    }, [setTo, setStage, setError, setAmount]),
  );

  const edit = () => {
    setStage('compose');
    setPlan(null);
    setError(null);
  };

  /** Reads the coins as they are now and plans the spend against them. */
  const makePlan = async (): Promise<SpendPlan> => {
    if (from === null) throw new Error('Wallet is locked.');
    if (rates === null) throw new Error('Fee rates have not loaded yet.');
    return planSpend({
      utxos: await fetchUtxos(from),
      to: to.trim(),
      changeAddress: from,
      amount: parseAmount(amount, BITCOIN_UNIT),
      feeRate: rates[speed],
    });
  };

  const handleReview = async () => {
    setBusy(true);
    setError(null);
    try {
      setPlan(await makePlan());
      setStage('review');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not plan this transfer.');
    } finally {
      setBusy(false);
    }
  };

  const handleSend = async () => {
    if (plan === null || from === null) return;
    setBusy(true);
    setError(null);
    try {
      // Plan again against the coins as they are this second. If anything the
      // reviewer was shown has moved — the fee, the change — it goes back to
      // review instead of signing numbers nobody has seen.
      const fresh = await makePlan();
      if (fresh.fee !== plan.fee || fresh.change !== plan.change) {
        setPlan(fresh);
        setError('Your coins changed since the review, so the fee did too. Check it again.');
        return;
      }

      // The explorer's word for what each coin is worth is checked against
      // the transaction that created it before anything is signed.
      await verifyCoins(fresh.inputs, () => outputScriptFor(from));

      const signed = await withPhrase(async (phrase) =>
        signSpend({ phrase, plan: fresh, to: to.trim(), fromAddress: from }),
      );
      setTxid(await broadcast(signed.hex));
      setStage('sent');
      hapticSuccess();
      account.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The transaction was not sent.');
    } finally {
      setBusy(false);
    }
  };

  if (stage === 'sent' && txid !== null) {
    return <Sent explorerUrl={bitcoinExplorer.tx(txid)} />;
  }

  const recipientValid = isBitcoinAddress(to);
  const canReview = recipientValid && amount.trim() !== '' && rates !== null && !busy;
  const confirmed = account.balance?.confirmed ?? null;
  const btc = (sats: bigint) => `${formatAmount(sats, BITCOIN_UNIT)} BTC`;

  return (
    <ScreenBackground>
      <ScreenHeader title="Send BTC" />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.body}
          keyboardShouldPersistTaps="handled"
        >
          <Rise style={styles.hero}>
            <CoinIcon symbol="BTC" size={72} />
            {confirmed !== null ? (
              <Text style={styles.available}>{btc(confirmed)} confirmed</Text>
            ) : account.error !== null ? (
              <Text style={styles.error}>{account.error}</Text>
            ) : (
              <Skeleton width={150} height={16} />
            )}
          </Rise>

          <Card style={styles.notice}>
            <Ionicons name="alert-circle-outline" size={20} color={colors.warning} />
            <Text style={styles.noticeText}>
              This is Bitcoin mainnet — real money, whatever network the Ethereum side is on.
              There is no test mode for it here. Send a small amount first.
            </Text>
          </Card>

          <TextField
            label="Recipient address"
            icon="wallet-outline"
            value={to}
            onChangeText={(text) => {
              setTo(text);
              edit();
            }}
            placeholder="bc1…"
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            error={
              to.trim() !== '' && !recipientValid
                ? 'That is not a valid Bitcoin mainnet address.'
                : undefined
            }
            trailing={<ScanButton chain="bitcoin" />}
          />

          <TextField
            label="Amount (BTC)"
            icon="cash-outline"
            value={amount}
            onChangeText={(text) => {
              setAmount(text);
              edit();
            }}
            placeholder="0.0"
            keyboardType="decimal-pad"
          />

          <View style={styles.speedBlock}>
            <Text style={styles.speedTitle}>Network fee</Text>
            {ratesError !== null ? (
              <Card style={styles.notice}>
                <Text style={styles.noticeText}>{ratesError}</Text>
                <Button
                  label="Try again"
                  variant="ghost"
                  onPress={() => setRatesNonce((n) => n + 1)}
                />
              </Card>
            ) : (
              <View style={styles.speeds}>
                {SPEEDS.map((option) => (
                  <Pressable
                    key={option.id}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: option.id === speed }}
                    onPress={() => {
                      setSpeed(option.id);
                      edit();
                    }}
                    style={[styles.speed, option.id === speed && styles.speedActive]}
                  >
                    <Text style={styles.speedLabel}>{option.label}</Text>
                    {rates !== null ? (
                      <Text style={styles.speedRate}>{rates[option.id]} sat/vB</Text>
                    ) : (
                      <Skeleton width={56} height={12} />
                    )}
                    <Text style={styles.speedHint}>{option.hint}</Text>
                  </Pressable>
                ))}
              </View>
            )}
          </View>

          {stage === 'review' && plan !== null ? (
            <Rise>
              <Card style={styles.review}>
                <Text style={styles.reviewTitle}>Review</Text>
                <ReviewRow label="Recipient gets" value={btc(plan.amount)} />
                <ReviewRow
                  label="Network fee"
                  value={`${btc(plan.fee)} (${plan.feeRate} sat/vB)`}
                />
                <ReviewRow label="Leaves your wallet" value={btc(plan.amount + plan.fee)} />
                <ReviewRow
                  label="Change back to you"
                  value={plan.change > 0n ? btc(plan.change) : 'None — too small to return'}
                />
                <ReviewRow label="Coins spent" value={String(plan.inputs.length)} />
                <Text style={styles.reviewNote}>
                  Sending is final. A confirmed bitcoin transaction cannot be reversed by anyone,
                  and an address typo sends the coins to a stranger.
                </Text>
              </Card>
            </Rise>
          ) : null}

          {error !== null ? <Text style={styles.error}>{error}</Text> : null}
        </ScrollView>
      </KeyboardAvoidingView>

      <View style={styles.actions}>
        {stage === 'review' && plan !== null ? (
          <Button label={`Send ${amount} BTC`} loading={busy} onPress={handleSend} />
        ) : (
          <Button label="Review" disabled={!canReview} loading={busy} onPress={handleReview} />
        )}
      </View>
    </ScreenBackground>
  );
}

function ScanButton({ chain }: { chain: 'evm' | 'bitcoin' }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Scan a QR code"
      hitSlop={12}
      onPress={() => router.push({ pathname: '/scan', params: { chain } })}
    >
      <Ionicons name="qr-code-outline" size={20} color={colors.text} />
    </Pressable>
  );
}

function Sent({ explorerUrl }: { explorerUrl: string }) {
  return (
    <ScreenBackground>
      <ScreenHeader title="Sent" showBack={false} />
      <View style={styles.done}>
        <Pop>
          <Ionicons name="checkmark-circle" size={72} color={colors.positive} />
        </Pop>
        <Rise delay={120} style={styles.doneText}>
          <Text style={styles.doneTitle}>Transaction broadcast</Text>
          <Text style={styles.doneBody}>
            It is now waiting to be included in a block. That usually takes seconds to minutes,
            but the network decides — not the app.
          </Text>
        </Rise>
        <Button
          label="View on explorer"
          variant="ghost"
          onPress={() => Linking.openURL(explorerUrl)}
        />
      </View>
      <View style={styles.actions}>
        <Button label="Done" onPress={() => router.replace('/(wallet)')} />
      </View>
    </ScreenBackground>
  );
}

function ReviewRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.reviewRow}>
      <Text style={styles.reviewLabel}>{label}</Text>
      <Text style={styles.reviewValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  body: {
    gap: spacing.xl,
    paddingBottom: spacing.xxl,
  },
  hero: {
    alignItems: 'center',
    gap: spacing.md,
  },
  available: {
    ...typography.bodySmall,
    color: colors.textMuted,
  },
  speedBlock: { gap: spacing.sm },
  speedTitle: { ...typography.bodySmall, color: colors.text },
  speeds: { flexDirection: 'row', gap: spacing.sm },
  speed: {
    flex: 1,
    gap: 2,
    padding: spacing.md,
    borderRadius: radius.input,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  speedActive: { borderColor: colors.text },
  speedLabel: { ...typography.bodySmall, color: colors.text },
  speedRate: { ...typography.caption, color: colors.text },
  speedHint: { ...typography.caption, color: colors.textMuted },
  review: {
    gap: spacing.md,
    padding: spacing.lg,
  },
  reviewTitle: {
    ...typography.body,
    color: colors.text,
  },
  reviewRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.lg,
  },
  reviewLabel: {
    ...typography.bodySmall,
    color: colors.textMuted,
  },
  reviewValue: {
    ...typography.bodySmall,
    color: colors.text,
    flexShrink: 1,
    textAlign: 'right',
  },
  reviewNote: {
    ...typography.caption,
    color: colors.warning,
  },
  notice: {
    flexDirection: 'row',
    gap: spacing.md,
    padding: spacing.lg,
  },
  noticeText: {
    ...typography.bodySmall,
    flex: 1,
    color: colors.textMuted,
  },
  error: {
    ...typography.bodySmall,
    color: colors.negative,
  },
  done: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.lg,
  },
  doneText: {
    alignItems: 'center',
    gap: spacing.lg,
  },
  doneTitle: {
    ...typography.headline,
    color: colors.text,
    textAlign: 'center',
  },
  doneBody: {
    ...typography.bodySmall,
    color: colors.textMuted,
    textAlign: 'center',
  },
  actions: {
    paddingVertical: spacing.xl,
    borderRadius: radius.card,
  },
});
