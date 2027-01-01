/** `defineEnv()`, `secret()`, `reveal()` and the `presets` namespace of ready-made variable shapes. */
export { defineEnv } from './core/define-env.js';
export { ENV_ERROR_CODES, EnvError } from './core/errors.js';
export type { EnvErrorCode } from './core/errors.js';
export { reveal, secret } from './core/secret.js';
export { presets } from './presets/index.js';
