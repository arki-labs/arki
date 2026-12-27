# @arki/auth

## 0.10.0

### Minor Changes

- 27e62db: `@arki/auth/seal`: `sealToken` and `unsealToken` take an optional `{ context }` that is bound into the AES-GCM associated data, so a sealed value copied to another row or column does not open. Sealed values now carry a key id (`sealed:v2:<key id>:...`, read with `sealedKeyId`, computed with `sealKeyId`), and `unsealToken` takes a list of private keys, so a worker can hold the old and the new key during a rotation. `sealed:v1:` values still open (without a context check); older versions of the package cannot read `sealed:v2:` values.

### Patch Changes

- 8cd9867: `createSignInHandlers`: a password sign-in that still needs a two-factor code no longer also navigates to `redirectTo`, which raced the code page and left the user signed out on the sign-in page.
- d484d6d: Added `secondFactorPlugins({ issuer, codePage, allowPasswordless })` to `@arki/auth/pg` and `@arki/auth/sqlite`: the engine's `twoFactor` plugin plus a gate. The engine alone challenges only the password sign-in; the gate also challenges the magic link and OAuth callbacks (`/callback/:id`, `/oauth2/callback/:providerId`), sending the browser to `codePage` with only the pending cookie, and `/two-factor/disable` needs a current TOTP code. Needs a `TwoFactor` table and a `twoFactorEnabled` user column. `@arki/auth/testing` adds `authenticatorCode(totpURI)`, the current code for a test to send.

  no demo impact: the demos do not use a second factor.

- Updated dependencies [53c1f0a]
  - @arki/http@0.6.1
  - @arki/kv@0.7.1
  - @arki/mail@0.6.4

## 0.9.0

### Minor Changes

- 1a7bbea: `createAuth` `on` takes six new observers: `memberAdded`, `memberRoleChanged`, `memberRemoved`, `invitationSent`, `invitationAccepted` and `invitationCancelled`. The engine calls them after it has made the change. A throwing observer is logged and the response stays. The member events carry the member only, because the engine does not say who acted.
- aeca16c: `AuthTables` takes an optional `TwoFactor` table. When it is set, `engineSchema` maps it to the engine's `twoFactor` model, so an app can pass better-auth's `twoFactor` plugin in `plugins` without the engine failing with "Missing tables twoFactor".

### Patch Changes

- 2ebfd00: The `members` table made by `createWorkspaceTables` now has an index on `(organization_id, user_id)`. Looking up one person's membership in a workspace no longer scans the table. Apps that use these tables get a new index in their next generated migration.
- 0c15a67: Two new options. `workspaces.lifecycle: 'app'` closes the engine's `/organization/create`, `/organization/update` and `/organization/delete` routes (they answer 404), for an app that creates, renames and deletes workspaces in its own code with its own limits. `runtime().turnstile: { secretKey, paths }` checks a Cloudflare Turnstile token (header `x-captcha-response`) before the named engine routes, such as `/sign-up/email`.

  Docs: README section "App-owned workspaces and a bot check on sign-up", and a task in `docs/agent-guide.md`.
  no demo impact: no demo uses workspaces with an app-owned lifecycle or a sign-up bot check.

- 0c15a67: `mailBrand` can return a `locale`. The auth mail is sent with it, so a custom template reads it as `context.locale` and writes the magic link, verify and reset mails in the reader's language.
- Updated dependencies [6aa6f4e]
- Updated dependencies [3b124ee]
- Updated dependencies [c07c33e]
- Updated dependencies [68cba94]
- Updated dependencies [2bdee2f]
- Updated dependencies [f4e6c59]
- Updated dependencies [83ef63c]
- Updated dependencies [29a3aa4]
- Updated dependencies [f873b11]
- Updated dependencies [78643df]
  - @arki/http@0.6.0
  - @arki/ui@0.3.1
  - @arki/mail@0.6.3
  - @arki/dot@0.11.3
  - @arki/testing@0.6.0
  - @arki/kv@0.7.0
  - @arki/db@0.7.2

## 0.8.0

### Minor Changes

- c3dce8d: New `authCookiePrefix(definition)`: the prefix of an app's auth cookies (`auth-<app key>`). A phone app passes it as the Expo client's `cookiePrefix`; without it the client keeps only `better-auth.*` cookies and drops the session after every sign-in.
- 062093a: The auth env preset (`@arki/auth/env`) drops `RESEND_API_KEY` and declares `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_EMAIL_API_TOKEN` instead, both optional, for `cloudflare()` from `@arki/mail/http/cloudflare`. Breaking in 0.x: an app that read `env.RESEND_API_KEY` from the preset must read the Cloudflare keys, or declare `RESEND_API_KEY` itself. See `docs/upgrades/0.7.1-to-0.8.0.md`.

  Docs: README env example and `docs/examples/fixture.ts`.
  no demo impact: no demo reads the preset's mail key.

- 21f280b: The integration tester's `onSetup` and `onUserCreate` hooks may now return the users as stored. An app that creates test users by signing them up through its auth system does not choose their ids; the auth system does. `onSetup` returns the `TesterUsers` it stored and `onUserCreate` returns the `TestUser` it stored, and the tester then uses those users (and their ids) for `getUser()`, `asUser()`, `asModerator()`, `asAdmin()`, `createUser()` and the callers they build. A hook that returns nothing keeps the users it was given, so existing testers work unchanged.

  no docs impact: no doc page covers the tester hooks; their JSDoc says what to return. no demo impact: no demo uses the integration tester.

- 4864038: `@electric-sql/pglite` is a peer dependency for the in-process Postgres test setup. Its range is now `^0.6.4`. Upgrade steps: `docs/upgrades/0.7.1-to-0.8.0.md`.

  no docs impact: the upgrade guide is the docs change.
  no demo impact: demos pick up the new versions from the catalog.

### Patch Changes

