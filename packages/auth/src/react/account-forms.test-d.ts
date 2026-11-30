import type { FormEvent, Ref } from 'react';
import { describe, expectTypeOf, it } from 'vitest';

import type { PASSWORD_RESET_FAILURE_REASONS, SIGN_UP_FAILURE_REASONS } from '../boundary-failures.js';
import type { PasswordResetHandlers, PasswordResetRefusal, SignUpHandlers, SignUpRefusal } from './account-handlers.js';
import type { ForgotPasswordFormOptions, ForgotPasswordFormState } from './use-forgot-password-form.js';
import type { ResetPasswordFormOptions, ResetPasswordFormState } from './use-reset-password-form.js';
import type { SignUpFormOptions, SignUpFormState } from './use-sign-up-form.js';
import { defineAuth } from '../definition.js';
import { createPasswordResetHandlers, createSignUpHandlers } from './account-handlers.js';
import { createAuthClient } from './client.js';
import { useForgotPasswordForm } from './use-forgot-password-form.js';
import { useResetPasswordForm } from './use-reset-password-form.js';
import { useSignUpForm } from './use-sign-up-form.js';

// A custom skin draws its own markup from these objects, so their shapes are public API: a renamed
// key or a widened type breaks every app skin at once.

describe('handler factories', () => {
  it('take the client `createAuthClient` returns without a cast', () => {
    const authClient = createAuthClient(defineAuth({ app: { name: 'Notes', key: 'notes' }, methods: ['password'] }));
    expectTypeOf(createSignUpHandlers(authClient, { redirectTo: '/' })).toEqualTypeOf<SignUpHandlers>();
    expectTypeOf(
      createPasswordResetHandlers(authClient, { resetTo: '/reset-password' }),
    ).toEqualTypeOf<PasswordResetHandlers>();
  });

  it('return a refusal whose reason is one of the listed reasons', () => {
    expectTypeOf<SignUpRefusal['data']['reason']>().toEqualTypeOf<(typeof SIGN_UP_FAILURE_REASONS)[number]>();
    expectTypeOf<PasswordResetRefusal['data']['reason']>().toEqualTypeOf<
      (typeof PASSWORD_RESET_FAILURE_REASONS)[number]
    >();
    expectTypeOf<SignUpHandlers['onSignUp']>()
      .parameter(0)
      .toEqualTypeOf<{ name: string; email: string; password: string }>();
    expectTypeOf<SignUpHandlers['onSignUp']>().returns.toEqualTypeOf<Promise<void | SignUpRefusal>>();
    expectTypeOf<PasswordResetHandlers['onReset']>().parameters.toEqualTypeOf<[newPassword: string, token: string]>();
  });
});

describe('useSignUpForm', () => {
  it('returns the state a skin renders from', () => {
    expectTypeOf(useSignUpForm).parameter(0).toEqualTypeOf<SignUpFormOptions>();
    expectTypeOf<SignUpFormState>().toEqualTypeOf<ReturnType<typeof useSignUpForm>>();
    expectTypeOf<SignUpFormState['status']>().toEqualTypeOf<'idle' | 'submitting' | 'done'>();
    expectTypeOf<SignUpFormState['error']>().toEqualTypeOf<string | null>();
    expectTypeOf<SignUpFormState['errorField']>().toEqualTypeOf<'name' | 'email' | 'password' | null>();
    expectTypeOf<keyof SignUpFormState['ids']>().toEqualTypeOf<'name' | 'email' | 'password'>();
    expectTypeOf<SignUpFormState['passwordLongEnough']>().toEqualTypeOf<boolean>();
    expectTypeOf<SignUpFormState['minPasswordLength']>().toEqualTypeOf<number>();
    expectTypeOf<SignUpFormState['setName']>().toExtend<(value: string) => void>();
    expectTypeOf<SignUpFormState['localization']['emailTakenError']>().toEqualTypeOf<string>();
    expectTypeOf<SignUpFormState['submit']>().parameter(0).toEqualTypeOf<FormEvent>();
    expectTypeOf<SignUpFormState['doneHeadingRef']>().toExtend<Ref<HTMLHeadingElement>>();
  });
});

describe('useForgotPasswordForm', () => {
  it('returns the state a skin renders from', () => {
    expectTypeOf(useForgotPasswordForm).parameter(0).toEqualTypeOf<ForgotPasswordFormOptions>();
    expectTypeOf<ForgotPasswordFormState>().toEqualTypeOf<ReturnType<typeof useForgotPasswordForm>>();
    expectTypeOf<ForgotPasswordFormState['status']>().toEqualTypeOf<'idle' | 'submitting' | 'sent'>();
    expectTypeOf<ForgotPasswordFormState['error']>().toEqualTypeOf<string | null>();
    expectTypeOf<keyof ForgotPasswordFormState['ids']>().toEqualTypeOf<'email'>();
    expectTypeOf<ForgotPasswordFormState['resendIn']>().toEqualTypeOf<number>();
    expectTypeOf<ForgotPasswordFormState['resent']>().toEqualTypeOf<boolean>();
    expectTypeOf<ForgotPasswordFormState['resend']>().parameters.toEqualTypeOf<[]>();
    expectTypeOf<ForgotPasswordFormState['changeEmail']>().parameters.toEqualTypeOf<[]>();
    expectTypeOf<ForgotPasswordFormState['sentHeadingRef']>().toExtend<Ref<HTMLDivElement>>();
  });
});

describe('useResetPasswordForm', () => {
  it('needs the token from the page URL, which may be missing', () => {
    expectTypeOf(useResetPasswordForm).parameter(0).toEqualTypeOf<ResetPasswordFormOptions>();
    expectTypeOf<ResetPasswordFormOptions['token']>().toEqualTypeOf<string | undefined>();
  });

  it('returns the state a skin renders from', () => {
    expectTypeOf<ResetPasswordFormState>().toEqualTypeOf<ReturnType<typeof useResetPasswordForm>>();
    expectTypeOf<ResetPasswordFormState['status']>().toEqualTypeOf<'idle' | 'submitting' | 'done'>();
    expectTypeOf<ResetPasswordFormState['errorField']>().toEqualTypeOf<'password' | 'confirm' | null>();
    expectTypeOf<keyof ResetPasswordFormState['ids']>().toEqualTypeOf<'password' | 'confirm'>();
    expectTypeOf<ResetPasswordFormState['tokenMissing']>().toEqualTypeOf<boolean>();
    expectTypeOf<ResetPasswordFormState['passwordsMatch']>().toEqualTypeOf<boolean>();
    expectTypeOf<ResetPasswordFormState['passwordLongEnough']>().toEqualTypeOf<boolean>();
    expectTypeOf<ResetPasswordFormState['doneHeadingRef']>().toExtend<Ref<HTMLHeadingElement>>();
  });
});
