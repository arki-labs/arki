import type { AnyProcedure, AnyRouter, InferRouterInitialContext } from '@orpc/server';
import type {
  AnyContractRouter,
  AnySchema,
  ContractProcedure,
  ContractRouterClient,
  ErrorMap,
  InferSchemaInput,
  InferSchemaOutput,
  Meta,
} from '@orpc/contract';
import { ORPCError } from '@orpc/client';
import { getEventIteratorSchemaDetails, isContractProcedure } from '@orpc/contract';
import { call as callProcedure, isLazy, isProcedure } from '@orpc/server';
import { z } from 'zod';

import type { Failure, RevivalFailure } from '@arki/failure';
import { defineFailure, isFailure, UnexpectedDefect } from '@arki/failure';
import { reviveRpcError, RPC_FAILURE_DEFINITION, rpcFailureDefinitions } from '@arki/failure/orpc';
import { getLogger } from '@arki/log';
import { parse } from '@arki/schema';

import type { McpMeta } from './contract.js';
import { MCP_ERROR_CODES, McpTypeError } from './errors.js';
import type { McpTool, ToolCall } from './tool.js';
import { mcpPolicySchema } from './policy.js';
import { toolResult } from './result.js';

/** Access refused. @fix Supply the required principal, roles and scopes. @verify bun run test -- src/orpc.test.ts */
export const Forbidden = defineFailure('mcp.forbidden', {
  status: 403,
  message: 'This principal cannot call the tool.',
  remediation: 'Use a principal with the required access.',
});
/** Approval absent. @fix Verify approval through the host authority. @verify bun run test -- src/orpc.test.ts */
export const ApprovalRequired = defineFailure('mcp.approval_required', {
  status: 403,
  message: 'The tool requires approval.',
  remediation: 'Obtain approval through the host and retry.',
});
/** Native input validation refused the call. @fix Correct the tool arguments. @verify bun run test -- src/orpc.test.ts */
export const InvalidInput = defineFailure('mcp.invalid_input', {
  status: 400,
  message: 'The tool arguments are invalid.',
  remediation: 'Correct the arguments and retry.',
});
/** Invocation cancelled. @fix Start a new invocation when still needed. @verify bun run test -- src/orpc.test.ts */
export const Cancelled = defineFailure('mcp.cancelled', {
  status: 499,
  message: 'The tool call was cancelled.',
  remediation: 'Start a new call if the result is still needed.',
});
/**
 * A router-first procedure refused the call with a 4xx `ORPCError` its error map does not declare, such as
 * `NOT_FOUND` or `CONFLICT`. Only `fromRouter` returns it: a contract declares its errors, so `fromRpc` treats an
 * undeclared one as a defect. `data.data` keeps the error's own data for the host.
 * @fix Read `data.code` and `data.message`, then change the arguments or ask the person.
 * @verify bun run test -- src/orpc.test.ts
 */
export const Refused = defineFailure('mcp.refused', {
  status: 422,
  data: z.object({ code: z.string(), message: z.string(), data: z.unknown() }),
  message: data => `${data.code}: ${data.message}`,
  remediation: 'Change the arguments or ask the person, then retry.',
});
/** Enable with `DEBUG=arki:mcp`. */
const debugMcp = getLogger('arki:mcp');

export const ADAPTER_FAILURES = [Forbidden, ApprovalRequired, InvalidInput, Cancelled, UnexpectedDefect] as const;
type AdapterFailure = ReturnType<(typeof ADAPTER_FAILURES)[number]> | RevivalFailure;

export type Snake<Name extends string> = Name extends `${infer First}${infer Rest}`
  ? `${First extends Lowercase<First> ? First : `_${Lowercase<First>}`}${Snake<Rest>}`
  : '';
type NormalizePrefix<Name extends string> = Name extends `${infer Before}.${infer After}`
  ? NormalizePrefix<`${Before}_${After}`>
  : Name extends `${infer Before}#${infer After}`
    ? NormalizePrefix<`${Before}_${After}`>
    : Lowercase<Name>;
