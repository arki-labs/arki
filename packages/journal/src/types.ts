import type { AnyRelations } from 'drizzle-orm';
import type { AnyPgColumn, PgAsyncDatabase, PgQueryResultHKT, PgTableWithColumns } from 'drizzle-orm/pg-core';

import type { Failure, SchemaFailure } from '@arki/failure';
import type { Backoff } from '@arki/resilience';
import type { SchemaInput, SchemaOutput, StandardSchemaV1 } from '@arki/schema';

import type { EventLog } from './event-log.js';
import type { JobKind } from './pg.js';
import type { EffectRetention } from './retention.js';
import type { StepPhase } from './workflow/states.js';

/**
 * A function type whose parameters are checked bivariantly.
 *
 * TypeScript only relaxes parameter variance for method signatures. Reading
 * the method back out of an object type keeps that relaxation on a plain
 * function type. This is how a registry can hold handlers written for one
 * event type under a common `Recorded` parameter without a cast.
 */
export type BivariantFn<Args extends unknown[], R> = { bivarianceHack(...args: Args): R }['bivarianceHack'];

type AnyDb = PgAsyncDatabase<PgQueryResultHKT, AnyRelations>;

/** A key's longest id, and whether the key column or the journal's own `entity_id` column sets it. */
export type KeyLimit = { readonly max: number; readonly source: 'column' | 'journal' };

/**
 * The Drizzle surface the journal needs. Structural: a Drizzle database and a
 * Drizzle transaction both fit. The journal never touches `db.query`, so the
 * app's relations do not matter here.
 */
export type DbHandle = {
  readonly select: AnyDb['select'];
  readonly insert: AnyDb['insert'];
  readonly update: AnyDb['update'];
  readonly delete: AnyDb['delete'];
  readonly execute: AnyDb['execute'];
  transaction<T>(run: (tx: DbHandle) => Promise<T>): Promise<T>;
};

/**
 * The root database only. A Drizzle transaction has `rollback()`, so it does
 * not fit. `drain` and `worker` need this: inside a transaction their claim
 * would be a savepoint and handlers would run before the outer commit.
 * The property's type is the compile error a transaction gets: it names law 5.
 */
export type RootDb = DbHandle & {
  readonly rollback?: 'journal law 5: drain and worker take the root database, never a transaction';
};

/**
 * A database or transaction whose nested transactions have type `Tx`. The
 * app's Drizzle transaction type fits `TransactionSource<itself>`: a savepoint has
 * the same type as its parent. The root database fits `TransactionSource<AppTx>`.
 * `DbHandle` fits `TransactionSource<DbHandle>`, which is the default everywhere.
 */
export type TransactionSource<Tx> = { transaction<T>(run: (tx: Tx) => Promise<T>): Promise<T> } & DbHandle;

/** A column that can hold an entity's key: a non-null string column. */
export type KeyColumn = AnyPgColumn<{ data: string; notNull: true }>;
export type VersionColumn = AnyPgColumn<{ data: number; notNull: true }>;

/**
 * A Drizzle table qualifies as an entity table when it has an integer
 * `version` and a string key column. The key column is `id` unless the entity
 * names another one. Every other column is the app's business.
 */
export type EntityTable = PgTableWithColumns<{
  name: string;
  schema: string | undefined;
  dialect: 'pg';
  columns: {
    version: VersionColumn;
  };
}>;

/** An entity table whose key column is called `id`. The default for `j.entity(kind, table)`. */
export type IdTable = PgTableWithColumns<{
  name: string;
  schema: string | undefined;
  dialect: 'pg';
  columns: {
    id: KeyColumn;
    version: VersionColumn;
  };
}>;

/** The property names of the columns of `Tbl` that can hold the key: non-null string columns. */
export type KeyName<Tbl extends EntityTable> = string &
  {
    [K in keyof Tbl['_']['columns']]: Tbl['_']['columns'][K] extends KeyColumn ? K : never;
  }[keyof Tbl['_']['columns']];

