import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { boundaryAt, fallbackBoundaries, graphemeBoundaries } from './internal/graphemes.js';
import { at, chunk, fold, graphemes, length, reverse, slice, splice, take } from './unicode.js';

const FAMILY = '👨‍👩‍👧‍👦';
const FLAG = '🇷🇴';
const THUMBS = '👍🏽';
const E_ACUTE_NFD = 'é';
const KSHA = 'क्ष';

describe('graphemes / length', () => {
  it.each([
    ['', 0, 0],
    [E_ACUTE_NFD, 2, 1],
    [FAMILY, 11, 1],
    [FLAG, 4, 1],
    [THUMBS, 4, 1],
    ['\r\n', 2, 1],
    [KSHA, 3, 1],
    ['́a', 2, 2],
    ['한글', 2, 2],
    ['각', 3, 1],
  ])('%j has %i code units and %i graphemes', (text, units, count) => {
    expect(text.length).toBe(units);
    expect(length(text)).toBe(count);
    expect([...graphemes(text)].join('')).toBe(text);
  });
});

describe('positional operations', () => {
  const sample = `A👩‍💻B`;
  it('at', () => {
    expect(at(sample, 1)).toBe('👩‍💻');
    expect(at(sample, -1)).toBe('B');
    expect(at(sample, 3)).toBeUndefined();
    expect(at(sample, -4)).toBeUndefined();
    expect(() => at(sample, 1.5)).toThrowError(/ARKI_STRING_E001/);
  });
  it('slice', () => {
    expect(slice(sample, 1, 2)).toBe('👩‍💻');
    expect(slice(sample, -2)).toBe('👩‍💻B');
    expect(slice(sample, 2, 1)).toBe('');
    expect(slice(sample, 0, 99)).toBe(sample);
  });
  it('take', () => {
    expect(take(sample, -2)).toBe('👩‍💻B');
    expect(take(sample, 1)).toBe('A');
    expect(take(sample, 0)).toBe('');
    expect(take(sample, 10)).toBe(sample);
  });
  it('reverse keeps graphemes intact', () => {
    expect(reverse(sample)).toBe('B👩‍💻A');
    expect(reverse(`${FLAG}${E_ACUTE_NFD}`)).toBe(`${E_ACUTE_NFD}${FLAG}`);
  });
  it('splice', () => {
    expect(splice(sample, 1, 1, '-')).toBe('A-B');
    expect(splice(sample, 1, 0, 'x')).toBe('Ax👩‍💻B');
    expect(splice(sample, -1, 5)).toBe('A👩‍💻');
    expect(() => splice(sample, 0, -1)).toThrowError(/ARKI_STRING_E001/);
  });
  it('chunk', () => {
    expect(chunk(`ab${FAMILY}cd`, 2)).toEqual(['ab', `${FAMILY}c`, 'd']);
    expect(chunk('', 3)).toEqual([]);
    expect(chunk('abc', 3).join('')).toBe('abc');
    expect(() => chunk('abc', 0)).toThrowError(/ARKI_STRING_E001/);
  });
});

