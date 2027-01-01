import { describe, expectTypeOf, it } from 'vitest';

import type { CHAT_UI_ERROR_CODES, ChatUiError, ChatUiErrorCode } from './tool-registry.js';

describe('chat-ui error codes', () => {
  it('the code type is the union of the registry values', () => {
    expectTypeOf<ChatUiErrorCode>().toEqualTypeOf<'ARKI_CHAT_UI_E001'>();
    expectTypeOf<ChatUiErrorCode>().toEqualTypeOf<(typeof CHAT_UI_ERROR_CODES)[keyof typeof CHAT_UI_ERROR_CODES]>();
    expectTypeOf<ChatUiError['code']>().toEqualTypeOf<ChatUiErrorCode>();
  });
});
