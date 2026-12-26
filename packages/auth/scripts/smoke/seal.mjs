// Cross-runtime smoke test for `@arki/auth/seal`, run by `bun run test:runtimes` under Node, Bun,
// Deno and a browser (not Hermes: it has no WebCrypto X25519). It loads the entry through the
// package's export map. `src/seal.test.ts` covers the details.

import { AUTH_ERROR_CODES, isAuthError } from '@arki/auth';
import { createSealKeys, isSealed, sealToken, unsealToken } from '@arki/auth/seal';

const keys = await createSealKeys();
const other = await createSealKeys();
const sealed = await sealToken('ya29.access-token', keys.publicKey);
const again = await sealToken('ya29.access-token', keys.publicKey);
const opened = await unsealToken(sealed, keys.privateKey);
const wrongKey = await unsealToken(sealed, other.privateKey);
// One character inside the ciphertext, changed.
const at = sealed.length - 10;
const tampered = await unsealToken(
  `${sealed.slice(0, at)}${sealed[at] === 'A' ? 'B' : 'A'}${sealed.slice(at + 1)}`,
  keys.privateKey,
);
const codeOf = result => (typeof result === 'object' && result !== null ? result.code : result);
const plain = await unsealToken('written-before-sealing', keys.privateKey);
const bound = await sealToken('ya29.access-token', keys.publicKey, { context: 'row-1' });
const otherRow = await unsealToken(bound, keys.privateKey, { context: 'row-2' });
const keyring = await unsealToken(bound, [other.privateKey, keys.privateKey], { context: 'row-1' });

let badKey;
try {
  await sealToken('x', keys.privateKey);
} catch (error) {
  badKey = error;
}

const checks = [
  ['a public key is 43 base64url characters', /^[A-Za-z0-9_-]{43}$/.test(keys.publicKey), true],
  ['a private key is 64 base64url characters', /^[A-Za-z0-9_-]{64}$/.test(keys.privateKey), true],
  ['a sealed value starts with sealed:v2:', sealed.startsWith('sealed:v2:'), true],
  ['isSealed sees a sealed value', isSealed(sealed), true],
  ['the same value seals to a different text each time', sealed === again, false],
  ['the private key opens it', opened, 'ya29.access-token'],
  ['another private key returns the failure', codeOf(wrongKey), 'auth.seal_unopenable'],
  ['a changed value returns the failure', codeOf(tampered), 'auth.seal_unopenable'],
  ['an unsealed value passes through', plain, 'written-before-sealing'],
  ['a value sealed for one context does not open under another', codeOf(otherRow), 'auth.seal_unopenable'],
  ['a list of private keys opens with the one the key id names', keyring, 'ya29.access-token'],
  ['a key that does not parse throws E011', isAuthError(badKey) && badKey.code, AUTH_ERROR_CODES.sealKeyInvalid],
];

const runtime =
  typeof Deno !== 'undefined'
    ? `deno ${Deno.version.deno}`
    : typeof Bun !== 'undefined'
      ? `bun ${Bun.version}`
      : typeof navigator !== 'undefined' && navigator.userAgent && !navigator.userAgent.includes('Node')
        ? `browser ${navigator.userAgent}`
        : `node ${globalThis.process?.versions?.node}`;

let failed = 0;
for (const [name, actual, expected] of checks) {
  if (actual !== expected) {
    failed++;
    console.error(`FAIL ${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

const summary = `${runtime}: ${checks.length - failed}/${checks.length} seal smoke checks passed`;
if (failed > 0) {
  console.error(summary);
  if (typeof globalThis.process !== 'undefined') globalThis.process.exit(1);
  throw new Error(summary);
}
console.log(summary);
