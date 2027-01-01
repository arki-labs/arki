import type {
  AnyEntity,
  BivariantFn,
  DbHandle,
  Effect,
  EffectContext,
  EffectHandlers,
  EffectSchedule,
  HandlerRef,
  HandlerServices,
  Need,
  Needed,
  Needs,
  Projection,
  ProjectionHandlers,
  ProjectionOptions,
  Recorded,
  Services,
  Tap,
  TapContext,
  TapHandlers,
} from './types.js';
import type { OwnedEffectContext } from './internal-context.js';
import { JournalError } from './errors.js';
import { assertStoredName } from './id.js';
import { journalOwnedEffect } from './internal-context.js';

/** An entity has a `kind`; an array of entities does not. */
function toList<E extends { readonly kind: string }>(entity: E | readonly E[]): readonly E[] {
  return 'kind' in entity ? [entity] : entity;
}

/**
 * Only an own property counts as a handler. A plain object inherits `toString`,
 * `constructor` and friends from `Object.prototype`; an event type with one of
 * those names must not find a handler nobody declared.
 */
function ownHandler<H>(handlers: Partial<Record<string, H>>, type: string): H | undefined {
  return Object.hasOwn(handlers, type) ? handlers[type] : undefined;
}

function declaredTypes(handlers: Partial<Record<string, unknown>>): ReadonlySet<string> {
  return new Set(Object.keys(handlers).filter(key => ownHandler(handlers, key) !== undefined));
}

export function defineProjection<E extends AnyEntity<Meta>, Meta, Tx extends DbHandle>(
  name: string,
  entity: E | readonly E[],
  on: NoInfer<ProjectionHandlers<E, Meta, Tx>>,
  opts?: ProjectionOptions,
): Projection<Meta, Tx> {
  const handlers: Partial<Record<string, BivariantFn<[tx: Tx, event: Recorded<string, unknown, Meta>], unknown>>> = on;
  if (opts?.lane === 'async') assertStoredName('effect name', name);
  return {
    name,
    entities: toList(entity),
    types: declaredTypes(handlers),
    lane: opts?.lane ?? 'inline',
    async run(tx, event) {
      const handler = ownHandler(handlers, event.type);
      if (handler !== undefined) await handler(tx, event);
    },
  };
}

/** Every effect handler gets these. A need must not take one of their names. */
const builtInContext = new Set(['jobId', 'signal', 'db', 'run', 'accept']);

/** Declare one thing an effect needs: `j.effect('order-mail', order, { mailer: need<Mailer>() }, { ... })`. */
export const need = <T>(): Need<T> => ({});

function defineEffect<
  E extends AnyEntity<Meta>,
  Meta,
  AppDb,
  N extends Needs,
  Context extends EffectContext<AppDb> = EffectContext<AppDb>,
>(name: string, entity: E | readonly E[], needs: N, on: EffectHandlers<E, Meta, AppDb, N, Context>): Effect<Meta, AppDb, N> {
  assertStoredName('effect name', name);
  for (const key of Object.keys(needs)) {
    if (builtInContext.has(key))
      throw new JournalError(
        'BAD_DEFINITION',
        'effect',
        name,
        `journal: effect "${name}" has a need named "${key}", but the handler context already has "jobId", "signal", "db", "run" and "accept"; give the need another name`,
      );
  }
  const handlers: Partial<
    Record<
      string,
      BivariantFn<[event: Recorded<string, unknown, Meta>, ctx: EffectContext<AppDb> & Needed<N>], unknown>
    >
  > = on;
  return withSchedule(
    {
      name,
      entities: toList(entity),
      types: declaredTypes(handlers),
      needs,
      async run(event, ctx) {
        const handler = ownHandler(handlers, event.type);
        // A job was queued for this type. Running nothing would acknowledge it silently.
        if (handler === undefined)
          throw new JournalError(
            'BAD_DEFINITION',
            'effect',
            name,
            `effect "${name}" has no handler for "${event.type}", but a job was queued for it; add a handler for this event to the effect, or delete the job if the event is no longer handled`,
          );
        return await handler(event, ctx);
      },
    },
    {},
  );
}

const INT4_MAX = 2_147_483_647;

/**
 * A job priority as the jobs table holds it: an integer within 32 bits. Checked where a number is declared, and for a
 * function, on each value it gives when its job is written.
 */
