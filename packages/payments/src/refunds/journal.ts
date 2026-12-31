/**
 * Refunds on `@arki/journal`
 *
 * `createRefundsJournal(j, { refunds })` takes the app's journal definitions
 * and the app's `refunds` table. It returns the entity, the events, the
 * commands, and `writes(run)`: plain async functions for `RefundService`.
 *
 * A refund goes: requested (`pending`) → approved or rejected → processing →
 * completed or failed. Every step is one command and one event.
 *
 * Who approved, rejected or requested is command input, not journal metadata:
 * the metadata belongs to the app, and these are columns of the row anyway.
 *
 * When the app erases a person, `forgetRefundUser` empties every one of those
 * three columns that names them. The refund stays: it is a record of money.
 *
 * Event data is plain JSON. Times come from `e.recordedAt`. Commands take
 * amounts as `Money` JSON (`{ amount: '25.50', currency: 'EUR' }`) and check
 * them exactly. `RefundRequestedV2` keeps them in that form; the row holds
 * whole minor units (`*_amount_minor`) beside `currency`.
 *
 * `RefundRequested` is the event written while the amounts were
 * `decimal(10,2)` columns: JS numbers of major units. No command writes it any
 * more; it stays declared so stored refunds still replay. Its reducer rebuilds
 * what the column migration wrote: the two-decimal text the column held,
 * rounded half-even to the currency's minor units.
 */

import type { Instant } from '@arki/date';
import type { CommandRunner, EventDef, JournalDefinitions, RootDb, TransactionSource } from '@arki/journal';
import type { SchemaOutput, StandardSchemaV1 } from '@arki/schema';
import { is } from '@arki/schema';
import type { UserId } from '../core/user-id.js';
import { userIdSchema } from '../core/user-id.js';
import { and, count, eq, inArray, or, sql } from 'drizzle-orm';
import { getTableConfig } from 'drizzle-orm/pg-core';

import { z } from '@arki/contracts';
import { fromDate } from '@arki/date';
import { invariant, isFailure, orThrow } from '@arki/failure';
import { CommandConflict, CommandInvalid, CommandNotFound } from '@arki/journal';
import { Money } from '@arki/money';
import { anyMoneySchema } from '@arki/money/zod';

import type { CoreTables } from '../core/tables.js';
import type { RefundsTables } from './tables.js';
import type { Refund } from './types.js';
import type { JournalWriteFailure } from '../core/journal/support.js';
import { eventTextSchema, eventVarcharSchema, writtenRow } from '../core/journal/support.js';
import { fromStoredNumber, moneyJsonSchema, toMinorColumn } from '../core/money.js';
import { paymentIdSchema } from '../core/primitives.js';
import { refundRejectionReasonSchema } from './contracts.js';
import { RefundCurrencyMismatch } from './failures.js';
import { createRefundId, refundIdSchema, refundReasonValues } from './primitives.js';

type RefundRow = RefundsTables['refunds']['$inferSelect'];

const reasonSchema = z.enum(refundReasonValues);

/** The most minor units an amount column holds exactly: 2^53 - 1, what `toMinorColumn` can return. */
const MAX_COLUMN_MINOR_UNITS = BigInt(Number.MAX_SAFE_INTEGER);

/**
 * An amount a refund command stores: `Money` JSON in whole minor units of its currency (the schema refuses finer
 * digits) and at most 2^53 - 1 minor units either way, so `toMinorColumn` never throws `NumericRangeError`.
 * Its sign is a rule of the command (`journal.invalid`), not of this schema.
 */
const refundMoneySchema = anyMoneySchema().refine(
  amount => amount.abs().toMinorBigInt() <= MAX_COLUMN_MINOR_UNITS,
  'Amount is larger than 9,007,199,254,740,991 minor units',
);

export const requestRefundInputSchema = z.object({
  /** Left out: the command makes a new id */
  refundId: refundIdSchema.optional(),
  /** Kept in the event: no U+0000, no lone surrogate */
  paymentId: paymentIdSchema.refine(id => is(id, eventTextSchema), 'A payment id cannot contain U+0000 or a lone surrogate'),
  /** The two amounts share one currency, which is the refund's */
  originalAmount: refundMoneySchema,
  refundAmount: refundMoneySchema,
  reason: reasonSchema,
  customerNote: eventTextSchema.nullable().optional(),
  internalNotes: eventTextSchema.nullable().optional(),
  requestedBy: userIdSchema,
  /** A JSON string: the column is `text`, and the event keeps it too */
  metadata: eventTextSchema.nullable().optional(),
});

