/**
 * The auth builder behind `createAuth` and `testAuth`.
 */
import { betterAuth } from 'better-auth';
import { APIError } from 'better-auth/api';
import { makeSignature } from 'better-auth/crypto';
import { getTableColumns } from 'drizzle-orm';

import { z } from '@arki/contracts';
import { dialectOf } from '@arki/db/dialect';
import { isFailure } from '@arki/failure';
import { is, recordSchema } from '@arki/schema';

import type { AuthDefinition, AuthMethod, IdTokenMethodsOf, ResolvedDefinition, SocialMethod } from '../definition.js';
import type { AuthErrorCode } from '../errors.js';
import type { AuthCapabilities } from '../react/capabilities.js';
import type { PrincipalVia, SessionIdOf, UserIdOf, UserRow } from '../principal.js';
import type { SocialProviders } from './assemble.js';
import type { AuthEngine } from './engine.js';
import type {
  AuthBindingEvents,
  AuthBindings,
  AuthRuntime,
  AuthSessions,
  AuthTable,
  AuthTables,
  AuthTestingApi,
  IdTokenSession,
  IdTokenSignIn,
  PrincipalFor,
  ProviderCredentialsMap,
  SessionValues,
  SignInFailure,
} from './types.js';
import { UnexpectedEngineAnswer } from '../boundary-failures.js';
import { ID_TOKEN_METHODS, isIdTokenMethod, isSocialMethod, resolveDefinition } from '../definition.js';
import { AUTH_ERROR_CODES, AuthError, isAuthError } from '../errors.js';
import { log } from '../log.js';
import { authCapabilities } from '../react/capabilities.js';
import { isUserId, toPrincipal, toPrincipalSession, toUserRow } from '../principal.js';
import { sealKeyBytes } from '../seal-keys.js';
import { engineOptions } from './assemble.js';
import {
  AUTH_BASE_PATH,
  createEmitter,
  enginePath,
  failureOf,
  idTokenMethodOf,
  methodOfSource,
  observed,
  requestIdOf,
  runObserver,
  signInMethodOf,
} from './events.js';
import { additionalFieldsFromColumns } from './fields.js';
import { authMail, LINK_MINUTES } from './mail.js';
import { assertAuthSecret } from './secret.js';
import {
  CLIENT_KEY_HEADER,
  clientIpSchema,
  socketAddressOf,
  withClientKey,
  withoutCallerClientKey,
  withoutClientKey,
  withoutTrailingSlashes,
} from './security/client-key.js';
import { kvRateLimitStorage } from './security/kv-storage.js';
import { createSessions } from './sessions.js';
import { observeAuth } from './telemetry.js';
import { ENGINE_SESSION_COLUMNS, GOOGLE_ACCESS_TYPES } from './types.js';

/** A working auth. Build it with {@link createAuth}. */
export type Auth<D extends AuthDefinition, T extends AuthTables> = {
  readonly definition: D;
  /**
   * What this server serves, as flags for UI. Unlike `authClient.capabilities`, `social` leaves out
   * the providers the runtime turned off with `providers.<name>: null`. Plain data: send it to the
   * browser (a loader, a server function) so the UI offers only what works here.
   */
  readonly capabilities: AuthCapabilities<D>;
  /** Serves the engine's routes under `/api/auth`. */
  readonly handler: (request: Request) => Promise<Response>;
  /** Who is calling, or `null` for a guest. A cookie and a bearer token together are `ARKI_AUTH_E401`. */
  readonly principal: (headers: Headers) => Promise<PrincipalFor<D, T> | null>;
  readonly sessions: AuthSessions<PrincipalFor<D, T>, SessionIdOf<T>, UserIdOf<T>>;
  /**
   * Whether the definition enables `provider` and the engine can verify its id tokens. Narrows
   * `provider` for `signInWithIdToken`, so app code can branch without naming a disabled method.
   */
  readonly supportsIdToken: (provider: SocialMethod) => provider is IdTokenMethodsOf<D>;
  /**
   * Native sign-in: verifies the provider's id token, signs the user in (creating them on first
   * use) and returns the bearer token with its principal. `null` when the sign-in is refused: a
   * token that fails verification (signature, audience, issuer, age, nonce), no email from the
   * provider, an unverified email, or an existing user while `account.linking` is off. Needs
   * `sessions: { bearer: true }` (`ARKI_AUTH_E001` otherwise). Rate limited like the sign-in routes:
   * `ARKI_AUTH_E429` over the limit, `ARKI_AUTH_E503` when the store fails. Returns the failure
   * `UnexpectedEngineAnswer` (`auth.unexpected_engine_answer`) when the engine answers in a way the
   * package does not expect, such as a crashing `beforeUserCreate` hook.
   */
  readonly signInWithIdToken: (
    input: IdTokenSignIn<D>,
  ) => Promise<IdTokenSession<PrincipalFor<D, T>> | null | UnexpectedEngineAnswer>;
  /**
   * A one-time magic link that signs in as the user with `email`, handed back instead of mailed.
   * For operator tools (impersonation, support), never for the user's own sign-in: whoever opens
   * the link is signed in as that user, so give it only to the approved operator. It lasts as long
   * as a mailed magic link and works once. `null` when no user has that address (none is created).
   * Needs the `magicLink` method (`ARKI_AUTH_E001` otherwise).
   */
  readonly signInLink: (input: SignInLinkInput) => Promise<SignInLink | null>;
  /** The engine itself: for the E2E handler, tests and the escape hatch. Not for app code. */
  readonly engine: AuthEngine;
  /** Test-only helpers. Every call throws `ARKI_AUTH_E005` in production. */
  readonly testing: AuthTestingApi<UserRow<D, T>>;
};

