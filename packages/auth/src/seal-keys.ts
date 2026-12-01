/**
 * The seal keys as text, checked by their schemas. Internal: `@arki/auth/seal` and the Postgres
 * builder both read keys through here, so a key is checked the same way at boot and at each call.
 *
 * Both keys are X25519 keys in base64url without padding: the public key is the raw 32 bytes, the
 * private key is its 48-byte PKCS#8 form (the only private-key form WebCrypto exports for X25519).
 */
import { bytesToHex } from '@noble/hashes/utils.js';

import { z } from '@arki/contracts';
import { isFailure } from '@arki/failure';
import { parse } from '@arki/schema';

import { AUTH_ERROR_CODES, AuthError } from './errors.js';

/** base64url without padding, as `createSealKeys` writes it. */
export function toBase64url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCodePoint(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

/** The bytes of base64url text. The caller's schema has already checked the alphabet. */
export function fromBase64url(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
  return Uint8Array.from(binary, character => character.codePointAt(0) ?? 0);
}

/** The 16 bytes, in hex, every X25519 PKCS#8 private key starts with: the algorithm id and the key's length. */
const X25519_PKCS8_PREFIX = '302e020100300506032b656e04220420';

/** 32 raw bytes are 43 base64url characters. */
const sealPublicKeySchema = z
  .string()
  .regex(/^[\w-]{43}$/)
  .transform(fromBase64url);

/** 48 PKCS#8 bytes are 64 base64url characters, and they start with the X25519 prefix. */
const sealPrivateKeySchema = z
  .string()
  .regex(/^[\w-]{64}$/)
  .transform(fromBase64url)
  .refine(bytes => bytesToHex(bytes.subarray(0, 16)) === X25519_PKCS8_PREFIX, 'not an X25519 private key');

const keySchemas = { public: sealPublicKeySchema, private: sealPrivateKeySchema };

/**
 * The bytes of a seal key, or `ARKI_AUTH_E011`. A key that does not parse is a configuration fault
 * (a truncated env value, the two keys swapped), never input to recover from, so it throws.
 */
export function sealKeyBytes(kind: keyof typeof keySchemas, text: unknown): Uint8Array<ArrayBuffer> {
  const bytes = parse(keySchemas[kind], text);
  if (isFailure(bytes)) {
    throw new AuthError(
      AUTH_ERROR_CODES.sealKeyInvalid,
      `[@arki/auth] The seal ${kind} key does not parse: it is the base64url text \`createSealKeys()\` returns as \`${kind}Key\`.`,
    );
  }
  return bytes;
}
