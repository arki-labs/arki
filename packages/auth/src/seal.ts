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
 * `sealed:v1:<base64url(ephemeral public key | iv | ciphertext and tag)>`; the version lets a later
 * format live beside this one.
 */
import { z } from '@arki/contracts';
import { defineFailure, isFailure } from '@arki/failure';
import { parse } from '@arki/schema';

import { fromBase64url, sealKeyBytes, toBase64url } from './seal-keys.js';

const SEALED_PREFIX = 'sealed:';
const V1_PREFIX = 'sealed:v1:';
const X25519 = { name: 'X25519' } as const;
const PUBLIC_KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
/** Binds the derived key and the ciphertext to this format, so a v1 body never opens as another version. */
const V1_CONTEXT = new TextEncoder().encode('arki-auth-seal-v1');

/**
 * A v1 sealed value, as its body bytes: base64url of a whole number of bytes (never 1 character
 * past a group of 4), long enough for the ephemeral key, the IV and the tag.
 */
const sealedV1Schema = z
  .string()
  .regex(/^sealed:v1:(?:[\w-]{4})*(?:[\w-]{2,3})?$/)
  .transform(value => fromBase64url(value.slice(V1_PREFIX.length)))
  .refine(bytes => bytes.length >= PUBLIC_KEY_BYTES + IV_BYTES + TAG_BYTES, 'too short to be sealed');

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
async function contentKey(shared: ArrayBuffer, ephemeralPublicKey: Uint8Array<ArrayBuffer>, usage: KeyUsage) {
  const material = await crypto.subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: ephemeralPublicKey, info: V1_CONTEXT },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    [usage],
  );
}

/**
 * Seals `value` with `publicKey`. Every call gives a different text, even for the same value. A
 * value that is already sealed comes back unchanged, so sealing twice never locks it twice.
 * Throws `ARKI_AUTH_E011` when `publicKey` does not parse.
 */
export async function sealToken(value: string, publicKey: string): Promise<string> {
  const recipientBytes = sealKeyBytes('public', publicKey);
  if (isSealed(value)) return value;
  const recipient = await crypto.subtle.importKey('raw', recipientBytes, X25519, false, []);
  const ephemeral = await crypto.subtle.generateKey(X25519, true, ['deriveBits']);
  const ephemeralPublicKey = new Uint8Array(await crypto.subtle.exportKey('raw', ephemeral.publicKey));
  const shared = await crypto.subtle.deriveBits({ name: 'X25519', public: recipient }, ephemeral.privateKey, 256);
  const key = await contentKey(shared, ephemeralPublicKey, 'encrypt');
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: V1_CONTEXT },
      key,
      new TextEncoder().encode(value),
    ),
  );
  const body = new Uint8Array(PUBLIC_KEY_BYTES + IV_BYTES + ciphertext.length);
  body.set(ephemeralPublicKey, 0);
  body.set(iv, PUBLIC_KEY_BYTES);
  body.set(ciphertext, PUBLIC_KEY_BYTES + IV_BYTES);
  return `${V1_PREFIX}${toBase64url(body)}`;
}

/**
 * Opens a value `sealToken` wrote, with the private key of the same pair.
 *
 * - A value without the `sealed:` prefix comes back unchanged: rows written before sealing was
 *   turned on keep working, and are sealed on their next write.
 * - A sealed value that does not open (changed, cut short, sealed for another key, an unknown
 *   format version) returns the `SealUnopenable` failure (`auth.seal_unopenable`); check with
 *   `SealUnopenable.is(result)`.
 * - Throws `ARKI_AUTH_E011` when `privateKey` does not parse: that is configuration, not data.
 */
export async function unsealToken(value: string, privateKey: string) {
  const privateBytes = sealKeyBytes('private', privateKey);
  if (!isSealed(value)) return value;
  const bytes = parse(sealedV1Schema, value);
  if (isFailure(bytes)) return SealUnopenable();
  const recipient = await crypto.subtle.importKey('pkcs8', privateBytes, X25519, false, ['deriveBits']);
  const ephemeralPublicKey = bytes.slice(0, PUBLIC_KEY_BYTES);
  const iv = bytes.slice(PUBLIC_KEY_BYTES, PUBLIC_KEY_BYTES + IV_BYTES);
  const ciphertext = bytes.slice(PUBLIC_KEY_BYTES + IV_BYTES);
  try {
    const ephemeral = await crypto.subtle.importKey('raw', ephemeralPublicKey, X25519, false, []);
    const shared = await crypto.subtle.deriveBits({ name: 'X25519', public: ephemeral }, recipient, 256);
    const key = await contentKey(shared, ephemeralPublicKey, 'decrypt');
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: V1_CONTEXT }, key, ciphertext);
    return new TextDecoder().decode(plain);
  } catch {
    // The GCM tag check failed (changed data, another key), or the ephemeral key is a low-order
    // point the key agreement refuses: both mean this value does not open.
    return SealUnopenable();
  }
}
