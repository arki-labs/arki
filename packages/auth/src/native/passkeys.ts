/**
 * Passkeys in a native app (React Native, Expo). The browser client runs a passkey ceremony with
 * `navigator.credentials`, which a native app does not have. Here the same ceremony runs against
 * the engine's passkey routes through the app's auth client fetch (`authClient.$fetch`), so the
 * session cookie and the ceremony's challenge cookie travel as they do for every other auth call.
 * The device half is passed in: `Passkey` from `react-native-passkey` fits {@link PasskeyDevice}.
 *
 * The phone proves it may use the website's passkeys through files on that website: iOS reads
 * `/.well-known/apple-app-site-association` (`webcredentials`), Android reads
 * `/.well-known/assetlinks.json` (`get_login_creds`). An Android answer names the origin
 * `android:apk-key-hash:<hash>`, which the server accepts once `runtime().passkeyOrigins` lists it.
 */
import { z } from 'zod';

import { defineFailure, isFailure } from '@arki/failure';
import { ensure, is } from '@arki/schema';

import { errorField, log } from '../log.js';

/**
 * The person closed the device's prompt (or it timed out) before choosing a passkey.
 * @fix Nothing to fix: offer the action again.
 * @verify bun run test -- src/native/passkeys.test.ts
 */
export const PasskeyCancelled = defineFailure('auth.passkey_cancelled', {
  status: 400,
  message: 'The passkey prompt was closed.',
});

/**
 * The device refused the ceremony: no passkey for this site, passkeys not supported, or the app is
 * not associated with the website (`BadConfiguration`). `error` is the device's own error name.
 * @fix Check the error name; for `BadConfiguration` serve the website's association file for this app.
 * @verify bun run test -- src/native/passkeys.test.ts
 */
export const PasskeyDeviceFailed = defineFailure('auth.passkey_device_failed', {
  status: 400,
  data: z.object({ error: z.string() }),
  message: 'The device could not use a passkey ({error}).',
});

/**
 * The server answered a passkey route with an error. `code` is the engine's error code, such as
 * `SESSION_NOT_FRESH` when adding a passkey needs a recent sign-in, or `null` when it sent none.
 * @fix Read `code`: sign in again for `SESSION_NOT_FRESH`, check the server's passkey origins otherwise.
 * @verify bun run test -- src/native/passkeys.test.ts
 */
export const PasskeyRefused = defineFailure('auth.passkey_refused', {
  status: 400,
  data: z.object({ status: z.number().int(), code: z.string().nullable() }),
  message: 'The server refused the passkey request ({status}).',
});

/**
 * The request never got an answer: the phone is offline or the server is down.
 * @fix Retry once the connection is back.
 * @verify bun run test -- src/native/passkeys.test.ts
 */
export const PasskeyUnreachable = defineFailure('auth.passkey_unreachable', {
  status: 503,
  message: 'The server could not be reached.',
});

/** WebAuthn creation options in JSON, as the engine sends them. Fields not named pass through to the device. */
export type PasskeyRegisterOptions = {
  challenge: string;
  rp: { id: string; name: string };
  user: { id: string; name: string; displayName: string };
  pubKeyCredParams: { type: 'public-key'; alg: number }[];
  [field: string]: unknown;
};

/** WebAuthn request options in JSON, as the engine sends them. Fields not named pass through to the device. */
export type PasskeyAuthenticateOptions = { challenge: string; rpId: string; [field: string]: unknown };

/** One stored passkey of the signed-in person. `name` is what they called it, if anything. */
export type StoredPasskey = { id: string; name: string | null; createdAt: Date };

// The schemas below check the server's answers; `passkeys.test-d.ts` locks each to its type above.

/** @internal */
export const registerOptionsSchema = z
  .object({
    challenge: z.string(),
    rp: z.object({ id: z.string(), name: z.string() }),
    user: z.object({ id: z.string(), name: z.string(), displayName: z.string() }),
    pubKeyCredParams: z.array(z.object({ type: z.literal('public-key'), alg: z.number() })),
  })
  .loose();

/** @internal */
export const authenticateOptionsSchema = z.object({ challenge: z.string(), rpId: z.string() }).loose();

/** The device's answer: a public key credential in JSON. The engine checks the rest. */
const credentialSchema = z
  .object({
    id: z.string(),
    rawId: z.string(),
    type: z.literal('public-key'),
    response: z.object({ clientDataJSON: z.string() }).loose(),
  })
  .loose();

/** One stored passkey, as the list and the registration routes answer. @internal */
export const passkeySchema = z.object({
  id: z.string(),
  name: z
    .string()
    .nullish()
    // eslint-disable-next-line unicorn/prefer-default-parameters -- `nullish()` also yields null, which a default parameter would not replace
    .transform(name => name ?? null),
  createdAt: z.coerce.date(),
});

/** The engine answers a delete with `{ status: true }` or nothing; either way it is done. */
const deletedSchema = z.unknown().transform((): null => null);
const signedInSchema = z.object({ user: z.object({ id: z.string() }).loose() }).loose();
const serverErrorSchema = z.object({ status: z.number().int(), code: z.string().optional() }).loose();
/** `react-native-passkey` throws `{ error, message }`; a browser throws a `DOMException` with a `name`. */
const deviceErrorSchema = z.union([z.object({ error: z.string() }), z.object({ name: z.string() })]);

