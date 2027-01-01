/**
 * Every error this package throws carries a stable `code`. Match on the code, never on the message.
 *
 * Most codes are a failed check: the test result, not a bug in this package. The rest are a
 * mistake in how a helper is used (a missing option, a missing secret) or an outside service
 * that is not there (Ollama, Mailpit, the app server).
 *
 * Most are thrown as a {@link TestingError}, which is an `Error`. A value of the wrong type or
 * shape is thrown as a {@link TestingTypeError}, which is a `TypeError`. Both carry `code` and
 * `remediation`. `UnscorableError` is a `TestingError` too.
 */

/** Stable error codes of `@arki/testing`. */
export const TESTING_ERROR_CODES = {
  /**
   * An asserted value has the wrong type or shape: not an object, a page with no `items` array, a page with no `total`, or a timestamp that is not a `Date`, `Instant` or `ZonedDateTime`.
   *
   * @fix Read the actual kind in the message, then fix the code under test so it returns the shape the test expects.
   * @verify bun run test -- src/errors.test.ts
   */
  wrongType: 'ARKI_TESTING_E001',
  /**
   * An asserted value is not the expected one: a length, a `total`, `hasMore`, a property, an id in a list, an empty or non-empty list, or one of a set of values.
   *
   * @fix Read the expected and actual values in the message, then fix the code under test or the expectation.
   * @verify bun run test -- src/errors.test.ts
   */
  valueMismatch: 'ARKI_TESTING_E002',
  /**
   * Values are in the wrong order: a list is not sorted by the field, or `updatedAt` is before `createdAt`.
   *
   * @fix Read the two values and the index in the message, then fix the ordering in the code under test.
   * @verify bun run test -- src/errors.test.ts
   */
  wrongOrder: 'ARKI_TESTING_E003',
  /**
   * A timestamp is further from now than `withinSeconds` allows.
   *
   * @fix Make the code under test stamp the current time, or raise `withinSeconds` if the test is slow on purpose.
   * @verify bun run test -- src/errors.test.ts
   */
  notRecent: 'ARKI_TESTING_E004',
  /**
   * `assertArraySorted` met two values of the sort field that have no order: a mix of kinds, `null`, `NaN` or an Invalid Date.
   *
   * @fix Sort on a field that holds only numbers, bigints, strings or valid dates, all of one kind.
   * @verify bun run test -- src/errors.test.ts
   */
  unsortable: 'ARKI_TESTING_E005',
  /**
   * A value failed the Standard Schema it was checked against (`assertMatchesSchema`, or `itemSchema` of `assertPaginationValid`).
   *
   * @fix Read the schema issues in the message, then fix the value or the schema.
   * @verify bun run test -- src/errors.test.ts
   */
  schemaMismatch: 'ARKI_TESTING_E006',
  /**
   * `assertErrorThrown` ran a callback that did not throw.
   *
   * @fix Make the code under test throw for this input, or use `assertNoError` if success is right.
   * @verify bun run test -- src/errors.test.ts
   */
  notThrown: 'ARKI_TESTING_E007',
  /**
   * `assertErrorThrown` caught an error whose message does not contain or match the expected text.
   *
   * @fix Read the actual message, then fix the code under test or the expected text. Prefer matching on an error code.
   * @verify bun run test -- src/errors.test.ts
   */
  wrongErrorMessage: 'ARKI_TESTING_E008',
  /**
   * `assertNoError` ran a callback that threw. The thrown error is the `cause`.
   *
   * @fix Read the `cause`, then fix the code under test.
   * @verify bun run test -- src/errors.test.ts
   */
  unexpectedThrow: 'ARKI_TESTING_E009',
  /**
   * A measured operation took longer than its `maxMs`.
   *
   * @fix Make the operation faster, or raise `maxMs` if the limit was too tight for this machine.
   * @verify bun run test -- src/errors.test.ts
   */
  tooSlow: 'ARKI_TESTING_E010',
  /**
   * `captureSpans().named(name)` found no finished span with that name, or more than one.
   *
   * @fix Read the listed span names. Check the operation ran and ended its span, or pick the span with `finished` and a filter.
   * @verify bun run test -- src/errors.test.ts
   */
  spanNotUnique: 'ARKI_TESTING_E011',
  /**
   * A judge scorer ran without a judge.
   *
   * @fix Pass one: `expect(output).toScore(scorer, { judge })`, with `judge` from `createJudge`.
   * @verify bun run test -- src/errors.test.ts
   */
  judgeRequired: 'ARKI_TESTING_E012',
  /**
   * A similarity scorer ran without an embedder.
   *
   * @fix Pass one: `expect(output).toScore(scorer, { embedder })`, with `embedder` from `createEmbedder`.
   * @verify bun run test -- src/errors.test.ts
   */
  embedderRequired: 'ARKI_TESTING_E013',
  /**
   * Nothing that answers like Ollama is at the given URL, so a judge, an embedder or the Ollama service cannot start.
   *
   * @fix Start Ollama with `ollama serve`, or pass the right `url`.
   * @verify curl -s http://127.0.0.1:11434/api/tags
   */
  ollamaNotRunning: 'ARKI_TESTING_E014',
  /**
   * Ollama runs, but a model the call needs is not installed.
   *
   * @fix Pull it with `ollama pull <model>`, as the message says.
   * @verify ollama list
   */
  ollamaModelMissing: 'ARKI_TESTING_E015',
  /**
   * `createJudge` was asked to judge the model under test (the same name or the same digest).
   *
   * @fix Use another judge model, or set `allowSameModelAsJudge: true` if you accept the bias.
   * @verify bun run test -- src/errors.test.ts
   */
  judgeIsTarget: 'ARKI_TESTING_E016',
  /**
   * `cosine` got two vectors of different lengths.
   *
   * @fix Embed both texts with the same model, so both vectors have the same length.
   * @verify bun run test -- src/errors.test.ts
   */
  vectorLengthMismatch: 'ARKI_TESTING_E017',
  /**
   * A scorer could not score the output. Thrown as `UnscorableError`. It is never a pass, and `.not` does not turn it into one.
   *
   * @fix Read `score.reason`. Usually the judge or embedder is unreachable, or the output has the wrong shape. Start the judge model or fix the output, then run the test again.
   * @verify bun run test -- src/ai/ai.test.ts
   */
  unscorable: 'ARKI_TESTING_E018',
  /**
   * The `cron` fixture of `e2eTest` found no cron secret in the stack env.
   *
   * @fix Set the secret (default `CRON_SECRET`, or `cronSecretEnv`) in the env your stack gives the server.
   * @verify bunx playwright test
   */
  cronSecretMissing: 'ARKI_TESTING_E019',
  /**
   * A cron route of the app answered with an error status.
   *
   * @fix Read the status and body in the message, then fix the cron route of the app.
   * @verify bunx playwright test
   */
  cronFailed: 'ARKI_TESTING_E020',
  /**
   * A cron route of the app answered with text that is not JSON.
   *
   * @fix Make the cron route answer with JSON, or with an empty body.
   * @verify bunx playwright test
   */
  cronBadBody: 'ARKI_TESTING_E021',
  /**
   * `auth.testing.signIn` returned headers with no `cookie`, so the actor cannot be signed in.
   *
   * @fix Make the auth setup passed to `e2eTest` return the session cookie in `headers`.
   * @verify bunx playwright test
   */
  sessionCookieMissing: 'ARKI_TESTING_E022',
  /**
   * `story(id, title, details, body)` was called with details but no body.
   *
   * @fix Pass the test body as the last argument.
   * @verify bunx playwright test
   */
  storyBodyMissing: 'ARKI_TESTING_E023',
  /**
   * The stack manifest has no run value for a service the stack defines, so the stack read in the test is not the one the setup started.
   *
   * @fix Use the same `defineStack` in `stackSetup` and in the test, then restart the run.
   * @verify bun run test -- src/stack/index.test.ts
   */
  stackValueMissing: 'ARKI_TESTING_E024',
  /**
   * The app server did not answer with a success status in time. The message holds its last lines.
   *
   * @fix Read the server lines in the message. Fix the start error, or give the server more time.
   * @verify bunx playwright test
   */
  serverNotReady: 'ARKI_TESTING_E025',
  /**
   * Mailpit answered with an error status, refused to clear mail, or answered in a shape this package does not know.
   *
   * @fix Check Mailpit runs at the given URL and is a supported version.
   * @verify bun run test -- src/services/mailpit.test.ts
   */
  mailpitRequestFailed: 'ARKI_TESTING_E026',
  /**
   * `mailbox().waitFor` saw no matching mail in time. The message lists every mail Mailpit holds.
   *
   * @fix Check the app sent the mail to this address with this subject, or raise `timeoutMs`.
   * @verify bun run test -- src/services/mailpit.test.ts
   */
  mailNotReceived: 'ARKI_TESTING_E027',
} as const;

