# @arki/auth for agents

Read this before changing code that signs users in or reads who is calling. [`llms.txt`](../llms.txt) is the short index. When the two disagree, this guide wins. The [README](../README.md) is the long overview.

## The model

1. **One declaration.** `defineAuth({ app, methods, user, verifyEmail, sessions, magicLink, passkey, workspaces, expo })` is plain data from `@arki/auth`. It imports no engine and no database code, so the backend, the start app and the sign-in form share the same object.
2. **One factory.** `createAuth(definition, bindings)` from `@arki/auth/pg` builds the engine on Postgres (node-postgres or PGlite). In a Dot app, `auth(definition, bindings)` from `@arki/auth/dot` does the same with `db` and `mail` taken from the graph.
3. **Types come from the tables.** `user.fields` names extra columns of the app's user table. The principal's `user` has the core columns plus those, typed from the table. `user.id` is the table's branded id.
4. **One way to read the caller.** `auth.principal(headers)` returns a `Principal` or `null`. It reads a cookie or a bearer token. Both on one request is `ARKI_AUTH_E401`.
5. **The engine is Better Auth 1.7.7.** It serves the routes under `/api/auth` through `auth.handler`. `auth.engine` exists for tests and the E2E handler. App code never calls it.
6. **Boot refuses unsafe setups.** A weak secret, a missing mailer, a missing rate-limit store in production, missing workspace tables or an unknown field name all throw a coded `AuthError` when the auth is built.
7. **Fail closed.** A failing rate-limit store answers 503. A failing `roles` resolver fails the request. Neither ever lets a request through or makes a guest.
8. **Policies are plain functions.** `definePolicies<{ order: Order }>()({ order: { view, refund } })` from `@arki/auth`. A policy reads `{ principal, order }` and returns a boolean. `can` (oRPC) and `authorize` (`@arki/http`) load the subject and run one policy.

## Task map

### Add sign-in to an app

1. Build the tables with `createAuthTables` (`src/schema/auth-tables.ts`, exported from `@arki/auth/pg` and `@arki/auth/sqlite`).
2. Declare the auth with `defineAuth` (`src/definition.ts`) in a file both the backend and the start app import.
3. Add the Dot unit `auth(definition, bindings)` (`src/dot.ts`) after the `db` and `mail` units.
4. Name the types: `type Auth = AuthOf<typeof authn>` and `type Principal = PrincipalOf<Auth>`.
5. Serve `auth.handler` on `/api/auth/*` and put `await auth.principal(request.headers)` in the request context.

```ts
import { pgSchema } from 'drizzle-orm/pg-core';

import type { PrincipalOf } from '@arki/auth';
import type { AuthOf } from '@arki/auth/dot';
import type { KV } from '@arki/kv';
import { defineAuth } from '@arki/auth';
import { auth } from '@arki/auth/dot';
import { authIdSources, createAuthTables } from '@arki/auth/pg';
import { pgColumns } from '@arki/db/pg';

declare const env: { readonly URL: string; readonly AUTH_SECRET: string | undefined; readonly NODE_ENV: string };
declare const kv: KV;

const c = pgColumns(pgSchema('notes'));
export const authTables = createAuthTables(c, {
  fill: 'app',
  ids: authIdSources,
  columns: {
    user: {
      plan: c
        .text('plan', { enum: ['free', 'pro'] })
        .notNull()
        .default('free'),
    },
  },
});

export const authDefinition = defineAuth({
  app: { name: 'Notes', key: 'notes' },
  methods: ['password', 'magicLink'],
  user: { fields: ['plan'] },
});

export const authn = auth(authDefinition, {
  tables: authTables,
  rateLimit: { store: kv },
  runtime: () => ({
    url: env.URL,
    secret: env.AUTH_SECRET,
    production: env.NODE_ENV === 'production',
    // The header your proxy writes the client address to, or `{ from: 'socket' }` with no proxy. Production refuses to boot without it (E009).
    clientIp: { header: 'cf-connecting-ip' },
  }),
});
export type Auth = AuthOf<typeof authn>;
export type Principal = PrincipalOf<Auth>;
```

### Draw your own sign-in form

