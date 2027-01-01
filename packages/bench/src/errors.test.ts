import { describe, expect, it } from 'vitest';

import { runSuite } from './core/engine.js';
import { defineSuite, metric, scenario } from './core/spec.js';
import { summarize, summarizeValues } from './core/stats.js';
import { BENCH_ERROR_CODES, BenchError, BenchRangeError, BenchTypeError } from './index.js';
import { mergeProcessResults, runFile } from './node/run.js';

/** The error a call throws or rejects with, so its `code` can be read. */
async function caught(call: () => unknown): Promise<unknown> {
  try {
    await call();
  } catch (error) {
    return error;
  }
  throw new Error('expected the call to throw');
}

describe('every plain mistake carries a stable code', () => {
  it('invalid samples are a coded RangeError', async () => {
    for (const call of [
      () => summarize([]),
      () => summarize([{ process: 0, block: 0, ns: 10, ops: 0 }]),
      () => summarizeValues([Number.NaN]),
    ]) {
      const error = await caught(call);
      expect(error).toBeInstanceOf(BenchRangeError);
      expect(error).toBeInstanceOf(RangeError);
      expect(error).toMatchObject({ code: BENCH_ERROR_CODES.invalidSamples });
    }
  });

  it('a run option out of range is a coded RangeError', async () => {
    const suite = defineSuite({
      id: 'x',
      groups: [scenario({ id: 's', title: 'S', cases: { a: { run: () => 1 } } })],
    });
    for (const call of [
      () => runSuite(suite, { profile: 'quick', timeoutMs: 0 }),
      () => runSuite(suite, { profile: 'quick', budget: { rounds: 0 } }),
      () => runFile('missing.bench.ts', { processes: 0 }),
    ]) {
      const error = await caught(call);
      expect(error).toBeInstanceOf(RangeError);
      expect(error).toMatchObject({ code: BENCH_ERROR_CODES.invalidRunOption });
    }
  });

  it('a metric value that is not a cost is a coded TypeError', async () => {
    const suite = defineSuite({
      id: 'x',
      groups: [
        metric({
          id: 'm',
          title: 'M',
          unit: 'ms',
          deterministic: true,
          baseline: 'a',
          cases: { a: { collect: () => -1 }, b: { collect: () => 5 } },
        }),
      ],
    });
    const error = await caught(() => runSuite(suite, { profile: 'quick' }));
    expect(error).toBeInstanceOf(BenchTypeError);
    expect(error).toBeInstanceOf(TypeError);
    expect(error).toMatchObject({ code: BENCH_ERROR_CODES.invalidMetricValue });
  });

  it('a case that throws before timing is a coded BenchError', async () => {
    const suite = defineSuite({
      id: 'x',
      groups: [
        scenario({
          id: 's',
          title: 'S',
          cases: {
            a: {
              run: () => {
                throw new Error('run broke');
              },
            },
          },
        }),
      ],
    });
    const error = await caught(() => runSuite(suite, { profile: 'quick' }));
    expect(error).toBeInstanceOf(BenchError);
    expect(error).toMatchObject({ code: BENCH_ERROR_CODES.caseFailed });
    expect(String(error)).toContain('run broke');
  });

  it('an internal fault is a coded BenchError', async () => {
    const error = await caught(() => mergeProcessResults([]));
    expect(error).toBeInstanceOf(BenchError);
    expect(error).toMatchObject({ code: BENCH_ERROR_CODES.internal });
  });
});
