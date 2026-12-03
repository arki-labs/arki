import type { CreateEnv, DefaultCombinedSchema } from '@t3-oss/env-core';
import { createEnv } from '@t3-oss/env-core';

import type { StandardSchemaV1 } from '@arki/schema';
import { InvalidInput, orThrow, UnexpectedFailure } from '@arki/failure';
import { parse, pathOf } from '@arki/schema';

import { describeEnv, registerEnvDescription } from './describe.js';
import { InvalidEnvironment } from './errors.js';

/**
 * The process environment, or `undefined` on engines with no `process` (Hermes, browsers, Deno without
 * Node compat). Reads through `globalThis` so a missing global is not a ReferenceError. Called only when
 * the env is first read, never at import.
 */
export function processEnv(): Record<string, string | undefined> | undefined {
  // Typed as optional on purpose: the Node typings say `process` always exists, Hermes says otherwise.
  const scope: { process?: { env: Record<string, string | undefined> } } = globalThis;
  return scope.process?.env;
}

/** The prefix of a value encrypted in a dotenvx-format env file (`@arki/env/node`). */
export const ENCRYPTED_PREFIX = 'encrypted:';

const STILL_ENCRYPTED_MESSAGE =
  'still encrypted: start the process with `dot env run -- <cmd>`, or import `@arki/env/node/register` first';

/** The issue shape t3-oss hands to `onValidationError`, derived so it stays in sync with the lib. */
type ValidationIssues = Parameters<NonNullable<Parameters<typeof createEnv>[0]['onValidationError']>>[0];

/**
 * Fold validation issues into a human-legible, log-pipeline-safe string. The t3-oss default handler
 * logs `issues` as a raw object, which platforms like Coolify collapse to `[Object]` — so the var
 * that actually failed never reaches the logs. A flat `  path: message` list survives transport.
 */
export function formatIssues(name: string | undefined, issues: ValidationIssues): string {
  const label = name ? `[${name}] ` : '';
  const lines = issues.map(issue => {
    const path = pathOf(issue).map(String).join('.');
    return `  ${path || '(root)'}: ${issue.message}`;
  });
  return `❌ ${label}Invalid environment variables:\n${lines.join('\n')}`;
}

const UNSET_MESSAGE = 'not set';

/**
 * The issues with a plain `not set` for every variable that has no value. A schema's own message
 * for a missing value reads `Invalid input: expected string, received undefined`, which hides the
 * fix. Only the raw value can tell "missing" from "wrong", so the check reads `runtimeEnv`.
 */
function namingUnsetKeys(
  issues: ValidationIssues,
  runtimeEnv: Readonly<Record<string, string | boolean | number | undefined>>,
  emptyStringAsUndefined: boolean,
): ValidationIssues {
  return issues.map(issue => {
    const key = pathOf(issue)[0];
    if (typeof key !== 'string') return issue;
    const value = runtimeEnv[key];
    const unset = value === undefined || (emptyStringAsUndefined && value === '');
    return unset ? { ...issue, message: UNSET_MESSAGE } : issue;
  });
}

/**
 * Thin, type-preserving wrapper over `@t3-oss/env-core`'s `createEnv`. Generic over the server,
 * client, shared and composed schemas so the parsed env keeps its exact inferred types — the wrapper
 * adds the ARKI defaults (auto `runtimeEnv`, validation on in every environment, a legible labelled
 * error handler) without widening any value to `unknown`.
 *
 * Every schema is a Standard Schema (Zod, Valibot, ArkType, or a hand-written `~standard` object); each
 * value's type is the schema's OUTPUT, so defaults and coercions in the caller's schemas still apply.
 * Validation is synchronous: a schema whose `validate` returns a Promise or throws makes the first read
 * throw `UnexpectedFailure` with the canonical schema failure, never a validation error.
 *
 * `TPrefix` is kept as a string-literal generic on purpose: `createEnv` uses it to enforce that
 * client keys (and only client keys) carry the prefix. Widening it to `string` would make every
 * server key collapse to a type-level `ErrorMessage`, so the prefix must stay a literal.
 */
