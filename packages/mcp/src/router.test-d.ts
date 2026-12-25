import { os } from '@orpc/server';
import { expectTypeOf } from 'vitest';

import type { Failure } from '@arki/failure';

import type { RouterTool } from './orpc.js';
import type { ToolCall } from './tool.js';
import { fromRouter, Refused } from './orpc.js';

const router = {
  hello: os
    .$context<{ owner: string }>()
    .meta({ mcp: { description: 'Say hello to the owner.', access: 'public', effect: 'read' } })
    .handler(({ context }) => `hello ${context.owner}`),
};

// The context builder must return the router's own initial context; a wrong shape is a type error.
const tools = fromRouter({ feature: 'greet', router }, { context: () => ({ owner: 'ana' }) });
// @ts-expect-error `owner` is a string in the router's initial context.
fromRouter({ feature: 'greet', router }, { context: () => ({ owner: 1 }) });
fromRouter({ feature: 'greet', router }, { context: (call: ToolCall) => Promise.resolve({ owner: call.scopes?.[0] ?? '' }) });

expectTypeOf(tools).toEqualTypeOf<Readonly<Record<string, RouterTool>>>();
expectTypeOf<RouterTool['path']>().toEqualTypeOf<readonly string[]>();
expectTypeOf<ReturnType<RouterTool['run']>>().toEqualTypeOf<Promise<unknown>>();
expectTypeOf<ReturnType<typeof Refused>>().toExtend<Failure>();
expectTypeOf<ReturnType<typeof Refused>['data']>().toEqualTypeOf<{ code: string; message: string; data: unknown }>();
