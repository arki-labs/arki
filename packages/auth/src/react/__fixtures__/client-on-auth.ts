/**
 * The browser auth client, talking to a `testAuth` engine in the same process: every request goes
 * to `auth.handler` with the app's own `origin`, as a browser on the app's page sends it.
 */
import type { AuthDefinition } from '../../definition.js';
import { createAuthClient } from '../client.js';

export const ORIGIN = 'http://localhost:3000';

export function clientOnAuth<const D extends AuthDefinition>(
  definition: D,
  auth: { readonly handler: (request: Request) => Promise<Response> },
) {
  return createAuthClient(definition, {
    baseURL: ORIGIN,
    fetch: (input, init) => {
      const request = new Request(input, init);
      request.headers.set('origin', ORIGIN);
      return auth.handler(request);
    },
  });
}

/** The reset token in a mailed reset link (`…/reset-password/<token>?callbackURL=…`). */
export const tokenOf = (link: URL): string => {
  const token = link.pathname.split('/').at(-1);
  if (token === undefined || token === '') throw new Error(`No token in ${link.toString()}`);
  return token;
};