/** Device error names that mean the person stopped the prompt rather than a fault. */
const CANCELLED_ERRORS: ReadonlySet<string> = new Set([
  'UserCancelled',
  'Interrupted',
  'Aborted',
  'TimedOut',
  'NotAllowedError',
  'AbortError',
]);

/** The platform passkey API. `Passkey` from `react-native-passkey` fits it as it is. */
export type PasskeyDevice = {
  create(options: PasskeyRegisterOptions): Promise<unknown>;
  get(options: PasskeyAuthenticateOptions): Promise<unknown>;
};

/**
 * The auth client's fetch (`authClient.$fetch`): a path under the auth base path in, the parsed
 * body or the error out. Its cookie handling is what carries the session.
 */
export type AuthFetch = (
  path: string,
  options: { readonly method: 'GET' | 'POST'; readonly body?: Readonly<Record<string, unknown>> },
) => Promise<{ readonly data: unknown; readonly error: unknown }>;

/** Calls one passkey route; the answer is checked by `schema` (a malformed answer is a server bug and throws). */
async function request<S extends z.ZodType>(
  fetch: AuthFetch,
  path: string,
  schema: S,
  body?: Readonly<Record<string, unknown>>,
) {
  let answer: Awaited<ReturnType<AuthFetch>>;
  try {
    answer = await fetch(path, body === undefined ? { method: 'GET' } : { method: 'POST', body });
  } catch (error_) {
    log.debug('Passkey request {path} got no answer.', { path, error: errorField(error_) });
    return PasskeyUnreachable({ cause: error_ });
  }
  if (answer.error === null || answer.error === undefined) return ensure(answer.data, schema);
  const error = ensure(answer.error, serverErrorSchema);
  log.debug('Passkey request {path} was refused: {status} {code}.', { path, status: error.status, code: error.code });
  return PasskeyRefused({ status: error.status, code: error.code ?? null });
}

/** Runs one device prompt; a thrown device error becomes a cancel or a device failure. */
async function prompt(run: () => Promise<unknown>) {
  let answer: unknown;
  try {
    answer = await run();
  } catch (error_) {
    const cause = error_;
    const named = deviceErrorSchema.safeParse(cause);
    const error = named.success ? ('error' in named.data ? named.data.error : named.data.name) : 'Unknown';
    log.debug('The passkey prompt ended with {error}.', { error });
    return CANCELLED_ERRORS.has(error) ? PasskeyCancelled({ cause }) : PasskeyDeviceFailed({ error }, { cause });
  }
  if (!is(answer, credentialSchema)) return PasskeyDeviceFailed({ error: 'MalformedAnswer' });
  return answer;
}

/**
 * Passkeys for the signed-in person of a native app: add one, sign in with one (which makes the
 * session fresh again), list and delete them. Every call returns its value or a failure.
 *
 * @example
 * import { Passkey } from 'react-native-passkey';
 * const passkeys = nativePasskeys({ fetch: authClient.$fetch, device: Passkey });
 * const added = await passkeys.add('iPhone');
 * if (PasskeyRefused.is(added) && added.data.code === 'SESSION_NOT_FRESH') askToSignInAgain();
 */
export function nativePasskeys({ fetch, device }: { readonly fetch: AuthFetch; readonly device: PasskeyDevice }) {
  return {
    /** Creates a passkey on the device and stores it for the signed-in person. Needs a fresh session. */
    async add(name?: string) {
      const options = await request(fetch, '/passkey/generate-register-options', registerOptionsSchema);
      if (isFailure(options)) return options;
      const credential = await prompt(() => device.create(options));
      if (isFailure(credential)) return credential;
      const body = name === undefined ? { response: credential } : { response: credential, name };
      return request(fetch, '/passkey/verify-registration', passkeySchema, body);
    },

    /** Signs in with a passkey on the device. The new session is fresh; its cookie replaces the old one. */
    async signIn() {
      const options = await request(fetch, '/passkey/generate-authenticate-options', authenticateOptionsSchema);
      if (isFailure(options)) return options;
      const credential = await prompt(() => device.get(options));
      if (isFailure(credential)) return credential;
      const signedIn = await request(fetch, '/passkey/verify-authentication', signedInSchema, { response: credential });
      if (isFailure(signedIn)) return signedIn;
      return { userId: signedIn.user.id };
    },

    /** The signed-in person's passkeys, oldest first as the engine stores them. */
    async list() {
      return request(fetch, '/passkey/list-user-passkeys', z.array(passkeySchema));
    },

    /** Deletes one of the signed-in person's passkeys. */
    async remove(id: string) {
      const removed = await request(fetch, '/passkey/delete-passkey', deletedSchema, { id });
      if (isFailure(removed)) return removed;
      return { id };
    },
  };
}

/** The passkey API {@link nativePasskeys} returns. */
export type NativePasskeys = ReturnType<typeof nativePasskeys>;
