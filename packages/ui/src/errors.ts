/** Errors: the stable codes of the mistakes `@arki/ui` throws for, and the `UiError` class. */

/**
 * Stable codes of the {@link UiError}s `@arki/ui` throws. Each one is a bug in how the components are put
 * together, so it is thrown, never returned. Match on the code, never on the message.
 */
export const UI_ERROR_CODES = {
  /**
   * A compound part rendered outside the parent it needs: `useFormField` outside `<Form>` or `<FormField>`,
   * `useSidebar` outside `SidebarProvider`, or a part of `Chart`, `Carousel`, `ControlGroup` or `Timeline` outside
   * its root. The message names the missing parent.
   *
   * @fix Render the part inside the parent the message names. Do not catch the error.
   * @verify cd packages/ui && bun run vitest run src/__tests__/viewport-form.test.tsx src/__tests__/errors.test.tsx
   */
  missingParent: 'ARKI_UI_E001',
} as const;

/** The code of a {@link UiError}: one of the values of {@link UI_ERROR_CODES}. */
export type UiErrorCode = (typeof UI_ERROR_CODES)[keyof typeof UI_ERROR_CODES];

/** What to do about each {@link UiErrorCode}, in one sentence. */
const REMEDIATION: Readonly<Record<UiErrorCode, string>> = {
  ARKI_UI_E001: 'Render the part inside the parent component the message names.',
};

/**
 * A coded mistake in how `@arki/ui` components are put together. `code` is one of {@link UI_ERROR_CODES} and
 * `remediation` says what to do. The message starts with the code and names the missing parent.
 */
export class UiError extends Error {
  /** Stable machine-readable code, one of {@link UI_ERROR_CODES}. */
  readonly code: UiErrorCode;
  /** What to do about it, in one sentence. */
  readonly remediation: string;

  constructor(code: UiErrorCode, message: string) {
    super(`${code}: ${message}`);
    this.name = 'UiError';
    this.code = code;
    this.remediation = REMEDIATION[code];
  }
}
