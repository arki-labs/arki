/**
 * Stable error codes. Boot mistakes (`E001`–`E003`, `E007`, `E009`, `E011`) throw while the auth is built; `E008`
 * and `E012` are policy bugs; `E013` is an engine answer the package does not expect; `E014`–`E017` come from the
 * testing helpers; `E018` is a sign-in form asked for a method its client lacks; the rest are request-time
 * failures that the transports turn into their wire shape.
 */
export const AUTH_ERROR_CODES = {
  /**
   * Unknown method, missing provider credentials, unknown `user.fields` name, bad duration.
   *
   * @fix Fix the definition or the `runtime()` bindings named in the message.
   * @verify bun run test -- src/pg/assemble.test.ts
   */
  invalidConfig: 'ARKI_AUTH_E001',
  /**
   * The secret is missing or shorter than `AUTH_SECRET_MIN_LENGTH` in production.
   *
   * @fix Set `AUTH_SECRET` to a random string of at least 32 characters.
   * @verify bun run test -- src/testing/production-boot.test.ts
   */
  weakSecret: 'ARKI_AUTH_E002',
  /**
   * A method sends mail and no mailer was given.
   *
   * @fix Add the `mail(...)` plugin before the auth plugin, or drop the methods that send mail.
   * @verify bun run test -- src/pg/mail.test.ts
   */
  mailRequired: 'ARKI_AUTH_E003',
  /**
   * The engine's user lacks a column the definition exposes.
   *
   * @fix Add the column to the user table, or remove its name from `user.fields`.
   * @verify bun run test -- src/principal.test.ts
   */
  principalShape: 'ARKI_AUTH_E004',
  /**
   * A testing helper was called while `production` is true.
   *
   * @fix Call testing helpers only from tests, never with `production: true`.
   * @verify bun run test -- src/testing/index.test.ts
   */
  testingInProduction: 'ARKI_AUTH_E005',
  /**
   * The mailer failed to send an auth mail.
   *
   * @fix Check the mail transport and its keys, then ask for the mail again.
   * @verify bun run test -- src/pg/mail.test.ts
   */
  mailFailed: 'ARKI_AUTH_E006',
  /**
   * A feature is on without its tables (`workspaces`).
   *
   * @fix Add the workspace tables and the two session columns, then rebuild the auth.
   * @verify bun run test -- src/pg/assemble.test.ts
   */
  tableMissing: 'ARKI_AUTH_E007',
  /**
   * A procedure checks a policy its contract meta does not declare (`.meta({ policy })`). A bug.
   *
   * @fix Declare the policy in the procedure's contract meta with `.meta({ policy })`.
   * @verify bun run test -- src/orpc-policies.test.ts
   */
  policyNotDeclared: 'ARKI_AUTH_E008',
  /**
   * Production with no `runtime().clientIp`. Every method creates accounts (password and
   * magic-link sign-up, a first social sign-in) or mails an address the caller picks (password
   * reset, magic link), and those requests would have no client address to count on.
   *
   * @fix Set `runtime().clientIp` to `{ header: '<the header your proxy writes>' }`, or `{ from: 'socket' }` without a proxy.
   * @verify bun run test -- src/pg/security/rate-limit.test.ts
   */
  clientAddressRequired: 'ARKI_AUTH_E009',
  /**
   * `clientIp: { from: 'socket' }` in production, and the request carries no socket address
   * (`request.ip`), or an id-token sign-in came without `clientAddress`. The request is refused:
   * without an address its rate limit would be shared by every caller.
   *
   * @fix Serve through a runtime that sets `request.ip` (srvx: TanStack Start, Nitro, h3), or use `clientIp: { header }` behind a proxy. Pass `clientAddress` to `signInWithIdToken`.
   * @verify bun run test -- src/pg/security/rate-limit.test.ts
   */
  socketAddressMissing: 'ARKI_AUTH_E010',
  /**
   * A seal key does not parse: `runtime().sealTokens` at boot, or the key given to `sealToken` or
   * `unsealToken`. Often a truncated env value, or the public and private keys swapped.
   *
   * @fix Set the keys to the `publicKey` and `privateKey` text one `createSealKeys()` call returned, unchanged.
   * @verify bun run test -- src/seal.test.ts
   */
  sealKeyInvalid: 'ARKI_AUTH_E011',
  /**
   * A policy name is not `group.action`, or names a policy the policy tree does not define. The types stop both,
   * so it happens only for an untyped name or a tree changed at runtime. A bug.
   *
   * @fix Pass a name the tree from `definePolicies` defines, such as `'order.refund'`, and do not change the tree after it is built.
   * @verify bun run test -- src/policies.test.ts
   */
  policyUnknown: 'ARKI_AUTH_E012',
  /**
   * The auth engine answered an id-token sign-in in a way the package does not expect: a status that is not a
   * refusal, or a success with no usable bearer token.
   *
   * @fix Check the engine logs for the status in the message, and that `sessions.bearer` is on and the provider keys are right.
   * @verify bun run test -- src/pg/id-token.test.ts
   */
  engineResponse: 'ARKI_AUTH_E013',
  /**
   * An `IntegrationTester` was used before it was ready: a property or method before `setup()`, or `getCaller()`
   * before `asUser()`, `asGuest()`, `asModerator()` or `asAdmin()`.
   *
   * @fix Await `tester.setup()` in `beforeAll`, and pick a caller with `asUser()` (or another role) before `getCaller()`.
   * @verify bun run test -- src/testing/integration-tester/generate-date.test.ts
   */
  testingNotReady: 'ARKI_AUTH_E014',
  /**
   * `IntegrationTester.seed` got a key that names no table in the tester's schema.
   *
   * @fix Use the export names of the tables in the schema you gave the tester as the keys of `seed`.
   * @verify bun run test -- src/testing/integration-tester/clear-all-tables.test.ts
   */
  testingUnknownTable: 'ARKI_AUTH_E015',
  /**
   * A testing assertion did not hold: `lastLink` found no mail with a link from that template to that address, or
   * `assertValidId` got a value that is not a string with the expected prefix and a body.
   *
   * @fix Check the code under test: that it sent the mail to that address, or that it returned an id with the right prefix.
   * @verify bun run test -- src/testing/index.test.ts src/testing/integration-tester/generate-date.test.ts
   */
  testingExpectation: 'ARKI_AUTH_E016',
  /**
   * The Playwright global setup from `createAuthGlobalSetup` could not mint the e2e session: the endpoint answered
   * with a status that is not 2xx.
   *
   * @fix Start the dev server, run it with `NODE_ENV` not `production`, and mount `createE2EHandler` at `createSessionPath`.
   * @verify bunx playwright test (in the app, with the dev server running)
   */
  e2eSessionFailed: 'ARKI_AUTH_E017',
  /**
   * A sign-in form asked for magic-link sign-in, and the auth client has no magic-link plugin.
   *
   * @fix Add `'magicLink'` to the definition's `methods` so the client gets the plugin, or hide the magic-link form.
   * @verify bun run test -- src/react/sign-in-form.test.tsx
   */
  methodNotEnabled: 'ARKI_AUTH_E018',
  /**
   * No principal, or a cookie and a bearer token on one request.
   *
   * @fix Sign in, and send either the cookie or the bearer token, not both.
   * @verify bun run test -- src/steps.test.ts
   */
  unauthenticated: 'ARKI_AUTH_E401',
  /**
   * A `role()` or `verified` check refused the principal.
   *
   * @fix Verify the email, or give the user the required role.
   * @verify bun run test -- src/steps.test.ts
   */
  forbidden: 'ARKI_AUTH_E403',
  /**
   * The rate limiter refused the request.
   *
   * @fix Wait for the `Retry-After` seconds, then try again.
   * @verify bun run test -- src/pg/sessions.test.ts
   */
  rateLimited: 'ARKI_AUTH_E429',
  /**
   * The rate-limit store failed, so the request is refused rather than let through.
   *
   * @fix Bring the rate-limit store (Redis through `@arki/kv`) back up. Do not turn the limiter off.
   * @verify bun run test -- src/pg/sessions.test.ts
   */
  storeUnavailable: 'ARKI_AUTH_E503',
} as const;