/** `true` when `T` is a union of two or more members. */
type IsUnion<T, U = T> = T extends unknown ? ([U] extends [T] ? false : true) : never;
/**
 * `Key` when it is one property name, `never` for a union. A union key would make
 * `ReducerValues` omit every member, so a reducer could leave required columns unset.
 */
export type SingleKey<Key extends string> = IsUnion<Key> extends true ? never : Key;

/** The current state of one entity. A plain Drizzle select row. */
export type Row<Tbl extends EntityTable> = Tbl['$inferSelect'];
/** What reducers return. The library sets the key column and `version`. */
export type ReducerValues<Tbl extends EntityTable, Key extends string = 'id'> = Omit<
  Tbl['$inferInsert'],
  Key | 'version'
>;
/** The key type of an entity table, as the key column declares it. */
export type EntityId<Tbl extends EntityTable, Key extends string = 'id'> = Extract<
  Row<Tbl>[Key & keyof Row<Tbl>],
  string
>;
/**
 * A row rebuilt in memory from events: a reducer result plus the key column
 * and `version`. Columns a reducer leaves out are absent here even when the
 * database would fill them with a default.
 */
export type ReducerRow<Tbl extends EntityTable, Key extends string = 'id'> = ReducerValues<Tbl, Key> &
  Readonly<Record<Key, EntityId<Tbl, Key>>> & { readonly version: number };

/**
 * A value as `deepFreeze` leaves it: arrays and plain objects are read-only all the way down.
 * A function, a `Date`, a `Map`, a `Set`, a `RegExp` and binary data keep their own type,
 * because `deepFreeze` does not reach inside them.
 */
export type Frozen<T> = T extends (...args: never[]) => unknown
  ? T
  : T extends Date | ReadonlyMap<unknown, unknown> | ReadonlySet<unknown> | RegExp | ArrayBuffer | ArrayBufferView
    ? T
    : T extends readonly unknown[]
      ? // A plain array as `readonly T[]`, a tuple position by position. The split keeps recursive types (`z.json()`) finite.
        number extends T['length']
        ? readonly Frozen<T[number]>[]
        : { readonly [I in keyof T]: Frozen<T[I]> }
      : T extends object
        ? { readonly [P in keyof T]: Frozen<T[P]> }
        : T;

/** A validated event that has not been written yet. */
export type Pending<T extends string = string, Data = unknown> = {
  readonly type: T;
  readonly data: Data;
};

/** What the log adds to a pending event when it is written. `Id` is the entity's key type. */
export type RecordedStamp<Meta = unknown, Id extends string = string> = {
  readonly seq: number;
  readonly id: string;
  readonly kind: string;
  readonly entityId: Id;
  readonly version: number;
  readonly meta: Meta;
  readonly recordedAt: Date;
  /** The `cmd_` id of the command run that wrote it. Null for a bare `journal.write`, and on rows older than the column. */
  readonly commandId: string | null;
  /** The seq of the event whose effect ran the command that wrote it. Null outside an effect, and on rows older than the column. */
  readonly causeSeq: number | null;
  /** Shared by every event of one chain. Null only on rows older than the column. */
  readonly correlationId: string | null;
  /** When `forget` rewrote `data` to the event's erased form. Null if it never did. */
  readonly erasedAt: Date | null;
};

/**
 * Where a write comes from. The library fills it: a command run stamps its own id, an
 * effect's `ctx.run` passes the event it is for, a root `run` may be seeded with a
 * correlation id from the request. A bare `journal.write` has no command and no cause.
 */
export type Trace = {
  readonly commandId: string | null;
  readonly causeSeq: number | null;
  readonly correlationId: string;
};

/**
 * What reducers and handlers receive: the event as stored in the log. It is frozen at runtime
 * (`deepFreeze`), so its `data` and `meta` are read-only all the way down: copy before you change.
 */
export type Recorded<T extends string = string, Data = unknown, Meta = unknown, Id extends string = string> = Pending<
  T,
  Frozen<Data>
> &
  RecordedStamp<Readonly<Meta>, Id>;

/**
 * An event definition. Calling it validates the data and returns a pending
 * event. `type` and `schema` are read by the entity builder and by replay.
 */