1. Call `useSignInForm({ definition, handlers, localization?, initialMode? })` from `@arki/auth/react` (`src/react/use-sign-in-form.ts`). `SignInForm` is one skin over it.
2. Render from what it returns: `status` (`'sent'` shows the inbox view), `error`, `email`/`setEmail`, `passwordOpen`, `submitLabel`, `resendIn`/`resent`, `methods.social`.
3. Wire `submit` to the form, and `switchMode`, `resend`, `changeEmail`, `signInWithSocial` to buttons. Never re-implement a rule the hook owns.
4. Give `ids.email`/`ids.password` to inputs and labels, and `sentHeadingRef` to the heading of the inbox view, so focus moves there.
5. Pass `errorTo` to `createSignInHandlers` so a failed magic link or social sign-in returns to your sign-in page with `?error=…`.

### Draw sign-up and password reset forms

1. Build the handlers once: `createSignUpHandlers(authClient, { redirectTo, onSignedUp? })` and `createPasswordResetHandlers(authClient, { resetTo })` from `@arki/auth/react` (`src/react/account-handlers.ts`). `resetTo` is the app page the mailed link opens; it gets `?token=…`.
2. Sign-up page: `useSignUpForm({ handlers, localization?, minPasswordLength? })`. Show `error` at the `errorField` input with `aria-invalid`; a `null` field is a form-wide error. `status: 'done'` means "check your inbox" (verification comes first).
3. Forgot page: `useForgotPasswordForm({ handlers, localization? })`. `status: 'sent'` shows the inbox view with `resendIn`/`resent`/`resend`/`changeEmail` and `sentHeadingRef`, like sign-in.
4. Reset page: `useResetPasswordForm({ handlers, token, localization?, minPasswordLength? })` with `token` from the page's search params. `tokenMissing` shows the "link is incomplete" texts instead of the form; `status: 'done'` shows a link to sign in.
5. Refusals come back as `SignUpRefused` / `PasswordResetRefused` with a `reason`; the hooks turn each reason into text. Never show the server's message.

### Protect a procedure or a route

1. oRPC: `import { authed, verified, role } from '@arki/auth'` (`src/steps.ts`), then `impl.x.use(step(authed))` with `step` from `@arki/dot/orpc`. Each step narrows `context.principal` to non-null and keeps the app's own principal type.
2. `@arki/http`: `routes().use(step(principalFromHeaders(auth), { failureHeaders: authFailureHeaders })).use(step(authed, { failureHeaders: authFailureHeaders }))` (`src/http.ts`). Use `verified` or `role('admin')` in place of `authed` for the other checks.
3. A guest or expired session gets 401 `auth.unauthenticated`. A missing role or unverified email gets 403 `auth.forbidden`. Declare these with `.errors(errorMap(...AUTH_FAILURES))` or HTTP `failures: AUTH_FAILURES`.

```ts
import { os } from '@orpc/server';

import type { AnyPrincipal } from '@arki/auth';
import { AUTH_FAILURES, authed, role } from '@arki/auth';
import { step } from '@arki/dot/orpc';
import { errorMap } from '@arki/failure/orpc';

type RequestContext = { readonly principal: AnyPrincipal | null };

export const whoAmI = os
  .$context<RequestContext>()
  .errors(errorMap(...AUTH_FAILURES))
  .use(step(authed))
  .handler(({ context }) => context.principal.user.id);
export const adminOnly = os
  .$context<RequestContext>()
  .errors(errorMap(...AUTH_FAILURES))
  .use(step(role('admin')))
  .handler(() => 'ok');
```

### Ask for a fresh sign-in before a risky action

1. Set `sessions: { freshFor: 1800 }` (seconds) in `defineAuth` (`src/definition.ts`). It also sets the engine's window for delete-account, unlink-account and list-sessions.
2. Use `step(freshSession)` from `@arki/auth` (`src/steps.ts`) where you would use `step(authed)`. A guest gets 401 `auth.unauthenticated`. A session older than `freshFor` gets 403 `auth.session_not_fresh` with data `{ freshFor }`.
3. The client shows the sign-in form again (password, magic link or social), or calls `authClient.signIn.passkey()`. The fresh sign-in replaces the old session on that device, so the retry passes and one session is left.
4. Test with `vi.useFakeTimers({ toFake: ['Date'] })` and `vi.setSystemTime`.

### Add passkey sign-in

