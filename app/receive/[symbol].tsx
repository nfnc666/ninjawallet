import React, { useEffect, useState } from 'react';
import { Pressable, Share, StyleSheet, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import QRCode from 'react-native-qrcode-svg';

import { Button, Card, CoinIcon, ScreenBackground } from '@/components';
import { PressableScale, Rise } from '@/motion';
import { assetsForNetwork } from '@/wallet/assets';
import { useWallet } from '@/wallet/WalletContext';
import { colors, radius, spacing, typography } from '@/theme';

/**
 * figma 249:2710 ("select your receive address") — an asset picker, the QR on
 * a frosted card, and the address in a gradient pill that copies on tap.
 *
 * The address is derived from the seed, so it is the real receiving address
 * for whichever chain the picked asset lives on. Every EVM asset shares one
 * address; bitcoin has its own.
 */
export default function ReceiveScreen() {
  const { symbol: initial } = useLocalSearchParams<{ symbol: string }>();
  const { network, addresses } = useWallet();
  const assets = assetsForNetwork(network);

  const [symbol, setSymbol] = useState(initial);
  const [picking, setPicking] = useState(false);
  const [copied, setCopied] = useState(false);

  // Cleared on unmount, so the timer cannot fire into a closed screen.
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  const isBitcoin = symbol === 'BTC';
  const address = isBitcoin ? addresses?.bitcoin : addresses?.evm;
  const asset = assets.find((candidate) => candidate.symbol === symbol);

  const close = () => (router.canGoBack() ? router.back() : router.replace('/(wallet)'));

  if (address === undefined || address === null) {
    return (
      <ScreenBackground>
        <Text style={styles.locked}>Unlock the wallet to see your address.</Text>
      </ScreenBackground>
    );
  }

  const handleCopy = async () => {
    await Clipboard.setStringAsync(address);
    setCopied(true);
  };

  return (
    <ScreenBackground>
      <View style={styles.top}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          hitSlop={12}
          onPress={close}
        >
          <Ionicons name="close-circle-outline" size={28} color={colors.text} />
        </Pressable>
      </View>

      <View style={styles.body}>
        <Text style={styles.heading}>Select your receive address</Text>

        {/* Raised above its later siblings, so the open menu covers the QR
            card instead of sliding underneath it. */}
        <View style={styles.pickerLayer}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Asset: ${symbol}. Tap to change.`}
            accessibilityState={{ expanded: picking }}
            onPress={() => setPicking((open) => !open)}
            style={styles.picker}
          >
            <CoinIcon symbol={symbol} size={32} />
            <Text style={styles.pickerText}>{asset?.name ?? symbol}</Text>
            <Text style={styles.pickerSymbol}>{symbol}</Text>
            <Ionicons
              name={picking ? 'chevron-up' : 'chevron-down'}
              size={20}
              color={colors.text}
            />
          </Pressable>

          {picking ? (
            <Rise distance={-6} style={styles.menu}>
              {assets.map((option) => (
                <Pressable
                  key={option.symbol}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: option.symbol === symbol }}
                  onPress={() => {
                    setSymbol(option.symbol);
                    setPicking(false);
                    setCopied(false);
                  }}
                  style={({ pressed }) => [styles.menuRow, pressed && styles.menuRowPressed]}
                >
                  <CoinIcon symbol={option.symbol} size={26} />
                  <Text style={styles.menuText}>{option.name}</Text>
                  {option.symbol === symbol ? (
                    <Ionicons name="checkmark" size={18} color={colors.positive} />
                  ) : null}
                </Pressable>
              ))}
            </Rise>
          ) : null}
        </View>

        <Rise key={address} style={styles.glass}>
          <View style={styles.qr}>
            <QRCode value={address} size={180} backgroundColor="#FFFFFF" color="#000000" />
          </View>
        </Rise>

        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={`Copy ${symbol} address`}
          onPress={handleCopy}
          pressedScale={0.98}
        >
          <LinearGradient
            colors={colors.gradientHero}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={styles.addressPill}
          >
            <CoinIcon symbol={symbol} size={36} />
            <Text style={styles.address} selectable>
              {address}
            </Text>
          </LinearGradient>
        </PressableScale>

        <Text style={styles.hint}>
          {copied
            ? 'Copied to clipboard'
            : `Tap the ${isBitcoin ? 'Bitcoin' : symbol} address to copy`}
        </Text>

        {isBitcoin ? (
          <Card style={styles.notice}>
            <Ionicons name="information-circle-outline" size={20} color={colors.textMuted} />
            <Text style={styles.noticeText}>
              A native SegWit (BIP-84) address on Bitcoin mainnet, derived from your phrase. It is
              real money whatever network the Ethereum side is on.
            </Text>
          </Card>
        ) : symbol !== network.currencySymbol ? (
          <Card style={styles.notice}>
            <Ionicons name="warning-outline" size={20} color={colors.warning} />
            <Text style={styles.noticeText}>
              Only send {symbol} on {network.name} to this address. The same address exists on other
              chains, but {symbol} sent on one of them will not show up here.
            </Text>
          </Card>
        ) : !network.isMainnet ? (
          <Card style={styles.notice}>
            <Ionicons name="warning-outline" size={20} color={colors.warning} />
            <Text style={styles.noticeText}>
              This address is on {network.name}. Only send test coins here — real ETH sent to it on
              mainnet is a different balance entirely.
            </Text>
          </Card>
        ) : null}
      </View>

      <View style={styles.actions}>
        <Button
          label="Share address"
          variant="ghost"
          leading={<Ionicons name="share-outline" size={18} color={colors.text} />}
          onPress={() => Share.share({ message: address })}
        />
      </View>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  top: { alignItems: 'flex-end', paddingVertical: spacing.sm },
  body: { flex: 1, gap: spacing.lg },
  heading: { ...typography.body, color: colors.text, textAlign: 'center' },
  pickerLayer: { zIndex: 10, elevation: 10 },
  picker: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    height: 60,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.input,
    backgroundColor: colors.surface,
  },
  pickerText: { ...typography.body, color: colors.text, flex: 1 },
  pickerSymbol: { ...typography.bodySmall, color: colors.textMuted },
  menu: {
    position: 'absolute',
    top: 66,
    left: 0,
    right: 0,
    zIndex: 10,
    padding: spacing.sm,
    borderRadius: radius.input,
    backgroundColor: colors.backgroundElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.card,
  },
  menuRowPressed: { backgroundColor: colors.surfacePressed },
  menuText: { ...typography.body, color: colors.text, flex: 1 },
  glass: {
    alignSelf: 'center',
    padding: spacing.xxxl,
    borderRadius: radius.sheet,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    borderWidth: 1,
    borderColor: colors.border,
  },
  qr: { padding: spacing.lg, borderRadius: radius.sheet, backgroundColor: '#FFFFFF' },
  addressPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    paddingLeft: spacing.md,
    paddingRight: spacing.lg,
    borderRadius: radius.pill,
  },
  // Allowed to shrink and wrap: a 42-character address does not fit one line
  // at this size, and without both it ran out past the pill's edge.
  // Centred, so a wrapped 42-character address reads as one block, not a ragged line.
  address: {
    ...typography.bodySmall,
    color: colors.text,
    flex: 1,
    flexShrink: 1,
    minWidth: 0,
    textAlign: 'center',
  },
  hint: { ...typography.caption, color: colors.textMuted, textAlign: 'center' },
  notice: { flexDirection: 'row', gap: spacing.md, padding: spacing.lg },
  noticeText: { ...typography.caption, flex: 1, color: colors.textMuted },
  locked: { ...typography.body, color: colors.textMuted },
  actions: { paddingVertical: spacing.lg },
});
