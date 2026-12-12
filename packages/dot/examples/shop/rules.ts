import { defineFailure } from '@arki/failure';

import type { RequestContext } from './request';

/** The refusal "sign in first", with its HTTP status. */
export const SignInRequired = defineFailure('shop.sign_in_required', { status: 401 });

/** The rule "you must be signed in", as a plain function: it returns a refusal, it does not throw. */
export const signedIn = (request: Pick<RequestContext, 'customer'>) =>
  request.customer === null ? SignInRequired() : { customer: request.customer };