export type EventDef<T extends string, S extends StandardSchemaV1> = BivariantFn<
  [data: SchemaInput<S>],
  Pending<T, SchemaOutput<S>> | SchemaFailure
> & {
  readonly type: T;
  readonly schema: S;
  /**
   * The event's erased form, for `forget`: the same data with the personal parts
   * removed. It must still fit `schema`. Absent on an event that holds no personal data.
   * A method signature, so every `EventDef` is an `AnyEventDef`; see `BivariantFn`.
   */
  erased?(data: SchemaOutput<S>): SchemaInput<S>;
  /**
   * The schema version new events are stored at: one more than the number of upcasters.
   * Rows record it in `schema_version`; a row at an older version is upcast on read.
   */
  readonly version: number;
  /** Lifts stored data one version up. `upcasters[0]` takes version 1 to 2. Empty for most events. */
  readonly upcasters: readonly Upcaster[];
};

/**
 * One step of an event's history: the schema its data had at one version, and how to
 * lift that data to the next. Replay parses with `from` first, so `up` sees valid old data.
 * `up` is a method signature, so a typed step is an `Upcaster`; see `BivariantFn`.
 */
export type Upcaster = {
  readonly from: StandardSchemaV1;
  up(data: unknown): unknown;
};

/** Typed upcaster steps: each `up` receives the output of its own `from`. */
export type UpcasterSteps<U extends readonly StandardSchemaV1[]> = {
  readonly [K in keyof U]: { readonly from: U[K]; readonly up: (data: SchemaOutput<U[K]>) => unknown };
};

/** The third argument of `j.event`. */
export type EventOptions<S extends StandardSchemaV1, U extends readonly StandardSchemaV1[] = readonly []> = {
  /** See `EventDef.erased`. */
  readonly erased?: (data: SchemaOutput<S>) => SchemaInput<S>;
  /**
   * Older shapes of this event, oldest first: `{ from: schemaV1, up: v1 => v2 }`, then
   * `{ from: schemaV2, up: v2 => v3 }`. The last step's result must fit the current schema.
   * Append a step when the event's data changes incompatibly; never edit or remove one.
   */
  readonly upcasters?: UpcasterSteps<U>;
};
export type AnyEventDef = EventDef<string, StandardSchemaV1>;

/** The pending form of one or more event definitions. Distributes over unions. */
export type PendingOf<D> = D extends AnyEventDef ? Pending<D['type'], SchemaOutput<D['schema']>> : never;
/** The recorded form of one or more event definitions. */
export type RecordedOf<D, Meta, Id extends string = string> = Frozen<PendingOf<D>> & RecordedStamp<Readonly<Meta>, Id>;

/**
 * What an `.on` reducer returns: the columns that changed. `null` deletes the
 * row. A key set to `undefined` means "unchanged".
 */
export type Patch<Tbl extends EntityTable, Key extends string = 'id'> = Partial<ReducerValues<Tbl, Key>>;

/** A create reducer receives no row. It builds the first row from the event. */
export type CreateReducer<Tbl extends EntityTable, Meta, Key extends string = 'id'> = BivariantFn<
  [event: Recorded<string, unknown, Meta>],
  Frozen<ReducerValues<Tbl, Key>>
>;
/**
 * An `.on` reducer may receive a row loaded from the table or a row rebuilt in
 * memory by an earlier reducer in the same write or replay. Both are
 * `ReducerRow` at runtime; the union is here because TypeScript cannot relate a
 * generic select row to the insert shape.
 */
export type OnReducer<Tbl extends EntityTable, Meta, Key extends string = 'id'> = BivariantFn<
  [row: Row<Tbl> | ReducerRow<Tbl, Key>, event: Recorded<string, unknown, Meta>],
  Frozen<Patch<Tbl, Key>> | null
>;
/** The reducers declared for one event type. Both may be set: the fold picks by state. */
export type Reducers<Tbl extends EntityTable, Meta, Key extends string = 'id'> = {
  readonly create?: CreateReducer<Tbl, Meta, Key>;
  readonly on?: OnReducer<Tbl, Meta, Key>;
};

