import { infra } from '@arki/dot';

/** One email. */
export type Email = { readonly to: string; readonly subject: string; readonly text: string };

/** Sends email. A stand-in that keeps what it sent; a real app calls its mail provider here. */
export const mailer = infra({
  name: 'mailer',
  provides: {
    mailer: () => {
      const sent: Email[] = [];
      return {
        send: (email: Email) => {
          sent.push(email);
          return Promise.resolve();
        },
        sent: (): readonly Email[] => sent,
      };
    },
  },
});
