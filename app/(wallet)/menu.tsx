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
  { label: 'Markets', icon: 'stats-chart', href: '/market', tint: colors.gradient[0] },
  { label: 'Assets', icon: 'albums', href: '/assets', tint: colors.gradient[1] },
  { label: "NFT's", icon: 'images', href: '/nfts', tint: colors.gradient[1] },
  { label: 'Staking', icon: 'layers', href: '/stake', tint: colors.gradient[0] },
];

const SHORTCUTS: Entry[][] = [
  [
    { label: 'Security', icon: 'shield-checkmark', href: '/security', tint: colors.gradient[0] },
    { label: 'History', icon: 'time', href: '/history', tint: colors.gradient[1] },
    { label: 'Setting', icon: 'settings', href: '/(wallet)/settings', tint: colors.gradient[0] },
    { label: 'Support', icon: 'help-buoy', href: '/support', tint: colors.gradient[1] },
  ],
  [
    { label: 'Swap', icon: 'swap-horizontal', href: '/(wallet)/swap', tint: colors.gradient[1] },
    { label: 'Buy', icon: 'card', href: '/buy', tint: colors.gradient[0] },
    {
      label: 'Sell',
      icon: 'cash',
      href: { pathname: '/buy', params: { side: 'sell' } },
      tint: colors.gradient[1],
    },
    { label: 'Currency', icon: 'globe', href: '/currency', tint: colors.gradient[0] },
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
            <NinjaLogo size={96} />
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
                <Text style={styles.shortcutLabel} numberOfLines={1}>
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
    alignItems: 'center',
    gap: spacing.md,
    marginBottom: spacing.sm,
  },
  avatar: {
    width: 112,
    height: 112,
    borderRadius: 56,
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
    height: 100,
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
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: colors.surfacePressed,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shortcutLabel: {
    ...typography.caption,
    color: colors.text,
  },
});