/**
 * Whether and where an entity's events are kept. `'stored'`: every write appends its events to
 * `journal_events`, and replay, verify, repair, forget, rerun, async projections and taps
 * work. `'transient'`: the events exist only inside the write (inline projections, the
 * write's result) and in the effect jobs they queue; nothing reads them back later.
 * An `EventLog`: the events go to that log. One that joins the transaction is written with
 * the row; one that cannot is forwarded: a `forward` job appends them after the commit.
 */
export type EventStorage = 'stored' | 'transient' | EventLog;

/** An entity: a kind, its table and key column, and the events and reducers declared so far. */
export type EntityDef<
  K extends string,
  Tbl extends EntityTable,
  E extends AnyEventDef,
  Meta,
  Key extends string = 'id',
  Storage extends EventStorage = EventStorage,
> = {
  readonly kind: K;
  readonly table: Tbl;
  /** The property name of the key column on the table and its rows. */
  readonly key: Key;
  /** The key column. Lock-and-load, update and delete filter on it. */
  readonly keyColumn: KeyColumn;
  /** Whether the key column is a `uuid`, decided once when the entity is defined. Such ids must be canonical. */
  readonly uuidKey: boolean;
  /** The longest id the key holds, in code points, decided once when the entity is defined. */
  readonly keyLimit: KeyLimit;
  /** Resolved once when the entity is defined: the entity's own setting, else the journal's default. */
  readonly eventStorage: Storage;
  readonly events: ReadonlyMap<string, AnyEventDef>;
  readonly reducers: ReadonlyMap<string, Reducers<Tbl, Meta, Key>>;
  /** Phantom: the union of event definitions this entity accepts. Never set at runtime. */
  readonly $events?: E;
};
/**
 * What a history verb (`replay`, `verify`, `repair`, `forget`, `adopt`, `copyLog`) asks of an
 * entity's type: nothing, unless it says `events: 'transient'`. Such an entity keeps no events,
 * so the verb has nothing to read, and the call does not compile. The message is the type.
 */
export type KeepsHistory<Storage extends EventStorage> = [Storage] extends ['transient']
  ? { readonly eventStorage: "stored: a transient entity keeps no events, so this verb has nothing to read" }
  : unknown;
export type AnyEntity<Meta = unknown> = EntityDef<string, EntityTable, AnyEventDef, Meta, string>;

/** The event definitions an entity accepts, read from its phantom `$events`. */
export type EventsOf<E> = E extends { readonly $events?: infer D } ? Extract<NonNullable<D>, AnyEventDef> : never;
/** The key type of one or more entities, read from their table and key. */
export type EntityIdOf<E> = E extends {
  readonly table: infer Tbl extends EntityTable;
  readonly key: infer Key extends string;
}
  ? EntityId<Tbl, Key>
  : never;

/** Keys are event types; each handler sees the event typed for that key. */
export type ProjectionHandlers<E, Meta, Tx = DbHandle> = {
  readonly [D in EventsOf<E> as D['type']]?: BivariantFn<[tx: Tx, event: RecordedOf<D, Meta, EntityIdOf<E>>], unknown>;
};
/**
 * An effect handler also gets one value for each of the effect's needs `N`, under the need's name. `Context` is what
 * else it sees: `EffectContext` for every effect an app writes.
 */
export type EffectHandlers<
  E,
  Meta,
  AppDb = RootDb,
  N extends Needs = NoNeeds,
  Context extends EffectContext<AppDb> = EffectContext<AppDb>,
> = {
  readonly [D in EventsOf<E> as D['type']]?: BivariantFn<
    [event: RecordedOf<D, Meta, EntityIdOf<E>>, ctx: Context & Needed<N>],
    unknown
  >;
};