/** The code of an {@link AuthError}. */
export type AuthErrorCode = (typeof AUTH_ERROR_CODES)[keyof typeof AUTH_ERROR_CODES];

/** The HTTP status each code answers with. Boot codes are 500: they are bugs, never user input. */
const STATUS_BY_CODE: Readonly<Record<AuthErrorCode, number>> = {
  ARKI_AUTH_E001: 500,
  ARKI_AUTH_E002: 500,
  ARKI_AUTH_E003: 500,
  ARKI_AUTH_E004: 500,
  ARKI_AUTH_E005: 500,
  ARKI_AUTH_E006: 500,
  ARKI_AUTH_E007: 500,
  ARKI_AUTH_E008: 500,
  ARKI_AUTH_E009: 500,
  ARKI_AUTH_E010: 500,
  ARKI_AUTH_E011: 500,
  ARKI_AUTH_E012: 500,
  ARKI_AUTH_E013: 500,
  ARKI_AUTH_E014: 500,
  ARKI_AUTH_E015: 500,
  ARKI_AUTH_E016: 500,
  ARKI_AUTH_E017: 500,
  ARKI_AUTH_E018: 500,
  ARKI_AUTH_E401: 401,
  ARKI_AUTH_E403: 403,
  ARKI_AUTH_E429: 429,
  ARKI_AUTH_E503: 503,
};

/** An auth failure with a stable code and the HTTP status it answers with. */
export class AuthError extends Error {
  readonly code: AuthErrorCode;
  readonly status: number;
  /** Seconds before a rate-limited (`E429`) attempt may be retried, when the limiter says. */
  readonly retryAfter: number | undefined;

  constructor(code: AuthErrorCode, message: string, options?: ErrorOptions & { readonly retryAfter?: number }) {
    super(message, options);
    this.name = 'AuthError';
    this.code = code;
    this.status = STATUS_BY_CODE[code];
    this.retryAfter = options?.retryAfter;
  }
}

export function isAuthError(error: unknown): error is AuthError {
  return error instanceof AuthError;
}
