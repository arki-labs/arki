/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 1, `'use client'` first: a directive string, held by the build and the tests;
 * - law 2, one component per subpath, `exports` and `typesVersions` together: package metadata, held by `arki-library-check`;
 * - law 3, no chat state in components: a design rule, not a type;
 * - law 4, `@arki/ui` tokens and no hard-coded colours: class names are strings;
 * - law 5, a `data-slot` and spread props on every root: rendered markup, checked by the tests;
 * - law 6, beyond the two checked sources: a hand-written type that happens to match still compiles;
 * - law 7, icons from `@arki/icons/phosphor`: an import graph;
 * - law 8, no markdown dependency: package metadata;
 * - law 9, `useToolRegistry` throws outside a provider: a thrown error is not in the types;
 * - law 10, `sideEffects` lists only CSS: package metadata.
 */
import type { ComponentProps } from 'react';
import { describe, expectTypeOf, it } from 'vitest';

import type { RuntimeUiState } from '@arki/ai';

import type { RuntimeConversation } from './runtime-conversation.js';
import type { ToolCallStatus } from './types.js';
import { createToolRegistry } from './tool-registry.js';

// Compile-time only: tsc checks this file, vitest does not run it.
type Args = Record<string, unknown>;
const widget = (props: { args: Args; result: unknown; status: ToolCallStatus }) => (props.status === 'complete' ? null : null);
const copiedWidget = (props: { args: Args; result: unknown; status: 'running' | 'done' }) => (props.status === 'done' ? null : null);

describe('the laws the compiler holds', () => {
  it('law 6: a widget and a conversation take the source types, so a drifted copy does not compile', () => {
    createToolRegistry({ search: widget });
    // @ts-expect-error -- a widget with its own status union (`done`) does not take every `ToolCallStatus`
    createToolRegistry({ search: copiedWidget });
    expectTypeOf<ComponentProps<typeof RuntimeConversation>['state']>().toEqualTypeOf<RuntimeUiState>();
    // @ts-expect-error -- the conversation state is `@arki/ai`'s `RuntimeUiState`, not a hand-written shape
    expectTypeOf<ComponentProps<typeof RuntimeConversation>['state']>().toEqualTypeOf<{ readonly status: string }>();
  });
});