- 2a96ccf: Zod moves to 4.6.7. 4.6.5 has CVE-2023-54404 (GHSA-mrhx-c7xc-m3w5): validating an oversized constrained collection can exhaust memory. Every library pins the same exact version, so apps get one Zod copy. No docs impact: no API changed. No demo impact: demos take the same catalog.
- 378c243: The shared test containers now reach Vitest workers. `setupGlobalTestContainers` puts their addresses in `process.env` (`ARKI_TEST_POSTGRES_URL`, `ARKI_TEST_REDIS_URL`) instead of on `globalThis`, which worker processes never see; `POSTGRES_GLOBAL_KEY` and `REDIS_GLOBAL_KEY` are replaced by `POSTGRES_URL_ENV_KEY` and `REDIS_URL_ENV_KEY`. Before, every test file started its own Postgres and Redis. The integration tester gives each test file its own database and Redis namespace in the shared containers, so files stay as isolated as before.
- d536613: Added `@arki/auth/native`: `nativePasskeys({ fetch, device })` runs passkey ceremonies in a React Native or Expo app. It calls the engine's passkey routes through the app's auth client fetch (`authClient.$fetch`, so the session and challenge cookies travel), and the platform passkey API (`Passkey` from `react-native-passkey`) answers on the device. `add`, `signIn`, `list` and `remove` return their value or one of `auth.passkey_cancelled`, `auth.passkey_device_failed`, `auth.passkey_refused` (with the engine's code, such as `SESSION_NOT_FRESH`) and `auth.passkey_unreachable`. A passkey sign-in makes a stale session fresh again.

  Added `runtime().passkeyOrigins` to `@arki/auth/pg` and `@arki/auth/sqlite`: more origins a passkey answer may name besides the origin of `url`, for a native Android app's `android:apk-key-hash:<hash>`. Boot refuses an entry that is neither an http(s) origin nor an Android app origin, and refuses the option when the `passkey` method is off.

  Docs: README "Public imports", `llms.txt`.
  no demo impact: no demo has a native app.

- 4864038: Dependencies move to their latest versions (December 2026 upgrade). Lint fixes from the newer lint rules change no behaviour.

  no docs impact: the upgrade guide covers it; the package docs name no dependency versions.
  no demo impact: demos pick up the new versions from the catalog.

- Updated dependencies [b06a9aa]
- Updated dependencies [8255d28]
- Updated dependencies [2a96ccf]
- Updated dependencies [062093a]
- Updated dependencies [71bfe94]
- Updated dependencies [766dc71]
- Updated dependencies [c5a3bf7]
- Updated dependencies [c0637e6]
- Updated dependencies [c482362]
- Updated dependencies [367312e]
- Updated dependencies [4864038]
- Updated dependencies [378c243]
- Updated dependencies [fd98927]
- Updated dependencies [4864038]
- Updated dependencies [4864038]
- Updated dependencies [7aab7c5]
- Updated dependencies [4864038]
- Updated dependencies [7aab7c5]
  - @arki/dot@0.11.2
  - @arki/mail@0.6.2
  - @arki/db@0.7.1
  - @arki/http@0.5.2
  - @arki/testing@0.5.0
  - @arki/kv@0.6.2

## 0.7.1

### Patch Changes

- ddf0898: Add two workspace events an app can refuse with: `on.beforeInvitationCreate` (before an invitation is made, not on a re-send) and `on.beforeInvitationAccept` (before an invited person joins). Each returns a failure to refuse; the engine stops and the client gets the failure's status, code and message. A refused join leaves the invitation open. Use them for a limit the app keeps, such as paid seats; the engine's endpoints cannot be called past them.

  docs: `docs/reference.md` lists both events.
  no demo impact: no demo invites people to a workspace.

## 0.7.0

### Minor Changes

- 2219658: Add `auth.signInLink({ email, callbackURL? })`: a one-time magic link that signs in as an existing user, handed back instead of mailed. For operator tools such as Foreman's "impersonate". The engine's own magic-link endpoint mints it, so it is hashed at rest, works once and expires like a mailed link. Returns `null` (and creates no user) when no user has the address; needs the `magicLink` method.
- 2219658: A new workspace starts with no teams. The engine's default team (named after the workspace, with its creator on it) is no longer made; create teams with `/organization/create-team`. The last team of a workspace can now be deleted too (the engine refused before). Breaking for an app that relied on that team being there.

### Patch Changes

- ef1e7b5: oRPC moves to 1.16.5 and TanStack Query to 5.108.2, the versions the apps already run. The whole oRPC family is now pinned exactly: `@orpc/openapi` pins its siblings exactly, so a `^` range on the others let them float to 1.16.6 and installed a second copy of `@orpc/server`, `@orpc/client` and `@orpc/contract` beside it. No docs impact: no API changed. No demo impact: demos take the same catalog.

  no docs impact: no API changed, only dependency versions moved.
  no demo impact: demos take the same catalog.

- 8001090: `@arki/auth/pg/workspaces` adds `workspaceReadersOf(config, { Member, Team, TeamMember })`, the workspace read rule turned around: from each row of a registered resource to the people who can see it. A job with no session (scoring or notifying per person) LEFT JOINs `members` ON `joinOn`, selects `readerId` and ANDs `visible`; ANDing `eq(readerId, userId)` as well gives one person's rows in every organization they belong to. `workspaceReadFilter` and `workspaceReadersOf` now build on one private description of the three levels (personal, org-wide, team), so the two cannot drift. `workspaceReadFilter` builds the same SQL as before.

  no docs impact beyond the README export table and `docs/reference.md`, which this change updates.
  no demo impact: no demo reads workspace rows from a job.

- 9c5e20d: Seal OAuth provider tokens with a public key. New entry `@arki/auth/seal` (Node, Bun, Deno,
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

- 7446cc4: Add `useSignInForm` to `@arki/auth/react`: every piece of state and every action of the sign-in form (mode, email, password, status, error text by refusal reason, resend countdown, social pending provider, field ids and the focus ref for the inbox heading), with no markup. `SignInForm` is now a skin over it, with the same markup and behaviour, so an app can draw a fully custom form without re-implementing any rule. `createSignInHandlers` takes a new optional `errorTo`, passed to the engine as `errorCallbackURL` on magic-link and social sign-in, so an expired or used link lands back on the app's sign-in page with `?error=…`. Without `errorTo` nothing changes.

  no demo impact: no demo draws the sign-in form or sets `errorTo`.

- 9b71681: A runtime can turn an enabled social provider off with `providers.<name>: null`. The auth boots without it and logs a warning. Missing or empty credentials still fail at boot with `ARKI_AUTH_E001`, so only a deliberate `null` turns a provider off. The new `auth.capabilities` is what the server serves: its `social` list leaves out the providers turned off, and `supportsIdToken` is `false` for them. Send it to the browser so the UI offers only what works in that environment; `authClient.capabilities` still lists every declared provider. `@arki/auth/zod` adds `socialMethodSchema`, for an oRPC procedure that returns that list.

  no demo impact: no demo declares a social provider.

- 402b72c: Add `on.beforeWorkspaceDelete` and `on.beforeTeamDelete`. They run before the engine deletes a workspace or one of its teams, once it has checked that the caller may, and get the engine's ids as strings. The engine deletes a workspace in several steps outside one transaction, so an app row that still pointed into it (a `restrict` foreign key) failed the last step and left the workspace with no members. Erase what the app keeps in the workspace in these hooks; a throw stops the delete before anything is deleted.

  no demo impact: the demos make no workspaces.

- 98a372b: Add headless sign-up and password-reset forms to `@arki/auth/react`: `useSignUpForm`, `useForgotPasswordForm` and `useResetPasswordForm`, wired by `createSignUpHandlers(authClient, { redirectTo, onSignedUp? })` and `createPasswordResetHandlers(authClient, { resetTo })`. Refusals are returned, not thrown: `SignUpRefused` (`auth.sign_up_refused`, reasons in `SIGN_UP_FAILURE_REASONS`) and `PasswordResetRefused` (`auth.password_reset_refused`, reasons in `PASSWORD_RESET_FAILURE_REASONS`), exported from `@arki/auth`. Each hook checks its fields before calling the server and says which field an error belongs to. The forgot-password form shares the sign-in form's resend cooldown.
- 2219658: Add the `sendInvitation(invitation)` binding: it tells the invited person about a workspace invitation. It gets the invitation's id (for the app's accept link), the invited address, the role, the workspace, the inviter and the expiry, on every invite and every re-send. Before this, invitations were made and nobody was told. New type: `WorkspaceInvitation`. Docs: reference § Workspaces.
- f13a039: Add `runtime().providers.google.accessType`. Set it to `'offline'` and Google sends a refresh token when the user consents, so an app keeps calling Google APIs for the user after the one-hour access token expires. Before, the option did not exist and Google sent no refresh token. Any value other than `'offline'` or `'online'` fails at boot with `ARKI_AUTH_E001`.

  no demo impact: the demos sign in with Google but call no Google API afterwards.

- Updated dependencies [ef1e7b5]
- Updated dependencies [bbb6fb5]
- Updated dependencies [f74068b]
- Updated dependencies [a094fe4]
- Updated dependencies [76124c9]
- Updated dependencies [843e6d3]
  - @arki/db@0.7.0
  - @arki/dot@0.11.1
  - @arki/http@0.5.1
  - @arki/mail@0.6.1
  - @arki/testing@0.4.1
  - @arki/kv@0.6.1

## 0.6.0

### Minor Changes

- f98fe6f: Add a fresh-session check for risky actions. `sessions.freshFor` (seconds) in `defineAuth` sets how long a session counts as fresh after sign-in; the engine's delete-account, unlink-account and list-sessions routes follow it too (unset: the engine's default of 1 day). The new `freshSession` step is used like `authed`: a guest gets `auth.unauthenticated`, an older session gets the new `SessionNotFresh` failure (`auth.session_not_fresh`, 403, data `{ freshFor }`), part of `AUTH_FAILURES`. A sign-in that succeeds on a request carrying the same user's session now revokes that session, so a re-check leaves one session. The principal carries `freshFor` when it is set.
- f98fe6f: Add passkey sign-in. List `'passkey'` in `defineAuth({ methods })` with `passkey: { rpName }` (required with the method, refused without it); the relying party id and the expected origin come from `runtime.url`. Build the table with the new `createPasskeyTables(c, { fill, user, ids })` from `@arki/auth/pg` and `@arki/auth/sqlite`, and pass it with the other tables; boot refuses `passkey` without it (`ARKI_AUTH_E007`). `authIdSources` gains `passkey`, and `passkeyIdColumns`, `PasskeyId`, `createPasskeyId` and `passkeyIdSchema` are new. The client from `createAuthClient` gains `signIn.passkey`, `passkey.addPasskey`, `passkey.listUserPasskeys` and `passkey.deletePasskey`, typed from the definition, and `capabilities.passkey`. A passkey sign-in counts as a fresh sign-in for `freshSession`, and one made on a request with the same user's session replaces that session.

