# @arki/auth

Sign-in for Arki apps on Bun, TanStack Start and oRPC. You write one declaration (`defineAuth`) and bind it once on the server (`createAuth`, or the Dot unit `auth`). The principal, the guards and the client read their types from that declaration and from your own user table. Every security claim points at a test that runs on PGlite; the core flows also run on libSQL.

The engine is [Better Auth](https://www.better-auth.com) 1.7.7. It stays behind this package's API. App code never imports `better-auth`.

Status: version 0.x, public. The old API (`defineAuthBackend`, `@arki/auth/schema`, `@arki/auth/create-auth` and the rest) is gone. [docs/migration.md](./docs/migration.md) maps every old name to the new one.

## Install

```sh
bun add @arki/auth
```

Add the peers for the entries you use: `@arki/dot` for `./dot`, `@orpc/server` for `./orpc`, React and TanStack for the UI entries.

## Quick start

Declare which sign-in methods the app has. This is plain data: no engine, no database. The browser can import it.

```ts
import { defineAuth } from '@arki/auth';

export const authDefinition = defineAuth({
  app: { name: 'Notes', key: 'notes' },
  methods: ['password'],
});
```

Bind it on the server, guard procedures and add the form with the [recipes](#recipes) below.

## When not to use this

- Your app does not run on Bun with TanStack Start and oRPC. This package supports that one stack. It has no adapter for Next.js or Express.
- You need an identity provider for other apps (an OAuth server). This is sign-in for one app.
- You need multi-factor, API keys or email one-time codes. They are not in this version (see [Limits](#limits)).
- You want a general Better Auth wrapper. App code never imports `better-auth` here.

## Runtime support

`@arki/auth` and `@arki/auth/password` are pure: no engine, no database, no Node built-ins. The password hash is scrypt in pure JavaScript (`@noble/hashes`). `scripts/smoke.mjs` loads `.`, `./ids`, `./zod`, `./password` and `./workspaces` through the export map and checks them. `./seal` is pure too: WebCrypto only (X25519, HKDF, AES-GCM). `scripts/smoke/seal.mjs` proves it on Node, Bun, Deno and the browser; it does not run on Hermes, which has no WebCrypto X25519.

`./ids` and `./workspaces` are pure too: `./ids` declares its ids with `defineId` (`@arki/contracts`), and the workspace database parts live on `./pg/workspaces`. `./zod` is pure and needs Zod. `bun run test:runtimes` runs the smoke script on Node, Bun, Deno and in a browser against the built `dist/`.

ID generators return their inferred ID or `IdGenerationFailure` from `@arki/contracts`. Narrow with `isFailure` before using the value, and declare `ID_GENERATION_FAILURES` at managed boundaries. ID types and schemas still describe successful strings only. Table defaults bridge failures to Drizzle's exception protocol; owned DB transactions recover the canonical failure.

Every other entry is Node and Bun.

`./react` and `./react/templates` are the exception. They load only inside a bundler, because they render `@arki/ui` source. `package.json` lists them in `arki.bundlerOnly`, so the release smoke checks them with a Vite build, not a plain Node import.

<!-- runtimes:start -->
| Runtime | Result | Version tested | Date (UTC) |
| --- | --- | --- | --- |
| node | pass | v22.13.1 | 2026-11-05 |
| bun | pass | 1.4.2 | 2026-11-05 |
| deno | pass | 2.9.8 | 2026-11-05 |
| browser | pass | Chromium 156.0.8078.4 | 2026-11-05 |
| hermes | n/a | - | 2026-11-05 |
<!-- runtimes:end -->

## Recipes

Five tasks cover most apps. Each one builds on the one before.

### Recipe 1: set up sign-in for an app

This builds sign-in for an app called Notes: password, magic link and Google, one extra user column (`plan`), and bearer tokens for a native client. First the tables, then the declaration, then the Dot unit.

#### The tables (the app owns this file)

`createAuthTables` builds the four engine tables in your Postgres schema. You choose the ids and add your own columns. The engine never makes ids: every id comes from the table's `$defaultFn`.

```ts
// backend/src/features/auth/model/tables.ts
import { pgSchema } from 'drizzle-orm/pg-core';

import { authIdSources, createAuthTables } from '@arki/auth/pg';
import { pgColumns } from '@arki/db/pg';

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
export const { User, Session, Account, Verification, userForeignKeys } = authTables;
```

#### The declaration (shared by the backend and the start app)

`defineAuth` is plain data. It imports no engine and no database code, so the browser can import it too.

```ts continue
// shared/auth.ts
import { defineAuth } from '@arki/auth';

export const authDefinition = defineAuth({
  app: { name: 'Notes', key: 'notes' },
  methods: ['password', 'magicLink', 'google'],
  user: { fields: ['plan'] },
  sessions: { bearer: true },
});
```

#### The Dot unit

`auth(definition, bindings)` takes `db` and `mail` from the Dot graph. `runtime` runs at boot, so `dot explain` and the manifest never read a secret. `providers` must hold exactly the social methods you enabled: here `google`, and nothing else.

```ts continue
// backend/src/infra/auth.ts
import type { PrincipalOf } from '@arki/auth';
import type { AuthOf } from '@arki/auth/dot';
import type { KV } from '@arki/kv';
import { auth } from '@arki/auth/dot';
import { tanstackStart } from '@arki/auth/tanstack-start';

declare const env: {
  readonly VITE_URL: string;
  readonly PRODUCTION_URL?: string;
  readonly AUTH_SECRET: string | undefined;
  readonly NODE_ENV: string;
  readonly GOOGLE_CLIENT_ID: string;
  readonly GOOGLE_CLIENT_SECRET: string;
  readonly CLOUDFLARE_ACCOUNT_ID: string;
  readonly CLOUDFLARE_EMAIL_API_TOKEN: string;
};
declare const kv: KV;

export const authn = auth(authDefinition, {
  tables: authTables,
  runtime: () => ({
    url: env.VITE_URL,
    productionUrl: env.PRODUCTION_URL,
    secret: env.AUTH_SECRET,
    production: env.NODE_ENV === 'production',
    providers: { google: { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET } },
    clientIp: { header: 'cf-connecting-ip' },
  }),
  rateLimit: { store: kv },
  plugins: [tanstackStart()],
});
export type Auth = AuthOf<typeof authn>;
export type Principal = PrincipalOf<Auth>;
```

An app that calls Google APIs for the user after sign-in (a nightly read of their mail, their YouTube subscriptions) sets `providers.google.accessType: 'offline'`. Google then sends a refresh token when the user consents, and the app keeps access after the one-hour access token expires. Without it, Google sends no refresh token. Any other value fails at boot with `ARKI_AUTH_E001`.

An environment without a provider's OAuth client (a laptop, a preview) turns it off with `providers.google: null`. The auth boots without Google and logs a warning. Missing or empty credentials still fail at boot with `ARKI_AUTH_E001`, so only a deliberate `null` turns a provider off. `auth.capabilities` is what the server serves: its `social` list leaves out the providers turned off. Send it to the browser (a loader or a server function) and build the sign-in buttons from it, because `authClient.capabilities` lists every declared provider.

The app adds the unit after its database and mail units. `database` here comes from [the docs fixture](docs/examples/fixture.ts), which holds an in-memory database for the examples; use your own database unit.

```ts continue
import { defineApp } from '@arki/dot';
import { mail } from '@arki/mail/dot';
import { cloudflare } from '@arki/mail/http/cloudflare';

import { database } from './fixture.ts';

export const app = defineApp('notes')
  .infra(database)
  .infra(
    mail(() => ({
      transport: cloudflare({ accountId: env.CLOUDFLARE_ACCOUNT_ID, apiToken: env.CLOUDFLARE_EMAIL_API_TOKEN }),
      from: 'Notes <hi@notes.app>',
    })),
  )
  .infra(authn);
```

### Recipe 2: guard a procedure

The gateway reads the principal once per request. `authed`, `verified` and `role(name)` are plain functions. Attach one with `step()` from `@arki/dot/orpc` (imported as `rpcStep` below). Each one narrows `context.principal` to non-null and keeps your own principal type.

```ts continue
// backend/src/entrypoints/middleware.ts and gateway.ts
import { os } from '@orpc/server';

import { AUTH_FAILURES, authed, freshSession, role } from '@arki/auth';
import { step as rpcStep } from '@arki/dot/orpc';
import { errorMap } from '@arki/failure/orpc';

export type RequestContext = { readonly principal: Principal | null; readonly headers: Headers };

export async function requestContext(request: Request, authService: Auth): Promise<RequestContext> {
  return { principal: await authService.principal(request.headers), headers: request.headers };
}

// backend/src/features/profile/entrypoints/procedures.ts
export const me = os
  .$context<RequestContext>()
  .errors(errorMap(...AUTH_FAILURES))
  .use(rpcStep(authed))
  .handler(({ context }) => ({
    id: context.principal.user.id, // UserId, branded
    email: context.principal.user.email, // string
    plan: context.principal.user.plan, // 'free' | 'pro'
  }));
export const adminStats = os
  .$context<RequestContext>()
  .errors(errorMap(...AUTH_FAILURES))
  .use(rpcStep(role('admin')))
  .handler(({ context }) => ({ askedBy: context.principal.user.id }));
```

Risky actions (delete the account, change the password, publish) ask for a fresh sign-in. Set `sessions: { freshFor: 1800 }` in `defineAuth`, then attach `freshSession` the way you attach `authed`. A session older than 30 minutes gets 403 `auth.session_not_fresh`, with `freshFor` in its data. The client then shows the sign-in form again. A re-sign-in replaces the session: when a sign-in succeeds on a request that carries the same user's session, that old session is revoked, so one session is left. Another user's sign-in keeps the old session. `freshSession` without `sessions.freshFor` throws `ARKI_AUTH_E001` on its first signed-in call.

```ts continue
export const deleteWorld = os
  .$context<RequestContext>()
  .errors(errorMap(...AUTH_FAILURES))
  .use(rpcStep(freshSession))
  .handler(({ context }) => ({ deletedBy: context.principal.user.id }));
```

`@arki/http` routes read the principal with one step, then check it with another:

```ts continue
// backend/src/features/profile/entrypoints/routes.ts
import { z } from 'zod';

import { authFailureHeaders, principalFromHeaders } from '@arki/auth/http';
import { step as httpStep, route, routes } from '@arki/http';

const getProfile = route.get('/profile', {
  id: 'profile',
  failures: AUTH_FAILURES,
  output: z.object({ plan: z.string() }),
});

export const profileRoutes = (authService: Auth) =>
  routes()
    .use(httpStep(principalFromHeaders(authService), { failureHeaders: authFailureHeaders }))
    .use(httpStep(authed, { failureHeaders: authFailureHeaders }))
    .bind(getProfile, (_input, ctx) => ({ plan: ctx.principal.user.plan }));
```

### Recipe 3: add the sign-in form

```tsx skip="needs a TanStack Start app and a browser"
// start/src/features/auth/client.ts
import { createAuthClient, createSignInHandlers, SignInForm } from '@arki/auth/react';

import { authDefinition } from '../../../../shared/auth';

export const authClient = createAuthClient(authDefinition, { baseURL: getBaseUrl() });
export const useSession = authClient.useSession;

// start/src/routes/auth/$.tsx
function AuthPage() {
  return <SignInForm definition={authDefinition} handlers={createSignInHandlers(authClient, { redirectTo: '/' })} />;
}
```

The form shows only the methods the definition enables. `createSignInHandlers` takes the client `createAuthClient` returns as it is, also in an app compiled with `exactOptionalPropertyTypes`.

Pass `errorTo: '/auth/sign-in'` to `createSignInHandlers` so an expired or used magic link (or a cancelled social sign-in) lands back on your sign-in page with `?error=…` instead of the engine's error page.

#### Custom form with `useSignInForm`

`SignInForm` is one skin over the `useSignInForm` hook. To draw your own markup, call the hook. It keeps the same rules: the modes the definition allows, refusal texts by reason, the resend cooldown and the focus moves.

```tsx skip="needs a TanStack Start app and a browser"
import { createSignInHandlers, useSignInForm } from '@arki/auth/react';

function MySignIn() {
  const form = useSignInForm({ definition: authDefinition, handlers: createSignInHandlers(authClient, { redirectTo: '/' }) });
  if (form.status === 'sent') {
    return <h1 ref={form.sentHeadingRef} tabIndex={-1}>{form.localization.magicLinkSentTitle}</h1>;
  }
  return (
    <form onSubmit={form.submit}>
      {form.error ? <p role="alert">{form.error}</p> : null}
      <label htmlFor={form.ids.email}>{form.localization.email}</label>
      <input id={form.ids.email} value={form.email} onChange={e => form.setEmail(e.target.value)} />
      <button disabled={form.busy}>{form.submitLabel}</button>
    </form>
  );
}
```

The hook also returns `password`/`setPassword`, `passwordOpen`, `canSwitchMode`/`switchMode`, `resendIn`, `resent`, `resend`, `changeEmail`, `methods.social`, `socialPending` and `signInWithSocial`. Name its result with `SignInFormState` when you split a skin into parts.

#### Sign-up and password reset forms

Three more headless hooks follow the same pattern: `useSignUpForm`, `useForgotPasswordForm` and `useResetPasswordForm`. Wire them with `createSignUpHandlers(authClient, { redirectTo, onSignedUp? })` and `createPasswordResetHandlers(authClient, { resetTo })`. `resetTo` is your page the mailed link opens; the engine adds `?token=…`. Each hook checks the fields before it calls the server and returns `error` with `errorField`, the input the error belongs to.

```tsx skip="needs a TanStack Start app and a browser"
import { createPasswordResetHandlers, useResetPasswordForm } from '@arki/auth/react';

const resetHandlers = createPasswordResetHandlers(authClient, { resetTo: '/reset-password' });

function ResetPassword({ token }: { token: string | undefined }) {
  const form = useResetPasswordForm({ handlers: resetHandlers, token });
  if (form.tokenMissing) return <p>{form.localization.linkIncompleteTitle}</p>;
  if (form.status === 'done')
    return (
      <h1 ref={form.doneHeadingRef} tabIndex={-1}>
        {form.localization.doneTitle}
      </h1>
    );
  return (
    <form onSubmit={form.submit}>
      <label htmlFor={form.ids.password}>{form.localization.password}</label>
      <input
        id={form.ids.password}
        type="password"
        value={form.password}
        onChange={e => form.setPassword(e.target.value)}
        aria-invalid={form.errorField === 'password'}
      />
      <label htmlFor={form.ids.confirm}>{form.localization.confirm}</label>
      <input
        id={form.ids.confirm}
        type="password"
        value={form.confirm}
        onChange={e => form.setConfirm(e.target.value)}
        aria-invalid={form.errorField === 'confirm'}
      />
      {form.error ? <p role="alert">{form.error}</p> : null}
      <button disabled={form.busy}>{form.localization.submitAction}</button>
    </form>
  );
}
```

`useSignUpForm` shows its `'done'` view when the email must be verified first; when the engine signs the new user in, the handler navigates to `redirectTo` instead. With `verifyEmail: 'require'` (the default) a taken email answers like a new one, so `emailTaken` only comes back when users may sign in before they verify. `useForgotPasswordForm` answers every address the same way and has the same resend cooldown as the sign-in form.

To guard a route, pass `createRequireAuth` your session server function and a callback that builds the router's own `redirect`. The redirect's route types are inferred, so a typed "come back here" `search` is checked against your routes:

```tsx skip="needs a TanStack Start app"
// start/src/routes/studio/route.tsx
export const Route = createFileRoute('/studio')({
  beforeLoad: ({ location }) =>
    createRequireAuth(getSessionFn, () => redirect({ to: '/sign-in', search: { redirect: location.href } }))(),
});
```

### Recipe 4: test code that needs a session

`testAuth` builds the same engine on an in-memory PGlite. `actingAs` makes a real session through it.

```ts run
// backend/src/features/profile/__tests__/me.test.ts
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
  sessions: { bearer: true },
});

const { auth, dispose } = await testAuth(definition, { tables });
try {
  const { headers } = await actingAs(auth, { email: 'alice@notes.test', plan: 'pro' });
  const principal = await auth.principal(headers);
  if (principal === null) throw new Error('expected a principal');
  if (principal.user.plan !== 'pro') throw new Error(`expected plan "pro", got ${principal.user.plan}`);
  if (principal.via !== 'cookie') throw new Error(`expected a cookie session, got ${principal.via}`);

  const phone = await actingAs(auth, { email: 'alice@notes.test' }, { via: 'bearer' });
  const sessions = await auth.sessions.list(principal);
  if (sessions.length !== 2) throw new Error(`expected 2 sessions, got ${sessions.length}`);

  await auth.sessions.revokeOthers(principal);
  if ((await auth.principal(phone.headers)) !== null) throw new Error('the other session should be revoked');
} finally {
  await dispose();
}
```

### Recipe 5: test the production boot

One test per backend imports the real auth module as production and checks that every declared method is on, that rate limiting is on and that cookies are secure. It sends no request, so it needs no database.

```ts skip="needs the app's auth module"
import { it } from 'vitest';

import { assertAuthBoots } from '@arki/auth/testing/production-boot';

it('the auth boots as declared in production', () => assertAuthBoots(() => import('../../infra/auth')));
```

## SQLite

The same tables and the same engine run on SQLite (libSQL). The tables are written once against the column kit of `@arki/db`, so the only difference is the kit you pass and the entry you import from:

|                    | Postgres                                          | SQLite                                                       |
| ------------------ | ------------------------------------------------- | ------------------------------------------------------------ |
| Kit                | `pgColumns(pgSchema('notes'))` from `@arki/db/pg` | `sqliteColumns({ prefix: 'notes_' })` from `@arki/db/sqlite` |
| Tables and runtime | `@arki/auth/pg`                                   | `@arki/auth/sqlite`                                          |
| Workspace tables   | `@arki/auth/pg/workspaces`                        | `@arki/auth/sqlite/workspaces`                               |
| Test database      | `testAuth(definition, { tables })` (PGlite)       | `testAuth(definition, { tables, database: 'libsql' })`       |

SQLite has no schemas, so the Postgres schema becomes a table-name prefix. `createAuth` reads the dialect from `db`; there is no option to set.

```ts
import { defineRelations } from 'drizzle-orm';

import { defineAuth } from '@arki/auth';
import { authIdSources, createAuth, createAuthTables } from '@arki/auth/sqlite';
import { createWorkspaceTables } from '@arki/auth/sqlite/workspaces';
import { EMPTY_TWEAKS, tweaksSpec } from '@arki/auth/tweaks-column';
import { defineId } from '@arki/contracts';
import { createLibsqlDb } from '@arki/db/libsql';
import { sqliteColumns } from '@arki/db/sqlite';

const c = sqliteColumns({ prefix: 'notes_' });

export const authTables = createAuthTables(c, {
  fill: 'app',
  ids: authIdSources,
  columns: {
    user: { tweaks: tweaksSpec(c).notNull().default(EMPTY_TWEAKS) },
    session: { activeOrganizationId: c.text('active_organization_id'), activeTeamId: c.text('active_team_id') },
  },
});
export const workspaceTables = createWorkspaceTables(c, {
  fill: 'app',
  user: authTables.User,
  ids: {
    organization: c.id(defineId('organization_')),
    member: c.id(defineId('mem_')),
    invitation: c.id(defineId('inv_')),
    team: c.id(defineId('team_')),
    teamMember: c.id(defineId('tmem_')),
  },
});

const { db } = createLibsqlDb({ url: 'file:notes.db', relations: defineRelations({}) });
export const auth = createAuth(
  defineAuth({ app: { name: 'Notes', key: 'notes' }, methods: ['password'], workspaces: { teams: true } }),
  {
    db,
    tables: { ...authTables, ...workspaceTables },
    rateLimit: { store: 'memory' },
    runtime: () => ({ url: 'http://localhost:3000', secret: process.env.AUTH_SECRET, production: false }),
  },
);
```

Limits on SQLite:

- Timestamps keep milliseconds, not microseconds.
- Case-insensitive matching covers ASCII letters only.
- Unique-violation errors carry no constraint name.
- The workspace scoping kernel (`workspaceReadFilter` and the rest) builds Postgres filters and stays on `@arki/auth/pg/workspaces`.

## Passkeys

A passkey signs a user in with the device's own unlock: face, fingerprint or PIN. A signed-in user adds a passkey; later the passkey alone signs them in. A passkey sign-in is a fresh sign-in, so it passes `freshSession` and can unlock a risky action.

List the method, name the app as the device shows it, and add the `passkeys` table:

```ts
import { pgSchema } from 'drizzle-orm/pg-core';

import { defineAuth } from '@arki/auth';
import { authIdSources, createAuthTables, createPasskeyTables } from '@arki/auth/pg';
import { pgColumns } from '@arki/db/pg';

export const authDefinition = defineAuth({
  app: { name: 'Notes', key: 'notes' },
  methods: ['password', 'passkey'],
  passkey: { rpName: 'Notes' },
  sessions: { freshFor: 5 * 60 },
});

const c = pgColumns(pgSchema('notes'));
const authTables = createAuthTables(c, { fill: 'app', ids: authIdSources });
const passkeyTables = createPasskeyTables(c, { fill: 'app', user: authTables.User, ids: authIdSources });
export const tables = { ...authTables, ...passkeyTables };
```

In the browser, the client from `createAuthClient(authDefinition)` gains the passkey API. Its types follow `methods`; no type arguments:

- `authClient.passkey.addPasskey({ name })` registers this device. It needs a fresh session.
- `authClient.signIn.passkey()` signs in. On a request that already carries the same user's session, the old session is revoked, so one fresh session is left.
- `authClient.passkey.listUserPasskeys()` and `authClient.passkey.deletePasskey({ id })` manage the caller's own passkeys.

To unlock a risky action, guard the procedure with `freshSession`. When it answers `auth.session_not_fresh`, call `authClient.signIn.passkey()` and send the request again.

Rules:

- The relying party id is the host of `runtime.url`. Only answers signed for that origin are accepted.
- `passkey: { rpName }` is required with the method and refused without it (`ARKI_AUTH_E001`). Boot refuses `passkey` without the `Passkey` table (`ARKI_AUTH_E007`).
- A passkey never makes a user. The user signs up with another method first.

## Sealing provider tokens

A Google or Microsoft sign-in stores the provider's tokens (`accessToken`, `refreshToken`, `idToken`) in the account table. Anyone with a copy of the database (a backup, a dump) could use them until the person revokes access. `sealTokens` locks them with a public key before they are stored.

Make one key pair, once, and keep both keys as env values:

```ts
import { createSealKeys } from '@arki/auth/seal';

const { publicKey, privateKey } = await createSealKeys();
```

Give `publicKey` to every process that runs the auth, and `privateKey` only to the process that uses the tokens (a mail worker):

```ts
import type { AuthRuntime } from '@arki/auth/pg';
import { defineAuth } from '@arki/auth';

const definition = defineAuth({ app: { name: 'Mail', key: 'mail' }, methods: ['google'] });

export const runtime = (publicKey: string): AuthRuntime<typeof definition> => ({
  url: 'https://mail.example.com',
  secret: 'a-random-secret-of-at-least-32-characters',
  production: true,
  clientIp: { header: 'cf-connecting-ip' },
  providers: { google: { clientId: 'id', clientSecret: 'secret' } },
  sealTokens: { publicKey },
});
```

The worker opens a stored token with `unsealToken`:

```ts
import { SealUnopenable, unsealToken } from '@arki/auth/seal';

export async function gmailAccessToken(stored: string, privateKey: string) {
  const token = await unsealToken(stored, privateKey);
  // auth.seal_unopenable: the value was changed, or sealed for another key pair. Pass it on; the
  // caller asks the person to connect Gmail again.
  if (SealUnopenable.is(token)) return token;
  return { authorization: `Bearer ${token}` };
}
```

How it works and what it means:

- Each seal is a fresh X25519 key agreement with the public key, HKDF-SHA-256, then AES-256-GCM with a fresh IV, on the runtime's own WebCrypto. The text is `sealed:v2:<key id>:<base64url>`. The same token seals to a different text every time.
- `sealToken(value, publicKey, { context })` binds the value to where it lives, for example `connections:<row id>:refresh_token`. `unsealToken` needs the same context, so a value copied into another row or column does not open. No context and an empty context are the same.
- The key id is 11 characters derived from the public key (`sealKeyId(publicKey)`); `sealedKeyId(stored)` reads it back. To rotate, seal with the new public key and give `unsealToken` a list of private keys, `[current, previous]`. Drop the old key once no stored value has its key id.
- Values written as `sealed:v1:` by earlier versions still open. They carry no key id and no context, so they open under any context; write them again (a token refresh does) to bind them.
- A process with only the public key signs people in and seals new tokens. It cannot open a stored one.
- A value without the `sealed:` prefix comes back from `unsealToken` unchanged. Rows stored before you turned sealing on keep working; the next sign-in stores the new tokens sealed.
- `sealToken` returns a value that is already sealed unchanged, so a copy you seal again is never locked twice.
- While `sealTokens` is set, the engine's token routes answer 404: `/get-access-token`, `/refresh-token` and `/account-info`. They would hand out sealed text, or send it to the provider. Open and refresh tokens in the process that holds the private key.
- A key that does not parse throws `ARKI_AUTH_E011`: at boot for `runtime().sealTokens`, at the call for `sealToken` and `unsealToken`. A sealed value that does not open is the returned failure `SealUnopenable` (`auth.seal_unopenable`, 500); check with `SealUnopenable.is(result)`: an operator checks that the private key belongs to the same pair.

## App-owned workspaces and a bot check on sign-up

- `workspaces: { teams: false, lifecycle: 'app' }` says the app creates, renames and deletes workspaces in its own code, with its own rules: a limit per person, a trial, an erase job before a delete. The engine's `/organization/create`, `/organization/update` and `/organization/delete` then answer 404 for everyone. Members, invitations, roles and `/organization/set-active` stay open; `set-active` refuses a workspace the person is not in (403). The default, `'engine'`, keeps all of them open.
- `runtime().turnstile: { secretKey, paths: ['/sign-up/email'] }` checks a Cloudflare Turnstile token before each route in `paths`. The browser sends the widget's token in the `x-captcha-response` header (`authClient.signUp.email(body, { headers: { 'x-captcha-response': token } })`). No token answers 400; a token Cloudflare refuses answers 403, and no user is made. Cloudflare's test secrets work in tests: `1x0000000000000000000000000000000AA` passes, `2x0000000000000000000000000000000AA` fails.

## Public imports

| Entry                                        | Runtime                              | What it gives you                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| -------------------------------------------- | ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@arki/auth`                                 | Node, Bun, Deno, browser             | `defineAuth`, `definePolicies`, `authed`, `freshSession`, `verified`, `role`, `AUTH_ERROR_CODES`, `AuthError`, `isAuthError`, `PASSWORD_MIN_LENGTH`, `AUTH_SECRET_MIN_LENGTH`, `authCookiePrefix` (the app's cookie prefix `auth-<app key>`, for a client that keeps the cookies itself, such as the Expo client's `cookiePrefix`); types `AuthDefinition`, `AccountOptions`, `AuthMethod`, `SocialMethod`, `IdTokenMethod`, `Seconds`, `VerifyEmailMode`, `WorkspacesOption`, `Principal`, `PrincipalOf`, `AnyPrincipal`, `AuthContext`, `PrincipalSession`, `PrincipalVia`, `AuthErrorCode`, `UserId`, `Policies`, `Policy`, `PolicyArgs`, `PolicyName`, `PolicyTree`, `AnyPolicies`, `PoliciesFor`, `PrincipalOfPolicies`, `SubjectOf`, `GroupOf`, `Loaded`, `RefusalOutcome` |
| `@arki/auth/ids`                             | Node, Bun, Deno, browser             | types `UserId`, `SessionId`, `AccountId`, `VerificationId`; `createUserId`, `createSessionId`, `createAccountId`, `createVerificationId`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `@arki/auth/zod`                             | Node, Bun, Deno, browser (needs Zod) | `userIdSchema`, `sessionIdSchema`, `accountIdSchema`, `verificationIdSchema`, `organizationIdSchema`, `teamIdSchema`, `emailSchema`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `@arki/auth/password`                        | Node, Bun, Deno, browser             | `hashPassword`, `verifyPassword`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `@arki/auth/seal`                            | Node, Bun, Deno, browser             | `createSealKeys`, `sealToken`, `unsealToken`, `isSealed`, `sealKeyId`, `sealedKeyId`, `SealUnopenable`: seal provider tokens with a public key (see Sealing provider tokens) |
| `@arki/auth/workspaces`                      | Node, Bun, Deno, browser             | `rankRole`, `roleAtLeast`, `scopeLevel`, `WorkspaceScopeError`; types `WorkspaceRole`, `WorkspaceContext`, `Scope`, `RowScope`, `ScopeLevel`, `OrganizationId`, `TeamId`                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `@arki/auth/pg`                              | Node, Bun                            | `createAuth`, `createAuthTables`, `auth*Columns`, `authIdSources`, `userIdColumns`, `sessionIdColumns`, `accountIdColumns`, `verificationIdColumns`, `assertAuthSecret`, `additionalFieldsFromColumns`, `authLinkInput`; types `Auth`, `AuthBindings`, `AuthRuntime`, `RateLimitBinding`, …                                                                                                                                                                                                                                                                                                                                 |
| `@arki/auth/pg/workspaces`                   | Node, Bun                            | `createWorkspaceTables`, `createWorkspaceForeignKeys`, `registerWorkspaceResource`, `getWorkspaceResource`, `resetWorkspaceRegistry`, `workspaceReadFilter`, `workspaceReadersOf`, `resolveWriteScope`, `canSeeRow`, `reassignScope`                                                                                                                                                                                                                                                                                                                                                                                        |
| `@arki/auth/sqlite`                          | Node, Bun                            | the same as `./pg`, on SQLite (libSQL), with SQLite id columns: `createAuth`, `createAuthTables`, `auth*Columns`, `authIdSources`, `userIdColumns`, `sessionIdColumns`, `accountIdColumns`, `verificationIdColumns`, `assertAuthSecret`, `additionalFieldsFromColumns`, `authLinkInput`; types `Auth`, `AuthBindings`, `AuthRuntime`, `RateLimitBinding`, …                                                                                                                                                                                                                                                                 |
| `@arki/auth/sqlite/workspaces`               | Node, Bun                            | `createWorkspaceTables`, `createWorkspaceForeignKeys` (the scoping kernel stays on `./pg/workspaces`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `@arki/auth/dot`                             | Node, Bun                            | `auth`, `AuthOf`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `@arki/auth/orpc`                            | Node, Bun                            | `can`, `assertFound`, `assertOwnedOrNotFound`, `assertOwnedOrForbidden`; types `PolicyGuard`, `PolicyLoader`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `@arki/auth/http`                            | Node, Bun                            | `principalFromHeaders`, `authorize`, `authFailureHeaders`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `@arki/auth/native`                          | React Native (Hermes), Node, Bun, Deno, browser | `nativePasskeys` (add, sign in, list and delete passkeys over the engine's passkey routes with the app's auth client fetch and `react-native-passkey`), `PasskeyCancelled`, `PasskeyDeviceFailed`, `PasskeyRefused`, `PasskeyUnreachable`; types `NativePasskeys`, `PasskeyDevice`, `AuthFetch`, `PasskeyRegisterOptions`, `PasskeyAuthenticateOptions`, `StoredPasskey` |
| `@arki/auth/react`                           | browser                              | `createAuthClient`, `SignInForm`, `useSignInForm`, `createSignInHandlers`, `useSignUpForm`, `useForgotPasswordForm`, `useResetPasswordForm`, `createSignUpHandlers`, `createPasswordResetHandlers`, `resolveAuthClientBaseUrl`; types `AuthClient`, `AuthCapabilities`, `SignInFormProps`, `SignInFormState`, `SignInLocalization`, …                                                                                                                                                                                                                                                                                       |
| `@arki/auth/react/templates`                 | browser                              | `AuthErrorPageTemplate`, `SignOutTemplate`, `VerifyRequestTemplate`, `LoginTemplate1`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `@arki/auth/tanstack-start`                  | Node, Bun, browser                   | `tanstackStart`, `createRequireAuth`, `ArkiAuthProvider`, `TanStackAuthProvider`; type `SignInRedirect`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `@arki/auth/testing`                         | Node, Bun                            | `testAuth`, `actingAs`, `lastLink`, `lastMagicLink`, `authenticatorCode`, `TEST_AUTH_SECRET`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `@arki/auth/testing/tanstack-start`          | Node, Bun                            | `createE2EHandler`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `@arki/auth/testing/production-boot`         | Node                                 | `assertAuthBoots`, `applyProductionBootEnv`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `@arki/auth/testing/integration-tester`      | Node, Bun                            | `IntegrationTester`, `initTester` and their types (real Postgres and Redis, role callers, rollback)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `@arki/auth/testing/playwright`              | Node                                 | Playwright global setup and fixtures                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `@arki/auth/env`, `@arki/auth/tweaks-column` | Node, Bun                            | unchanged helpers                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

Optional peers: `@arki/dot` for `./dot`, `@orpc/server` for `./orpc`, `@arki/http` for `./http`, React, `@arki/ui`, `@arki/icons` and TanStack for the UI entries, `@electric-sql/pglite` (or `@libsql/client` for `database: 'libsql'`), `drizzle-kit` and `vitest` for the testing entries, `@playwright/test` for `./testing/playwright`, `@arki/testing`, `testcontainers` and `@testcontainers/postgresql` for `./testing/integration-tester`.

## Failure behaviour

Auth failures are thrown as `AuthError` with a stable code. Handle each by its answer:

| Code             | Name                  | When                                                                                         | Answer                 |
| ---------------- | --------------------- | -------------------------------------------------------------------------------------------- | ---------------------- |
| `ARKI_AUTH_E001` | `invalidConfig`       | Unknown method or field, missing provider keys, bad duration, no limiter store in production | boot                   |
| `ARKI_AUTH_E002` | `weakSecret`          | Secret missing or shorter than 32 characters in production                                   | boot                   |
| `ARKI_AUTH_E003` | `mailRequired`        | A method sends mail and no mailer is bound                                                   | boot                   |
| `ARKI_AUTH_E004` | `principalShape`      | The engine's user lacks an exposed column                                                    | 500                    |
| `ARKI_AUTH_E005` | `testingInProduction` | A testing helper ran with `production: true`                                                 | 500                    |
| `ARKI_AUTH_E006` | `mailFailed`          | The mailer failed to send an auth mail                                                       | 500, generic message   |
| `ARKI_AUTH_E007` | `tableMissing`        | `workspaces` without its tables or session columns                                           | boot                   |
| `ARKI_AUTH_E008` | `policyNotDeclared`   | `can` checks a policy the procedure's contract meta does not name                            | 500                    |
| `ARKI_AUTH_E009` | `clientAddressRequired` | Production with no `runtime().clientIp`                                                  | boot                   |
| `ARKI_AUTH_E010` | `socketAddressMissing` | `clientIp: { from: 'socket' }` in production and no socket address on the request       | 500                    |
| `ARKI_AUTH_E011` | `sealKeyInvalid`      | A seal key does not parse: `runtime().sealTokens` at boot, or the key given to `sealToken`/`unsealToken` | boot, or throws at the call |
| `ARKI_AUTH_E401` | `unauthenticated`     | No principal; a cookie and a bearer token together                                           | 401                    |
| `ARKI_AUTH_E403` | `forbidden`           | `role()` or `verified` refused                                                               | 403                    |
| `ARKI_AUTH_E429` | `rateLimited`         | The limiter refused                                                                          | 429 with `Retry-After` |
| `ARKI_AUTH_E503` | `storeUnavailable`    | The limiter store failed                                                                     | 503                    |

Transport guards use canonical failures: `auth.unauthenticated` (401, including expired sessions), `auth.forbidden` (403), `auth.session_not_fresh` (403, `freshSession` on a session older than `sessions.freshFor`; data `{ freshFor }`), `auth.not_found` (404), `auth.rate_limited` (429), and `auth.unavailable` (503). Engine errors above keep their existing codes internally. Declare failures with `.errors(errorMap(...AUTH_FAILURES))` on oRPC contracts or `failures: AUTH_FAILURES` on HTTP routes. HTTP steps and policy handlers return canonical failure values; binding requires every inferred step failure in the route declaration. oRPC bridges preserve canonical code and data; clients use `reviveRpcError(error, AUTH_FAILURES)` or the HTTP client's automatic revival. With `failureHeaders: authFailureHeaders`, auth steps set `WWW-Authenticate: Bearer` on 401 and retain limiter `Retry-After`. Policy handlers use `.bind(contract, authorize(...)(...), { failureHeaders: authFailureHeaders })` from `@arki/auth/http` for the same headers.

`resolvePrincipal`, `requirePrincipal`, `checkPrincipal` and `authorizePolicy` return values or their exact inferred canonical failures. `AUTH_PRINCIPAL_FAILURES` and `AUTH_POLICY_FAILURES` provide narrower declaration sets. Missing and hidden subjects use the same `ResourceMissing` definition, message and data. `isAuthBoundaryFailure(value)` is a type guard for exactly those canonical failures. Use it on the result of a guard so the success type stays narrow instead of widening to `Failure`.

`SignInRefused` is the failure a refused sign-in returns (401, `auth.sign_in_refused`); its data is `{ reason }` and nothing else from the server.

`SIGN_IN_FAILURE_REASONS` lists every `reason`: `credentials`, `unverified`, `rateLimited` and `unknown`.

`SignUpRefused` (400, `auth.sign_up_refused`) and `PasswordResetRefused` (400, `auth.password_reset_refused`) work the same way. `SIGN_UP_FAILURE_REASONS` is `emailTaken`, `notInvited`, `weakPassword`, `rateLimited`, `unknown`. `PASSWORD_RESET_FAILURE_REASONS` is `invalidToken`, `weakPassword`, `rateLimited`, `unknown`.

Ownership assertions require the handler's declared `errors`: `assertFound(row, errors)`, `assertOwnedOrNotFound(row, actorId, errors)`, and `assertOwnedOrForbidden(row, actorId, errors)`. The former label argument was removed. Read assertions require `ResourceMissing`; mutation assertions also require `AccessDenied`. Declare those canonical definitions with `errorMap` before calling the helper.

```ts run
import { AUTH_ERROR_CODES, AuthError, isAuthError } from '@arki/auth';

const refusal = new AuthError(AUTH_ERROR_CODES.forbidden, 'You do not have access to this.');
if (!isAuthError(refusal) || refusal.status !== 403) throw new Error('E403 must answer 403');
```

## Limits

- **Origin and CSRF checks are forced on.** The engine skips its origin check when it thinks it runs under test. This package sets both checks on explicitly, so tests see the same checks as production.
- **A template validator defect throws.** `schema.validator_defect` remains a defect at the auth callback boundary; it is not converted to a delivery refusal.
- **A failed verify mail at sign-up is not E006.** The engine sends that mail in the background and only logs a failure. Asking for the mail again (`/send-verification-email`) and every magic-link request do return E006.
- **A magic link to an unknown email is a sign-up.** The request answers the same for known and unknown emails. With `magicLink: { signUp: false }` the link is refused when it is used, and no user is made.
- **The limiter store.** The rate limiter keeps its counts in your `@arki/kv` store, through the engine's `customStorage` hook, using only `getRateLimiter`. A store error answers 503. But when Redis is not ready at the moment `@arki/kv` creates a limiter, `@arki/kv` hands back an in-memory limiter, and this package cannot see that. Until `@arki/kv` can refuse instead, make sure Redis is up before the first request.
- **The limiter counts per client address**, not per account. Set `runtime().clientIp` to `{ header: '<name>' }`, the one header your proxy writes, or to `{ from: 'socket' }` when no proxy sits in front (the socket address the runtime puts on the request, `request.ip`, from srvx under TanStack Start, Nitro and h3). One or the other, never both. Without `clientIp`, no request header is trusted, `x-forwarded-for` included: the limiter counts on the socket address; without one, on the target account (the signed-in user, else the body `email` on sign-in, the password-reset request and magic-link sign-in only), so one client cannot lock everyone out; anything else shares one key. Production refuses to boot without `clientIp` (`ARKI_AUTH_E009`): every method creates accounts or mails an address the caller picks. With `{ from: 'socket' }`, production refuses a request that carries no socket address (`ARKI_AUTH_E010`); the library cannot see the socket before the first request. Development logs one warning. `signInWithIdToken` takes `clientAddress`, an address the caller trusts; with `{ from: 'socket' }` in production it is required.
- **`rateLimit: false` is refused in production.** `testAuth` uses it by default.
- **`rateLimit: { store: 'memory' }` counts per process.** Each replica has its own budget, so N replicas allow N times the attempts, and a restart resets the counts. Boot logs a warning naming the app. Use it only for a single-instance app with no Redis.
- **Workspaces need two session columns** (`activeOrganizationId`, `activeTeamId`) as well as the workspace tables.
- **`expo` is `false` by default.** Native apps turn it on.
- **Session tokens are stored as they are**, as the engine does. The cookie is signed, and lists never return the token.
- **Not in this version:** email one-time codes, multi-factor, API keys, idle and absolute session timeouts, per-account rate budgets, breached-password checks, and auth mail through the outbox. None of them is exported in any form.

## Observability

Spans (OpenTelemetry API only; nothing is exported until the app configures an SDK). Both runtimes (`@arki/auth/pg` and `@arki/auth/sqlite`) make them:

| Span | When | Attributes |
| --- | --- | --- |
| `auth.handler` | each request to `auth.handler(request)` | `http.response.status_code`; `failure.code` when it throws |
| `auth.principal` | each session read, `auth.principal(headers)` | `failure.code` when it throws |
| `auth.sign_in_with_id_token` | each native sign-in, `auth.signInWithIdToken(input)` | `failure.code` when it throws |
| `auth.observer.<event>` | each call of an app observer: `userCreated`, `signIn`, `signInFailed`, `passwordChanged`, `signOut`, `sessionCreated` | `failure.code` when the observer throws |

The status is error for a 5xx response or a throw. Credentials, cookies, emails, user ids and event payloads are never attributes. A reporter fault cannot change or repeat authentication. Each span is a child of the active span, so under Dot it nests under the unit or usecase that called auth (`src/dot-telemetry.test.ts`). Observer code can start its own spans under the observer's span.

Metrics: none.

Not instrumented: the engine's SQL, the limiter's `@arki/kv` calls and the mail send — the database driver, `@arki/kv` and `@arki/mail` own those boundaries.

## Documentation

- [Reference](./docs/reference.md): the declaration, bindings, principal, policies, native sign-in, events, brands, endpoint contract, moving tables, password hashing, workspaces and testing.
- [Security evidence](./docs/security-evidence.md): each claim and the test that proves it, plus the ASVS 5.0 evidence map.
- [Agent guide](./docs/agent-guide.md): the short version, for agents.
- [Security review](./docs/security-review.md): the engine read line by line, check by check.
- [Migration guide](./docs/migration.md): old names to new, and the steps for each app.
- [Integration tester](./docs/integration-tester.md): `initTester` and `IntegrationTester` on a real Postgres and Redis, role callers, rollback, seeding.

## Support

Report bugs at [github.com/arki-labs/arki/issues](https://github.com/arki-labs/arki/issues). Report a security problem privately to the maintainers, not in a public issue.

Auth event correlation IDs use the `AuthRequestId` domain type exported by `@arki/auth/ids`. Restore inbound IDs with `authRequestIdSchema` from `@arki/auth/zod`. Existing inbound `x-request-id` values keep their bytes. When secure correlation ID generation fails, auth logs the exact canonical failure and omits the correlated `signIn`/`signInFailed` event; the HTTP response or native sign-in result remains unchanged. Other observers still run. Observers are best effort, not a durable audit delivery mechanism.
