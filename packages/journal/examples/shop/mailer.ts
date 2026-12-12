import { z } from 'zod';

/** One email to send. The provider sends a given `idempotencyKey` once, however often it is asked. */
export const Mail = z.object({ template: z.string(), orderId: z.string(), idempotencyKey: z.string() });

/** Sends email through the mail provider's HTTP API. */
export const mailer = {
  async send(mail: z.input<typeof Mail>) {
    const response = await fetch('https://mail.example.com/v1/send', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': mail.idempotencyKey },
      body: JSON.stringify(Mail.parse(mail)),
    });
    if (!response.ok) throw new Error(`mail provider answered ${response.status}`);
  },
};

export type Mailer = typeof mailer;
