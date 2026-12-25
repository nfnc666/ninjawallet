import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router, type Href } from 'expo-router';

import { NinjaLogo, ScreenBackground } from '@/components';
import { PressableScale, Rise, staggerDelay } from '@/motion';
import { colors, radius, spacing, typography } from '@/theme';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

interface Entry {
  label: string;
  icon: IconName;
  href: Href;
  /** Alternates the brand's two ends, as the design's glyphs do. */
  tint: string;
}

/**
 * figma 249:1560 ("settings", the fourth tab) — the hub that reaches every
 * screen not on the tab bar.
 *
 * The design's tiles differ in two places. "Web3" would be an in-app dapp
 * browser, which this wallet does not have; Markets takes its place, since
 * that screen exists. "Refer & Earn" needs a server that tracks referrals and
 * pays them out; there is none, so it is left out rather than shown dead.
 */
const TILES: Entry[] = [
  { label: 'Markets', icon: 'stats-chart', href: '/market', tint: '#D1A7FF' },
  { label: 'Assets', icon: 'albums', href: '/assets', tint: colors.accent },
  { label: 'NFTs', icon: 'images', href: '/nfts', tint: colors.accent },
  { label: 'Staking', icon: 'layers', href: '/stake', tint: '#D1A7FF' },
];

const SHORTCUTS: Entry[][] = [
  [
    { label: 'Security', icon: 'shield-checkmark', href: '/security', tint: '#D1A7FF' },
    { label: 'History', icon: 'time', href: '/history', tint: colors.accent },
    { label: 'Settings', icon: 'settings', href: '/(wallet)/settings', tint: '#D1A7FF' },
    { label: 'Support', icon: 'help-buoy', href: '/support', tint: colors.accent },
  ],
  [
    { label: 'Swap', icon: 'swap-horizontal', href: '/(wallet)/swap', tint: colors.accent },
    { label: 'Buy', icon: 'card', href: '/buy', tint: '#D1A7FF' },
    {
      label: 'Sell',
      icon: 'cash',
      href: { pathname: '/buy', params: { side: 'sell' } },
      tint: colors.accent,
    },
    { label: 'Currency', icon: 'globe', href: '/currency', tint: '#D1A7FF' },
  ],
];

export default function Menu() {
  return (
    <ScreenBackground>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.body}
      >
        <Rise style={styles.identity}>
          <View style={styles.avatar}>
            <NinjaLogo size={56} />
          </View>
          <Text style={styles.name}>Ninja Wallet</Text>
        </Rise>

        <View style={styles.tiles}>
          {TILES.map((entry, index) => (
            <Rise key={entry.label} delay={staggerDelay(index, 60)} style={styles.tileCell}>
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel={entry.label}
                onPress={() => router.push(entry.href)}
                style={styles.tile}
              >
                <Ionicons name={entry.icon} size={26} color={entry.tint} />
                <Text style={styles.tileLabel}>{entry.label}</Text>
              </PressableScale>
            </Rise>
          ))}
        </View>

        {SHORTCUTS.map((group, groupIndex) => (
          <Rise
            key={group[0]?.label}
            delay={staggerDelay(TILES.length + groupIndex, 60)}
            style={styles.group}
          >
            {group.map((entry) => (
              <PressableScale
                key={entry.label}
                accessibilityRole="button"
                accessibilityLabel={entry.label}
                onPress={() => router.push(entry.href)}
                style={styles.shortcut}
              >
                <View style={styles.circle}>
                  <Ionicons name={entry.icon} size={26} color={entry.tint} />
                </View>
                <Text style={styles.shortcutLabel}>
                  {entry.label}
                </Text>
              </PressableScale>
            ))}
          </Rise>
        ))}
      </ScrollView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  body: {
    paddingTop: spacing.xxl,
    paddingBottom: spacing.xxxl,
    gap: spacing.lg,
  },
  identity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginBottom: spacing.sm,
  },
  avatar: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: {
    ...typography.title,
    color: colors.text,
  },
  tiles: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: spacing.lg,
  },
  tileCell: {
    width: '48%',
  },
  tile: {
    minHeight: 94,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  tileLabel: {
    ...typography.bodySmall,
    color: colors.text,
  },
  group: {
    flexDirection: 'row',
    borderRadius: radius.card,
    backgroundColor: colors.surface,
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.sm,
  },
  shortcut: {
    width: '25%',
    alignItems: 'center',
    gap: spacing.sm,
  },
  circle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.surfacePressed,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shortcutLabel: {
    ...typography.caption,
    color: colors.text,
  },
});