export const approveRefundInputSchema = z.object({
  refundId: refundIdSchema,
  approvedBy: userIdSchema,
  /** The approver's notes. Left out or null: none. */
  notes: eventTextSchema.nullable().optional(),
});

export const rejectRefundInputSchema = z.object({
  refundId: refundIdSchema,
  rejectedBy: userIdSchema,
  /** The customer-facing why. A blank reason says nothing, so it is turned down. */
  rejectionReason: refundRejectionReasonSchema,
});

export const processRefundInputSchema = z.object({ refundId: refundIdSchema });

export const completeRefundInputSchema = z.object({
  refundId: refundIdSchema,
  /** The provider's id of the refund. It is known only when the provider answered. */
  providerRefundId: eventVarcharSchema(255).min(1),
  providerResponse: eventTextSchema.nullable().optional(),
});

export const failRefundInputSchema = z.object({ refundId: refundIdSchema, errorMessage: eventTextSchema });

/** The most refunds one `forgetRefundUser` run changes, in one transaction. */
export const FORGET_REFUND_USER_LIMIT = 500;

export const forgetRefundUserInputSchema = z.object({
  /** The person whose account the app erases. They need not exist any more. */
  userId: userIdSchema,
  /** How many refunds this run changes at most. Run again while `remaining` is above 0. */
  limit: z.number().int().min(1).max(FORGET_REFUND_USER_LIMIT).default(100),
});

export type RequestRefundInput = z.input<typeof requestRefundInputSchema>;
export type ApproveRefundInput = z.input<typeof approveRefundInputSchema>;
export type RejectRefundInput = z.input<typeof rejectRefundInputSchema>;
export type ProcessRefundInput = z.input<typeof processRefundInputSchema>;
export type CompleteRefundInput = z.input<typeof completeRefundInputSchema>;
export type FailRefundInput = z.input<typeof failRefundInputSchema>;
export type ForgetRefundUserInput = z.input<typeof forgetRefundUserInputSchema>;

/**
 * What `RefundService` calls to change a refund. Each function runs one
 * command and returns the row after the write, or the command's canonical
 * schema, rule or transaction failure. An uncertain commit may already be durable.
 */
export type RefundWrites = {
  requestRefund: (
    input: RequestRefundInput,
  ) => Promise<
    Refund | JournalWriteFailure | CommandNotFound | CommandInvalid | ReturnType<typeof RefundCurrencyMismatch>
  >;
  approveRefund: (input: ApproveRefundInput) => Promise<Refund | JournalWriteFailure | CommandNotFound>;
  rejectRefund: (input: RejectRefundInput) => Promise<Refund | JournalWriteFailure | CommandNotFound>;
  processRefund: (input: ProcessRefundInput) => Promise<Refund | JournalWriteFailure | CommandNotFound>;
  completeRefund: (input: CompleteRefundInput) => Promise<Refund | JournalWriteFailure | CommandNotFound>;
  failRefund: (input: FailRefundInput) => Promise<Refund | JournalWriteFailure | CommandNotFound>;
};

const refundRequest = {
  paymentId: paymentIdSchema,
  reason: reasonSchema,
  customerNote: z.string().nullable(),
  internalNotes: z.string().nullable(),
  requestedBy: userIdSchema,
  metadata: z.string().nullable(),
};
const refundRequestedSchema = z.object({
  ...refundRequest,
  originalAmount: z.number(),
  refundAmount: z.number(),
  currency: z.string(),
});
const refundRequestedV2Schema = z.object({
  ...refundRequest,
  originalAmount: moneyJsonSchema,
  refundAmount: moneyJsonSchema,
});
const refundApprovedSchema = z.object({ approvedBy: userIdSchema, notes: z.string().nullable().optional() });
const refundRejectedSchema = z.object({ rejectedBy: userIdSchema, rejectionReason: z.string() });
const refundProcessedSchema = z.object({});
const refundCompletedSchema = z.object({ providerRefundId: z.string(), providerResponse: z.string().nullable() });
const refundFailedSchema = z.object({ errorMessage: z.string() });
const refundUserForgottenSchema = z.object({ userId: userIdSchema });