export function defineEnv<
  TServer extends Record<string, StandardSchemaV1>,
  TClient extends Record<string, StandardSchemaV1> = NonNullable<unknown>,
  TShared extends Record<string, StandardSchemaV1> = NonNullable<unknown>,
  const TPrefix extends string = '',
  const TExtends extends Record<string, unknown>[] = [],
>(config: {
  /**
   * Label shown in validation-error logs, e.g. `'@acme/backend'`. Without it a misconfigured
   * deploy logs a bare "Invalid environment variables" with no hint which env failed — exactly the
   * blind failure this wrapper exists to prevent.
   */
  name?: string;
  server: TServer;
  /** Client-side schema. Every key must start with `clientPrefix` (enforced by `createEnv`). */
  client?: TClient;
  /** Prefix client keys must carry, e.g. `'VITE_'`. Defaults to `''` (no client vars). */
  clientPrefix?: TPrefix;
  /** Shared vars available to both client and server, unprefixed (e.g. `NODE_ENV`). */
  shared?: TShared;
  /**
   * Already-built envs to compose in (e.g. `@arki/auth`, `@arki/db`). Their parsed variables merge
   * into the result with full types; each was validated by its own `createEnv` at import time.
   */
  extends?: TExtends;
  /**
   * Explicit runtime source. Omit it and `defineEnv` auto-builds one by reading `process.env` for
   * every declared key — correct for any server-side env. Provide it only when the auto-build would
   * be wrong: Vite/`start` apps whose client vars come from `import.meta.env` in the browser, or
   * keys with a fallback/alias (e.g. `DB_URL: process.env.DB_URL ?? process.env.DATABASE_URL`).
   */
  runtimeEnv?: Record<string, string | boolean | number | undefined>;
  options?: {
    /**
     * `true` skips schema validation: values pass through raw. Default: validate on the first read,
     * in every environment, unless the process sets `SKIP_ENV_VALIDATION=1` (exactly `1`). That
     * variable is the only implicit opt-out, meant for Docker build stages that prerender without
     * secrets. `CI`, lint and `NODE_ENV` never skip.
     */
    skipValidation?: boolean;
    /**
     * Treat empty-string env values as `undefined` so defaults apply (e.g. `PORT=` in `.env`, or a
     * Docker arg baked as `X=""`). Defaults to `true` — set `false` only if an app intentionally
     * accepts `""` as a valid required string.
     */
    emptyStringAsUndefined?: boolean;
    onValidationError?: (issues: ValidationIssues) => never;
  };
}): CreateEnv<DefaultCombinedSchema<TServer, TClient, TShared>, TExtends> {
  type Result = CreateEnv<DefaultCombinedSchema<TServer, TClient, TShared>, TExtends>;

  // LAZY by design: reading `process.env` and running validation are deferred
  // to the FIRST property access, not the module import. Declaring an env is
  // therefore observationally free — an app's declaration graph (features,
  // adapters, `dot explain`, docs tooling) imports from a bare checkout with
  // zero environment, and validation fires exactly when a value is actually
  // consumed (boot, a request, a job). This is the same import/observe split
  // drizzle tables have: define everywhere, observe only at use.
  const build = (): Built<Result> => {
    // Validate everywhere the app runs, production included. The only implicit opt-out is the
    // purpose-named SKIP_ENV_VALIDATION=1 (Docker build stages without secrets). Ambient variables
    // like CI or the npm script name must never turn validation off: that would boot production on
    // an unchecked config.
    const skipValidation = config.options?.skipValidation ?? processEnv()?.SKIP_ENV_VALIDATION === '1';

    // Use the caller's explicit runtimeEnv when supplied (Vite client vars via import.meta.env, or
    // fallback aliases). Otherwise auto-build from every declared key (server + client + shared);
    // createEnv tolerates keys absent from process.env (they parse as undefined → optional/default).
    let runtimeEnv: Record<string, string | boolean | number | undefined>;
    if (config.runtimeEnv) {
      runtimeEnv = config.runtimeEnv;
    } else {
      runtimeEnv = {};
      const source = processEnv();
      // Keys declared by `extends` too: with validation skipped, `createEnv` returns this object
      // as the env and ignores `extends`, so a key missing here would read `undefined`.
      for (const base of config.extends ?? []) {
        for (const { key } of describeEnv(base)?.keys ?? []) {
          runtimeEnv[key] = source?.[key];
        }
      }
      for (const key of Object.keys(config.server)) {
        runtimeEnv[key] = source?.[key];
      }
      for (const key of Object.keys(config.client ?? {})) {
        runtimeEnv[key] = source?.[key];
      }
      for (const key of Object.keys(config.shared ?? {})) {
        runtimeEnv[key] = source?.[key];
      }
    }

    // Default ON: in containerized deploys an unset var is baked as "" (e.g. Docker `ENV X=${X}`
    // with no build arg), not left absent. Treating "" as undefined lets `.default()`/`.optional()`
    // apply as intended instead of failing format checks like `z.url()` on an empty string.
    const emptyStringAsUndefined = config.options?.emptyStringAsUndefined ?? true;

    const onValidationError =
      config.options?.onValidationError ??
      ((issues: ValidationIssues): never => {
        const message = formatIssues(config.name, namingUnsetKeys(issues, runtimeEnv, emptyStringAsUndefined));
        console.error(message);
        // A configuration fault at boot: a typed failure, so a catcher can match on the code.
        throw new UnexpectedFailure(InvalidEnvironment({ report: message }));
      });

    // A value that is still `encrypted:` means the env files were not loaded (Bun auto-loads them
    // as they are, ciphertext included). A string schema would accept it, so refuse it here, by name.
    if (!skipValidation) {
      const stillEncrypted = Object.keys(runtimeEnv).filter(key => {
        const value = runtimeEnv[key];
        return typeof value === 'string' && value.startsWith(ENCRYPTED_PREFIX);
      });
      if (stillEncrypted.length > 0) onValidationError(stillEncrypted.map(key => ({ message: STILL_ENCRYPTED_MESSAGE, path: [key] })));
    }

    // `createEnv`'s `server`/`client` params are conditional on `clientPrefix` being a *concrete*
    // string literal; inside a generic wrapper `TPrefix` is abstract, so the body cannot be verified
    // for all prefixes and the call argument must be asserted once. The PUBLIC contract stays exact:
    // the explicit return type above reconstructs `createEnv`'s own result from the generics, and the
    // caller's `server`/`client`/`extends` are fully type-checked against `TServer`/`TClient`/`TExtends`
    // at the call site. This is the only seam where types are asserted — value types are never widened.
    const options = {
      shared: syncSchemas(config.shared),
      extends: config.extends,
      server: syncSchemas(config.server),
      client: syncSchemas(config.client),
      clientPrefix: config.clientPrefix ?? '',
      runtimeEnv,
      skipValidation,
      emptyStringAsUndefined,
      onValidationError,
    } satisfies Record<string, unknown>;

    const env = createEnv(options as Parameters<typeof createEnv>[0]) as Result;
    // Skipped validation returns `runtimeEnv` itself: private only when `defineEnv` built it.
    // Otherwise `createEnv` returns a fresh Proxy whose reads return its stored values on the server.
    const isPrivate = skipValidation ? config.runtimeEnv === undefined : isServer();
    return { env, isPrivate };
  };

  const env = lazyEnv(build);
  registerEnvDescription(env, {
    ...(config.name === undefined ? {} : { name: config.name }),
    server: config.server,
    ...(config.client === undefined ? {} : { client: config.client }),
    ...(config.shared === undefined ? {} : { shared: config.shared }),
    ...(config.extends === undefined ? {} : { extends: config.extends }),
  });
  return env;
}