/** Inline handler. Runs inside the write's transaction. */
export type Projection<Meta = unknown, Tx = DbHandle> = {
  readonly name: string;
  readonly entities: readonly AnyEntity<Meta>[];
  readonly types: ReadonlySet<string>;
  /**
   * `inline`: runs inside the write's transaction, so the read model is exact. `async`: the
   * worker applies it later, in batches, with a cursor in `journal_cursors` committed in the
   * same transaction as the handlers; exactly once for database writes, eventually consistent.
   */
  readonly lane: 'inline' | 'async';
  readonly run: BivariantFn<[tx: Tx, event: Recorded<string, unknown, Meta>], Promise<void>>;
};

/** The fourth argument of `j.projection`. */
export type ProjectionOptions = { readonly lane?: 'inline' | 'async' };

/**
 * `ctx.accept` of a command or an effect: marks one refusal that this handler's `write` or
 * `run` returned as handled, so the handler may still return a success. Check the value
 * first, then accept it: `if (OutOfStock.is(r)) { accept(r); ... }`. One call clears one
 * return of that very value. It commits nothing by itself: a returned failure still rolls back.
 * A value the handler never received, a second call for one return, a call after the
 * handler finished, or a value that is not a failure throws `INVALID_ACCEPT`.
 */
export type AcceptFailure = (failure: Failure) => void;

/**
 * What an effect handler sees. `db` is the root database that was given to `drain` or `worker`: the same object.
 * An effect only reaches out (mail, push, webhooks, outside APIs), so it has no `run`: a command that follows an event
 * is a `j.task` or a `j.workflow` with `startOn`, which checkpoints each step and can undo it.
 */
export type EffectContext<AppDb = RootDb> = {
  readonly jobId: string;
  /** 1 on the first try of this job, 2 on the next, and so on. The number of the attempt row this worker holds open. */
  readonly attempt: number;
  readonly signal: AbortSignal;
  readonly db: AppDb;
};

declare const needType: unique symbol;
/**
 * A marker for one thing an effect needs, such as a mailer. `need<Mailer>()` makes one.
 * It holds the type only. The real value comes later: from `services` in `j.compose`,
 * or from the services of the Dot feature that lists the effect.
 */
export type Need<T> = { readonly [needType]?: T };
/** The needs of one effect, by the name its handlers read them under. */
export type Needs = Readonly<Record<string, Need<unknown>>>;
export type NoNeeds = Readonly<Record<never, Need<unknown>>>;
/** What the handlers get for the needs `N`: one value per name. */
export type Needed<N extends Needs> = { readonly [K in keyof N]: N[K] extends Need<infer T> ? T : never };
/** Real services by name, as an app or a Dot feature hands them over. */
export type Services = Readonly<Record<string, unknown>>;
/** Names one effect or one tap. Effect names and tap names are two separate sets. */
export type HandlerRef = {
  readonly kind: 'effect' | 'tap';
  readonly name: string;
  /**
   * Set only when `workflow.step` asks: the `name@version` of one registered workflow. Each workflow
   * gets the services of the feature that declared it, so a need name may mean two services.
   */
  readonly workflow?: string;
};
/**
 * The services of each effect and tap, given where they run instead of where the journal
 * is composed: `j.compose({ ..., services: 'worker' })`, then `journal.worker(db, { services })`.
 * One function, so each handler can get its own services: two Dot features may use one need
 * name for two different services.
 */
export type HandlerServices = (handler: HandlerRef) => Services;

type UnionToIntersection<U> = (U extends unknown ? (member: U) => void : never) extends (all: infer I) => void
  ? I
  : never;
/** The needs of each effect in a union. An effect that needs nothing adds nothing. */
type DeclaredNeeds<E> = E extends { readonly needs: infer N extends Needs }
  ? keyof N extends never
    ? never
    : N
  : never;
/**
 * Every need of every effect in a list, as one object of services. Two effects that
 * use the same name get the same service. `unknown` when no effect needs anything.
 */
export type ServicesFor<E extends readonly { readonly needs: Needs }[]> = UnionToIntersection<
  Needed<DeclaredNeeds<E[number]>>
>;

/** Async handler. Runs after commit, at least once. */
/**
 * When an effect's jobs run. `priority`: higher first among due jobs; strict, so a
 * steady stream of high-priority jobs can starve lower ones. `delaySeconds`: due that
 * long after the write's transaction started (`now()` in Postgres). `runAt`: due at the
 * time the event names, from the app's clock. `retry`: the backoff between tries.
 * Retries keep their priority.
 */
