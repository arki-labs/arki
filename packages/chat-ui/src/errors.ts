/**
 * Misuse of this package's hooks is thrown as a {@link ChatUiError} with a stable `code`.
 * Match on the code, never on the message. Components themselves never throw: they render what
 * they are given.
 */

/** Stable error codes of `@arki/chat-ui`. */
export const CHAT_UI_ERROR_CODES = {
  /**
   * `useToolRegistry` ran in a component that has no `ToolRegistryProvider` above it.
   *
   * @fix Wrap the tree that renders tool calls in `<ToolRegistryProvider registry={createToolRegistry(...)}>`.
   * @verify bun run test -- src/chat-ui.test.tsx
   */
  missingToolRegistryProvider: 'ARKI_CHAT_UI_E001',
} as const;

/** The code of a {@link ChatUiError}. */
export type ChatUiErrorCode = (typeof CHAT_UI_ERROR_CODES)[keyof typeof CHAT_UI_ERROR_CODES];

/** A coded misuse of `@arki/chat-ui`, such as a hook used outside its provider. */
export class ChatUiError extends Error {
  readonly code: ChatUiErrorCode;
  /** What to do about it, in one sentence. */
  readonly remediation: string;

  constructor(code: ChatUiErrorCode, message: string, remediation: string, options?: ErrorOptions) {
    super(`${code}: ${message}`, options);
    this.name = 'ChatUiError';
    this.code = code;
    this.remediation = remediation;
  }
}
