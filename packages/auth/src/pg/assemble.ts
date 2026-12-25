/**
 * The one place the engine's options are built. Plain data in, `BetterAuthOptions` out: the
 * plugin list is a plain array of the engine's own plugin values, with no cast.
 */
import type { BetterAuthOptions, BetterAuthPlugin } from 'better-auth';
import { expo } from '@better-auth/expo';
import { passkey } from '@better-auth/passkey';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { bearer, captcha, magicLink, oAuthProxy, organization } from 'better-auth/plugins';

import type { Dialect } from '@arki/db/dialect';
import type { Failure } from '@arki/failure';

import type { AuthMethod, ResolvedDefinition } from '../definition.js';
import type { AdditionalFields } from './fields.js';
import type { AuthMail, AuthMailKind } from './mail.js';
import type { RateLimitStorage } from './security/kv-storage.js';
import type { AuthDb, AuthEvents, AuthTable, AuthTables, WorkspaceInvitation } from './types.js';
import { authCookiePrefix, PASSWORD_MIN_LENGTH } from '../constants.js';
import { AUTH_ERROR_CODES, AuthError, isAuthError } from '../errors.js';
import { sealToken } from '../seal.js';
import { AUTH_BASE_PATH } from './events.js';
import { LINK_MINUTES } from './mail.js';
import { CLIENT_KEY_KIND_HEADER } from './security/client-key.js';

export type SocialProviders = NonNullable<BetterAuthOptions['socialProviders']>;

export type EngineRuntime = {
  readonly url: string;
  readonly productionUrl: string | undefined;
  readonly secret: string | undefined;
  readonly production: boolean;
  readonly trustedOrigins: readonly string[];
  /** `runtime().passkeyOrigins`, checked at boot: origins a passkey answer may name besides `url`'s. */
  readonly passkeyOrigins: readonly string[];
  /** The one header the engine reads the client address from. Never a caller-set default. */
  readonly clientIpHeader: string;
  /** `sealTokens.publicKey`, checked at boot. Set: provider tokens are sealed before they are stored. */
  readonly sealPublicKey: string | undefined;
  /** `runtime().turnstile`: the Turnstile secret and the engine routes that need a passed check. */
  readonly turnstile: { readonly secretKey: string; readonly paths: readonly string[] } | undefined;
};

export type EngineCallbacks = {
  /** Refuses a user creation by throwing `AuthError`. Absent: no gate (and no engine validation hook). */
  readonly beforeUserCreate:
    ((event: { email: string; method: AuthMethod; request?: Request }) => Promise<void>) | undefined;
  /** `body` is the request body: an id-token sign-in names its provider there, not in the path. */
  readonly userCreated: (user: object, path: string | undefined, body: unknown) => Promise<void>;
  readonly passwordReset: (userId: string) => Promise<void>;
  /** The app's values for a new session's own columns. Absent: no hook. */
  readonly sessionCreating:
    ((session: object, request: Request | undefined) => Promise<Readonly<Record<string, unknown>>>) | undefined;
  readonly sessionCreated: (session: object) => Promise<void>;
  /**
   * Takes a magic link `signInLink` asked for, by the `metadata` it sent. `true` when the link was
   * taken: it is handed back to the caller and never mailed.
   */
  readonly linkMinted: (metadata: unknown, url: string) => boolean;
  /** Tells the invited person (`sendInvitation`). Absent: invitations are made and nobody is told. */
  readonly invitationCreated: ((invitation: WorkspaceInvitation) => Promise<void>) | undefined;
  /** The app's `beforeWorkspaceDelete` and `beforeTeamDelete`. A throw stops the delete. */
  readonly beforeWorkspaceDelete?: AuthEvents<unknown, unknown>['beforeWorkspaceDelete'];
  readonly beforeTeamDelete?: AuthEvents<unknown, unknown>['beforeTeamDelete'];
  /** The app's `beforeInvitationCreate` and `beforeInvitationAccept`. A returned failure refuses. */
  readonly beforeInvitationCreate?: AuthEvents<unknown, unknown>['beforeInvitationCreate'];
  readonly beforeInvitationAccept?: AuthEvents<unknown, unknown>['beforeInvitationAccept'];
  /** The app's observers of member and invitation changes, called after the engine made them. */
  readonly memberAdded?: AuthEvents<unknown, unknown>['memberAdded'];
  readonly memberRoleChanged?: AuthEvents<unknown, unknown>['memberRoleChanged'];
  readonly memberRemoved?: AuthEvents<unknown, unknown>['memberRemoved'];
  readonly invitationSent?: AuthEvents<unknown, unknown>['invitationSent'];
  readonly invitationAccepted?: AuthEvents<unknown, unknown>['invitationAccepted'];
  readonly invitationCancelled?: AuthEvents<unknown, unknown>['invitationCancelled'];
};

