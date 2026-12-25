import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getAddress } from 'ethers';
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
  isTransferRecipient,
  parseAmount,
  quoteTransfer,
  sendNativeCoin,
  unitOf,
  type FeeQuote,
} from '@/wallet/chain';
import { quoteTokenTransfer, sendToken } from '@/wallet/erc20';
import { openExternal } from '@/wallet/openExternal';
import { explainSendError } from '@/wallet/sendErrors';
import { takeScannedPayment } from '@/wallet/scanResult';
import { useBalance } from '@/wallet/useBalance';
import { useBitcoin } from '@/wallet/useBitcoin';
import { useTokenBalances } from '@/wallet/useTokenBalances';
import { useWallet } from '@/wallet/WalletContext';
import { colors, radius, spacing, typography } from '@/theme';
import { hapticSuccess } from '@/motion/haptics';

// State alone cannot block a second press in the same render.
function useTransferLock() {
  const active = useRef(false);
  const [busy, setBusy] = useState(false);
  return {
    busy,
    begin() {
      if (active.current) return false;
      active.current = true;
      setBusy(true);
      return true;
    },
    finish() {
      active.current = false;
      setBusy(false);
    },
  };
}

function transferError(caught: unknown, fallback: string): string {
  // RPC errors can include request bodies and signed transactions.
  if (caught instanceof Error && !('code' in caught) && caught.message.length <= 240) {
    return caught.message;
  }
  return fallback;
}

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
  const { network, addresses } = useWallet();
  // Never reuse a draft, review or receipt for a different asset, account or chain.
  return symbol === 'BTC'
    ? <BitcoinSend key={addresses?.bitcoin} />
    : <EvmSend key={`${network.id}:${symbol}:${addresses?.evm}`} symbol={symbol} />;
}

