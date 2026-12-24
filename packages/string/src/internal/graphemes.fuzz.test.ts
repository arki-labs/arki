/**
 * Property test: the in-house UAX #29 scanner must produce the same boundaries as the engine's
 * `Intl.Segmenter` on random mixes of the hard cases (emoji sequences, marks, Hangul jamo, Indic
 * conjuncts, tags, CR LF). The scanner follows Unicode 18. An engine on Unicode 18 is compared on
 * every string. An older engine (ICU through Unicode 17) differs on one rule: Unicode 18 GB9c joins
 * a linker to the next consonant even without a consonant before the linker. On such an engine the
 * strings that hit that case are left out.
 */

import { describe, expect, it } from 'vitest';

import { fallbackBoundaries } from './graphemes.js';

const POOL: readonly string[] = [
  'a',
  'Z',
  '1',
  ' ',
  '-',
  '\u{E9}', // ASCII and precomposed
  '\u{301}',
  '\u{308}',
  '\u{200D}',
  '\u{200C}',
  '\u{FE0F}',
  '\u{20E3}', // marks, ZWJ, ZWNJ, VS16, keycap
  '\u{1F469}',
  '\u{1F4BB}',
  '\u{1F3FD}',
  '\u{1F6D1}',
  '\u{1F3F4}',
  '\u{2764}', // pictographs, modifier
  '\u{1F1F7}',
  '\u{1F1F4}',
  '\u{1F1EC}', // regional indicators
  '\u{E0067}',
  '\u{E0062}',
  '\u{E007F}', // tags
  '\u{1100}',
  '\u{1161}',
  '\u{11A8}',
  '\u{AC00}',
  '\u{AC01}', // Hangul L V T LV LVT
  '\u{915}',
  '\u{94D}',
  '\u{924}',
  '\u{93E}',
  '\u{995}',
  '\u{9CD}', // Devanagari/Bengali consonants, virama, vowel sign
  '\u{905}',
  '\u{902}',
  '\u{A95}',
  '\u{ACD}', // Devanagari independent vowel (not a consonant), anusvara, Gujarati consonant and virama
  '\u{600}',
  '\u{6DD}', // prepend
  '\r',
  '\n',
  '\t',
  '\u{2028}',
];

/** Deterministic PRNG (mulberry32) so failures reproduce. */
function random(seed: number): () => number {
  let state = seed;
  return () => {
    // eslint-disable-next-line unicorn/prefer-math-trunc -- int32 wrap-around is the point
    state = (state + 0x6d_2b_79_f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

// Sets of code points, not character classes: combining marks inside `[...]` trip
// `no-misleading-character-class`, and we test one code point at a time anyway.
// The Indic_Conjunct_Break values of the POOL characters, from DerivedCoreProperties.txt.
const LINKER = new Set([0x09_4d, 0x09_cd, 0x0a_cd]);
const CONSONANT = new Set([0x09_15, 0x09_24, 0x09_95, 0x0a_95]);
const INCB_EXTEND = new Set([
  0x03_01, 0x03_08, 0x20_0d, 0xfe_0f, 0x20_e3, 0x1_f3_fd, 0xe_00_67, 0xe_00_62, 0xe_00_7f, 0x09_02,
]);

/** True when a linker is followed by a consonant without a consonant earlier in the same run. */
function hitsUnicode18ConjunctRule(text: string): boolean {
  let consonantSeen = false;
  let linkerSeen = false;
  for (const char of text) {
    const cp = char.codePointAt(0) ?? 0;
    if (CONSONANT.has(cp)) {
      if (linkerSeen && !consonantSeen) return true;
      consonantSeen = true;
      linkerSeen = false;
    } else if (LINKER.has(cp)) {
      linkerSeen = true;
    } else if (!INCB_EXTEND.has(cp)) {
      consonantSeen = false;
      linkerSeen = false;
    }
  }
  return false;
}

describe('fallback scanner vs Intl.Segmenter (fuzz)', () => {
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  const native = (text: string): number[] => [...[...segmenter.segment(text)].map(s => s.index), text.length];

  // GraphemeBreakTest-18.0.0 line 179: `÷ 094D × 0915 ÷`. Engines through Unicode 17 split it.
  const engineOnUnicode18 = native('\u{94D}\u{915}').length === 2;

  it('agrees on 3000 random strings (seed 20261009)', () => {
    const next = random(20_261_009);
    const mismatches: string[] = [];
    let compared = 0;
    for (let round = 0; round < 3000; round += 1) {
      const size = 1 + Math.floor(next() * 8);
      let text = '';
      for (let i = 0; i < size; i += 1) text += POOL[Math.floor(next() * POOL.length)] ?? '';
      if (!engineOnUnicode18 && hitsUnicode18ConjunctRule(text)) continue;
      compared += 1;
      const expected = native(text);
      const actual = fallbackBoundaries(text);
      if (expected.join(',') !== actual.join(',')) {
        const escaped = [...text].map(c => `U+${(c.codePointAt(0) ?? 0).toString(16).toUpperCase()}`).join(' ');
        mismatches.push(`${escaped}: native ${expected.join(',')} fallback ${actual.join(',')}`);
      }
    }
    expect(compared).toBeGreaterThan(2500);
    expect(mismatches).toEqual([]);
  });
});
