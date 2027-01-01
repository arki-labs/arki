import { z } from 'zod';

import { defineFailure } from '@arki/failure';

/** The process environment does not match the schema, so the app must not boot.
 * @fix Set or correct the variables listed in the report, then start the app again.
 * @verify bun run test -- src/core/define-env.test.ts
 */
export const InvalidEnvironment = /* @__PURE__ */ defineFailure('env.invalid_environment', {
  status: 500,
  data: z.object({ report: z.string() }),
  message: data => data.report,
  remediation: 'Set or correct the variables listed in the report, then start the app again.',
});

/** Stable error codes of `@arki/env`. A thrown {@link EnvError} carries one. Match on the code, never on the message. */
export const ENV_ERROR_CODES = {
  /**
   * `import '@arki/env/node/register'` could not load the env files, so the process must not start. The message lists each file and key problem (names only, never values). The `cause` is the returned `EnvFilesFailed` failure.
   *
   * @fix Fix each listed problem: export the named `DOTENV_PRIVATE_KEY_<ENV>`, sign in to the reference provider, or set the value again with `dot env set --stdin`.
   * @verify bun run test -- src/node/register.test.ts
   */
  envFilesFailed: 'ARKI_ENV_E001',
} as const;

/** The code of an {@link EnvError}. */
export type EnvErrorCode = (typeof ENV_ERROR_CODES)[keyof typeof ENV_ERROR_CODES];

/** A coded configuration fault of `@arki/env` that stops the process at boot. */
export class EnvError extends Error {
  readonly code: EnvErrorCode;
  /** What to do about it, in one sentence. */
  readonly remediation: string;

  constructor(code: EnvErrorCode, message: string, remediation: string, options?: ErrorOptions) {
    super(`${code}: ${message}`, options);
    this.name = 'EnvError';
    this.code = code;
    this.remediation = remediation;
  }
}
