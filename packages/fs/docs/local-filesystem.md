# Local filesystem rules: @arki/fs

Local adapter keys are relative slash-separated object keys without empty, `.` or `..` segments, absolute
paths, backslashes or NUL. Reads, writes, metadata, deletion and listing use this policy. Descendant
symlinks are refused; recursive listing does not follow symlinks. Leaf reads/writes use `O_NOFOLLOW`.
The configured base directory is resolved to its canonical location and must remain application-owned.
Portable Node filesystem APIs cannot protect against a hostile process concurrently replacing ancestor
directories; this adapter does not promise that isolation. Do not put its directory under attacker control.
Only actual ENOENT becomes missing (`null`, `false`, or idempotent delete); ENOTDIR and outages remain failures.

`readFirstLine` returns the first line, `undefined` at empty EOF, or a canonical read failure. It closes its
reader/stream on every terminal path and accepts an optional signal. `StorageNotFound` is the missing-file
outcome. `readFile`, `writeToTheFileEnd`, `deleteAsync`, `deleteSync`, `glob`, `globIterate` and `globStream`
(`@arki/fs/local/*`) return the same typed storage failures: a missing path is `StorageNotFound`, a refusal is `StorageRejected`, a write that
may have partly happened is `StorageWriteUncertain`. `globIterate` returns its failure as the generator's
return value and `globStream` as its last chunk; neither throws or errors.

The `initializeStorage` function (the older Flystorage handle, from `@arki/fs/storage`) keeps its upstream contract. The code that calls it owns its throws, cancellation and cleanup. Building the handle runs in an `fs.s3.initialize_storage` span. The handle's own Flystorage calls carry no `@arki/fs` span.
