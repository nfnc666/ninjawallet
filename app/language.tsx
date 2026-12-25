import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { ScreenBackground, ScreenHeader } from '@/components';
import { deviceLanguage, LANGUAGES, t, type LanguageChoice } from '@/i18n';
import { useWallet } from '@/wallet/WalletContext';
import { colors, radius, spacing, typography } from '@/theme';

/**
 * Picks the app's language.
 *
 * "Device language" follows the phone and is the default, so most people never
 * open this screen. Each language is listed under its own name, because
 * someone looking for theirs cannot read the others.
 */
export default function LanguagePicker() {
  const { languageChoice, setLanguageChoice } = useWallet();
  const deviceName = LANGUAGES.find((entry) => entry.code === deviceLanguage())?.name ?? 'English';

  const options: { choice: LanguageChoice; title: string; subtitle?: string }[] = [
    { choice: 'system', title: t('Device language'), subtitle: deviceName },
    ...LANGUAGES.map((entry) => ({ choice: entry.code, title: entry.name })),
  ];

  return (
    <ScreenBackground>
      <ScreenHeader title={t('Language')} />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.list}>
        {options.map((option) => (
          <Pressable
            key={option.choice}
            accessibilityRole="radio"
            accessibilityLabel={option.title}
            accessibilityState={{ selected: option.choice === languageChoice }}
            onPress={() => setLanguageChoice(option.choice)}
            style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
          >
            <View style={styles.text}>
              <Text style={styles.title}>{option.title}</Text>
              {option.subtitle !== undefined ? (
                <Text style={styles.subtitle}>{option.subtitle}</Text>
              ) : null}
            </View>
            {option.choice === languageChoice ? (
              <Ionicons name="checkmark-circle" size={22} color={colors.positive} />
            ) : null}
          </Pressable>
        ))}

        <Text style={styles.note}>
          {t('Coin and network names stay as they are in every language.')}
        </Text>
      </ScrollView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.md, paddingTop: spacing.xl, paddingBottom: spacing.xxxl },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
    padding: spacing.lg,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
  },
  rowPressed: { backgroundColor: colors.surfacePressed },
  text: { flex: 1, gap: 2 },
  title: { ...typography.body, color: colors.text },
  subtitle: { ...typography.caption, color: colors.textMuted },
  note: { ...typography.caption, color: colors.textMuted, marginTop: spacing.md },
});
