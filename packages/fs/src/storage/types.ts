import type { FailureOf } from '@arki/failure';

import type { STORAGE_READ_FAILURES, STORAGE_WRITE_FAILURES } from './failures.js';

export type StorageReadFailure = FailureOf<(typeof STORAGE_READ_FAILURES)[number]>;
export type StorageWriteFailure = FailureOf<(typeof STORAGE_WRITE_FAILURES)[number]>;
export type StorageCallOptions = { signal?: AbortSignal };

/**
 * Storage - Core Types
 *
 * Defines the interface for storage adapters and common types
 */

/**
 * Configuration for storage providers
 */
export type StorageConfig = LocalStorageConfig | S3StorageConfig;

export type LocalStorageConfig = {
  provider: 'local';
  basePath: string;
  baseUrl: string;
};

export type S3StorageConfig = {
  provider: 's3';
  bucket: string;
  prefix?: string;
  region?: string;
  baseUrl: string;
  /**
   * Explicit endpoint for S3-compatible services (e.g. Cloudflare R2, MinIO).
   * Overrides the `AWS_ENDPOINT_URL` env var when provided.
   */
  endpoint?: string;
  /**
   * Explicit credentials. When omitted, the adapter falls back to the
   * `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` env vars. Presets such as
   * `createR2Storage` inject these so app code never touches the AWS env.
   */
  accessKeyId?: string;
  secretAccessKey?: string;
};

/**
 * Metadata about a stored file
 */
export type StoredFile = {
  key: string;
  size: number;
  url: string;
  contentType?: string;
  etag?: string;
};

/**
 * Options for storing a file
 */
export type StoreOptions = {
  signal?: AbortSignal;
  contentType?: string;
  metadata?: Record<string, string>;
  cacheControl?: string;
  /**
   * Object visibility. `public` maps to a public-read ACL on S3-compatible
   * providers; ignored by the local adapter. Defaults to the provider/bucket
   * default when omitted.
   */
  visibility?: 'public' | 'private';
};

/**
 * Full metadata about a stored object, as returned by {@link StorageAdapter.getMetadata}.
 */
export type StoredFileMetadata = {
  key: string;
  size: number;
  contentType: string;
  lastModified: Date;
  etag: string;
};

/**
 * Options for generating a presigned URL via {@link StorageAdapter.getSignedUrl}.
 */
export type SignedUrlOptions = {
  signal?: AbortSignal;
  /** Expiry in seconds. Defaults to 3600 (1 hour). */
  expiresIn?: number;
  /** Whether the URL is for downloading (`get`, default) or uploading (`put`). */
  operation?: 'get' | 'put';
  /** `Content-Disposition` hint for downloads. */
  disposition?: 'inline' | 'attachment';
  /** Filename to suggest in the `Content-Disposition` header. */
  filename?: string;
  /** `put` only. Signed, so the store rejects an upload with another `Content-Type`. */
  contentType?: string;
  /** `put` only. Signed, so the store rejects a body of another length. */
  contentLength?: number;
  /** `put` only. Signed `If-None-Match: *`: the URL can create the object but never replace it. */
  ifNoneMatch?: '*';
};

/**
 * Storage adapter interface
 *
 * All storage providers must implement this interface
 */
export type StorageAdapter = {
  /**
   * Store a file
   */
  put(key: string, data: Buffer, options?: StoreOptions): Promise<StoredFile | StorageWriteFailure>;

  /**
   * Store a file from a stream of bytes (a Node `Readable` or any async iterable), so a file of many GB never sits
   * whole in memory. `StoredFile.size` is the number of bytes written. A body that throws, or a cancelled call,
   * leaves no object behind: the local adapter writes beside the target and renames at the end, the S3 adapter
   * uploads in parts and aborts the upload on failure.
   */
  putStream(key: string, body: AsyncIterable<Uint8Array>, options?: StoreOptions): Promise<StoredFile | StorageWriteFailure>;

  /**
   * Retrieve a file
   */
  get(key: string, options?: StorageCallOptions): Promise<Buffer | null | StorageReadFailure>;

  /**
   * Retrieve bytes `start` to `end` (both inclusive, from 0) of a file, so a big file can be read in pieces.
   * An `end` past the last byte is cut to the last byte; a `start` past it answers an empty buffer.
   */
  getRange(key: string, range: { start: number; end: number }, options?: StorageCallOptions): Promise<Buffer | null | StorageReadFailure>;

  /**
   * Delete a file
   */
  delete(key: string, options?: StorageCallOptions): Promise<void | StorageWriteFailure>;

  /**
   * Delete multiple files
   */
  deleteMany(keys: string[], options?: StorageCallOptions): Promise<void | StorageWriteFailure>;

  /**
   * Check if a file exists
   */
  exists(key: string, options?: StorageCallOptions): Promise<boolean | StorageReadFailure>;

  /**
   * Get public URL for a file
   */
  getUrl(key: string): string;

  /**
   * Generate a time-limited presigned URL for private access.
   *
   * For providers without signing support (e.g. local), this returns the
   * public {@link getUrl} value.
   */
  getSignedUrl(key: string, options?: SignedUrlOptions): Promise<string | StorageReadFailure>;

  /**
   * Get full metadata for a stored object, or `null` if it does not exist.
   */
  getMetadata(key: string, options?: StorageCallOptions): Promise<StoredFileMetadata | null | StorageReadFailure>;

  /**
   * List files with a prefix
   */
  list(prefix: string, options?: StorageCallOptions): Promise<string[] | StorageReadFailure>;
};

/**
 * A {@link StorageAdapter} whose `put` URLs are signed and enforce the `put`
 * fields of {@link SignedUrlOptions}. The S3 and R2 adapters return this; the
 * local adapter does not, so passing it where uploads are signed is a compile error.
 */
export type SignedUploadAdapter = StorageAdapter & { readonly capabilities: { readonly signedPut: true } };
