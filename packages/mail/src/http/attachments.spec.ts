// An attachment that a provider never receives is a lost file the sender believes was sent. These services
// have no local copy, so each request is caught at the HTTP edge and its body checked against the shape the
// provider documents: Resend and Unosend take `{ filename, content, content_type }`, Cloudflare takes
// `{ content, filename, type, disposition }`, all with the bytes as base64.
import { describe, expect, it } from 'vitest';

import { orThrow } from '@arki/failure';

import type { MailMessage, MailTransport } from '../types.js';
import type { FetchFn } from './post-json.js';
import { cloudflare } from './cloudflare.js';
import { resend } from './resend.js';
import { unosend } from './unosend.js';

// "Ma\0n" plus one byte: 0x4D 0x61 0x00 0x6E 0xFF is "TWEAbv8=" in base64, padding included.
const content = new Uint8Array([0x4D, 0x61, 0x00, 0x6E, 0xFF]);
const message: MailMessage = {
  from: 'Strophie <kindle@strophie.dev>',
  to: 'reader@kindle.com',
  subject: 'Nine lamps',
  text: 'Your kept poems are attached.',
  attachments: [{ filename: 'nine-lamps.epub', content, contentType: 'application/epub+zip' }],
};

/** A fake `fetch` that answers `answer` and keeps each JSON body it was sent. */
function capture(answer: unknown) {
  const bodies: unknown[] = [];
  const fetch: FetchFn = (_input, init) => {
    bodies.push(JSON.parse(typeof init?.body === 'string' ? init.body : 'null'));
    return Promise.resolve(Response.json(answer, { status: 200 }));
  };
  return { fetch, bodies };
}

async function bodyOf(make: (fetch: FetchFn) => MailTransport, answer: unknown, sent: MailMessage = message) {
  const { fetch, bodies } = capture(answer);
  orThrow(await make(fetch).send(sent, {}));
  return bodies[0];
}

const cloudflareAnswer = { success: true, errors: [], messages: [], result: { delivered: ['reader@kindle.com'] } };

describe('attachments at the HTTP edge', () => {
  it('Resend gets attachments with base64 content and content_type', async () => {
    const body = await bodyOf(fetch => resend({ apiKey: 're_test', fetch }), { id: 'r1' });
    expect(body).toMatchObject({
      attachments: [{ filename: 'nine-lamps.epub', content: 'TWEAbv8=', content_type: 'application/epub+zip' }],
    });
  });

  it('Unosend gets attachments with base64 content and content_type', async () => {
    const body = await bodyOf(fetch => unosend({ apiKey: 'un_test', fetch }), { id: 'u1' });
    expect(body).toMatchObject({
      attachments: [{ filename: 'nine-lamps.epub', content: 'TWEAbv8=', content_type: 'application/epub+zip' }],
    });
  });

  it('Cloudflare gets attachments with base64 content, type and an attachment disposition', async () => {
    const body = await bodyOf(fetch => cloudflare({ accountId: 'acct-1', apiToken: 'cf', fetch }), cloudflareAnswer);
    expect(body).toMatchObject({
      attachments: [
        { content: 'TWEAbv8=', filename: 'nine-lamps.epub', type: 'application/epub+zip', disposition: 'attachment' },
      ],
    });
  });

  it('a mail without attachments sends no attachments field', async () => {
    const { attachments: _none, ...plain } = message;
    const body = await bodyOf(fetch => resend({ apiKey: 're_test', fetch }), { id: 'r1' }, plain);
    expect(body).not.toHaveProperty('attachments');
  });
});
