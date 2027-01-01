/**
 * Mistakes in how the tools are built are thrown with a stable `code`.
 * Match on the code, never on the message.
 *
 * They are bugs in the set-up (a bad policy, a repeated tool name), so
 * `fromRpc` and `fromRouter` throw them while they build the tools, at boot.
 * A refused call is never one of these: it is a returned failure such as
 * `mcp.forbidden`.
 *
 * Each is thrown as a {@link McpTypeError}, which is a `TypeError` with
 * `code` and `remediation`.
 */

/** Stable error codes of `@arki/mcp`. */
export const MCP_ERROR_CODES = {
  /**
   * The MCP policy of a procedure (`meta.mcp`, or what the `policy` option returned) does not match the policy schema.
   *
   * @fix Declare the procedure with `asTool(...)`, or return a valid `McpMeta` from the `policy` option. The message names the path.
   * @verify bun run test -- src/orpc.test.ts
   */
  invalidPolicy: 'ARKI_MCP_E001',
  /**
   * An exposed contract tool declares an error that does not come from a canonical `errorMap(...)` definition.
   *
   * @fix Build the procedure's errors with `errorMap(...)` from `@arki/failure/orpc`.
   * @verify bun run test -- src/orpc.test.ts
   */
  nonCanonicalError: 'ARKI_MCP_E002',
  /**
   * An exposed contract tool declares an error whose canonical failure definition has a different code than its key.
   *
   * @fix Use the failure definition's own code as the key, as `errorMap(...)` from `@arki/failure/orpc` does.
   * @verify bun run test -- src/orpc.test.ts
   */
  mismatchedErrorCode: 'ARKI_MCP_E003',
  /**
   * A procedure marked as a tool has a streaming (event iterator) output. MCP tools return one result.
   *
   * @fix Return one value from the procedure, or keep it off MCP.
   * @verify bun run test -- src/orpc.test.ts
   */
  streamingOutput: 'ARKI_MCP_E004',
  /**
   * Two procedures produce the same tool name.
   *
   * @fix Give one of them a distinct `name` in its policy, or change its path.
   * @verify bun run test -- src/orpc.test.ts
   */
  duplicateToolName: 'ARKI_MCP_E005',
  /**
   * `fromRouter` reached a lazy router. It reads every procedure at boot, so it cannot wait for a lazy one.
   *
   * @fix Resolve the router with `unlazyRouter` from `@orpc/server` first.
   * @verify bun run test -- src/router.test.ts
   */
  lazyRouter: 'ARKI_MCP_E006',
} as const;

/** The code of a {@link McpTypeError}. */
export type McpErrorCode = (typeof MCP_ERROR_CODES)[keyof typeof MCP_ERROR_CODES];

/** A coded mistake in how the MCP tools are built. It is a `TypeError`, thrown at boot, never per call. */
export class McpTypeError extends TypeError {
  readonly code: McpErrorCode;
  /** What to do about it, in one sentence. */
  readonly remediation: string;

  constructor(code: McpErrorCode, message: string, remediation: string, options?: ErrorOptions) {
    super(`${code}: ${message}`, options);
    this.name = 'McpTypeError';
    this.code = code;
    this.remediation = remediation;
  }
}
