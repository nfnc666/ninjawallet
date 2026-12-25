import { getLocales } from 'expo-localization';

import { de } from './de';

/**
 * The app's languages.
 *
 * English is the source: every piece of text is written in English where it is
 * used and passed through {@link t}, which looks the sentence up in the active
 * language's table. A sentence with no entry is shown in English rather than
 * left blank, and a test fails for every sentence that has none.
 */
export type Language = 'en' | 'de';
/** What the user picked: a language, or whatever the device is set to. */
export type LanguageChoice = Language | 'system';
/** "pseudo" marks every translated sentence, so tests can spot one that was missed. */
type Active = Language | 'pseudo';

export const LANGUAGES: { code: Language; name: string }[] = [
  { code: 'en', name: 'English' },
  { code: 'de', name: 'Deutsch' },
];

const TABLES: Record<Language, Record<string, string> | null> = { en: null, de };

/** The device's language when the app has it, otherwise English. */
export function deviceLanguage(): Language {
  try {
    const code = getLocales()[0]?.languageCode;
    return code === 'de' ? 'de' : 'en';
  } catch {
    return 'en';
  }
}

export function resolveLanguage(choice: LanguageChoice): Language {
  return choice === 'system' ? deviceLanguage() : choice;
}

// The device's language from the first frame; a saved choice replaces it once
// it has been read.
let active: Active = deviceLanguage();

export function setActiveLanguage(language: Active): void {
  active = language;
}

export function activeLanguage(): Active {
  return active;
}

function fill(text: string, params?: Record<string, string | number | bigint>): string {
  if (params === undefined) return text;
  return text.replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in params ? String(params[name]) : whole,
  );
}

/**
 * The sentence in the active language, with `{name}` slots filled in.
 *
 * Slots are named rather than numbered because languages order them
 * differently.
 */
export function t(text: string, params?: Record<string, string | number | bigint>): string {
  if (active === 'pseudo') return `⟦${fill(text, params)}⟧`;
  const table = TABLES[active];
  return fill(table?.[text] ?? text, params);
}

/**
 * Marks a sentence for translation without translating it yet.
 *
 * For text kept in a constant that is created once, before the language is
 * known; whoever shows it passes it through {@link t}.
 */
export function msg<T extends string>(text: T): T {
  return text;
}

/** The locale numbers are formatted in. */
export function numberLocale(): string {
  return active === 'de' ? 'de-DE' : 'en-US';
}

/** The locale dates are written in: day before month in both. */
export function dateLocale(): string {
  return active === 'de' ? 'de-DE' : 'en-GB';
}

/** A number with exactly `digits` fraction digits, written the local way. */
export function formatNumber(value: number, digits = 2): string {
  return value.toLocaleString(numberLocale(), {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

/** What separates whole units from the fraction in an amount. */
export function decimalMark(): string {
  return active === 'de' ? ',' : '.';
}