1. Add `'passkey'` to `methods` and `passkey: { rpName: 'Notes' }` to `defineAuth` (`src/definition.ts`). The relying party id and the origin come from `runtime.url`.
2. Build the table with `createPasskeyTables(c, { fill, user: authTables.User, ids: authIdSources })` (`src/schema/passkey-table.ts`, from `@arki/auth/pg` and `@arki/auth/sqlite`) and pass `{ ...authTables, ...passkeyTables }` as `tables`. Generate a migration.
3. In the browser: `authClient.passkey.addPasskey({ name })` (needs a fresh session), `authClient.signIn.passkey()`, `authClient.passkey.listUserPasskeys()`, `authClient.passkey.deletePasskey({ id })`. `authClient.capabilities.passkey` says whether to show them.
4. Test with a software authenticator. App e2e uses Chromium's virtual authenticator.

### Ask for a second factor on every sign-in

1. Pass `plugins: secondFactorPlugins({ issuer: 'Notes', codePage: '/auth/two-factor', allowPasswordless: true })` to `createAuth` (`src/pg/second-factor.ts`, from `@arki/auth/pg` and `@arki/auth/sqlite`). `allowPasswordless` is for users with no password (magic link or social only).
2. Add a `TwoFactor` table to `tables` and a `twoFactorEnabled` boolean column (not null, default false) to the user table. Generate a migration.
3. The engine alone challenges only the password sign-in. The gate also challenges the magic link (`/magic-link/verify`) and OAuth callbacks (`/callback/:id`, `/oauth2/callback/:providerId`): the session is dropped, the pending cookie is set, and the browser goes to `codePage`. Native id-token sign-in (`/sign-in/social` with `idToken`) and passkeys are not gated.
4. `/two-factor/disable` needs a current TOTP code in `code`: no code is 400, a wrong code is 401.
5.

### Authorize with a policy

1. Write the rules in the feature's `model/policies.ts`: `export const orderPolicies = definePolicies<{ order: Order }>()({ order: { view: …, refund: … } })` (`src/policies.ts`). `view` is optional: `false` answers like a missing row (404). The action `false` answers 403.
2. oRPC: `import { can } from '@arki/auth/orpc'`, then `impl.refund.use(can(orderPolicies)('order.refund', ({ id }, { usecases }) => usecases.findOrder(id)))`. The handler reads `context.order` and `context.principal`.
3. Name the policy in the contract too: `oc.$meta<{ policy?: string }>({})…meta({ policy: 'order.refund' })`. A missing or different name is `ARKI_AUTH_E008` on the first call. `dot explain` shows it as `↳ policy: order.refund`.
4. `@arki/http`: use `routes().use(step(principalFromHeaders(auth), { failureHeaders: authFailureHeaders })).bind(refundOrder, authorize(orderPolicies)('order.refund', ({ params }, ctx) => load(params.id), (_input, { order }) => refund(order)), { failureHeaders: authFailureHeaders })`. Import `authFailureHeaders` and `principalFromHeaders` from `@arki/auth/http`; the route declares `failures: AUTH_FAILURES`.
5. The loader returns `null` for a missing row. It may check workspace membership; the policy never queries.

```ts
import { os } from '@orpc/server';
import { z } from 'zod';

import type { AnyPrincipal } from '@arki/auth';
import { AUTH_FAILURES, definePolicies } from '@arki/auth';
import { can } from '@arki/auth/orpc';
import { errorMap } from '@arki/failure/orpc';

type Insight = { readonly id: string; readonly userId: string };
type RequestContext = {
  readonly principal: AnyPrincipal | null;
  readonly insights: { byId(id: string): Promise<Insight | null> };
};

const insightPolicies = definePolicies<{ insight: Insight }>()({
  insight: { view: ({ principal, insight }) => insight.userId === principal.user.id, dismiss: () => true },
});

export const dismiss = os
  .$context<RequestContext>()
  .errors(errorMap(...AUTH_FAILURES))
  .$meta<{ policy?: string }>({})
  .meta({ policy: 'insight.dismiss' })
  .input(z.object({ insightId: z.string() }))
  .use(can(insightPolicies)('insight.dismiss', ({ insightId }, { insights }) => insights.byId(insightId)))
  .handler(({ context }) => ({ dismissed: context.insight.id }));
```

### Expose a user column