// The events have names (interfaces over `EventDef`), so the journal's types say `RefundApprovedEvent`
// instead of the event's whole schema type, in declaration files and editor hovers alike.
/** Before minor units: a refund was asked for, its amounts JS numbers of major units. Replay only. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type, @typescript-eslint/consistent-type-definitions
export interface RefundRequestedEvent extends EventDef<'RefundRequested', typeof refundRequestedSchema> {}
/** A refund was asked for. It is `pending`. Both amounts are exact `Money` JSON in the refund's currency. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type, @typescript-eslint/consistent-type-definitions
export interface RefundRequestedV2Event extends EventDef<'RefundRequestedV2', typeof refundRequestedV2Schema> {}
/** A person approved the refund. `notes` is optional: refunds approved before approval notes existed have events without it. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type, @typescript-eslint/consistent-type-definitions
export interface RefundApprovedEvent extends EventDef<'RefundApproved', typeof refundApprovedSchema> {}
/** A person rejected the refund. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type, @typescript-eslint/consistent-type-definitions
export interface RefundRejectedEvent extends EventDef<'RefundRejected', typeof refundRejectedSchema> {}
/** The refund was handed to the provider. The provider's refund id is not known yet. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type, @typescript-eslint/consistent-type-definitions
export interface RefundProcessedEvent extends EventDef<'RefundProcessed', typeof refundProcessedSchema> {}
/** The provider refunded the money. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type, @typescript-eslint/consistent-type-definitions
export interface RefundCompletedEvent extends EventDef<'RefundCompleted', typeof refundCompletedSchema> {}
/** The provider could not refund the money. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type, @typescript-eslint/consistent-type-definitions
export interface RefundFailedEvent extends EventDef<'RefundFailed', typeof refundFailedSchema> {}
/** The app erased a person: each of `requestedBy`, `approvedBy` and `rejectedBy` that named them is now null. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type, @typescript-eslint/consistent-type-definitions
export interface RefundUserForgottenEvent extends EventDef<'RefundUserForgotten', typeof refundUserForgottenSchema> {}

/**
 * The users table the refund's `requestedBy`, `approvedBy` and `rejectedBy` point at: the `userIdRef`
 * given to `createRefundsTables`. A refunds table without that foreign key is a configuration fault,
 * so building the journal fails with `FailureError` (`invariant`).
 */
function userKeyOf(refunds: RefundsTables['refunds']) {
  const key = getTableConfig(refunds)
    .foreignKeys.map(foreignKey => foreignKey.reference())
    .find(reference => reference.columns[0] === refunds.requestedBy);
  const column = key?.foreignColumns[0];
  invariant(key && column, 'the refunds table has no foreign key from requested_by to the users table');
  return { table: key.foreignTable, column };
}

function requireRefund(row: RefundRow | null, refundId: string): RefundRow | CommandNotFound {
  if (!row) {
    return CommandNotFound({ detail: `Refund ${refundId} not found` });
  }

  return row;
}

/** What a `decimal(10,2)` column held for a legacy amount, in minor units of `currency`. */
function legacyMinor(amount: number, currency: string): number {
  return toMinorColumn(fromStoredNumber(Number(amount.toFixed(2)), currency));
}

export function createRefundsJournal<
  Meta extends StandardSchemaV1<unknown, Record<string, unknown>>,
  Tx extends TransactionSource<Tx>,
  AppDb extends RootDb,
