/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 1, one runtime dependency: an import graph, held by `package.json` and the layer check;
 * - law 2, graphemes, not UTF-16 units: a position is a `number` either way;
 * - law 3, grapheme-bounded literal search and literal replacements: a runtime behaviour;
 * - law 4, no machine locale: the runtime decides what `Intl` reads;
 * - law 5, ES2022 only: held by lint and `src/runtime.test.ts`;
 * - law 6, the fallback scanner matches the native segmenter: held by the fuzz test;
 * - law 7, one tokenizer: a second one still compiles;
 * - law 9, beyond the returned `MissingValue` and the missing policy: malformed placeholders are in a `string`;
 * - law 10, no quadratic path: held by `src/performance.test.ts`;
 * - law 11, benchmark numbers: written by `bun run bench --write-readme`.
 */
import { describe, it } from 'vitest';

import { isFailure } from '@arki/failure';

import type { StringValue } from './index.js';
import { base64ToBytes, fromBase64, interpolate, str, utf8Decode } from './index.js';

// Compile-time only: tsc checks this file, vitest does not run it.
declare const encoded: string;
declare const bytes: Uint8Array;

describe('the laws the compiler holds', () => {
  it('law 8: decoding returns `InvalidBase64` or `InvalidUtf8`, so the text is not usable before the check', () => {
    const text = fromBase64(encoded);
    // @ts-expect-error -- the result may be `InvalidBase64` or `InvalidUtf8`, not yet a string
    const unchecked: string = text;
    const decoded = base64ToBytes(encoded);
    // @ts-expect-error -- the result may be `InvalidBase64`, not yet bytes
    const uncheckedBytes: Uint8Array = decoded;
    const utf8 = utf8Decode(bytes);
    // @ts-expect-error -- the result may be `InvalidUtf8`, not yet a string
    const uncheckedUtf8: string = utf8;
    if (isFailure(text) || isFailure(decoded) || isFailure(utf8)) return;
    const checked: readonly [string, Uint8Array, string] = [text, decoded, utf8];
    void [unchecked, uncheckedBytes, uncheckedUtf8, checked];
  });

  it('law 9: a missing value is a returned `MissingValue`, and the missing policy is fail, keep or empty', () => {
    const rendered = interpolate('Hi {{ name }}', {});
    // @ts-expect-error -- the result may be `MissingValue`, not yet a string
    const unchecked: string = rendered;
    const fluent = str('Hi {{ name }}').interpolate({});
    // @ts-expect-error -- the fluent result may be `MissingValue` too
    const uncheckedFluent: StringValue = fluent;
    const kept = interpolate('Hi {{ name }}', {}, { missing: 'keep' });
    // @ts-expect-error -- `skip` is not a missing policy
    const skipped = interpolate('Hi {{ name }}', {}, { missing: 'skip' });
    if (isFailure(rendered) || isFailure(fluent) || isFailure(kept) || isFailure(skipped)) return;
    const checked: readonly [string, StringValue] = [rendered, fluent];
    void [unchecked, uncheckedFluent, checked, kept, skipped];
  });
});