describe('UAX #29 fallback scanner', () => {
  const unassigned = /\p{Cn}/u;
  const extPict = /^\p{Extended_Pictographic}$/u;
  const corpus = readFileSync(new URL('__tests__/fixtures/GraphemeBreakTest.txt', import.meta.url), 'utf8');

  type Case = { text: string; expected: number[]; line: string };
  const cases: Case[] = [];
  let skipped = 0;
  for (const raw of corpus.split('\n')) {
    const [data = '', comment = ''] = raw.split('#');
    const line = data.trim();
    if (line === '') continue;
    const tokens = line.split(/\s+/);
    let text = '';
    const expected: number[] = [];
    const chars: string[] = [];
    for (const token of tokens) {
      if (token === '÷') expected.push(text.length);
      else if (token !== '×') {
        const char = String.fromCodePoint(Number.parseInt(token, 16));
        chars.push(char);
        text += char;
      }
    }
    if (unassigned.test(text)) {
      skipped += 1; // the engine's Unicode tables predate this code point
      continue;
    }
    // The comment gives each code point's class, e.g. `(ExtPict)` or `(XXm…mExtPict)` (X minus ExtPict).
    const labels = [...comment.matchAll(/\(([^()]*)\)\s*(?=[÷×]|$)/g)].map(match => match[1]);
    if (labels.length !== chars.length) throw new Error(`GraphemeBreakTest comment format changed: ${raw}`);
    if (chars.some((char, index) => extPict.test(char) !== (labels[index] === 'ExtPict'))) {
      skipped += 1; // the engine's Extended_Pictographic table disagrees with this fixture's Unicode version
      continue;
    }
    cases.push({ text, expected, line });
  }

  it('parses the corpus', () => {
    expect(cases.length).toBeGreaterThan(500);
  });

  it('passes every applicable conformance line', () => {
    const failures = cases
      .filter(({ text, expected }) => fallbackBoundaries(text).join(',') !== expected.join(','))
      .map(
        ({ line, text, expected }) => `${line} → got ${fallbackBoundaries(text).join(',')} want ${expected.join(',')}`,
      );
    expect(failures, `${failures.length} failing lines (${skipped} skipped as unassigned)`).toEqual([]);
  });

  it('agrees with Intl.Segmenter on the fixture table', () => {
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    for (const text of ['', E_ACUTE_NFD, FAMILY, FLAG, THUMBS, '\r\n', KSHA, '́a', '한글', 'a🇷🇴🇷🇴b', '👩🏽‍🚀x']) {
      const native = [...segmenter.segment(text)].map(segment => segment.index);
      native.push(text.length);
      expect(fallbackBoundaries(text), JSON.stringify(text)).toEqual(native);
    }
  });
});

describe('fallback scanner agrees with Intl.Segmenter on emoji sequences', () => {
  const native = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  const nativeBoundaries = (text: string): number[] => [...[...native.segment(text)].map(s => s.index), text.length];

  it.each([
    ['England flag (tag sequence)', '\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}'],
    ['tag character after a letter', 'a\u{E0067}b'],
    ['double ZWJ breaks the ZWJ sequence', '\u{1F469}‍‍\u{1F469}'],
    ['ZWJ sequence with skin tone', '\u{1F469}\u{1F3FD}‍\u{1F4BB}x'],
  ])('%s', (_name, text) => {
    expect(fallbackBoundaries(text)).toEqual(nativeBoundaries(text));
  });

  it('follows Unicode 18 GB9c where ICU (Unicode 17) still splits a leading virama', () => {
    // GraphemeBreakTest-18.0.0 line 179: ÷ 094D × 0915 ÷
    expect(fallbackBoundaries('्क')).toEqual([0, 2]);
  });

  // Expected values come from DerivedCoreProperties.txt 18.0.0 (InCB) and UAX #29 rev. 49 GB9c.
  it.each([
    ['a keycap is InCB=Extend', 'क्\u{20E3}त', [0, 4]],
    ['a tag character is InCB=Extend', 'क्\u{E0067}त', [0, 5]],
    ['VS16 is InCB=Extend', 'क्\u{FE0F}त', [0, 4]],
    ['an anusvara (ccc 0) is InCB=Extend', 'क्\u{902}त', [0, 4]],
    ['an emoji modifier is InCB=Extend', 'ক্\u{1F3FD}ক', [0, 5]],
    ['ZWNJ ends the conjunct', 'क्\u{200C}त', [0, 3, 4]],
    ['a vowel sign ends the conjunct', 'क्\u{93E}त', [0, 3, 4]],
    ['an independent vowel is not InCB=Consonant', 'क्अ', [0, 2, 3]],
    ['Gurmukhi has no InCB=Linker', 'ਕ੍ਤ', [0, 2, 3]],
    ['the Javanese pangkon is a linker', '\u{A98F}\u{A9C0}\u{A98F}', [0, 3]],
    ['the Vedic jihvamuliya is a linker (new in 18)', '\u{1CF5}क', [0, 2]],
  ])('GB9c: %s', (_name, text, expected) => {
    expect(fallbackBoundaries(text)).toEqual(expected);
  });
});

