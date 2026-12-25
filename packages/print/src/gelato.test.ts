/**
 * Live tests against Gelato. Orders are drafts: Gelato keeps them, never prints and never charges.
 * Key: 1Password vault "AI Agents", item "Gelato Storyjamas", exported as GELATO_API_KEY. With the
 * key missing, every test here fails with its name.
 */
import { describe, expect, it } from 'vitest';

import { isFailure } from '@arki/failure';

import type { PrintAddress } from './types.js';
import { gelato } from './gelato.js';

function liveKey(name: string): string {
  const value = process.env[name];
  if (value === undefined || value.trim() === '') {
    throw new Error(`Missing ${name}: read it from 1Password vault "AI Agents", item "Gelato Storyjamas".`);
  }
  return value;
}

function live() {
  return gelato({ apiKey: liveKey('GELATO_API_KEY') });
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

/** A small public PDF. A draft is not sent to production, so the file is not printed. */
const BOOK_PDF = 'https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf';

describe('gelato', () => {
  it('knows every product id in the table, with page rules a book can meet', async () => {
    const client = live();
    for (const product of client.listProducts()) {
      const rules = await client.pageRules(product);
      if (isFailure(rules)) throw new Error(`${product.id}: ${rules.message}`);
      expect(rules.min).toBeGreaterThan(0);
      expect(rules.max).toBeGreaterThanOrEqual(rules.min);
    }
  });

  it('measures a hardcover spread: back, spine and front side by side inside the file', async () => {
    const client = live();
    const book = client.findProduct({ size: 'square', binding: 'hardcover' });
    const rules = await client.pageRules(book);
    if (isFailure(rules)) throw new Error(rules.message);
    const cover = await client.coverDimensions(book, rules.min);
    if (isFailure(cover)) throw new Error(cover.message);
    expect(cover.spine.x).toBeGreaterThanOrEqual(cover.back.x + cover.back.width);
    expect(cover.front.x).toBeGreaterThanOrEqual(cover.spine.x + cover.spine.width);
    expect(cover.front.x + cover.front.width).toBeLessThanOrEqual(cover.width);
  });

  it('quotes print and shipping to Romania in euros', async () => {
    const client = live();
    const book = client.findProduct({ size: 'portrait', binding: 'softcover' });
    const rules = await client.pageRules(book);
    if (isFailure(rules)) throw new Error(rules.message);
    const quote = await client.quote({ product: book, pageCount: rules.min, quantity: 1, address, currency: 'EUR' });
    if (isFailure(quote)) throw new Error(quote.message);
    expect(quote.print.isPositive()).toBe(true);
    expect(quote.shippingMethods.length).toBeGreaterThan(0);
  });

  it('creates a draft order, reads it back by id and cancels it', async () => {
    const client = live();
    const book = client.findProduct({ size: 'square', binding: 'softcover' });
    const rules = await client.pageRules(book);
    if (isFailure(rules)) throw new Error(rules.message);
    const reference = `arki-print-test-${Date.now()}`;
    const created = await client.createOrder({
      product: book,
      pageCount: rules.min,
      quantity: 1,
      files: { layout: 'single-pdf', bookPdfUrl: BOOK_PDF },
      address,
      reference,
      currency: 'EUR',
      draft: true,
    });
    if (isFailure(created)) throw new Error(created.message);
    expect(created).toMatchObject({ partner: 'gelato', reference, status: 'created' });
    const read = await client.getOrder(created.id);
    if (isFailure(read)) throw new Error(read.message);
    expect(read.reference).toBe(reference);
    const cancelled = await client.cancelOrder(created.id);
    if (isFailure(cancelled)) throw new Error(cancelled.message);
    expect(cancelled.status).toBe('cancelled');
  });
});
