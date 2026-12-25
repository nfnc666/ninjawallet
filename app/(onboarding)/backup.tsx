import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, AppState, ScrollView, StyleSheet, Text, View } from 'react-native';
import { copySecret } from '@/wallet/secretClipboard';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';

import { Button, Card, ScreenBackground, ScreenHeader } from '@/components';
import { getDraftPhrase } from '@/wallet/onboardingDraft';
import { colors, radius, spacing, typography } from '@/theme';
import { useSecretOnScreen } from '@/security/useSecretOnScreen';

/**
 * Shows the twelve words for the user to write down.
 *
 * Words stay hidden behind a blur-style cover until the user asks to see them,
 * so the phrase is not sitting on screen in a coffee shop or a screen share.
 */
export default function BackupPhrase() {
  // Read once, when the screen opens. The draft is cleared the moment the
  // wallet is saved, while this screen can still be mounted under the next
  // one; reading it on every render sent a freshly created wallet back to
  // the welcome screen.
  const [phrase] = useState(getDraftPhrase);
  const words = useMemo(() => phrase?.split(' ') ?? [], [phrase]);
  const [revealed, setRevealed] = useState(false);
  useSecretOnScreen(revealed);
  useFocusEffect(useCallback(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') setRevealed(false);
    });
    return () => {
      subscription.remove();
      setRevealed(false);
    };
  }, []));

  useEffect(() => {
    // Deep-linked straight here, or the draft was cleared — start over rather
    // than showing an empty grid.
    if (phrase === null) router.replace('/(onboarding)/welcome');
  }, [phrase]);

  if (phrase === null) return null;

  const handleCopy = async () => {
    Alert.alert(
      'Copy to clipboard?',
      'Other apps can read the clipboard, and it may sync to your other devices. It is emptied after 60 seconds. Writing the words on paper is safer.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Copy anyway',
          style: 'destructive',
          onPress: () => {
            copySecret(phrase).catch(() => Alert.alert('Could not copy', 'Write the words down on paper instead.'));
          },
        },
      ],
    );
  };

  return (
    <ScreenBackground>
      <ScreenHeader title="Recovery phrase" />

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <Text style={styles.headline}>Write these {words.length} words down</Text>
        <Text style={styles.subhead}>
          In order, on paper. Afterwards it is only shown again on this device, behind your passcode.
        </Text>

        <View style={styles.grid}>
          {words.map((word, index) => (
            <View key={index} style={styles.wordChip}>
              <Text style={styles.wordIndex}>{index + 1}</Text>
              <Text style={styles.word} numberOfLines={1} adjustsFontSizeToFit>{revealed ? word : '••••••'}</Text>
            </View>
          ))}
        </View>

        {!revealed ? (
          <Button label="Tap to reveal" variant="ghost" onPress={() => setRevealed(true)} />
        ) : (
          <Button
            label="Copy to clipboard"
            variant="ghost"
            leading={<Ionicons name="copy-outline" size={18} color={colors.text} />}
            onPress={handleCopy}
          />
        )}

        <Card style={styles.warning}>
          <Ionicons name="alert-circle-outline" size={20} color={colors.warning} />
          <Text style={styles.warningText}>
            Never type these words into a website, a support chat, or another app. Ninja Wallet will
            never ask for them.
          </Text>
        </Card>
      </ScrollView>

      <View style={styles.actions}>
        <Button
          label="I've written it down"
          disabled={!revealed}
          onPress={() => router.push('/(onboarding)/verify')}
        />
      </View>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  body: {
    gap: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  headline: {
    ...typography.headline,
    color: colors.text,
  },
  subhead: {
    ...typography.bodySmall,
    color: colors.textMuted,
  },
  // Two equal columns flush with both edges: the spare width goes between
  // them, not to the right of the second one.
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: spacing.md,
  },
  wordChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    width: '48%',
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
  },
  wordIndex: {
    ...typography.caption,
    color: colors.textMuted,
    width: 18,
  },
  word: {
    ...typography.body,
    flexShrink: 1,
    color: colors.text,
  },
  warning: {
    flexDirection: 'row',
    gap: spacing.md,
    padding: spacing.lg,
  },
  warningText: {
    ...typography.bodySmall,
    flex: 1,
    color: colors.textMuted,
  },
  actions: {
    paddingVertical: spacing.xl,
  },
});