export function checkedPriority(effectName: string, priority: number): number {
  if (!Number.isInteger(priority) || Math.abs(priority) > INT4_MAX)
    throw new JournalError(
      'BAD_DEFINITION',
      'effect',
      effectName,
      `journal: effect "${effectName}": priority must be an integer within 32 bits, got ${String(priority)}`,
    );
  return priority;
}

/** Attach a schedule to an effect, checked once: a job row must be able to hold it. */
export function withSchedule<Meta, AppDb, N extends Needs>(
  effect: Omit<Effect<Meta, AppDb, N>, 'schedule' | 'withSchedule'>,
  schedule: EffectSchedule<Meta>,
): Effect<Meta, AppDb, N> {
  const { priority, delaySeconds = 0 } = schedule;
  if (typeof priority === 'number') checkedPriority(effect.name, priority);
  if (!Number.isFinite(delaySeconds) || delaySeconds < 0)
    throw new JournalError(
      'BAD_DEFINITION',
      'effect',
      effect.name,
      `journal: effect "${effect.name}": delaySeconds must be a finite number of seconds, zero or more, got ${String(delaySeconds)}`,
    );
  if (schedule.delaySeconds !== undefined && schedule.runAt !== undefined)
    throw new JournalError(
      'BAD_DEFINITION',
      'effect',
      effect.name,
      `journal: effect "${effect.name}": give delaySeconds or runAt, not both`,
    );
  return {
    ...effect,
    schedule,
    withSchedule: next => withSchedule(effect, next),
  };
}

/** `j.effect` for one journal. Three arguments: the effect needs nothing. Four: the third lists its needs. */
export function effectFor<Meta, AppDb>() {
  function effect<E extends AnyEntity<Meta>>(
    name: string,
    entity: E | readonly E[],
    on: NoInfer<EffectHandlers<E, Meta, AppDb>>,
  ): Effect<Meta, AppDb>;
  function effect<E extends AnyEntity<Meta>, N extends Needs>(
    name: string,
    entity: E | readonly E[],
    needs: N,
    on: NoInfer<EffectHandlers<E, Meta, AppDb, N>>,
  ): Effect<Meta, AppDb, N>;
  function effect<E extends AnyEntity<Meta>, N extends Needs>(
    name: string,
    entity: E | readonly E[],
    ...rest: [on: EffectHandlers<E, Meta, AppDb>] | [needs: N, on: EffectHandlers<E, Meta, AppDb, N>]
  ) {
    return rest.length === 1 ? defineEffect(name, entity, {}, rest[0]) : defineEffect(name, entity, rest[0], rest[1]);
  }
  return effect;
}

/**
 * `j.effect` for the workflow runner: the handlers run the engine's own commands (a checkpoint, a timer, a start). No
 * app gets this: the marker tells the worker to add the owned fields to the context (`internal-context.ts`).
 */
export function ownedEffectFor<Meta, AppDb, Run>() {
  return <E extends AnyEntity<Meta>, N extends Needs>(
    name: string,
    entity: E | readonly E[],
    needs: N,
    on: NoInfer<EffectHandlers<E, Meta, AppDb, N, OwnedEffectContext<AppDb, Run>>>,
  ): Effect<Meta, AppDb, N> => {
    const declared = defineEffect<E, Meta, AppDb, N, OwnedEffectContext<AppDb, Run>>(name, entity, needs, on);
    // Marked before `withSchedule` closes over it, so a later `.withSchedule(...)` keeps the marker.
    const owned = { ...declared, [journalOwnedEffect]: true as const };
    return withSchedule(owned, declared.schedule);
  };
}

function defineTap<E extends AnyEntity<Meta>, Meta, AppDb, N extends Needs>(
  name: string,
  entity: E | readonly E[],
  needs: N,
  on: TapHandlers<E, Meta, AppDb, N>,
): Tap<Meta, AppDb, N> {
  assertStoredName('effect name', name);
  if (Object.hasOwn(needs, 'db'))
    throw new JournalError(
      'BAD_DEFINITION',
      'tap',
      name,
      `journal: tap "${name}" has a need named "db", but the handler context already has "db"; give the need another name`,
    );
  const handlers: Partial<
    Record<string, BivariantFn<[event: Recorded<string, unknown, Meta>, ctx: TapContext<AppDb> & Needed<N>], unknown>>
  > = on;
  return {
    name,
    entities: toList(entity),
    types: declaredTypes(handlers),
    needs,
    async run(event, ctx) {
      await ownHandler(handlers, event.type)?.(event, ctx);
    },
  };
}