function EvmSend({ symbol }: { symbol: string }) {
  const { network, addresses, withPhrase, hideBalances } = useWallet();

  const asset = assetsForNetwork(network).find((candidate) => candidate.symbol === symbol);
  const token = asset?.token;
  const unit = asset?.unit ?? unitOf(network);
  const isNative = symbol === network.currencySymbol;
  const selectedToken = isNative ? null : symbol;

  const balance = useBalance(network, addresses?.evm ?? null);
  const tokens = useTokenBalances(network, token !== undefined ? (addresses?.evm ?? null) : null);
  const available = token !== undefined ? (tokens.balances[symbol] ?? null) : balance.value;

  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [review, setReview] = useState<{ fee: FeeQuote; amount: bigint; to: string } | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);
  const { busy, begin, finish } = useTransferLock();
  const [error, setError] = useState<string | null>(null);

  const chainId = network.chainId;
  const networkName = network.name;

  // Picked up when the scanner closes. Reading it here rather than through a
  // router param keeps the address out of the navigation URL.
  useFocusEffect(
    useCallback(() => {
      const scanned = takeScannedPayment();
      if (scanned === null) return;

      setReview(null);
      setAmount('');
      setTo('');
      if (scanned.chain !== 'evm') {
        setError('Scan a recipient on the selected network.');
        return;
      }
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

      if (scanned.tokenSymbol !== undefined && scanned.tokenSymbol !== selectedToken) {
        setError(`That code requests ${scanned.tokenSymbol ?? network.currencySymbol}. Select it before scanning.`);
        return;
      }
      setTo(scanned.address);
      setAmount(scanned.amount ?? '');
      setError(null);
    }, [chainId, networkName, network.currencySymbol, selectedToken, setTo, setReview, setError, setAmount]),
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
    if (!begin()) return;
    setError(null);
    try {
      const value = parseAmount(amount, unit);
      if (addresses === null) throw new Error('Wallet is locked.');
      const recipient = getAddress(to.trim());

      const fee =
        token !== undefined
          ? await quoteTokenTransfer({
              networkId: network.id,
              token,
              from: addresses.evm,
              to: recipient,
              amount: value,
            })
          : await quoteTransfer({
              networkId: network.id,
              from: addresses.evm,
              to: recipient,
              amount: value,
            });
      setReview({ fee, amount: value, to: recipient });
    } catch (caught) {
      setError(caught instanceof Error && 'code' in caught
        ? explainSendError(caught, network.currencySymbol)
        : transferError(caught, 'Could not estimate the fee. Check your balance and connection.'));
    } finally {
      finish();
    }
  };

  const handleSend = async () => {
    if (!review || !begin()) return;
    setError(null);
    try {
      const tx = await withPhrase((phrase) => {
        const request = {
          networkId: network.id,
          phrase,
          to: review.to,
          amount: review.amount,
          reviewedMaxFee: review.fee.maxFee,
        };
        return token ? sendToken({ ...request, token }) : sendNativeCoin(request);
      });
      setTxHash(tx.hash);
      hapticSuccess();
      balance.refresh();
      tokens.refresh();
    } catch (caught) {
      setError(transferError(caught, 'Could not confirm submission. Check activity before trying again.'));
      setReview(null);
    } finally {
      finish();
    }
  };

  if (txHash !== null) {
    return <Sent explorerUrl={network.explorerTxUrl(txHash)} />;
  }

  if (review) {
    const native = (value: bigint) =>
      `${formatCoin(value, network, network.currencyDecimals)} ${network.currencySymbol}`;
    const extraFee = network.id === 'base' || network.id === 'optimism';
    return (
      <TransferReview
        amount={`${formatAmount(review.amount, unit, unit.decimals)} ${symbol}`}
        recipient={review.to}
        network={network.name}
        busy={busy}
        onEdit={() => setReview(null)}
        onSend={handleSend}
      >
        <ReviewRow label={extraFee ? 'Max execution fee' : 'Max network fee'} value={native(review.fee.maxFee)} />
        {isNative && !extraFee ? (
          <ReviewRow label="Max total" value={native(review.amount + review.fee.maxFee)} />
        ) : null}
        {extraFee ? (
          <Text style={styles.reviewNote}>The network also charges a separate data fee on Ethereum.</Text>
        ) : null}
      </TransferReview>
    );
  }

  const recipientValid = isTransferRecipient(to.trim());
  const funds = token ? tokens : balance;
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
            <CoinIcon symbol={symbol} size={56} />
            <Text style={styles.network}>{network.name}</Text>
            {hideBalances ? (
              <Text style={styles.available}>Balance hidden</Text>
            ) : available !== null ? (
              <Text style={styles.available}>
                {formatAmount(available, unit, unit.decimals)} {symbol} available
              </Text>
            ) : !funds.loading ? (
              <RetryBalance onPress={funds.refresh} />
            ) : (
              <Skeleton width={150} height={16} />
            )}
          </Rise>

          <TextField
            label="Recipient address"
            editable={!busy}
            icon="wallet-outline"
            value={to}
            onChangeText={(text) => {
              setTo(text);
              setError(null);
            }}
            placeholder="0x…"
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            error={
              to.trim() !== '' && !recipientValid ? 'That is not a valid address.' : undefined
            }
            trailing={busy ? null : <ScanButton chain="evm" />}
          />

          <TextField
            label={`Amount (${symbol})`}
            editable={!busy}
            icon="cash-outline"
            value={amount}
            onChangeText={(text) => {
              setAmount(text);
              setError(null);
            }}
            placeholder="0.0"
            keyboardType="decimal-pad"
          />

          {error !== null ? <Text style={styles.error}>{error}</Text> : null}
        </ScrollView>
      </KeyboardAvoidingView>

      <View style={styles.actions}>
        <Button label="Review" disabled={!canReview} loading={busy} onPress={handleReview} />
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
  const { addresses, withPhrase, hideBalances } = useWallet();
  const from = addresses?.bitcoin ?? null;
  const account = useBitcoin(from);

  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [speed, setSpeed] = useState<SpeedId>('normal');
  const [rates, setRates] = useState<FeeRates | null>(null);
  const [ratesError, setRatesError] = useState<string | null>(null);
  const [ratesNonce, setRatesNonce] = useState(0);
  const [plan, setPlan] = useState<(SpendPlan & { to: string }) | null>(null);
  const [txid, setTxid] = useState<string | null>(null);
  const { busy, begin, finish } = useTransferLock();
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
      setPlan(null);
      if (scanned.chain !== 'bitcoin') {
        setTo('');
        setAmount('');
        setError('Scan a Bitcoin mainnet recipient.');
        return;
      }
      setTo(scanned.address);
      setAmount(scanned.amount ?? '');
      setError(null);
    }, [setTo, setPlan, setError, setAmount]),
  );

  const edit = () => {
    setPlan(null);
    setError(null);
  };

  /** Reads the coins as they are now and plans the spend against them. */
  const makePlan = async (recipient: string, value: bigint, feeRate: number): Promise<SpendPlan> => {
    if (from === null) throw new Error('Wallet is locked.');
    return planSpend({
      utxos: await fetchUtxos(from),
      to: recipient,
      changeAddress: from,
      amount: value,
      feeRate,
    });
  };

  const handleReview = async () => {
    if (!begin()) return;
    setError(null);
    try {
      if (rates === null) throw new Error('Fee rates have not loaded yet.');
      const recipient = to.trim();
      const spend = await makePlan(recipient, parseAmount(amount, BITCOIN_UNIT), rates[speed]);
      setPlan({ ...spend, to: recipient });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not plan this transfer.');
    } finally {
      finish();
    }
  };

  const handleSend = async () => {
    if (plan === null || from === null) return;
    if (!begin()) return;
    setError(null);
    try {
      // Plan again against the coins as they are this second. If anything the
      // reviewer was shown has moved — the fee, the change — it goes back to
      // review instead of signing numbers nobody has seen.
      const fresh = await makePlan(plan.to, plan.amount, plan.feeRate);
      if (fresh.fee !== plan.fee || fresh.change !== plan.change) {
        setPlan({ ...fresh, to: plan.to });
        setError('The available coins changed. Review the updated fee and change before sending.');
        return;
      }

      // The explorer's word for what each coin is worth is checked against
      // the transaction that created it before anything is signed.
      await verifyCoins(fresh.inputs, () => outputScriptFor(from));

      const signed = await withPhrase(async (phrase) =>
        signSpend({ phrase, plan: fresh, to: plan.to, fromAddress: from }),
      );
      setTxid(await broadcast(signed.hex, signed.txid));
      hapticSuccess();
      account.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The transaction was not sent.');
    } finally {
      finish();
    }
  };

  if (txid !== null) {
    return <Sent explorerUrl={bitcoinExplorer.tx(txid)} />;
  }

  const recipientValid = isBitcoinAddress(to);
  const canReview = recipientValid && amount.trim() !== '' && rates !== null && !busy;
  const confirmed = account.balance?.confirmed ?? null;
  const btc = (sats: bigint) => `${formatAmount(sats, BITCOIN_UNIT)} BTC`;

  if (plan) {
    return (
      <TransferReview
        amount={btc(plan.amount)}
        recipient={plan.to}
        network="Bitcoin mainnet"
        busy={busy}
        onEdit={edit}
        onSend={handleSend}
      >
        <ReviewRow label="Network fee" value={`${btc(plan.fee)} (${plan.feeRate} sat/vB)`} />
        <ReviewRow label="Total" value={btc(plan.amount + plan.fee)} />
        <ReviewRow label="Change back to you" value={hideBalances ? '••••' : btc(plan.change)} />
        <ReviewRow label="Coins spent" value={String(plan.inputs.length)} />
        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      </TransferReview>
    );
  }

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
            {hideBalances ? (
              <Text style={styles.available}>Balance hidden</Text>
            ) : confirmed !== null ? (
              <Text style={styles.available}>{btc(confirmed)} confirmed</Text>
            ) : account.error !== null ? (
              <RetryBalance onPress={account.refresh} />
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
            editable={!busy}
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
            trailing={busy ? null : <ScanButton chain="bitcoin" />}
          />

          <TextField
            label="Amount (BTC)"
            editable={!busy}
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
                    disabled={busy}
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

          {error !== null ? <Text style={styles.error}>{error}</Text> : null}
        </ScrollView>
      </KeyboardAvoidingView>

      <View style={styles.actions}>
        <Button label="Review" disabled={!canReview} loading={busy} onPress={handleReview} />
      </View>
    </ScreenBackground>
  );
}

