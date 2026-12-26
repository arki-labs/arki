/**
 * `@arki/auth/seal`: lock a provider token with a public key, open it with the private key.
 *
 * The process that stores tokens (the web server) holds only the public key: it can seal a token
 * the moment the provider hands it over, but it can never open a stored one. Only the process that
 * uses the tokens (a mail worker) holds the private key. A copy of the database alone opens nothing.
 *
 * Each seal is ECIES on WebCrypto, so it runs on Node, Bun, Deno and the browser with no
 * dependency: a fresh X25519 key pair per seal, X25519 key agreement with the recipient's public
 * key, HKDF-SHA-256 over the shared secret, then AES-256-GCM with a fresh 12-byte IV. The output is
 * `sealed:v2:<key id>:<base64url(ephemeral public key | iv | ciphertext and tag)>`.
 *
 * - The key id names the public key that sealed the value (`sealKeyId`), so a worker that holds an
 *   old and a new private key during a rotation picks the right one, and `sealedKeyId` shows which
 *   stored values still wait for a re-seal under the new key.
 * - The optional context (for example a row id and a column) is bound into the GCM associated data
 *   with the key id: a value copied to another row, or opened under another context, does not open.
 * - `sealed:v1:` values (no key id, no context) written by earlier versions still open. They carry
 *   no context, so they open under any context; seal them again on their next write.
 */
import { z } from '@arki/contracts';
import { defineFailure, invariant, isFailure } from '@arki/failure';
import { parse } from '@arki/schema';

import { fromBase64url, sealKeyBytes, toBase64url } from './seal-keys.js';

const SEALED_PREFIX = 'sealed:';
const V1_PREFIX = 'sealed:v1:';
const V2_PREFIX = 'sealed:v2:';
const X25519 = { name: 'X25519' } as const;
const PUBLIC_KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
/** Binds the derived key and the ciphertext to this format, so a v1 body never opens as another version. */
const V1_CONTEXT = new TextEncoder().encode('arki-auth-seal-v1');
/** The HKDF info of v2; its associated data adds the key id and the caller's context (`v2AssociatedData`). */
const V2_INFO = new TextEncoder().encode('arki-auth-seal-v2');
/** A key id is the first 8 bytes of SHA-256 of the raw public key: 11 base64url characters. */
const KEY_ID_BYTES = 8;

/** What `sealToken` and `unsealToken` bind a value to besides the key. */
type SealOptions = {
  /**
   * Where the value lives, for example `anaf_connections:anc_123:refresh_token`. The same context
   * must be given to open it. No context and an empty context are the same.
   */
  readonly context?: string;
};

/** The body bytes of a sealed value: long enough for the ephemeral key, the IV and the tag. */
const bodySchema = z
  .string()
  .regex(/^(?:[\w-]{4})*(?:[\w-]{2,3})?$/)
  .transform(fromBase64url)
  .refine(bytes => bytes.length >= PUBLIC_KEY_BYTES + IV_BYTES + TAG_BYTES, 'too short to be sealed');

/** A v2 sealed value: the key id that sealed it and its body bytes. */
const sealedV2Schema = z
  .string()
  .regex(/^sealed:v2:[\w-]{11}:/)
  .transform(value => ({ keyId: value.slice(V2_PREFIX.length, V2_PREFIX.length + 11), body: value.slice(V2_PREFIX.length + 12) }))
  .pipe(z.object({ keyId: z.string(), body: bodySchema }));

/** A v1 sealed value (no key id, no context), as its body bytes. */
const sealedV1Schema = z
  .string()
  .startsWith(V1_PREFIX)
  .transform(value => value.slice(V1_PREFIX.length))
  .pipe(bodySchema);

/**
 * A sealed value that does not open: it was changed after sealing, cut short, sealed for another
 * key pair, or written in a format this version does not read. The user cannot fix it; an operator
 * must check that the private key matches the public key that sealed the value.
 * @fix Give `unsealToken` the private key from the same `createSealKeys()` pair as the sealing public key. A value that was changed cannot be recovered: have the user connect the provider again.
 * @verify bun run test -- src/seal.test.ts
 */
