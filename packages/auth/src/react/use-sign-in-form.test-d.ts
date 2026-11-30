import type { FormEvent, Ref } from 'react';
import { describe, expectTypeOf, it } from 'vitest';

import type { SocialMethod } from '../definition.js';
import type { SignInFormOptions, SignInFormState } from './use-sign-in-form.js';
import { useSignInForm } from './use-sign-in-form.js';

// A custom skin draws its own markup from this object, so its shape is public API: a renamed key
// or a widened type breaks every app skin at once.
describe('useSignInForm', () => {
  it('takes the same options as the form, minus the markup props', () => {
    expectTypeOf(useSignInForm).parameter(0).toEqualTypeOf<SignInFormOptions>();
    expectTypeOf<SignInFormState>().toEqualTypeOf<ReturnType<typeof useSignInForm>>();
  });

  it('returns the state a skin renders from', () => {
    expectTypeOf<SignInFormState['mode']>().toEqualTypeOf<'magic-link' | 'password'>();
    expectTypeOf<SignInFormState['status']>().toEqualTypeOf<'idle' | 'submitting' | 'social' | 'sent'>();
    expectTypeOf<SignInFormState['error']>().toEqualTypeOf<string | null>();
    expectTypeOf<SignInFormState['socialPending']>().toEqualTypeOf<SocialMethod | null>();
    expectTypeOf<SignInFormState['resendIn']>().toEqualTypeOf<number>();
    expectTypeOf<SignInFormState['resent']>().toEqualTypeOf<boolean>();
    expectTypeOf<SignInFormState['busy']>().toEqualTypeOf<boolean>();
    expectTypeOf<SignInFormState['email']>().toEqualTypeOf<string>();
    expectTypeOf<SignInFormState['localization']['magicLinkSentTitle']>().toEqualTypeOf<string>();
    expectTypeOf<SignInFormState['methods']['social']>().toEqualTypeOf<readonly SocialMethod[]>();
  });

  it('gives a skin what it needs to stay accessible', () => {
    expectTypeOf<SignInFormState['ids']['email']>().toExtend<string>();
    expectTypeOf<SignInFormState['ids']['password']>().toExtend<string>();
    // Any heading element takes the ref, so a skin can use an h1, an h2 or a div.
    expectTypeOf<SignInFormState['sentHeadingRef']>().toExtend<Ref<HTMLHeadingElement>>();
    expectTypeOf<SignInFormState['sentHeadingRef']>().toExtend<Ref<HTMLDivElement>>();
  });

  it('takes plain values in its actions', () => {
    expectTypeOf<SignInFormState['submit']>().parameter(0).toEqualTypeOf<FormEvent>();
    expectTypeOf<SignInFormState['switchMode']>().parameter(0).toEqualTypeOf<SignInFormState['mode']>();
    expectTypeOf<SignInFormState['signInWithSocial']>().parameter(0).toEqualTypeOf<SocialMethod>();
    expectTypeOf<SignInFormState['resend']>().parameters.toEqualTypeOf<[]>();
    expectTypeOf<SignInFormState['changeEmail']>().parameters.toEqualTypeOf<[]>();
  });
});
