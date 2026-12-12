import { infra } from '@arki/dot';

/** Takes card payments and gives money back. A stand-in that approves every charge; a real app calls its provider. */
export const payments = infra({
  name: 'payments',
  provides: {
    payments: () => ({
      charge: (email: string, cents: number) => Promise.resolve({ chargeId: `charge-${email}-${cents}` }),
      refund: (email: string, cents: number) => Promise.resolve({ refundId: `refund-${email}-${cents}` }),
    }),
  },
});
