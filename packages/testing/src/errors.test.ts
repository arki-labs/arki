/**
 * Every code is checked through a real call of the public API: the same conditions throw, and the
 * error carries the code, a remediation, and its old base class.
 */
import { createServer } from 'node:http';

import { trace } from '@opentelemetry/api';
import { describe, expect, it } from 'vitest';

import { containsFacts, cosine, createJudge, rubric, scoreMatch, UnscorableError } from './ai/index.js';
import { serveWorker } from './e2e/server.js';
import type { TestingErrorCode } from './errors.js';
import {
  assertArrayEmpty,
  assertArrayLength,
  assertArrayNotEmpty,
  assertArraySorted,
  assertContainsId,
  assertDeepPartialMatch,
  assertErrorThrown,
  assertMatchesSchema,
  assertNoError,
  assertNotContainsId,
  assertOneOf,
  assertPaginationValid,
  assertTimestampRecent,
  assertTimestamps,
  assertUpdatedAfterCreated,
  createPerformanceTracker,
  measurePerformance,
  TESTING_ERROR_CODES,
  TestingError,
  TestingTypeError,
} from './index.js';
import { captureSpans } from './otel.js';
import { mailbox } from './services/mailpit.js';
import { defineStack, service } from './stack/index.js';
import { z } from 'zod';

const C = TESTING_ERROR_CODES;

/** The error `run` threw (sync or async). Fails when it threw nothing. */
async function caught(run: () => unknown): Promise<unknown> {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new Error('expected a throw');
}

