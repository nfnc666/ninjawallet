import fs from 'fs';
import path from 'path';
import ts from 'typescript';

import { de } from '../de';
import { formatNumber, decimalMark, msg, resolveLanguage, setActiveLanguage, t } from '../index';

const ROOT = path.join(__dirname, '..', '..', '..');

/** Every sentence the code passes to t() or msg(), read from the source itself. */
function sentencesInCode(): Map<string, string> {
  const found = new Map<string, string>();
  const scan = (file: string) => {
    const source = ts.createSourceFile(
      file,
      fs.readFileSync(file, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
      file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    const visit = (node: ts.Node) => {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        (node.expression.text === 't' || node.expression.text === 'msg')
      ) {
        const first = node.arguments[0];
        if (first !== undefined && (ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first))) {
          found.set(first.text, path.relative(ROOT, file));
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  };
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!/^__/.test(entry.name)) walk(full);
      } else if (/\.tsx?$/.test(entry.name)) scan(full);
    }
  };
  walk(path.join(ROOT, 'app'));
  walk(path.join(ROOT, 'src'));
  return found;
}

const slots = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();

afterEach(() => setActiveLanguage('en'));

describe('the German table', () => {
  const sentences = sentencesInCode();

  it('finds the sentences in the code at all', () => {
    expect(sentences.size).toBeGreaterThan(500);
  });

  it('has an entry for every sentence the app can show', () => {
    const missing = [...sentences.keys()].filter((sentence) => !(sentence in de));
    expect(missing).toEqual([]);
  });

  it('has no entry the code no longer uses', () => {
    expect(Object.keys(de).filter((sentence) => !sentences.has(sentence))).toEqual([]);
  });

  it('keeps every slot of the English sentence', () => {
    const broken = Object.entries(de).filter(
      ([english, german]) => slots(english).join() !== slots(german).join(),
    );
    expect(broken).toEqual([]);
  });

  it('has no empty entry', () => {
    expect(Object.entries(de).filter(([, german]) => german.trim() === '')).toEqual([]);
  });
});

describe('t', () => {
  it('returns English as written when English is active', () => {
    expect(t('Send')).toBe('Send');
    expect(t('Send {symbol}', { symbol: 'ETH' })).toBe('Send ETH');
  });

  it('looks the sentence up in German and fills its slots', () => {
    setActiveLanguage('de');
    expect(t('Send')).toBe('Senden');
    expect(t('Send {symbol}', { symbol: 'ETH' })).toBe('ETH senden');
  });

  it('falls back to English for a sentence with no entry, rather than showing nothing', () => {
    setActiveLanguage('de');
    expect(t('A sentence nobody translated.')).toBe('A sentence nobody translated.');
  });

  it('leaves a slot visible when its value was not passed', () => {
    expect(t('Send {symbol}')).toBe('Send {symbol}');
  });

  it('marks text in the test language, so an unmarked sentence stands out', () => {
    setActiveLanguage('pseudo');
    expect(t('Send')).toBe('⟦Send⟧');
  });

  it('msg hands the sentence back untouched', () => {
    setActiveLanguage('de');
    expect(msg('Send')).toBe('Send');
  });
});

describe('numbers', () => {
  it('writes amounts the local way', () => {
    expect(decimalMark()).toBe('.');
    expect(formatNumber(1234.5)).toBe('1,234.50');
    setActiveLanguage('de');
    expect(decimalMark()).toBe(',');
    expect(formatNumber(1234.5)).toBe('1.234,50');
  });
});

describe('resolveLanguage', () => {
  it('keeps an explicit choice and follows the device otherwise', () => {
    expect(resolveLanguage('de')).toBe('de');
    expect(resolveLanguage('en')).toBe('en');
    expect(['en', 'de']).toContain(resolveLanguage('system'));
  });
});

describe('amounts in German', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { formatAmount, parseAmount } = require('@/wallet/chain') as typeof import('@/wallet/chain');
  /* eslint-enable @typescript-eslint/no-require-imports */
  const ETH = { symbol: 'ETH', decimals: 18, precision: 6 };

  it('are written with a comma and read back to the same amount', () => {
    setActiveLanguage('de');
    const shown = formatAmount(1_500_000_000_000_000_000n, ETH);
    expect(shown).toBe('1,5');
    // What "Max" puts into an amount field must parse to what the wallet holds.
    expect(parseAmount(shown, ETH)).toBe(1_500_000_000_000_000_000n);
  });
});
