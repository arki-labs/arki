/**
 * What a client decides before it calls a partner: which books exist, which page counts pass, and
 * which inputs are refused. A refused input must never cost a partner call, so these run offline
 * on real clients.
 */
import { describe, expect, it } from 'vitest';

import { InvalidInput } from '@arki/failure';

import type { CreateOrderInput, PrintAddress } from './types.js';
import { PrintPageCountUnsupported } from './failures.js';
import { gelato } from './gelato.js';
import { lulu } from './lulu.js';
import { bookBindings, bookSizes } from './types.js';

/** Any call that reaches the network fails the test: these checks must happen first. */
const noNetwork: typeof globalThis.fetch = () => Promise.reject(new Error('this test must not reach a partner'));

const sandbox = lulu({
  environment: 'sandbox',
  clientKey: 'unused',
  clientSecret: 'unused',
  contactEmail: 'books@example.com',
  fetch: noNetwork,
});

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

describe('products', () => {
  it('both partners print every size in soft and hard cover', () => {
    for (const client of [sandbox, gelato({ apiKey: 'unused', fetch: noNetwork })]) {
      const products = client.listProducts();
      expect(products).toHaveLength(bookSizes.length * bookBindings.length);
      for (const size of bookSizes) {
        for (const binding of bookBindings) {
          expect(products).toContainEqual(client.findProduct({ size, binding }));
        }
      }
    }
  });

  it('names Lulu books by their dotted pod_package_id and measures them in millimetres', () => {
    const book = sandbox.findProduct({ size: 'landscape', binding: 'hardcover' });
    expect(book.id).toBe('1100X0850.FC.PRE.CW.080CW444.MXX');
    expect(book.trim).toEqual({ width: 279.4, height: 215.9 });
    expect(book.bleed).toBeCloseTo(3.175);
    expect(book.fileLayout).toBe('cover-and-interior');
  });

  it('tells a renderer that Gelato prints from one PDF', () => {
    expect(gelato({ apiKey: 'unused' }).findProduct({ size: 'square', binding: 'softcover' }).fileLayout).toBe('single-pdf');
  });
});

describe('lulu page rules', () => {
  it('follows the spec sheet: softcover from 32, hardcover from 24, landscape softcover up to 250', async () => {
    expect(await sandbox.pageRules(sandbox.findProduct({ size: 'square', binding: 'softcover' }))).toEqual({
      min: 32,
      max: 800,
      multiple: 2,
    });
    expect(await sandbox.pageRules(sandbox.findProduct({ size: 'square', binding: 'hardcover' }))).toEqual({
      min: 24,
      max: 334,
      multiple: 2,
    });
    const landscape = await sandbox.pageRules(sandbox.findProduct({ size: 'landscape', binding: 'softcover' }));
    expect(landscape.max).toBe(250);
  });

  it('refuses a page count below the minimum, or odd, before calling Lulu', async () => {
    const book = sandbox.findProduct({ size: 'portrait', binding: 'softcover' });
    for (const pageCount of [24, 33]) {
      const quote = await sandbox.quote({ product: book, pageCount, quantity: 1, address, currency: 'EUR' });
      expect(PrintPageCountUnsupported.is(quote) && quote.data).toMatchObject({ pageCount, min: 32, multiple: 2 });
    }
  });

  it('refuses a Gelato product: a product belongs to one partner', async () => {
    const gelatoBook = gelato({ apiKey: 'unused' }).findProduct({ size: 'square', binding: 'hardcover' });
    await expect(sandbox.pageRules(gelatoBook)).rejects.toThrow('is not a Lulu product');
  });
});

describe('input checks', () => {
  const order: CreateOrderInput = {
    product: sandbox.findProduct({ size: 'square', binding: 'hardcover' }),
    pageCount: 32,
    quantity: 1,
    files: {
      layout: 'cover-and-interior',
      coverPdfUrl: 'https://files.example.com/cover.pdf',
      interiorPdfUrl: 'https://files.example.com/interior.pdf',
    },
    address,
    reference: 'order-1',
    currency: 'EUR',
  };

  it('refuses a bad address, country or currency before calling the partner', async () => {
    const cases: CreateOrderInput[] = [
      { ...order, address: { ...address, country: 'Romania' } },
      { ...order, address: { ...address, email: 'not-an-email' } },
      { ...order, address: { ...address, phone: '12' } },
      { ...order, currency: 'euro' },
      { ...order, quantity: 0 },
    ];
    for (const input of cases) expect(InvalidInput.is(await sandbox.createOrder(input))).toBe(true);
  });

  it('refuses a file URL the partner cannot download', async () => {
    const result = await sandbox.createOrder({
      ...order,
      files: { ...order.files, layout: 'cover-and-interior', coverPdfUrl: 'http://files.example.com/cover.pdf', interiorPdfUrl: 'file:///book.pdf' },
    });
    expect(InvalidInput.is(result)).toBe(true);
  });

  it('throws on files in the other partner\'s layout and on a production draft: both are caller bugs', async () => {
    await expect(sandbox.createOrder({ ...order, files: { layout: 'single-pdf', bookPdfUrl: 'https://files.example.com/book.pdf' } })).rejects.toThrow(
      'cover PDF and an interior PDF',
    );
    const production = lulu({ environment: 'production', clientKey: 'k', clientSecret: 's', contactEmail: 'b@example.com', fetch: noNetwork });
    await expect(production.createOrder({ ...order, draft: true })).rejects.toThrow('only on the sandbox');
  });
});
