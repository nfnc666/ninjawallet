import React, { useCallback, useRef, useState } from 'react';
import {
  Animated,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useFocusEffect } from 'expo-router';

import { Button, Card, CoinIcon, ScreenBackground, ScreenHeader } from '@/components';
import { Pop, Rise, Shake, useLoop } from '@/motion';
import { BITCOIN_UNIT, bitcoinExplorer } from '@/wallet/bitcoin';
import { broadcast, fetchFeeRates, fetchUtxos } from '@/wallet/bitcoinSend';
import {
  decodePrivateKey,
  fetchRawTransaction,
  findSweepable,
  planSweep,
  signSweep,
  type SweepPlan,
  type SweepSource,
} from '@/wallet/bitcoinSweep';
import { formatAmount } from '@/wallet/chain';
import { openExternal } from '@/wallet/openExternal';
import { takeScannedKey } from '@/wallet/scanResult';
import { useWallet } from '@/wallet/WalletContext';
import { colors, radius, spacing, typography } from '@/theme';
import { hapticError, hapticSuccess } from '@/motion/haptics';

type Stage = 'enter' | 'review' | 'sent';

const SOURCE_NAMES: Record<SweepSource, string> = {
  p2wpkh: 'SegWit (bc1q…)',
  'p2sh-p2wpkh': 'Wrapped SegWit (3…)',
  p2pkh: 'Legacy (1…)',
  p2tr: 'Taproot (bc1p…)',
};

/**
 * figma 249:2249 ("add bitcoin") — paste or scan a private key and move what
 * it holds into this wallet.
 *
 * The key is held only in this screen's field and in the moment of signing.
 * It is never saved, and the review step re-reads it rather than keeping a
 * decoded copy around.
 */
