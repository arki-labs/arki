/**
 * Auth UI: the auth client, the sign-in form (with its handler factory), and headless hooks for custom
 * sign-in, sign-up, forgot-password and reset-password forms (with their handler factories).
 * Page templates are in `@arki/auth/react/templates`.
 * Needs `react`, `@arki/ui`, `@arki/icons` and `@tanstack/react-router` (optional peers).
 */
export { SignInForm, createSignInHandlers } from './sign-in-form.js';
export { useSignInForm } from './use-sign-in-form.js';
export type { SignInFormOptions, SignInFormState } from './use-sign-in-form.js';
export type {
  SignInCapableAuthClient,
  SignInFormProps,
  SignInFormSource,
  SignInHandlerOptions,
  SignInHandlers,
  SignInRefusal,
  SignInLocalization,
} from './sign-in-form.js';
export { createPasswordResetHandlers, createSignUpHandlers } from './account-handlers.js';
export type {
  PasswordResetCapableAuthClient,
  PasswordResetHandlerOptions,
  PasswordResetHandlers,
  PasswordResetRefusal,
  SignUpCapableAuthClient,
  SignUpHandlerOptions,
  SignUpHandlers,
  SignUpRefusal,
} from './account-handlers.js';
export { useSignUpForm } from './use-sign-up-form.js';
export type { SignUpFormOptions, SignUpFormState, SignUpLocalization } from './use-sign-up-form.js';
export { useForgotPasswordForm } from './use-forgot-password-form.js';
export type {
  ForgotPasswordFormOptions,
  ForgotPasswordFormState,
  ForgotPasswordLocalization,
} from './use-forgot-password-form.js';
export { useResetPasswordForm } from './use-reset-password-form.js';
export type {
  ResetPasswordFormOptions,
  ResetPasswordFormState,
  ResetPasswordLocalization,
} from './use-reset-password-form.js';
export { createAuthClient } from './client.js';
export type { AuthClient, AuthClientOptions } from './client.js';
export type { AuthCapabilities } from './capabilities.js';
export { resolveAuthClientBaseUrl } from '../client-base-url.js';