## 0.5.0

### Minor Changes

- 8d4cd1d: Breaking: `emailModuleMock` is removed from `@arki/auth/testing/production-boot`. Booting an auth sends no mail, so a production-boot test no longer needs to mock `@arki/mail`. Build the real mail transport with a placeholder key (for example `process.env.RESEND_API_KEY ??= 'test_resend_key'`) and delete the `vi.mock('@arki/mail', ...)` block. A test that checks mail content should send through `@arki/mail/http/mailpit` to a Mailpit container (`@arki/testing/containers/mailpit`) and read the mailbox. `assertAuthBoots` and `applyProductionBootEnv` are unchanged, and `vitest` stays an optional peer because `assertAuthBoots` uses `expect`.
- 9d345d6: `@arki/auth/testing/integration-tester`: the connection, event-store, id and page checks use schemas (A-39), and caller values the tester cannot honour are the invariant failure `ARKI_FAILURE_E008` before any work runs.

  - `clearTables`, `clearAllTables`, `clearTablesExcept` and `clearTablesByPattern` refuse a set that leaves out a schema table referencing a cleared one (without `on delete cascade` / `set null`), naming it, before deleting any row (was a raw 23503 half-way through). `clearTablesByPattern` ignores a RegExp's `g` / `y` flags (they skipped tables) and refuses a string that is not a regular expression (was a raw `SyntaxError`).
  - `generateBetween` takes whole numbers with `min <= max` (fractions and reversed bounds returned values outside the range); `generateDate` refuses an `Invalid Date` bound (was a raw `RangeError`), `from` after `to`, and a negative, non-finite or out-of-range span; `generateString` takes a length from 0 to 64 (longer was silently cut); `generateFromEnum` refuses an empty list (returned `undefined`); `waitForProjections` takes 0 to 2^31 - 1 ms.
  - `assertPaginatedResponse` now delegates to `assertPaginationValid` from `@arki/testing` and narrows to its `PaginatedResponse`, so `total`, `nextCursor` and `hasMore` types are checked when present.

- 2eac7d2: New entry `@arki/auth/testing/integration-tester`: `IntegrationTester`, `initTester` and their types (`TestUser`, `TestUserRole`, `TesterOptions`, `TesterUsers`, `TesterUserOverrides`, `TesterDatabase`, `IntegrationTesterConfig`, `CreateCallerArgs`, `TesterBuilder`, `TesterConfig`, `ContextTesterBuilder`, `InitialTesterBuilder`). They moved here from `@arki/testing/server/integration-tester` and `@arki/testing/server/tester-builder`, unchanged, because their test users carry an auth `UserId`. Change the import path only. The entry needs the new optional peers `@arki/testing`, `testcontainers` and `@testcontainers/postgresql`, and Docker unless a global connection string is set.

  Docs: README `## Public imports` and `## Documentation`, new `docs/integration-tester.md`, `docs/agent-guide.md`.

### Patch Changes

- 2a9dea1: The handler trims trailing slashes from the request path in one pass. A path with a long run of slashes that did not end the path made the old regex trim quadratic.
- f367180: `IntegrationTester.clearAllTables()` now clears only the Drizzle tables of the schema. It no longer hands relations, enums or other exports of the schema module to `db.delete`, which threw.
- 8b5cad6: `IntegrationTester.clearTables`, `clearAllTables`, `clearTablesExcept` and `clearTablesByPattern` delete a child table before the parents it references. They deleted in schema export order, so a parent exported before a child that held rows was refused by the foreign key (SQLSTATE 23503). Tables in a foreign-key cycle keep their given order.
- 111f3f1: `IntegrationTester.getUser` documents that it throws `Tester not initialized. Call setup() first.` when called before `setup()`, and a test pins it.
- 53d25f7: The README has an `## Observability` section: a table of the `auth.handler`, `auth.principal`, `auth.sign_in_with_id_token` and `auth.observer.<event>` spans, which both the Postgres and SQLite runtimes make. A new test shows `auth.principal` nests under the Dot usecase span that called it. No code change.
- 7035f16: `@arki/auth/testing/integration-tester`: `clearTables`, `clearAllTables`, `clearTablesExcept` and `clearTablesByPattern` empty their tables in one statement, so two tables that reference each other, both holding rows, now clear together (separate deletes were refused with a raw 23503 whatever the order). The JSDoc of the clear helpers and `seed` now names every input that throws: a set that leaves out a referencing table (invariant failure), a table missing from the database, and `seed` records Postgres refuses (a missing referenced row, a repeated key, a missing NOT NULL column). `seed` inserts in the key order of its argument.
- 3567d40: `better-auth` and `@better-auth/expo` move from 1.7.10 to 1.7.27. Apps that pin a newer 1.7.x `better-auth` no longer install a second copy next to the one `@arki/auth` uses, so the auth instance types match again.

  no docs impact: public API unchanged; no doc names the better-auth version.
  no demo impact: no demo depends on `@arki/auth` or better-auth.

