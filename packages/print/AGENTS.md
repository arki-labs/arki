AGENTS.md = laws, docs/agent-guide.md = tasks, llms.txt = map.

# @arki/print

Load skill `arki-library-principles` before changing this package.

## Laws

A law marked *(types)* does not compile when broken. `src/laws.test-d.ts` proves it, and says which laws only the runtime holds.

1. Each partner is its own entry (`src/gelato.ts`, `src/lulu.ts`) with the same method names and inputs. `types.test-d.ts` locks that; a new partner adds a file and a row there. *(types)*
2. Shared types are written once in `src/types.ts`. The Zod input schemas in `src/zod.ts` are locked to them by `src/zod.test-d.ts`. *(types)*
3. Every input goes through its schema before any partner call. A refused input costs no request.
4. An expected outcome is a returned failure (`src/failures.ts`); misuse (wrong partner's product, wrong file layout, production Lulu draft) throws through `invariant`. *(types: a partner call's result holds its failures)*
5. After a timeout or network fault return `PrintUncertain`. Never report an order as created or not created when the answer was not read.
6. Every partner status is listed in the partner's status table. An unknown status is `PrintUnexpectedAnswer`, never a guess. *(types: the status list is closed)*
7. Money is `@arki/money` `Money` built from the partner's decimal text. Never compute with a float. *(types: prices are `Money`, not numbers)*
8. Webhooks are verified on the raw body, in constant time (`src/signature.ts`).
9. Live tests call the real Gelato draft API and the Lulu sandbox. A missing key fails the test with its name; never skip, never stub.

## Changing this package

- New partner: `src/<partner>.ts`, an export in `package.json`, a row in `types.test-d.ts`, its status table in the README, and live tests in `src/<partner>.test.ts`.
- New failure: `src/failures.ts` with `@fix` and `@verify`; update the README Failure behaviour table.
- A partner changed its answer: update the answer schema in its client file and the README Limits.
- Run `bun ../../tooling/library/src/llms.ts --write` after an export change.

## Verify

```sh
bun run typecheck
bun run lint
bun run test            # live tests need GELATO_API_KEY, LULU_SANDBOX_CLIENT_KEY, LULU_SANDBOX_CLIENT_SECRET
bun run test:runtimes
```
