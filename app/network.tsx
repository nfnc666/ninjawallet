import React from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';

import { Card, CoinIcon, ScreenBackground, ScreenHeader } from '@/components';
import { Rise, staggerDelay } from '@/motion';
import { openExternal } from '@/wallet/openExternal';
import { NETWORKS, type NetworkId } from '@/wallet/networks';
import { useWallet } from '@/wallet/WalletContext';
import { colors, radius, spacing, typography } from '@/theme';

/**
 * Picks the network the wallet shows and sends on.
 *
 * One address works on every network here, but each is its own ledger: coins
 * sent on Base do not appear on Ethereum. The screen says so, because sending
 * on the wrong network is the mistake this choice makes possible.
 */
export default function NetworkPicker() {
  const { network, setNetwork } = useWallet();

  const choose = (id: NetworkId) => {
    if (id === network.id) {
      router.back();
      return;
    }
    const apply = () => {
      setNetwork(id).catch(() => undefined);
      router.back();
    };
    // Leaving the test network is the one switch that puts real money at stake.
    if (!network.isMainnet && NETWORKS[id].isMainnet) {
      Alert.alert(
        `Switch to ${NETWORKS[id].name}?`,
        'This network moves real money. This wallet has not been security-audited — do not ' +
          'put in more than you are willing to lose.',
        [
          { text: 'Stay on testnet', style: 'cancel' },
          { text: 'Switch anyway', style: 'destructive', onPress: apply },
        ],
      );
      return;
    }
    apply();
  };

  const real = Object.values(NETWORKS).filter((candidate) => candidate.isMainnet);
  const test = Object.values(NETWORKS).filter((candidate) => !candidate.isMainnet);

  return (
    <ScreenBackground>
      <ScreenHeader title="Network" />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.body}>
        <Card style={styles.notice}>
          <Ionicons name="information-circle-outline" size={20} color={colors.warning} />
          <Text style={styles.noticeText}>
            Your address is the same on every network, but balances are separate. Always send
            and receive on the same network as the other side.
          </Text>
        </Card>

        {[
          { title: 'Networks', items: real },
          { title: 'Test network', items: test },
        ].map((group) => (
          <View key={group.title} style={styles.group}>
            <Text style={styles.groupTitle}>{group.title.toUpperCase()}</Text>
            {group.items.map((candidate, index) => {
              const selected = candidate.id === network.id;
              return (
                <Rise key={candidate.id} delay={staggerDelay(index, 40)}>
                  <Pressable
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                    accessibilityLabel={candidate.name}
                    onPress={() => choose(candidate.id)}
                    style={({ pressed }) => [
                      styles.row,
                      selected && styles.rowSelected,
                      pressed && styles.rowPressed,
                    ]}
                  >
                    <CoinIcon symbol={candidate.currencySymbol} size={36} />
                    <View style={styles.rowText}>
                      <Text style={styles.rowTitle}>{candidate.name}</Text>
                      <Text style={styles.rowSubtitle}>
                        {candidate.isMainnet
                          ? `Pays fees in ${candidate.currencySymbol}`
                          : 'Test funds, no value'}
                      </Text>
                    </View>
                    {selected ? (
                      <Ionicons name="checkmark-circle" size={22} color={colors.positive} />
                    ) : null}
                  </Pressable>
                </Rise>
              );
            })}
          </View>
        ))}

        {network.faucetUrl !== undefined ? (
          <Pressable
            accessibilityRole="link"
            onPress={() => openExternal(network.faucetUrl as string)}
            style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
          >
            <View style={styles.rowText}>
              <Text style={styles.rowTitle}>Get test coins</Text>
              <Text style={styles.rowSubtitle}>Opens a {network.name} faucet</Text>
            </View>
            <Ionicons name="open-outline" size={20} color={colors.textMuted} />
          </Pressable>
        ) : null}
      </ScrollView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.lg, paddingBottom: spacing.xxxl },
  notice: { flexDirection: 'row', gap: spacing.md, padding: spacing.lg },
  noticeText: { ...typography.bodySmall, flex: 1, color: colors.textMuted },
  group: { gap: spacing.sm },
  groupTitle: { ...typography.caption, color: colors.textMuted, letterSpacing: 1 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.transparent,
  },
  rowSelected: { borderColor: colors.gradient[0] },
  rowPressed: { backgroundColor: colors.surfacePressed },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { ...typography.body, color: colors.text },
  rowSubtitle: { ...typography.caption, color: colors.textMuted },
});
