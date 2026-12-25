import React, { useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Card, NinjaLogo, TextField } from '@/components';
import { PressableScale, Rise } from '@/motion';
import { colors, layout, radius, spacing, typography } from '@/theme';
import { t, msg } from '@/i18n';

/**
 * figma 249:3511 ("help-home"), with the content of 249:3228 ("support") and
 * 249:3382 ("help"): the gradient greeting, a link to the supported assets,
 * and the common questions under a search field.
 *
 * The design's "Ask a question — AI agent and team can help" card and its
 * Messages tab need a server and a support team behind them; neither exists.
 *
 * The design shows a live support chat. There is no support desk behind this
 * build, so offering a chat box would be a dead end at exactly the moment
 * someone is panicking about funds. This answers the questions a support desk
 * would field instead, and is blunt about what cannot be recovered.
 */
const FAQ = [
  {
    q: msg('Why is my transaction pending?'),
    a: msg('It has been sent but no block has included it yet. On Ethereum that is usually seconds; on Bitcoin it depends on the fee rate you chose against everyone else\'s, from minutes to hours when the network is busy. Pending coins are shown apart from your balance until they confirm. The app cannot speed up a transaction once it is sent.'),
  },
  {
    q: msg('How do I refresh my wallet?'),
    a: msg('Pull down on the wallet screen, a coin, or the history. Balances are read live from the chain each time; nothing is cached on a server, because there is no server.'),
  },
  {
    q: msg('What can I do if my Bitcoin transaction failed?'),
    a: msg('If it was never broadcast, the error says why — most often the fee was below what nodes relay, or a coin it spent was already spent. Nothing left your wallet; try again. A broadcast Bitcoin transaction cannot fail in the way an Ethereum one can: it is either confirmed or still waiting.'),
  },
  {
    q: msg('Does Ninja Wallet have transaction fees to send or receive?'),
    a: msg('No. Sending pays the network fee, which goes to miners or validators and is shown before you sign. Receiving costs nothing. A swap may include a Ninja Wallet fee of at most 1%, shown in the quote before you sign. Fiat purchases go through a third party, who may charge their own fees.'),
  },
  {
    q: msg('I lost my recovery phrase. Can you restore my wallet?'),
    a: msg('No. Nobody can. The phrase is the only copy of your keys — it is not stored on any server, so there is nothing to reset. This is the trade-off of self-custody: no one can lock you out, and no one can let you back in.'),
  },
  {
    q: msg('I sent coins to the wrong address.'),
    a: msg('Confirmed transactions cannot be reversed by anyone, including us. If the address belongs to an exchange, contact their support quickly — they sometimes recover mistaken deposits. Otherwise the funds are with whoever controls that address.'),
  },
  {
    q: msg('Someone asked for my recovery phrase to help me.'),
    a: msg('It is a theft attempt, without exception. No support agent, airdrop, wallet or exchange ever needs your phrase. Anyone who has it can empty your wallet immediately and permanently.'),
  },
  {
    q: msg('My balance shows a dash or an old figure.'),
    a: msg('That means the node could not be reached, not that funds are missing. Your balance lives on the chain, not in this app. Pull to refresh, and check the same address in a block explorer to confirm.'),
  },
  {
    q: msg('Can I try the app without real money?'),
    a: msg('Yes. Under Settings › Network, switch to the Sepolia test network. Its coins are free and worthless, so mistakes cost nothing. This wallet has not been security-audited, so trying it there first is a good idea.'),
  },
  {
    q: msg('Can I use my phrase in another wallet?'),
    a: msg('Yes. It is a standard BIP-39 phrase and the addresses follow the registered paths (BIP-44 for Ethereum, BIP-84 for Bitcoin), so any compliant wallet will derive the same addresses.'),
  },
  {
    q: msg('Is there a test mode for Bitcoin?'),
    a: msg('No. The Sepolia setting only covers the Ethereum side. Your Bitcoin address is on mainnet whatever that setting says, so a Bitcoin send always moves real money. Only confirmed coins are spent, and the fee and the change are shown before anything is signed. Send a small amount first.'),
  },
] as const;

const LINKS = [
  {
    icon: 'book-outline',
    label: msg('How self-custody works'),
    url: 'https://ethereum.org/en/wallets/',
  },
  {
    icon: 'shield-outline',
    label: msg('Spotting crypto scams'),
    url: 'https://ethereum.org/en/security/',
  },
] as const;

