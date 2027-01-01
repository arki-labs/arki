/** Canonical auth refusals shared by transport declarations and callers. */
import { z } from 'zod';

import { defineFailure, UnexpectedDefect } from '@arki/failure';

import type { AnyPrincipal } from './principal.js';
import { AUTH_ERROR_CODES, isAuthError } from './errors.js';

/**
 * No valid session, expired credentials, or conflicting credentials.
 * @fix Sign in and send one credential per request.
 * @verify bun run test -- src/http.test.ts
 */
export const AuthenticationRequired = defineFailure('auth.unauthenticated', {
  status: 401,
  message: 'Sign in to continue.',
});

/**
 * A signed-in caller lacks the required permission or verified email.
 * @fix Verify the email or use an account with the required permission.
 * @verify bun run test -- src/steps.test.ts
 */
export const AccessDenied = defineFailure('auth.forbidden', {
  status: 403,
  message: 'You do not have access to this.',
});

/**
 * The caller is signed in, but the session is older than `sessions.freshFor`. `freshFor` is that
 * window in seconds, so the client can say how long a fresh sign-in lasts.
 * @fix Sign in again (password, magic link or social) on the same device, then retry within `freshFor` seconds.
 * @verify bun run test -- src/pg/flows/fresh-session.test.ts
 */
export const SessionNotFresh = defineFailure('auth.session_not_fresh', {
  status: 403,
  data: z.object({ freshFor: z.number().int().positive() }),
  message: 'Sign in again to continue.',
});

/**
 * Missing and hidden subjects have exactly the same public refusal.
 * @fix Check the resource identifier and account access.
 * @verify bun run test -- src/http-policies.test.ts
 */
export const ResourceMissing = defineFailure('auth.not_found', {
  status: 404,
  message: 'Resource not found.',
});

/**
 * The caller must wait before another authentication attempt.
 * @fix Wait the retryAfter seconds before trying again.
 * @verify bun run test -- src/http.test.ts
 */
export const AuthenticationRateLimited = defineFailure('auth.rate_limited', {
  status: 429,
  data: z.object({ retryAfter: z.number().finite().nonnegative().optional() }),
  message: 'Too many authentication attempts.',
});

/**
 * The authentication store cannot safely serve this request.
 * @fix Restore the authentication store and retry.
 * @verify bun run test -- src/pg/security/rate-limit.test.ts
 */
export const AuthenticationUnavailable = defineFailure('auth.unavailable', {
  status: 503,
  message: 'Authentication is temporarily unavailable.',
});

/** Why a sign-in was refused. The one list behind the `SignInFailure` type and the failure data. */
export const SIGN_IN_FAILURE_REASONS = ['credentials', 'unverified', 'rateLimited', 'unknown'] as const;

/**
 * A sign-in was refused: wrong credentials, an unverified email, or too many attempts. The reason
 * is the only detail; the server's own text never reaches the form.
 * @fix Show the reason to the person signing in: check the credentials, verify the email, or wait.
 * @verify bun run test -- src/react/sign-in-form.test.tsx
 */
export const SignInRefused = /* @__PURE__ */ defineFailure('auth.sign_in_refused', {
  status: 401,
  data: z.object({ reason: z.enum(SIGN_IN_FAILURE_REASONS) }),
  message: 'Sign-in was refused.',
});

/** Why a sign-up was refused. The one list behind the failure data and the form's texts. */
export const SIGN_UP_FAILURE_REASONS = ['emailTaken', 'notInvited', 'weakPassword', 'rateLimited', 'unknown'] as const;

/**
 * A sign-up was refused: the email has an account, the app is invite-only, the password is too
 * short or too long, or too many attempts. The reason is the only detail; the server's own text
 * never reaches the form.
 * @fix Show the reason to the person signing up: sign in instead, ask for an invite, pick another password, or wait.
 * @verify bun run test -- src/react/account-handlers.test.ts
 */
export const SignUpRefused = /* @__PURE__ */ defineFailure('auth.sign_up_refused', {
  status: 400,
  data: z.object({ reason: z.enum(SIGN_UP_FAILURE_REASONS) }),
  message: 'Sign-up was refused.',
});

/** Why a password reset was refused. The one list behind the failure data and the forms' texts. */
export const PASSWORD_RESET_FAILURE_REASONS = ['invalidToken', 'weakPassword', 'rateLimited', 'unknown'] as const;