export const SealUnopenable = defineFailure('auth.seal_unopenable', {
  status: 500,
  message: 'The sealed value does not open with this private key.',
});

/**
 * A new X25519 key pair for sealing, as base64url text that fits in an env var. Give `publicKey`
 * to every process that stores tokens and `privateKey` only to the process that uses them.
 */
export async function createSealKeys(): Promise<{ readonly publicKey: string; readonly privateKey: string }> {
  const pair = await crypto.subtle.generateKey(X25519, true, ['deriveBits']);
  const publicKey = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const privateKey = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey));
  return { publicKey: toBase64url(publicKey), privateKey: toBase64url(privateKey) };
}

/** `true` when `value` was written by `sealToken` (it starts with `sealed:`), of any format version. */
export function isSealed(value: string): boolean {
  return value.startsWith(SEALED_PREFIX);
}

/** The AES-256-GCM key both sides derive from the X25519 shared secret. */
async function contentKey(shared: ArrayBuffer, ephemeralPublicKey: Uint8Array<ArrayBuffer>, info: Uint8Array<ArrayBuffer>, usage: KeyUsage) {
  const material = await crypto.subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: ephemeralPublicKey, info },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    [usage],
  );
}

/**
 * The GCM associated data of a v2 value: the format, the key id and the context, each with its
 * length in front, so no two (key id, context) pairs give the same bytes.
 */
function v2AssociatedData(keyId: string, context: string): Uint8Array<ArrayBuffer> {
  const parts = [V2_INFO, new TextEncoder().encode(keyId), new TextEncoder().encode(context)];
  const out = new Uint8Array(parts.reduce((sum, part) => sum + 4 + part.length, 0));
  const view = new DataView(out.buffer);
  let at = 0;
  for (const part of parts) {
    view.setUint32(at, part.length);
    out.set(part, at + 4);
    at += 4 + part.length;
  }
  return out;
}

async function keyIdOfBytes(publicKey: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', publicKey));
  return toBase64url(digest.subarray(0, KEY_ID_BYTES));
}

/**
 * The key id `sealToken` writes for `publicKey`: 11 base64url characters derived from the key, so
 * it needs no configuration. Compare it with `sealedKeyId(stored)` to find the values still sealed
 * under an older key. Throws `ARKI_AUTH_E011` when `publicKey` does not parse.
 */
export async function sealKeyId(publicKey: string): Promise<string> {
  return keyIdOfBytes(sealKeyBytes('public', publicKey));
}

/**
 * The key id inside a sealed value, or `null` for a `sealed:v1:` value (it has none) and for a
 * value that is not sealed. It reads the text only; it does not check that the value opens.
 */
export function sealedKeyId(value: string): string | null {
  const parsed = parse(sealedV2Schema, value);
  return isFailure(parsed) ? null : parsed.keyId;
}

/**
 * Seals `value` with `publicKey`, bound to `options.context` when given. Every call gives a
 * different text, even for the same value. A value that is already sealed comes back unchanged, so
 * sealing twice never locks it twice. Throws `ARKI_AUTH_E011` when `publicKey` does not parse.
 */
export async function sealToken(value: string, publicKey: string, options: SealOptions = {}): Promise<string> {
  const recipientBytes = sealKeyBytes('public', publicKey);
  if (isSealed(value)) return value;
  const keyId = await keyIdOfBytes(recipientBytes);
  const recipient = await crypto.subtle.importKey('raw', recipientBytes, X25519, false, []);
  const ephemeral = await crypto.subtle.generateKey(X25519, true, ['deriveBits']);
  const ephemeralPublicKey = new Uint8Array(await crypto.subtle.exportKey('raw', ephemeral.publicKey));
  const shared = await crypto.subtle.deriveBits({ name: 'X25519', public: recipient }, ephemeral.privateKey, 256);
  const key = await contentKey(shared, ephemeralPublicKey, V2_INFO, 'encrypt');
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: v2AssociatedData(keyId, options.context ?? '') },
      key,
      new TextEncoder().encode(value),
    ),
  );
  const body = new Uint8Array(PUBLIC_KEY_BYTES + IV_BYTES + ciphertext.length);
  body.set(ephemeralPublicKey, 0);
  body.set(iv, PUBLIC_KEY_BYTES);
  body.set(ciphertext, PUBLIC_KEY_BYTES + IV_BYTES);
  return `${V2_PREFIX}${keyId}:${toBase64url(body)}`;
}