export type SignInLinkInput = {
  readonly email: string;
  /** Where the link lands once signed in: a path on the app, or a trusted origin. Default `/`. */
  readonly callbackURL?: string;
};

export type SignInLink = { readonly url: string; readonly expiresAt: Date };

/** The `metadata` `signInLink` sends with its mint, so the send step knows to hand the link back. */
const mintRequestSchema = z.object({ arkiSignInLink: z.string().min(1) });

const invalid = (message: string): never => {
  throw new AuthError(AUTH_ERROR_CODES.invalidConfig, `[@arki/auth] ${message}`);
};

const googleAccessTypeSchema = z.enum(GOOGLE_ACCESS_TYPES);

/** `runtime().providers.<name>: null`: the provider is declared, but off in this environment. */
const providerOffSchema = z.null();

function isProviderOff(providers: unknown, method: SocialMethod): boolean {
  return is(providers, recordSchema) && is(Reflect.get(providers, method), providerOffSchema);
}

const nonEmptyText = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';

/** Reads one provider's credentials from the runtime values; anything missing is `ARKI_AUTH_E001`. */
function credentialsOf<K extends SocialMethod>(providers: unknown, method: K) {
  const entry: unknown = is(providers, recordSchema) ? Reflect.get(providers, method) : undefined;
  const field = (key: string): unknown => (is(entry, recordSchema) ? Reflect.get(entry, key) : undefined);
  const clientId = field('clientId');
  const clientSecret = field('clientSecret');
  if (!nonEmptyText(clientId) || !nonEmptyText(clientSecret)) {
    return invalid(`\`${method}\` is enabled but \`runtime().providers.${method}\` lacks clientId or clientSecret.`);
  }
  const scope = field('scope');
  const scopes = Array.isArray(scope) ? scope.filter((value): value is string => nonEmptyText(value)) : undefined;
  return { clientId, clientSecret, ...(scopes !== undefined && { scope: scopes }), field };
}

/** The engine's social providers for the enabled methods, from checked runtime values. */
function socialProvidersFor(methods: readonly AuthMethod[], providers: unknown): SocialProviders {
  const result: SocialProviders = {};
  for (const method of methods.filter((method): method is SocialMethod => isSocialMethod(method))) {
    const { field, ...credentials } = credentialsOf(providers, method);
    const optional = (key: keyof ProviderCredentialsMap['apple'] | keyof ProviderCredentialsMap['microsoft']) => {
      const value = field(key);
      return nonEmptyText(value) ? { [key]: value } : {};
    };
    switch (method) {
      case 'google': {
        const accessType = field('accessType');
        if (accessType !== undefined && !is(accessType, googleAccessTypeSchema)) {
          invalid(`\`runtime().providers.google.accessType\` must be one of ${GOOGLE_ACCESS_TYPES.join(', ')}.`);
        }
        result.google = { ...credentials, ...(is(accessType, googleAccessTypeSchema) && { accessType }) };
        break;
      }
      case 'apple': {
        result.apple = { ...credentials, ...optional('appBundleIdentifier') };
        break;
      }
      case 'facebook': {
        result.facebook = credentials;
        break;
      }
      case 'microsoft': {
        result.microsoft = { ...credentials, ...optional('tenantId') };
        break;
      }
      default: {
        result.github = credentials;
      }
    }
  }
  return result;
}

/**
 * An origin a passkey answer may name: a web origin (`https://notes.example`, no path), or a native
 * Android app (`android:apk-key-hash:` and the 43-character base64url SHA-256 of its signing
 * certificate).
 */
const passkeyOriginSchema = z.union([
  z.url({ protocol: /^https?$/ }).refine(url => URL.canParse(url) && new URL(url).origin === url, 'an origin has no path'),
  z.string().regex(/^android:apk-key-hash:[\w-]{43}$/),
]);

function assertPasskeyOrigins(origins: readonly string[], passkey: boolean): void {
  if (origins.length > 0 && !passkey) invalid('`runtime().passkeyOrigins` is set but the `passkey` method is not enabled.');
  const malformed = origins.find((origin): boolean => !is(origin, passkeyOriginSchema));
  if (malformed !== undefined) {
    invalid(
      `\`runtime().passkeyOrigins\` entry "${malformed}" is neither an http(s) origin nor "android:apk-key-hash:<43 base64url characters>".`,
    );
  }
}

function assertUrl(url: string, label: string): void {
  try {
    new URL(url);
  } catch {
    invalid(`${label} "${url}" is not an absolute URL.`);
  }
}

