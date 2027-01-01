/** Every plain mistake carries a stable code, read through a real call. */
import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { isFailure, UnexpectedDefect } from '@arki/failure';
import { withJsonSchema } from '@arki/schema';

import { route } from '../contract.js';
import { HTTP_ERROR_CODES, HttpConfigError, HttpTypeError } from '../error.js';
import { toOpenApi } from '../openapi.js';
import { fetchAllowedHosts } from '../public-fetch.js';
import { hmac, verifyWebhook } from '../webhooks.js';

const native = globalThis.crypto;
const body = new TextEncoder().encode('payload');
const scheme = () => hmac({ secrets: ['secret'], header: 'x-signature' });
const signed = () =>
  new Request('https://test/hook', {
    method: 'POST',
    body,
    headers: { 'x-signature': createHmac('sha256', 'secret').update(body).digest('hex') },
  });

/** The coded error a webhook call reports: thrown, or the `cause` of the `UnexpectedDefect` it returns. */
function coded(result: unknown): unknown {
  return isFailure(result) && UnexpectedDefect.is(result) ? result.cause : result;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('http error codes', () => {
  it('a broken Web Crypto is a coded TypeError', async () => {
    vi.stubGlobal('crypto', {
      subtle: {
        importKey: native.subtle.importKey.bind(native.subtle),
        sign: () => Promise.resolve(new ArrayBuffer(1)),
      },
    });
    const error = coded(await scheme().sign(body));
    expect(error).toBeInstanceOf(HttpTypeError);
    expect(error).toBeInstanceOf(TypeError);
    expect(error).toMatchObject({ code: HTTP_ERROR_CODES.invalidWebCrypto });
  });

  it('a webhook option out of range is a coded TypeError', async () => {
    const fromSign = coded(await scheme().sign(body, { timestamp: 1.5 }));
    expect(fromSign).toBeInstanceOf(HttpTypeError);
    expect(fromSign).toMatchObject({ code: HTTP_ERROR_CODES.invalidWebhookOption });
    const fromStep = coded(await verifyWebhook({ scheme: scheme(), maxBodyBytes: -1 })({ req: signed() }));
    expect(fromStep).toBeInstanceOf(TypeError);
    expect(fromStep).toMatchObject({ code: HTTP_ERROR_CODES.invalidWebhookOption });
  });

  it('a custom scheme result without a valid shape is a coded TypeError', async () => {
    const subject = scheme();
    vi.spyOn(subject, 'verify').mockResolvedValue({ id: 'delivery', timestamp: -1, body });
    const error = coded(await verifyWebhook({ scheme: subject })({ req: signed() }));
    expect(error).toBeInstanceOf(HttpTypeError);
    expect(error).toMatchObject({ code: HTTP_ERROR_CODES.invalidWebhookResult });
  });

  it('FETCH_ALLOW_HOSTS in production is a coded configuration error', () => {
    let error: unknown;
    try {
      fetchAllowedHosts({ FETCH_ALLOW_HOSTS: '127.0.0.1:4567', NODE_ENV: 'production' });
    } catch (error_) {
      error = error_;
    }
    expect(error).toBeInstanceOf(HttpConfigError);
    expect(error).toMatchObject({ code: HTTP_ERROR_CODES.allowHostsInProduction });
  });

  it('a JSON Schema that is not plain JSON is a coded TypeError', () => {
    const lossy = withJsonSchema(z.string(), { type: 'string', default: Number.NaN });
    const contract = route.post('/lossy', { id: 'lossy', body: lossy });
    let error: unknown;
    try {
      toOpenApi([contract], { title: 'lossy', version: '1.0.0' });
    } catch (error_) {
      error = error_;
    }
    expect(error).toBeInstanceOf(HttpTypeError);
    expect(error).toMatchObject({ code: HTTP_ERROR_CODES.noJsonSchema });
  });
});
