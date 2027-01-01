import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, expectTypeOf, it } from 'vitest';

import type { Embedder as JudgeEmbedder } from '@arki/testing/ai';
import { isFailure, orThrow } from '@arki/failure';
import { cosine as judgeCosine } from '@arki/testing/ai';

import { embed, embedMany } from '../embed.js';
import { createEmbedder } from '../embedder.js';
import { EMBEDDINGS_ERROR_CODES, EmbeddingsError } from '../index.js';
import { Cancelled, InvalidOutput, RateLimited } from '../failures.js';
import { echoTexts, stubModel } from '../tests/stub-model.js';
import { cosine, norm } from '../vector.js';
import { fakeEmbedder, fixtureEmbedder, fromArkiEmbedder, recordEmbedder } from './index.js';

describe('./testing fakeEmbedder', () => {
  // Tests compare vectors by equality; the fake must be reproducible on every run and runtime.
  it('same text and seed give the same unit vector', async () => {
    const first = await embed(fakeEmbedder({ dimensions: 64, seed: 7 }), 'a');
    const second = await embed(fakeEmbedder({ dimensions: 64, seed: 7 }), 'a');
    if (isFailure(first) || isFailure(second)) throw new Error('fake failed');
    expect([...first.vector]).toEqual([...second.vector]);
    expect(norm(first.vector)).toBeCloseTo(1, 6);
    expect(first.vector).toBeInstanceOf(Float32Array);
    if (first.vector instanceof Float32Array && second.vector instanceof Float32Array) {
      expect(cosine(first.vector, second.vector)).toBe(1);
    }
  });

  it('different seeds differ', async () => {
    const one = await embed(fakeEmbedder({ dimensions: 64, seed: 1 }), 'a');
    const two = await embed(fakeEmbedder({ dimensions: 64, seed: 2 }), 'a');
    if (isFailure(one) || isFailure(two)) throw new Error('fake failed');
    expect([...one.vector]).not.toEqual([...two.vector]);
    expect(one.space.revision).not.toBe(two.space.revision);
  });

  // All-or-nothing must be visible in tests: one bad input fails the whole call.
  it('a configured failure fails the whole batch', async () => {
    const fake = fakeEmbedder({ dimensions: 8, failures: { boom: RateLimited({ retryAfterMs: 100 }) } });
    const result = await embedMany(fake, ['fine', 'boom', 'also fine']);
    expect(isFailure(result) && result.code).toBe('embeddings.rate_limited');
    expect(isFailure(result) && result.data).toEqual({ retryAfterMs: 100 });
  });
});

/** A recording file as `fixtureEmbedder` receives it: parsed, unchecked JSON. */
const load = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));