export type EffectSchedule<Meta = unknown> = {
  /**
   * An integer within 32 bits, or a function of the event that gives one, so each job can have its own. Bivariant,
   * like the method signatures below, so an effect of one meta type is still an `Effect<unknown>`.
   */
  readonly priority?: number | BivariantFn<[event: Recorded<string, unknown, Meta>], number>;
  readonly delaySeconds?: number;
  /**
   * When a failed job runs again, and how long it waits first: a `backoff` from
   * `@arki/resilience` (re-exported here). A job the backoff stops is dead. A handler that
   * returns a failure dies at once, unless the backoff's `while` accepts that failure. Default:
   * `backoff.exponential({ base: 1000, max: 300_000, jitter: 0.25 }).upTo(7)`, so 8 tries.
   */
  readonly retry?: Backoff;
  /**
   * How long this effect's finished jobs are kept in the archive, overriding the journal's `retention`
   * for this effect only. `{ completed: false }` keeps no record of its successes.
   */
  readonly retention?: EffectRetention;
  /** A method signature, so an effect of one meta type is still an `Effect<unknown>`; see `BivariantFn`. */
  runAt?(event: Recorded<string, unknown, Meta>): Date;
  /**
   * Jobs are made only for the events where this returns true. Default: every event of the effect's types.
   * A method signature, like `runAt`.
   */
  when?(event: Recorded<string, unknown, Meta>): boolean;
};

export type Effect<Meta = unknown, AppDb = RootDb, N extends Needs = NoNeeds> = {
  readonly name: string;
  readonly entities: readonly AnyEntity<Meta>[];
  readonly types: ReadonlySet<string>;
  /** What the handlers need on top of `EffectContext`. Empty for an effect that already has its services. */
  readonly needs: N;
  readonly schedule: EffectSchedule<Meta>;
  /** The same effect with this schedule. `j.effect('mail', order, handlers).withSchedule({ priority: 5 })`. */
  withSchedule(schedule: EffectSchedule<Meta>): Effect<Meta, AppDb, N>;
  /** Resolves with what the handler returned. A returned failure (`@arki/failure`) fails the job. */
  readonly run: BivariantFn<
    [event: Recorded<string, unknown, Meta>, ctx: EffectContext<AppDb> & Needed<N>],
    Promise<unknown>
  >;
  /**
   * Only `workflow.step` has it. It is the same effect with each registered workflow's services read from
   * `servicesOf(name@version)`, instead of one flat set shared by every workflow.
   *
   * @internal
   */
  readonly bindPerWorkflow?: (servicesOf: (workflow: string) => Services) => Effect<Meta, AppDb>;
};

export type EntityInfo = { readonly kind: string; readonly table: string; readonly events: readonly string[] };

/** What a tap handler gets: the root database, plus its needs. No `run`: a tap may not issue commands. */
export type TapContext<AppDb = RootDb> = { readonly db: AppDb };

export type TapHandlers<E, Meta, AppDb = RootDb, N extends Needs = NoNeeds> = {
  readonly [D in EventsOf<E> as D['type']]?: BivariantFn<
    [event: RecordedOf<D, Meta, EntityIdOf<E>>, ctx: TapContext<AppDb> & Needed<N>],
    unknown
  >;
};

/**
 * A tap: in-process, after commit, lossy. No job row, no retry, no ordering promise across
 * entities. It fires in every process whose worker listens on the wake channel, from the
 * seq range the commit announced. For a live page, a cache, a metric. Never for work that
 * must happen: that is an effect.
 */
export type Tap<Meta = unknown, AppDb = RootDb, N extends Needs = NoNeeds> = {
  readonly name: string;
  readonly entities: readonly AnyEntity<Meta>[];
  readonly types: ReadonlySet<string>;
  readonly needs: N;
  readonly run: BivariantFn<
    [event: Recorded<string, unknown, Meta>, ctx: TapContext<AppDb> & Needed<N>],
    Promise<void>
  >;
};

