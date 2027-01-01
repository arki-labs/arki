import { eventIterator, oc } from '@orpc/contract';
import { lazy, os } from '@orpc/server';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { defineFailure } from '@arki/failure';
import { errorMap } from '@arki/failure/orpc';

import type { McpMeta } from './contract.js';
import { asTool } from './contract.js';
import { MCP_ERROR_CODES, McpTypeError } from './index.js';
import { fromRouter, fromRpc } from './orpc.js';

const read: McpMeta = { description: 'Read one value.', access: 'public', effect: 'read' };
const tool = { description: 'Read one value.', access: 'public', effect: 'read' } as const;
const context = () => ({});
const client = () => ({ one: () => Promise.resolve('a'), two: () => Promise.resolve('b') });

/** Runs `build` and returns what it threw. */
function thrown(build: () => unknown): unknown {
  try {
    build();
  } catch (error) {
    return error;
  }
  throw new Error('the build did not throw');
}

function expectCode(error: unknown, code: string): void {
  expect(error).toBeInstanceOf(McpTypeError);
  expect(error).toBeInstanceOf(TypeError);
  expect(error).toMatchObject({ code, remediation: expect.any(String) });
}

describe('the coded build errors', () => {
  it('an invalid policy throws ARKI_MCP_E001 from both adapters', () => {
    const bad = oc.output(z.string()).meta({ mcp: { description: 'x', access: 'everyone', effect: 'read' } });
    expectCode(thrown(() => fromRpc({ feature: 'x', contract: { bad }, router: {} }, { client: () => ({ bad: () => Promise.resolve('a') }) })), MCP_ERROR_CODES.invalidPolicy);
    const wrong = { bad: os.meta({ mcp: { description: 'x', access: 'user', effect: 'destructive' } }).handler(() => 1) };
    expectCode(thrown(() => fromRouter({ feature: 'x', router: wrong }, { context })), MCP_ERROR_CODES.invalidPolicy);
  });

  it('a raw or mismatched error map throws ARKI_MCP_E002 or ARKI_MCP_E003', () => {
    const Missing = defineFailure('catalog.missing', { status: 404, message: 'Gone.', remediation: 'List first.' });
    const raw = asTool(oc.errors({ BUSINESS: {} }), tool);
    const rawEntry = { feature: 'x', contract: { raw }, router: {} };
    const options = { client: () => ({}) };
    // @ts-expect-error -- an exposed tool must use canonical errorMap definitions
    expectCode(thrown(() => fromRpc(rawEntry, options)), MCP_ERROR_CODES.nonCanonicalError);
    const mismatch = asTool(oc.errors({ OTHER: errorMap(Missing)['catalog.missing'] }), tool);
    const mismatchEntry = { feature: 'x', contract: { mismatch }, router: {} };
    // @ts-expect-error -- the definition code must equal its key
    expectCode(thrown(() => fromRpc(mismatchEntry, options)), MCP_ERROR_CODES.mismatchedErrorCode);
  });

  it('a streaming output throws ARKI_MCP_E004', () => {
    const router = {
      stream: os
        .meta({ mcp: read })
        .output(eventIterator(z.string()))
        .handler(async function* () {
          await Promise.resolve();
          yield 'a';
        }),
    };
    expectCode(thrown(() => fromRouter({ feature: 'x', router }, { context })), MCP_ERROR_CODES.streamingOutput);
  });

  it('a repeated tool name throws ARKI_MCP_E005 from both adapters', () => {
    const one = asTool(oc.output(z.string()), { ...tool, name: 'x_same' });
    expectCode(
      thrown(() => fromRpc({ feature: 'x', contract: { one, two: one }, router: {} }, { client })),
      MCP_ERROR_CODES.duplicateToolName,
    );
    const twins = { aB: os.meta({ mcp: read }).handler(() => 1), a: { b: os.meta({ mcp: read }).handler(() => 2) } };
    expectCode(thrown(() => fromRouter({ feature: 'x', router: twins }, { context })), MCP_ERROR_CODES.duplicateToolName);
  });

  it('a lazy router throws ARKI_MCP_E006', () => {
    const orders = { get: os.meta({ mcp: read }).handler(() => 1) };
    const router = { orders: lazy(() => Promise.resolve({ default: orders })) };
    expectCode(thrown(() => fromRouter({ feature: 'x', router }, { context })), MCP_ERROR_CODES.lazyRouter);
  });
});
