/**
 * The codes of the errors thrown when the oRPC helpers of `@arki/tanstack-start` are used wrong,
 * and their error class. Match on the code, never on the message.
 *
 * These are bugs in the calling code (a client that does not match its contract, an async `apply`),
 * so they are thrown. The Dot plugin's boot codes are `TANSTACK_START_PLUGIN_ERROR_CODES` in `./dot`.
 */

/** Stable error codes of `@arki/tanstack-start`. */
export const TANSTACK_START_ERROR_CODES = {
  /**
   * `createOrpcUtils` got a client with no procedure where the contract has one.
   *
   * @fix Build the client from the same contract you pass to `createOrpcUtils` (`ContractRouterClient<typeof contract>`).
   * @verify bun run test -- src/orpc/client.test.ts
   */
  clientMissingProcedure: 'ARKI_TANSTACK_START_E001',
  /**
   * The rpc that `isomorphicRpcLink`'s `requestRpc()` returned has no procedure at the called path.
   *
   * @fix Return the server router client built from the same contract as the browser client, or `null` outside a request.
   * @verify bun run test -- src/orpc/isomorphic-link.test.ts
   */
  requestRpcMissingProcedure: 'ARKI_TANSTACK_START_E002',
  /**
   * `useOptimisticMutation`'s `apply` returned a promise. `apply` only records cache edits, so it must be synchronous.
   *
   * @fix Make `apply` a plain function. Do async work in the procedure, not in `apply`.
   * @verify bun run test -- src/orpc/optimistic.test.tsx
   */
  asyncApply: 'ARKI_TANSTACK_START_E003',
} as const;

/** The code of a {@link TanstackStartError}. */
export type TanstackStartErrorCode = (typeof TANSTACK_START_ERROR_CODES)[keyof typeof TANSTACK_START_ERROR_CODES];

/** A coded mistake in how the oRPC helpers are used. It is a `TypeError`, as these errors were before they had codes. */
export class TanstackStartError extends TypeError {
  readonly code: TanstackStartErrorCode;
  /** What to do about it, in one sentence. */
  readonly remediation: string;

  constructor(code: TanstackStartErrorCode, message: string, remediation: string, options?: ErrorOptions) {
    super(`${code}: ${message}`, options);
    this.name = 'TanstackStartError';
    this.code = code;
    this.remediation = remediation;
  }
}
