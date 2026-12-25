---
'@arki/fs': minor
---

Storage adapters have a new `getRange(key, { start, end })` that reads bytes `start` to `end` (both included) of a stored file. A big file can now be read, hashed or copied in pieces instead of whole into memory. The local and S3 adapters both support it; a `start` past the end answers an empty buffer.
