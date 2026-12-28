# Runtime support

`yes` means the smoke script (`bun run test:runtimes`) runs that entry on that engine. `–` means the smoke does not run it, so nothing is claimed.

| Entry                                | Node   | Bun    | Deno | Browser | Hermes |
| ------------------------------------ | ------ | ------ | ---- | ------- | ------ |
| `@arki/embeddings`                   | yes    | yes    | yes  | yes     | yes    |
| `@arki/embeddings/ollama`            | yes    | yes    | yes  | yes     | yes    |
| `@arki/embeddings/openai-compatible` | yes    | yes    | yes  | yes     | yes    |
| `@arki/embeddings/kv`                | yes    | yes    | yes  | yes     | yes    |
| `@arki/embeddings/testing`           | yes    | yes    | yes  | yes     | yes    |
| `@arki/embeddings/openai`            | –      | –      | –    | –       | –      |
| `@arki/embeddings/voyage`            | –      | –      | –    | –       | –      |
| `@arki/embeddings/cohere`            | –      | –      | –    | –       | –      |
| `@arki/embeddings/google`            | –      | –      | –    | –       | –      |
| `@arki/embeddings/mistral`           | –      | –      | –    | –       | –      |
| `@arki/embeddings/jina`              | –      | –      | –    | –       | –      |
| `@arki/embeddings/bedrock`           | –      | –      | –    | –       | –      |
| `@arki/embeddings/sparse`            | –      | –      | –    | –       | –      |
| `@arki/embeddings/rerank`            | –      | –      | –    | –       | –      |
| `@arki/embeddings/tei`               | –      | –      | –    | –       | –      |
| `@arki/embeddings/dot`               | –      | –      | –    | –       | –      |
| `@arki/embeddings/transformers`      | opt-in | opt-in | –    | opt-in  | –      |

- `package.json` declares Node, Bun, Deno, browser and Hermes for the package as a whole. It has no per-entry list.
- The smoke also checks that every built entry imports in Node with an empty environment. An adapter entry whose optional peer is not installed is reported as incomplete, not as a failure.
- `./transformers` in a browser downloads the model (about 300 MB), so that leg is opt-in. Set `TRANSFORMERS_SMOKE=1` to run it.
- The Hermes leg runs only where `HERMES_BIN` is set.
- The root imports no provider SDK, no `process.env` and no `node:*`. `./openai`, `./google`, `./mistral` and `./bedrock` load their AI SDK peers on the first call, not at import.

<!-- runtimes:start -->

| Runtime | Result | Version tested        | Date (UTC) |
| ------- | ------ | --------------------- | ---------- |
| node    | pass   | v22.13.1              | 2026-11-05 |
| bun     | pass   | 1.4.2                 | 2026-11-05 |
| deno    | pass   | 2.9.8                 | 2026-11-05 |
| browser | pass   | Chromium 156.0.8078.4 | 2026-11-05 |
| hermes  | pass   | V1 250829098.0.17     | 2026-11-05 |

<!-- runtimes:end -->
