/**
 * Sealing on the runtime's own WebCrypto: only the private key of the pair opens a sealed token,
 * a changed token never opens as something else, and rows written before sealing still read.
 * A context binds a token to its row (a copy into another row does not open), and the key id lets
 * a worker hold an old and a new key while stored tokens move to the new pair.
 */
import { describe, expect, it } from 'vitest';

import { isFailure } from '@arki/failure';

import { AUTH_ERROR_CODES } from './errors.js';
import { createSealKeys, isSealed, sealedKeyId, sealKeyId, sealToken, unsealToken } from './seal.js';

const TOKEN = 'ya29.a0AfH6SMBx-access-token';

/** A token sealed by the v1 format (0.x before key ids and contexts), with the pair that sealed it. */
const V1 = {
  privateKey: 'MC4CAQAwBQYDK2VuBCIEIG-CqWEhuliGoAE1U4xnj4rU89BlTWnmQcMpoEHPTO-y',
  sealed: 'sealed:v1:0AqN8ATwjEXxeFxMFAnsolv-Y_EMGlp3QjTdM05o_V_Fz8JRPuZMiCDaVC6aMAD4nCSEAmEilBspub3Reun80BCEDXiP4XqPws32bRmzeWMZg9uHwm1P5w',
};

/** `sealed` with one character inside its ciphertext changed. */
function changed(sealed: string): string {
  const at = sealed.length - 10;
  return `${sealed.slice(0, at)}${sealed[at] === 'A' ? 'B' : 'A'}${sealed.slice(at + 1)}`;
}

describe('sealToken and unsealToken', () => {
  it('the private key of the pair opens what the public key sealed', async () => {
    const keys = await createSealKeys();
    const sealed = await sealToken(TOKEN, keys.publicKey);
    expect(sealed).toMatch(/^sealed:v2:[\w-]{11}:[\w-]+$/);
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
      sealed.replace('sealed:v2:', 'sealed:v3:'),
      sealed.replace('sealed:v2:', 'sealed:v1:'),
      'sealed:v1:not base64',
      'sealed:v2:not base64',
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

  it('a token sealed for one row does not open for another row or without its context', async () => {
    const keys = await createSealKeys();
    const sealed = await sealToken(TOKEN, keys.publicKey, { context: 'connections:anc_1:refresh_token' });
    expect(await unsealToken(sealed, keys.privateKey, { context: 'connections:anc_1:refresh_token' })).toBe(TOKEN);
    for (const context of ['connections:anc_2:refresh_token', 'connections:anc_1:access_token', undefined]) {
      const opened = await unsealToken(sealed, keys.privateKey, { context });
      expect(isFailure(opened) && opened.code, String(context)).toBe('auth.seal_unopenable');
    }
    // No context and the empty context are the same binding.
    const plain = await sealToken(TOKEN, keys.publicKey);
    expect(await unsealToken(plain, keys.privateKey, { context: '' })).toBe(TOKEN);
  });

  it('a value sealed by v1 still opens, under any context, with its key alone or in a list', async () => {
    const other = await createSealKeys();
    expect(await unsealToken(V1.sealed, V1.privateKey)).toBe(TOKEN);
    expect(await unsealToken(V1.sealed, [other.privateKey, V1.privateKey], { context: 'connections:anc_1:refresh_token' })).toBe(TOKEN);
    expect(sealedKeyId(V1.sealed)).toBeNull();
    const opened = await unsealToken(V1.sealed, other.privateKey);
    expect(isFailure(opened) && opened.code).toBe('auth.seal_unopenable');
  });

  it('the key id names the public key, so a worker holding the new and the old key opens both', async () => {
    const old = await createSealKeys();
    const current = await createSealKeys();
    const before = await sealToken(TOKEN, old.publicKey, { context: 'row-1' });
    const after = await sealToken(TOKEN, current.publicKey, { context: 'row-1' });
    expect(sealedKeyId(before)).toBe(await sealKeyId(old.publicKey));
    expect(sealedKeyId(after)).toBe(await sealKeyId(current.publicKey));
    expect(await sealKeyId(old.publicKey)).not.toBe(await sealKeyId(current.publicKey));
    expect(sealedKeyId(TOKEN)).toBeNull();
    const keyring = [current.privateKey, old.privateKey];
    expect(await unsealToken(before, keyring, { context: 'row-1' })).toBe(TOKEN);
    expect(await unsealToken(after, keyring, { context: 'row-1' })).toBe(TOKEN);
    // Once the old key is dropped, a value still sealed under it does not open.
    const dropped = await unsealToken(before, [current.privateKey], { context: 'row-1' });
    expect(isFailure(dropped) && dropped.code).toBe('auth.seal_unopenable');
    // A key id swapped for the other key's does not open either: the key id is bound into the tag.
    const swapped = before.replace(sealedKeyId(before) ?? '', sealedKeyId(after) ?? '');
    const opened = await unsealToken(swapped, keyring, { context: 'row-1' });
    expect(isFailure(opened) && opened.code).toBe('auth.seal_unopenable');
  });
});
