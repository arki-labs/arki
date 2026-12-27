# Benchmarks

<!-- bench:start -->

## Benchmarks

Type-check cost of the helpers in `@arki/ts` against their closest equivalents in type-fest and ts-essentials, counted with TypeScript 6.0.3. The package has no runtime code, so the cost that matters is how much work the compiler does to resolve each helper.

Measured on Node 26.11.1 (Darwin 27.0.0 arm64, Apple M2 Max (12 cores)) · @arki/bench 0.1.0 (mitata 1.0.34) · publish, seed 1592639052 · commit 6ef27e464e · 2026-10-30.

Versions: @arki/bench 0.1.0 · @arki/ts 0.1.0 · mitata 1.0.34 · ts-essentials 10.2.1 · type-fest 5.10.0.

### Flatten an intersection (Prettify)

Deterministic metric in instantiations: measured once.

| Library                | Version |       instantiations | vs @arki/ts Prettify     |
| ---------------------- | ------- | -------------------: | ------------------------ |
| **@arki/ts Prettify**  | 0.1.0   | 2,120 instantiations | baseline                 |
| type-fest Simplify     | 5.10.0  | 2,120 instantiations | ≈ same                   |
| ts-essentials Prettify | 10.2.1  | 2,200 instantiations | 1.04× higher [1.04–1.04] |

Forty intersections of four object types, flattened into one object type. Checked: equivalent to the hand-written object and not an intersection.

### Make every property optional, deeply (DeepPartial)

Deterministic metric in instantiations: measured once.

| Library                   | Version |        instantiations | vs @arki/ts DeepPartial |
| ------------------------- | ------- | --------------------: | ----------------------- |
| **@arki/ts DeepPartial**  | 0.1.0   |  7,189 instantiations | baseline                |
| type-fest PartialDeep     | 5.10.0  | 14,435 instantiations | 2.0× higher [2.0–2.0]   |
| ts-essentials DeepPartial | 10.2.1  | 14,664 instantiations | 2.0× higher [2.0–2.0]   |

Five object types, four levels deep, three properties per level.

### Rename snake_case keys to camelCase, deeply

Deterministic metric in instantiations: measured once.

| Library                               | Version |        instantiations | vs @arki/ts DeepSnakeToCamel |
| ------------------------------------- | ------- | --------------------: | ---------------------------- |
| **@arki/ts DeepSnakeToCamel**         | 0.1.0   | 10,050 instantiations | baseline                     |
| type-fest CamelCasedPropertiesDeep    | 5.10.0  | 33,247 instantiations | 3.3× higher [3.3–3.3]        |
| ts-essentials DeepCamelCaseProperties | 10.2.1  | 18,679 instantiations | 1.9× higher [1.9–1.9]        |

Five object types, four levels deep, three properties per level.

### List every dotted property path

Deterministic metric in instantiations: measured once.

| Library                   | Version |        instantiations | vs @arki/ts RecordToPath |
| ------------------------- | ------- | --------------------: | ------------------------ |
| **@arki/ts RecordToPath** | 0.1.0   |  1,814 instantiations | baseline                 |
| type-fest Paths           | 5.10.0  | 18,121 instantiations | 10.0× higher [10.0–10.0] |
| ts-essentials Paths       | 10.2.1  | 10,702 instantiations | 5.9× higher [5.9–5.9]    |

Five object types, three levels deep, three properties per level (39 paths each).

### Read the type at a dotted path

Deterministic metric in instantiations: measured once.

| Library                 | Version |        instantiations | vs @arki/ts PathValue    |
| ----------------------- | ------- | --------------------: | ------------------------ |
| **@arki/ts PathValue**  | 0.1.0   |  1,034 instantiations | baseline                 |
| type-fest Get           | 5.10.0  | 28,934 instantiations | 28× higher [28–28]       |
| ts-essentials PathValue | 10.2.1  |  1,074 instantiations | 1.04× higher [1.04–1.04] |

Five object types, three levels deep; each read asks for the first leaf.

**Notes**

- Before counting, every library’s result is compared with a hand-written expected type: it must be assignable to it and back, and must not be `any`, `unknown` or `never`. The Prettify results must also be one object type, not an intersection. A mismatch stops the run.
- The number is type instantiations: how many types the checker creates for the fixture, minus an empty file. It is deterministic for one TypeScript version and machine-independent. Check time (wall clock) is not reported.
- @arki/ts helpers are small and cover plain objects and string keys. type-fest and ts-essentials handle more input (arrays, tuples, optional keys, unions of objects, options for how to treat them), which costs extra instantiations. A lower count here is a smaller feature set as much as it is a cheaper type.
- `DeepSnakeToCamel` only converts snake_case. type-fest `CamelCasedPropertiesDeep` and ts-essentials `DeepCamelCaseProperties` accept more key styles.

**Provenance**

- command: `arki-bench run --profile publish`
- profile: publish
- packages: @arki/bench 0.1.0, @arki/bench 0.1.0, @arki/ts 0.1.0, mitata 1.0.34, ts-essentials 10.2.1, type-fest 5.10.0
- machine: Darwin 27.0.0 arm64, Apple M2 Max (12 cores), 96 GB RAM
- source commit: 6ef27e464e30bca328554a621063e1618e34fdfe

provenance: 6ef27e464e30bca328554a621063e1618e34fdfe

Reproduce: `bunx arki-bench run --profile publish` in the package directory.

<!-- bench:meta {"schema":1,"suite":"@arki/ts","specHash":"490c2acccb26e1f0","profile":"publish","date":"2026-10-30T19:11:19.274Z","harness":"0.1.0"} -->
<!-- bench:end -->