/** The code of a {@link TestingError} or a {@link TestingTypeError}. */
export type TestingErrorCode = (typeof TESTING_ERROR_CODES)[keyof typeof TESTING_ERROR_CODES];

/**
 * A coded error of `@arki/testing`: a failed check, a misused helper, or a missing outside service. It is an `Error`.
 *
 * @fix Read `code` and `remediation`; the code's page lists what to do.
 * @verify bun run test -- src/errors.test.ts
 */
export class TestingError extends Error {
  readonly code: TestingErrorCode;
  /** What to do about it, in one sentence. */
  readonly remediation: string;

  constructor(code: TestingErrorCode, message: string, remediation: string, options?: ErrorOptions) {
    super(`${code}: ${message}`, options);
    this.name = 'TestingError';
    this.code = code;
    this.remediation = remediation;
  }
}

/**
 * A coded value of the wrong type or shape. It is a `TypeError`.
 *
 * @fix Read `code` and `remediation`; the code's page lists what to do.
 * @verify bun run test -- src/errors.test.ts
 */
export class TestingTypeError extends TypeError {
  readonly code: TestingErrorCode;
  /** What to do about it, in one sentence. */
  readonly remediation: string;

  constructor(code: TestingErrorCode, message: string, remediation: string, options?: ErrorOptions) {
    super(`${code}: ${message}`, options);
    this.name = 'TestingTypeError';
    this.code = code;
    this.remediation = remediation;
  }
}
