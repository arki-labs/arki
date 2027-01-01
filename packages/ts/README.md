# @arki/ts

> TypeScript helper types for object shapes, key casing and dotted paths.

`@arki/ts` is mostly types. It also has two tiny runtime helpers (`once`, `lazyObject`) and a test helper for import purity. Use it when you want a dotted path or a deep-partial type without writing the type yourself.

## Install

```sh
bun add @arki/ts
# or
npm install @arki/ts
```

## Quick start

Read a setting by its dotted path, and let the compiler know the exact type at that path. A wrong path is a compile error.

```ts
import type { DeepPartial, PathValue, RecordToPath } from '@arki/ts';

const defaults = { http: { port: 8080, host: 'localhost' } } as const;

type SettingPath = RecordToPath<typeof defaults>; // 'http' | 'http.port' | 'http.host'

function getSetting<P extends SettingPath>(path: P): PathValue<typeof defaults, P> {
  const [section, key] = path.split('.');
  const group: Record<string, unknown> = defaults[section as keyof typeof defaults];
  return (key === undefined ? group : group[key]) as PathValue<typeof defaults, P>;
}

const port: 8080 = getSetting('http.port'); // the type at that path is exactly 8080
console.log(port); // 8080
// getSetting('http.prot'); // compile error: not a path of defaults

type Overrides = DeepPartial<typeof defaults>; // every level optional: { readonly http?: { readonly port?: 8080; ... } }
```

## When not to use this

- You need arrays and tuples handled inside paths (`'list.0.id'`). `RecordToPath` stops at an array: the list is a leaf.
- You need many key styles (kebab, Pascal, constant case). `DeepSnakeToCamel` converts snake_case only. Use `type-fest` for more styles, at a higher compile cost.
- You need branded types, schema inference or validation. Use `@arki/schema`.
- You need a runtime check that a value has a shape. Types vanish at runtime. Validate with a schema.

## Runtime support

The types and runtime helpers run on Node, Bun, Deno, browsers and React Native (Hermes). `@arki/ts/testing` is Node only. Tested versions are in [docs/runtimes.md](./docs/runtimes.md).

## Common tasks

Make every level of a config optional:

```ts
import type { DeepPartial } from '@arki/ts';

type Config = { http: { port: number; host: string } };
const override: DeepPartial<Config> = { http: { port: 9000 } }; // host may be left out
console.log(override.http?.port); // 9000
```

Convert API keys from snake_case to camelCase:

```ts
import type { DeepSnakeToCamel } from '@arki/ts';

type Row = { user_id: number; home_address: { zip_code: string } };
const user: DeepSnakeToCamel<Row> = { userId: 1, homeAddress: { zipCode: '10115' } };
console.log(user.homeAddress.zipCode); // 10115
```

Check that a module reads no environment when you import it (Node only). A module is pure when importing it neither reads env vars, throws nor hangs:

```ts
import { expectImportPure } from '@arki/ts/testing';

await expectImportPure(['./src/config.ts']); // throws with the subprocess output when the import is not pure
```

## Object shapes and paths


### Object shape helpers

- `Prettify<T>`: flatten an intersection so the IDE shows the resolved shape.
- `DeepPartial<T>`: recursively mark every property optional.
- `DeepRequired<T>`: recursively mark every property required.
- `Nullable<T, K>`: make selected keys nullable. Example: `Nullable<{ a: 1; b: 2 }, 'a'>` is `{ a: 1 | null; b: 2 }`.
- `Without<T, W>`: an `Omit` variant that does not flatten unions. Example: `Without<{ a: 1 } | { b: 2 }, 'a'>` keeps each union member.
- `Serializable<T>`: strip function members.

### Casing

- `SnakeToCamel<T>` and `DeepSnakeToCamel<T>`: convert snake_case to camelCase, one level or all levels.
- `CamelToSnake<T>` and `DeepCamelToSnake<T>`: the reverse.

### Path helpers

- `RecordToPath<T>`: the union of all nested keys (`'a' | 'a.b' | 'c'`).
- `PathValue<T, P>`: the type at a dotted path.

### Misc

- `Autocomplete<U, T>`: a union that still autocompletes its literal members. Example: `Autocomplete<'sm' | 'lg', string>` suggests `'sm'` and `'lg'` but accepts any string.

### Runtime helpers

