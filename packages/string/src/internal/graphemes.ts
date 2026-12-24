/**
 * Grapheme-cluster segmentation.
 *
 * Uses the engine's `Intl.Segmenter` when present. Otherwise falls back to an
 * in-house implementation of UAX #29 extended grapheme clusters (Unicode 18) driven
 * by Unicode property escapes, so the engine's own Unicode tables supply most of the
 * character data. Only the `Indic_Conjunct_Break` sets, which have no property
 * escape, are pinned here. The fallback exists for Hermes (React Native), which has
 * no `Intl.Segmenter`.
 *
 * Every entry point streams: callers that only need a count, one offset, or a
 * prefix never materialize the full boundary array.
 */

const CR = 0x0d;
const LF = 0x0a;
const ZWJ = 0x20_0d;

/** Grapheme_Cluster_Break property values used by the fallback scanner. */
const Other = 0;
const Control = 1;
const Extend = 2;
const RegionalIndicator = 3;
const Prepend = 4;
const SpacingMark = 5;
const HangulL = 6;
const HangulV = 7;
const HangulT = 8;
const HangulLV = 9;
const HangulLVT = 10;
const ExtendedPictographic = 11;
const Zwj = 12;

type BreakClass =
  | typeof Other
  | typeof Control
  | typeof Extend
  | typeof RegionalIndicator
  | typeof Prepend
  | typeof SpacingMark
  | typeof HangulL
  | typeof HangulV
  | typeof HangulT
  | typeof HangulLV
  | typeof HangulLVT
  | typeof ExtendedPictographic
  | typeof Zwj;

const CONTROL_RE = /[\p{Cc}\p{Zl}\p{Zp}\p{Cf}\p{Cs}]/u;
/** Grapheme_Extend covers the emoji tag characters (U+E0020–E007F) and ZWNJ, which are also `Cf`. */
const EXTEND_RE = /[\p{Grapheme_Extend}\p{Emoji_Modifier}]/u;
const REGIONAL_INDICATOR_RE = /\p{Regional_Indicator}/u;
const SPACING_MARK_RE = /\p{Mc}/u;
const EXTENDED_PICTOGRAPHIC_RE = /\p{Extended_Pictographic}/u;

/**
 * GB9c (conjunct clusters), Unicode 18: `\p{InCB=Linker} \p{InCB=Extend}* × \p{InCB=Consonant}`.
 * JS has no `Indic_Conjunct_Break` property escape, so the Linker and Consonant sets are copied
 * from DerivedCoreProperties.txt 18.0.0. Consonants are inclusive `[first, last]` pairs in code
 * point order.
 */
