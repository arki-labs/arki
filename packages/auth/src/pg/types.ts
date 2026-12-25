/**
 * The server-side contract of `@arki/auth/pg`: what the app binds at boot and what it gets back.
 */
import type { BetterAuthPlugin } from 'better-auth';
import type { AnyRelations, InferInsertModel } from 'drizzle-orm';
import type { AnyPgTable, PgAsyncDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import type { AnySQLiteTable, SQLiteAsyncDatabase } from 'drizzle-orm/sqlite-core';

import type { Failure } from '@arki/failure';
import type { KV } from '@arki/kv';
import type { Mailer, MailTemplate } from '@arki/mail';
import type { AuthLinkData, AuthLinkInput, magicLink } from '@arki/mail/templates/auth';

import type { SIGN_IN_FAILURE_REASONS } from '../boundary-failures.js';
import type {
  AuthDefinition,
  AuthMethod,
  ExposedFields,
  IdTokenMethodsOf,
  SocialMethod,
  SocialMethodsOf,
} from '../definition.js';
import type { AuthRequestId } from '../ids.js';
import type {
  Principal,
  PrincipalSession,
  PrincipalTables,
  PrincipalVia,
  SessionIdOf,
  UserIdOf,
  UserRow,
} from '../principal.js';

/**
 * A Drizzle database: Postgres (node-postgres, PGlite, or any other async Postgres driver) or
 * SQLite (libSQL). Only the engine's adapter touches it, and it only needs the query builder
 * every one of them shares. The adapter's dialect is read from the database itself.
 */
export type AuthDb =
  PgAsyncDatabase<PgQueryResultHKT, AnyRelations> | SQLiteAsyncDatabase<'async', unknown, AnyRelations>;

/** One auth table, built on Postgres or on SQLite (`createAuthTables` from `./pg` or `./sqlite`). */
export type AuthTable = AnyPgTable | AnySQLiteTable;

/**
 * The app's auth tables, usually from `createAuthTables` (and `createWorkspaceTables` when the
 * definition turns `workspaces` on). Row types are read from them: the principal's `user.id` is
 * the table's branded id.
 */
export type AuthTables = PrincipalTables & {
  readonly User: AuthTable;
  readonly Session: AuthTable;
  readonly Account: AuthTable;
  readonly Verification: AuthTable;
  /** From `createPasskeyTables`, when the definition lists `passkey`. */
  readonly Passkey?: AuthTable;
  /** For the engine's `twoFactor` plugin (passed in `plugins`): secret, backup codes and verified flag per user. */
  readonly TwoFactor?: AuthTable;
  readonly Organization?: AuthTable;
  readonly Member?: AuthTable;
  readonly Invitation?: AuthTable;
  readonly Team?: AuthTable;
  readonly TeamMember?: AuthTable;
};

/** A user table whose row has every column the definition exposes. Unknown names do not compile. */
export type TablesExposing<D> = {
  readonly User: { readonly $inferSelect: Readonly<Record<ExposedFields<D>, unknown>> };
};

type ClientCredentials = {
  readonly clientId: string;
  readonly clientSecret: string;
  /** Extra OAuth scopes on top of the provider's defaults. */
  readonly scope?: readonly string[];
};

/** Google's `access_type` values. */
export const GOOGLE_ACCESS_TYPES = ['offline', 'online'] as const;

/** Credentials per social provider. */
export type ProviderCredentialsMap = {
  readonly google: ClientCredentials & {
    /**
     * `'offline'` asks Google for a refresh token, so the app can call Google APIs on the user's
     * behalf after the access token expires (about an hour), such as a nightly mailbox read.
     * Google sends one when the user consents to a scope set. Default: Google's (`'online'`).
     */
    readonly accessType?: (typeof GOOGLE_ACCESS_TYPES)[number];
  };
  readonly apple: ClientCredentials & {
    /**
     * The native app's bundle id. Native Apple id tokens name it as their audience, so
     * `signInWithIdToken` needs it; without it the audience checked is `clientId` (the Services ID
     * of web sign-in).
     */
    readonly appBundleIdentifier?: string;
  };
  readonly facebook: ClientCredentials;
  readonly microsoft: ClientCredentials & { readonly tenantId?: string };
  readonly github: ClientCredentials;
};
export type ProviderCredentials<K extends SocialMethod> = ProviderCredentialsMap[K];

/**
 * Disabled providers are typed `never`, not just left out: a key for one is refused even where
 * TypeScript skips excess-property checks (an object returned from the `runtime` arrow function).
 */
type DisabledProviders<D> = Readonly<Partial<Record<Exclude<SocialMethod, SocialMethodsOf<D>>, never>>>;

/**
 * `providers` holds exactly the enabled social methods; without any, it may be left out. `null`
 * turns an enabled provider off in this environment: boot goes on without it and logs a warning,
 * and `auth.capabilities.social` leaves it out. Credentials that are missing or empty are still
 * `ARKI_AUTH_E001`, so only a deliberate `null` turns a provider off.
 */
type ProvidersFor<D> = [SocialMethodsOf<D>] extends [never]
  ? { readonly providers?: DisabledProviders<D> }
  : {
      readonly providers: { readonly [K in SocialMethodsOf<D>]: ProviderCredentials<K> | null } & DisabledProviders<D>;
    };

/**
 * Where the rate limiter reads the client address: the one header your proxy writes the client
 * address to (`{ header: 'cf-connecting-ip' }`), or the socket the runtime gives
 * (`{ from: 'socket' }`, `request.ip` from srvx under TanStack Start, Nitro and h3). One or the
 * other, never both: boot checks the value against its schema.
 */
export type ClientIpSource =
  { readonly header: string; readonly from?: undefined } | { readonly from: 'socket'; readonly header?: undefined };

/** Values read at boot (from env), never at import. */
export type AuthRuntime<D> = {
  /** The URL this backend answers on. */
  readonly url: string;
  /** The deployed URL, when OAuth callbacks must go through it (`oAuthProxy`). */
  readonly productionUrl?: string;
  /** Signs cookies and tokens. At least 32 characters when `production`. */
  readonly secret: string | undefined;
  readonly production: boolean;
  readonly trustedOrigins?: readonly string[];
  /**
   * More origins a passkey ceremony may come from, besides the origin of `url`. A native Android
   * app signs its answers with `android:apk-key-hash:<hash>`: the base64url SHA-256 of the app's
   * signing certificate, without padding. An iOS app answers with the website's own origin, so it
   * needs nothing here. Each entry is an `http(s)` origin or an `android:apk-key-hash:` origin;
   * boot checks them (`ARKI_AUTH_E001`). The relying party id stays the host of `url`.
   */
  readonly passkeyOrigins?: readonly string[];
  /**
   * Where the client address comes from. Others, like a spoofed `x-forwarded-for`, are ignored.
   * Production needs it (`ARKI_AUTH_E009`).
   */
  readonly clientIp?: ClientIpSource;
  /**
   * Seals the provider tokens (`accessToken`, `refreshToken`, `idToken`) before the engine writes
   * them to the account table, with `sealToken` from `@arki/auth/seal`. Both keys come from one
   * `createSealKeys()` call. Give `privateKey` only to the process that opens tokens (a worker);
   * a process without it still signs people in and seals new tokens. Boot checks both keys
   * (`ARKI_AUTH_E011`). While set, the engine's token routes (`/get-access-token`,
   * `/refresh-token`, `/account-info`) answer 404: they would hand out sealed text.
   */
  readonly sealTokens?: { readonly publicKey: string; readonly privateKey?: string };
  /**
   * A Cloudflare Turnstile check on the engine routes in `paths` (for example `['/sign-up/email']`). The browser
   * sends the widget's token in the `x-captcha-response` header; the engine checks it with Cloudflare before the
   * route runs. A missing token answers 400, a refused one 403. Unset: no check. Cloudflare's test secrets
   * (`1x0000000000000000000000000000000AA` passes, `2x0000000000000000000000000000000AA` fails) work in tests.
   */
  readonly turnstile?: { readonly secretKey: string; readonly paths: readonly string[] };
} & ProvidersFor<D>;

/** The input of an auth link mail: the `@arki/mail/templates/auth` link input, plus the brand's site. */
export type AuthLinkMailInput = AuthLinkInput & { readonly appUrl?: string };
/** What an auth link template renders from. `appUrl` is the picked brand's site, when the picker named one. */
export type AuthLinkMailData = AuthLinkData & { readonly appUrl?: string };

/** A failed validation, in the shape the `@arki/mail` link input reports it. */
type AuthLinkMailIssues = Extract<
  Awaited<ReturnType<(typeof magicLink)['input']['~standard']['validate']>>,
  { readonly issues: unknown }
>;

/**
 * A Standard Schema for {@link AuthLinkMailInput}. `authLinkInput` is the one this package ships:
 * the `@arki/mail` link rules, plus an optional http(s) `appUrl`. The default templates' schema
 * fits this type too; it just drops `appUrl`.
 */
export type AuthLinkInputSchema = {
  readonly '~standard': {
    readonly version: 1;
    readonly vendor: string;
    readonly validate: (
      value: unknown,
    ) =>
      | AuthLinkMailIssues
      | { readonly value: AuthLinkMailData; readonly issues?: undefined }
      | Promise<AuthLinkMailIssues | { readonly value: AuthLinkMailData; readonly issues?: undefined }>;
    readonly types?: { readonly input: AuthLinkMailInput; readonly output: AuthLinkMailData } | undefined;
  };
};

/**
 * The link mails. The `@arki/mail/templates/auth` templates fit as they are. A custom template that
 * also wants the brand's site declares `input: authLinkInput` and reads `data.appUrl`.
 */
export type AuthLinkTemplate = MailTemplate<AuthLinkInputSchema>;
export type AuthTemplates = {
  readonly magicLink: AuthLinkTemplate;
  readonly verifyEmail: AuthLinkTemplate;
  readonly resetPassword: AuthLinkTemplate;
};

/** The rate-limit store: an `@arki/kv` instance, shared by every replica. */
export type RateLimitStore = Pick<KV, 'getRateLimiter'>;

/**
 * Where the rate limiter counts: an `@arki/kv` store shared by every replica, or `'memory'`, the
 * engine's own limiter, which counts per process (each replica has its own budget).
 */
export type RateLimitBinding = { readonly store: RateLimitStore | 'memory' };

/**
 * The brand on one auth mail. A field left out keeps the default: the app's name, the mailer's sender.
 * `appUrl`, the brand's site, reaches only custom `templates` that declare `input: authLinkInput`.
 */
export type AuthMailBrand = {
  readonly appName?: string;
  readonly from?: string;
  readonly appUrl?: string;
  /** The reader's language (`ro`, `pt-BR`), passed to the mailer as the send's `locale`: templates read it as `context.locale`. */
  readonly locale?: string;
};

/**
 * Picks the brand of each auth mail from the request that asked for it, so one backend can send
 * for several brands. `request` is absent when the engine sends without one.
 */
export type AuthMailBrandPicker = (event: { readonly request?: Request }) => AuthMailBrand | Promise<AuthMailBrand>;

/** Session columns the engine writes itself. `sessionCreating` cannot set them. */
export const ENGINE_SESSION_COLUMNS = [
  'id',
  'token',
  'userId',
  'expiresAt',
  'createdAt',
  'updatedAt',
  'ipAddress',
  'userAgent',
] as const;
export type EngineSessionColumn = (typeof ENGINE_SESSION_COLUMNS)[number];

type SessionInsert<T extends AuthTables> = InferInsertModel<T['Session']>;

/** The app's own session columns (from `createAuthTables(..., { columns: { session } })`), as `sessionCreating` returns them. */
export type SessionValues<T extends AuthTables> = {
  readonly [K in keyof SessionInsert<T> as Exclude<K, EngineSessionColumn>]?: SessionInsert<T>[K];
};

/**
 * `S` with every key the session table lacks typed `never`: an unknown column name does not
 * compile. When `S` has no such key it stays as it is, so a return with only unknown keys (where
 * inference falls back to `V`) still meets `V`'s own check.
 */
export type OnlySessionColumns<S, V> = [Exclude<keyof S, keyof V>] extends [never]
  ? S
  : S & Readonly<Record<Exclude<keyof S, keyof V>, never>>;

/**
 * The session hooks. `sessionCreating` runs before every session the engine writes (every sign-in
 * path, `actingAs` included) and returns values for the app's own session columns; it may return
 * nothing. A thrown `AuthError` refuses the session (403 with the error's code). `sessionCreated`
 * observes each new session; a throwing observer is logged and the response stays.
 */
export type SessionEvents<UId extends string, SId extends string, S> = {
  readonly sessionCreating?: (event: {
    readonly userId: UId;
    readonly request?: Request;
  }) => S | void | Promise<S | void>;
  readonly sessionCreated?: (event: {
    readonly userId: UId;
    readonly session: PrincipalSession<SId>;
  }) => void | Promise<void>;
};

/** Why a sign-in failed. Never the email, never the body. */
export type SignInFailure = (typeof SIGN_IN_FAILURE_REASONS)[number];

/**
 * Plain functions called after the fact. They never change the response; a throwing observer is
 * logged. `beforeUserCreate` can refuse by throwing an `AuthError`; `beforeInvitationCreate` and
 * `beforeInvitationAccept` refuse by returning a failure. Events never carry
 * tokens, cookies, headers or bodies.
 */
export type AuthEvents<P, U> = {
  /**
   * Runs before the engine deletes a workspace, once it has checked that the caller may. Erase or move what the
   * app keeps in the workspace here. The engine's own delete runs in several steps outside one transaction, so an
   * app row that still points into the workspace can stop it halfway and leave the workspace with no members.
   * A throw stops the delete before the engine deletes anything. The ids are the engine's, with the prefixes the
   * app's workspace tables give them; parse them with the app's own id schemas.
   */
  readonly beforeWorkspaceDelete?: (event: { readonly organizationId: string }) => void | Promise<void>;
  /** Runs before the engine deletes one team of a workspace, as `beforeWorkspaceDelete` does for a workspace. */
  readonly beforeTeamDelete?: (event: {
    readonly organizationId: string;
    readonly teamId: string;
  }) => void | Promise<void>;
  /**
   * Runs before the engine makes a workspace invitation, once it has checked that the inviter may invite. A re-sent
   * invitation (`resend: true`) does not run it: nothing new is made. Return a failure to refuse: the engine
   * answers with the failure's status, code and message and makes nothing. Use it for a limit the app keeps, such as
   * paid seats. The ids are the engine's, as in `beforeWorkspaceDelete`.
   */
  readonly beforeInvitationCreate?: (event: {
    readonly organizationId: string;
    readonly email: string;
    readonly inviterId: string;
  }) => void | Failure | Promise<void | Failure>;
  /**
   * Runs before an invited person joins a workspace, once the engine has checked that the invitation is theirs and
   * still open. Return a failure to refuse, as `beforeInvitationCreate` does: the invitation stays open.
   */
  readonly beforeInvitationAccept?: (event: {
    readonly organizationId: string;
    readonly invitationId: string;
    readonly userId: string;
  }) => void | Failure | Promise<void | Failure>;
  /**
   * Observers of workspace changes, called after the engine has made them. They never change the response; a
   * throwing observer is logged. The engine does not say who acted on a member, so the member events carry the
   * member only. The ids are the engine's, as in `beforeWorkspaceDelete`.
   */
  readonly memberAdded?: (event: {
    readonly organizationId: string;
    readonly userId: string;
    readonly role: string;
  }) => void | Promise<void>;
  readonly memberRoleChanged?: (event: {
    readonly organizationId: string;
    readonly userId: string;
    readonly role: string;
    readonly previousRole: string;
  }) => void | Promise<void>;
  readonly memberRemoved?: (event: {
    readonly organizationId: string;
    readonly userId: string;
  }) => void | Promise<void>;
  readonly invitationSent?: (event: {
    readonly organizationId: string;
    readonly invitationId: string;
    readonly inviterId: string;
    readonly role: string;
  }) => void | Promise<void>;
  readonly invitationAccepted?: (event: {
    readonly organizationId: string;
    readonly invitationId: string;
    readonly userId: string;
    readonly role: string;
  }) => void | Promise<void>;
  readonly invitationCancelled?: (event: {
    readonly organizationId: string;
    readonly invitationId: string;
    readonly cancelledById: string;
  }) => void | Promise<void>;
  readonly beforeUserCreate?: (event: {
    readonly email: string;
    readonly method: AuthMethod;
    readonly request?: Request;
  }) => void | Promise<void>;
  readonly userCreated?: (event: { readonly user: U; readonly method: AuthMethod }) => void | Promise<void>;
  readonly signIn?: (event: {
    readonly principal: P;
    readonly method: AuthMethod;
    readonly requestId: AuthRequestId;
  }) => void | Promise<void>;
  readonly signInFailed?: (event: {
    readonly method: AuthMethod;
    readonly reason: SignInFailure;
    readonly requestId: AuthRequestId;
  }) => void | Promise<void>;
  readonly passwordChanged?: (event: {
    readonly userId: string;
    readonly reason: 'change' | 'reset';
  }) => void | Promise<void>;
  readonly signOut?: (event: { readonly principal: P }) => void | Promise<void>;
};

/** The principal an auth built from `D` and `T` produces. */
export type PrincipalFor<D, T extends PrincipalTables> = Principal<UserRow<D, T>, SessionIdOf<T>>;

/**
 * Everything `on` takes: the auth events and the session hooks. `S` is what `sessionCreating`
 * returns, inferred, so a column the session table lacks does not compile.
 */
export type AuthBindingEvents<D, T extends AuthTables, S> = AuthEvents<PrincipalFor<D, T>, UserRow<D, T>> &
  SessionEvents<UserIdOf<T>, SessionIdOf<T>, S>;

/** A workspace invitation, as `sendInvitation` gets it: who is asked to join which workspace, by whom. */
export type WorkspaceInvitation = {
  /** The invitation's id. The accept and decline endpoints take it, so the app's link carries it. */
  readonly id: string;
  /** The invited address, lower case. Only a user with this address can accept. */
  readonly email: string;
  /** The role the person gets on accepting (`member`, `admin`, `owner`, or several, comma-separated). */
  readonly role: string;
  readonly organization: { readonly id: string; readonly name: string };
  readonly inviter: { readonly name: string; readonly email: string };
  readonly expiresAt: Date;
  /** The invite request: it can pick the mail's brand. */
  readonly request?: Request;
};

export type AuthBindings<
  D extends AuthDefinition,
  T extends AuthTables,
  S extends SessionValues<T> = SessionValues<T>,
> = {
  readonly db: AuthDb;
  readonly tables: T & TablesExposing<D>;
  /** Read once, at boot. */
  readonly runtime: () => AuthRuntime<D>;
  /** Required when a method sends mail (password, magic link) → `ARKI_AUTH_E003` at boot. */
  readonly mail?: Pick<Mailer, 'send'>;
  /** Replace the default `@arki/mail/templates/auth` mails. */
  readonly templates?: Partial<AuthTemplates>;
  /** The brand (`appName`, `from`, `locale`) of each auth mail, picked per request. Default: the app's name, the mailer's sender, no locale. */
  readonly mailBrand?: AuthMailBrandPicker;
  /**
   * Required in production: `{ store: kv }` (shared by every replica) or `{ store: 'memory' }`
   * (per process, logged as a warning at boot). `false` turns rate limiting off, outside production only.
   */
  readonly rateLimit?: RateLimitBinding | false;
  /** The principal's roles. A throwing resolver fails the request; it never makes a guest. */
  readonly roles?: (user: UserRow<D, T>) => readonly string[] | Promise<readonly string[]>;
  readonly on?: AuthBindingEvents<D, T, OnlySessionColumns<S, SessionValues<T>>>;
  /**
   * Tells the invited person about a workspace invitation (the definition turns `workspaces` on).
   * Runs on every invite and every re-sent invite (`resend: true`), before the engine answers. The
   * app builds the link from `invitation.id` and sends its own mail. The engine logs a throw and
   * still answers 200 with the invitation made, so log your own send failures; a re-send tries
   * again. Without it, invitations are made and nobody is told.
   */
  readonly sendInvitation?: (invitation: WorkspaceInvitation) => Promise<void>;
  /** Escape hatch: `tanstackStart()`, app plugins. */
  readonly plugins?: readonly BetterAuthPlugin[];
};

/** One of the caller's sessions. Never the token. */
export type SessionSummary<SId extends string = string> = {
  readonly id: SId;
  readonly createdAt: Date;
  readonly expiresAt: Date;
  readonly ipAddress: string | null;
  readonly userAgent: string | null;
  /** The session the principal came with. */
  readonly current: boolean;
};

export type AuthSessions<P, SId extends string, UId extends string> = {
  /** The principal's own sessions. */
  list(principal: P): Promise<readonly SessionSummary<SId>[]>;
  /** Revokes one of the principal's own sessions. Someone else's id does nothing. */
  revoke(principal: P, id: SId): Promise<void>;
  /** Revokes every session of the principal but the current one. */
  revokeOthers(principal: P): Promise<void>;
  /** Revokes every session of a user. A trusted server call: no principal is checked. */
  revokeUser(userId: UId): Promise<void>;
};

/** What `auth.signInWithIdToken` takes. */
export type IdTokenSignIn<D> = {
  /** An enabled method whose id tokens the engine verifies. `auth.supportsIdToken` narrows to it. */
  readonly provider: IdTokenMethodsOf<D>;
  /** The id token the platform SDK returned (Apple's `identityToken`). */
  readonly idToken: string;
  /** The raw nonce the app put in the provider request, when it used one. */
  readonly nonce?: string;
  /** The request's headers: the session records its IP address and user agent from them. */
  readonly headers: Headers;
  /**
   * The client's address, when the caller knows it from a source it trusts (the socket, its own
   * proxy). The sign-in rate limit counts on it. Without it and without `runtime().clientIp`, every
   * id-token sign-in shares one budget: headers alone carry no address this package can trust.
   */
  readonly clientAddress?: string;
};

/** A native sign-in: the bearer token the app keeps, and the principal it stands for. */
export type IdTokenSession<P> = { readonly token: string; readonly principal: P };

/** A test user: the email, and any of the row's other columns. */
export type TestUserInput<U> = { readonly email: string; readonly name?: string } & Partial<Omit<U, 'id' | 'email'>>;

export type TestSignInOptions = { readonly via?: PrincipalVia; readonly password?: string };

/** Test-only session minting. Every call throws `ARKI_AUTH_E005` when `production`. */
export type AuthTestingApi<U> = {
  /**
   * Creates (or finds) the user and a real session; returns headers that carry it. With
   * `password` (needs the `password` method) the user's password is set to it, so the same user
   * can also sign in through the form.
   */
  signIn(user: TestUserInput<U>, options?: TestSignInOptions): Promise<{ readonly headers: Headers; readonly user: U }>;
};

export type { PrincipalTables, UserIdOf } from '../principal.js';