- Updated dependencies [053a5b7]
- Updated dependencies [53d25f7]
- Updated dependencies [d5c71b1]
- Updated dependencies [4f24c6d]
- Updated dependencies [f367180]
- Updated dependencies [8b5cad6]
- Updated dependencies [2eac7d2]
- Updated dependencies [7035f16]
- Updated dependencies [46e88d2]
- Updated dependencies [9d345d6]
- Updated dependencies [f367180]
- Updated dependencies [2400d21]
- Updated dependencies [53d25f7]
- Updated dependencies [0464500]
- Updated dependencies [93d1ea9]
- Updated dependencies [00e0373]
- Updated dependencies [2b44ad3]
- Updated dependencies [53d25f7]
- Updated dependencies [5de1c76]
- Updated dependencies [2a9dea1]
- Updated dependencies [7fc17aa]
- Updated dependencies [4f24c6d]
- Updated dependencies [10fe795]
- Updated dependencies [7035f16]
- Updated dependencies [09b7f91]
- Updated dependencies [2a9dea1]
- Updated dependencies [54b331d]
- Updated dependencies [9d345d6]
- Updated dependencies [0464500]
  - @arki/testing@0.4.0
  - @arki/dot@0.11.0
  - @arki/db@0.6.0
  - @arki/http@0.5.0
  - @arki/kv@0.6.0
  - @arki/mail@0.6.0

## 0.4.0

### Minor Changes

- eaa891f: Rate limits no longer trust a caller-set `x-forwarded-for`. Without `runtime().clientIp`, the engine used to read that header, so a client could send a fresh value on every request and get a fresh sign-in budget each time. Now no request header counts unless the app names one.

  `runtime().clientIp` is `{ header: '<name>' }` (the one header your proxy writes) or, new, `{ from: 'socket' }` (the socket address the runtime puts on the request, `request.ip`, which srvx sets under TanStack Start, Nitro and h3). One or the other, never both: boot checks it against its schema (`ARKI_AUTH_E001`). New type `ClientIpSource`.

  Without `clientIp`, the limiter counts on the socket address; without one, on the target account: the signed-in user first, else the body `email` only on `/sign-in/email`, `/request-password-reset` and `/sign-in/magic-link`, the endpoints whose account is that email. So one client's failures lock out only that account, and a varying email on any other endpoint buys nothing. Anything else shares one key. The account key reaches the engine as a private IPv6 address derived from a SHA-256 of the account, a deliberate workaround: the engine takes only an address as its key, and a second limiter would copy its rules. A session made that way records no address.

  New codes: `ARKI_AUTH_E009` (`clientAddressRequired`): production without `clientIp` refuses to boot, for every method, since each creates accounts or mails an address the caller picks; either form satisfies it. `ARKI_AUTH_E010` (`socketAddressMissing`): with `{ from: 'socket' }`, production refuses a request that has no socket address, and an id-token sign-in without `clientAddress`; the socket is visible only per request, so this cannot fail at boot. Development without `clientIp` boots and logs one warning. `signInWithIdToken` takes a new `clientAddress` for an address the caller trusts.

  Breaking: production without `runtime().clientIp` no longer boots; set `{ header }` behind a proxy or `{ from: 'socket' }` without one. An app behind a proxy that relied on `x-forwarded-for` without `clientIp` now counts per socket (the proxy) or per account. The README claim "a spoofed `x-forwarded-for` cannot pick a new bucket" now holds with and without `clientIp`.

  no demo impact: drop-studio already requires `CLIENT_IP_HEADER` in production, so it boots as before; its own `x-forwarded-for` stripping is removed in its own repo. faultline does not import `@arki/auth`.

- eaa891f: `createSignInHandlers(createAuthClient(definition), ...)` compiles in an app with `exactOptionalPropertyTypes`. The form adapter declared its own copy of the engine's result type (`error.code: string | null`), and the engine client returns `code?: string | undefined`. The adapter now takes the `error` type from the client `createAuthClient` returns, so the two cannot drift. Breaking: `SignInCapableAuthClient` is now exact: each method resolves to `{ error }` where `error` is `null` or the engine's error (`status`, `statusText`, `code?`, `message?`). A hand-written client must return that shape; the real engine client does.

  no demo impact: drop-studio writes its own sign-in form and does not call `createSignInHandlers`; it moves to `SignInForm` in its own repo. faultline does not import `@arki/auth`.

- eaa891f: `createRequireAuth` accepts a typed `redirect({ to, search })`, so a guard can send a guest to sign-in with a typed "come back here" `search`. The callback's redirect type was `AnyRedirect`, which refused a typed redirect under `exactOptionalPropertyTypes` when the app's TanStack Router types came from another install than this package's (a linked checkout, another patch release). The redirect's route types are now inferred from the callback. Breaking: `SignInRedirect` takes the redirect's five type parameters (`SignInRedirect<TRouter, TFrom, TTo, TMaskFrom, TMaskTo>`); a bare `SignInRedirect` no longer compiles. Nothing in this repo names it.

  no demo impact: drop-studio's guard uses an untyped `redirect({ href })`, which still compiles; it moves to the typed form in its own repo. faultline does not import `@arki/auth`.

## 0.3.1

### Patch Changes

- Updated dependencies [fac706c]
- Updated dependencies [7c8ab60]
- Updated dependencies [7be13e9]
  - @arki/dot@0.10.0
  - @arki/kv@0.5.0
  - @arki/mail@0.4.0
  - @arki/db@0.5.1
  - @arki/http@0.4.1

## 0.3.0

### Minor Changes