export default function ImportBitcoin() {
  const { addresses } = useWallet();
  const to = addresses?.bitcoin ?? null;

  const [key, setKey] = useState('');
  const [stage, setStage] = useState<Stage>('enter');
  const [plan, setPlan] = useState<SweepPlan | null>(null);
  const [pending, setPending] = useState(0n);
  const [txid, setTxid] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const active = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [rejections, setRejections] = useState(0);

  useFocusEffect(
    useCallback(() => {
      const scanned = takeScannedKey();
      if (scanned === null) return;
      setKey(scanned);
      setStage('enter');
      setPlan(null);
      setError(null);
    }, [setKey, setStage, setPlan, setError]),
  );

  const fail = (caught: unknown, fallback: string) => {
    setError(caught instanceof Error ? caught.message : fallback);
    setRejections((count) => count + 1);
    hapticError();
  };

  const handleFind = async () => {
    if (to === null || active.current) return;
    active.current = true;
    setBusy(true);
    setError(null);
    try {
      const privateKey = decodePrivateKey(key);
      try {
        const [found, rates] = await Promise.all([
          findSweepable(privateKey, fetchUtxos),
          fetchFeeRates(),
        ]);
        setPending(found.pending);
        if (found.pending > 0n && !found.inputs.length) {
          throw new Error('Bitcoin is still unconfirmed. Keep the key and try again after confirmation.');
        }
        setPlan(planSweep({ inputs: found.inputs, to, feeRate: rates.normal }));
        setStage('review');
      } finally {
        privateKey.fill(0);
      }
    } catch (caught) {
      fail(caught, 'Could not read that key.');
    } finally {
      active.current = false;
      setBusy(false);
    }
  };

  const handleMove = async () => {
    if (plan === null || to === null || active.current) return;
    active.current = true;
    setBusy(true);
    setError(null);
    try {
      // Decoded afresh: no copy of the key outlives the step that needs it.
      const signed = await signSweep({
        privateKey: decodePrivateKey(key),
        plan,
        to,
        fetchRawTransaction,
      });
      setTxid(await broadcast(signed.hex, signed.txid));
      setKey('');
      setStage('sent');
      hapticSuccess();
    } catch (caught) {
      fail(caught, 'The transaction was not sent.');
    } finally {
      active.current = false;
      setBusy(false);
    }
  };

  const paste = async () => {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    setKey('');
    setStage('enter');
    setPlan(null);
    try {
      const text = (await Clipboard.getStringAsync()).trim();
      // Never remove unrelated clipboard contents on an accidental paste.
      decodePrivateKey(text).fill(0);
      setKey(text);
      setError(null);
      try {
        await Clipboard.setStringAsync('');
      } catch {
        setError('Clear the private key from the clipboard manually.');
      }
    } catch (caught) {
      fail(caught, 'Could not read the clipboard. Try scanning the key.');
    } finally {
      active.current = false;
      setBusy(false);
    }
  };

  if (stage === 'sent' && txid !== null) {
    return (
      <ScreenBackground>
        <ScreenHeader title="Add Bitcoin" showBack={false} />
        <View style={styles.done}>
          <Pop>
            <Ionicons name="checkmark-circle" size={72} color={colors.positive} />
          </Pop>
          <Text style={styles.doneTitle}>On its way</Text>
          <Text style={styles.doneBody}>
            The reviewed transfer is awaiting confirmation. Keep the original key private.
            {pending > 0n ? ' Check again once the remaining coins confirm.' : ''}
            {plan && plan.leftBehind.count > 0 ? ' Small coins remain on the original key.' : ''}
          </Text>
          <Button
            label="View on explorer"
            variant="ghost"
            onPress={() => openExternal(bitcoinExplorer.tx(txid))}
          />
        </View>
        <View style={styles.footer}>
          <Button label="Done" onPress={() => router.replace('/coin/BTC')} />
        </View>
      </ScreenBackground>
    );
  }

  const btc = (sats: bigint) => `${formatAmount(sats, BITCOIN_UNIT)} BTC`;
  const bySource =
    plan === null
      ? []
      : (Object.keys(SOURCE_NAMES) as SweepSource[])
          .map((source) => ({
            source,
            total: plan.inputs
              .filter((input) => input.source === source)
              .reduce((sum, input) => sum + input.value, 0n),
          }))
          .filter((entry) => entry.total > 0n);

  return (
    <ScreenBackground glow>
      <ScreenHeader
        title="Add Bitcoin"
        right={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="What is a private key?"
            hitSlop={12}
            onPress={() => router.push('/support')}
          >
            <Ionicons name="help-circle-outline" size={24} color={colors.text} />
          </Pressable>
        }
      />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.body}
          keyboardShouldPersistTaps="handled"
        >
          {stage === 'enter' ? <Hero /> : null}

          <Rise delay={120} style={styles.copy}>
            <Text style={styles.headline}>{stage === 'enter' ? 'Add BTC' : 'Review import'}</Text>
            <Text style={styles.subhead}>
              {stage === 'enter'
                ? 'Paste a BTC private key or scan a QR code to move BTC into Ninja Wallet.'
                : 'Check the amount, fee and destination before moving your coins.'}
            </Text>
          </Rise>

          <Shake trigger={rejections}>
            <View style={[styles.field, error !== null && styles.fieldError]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Paste private key"
                disabled={busy}
                onPress={paste}
                style={styles.fieldText}
              >
                <Text
                  style={[styles.fieldValue, key === '' && styles.placeholder]}
                  numberOfLines={1}
                >
                  {key === '' ? 'Tap to paste private key…' : `${'•'.repeat(12)} ${key.slice(-4)}`}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Scan a private key"
                disabled={busy}
                hitSlop={12}
                onPress={() => router.push({ pathname: '/scan', params: { chain: 'key' } })}
              >
                <Ionicons name="scan-outline" size={22} color={colors.text} />
              </Pressable>
            </View>
          </Shake>

          {error !== null ? <Text style={styles.error}>{error}</Text> : null}

          {stage === 'review' && plan !== null ? (
            <Rise>
              <Card style={styles.review}>
                <Text style={styles.reviewTitle}>Found on this key</Text>
                <Text style={styles.rowLabel}>Destination · Bitcoin mainnet</Text>
                <Text style={styles.fieldValue} selectable>{to}</Text>
                {bySource.map((entry) => (
                  <Row
                    key={entry.source}
                    label={SOURCE_NAMES[entry.source]}
                    value={btc(entry.total)}
                  />
                ))}
                <Row label="Network fee" value={`${btc(plan.fee)} (${plan.feeRate} sat/vB)`} />
                <Row label="Arrives in your wallet" value={btc(plan.amount)} strong />
                {plan.leftBehind.count > 0 ? (
                  <Text style={styles.reviewWarning}>
                    {btc(plan.leftBehind.value)} in {plan.leftBehind.count}{' '}
                    {plan.leftBehind.count === 1 ? 'coin stays' : 'coins stay'} on the key: each
                    is worth less than the fee to move it. Anyone with the key can still take it.
                  </Text>
                ) : null}
                {pending > 0n ? (
                  <Text style={styles.reviewNote}>
                    {btc(pending)} more is still unconfirmed and is not moved now. Import the key
                    again once it has confirmed.
                  </Text>
                ) : null}
                <Text style={styles.reviewNote}>The transfer cannot be reversed.</Text>
                <Button label={`Move ${btc(plan.amount)}`} loading={busy} onPress={handleMove} />
              </Card>
            </Rise>
          ) : (
            <Card style={styles.notice}>
              <Ionicons name="shield-checkmark-outline" size={20} color={colors.positive} />
              <Text style={styles.noticeText}>
                The key is used once to sign and is never stored. Only compressed mainnet keys
                (starting with K or L) can be imported.
              </Text>
            </Card>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      {stage === 'enter' ? (
        <View style={styles.footer}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: key.trim() === '' || busy }}
            disabled={key.trim() === '' || busy}
            onPress={handleFind}
            style={styles.importButton}
          >
            <Text style={[styles.importText, (key.trim() === '' || busy) && styles.importDisabled]}>
              {busy ? 'Looking for coins…' : 'Import'}
            </Text>
          </Pressable>
        </View>
      ) : null}
    </ScreenBackground>
  );
}

