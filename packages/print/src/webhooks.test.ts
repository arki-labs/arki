/**
 * Webhooks are how an app learns a book shipped. These run the real clients on payloads shaped as
 * each partner documents them, with webhook secrets the app itself configures (no partner key needed).
 */
import { describe, expect, it } from 'vitest';

import { isFailure } from '@arki/failure';

import { PrintUnexpectedAnswer, PrintWebhookUnverified } from './failures.js';
import { gelato } from './gelato.js';
import { lulu } from './lulu.js';
import { hmacSha256, toBase64, toHex } from './signature.js';

const LULU_SECRET = 'lulu-client-secret-for-webhook-tests';

/** A `PRINT_JOB_STATUS_CHANGED` body: Lulu sends the print job, as in its "Shipping Notification" example. */
const luluShipped = JSON.stringify({
  topic: 'PRINT_JOB_STATUS_CHANGED',
  data: {
    id: 42_776,
    external_id: 'order-123',
    status: { name: 'SHIPPED', message: 'All line-items were shipped', changed: '2024-04-10T09:28:34.870842Z' },
    line_items: [
      {
        id: 57_999,
        status: {
          name: 'SHIPPED',
          messages: {
            tracking_id: '3d4a53da-cc42-44c2-b47b-c3da8fa37491_1',
            tracking_urls: ['https://api.sandbox.lulu.com/printer-wannabe-tracking/3d4a53da-cc42-44c2-b47b-c3da8fa37491_1'],
            carrier_name: 'Carrier',
          },
        },
      },
    ],
  },
});

function luluClient() {
  return lulu({ environment: 'sandbox', clientKey: 'unused', clientSecret: LULU_SECRET, contactEmail: 'books@example.com' });
}

describe('lulu webhooks', () => {
  it('accepts a body signed with the client secret, hex or base64', async () => {
    const digest = await hmacSha256(LULU_SECRET, luluShipped);
    for (const signature of [toHex(digest), toHex(digest).toUpperCase(), toBase64(digest)]) {
      const verified = await luluClient().verifyWebhook({
        headers: new Headers({ 'Lulu-HMAC-SHA256': signature }),
        body: luluShipped,
      });
      expect(verified).toBe(true);
    }
  });

  it('refuses a body changed after signing, and a body with no signature', async () => {
    const digest = await hmacSha256(LULU_SECRET, luluShipped);
    const changed = await luluClient().verifyWebhook({
      headers: new Headers({ 'Lulu-HMAC-SHA256': toHex(digest) }),
      body: luluShipped.replace('SHIPPED', 'CANCELED'),
    });
    expect(PrintWebhookUnverified.is(changed) && changed.data.reason).toBe('mismatch');
    const unsigned = await luluClient().verifyWebhook({ headers: new Headers(), body: luluShipped });
    expect(PrintWebhookUnverified.is(unsigned) && unsigned.data.reason).toBe('missing');
  });

  it('reads a shipped print job as shipped, with its tracking', () => {
    const update = luluClient().parseWebhook(luluShipped);
    if (isFailure(update)) throw new Error(update.message);
    expect(update).toEqual({
      partner: 'lulu',
      event: 'PRINT_JOB_STATUS_CHANGED',
      id: '42776',
      reference: 'order-123',
      status: 'shipped',
      partnerStatus: 'SHIPPED',
      tracking: [
        {
          code: '3d4a53da-cc42-44c2-b47b-c3da8fa37491_1',
          url: 'https://api.sandbox.lulu.com/printer-wannabe-tracking/3d4a53da-cc42-44c2-b47b-c3da8fa37491_1',
          carrier: 'Carrier',
        },
      ],
    });
  });

  it('maps every Lulu status an app must act on', () => {
    const cases = {
      UNPAID: 'created',
      PRODUCTION_DELAYED: 'created',
      IN_PRODUCTION: 'in_production',
      DELIVERED: 'delivered',
      CANCELED: 'cancelled',
      REJECTED: 'failed',
      ERROR: 'failed',
    } as const;
    for (const [name, status] of Object.entries(cases)) {
      const update = luluClient().parseWebhook(luluShipped.replaceAll('"SHIPPED"', `"${name}"`));
      expect(isFailure(update) ? update.code : update.status).toBe(status);
    }
  });

  it('refuses a status it does not know instead of guessing', () => {
    const update = luluClient().parseWebhook(luluShipped.replaceAll('"SHIPPED"', '"LOST_IN_SPACE"'));
    expect(PrintUnexpectedAnswer.is(update)).toBe(true);
  });
});