type ToolKey<Prefix extends string, Key extends string, M extends McpMeta> = M extends {
  name: infer Name extends string;
}
  ? Name
  : `${NormalizePrefix<Prefix>}_${Snake<Key>}`;
type MapFailure<E extends ErrorMap> = E[keyof E] extends infer Entry
  ? Entry extends { readonly [RPC_FAILURE_DEFINITION]: infer Definition }
    ? Definition extends (...args: never[]) => infer F
      ? F extends Failure
        ? F
        : never
      : never
    : never
  : never;
type LeafTools<Prefix extends string, Key extends string, Value> =
  Value extends ContractProcedure<infer I, infer O, infer E, infer M>
    ? M extends { mcp: infer Policy extends McpMeta }
      ? Policy extends { hidden: true }
        ? Record<never, never>
        : Record<
            ToolKey<Prefix, Key, Policy>,
            McpTool<InferSchemaInput<I>, InferSchemaOutput<O>, MapFailure<E> | AdapterFailure>
          >
      : Record<never, never>
    : Value extends object
      ? RpcTools<Prefix, Value>
      : Record<never, never>;
type Intersect<Union> = (Union extends unknown ? (value: Union) => void : never) extends (value: infer Value) => void
  ? Value
  : never;
export type RpcTools<Prefix extends string, Contract extends object> = Intersect<
  {
    [Key in keyof Contract & string]: LeafTools<Prefix, Key, Contract[Key]>;
  }[keyof Contract & string]
>;

type NoncanonicalErrors<E extends ErrorMap> = {
  [Code in keyof E]: E[Code] extends { readonly [RPC_FAILURE_DEFINITION]: infer Definition }
    ? Definition extends ((...args: never[]) => Failure) & { readonly code: Code }
      ? never
      : Code
    : Code;
}[keyof E];
type NoncanonicalLeaves<C extends object> = {
  [Key in keyof C]: C[Key] extends ContractProcedure<infer _I, infer _O, infer E, infer M>
    ? M extends { mcp: infer Policy extends McpMeta }
      ? Policy extends { hidden: true }
        ? never
        : NoncanonicalErrors<E> extends never
          ? never
          : Key
      : never
    : C[Key] extends object
      ? NoncanonicalLeaves<C[Key]> extends never
        ? never
        : Key
      : never;
}[keyof C];
type CanonicalErrorsGuard<C extends object> =
  NoncanonicalLeaves<C> extends never
    ? unknown
    : {
        readonly 'MCP: executable errors require canonical failure definitions': NoncanonicalLeaves<C>;
      };

type Options<C extends AnyContractRouter> = {
  readonly prefix?: string;
  /** Invoke the gateway client, preserving root and procedure middleware. */
  readonly client: (call: ToolCall) => ContractRouterClient<C>;
  /** Child router mounts are owned by the child's adapter. */
  readonly mountedPaths?: readonly (readonly string[])[];
};