- 49deeb6: `@arki/auth` now runs on SQLite (libSQL) as well as Postgres. The auth and workspace tables are written once against the column kit of `@arki/db`, and the new entries `@arki/auth/sqlite` and `@arki/auth/sqlite/workspaces` build them on SQLite. `createAuth` reads Better Auth's adapter dialect from `db`; `AuthDb` accepts a libSQL database, and `AuthTables` takes tables of either dialect. `testAuth(definition, { tables, database: 'libsql' })` runs a test auth on in-memory libSQL. The Postgres tables are unchanged: drizzle-kit sees no difference, and their row types are the same.

  Breaking: `createAuthTables`, `createWorkspaceTables` and the `auth*Columns` helpers take a column kit instead of a `PgSchema`, and their columns are kit specs. Migrate `createAuthTables(schema, { ids: { user: userIdColumns, session: sessionIdColumns, account: accountIdColumns, verification: verificationIdColumns }, columns: { user: { tweaks: tweaksColumn().notNull().default(EMPTY_TWEAKS) } } })` to `const c = pgColumns(schema); createAuthTables(c, { ids: authIdSources, columns: { user: { tweaks: tweaksSpec(c).notNull().default(EMPTY_TWEAKS) } } })`, with `pgColumns` from `@arki/db/pg`. Extra columns become `c.text(...)`, `c.timestamp(...)`, `c.json(...)`; a custom id is `{ primaryColumn: () => c.text('id')... }` or `c.id(declaration)`. `createWorkspaceTables(schema, …)` becomes `createWorkspaceTables(pgColumns(schema), …)`. `tweaksColumn()` and the `*IdColumns` helpers for an app's own Postgres tables are unchanged.

  SQLite limits: timestamps keep milliseconds, not microseconds; case-insensitive matching covers ASCII letters only; unique-violation errors carry no constraint name. The workspace scoping kernel stays on `@arki/auth/pg/workspaces`.

- 8944628: `resolveWriteScope` and `reassignScope` return `AccessDenied` (403) for a write the actor may not make and `ResourceMissing` (404) for a move of a row the actor cannot see, instead of throwing `WorkspaceScopeError`, which reached the wire as a 500. `WorkspaceScopeError` stays for bugs in the caller. The handlers `createSignInHandlers` returns now resolve to a `SignInRefused` failure (`data.reason`: `credentials`, `unverified`, `rateLimited` or `unknown`) instead of throwing an `Error` with the server's text; `SignInForm` shows `credentialsError`, `unverifiedError` or `rateLimitedError` from its localization. `SignInFailure` is now derived from the new `SIGN_IN_FAILURE_REASONS` list. `createE2EHandler` answers its refusals with the shared failure envelope (`{ version, code, data? }`). Docs: reference.md updated.
- 36b4da8: Auth checks are plain steps (RFC `docs/rfcs/2026-10-21-dot-middleware.md`, step 4).

  - `@arki/auth` adds `authed`, `verified` and `role(name)`: plain functions that read `ctx.principal` and narrow it to non-null, or refuse with `auth.unauthenticated` (401) / `auth.forbidden` (403). Attach them with the transport's `step()`: `impl.x.use(step(authed))` (`@arki/dot/orpc`), `routes().use(step(authed))` (`@arki/http`). The handler keeps the app's own principal type.
  - `@arki/auth/http` adds `principalFromHeaders(auth)`, a step that adds `principal` (`null` for a guest) from the request's credentials.
  - Breaking: `guards<C>()` is removed from `@arki/auth/orpc`. `const { authed } = guards<C>()` → `import { authed } from '@arki/auth'` and `.use(step(authed))`. `can(policies)(name, load)` is now imported directly from `@arki/auth/orpc`, same call shape.
  - Breaking: `withPrincipal(auth, options)` and `withOptionalPrincipal(auth)` are removed from `@arki/auth/http`. Use `.use(step(principalFromHeaders(auth), { failureHeaders: authFailureHeaders }))`, then `.use(step(authed, { failureHeaders: authFailureHeaders }))` (or `verified`, `role(name)`) on routes that need a signed-in caller.
  - Breaking: `@arki/http` removes `derive(key, fn)`, the bundle's `.derive()`, `Deriver`, `ErasedDeriver`, `BASE_CTX_KEYS` and `ARKI_HTTP_E007`. A keyed deriver becomes a step that returns an object: `.derive('db', fn)` → `.use(step(ctx => ({ db: fn(ctx) })))`. `verifyWebhook({ scheme })` is a step: `.use(step(verifyWebhook({ scheme })))` adds `ctx.webhook`. A route bundle's `derivers` field is renamed `stages` (it holds steps and arounds).
  - Fix: `@arki/http` steps after the first one see `ctx.url` and `ctx.signal` again (they were dropped when the context was extended). This fixes `@arki/live`'s endpoint, which reads `ctx.url` in its second stage.

### Patch Changes

- `package.json` lists `./react` and `./react/templates` in `arki.bundlerOnly`: they render `@arki/ui` source, so they load only inside a bundler. The release smoke checks them with a Vite build instead of a plain Node import.
- ff85471: Go to Definition works on mapped keys again. Handle maps (`unit.provides.x`, feature handles), `PolicyTree`, `SessionValues`, `CronPolicy.respond`, `ChartConfig.theme`, `Operations` and the oRPC utils tree now map `[K in keyof T as K & string]` instead of `[K in keyof T & string]`. The old form cut the link from each key back to its declaration, so the editor found no definition. Types are otherwise unchanged.
- 440c75f: Dot's kernel atom is now a **unit**, and its constructor says its role. Breaking (0.x, so a minor):

  - The builder has three steps, always in this order: `defineApp(name).infra(...).features([...]).entrypoints(...)`. `.use()`, `.useAll()` and `.serve()` are removed: write `.use(x)` as `.infra(x)`, `.useAll(list)` as `.infra(...list)`, and `.serve(x)` as `.entrypoints(x)`. `.infra(a, b)` checks the list in order, like separate calls.
  - `plugin({...})` → `infra({...})` for infrastructure (a database, a cache, a mailer, an outside client). `.infra(...)` mounts it.
  - A unit served from `.entrypoints(...)` is now `entrypoint({...})`.
  - `driven(features => plugin({...}))` → `infra.fromFeatures(features => unit({...}))`; `driver(features => plugin({...}))` → `entrypoint.fromFeatures(features => unit({...}))`. `unit({...})` is the role-less atom and belongs only inside `fromFeatures`.
  - `@arki/dot/plugin` → `@arki/dot/unit`. Every `Plugin*` type is now `Unit*` (`Unit`, `AnyUnit`, `UnitNeeds`, `UnitPhases`, ...); `Driver` / `Driven` → `EntrypointBinder` / `InfraBinder`; `DotPluginError` → `DotUnitError`; `testPlugin` → `testUnit`; `initPlugins` → `initUnits` (its factory method `.plugin` → `.infra`); a feature's `.plugins()` → `.units()`; the context key `$plugin` → `$unit`.
  - `UnitRole` is `'infra' | 'feature' | 'entrypoint'` (was `'feature' | 'driving'`, with infra unlabelled). Every mounted unit has a role, and the manifest shows it.
  - The builder checks the side: `.infra()` refuses an entrypoint, and `.entrypoints()` refuses an infra or feature unit, at compile time. An erased graph fails `configure()` with the new `ARKI_DOT_E033` (`DotLifecycleErrorCode.UnitOnWrongSide`).
  - OpenTelemetry attributes: `dot.plugin.*` → `dot.unit.*` and `dot.app.plugin.count` → `dot.app.unit.count`. Update dashboards and alerts that query them.
  - `dot explain --graph` groups the hexagon as `infra` / `features` / `entrypoints`.
  - Domain logic with no usecases is still a feature: `defineFeature('orders').needs({...}).provides({...}).entrypoints()`. The quickstart now teaches this shape.

  Not yet renamed: the manifest and diagnostics JSON keys (`plugins`, `plugin`, `registeringPlugin`). A follow-up renames them. `@arki/dot/plugin` and `plugin` stay as aliases of `@arki/dot/unit` and `infra` inside the monorepo until then, and will be removed before this ships.

  The adapters move to the new names and the new steps (`@arki/tanstack-start`'s `tanstackStart(...)` is now built with `entrypoint`, so it mounts only with `.entrypoints(...)`, as before).

  demo impact: drop-studio's and faultline's Dot code uses `plugin(...)` and `@arki/dot/plugin`; rename on their next upgrade.

- e132ad3: Object checks on unknown values now use `is(value, recordSchema)` from `@arki/schema` instead of hand-written `typeof value === 'object'` guards. Behaviour is unchanged.
- 5d55e12: Docs only: `llms.txt` import paths list `./sqlite` and `./sqlite/workspaces`. No code change.
- 530b86a: `ArkiAuthProvider` takes an optional `onUserChange(userId: string | null)` prop. It is called with the signed-in user's id, or `null` when signed out, each time that changes (sign-in, sign-out, or a new session that replaced another user's). It is never called while the session is loading or failed to load, and not twice in a row for the same user. Use it for per-user cleanup, such as dropping the previous user's offline caches.
- Updated dependencies [5d55e12]
- Updated dependencies [a905468]
- Updated dependencies [c36e614]
- Updated dependencies [b992897]
- Updated dependencies [289ba73]
- Updated dependencies [ebc681b]
- Updated dependencies [6cc8655]
- Updated dependencies [440c75f]
- Updated dependencies [5d55e12]
- Updated dependencies [be8f8e2]
- Updated dependencies [c3e63ba]
- Updated dependencies [e132ad3]
- Updated dependencies [1e47612]
- Updated dependencies [e132ad3]
- Updated dependencies [49517e2]
- Updated dependencies [ba05496]
- Updated dependencies [164e25a]
- Updated dependencies [29520c1]
- Updated dependencies [8944628]
- Updated dependencies [88daaeb]
- Updated dependencies [b37115d]
- Updated dependencies [36b4da8]
- Updated dependencies [c1ed2a3]
- Updated dependencies [5d55e12]
- Updated dependencies [b435e76]
- Updated dependencies [517d297]
- Updated dependencies [1a897f8]
- Updated dependencies [9d408cf]
- Updated dependencies [e80211d]
- Updated dependencies [17e86d3]
  - @arki/http@0.4.0
  - @arki/db@0.5.0
  - @arki/dot@0.9.0
  - @arki/kv@0.4.0
  - @arki/mail@0.3.0

