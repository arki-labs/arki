---
'@arki/embeddings': patch
---

The last plain throw now has a stable code. When the embedder behind `fromArkiEmbedder` (in `./testing`) returns a failure, it throws an `EmbeddingsError` with code `ARKI_EMBEDDINGS_E001` and the failure as `cause`. It is still an `Error`, and the message still holds the failure's message. New exports from `@arki/embeddings`: `EMBEDDINGS_ERROR_CODES`, `EmbeddingsErrorCode` and `EmbeddingsError`. `AGENTS.md` now tags the laws the types hold, and `src/laws.test-d.ts` proves them. `*.test-d.ts` files no longer ship in the npm tarball.

no demo impact: the same call throws under the same condition, still an `Error`; only a code and a cause were added.