function RetryBalance({ onPress }: { onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" hitSlop={10} onPress={onPress}>
      <Text style={styles.reviewNote}>Balance unavailable · Tap to retry</Text>
    </Pressable>
  );
}

function TransferReview({
  amount, recipient, network, children, busy, onEdit, onSend,
}: {
  amount: string;
  recipient: string;
  network: string;
  children: React.ReactNode;
  busy: boolean;
  onEdit: () => void;
  onSend: () => void;
}) {
  return (
    <ScreenBackground glow>
      <ScreenHeader title="Review transfer" showBack={!busy} onBack={onEdit} />
      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.hero}>
          <Text style={styles.available}>Recipient gets</Text>
          <Text style={styles.reviewTitle}>{amount}</Text>
        </View>
        <Card style={styles.review}>
          <ReviewRow label="Network" value={network} />
          <Text style={styles.reviewLabel}>Recipient address</Text>
          <Text style={styles.recipient} selectable>{recipient}</Text>
        </Card>
        <Card style={styles.review}>{children}</Card>
        <Text style={styles.reviewNote}>
          Check the full address and network. A confirmed transfer cannot be reversed.
        </Text>
        <Button label="Confirm and send" loading={busy} onPress={onSend} />
        <Button label="Edit transfer" variant="ghost" disabled={busy} onPress={onEdit} />
      </ScrollView>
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
          onPress={() => openExternal(explorerUrl)}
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
  network: { ...typography.body, color: colors.text },
  recipient: { ...typography.body, color: colors.text },
  reviewTitle: { ...typography.title, textAlign: 'center', color: colors.text },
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