## 0.2.0

### Minor Changes

- `EMAIL_FROM` in `@arki/auth/env` now defaults to `noreply@example.com`. Set `EMAIL_FROM` in every app that sends auth mail.

- a531063: Authorization as plain functions. `definePolicies<{ order: Order }>()({ order: { view, refund } })` (from `@arki/auth`) groups policies by subject; each policy reads `{ principal, order }` and returns a boolean, and names like `order.refund` are read from the tree, so a typo does not compile. The optional `view` policy decides whether the principal may know the subject exists.

  - `@arki/auth/orpc`: `guards<C>()` now also returns `can`. `can(policies)('order.refund', load)` signs in, loads the subject by the procedure's input, runs the policy and puts the subject on the context (`context.order`). A guest is `UNAUTHORIZED` (E401) and the loader never runs; a missing subject or `view` false is `NOT_FOUND` with no auth code (it looks missing); the policy false is `FORBIDDEN` (E403).
  - The procedure's contract meta must name the same policy (`.meta({ policy: 'order.refund' })`), so `dot explain` lists it. A missing or different name is the new `ARKI_AUTH_E008` (500).
  - `@arki/auth/http`: `authorize(policies)(name, load, handler)` wraps an `@arki/http` handler with the same check (401, 404 `ARKI_HTTP_E404`, 403). It runs after input decoding, so `load` reads the typed `params` and `body`.
  - Every refusal after sign-in writes one debug line on `arki:auth` with the policy name, the principal id and the outcome (`missing`, `hidden`, `forbidden`).

- 9669a84: Preserve completed authentication when event correlation ID generation fails. Correlation IDs use the canonical branded AuthRequestId type, keep inbound header values unchanged, and report exact generation failures while omitting only the correlated event. Add safe default OpenTelemetry spans for HTTP authentication, principal reads, native sign-in, and observers without configuring an SDK.
- 4f074bd: Pass the auth secret only through config, and drop dead and native dependencies (W1-08).

  - `betterAuth` no longer writes `process.env.BETTER_AUTH_SECRET`. Each instance keeps its own secret, and two instances with different secrets reject each other's sessions.
  - In production, a missing secret or one shorter than 32 characters now throws at startup (`assertAuthSecret`, `AUTH_SECRET_MIN_LENGTH`).
  - `@arki/auth/password` now hashes with pure-JS scrypt (`@noble/hashes`) in Better Auth's format, so hashes work in both. Breaking: `comparePasswords(input, hash)` is replaced by `verifyPassword({ hash, password })`, and old bcrypt hashes are not accepted. `bcrypt` is removed.
  - `@auth/core` and `@auth/drizzle-adapter` are removed. The Auth.js email types are now local (`EmailProviderConfig`, `EmailProviderUserConfig`, `EmailTheme`).
  - `vitest` moves from dependencies to an optional peer, needed only by `@arki/auth/testing/production-boot`. Its `emailModuleMock()` now mocks `createEmailClient`.
  - `initAuth` and `ResendProvider` build their email client with `createEmailClient({ isDev, resend: { apiKey } })`.
  - New README: install plus recipes for Bun + TanStack Start, oRPC, magic link, workspaces and e2e helpers.

- 011ece7: Return exact ID generation failures from `defineId` and Auth generators, preserving
  successful prefixes and schema types. Validate and bound the entropy provider
  protocol; retain private causes and observe malformed asynchronous output.

  Propagate failures through modern consumers. Drizzle scalar defaults bridge at
  the foreign callback, while owned transactions restore canonical identity and
  roll back without replaying a returned refusal. FS upload creation returns before
  I/O and declares the same failure tuple in its native RPC contract.

  Handle `isFailure(id)` before using a generated ID. Derive stored ID types from
  the declaration or schema, not the generator's `ReturnType`. See Contracts'
  `docs/upgrades/typed-ids.md`. Legacy DB generators remain unchanged pending their
  separate consumer migration.

- 49a339e: RPC error maps retain their original failure definitions for exact revival by another contract adapter. Use `rpcFailureDefinitions` to read these references; wire JSON remains unchanged.

  Add reusable browser-safe action contracts, server execution ownership and scoped
  OpenTelemetry helpers. Native RPC/HTTP adapters parse and encode once while
  sharing canonical failures and explicit exposure, principal and approval policies.

  Breaking: HTTP boundaries and auth policies return typed canonical failure values;
  update callers that inspect legacy strings or expect thrown refusals. Retry
  ownership is explicit. MCP adds browser-safe contract annotations and callable
  tools that reuse the gateway's typed native client, preserve canonical failures,
  and enforce access, approval and result budgets. Hosts provide approval authority;
  the full MCP server and durable confirmation store remain separate work.

