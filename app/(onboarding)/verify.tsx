import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';

import { Button, ScreenBackground, ScreenHeader } from '@/components';
import { pickVerificationIndices } from '@/wallet/mnemonic';
import { getDraftPhrase, setDraftPhrase } from '@/wallet/onboardingDraft';
import { useSecretOnScreen } from '@/security/useSecretOnScreen';
import { colors, radius, spacing, typography } from '@/theme';

/**
 * Quizzes the user on three random words so a phrase nobody wrote down cannot
 * reach the wallet screen.
 */
export default function VerifyPhrase() {
  // Read once, when the screen opens. The draft is cleared the moment the
  // wallet is saved, while this screen can still be mounted under the next
  // one; reading it on every render sent a freshly created wallet back to
  // the welcome screen.
  const [phrase] = useState(getDraftPhrase);
  const words = useMemo(() => phrase?.split(' ') ?? [], [phrase]);

  const [indices, setIndices] = useState<number[]>([]);
  const [step, setStep] = useState(0);
  const [wrongPick, setWrongPick] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useSecretOnScreen(phrase !== null);

  useEffect(() => {
    if (phrase === null) {
      router.replace('/(onboarding)/welcome');
      return;
    }
    let cancelled = false;
    pickVerificationIndices(words.length, 3).then(
      (picked) => { if (!cancelled) setIndices(picked); },
      () => { if (!cancelled) setFailed(true); },
    );
    return () => {
      cancelled = true;
    };
  }, [phrase, words.length, attempt]);

  const targetIndex = indices[step];
  const options = useMemo(
    () => (targetIndex === undefined ? [] : buildOptions(words, targetIndex)),
    [words, targetIndex],
  );

  if (phrase === null) return null;
  if (targetIndex === undefined) {
    return (
      <ScreenBackground>
        <ScreenHeader title="Check your backup" />
        {failed ? (
          <View style={styles.body}>
            <Text style={styles.error}>Could not start the backup check.</Text>
            <Button label="Try again" onPress={() => {
              setFailed(false);
              setAttempt((n) => n + 1);
            }} />
          </View>
        ) : <ActivityIndicator accessibilityLabel="Preparing backup check" color={colors.text} />}
      </ScreenBackground>
    );
  }

  const handlePick = (word: string) => {
    if (word !== words[targetIndex]) {
      setWrongPick(word);
      return;
    }
    setWrongPick(null);
    if (step + 1 >= indices.length) {
      setDraftPhrase(phrase, 'verified');
      router.push('/(onboarding)/passcode');
    } else {
      setStep(step + 1);
    }
  };

  return (
    <ScreenBackground>
      <ScreenHeader title={`Check ${step + 1} of ${indices.length}`} />

      <ScrollView contentContainerStyle={styles.body}>
        <Text style={styles.headline}>Which word is number {targetIndex + 1}?</Text>
        <Text style={styles.subhead}>Pick it from your written copy.</Text>

        <View style={styles.options}>
          {options.map((word) => {
            const isWrong = wrongPick === word;
            return (
              <Pressable
                key={word}
                accessibilityRole="button"
                accessibilityLabel={word}
                onPress={() => handlePick(word)}
                style={({ pressed }) => [
                  styles.option,
                  pressed && styles.optionPressed,
                  isWrong && styles.optionWrong,
                ]}
              >
                <Text style={styles.optionText}>{word}</Text>
              </Pressable>
            );
          })}
        </View>

        {wrongPick !== null ? (
          <Text style={styles.error}>That is not word {targetIndex + 1}. Check your paper copy.</Text>
        ) : null}
      </ScrollView>

      <View style={styles.actions}>
        <Button
          label="Show the phrase again"
          variant="ghost"
          onPress={() => router.back()}
        />
      </View>
    </ScreenBackground>
  );
}

/**
 * The correct word plus three decoys taken from elsewhere in the same phrase,
 * shuffled. Decoys come from the phrase itself so the choice cannot be made by
 * recognising an out-of-place word.
 */
function buildOptions(words: string[], targetIndex: number): string[] {
  const correct = words[targetIndex];
  if (correct === undefined) return [];

  // Repeated words are valid. Draw without replacement so a small set of
  // distinct words can never leave the quiz waiting for a fourth option.
  const pool = [...new Set(words.filter((word) => word !== correct))];
  const options: string[] = [];
  while (pool.length > 0 && options.length < 3) {
    options.push(...pool.splice(Math.floor(Math.random() * pool.length), 1));
  }
  options.splice(Math.floor(Math.random() * (options.length + 1)), 0, correct);
  return options;
}

const styles = StyleSheet.create({
  body: {
    paddingBottom: spacing.lg,
    gap: spacing.lg,
  },
  headline: {
    ...typography.headline,
    color: colors.text,
  },
  subhead: {
    ...typography.bodySmall,
    color: colors.textMuted,
  },
  options: {
    gap: spacing.md,
    marginTop: spacing.lg,
  },
  option: {
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  optionPressed: {
    backgroundColor: colors.surfacePressed,
  },
  optionWrong: {
    borderColor: colors.negative,
  },
  optionText: {
    ...typography.body,
    color: colors.text,
    textAlign: 'center',
  },
  error: {
    ...typography.bodySmall,
    color: colors.negative,
    textAlign: 'center',
  },
  actions: {
    paddingBottom: spacing.xl,
  },
});
