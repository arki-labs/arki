/**
 * Side-effect entry: load the env files into `process.env` as this module is imported. Import it
 * first in a process entry, before any module that reads the environment:
 *
 * ```ts
 * import '@arki/env/node/register';
 * ```
 *
 * Fails the import with `EnvError` (`ARKI_ENV_E001`) and every problem listed (names only, never values).
 */
import { isFailure, orThrow } from '@arki/failure';

import { ENV_ERROR_CODES, EnvError } from '../core/errors.js';
import { EnvFilesFailed } from './errors.js';
import { formatEnvFilesErrors, loadEnvFiles } from './load.js';

const report = loadEnvFiles();
if (EnvFilesFailed.is(report)) {
  throw new EnvError(ENV_ERROR_CODES.envFilesFailed, formatEnvFilesErrors(report), 'Fix each listed file and key problem, then start the process again.', { cause: report });
}
if (isFailure(report)) orThrow(report);
