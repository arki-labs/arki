/**
 * Message checks run before any transport sees the mail. Why: a line break in a header lets
 * user input add headers of its own (header injection), and a staging server must never mail
 * a real customer.
 */
import { describe, expect, it } from 'vitest';

import type { MailAttachment, MailMessage } from './types.js';
import { MailInvalidMessage } from './failures.js';
import { checkMessage, redirect } from './message.js';

const base: MailMessage = { from: 'App <hi@app.dev>', to: 'ada@example.com', subject: 'Hi', text: 'Hello' };

const attachment = (overrides: Partial<MailAttachment> = {}): MailAttachment => ({
  filename: 'nine-lamps.epub',
  content: new Uint8Array([1, 2, 3]),
  contentType: 'application/epub+zip',
  ...overrides,
});

describe('checkMessage', () => {
  it('accepts a complete message', () => {
    expect(checkMessage(base)).toBeUndefined();
  });

  it.each([
    ['no recipient', { ...base, to: [] }],
    ['a line break in the subject', { ...base, subject: 'Hi\r\nBcc: victim@example.com' }],
    ['a line break in an address', { ...base, to: 'ada@example.com\nBcc: victim@example.com' }],
    ['a line break in a header value', { ...base, headers: { 'X-Ref': 'a\r\nBcc: victim@example.com' } }],
    ['a reserved header', { ...base, headers: { Bcc: 'victim@example.com' } }],
    ['an empty address', { ...base, cc: [''] }],
    // Postgres cannot store U+0000 (the outbox row would fail with SQLSTATE 22P05), and no mail can carry it.
    ['a NUL character in the text', { ...base, text: 'Hello\u0000' }],
    ['a NUL character in a tag', { ...base, tags: { ref: 'a\u0000b' } }],
    // A lone surrogate is not text: UTF-8 cannot encode it and the outbox's jsonb column refuses it (22P02).
    ['a lone high surrogate in the subject', { ...base, subject: 'Hi \u{D800}' }],
    ['a lone low surrogate in the html', { ...base, html: '<p>\u{DC00}</p>' }],
    ['a lone surrogate in a header name', { ...base, headers: { 'X-\u{D800}': 'v' } }],
    // A file name comes from a title the user typed: a path or a control character must not reach the recipient.
    ['an attachment with an empty filename', { ...base, attachments: [attachment({ filename: ' ' })] }],
    ['an attachment filename with a slash', { ...base, attachments: [attachment({ filename: '../etc/passwd' })] }],
    ['an attachment filename with a backslash', { ...base, attachments: [attachment({ filename: 'a\\b.epub' })] }],
    ['an attachment filename with a line break', { ...base, attachments: [attachment({ filename: 'a\r\nb.epub' })] }],
    ['an attachment filename with a NUL character', { ...base, attachments: [attachment({ filename: 'a\u0000.epub' })] }],
    ['an attachment with an empty contentType', { ...base, attachments: [attachment({ contentType: '' })] }],
    ['an attachment contentType with a line break', { ...base, attachments: [attachment({ contentType: 'text/plain\r\nX: y' })] }],
    // Recipients are usually typed by a user, so a bad one is an outcome to show, never a crash.
  ])('refuses %s with a returned MailInvalidMessage, and never throws', (_case, message) => {
    const refused = checkMessage(message);
    expect(MailInvalidMessage.is(refused)).toBe(true);
    expect(refused).toMatchObject({ code: 'mail.invalid_message', status: 422 });
  });

  it('accepts a real surrogate pair (an emoji) in every field', () => {
    expect(
      checkMessage({ ...base, subject: 'Hi \u{1F600}', text: '\u{1F600}', tags: { mood: '\u{1F600}' } }),
    ).toBeUndefined();
  });

  it('accepts an attachment whose bytes hold NUL: bytes are not text', () => {
    const content = new Uint8Array([0, 80, 75, 3, 4]);
    expect(checkMessage({ ...base, attachments: [attachment({ filename: 'Nine Lamps – ß.epub', content })] })).toBeUndefined();
  });

  it('accepts a message with only a Bcc recipient', () => {
    expect(checkMessage({ ...base, to: [], bcc: 'ops@app.dev' })).toBeUndefined();
  });
});

describe('redirect', () => {
  it('sends to the staging inbox only, and keeps the original To for debugging', () => {
    const redirected = redirect(
      { ...base, to: ['ada@example.com', 'bob@example.com'], cc: 'boss@example.com', bcc: 'audit@example.com' },
      'staging@app.dev',
    );
    expect(redirected.to).toBe('staging@app.dev');
    expect(redirected.cc).toBeUndefined();
    expect(redirected.bcc).toBeUndefined();
    expect(redirected.headers).toEqual({ 'X-Original-To': 'ada@example.com, bob@example.com' });
  });
});