- 0cc54c4: `defineAuthBackend`'s default `generateId` now gives users a `usr_` id from the package's own user id factory (`createUserId`, the `UserId` of `@arki/contracts`). It used to give `user_<hex>`, which no `userIdSchema` accepts. Every other model keeps `<model>_<hex>`. Apps that pass their own `generateId` are unchanged; existing `user_` rows need a data migration to the `usr_` prefix.
- 8b3cc80: `@arki/auth/orpc` (new): ownership checks for oRPC procedures (RFC `docs/rfcs/2026-10-15-dot-feature-builder.md`, phase 1c). `assertFound(row, label)` throws oRPC `NOT_FOUND` for a missing row. `assertOwnedOrNotFound(row, actorId, label)` (reads) also answers `NOT_FOUND` for another user's row, so a stranger cannot tell the two apart. `assertOwnedOrForbidden(row, actorId, label)` (mutations) answers `NOT_FOUND` for a missing row and `FORBIDDEN` for another user's row, since the caller already had the id. All three narrow the row's type. `@orpc/server` is an optional peer dependency.
- 8f9c726: `@arki/auth` becomes a product: one definition, one Postgres-backed engine, and the principal, guards and client types inferred from your own tables. It is now public and ships built `dist/` files.

  Write the auth once with `defineAuth({ app, methods, … })` (root `.`, browser-safe: no engine, no Drizzle, no Zod) and build it on the server with `createAuth(definition, bindings)` (`./pg`). The client, the sign-in form and the Dot plugin read the same definition.

  Entries: `.`, `./ids`, `./zod`, `./password`, `./workspaces`, `./pg`, `./pg/workspaces`, `./dot`, `./orpc`, `./http`, `./react`, `./react/templates`, `./tanstack-start`, `./testing`, `./testing/tanstack-start`, `./testing/playwright`, `./testing/production-boot`, `./env`, `./tweaks-column`. Removed entries: `./create-auth`, `./define-auth-backend`, `./better-auth.config`, `./dot.config`, `./schema`, `./constants`, `./errors`, `./debug`, `./token`, `./security/rate-limit`, `./security/timing-attacks`, `./email/schema`, `./email/resendAuthProvider`, `./email/sendVerificationRequest`, `./client-base-url`, `./tanstack-start/e2e-handler`, `./tanstack-start/require-auth`, `./workspaces/server` and its four sub-entries.

  | Old                                                                                        | New                                                                                       |
  | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
  | `defineAuthBackend`, `initAuth`, `betterAuth`                                              | `defineAuth` (`.`) + `createAuth` (`./pg`)                                                |
  | `DefineAuthBackendOptions`, `DefinedAuth`, `AuthPluginOptions`, `AuthService`              | `AuthDefinition`, `AuthBindings`, `Auth<D, T>`, `AuthOf`                                  |
  | `auth(options)` (Dot)                                                                      | `auth(definition, bindings)` (`./dot`)                                                    |
  | `GenerateIdHook`, `createPrefixedIdHook`, `generateId`                                     | removed: the table makes ids                                                              |
  | `magicLink: { send, disableSignUp }`                                                       | `methods: ['magicLink']`, `magicLink: { signUp }`, `mail` binding                         |
  | `socialProviders`                                                                          | `runtime.providers`                                                                       |
  | `extraPlugins` / `enableExpo`                                                              | `plugins` / `expo`                                                                        |
  | `organization: { enabled, teams }`                                                         | `workspaces: { teams }`                                                                   |
  | `emailVerification`, `emailAndPassword` objects                                            | `verifyEmail: 'none' \| 'send' \| 'require'` + `methods`                                  |
  | `auth.api.getSession` (in apps)                                                            | `auth.principal(headers)`                                                                 |
  | `AuthUiConfig`, `SocialProviderId`, `SignInForm config`                                    | `SignInForm definition={…}`, `client.capabilities`, `SocialMethod`                        |
  | `AUTH_ERROR_MESSAGES`                                                                      | `AUTH_ERROR_CODES`, `AuthError`, `isAuthError`                                            |
  | `ensureRateLimitNotExceeded`                                                               | internal: the engine limiter takes `rateLimit: { store }`                                 |
  | `UserEmail`                                                                                | `emailSchema` (`./zod`)                                                                   |
  | `*IdSchema` on `.` / `./ids`                                                               | same names on `./zod`; `userVerificationIdSchema` → `verificationIdSchema`                |
  | `*IdFactory`                                                                               | `userIdColumns`, `sessionIdColumns`, `accountIdColumns`, `verificationIdColumns` (`./pg`) |
  | `UserVerificationId`, `createUserVerificationId`                                           | `VerificationId`, `createVerificationId` (`./ids`)                                        |
  | `ResendProvider`, `sendVerificationRequest`, `generateSecureToken`, `preventTimingAttacks` | removed                                                                                   |
  | `assertEmailPasswordEnabled`                                                               | `assertAuthBoots` (`./testing/production-boot`)                                           |
  | `createE2EHandler` (`./tanstack-start`)                                                    | same name on `./testing/tanstack-start`, `enabled` required                               |
  | `createRequireAuth(prefetch, { signInTo, … })`, `RequireAuthOptions`                       | `createRequireAuth(prefetch, signIn)` with `SignInRedirect`                               |
  | `debugAuth`…                                                                               | internal `arki:auth` logger                                                               |
  | `./schema`                                                                                 | `./pg`                                                                                    |
  | `./workspaces` (DB parts), `organizationIdSchema`, `teamIdSchema`                          | `./pg/workspaces`; schemas on `./zod`                                                     |
  | `organizationPlugin`, `WorkspacePluginOptions`                                             | removed: use `workspaces: { teams }`                                                      |
  | `ArkiAuthProvider` without `capabilities`                                                  | `capabilities` is required (`authClient.capabilities`)                                    |

  Also new: the rate limiter takes `{ store: 'memory' }` for one-process deployments; session hooks (`on.sessionCreating`, typed against your session table); `mailBrand` per request with an optional `appUrl` for custom link templates (`authLinkInput`); `account: { changeEmail, linking, delete }` settings; native sign-in with an id token (`auth.signInWithIdToken`, narrowed by `auth.supportsIdToken`); `SignInRedirect` for `createRequireAuth`. Ids are declared once with `defineId` from `@arki/contracts`: generated ids are `usr_` (and so on) plus 24 random letters and digits. The `./zod` id schemas still take a plain `string` and give the id type. The engine (`better-auth`) is pinned to an exact version.

