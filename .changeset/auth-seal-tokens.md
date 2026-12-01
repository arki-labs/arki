---
"@arki/auth": patch
---

Seal OAuth provider tokens with a public key. New entry `@arki/auth/seal` (Node, Bun, Deno,
browser; WebCrypto only): `createSealKeys`, `sealToken`, `unsealToken`, `isSealed`, `SealUnopenable`. Each seal is
X25519 + HKDF-SHA-256 + AES-256-GCM, written as `sealed:v1:<base64url>`. `unsealToken` returns a
value without the `sealed:` prefix unchanged, so rows from before the switch keep working, and
returns the failure `SealUnopenable` (`auth.seal_unopenable`) for a sealed value that does not open;
check with `SealUnopenable.is(result)`.

New runtime option `sealTokens: { publicKey, privateKey? }`: the auth seals `accessToken`,
`refreshToken` and `idToken` before the engine writes them to the account table. A process with
only the public key signs people in and seals new tokens, but cannot open them. While it is set,
the engine's token routes `/get-access-token`, `/refresh-token` and `/account-info` answer 404. A
seal key that does not parse throws the new code `ARKI_AUTH_E011` (at boot for `sealTokens`).

Docs: README "Sealing provider tokens", the agent guide task "Seal provider tokens", `llms.txt`.
no demo impact: no demo signs in with an OAuth provider.
