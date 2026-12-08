/**
 * Cross-package shared auth constants.
 *
 * Importing apps consume these to keep client-side and server-side
 * configurations in lockstep (per D-impl-13 + C2 fix).
 */

export const PASSWORD_MIN_LENGTH = 8;

/** Shortest auth secret accepted in production. Matches Better Auth's own warning threshold. */
export const AUTH_SECRET_MIN_LENGTH = 32;

/**
 * The prefix of every auth cookie of one app: `auth-<app key>`. A client that keeps the cookies itself, such as
 * the Expo client in a phone app (its `cookiePrefix` option, default `better-auth`), passes this so it keeps them.
 */
export function authCookiePrefix(definition: { readonly app: { readonly key: string } }): string {
  return `auth-${definition.app.key}`;
}