/**
 * The caller's schemas, each run through `parse` before t3 sees it. t3 would let a throwing validator's
 * raw error escape and report an async one with its own error (leaving a rejection unhandled). Here both
 * fail as `UnexpectedFailure` (canonical validator defect with its private cause, or async mismatch), and bad values still reach t3 as issues.
 */
function syncSchemas(schemas: Record<string, StandardSchemaV1> | undefined): Record<string, StandardSchemaV1> {
  const wrapped: Record<string, StandardSchemaV1> = {};
  for (const [key, schema] of Object.entries(schemas ?? {})) wrapped[key] = syncSchema(schema);
  return wrapped;
}

/** Same `version`, `vendor` and `types` as `schema`; only `validate` changes. */
function syncSchema<Input, Output>(schema: StandardSchemaV1<Input, Output>): StandardSchemaV1<Input, Output> {
  return {
    '~standard': {
      ...schema['~standard'],
      validate: value => {
        const result = parse(schema, value);
        if (InvalidInput.is(result)) return { issues: result.data.issues };
        // env-core expects validator defects to throw; bridge that foreign contract explicitly.
        return { value: orThrow(result) };
      },
    },
  };
}

/** The built env, and whether its reads may be copied (it is private and returns stored values). */
type Built<T> = { env: T; isPrivate: boolean };