describe('streaming positional access', () => {
  it('at/slice/take/chunk agree with the boundary array on mixed text', () => {
    const text = 'áb\u{1F468}‍\u{1F469}‍\u{1F467}c\r\nd';
    expect(at(text, 0)).toBe('á');
    expect(at(text, 2)).toBe('\u{1F468}‍\u{1F469}‍\u{1F467}');
    expect(at(text, 4)).toBe('\r\n');
    expect(at(text, 6)).toBeUndefined();
    expect(slice(text, 1, 3)).toBe('b\u{1F468}‍\u{1F469}‍\u{1F467}');
    expect(slice(text, 4)).toBe('\r\nd');
    expect(slice(text, 9)).toBe('');
    expect(take(text, 2)).toBe('áb');
    expect(chunk(text, 4)).toEqual(['áb\u{1F468}‍\u{1F469}‍\u{1F467}c', '\r\nd']);
    expect(chunk('', 3)).toEqual([]);
  });
});

const pad = (units: number): string => 'x'.repeat(units);
const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i);

describe('native windowed scan', () => {
  // The native path segments a 256-unit prefix first and grows it. Put hard cases right on that
  // edge so a boundary decided by lookbehind (ZWJ chain, flag pairs, surrogate pair) stays exact.
  it('does not break a ZWJ family straddling the first window', () => {
    const family = '\u{1F468}\u{200D}\u{1F469}\u{200D}\u{1F467}\u{200D}\u{1F466}'; // 11 code units at 250
    const text = pad(250) + family + pad(300);
    expect(graphemeBoundaries(text)).toEqual([...range(0, 250), ...range(261, 561)]);
    expect(boundaryAt(text, 251)).toBe(261);
    expect(at(text, 250)).toBe(family);
  });

  it('keeps flag pairs aligned across the window edge', () => {
    const flags = '\u{1F1F7}\u{1F1F4}'.repeat(3); // three flags, 12 code units, starting at 255
    const text = pad(255) + flags + pad(400);
    expect(graphemeBoundaries(text).slice(254, 260)).toEqual([254, 255, 259, 263, 267, 268]);
  });

  it('never cuts a surrogate pair at the window', () => {
    const text = pad(255) + '\u{1F600}' + pad(400); // the astral code point occupies units 255-256
    expect(graphemeBoundaries(text).slice(254, 258)).toEqual([254, 255, 257, 258]);
    expect(at(text, 255)).toBe('\u{1F600}');
  });

  it('streams the same boundaries as a one-shot segmentation on long text', () => {
    const text = 'The quick brown fox \u{1F469}\u{200D}\u{1F4BB} jumps é. '.repeat(100);
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    const expected = [...[...segmenter.segment(text)].map(s => s.index), text.length];
    expect(graphemeBoundaries(text)).toEqual(expected);
    expect(take(text, 2000)).toBe(text.slice(0, expected[2000]));
  });
});

describe('fold', () => {
  it('lowercases, strips marks, and spells out undecomposable letters', () => {
    expect(fold('Émile Zola')).toBe('emile zola');
    expect(fold('Straße in Łódź')).toBe('strasse in lodz');
    expect(fold('Ærøskøbing')).toBe('aeroskobing');
    expect(fold('café')).toBe('cafe'); // decomposed input
    expect(fold('İstanbul')).toBe('istanbul');
    expect(fold('İstanbul', { locale: 'tr' })).toBe('istanbul');
  });

  it('keeps non-Latin scripts and emoji intact', () => {
    expect(fold('Привет 👋')).toBe('привет 👋');
  });
});

describe('fold with a malformed locale tag', () => {
  it('falls back to locale-independent lowercasing instead of throwing', () => {
    expect(fold('Émile Zola', { locale: 'xx_yy' })).toBe('emile zola');
  });
});