/** figma: the coin on a gradient disc inside halo rings, one arc slowly turning. */
function Hero() {
  const turn = useLoop(12_000);
  const rotate = turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });

  return (
    <View style={styles.hero}>
      <View style={[styles.halo, styles.haloOuter]} />
      <View style={[styles.halo, styles.haloInner]} />
      <Animated.View pointerEvents="none" style={[styles.arc, { transform: [{ rotate }] }]} />
      <LinearGradient
        colors={colors.gradientHero}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={styles.disc}
      >
        <View style={styles.coinBorder}>
          <CoinIcon symbol="BTC" size={72} />
        </View>
      </LinearGradient>
    </View>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={[styles.rowValue, strong && styles.rowStrong]}>{value}</Text>
    </View>
  );
}

const DISC = 112;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { gap: spacing.xl, paddingBottom: spacing.xxl },
  hero: {
    alignSelf: 'center',
    width: 200,
    height: 200,
    alignItems: 'center',
    justifyContent: 'center',
  },
  halo: { position: 'absolute', borderWidth: 1, borderColor: 'rgba(240, 122, 36, 0.25)' },
  haloOuter: { width: 200, height: 200, borderRadius: 100 },
  haloInner: { width: 160, height: 160, borderRadius: 80, borderColor: 'rgba(176, 47, 203, 0.35)' },
  disc: {
    width: DISC,
    height: DISC,
    borderRadius: DISC / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  coinBorder: { borderRadius: 40, borderWidth: 4, borderColor: colors.text },
  arc: {
    position: 'absolute',
    width: 200,
    height: 200,
    borderRadius: 100,
    borderWidth: 1,
    borderColor: 'transparent',
    borderTopColor: 'rgba(240, 122, 36, 0.8)',
  },
  copy: { alignItems: 'center', gap: spacing.md },
  headline: { ...typography.headline, color: colors.text },
  subhead: { ...typography.bodySmall, color: colors.textMuted, textAlign: 'center' },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 60,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.input,
    borderWidth: 1,
    borderColor: 'transparent',
    backgroundColor: colors.surface,
  },
  fieldError: { borderColor: colors.negative },
  fieldText: { flex: 1, paddingVertical: spacing.lg },
  fieldValue: { ...typography.bodySmall, color: colors.text },
  placeholder: { color: colors.textMuted },
  error: { ...typography.bodySmall, color: colors.negative },
  notice: { flexDirection: 'row', gap: spacing.md, padding: spacing.lg },
  noticeText: { ...typography.caption, flex: 1, color: colors.textMuted },
  review: { gap: spacing.md, padding: spacing.lg },
  reviewTitle: { ...typography.body, color: colors.text },
  reviewNote: { ...typography.caption, color: colors.warning },
  reviewWarning: { ...typography.caption, color: colors.negative },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.lg },
  rowLabel: { ...typography.bodySmall, color: colors.textMuted },
  rowValue: { ...typography.bodySmall, color: colors.text, textAlign: 'right', flexShrink: 1 },
  rowStrong: { color: colors.positive },
  footer: { paddingVertical: spacing.xl, alignItems: 'stretch' },
  importButton: { alignItems: 'center', paddingVertical: spacing.lg },
  importText: { ...typography.title, color: colors.gradient[1] },
  importDisabled: { opacity: 0.45 },
  done: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.lg },
  doneTitle: { ...typography.headline, color: colors.text },
  doneBody: { ...typography.bodySmall, color: colors.textMuted, textAlign: 'center' },
});