/** `j.tap` for one journal. Three arguments: the tap needs nothing. Four: the third lists its needs. */
export function tapFor<Meta, AppDb>() {
  function tap<E extends AnyEntity<Meta>>(
    name: string,
    entity: E | readonly E[],
    on: NoInfer<TapHandlers<E, Meta, AppDb>>,
  ): Tap<Meta, AppDb>;
  function tap<E extends AnyEntity<Meta>, N extends Needs>(
    name: string,
    entity: E | readonly E[],
    needs: N,
    on: NoInfer<TapHandlers<E, Meta, AppDb, N>>,
  ): Tap<Meta, AppDb, N>;
  function tap<E extends AnyEntity<Meta>, N extends Needs>(
    name: string,
    entity: E | readonly E[],
    ...rest: [on: TapHandlers<E, Meta, AppDb>] | [needs: N, on: TapHandlers<E, Meta, AppDb, N>]
  ) {
    return rest.length === 1 ? defineTap(name, entity, {}, rest[0]) : defineTap(name, entity, rest[0], rest[1]);
  }
  return tap;
}

/**
 * The value of each need of one handler, read from `services` by name. `services` may hold more.
 * Throws when one is missing: without this check the handler would start, and fail on `undefined`.
 */
export function givenServices(
  kind: 'effect' | 'tap',
  handler: { readonly name: string; readonly needs: Needs },
  services: Services,
): Services {
  const given: Record<string, unknown> = {};
  for (const key of Object.keys(handler.needs)) {
    if (!Object.hasOwn(services, key) || services[key] === undefined)
      throw new JournalError(
        'BAD_DEFINITION',
        kind,
        handler.name,
        `journal: ${kind} "${handler.name}" needs "${key}", but no service with that name was given; pass it as j.compose({ services: { ${key} } }), or in a Dot app add it to the \`needs\` of the feature that lists this ${kind}`,
      );
    given[key] = services[key];
  }
  return given;
}

/** Give one tap its services, as `bindEffect` does for an effect. */
export function bindTap<Meta, AppDb>(tap: Tap<Meta, AppDb, Needs>, services: Services): Tap<Meta, AppDb> {
  const given = givenServices('tap', tap, services);
  return { ...tap, needs: {}, run: (event, ctx) => tap.run(event, { ...given, ...ctx }) };
}

/**
 * Give one effect its services. The result needs nothing more, so the worker can run it.
 * `services` may hold more than this effect needs: each need is read by its name.
 * This is the only place a need meets its value. `j.compose` calls it with the app's
 * `services`; a worker calls it with the services it was given (`HandlerServices`).
 */
export function bindEffect<Meta, AppDb>(effect: Effect<Meta, AppDb, Needs>, services: Services): Effect<Meta, AppDb> {
  const given = givenServices('effect', effect, services);
  return withSchedule(
    { ...effect, needs: {}, run: (event, ctx) => effect.run(event, { ...given, ...ctx }) },
    effect.schedule,
  );
}

/**
 * Give one effect its services from `from`, which answers per handler ref. An effect with `bindPerWorkflow`
 * (`workflow.step`) is asked once per workflow; any other effect is asked once, as `bindEffect` does.
 */
export function bindEffectFrom<Meta, AppDb>(
  effect: Effect<Meta, AppDb, Needs>,
  from: (ref: HandlerRef) => Services,
): Effect<Meta, AppDb> {
  return effect.bindPerWorkflow === undefined
    ? bindEffect(effect, from({ kind: 'effect', name: effect.name }))
    : effect.bindPerWorkflow(workflow => from({ kind: 'effect', name: effect.name, workflow }));
}

/**
 * The effects and taps as they run: each bound to its services from `services`.
 * A handler `j.compose` already bound needs nothing, so it gets nothing. Throws on the first
 * missing service, so a worker refuses to start instead of failing job after job.
 */
export function bindHandlers<Meta, AppDb>(
  handlers: {
    readonly effects: readonly Effect<Meta, AppDb, Needs>[];
    readonly taps: readonly Tap<Meta, AppDb, Needs>[];
  },
  services: HandlerServices | undefined,
): { readonly effects: readonly Effect<Meta, AppDb>[]; readonly taps: readonly Tap<Meta, AppDb>[] } {
  const of = (kind: 'effect' | 'tap', name: string): Services => services?.({ kind, name }) ?? {};
  return {
    effects: handlers.effects.map(effect => bindEffectFrom(effect, ref => services?.(ref) ?? {})),
    taps: handlers.taps.map(tap => bindTap(tap, of('tap', tap.name))),
  };
}
