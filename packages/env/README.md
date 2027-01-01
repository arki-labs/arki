# @arki/env

> Validate environment variables once and read them as typed values.

`defineEnv()` checks your environment variables against schemas and gives you a typed object. It wraps [`@t3-oss/env-core`](https://env.t3.gg/). It validates on the first read. Use it when a missing or malformed variable should stop the app with a clear message. Any [Standard Schema](https://standardschema.dev) works: Zod, Valibot, ArkType or a hand-written `~standard` object.

- [Install](#install)
- [Quick start](#quick-start)
- [When not to use this](#when-not-to-use-this)
- [Runtime support](#runtime-support)
- [Common tasks](#common-tasks)
- [Public imports](#public-imports)
- [Secrets](#secrets)
- [Encrypted env files](#encrypted-env-files)
- [Presets](#presets)
- [Failure behaviour](#failure-behaviour)
- [Limits](#limits)
- [Documentation](#documentation)

## Install

```sh
bun add @arki/env
# or
npm install @arki/env
```

Import `defineEnv`, `secret`, `reveal` and `presets` from `@arki/env`. The `@arki/env/core` and `@arki/env/presets` subpaths still work.

## Quick start

Declare the variables once. Read them anywhere. A bad value throws on the first read, never at import.

```ts run expect
import { defineEnv, presets } from '@arki/env';

const env = defineEnv({
  server: {
    PORT: presets.port(3000),
    DATABASE_URL: presets.url(),
  },
  runtimeEnv: { PORT: '8080', DATABASE_URL: 'https://db.example.com' },
});

console.log(env.PORT, typeof env.PORT);
console.log(env.DATABASE_URL);
```

```text
8080 number
https://db.example.com
```

Leave out `runtimeEnv` in a server app. `defineEnv` then reads `globalThis.process?.env` on the first access.

## When not to use this

- You need a config file, layered sources or hot reload. This package reads environment variables only.
- Your validator is asynchronous. Validation is synchronous.
- You need the secret to stay hidden from code in the same process. `secret()` stops accidents in logs. It is not encryption.

## Runtime support

`@arki/env/core` and `@arki/env/presets` run on Node, Bun, Deno, browsers and React Native (Hermes). See [Runtime support](./docs/runtimes.md) for the full table.

## Common tasks

1. **Read a typed value.** Declare it in `server` with a preset, as in the quick start, then read `env.PORT`.
2. **Hide a secret in logs.** Wrap the schema with `secret()`. See [Secrets](#secrets).
3. **Keep secrets in an encrypted file.** See [Encrypted env files](#encrypted-env-files).

## Public imports

- `@arki/env/core`: `defineEnv`, `secret`, `reveal`, `Redacted`, `describeEnv`, `isSecretSchema`, `formatIssues`.
- `@arki/env/presets`: `presets` and the per-category namespaces `commonPresets`, `urlPresets`, `parsePresets`.
- `@arki/env`: `defineEnv`, `secret`, `reveal` and `presets`. Start here.
- `@arki/env/node`: `loadEnvFiles`, `secretValues`, `formatEnvFilesErrors`, `ENV_FILES_ERROR_CODES`, the codec (`encryptValue`, `decryptValue`, `generateKeypair`, `parseEnv`, …), the file edits behind `dot env`, `findPrivateKey` and `DEFAULT_RESOLVERS`.
- `@arki/env/node/register`: a side-effect import that loads the env files into `process.env`.

## Secrets

Wrap a secret's schema in `secret(...)`. The variable becomes a `Redacted` value. It prints as `[redacted]` in logs, JSON, template strings and `console.log`. The compiler will not pass it where a string is expected. Read it with `reveal(...)` at the one place that needs it. For an optional secret, call `.optional()` on the result. A missing variable then stays `undefined`.

```ts run expect
import { z } from 'zod';

import { defineEnv, reveal, secret } from '@arki/env';

const env = defineEnv({
  server: { STRIPE_KEY: secret(z.string().min(1)) },
  runtimeEnv: { STRIPE_KEY: 'sk_live_123' },
});

console.log(String(env.STRIPE_KEY));
console.log(reveal(env.STRIPE_KEY));
```

```text
[redacted]
sk_live_123
```

`reveal` also accepts the raw string, because schemas do not run when validation is skipped.

## Encrypted env files

Commit `.env.<environment>` files with their secrets encrypted. The format is dotenvx 2.x, so the `dotenvx` CLI reads the same files. Each file holds a public key, so anyone can add a value. Only a holder of the private key can read one. The private key lives in `DOTENV_PRIVATE_KEY_<ENV>` (for `.env.production`: `DOTENV_PRIVATE_KEY_PRODUCTION`) or in the gitignored `.env.keys` file.

Edit the files with the `dot env` command from `@arki/dot`. Install it with `bun add -D @arki/dot` (or run `bunx @arki/dot env ...` once):

```sh
dot env init                     # public key header + private key for .env.development
dot env set STRIPE_KEY --stdin   # stored encrypted; the value never appears in argv
dot env set PORT 3000 --plain    # refused when the schema declares PORT secret()
dot env run -- bun run dev       # load, decrypt, run; secrets redacted when output is piped
dot env check                    # CI gate: no tracked key file, no plaintext secret()
```

Load the files once, at the top of a process. Use `dot env run -- <command>` (the app templates' `with-env` script does), or make `import '@arki/env/node/register'` the first import of an entry. Both write into `process.env`, because package envs such as `@arki/db/env` read it.

- The real environment wins. A file never replaces a value that is already set; a different value is reported as shadowed.
- The environment is `NODE_ENV`, else `development`. Files load from the repository root down to the working directory. A deeper folder wins, and `.env.local` wins over `.env.<environment>`. Under `test`, `.env.local` is skipped.
- A value can be a reference: `op://vault/item/field`, `infisical://…` or `doppler://…`. The provider's CLI resolves it at load. A public key (`VITE_`, `NEXT_PUBLIC_`, `PUBLIC_`, `EXPO_PUBLIC_`) is never filled from a reference.
- Keys that change how a process runs (`PATH`, `NODE_OPTIONS`, `LD_*`, TLS settings and more) are never loaded from a file.
- A private key is needed only when a value needs it. A key already set in the environment needs no decryption.
- `defineEnv` refuses a value that is still `encrypted:`, so ciphertext never passes as a string.

Mask loaded secrets in logs, wherever they appear:

```ts skip="needs encrypted env files on disk"
import { secretValues } from '@arki/env/node';
import { configure, maskSecrets } from '@arki/log';

configure({ processors: [maskSecrets(secretValues)] });
```

| Code                      | Meaning                                                   |
| ------------------------- | --------------------------------------------------------- |
| `env.missing_private_key` | A file has encrypted values and no private key was found. |
| `env.decryption_failed`   | A value did not decrypt with the key that was found.      |
| `env.reference_failed`    | A reference could not be resolved by its provider CLI.    |

Messages name the file and the key, never a value. `loadEnvFiles` returns `EnvFilesFailed` with these entries in `data.errors`; native file-read problems use `env.file_read_failed`. No entries are applied when loading fails. Raw provider errors and stderr stay in the failure's private cause.

### Node file API

These come from `@arki/env/node`. The codec functions work on text and never touch the disk. The file functions read and write, and return a failure (check `isFailure`) instead of throwing.

| Export | What it does and when to use it |
| --- | --- |
| `encryptEnvFile(file, keys?)` | Encrypts plaintext values in place, for the listed keys or every value. Returns the keys it encrypted. Use it to import an old plain file. Returns `MissingPublicKey` when the file has no header. |
| `decryptEnvFile(file, privateKeys, keys?)` | Writes values back as plaintext, for the listed keys or every value. Use it for a one-off migration, never on a tracked file you plan to commit. |
| `rotateEnvFiles(...)` | Gives every file of one environment a new keypair and encrypts it again. It decrypts everything first, so a wrong key changes nothing. Returns `RotationIncomplete` if it stops half way. |
| `publicKeyIn(file)` | Reads the public key from the file header, or `undefined` when there is none. Use it to check that a file was initialised. |
| `envHeader(fileName, publicKey)` | Builds the dotenvx header text (banner, public key, file line). `initEnvFile` uses it; call it to write a header yourself. |
| `keyNamesFor(fileName)` | Gives the key variable names for a file: `.env.production` gives `DOTENV_PUBLIC_KEY_PRODUCTION` and `DOTENV_PRIVATE_KEY_PRODUCTION`. |
| `isKeyName(key)` | True for `DOTENV_PUBLIC_KEY*` and `DOTENV_PRIVATE_KEY*`. Use it to skip key lines when you list app values. |
| `isEncrypted(value)` | True for a value that starts with `encrypted:`. Use it to tell ciphertext from plaintext. |
| `envValues(document)` | Every key of a parsed file with its last value, in first-seen order. |
| `readEnvValue(document, key)` | The last value of one key in a parsed file, or `undefined`. |
| `setEnvValue(text, key, value)` | Returns the text with the key set. It rewrites an existing line in place and appends a new key. Other lines stay as written. |
| `removeEnvValue(text, key)` | Returns the text without any line that sets the key. |
| `keysFileCandidates(file, root)` | The `.env.keys` paths searched for a file, nearest first. |
| `findRoot(cwd)` | The nearest folder above `cwd` that has `.git`, else one with a `workspaces` package.json, else `cwd`. This is where file loading stops. |
| `envDirs(root, cwd)` | The folders from `root` down to `cwd`, root first. Files load in this order, so a deeper folder wins. |
| `referenceScheme(value, resolvers)` | Returns the scheme (`op`, `infisical`, `doppler`) when the value is a registered reference, else `undefined`. Unknown URLs stay plain values. |
| `envPublicKeySchema`, `envPrivateKeySchema` | Standard Schemas that check a secp256k1 key and brand it as `EnvPublicKey` or `EnvPrivateKey`. They never repeat the key in an issue. `parsePublicKey` and `parsePrivateKey` call them. |

### Node failures

| Failure | Code | When it is returned | How to fix it |
| --- | --- | --- | --- |
| `MissingPublicKey` | `env.missing_public_key` | You tried to encrypt into a file that has no public key header. `data.file` names it. | Initialise the file first (`dot env init`, or `initEnvFile`). |
| `MissingPrivateKey` | `env.missing_private_key` | A file has encrypted values and no private key is available. `data.file` names it. | Restore the key from its backup: set `DOTENV_PRIVATE_KEY_<ENV>` or restore `.env.keys`. |
| `ReferenceFailed` | `env.reference_failed` | A provider CLI (`op`, `infisical`, `doppler`) rejected a read. `data.scheme` names the provider. HTTP status 502. | Check that the CLI is installed and signed in, and that the reference is right. The raw cause stays private. |

## Presets

The `presets` namespace holds common variable shapes:

- Common: `string`, `number`, `boolean`, `port`, `nodeEnv`, `logLevel`.
- URLs: `url`, `databaseUrl`, `redisUrl`.
- Parsing: `json(schema)`, `csvArray(itemSchema)`, `csvSet(itemSchema)`.

```ts run expect
import { z } from 'zod';

import { defineEnv, presets } from '@arki/env';

const env = defineEnv({
  server: {
    ALLOWED_ORIGINS: presets.csvArray(z.string()),
    FEATURES: presets.json(z.object({ beta: z.boolean() })),
  },
  runtimeEnv: { ALLOWED_ORIGINS: 'a,b,c', FEATURES: '{"beta":true}' },
});

console.log(env.ALLOWED_ORIGINS);
console.log(env.FEATURES);
```

```text
[ "a", "b", "c" ]
{
  beta: true,
}
```

## Failure behaviour

`defineEnv` throws on the first read of a bad environment. It cannot return a failure value, because a read is a plain property access such as `env.PORT`. To fail at boot instead of on the first read, mount the `env` unit from `@arki/dot/env`; it reads every variable during `boot`. `defineEnv` throws an `Error` on that first read. The message starts with your `name` and lists one `path: message` line per issue. The thrown error is an `UnexpectedFailure` that carries the `InvalidEnvironment` failure (code `env.invalid_environment`, exported from `@arki/env/core`), so a catcher can match on the code. Set `options.onValidationError` to throw something else.

```ts run expect
import { defineEnv, presets } from '@arki/env';

const env = defineEnv({
  server: { PORT: presets.port(), DATABASE_URL: presets.url() },
  runtimeEnv: { PORT: 'abc' },
});

try {
  console.log(env.PORT);
} catch (error) {
  console.log(error instanceof Error ? 'invalid environment' : 'unknown');
}
```

```text
invalid environment
```

The Dot adapter (`env()` from `@arki/dot/env`) validates at boot. A bad environment stops `boot()` with `ARKI_ENV_PLUGIN_E001`. Its `remediation` tells you to set the listed variables. `dot explain` never validates.

Handle it by fixing the variables. Do not catch the error and continue with defaults.

Node execution is a separate contract. Codec, filesystem and provider operations return exact canonical failures from `@arki/failure`; check `isFailure(result)` before using a result. Key generation returns a keypair or `KeyGenerationFailed`; encryption returns text or `EncryptionFailed`; decryption returns text or `DecryptionFailed`; an unrepresentable dotenv value returns `UnrepresentableValue`. File operations return `FileReadFailed`, `FileWriteFailed` and their precise missing-key/crypto outcomes. Native errors remain private causes, never public messages.

Parse external keys with `parsePublicKey` / `parsePrivateKey`. Their schemas create distinct `EnvPublicKey` and `EnvPrivateKey` types; a private key cannot be passed where a public key is required. Invalid keys return canonical schema failures without echoing their bytes.

`loadEnvFiles({ signal, timeoutMs })` returns a report, `EnvFilesFailed`, `EnvCancelled` or `EnvDeadline`. Its default 30-second budget is shared by all reference reads. Synchronous provider callbacks receive the remaining budget and signal; cancellation is checked between calls. A synchronous syscall cannot be interrupted by a JavaScript abort handler while the event loop is blocked. Native provider subprocesses enforce their remaining timeout. `register` bridges these outcomes to a boot exception by explicit import. When the files cannot be loaded, it throws `EnvError` with code `ARKI_ENV_E001` (exported as `ENV_ERROR_CODES.envFilesFailed`). The message lists each file and key problem, names only. The `cause` is the `EnvFilesFailed` failure. Other load outcomes throw `UnexpectedFailure` with their own code.

Rotation first atomically stores a comma-separated list containing the new and previous private keys in the root and every existing candidate local key store. Staging all stores finishes before ciphertext changes, preserving nearest-store precedence. This is the existing dotenvx multi-key format. It then replaces and reads back every env file before retiring the previous keys. `RotationIncomplete` identifies the recovery key store and committed count; keep that store and retry with it. Both generations remain usable after a partial rotation. Writes use exclusive temp files plus rename; this protects process interruption, not a power-loss durability guarantee.

Owned node loads/edits, filesystem reads/writes and provider reads emit default OpenTelemetry spans and duration metrics through the API. No SDK is installed and no export I/O occurs without application configuration. Attributes contain bounded operation/outcome labels; paths, references, key bytes, values and raw causes are excluded. Pure definitions, schemas and local text/crypto transforms need no provider span.

## Limits

- Validation runs in every environment, production, CI and tests included. `NODE_ENV`, `CI` and `lint` never skip it.
- The only implicit opt-out is `SKIP_ENV_VALIDATION=1`, exactly `1`. Use it only in build stages that run without secrets. `SKIP_ENV_VALIDATION=true` does not skip.
- `options.skipValidation` overrides the variable in code.
- Validation is synchronous. Validation is lazy, so a bad value shows at the first read, not at import.
- With validation skipped, schemas do not run. Values are raw strings. `reveal` still works on them.

## Observability

Spans (OpenTelemetry API only; nothing is exported until the app configures an SDK). Only `@arki/env/node` makes them:

| Span | When | Attributes |
| --- | --- | --- |
| `env.load` | each `loadEnvFiles()` | `failure.code` on a returned failure |
| `env.init`, `env.set`, `env.encrypt_file`, `env.decrypt_file`, `env.rotate` | each env-file edit (`initEnvFile`, `setEnvFileValue`, `encryptEnvFile`, `decryptEnvFile`, `rotateEnvFiles`) | `failure.code` on a returned failure |
| `env.file.read`, `env.file.write` | each env-file read or write | `failure.code` on a returned failure |
| `env.reference.<provider>` | each secret-reference read through a provider CLI: `op`, `doppler`, `infisical` | `failure.code` on a returned failure |

The status is error for a throw or a fault (`isFault`, status 500 or higher); a 4xx failure leaves it unset. Paths, references, key bytes, values and raw causes are never attributes.

Metrics: `env.operation.duration` (histogram, ms; `env.operation`, `env.outcome` = `ok` or `failed`).

Not instrumented: `createEnv`, schemas, presets and the local text and crypto transforms — pure computation with no I/O.

## Documentation

Benchmarks: [docs/benchmarks.md](./docs/benchmarks.md).

- [Agent guide](docs/agent-guide.md): tasks and rules for agents.
- [Upgrade 0.0.11 to 0.1.0](docs/upgrades/0.0.11-to-0.1.0.md): what broke and how to migrate.
- [Upgrade 0.1.0 to 0.2.0](docs/upgrades/0.1.0-to-0.2.0.md): the Dot adapter moved to `@arki/dot/env`.
- The Dot adapter `@arki/dot/env` publishes `env` through `provides`. Consumers write `needs: { env: envPlugin.provides.env }`. See the [`@arki/dot`](https://www.npmjs.com/package/@arki/dot) package for plugin authoring and lifecycle.

## Support

Report bugs at [github.com/arki-labs/arki/issues](https://github.com/arki-labs/arki/issues).


## License

MIT. See [LICENSE](./LICENSE).