/**
 * A password reset was refused: the link is wrong, expired or used, the new password is too short
 * or too long, or too many attempts. Asking for a reset for an unknown email is not refused, so the
 * answer never tells whether an account exists.
 * @fix Show the reason: ask for a new link, pick another password, or wait.
 * @verify bun run test -- src/react/account-handlers.test.ts
 */
export const PasswordResetRefused = /* @__PURE__ */ defineFailure('auth.password_reset_refused', {
  status: 400,
  data: z.object({ reason: z.enum(PASSWORD_RESET_FAILURE_REASONS) }),
  message: 'Password reset was refused.',
});

/**
 * The auth engine answered an id-token sign-in in a way the package does not expect: a status that
 * is not a refusal (a crashing app hook, such as `beforeUserCreate`, makes it answer 403), or a
 * success with no usable bearer token. `status` is the engine's HTTP status. A server fault, not
 * the user's: nothing was signed in.
 * @fix Read the engine logs for that status. Check the app hooks (`beforeUserCreate`, `sessionCreating`) do not throw, and that `sessions.bearer` is on.
 * @verify bun run test -- src/pg/id-token.test.ts
 */
export const UnexpectedEngineAnswer = /* @__PURE__ */ defineFailure('auth.unexpected_engine_answer', {
  status: 500,
  data: z.object({ status: z.number().int() }),
  message: 'The sign-in could not be completed.',
});

/** A {@link UnexpectedEngineAnswer} failure value. */
export type UnexpectedEngineAnswer = ReturnType<typeof UnexpectedEngineAnswer>;

/** Definitions for route.failures, errorMap and client revival. */
export const AUTH_FAILURES = [
  AuthenticationRequired,
  AccessDenied,
  ResourceMissing,
  AuthenticationRateLimited,
  AuthenticationUnavailable,
  SessionNotFresh,
  UnexpectedDefect,
] as const;

/** The principal reader only; no second authentication engine. */
export type PrincipalSource<P extends AnyPrincipal> = {
  readonly principal: (headers: Headers) => Promise<P | null>;
};

export type PrincipalChecks = {
  readonly verified?: boolean;
  readonly role?: string;
};

/** Translate the engine's request errors once; causes stay private. */
export async function resolvePrincipal<P extends AnyPrincipal>(auth: PrincipalSource<P>, headers: Headers) {
  try {
    return await auth.principal(headers);
  } catch (error) {
    if (isAuthError(error)) {
      if (error.code === AUTH_ERROR_CODES.unauthenticated) return AuthenticationRequired({ cause: error });
      if (error.code === AUTH_ERROR_CODES.forbidden) return AccessDenied({ cause: error });
      if (error.code === AUTH_ERROR_CODES.rateLimited) {
        return AuthenticationRateLimited(error.retryAfter === undefined ? {} : { retryAfter: error.retryAfter }, {
          cause: error,
        });
      }
      if (error.code === AUTH_ERROR_CODES.storeUnavailable) return AuthenticationUnavailable({ cause: error });
    }
    return UnexpectedDefect({ cause: error });
  }
}

/** Require a principal, preserving its app-declared type. */
export function requirePrincipal<P extends AnyPrincipal>(principal: P | null) {
  return principal === null ? AuthenticationRequired() : principal;
}

/** Check the existing principal without reading credentials or loading data. */
export function checkPrincipal<P extends AnyPrincipal>(principal: P | null, options: PrincipalChecks = {}) {
  if (principal === null) return AuthenticationRequired();
  if (options.verified === true && !principal.user.emailVerified) return AccessDenied();
  if (options.role !== undefined && !principal.roles.includes(options.role)) return AccessDenied();
  return principal;
}

/** Exact canonical predicate; callers keep their success type without widening to Failure. */
export function isAuthBoundaryFailure(value: unknown): value is ReturnType<(typeof AUTH_FAILURES)[number]> {
  return AUTH_FAILURES.some(definition => definition.is(value));
}

/** Required by signed-in principal guards. */
export const AUTH_PRINCIPAL_FAILURES = [AuthenticationRequired, AccessDenied] as const;
/** Required by policy guards; missing and denied visibility use one definition. */
export const AUTH_POLICY_FAILURES = [...AUTH_PRINCIPAL_FAILURES, ResourceMissing] as const;
