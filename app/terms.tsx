import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Card, ScreenBackground, ScreenHeader } from '@/components';
import { colors, spacing, typography } from '@/theme';
import { t, msg } from '@/i18n';

/**
 * figma 249:2589 ("terms and conditions").
 *
 * Written as what it actually is: a statement of what this software does and
 * does not do. The points that matter are the ones about irreversibility and
 * the absence of any recovery path — burying those in boilerplate would defeat
 * the purpose of showing them at all.
 */
const SECTIONS = [
  {
    title: msg('You hold the keys'),
    body: msg('Ninja Wallet generates your keys on this device and encrypts them here. There is no account, no server holding a copy, and no password reset. If you lose your recovery phrase, nobody can restore your funds — not the developers, not anyone.'),
  },
  {
    title: msg('Transactions are final'),
    body: msg('A confirmed blockchain transaction cannot be reversed, cancelled or refunded by anyone. Sending to a wrong address, on the wrong network, or in the wrong amount is permanent. Check every transfer before you confirm it.'),
  },
  {
    title: msg('This software is unaudited'),
    body: msg('It has not been reviewed by an independent security firm. A test network with valueless coins is available under Settings › Network for trying it out. Using it with real funds is your decision and your risk, and you should not put in more than you are willing to lose.'),
  },
  {
    title: msg('No warranty'),
    body: msg('The software is provided as is, without warranty of any kind. The authors are not liable for lost funds, failed transactions, or damages arising from its use — including from bugs in this software.'),
  },
  {
    title: msg('Third-party services'),
    body: msg('Prices, transaction history, NFT data, swaps and fiat purchases are provided by third parties, each with their own terms and privacy practices. Querying them reveals your addresses to them. Swaps and purchases are transactions with those services, not with us.'),
  },
  {
    title: msg('Fees'),
    body: msg('Every transaction pays a network fee to the blockchain, never to us. Sending and receiving carry no app fee. A swap may include a Ninja Wallet fee of at most 1% of what you receive; when it applies, it is shown in the quote before you sign. Purchases through the fiat provider carry that provider’s own fees.'),
  },
  {
    title: msg('Your responsibilities'),
    body: msg('Keep your recovery phrase offline and private. Never enter it into a website, an app, or a message to anyone claiming to be support. Verify addresses before sending. Keep your device and its operating system up to date.'),
  },
  {
    title: msg('Legal and tax'),
    body: msg('Crypto rules differ by country and change often. Whether you may use this software, and what you owe on what you do with it, is yours to determine. Nothing here is financial, legal or tax advice.'),
  },
] as const;

export default function Terms() {
  return (
    <ScreenBackground>
      <ScreenHeader title={t('Terms')} />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.body}>
        <Card style={styles.notice}>
          <Ionicons name="warning-outline" size={20} color={colors.warning} />
          <Text style={styles.noticeText}>{t('The short version: you are your own bank. That means no one can freeze your funds, and no one can get them back for you either.')}</Text>
        </Card>

        {SECTIONS.map((section, index) => (
          <View key={section.title} style={styles.section}>
            <Text style={styles.sectionTitle}>
              {index + 1}. {t(section.title)}
            </Text>
            <Text style={styles.sectionBody}>{t(section.body)}</Text>
          </View>
        ))}

        <Text style={styles.footer}>{t('Ninja Wallet is open source. What it does is exactly what the code in this repository does — you are free to read it before trusting it.')}</Text>
      </ScrollView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.xl, paddingBottom: spacing.xxxl },
  notice: { flexDirection: 'row', gap: spacing.md, padding: spacing.lg },
  noticeText: { ...typography.bodySmall, flex: 1, color: colors.textMuted },
  section: { gap: spacing.sm },
  sectionTitle: { ...typography.body, color: colors.text },
  sectionBody: { ...typography.bodySmall, color: colors.textMuted },
  footer: { ...typography.caption, color: colors.textMuted },
});