const INDIC_LINKERS = new Set([0x09_4d, 0x09_cd, 0x0a_cd, 0x0b_4d, 0x0c_4d, 0x0d_4d, 0x10_39, 0x17_d2, 0x1a_60, 0x1b_44, 0x1b_ab, 0x1c_f5, 0x1c_f6, 0xa9_c0, 0xaa_f6, 0x1_0a_3f, 0x1_11_33, 0x1_13_d0, 0x1_19_3e, 0x1_1a_3a, 0x1_1a_47, 0x1_1a_99, 0x1_1f_42]);
const INDIC_CONSONANT_RANGES: readonly number[] = [0x09_15, 0x09_39, 0x09_58, 0x09_5f, 0x09_78, 0x09_7f, 0x09_95, 0x09_a8, 0x09_aa, 0x09_b0, 0x09_b2, 0x09_b2, 0x09_b6, 0x09_b9, 0x09_dc, 0x09_dd, 0x09_df, 0x09_df, 0x09_f0, 0x09_f1, 0x0a_95, 0x0a_a8, 0x0a_aa, 0x0a_b0, 0x0a_b2, 0x0a_b3, 0x0a_b5, 0x0a_b9, 0x0a_f9, 0x0a_f9, 0x0b_15, 0x0b_28, 0x0b_2a, 0x0b_30, 0x0b_32, 0x0b_33, 0x0b_35, 0x0b_39, 0x0b_5c, 0x0b_5d, 0x0b_5f, 0x0b_5f, 0x0b_71, 0x0b_71, 0x0c_15, 0x0c_28, 0x0c_2a, 0x0c_39, 0x0c_58, 0x0c_5a, 0x0d_15, 0x0d_3a, 0x10_00, 0x10_2a, 0x10_3f, 0x10_3f, 0x10_50, 0x10_55, 0x10_5a, 0x10_5d, 0x10_61, 0x10_61, 0x10_65, 0x10_66, 0x10_6e, 0x10_70, 0x10_75, 0x10_81, 0x10_8e, 0x10_8e, 0x17_80, 0x17_b3, 0x1a_20, 0x1a_54, 0x1b_0b, 0x1b_0c, 0x1b_13, 0x1b_33, 0x1b_45, 0x1b_4c, 0x1b_83, 0x1b_a0, 0x1b_ae, 0x1b_af, 0x1b_bb, 0x1b_bd, 0xa9_89, 0xa9_8b, 0xa9_8f, 0xa9_b2, 0xa9_e0, 0xa9_e4, 0xa9_e7, 0xa9_ef, 0xa9_fa, 0xa9_fe, 0xaa_60, 0xaa_6f, 0xaa_71, 0xaa_73, 0xaa_7a, 0xaa_7a, 0xaa_7e, 0xaa_7f, 0xaa_e0, 0xaa_ea, 0xab_c0, 0xab_da, 0x1_0a_00, 0x1_0a_00, 0x1_0a_10, 0x1_0a_13, 0x1_0a_15, 0x1_0a_17, 0x1_0a_19, 0x1_0a_35, 0x1_11_03, 0x1_11_26, 0x1_11_44, 0x1_11_44, 0x1_11_47, 0x1_11_47, 0x1_13_80, 0x1_13_89, 0x1_13_8b, 0x1_13_8b, 0x1_13_8e, 0x1_13_8e, 0x1_13_90, 0x1_13_b5, 0x1_19_00, 0x1_19_06, 0x1_19_09, 0x1_19_09, 0x1_19_0c, 0x1_19_13, 0x1_19_15, 0x1_19_16, 0x1_19_18, 0x1_19_2f, 0x1_1a_00, 0x1_1a_00, 0x1_1a_0b, 0x1_1a_32, 0x1_1a_50, 0x1_1a_50, 0x1_1a_5c, 0x1_1a_83, 0x1_1b_0a, 0x1_1b_0a, 0x1_1d_f1, 0x1_1d_f1, 0x1_1f_04, 0x1_1f_10, 0x1_1f_12, 0x1_1f_33];

/** The one `Grapheme_Cluster_Break=Extend` character that is not `InCB=Extend`. */
const ZWNJ = 0x20_0c;

/** Mc characters that UAX #29 excludes from SpacingMark. */
const SPACING_MARK_EXCEPTIONS = new Set([
  0x10_2b, 0x10_2c, 0x10_38, 0x10_62, 0x10_63, 0x10_64, 0x10_67, 0x10_68, 0x10_69, 0x10_6a, 0x10_6b, 0x10_6c, 0x10_6d,
  0x10_83, 0x10_87, 0x10_88, 0x10_89, 0x10_8a, 0x10_8b, 0x10_8c, 0x10_8f, 0x10_9a, 0x10_9b, 0x10_9c, 0x1a_61, 0x1a_63,
  0x1a_64, 0xaa_7b, 0xaa_7d, 0x1_17_20, 0x1_17_21,
]);
/** Non-Mc characters that UAX #29 adds to SpacingMark. */
const SPACING_MARK_ADDITIONS = new Set([0x0e_33, 0x0e_b3]);

/** Prepend: Prepended_Concatenation_Mark characters plus Indic prefixed consonants and rephas. */
const PREPEND_CHARACTERS = new Set([
  0x06_00, 0x06_01, 0x06_02, 0x06_03, 0x06_04, 0x06_05, 0x06_dd, 0x07_0f, 0x08_90, 0x08_91, 0x08_e2, 0x1_10_bd,
  0x1_10_cd, 0x0d_4e, 0x1_11_c2, 0x1_11_c3, 0x1_19_3f, 0x1_19_41, 0x1_1a_3a, 0x1_1a_84, 0x1_1a_85, 0x1_1a_86, 0x1_1a_87,
  0x1_1a_88, 0x1_1a_89, 0x1_1d_46, 0x1_1f_02,
]);

function hangulClass(cp: number): BreakClass | undefined {
  if ((cp >= 0x11_00 && cp <= 0x11_5f) || (cp >= 0xa9_60 && cp <= 0xa9_7c)) return HangulL;
  if ((cp >= 0x11_60 && cp <= 0x11_a7) || (cp >= 0xd7_b0 && cp <= 0xd7_c6)) return HangulV;
  if ((cp >= 0x11_a8 && cp <= 0x11_ff) || (cp >= 0xd7_cb && cp <= 0xd7_fb)) return HangulT;
  if (cp >= 0xac_00 && cp <= 0xd7_a3) return (cp - 0xac_00) % 28 === 0 ? HangulLV : HangulLVT;
  return undefined;
}