export type EngineInput = {
  readonly definition: ResolvedDefinition;
  readonly runtime: EngineRuntime;
  readonly db: AuthDb;
  /** The adapter's dialect, read from `db`. */
  readonly provider: Dialect;
  readonly tables: AuthTables;
  readonly additionalFields: AdditionalFields;
  /** The app's own session columns `sessionCreating` writes; the engine drops fields it does not know. */
  readonly sessionFields: AdditionalFields;
  readonly socialProviders: SocialProviders;
  readonly mail: AuthMail | undefined;
  /** The shared store, `'memory'` for the engine's per-process limiter, or `undefined` for none. */
  readonly rateLimit: RateLimitStorage | 'memory' | undefined;
  readonly callbacks: EngineCallbacks;
  readonly methodOfSource: (source: { method: string; oauth?: { providerId: string } }) => AuthMethod | undefined;
  readonly plugins: readonly BetterAuthPlugin[];
};

/** The engine's model names mapped to the app's tables. */
export function engineSchema(tables: AuthTables): Record<string, AuthTable> {
  const { User, Session, Account, Verification, Passkey, TwoFactor, Organization, Member, Invitation, Team, TeamMember } = tables;
  return {
    user: User,
    session: Session,
    account: Account,
    verification: Verification,
    ...(Passkey && { passkey: Passkey }),
    ...(TwoFactor && { twoFactor: TwoFactor }),
    ...(Organization && { organization: Organization }),
    ...(Member && { member: Member }),
    ...(Invitation && { invitation: Invitation }),
    ...(Team && { team: Team }),
    ...(TeamMember && { teamMember: TeamMember }),
  };
}

const originOf = (url: string): string => new URL(url).origin;

/**
 * An app hook's returned failure, thrown as the engine's error, so the engine stops and the client gets the
 * failure's status, code and message. Nothing returned: carry on.
 */
function refuseOn(refusal: Failure | void): void {
  if (refusal === undefined) return;
  throw new APIError('FORBIDDEN', { code: refusal.code, message: refusal.message }, {}, refusal.status);
}

/** The account columns that hold provider tokens: what `sealTokens` seals. */
const TOKEN_FIELDS = ['accessToken', 'refreshToken', 'idToken'] as const;

/**
 * The token fields of an account write, sealed. Only fields the write sets are returned, so an
 * update that leaves a token alone does not touch it. A token already sealed (the engine writes the
 * stored refresh token back when a refresh returns none) stays as it is.
 */
async function sealedTokens(
  account: Partial<Record<(typeof TOKEN_FIELDS)[number], string | null | undefined>>,
  publicKey: string,
) {
  const data: Partial<Record<(typeof TOKEN_FIELDS)[number], string>> = {};
  for (const field of TOKEN_FIELDS) {
    const token = account[field];
    if (typeof token === 'string') data[field] = await sealToken(token, publicKey);
  }
  return { data };
}

