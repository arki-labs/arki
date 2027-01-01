/**
 * The code type of `@arki/native-ui` is the union of its registry values.
 * This package has no test runner, so these are plain compile-time checks: tsc reads this file
 * in `bun run typecheck`, and a broken check fails it.
 */
import type { NativeUiErrorCode } from './index.js';
import { NATIVE_UI_ERROR_CODES, NativeUiError } from './index.js';

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type RegistryValue = (typeof NATIVE_UI_ERROR_CODES)[keyof typeof NATIVE_UI_ERROR_CODES];

// The code type is exactly the union of the registry's literal values, not `string`.
const exact: Equal<NativeUiErrorCode, RegistryValue> = true;
const notString: Equal<NativeUiErrorCode, string> = false;
const literal: Equal<typeof NATIVE_UI_ERROR_CODES.invalidHexColor, 'ARKI_NATIVE_UI_E001'> = true;

// The thrown class carries that code type, and it is a `RangeError`.
const classCode: Equal<NativeUiError['code'], NativeUiErrorCode> = true;
const range: RangeError = new NativeUiError(NATIVE_UI_ERROR_CODES.invalidPercent, 'message', 'remediation');

// The constructor takes only registry codes.
// @ts-expect-error -- not a code of @arki/native-ui
const unknownCode = new NativeUiError('ARKI_NATIVE_UI_E999', 'message', 'remediation');

void [exact, notString, literal, classCode, range, unknownCode];
