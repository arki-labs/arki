import { idColumns } from '@arki/db/id';
import type { PgColumn, PgSchema } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { bigint, integer, text, uniqueIndex, varchar } from 'drizzle-orm/pg-core';

import { userIdFactory } from '../core/user-id.js';
import { instant } from '@arki/db/temporal';

import type { RefundReason, RefundStatus } from './primitives.js';
import { paymentIdFactory } from '../core/primitives.js';
import { refundIdFactory, refundReasonValues, refundStatusValues } from './primitives.js';

/** At most one refund of a payment waits for a decision at a time. The database enforces it. */
export const pendingRefundIndexName = 'refunds_one_pending_per_payment_idx';

export type CreateRefundsTablesDeps = {
  schema: PgSchema;
  /** `() => payments.id` from the host app's payments-core tables. */
  paymentIdRef: () => PgColumn;
  /** `() => User.id` from the host app's auth tables. */
  userIdRef: () => PgColumn;
};

/** Builds the tables. `createRefundsTables` returns them under the names declared below. */
function buildRefundsTables({ schema, paymentIdRef, userIdRef }: CreateRefundsTablesDeps) {
  // Re-build FK factories locally so COLUMN_ZOD_SCHEMA tagging matches the host-app's
  // version of these column builders exactly.
  const paymentFk = idColumns(paymentIdFactory).createForeignKeyFactory(paymentIdRef);
  const userFk = idColumns(userIdFactory).createForeignKeyFactory(userIdRef);

  const refundReasonEnum = schema.enum('refund_reason', refundReasonValues);
  const refundStatusEnum = schema.enum('refund_status', refundStatusValues);

  const refunds = schema.table(
    'refunds',
    {
      id: idColumns(refundIdFactory).primaryColumn(),
      paymentId: paymentFk.required('payment_id'),
      /** Whole minor units of `currency`: 2550 is 25.50 EUR, 1500 is 1500 JPY. Read and write through `core/money.ts`. */
      originalAmountMinor: bigint('original_amount_minor', { mode: 'number' }).notNull(),
      refundAmountMinor: bigint('refund_amount_minor', { mode: 'number' }).notNull(),
      currency: varchar('currency', { length: 3 }).default('USD'),
      reason: refundReasonEnum('reason').$type<RefundReason>().notNull(),
      status: refundStatusEnum('status').$type<RefundStatus>().default('pending'),
      providerRefundId: varchar('provider_refund_id', { length: 255 }),
      providerResponse: text('provider_response'),
      /** Null once the app erased the person who asked (`forgetRefundUser`). The refund stays. */
      requestedBy: userFk.optional('requested_by'),
      approvedBy: userFk.optional('approved_by'),
      rejectedBy: userFk.optional('rejected_by'),
      rejectionReason: text('rejection_reason'),
      /** What the approver wrote when approving. Null when they wrote nothing. */
      approvalNotes: text('approval_notes'),
      requestedAt: instant('requested_at').default(sql`now()`),
      approvedAt: instant('approved_at'),
      processedAt: instant('processed_at'),
      completedAt: instant('completed_at'),
      internalNotes: text('internal_notes'),
      customerNote: text('customer_note'),
      metadata: text('metadata'),
      createdAt: instant('created_at').default(sql`now()`),
      updatedAt: instant('updated_at').default(sql`now()`),
      /** Set by `@arki/journal`. 0 means: this row was written before the journal. */
      version: integer('version').notNull().default(0),
    },
    table => [uniqueIndex(pendingRefundIndexName).on(table.paymentId).where(sql`${table.status} = 'pending'`)],
  );

  const refundForeignKeys = idColumns(refundIdFactory).createForeignKeyFactory(() => refunds.id);

  return {
    enums: {
      refundReasonEnum,
      refundStatusEnum,
    },
    refunds,
    foreignKeys: {
      refundForeignKeys,
    },
  };
}

// Each table gets a name (an interface over its Drizzle type), so declaration files, docs and editor
// hovers say the table's name instead of the whole expanded Drizzle type. The type is still built by
// `buildRefundsTables` above; the interfaces only name it.
type BuiltRefundsTables = ReturnType<typeof buildRefundsTables>;
type RefundsTableType = BuiltRefundsTables['refunds'];

/** The `refunds` table. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type, @typescript-eslint/consistent-type-definitions
export interface RefundsTable extends RefundsTableType {}

/** What `createRefundsTables` returns: the enums, the `refunds` table, and its foreign-key factory. */
export type RefundsTables = {
  enums: BuiltRefundsTables['enums'];
  refunds: RefundsTable;
  foreignKeys: BuiltRefundsTables['foreignKeys'];
};

export function createRefundsTables(deps: CreateRefundsTablesDeps): RefundsTables {
  return buildRefundsTables(deps);
}
