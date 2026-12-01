/**
 * Sealing on the runtime's own WebCrypto: only the private key of the pair opens a sealed token,
 * a changed token never opens as something else, and rows written before sealing still read.
 */
import { describe, expect, it } from 'vitest';

import { isFailure } from '@arki/failure';

import { AUTH_ERROR_CODES } from './errors.js';
import { createSealKeys, isSealed, sealToken, unsealToken } from './seal.js';

const TOKEN = 'ya29.a0AfH6SMBx-access-token';

/** `sealed` with one character inside its ciphertext changed. */
function changed(sealed: string): string {
  const at = sealed.length - 10;
  return `${sealed.slice(0, at)}${sealed[at] === 'A' ? 'B' : 'A'}${sealed.slice(at + 1)}`;
}

describe('sealToken and unsealToken', () => {
  it('the private key of the pair opens what the public key sealed', async () => {
    const keys = await createSealKeys();
    const sealed = await sealToken(TOKEN, keys.publicKey);
    expect(sealed).toMatch(/^sealed:v1:[\w-]+$/);
    expect(sealed).not.toContain(TOKEN);
    expect(isSealed(sealed)).toBe(true);
    expect(await unsealToken(sealed, keys.privateKey)).toBe(TOKEN);
  });

  it('seals the same token to a different text each time, so equal tokens do not show', async () => {
    const keys = await createSealKeys();
    const first = await sealToken(TOKEN, keys.publicKey);
    const second = await sealToken(TOKEN, keys.publicKey);
    expect(first).not.toBe(second);
    expect(await unsealToken(second, keys.privateKey)).toBe(TOKEN);
  });

  it('keeps any text: empty, unicode, long', async () => {
    const keys = await createSealKeys();
    for (const value of ['', 'jeton-ăîșț-🔑', 'x'.repeat(4096)]) {
      expect(await unsealToken(await sealToken(value, keys.publicKey), keys.privateKey)).toBe(value);
    }
  });

  it("another pair's private key returns auth.seal_unopenable, never the token", async () => {
    const keys = await createSealKeys();
    const other = await createSealKeys();
    const opened = await unsealToken(await sealToken(TOKEN, keys.publicKey), other.privateKey);
    expect(isFailure(opened) && opened.code).toBe('auth.seal_unopenable');
  });

  it('a changed, cut or unknown-version value returns auth.seal_unopenable', async () => {
    const keys = await createSealKeys();
    const sealed = await sealToken(TOKEN, keys.publicKey);
    for (const value of [
      changed(sealed),
      sealed.slice(0, 40),
      sealed.slice(0, -1),
      sealed.replace('sealed:v1:', 'sealed:v2:'),
      'sealed:v1:not base64',
      'sealed:',
    ]) {
      const opened = await unsealToken(value, keys.privateKey);
      expect(isFailure(opened) && opened.code, value).toBe('auth.seal_unopenable');
    }
  });

  it('a value without the sealed: prefix passes through, so rows from before sealing keep working', async () => {
    const keys = await createSealKeys();
    expect(isSealed(TOKEN)).toBe(false);
    expect(await unsealToken(TOKEN, keys.privateKey)).toBe(TOKEN);
  });

  it('an already sealed value is not sealed twice', async () => {
    const keys = await createSealKeys();
    const sealed = await sealToken(TOKEN, keys.publicKey);
    expect(await sealToken(sealed, keys.publicKey)).toBe(sealed);
  });

  it('a key that does not parse throws ARKI_AUTH_E011, even for an unsealed value', async () => {
    const keys = await createSealKeys();
    const sealed = await sealToken(TOKEN, keys.publicKey);
    const invalid = { code: AUTH_ERROR_CODES.sealKeyInvalid };
    // The two keys swapped: the commonest slip when copying them into env.
    await expect(sealToken(TOKEN, keys.privateKey)).rejects.toMatchObject(invalid);
    await expect(unsealToken(sealed, keys.publicKey)).rejects.toMatchObject(invalid);
    await expect(unsealToken(TOKEN, keys.privateKey.slice(0, -1))).rejects.toMatchObject(invalid);
    // 64 characters, but not an X25519 key.
    await expect(unsealToken(sealed, 'A'.repeat(64))).rejects.toMatchObject(invalid);
  });
});