describe('recordEmbedder and fixtureEmbedder', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'arki-embeddings-fixtures-'));
  afterAll(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  // A test that replays a real model must get the exact vectors, space and chunking it recorded,
  // or it checks a different corpus than production embeds.
  it('fixtures round-trip', async () => {
    const file = path.join(directory, 'float.json');
    const live = fakeEmbedder({ dimensions: 8, seed: 3 });
    const texts = ['the rain in Spain', 'ploaia din Spania', 'a third text'];
    const recorded = await embedMany(recordEmbedder(live, file), texts, { purpose: 'document' });
    if (isFailure(recorded)) throw new Error(recorded.message);

    const replay = fixtureEmbedder(load(file));
    if (isFailure(replay)) throw new Error(replay.message);
    const replayed = await embedMany(replay, texts, { purpose: 'document' });
    if (isFailure(replayed)) throw new Error(replayed.message);
    expect(replayed.vectors).toEqual(recorded.vectors);
    expect(replayed.space).toEqual(recorded.space);
    expect(replay.space).toEqual(live.space);
  });

  // A miss must fail loudly: a made-up vector would let a test pass against data nobody recorded.
  it('a request that was not recorded is InvalidOutput', async () => {
    const file = path.join(directory, 'miss.json');
    orThrow(await embed(recordEmbedder(fakeEmbedder({ dimensions: 8 }), file), 'recorded', { purpose: 'query' }));
    const replay = fixtureEmbedder(load(file));
    if (isFailure(replay)) throw new Error(replay.message);
    const otherText = await embed(replay, 'never recorded', { purpose: 'query' });
    const otherPurpose = await embed(replay, 'recorded', { purpose: 'document' });
    expect(InvalidOutput.is(otherText) && otherText.data.reason).toMatch(/no fixture/);
    expect(InvalidOutput.is(otherPurpose) && otherPurpose.data.reason).toMatch(/no fixture/);
  });

  it('binary vectors replay as the same packed bytes', async () => {
    const file = path.join(directory, 'binary.json');
    const embedder = createEmbedder(
      stubModel(request => echoTexts({ ...request, dimensions: 8 }), { dimensions: 8, matryoshka: [] }),
      { quantization: 'binary' },
    );
    if (isFailure(embedder)) throw new Error(embedder.message);
    const recorded = await embed(recordEmbedder(embedder, file), 't1');
    const replay = fixtureEmbedder(load(file));
    if (isFailure(replay) || isFailure(recorded)) throw new Error('refused');
    const replayed = await embed(replay, 't1');
    if (isFailure(replayed)) throw new Error(replayed.message);
    expect(replayed.vector).toBeInstanceOf(Uint8Array);
    expect(replayed.vector).toEqual(recorded.vector);
  });

  // `withCache` keys a call by the replay's space; a size taken from whichever call came first would
  // file full-size vectors under a smaller space.
  it("replay's own space is the embedder's, whatever size the first call asked for", async () => {
    const file = path.join(directory, 'sizes.json');
    const live = createEmbedder(stubModel(echoTexts, { dimensions: 4, matryoshka: [4, 2] }));
    if (isFailure(live)) throw new Error(live.message);
    const recorder = recordEmbedder(live, file);
    orThrow(await embed(recorder, 't1', { dimensions: 2 }));
    orThrow(await embed(recorder, 't2'));
    const replay = fixtureEmbedder(load(file));
    if (isFailure(replay)) throw new Error(replay.message);
    expect(replay.space.dimensions).toBe(4);
    expect(replay.spaceFor({}).dimensions).toBe(4);
    expect(replay.spaceFor({ dimensions: 2 }).dimensions).toBe(2);
  });

  // An embedder never throws; a recording path that cannot be written is the caller's setup.
  it('an unwritable path is ConfigurationFailure, not a throw', async () => {
    const recorder = recordEmbedder(fakeEmbedder({ dimensions: 8 }), path.join(directory, 'missing', 'dir', 'x.json'));
    const result = await embed(recorder, 'text');
    expect(isFailure(result) && result.code).toBe('embeddings.configuration');
    // The next call writes again rather than inheriting the failed write.
    const ok = await embed(recordEmbedder(fakeEmbedder({ dimensions: 8 }), path.join(directory, 'ok.json')), 'text');
    expect(isFailure(ok)).toBe(false);
  });

  // Replay must cancel like a live embedder, or a cancellation test passes only offline.
  it('replay honours an aborted signal', async () => {
    const file = path.join(directory, 'abort.json');
    orThrow(await embed(recordEmbedder(fakeEmbedder({ dimensions: 8 }), file), 'text'));
    const replay = fixtureEmbedder(load(file));
    if (isFailure(replay)) throw new Error(replay.message);
    const controller = new AbortController();
    controller.abort();
    expect(Cancelled.is(await embed(replay, 'text', { signal: controller.signal }))).toBe(true);
  });

  it('a file that is not a recording is ConfigurationFailure', () => {
    for (const bad of [[], {}, [{ key: 'k' }]]) {
      const refused = fixtureEmbedder(bad);
      expect(isFailure(refused) && refused.code).toBe('embeddings.configuration');
    }
  });
});

describe('fromArkiEmbedder', () => {
  it('returns the judge embedder of @arki/testing/ai, so the judge and similarTo take it as is', () => {
    expectTypeOf(fromArkiEmbedder).returns.toEqualTypeOf<JudgeEmbedder>();
  });

  it('gives equal texts cosine 1 and different texts less, so similarTo can trust an @arki/embeddings embedder', async () => {
    const embedder = fromArkiEmbedder(fakeEmbedder({ dimensions: 32 }));

    const [first = [], same = [], other = []] = orThrow(
      await embedder.embed(['canopy cools streets', 'canopy cools streets', 'bike lanes']),
    );

    expect(embedder.model).toBe('fake-32');
    expect(judgeCosine(first, same)).toBeCloseTo(1, 6);
    expect(judgeCosine(first, other)).toBeLessThan(0.99);
  });

  it('throws the failure message when the embedder fails, because a judge cannot go on without vectors', async () => {
    const failing = fakeEmbedder({ dimensions: 8, failures: { bad: RateLimited({}) } });

    await expect(fromArkiEmbedder(failing).embed(['bad'])).rejects.toThrow(/rate limiting/);
  });

  it('throws ARKI_EMBEDDINGS_E001 with the failure as cause, so an agent can fix it by code', async () => {
    const failing = fakeEmbedder({ dimensions: 8, failures: { bad: RateLimited({}) } });

    const error: unknown = await fromArkiEmbedder(failing)
      .embed(['bad'])
      .then(
        () => null,
        (error_: unknown) => error_,
      );

    expect(error).toBeInstanceOf(EmbeddingsError);
    expect(error instanceof EmbeddingsError && error.code).toBe(EMBEDDINGS_ERROR_CODES.judgeEmbedFailed);
    expect(error instanceof EmbeddingsError && error.code).toBe('ARKI_EMBEDDINGS_E001');
    expect(error instanceof EmbeddingsError && isFailure(error.cause) && error.cause.code).toBe('embeddings.rate_limited');
  });
});