/** Order matters: Prepend and Extend contain `Cf` characters that Control would otherwise claim. */
function classify(cp: number): BreakClass {
  if (cp < 0x80) return cp < 0x20 || cp === 0x7f ? Control : Other;
  if (cp === ZWJ) return Zwj;
  const ch = String.fromCodePoint(cp);
  if (REGIONAL_INDICATOR_RE.test(ch)) return RegionalIndicator;
  if (PREPEND_CHARACTERS.has(cp)) return Prepend;
  if (EXTEND_RE.test(ch)) return Extend;
  if (CONTROL_RE.test(ch)) return Control;
  if (SPACING_MARK_ADDITIONS.has(cp) || (SPACING_MARK_RE.test(ch) && !SPACING_MARK_EXCEPTIONS.has(cp))) {
    return SpacingMark;
  }
  const hangul = hangulClass(cp);
  if (hangul !== undefined) return hangul;
  if (EXTENDED_PICTOGRAPHIC_RE.test(ch)) return ExtendedPictographic;
  return Other;
}

function isIndicConsonant(cp: number): boolean {
  if (cp < 0x09_15) return false;
  let low = 0;
  let high = INDIC_CONSONANT_RANGES.length / 2 - 1;
  while (low <= high) {
    const middle = (low + high) >>> 1;
    const first = INDIC_CONSONANT_RANGES[middle * 2] ?? 0;
    const last = INDIC_CONSONANT_RANGES[middle * 2 + 1] ?? 0;
    if (cp < first) high = middle - 1;
    else if (cp > last) low = middle + 1;
    else return true;
  }
  return false;
}

/**
 * `InCB=Extend` is every `Grapheme_Cluster_Break` Extend or ZWJ character except ZWNJ and the
 * linkers (DerivedCoreProperties.txt 18.0.0). That includes keycaps, tag characters, variation
 * selectors and emoji modifiers, so they do not end a conjunct.
 */
function isConjunctExtend(cp: number, current: BreakClass): boolean {
  return (current === Extend || current === Zwj) && cp !== ZWNJ && !INDIC_LINKERS.has(cp);
}

/** GB11 state: nothing, `ExtPict Extend*`, or that followed by exactly one ZWJ. */
const NoPictographic = 0;
const PictographicRun = 1;
const PictographicZwj = 2;


/**
 * Boundary offsets after position 0 produced by the in-house UAX #29 scanner,
 * ending with `text.length`. Exported for tests that must exercise the fallback
 * regardless of the host engine; application code should use `graphemeBreaks`.
 */