export function engineOptions(input: EngineInput): BetterAuthOptions {
  const { definition, runtime, callbacks } = input;
  const { sealPublicKey } = runtime;
  const { methods, verifyEmail, sessions, workspaces, account } = definition;
  const {
    beforeUserCreate,
    sessionCreating,
    invitationCreated,
    beforeWorkspaceDelete,
    beforeTeamDelete,
    beforeInvitationCreate,
    beforeInvitationAccept,
    memberAdded,
    memberRoleChanged,
    memberRemoved,
    invitationSent,
    invitationAccepted,
    invitationCancelled,
  } = callbacks;
  const password = methods.includes('password');
  const verifiesSignUp = password && verifyEmail !== 'none';

  // E003 is thrown before this runs whenever a method sends mail; this keeps the closures total.
  const sendLink = async (kind: AuthMailKind, to: string, url: string, request: Request | undefined) => {
    if (input.mail === undefined) throw new AuthError(AUTH_ERROR_CODES.mailRequired, 'No mailer is bound.');
    await input.mail.send(kind, to, url, request);
  };

  const plugins: BetterAuthPlugin[] = [
    ...(runtime.productionUrl === undefined || originOf(runtime.productionUrl) === originOf(runtime.url)
      ? []
      : [oAuthProxy({ currentURL: runtime.url, productionURL: runtime.productionUrl })]),
    ...(definition.expo ? [expo()] : []),
    ...(methods.includes('magicLink')
      ? [
          magicLink({
            storeToken: 'hashed',
            expiresIn: LINK_MINUTES.magicLink * 60,
            disableSignUp: !definition.magicLink.signUp,
            sendMagicLink: async ({ email, url, metadata }, ctx) => {
              if (input.callbacks.linkMinted(metadata, url)) return;
              await sendLink('magicLink', email, url, ctx?.request);
            },
          }),
        ]
      : []),
    ...(definition.passkey === undefined
      ? []
      : [
          // The relying party id is the host of `runtime.url`. Only that origin, and the native app
          // origins the runtime names (`android:apk-key-hash:…`), may answer a ceremony.
          passkey({
            rpName: definition.passkey.rpName,
            origin: [originOf(runtime.url), ...runtime.passkeyOrigins],
          }),
        ]),
    ...(workspaces === undefined
      ? []
      : [
          organization({
            // A new workspace starts with no teams: the engine's default team (named after the workspace,
            // with its creator on it) is a team nobody asked for. So it may also go back to none: the
            // engine otherwise refuses to delete a workspace's last team.
            teams: { enabled: workspaces.teams, defaultTeam: { enabled: false }, allowRemovingAllTeams: true },
            // The app erases what it keeps in a workspace or team first; a throw stops the engine's delete.
            organizationHooks: {
              ...(memberAdded !== undefined && {
                afterAddMember: async ({ member, organization }) => {
                  await memberAdded({ organizationId: organization.id, userId: member.userId, role: member.role });
                },
              }),
              ...(memberRoleChanged !== undefined && {
                afterUpdateMemberRole: async ({ member, previousRole, organization }) => {
                  await memberRoleChanged({
                    organizationId: organization.id,
                    userId: member.userId,
                    role: member.role,
                    previousRole,
                  });
                },
              }),
              ...(memberRemoved !== undefined && {
                afterRemoveMember: async ({ member, organization }) => {
                  await memberRemoved({ organizationId: organization.id, userId: member.userId });
                },
              }),
              ...(invitationSent !== undefined && {
                afterCreateInvitation: async ({ invitation, inviter, organization }) => {
                  await invitationSent({
                    organizationId: organization.id,
                    invitationId: invitation.id,
                    inviterId: inviter.id,
                    role: invitation.role,
                  });
                },
              }),
              ...(invitationAccepted !== undefined && {
                afterAcceptInvitation: async ({ invitation, user, organization }) => {
                  await invitationAccepted({
                    organizationId: organization.id,
                    invitationId: invitation.id,
                    userId: user.id,
                    role: invitation.role,
                  });
                },
              }),
              ...(invitationCancelled !== undefined && {
                afterCancelInvitation: async ({ invitation, cancelledBy, organization }) => {
                  await invitationCancelled({
                    organizationId: organization.id,
                    invitationId: invitation.id,
                    cancelledById: cancelledBy.id,
                  });
                },
              }),
              ...(beforeWorkspaceDelete !== undefined && {
                beforeDeleteOrganization: async ({ organization }) => {
                  await beforeWorkspaceDelete({ organizationId: organization.id });
                },
              }),
              ...(beforeTeamDelete !== undefined && {
                beforeDeleteTeam: async ({ team, organization }) => {
                  await beforeTeamDelete({ organizationId: organization.id, teamId: team.id });
                },
              }),
              // The app's own limits on who may be asked in and who may join (paid seats, say).
              ...(beforeInvitationCreate !== undefined && {
                beforeCreateInvitation: async ({ invitation, inviter, organization }) => {
                  refuseOn(
                    await beforeInvitationCreate({
                      organizationId: organization.id,
                      email: invitation.email,
                      inviterId: inviter.id,
                    }),
                  );
                },
              }),
              ...(beforeInvitationAccept !== undefined && {
                beforeAcceptInvitation: async ({ invitation, user, organization }) => {
                  refuseOn(
                    await beforeInvitationAccept({
                      organizationId: organization.id,
                      invitationId: invitation.id,
                      userId: user.id,
                    }),
                  );
                },
              }),
            },
            ...(invitationCreated !== undefined && {
              sendInvitationEmail: (data, request) =>
                invitationCreated({
                  id: data.id,
                  email: data.email,
                  role: data.role,
                  organization: { id: data.organization.id, name: data.organization.name },
                  inviter: { name: data.inviter.user.name, email: data.inviter.user.email },
                  expiresAt: data.invitation.expiresAt,
                  ...(request !== undefined && { request }),
                }),
            }),
          }),
        ]),
    ...(sessions.bearer ? [bearer()] : []),
    // Bots stop at the routes the app names (sign-up, say): the engine's own Turnstile check runs before them.
    ...(runtime.turnstile === undefined
      ? []
      : [
          captcha({
            provider: 'cloudflare-turnstile',
            secretKey: runtime.turnstile.secretKey,
            endpoints: [...runtime.turnstile.paths],
          }),
        ]),
    ...input.plugins,
  ];

  return {
    appName: definition.app.name,
    baseURL: runtime.url,
    basePath: AUTH_BASE_PATH,
    secret: runtime.secret,
    database: drizzleAdapter(input.db, { provider: input.provider, schema: engineSchema(input.tables) }),
    trustedOrigins: [
      originOf(runtime.url),
      ...(runtime.productionUrl === undefined ? [] : [originOf(runtime.productionUrl)]),
      ...runtime.trustedOrigins,
    ],
    socialProviders: input.socialProviders,
    plugins,
    user: {
      additionalFields: input.additionalFields,
      ...(beforeUserCreate !== undefined && {
        async validateUserInfo({ user, source }, ctx) {
          const method = input.methodOfSource(source);
          if (source.action !== 'create-user' || method === undefined || typeof user.email !== 'string') {
            return;
          }
          try {
            await beforeUserCreate({ email: user.email, method, request: ctx.request });
            return;
          } catch (error) {
            if (isAuthError(error)) return { error: error.code, errorDescription: error.message };
            throw error;
          }
        },
      }),
      // The new address gets the verify link (`emailVerification` below); it changes when the link is used.
      changeEmail: { enabled: account.changeEmail },
      // No confirmation mail: a fresh session or the password is the proof.
      deleteUser: { enabled: account.delete },
    },
    account: { accountLinking: { enabled: account.linking } },
    databaseHooks: {
      // Every account write goes through here: a first sign-in, a linked provider, a refresh.
      ...(sealPublicKey !== undefined && {
        account: {
          create: { before: account => sealedTokens(account, sealPublicKey) },
          update: { before: account => sealedTokens(account, sealPublicKey) },
        },
      }),
      user: { create: { after: (user, ctx) => callbacks.userCreated(user, ctx?.path, ctx?.body) } },
      // Every session the engine writes goes through here: every sign-in path and `actingAs`.
      session: {
        create: {
          before: async (session, ctx) => {
            const columns = sessionCreating === undefined ? {} : await sessionCreating(session, ctx?.request);
            // An account key is not where the client is: never record it as the session's address.
            const accountKeyed = ctx?.request?.headers.get(CLIENT_KEY_KIND_HEADER) === 'account';
            return { data: accountKeyed ? { ...columns, ipAddress: null } : columns };
          },
          after: session => callbacks.sessionCreated(session),
        },
      },
    },
    session: {
      additionalFields: input.sessionFields,
      expiresIn: sessions.expiresIn,
      updateAge: sessions.refreshEvery,
      // Unset: the engine's own default, one day.
      ...(sessions.freshFor !== undefined && { freshAge: sessions.freshFor }),
      storeSessionInDatabase: true,
      // Off, so a revoked session fails on the very next request.
      cookieCache: { enabled: false },
    },
    ...(password && {
      emailAndPassword: {
        enabled: true,
        minPasswordLength: PASSWORD_MIN_LENGTH,
        requireEmailVerification: verifyEmail === 'require',
        autoSignIn: verifyEmail !== 'require',
        revokeSessionsOnPasswordReset: true,
        resetPasswordTokenExpiresIn: LINK_MINUTES.resetPassword * 60,
        sendResetPassword: ({ user, url }, request) => sendLink('resetPassword', user.email, url, request),
        onPasswordReset: ({ user }) => callbacks.passwordReset(user.id),
      },
    }),
    // Change email needs the verify link too, even when sign-up sends none.
    ...((verifiesSignUp || account.changeEmail) && {
      emailVerification: {
        sendOnSignUp: verifiesSignUp,
        autoSignInAfterVerification: true,
        expiresIn: LINK_MINUTES.verifyEmail * 60,
        sendVerificationEmail: ({ user, url }, request) => sendLink('verifyEmail', user.email, url, request),
      },
    }),
    hooks: {
      // A password change always ends the other sessions: a stolen session cannot keep the account.
      before: createAuthMiddleware(async ctx => {
        if (ctx.path !== '/change-password') return;
        const body: unknown = ctx.body;
        if (typeof body !== 'object' || body === null) throw new APIError('BAD_REQUEST');
        return { context: { body: { ...body, revokeOtherSessions: true } } };
      }),
    },
    rateLimit:
      input.rateLimit === undefined
        ? { enabled: false }
        : input.rateLimit === 'memory'
          ? { enabled: true, storage: 'memory' }
          : { enabled: true, customStorage: input.rateLimit },
    advanced: {
      cookiePrefix: authCookiePrefix(definition),
      useSecureCookies: runtime.production,
      // Explicit: the engine turns both checks off whenever it thinks it runs under test.
      disableOriginCheck: false,
      disableCSRFCheck: false,
      database: { generateId: false },
      // Always named: the engine's default is the caller-set `x-forwarded-for`.
      ipAddress: { ipAddressHeaders: [runtime.clientIpHeader] },
    },
  };
}
