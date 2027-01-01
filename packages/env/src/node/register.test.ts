/**
 * `register` is the boot bridge: a failed env load stops the import with a coded `EnvError`.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';

import { orThrow } from '@arki/failure';

import { encryptValue, envHeader, generateKeypair } from './codec.js';

const startDir = process.cwd();
let root: string | undefined;

afterEach(() => {
  process.chdir(startDir);
  if (root !== undefined) rmSync(root, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

it('throws EnvError ARKI_ENV_E001 with the failed report as cause when a file cannot be loaded', async () => {
  root = mkdtempSync(path.join(tmpdir(), 'arki-env-register-'));
  mkdirSync(path.join(root, '.git'));
  const pair = orThrow(generateKeypair());
  const sealed = orThrow(encryptValue('x', pair.publicKey));
  writeFileSync(path.join(root, '.env.registertest'), `${envHeader('.env.registertest', pair.publicKey)}\nREGISTER_TOKEN=${sealed}\n`);
  vi.stubEnv('NODE_ENV', 'registertest');
  process.chdir(root);
  vi.resetModules();
  // The reset gives `register` fresh module copies, so read the classes from the same copies.
  const { ENV_ERROR_CODES, EnvError } = await import('../core/errors.js');
  const { EnvFilesFailed } = await import('./errors.js');
  const error: unknown = await import('./register.js').then(() => undefined, (error_: unknown) => error_);
  if (!(error instanceof EnvError)) return expect.fail('expected the import to throw EnvError');
  expect(error.code).toBe(ENV_ERROR_CODES.envFilesFailed);
  expect(EnvFilesFailed.is(error.cause)).toBe(true);
  expect(error.message).toContain('DOTENV_PRIVATE_KEY_REGISTERTEST');
  expect(error.message).not.toContain(sealed);
});