export function fromRpc<const Feature extends string, C extends AnyContractRouter>(
  entry: { readonly feature: Feature; readonly contract: C; readonly router: unknown } & CanonicalErrorsGuard<
    NoInfer<C>
  >,
  options: Options<NoInfer<C>> & { readonly prefix?: undefined },
): RpcTools<Feature, C>;
export function fromRpc<const Prefix extends string, C extends AnyContractRouter>(
  entry: { readonly feature: string; readonly contract: C; readonly router: unknown } & CanonicalErrorsGuard<
    NoInfer<C>
  >,
  options: Options<NoInfer<C>> & { readonly prefix: Prefix },
): RpcTools<Prefix, C>;
export function fromRpc(
  entry: { readonly feature: string; readonly contract: object; readonly router: unknown },
  options: {
    readonly prefix?: string;
    readonly client: (call: ToolCall) => object;
    readonly mountedPaths?: readonly (readonly string[])[];
  },
) {
  const tools: Record<string, McpTool<unknown, unknown, Failure>> = {};
  const prefix = (options.prefix ?? entry.feature).replaceAll('.', '_').replaceAll('#', '_').toLowerCase();
  const visit = (router: object, path: readonly string[]) => {
    for (const [key, value] of Object.entries(router)) {
      const here = [...path, key];
      if (options.mountedPaths?.some(mount => mount.every((part, index) => here[index] === part))) continue;
      if (!isContractProcedure(value)) {
        if (typeof value === 'object' && value !== null) visit(value, here);
        continue;
      }
      const def = value['~orpc'];
      const declared: unknown = def.meta.mcp;
      if (declared === undefined) continue;
      // A wrong policy is a declaration bug, found while the tools are built (boot), never per call.
      const policy = parse(mcpPolicySchema, declared);
      if (isFailure(policy)) throw invalidPolicy(here);
      if (policy.hidden) continue;
      for (const [code, source] of Object.entries(def.errorMap)) {
        const item: unknown = source;
        if (typeof item !== 'object' || item === null || !(RPC_FAILURE_DEFINITION in item)) {
          throw new McpTypeError(
            MCP_ERROR_CODES.nonCanonicalError,
            `MCP tool ${here.join('.')}: error ${code} requires a canonical failure definition.`,
            'Build the errors with errorMap(...) from @arki/failure/orpc.',
          );
        }
        const definition: unknown = item[RPC_FAILURE_DEFINITION];
        if (typeof definition !== 'function' || !('code' in definition) || definition.code !== code) {
          throw new McpTypeError(
            MCP_ERROR_CODES.mismatchedErrorCode,
            `MCP tool ${here.join('.')}: error ${code} has a mismatched canonical failure definition.`,
            'Use the failure definition\'s own code as the key.',
          );
        }
      }
      if (getEventIteratorSchemaDetails(def.outputSchema))
        throw streamingOutput(here);
      const name = policy.name ?? `${prefix}_${snakeCase(key)}`;
      if (Object.hasOwn(tools, name)) throw duplicateToolName(name);
      const run = async (input: unknown, call: ToolCall) => {
        try {
          const refused = await refusedBefore(policy, name, input, call);
          if (refused !== undefined) return refused;
          // The typed gateway client owns validation, transforms and authorization.
          if (cancelled(call)) return Cancelled();
          let client: unknown = options.client(call);
          let receiver: object | undefined;
          for (const part of here) {
            if ((typeof client !== 'object' && typeof client !== 'function') || client === null)
              return UnexpectedDefect();
            receiver = client;
            client = Reflect.get(client, part);
          }
          if (typeof client !== 'function') return UnexpectedDefect();
          const output: unknown = await Reflect.apply(client, receiver, [
            def.inputSchema === undefined ? undefined : input,
            { signal: call.signal },
          ]);
          return output;
        } catch (error) {
          if (cancelled(call)) return Cancelled();
          const definitions = rpcFailureDefinitions(def.errorMap);
          if (error instanceof ORPCError && definitions.some(definition => definition.code === error.code)) {
            const failure = reviveRpcError(error, definitions);
            if (failure !== undefined) return failure;
          }
          if (error instanceof ORPCError) {
            if (error.code === 'FORBIDDEN' || error.code === 'UNAUTHORIZED') return Forbidden();
            if (error.code === 'BAD_REQUEST') return InvalidInput();
          }
          return UnexpectedDefect({ cause: error });
        }
      };
      Object.defineProperty(tools, name, { enumerable: true, value: toolOf(name, policy, def, run) });
    }
  };
  visit(entry.contract, []);
  return tools;
}

/** One procedure of a router-first oRPC router, served as a tool. `path` and `procedure` let the host read its own meta. */
export type RouterTool = McpTool<unknown, unknown, Failure> & {
  /** Where the procedure sits in the router: the `path` its middleware sees. */
  readonly path: readonly string[];
  readonly procedure: AnyProcedure;
};