1. Add the column to `columns.user` in `createAuthTables`.
2. Add its name to `user.fields` in the definition. Add it to `user.signUpFields` only if a client may set it at sign-up.
3. Read it as `principal.user.<name>`. Its type is the column's type.

A name that is not a column does not compile, and throws `ARKI_AUTH_E001` at boot for untyped callers. A column you do not list never reaches the principal or the client.

### Test code that needs a signed-in user

1. `testAuth(definition, { tables })` from `@arki/auth/testing` builds the real engine on an in-memory PGlite, with mail in a sink.
2. `actingAs(auth, { email, ...columns })` makes a real session and returns headers that carry it.
3. `lastMagicLink(mail, email)` or `lastLink(mail, template, email)` reads the link from the latest mail.

```ts run
import { pgSchema } from 'drizzle-orm/pg-core';

import { defineAuth } from '@arki/auth';
import { authIdSources, createAuthTables } from '@arki/auth/pg';
import { actingAs, testAuth } from '@arki/auth/testing';
import { pgColumns } from '@arki/db/pg';

const c = pgColumns(pgSchema('notes'));
const tables = createAuthTables(c, {
  fill: 'app',
  ids: authIdSources,
  columns: {
    user: {
      plan: c
        .text('plan', { enum: ['free', 'pro'] })
        .notNull()
        .default('free'),
    },
  },
});
const definition = defineAuth({
  app: { name: 'Notes', key: 'notes' },
  methods: ['password'],
  user: { fields: ['plan'] },
});

const { auth, dispose } = await testAuth(definition, { tables });
try {
  const { headers } = await actingAs(auth, { email: 'alice@notes.test', plan: 'pro' });
  const principal = await auth.principal(headers);
  if (principal?.user.plan !== 'pro') throw new Error(`expected plan "pro", got ${principal?.user.plan}`);
  if (principal.via !== 'cookie') throw new Error(`expected a cookie session, got ${principal.via}`);
} finally {
  await dispose();
}
```

For Playwright, mount `createE2EHandler({ auth, enabled, defaultEmail, password })` from `@arki/auth/testing/tanstack-start`. It answers 404 unless `enabled` is `true`, and only signs in `.test` addresses. In each backend, keep one test that calls `assertAuthBoots(() => import('../infra/auth'))` from `@arki/auth/testing/production-boot`.

For a backend's own repositories and role callers on a real Postgres and Redis, use `initTester` from `@arki/auth/testing/integration-tester`. Follow [Integration tester](integration-tester.md).

### Seal provider tokens

1. Run `createSealKeys()` from `@arki/auth/seal` once. Store `publicKey` and `privateKey` as two env values.
2. Set `runtime().sealTokens: { publicKey }` in every process that runs the auth. Add `privateKey` only in the process that uses the tokens.
3. Read a stored token with `unsealToken(stored, privateKey)`. Check with `SealUnopenable.is(result)` first: `auth.seal_unopenable` means the value was changed or sealed for another pair.
4. A value without the `sealed:` prefix comes back unchanged, so rows from before the switch keep working until their next write seals them.
5. Bind a value to its row: `sealToken(token, publicKey, { context: 'table:<row id>:<column>' })`, and open it with the same `{ context }`. A copy in another row returns `auth.seal_unopenable`.
6. Rotate keys: seal with the new public key, open with `unsealToken(stored, [newPrivateKey, oldPrivateKey], { context })`. Compare `sealedKeyId(stored)` with `sealKeyId(newPublicKey)` to find what still needs a re-seal. A `sealed:v1:` value has no key id or context; re-seal it on its next write.

While `sealTokens` is set, `/get-access-token`, `/refresh-token` and `/account-info` answer 404. Open and refresh tokens in your own worker code.

### Let the app own workspaces, and check sign-ups for bots

1. Set `workspaces: { teams: false, lifecycle: 'app' }` when the app creates, renames and deletes workspaces itself. `/organization/create`, `/organization/update` and `/organization/delete` answer 404; members, invitations, roles and `set-active` stay open.
2. Set `runtime().turnstile: { secretKey, paths: ['/sign-up/email'] }` and send the widget's token in the `x-captcha-response` header. No token: 400. Refused token: 403. In tests use Cloudflare's test secrets (`1x…AA` passes, `2x…AA` fails).

### Move an app from the old API

