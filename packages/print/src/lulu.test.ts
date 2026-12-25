/**
 * Live tests against the Lulu sandbox (https://api.sandbox.lulu.com), whose print jobs are never
 * printed. Keys: 1Password vault "AI Agents", item "Lulu Storyjamas" (sandbox client key and secret),
 * exported as LULU_SANDBOX_CLIENT_KEY and LULU_SANDBOX_CLIENT_SECRET. With a key missing, every test
 * here fails with the key's name.
 */
import { describe, expect, it } from 'vitest';

import { isFailure } from '@arki/failure';

import type { PrintAddress } from './types.js';
import { lulu } from './lulu.js';

function liveKey(name: string): string {
  const value = process.env[name];
  if (value === undefined || value.trim() === '') {
    throw new Error(`Missing ${name}: read it from 1Password vault "AI Agents", item "Lulu Storyjamas" (sandbox keys).`);
  }
  return value;
}

function sandbox() {
  return lulu({
    environment: 'sandbox',
    clientKey: liveKey('LULU_SANDBOX_CLIENT_KEY'),
    clientSecret: liveKey('LULU_SANDBOX_CLIENT_SECRET'),
    contactEmail: 'books@example.com',
  });
}

const address: PrintAddress = {
  firstName: 'Ana',
  lastName: 'Pop',
  line1: 'Strada Exemplu 1',
  city: 'Bucuresti',
  postCode: '010011',
  country: 'RO',
  email: 'ana@example.com',
  phone: '+40 712 345 678',
};

/** Lulu's own sample files from its API docs; the sandbox validates them after the job is created. */
const COVER = 'https://www.dropbox.com/s/7bv6mg2tj0h3l0r/lulu_trade_perfect_template.pdf?dl=1&raw=1';
const INTERIOR = 'https://www.dropbox.com/s/r20orb8umqjzav9/lulu_trade_interior_template-32.pdf?dl=1&raw=1';

describe('lulu sandbox', () => {
  it('measures a softcover spread as two trims, the spine and 0.125 in bleed', async () => {
    const client = sandbox();
    const book = client.findProduct({ size: 'square', binding: 'softcover' });
    const cover = await client.coverDimensions(book, 32);
    if (isFailure(cover)) throw new Error(cover.message);
    expect(cover.bleed).toBeCloseTo(3.175, 0);
    expect(cover.spine.width).toBeCloseTo((32 / 444 + 0.06) * 25.4, 1);
    expect(cover.front.x + cover.front.width + cover.bleed).toBeCloseTo(cover.width, 1);
  });

  it('quotes print and shipping to Romania in euros', async () => {
    const client = sandbox();
    const quote = await client.quote({
      product: client.findProduct({ size: 'square', binding: 'hardcover' }),
      pageCount: 32,
      quantity: 1,
      address,
      currency: 'EUR',
    });
    if (isFailure(quote)) throw new Error(quote.message);
    expect(quote.print.isPositive()).toBe(true);
    expect(quote.shippingMethods.length).toBeGreaterThan(0);
    expect(quote.shippingMethods[0]?.price.currency.code).toBe('EUR');
  });

  it('creates a print job, reads it back by id and cancels it', async () => {
    const client = sandbox();
    const reference = `arki-print-test-${Date.now()}`;
    const created = await client.createOrder({
      product: client.findProduct({ size: 'square', binding: 'softcover' }),
      pageCount: 32,
      quantity: 1,
      files: { layout: 'cover-and-interior', coverPdfUrl: COVER, interiorPdfUrl: INTERIOR },
      address,
      reference,
      currency: 'EUR',
      draft: true,
    });
    if (isFailure(created)) throw new Error(created.message);
    expect(created).toMatchObject({ partner: 'lulu', reference, status: 'created' });
    const read = await client.getOrder(created.id);
    if (isFailure(read)) throw new Error(read.message);
    expect(read.reference).toBe(reference);
    const cancelled = await client.cancelOrder(created.id);
    if (isFailure(cancelled)) throw new Error(cancelled.message);
    expect(cancelled.status).toBe('cancelled');
  });
});