const GELATO_HEADER = 'x-webhook-secret';
const GELATO_SECRET = 'gelato-webhook-secret-for-tests';

function gelatoClient() {
  return gelato({ apiKey: 'unused', webhook: { header: GELATO_HEADER, secret: GELATO_SECRET } });
}

/** `order_status_updated` as Gelato documents it: order status plus each item's fulfilments. */
const gelatoShipped = JSON.stringify({
  id: 'os_5e5680dc9f3d4',
  event: 'order_status_updated',
  orderId: 'a6a1f9cd-2c5d-4b84-b5c2-0b0c0c2a2b11',
  storeId: null,
  orderReferenceId: 'order-123',
  fulfillmentStatus: 'shipped',
  items: [
    {
      itemReferenceId: 'order-123',
      fulfillmentStatus: 'shipped',
      fulfillments: [
        { trackingCode: '1Z999AA10123456784', trackingUrl: 'https://track.example/1Z999AA10123456784', shipmentMethodName: 'DHL' },
      ],
    },
  ],
});

describe('gelato webhooks', () => {
  it('accepts the configured secret header and refuses any other', async () => {
    const good = await gelatoClient().verifyWebhook({
      headers: new Headers({ [GELATO_HEADER]: GELATO_SECRET }),
      body: gelatoShipped,
    });
    expect(good).toBe(true);
    const wrong = await gelatoClient().verifyWebhook({
      headers: new Headers({ [GELATO_HEADER]: `${GELATO_SECRET}x` }),
      body: gelatoShipped,
    });
    expect(PrintWebhookUnverified.is(wrong) && wrong.data.reason).toBe('mismatch');
    const missing = await gelatoClient().verifyWebhook({ headers: new Headers(), body: gelatoShipped });
    expect(PrintWebhookUnverified.is(missing) && missing.data.reason).toBe('missing');
  });

  it('reads a shipped order with its tracking', () => {
    const update = gelatoClient().parseWebhook(gelatoShipped);
    if (isFailure(update)) throw new Error(update.message);
    expect(update).toEqual({
      partner: 'gelato',
      event: 'order_status_updated',
      id: 'a6a1f9cd-2c5d-4b84-b5c2-0b0c0c2a2b11',
      reference: 'order-123',
      status: 'shipped',
      partnerStatus: 'shipped',
      tracking: [
        { code: '1Z999AA10123456784', url: 'https://track.example/1Z999AA10123456784', carrier: 'DHL' },
      ],
    });
  });

  it('reads a tracking-code event as shipped', () => {
    const update = gelatoClient().parseWebhook(
      JSON.stringify({
        event: 'order_item_tracking_code_updated',
        orderId: 'a6a1f9cd',
        orderReferenceId: 'order-123',
        itemReferenceId: 'order-123',
        trackingCode: 'TRACK1',
        trackingUrl: 'https://track.example/TRACK1',
        shipmentMethodName: 'UPS',
      }),
    );
    if (isFailure(update)) throw new Error(update.message);
    expect(update.status).toBe('shipped');
    expect(update.tracking).toEqual([{ code: 'TRACK1', url: 'https://track.example/TRACK1', carrier: 'UPS' }]);
  });

  it('maps every Gelato status an app must act on', () => {
    const cases = {
      created: 'created',
      passed: 'in_production',
      printed: 'in_production',
      in_transit: 'shipped',
      delivered: 'delivered',
      canceled: 'cancelled',
      failed: 'failed',
      returned: 'failed',
    } as const;
    for (const [name, status] of Object.entries(cases)) {
      const update = gelatoClient().parseWebhook(gelatoShipped.replaceAll('"shipped"', `"${name}"`));
      expect(isFailure(update) ? update.code : update.status).toBe(status);
    }
  });

  it('refuses an event or status it does not know', () => {
    expect(PrintUnexpectedAnswer.is(gelatoClient().parseWebhook(gelatoShipped.replace('order_status_updated', 'store_product_created')))).toBe(true);
    expect(PrintUnexpectedAnswer.is(gelatoClient().parseWebhook(gelatoShipped.replaceAll('"shipped"', '"teleported"')))).toBe(true);
    expect(PrintUnexpectedAnswer.is(gelatoClient().parseWebhook('not json'))).toBe(true);
  });
});
