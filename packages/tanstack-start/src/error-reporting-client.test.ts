// @vitest-environment jsdom
/**
 * initErrorReportingClient loads the real `@sentry/react` SDK late (after load and an idle moment) and must
 * not lose what fails before that. The SDK sends to a local server through a real DSN, so these
 * tests read the envelopes Sentry itself sends.
 */
import { createServer } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { invariant } from '@arki/failure';

import { captureException } from './error-reporting-bridge.js';
import { initErrorReportingClient } from './error-reporting-client.js';

const envelopes: string[] = [];
const server = createServer((request, response) => {
  let body = '';
  request.on('data', (chunk: Buffer) => (body += chunk.toString('utf8')));
  request.on('end', () => {
    envelopes.push(body);
    response.writeHead(200, { 'access-control-allow-origin': '*' }).end('{}');
  });
});
let dsn = '';

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  invariant(address !== null && typeof address !== 'string', 'The envelope server must have an IP port.');
  dsn = `http://public@127.0.0.1:${String(address.port)}/1`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

async function until(condition: () => boolean, timeoutMs = 4000): Promise<void> {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeoutMs) throw new Error('timed out waiting for Sentry');
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

const sent = (text: string): boolean => envelopes.some((body) => body.includes(text));

describe('initErrorReportingClient', () => {
  // Runs first: once the SDK is on, it stays on for the rest of this file.
  it('without a DSN, sends nothing and never loads the SDK', async () => {
    initErrorReportingClient({ dsn: '  ' });
    // No DSN means no event, so there is no id to show.
    expect(captureException(new Error('no-dsn-error'))).toBeUndefined();
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(envelopes).toHaveLength(0);
  });

  it('sends the errors that happened before the SDK loaded, once it has', async () => {
    initErrorReportingClient({ dsn, environment: 'test', tracesSampleRate: 0 });

    // Both happen in the same task as init, before the SDK can have loaded.
    // The id comes back before the SDK has loaded; the event Sentry sends later carries it.
    const earlyId = captureException(new Error('early-bridge-error'), { tags: { area: 'test' } });
    expect(earlyId).toMatch(/^[0-9a-f]{32}$/);
    globalThis.dispatchEvent(new ErrorEvent('error', { error: new Error('early-uncaught-error'), message: 'early-uncaught-error' }));
    expect(envelopes).toHaveLength(0);

    await until(() => sent('early-bridge-error') && sent('early-uncaught-error'));
    expect(sent(`"event_id":"${String(earlyId)}"`)).toBe(true);

    // After it loads, the bridge goes straight to Sentry.
    // A page shows this id as its reference, so it must be the id of the event Sentry received.
    const lateId = captureException(new Error('late-bridge-error'));
    expect(lateId).toMatch(/^[0-9a-f]{32}$/);
    await until(() => sent('late-bridge-error'));
    expect(sent(`"event_id":"${String(lateId)}"`)).toBe(true);
  });

  // A second click or a page change during an animation makes the browser skip the first view
  // transition and reject its `ready` promise. TanStack Router never catches it, so it reaches the
  // page as an unhandled rejection. Nothing broke (GlitchTip fleet #36), so it must not be sent.
  it('never sends a view transition the browser skipped, but still sends other AbortErrors', async () => {
    const reject = (reason: unknown): void => {
      globalThis.dispatchEvent(new PromiseRejectionEvent('unhandledrejection', { promise: Promise.resolve(), reason }));
    };
    reject(new DOMException('Transition was skipped. New ViewTransition started', 'AbortError'));
    expect(captureException(new DOMException('Skipped ViewTransition due to another transition starting', 'AbortError'))).toBeUndefined();
    // An abort that is not a view transition can be a real bug, so it is still reported.
    reject(new DOMException('fetch-abort-marker: the request was aborted', 'AbortError'));
    // A transition that fails for another reason is not a skip, so it is still reported too.
    reject(new DOMException('transition-state-marker: Transition was aborted because of invalid state', 'InvalidStateError'));

    await until(() => sent('fetch-abort-marker') && sent('transition-state-marker'));
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(sent('Transition was skipped')).toBe(false);
    expect(sent('Skipped ViewTransition')).toBe(false);
  });
});