function assertWorkspaceTables(tables: AuthTables, teams: boolean): void {
  const sessionColumns = getTableColumns(tables.Session);
  const missing = [
    ...(Object.hasOwn(sessionColumns, 'activeOrganizationId') ? [] : ['Session.activeOrganizationId']),
    ...(teams && !Object.hasOwn(sessionColumns, 'activeTeamId') ? ['Session.activeTeamId'] : []),
    ...(tables.Organization === undefined ? ['Organization'] : []),
    ...(tables.Member === undefined ? ['Member'] : []),
    ...(tables.Invitation === undefined ? ['Invitation'] : []),
    ...(teams && tables.Team === undefined ? ['Team'] : []),
    ...(teams && tables.TeamMember === undefined ? ['TeamMember'] : []),
  ];
  if (missing.length > 0) {
    throw new AuthError(
      AUTH_ERROR_CODES.tableMissing,
      `[@arki/auth] \`workspaces\` is on but \`tables\` lacks ${missing.join(', ')}. Add \`createWorkspaceTables(...)\`.`,
    );
  }
}

function assertPasskeyTable(tables: AuthTables): void {
  if (tables.Passkey !== undefined) return;
  throw new AuthError(
    AUTH_ERROR_CODES.tableMissing,
    '[@arki/auth] `passkey` is on but `tables` lacks Passkey. Add `createPasskeyTables(...)`.',
  );
}

/**
 * The engine's own id generation is off (`generateId: false`): every id comes from the table's
 * default. A table whose `id` has none would insert a null id at the first sign-up.
 */
function assertIdDefaults(tables: AuthTables, resolved: ResolvedDefinition): void {
  const { workspaces } = resolved;
  const checked: readonly (readonly [string, AuthTable | undefined])[] = [
    ['User', tables.User],
    ['Session', tables.Session],
    ['Account', tables.Account],
    ['Verification', tables.Verification],
    ...(resolved.passkey === undefined ? [] : ([['Passkey', tables.Passkey]] as const)),
    ...(workspaces === undefined
      ? []
      : ([
          ['Organization', tables.Organization],
          ['Member', tables.Member],
          ['Invitation', tables.Invitation],
          ...(workspaces.teams
            ? ([
                ['Team', tables.Team],
                ['TeamMember', tables.TeamMember],
              ] as const)
            : []),
        ] as const)),
  ];
  const missing = checked.flatMap(([name, table]) => {
    if (table === undefined) return [];
    const columns = getTableColumns(table);
    const id = Object.hasOwn(columns, 'id') ? columns['id'] : undefined;
    return id !== undefined && (id.hasDefault || id.defaultFn !== undefined) ? [] : [name];
  });
  if (missing.length > 0) {
    invalid(
      `The \`id\` column of ${missing.join(', ')} has no default, and the engine makes no ids. ` +
        "Use `createAuthTables` (or `createWorkspaceTables`), or an id factory's `primaryColumn()`.",
    );
  }
}

/** A session refused by `sessionCreating`: 403 with the app's error code. */
const sessionRefused = (error: AuthError) => new APIError('FORBIDDEN', { code: error.code, message: error.message });

const bearerTokenOf = (headers: Headers): string | undefined => {
  const value = headers.get('authorization');
  return value !== null && /^bearer\s+\S/i.test(value) ? value.replace(/^bearer\s+/i, '') : undefined;
};

const hasCookie = (headers: Headers, name: string): boolean =>
  (headers.get('cookie') ?? '').split(';').some(part => part.trim().startsWith(`${name}=`));

/** The session cookie the engine set on a response, as a `cookie` header value. */
function sessionCookieOf(response: Response, name: string): string | undefined {
  for (const line of response.headers.getSetCookie()) {
    const [pair = '', ...attributes] = line.split(';');
    const separator = pair.indexOf('=');
    const value = pair.slice(separator + 1);
    const cleared = attributes.some(attribute => /^\s*max-age\s*=\s*0\s*$/i.test(attribute));
    if (pair.slice(0, separator).trim() === name && value !== '' && !cleared) return `${name}=${value}`;
  }
  return undefined;
}

/**
 * A copy of a small response with extra headers (engine responses may have immutable headers).
 * The body is copied as text: a `string` body types the same on every runtime's `lib`.
 */
async function withHeaders(response: Response, extra: Readonly<Record<string, string>>): Promise<Response> {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(extra)) headers.set(key, value);
  return new Response(await response.text(), { status: response.status, statusText: response.statusText, headers });
}

/** The engine routes an `account` switch opens. While the switch is off they answer 404. */
function closedAccountPaths(account: ResolvedDefinition['account']): ReadonlySet<string> {
  return new Set([
    ...(account.changeEmail ? [] : ['/change-email']),
    ...(account.linking ? [] : ['/link-social']),
    ...(account.delete ? [] : ['/delete-user', '/delete-user/callback']),
  ]);
}

/**
 * The engine routes that read stored provider tokens and hand them out (or send them to the
 * provider). With `sealTokens` set they would hand out sealed text, so they answer 404.
 */
const SEALED_TOKEN_PATHS = ['/get-access-token', '/refresh-token', '/account-info'] as const;

