import React, { useState } from 'react';
import { Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Button, Card, CoinIcon, ScreenBackground, ScreenHeader } from '@/components';
import { useWallet } from '@/wallet/WalletContext';
import { colors, spacing, typography } from '@/theme';

/**
 * figma 249:1263 ("staking").
 *
 * Deliberately informational. Staking in-app would mean sending funds into a
 * third-party contract from a wallet that has not been audited, and the design
 * shows headline yields that no honest build can quote without a live source.
 * So this explains the trade-offs and hands off, rather than printing an APR
 * someone might act on.
 */
const OPTIONS = [
  {
    icon: 'server-outline',
    title: 'Run your own validator',
    body: 'Needs 32 ETH and a machine that stays online. No one else holds your stake.',
    caveat: 'Downtime can result in penalties. Withdrawal times vary.',
    url: 'https://ethereum.org/en/staking/solo/',
  },
  {
    icon: 'water-outline',
    title: 'Liquid staking',
    body: 'Some pools issue a tradable token that represents your share of the stake.',
    caveat: 'You take on the protocol’s smart-contract risk, and the token can trade below the coin it represents.',
    url: 'https://ethereum.org/en/staking/pools/',
  },
  {
    icon: 'business-outline',
    title: 'Staking through an exchange',
    body: 'The exchange runs the validator and manages withdrawals.',
    caveat: 'The exchange holds your coins. You may lose access if it fails.',
    url: 'https://ethereum.org/en/staking/',
  },
] as const;

export default function Stake() {
  const { network } = useWallet();
  const [failedLink, setFailedLink] = useState<string | null>(null);

  return (
    <ScreenBackground glow>
      <ScreenHeader title="Staking" />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.body}>
        <View style={styles.hero}>
          <CoinIcon symbol="ETH" size={64} />
          <Text style={styles.headline}>Ethereum staking</Text>
          <Text style={styles.subhead}>
            Validators help secure Ethereum by staking ETH. Rewards vary and penalties can apply.
          </Text>
        </View>

        <Card style={styles.notice}>
          <Ionicons name="warning-outline" size={20} color={colors.warning} />
          <Text style={styles.noticeText}>
            {network.id !== 'ethereum' ? `Your wallet is on ${network.name}. ` : ''}
            This guide covers Ethereum mainnet. Ninja Wallet does not stake funds.
          </Text>
        </Card>

        {OPTIONS.map((option) => (
          <Card key={option.title} style={styles.option}>
            <View style={styles.optionHead}>
              <Ionicons name={option.icon} size={22} color={colors.gradient[1]} />
              <Text style={styles.optionTitle}>{option.title}</Text>
            </View>
            <Text style={styles.optionBody}>{option.body}</Text>
            <Text style={styles.optionCaveat}>{option.caveat}</Text>
            <Button
              label="Read on ethereum.org"
              accessibilityLabel={`${option.title} on ethereum.org`}
              variant="ghost"
              leading={<Ionicons name="open-outline" size={18} color={colors.text} />}
              onPress={() => {
                setFailedLink(null);
                Linking.openURL(option.url).catch(() => setFailedLink(option.url));
              }}
            />
            {failedLink === option.url ? (
              <Text selectable accessibilityRole="alert" style={styles.optionCaveat}>
                Could not open the browser. Copy this link to try again. {option.url}
              </Text>
            ) : null}
          </Card>
        ))}

      </ScrollView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.lg, paddingBottom: spacing.xxxl },
  hero: { alignItems: 'center', gap: spacing.md },
  headline: { ...typography.headline, color: colors.text },
  subhead: { ...typography.bodySmall, color: colors.textMuted, textAlign: 'center' },
  notice: { flexDirection: 'row', gap: spacing.md, padding: spacing.lg },
  noticeText: { ...typography.bodySmall, flex: 1, color: colors.textMuted },
  option: { gap: spacing.sm, padding: spacing.lg },
  optionHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  optionTitle: { ...typography.body, color: colors.text, flexShrink: 1 },
  optionBody: { ...typography.bodySmall, color: colors.textMuted },
  optionCaveat: { ...typography.caption, color: colors.warning },
});
