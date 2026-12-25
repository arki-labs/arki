/**
 * Templates are typed by one Standard Schema. Why it matters: a mail sent with the wrong data
 * goes to a real person and cannot be taken back, so wrong data must not compile, and data the
 * schema refuses must come back as a result before anything is sent.
 */
import { type } from 'arktype';
import * as v from 'valibot';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { z } from 'zod';

import type { StandardSchemaV1 } from '@arki/schema';
import { ValidatorDefect } from '@arki/failure';

import { MailInvalidInput } from './failures.js';
import { defineTemplate, renderTemplate } from './template.js';

const welcome = defineTemplate({
  name: 'welcome',
  input: z.object({ name: z.string(), trialDays: z.number().default(14) }),
  subject: data => `Welcome, ${data.name}`,
  text: data => `Your trial lasts ${data.trialDays} days.`,
  html: data => `<p>Your trial lasts <b>${data.trialDays}</b> days.</p>`,
});

describe('types flow from the schema', () => {
  it('callers pass the schema input; renderers get its output with defaults applied', async () => {
    expectTypeOf(welcome.name).toEqualTypeOf<'welcome'>();
    // @ts-expect-error -- `name` is required
    expect(MailInvalidInput.is(await renderTemplate(welcome, { trialDays: 3 }))).toBe(true);
    // @ts-expect-error -- `trialDays` must be a number
    expect(MailInvalidInput.is(await renderTemplate(welcome, { name: 'Ada', trialDays: '3' }))).toBe(true);

    const rendered = await renderTemplate(welcome, { name: 'Ada' });
    expect(rendered).toEqual({
      subject: 'Welcome, Ada',
      text: 'Your trial lasts 14 days.',
      html: '<p>Your trial lasts <b>14</b> days.</p>',
    });
  });
});

describe('any Standard Schema drives a template', () => {
  const handwritten: StandardSchemaV1<{ code: string }, { code: string }> = {
    '~standard': {
      version: 1,
      vendor: 'handwritten',
      validate: value =>
        typeof value === 'object' && value !== null && 'code' in value && typeof value.code === 'string'
          ? { value: { code: value.code } }
          : { issues: [{ message: 'code is required' }] },
    },
  };
  const schemas = {
    handwritten,
    zod: z.object({ code: z.string() }),
    valibot: v.object({ code: v.string() }),
    arktype: type({ code: 'string' }),
  };

  for (const [vendor, schema] of Object.entries(schemas)) {
    it(`${vendor}: renders good input and returns MailInvalidInput for bad input`, async () => {
      const signIn = defineTemplate({
        name: 'sign-in-code',
        input: schema,
        subject: () => 'Your code',
        text: data => `Code: ${data.code}`,
      });
      await expect(renderTemplate(signIn, { code: '123456' })).resolves.toMatchObject({ text: 'Code: 123456' });
      // @ts-expect-error -- a number where the schema wants a string: refused at compile time and at run time
      const bad = await renderTemplate(signIn, { code: 7 });
      if (!MailInvalidInput.is(bad)) throw new Error('expected MailInvalidInput');
      expect(bad.data.issues.length).toBeGreaterThan(0);
      // Plain keys only, so the failure survives JSON (a queue, a log) and `revive`.
      expect(bad.data.issues.every(issue => issue.path.every(key => typeof key !== 'object'))).toBe(true);
    });
  }
});

describe('validation', () => {
  it('awaits async schemas and keeps the issue path', async () => {
    const asyncSchema = z
      .object({ user: z.object({ email: z.email() }) })
      .refine(value => Promise.resolve(value.user.email !== ''));
    const verify = defineTemplate({
      name: 'verify',
      input: asyncSchema,
      subject: () => 'Verify',
      text: data => data.user.email,
    });
    const result = await renderTemplate(verify, { user: { email: 'not-an-email' } });
    if (!MailInvalidInput.is(result)) throw new Error('expected MailInvalidInput');
    expect(result.data.issues[0]?.path).toEqual(['user', 'email']);
  });

  it('a schema that throws returns a validator defect, distinct from invalid input', async () => {
    const broken: StandardSchemaV1<{ id: string }> = {
      '~standard': {
        version: 1,
        vendor: 'broken',
        validate: () => {
          throw new Error('validator crashed');
        },
      },
    };
    const template = defineTemplate({ name: 'broken', input: broken, subject: () => 's', text: () => 't' });
    expect(ValidatorDefect.is(await renderTemplate(template, { id: 'x' }))).toBe(true);
  });
});

describe('headers from the input', () => {
  it('gives each mail its own header, over the template defaults', async () => {
    const digest = defineTemplate({
      name: 'digest',
      input: z.object({ unsubscribeUrl: z.url() }),
      subject: () => 'Your digest',
      text: () => 'New items.',
      headers: data => ({ 'List-Unsubscribe': `<${data.unsubscribeUrl}>` }),
      defaults: { headers: { 'List-Unsubscribe': '<https://app.dev/default>', 'X-Kind': 'digest' } },
    });
    const ada = await renderTemplate(digest, { unsubscribeUrl: 'https://app.dev/u/ada' });
    const bob = await renderTemplate(digest, { unsubscribeUrl: 'https://app.dev/u/bob' });
    expect(ada).toMatchObject({ headers: { 'List-Unsubscribe': '<https://app.dev/u/ada>', 'X-Kind': 'digest' } });
    expect(bob).toMatchObject({ headers: { 'List-Unsubscribe': '<https://app.dev/u/bob>', 'X-Kind': 'digest' } });
  });
});