Follow [the migration guide](migration.md). It maps every old name to the new one and lists the per-app steps.

## Rules that bite

- Never import `better-auth` in app code. Use `auth.principal`, `auth.sessions` and the steps.
- Never cast a session user (`user.id as UserId`, `user as UserModel`). The principal is already typed from the table.
- The table makes every id. The engine runs with `generateId: false`, so an id column needs a `$defaultFn` (an `@arki/auth/ids` factory has one).
- Production refuses `rateLimit: false` and a missing `rateLimit`. Tests get `rateLimit: false` from `testAuth`.
- Set `runtime().clientIp`: `{ header: '<name>' }` behind a proxy, `{ from: 'socket' }` without one. Production refuses to boot without it (`ARKI_AUTH_E009`), and with `{ from: 'socket' }` refuses a request that has no socket address (`ARKI_AUTH_E010`). Without it in development, no request header counts: the limiter keys on the socket address, else the target account (signed-in user, else the body `email` on sign-in, reset request and magic-link sign-in), else one shared key. Pass `clientAddress` to `signInWithIdToken`.
- The origin and CSRF checks are always on, also under `NODE_ENV=test`. Requests a test sends to `auth.handler` carry an `origin` header equal to the app URL, as a browser's do.
- `passkey` needs `passkey: { rpName }` and the `Passkey` table from `createPasskeyTables`. Adding a passkey needs a fresh session. A passkey never makes a user.
- A magic link to an unknown email signs that person up. Set `magicLink: { signUp: false }` for sign-in-only links; the request still answers 200 and the link is refused when it is used.
- A template validator defect throws `schema.validator_defect` at the auth callback boundary. It is not converted to a delivery refusal.
- A failed verify mail at password sign-up is logged by the engine, not returned as `ARKI_AUTH_E006`. Asking for the mail again returns `E006`.
- `workspaces` needs `Session.activeOrganizationId` and `Session.activeTeamId` columns (`ARKI_AUTH_E007`). `principal.workspace` is the selection, not proof of membership.
- `expo` is `false` by default. Native apps set `expo: true`.
- A policy never gets the input and never queries. Input rules go in the schema; membership checks go in the loader.
- `can` needs the same policy name in the contract meta (`ARKI_AUTH_E008`). Someone else's row and a missing row both answer `auth.not_found` (404).
- `freshSession` needs `sessions.freshFor`. Without it the step throws `ARKI_AUTH_E001` on its first signed-in call, not at boot: the step is a plain function and never sees the definition.
- A sign-in on a request that carries the same user's session revokes that session. Do not keep the old cookie for later calls.
- `sealTokens` closes the engine's token routes (`/get-access-token`, `/refresh-token`, `/account-info`): they would hand out sealed text. `auth.engine.api` token calls return sealed text too. Open tokens with `unsealToken` in the process that holds the private key.
- A seal key that does not parse throws `ARKI_AUTH_E011`. A sealed value that does not open is the returned failure `SealUnopenable` (`auth.seal_unopenable`), never a throw; check with `SealUnopenable.is(result)`.
- Events are observers. They never change the response. Only `beforeUserCreate` can refuse, by throwing an `AuthError`.

## Errors