/**
 * The engine routes that create, rename and delete a workspace. With `workspaces.lifecycle: 'app'` the app does
 * those itself (its own limits and erase job), so they answer 404 and nobody can go around the app's rules.
 */
const APP_WORKSPACE_PATHS = ['/organization/create', '/organization/update', '/organization/delete'] as const;

const AUTH_ERROR_CODE_NAMES: ReadonlySet<string> = new Set(Object.values(AUTH_ERROR_CODES));
const isAuthErrorCode = (value: unknown): value is AuthErrorCode =>
  typeof value === 'string' && AUTH_ERROR_CODE_NAMES.has(value);

/**
 * The caller's headers for an in-process engine call. Browser-only headers are dropped: they would
 * make the engine treat a server call as a form post and check its origin. A caller's client-key
 * headers are dropped too. The rest, the configured client-IP header and user agent included, pass
 * as they are. A `clientAddress` the caller vouches for goes into the header the engine reads.
 */
function engineHeadersOf(headers: Headers, clientKey: { readonly header: string; readonly address?: string }): Headers {
  const result = withoutClientKey(headers);
  for (const name of headers.keys()) {
    if (/^(?:cookie|origin|referer|authorization|content-length|sec-fetch-.*)$/.test(name)) result.delete(name);
  }
  if (clientKey.address !== undefined) result.set(clientKey.header, clientKey.address);
  result.set('content-type', 'application/json');
  return result;
}

const jsonError = (error: AuthError): Response =>
  Response.json({ code: error.code, message: error.message }, { status: error.status });

/** Runtime values as the builder reads them: `providers` is checked at boot, not trusted. */
export type CheckedRuntime = Omit<AuthRuntime<AuthDefinition>, 'providers'> & { readonly providers?: unknown };

/**
 * The bindings as the builder reads them. `createAuth` narrows `runtime` to the definition and
 * checks `sessionCreating`'s exact return type; the builder only needs its column values.
 */
export type CheckedBindings<D extends AuthDefinition, T extends AuthTables> = Omit<
  AuthBindings<D, T>,
  'runtime' | 'on'
> & {
  readonly runtime: () => CheckedRuntime;
  readonly on?: AuthBindingEvents<D, T, SessionValues<T>>;
};

/**
 * Builds the auth. Every mistake a deployment can make is refused here, at boot: unknown fields
 * and missing provider credentials (`E001`), a weak secret in production (`E002`), mail methods
 * without a mailer (`E003`), missing workspace tables (`E007`), no shared rate-limit store in
 * production (`E001`).
 */
