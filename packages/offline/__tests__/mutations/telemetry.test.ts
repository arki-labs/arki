import { context, ROOT_CONTEXT, SpanStatusCode, trace } from '@opentelemetry/api';
import type { Context, ContextManager, Span } from '@opentelemetry/api';
import { BasicTracerProvider, InMemorySpanExporter, SimpleSpanProcessor } from '@opentelemetry/sdk-trace-base';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import * as idb from 'idb-keyval';

import { QueueEncodingFailure, QueueStorageUnavailable } from '../../src/mutations/failures.ts';
import { observeEnqueue } from '../../src/mutations/telemetry.ts';

// A browser has no AsyncLocalStorage. This manager keeps the active context while the callback runs, and
// until its promise settles when the callback is asynchronous. Each test here runs one flow at a time.
let activeContext: Context = ROOT_CONTEXT;
const manager: ContextManager = {
  active: () => activeContext,
  with: (next, fn, thisArg, ...args) => {
    const previous = activeContext;
    activeContext = next;
    const restore = () => { activeContext = previous; };
    try {
      const result = fn.apply(thisArg, args);
      if (result instanceof Promise) void result.then(restore, restore);
      else restore();
      return result;
    } catch (error) {
      restore();
      throw error;
    }
  },
  bind: (_next, target) => target,
  enable: () => manager,
  disable: () => manager,
};
const exporter = new InMemorySpanExporter();
const provider = new BasicTracerProvider({ spanProcessors: [new SimpleSpanProcessor(exporter)] });

beforeAll(() => {
  trace.setGlobalTracerProvider(provider);
  context.setGlobalContextManager(manager);
});
afterAll(async () => {
  await provider.shutdown();
  trace.disable();
  context.disable();
});

it('inherits the application context and reports only the canonical failure code', async () => {
  const parent = trace.getTracer('app').startSpan('request');
  const failure = QueueStorageUnavailable({ cause: new Error('private input and storage details') });
  let active: string | undefined;
  const result = await context.with(trace.setSpan(context.active(), parent), () => observeEnqueue(() => {
    active = trace.getActiveSpan()?.spanContext().spanId;
    return Promise.resolve(failure);
  }));
  parent.end();
  expect(result).toBe(failure);
  const span = exporter.getFinishedSpans().find(entry => entry.name === 'offline.queue.enqueue');
  expect(span?.parentSpanContext?.spanId).toBe(parent.spanContext().spanId);
  expect(span?.spanContext().spanId).toBe(active);
  expect(span?.attributes).toEqual({ 'failure.code': failure.code });
  expect(span?.events).toEqual([]);
});

it('marks only a fault as a span error, so expected refusals do not page anyone', async () => {
  // WHY: founder decision 2026-11-05: span status ERROR means a fault (status >= 500). A 4xx refusal is an
  // expected outcome; it keeps failure.code for filtering but leaves the status unset.
  exporter.reset();
  const fault = QueueStorageUnavailable({ cause: new Error('storage down') });
  const refusal = QueueEncodingFailure({ cause: new Error('not serializable') });
  expect(await observeEnqueue(() => Promise.resolve(fault))).toBe(fault);
  expect(await observeEnqueue(() => Promise.resolve(refusal))).toBe(refusal);
  const [faultSpan, refusalSpan] = exporter.getFinishedSpans().filter(entry => entry.name === 'offline.queue.enqueue');
  expect(faultSpan?.status).toEqual({ code: SpanStatusCode.ERROR, message: fault.code });
  expect(refusalSpan?.status).toEqual({ code: SpanStatusCode.UNSET });
  expect(refusalSpan?.attributes).toEqual({ 'failure.code': refusal.code });
});

it('observes rejected asynchronous span reporters without repeating owned work', async () => {
  const base = trace.getTracer('test.reporter').startSpan('base');
  class RejectedSpan extends Promise<void> implements Span {
    spanContext() { return base.spanContext(); }
    isRecording() { return false; }
    setAttribute() { return this; }
    setAttributes() { return this; }
    addEvent() { return this; }
    addLink() { return this; }
    addLinks() { return this; }
    setStatus() { return this; }
    updateName() { return this; }
    // eslint-disable-next-line @typescript-eslint/no-misused-promises -- Exercise a malformed JS reporter returning a rejected promise from a void API.
    end() { return this; }
    // eslint-disable-next-line @typescript-eslint/no-misused-promises -- The foreign Span API is intentionally malformed in this reporter regression.
    recordException() { return this; }
  }
  const rejected = new RejectedSpan((_resolve, reject) => reject(new Error('private reporter refusal')));
  const tracer = trace.getTracer('test.reporter');
  const start = vi.spyOn(tracer, 'startSpan').mockReturnValue(rejected);
  const getTracer = vi.spyOn(trace, 'getTracer').mockReturnValue(tracer);
  let calls = 0;
  const failure = QueueStorageUnavailable();
  try {
    expect(await observeEnqueue(() => { calls++; return Promise.resolve(failure); })).toBe(failure);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(calls).toBe(1);
  } finally {
    getTracer.mockRestore();
    start.mockRestore();
    base.end();
  }
});


// Real IndexedDB in real Chromium. `spy: true` keeps every call real; one test makes one read fail.
vi.mock('idb-keyval', { spy: true });

it('instruments real storage boundaries with safe attributes and application context', async () => {
  const { createQueueStorage } = await import('../../src/mutations/storage.ts');
  await idb.clear();
  const parent = trace.getTracer('app').startSpan('storage-request');
  const storage = createQueueStorage('private storage identity');
  await context.with(trace.setSpan(context.active(), parent), async () => {
    expect(await storage.write([])).toBeUndefined();
    expect(await storage.read()).toEqual([]);
    vi.mocked(idb.get).mockRejectedValueOnce(new Error('private IDB error'));
    expect(QueueStorageUnavailable.is(await createQueueStorage('refused').read())).toBe(true);
  });
  parent.end();
  const spans = exporter.getFinishedSpans().filter(span => span.parentSpanContext?.spanId === parent.spanContext().spanId);
  expect(spans.map(span => span.name)).toEqual(['offline.storage.write', 'offline.storage.read', 'offline.storage.read']);
  expect(spans.map(span => span.attributes)).toEqual([{}, {}, { 'failure.code': QueueStorageUnavailable.code }]);
});