| Code             | Meaning                                                                                                                | What to do                                                                                |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `ARKI_AUTH_E001` | Bad configuration: unknown method or field, missing provider keys, bad duration, no limiter store in production. Boot. | Fix the definition or the bindings. The message names the field.                          |
| `ARKI_AUTH_E002` | Secret missing or shorter than 32 characters in production. Boot.                                                      | Set `AUTH_SECRET` to 32+ random characters.                                               |
| `ARKI_AUTH_E003` | A method sends mail and no mailer is bound. Boot.                                                                      | Add the `mail` unit (`@arki/mail/dot`) or pass `mail`.                                    |
| `ARKI_AUTH_E004` | The engine's user lacks an exposed column. 500.                                                                        | Check `user.fields` against the table and the database.                                   |
| `ARKI_AUTH_E005` | A testing helper ran with `production: true`. 500.                                                                     | Never mount test helpers in production.                                                   |
| `ARKI_AUTH_E006` | The mailer failed to send an auth mail. 500 with a generic message.                                                    | Check the mail transport. The user may ask again.                                         |
| `ARKI_AUTH_E007` | `workspaces` is on without its tables or session columns. Boot.                                                        | Add `createWorkspaceTables` and the two session columns.                                  |
| `ARKI_AUTH_E008` | `can` checks a policy the procedure's contract meta does not name. 500, a bug.                                         | Add `.meta({ policy: '<group>.<action>' })` to the contract, with the same name as `can`. |
| `ARKI_AUTH_E009` | Production with no `runtime().clientIp`: sign-up and mail requests would share one rate-limit budget. Boot.           | Set `runtime().clientIp` to `{ header: '<the proxy header>' }`, or `{ from: 'socket' }` with no proxy. |
| `ARKI_AUTH_E010` | `clientIp: { from: 'socket' }` in production, and the request (or an id-token sign-in) has no address. 500.          | Serve through srvx (`request.ip`), use `{ header }` behind a proxy, pass `clientAddress`. |
| `ARKI_AUTH_E011` | A seal key does not parse: `runtime().sealTokens` at boot, or the key given to `sealToken` or `unsealToken`. | Copy both keys unchanged from one `createSealKeys()` call; check they are not swapped. |
| `ARKI_AUTH_E012` | A policy name is not `group.action`, or the policy tree does not define it. 500, a bug. | Use a name from the tree `definePolicies` built. Do not change the tree at runtime. |
| `ARKI_AUTH_E014` | An `IntegrationTester` was used before `setup()`, or `getCaller()` before `asUser()` or another role. Tests only. | Await `setup()` in `beforeAll`. Pick a caller first. |
| `ARKI_AUTH_E015` | `IntegrationTester.seed` got a key that names no table in the schema. Tests only. | Use the table export names of the tester's schema. |
| `ARKI_AUTH_E016` | A testing assertion failed: `lastLink` found no mail with a link, or `assertValidId` got a bad id. Tests only. | Check the code under test sent that mail, or returned an id with that prefix. |
| `ARKI_AUTH_E017` | The Playwright setup from `createAuthGlobalSetup` could not mint the e2e session. Tests only. | Start the dev server without `NODE_ENV=production`, and mount `createE2EHandler`. |
| `ARKI_AUTH_E018` | A sign-in form asked for magic-link sign-in, and the auth client has no magic-link plugin. | Add `'magicLink'` to `methods`, or hide the magic-link form. |
| `auth.seal_unopenable` | `SealUnopenable`, checked with `SealUnopenable.is(result)`: `unsealToken` got a sealed value that does not open: changed, cut, sealed for another pair, unknown version. 500, returned. | Use the private key of the pair that sealed it. A changed value is lost: the user connects the provider again. |
| `auth.unexpected_engine_answer` | `UnexpectedEngineAnswer`, returned by `signInWithIdToken` when the engine answers in a way the package does not expect: a status that is not a refusal, or no bearer token. 500, data `{ status }`. | Read the engine logs for that status. A crashing `beforeUserCreate` hook causes this. |
| `auth.session_not_fresh` | `freshSession` saw a session older than `sessions.freshFor`. 403, data `{ freshFor }`. | Sign in again on the same device, then retry. |
| `ARKI_AUTH_E401` | No principal, or a cookie and a bearer token together. 401.                                                            | Sign in. Send one credential per request.                                                 |
| `ARKI_AUTH_E403` | `role()` or `verified` refused. 403.                                                                                   | Expected for users without the role or a verified email.                                  |
| `ARKI_AUTH_E429` | The rate limiter refused. 429 with `Retry-After`.                                                                      | Wait the given seconds.                                                                   |
| `ARKI_AUTH_E503` | The rate-limit store failed. 503. The request is refused, never let through.                                           | Check the KV store (Redis).                                                               |

## Verify

```sh
turbo run build typecheck lint test --filter=@arki/auth --force
cd packages/auth && bun run test:docs
cd packages/auth && bun run test:runtimes
bun run layers
dot explain --json | jq .data.services   # in an app using @arki/auth/dot: lists auth, needing db and mail
dot doctor --json | jq .data             # in that app: no missing db or mail service
```

## ID generation

`./ids` generators infer `IdGenerationFailure` from Contracts alongside the success ID. Propagate it and declare `ID_GENERATION_FAILURES` at owned boundaries; keep stored ID types derived from the declaration or schema. The Drizzle default is the foreign string-only callback where the internal exception bridge belongs.