async function expectCoded(run: () => unknown, code: TestingErrorCode, base: 'error' | 'type' = 'error') {
  const error = await caught(run);
  expect(error).toBeInstanceOf(base === 'type' ? TestingTypeError : TestingError);
  expect(error).toMatchObject({ code });
  expect(error).toHaveProperty('remediation', expect.stringMatching(/\S/));
  expect(error).toHaveProperty('message', expect.stringMatching(new RegExp(`^${code}: `)));
  return error;
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const boom = () => Promise.reject(new Error('boom'));

describe('assertion codes', () => {
  it('wrongType: a value of the wrong type or shape', async () => {
    await expectCoded(() => assertPaginationValid(null), C.wrongType);
    const page = await expectCoded(() => assertPaginationValid({ items: 'x' }), C.wrongType, 'type');
    expect(page).toBeInstanceOf(TypeError);
    await expectCoded(() => assertPaginationValid({ items: [] }, { total: 0 }), C.wrongType, 'type');
    await expectCoded(() => assertTimestampRecent('today'), C.wrongType, 'type');
    await expectCoded(() => assertTimestamps(null), C.wrongType);
    await expectCoded(() => assertTimestamps({ createdAt: 1, updatedAt: new Date() }), C.wrongType, 'type');
    await expectCoded(() => assertTimestamps({ createdAt: new Date(), updatedAt: 1 }), C.wrongType, 'type');
  });

  it('valueMismatch: a value that is not the expected one', async () => {
    await expectCoded(() => assertPaginationValid({ items: [] }, { itemsCount: 1 }), C.valueMismatch);
    await expectCoded(() => assertPaginationValid({ items: [], total: 1 }, { total: 2 }), C.valueMismatch);
    await expectCoded(() => assertPaginationValid({ items: [], hasMore: true }, { hasMore: false }), C.valueMismatch);
    await expectCoded(() => assertContainsId([{ id: 'a' }], 'b'), C.valueMismatch);
    await expectCoded(() => assertNotContainsId([{ id: 'a' }], 'a'), C.valueMismatch);
    await expectCoded(() => assertArrayLength([], 1), C.valueMismatch);
    await expectCoded(() => assertArrayNotEmpty([]), C.valueMismatch);
    await expectCoded(() => assertArrayEmpty([1]), C.valueMismatch);
    await expectCoded(() => assertDeepPartialMatch({}, { a: 1 }), C.valueMismatch);
    await expectCoded(() => assertDeepPartialMatch({ a: 1 }, { a: null }), C.valueMismatch);
    await expectCoded(() => assertDeepPartialMatch({ a: 1 }, { a: 2 }), C.valueMismatch);
    await expectCoded(() => assertOneOf('c', ['a', 'b']), C.valueMismatch);
  });

  it('wrongOrder, notRecent and unsortable', async () => {
    await expectCoded(() => assertArraySorted([{ k: 2 }, { k: 1 }], 'k'), C.wrongOrder);
    await expectCoded(() => assertArraySorted([{ k: 1 }, { k: 2 }], 'k', 'desc'), C.wrongOrder);
    await expectCoded(
      () => assertUpdatedAfterCreated({ createdAt: new Date(2), updatedAt: new Date(1) }),
      C.wrongOrder,
    );
    await expectCoded(() => assertTimestampRecent(new Date(0)), C.notRecent);
    await expectCoded(() => assertArraySorted<{ k: unknown }>([{ k: 1 }, { k: 'a' }], 'k'), C.unsortable, 'type');
  });

  it('schemaMismatch: a value that fails its Standard Schema', async () => {
    await expectCoded(() => assertMatchesSchema(1, z.string()), C.schemaMismatch);
    await expectCoded(() => assertPaginationValid({ items: [1] }, { itemSchema: z.string() }), C.schemaMismatch);
  });

  it('notThrown, wrongErrorMessage and unexpectedThrow', async () => {
    await expectCoded(() => assertErrorThrown(() => Promise.resolve('fine')), C.notThrown);
    await expectCoded(() => assertErrorThrown(boom, 'bang'), C.wrongErrorMessage);
    await expectCoded(() => assertErrorThrown(boom, /bang/), C.wrongErrorMessage);
    const error = await expectCoded(() => assertNoError(boom), C.unexpectedThrow);
    expect(error).toHaveProperty('cause', expect.objectContaining({ message: 'boom' }));
  });
});

describe('measurement codes', () => {
  it('tooSlow: an operation over its maxMs', async () => {
    await expectCoded(() => measurePerformance('slow', () => sleep(30), { maxMs: 1, logResult: false }), C.tooSlow);
    await expectCoded(() => createPerformanceTracker().measure('slow', () => sleep(30), { maxMs: 1 }), C.tooSlow);
  });

  it('spanNotUnique: named finds no span or several', async () => {
    using spans = captureSpans();
    await expectCoded(() => spans.named('none'), C.spanNotUnique);
    trace.getTracer('errors.test').startSpan('twice').end();
    trace.getTracer('errors.test').startSpan('twice').end();
    await expectCoded(() => spans.named('twice'), C.spanNotUnique);
  });
});

describe('ai codes', () => {
  it('judgeRequired: a judge scorer with no judge', async () => {
    await expectCoded(() => scoreMatch('x', rubric('is polite')), C.judgeRequired);
  });

  it('unscorable: a scorer that could not score is an UnscorableError with its code', async () => {
    const error = await expectCoded(() => scoreMatch('', containsFacts([])), C.unscorable);
    expect(error).toBeInstanceOf(UnscorableError);
    expect(error).toHaveProperty('name', 'UnscorableError');
  });

  it('vectorLengthMismatch and ollamaNotRunning', async () => {
    await expectCoded(() => cosine([1], [1, 2]), C.vectorLengthMismatch);
    await expectCoded(() => createJudge({ url: 'http://127.0.0.1:1', model: 'm', timeoutMs: 1000 }), C.ollamaNotRunning);
  });
});

describe('stack, server and mail codes', () => {
  const probe = service<null>({
    name: 'probe',
    scope: 'run',
    start: () => Promise.resolve({ value: null, stop: () => Promise.resolve() }),
  });

  it('stackValueMissing: a manifest without a run value for a service', async () => {
    const stack = defineStack({ services: { probe }, env: () => ({}) });
    await expectCoded(() => stack.attach({ runId: 'r', run: {} }).worker(0), C.stackValueMissing);
  });

  it('serverNotReady: a server that never answers', async () => {
    const running = await defineStack({ services: { probe }, env: () => ({}) }).start({ runId: 'errors' });
    try {
      await expectCoded(
        () =>
          serveWorker({
            stack: running,
            workerIndex: 0,
            serve: { command: ['node', '-e', 'process.exit(1)'], cwd: process.cwd(), readyPath: '/' },
            use: () => Promise.resolve(),
          }),
        C.serverNotReady,
      );
    } finally {
      await running.stop();
    }
  });

  it('mailpitRequestFailed: an error status or a body that is not Mailpit', async () => {
    const server = createServer((request, response) => {
      if (request.url?.startsWith('/api/v1/search') === true) {
        response.writeHead(200, { 'content-type': 'application/json' }).end('{"messages":"maintenance"}');
      } else {
        response.writeHead(500).end();
      }
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address();
    const url = address !== null && typeof address === 'object' ? `http://127.0.0.1:${address.port}` : '';
    try {
      await expectCoded(() => mailbox(url).all(), C.mailpitRequestFailed);
      await expectCoded(() => mailbox(url).all('a@app.test'), C.mailpitRequestFailed);
      await expectCoded(() => mailbox(url).clear(), C.mailpitRequestFailed);
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  });
});
