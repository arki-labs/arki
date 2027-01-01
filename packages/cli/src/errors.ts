/**
 * Mistakes in how a CLI is defined are thrown as a {@link CliTypeError} with a
 * stable `code`. Match on the code, never on the message.
 *
 * These are bugs in the program (a bad input schema, a name used twice), so
 * they are thrown when `defineCli` checks the tree, not returned. What a user
 * types on the command line is a returned failure instead: see `./failures.ts`.
 */

/** Stable error codes of `@arki/cli`. */
export const CLI_ERROR_CODES = {
  /**
   * A command's `input` schema is not an object schema, so it has no keys to turn into flags.
   *
   * @fix Give the command an object schema such as `z.object({ name: z.string() })`, or leave `input` out.
   * @verify bun run test -- src/errors.test.ts
   */
  inputNotObject: 'ARKI_CLI_E001',
  /**
   * A command's `args` names a key that is not in its input schema.
   *
   * @fix Rename the entry in `args` to a key of the input, or add that key to the schema.
   * @verify bun run test -- src/errors.test.ts
   */
  unknownArg: 'ARKI_CLI_E002',
  /**
   * An input key is, in camelCase or kebab-case, the name of a global flag (`json`, `dryRun`, `yes` and the others).
   *
   * @fix Rename the input key; the global flags are reserved for every command.
   * @verify bun run test -- src/errors.test.ts
   */
  globalFlagCollision: 'ARKI_CLI_E003',
  /**
   * An array key in `args` is not the last positional, so the positionals after it could never be read.
   *
   * @fix Move the array key to the end of `args`.
   * @verify bun run test -- src/errors.test.ts
   */
  arrayNotLast: 'ARKI_CLI_E004',
  /**
   * An alias repeats a command name or another alias at the same level of the tree.
   *
   * @fix Give each command and alias at one level its own name.
   * @verify bun run test -- src/errors.test.ts
   */
  duplicateName: 'ARKI_CLI_E005',
  /**
   * `--input-file -` asked for stdin, and the program was given no stdin in its `io`. The run returns `cli.invalid_input` with this code in the issue message.
   *
   * @fix Pass the input with `--input-json` or a file path, or give `main` an `io.stdin`.
   * @verify bun run test -- src/errors.test.ts
   */
  noStdin: 'ARKI_CLI_E006',
} as const;

/** The code of a {@link CliTypeError}. */
export type CliErrorCode = (typeof CLI_ERROR_CODES)[keyof typeof CLI_ERROR_CODES];

/** A coded mistake in how a CLI is defined or called. It is a `TypeError`. */
export class CliTypeError extends TypeError {
  readonly code: CliErrorCode;
  /** What to do about it, in one sentence. */
  readonly remediation: string;

  constructor(code: CliErrorCode, message: string, remediation: string, options?: ErrorOptions) {
    super(`${code}: ${message}`, options);
    this.name = 'CliTypeError';
    this.code = code;
    this.remediation = remediation;
  }
}
