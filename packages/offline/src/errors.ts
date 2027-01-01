/**
 * The codes of the errors thrown when `@arki/offline` is used wrong, and the two error classes.
 * Match on the code, never on the message.
 *
 * These are bugs in the calling code (a hook with no provider above it, an operation not marked
 * `offlineSafe`), so they are thrown. Storage and transport faults are returned as `offline.*`
 * failure values instead; see `./mutations` and `./query`.
 */

/** Stable error codes of `@arki/offline`. */
export const OFFLINE_ERROR_CODES = {
  /**
   * `useOfflineQueue` ran in a component with no `<OfflineQueueProvider>` above it.
   *
   * @fix Wrap the app in `<OfflineQueueProvider queue={queue}>`, or use `useOfflineQueueOptional` where the queue is optional.
   * @verify bun run test -- __tests__/mutations/hooks.test.tsx
   */
  queueProviderMissing: 'ARKI_OFFLINE_E001',
  /**
   * `useForgetOtherUsersQueries` ran in the browser with no `PersistedQueryClientProvider` or `offline.Provider` above it.
   *
   * @fix Call the hook in a component under `PersistedQueryClientProvider` or the offline runtime's `Provider`.
   * @verify bun run test -- __tests__/query/PersistedQueryClientProvider.test.tsx
   */
  persisterProviderMissing: 'ARKI_OFFLINE_E002',
  /**
   * `enqueue` got an operation whose contract is not marked `offlineSafe`. The types stop this, so it happens
   * only in plain JavaScript or with a forged operation. It is an {@link OfflineTypeError}.
   *
   * @fix Mark the procedure with `offlineSafe` on its contract once it is safe to run twice, or do not queue it.
   * @verify bun run test -- __tests__/mutations/queue.test.ts
   */
  notOfflineSafe: 'ARKI_OFFLINE_E003',
  /**
   * The stored query cache does not match its shape (an old build or a bad write). The IndexedDB persister
   * catches this itself: it drops the stored cache, logs the message at debug on `arki:offline:query`, and
   * the queries refetch. No caller sees it thrown.
   *
   * @fix Nothing to do: the cache is dropped and refetched. If it happens on every load, check what writes the cache.
   * @verify bun run test -- __tests__/query/idb-persister.test.ts
   */
  storedCacheInvalid: 'ARKI_OFFLINE_E004',
  /**
   * `offline.queryClient` or `offline.persistNow()` was read on the server. They exist only in the browser.
   *
   * @fix On the server read the request's client with `useQueryClient()` inside `<offline.Provider>`.
   * @verify bun run test -- __tests__/preset/createOfflineRuntime.server.test.tsx
   */
  browserOnly: 'ARKI_OFFLINE_E005',
} as const;

/** The code of an {@link OfflineError} or an {@link OfflineTypeError}. */
export type OfflineErrorCode = (typeof OFFLINE_ERROR_CODES)[keyof typeof OFFLINE_ERROR_CODES];

/** A coded mistake in how `@arki/offline` is used. */
export class OfflineError extends Error {
  readonly code: OfflineErrorCode;
  /** What to do about it, in one sentence. */
  readonly remediation: string;

  constructor(code: OfflineErrorCode, message: string, remediation: string, options?: ErrorOptions) {
    super(`${code}: ${message}`, options);
    this.name = 'OfflineError';
    this.code = code;
    this.remediation = remediation;
  }
}

/** A coded value of the wrong kind, such as an operation not marked `offlineSafe`. It is a `TypeError`. */
export class OfflineTypeError extends TypeError {
  readonly code: OfflineErrorCode;
  /** What to do about it, in one sentence. */
  readonly remediation: string;

  constructor(code: OfflineErrorCode, message: string, remediation: string, options?: ErrorOptions) {
    super(`${code}: ${message}`, options);
    this.name = 'OfflineTypeError';
    this.code = code;
    this.remediation = remediation;
  }
}