type RouterOptions<R extends AnyRouter> = {
  /** Builds the router's initial context for one call from the trusted `ToolCall`, as the HTTP handler does for a request. */
  readonly context: (call: ToolCall) => InferRouterInitialContext<R> | Promise<InferRouterInitialContext<R>>;
  /** The tool name prefix. Defaults to the feature. */
  readonly prefix?: string;
  /** Reads a procedure's MCP policy from its meta. Defaults to `meta.mcp`; `undefined` keeps the procedure off MCP. */
  readonly policy?: (meta: Meta, path: readonly string[]) => McpMeta | undefined;
  /** Child router mounts are owned by the child's adapter. */
  readonly mountedPaths?: readonly (readonly string[])[];
};

/**
 * Serves the procedures of a router-first oRPC router (no contract) as MCP tools. Each call runs the procedure
 * through `call` from `@orpc/server` with the context `options.context` builds, so every middleware applies as for an
 * HTTP request. A tool is named `<prefix>_<path in snake case>`, the whole path joined by `_`. Inputs and outputs are
 * `unknown` because the policy decides at boot which procedures are tools; use `fromRpc` for typed tools.
 */
export function fromRouter<R extends AnyRouter>(
  entry: { readonly feature: string; readonly router: R },
  options: RouterOptions<NoInfer<R>>,
): Readonly<Record<string, RouterTool>> {
  const tools: Record<string, RouterTool> = {};
  const prefix = (options.prefix ?? entry.feature).replaceAll('.', '_').replaceAll('#', '_').toLowerCase();
  const policyOf = options.policy ?? ((meta: Meta): unknown => meta.mcp);
  const visit = (router: object, path: readonly string[]) => {
    for (const [key, value] of Object.entries(router)) {
      const here = [...path, key];
      if (options.mountedPaths?.some(mount => mount.every((part, index) => here[index] === part))) continue;
      if (isLazy(value))
        throw new McpTypeError(
          MCP_ERROR_CODES.lazyRouter,
          `MCP: the router at ${here.join('.')} is lazy; resolve it with unlazyRouter first.`,
          'Resolve the router with unlazyRouter from @orpc/server first.',
        );
      if (!isProcedure(value)) {
        if (typeof value === 'object' && value !== null) visit(value, here);
        continue;
      }
      const procedure: AnyProcedure = value;
      const def = procedure['~orpc'];
      const declared = policyOf(def.meta, here);
      if (declared === undefined) continue;
      // A wrong policy is a declaration bug, found while the tools are built (boot), never per call.
      const policy = parse(mcpPolicySchema, declared);
      if (isFailure(policy)) throw invalidPolicy(here);
      if (policy.hidden) continue;
      if (getEventIteratorSchemaDetails(def.outputSchema)) throw streamingOutput(here);
      const name = policy.name ?? `${prefix}_${here.map(part => snakeCase(part)).join('_')}`;
      if (Object.hasOwn(tools, name)) throw duplicateToolName(name);
      const run = async (input: unknown, call: ToolCall): Promise<unknown> => {
        try {
          const refused = await refusedBefore(policy, name, input, call);
          if (refused !== undefined) return refused;
          const context = await options.context(call);
          if (cancelled(call)) return Cancelled();
          // The procedure owns validation, transforms and authorization, exactly as over HTTP.
          return await callProcedure(procedure, input, { context, path: here, signal: call.signal });
        } catch (error) {
          return routerFailure(error, call, def.errorMap);
        }
      };
      Object.defineProperty(tools, name, {
        enumerable: true,
        value: { ...toolOf(name, policy, def, run), path: here, procedure },
      });
    }
  };
  visit(entry.router, []);
  return tools;
}

/**
 * The failure a thrown router error stands for. A declared canonical error is revived; an undeclared 4xx `ORPCError`
 * is the procedure's answer to the caller, so it becomes `Refused` with its code and message; anything else is a defect.
 */
