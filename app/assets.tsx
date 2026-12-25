import React, { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { ScreenBackground, ScreenHeader, TextField } from '@/components';
import { Rise, staggerDelay } from '@/motion';
import { PortfolioRow } from '@/components/PortfolioRow';
import { usePortfolio } from '@/wallet/usePortfolio';
import { colors, radius, spacing, typography } from '@/theme';

/**
 * figma 249:1408 ("assets") — every asset the wallet holds, searchable, with
 * its amount, its value and its 24-hour move.
 *
 * The design's list runs to BNB, PEPE, Avax and more. This lists what this
 * wallet can actually read a balance for; a row for a chain it does not
 * connect to would show a number nobody checked. The filter button narrows
 * the list to what is held.
 */
export default function Assets() {
  const { wallet, rows: assets, missing, loading, refresh, priceError } = usePortfolio();
  const [query, setQuery] = useState('');
  const [heldOnly, setHeldOnly] = useState(false);
  const needle = query.trim().toLowerCase();
  const rows = assets
    .filter(
      ({ asset }) =>
        needle === '' ||
        asset.symbol.toLowerCase().includes(needle) ||
        asset.name.toLowerCase().includes(needle),
    )
    .filter(({ held }) => wallet.hideBalances || !heldOnly || (held !== null && held > 0n))
    // Largest holding first; anything that could not be valued keeps its place
    // after the valued ones rather than sorting as if it were worth zero.
    .sort((a, b) => {
      if (wallet.hideBalances) return 0;
      if (a.value === null) return b.value === null ? 0 : 1;
      if (b.value === null) return -1;
      return b.value - a.value;
    });


  return (
    <ScreenBackground>
      <ScreenHeader title="Assets" />

      <View style={styles.searchRow}>
        <View style={styles.search}>
          <TextField
            value={query}
            onChangeText={setQuery}
            placeholder="Search…"
            icon="search"
            autoCapitalize="none"
            autoCorrect={false}
          />
        </View>
        <Pressable
          accessibilityRole="switch"
          disabled={wallet.hideBalances}
          accessibilityLabel="Only show assets I hold"
          accessibilityState={{ checked: heldOnly }}
          onPress={() => setHeldOnly((value) => !value)}
          style={[styles.filter, heldOnly && styles.filterActive]}
        >
          <Ionicons name="options-outline" size={22} color={colors.text} />
        </Pressable>
      </View>

      {wallet.hideBalances ? <Text style={styles.filterNote}>Balances hidden</Text> : heldOnly ? <Text style={styles.filterNote}>Showing only what you hold</Text> : null}

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.list}
        refreshControl={
          <RefreshControl
            refreshing={loading}
            onRefresh={refresh}
            tintColor={colors.text}
          />
        }
      >
        {!loading && (missing.length > 0 || priceError) ? (
          <Pressable accessibilityRole="button" onPress={refresh} style={styles.retry}>
            <Text style={styles.filterNote}>
              {missing.length > 0 ? `Balances unavailable: ${missing.join(', ')}` : 'Prices unavailable'}
            </Text>
            <Text style={styles.retryLabel}>Try again</Text>
          </Pressable>
        ) : null}
        {rows.length === 0 && (loading || missing.length) && heldOnly ? null : rows.length === 0 ? (
          <Text style={styles.empty}>
            {needle !== '' ? `Nothing matches “${query.trim()}”.` : 'You do not hold anything yet.'}
          </Text>
        ) : (
          rows.map((row, index) => (
            <Rise key={row.asset.symbol} delay={staggerDelay(index)}>
              <PortfolioRow row={row} wallet={wallet} />
            </Rise>
          ))
        )}
      </ScrollView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  retry: { backgroundColor: colors.surface, borderRadius: radius.card, padding: spacing.md },
  retryLabel: { ...typography.bodySmall, color: colors.accent, marginVertical: spacing.sm },
  searchRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  search: { flex: 1 },
  filter: {
    width: 52,
    height: 52,
    borderRadius: radius.input,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterActive: { borderColor: colors.text },
  filterNote: { ...typography.caption, color: colors.textMuted, marginTop: spacing.sm },
  list: { gap: spacing.md, paddingTop: spacing.lg, paddingBottom: spacing.xxxl },
  empty: { ...typography.bodySmall, color: colors.textMuted, textAlign: 'center' },
});
