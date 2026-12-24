/** A settled call's outcome is its caller's; the queue only waits for it. */
const ignore = (): void => {
  // The caller of that call already got its result or error.
};

/**
 * @internal An async iterator without an async generator. Hermes (React
 * Native) cannot compile `async function*`, and the client, the hub and the
 * endpoint all run there, so each stream is a `pull` step plus a `cleanup`.
 *
 * It keeps the promises a generator made:
 * - `next()` calls run one at a time, in order;
 * - `cleanup` runs once: when `pull` says done, when `pull` throws (then the
 *   error goes on, unless `cleanup` throws its own), or on `return()`;
 * - after that, `next()` is done and `return()` does nothing.
 *
 * Two differences, on purpose:
 * - A `return()` does not wait for a pending `next()`. It runs `cleanup` at
 *   once, and the pending `next()` ends done when its `pull` settles. A
 *   generator queues `return()` behind `next()`, so a stream whose `pull`
 *   waits for data that never comes could never be closed: a cancelled
 *   response body kept its hub slot. `cleanup` must make a pending `pull`
 *   settle (wake it, cancel its read).
 * - A `return()` before the first `next()` runs `cleanup` too. A generator
 *   skipped its `finally` there and leaked what the caller had already set up.
 */
export function pullIterator<T>(
  // `NoInfer`: `T` comes from the caller's declared iterator type, not from a done result's `undefined`.
  pull: () => Promise<IteratorResult<NoInfer<T>, void>>,
  cleanup: () => void | Promise<void>,
): AsyncIterableIterator<T, void, undefined> {
  const finished: IteratorReturnResult<void> = { done: true, value: undefined };
  /** The `next()` before this one; each starts when it settles. */
  let previous: Promise<unknown> = Promise.resolve();
  /** Settles when `cleanup` is over. A later `return()` waits for it, but only the first caller sees its error. */
  let cleaned: Promise<void> | undefined;
  /** `cleanup` has started, so the stream is over. A function: a check after an `await` must read it again. */
  const over = (): boolean => cleaned !== undefined;

  async function runCleanup(): Promise<void> {
    await cleanup();
  }

  function finish(): Promise<void> {
    if (cleaned !== undefined) return cleaned;
    const run = runCleanup();
    cleaned = run.catch(ignore);
    return run;
  }

  function inTurn<R>(step: () => Promise<R>): Promise<R> {
    const run = previous.then(step);
    previous = run.catch(ignore);
    return run;
  }

  return {
    next: () =>
      inTurn(async () => {
        if (over()) return finished;
        const result = await pull().catch(async (error: unknown) => {
          // Returned while this pull ran: its error comes from the cleanup, and nobody reads it.
          if (over()) return finished;
          await finish();
          throw error;
        });
        // Returned while this pull ran: the caller has left, so what the pull read is dropped.
        if (over()) return finished;
        if (result.done === true) await finish();
        return result;
      }),
    return: async () => {
      await finish();
      return finished;
    },
    [Symbol.asyncIterator]() {
      return this;
    },
  };
}
