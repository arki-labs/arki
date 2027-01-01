/**
 * `@arki/content-build` is build tooling: it throws, and `vite build` and `arki-content` turn a throw into a failed
 * build or exit code 1. Every error it throws is a {@link ContentBuildError} with a stable `code` from
 * {@link CONTENT_BUILD_ERROR_CODES} and a one-sentence `remediation`. Match on the code, never on the message.
 */

/** Stable codes of the errors `@arki/content-build` throws. */
export const CONTENT_BUILD_ERROR_CODES = {
  /**
   * The content build or `arki-content snapshot` ran from a folder that does not hold `content.config.ts`. Collection
   * folders, copied images and git dates resolve against the current folder, so a build from elsewhere would be empty.
   *
   * @fix Run the build from the app folder, the one that holds `content.config.ts` (`cd <app> && arki-content generate`).
   * @verify cd packages/content-build && bun run vitest run src/lib/content-builder.test.ts
   */
  wrongFolder: 'ARKI_CONTENT_BUILD_E001',
  /**
   * One or more content files failed to read, parse, validate or transform. `problems` lists one line per file.
   *
   * @fix Fix each file named in `problems`, then build again.
   * @verify cd packages/content-build && bun run vitest run src/lib/content-builder.test.ts
   */
  contentInvalid: 'ARKI_CONTENT_BUILD_E002',
  /**
   * A remote cover image did not answer with a success status, so no placeholder could be made for it.
   *
   * @fix Check the image URL in the front matter and that the server is up, or use a local image next to the document.
   * @verify cd packages/content-build && bun run vitest run src/lib/imageBlurDataURL.test.ts
   */
  imageFetch: 'ARKI_CONTENT_BUILD_E003',
  /**
   * A remote cover image is larger than `maxBytes` (default 20 MiB). A placeholder never needs that much.
   *
   * @fix Point the front matter at a smaller image, or pass a larger `maxBytes` to `resolveImageBlurDataURL` on purpose.
   * @verify cd packages/content-build && bun run vitest run src/lib/imageBlurDataURL.test.ts
   */
  imageTooLarge: 'ARKI_CONTENT_BUILD_E004',
  /**
   * A document embeds a GitHub issue, pull request or tweet that has no snapshot under `src/content/.embeds/`. The
   * build never fetches embeds.
   *
   * @fix Run `arki-content snapshot` from the app folder and commit `src/content/.embeds/`.
   * @verify cd packages/content-build && bun run vitest run src/lib/plugin-errors.test.ts
   */
  missingSnapshot: 'ARKI_CONTENT_BUILD_E005',
  /**
   * `arki-content snapshot` could not parse a document as MDX while it looked for embeds.
   *
   * @fix Fix the MDX syntax of the document named in the message, then run `arki-content snapshot` again.
   * @verify cd packages/content-build && bun run vitest run src/lib/mdxEmbedder/embeds.test.ts
   */
  invalidMdx: 'ARKI_CONTENT_BUILD_E006',
  /**
   * An embed snapshot, or GitHub's or Twitter's answer for one, does not match the expected shape. The message lists
   * every mismatch.
   *
   * @fix Run `arki-content snapshot` again to rewrite the snapshot; if the answer itself is wrong, the embed may be deleted or private.
   * @verify cd packages/content-build && bun run vitest run src/lib/mdxEmbedder/embeds.test.ts
   */
  invalidSnapshot: 'ARKI_CONTENT_BUILD_E007',
  /**
   * `arki-content snapshot` found a GitHub embed, but `GITHUB_TOKEN` is not set. The GitHub GraphQL API needs a token.
   *
   * @fix Set `GITHUB_TOKEN` to a GitHub token that can read the repository, then run `arki-content snapshot` again.
   * @verify cd packages/content-build && bun run vitest run src/lib/mdxEmbedder/embeds.test.ts
   */
  missingToken: 'ARKI_CONTENT_BUILD_E008',
  /**
   * GitHub or Twitter answered an embed fetch with an error status.
   *
   * @fix Check the embed URL, the token's access and the network, then run `arki-content snapshot` again.
   * @verify cd packages/content-build && bun run vitest run src/lib/mdxEmbedder/embeds.test.ts
   */
  embedFetch: 'ARKI_CONTENT_BUILD_E009',
} as const;

/** The code of a {@link ContentBuildError}. */
export type ContentBuildErrorCode = (typeof CONTENT_BUILD_ERROR_CODES)[keyof typeof CONTENT_BUILD_ERROR_CODES];

/** What to do about each {@link ContentBuildErrorCode}, in one sentence. */
const REMEDIATION: Readonly<Record<ContentBuildErrorCode, string>> = {
  ARKI_CONTENT_BUILD_E001: 'Run from the app folder, the one that holds content.config.ts.',
  ARKI_CONTENT_BUILD_E002: 'Fix each file named in problems, then build again.',
  ARKI_CONTENT_BUILD_E003: 'Check the image URL and the server, or use a local image.',
  ARKI_CONTENT_BUILD_E004: 'Use a smaller image, or raise maxBytes on purpose.',
  ARKI_CONTENT_BUILD_E005: 'Run arki-content snapshot from the app folder and commit src/content/.embeds/.',
  ARKI_CONTENT_BUILD_E006: 'Fix the MDX syntax of the named document, then run arki-content snapshot again.',
  ARKI_CONTENT_BUILD_E007: 'Run arki-content snapshot again to rewrite the snapshot.',
  ARKI_CONTENT_BUILD_E008: 'Set GITHUB_TOKEN, then run arki-content snapshot again.',
  ARKI_CONTENT_BUILD_E009: 'Check the embed URL, the token and the network, then run arki-content snapshot again.',
};

/** An error `@arki/content-build` throws, with a stable `code` and a one-sentence `remediation`. */
export class ContentBuildError extends Error {
  /** Stable machine-readable code, one of {@link CONTENT_BUILD_ERROR_CODES}. */
  readonly code: ContentBuildErrorCode;
  /** What to do about it, in one sentence. */
  readonly remediation: string;

  constructor(code: ContentBuildErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'ContentBuildError';
    this.code = code;
    this.remediation = REMEDIATION[code];
  }
}
