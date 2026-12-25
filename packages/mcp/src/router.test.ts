import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { lazy, ORPCError, os } from '@orpc/server';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { defineFailure, UnexpectedDefect } from '@arki/failure';
import { errorMap, orThrowRpc } from '@arki/failure/orpc';

import type { AnyPrincipal } from '@arki/auth';

import type { McpMeta } from './contract.js';
import type { ToolCall } from './tool.js';
import { Cancelled, Forbidden, fromRouter, InvalidInput, Refused } from './orpc.js';

const Missing = defineFailure('shop.missing', {
  status: 404,
  data: z.object({ id: z.string() }),
  message: 'No order has this id.',
  remediation: 'List the orders first.',
});

const read: McpMeta = { description: 'Read the status of one order by its id.', access: 'user', effect: 'read' };
const base = os.$context<{ owner: string | null }>().use(({ context, next }) => {
  // The same check an HTTP request meets: the tool path must not skip it.
  if (context.owner === null) throw new ORPCError('UNAUTHORIZED', { message: 'Sign in first.' });
  return next({ context: { owner: context.owner } });
});

const router = {
  orders: {
    getStatus: base
      .meta({ mcp: read })
      .input(z.object({ id: z.string().min(3) }))
      .handler(({ input, context }) => {
        if (input.id === 'gone') throw new ORPCError('NOT_FOUND', { message: 'Order gone was deleted.', data: { id: input.id } });
        if (input.id === 'boom') throw new Error('database down');
        if (input.id === 'mine') throw new ORPCError('FORBIDDEN', { message: 'Not your order.' });
        return { id: input.id, status: 'baking', owner: context.owner };
      }),
    find: base
      .meta({ mcp: { ...read, description: 'Find an order by id, with a declared missing failure.' } })
      .errors(errorMap(Missing))
      .input(z.object({ id: z.string() }))
      .handler(({ input, errors }) => orThrowRpc(Missing({ id: input.id }), errors)),
    cancel: base
      .meta({ mcp: { description: 'Cancel an order; needs the orders:write scope.', access: { scopes: ['orders:write'] }, effect: 'write' } })
      .input(z.object({ id: z.string() }))
      .handler(({ input }) => ({ cancelled: input.id })),
    internalNote: base.input(z.string()).handler(({ input }) => input),
    audit: base.meta({ mcp: { ...read, description: 'Declared for inspection only.', hidden: true } }).handler(() => 'audit'),
  },
};

// What the host's auth resolved for the request; built here as auth's own policy tests build one.
const ana: AnyPrincipal = {
  user: { id: 'usr_ana', emailVerified: true },
  session: { id: 'ses_1', createdAt: new Date(0), expiresAt: new Date(8.64e15), ipAddress: null, userAgent: null },
  via: 'bearer',
  roles: [],
};
const signedIn = (scopes: readonly string[] = [], principal: AnyPrincipal | null = ana): ToolCall => ({
  principal,
  signal: new AbortController().signal,
  budget: { maxChars: 8000 },
  scopes,
});

