import React from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';

import { Button, Card, NinjaLogo, ScreenBackground, ScreenHeader } from '@/components';
import { Pop } from '@/motion';
import { openExternal } from '@/wallet/openExternal';
import { useNfts } from '@/wallet/useNfts';
import { useWallet } from '@/wallet/WalletContext';
import { colors, radius, spacing, typography } from '@/theme';

/**
 * figma 249:2656 ("nft gallery") — a grid of the collectibles this address
 * holds, read from the same keyless explorer API as the transaction history.
 */
export default function NftGallery() {
  const { network, addresses } = useWallet();
  const { items, loading, error, refresh } = useNfts(network, addresses?.evm ?? null);

  return (
    <ScreenBackground>
      <ScreenHeader title="Gallery" />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.body}
        refreshControl={
          <RefreshControl refreshing={loading} onRefresh={refresh} tintColor={colors.text} />
        }
      >
        {error !== null ? (
          <Card style={styles.notice}>
            <Text style={styles.noticeText}>{error}</Text>
            <Button label="Try again" variant="ghost" onPress={refresh} />
          </Card>
        ) : loading && items.length === 0 ? (
          <ActivityIndicator color={colors.text} style={styles.spinner} />
        ) : items.length === 0 ? (
          // figma 249:2656: the welcome card stands in for an empty grid.
          <View style={styles.empty}>
            <Pop>
              <LinearGradient
                colors={colors.gradientHero}
                start={{ x: 0, y: 0 }}
                end={{ x: 0.4, y: 1 }}
                style={styles.welcome}
              >
                <NinjaLogo size={84} />
                <Text style={styles.welcomeKicker}>Welcome to your</Text>
                <Text style={styles.welcomeTitle}>NFT Gallery</Text>
              </LinearGradient>
            </Pop>
            <Text style={styles.emptyText}>
              NFTs you receive on {network.name} will appear here
            </Text>
          </View>
        ) : (
          <View style={styles.grid}>
            {items.map((item) => (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityLabel={`${item.name}, ${item.collection}`}
                onPress={() =>
                  openExternal(network.explorerAddressUrl(item.id.split(':')[0] as string))
                }
                style={({ pressed }) => [styles.tile, pressed && styles.tilePressed]}
              >
                {item.imageUrl !== null ? (
                  <Image
                    source={{ uri: item.imageUrl }}
                    style={styles.image}
                    resizeMode="cover"
                    accessibilityIgnoresInvertColors
                  />
                ) : (
                  <View style={[styles.image, styles.imageFallback]}>
                    <Ionicons name="image-outline" size={28} color={colors.textMuted} />
                  </View>
                )}
                <View style={styles.tileText}>
                  <Text style={styles.tileName} numberOfLines={1}>
                    {item.name}
                  </Text>
                  <Text style={styles.tileCollection} numberOfLines={1}>
                    {item.collection}
                  </Text>
                </View>
              </Pressable>
            ))}
          </View>
        )}

        <Text style={styles.disclaimer}>
          Names and images come from each contract&apos;s own metadata, which its deployer controls.
          Treat an unexpected NFT as spam: opening links from one is how wallet-drainer scams
          start.
        </Text>
      </ScrollView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.lg, paddingBottom: spacing.xxxl },
  spinner: { marginTop: spacing.xxl },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: spacing.md,
  },
  tile: {
    width: '48%',
    borderRadius: radius.card,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  tilePressed: { backgroundColor: colors.surfacePressed },
  image: { width: '100%', aspectRatio: 1, backgroundColor: colors.backgroundElevated },
  imageFallback: { alignItems: 'center', justifyContent: 'center' },
  tileText: { padding: spacing.md, gap: 2 },
  tileName: { ...typography.bodySmall, color: colors.text },
  tileCollection: { ...typography.caption, color: colors.textMuted },
  empty: { alignItems: 'center', gap: spacing.xxl, paddingTop: spacing.xxl },
  welcome: {
    width: 290,
    aspectRatio: 1,
    borderRadius: radius.sheet,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  welcomeKicker: { ...typography.body, color: colors.text, marginTop: spacing.lg },
  welcomeTitle: { ...typography.headline, color: colors.text },
  emptyText: { ...typography.bodySmall, color: colors.textMuted, textAlign: 'center' },
  notice: { gap: spacing.md, padding: spacing.lg, alignItems: 'flex-start' },
  noticeText: { ...typography.bodySmall, color: colors.textMuted },
  disclaimer: { ...typography.caption, color: colors.textMuted },
});
