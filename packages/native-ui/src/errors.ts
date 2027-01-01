/**
 * Mistakes in how this package is used are thrown with a stable `code`.
 * Match on the code, never on the message.
 *
 * These are bugs in the calling code (a color string of your own, a component
 * rendered in the wrong place), so they are thrown, not returned. Check outside
 * text first with `isValidHexColor`, which returns a boolean.
 *
 * Each is a {@link NativeUiError}, which is a `RangeError`, so `instanceof RangeError`
 * checks written before the codes still hold.
 */

/** Stable error codes of `@arki/native-ui`. */
export const NATIVE_UI_ERROR_CODES = {
  /**
   * `hexToRgba`, `lightenColor` or `darkenColor` got text that is not `#rgb`, `#rrggbb` or `#rrggbbaa`.
   *
   * @fix Pass a hex color, or check the text first with `isValidHexColor`.
   * @verify bun run test:runtimes
   */
  invalidHexColor: 'ARKI_NATIVE_UI_E001',
  /**
   * `lightenColor` or `darkenColor` got a percent that is not a finite number (`NaN` or `Infinity`).
   *
   * @fix Pass a finite percent, such as a number from 0 to 100.
   * @verify bun run test:runtimes
   */
  invalidPercent: 'ARKI_NATIVE_UI_E002',
  /**
   * A `ToggleGroupItem` was rendered outside a `ToggleGroup`, so it has no group to read its variant and size from.
   *
   * @fix Render every `ToggleGroupItem` inside a `ToggleGroup`.
   * @verify ARKI_RN_APP=1 bun run test:runtimes
   */
  outsideToggleGroup: 'ARKI_NATIVE_UI_E003',
} as const;

/** The code of a {@link NativeUiError}. */
export type NativeUiErrorCode = (typeof NATIVE_UI_ERROR_CODES)[keyof typeof NATIVE_UI_ERROR_CODES];

/** A coded mistake in how `@arki/native-ui` is used. It is a `RangeError`, with `code` and `remediation`. */
export class NativeUiError extends RangeError {
  readonly code: NativeUiErrorCode;
  /** What to do about it, in one sentence. */
  readonly remediation: string;

  constructor(code: NativeUiErrorCode, message: string, remediation: string, options?: ErrorOptions) {
    super(`${code}: ${message}`, options);
    this.name = 'NativeUiError';
    this.code = code;
    this.remediation = remediation;
  }
}