function routerFailure(error: unknown, call: ToolCall, errorMap: AnyProcedure['~orpc']['errorMap']): Failure {
  if (cancelled(call)) return Cancelled();
  if (!(error instanceof ORPCError)) return UnexpectedDefect({ cause: error });
  // Only a code the map declares with a canonical failure is revived; a plain `{ status, message }` entry is not one.
  const declared = errorMap[error.code];
  if (declared !== undefined && RPC_FAILURE_DEFINITION in declared) {
    const definitions = rpcFailureDefinitions(errorMap).filter(definition => definition.code === error.code);
    const revived = reviveRpcError(error, definitions);
    if (revived !== undefined) return revived;
  }
  if (error.code === 'FORBIDDEN' || error.code === 'UNAUTHORIZED') return Forbidden();
  if (error.code === 'BAD_REQUEST') return InvalidInput();
  if (error.status < 500) return Refused({ code: error.code, message: error.message, data: error.data });
  return UnexpectedDefect({ cause: error });
}

/** Access, cancellation and elicited confirmation, checked before the procedure runs. `undefined` lets the call through. */
async function refusedBefore(policy: McpMeta, name: string, input: unknown, call: ToolCall): Promise<Failure | undefined> {
  if (!allowed(policy, call)) return denied(name, Forbidden());
  if (cancelled(call)) return denied(name, Cancelled());
  if (
    policy.effect === 'destructive' &&
    policy.confirm === 'elicit' &&
    (call.approve === undefined || !(await call.approve({ name, input, principal: call.principal, signal: call.signal })))
  ) {
    return denied(name, ApprovalRequired());
  }
  return undefined;
}

function toolOf(
  name: string,
  policy: McpMeta,
  def: { readonly inputSchema?: AnySchema; readonly outputSchema?: AnySchema; readonly errorMap: ErrorMap },
  run: (input: unknown, call: ToolCall) => Promise<unknown>,
): McpTool<unknown, unknown, Failure> {
  return {
    name,
    description: policy.description,
    meta: policy,
    input: def.inputSchema,
    output: def.outputSchema,
    errorMap: def.errorMap,
    annotations: {
      readOnlyHint: policy.effect === 'read',
      destructiveHint: policy.effect === 'destructive',
      idempotentHint: policy.idempotent ?? false,
      openWorldHint: policy.openWorld ?? false,
    },
    run,
    invoke: async (input: unknown, call: ToolCall) =>
      toolResult(await run(input, call), Math.min(policy.budget?.maxChars ?? call.budget.maxChars, call.budget.maxChars)),
  };
}

function invalidPolicy(path: readonly string[]): McpTypeError {
  return new McpTypeError(
    MCP_ERROR_CODES.invalidPolicy,
    `Invalid MCP policy at ${path.join('.')}`,
    'Declare the procedure with asTool(...), or return a valid McpMeta from the policy option.',
  );
}

function streamingOutput(path: readonly string[]): McpTypeError {
  return new McpTypeError(
    MCP_ERROR_CODES.streamingOutput,
    `Streaming MCP tools are not supported (at ${path.join('.')}).`,
    'Return one value from the procedure, or keep it off MCP.',
  );
}

function duplicateToolName(name: string): McpTypeError {
  return new McpTypeError(
    MCP_ERROR_CODES.duplicateToolName,
    `Duplicate MCP tool: ${name}`,
    'Give one of the procedures a distinct name in its policy.',
  );
}

function snakeCase(key: string): string {
  return key.replaceAll(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);
}

function allowed(policy: McpMeta, call: ToolCall): boolean {
  if (policy.access === 'public') return true;
  if (call.principal === null) return false;
  if (policy.access === 'user') return true;
  return (
    (policy.access.roles?.every(role => call.principal?.roles.includes(role)) ?? true) &&
    (policy.access.scopes?.every(scope => call.scopes?.includes(scope)) ?? true)
  );
}

/** A call refused before it reached the gateway: leave a debug trace, since no downstream span exists for it. */
function denied<F extends Failure>(tool: string, failure: F): F {
  debugMcp.debug('tool {tool} refused: {code}', { tool, code: failure.code });
  return failure;
}

function cancelled(call: ToolCall): boolean {
  return call.signal.aborted;
}

export { ResultTooLarge, InvalidResult } from './result.js';
