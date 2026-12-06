import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';

import { Card, ScreenBackground, ScreenHeader } from '@/components';
import { PressableScale, Rise, staggerDelay } from '@/motion';
import { colors, radius, spacing, typography } from '@/theme';

const ROWS = [
  {
    icon: 'layers-outline',
    title: 'Multiple addresses',
    body: 'Off. This wallet receives on one address — the one under Receive — and reads its balance from there. Coins sent to another address of your phrase stay yours and recoverable, but are not shown here.',
  },
  {
    icon: 'copy-outline',
    title: 'Legacy address',
    body: 'Not derived. Your address is native SegWit (bc1q…), which every current wallet and exchange can pay. Coins on an old 1… or 3… address can be moved in with "Add Bitcoin from private keys".',
  },
  {
    icon: 'git-branch-outline',
    title: 'Taproot address',
    body: 'Not derived. Receiving on Taproot (bc1p…) is not offered. Coins on a Taproot address can still be moved in with a private key.',
  },
] as const;

/**
 * figma 249:2187 ("bitcoin setting") — the private-key import card over three
 * address options.
 *
 * The design draws the three options as switches. Turning one on would mean
 * deriving and watching another address type, which this build does not do,
 * so each row says plainly what is the case rather than offering a switch
 * that changes nothing.
 */
export default function BitcoinSettings() {
  return (
    <ScreenBackground>
      <ScreenHeader title="Bitcoin setting" />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.body}>
        <Rise>
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="Add Bitcoin from private keys"
            onPress={() => router.push('/bitcoin/import')}
            pressedScale={0.98}
          >
            <LinearGradient
              colors={colors.gradientHero}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 1 }}
              style={styles.importCard}
            >
              <View style={styles.importHead}>
                <Ionicons name="add" size={24} color={colors.text} />
                <Text style={styles.importTitle}>Add Bitcoin from private keys</Text>
                <Ionicons name="chevron-forward" size={20} color={colors.text} />
              </View>
              <View style={styles.rule} />
              <Text style={styles.importBody}>
                Move bitcoin into Ninja Wallet using private keys from paper wallets, Bitcoin ATMs
                or any other wallet.
              </Text>
            </LinearGradient>
          </PressableScale>
        </Rise>

        {ROWS.map((row, index) => (
          <Rise key={row.title} delay={staggerDelay(index + 1)}>
            <Card style={styles.row}>
              <View style={styles.rowHead}>
                <Ionicons name={row.icon} size={22} color={colors.text} />
                <Text style={styles.rowTitle}>{row.title}</Text>
                <Ionicons name="remove-circle-outline" size={22} color={colors.textMuted} />
              </View>
              <View style={styles.rowRule} />
              <Text style={styles.rowBody}>{row.body}</Text>
            </Card>
          </Rise>
        ))}
      </ScrollView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.lg, paddingBottom: spacing.xxxl },
  importCard: { gap: spacing.md, padding: spacing.xl, borderRadius: radius.sheet },
  importHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  importTitle: { ...typography.body, color: colors.text, flex: 1 },
  rule: { height: 1, marginLeft: 36, backgroundColor: 'rgba(255, 255, 255, 0.35)' },
  importBody: { ...typography.bodySmall, color: colors.text, marginLeft: 36 },
  row: { gap: spacing.md, padding: spacing.xl, borderRadius: radius.sheet },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  rowTitle: { ...typography.body, color: colors.text, flex: 1 },
  rowRule: { height: 1, marginLeft: 34, backgroundColor: colors.border },
  rowBody: { ...typography.bodySmall, color: colors.textMuted, marginLeft: 34 },
});
