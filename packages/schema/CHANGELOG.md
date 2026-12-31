# @arki/schema

## Unreleased

`parse` and `parseAsync` return canonical typed failures through the shared failure executor. `SchemaError` and validation-related `SchemaRunError` codes are removed; `ARKI_SCHEMA_E003` remains for unsupported JSON Schema targets.

## 0.3.5

### Patch Changes

- a0b9d00: Docs: the opening sentence says what the package does, the quick start is a complete file with a printed result, and the failure section is one table with every code.

  no demo impact: docs only.

- Updated dependencies [a0b9d00]
  - @arki/failure@0.4.4

## 0.3.4

### Patch Changes

- Updated dependencies [4864038]
  - @arki/failure@0.4.3

## 0.3.3

### Patch Changes

- bf66a68: No code change. The changesets behind the previous patch gave their no-impact reasons in a form the release check could not read, so this patch carries them. That patch moved dependency pins (oRPC 1.16.5, TanStack Query 5.108.2) and stopped publishing type-test files.

  no docs impact: no API or behaviour changed, only dependency pins and the published file list.
  no demo impact: no runtime behaviour changed, demos take the same catalog.

- Updated dependencies [bf66a68]
  - @arki/failure@0.4.2

## 0.3.2

### Patch Changes

- 7f4cae3: Stop publishing type-test files (`src/**/*.test-d.ts`). The `!src/**/*.test.*` exclude does not match them, because the name is `.test-d.ts`, not `.test.ts`.

  No docs impact: only the published file list changed. No demo impact: no runtime file changed.

- Updated dependencies [ef1e7b5]
- Updated dependencies [7f4cae3]
  - @arki/failure@0.4.1

## 0.3.1

### Patch Changes

- 53d25f7: Each package README now records what it instruments, including why these packages need no spans.
- 4f24c6d: Declares the engines it supports and documents them in the README.
- Updated dependencies [53d25f7]
- Updated dependencies [4ac08a9]
- Updated dependencies [4f24c6d]
  - @arki/failure@0.4.0

## 0.3.0

### Minor Changes

- b76c8a6: Preserve valid operation keys such as `__proto__` as own enumerable properties in frozen operation trees, including nested keys and JSON serialization.

  Schema capability predicates now return `false` when a foreign protocol cannot be inspected. Thrown accessors and revoked proxies cannot escape a predicate. Native promises returned or thrown by accessors are observed once when their constructor/species hooks permit registration, without awaiting them or invoking arbitrary `then` accessors. Provider objects that prohibit handler registration retain ownership of their asynchronous rejection; no provider mutation or global rejection handler is installed. Native validator execution and JSON Schema conversion contracts are unchanged.

  No demo impact: the fixes preserve operation identities and safely refuse malformed provider protocols without changing application authoring.

### Patch Changes

- 49517e2: The build no longer compiles type tests (`*.test-d.ts`). They stay in `typecheck`, but a type test can no longer fail the build, and the published `dist` no longer holds compiled type tests.

  `@arki/db` exports the `OnDelete` type from `@arki/db/id` and `@arki/db/sqlite`. A package whose types come from `idColumns` (such as `@arki/auth`) can now build its declarations. Before, TypeScript could not name `OnDelete` and stopped with TS2883.

  `@arki/ai` drops a `@ts-expect-error` above the `@huggingface/transformers` import. That package is now always installed, so the comment had no error to hide and failed the build.

- 5d55e12: Docs only: README sections and the agent guide follow the library layout. No code change.
- Updated dependencies [11c5bc2]
- Updated dependencies [a905468]
- Updated dependencies [11c5bc2]
- Updated dependencies [49517e2]
- Updated dependencies [1a897f8]
- Updated dependencies [cac4bc6]
  - @arki/failure@0.3.0

## 0.2.0

### Minor Changes

- 6601242: Throwing channel next to `parse`: `is(value, schema)` (guard), `assert(value, schema, { at, message })` (narrows to the schema's input type; never transforms) and `ensure(value, schema, options)` (returns the schema's output, a throwing `parse`). A rejected value throws `AssertError` (`ARKI_SCHEMA_E004`) with the same `issues` that `parse` reports; the message lists them with paths and never contains the raw value. An async schema throws `ARKI_SCHEMA_E005` at once. Also adds the schemas `recordSchema` (non-null, non-array object) and `plainObjectSchema` (prototype is `Object.prototype` or `null`); use them as `is(value, recordSchema)`.

### Patch Changes

- 2000a7e: Fix: `is`, `assert` and `ensure` now answer about a value that is itself a failure. Before, `is(failureValue, recordSchema)` returned `false` for an invalid-input failure and threw for any other failure, because `parse` returns a failure-valued output and a rejection the same way. `@arki/failure/schema` now exports `executeSchema`, which runs a schema once without unwrapping (`{ value }` or a failure), and the throwing channel is built on it.
- Updated dependencies [6601242]
- Updated dependencies [2000a7e]
  - @arki/failure@0.2.0

## 0.1.0

### Minor Changes

- 232d3e8: Make failure the acyclic validation foundation. Schema parsing now returns exact typed validation failures, and failure revival returns typed protocol/validator defects instead of throwing. Add validated versioned JSON envelopes; retain legacy envelope reads while rejecting non-JSON data and changing output transforms. oRPC error maps validate output-only wire data.

  Migrate consumers to check failures, propagate them through Journal event/write/replay and queue/mail operations, and use explicit exception bridges at foreign callbacks. Journal rejects invalid event entries before inserting them. See `@arki/failure/docs/upgrade-typed-validation.md` for breaking API and stored-data migration details.

### Patch Changes

- f6a15d0: New package: Standard Schema helpers for every validator (Zod, Valibot, ArkType or a hand-written schema). Exports the spec types `StandardSchemaV1` and `StandardJSONSchemaV1` (with their namespaces), `SchemaInput`, `SchemaOutput` and `SchemaWithJson`; `parse` (sync, returns the schema output) and `parseAsync` (always rejects, never throws); `SchemaError` for bad data (with the schema's `issues`) and the coded `SchemaRunError` for a schema that cannot be run (`ARKI_SCHEMA_E001` async result in `parse`, `ARKI_SCHEMA_E002` validator threw, with the thrown value as `cause`, `ARKI_SCHEMA_E003` unsupported JSON Schema target), with `SCHEMA_ERROR_CODES`; `pathOf` and `formatIssues`, which read issue paths the same way for every validator; `isStandardSchema` (callable schemas included), `hasJsonSchema`, and `withJsonSchema`, which gives any schema a draft-2020-12 JSON Schema.
- f43d509: Docs standard: AGENTS.md, CHANGELOG, a tested example, README sections in the standard order (`When not to use this`, `Limits`, `Failure behaviour`), and `@fix`/`@verify` notes on every error code.

  no demo impact: documentation and doc-example changes only, runtime behaviour unchanged

- Updated dependencies [57313a4]
- Updated dependencies [f43d509]
- Updated dependencies [232d3e8]
- Updated dependencies [3f6d39f]
- Updated dependencies [7f9b4bb]
- Updated dependencies [86efafc]
- Updated dependencies [d541df1]
- Updated dependencies [f6a15d0]
- Updated dependencies [4913009]
- Updated dependencies [232d3e8]
- Updated dependencies [73ef41b]
- Updated dependencies [f796e5a]
  - @arki/failure@0.1.0

## 0.0.0

Not published yet. The first release adds the Standard Schema types, `parse`, `parseAsync`, issue helpers and the JSON Schema bridge.
