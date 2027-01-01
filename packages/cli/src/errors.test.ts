/**
 * Every definition mistake throws a `CliTypeError` with its own code, so an
 * agent fixes it by code. It stays a `TypeError`, as it was before codes.
 */
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import type { CliErrorCode } from './index.js';
import { capture, json, record } from './__fixtures__/capture.js';
import { flagsOf } from './flags.js';
import { CLI_ERROR_CODES, CliTypeError, defineCli, defineCommand } from './index.js';

/** The code of what `define` threw, or `null` when it did not throw a `CliTypeError`. */
function thrownCode(define: () => unknown): CliErrorCode | null {
  try {
    define();
  } catch (error) {
    return error instanceof CliTypeError && error instanceof TypeError ? error.code : null;
  }
  return null;
}

function cliWith(command: ReturnType<typeof defineCommand>) {
  return () => defineCli({ name: 't', version: '1', commands: { only: command } });
}

describe('CliTypeError codes', () => {
  it('ARKI_CLI_E001: an input that is not an object schema', () => {
    const bad = defineCommand({ describe: 'bad', input: z.string(), run: () => 0 });
    expect(thrownCode(cliWith(bad))).toBe(CLI_ERROR_CODES.inputNotObject);
  });

  // `defineCommand` does not compile with such `args` (law 1), so the check is reached through
  // `flagsOf`, the function `defineCli` runs on every command's input.
  it('ARKI_CLI_E002: args names a key the input lacks', () => {
    const input = z.object({ name: z.string() });
    expect(thrownCode(() => flagsOf(input, ['name']))).toBeNull();
    expect(thrownCode(() => flagsOf(input, ['nam']))).toBe(CLI_ERROR_CODES.unknownArg);
  });

  it('ARKI_CLI_E003: an input key that is a global flag', () => {
    const bad = defineCommand({ describe: 'bad', input: z.object({ dryRun: z.boolean() }), run: () => 0 });
    expect(thrownCode(cliWith(bad))).toBe(CLI_ERROR_CODES.globalFlagCollision);
  });

  it('ARKI_CLI_E004: an array positional before the last one', () => {
    const input = z.object({ files: z.array(z.string()), target: z.string() });
    const last = defineCommand({ describe: 'ok', input, args: ['target', 'files'], run: () => 0 });
    expect(thrownCode(cliWith(last))).toBeNull();
    const bad = defineCommand({ describe: 'bad', input, args: ['files', 'target'], run: () => 0 });
    expect(thrownCode(cliWith(bad))).toBe(CLI_ERROR_CODES.arrayNotLast);
  });

  it('ARKI_CLI_E005: an alias that repeats a name at its level', () => {
    const list = defineCommand({ describe: 'list', run: () => 0 });
    const show = defineCommand({ describe: 'show', aliases: ['list'], run: () => 0 });
    expect(thrownCode(() => defineCli({ name: 't', version: '1', commands: { list, show } }))).toBe(
      CLI_ERROR_CODES.duplicateName,
    );
  });

  it('ARKI_CLI_E006: --input-file - with no stdin is a usage failure that names the code', async () => {
    const seed = defineCommand({ describe: 'seed', input: z.object({ n: z.number() }), run: ({ input }) => input.n });
    const program = defineCli({ name: 't', version: '1', commands: { seed } });
    const { exitCode, stdout } = await capture(program, ['seed', '--input-file', '-'], { stdin: null });
    expect(exitCode).toBe(2);
    const error = record(json(stdout)['error']);
    expect(error['code']).toBe('cli.invalid_input');
    expect(JSON.stringify(error['issues'])).toContain(CLI_ERROR_CODES.noStdin);
  });
});