- `once(compute)`: run `compute` on the first call and return the same result after that.
- `lazyObject(build)`: an object whose construction waits for its first property access.

```ts run
import { lazyObject } from '@arki/ts';

const builds: string[] = [];
const settings = lazyObject(() => {
  builds.push('built');
  return { url: 'postgres://localhost/app' };
});
// Nothing was built when the module loaded.
const count = (): number => builds.length;
if (count() !== 0) throw new Error('built too early');
if (settings.url !== 'postgres://localhost/app') throw new Error('wrong value');
if (settings.url !== 'postgres://localhost/app' || count() !== 1) throw new Error('should build once');
```

## Failure behaviour

The types never throw. A wrong use is a compile error: `PathValue<Config, 'http.missing'>` fails with TS2344, and the message lists the valid paths. The runtime helpers throw only what your code throws, and the test helpers throw a `TsError` with a stable `code` from `TS_ERROR_CODES`.

| Failure | Code | When | What you do |
| --- | --- | --- | --- |
| Compile error TS2344 or TS2589 | none | A path is wrong, or a type nests too deep. | Fix the path or flatten the type. |
| `TsError` from `runtimeImportGraph` | `ARKI_TS_E005` | A relative import does not resolve to a `.ts` or `.tsx` file. | Fix the import path. |
| `TsError` from `expectImportPure` | `ARKI_TS_E001` to `ARKI_TS_E004` | No entry paths (`E001`), the runtime did not start (`E002`), an import read the environment or threw (`E003`), or it did not finish (`E004`). | Read the subprocess output in the message and remove the side effect. |

Details for the helpers:

- `once(compute)`: a synchronous throw is not remembered, so the next call retries. A rejected promise that `compute` returns is remembered. Add your own retry when an async boot may fail.
- `lazyObject(build)`: `build` runs on the first property access, so a failure appears there, not at import. The next access retries.
- `runtimeImportGraph` throws a `TsError` (`ARKI_TS_E005`) when a relative import does not resolve to a `.ts`/`.tsx` file.
- `expectImportPure` throws a `TsError` with the subprocess output when an import reads the environment, throws or does not finish. It also throws when you pass no entry paths. The `code` says which.

## Observability

Pure computation: no I/O, so no spans or metrics.

## Limits

- `RecordToPath` and `PathValue` treat arrays as leaves. `RecordToPath<{ list: { id: number }[] }>` is `'list'`, not `'list.0'`.
- A key that contains a dot (`'a.b'`) cannot be addressed as one segment. A path splits at the first dot.
- `DeepPartial` and `DeepRequired` recurse into every object, including functions and class instances. Wrap those in a leaf type if you need them left alone.
- The casing helpers work on string keys. The snake-to-camel helpers keep number and symbol keys. The camel-to-snake helpers drop them: `CamelToSnake<{ userName: 1; 0: 2 }>` is `{ user_name: 1 }`.
- Deep helpers have the compiler's recursion limit. A type with hundreds of nested levels reports TS2589.
- `lazyObject` is for objects. Do not compare its result by identity with the built instance. Reflected property descriptors are configurable views of the instance; writes and deletes still obey the real descriptors. Enumeration and spreads also work with frozen instances. Defining properties or freezing the proxy itself is unsupported.

## Public imports

| Import | What it gives you |
| --- | --- |
| `@arki/ts` | Every helper type and `once` and `lazyObject`; not `expectImportPure`. |
| `@arki/ts/utils` | The casing, path and shape types (types only). |
| `@arki/ts/prettify` | `Prettify` (type only). |
| `@arki/ts/testing` | `expectImportPure`, `ImportPurityOptions`, `runtimeImportGraph` and `RuntimeImportGraph` (Node only). |

## Documentation

- [Agent guide](./docs/agent-guide.md): tasks, rules that bite, errors.
- [Runtime support](./docs/runtimes.md): tested runtimes and versions.
- [Benchmarks](./docs/benchmarks.md): compile cost against `type-fest`.
- [llms.txt](./llms.txt): the index an agent reads first.
- [Changelog](./CHANGELOG.md).

`@arki/ts` works on its own. It also works with the [`@arki/dot`](https://www.npmjs.com/package/@arki/dot) application framework.

## Support

Report a bug or ask a question at [github.com/arki-labs/arki/issues](https://github.com/arki-labs/arki/issues). Include the type, the input and the result you expected.

## License

MIT. See [LICENSE](./LICENSE).