export function* fallbackBreaks(text: string): Generator<number, void, undefined> {
  if (text.length === 0) return;

  let index = 0;
  let previousCp = -1;
  let previous: BreakClass = Other;
  let regionalIndicatorRun = 0;
  let pictographic = NoPictographic;
  /** GB9c state: the last character that was not `InCB=Extend` is a linker. */
  let afterLinker = false;

  while (index < text.length) {
    const cp = text.codePointAt(index) ?? 0;
    const width = cp > 0xff_ff ? 2 : 1;
    const current = classify(cp);
    const consonant = afterLinker && isIndicConsonant(cp);

    if (index > 0) {
      let breakHere = true;

      if (previousCp === CR && cp === LF) {
        breakHere = false; // GB3
      } else if (previous === Control || previousCp === CR || previousCp === LF) {
        breakHere = true; // GB4
      } else if (current === Control || cp === CR || cp === LF) {
        breakHere = true; // GB5
      } else if (
        previous === HangulL &&
        (current === HangulL || current === HangulV || current === HangulLV || current === HangulLVT)
      ) {
        breakHere = false; // GB6
      } else if ((previous === HangulLV || previous === HangulV) && (current === HangulV || current === HangulT)) {
        breakHere = false; // GB7
      } else if ((previous === HangulLVT || previous === HangulT) && current === HangulT) {
        breakHere = false; // GB8
      } else if (current === Extend || current === Zwj) {
        breakHere = false; // GB9
      } else if (current === SpacingMark) {
        breakHere = false; // GB9a
      } else if (previous === Prepend) {
        breakHere = false; // GB9b
      } else if (consonant) {
        breakHere = false; // GB9c
      } else if (pictographic === PictographicZwj && current === ExtendedPictographic) {
        breakHere = false; // GB11
      } else if (previous === RegionalIndicator && current === RegionalIndicator && regionalIndicatorRun % 2 === 1) {
        breakHere = false; // GB12 / GB13
      }

      if (breakHere) yield index;
    }

    // Update the run state for the rules that look further back than one character.
    regionalIndicatorRun = current === RegionalIndicator ? regionalIndicatorRun + 1 : 0;

    switch (current) {
      case ExtendedPictographic: {
        pictographic = PictographicRun;

        break;
      }
      case Extend: {
        if (pictographic !== PictographicRun) pictographic = NoPictographic;

        break;
      }
      case Zwj: {
        pictographic = pictographic === PictographicRun ? PictographicZwj : NoPictographic;

        break;
      }
      default: {
        pictographic = NoPictographic;
      }
    }

    if (INDIC_LINKERS.has(cp)) {
      // Unicode 18 GB9c: a linker joins the next consonant even without a preceding consonant
      // (GraphemeBreakTest 18.0 line `÷ 094D × 0915 ÷`); ICU through Unicode 17 still splits there.
      afterLinker = true;
    } else if (!isConjunctExtend(cp, current)) {
      afterLinker = false; // anything that is not InCB=Extend (a consonant, ZWNJ, a vowel sign) ends the chain
    }

    previousCp = cp;
    previous = current;
    index += width;
  }

  yield text.length;
}

/** Full boundary array from the fallback scanner: `[0, …, text.length]`. */
export function fallbackBoundaries(text: string): number[] {
  return [0, ...fallbackBreaks(text)];
}

let nativeSegmenter: Intl.Segmenter | null | undefined;

function getNativeSegmenter(): Intl.Segmenter | null {
  if (nativeSegmenter === undefined) {
    nativeSegmenter =
      typeof Intl === 'object' && typeof Intl.Segmenter === 'function'
        ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
        : null;
  }
  return nativeSegmenter;
}

/** Below this length the whole text is segmented in one call. */
const NATIVE_WINDOW = 256;

/**
 * Streams boundaries from the engine's segmenter. `segment(text)` copies the whole string on
 * every call, so a lookup near the start of a long text would still pay for all of it. Instead a
 * prefix is segmented first and grown geometrically when the caller keeps pulling. A boundary
 * inside a prefix is final: UAX #29 rules look backward and at most one code point ahead, so
 * only the prefix's own end is uncertain. Each round restarts from offset 0 and skips what was
 * already yielded; with the window growing 4× per round the total work stays linear in the
 * furthest offset pulled.
 */
function* nativeBreaks(text: string, segmenter: Intl.Segmenter): Generator<number, void, undefined> {
  if (text.length === 0) return;
  let window = NATIVE_WINDOW;
  let last = 0;
  while (window < text.length) {
    // Never split a surrogate pair; the prefix must end on a code point boundary.
    // At a high surrogate `codePointAt` yields the full (non-surrogate) code point, so only a
    // lone low surrogate at the cut means a pair is being split.
    const cut = isLowSurrogate(text.codePointAt(window) ?? 0) ? window + 1 : window;
    for (const segment of segmenter.segment(text.slice(0, cut))) {
      const offset = segment.index;
      if (offset <= last) continue;
      if (offset >= cut) break;
      last = offset;
      yield offset;
    }
    window *= 4;
  }
  for (const segment of segmenter.segment(text)) if (segment.index > last) yield segment.index;
  yield text.length;
}

function isLowSurrogate(unit: number): boolean {
  return unit >= 0xdc_00 && unit <= 0xdf_ff;
}

/** Boundary offsets (UTF-16 code-unit indices) after position 0, ending with `text.length`; nothing for `''`. */
export function graphemeBreaks(text: string): Generator<number, void, undefined> {
  const segmenter = getNativeSegmenter();
  return segmenter === null ? fallbackBreaks(text) : nativeBreaks(text, segmenter);
}

/** Every boundary offset of `text`, always starting with `0` and ending with `text.length`. */
export function graphemeBoundaries(text: string): number[] {
  const segmenter = getNativeSegmenter();
  if (segmenter === null) return fallbackBoundaries(text);
  const boundaries: number[] = [];
  for (const segment of segmenter.segment(text)) boundaries.push(segment.index);
  boundaries.push(text.length);
  return boundaries;
}

