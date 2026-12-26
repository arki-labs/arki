/**
 * A second factor on every sign-in method. The engine's `twoFactor` plugin keeps the TOTP secret
 * and backup codes, and swaps a password sign-in's session for a "second factor pending" cookie.
 * It does not challenge the magic link or an OAuth callback, so a user with the factor on could
 * skip it by choosing another method. The gate here closes that gap, and makes turning the factor
 * off need a current code.
 */
import type { BetterAuthPlugin } from 'better-auth';
import { createOTP } from '@better-auth/utils/otp';
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';
import { symmetricDecrypt } from 'better-auth/crypto';
import { twoFactor } from 'better-auth/plugins';

import { z } from '@arki/contracts';
import { invariant, isFailure } from '@arki/failure';
import { parse } from '@arki/schema';

import { log } from '../log.js';

/**
 * The sign-ins that end in a browser redirect with a fresh session: the magic link, a social
 * provider's callback, and a generic OAuth provider's callback. Each is matched by its route pattern.
 */
const REDIRECT_SIGN_IN_PATHS: ReadonlySet<string> = new Set([
  '/magic-link/verify',
  '/callback/:id',
  '/oauth2/callback/:providerId',
]);

/** What the engine's hook middleware hands back at run time: the headers it set (the pending cookie) and the body. */
const challengeResultSchema = z.object({ headers: z.instanceof(Headers) });

const disableBodySchema = z.object({ code: z.string().min(6).max(12) });

export type SecondFactorOptions = {
  /** The name authenticator apps show next to the code, e.g. the app's name. */
  readonly issuer: string;
  /** The page that asks for the code. A redirect sign-in lands here; the pending cookie lives 10 minutes. */
  readonly codePage: string;
  /** Set when users may have no password (magic link or social only), so enabling the factor asks for none. */
  readonly allowPasswordless?: boolean;
};

/**
 * The engine's `twoFactor` plugin plus a gate, for `createAuth`'s `plugins`. Pass a `TwoFactor`
 * table in `tables` and give the user table a `twoFactorEnabled` boolean column.
 *
 * - Password sign-in: the engine's own challenge answers `{ twoFactorRedirect: true }`.
 * - Magic link and OAuth callbacks: when the user has the factor on, the session the sign-in just
 *   made is dropped, the engine's pending-second-factor challenge starts (the same hook it runs
 *   after a password sign-in), and the browser goes to `codePage` instead of the app.
 * - `/two-factor/disable`: the body must carry a current TOTP code of the signed-in user.
 *
 * @example
 * ```typescript
 * export const auth = createAuth(authDefinition, {
 *   db,
 *   tables: { ...authTables, TwoFactor },
 *   plugins: secondFactorPlugins({ issuer: 'Notes', codePage: '/auth/two-factor', allowPasswordless: true }),
 *   runtime,
 * });
 * ```
 */
export function secondFactorPlugins({
  issuer,
  codePage,
  allowPasswordless,
}: SecondFactorOptions): readonly BetterAuthPlugin[] {
  const engineTwoFactor = twoFactor({
    issuer,
    ...(allowPasswordless !== undefined && { allowPasswordless }),
  });

  const gate = {
    id: 'arki-second-factor-gate',
    hooks: {
      before: [
        {
          matcher: context => context.path === '/two-factor/disable',
          handler: createAuthMiddleware(async ctx => {
            const session = await getSessionFromCtx(ctx);
            if (session === null) throw new APIError('UNAUTHORIZED', { message: 'Sign in first.' });
            const body = parse(disableBodySchema, ctx.body);
            if (isFailure(body)) {
              throw new APIError('BAD_REQUEST', {
                message: 'A current authenticator code is required.',
              });
            }
            const row = await ctx.context.adapter.findOne<{ secret: string }>({
              model: 'twoFactor',
              where: [{ field: 'userId', value: session.user.id }],
            });
            const secret =
              row === null
                ? null
                : await symmetricDecrypt({
                    key: ctx.context.secretConfig,
                    data: row.secret,
                  });
            if (secret === null || !(await createOTP(secret).verify(body.code))) {
              log.warn('Refused to turn the second factor off: wrong code.', {
                userId: session.user.id,
              });
              throw new APIError('UNAUTHORIZED', {
                message: 'That code is not right.',
              });
            }
          }),
        },
      ],
      after: [
        {
          matcher: context => REDIRECT_SIGN_IN_PATHS.has(context.path ?? ''),
          handler: createAuthMiddleware(async ctx => {
            const user = ctx.context.newSession?.user;
            if (user === undefined || user.twoFactorEnabled !== true) return;
            const challenge = engineTwoFactor.hooks.after[0];
            invariant(challenge !== undefined, 'The engine twoFactor plugin has no sign-in hook.');
            const started = parse(challengeResultSchema, await challenge.handler(ctx));
            invariant(!isFailure(started), 'The engine twoFactor sign-in hook returned no headers.');
            log.debug('Sign-in needs the second factor.', {
              userId: user.id,
              path: ctx.path,
            });
            // `ctx.redirect` would drop the pending-second-factor cookie the challenge just set.
            const headers = new Headers(started.headers);
            headers.set('location', codePage);
            throw new APIError('FOUND', undefined, headers);
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;

  return [engineTwoFactor, gate];
}