export function buildAuth<D extends AuthDefinition, T extends AuthTables>(
  definition: D,
  bindings: CheckedBindings<D, T>,
): Auth<D, T> {
  type U = UserRow<D, T>;
  type P = PrincipalFor<D, T>;

  const resolved = resolveDefinition(definition);
  const runtime = bindings.runtime();
  assertUrl(runtime.url, '`runtime().url`');
  if (runtime.productionUrl !== undefined) assertUrl(runtime.productionUrl, '`runtime().productionUrl`');
  assertAuthSecret(runtime.secret, runtime.production);

  const tables: AuthTables = bindings.tables;
  if (resolved.workspaces !== undefined) assertWorkspaceTables(tables, resolved.workspaces.teams);
  if (resolved.passkey !== undefined) assertPasskeyTable(tables);
  const passkeyOrigins = runtime.passkeyOrigins ?? [];
  assertPasskeyOrigins(passkeyOrigins, resolved.passkey !== undefined);
  assertIdDefaults(tables, resolved);
  const sendsMail =
    resolved.methods.includes('password') || resolved.methods.includes('magicLink') || resolved.account.changeEmail;
  if (sendsMail && bindings.mail === undefined) {
    throw new AuthError(
      AUTH_ERROR_CODES.mailRequired,
      '[@arki/auth] `password`, `magicLink` and `account.changeEmail` send mail: bind `mail` (the Dot `mail` service).',
    );
  }
  if (runtime.production && bindings.rateLimit === undefined) {
    invalid(
      "Production needs a rate-limit store: `rateLimit: { store: kv }` (shared), or `{ store: 'memory' }` (per process).",
    );
  }
  if (runtime.production && bindings.rateLimit === false) {
    invalid('`rateLimit: false` is for tests and local dev; production needs `rateLimit: { store: kv }`.');
  }
  const rateLimitStore = bindings.rateLimit === false ? undefined : bindings.rateLimit?.store;
  if (runtime.clientIp !== undefined && !is(runtime.clientIp, clientIpSchema)) {
    invalid("`runtime().clientIp` is `{ header: '<name>' }` or `{ from: 'socket' }`, never both.");
  }
  // Checked at boot, so a bad key stops the deploy instead of the first sign-in that stores a token.
  const sealTokens = runtime.sealTokens;
  if (sealTokens !== undefined) {
    sealKeyBytes('public', sealTokens.publicKey);
    if (sealTokens.privateKey !== undefined) sealKeyBytes('private', sealTokens.privateKey);
    log.debug('Auth "{app}" seals provider tokens before it stores them; its token routes are closed.', {
      app: resolved.app.name,
    });
  }
  // Every method creates accounts (password and magic-link sign-up, a first social sign-in) or
  // mails an address the caller picks (password reset, magic link). Without a client address those
  // requests share one key, and one client could use it up for everyone.
  if (runtime.clientIp === undefined && rateLimitStore !== undefined) {
    if (runtime.production) {
      throw new AuthError(
        AUTH_ERROR_CODES.clientAddressRequired,
        "[@arki/auth] No client address: set `runtime().clientIp` to `{ header: '<the header your proxy writes the client address to>' }` (for example `cf-connecting-ip`), or to `{ from: 'socket' }` when no proxy sits in front. Without it, sign-up and mail requests have no address to count on, so every visitor would share one budget.",
      );
    }
    log.warn(
      'Auth "{app}" has no `runtime().clientIp`: rate limits count on the socket address, else on the account, else one shared key. Production refuses this (ARKI_AUTH_E009).',
      { app: resolved.app.name, key: resolved.app.key },
    );
  }
  /** Production with `from: 'socket'`: a request without a socket address is refused, never shared. */
  const socketRequired = runtime.production && runtime.clientIp?.from === 'socket';
  /** The one header the engine reads the client key from. */
  const clientIpHeader = runtime.clientIp?.header ?? CLIENT_KEY_HEADER;
  if (rateLimitStore === 'memory') {
    log.warn(
      'Auth "{app}" counts rate limits in memory, per process: each replica has its own budget. Bind a shared `@arki/kv` store to share one.',
      { app: resolved.app.name, key: resolved.app.key },
    );
  }
  const providers: unknown = runtime.providers;
  const offProviders = resolved.methods.filter(
    (method): method is SocialMethod => isSocialMethod(method) && isProviderOff(providers, method),
  );
  for (const method of offProviders) {
    log.warn('Auth "{app}" boots without {method}: `runtime().providers.{method}` is null, so it is off here.', {
      app: resolved.app.name,
      method,
    });
  }
  const socialProviders = socialProvidersFor(
    resolved.methods.filter(method => !(isSocialMethod(method) && offProviders.includes(method))),
    providers,
  );
  const capabilities = authCapabilities(definition, offProviders);
  const additionalFields = additionalFieldsFromColumns(tables.User, resolved.fields, resolved.signUpFields);

  const emit = createEmitter(bindings.on);
  const onSessionCreating = bindings.on?.sessionCreating;
  const onSessionCreated = bindings.on?.sessionCreated;
  const engineSessionColumns: ReadonlySet<string> = new Set(ENGINE_SESSION_COLUMNS);
  // The organization plugin declares the workspace columns itself.
  const pluginSessionColumns: ReadonlySet<string> = new Set(
    resolved.workspaces === undefined ? [] : ['activeOrganizationId', 'activeTeamId'],
  );
  const appSessionColumns = new Set(
    Object.keys(getTableColumns(tables.Session)).filter(name => !engineSessionColumns.has(name)),
  );
  const sessionFields =
    onSessionCreating === undefined
      ? {}
      : additionalFieldsFromColumns(
          tables.Session,
          [...appSessionColumns].filter(name => !pluginSessionColumns.has(name)),
          [],
          false,
        );
  const roles = bindings.roles ?? (() => []);
  const workspaces = resolved.workspaces !== undefined;
  const closedPaths: ReadonlySet<string> = new Set([
    ...closedAccountPaths(resolved.account),
    ...(sealTokens === undefined ? [] : SEALED_TOKEN_PATHS),
    ...(resolved.workspaces?.lifecycle === 'app' ? APP_WORKSPACE_PATHS : []),
  ]);

  /** Links `signInLink` is waiting for, by its mint id: empty until the engine hands the url over. */
  const mintedLinks = new Map<string, string>();

  const engine = betterAuth(
    engineOptions({
      definition: resolved,
      runtime: {
        url: runtime.url,
        productionUrl: runtime.productionUrl,
        secret: runtime.secret,
        production: runtime.production,
        trustedOrigins: runtime.trustedOrigins ?? [],
        passkeyOrigins,
        clientIpHeader,
        sealPublicKey: sealTokens?.publicKey,
        turnstile: runtime.turnstile,
      },
      db: bindings.db,
      provider: dialectOf(bindings.db) ?? invalid('`db` is neither a Drizzle Postgres nor a Drizzle SQLite database.'),
      tables,
      additionalFields,
      sessionFields,
      socialProviders,
      mail:
        bindings.mail === undefined
          ? undefined
          : authMail({
              mail: bindings.mail,
              templates: bindings.templates,
              appName: resolved.app.name,
              brand: bindings.mailBrand,
            }),
      rateLimit:
        rateLimitStore === undefined || rateLimitStore === 'memory'
          ? rateLimitStore
          : kvRateLimitStorage(rateLimitStore),
      methodOfSource,
      plugins: bindings.plugins ?? [],
      callbacks: {
        beforeUserCreate:
          bindings.on?.beforeUserCreate === undefined
            ? undefined
            : async event => {
                await bindings.on?.beforeUserCreate?.(event);
              },
        userCreated: async (user, path, body) => {
          const method =
            path === undefined
              ? undefined
              : (signInMethodOf(path, resolved.methods) ?? idTokenMethodOf(path, body, resolved.methods));
          if (method === undefined) return;
          await emit.userCreated({ user: toUserRow<U>(user, resolved.fields), method });
        },
        passwordReset: userId => emit.passwordChanged({ userId, reason: 'reset' }),
        sessionCreating:
          onSessionCreating === undefined
            ? undefined
            : async (session, request) => {
                const userId: unknown = Reflect.get(session, 'userId');
                if (!isUserId<UserIdOf<T>>(userId)) {
                  throw new AuthError(
                    AUTH_ERROR_CODES.principalShape,
                    "[@arki/auth] The engine's session lacks its userId.",
                  );
                }
                let values: SessionValues<T> | void;
                try {
                  values = await onSessionCreating({ userId, ...(request !== undefined && { request }) });
                } catch (error) {
                  if (isAuthError(error)) throw sessionRefused(error);
                  throw error;
                }
                const entries = typeof values === 'object' ? Object.entries(values) : [];
                const unknown = entries.map(([name]) => name).filter(name => !appSessionColumns.has(name));
                if (unknown.length > 0) {
                  invalid(
                    `\`sessionCreating\` returned ${unknown.join(', ')}: not one of the app's own Session columns.`,
                  );
                }
                return Object.fromEntries(entries);
              },
        linkMinted: (metadata, url) => {
          if (!is(metadata, mintRequestSchema)) return false;
          const mintId = metadata.arkiSignInLink;
          // An id nobody is waiting for (a caller who made one up) is an ordinary mailed link.
          if (!mintedLinks.has(mintId)) return false;
          mintedLinks.set(mintId, url);
          return true;
        },
        invitationCreated: bindings.sendInvitation,
        beforeWorkspaceDelete: bindings.on?.beforeWorkspaceDelete,
        beforeTeamDelete: bindings.on?.beforeTeamDelete,
        beforeInvitationCreate: bindings.on?.beforeInvitationCreate,
        beforeInvitationAccept: bindings.on?.beforeInvitationAccept,
        memberAdded: observed('memberAdded', bindings.on?.memberAdded),
        memberRoleChanged: observed('memberRoleChanged', bindings.on?.memberRoleChanged),
        memberRemoved: observed('memberRemoved', bindings.on?.memberRemoved),
        invitationSent: observed('invitationSent', bindings.on?.invitationSent),
        invitationAccepted: observed('invitationAccepted', bindings.on?.invitationAccepted),
        invitationCancelled: observed('invitationCancelled', bindings.on?.invitationCancelled),
        sessionCreated: async session => {
          if (onSessionCreated === undefined) return;
          await runObserver('sessionCreated', () => {
            const userId: unknown = Reflect.get(session, 'userId');
            if (!isUserId<UserIdOf<T>>(userId)) {
              throw new AuthError(AUTH_ERROR_CODES.principalShape, "The engine's session lacks its userId.");
            }
            return onSessionCreated({ userId, session: toPrincipalSession<SessionIdOf<T>>(session) });
          });
        },
      },
    }),
  );

  const engineContext = () => engine.$context;
  const sessionCookieName = async () => {
    const context = await engineContext();
    return context.authCookies.sessionToken.name;
  };

  async function principal(headers: Headers): Promise<P | null> {
    const bearerToken = bearerTokenOf(headers);
    const cookieName = await sessionCookieName();
    if (bearerToken !== undefined && hasCookie(headers, cookieName)) {
      throw new AuthError(
        AUTH_ERROR_CODES.unauthenticated,
        'A request carries both a session cookie and a bearer token.',
      );
    }
    const found = await engine.api.getSession({ headers });
    if (found === null) return null;
    const via: PrincipalVia = bearerToken !== undefined && resolved.sessions.bearer ? 'bearer' : 'cookie';
    return toPrincipal<U, SessionIdOf<T>>(
      {
        user: found.user,
        session: found.session,
        fields: resolved.fields,
        via,
        workspaces,
        freshFor: resolved.sessions.freshFor,
      },
      roles,
    );
  }

  /** The principal of a request whose credentials may be wrong; events never fail the request. */
  const principalOrNull = (headers: Headers): Promise<P | null> => principal(headers).catch(() => null);
  const sessions = createSessions<P, SessionIdOf<T>, UserIdOf<T>>(engineContext);
  /**
   * A sign-in by the user already signed in on this request replaces that session, so a re-check
   * (`freshSession`) leaves one session. Another user's sign-in keeps the old session.
   */
  async function replaceSession(previous: P | null, signedIn: P): Promise<void> {
    if (previous === null || previous.user.id !== signedIn.user.id) return;
    if (previous.session.id === signedIn.session.id) return;
    await sessions.revoke(previous, previous.session.id);
    log.debug('A sign-in replaced the session it was made from');
  }
  const noSocketAddress = () => {
    log.error('Auth "{app}" refused a request with no socket address (request.ip): clientIp is set to the socket.', {
      app: resolved.app.name,
    });
    return new AuthError(
      AUTH_ERROR_CODES.socketAddressMissing,
      "[@arki/auth] `clientIp: { from: 'socket' }` needs the socket address (`request.ip`): serve through srvx (TanStack Start, Nitro, h3) or use `{ header }` behind a proxy. An id-token sign-in passes `clientAddress`.",
    );
  };
  const userIdOf = async (headers: Headers): Promise<string | undefined> => {
    const signedIn = await principalOrNull(headers);
    return signedIn?.user.id;
  };

  async function handler(incoming: Request): Promise<Response> {
    if (socketRequired && socketAddressOf(incoming) === undefined) return jsonError(noSocketAddress());
    const request =
      runtime.clientIp?.header === undefined
        ? await withClientKey(incoming, { path: enginePath(incoming), userIdOf })
        : await withoutCallerClientKey(incoming);
    const path = enginePath(request);
    if (closedPaths.has(withoutTrailingSlashes(path))) return new Response(null, { status: 404 });
    const method = signInMethodOf(path, resolved.methods);
    const before = path === '/sign-out' || path === '/change-password' ? await principalOrNull(request.headers) : null;
    const signedInBefore = method === undefined ? null : await principalOrNull(request.headers);

    let response: Response;
    try {
      response = await engine.handler(request);
    } catch (error) {
      if (isAuthError(error) && error.code === AUTH_ERROR_CODES.storeUnavailable) return jsonError(error);
      throw error;
    }

    if (response.status === 429) {
      response = await withHeaders(response, { 'retry-after': response.headers.get('x-retry-after') ?? '60' });
    }

    if (method !== undefined) {
      const requestId = requestIdOf(request.headers);
      const cookie = sessionCookieOf(response, await sessionCookieName());
      const token = response.headers.get('set-auth-token');
      const signedIn =
        cookie === undefined && token === null
          ? null
          : await principalOrNull(
              new Headers(cookie === undefined ? { authorization: `Bearer ${token}` } : { cookie }),
            );
      if (signedIn === null) {
        const reason = await failureOf(response);
        if (reason !== undefined && !isFailure(requestId)) await emit.signInFailed({ method, reason, requestId });
      } else {
        await replaceSession(signedInBefore, signedIn);
        if (!isFailure(requestId)) await emit.signIn({ principal: signedIn, method, requestId });
      }
    }
    if (before !== null && response.ok) {
      if (path === '/sign-out') await emit.signOut({ principal: before });
      else await emit.passwordChanged({ userId: before.user.id, reason: 'change' });
    }
    return response;
  }

  const supportsIdToken = (provider: SocialMethod): provider is IdTokenMethodsOf<D> =>
    isIdTokenMethod(provider) && resolved.methods.includes(provider) && !offProviders.includes(provider);

  async function signInWithIdToken(input: IdTokenSignIn<D>) {
    const { provider, idToken, nonce, headers, clientAddress } = input;
    // Read as a plain string: a caller without the types can pass anything.
    const name: string = provider;
    if (!isSocialMethod(name) || !supportsIdToken(name)) {
      invalid(`"${name}" is not an enabled id-token method (${ID_TOKEN_METHODS.join(', ')}).`);
    }
    if (!resolved.sessions.bearer) {
      invalid('`signInWithIdToken` needs `sessions: { bearer: true }`: the native app keeps a bearer token.');
    }
    if (socketRequired && clientAddress === undefined) throw noSocketAddress();
    const requestId = requestIdOf(headers);
    const signedInBefore = await principalOrNull(headers);
    const refused = async (reason: SignInFailure) => {
      if (!isFailure(requestId)) await emit.signInFailed({ method: provider, reason, requestId });
      return null;
    };

    // Through the engine's own router, so the sign-in rate limit applies exactly as on the HTTP
    // routes: the same store, rule and client-IP header. A failing store throws `E503` from here.
    const response = await engine.handler(
      new Request(new URL(`${AUTH_BASE_PATH}/sign-in/social`, runtime.url), {
        method: 'POST',
        headers: engineHeadersOf(headers, {
          header: clientIpHeader,
          ...(clientAddress !== undefined && { address: clientAddress }),
        }),
        body: JSON.stringify({ provider, idToken: { token: idToken, ...(nonce !== undefined && { nonce }) } }),
      }),
    );
    if (!response.ok) {
      const body: unknown = await response
        .clone()
        .json()
        .catch(() => null);
      const code: unknown = is(body, recordSchema) ? Reflect.get(body, 'code') : undefined;
      const message: unknown = is(body, recordSchema) ? Reflect.get(body, 'message') : undefined;
      // `sessionCreating` refused the session with the app's own code.
      if (isAuthErrorCode(code)) throw new AuthError(code, typeof message === 'string' ? message : code);
      const reason = await failureOf(response);
      if (reason === 'rateLimited') {
        if (!isFailure(requestId)) await emit.signInFailed({ method: provider, reason, requestId });
        const retryAfter = Number(response.headers.get('x-retry-after'));
        throw new AuthError(AUTH_ERROR_CODES.rateLimited, 'Too many sign-in attempts.', {
          ...(Number.isFinite(retryAfter) && retryAfter > 0 && { retryAfter }),
        });
      }
      if (reason === 'credentials' || reason === 'unverified') return refused(reason);
      log.warn('The engine answered an id-token sign-in with {status} {code}', {
        status: response.status,
        code: typeof code === 'string' ? code : 'no code',
      });
      return UnexpectedEngineAnswer({ status: response.status });
    }
    const token = response.headers.get('set-auth-token');
    const signedIn = token === null ? null : await principal(new Headers({ authorization: `Bearer ${token}` }));
    if (token === null || signedIn === null) {
      log.warn('The engine accepted an id token but returned no usable bearer token');
      return UnexpectedEngineAnswer({ status: response.status });
    }
    await replaceSession(signedInBefore, signedIn);
    if (!isFailure(requestId)) await emit.signIn({ principal: signedIn, method: provider, requestId });
    log.debug('Signed in with a {provider} id token', { provider: name });
    return { token, principal: signedIn };
  }

  async function signInLink(input: SignInLinkInput): Promise<SignInLink | null> {
    if (!resolved.methods.includes('magicLink')) invalid('`signInLink` needs the `magicLink` method.');
    const email = input.email.trim().toLowerCase();
    const context = await engineContext();
    if ((await context.internalAdapter.findUserByEmail(email)) === null) {
      log.debug('No sign-in link: no user has that address');
      return null;
    }
    // The engine's own magic-link endpoint mints the token (hashed at rest, single use, expiring),
    // so this link is exactly a mailed one; only its delivery differs.
    const mintId = crypto.randomUUID();
    mintedLinks.set(mintId, '');
    try {
      const response = await engine.handler(
        new Request(new URL('/api/auth/sign-in/magic-link', runtime.url), {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: new URL(runtime.url).origin },
          body: JSON.stringify({ email, callbackURL: input.callbackURL ?? '/', metadata: { arkiSignInLink: mintId } }),
        }),
      );
      const url = mintedLinks.get(mintId);
      if (!response.ok || url === undefined || url === '') {
        throw new AuthError(
          AUTH_ERROR_CODES.invalidConfig,
          `[@arki/auth] The engine minted no sign-in link (HTTP ${response.status}).`,
        );
      }
      log.debug('Minted a sign-in link for an operator');
      return { url, expiresAt: new Date(Date.now() + LINK_MINUTES.magicLink * 60_000) };
    } finally {
      mintedLinks.delete(mintId);
    }
  }

  const testing: AuthTestingApi<U> = {
    async signIn(user, options = {}) {
      if (runtime.production) {
        throw new AuthError(AUTH_ERROR_CODES.testingInProduction, 'auth.testing is not available in production.');
      }
      const via = options.via ?? 'cookie';
      if (via === 'bearer' && !resolved.sessions.bearer) invalid('`via: bearer` needs `sessions: { bearer: true }`.');
      const context = await engineContext();
      const email = user.email.toLowerCase();
      const existing = await context.internalAdapter.findUserByEmail(email);
      // Arranging state, not a sign-up: the row goes in through the engine's adapter, past the
      // sign-up gates (`beforeUserCreate`), as an already-verified user.
      const row: object =
        existing?.user ??
        (await context.adapter.create<Record<string, unknown>, object>({
          model: 'user',
          data: {
            name: email.split('@')[0] ?? email,
            emailVerified: true,
            createdAt: new Date(),
            updatedAt: new Date(),
            ...user,
            email,
          },
        }));
      const found = toUserRow<U>(row, resolved.fields);
      if (options.password !== undefined) {
        if (!resolved.methods.includes('password')) invalid('`password` needs the `password` method.');
        // The user's password becomes this one, so a form-driven test can sign in with it.
        const hash = await context.password.hash(options.password);
        const accounts = await context.internalAdapter.findAccounts(found.id);
        const credential = accounts.find(account => account.providerId === 'credential');
        await (credential === undefined
          ? context.internalAdapter.linkAccount({
              userId: found.id,
              providerId: 'credential',
              accountId: found.id,
              password: hash,
            })
          : context.internalAdapter.updateAccount(credential.id, { password: hash }));
      }
      const session = await context.internalAdapter.createSession(found.id);
      const signed = `${session.token}.${await makeSignature(session.token, context.secret)}`;
      const headers = new Headers(
        via === 'bearer'
          ? { authorization: `Bearer ${signed}` }
          : { cookie: `${context.authCookies.sessionToken.name}=${signed}` },
      );
      log.debug('Signed in a test user by {via}', { via });
      return { headers, user: found };
    },
  };

  log.debug('Auth "{key}" built with {methods}', { key: resolved.app.key, methods: resolved.methods.join(', ') });

  return {
    definition,
    capabilities,
    handler: request => observeAuth('auth.handler', () => handler(request)),
    principal: headers => observeAuth('auth.principal', () => principal(headers)),
    sessions,
    supportsIdToken,
    signInWithIdToken: input => observeAuth('auth.sign_in_with_id_token', () => signInWithIdToken(input)),
    signInLink: input => observeAuth('auth.sign_in_link', () => signInLink(input)),
    engine,
    testing,
  };
}
