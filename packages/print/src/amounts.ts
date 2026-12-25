/** Partner prices into `Money`. Partners send decimals as JSON numbers or strings; neither is a float to compute with. */
import { z } from 'zod';

import { isMoneyFailure, Money } from '@arki/money';

import type { PrintPartner } from './types.js';
import { PrintUnexpectedAnswer } from './failures.js';

/** A decimal amount as a partner sends it: `12.5` or `"12.50"`. */
export const amountSchema = z.union([z.number().finite(), z.string().regex(/^-?\d+(\.\d+)?$/)]);

/**
 * `amount` in `currency`, exactly as written (no rounding). A JSON number is read through its
 * shortest decimal text, which is the text the partner sent.
 */
export function partnerMoney(
  call: { readonly partner: PrintPartner; readonly operation: string },
  amount: z.output<typeof amountSchema>,
  currency: string,
) {
  const result = Money.parse(`${String(amount)} ${currency}`);
  if (isMoneyFailure(result)) {
    return PrintUnexpectedAnswer({
      partner: call.partner,
      operation: call.operation,
      detail: `amount ${String(amount)} ${currency}: ${result.message}`,
    });
  }
  return result;
}
