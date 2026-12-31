# @arki/string

> Unicode-safe string helpers: case, truncate, slugs, base64, readability.

`@arki/string` changes and measures text the way a reader sees it. Positions count graphemes (what you see as one character), not UTF-16 units. Use plain functions by concern, or one immutable fluent wrapper.

- [Install](#install)
- [Quick start](#quick-start)
- [Common tasks](#common-tasks)
- [Unicode model](#unicode-model)
- [Reference by concern](#reference-by-concern)
- [Failure behaviour](#failure-behaviour)
- [Limits](#limits)
- [Public imports](#public-imports)

## Install

```sh
bun add @arki/string
# or
npm install @arki/string
```

It needs no peers and no setup. `@arki/failure` is a dependency and installs with it.

## Quick start

Turn a blog post into what an index page needs: a URL slug, a one-line summary that stops at a word, and a reading time.

```ts run
import { squish, truncate } from '@arki/string/format';
import { readingTime } from '@arki/string/readability';
import { slugify } from '@arki/string/slug';

const title = 'Café Guide & Notes';
const body = 'We moved the ledger to a new   database last week.\n\nThe move took two hours.';

const slug = slugify(title); // 'cafe-guide-and-notes'
const summary = truncate(squish(body), 40, { boundary: 'word-before' }); // never cuts a word or an emoji
const minutes = Math.max(1, Math.round(readingTime(body).minutes));

if (slug !== 'cafe-guide-and-notes') throw new Error(slug);
if (summary !== 'We moved the ledger to a new database…') throw new Error(summary);
if (minutes !== 1) throw new Error(String(minutes));
console.log(slug, '|', summary, '|', minutes, 'min'); // cafe-guide-and-notes | We moved the ledger to a new database… | 1 min
```

## When not to use this

- You need to check that a string is a URL or base64. Use a schema, such as Zod's `z.url()` or `z.base64()`, with `is` or `assert` from `@arki/schema`. This package encodes and decodes base64 and does not validate URLs.
- You need to parse, strip or sanitize HTML. Use a dedicated HTML parser or sanitizer. `escapeHtml` here only escapes text. It does not sanitize.
- You need dates, durations or relative time. Use `@arki/date`.
- You need hyphenation, dictionaries or embeddings. Use the `@arki/text-*` packages.
- You need English pluralization or number and byte formatting. They are out of scope on purpose.
- You need cryptographic hashing. `hashCode` is a fast 32-bit hash and is not secure.

## Runtime support

Runs on Node 24+, Bun, Deno, evergreen browsers and React Native (Hermes). It uses no `Buffer`, `atob` or `node:` imports. Tested versions and the segmentation notes are in [docs/runtimes.md](./docs/runtimes.md).

## Common tasks

Plain functions, and the fluent wrapper. Use plain functions for one or two steps and for small bundles. Use the fluent `str()` chain when you apply three or more steps to one value.

Named functions, tree-shakeable by concern:

```ts run
import { toBase64 } from '@arki/string/base64';
import { camelCase } from '@arki/string/case';
import { squish, truncate } from '@arki/string/format';

console.log(camelCase('XMLHttpRequest v2Beta')); // xmlHttpRequestV2Beta
console.log(truncate(squish('The  quick brown fox'), 10, { boundary: 'word-before' })); // The quick…
console.log(toBase64('crème brûlée 👋', { alphabet: 'url' }));
```

Or the immutable fluent wrapper:

```ts
import { str } from '@arki/string/fluent';

str('  XML_http_request  ').squish().titleCase().truncate(24).value(); // 'Xml Http Request'
str('/articles/hello.md').after('/articles/').trimSuffix('.md').value(); // 'hello'
str(' Ada@Example.COM ').trim().lower().value(); // 'ada@example.com'
```

Every method returns a new `StringValue`; nothing mutates. Literal searches
(`includes`, `startsWith`, `endsWith`, `replaceAll`, …) are grapheme-aligned
like the plain functions, and replacement strings are literal (`$&` stays `$&`). Extract with
`.value()` (or `toString()`, template literals, `JSON.stringify`). Note that
`Boolean(str(''))` is `true` like any object, so use `.isEmpty()`.

Import from the root while exploring. Use subpaths in production bundles so a bundler keeps only what you import.

## Unicode model

JavaScript strings are UTF-16: `'👨‍👩‍👧‍👦'.length` is 11 and `.slice()` can
split an emoji in half. Positional functions in this package count **grapheme
clusters** (user-perceived characters) instead:

```ts
import { at, chunk, length, reverse, slice, take } from '@arki/string/unicode';

length('👨‍👩‍👧‍👦'); // 1
at('A👩‍💻B', 1); // '👩‍💻'
take('A👩‍💻B', -2); // '👩‍💻B'
reverse('🇷🇴é'); // 'é🇷🇴'
```

Segmentation uses `Intl.Segmenter` when the engine has it, and an in-house
UAX #29 scanner otherwise (Hermes). The scanner is driven by Unicode property
escapes, so the engine's own tables supply the data, and it is tested against
the official `GraphemeBreakTest` corpus. For UTF-16 units use native `.length`;
for bytes use `utf8Encode`.

Literal searches (`before`, `after`, `replaceFirst`, `ensureStart`, …) only
match on grapheme boundaries, so searching `e` never matches part of `é` in
decomposed form.

## Reference by concern

### Case conversion

All case functions share one tokenizer, `caseWords`, so they split identifiers
identically. Tokens are letters, numbers, and marks; digits stay attached to
the preceding token; an uppercase run ends before its last capital when a
lowercase letter follows.

| Input            | Tokens                   | `snakeCase`        |
| ---------------- | ------------------------ | ------------------ |
| `XMLHttpRequest` | `XML`, `Http`, `Request` | `xml_http_request` |
| `v2Beta`         | `v2`, `Beta`             | `v2_beta`          |
| `iPhone11Pro`    | `i`, `Phone11`, `Pro`    | `i_phone11_pro`    |
| `crème brûlée`   | `crème`, `brûlée`        | `crème_brûlée`     |
| `don't-stop`     | `dont`, `stop`           | `dont_stop`        |

Casing is locale-independent unless you pass `{ locale: 'tr' }`; the machine
locale is never used. A malformed locale tag, such as a raw `Accept-Language`
header or cookie value, does not throw: the function falls back to
locale-independent casing and logs the swap at DEBUG (`arki:string:locale`). `titleCase` and `sentenceCase` build labels from tokens
and discard punctuation; `capitalize` only touches the first grapheme.

### Format

- `truncate(text, max, { ellipsis, boundary })` enforces a total grapheme budget
  that includes the ellipsis (`…` by default) and never leaves whitespace before
  it. `boundary: 'word-before'` backs up to the previous word; `'sentence'`
  backs up to the last sentence end that fits, or to a word when none does.
- `excerpt(text, needle, { radius, boundary })` returns the context around the
  first match. `boundary: 'word' | 'sentence'` pulls each edge inward to the
  nearest boundary without crossing the match, so `radius` stays a hard maximum;
  a sentence edge out of reach degrades to a word edge on that side.
- `initials('Ada King Lovelace')` is `'AL'`; `{ pick: 'first' }` gives `'AK'`;
  `{ singleWord: 2 }` turns a lone `'Alex'` into `'AL'`.
- `dedent` strips the shared indentation and one surrounding blank line, as a
  function or a template tag, for SQL and prompt templates.
- `squish` is `collapseWhitespace` plus a trim.

### Unicode folding and similarity

```ts
import { jaroWinkler, levenshtein } from '@arki/string/distance';
import { fold } from '@arki/string/unicode';

fold('Émile Zola'); // 'emile zola' — lowercase, marks stripped, ß/ø/ł spelled out
levenshtein('kitten', 'sitting'); // 3, counted in graphemes
jaroWinkler(fold('Émile Zola'), fold('emile zola')); // 1
```

- `fold` is the search-key form: compare `fold(a) === fold(b)` or feed both sides
  to a distance. It does no script conversion; that is `transliterate` in `/slug`.
- `levenshtein`, `diceCoefficient` (grapheme bigrams) and `jaroWinkler` (name
  matching, prefix-boosted) are all measured in graphemes.
- `levenshtein` and `jaroWinkler` cost time that grows with the grapheme count of
  `a` times that of `b`: two 100,000-grapheme texts are 10^10 steps. For text from
  outside, pass `{ maxCells }`. Above it they return the `ComparisonTooLarge`
  failure (`string.comparison_too_large`, status 413) and compute nothing. Without
  the option they always return a number.

```ts
import { isFailure } from '@arki/failure';
import { levenshtein } from '@arki/string/distance';

const distance = levenshtein('kitten', 'sitting', { maxCells: 1_000_000 });
if (isFailure(distance)) throw new Error(distance.message); // too long to compare
distance; // 3
```

### Segment

One definition of a word, sentence, line, and paragraph, shared by every
counting and scoring function in the package. Regular expressions only, so
results are identical on every runtime.

- `words` counts prose words: `don't`, `re-enter`, and `3.14` are one word
  each. Scripts without word spacing yield one word per run.
- `sentences` splits after `.`, `!`, `?`, or `…` followed by whitespace; a
  trailing fragment with a letter or digit counts. `Mr.` is not special-cased.
- `paragraphs` are non-blank lines, so single- and double-newline text agree.
- `lines` splits on CRLF, LF, CR, NEL, LS, and PS and keeps trailing empties.

### Readability, keywords, vocabulary, metrics

```ts
import { keywords } from '@arki/string/keywords';
import { textMetrics } from '@arki/string/metrics';
import { readability, readingTime, syllableCount } from '@arki/string/readability';
import { lexicalDiversity, wordFrequencies } from '@arki/string/vocabulary';

declare const article: string;
declare const articulo: string;

readability(article).fleschKincaidGrade; // 8.4
readability(articulo, { language: 'es' }).fernandezHuerta; // Spanish score set
readingTime(article); // { words: 1200, seconds: 302.5, minutes: 5.04 }
keywords(article, { length: 2, limit: 5 }); // [{ keyword: 'machine learning', occurrences: 7, percentage: 1.9 }, …]
textMetrics(article); // every count, score, and statistic in one object
```

- Syllables use an English heuristic (vowel groups with silent-`e`, `-ed`,
  `-es`, `-le` and hiatus rules). It is meant for readability grades, not for
  hyphenation; words without Latin letters count 0. `syllableCount(text,
{ language: 'es' | 'de' })` switches to Spanish (diphthong/hiatus rules,
  silent `u` in `que`/`gui`) or German (one syllable per vowel group) counting.
- `readability(text)` is the English score set (Flesch Reading Ease clamped to
  0–100, 100 for text without words; grade indexes return 0).
  `readability(text, { language: 'es' })` returns `fernandezHuerta` and
  `szigrisztPazos` (0–100, higher is easier); `'de'` returns `fleschAmstad`
  (0–100) and `wienerSachtextformel` (a school grade). Each language uses its
  own syllable counter, and every formula is also exported on its own.
- Every readability, vocabulary and metrics function accepts a string or a
  `TextAnalysis` from `analyze(text)` (in `/metrics`). Analyze once, pass it to
  several functions, or write your own formula against its `words`,
  `sentences`, `syllables` and letter counts:

  ```ts
  import { analyze } from '@arki/string/metrics';
  import { fleschKincaidGrade, lix } from '@arki/string/readability';

  declare const text: string;

  const a = analyze(text);
  const grade = fleschKincaidGrade(a);
  const lixScore = lix(a);
  const longWordShare = a.words.filter(w => w.length > 6).length / a.words.length;
  ```

- `keywords` builds 1-, 2-, or 3-word phrases that never cross clause
  punctuation and never contain a stop word or a word under `minWordLength`
  graphemes. The stop-word list follows `language` (`'en'` default, `'es'`,
  `'de'`, `'fr'`, `'ro'`; all lists are in `STOP_WORDS`); pass your own
  `stopWords` or `stopWords: null` to disable.
- Vocabulary functions compare words lowercased; pass `{ locale }` for
  locale-sensitive lowercasing.
- `hashCode` (in `/hash`) is the non-negative Java `String.hashCode` over
  UTF-16 units: stable, fast, and not cryptographic.

### Base64 and UTF-8

No `Buffer`, `atob`, or `btoa`. Text functions are UTF-8; byte functions take
and return `Uint8Array`. Decoding is strict: whitespace, mixed alphabets, bad
padding, impossible lengths, and nonzero unused bits return `InvalidBase64`;
invalid UTF-8 returns `InvalidUtf8`. Use `fromBase64` to decode text.

```ts
import { base64ToBytes, fromBase64, toBase64 } from '@arki/string/base64';

toBase64('f'); // 'Zg=='
toBase64('f', { alphabet: 'url' }); // 'Zg'  (url defaults to no padding)
base64ToBytes('/w=='); // Uint8Array [255]
fromBase64('/w=='); // InvalidUtf8 failure: not UTF-8
```

### Slugs

```ts
import { slugify, transliterate } from '@arki/string/slug';

slugify('Привет мир'); // 'privet-mir'
slugify('Nguyễn Đăng Khoa'); // 'nguyen-dang-khoa'
slugify('Quattro Formaggi & Crème Fraîche'); // 'quattro-formaggi-and-creme-fraiche'
slugify('Hello World', { separator: '_', lowercase: false }); // 'Hello_World'
slugify('ä ö', { locale: 'sv' }); // 'a-o'  (German default would give 'ae-oe')
transliterate('crème brûlée'); // 'creme brulee'
```

Transliteration covers Latin, Cyrillic, Greek, Arabic, Armenian, Georgian,
Hindi, Burmese, Vietnamese, Yiddish, and more, with curated per-language rule
sets ported from cocur/slugify and the general table from
@sindresorhus/transliterate. Priority is: your `replacements`, then `locale`
overrides, then the curated sets, then the general table, then remaining
diacritics are stripped. Chinese (pinyin) and Korean rule sets are large, so
they are opt-in:

```ts
import { slugify } from '@arki/string/slug';
import { chinese } from '@arki/string/slug-cjk';

slugify('我是谁', { replacements: chinese }); // 'wo-shi-shui'
```

### Interpolation

```ts
import { interpolate } from '@arki/string/interpolate';

interpolate('Hi {{ name }}', { name: 'Ada' }); // 'Hi Ada'
interpolate('{{ missing }}', {}); // returned MissingValue, code string.missing_value
interpolate('{{ missing }}', {}, { missing: 'keep' }); // '{{ missing }}'
```

Flat identifier keys only. `null` renders as `''`, `undefined` is missing.
`\{{` emits a literal `{{`. Output is plain text; call `escapeHtml` separately.

## Failure behaviour

Static misuse (a bug, such as an empty needle or a negative length) throws `StringError`. Expected bad input returns a failure value from `@arki/failure`: narrow it with `isFailure` before you use the result. Successes stay plain numbers, bytes or text. No submitted input is copied into a failure.

| Failure (import name) | Code | When | What you do |
| --- | --- | --- | --- |
| `StringError` | `ARKI_STRING_E001` | An argument is out of range (empty needle, negative or non-integer length, bad glyph). Raised by `padStart`, `mask`, `truncate`, `wrapText`, `indexOf`, `keywords`, `chunk`, `slugify`, `readingTime`, the search helpers and others. | Fix the call. |
| `StringError` | `ARKI_STRING_E004` | A `interpolate` template has a malformed placeholder. | Fix the template. |
| `InvalidUtf8` | `string.invalid_utf8` | Text or bytes are not valid UTF-8 (`toBase64`, `byteLength`, `utf8Encode`, `utf8Decode`, `fromBase64`). | Reject the input or ask for new input. |
| `InvalidBase64` | `string.invalid_base64` | Input is not strict base64 (`base64ToBytes`, `fromBase64`). | Reject the input. |
| `MissingValue` | `string.missing_value` | A placeholder has no value and `missing` is `'fail'`, the default (`interpolate`). | Pass the value, or set a `missing` option. |
| `ComparisonTooLarge` | `string.comparison_too_large` | `levenshtein` or `jaroWinkler` with `maxCells` gets inputs above the limit (status 413). | Shorten the inputs or raise `maxCells`. |

Functions that throw: everything that takes a length or position, `slugify`, `readingTime`, `keywords`, `chunk` and the search helpers. Functions that return a failure: `interpolate`, the base64 and UTF-8 functions, and `levenshtein` and `jaroWinkler` with `maxCells`. Fluent interpolation and codecs return a `StringValue` or the same failures.

Handle bad user input without a try block:

```ts run
import { isFailure } from '@arki/failure';
import { fromBase64, InvalidBase64 } from '@arki/string/base64';

const decoded = fromBase64('not base64!');
if (!isFailure(decoded) || !InvalidBase64.is(decoded)) throw new Error('expected base64 failure');
console.log(decoded.code); // string.invalid_base64
```

## Limits

- Segmentation follows Unicode 18 on the fallback path. ICU engines through Unicode 17 still split a leading Indic virama from the consonant after it. A string with that sequence can measure differently on Hermes than on V8.
- `slugify('ä ö')` gives `ae-oe` (German rules). `slugify('ä ö', { locale: 'sv' })` gives `a-o`. Pass `locale` when the language is not German.
- Chinese and Korean transliteration is opt-in through `@arki/string/slug-cjk`, because the tables are large. Without it, those characters are dropped from a slug.
- `interpolate` takes flat identifier keys. `{{ user.name }}` is a `StringError` (`ARKI_STRING_E004`).
- Base64 decoding is strict. A string with a newline, a mixed alphabet or bad padding returns `InvalidBase64`. Handle the failure before using decoded text.
- `escapeHtml` is not a sanitizer. It makes text safe inside HTML text and attribute values and does nothing for URLs, scripts or styles.
- `syllableCount` and the readability scores use a heuristic for English, Spanish and German. They suit grades and reading time. They do not suit hyphenation.
- The package does no I/O, so it emits no spans or metrics.
- With `Intl.Segmenter`, the native path segments a growing prefix, so `at(text, 5)` costs the same on 10k and 100k characters.

## Public imports

| Import | What it gives you |
| --- | --- |
| `@arki/string` | Everything below, re-exported from one place. |
| `@arki/string/unicode` | Grapheme-aware `graphemes`, `length`, `at`, `slice`, `take`, `reverse`, `splice`, `chunk`, `fold`. |
| `@arki/string/case` | Case changes such as `camelCase`, `snakeCase`, `kebabCase`, `titleCase`. |
| `@arki/string/format` | Whitespace, `truncate`, `excerpt`, `wrapText`, `dedent`. |
| `@arki/string/segment` | Split text into lines, words, sentences and paragraphs, and count them. |
| `@arki/string/search` | `before`, `after`, `between`, `containsAny`, `indexOf`. |
| `@arki/string/edit` | Replace, pad, mask, wrap, trim and deduplicate text. `trimPrefix` removes one leading prefix; `unwrap` removes one complete opening and closing pair, and returns the text unchanged when the pair is incomplete. |
| `@arki/string/errors` | `StringError` and its codes. |
| `@arki/string/escape` | `escapeHtml` and `escapeRegExp`. |
| `@arki/string/interpolate` | Fill `{name}` placeholders; `MissingValue` on a gap. |
| `@arki/string/base64` | Base64 and UTF-8 encode and decode with failure values. |
| `@arki/string/slug` | `slugify`, `transliterate` and per-language rule sets. |
| `@arki/string/slug-cjk` | Opt-in Chinese and Korean slug rules. |
| `@arki/string/readability` | Readability scores, `readingTime` and `speakingTime`. |
| `@arki/string/keywords` | `keywords` and `STOP_WORDS`. |
| `@arki/string/vocabulary` | Word counts and lexical diversity measures. |
| `@arki/string/metrics` | `textMetrics` and `analyze`: every measure in one object. |
| `@arki/string/distance` | `levenshtein`, `diceCoefficient`, `jaroWinkler`. |
| `@arki/string/hash` | `hashCode`, a fast 32-bit hash (not secure). |
| `@arki/string/fluent` | `str()` and `StringValue`, the immutable fluent wrapper. |

## Documentation

- [Agent guide](./docs/agent-guide.md): tasks, rules that bite, errors.
- [Runtime support](./docs/runtimes.md): tested runtimes and how segmentation falls back.
- [Benchmarks](./docs/benchmarks.md): speed against other string libraries.
- [llms.txt](./llms.txt): the index an agent reads first.
- [Changelog](./CHANGELOG.md).

`@arki/string` works on its own. It also works with the [`@arki/dot`](https://www.npmjs.com/package/@arki/dot) application framework.

## Support

Report a bug or ask a question at [github.com/arki-labs/arki/issues](https://github.com/arki-labs/arki/issues). Include the input string, the function and the result you expected.

## License

MIT. See [LICENSE](./LICENSE).