/** Stops listening. May be async. */
export type Unlisten = () => void | Promise<void>;
/**
 * How a worker hears the wake channel. The app wires its own client: for `pg`, a dedicated
 * client that runs `LISTEN <channel>` and calls `onMessage(payload)` on each notification
 * (`listenOnPool` from `@arki/db/pg`); for PGlite, `client.listen(channel, onMessage)`. Start it
 * before `worker.start()` resolves work you care about: `LISTEN` only hears what is sent after
 * it ran, and the worker still polls. A listener that cannot start returns its failure.
 */
export type WakeListener<ListenFailure extends Failure = Failure> = (
  onMessage: (payload: string) => void,
) => Unlisten | ListenFailure | Promise<Unlisten | ListenFailure>;

/**
 * `start()` resolves to the listener's failure (`ListenFailure`, inferred from `listen`) when it could
 * not start; the worker then stays stopped and a later `start()` tries again. A listener that throws
 * leaves it stopped too. `wake()` runs a drain pass now instead of at the next poll. It does nothing
 * unless the worker is running.
 */
export type JournalWorker<ListenFailure extends Failure = Failure> = {
  start(): Promise<ListenFailure | undefined>;
  stop(): Promise<void>;
  wake(): void;
};

/** What a command hook sees. Frozen. `input` is the parsed input; a hook may read it, not change it. */
export type CommandHookContext<MetaOut = unknown> = {
  readonly name: string;
  readonly input: unknown;
  readonly meta: MetaOut;
  readonly commandId: string;
  readonly correlationId: string;
  /** The idempotency key of this call, or null. A hook sees a replayed call too: its handler does not run. */
  readonly idempotencyKey: string | null;
};

/**
 * What a step hook sees: which run, which node, which try, and whether the body (`do`) or the undo runs. Frozen. The
 * run's input and the step's results stay out, as they do from the `journal.step` span.
 */
export type StepHookContext = {
  readonly workflow: string;
  readonly version: number;
  readonly runId: string;
  /** The node's name. */
  readonly step: string;
  /** 1 on the step's first try, 2 on its next, and so on. */
  readonly attempt: number;
  readonly phase: StepPhase;
};

/** What an effect hook sees. Frozen. `attempt` counts from 1. */
export type EffectHookContext<Meta = unknown> = {
  readonly name: string;
  readonly event: Recorded<string, unknown, Meta>;
  readonly jobId: string;
  readonly attempt: number;
};

/**
 * Pending jobs no handler of this worker can claim, per kind and name: an effect this
 * journal does not have, or a queue job the runner does not know.
 */
export type StrandedJobs = { readonly kind: JobKind; readonly name: string; readonly jobs: number };

/** One `kind = 'queue'` row as the worker hands it to a runner. `args` is the stored JSON, not yet parsed. */
export type ScheduledJob = {
  /** `job_xxx`. Stable across retries: pass it on as an idempotency key. */
  readonly id: string;
  /** The persisted job name, e.g. `'discovery:run'`. */
  readonly name: string;
  readonly args: unknown;
  /** 1 on the first try. */
  readonly attempt: number;
};

/**
 * What runs `kind = 'queue'` rows. The worker claims only rows whose name is in `names`,
 * under the same lease, renewal and fenced ack as effect jobs. `@arki/queue/outbox` ships one.
 */
export type JobRunner<AppDb extends RootDb = RootDb> = {
  readonly names: readonly string[];
  /** Return a success to ack the row, or a failure to fail this try. `signal` aborts on `stop()` or a lost lease. */
  run(job: ScheduledJob, ctx: { readonly db: AppDb; readonly signal: AbortSignal }): Promise<unknown>;
  /** Milliseconds before the next try, or `undefined` for dead. Called with the returned failure or thrown error. */
  retryDelay(job: ScheduledJob, error: unknown): number | undefined;
  /** Overrides the journal's archive policy for this job. `undefined` takes the journal's. */
  retention?(job: ScheduledJob): EffectRetention | undefined;
};
