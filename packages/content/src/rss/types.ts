import { defineFailure } from '@arki/failure';

/** A link attached to a feed or an item (`<link>`, Atom `<link rel>`, RSS `<enclosure>`). */
export type FeedLink = {
  href: string;
  /** Atom `rel`. RSS `<enclosure>` is normalised to `rel: 'enclosure'`. */
  rel?: string;
  type?: string;
  /** Size in bytes, when the source gives one. */
  length?: number;
}

export type FeedPerson = {
  name: string;
  email?: string;
  url?: string;
}

/** An element the core model does not know, such as `itunes:image` or `dc:creator`. */
export type FeedExtension = {
  text: string;
  attributes: Record<string, string>;
  /**
   * Child elements by name, such as the `media:thumbnail` inside a YouTube `media:group`.
   * Absent when the element has no child elements.
   */
  children?: FeedExtensions;
}

/** Extension elements by prefixed name, for example `itunes:duration`. */
export type FeedExtensions = Record<string, FeedExtension[]>;

export type FeedItem = {
  /** RSS `guid` or Atom `id`. */
  id?: string;
  title: string;
  /** The page this item describes (RSS `link`, Atom `link rel="alternate"`). */
  link?: string;
  /** Short text: RSS `description`, Atom `summary`. */
  summary?: string;
  /** Full body: RSS `content:encoded`, Atom `content`. */
  content?: string;
  published?: Date;
  updated?: Date;
  authors: FeedPerson[];
  categories: string[];
  /** Other links, including enclosures. */
  links: FeedLink[];
  extensions: FeedExtensions;
}

export type Feed = {
  /** Which wire format this feed was read from. Writers take the format as an argument. */
  format: 'rss' | 'atom';
  /** Atom `id`. */
  id?: string;
  title: string;
  description?: string;
  /** The site this feed belongs to. */
  link?: string;
  language?: string;
  copyright?: string;
  generator?: string;
  /** Minutes a reader may cache the feed (RSS `ttl`). */
  ttl?: number;
  managingEditor?: string;
  webMaster?: string;
  /** Feed image or logo URL. */
  image?: string;
  updated?: Date;
  authors: FeedPerson[];
  /** Other links, such as `rel="self"` and `rel="next"`. */
  links: FeedLink[];
  extensions: FeedExtensions;
  /** Namespace prefixes to URIs. The writer adds the ones it knows (`atom`, `content`, `dc`, `itunes`). */
  namespaces: Record<string, string>;
  items: FeedItem[];
}

/**
 * The feed text is larger than `maxBytes`.
 * @fix Raise `maxBytes`, or refuse the source.
 * @verify bun run test -- src/rss/parser.test.ts
 */
export const FeedTooLarge = /* @__PURE__ */ defineFailure('content.feed_too_large', {
  status: 413,
  message: 'The feed is larger than the byte limit.',
  remediation: 'Raise maxBytes in parseFeed options, or refuse the source.',
});

/**
 * The text is not well-formed XML, or is neither an RSS nor an Atom document.
 * @fix Fetch the feed again, or refuse the source.
 * @verify bun run test -- src/rss/parser.test.ts
 */
export const FeedMalformed = /* @__PURE__ */ defineFailure('content.feed_malformed', {
  status: 422,
  message: 'The text is not well-formed XML, or is not an RSS or Atom feed.',
  remediation: 'Fetch the feed again, or refuse the source.',
});

/**
 * The feed declares a DOCTYPE or entities, which the parser never expands.
 * @fix Refuse the source; entity declarations are an attack shape, not a feature.
 * @verify bun run test -- src/rss/parser.test.ts
 */
export const FeedUnsupported = /* @__PURE__ */ defineFailure('content.feed_unsupported', {
  status: 422,
  message: 'Feed DOCTYPE and entity declarations are not supported.',
  remediation: 'Refuse the source; entity declarations are not expanded.',
});

/**
 * The feed has more items than `maxItems`.
 * @fix Raise `maxItems`, or read the feed in pages.
 * @verify bun run test -- src/rss/parser.test.ts
 */
export const FeedLimitExceeded = /* @__PURE__ */ defineFailure('content.feed_limit_exceeded', {
  status: 413,
  message: 'The feed has more items than the item limit.',
  remediation: 'Raise maxItems in parseFeed options, or read the feed in pages.',
});

export type ParseFeedOptions = {
  /** Reject input larger than this many bytes of UTF-8. Default 10 MiB. */
  maxBytes?: number;
  /** Reject feeds with more items than this. Default 10000. */
  maxItems?: number;
}
