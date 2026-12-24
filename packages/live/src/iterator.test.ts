import { describe, expect, it, vi } from 'vitest';

import { pullIterator } from './iterator.js';

/** Counts 0, 1, 2, … for ever; `cleanup` is a spy. */
function counter() {
  let count = 0;
  const cleanup = vi.fn();
  const iterator = pullIterator<number>(() => Promise.resolve({ done: false, value: count++ }), cleanup);
  return { iterator, cleanup };
}

// Why: Hermes has no async generators, so the streams use this instead. It must keep a generator's
// promises, or a stream that ends early leaks its reader, its hub slot or its listener.
describe('pullIterator', () => {
  it('an early return() runs cleanup once, and the iterator is done after it', async () => {
    const { iterator, cleanup } = counter();
    expect(await iterator.next()).toEqual({ done: false, value: 0 });
    expect(await iterator.return?.()).toEqual({ done: true, value: undefined });
    await iterator.return?.();
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(await iterator.next()).toEqual({ done: true, value: undefined });
  });

  it('break in for await runs cleanup', async () => {
    const { iterator, cleanup } = counter();
    for await (const value of iterator) if (value === 2) break;
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it('a return() before the first next() runs cleanup too, so a stream never read is not leaked', async () => {
    const { iterator, cleanup } = counter();
    await iterator.return?.();
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it('a pull that fails runs cleanup, then rejects with its error', async () => {
    const cleanup = vi.fn();
    const iterator = pullIterator<number>(() => Promise.reject(new Error('lost')), cleanup);
    await expect(iterator.next()).rejects.toThrow('lost');
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(await iterator.next()).toEqual({ done: true, value: undefined });
  });

  it('a pull that says done runs cleanup once', async () => {
    const cleanup = vi.fn();
    const iterator = pullIterator<number>(() => Promise.resolve({ done: true, value: undefined }), cleanup);
    expect(await iterator.next()).toEqual({ done: true, value: undefined });
    await iterator.return?.();
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it('next() calls run one at a time, in order', async () => {
    let running = 0;
    let most = 0;
    let count = 0;
    const iterator = pullIterator<number>(
      async () => {
        running += 1;
        most = Math.max(most, running);
        await new Promise(resolve => setTimeout(resolve, 1));
        running -= 1;
        return { done: false, value: count++ };
      },
      () => {
        // Nothing to release.
      },
    );
    const results = await Promise.all([iterator.next(), iterator.next(), iterator.next()]);
    expect(results.map(result => result.value)).toEqual([0, 1, 2]);
    expect(most).toBe(1);
  });

  it('a return() does not wait for a pending next(): cleanup runs at once and the next() ends done', async () => {
    // Why: a pull waits for data that may never come. If return() queued behind it, nothing could
    // close the stream, and a cancelled response body kept its hub slot for ever.
    let wake: (() => void) | undefined;
    const cleanup = vi.fn(() => {
      wake?.();
    });
    const iterator = pullIterator<number>(
      () =>
        new Promise(resolve => {
          wake = () => {
            resolve({ done: false, value: 1 });
          };
        }),
      cleanup,
    );
    const pending = iterator.next();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(await iterator.return?.()).toEqual({ done: true, value: undefined });
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(await pending).toEqual({ done: true, value: undefined });
    expect(await iterator.next()).toEqual({ done: true, value: undefined });
  });

  it('two return() calls run cleanup once, and both wait for it', async () => {
    let release: (() => void) | undefined;
    const cleanup = vi.fn(
      () =>
        new Promise<void>(resolve => {
          release = resolve;
        }),
    );
    const iterator = pullIterator<number>(() => Promise.resolve({ done: false, value: 0 }), cleanup);
    const order: string[] = [];
    const first = iterator.return?.().then(() => order.push('first'));
    const second = iterator.return?.().then(() => order.push('second'));
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(order).toEqual([]);
    release?.();
    await Promise.all([first, second]);
    expect(order).toEqual(['first', 'second']);
    expect(cleanup).toHaveBeenCalledTimes(1);
  });
});