export default function Support() {
  const [open, setOpen] = useState<number | null>(null);
  const [query, setQuery] = useState('');

  const needle = query.trim().toLowerCase();
  const matches = FAQ.map((entry, index) => ({ entry, index })).filter(
    ({ entry }) =>
      needle === '' ||
      t(entry.q).toLowerCase().includes(needle) ||
      t(entry.a).toLowerCase().includes(needle),
  );

  const close = () => (router.canGoBack() ? router.back() : router.replace('/(wallet)'));

  return (
    <View style={styles.root}>
      <LinearGradient
        colors={colors.gradientHero}
        start={{ x: 0.2, y: 0 }}
        end={{ x: 0.8, y: 1 }}
        style={styles.head}
      >
        <SafeAreaView edges={['top']} style={styles.headInner}>
          <View style={styles.headTop}>
            <View style={styles.avatar}>
              <NinjaLogo size={44} />
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('Close')}
              hitSlop={12}
              onPress={close}
            >
              <Ionicons name="close" size={26} color={colors.text} />
            </Pressable>
          </View>
          <Rise>
            <Text style={styles.greeting}>{t('hi there!\nHow can we help?')}</Text>
          </Rise>
          <PressableScale
            accessibilityRole="button"
            onPress={() => router.push('/assets')}
            pressedScale={0.98}
            style={styles.assetsButton}
          >
            <Text style={styles.assetsText}>{t('Supported assets')}</Text>
          </PressableScale>
        </SafeAreaView>
      </LinearGradient>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
      >
        <Card style={styles.notice}>
          <Ionicons name="chatbubble-ellipses-outline" size={20} color={colors.warning} />
          <Text style={styles.noticeText}>{t('There is no live support chat, and there never will be one that asks for your keys. Anyone contacting you claiming to be Ninja Wallet support is an impostor.')}</Text>
        </Card>

        <Card style={styles.faqCard}>
          <TextField
            value={query}
            onChangeText={(text) => {
              setQuery(text);
              setOpen(null);
            }}
            placeholder={t('Search for help')}
            icon="search"
            autoCapitalize="none"
            autoCorrect={false}
          />

          {matches.length === 0 ? (
            <Text style={styles.empty}>{t('Nothing matches “{query}”.', { query: query.trim() })}</Text>
          ) : (
            matches.map(({ entry, index }) => {
              const expanded = open === index;
              return (
                <Pressable
                  key={entry.q}
                  accessibilityRole="button"
                  accessibilityState={{ expanded }}
                  onPress={() => setOpen(expanded ? null : index)}
                  style={({ pressed }) => [styles.faq, pressed && styles.faqPressed]}
                >
                  <View style={styles.faqHead}>
                    <Text style={styles.question}>{t(entry.q)}</Text>
                    <Ionicons
                      name={expanded ? 'chevron-down' : 'chevron-forward'}
                      size={18}
                      color={colors.textMuted}
                    />
                  </View>
                  {expanded ? (
                    <Rise distance={6}>
                      <Text style={styles.answer}>{t(entry.a)}</Text>
                    </Rise>
                  ) : null}
                </Pressable>
              );
            })
          )}
        </Card>

        <Text style={styles.sectionTitle}>{t('Read more')}</Text>

        {LINKS.map((link) => (
          <Pressable
            key={link.url}
            accessibilityRole="link"
            onPress={() => Linking.openURL(link.url)}
            style={({ pressed }) => [styles.link, pressed && styles.faqPressed]}
          >
            <Ionicons name={link.icon} size={20} color={colors.textMuted} />
            <Text style={styles.linkLabel}>{t(link.label)}</Text>
            <Ionicons name="open-outline" size={18} color={colors.textMuted} />
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  head: { borderBottomLeftRadius: radius.sheet, borderBottomRightRadius: radius.sheet },
  headInner: {
    paddingHorizontal: layout.screenPadding,
    paddingBottom: spacing.xl,
    gap: spacing.lg,
  },
  headTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: spacing.md,
  },
  avatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
  },
  greeting: { ...typography.headline, color: colors.text },
  assetsButton: {
    height: 52,
    borderRadius: radius.card,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.text,
  },
  assetsText: { ...typography.bodySmall, color: colors.textMuted, textDecorationLine: 'underline' },
  faqCard: { gap: spacing.sm, padding: spacing.md },
  empty: { ...typography.bodySmall, color: colors.textMuted, padding: spacing.md },
  body: {
    gap: spacing.md,
    paddingTop: spacing.lg,
    paddingHorizontal: layout.screenPadding,
    paddingBottom: spacing.xxxl,
  },
  notice: { flexDirection: 'row', gap: spacing.md, padding: spacing.lg },
  noticeText: { ...typography.bodySmall, flex: 1, color: colors.textMuted },
  sectionTitle: { ...typography.title, color: colors.text, marginTop: spacing.lg },
  faq: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
  },
  faqPressed: { backgroundColor: colors.surfacePressed },
  faqHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  question: { ...typography.body, color: colors.text, flex: 1 },
  answer: { ...typography.bodySmall, color: colors.textMuted },
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
  },
  linkLabel: { ...typography.body, color: colors.text, flex: 1 },
});