- 4843eca: The lib owns the Better Auth table shapes; an app builds them with one call each.

  - `createAuthTables(schema, { naming, fill, ids, columns })` gains `fill` (`'app'`: Drizzle `$defaultFn` in the app; `'database'`: `DEFAULT now()` / `DEFAULT false` in the database, `NOT NULL`) and `columns` (the app's own columns per table, merged after the standard ones; a standard key replaces that column; the row types include them). It no longer adds the `tweaks` column: an app that wants it passes `columns: { user: { tweaks: tweaksColumn().notNull().default(EMPTY_TWEAKS) } }`.
  - Breaking: `fill` is required, on `createAuthTables` and on the column sets `authUserColumns`, `authSessionColumns`, `authAccountColumns`, `authVerificationColumns`. Existing callers pass `fill: 'app'` to keep their shape.
  - New `createWorkspaceTables(schema, { naming, fill, user, ids })` in `@arki/auth/workspaces` builds the five organization-plugin tables (`organizations`, `members`, `invitations`, `teams`, `team_members`) and returns them with `orgForeignKeys` / `teamForeignKeys` already bound.

### Patch Changes

- 7353e97: New entry `@arki/auth/schema`: Drizzle column sets `authUserColumns`, `authSessionColumns`, `authAccountColumns` and `authVerificationColumns` for the four Better Auth tables, plus `createAuthTables(schema, { ids })` that builds them in the standard shape for a new app. The app passes its own id columns; `naming` is `'snake'` or `'camel'`.
- 4f074bd: Security review fixes (W1-09). Magic-link tokens are now stored hashed, so a read of the verification table no longer yields working sign-in links. `createE2EHandler` without `allowEmail` now accepts only reserved `.test` addresses instead of every address. `reassignScope` now requires `current` (the row's stored owner and scope) and refuses to move a row the actor cannot see, so callers must pass it; the matching check is exported as `canSeeRow`, with the `RowScope` type. `ensureRateLimitNotExceeded` now lets exactly `limit` attempts through, always rejects with `RateLimitExceededError`, and keeps one limiter per limit and window instead of one per key. The full checklist is in `packages/auth/docs/security-review.md`.
- cbefc52: Dot plugins no longer pass a hard-coded `version` (the field was removed from `@arki/dot`).
- 61f9592: `applyProductionBootEnv` (testing/production-boot) now stubs
  `CLOUDFLARE_ACCOUNT_ID` + `CLOUDFLARE_EMAIL_API_TOKEN` (required by app env
  schemas after the Cloudflare Email Service outbound migration, D-ING-021) and
  no longer stubs `RESEND_API_KEY` (no app env requires it).
- 2c0b668: Make failure the acyclic validation foundation. Schema parsing now returns exact typed validation failures, and failure revival returns typed protocol/validator defects instead of throwing. Add validated versioned JSON envelopes; retain legacy envelope reads while rejecting non-JSON data and changing output transforms. oRPC error maps validate output-only wire data.

  Migrate consumers to check failures, propagate them through Journal event/write/replay and queue/mail operations, and use explicit exception bridges at foreign callbacks. Journal rejects invalid event entries before inserting them. See `@arki/failure/docs/upgrade-typed-validation.md` for breaking API and stored-data migration details.

- f2e9f69: `env()`, `resilience()`, `auth()`, `journal()`, `journalProjections()`, `queue()`, `durableScheduler()` and `outboxPlugin()` keep their plugin name in the type, so their handles carry `provider: 'env' | 'resilience' | …` instead of `string` and the feature builder's handle-identity checks apply around them. The three queue plugins gain an overload: with no `name` option the type carries the default name (`'queue'`, `'durable-scheduler'`, `'outbox'`); with `name: 'jobs'` it carries `'jobs'`.
- fe5a391: README rewritten for Bun, TanStack Start and oRPC: install, quick start, five recipes, limits and failure behaviour. The reference, security evidence and ASVS map move to `docs/reference.md` and `docs/security-evidence.md`. Added `AGENTS.md`. `ARKI_AUTH_E*` codes gain `@fix` and `@verify` tags. Doc examples that cannot run say why.

  no demo impact: documentation and doc-example changes only, runtime behaviour unchanged

- Updated dependencies [5bc6390]
- Updated dependencies [cbefc52]
- Updated dependencies [31ec526]
- Updated dependencies [7ce6a18]
- Updated dependencies [8b3cc80]
- Updated dependencies [5d05b9c]
- Updated dependencies [115aa87]
- Updated dependencies [8e55924]
- Updated dependencies [d471284]
- Updated dependencies [ddcc363]
- Updated dependencies [47d296b]
- Updated dependencies [f56ab9f]
- Updated dependencies [232d3e8]
- Updated dependencies [5e4c630]
- Updated dependencies [3064b6a]
- Updated dependencies [7ce6a18]
- Updated dependencies [3359639]
- Updated dependencies [af3d5a1]
- Updated dependencies [7c05d9a]
- Updated dependencies [28cd943]
- Updated dependencies [932c9e4]
- Updated dependencies [232d3e8]
- Updated dependencies [966efcd]
- Updated dependencies [cbefc52]
- Updated dependencies [4f074bd]
- Updated dependencies [953991a]
- Updated dependencies [f6a15d0]
- Updated dependencies [2c0b668]
- Updated dependencies [011ece7]
- Updated dependencies [71dea3e]
- Updated dependencies [9281865]
- Updated dependencies [49a339e]
- Updated dependencies [536d17d]
- Updated dependencies [0c73d42]
- Updated dependencies [b9ae16f]
- Updated dependencies [5bc6390]
- Updated dependencies [953991a]
- Updated dependencies [62ec96a]
- Updated dependencies [232d3e8]
- Updated dependencies [7b4b5bf]
- Updated dependencies [195172e]
- Updated dependencies [cbefc52]
- Updated dependencies [f2e9f69]
- Updated dependencies [d11c9fb]
- Updated dependencies [ee69f29]
- Updated dependencies [b9d0a86]
- Updated dependencies [fce3e8c]
- Updated dependencies [a1d4ee6]
- Updated dependencies [5bc6390]
- Updated dependencies [f663cc9]
- Updated dependencies [e12e20a]
- Updated dependencies [61f9592]
- Updated dependencies [fe5a391]
- Updated dependencies [232d3e8]
- Updated dependencies [cbefc52]
- Updated dependencies [2ce7fe2]
- Updated dependencies [00519da]
- Updated dependencies [670554a]
- Updated dependencies [953991a]
  - @arki/db@0.4.0
  - @arki/http@0.3.0
  - @arki/mail@0.2.0
  - @arki/kv@0.3.0

## 0.1.3

### Patch Changes

- Updated dependencies
  - @arki/contracts@0.0.2
  - @arki/log@0.0.2
  - @arki/env@0.0.3
  - @arki/db@0.1.2
  - @arki/kv@0.1.2
  - @arki/emails@0.1.2

## 0.1.2

### Patch Changes

- Updated dependencies
  - @arki/env@0.0.2
  - @arki/kv@0.1.1
  - @arki/db@0.1.1

## 0.1.1

### Patch Changes

- Updated dependencies
  - @arki/contracts@1.0.0
  - @arki/log@1.0.0
  - @arki/db@0.1.1
  - @arki/kv@0.1.1
  - @arki/emails@0.1.1