/**
 * Below U+0300 nothing joins a neighbour: combining marks, ZWJ, variation selectors, Hangul,
 * regional indicators, prepended and Indic characters, and surrogates all sit higher. So there is
 * always a boundary between two code units below this limit, except inside CR LF.
 */
const SIMPLE_LIMIT = 0x03_00;

/**
 * The boundary after `offset` (itself a boundary) when it can be read without segmenting, or `-1`.
 * It can when `offset` holds the last code unit, or when the code units at `offset` and after it
 * are both below `SIMPLE_LIMIT`. A boundary found this way follows a character no rule looks back
 * through (no Prepend, Extend, ZWJ, regional indicator or Indic letter), so segmenting the rest of
 * the text from there gives the same boundaries as segmenting the whole text.
 */
function simpleNext(text: string, offset: number): number {
  const next = offset + 1;
  if (next === text.length) return next;
  const unit = text.codePointAt(offset) ?? 0;
  if (unit >= SIMPLE_LIMIT) return -1;
  const following = text.codePointAt(next) ?? 0;
  if (following >= SIMPLE_LIMIT) return -1;
  return unit === CR && following === LF ? next + 1 : next;
}

/** `graphemeBreaks` of the text after `start`, a boundary reached through `simpleNext`, relative to `start`. */
function breaksAfter(text: string, start: number): Generator<number, void, undefined> {
  return graphemeBreaks(start === 0 ? text : text.slice(start));
}

/**
 * Offset of boundary number `position` when `text` has more than `limit` graphemes, else
 * `undefined` (`position <= limit`). One pass that stops after `limit + 1` graphemes.
 */
export function boundaryIfLonger(text: string, position: number, limit: number): number | undefined {
  let seen = 0;
  let offset = 0;
  let found = 0;
  while (offset < text.length) {
    const end = simpleNext(text, offset);
    if (end === -1) break;
    offset = end;
    seen += 1;
    if (seen === position) found = offset;
    if (seen > limit) return found;
  }
  if (offset === text.length) return undefined;
  for (const end of breaksAfter(text, offset)) {
    seen += 1;
    if (seen === position) found = offset + end;
    if (seen > limit) return found;
  }
  return undefined;
}

/** Number of grapheme clusters, without materializing offsets. */
export function graphemeCount(text: string): number {
  let count = 0;
  let offset = 0;
  while (offset < text.length) {
    const end = simpleNext(text, offset);
    if (end === -1) return count + segmentedCount(offset === 0 ? text : text.slice(offset));
    offset = end;
    count += 1;
  }
  return count;
}

function segmentedCount(text: string): number {
  const segmenter = getNativeSegmenter();
  let count = 0;
  if (segmenter === null) {
    for (const _ of fallbackBreaks(text)) count += 1;
  } else {
    for (const _ of segmenter.segment(text)) count += 1;
  }
  return count;
}

/**
 * UTF-16 offset of boundary number `position` (0 is the start, the count is the end), scanning
 * only as far as needed. `undefined` when `position` exceeds the grapheme count.
 */
export function boundaryAt(text: string, position: number): number | undefined {
  if (position === 0) return 0;
  let seen = 0;
  let offset = 0;
  while (offset < text.length) {
    const end = simpleNext(text, offset);
    if (end === -1) break;
    offset = end;
    seen += 1;
    if (seen === position) return offset;
  }
  if (offset === text.length) return undefined;
  for (const end of breaksAfter(text, offset)) {
    seen += 1;
    if (seen === position) return offset + end;
  }
  return undefined;
}

/** Whether `offset` falls on a grapheme boundary, scanning only up to `offset`. */
export function isGraphemeBoundary(text: string, offset: number): boolean {
  if (offset <= 0 || offset >= text.length) return offset === 0 || offset === text.length;
  for (const boundary of graphemeBreaks(text)) {
    if (boundary >= offset) return boundary === offset;
  }
  return false;
}

/** Iterates the grapheme clusters of `text`, in order. */
export function* segmentGraphemes(text: string): IterableIterator<string> {
  const segmenter = getNativeSegmenter();
  if (segmenter === null) {
    let start = 0;
    for (const end of fallbackBreaks(text)) {
      yield text.slice(start, end);
      start = end;
    }
    return;
  }
  for (const segment of segmenter.segment(text)) yield segment.segment;
}
