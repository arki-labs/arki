# @arki/schema

> Run any Zod, Valibot or ArkType schema and get the result back as a value.

`@arki/schema` runs a schema against your data. You get the output, or a typed failure value, and nothing is thrown for bad input. Use it at the edge of your app, where untrusted data comes in.

## Install

```sh
bun add @arki/schema @arki/failure zod
# or
npm install @arki/schema @arki/failure zod
```

`@arki/failure` is a peer: your code imports `isFailure` and `InvalidInput` from it. `zod` is used in the examples; Valibot and ArkType work the same way. No other setup is needed.

## Quick start

`parse` returns the schema output or a failure value. Narrow the result before you use it.

```ts run
import { z } from 'zod';

import { InvalidInput, isFailure } from '@arki/failure';
import { parse, pathOf } from '@arki/schema';

const Signup = z.object({ name: z.string(), age: z.number() });

const ok = parse(Signup, { name: 'Ada', age: 36 });
if (isFailure(ok)) throw new Error(ok.message);
console.log(ok.name, ok.age); // Ada 36

const bad = parse(Signup, { name: 'Ada', age: 'old' });
if (InvalidInput.is(bad)) {
  for (const issue of bad.data.issues) console.log(pathOf(issue).join('.'), issue.message); // age Invalid input: expected number, received string
}
```

`InvalidInput` is the exported definition of the code `schema.invalid_input`.

## When not to use this

- You want a validator. This package runs validators; Zod, Valibot or ArkType define them.
- You want a throwing parse for expected bad input. `parse` returns failures. Only `assert` and `ensure` throw, and only for bugs.
- You need a JSON Schema target other than draft-2020-12. Other targets throw `ARKI_SCHEMA_E003`.

## Runtime support

Runs on Node, Bun, Deno, browsers and React Native (Hermes). It uses no Node or Bun built-ins. Tested versions are in [docs/runtimes.md](./docs/runtimes.md).

## Common tasks

Parse input and get the output (see the quick start). Check a value you already trust, and throw when it is wrong:

```ts run
import { z } from 'zod';

import { ensure } from '@arki/schema';

const port = ensure(process.env['PORT'] ?? '3000', z.string().transform(Number), { at: 'PORT' });
console.log(port); // 3000
```

Parse a schema that checks asynchronously:

```ts run
import { z } from 'zod';

import { isFailure } from '@arki/failure';
import { parseAsync } from '@arki/schema';

const Handle = z.string().refine(value => Promise.resolve(value.length > 2));
const handle = await parseAsync(Handle, 'ada');
if (isFailure(handle)) throw new Error(handle.message);
console.log(handle); // ada
```

## API by job

| Export                                                       | Purpose                                  |
| ------------------------------------------------------------ | ---------------------------------------- |
| `StandardSchemaV1`, `StandardJSONSchemaV1`                   | Canonical spec types                     |
| `SchemaInput<S>`, `SchemaOutput<S>`                          | Infer input and output                   |
| `SchemaWithJson<I, O>`                                       | Validation and JSON Schema in one schema |
| `parse`, `parseAsync`                                        | Output or exact canonical failures       |
| `is`, `assert`, `ensure`, `AssertOptions`                    | Throwing channel for bugs                |
| `AssertError`, `AssertErrorCode`                             | Coded error with `issues`; no raw value  |
| `recordSchema`, `plainObjectSchema`                          | Object-shape checks as schemas           |
| `pathOf(issue)`                                              | Path as plain keys                       |
| `formatIssues(issues)`                                       | All issue messages with paths            |
| `isStandardSchema(value)`                                    | Recognize object and callable schemas    |
| `hasJsonSchema(schema)`                                      | Narrow to a schema with converters       |
| `withJsonSchema`                                             | Add draft-2020-12 converters             |
| `SchemaRunError`, `SCHEMA_ERROR_CODES`, `SchemaRunErrorCode` | Unsupported JSON Schema target error     |

`SchemaWithJson<I, O>` is the type `withJsonSchema` returns: a schema that validates and also describes itself in JSON Schema (see JSON Schema below).

## Async validation

`parseAsync` resolves to output or `InvalidInput` / `ValidatorDefect`. `parse` additionally returns `AsyncSchema` when a validator requires awaiting. Rejected promises received by sync parsing are observed.

```ts run
import { z } from 'zod';

import { AsyncSchema, isFailure } from '@arki/failure';
import { parse, parseAsync } from '@arki/schema';

const Handle = z.string().refine(value => Promise.resolve(value.length > 2));
if (!AsyncSchema.is(parse(Handle, 'ada'))) throw new Error('expected async mismatch');
const handle = await parseAsync(Handle, 'ada');
if (isFailure(handle)) throw new Error(handle.message);
if (handle !== 'ada') throw new Error('unexpected handle');
```

## Throwing channel: `is`, `assert`, `ensure`