/** A private key ready for X25519, with the key id of its public half. */
async function recipientOf(privateBytes: Uint8Array<ArrayBuffer>) {
  const key = await crypto.subtle.importKey('pkcs8', privateBytes, X25519, true, ['deriveBits']);
  const jwk = await crypto.subtle.exportKey('jwk', key);
  // WebCrypto always exports the public half (`x`) with an X25519 private key.
  invariant(jwk.x !== undefined, 'an X25519 private key exports its public half');
  const keyId = await keyIdOfBytes(fromBase64url(jwk.x));
  return { key, keyId };
}

/** Opens one body with one private key, or returns `null` when the tag check or the key agreement fails. */
async function openBody(body: Uint8Array<ArrayBuffer>, recipient: CryptoKey, info: Uint8Array<ArrayBuffer>, additionalData: Uint8Array<ArrayBuffer>) {
  const ephemeralPublicKey = body.slice(0, PUBLIC_KEY_BYTES);
  const iv = body.slice(PUBLIC_KEY_BYTES, PUBLIC_KEY_BYTES + IV_BYTES);
  const ciphertext = body.slice(PUBLIC_KEY_BYTES + IV_BYTES);
  try {
    const ephemeral = await crypto.subtle.importKey('raw', ephemeralPublicKey, X25519, false, []);
    const shared = await crypto.subtle.deriveBits({ name: 'X25519', public: ephemeral }, recipient, 256);
    const key = await contentKey(shared, ephemeralPublicKey, info, 'decrypt');
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData }, key, ciphertext));
  } catch {
    // The GCM tag check failed (changed data, another key, another context), or the ephemeral key
    // is a low-order point the key agreement refuses: both mean this value does not open.
    return null;
  }
}

/**
 * Opens a value `sealToken` wrote, with the private key of the same pair and the same context.
 *
 * - `privateKey` may be a list: the current key and the keys of earlier pairs a rotation still
 *   needs. A v2 value opens with the key whose public half has its key id; a v1 value tries each.
 * - A value without the `sealed:` prefix comes back unchanged: rows written before sealing was
 *   turned on keep working, and are sealed on their next write.
 * - A `sealed:v1:` value has no context and opens under any `options.context`.
 * - A sealed value that does not open (changed, cut short, sealed for another key, another context,
 *   an unknown format version) returns the `SealUnopenable` failure (`auth.seal_unopenable`); check
 *   with `SealUnopenable.is(result)`.
 * - Throws `ARKI_AUTH_E011` when a private key does not parse: that is configuration, not data.
 */
export async function unsealToken(value: string, privateKey: string | readonly string[], options: SealOptions = {}) {
  const privateBytes = (typeof privateKey === 'string' ? [privateKey] : privateKey).map(key => sealKeyBytes('private', key));
  if (!isSealed(value)) return value;
  const v2 = parse(sealedV2Schema, value);
  if (!isFailure(v2)) {
    for (const bytes of privateBytes) {
      const recipient = await recipientOf(bytes);
      if (recipient.keyId !== v2.keyId) continue;
      const opened = await openBody(v2.body, recipient.key, V2_INFO, v2AssociatedData(v2.keyId, options.context ?? ''));
      return opened ?? SealUnopenable();
    }
    return SealUnopenable();
  }
  const v1 = parse(sealedV1Schema, value);
  if (isFailure(v1)) return SealUnopenable();
  for (const bytes of privateBytes) {
    const recipient = await recipientOf(bytes);
    const opened = await openBody(v1, recipient.key, V1_CONTEXT, V1_CONTEXT);
    if (opened !== null) return opened;
  }
  return SealUnopenable();
}
