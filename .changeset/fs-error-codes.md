---
'@arki/fs': patch
---

A store that answers `CreateMultipartUpload` with no `UploadId` now gives `putStream` an `UnexpectedDefect` whose private cause is a `FileStorageError` with the new code `ARKI_FS_E008`. Before, the cause was a plain `Error`. The result stays `UnexpectedDefect`. `src/laws.test-d.ts` proves the laws the types hold.

no demo impact: only the private cause of an existing failure changed; no public signature changed.