>(j: JournalDefinitions<Meta, Tx, AppDb>, tables: Pick<RefundsTables, 'refunds'> & Pick<CoreTables, 'payments'>) {
  const { payments } = tables;
  const users = userKeyOf(tables.refunds);
  /**
   * `CommandNotFound` when no user has `userId`. Otherwise the user's row is locked until the command
   * ends, so it cannot be deleted before the refund points at it (a raw Postgres 23503).
   */
  const missingUser = async (tx: Tx, userId: string) => {
    const [found] = await tx
      .select({ found: sql`1` })
      .from(users.table)
      .where(eq(users.column, userId))
      .for('key share');
    return found ? undefined : CommandNotFound({ detail: `User ${userId} not found` });
  };
  const RefundRequested: RefundRequestedEvent = j.event('RefundRequested', refundRequestedSchema);
  const RefundRequestedV2: RefundRequestedV2Event = j.event('RefundRequestedV2', refundRequestedV2Schema);
  const RefundApproved: RefundApprovedEvent = j.event('RefundApproved', refundApprovedSchema);
  const RefundRejected: RefundRejectedEvent = j.event('RefundRejected', refundRejectedSchema);
  const RefundProcessed: RefundProcessedEvent = j.event('RefundProcessed', refundProcessedSchema);
  const RefundCompleted: RefundCompletedEvent = j.event('RefundCompleted', refundCompletedSchema);
  const RefundFailed: RefundFailedEvent = j.event('RefundFailed', refundFailedSchema);
  const RefundUserForgotten: RefundUserForgottenEvent = j.event('RefundUserForgotten', refundUserForgottenSchema);

  type RequestData = Pick<z.output<typeof RefundRequestedV2.schema>, keyof typeof refundRequest>;
  const requested = (
    data: RequestData,
    originalAmountMinor: number,
    refundAmountMinor: number,
    currency: string,
    at: Instant,
  ) => ({
    paymentId: data.paymentId,
    originalAmountMinor,
    refundAmountMinor,
    currency,
    reason: data.reason,
    status: 'pending' as const,
    providerRefundId: null,
    providerResponse: null,
    requestedBy: data.requestedBy,
    approvedBy: null,
    rejectedBy: null,
    rejectionReason: null,
    approvalNotes: null,
    requestedAt: at,
    approvedAt: null,
    processedAt: null,
    completedAt: null,
    internalNotes: data.internalNotes,
    customerNote: data.customerNote,
    metadata: data.metadata,
    createdAt: at,
    updatedAt: at,
  });

  const refund = j
    .entity('refund', tables.refunds)
    .create(RefundRequested, e =>
      requested(
        e.data,
        legacyMinor(e.data.originalAmount, e.data.currency),
        legacyMinor(e.data.refundAmount, e.data.currency),
        e.data.currency,
        fromDate(e.recordedAt),
      ),
    )
    // The `orThrow` reads fold an event this journal wrote itself, from `Money#toJSON()` after the command's
    // schema accepted the amounts. A fold cannot return a failure; a refusal is a corrupt log (a bug), so it throws.
    .create(RefundRequestedV2, e =>
      requested(
        e.data,
        toMinorColumn(orThrow(Money.fromJSON(e.data.originalAmount))),
        toMinorColumn(orThrow(Money.fromJSON(e.data.refundAmount))),
        e.data.refundAmount.currency,
        fromDate(e.recordedAt),
      ),
    )
    .on(RefundApproved, (_row, e) => ({
      status: 'approved',
      approvedBy: e.data.approvedBy,
      approvalNotes: e.data.notes ?? null,
      approvedAt: fromDate(e.recordedAt),
      updatedAt: fromDate(e.recordedAt),
    }))
    .on(RefundRejected, (_row, e) => ({
      status: 'rejected',
      rejectedBy: e.data.rejectedBy,
      rejectionReason: e.data.rejectionReason,
      updatedAt: fromDate(e.recordedAt),
    }))
    .on(RefundProcessed, (_row, e) => ({ status: 'processing', processedAt: fromDate(e.recordedAt), updatedAt: fromDate(e.recordedAt) }))
    .on(RefundCompleted, (_row, e) => ({
      status: 'completed',
      providerRefundId: e.data.providerRefundId,
      providerResponse: e.data.providerResponse,
      completedAt: fromDate(e.recordedAt),
      updatedAt: fromDate(e.recordedAt),
    }))
    // The row keeps the error the way the service stored it before the journal: a JSON string
    .on(RefundFailed, (_row, e) => ({
      status: 'failed',
      providerResponse: JSON.stringify({ error: e.data.errorMessage }),
      updatedAt: fromDate(e.recordedAt),
    }))
    // Only who changes, not the refund, so `updatedAt` stays. A column naming someone else stays too.
    .on(RefundUserForgotten, (row, e) => ({
      ...(row.requestedBy === e.data.userId && { requestedBy: null }),
      ...(row.approvedBy === e.data.userId && { approvedBy: null }),
      ...(row.rejectedBy === e.data.userId && { rejectedBy: null }),
    }));

  /**
   * The payment row is locked for the rest of the transaction, so two requests for one payment take
   * turns: the second counts the first. Without the lock both could read the same total and together
   * refund more than was paid. A refund that is pending, approved, processing or completed holds money.
   */
  const requestRefund = j.command(
    'requestRefund',
    requestRefundInputSchema,
    { writes: [RefundRequestedV2] },
    async (input, { tx, write }) => {
      const refundId = input.refundId ?? createRefundId();
      if (isFailure(refundId)) return refundId;

      const [payment] = await tx
        .select({ amountMinor: payments.amountMinor, currency: payments.currency })
        .from(payments)
        .where(eq(payments.id, input.paymentId))
        .for('update');
      if (!payment) {
        return CommandNotFound({ detail: `Payment ${input.paymentId} not found` });
      }
      const noRequester = await missingUser(tx, input.requestedBy);
      if (noRequester) return noRequester;
      // The same rule as `RefundService`: a refund pays back the payment's own money
      const paymentCurrency = payment.currency.toUpperCase();
      if (input.refundAmount.currency.code !== paymentCurrency) {
        return RefundCurrencyMismatch({
          paymentId: input.paymentId,
          refundCurrency: input.refundAmount.currency.code,
          paymentCurrency,
        });
      }

      const refundMinor = toMinorColumn(input.refundAmount);
      const [held] = await tx
        .select({ total: sql<string | null>`SUM(${tables.refunds.refundAmountMinor})` })
        .from(tables.refunds)
        .where(
          and(
            eq(tables.refunds.paymentId, input.paymentId),
            eq(tables.refunds.currency, paymentCurrency),
            inArray(tables.refunds.status, ['pending', 'approved', 'processing', 'completed']),
          ),
        );
      const exceedsPayment = Number(held?.total ?? 0) + refundMinor > payment.amountMinor;

      return write(refund, refundId, row => {
        if (row) {
          return CommandConflict({ detail: `Refund ${refundId} already exists` });
        }

        if (!input.refundAmount.hasSameCurrency(input.originalAmount)) {
          return CommandInvalid({
            detail: `Refund currency (${input.refundAmount.currency.code}) differs from the original currency (${input.originalAmount.currency.code})`,
          });
        }

        if (input.refundAmount.gt(input.originalAmount)) {
          return CommandInvalid({
            detail: `Refund amount (${input.refundAmount.toString()}) cannot exceed original amount (${input.originalAmount.toString()})`,
          });
        }

        if (!input.refundAmount.isPositive()) {
          return CommandInvalid({ detail: 'Refund amount must be positive' });
        }

        if (exceedsPayment) {
          return CommandConflict({
            detail: `Refund of ${input.refundAmount.toString()} exceeds what is left of the payment`,
          });
        }

        return [
          RefundRequestedV2({
            paymentId: input.paymentId,
            originalAmount: input.originalAmount.toJSON(),
            refundAmount: input.refundAmount.toJSON(),
            reason: input.reason,
            customerNote: input.customerNote ?? null,
            internalNotes: input.internalNotes ?? null,
            requestedBy: input.requestedBy,
            metadata: input.metadata ?? null,
          }),
        ];
      });
    },
  );

  const approveRefund = j.command(
    'approveRefund',
    approveRefundInputSchema,
    { writes: [RefundApproved] },
    async (input, { tx, write }) => {
      const noApprover = await missingUser(tx, input.approvedBy);
      if (noApprover) return noApprover;

      return write(refund, input.refundId, row => {
        const current = requireRefund(row, input.refundId);
        if (isFailure(current)) return current;

        if (current.status !== 'pending') {
          return CommandConflict({ detail: `Cannot approve refund with status ${current.status}` });
        }

        return [RefundApproved({ approvedBy: input.approvedBy, notes: input.notes ?? null })];
      });
    },
  );

  const rejectRefund = j.command(
    'rejectRefund',
    rejectRefundInputSchema,
    { writes: [RefundRejected] },
    async (input, { tx, write }) => {
      const noRejecter = await missingUser(tx, input.rejectedBy);
      if (noRejecter) return noRejecter;

      return write(refund, input.refundId, row => {
        const current = requireRefund(row, input.refundId);
        if (isFailure(current)) return current;

        if (current.status !== 'pending') {
          return CommandConflict({ detail: `Cannot reject refund with status ${current.status}` });
        }

        return [RefundRejected({ rejectedBy: input.rejectedBy, rejectionReason: input.rejectionReason })];
      });
    },
  );

  const processRefund = j.command(
    'processRefund',
    processRefundInputSchema,
    { writes: [RefundProcessed] },
    (input, { write }) =>
      write(refund, input.refundId, row => {
        const current = requireRefund(row, input.refundId);
        if (isFailure(current)) return current;

        if (current.status !== 'approved') {
          return CommandConflict({
            detail: `Cannot process refund with status ${current.status}. Must be approved first.`,
          });
        }

        return [RefundProcessed({})];
      }),
  );

  const completeRefund = j.command(
    'completeRefund',
    completeRefundInputSchema,
    { writes: [RefundCompleted] },
    (input, { write }) =>
      write(refund, input.refundId, row => {
        const current = requireRefund(row, input.refundId);
        if (isFailure(current)) return current;

        // The provider's webhook and the service both report the same refund: the second changes nothing
        if (current.status === 'completed' && current.providerRefundId === input.providerRefundId) {
          return [];
        }

        if (current.status !== 'processing') {
          return CommandConflict({
            detail: `Cannot complete refund with status ${current.status}. Must be processing first.`,
          });
        }

        return [
          RefundCompleted({
            providerRefundId: input.providerRefundId,
            providerResponse: input.providerResponse ?? null,
          }),
        ];
      }),
  );

  const failRefund = j.command('failRefund', failRefundInputSchema, { writes: [RefundFailed] }, (input, { write }) =>
    write(refund, input.refundId, row => {
      const current = requireRefund(row, input.refundId);
      if (isFailure(current)) return current;

      if (current.status !== 'processing') {
        return CommandConflict({
          detail: `Cannot fail refund with status ${current.status}. Must be processing first.`,
        });
      }

      return [RefundFailed({ errorMessage: input.errorMessage })];
    }),
  );

  /** Refunds that name `userId` in any of the three user columns. */
  const naming = (userId: UserId) =>
    or(
      eq(tables.refunds.requestedBy, userId),
      eq(tables.refunds.approvedBy, userId),
      eq(tables.refunds.rejectedBy, userId),
    );

  /**
   * Empties every user column naming `userId`, on up to `limit` refunds, and answers how many refunds
   * still name them. It does not check the user exists: the app runs it while erasing them. Each
   * refund gets one `RefundUserForgotten`; a refund that names nobody gets nothing.
   */
  const forgetRefundUser = j.command(
    'forgetRefundUser',
    forgetRefundUserInputSchema,
    { writes: [RefundUserForgotten] },
    async (input, { tx, write }) => {
      const rows = await tx
        .select({ id: tables.refunds.id })
        .from(tables.refunds)
        .where(naming(input.userId))
        .orderBy(tables.refunds.id)
        .limit(input.limit);
      for (const { id } of rows) {
        const written = await write(refund, id, row => (row ? [RefundUserForgotten({ userId: input.userId })] : []));
        if (isFailure(written)) return written;
      }
      const [left] = await tx.select({ n: count() }).from(tables.refunds).where(naming(input.userId));
      return { forgotten: rows.length, remaining: left?.n ?? 0 };
    },
  );

  const commands = {
    requestRefund,
    approveRefund,
    rejectRefund,
    processRefund,
    completeRefund,
    failRefund,
    forgetRefundUser,
  };

  return {
    entities: { refund },
    events: {
      RefundRequested,
      RefundRequestedV2,
      RefundApproved,
      RefundRejected,
      RefundProcessed,
      RefundCompleted,
      RefundFailed,
      RefundUserForgotten,
    },
    commands,
    /** `run` is the app's command runner: `context.runCommand` in a request, `ctx.run` inside a command. */
    writes: (run: CommandRunner<SchemaOutput<Meta>, Tx>): RefundWrites => ({
      requestRefund: input => writtenRow(run(commands.requestRefund, input), 'requestRefund'),
      approveRefund: input => writtenRow(run(commands.approveRefund, input), 'approveRefund'),
      rejectRefund: input => writtenRow(run(commands.rejectRefund, input), 'rejectRefund'),
      processRefund: input => writtenRow(run(commands.processRefund, input), 'processRefund'),
      completeRefund: input => writtenRow(run(commands.completeRefund, input), 'completeRefund'),
      failRefund: input => writtenRow(run(commands.failRefund, input), 'failRefund'),
    }),
  };
}