`parse` is for expected failure: bad user data is returned. `assert` and `ensure` are for bugs: a value the code already trusted is wrong, so they throw `AssertError` (`ARKI_SCHEMA_E004`). Both report the same issues.

| Name | Returns | Throws? |
| --- | --- | --- |
| `is(value, schema)` | `true` or `false`, and narrows | Only for an async schema. |
| `assert(value, schema, options?)` | nothing; narrows to the schema's input type | `AssertError` on invalid data. |
| `ensure(value, schema, options?)` | the schema's output (a throwing `parse`) | `AssertError` on invalid data. |

- `is(value, schema)` is a guard. A rejection is `false`.
- `assert(value, schema, options?)` narrows the variable to the schema's input type. It never transforms.
- `ensure(value, schema, options?)` returns the schema's output: a throwing `parse`.
- `options.at` labels the value (`"PORT"`). `options.message` is a string or a function built only on failure.

The error message lists the issues with paths. It never contains the value, because asserted values are often secrets: the offending value is redacted out of each issue message. An async schema throws `ARKI_SCHEMA_E005` at once. `is` throws too, because `false` would silently mean "invalid" for data that may be fine.

```ts run
import { z } from 'zod';

import { AssertError, ensure } from '@arki/schema';

const port = ensure('8080', z.coerce.number(), { at: 'PORT' });
if (port !== 8080) throw new Error('unexpected port');
try {
  ensure('x', z.coerce.number().int(), { at: 'PORT' });
} catch (error) {
  if (!(error instanceof AssertError)) throw error;
}
```

Every check of an unknown value is a schema. `recordSchema` accepts a non-null object that is not an array. `plainObjectSchema` also needs an `Object.prototype` or `null` prototype, so class instances and dates are out. Use them as `is(value, recordSchema)` or `assert(value, plainObjectSchema)`; each failure is one fixed issue with no value in it.

## JSON Schema

`withJsonSchema(schema, input, output?)` wraps a schema with JSON Schema converters. The output description defaults to input. The wrapper preserves validation receiver binding and answers only `draft-2020-12`; another target throws `SchemaRunError` with `ARKI_SCHEMA_E003`. This converter error is separate from validation failures.

```ts run
import * as v from 'valibot';

import { hasJsonSchema, parse, withJsonSchema } from '@arki/schema';

const Name = withJsonSchema(v.string(), { type: 'string' });
if (!hasJsonSchema(Name)) throw new Error('expected JSON Schema');
if (parse(Name, 'Ada') !== 'Ada') throw new Error('validation changed');
```

## Failure behaviour

A bug (a value you trusted is wrong, a bad JSON Schema target) throws. Expected bad input returns a failure value. The failure definitions (`InvalidInput`, `AsyncSchema`, `ValidatorDefect`) are exported from `@arki/failure`, and their `.is` guards work across package copies. `orThrow(result)` bridges a failure into code that expects a throw.

| Failure (import name) | Code | When | What you do |
| --- | --- | --- | --- |
| `InvalidInput` | `schema.invalid_input` | The data does not match the schema. | Show `result.data.issues` to the user. |
| `AsyncSchema` | `schema.async_required` | Sync `parse` met a validator that must await. | Use `parseAsync`. |
| `ValidatorDefect` | `schema.validator_defect` | Reading or calling the schema failed, or it rejected. | Fix the validator. Never map it to HTTP 400. |
| `AssertError` | `ARKI_SCHEMA_E004` | `assert` or `ensure` got invalid data. Thrown. | Fix the code that trusted the value. |
| `AssertError` | `ARKI_SCHEMA_E005` | `assert`, `ensure` or `is` got an async schema. Thrown. | Use `parseAsync`. |
| `SchemaRunError` | `ARKI_SCHEMA_E003` | A JSON Schema target other than draft-2020-12 was asked for. Thrown. | Ask for `draft-2020-12`. |

## Limits

- This package executes validators; it does not define one.
- Sync `parse` cannot await async checks.
- JSON Schema converters only support draft-2020-12.
- The wrapper keeps Standard Schema behavior, not the original validator's extra methods.
- Capability predicates return `false` for inaccessible or malformed protocols. They observe native promises with usable constructor/species hooks once, without awaiting them or invoking arbitrary `then` accessors. A provider that blocks handler registration retains responsibility for its own rejection.
- `pathOf` returns keys, so a field name containing a dot remains one segment.
- The package does no I/O, so it emits no spans or metrics.

## Public imports

| Import | What it gives you |
| --- | --- |
| `@arki/schema` | `parse`, `parseAsync`, `is`, `assert`, `ensure`, `pathOf`, `formatIssues`, the schema helpers, `withJsonSchema` and the error classes. It is the only entry. |

## Documentation

- [Agent guide](./docs/agent-guide.md)
- [Runtime support](./docs/runtimes.md)
- [llms.txt](./llms.txt)
- [Changelog](./CHANGELOG.md)

## Support

Report bugs and ask questions at https://github.com/arki-labs/arki/issues.

## License

MIT. See [LICENSE](./LICENSE).