describe('fromRouter', () => {
  it('names each tool by its whole path and runs it through the router middleware with the host context', async () => {
    let built = 0;
    const tools = fromRouter(
      { feature: 'shop', router },
      {
        context: call => {
          built++;
          return { owner: call.principal?.user.id ?? null };
        },
        policy: meta => (meta.mcp === undefined ? undefined : { ...read, ...meta.mcp, access: 'public' }),
      },
    );
    // A procedure with no policy and a hidden one are not tools.
    expect(Object.keys(tools).toSorted()).toEqual(['shop_orders_cancel', 'shop_orders_find', 'shop_orders_get_status']);
    expect(tools.shop_orders_get_status?.path).toEqual(['orders', 'getStatus']);

    const status = tools.shop_orders_get_status;
    if (status === undefined) throw new Error('missing tool');
    expect(await status.run({ id: 'ord_1' }, signedIn())).toEqual({ id: 'ord_1', status: 'baking', owner: 'usr_ana' });
    // The policy made the tool public, yet the middleware still refuses a guest: listing is not authorization.
    expect(Forbidden.is(await status.run({ id: 'ord_1' }, signedIn([], null)))).toBe(true);
    expect(built).toBe(2);
  });

  it('checks access before it builds a context, so a caller without the scopes reaches no code of the app', async () => {
    let built = 0;
    const tools = fromRouter(
      { feature: 'shop', router },
      {
        context: () => {
          built++;
          return { owner: 'ana' };
        },
      },
    );
    const cancel = tools.shop_orders_cancel;
    if (cancel === undefined) throw new Error('missing tool');
    expect(Forbidden.is(await cancel.run({ id: 'ord_1' }, signedIn(['orders:read'])))).toBe(true);
    expect(built).toBe(0);
    expect(await cancel.run({ id: 'ord_1' }, signedIn(['orders:write']))).toEqual({ cancelled: 'ord_1' });
  });

  it('returns each kind of thrown error as the failure a model can act on', async () => {
    const tools = fromRouter({ feature: 'shop', router }, { context: () => ({ owner: 'ana' }) });
    const status = tools.shop_orders_get_status;
    const find = tools.shop_orders_find;
    if (status === undefined || find === undefined) throw new Error('missing tool');
    const call = signedIn();

    // An undeclared 4xx is the procedure's answer: its code, message and data reach the host.
    const gone = await status.run({ id: 'gone' }, call);
    expect(Refused.is(gone) && gone.data).toEqual({ code: 'NOT_FOUND', message: 'Order gone was deleted.', data: { id: 'gone' } });
    expect(Forbidden.is(await status.run({ id: 'mine' }, call))).toBe(true);
    expect(InvalidInput.is(await status.run({ id: 'x' }, call))).toBe(true);
    const defect = await status.run({ id: 'boom' }, call);
    expect(UnexpectedDefect.is(defect)).toBe(true);
    // A declared canonical failure comes back as itself, with its data.
    const missing = await find.run({ id: 'ord_9' }, call);
    expect(Missing.is(missing) && missing.data).toEqual({ id: 'ord_9' });

    const controller = new AbortController();
    controller.abort();
    expect(Cancelled.is(await status.run({ id: 'ord_1' }, { ...call, signal: controller.signal }))).toBe(true);
  });

  it('serves a refusal through a real MCP client as an error the model reads', async () => {
    const tools = fromRouter({ feature: 'shop', router }, { context: () => ({ owner: 'ana' }) });
    const status = tools.shop_orders_get_status;
    if (status === undefined) throw new Error('missing tool');
    const handler = createMcpHandler(() => {
      const server = new McpServer({ name: 'shop', version: '0.0.0' });
      server.registerTool(status.name, { description: status.description, inputSchema: z.object({ id: z.string() }) }, input =>
        status.invoke(input, signedIn()),
      );
      return server;
    });
    const client = new Client({ name: 'fixture', version: '0.0.0' });
    await client.connect(
      new StreamableHTTPClientTransport(new URL('http://fixture.local/mcp'), {
        fetch: (url, init) => handler.fetch(new Request(url, init)),
      }),
    );
    try {
      expect(await client.callTool({ name: status.name, arguments: { id: 'gone' } })).toMatchObject({
        isError: true,
        content: [{ type: 'text', text: expect.stringContaining('mcp.refused: NOT_FOUND: Order gone was deleted.') }],
      });
      expect(await client.callTool({ name: status.name, arguments: { id: 'ord_1' } })).toMatchObject({
        structuredContent: { id: 'ord_1', status: 'baking', owner: 'ana' },
      });
    } finally {
      await client.close();
    }
  });

  it('refuses at build time a lazy router, a wrong policy and two tools with one name', () => {
    const context = () => ({ owner: 'ana' });
    expect(() => fromRouter({ feature: 'shop', router: { orders: lazy(() => Promise.resolve({ default: router.orders })) } }, { context })).toThrow(
      'MCP: the router at orders is lazy',
    );
    const wrong = { bad: base.meta({ mcp: { description: 'x', access: 'user', effect: 'destructive' } }).handler(() => 1) };
    expect(() => fromRouter({ feature: 'shop', router: wrong }, { context })).toThrow('Invalid MCP policy at bad');
    const twins = { aB: base.meta({ mcp: read }).handler(() => 1), a: { b: base.meta({ mcp: read }).handler(() => 2) } };
    expect(() => fromRouter({ feature: 'shop', router: twins }, { context })).toThrow('Duplicate MCP tool: shop_a_b');
    // A child mount is owned by its own adapter.
    expect(Object.keys(fromRouter({ feature: 'shop', router }, { context, mountedPaths: [['orders']] }))).toEqual([]);
  });
});