/**
 * Reads an env takes through the lazy view before it copies the values for fast reads. A copy costs
 * about as much as this many reads save (ski-rental), so an env that is read only a few times, such
 * as one built for a single check, never pays for it, and a hot env pays it once.
 */
const READS_BEFORE_COPY = 64;

/**
 * A lazy view over the env `build()` returns: nothing runs until the first operation, then every
 * operation forwards to the built env.
 *
 * Reads are the hot path. `createEnv` returns a Proxy, so a second Proxy over it pays two traps per
 * read. Where it is safe, once the env has been read `READS_BEFORE_COPY` times, its values are copied
 * into the Proxy's own target and the `get` trap is removed, so later reads are plain property reads
 * on that copy. It is safe when the built object is private to this env and reads on it return its
 * stored values:
 * - on the server, `createEnv`'s Proxy returns stored values (its client guard is off), and its
 *   object is a fresh copy nobody else holds;
 * - with validation skipped, `createEnv` returns the `runtimeEnv` it was given: only the one
 *   `defineEnv` built itself is private. A caller's own `runtimeEnv` stays a live view.
 * Writes and deletes through this object update both the built env and the copy.
 */
function lazyEnv<T extends object>(build: () => Built<T>): T {
  let built: T | undefined;
  let canCopy = false;
  let copied = false;
  let reads = 0;
  const target: Record<PropertyKey, unknown> = {};

  const resolve = (): T => {
    if (built !== undefined) return built;
    const result = build();
    built = result.env;
    canCopy = result.isPrivate;
    return built;
  };

  const copy = (instance: T): void => {
    for (const key of Reflect.ownKeys(instance)) {
      setValue(target, key, readValue(instance, key));
    }
    copied = true;
    Reflect.deleteProperty(handler, 'get');
  };

  const handler: ProxyHandler<Record<PropertyKey, unknown>> = {
    get: (_target, property) => {
      const instance = resolve();
      if (canCopy && ++reads >= READS_BEFORE_COPY) {
        copy(instance);
        return target[property];
      }
      return readValue(instance, property);
    },
    set: (_target, property, value) => {
      const instance = resolve();
      const ok = Reflect.set(instance, property, value);
      if (ok && copied) setValue(target, property, readValue(instance, property));
      return ok;
    },
    deleteProperty: (_target, property) => {
      const ok = Reflect.deleteProperty(resolve(), property);
      if (ok && copied) Reflect.deleteProperty(target, property);
      return ok;
    },
    getPrototypeOf: () => Reflect.getPrototypeOf(resolve()),
    has: (_target, property) => Reflect.has(resolve(), property),
    ownKeys: () => Reflect.ownKeys(resolve()),
    getOwnPropertyDescriptor: (_target, property) => Object.getOwnPropertyDescriptor(resolve(), property),
  };

  return new Proxy(target, handler) as T;
}

/** Same test `createEnv` uses to decide whether its client-side access guard applies. */
function isServer(): boolean {
  const { window } = globalThis as { window?: object };
  return window === undefined || 'Deno' in window;
}

/** A read as the old lazy view returned it: functions come back bound to the built env. */
function readValue(instance: object, property: PropertyKey): unknown {
  const value: unknown = Reflect.get(instance, property, instance);
  return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(instance) : value;
}

/** An own data property. `__proto__` is defined, not assigned, so it never replaces the prototype. */
function setValue(target: Record<PropertyKey, unknown>, key: PropertyKey, value: unknown): void {
  if (key === '__proto__') {
    Object.defineProperty(target, key, { value, writable: true, enumerable: true, configurable: true });
  } else {
    target[key] = value;
  }
}
