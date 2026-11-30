---
"@arki/auth": patch
---

Add headless sign-up and password-reset forms to `@arki/auth/react`: `useSignUpForm`, `useForgotPasswordForm` and `useResetPasswordForm`, wired by `createSignUpHandlers(authClient, { redirectTo, onSignedUp? })` and `createPasswordResetHandlers(authClient, { resetTo })`. Refusals are returned, not thrown: `SignUpRefused` (`auth.sign_up_refused`, reasons in `SIGN_UP_FAILURE_REASONS`) and `PasswordResetRefused` (`auth.password_reset_refused`, reasons in `PASSWORD_RESET_FAILURE_REASONS`), exported from `@arki/auth`. Each hook checks its fields before calling the server and says which field an error belongs to. The forgot-password form shares the sign-in form's resend cooldown.
