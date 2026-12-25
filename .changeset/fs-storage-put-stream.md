---
'@arki/fs': minor
---

Storage adapters have a new `putStream(key, body, options)` that stores a file from a stream of bytes (a Node `Readable` or any async iterable). A file of many GB no longer has to sit whole in memory to be stored. The local adapter writes beside the target and renames at the end; the S3 adapter uploads parts of 8 MiB (`STREAM_PART_BYTES`) and aborts the multipart upload when the stream fails, so a failed or cancelled stream leaves no object. Any custom `StorageAdapter` must add the method.

no docs impact: the README documents the adapters, not each method (same as `getRange`).
no demo impact: no demo stores files.
