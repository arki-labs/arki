# Quality and benchmarks

## Quality

`bun run eval` (`bench/quality.eval.ts`) scores retrieval on [SciFact and NFCorpus](https://github.com/beir-cellar/beir) (BEIR, whole corpora, test qrels) and Romanian similarity on [RO-STS](https://github.com/dumitrescustefan/RO-STS). Every file is pinned by commit and sha256. `--dataset <dir>` adds any folder in the BEIR shape; `--models a,b` picks rows; `--self-check` compares Qwen3 0.6B through the library with a bare `/api/embed` call; `--pool <dir>` writes each `--dataset` set's grading pool (the top 20 of BM25 and of every model, in id order) for annotators. Hosted rows run when `OPENAI_API_KEY`, `VOYAGE_API_KEY` or `GOOGLE_GENERATIVE_AI_API_KEY` is set.

Run on 2026-10-22, Apple Silicon. Quality numbers do not depend on machine load: the same weights give the same vectors.

| Model                                          | SciFact nDCG@10 | SciFact R@50 | NFCorpus nDCG@10 | NFCorpus R@50 | RO-STS ρ |
| ---------------------------------------------- | --------------: | -----------: | ---------------: | ------------: | -------: |
| BM25 (no stemming)                             |           0.662 |        0.870 |            0.307 |         0.212 |        – |
| `qwen3-embedding:0.6b`, Ollama (local default) |           0.700 |        0.933 |            0.361 |         0.283 |    0.736 |
| `qwen3-embedding:4b`, Ollama                   |           0.773 |        0.963 |            0.406 |         0.315 |    0.811 |
| `harrier-oss-v1-0.6b`, TEI                     |           0.766 |        0.960 |            0.376 |         0.284 |    0.763 |
| EmbeddingGemma 300M `q8` (in-process default)  |           0.779 |        0.961 |            0.389 |         0.302 |    0.736 |
| EmbeddingGemma 2 `q8`                          |           0.864 |        0.970 |            0.359 |         0.279 |    0.780 |

How to read it:

- Each model gets its library default prompt for every set, as an app does. MTEB uses a prompt written per task, so leaderboard numbers for Qwen3 and Harrier are higher.
- `qwen3-embedding:4b` was measured before it joined `./ollama`'s facts table: 2,560 dims and Qwen3's prefixes, as now, but with the 2,048-token limit for unknown models, not 32,768.
- Harrier ran in `ghcr.io/huggingface/text-embeddings-inference:cpu-arm64-latest` (`sha256:5d32815d…`), revision `f9b9dc8`, with `--max-batch-tokens 8192`.
- BM25 has no stemming. BEIR's published BM25 (Elasticsearch, English analyzer) is 0.665 and 0.325.
- Self-check: 0.7005 through the library, 0.7005 bare. The wrapper changes nothing.

The defaults stay as they are. A default changes only when the new model loses no more than 0.01 nDCG@10 on the Romanian and app corpora it will serve. Those cannot be measured yet: the Romanian set has 1,419 passages and no graded queries.

### Reranking quality

`bun run eval:rerank` (`bench/quality/rerank.eval.ts`) takes the top 50 of `qwen3-embedding:0.6b` (Ollama) for each query and scores them again with each reranker. Every reranker reads the same 50 passages, so the change is the reranker's alone. It runs on the first 100 test queries by id of SciFact, NFCorpus and [FiQA](https://huggingface.co/datasets/mteb/fiqa) (BEIR, pinned by commit and sha256), with `onTooLong: 'truncate'`.

Run on 2026-10-23, Apple Silicon, both models in-process (Transformers.js, `q8`, CPU).

| Set      | Reranker              | nDCG@10 before | nDCG@10 after |      Δ | MRR@10 before | MRR@10 after | s/query p50 |
| -------- | --------------------- | -------------: | ------------: | -----: | ------------: | -----------: | ----------: |
| SciFact  | `bge-reranker-v2-m3`  |          0.704 |         0.721 | +0.017 |         0.665 |        0.682 |          17 |
| SciFact  | `Qwen3-Reranker-0.6B` |          0.704 |         0.728 | +0.024 |         0.665 |        0.699 |          25 |
| NFCorpus | `bge-reranker-v2-m3`  |          0.352 |         0.354 | +0.002 |         0.532 |        0.553 |          16 |
| NFCorpus | `Qwen3-Reranker-0.6B` |          0.352 |         0.358 | +0.006 |         0.532 |        0.546 |          25 |
| FiQA     | `bge-reranker-v2-m3`  |          0.494 |         0.523 | +0.030 |         0.549 |        0.568 |          22 |
| FiQA     | `Qwen3-Reranker-0.6B` |          0.494 |         0.453 | −0.040 |         0.549 |        0.487 |          22 |

How to read it:

- `bge-reranker-v2-m3` helps on every set, by 0.002 to 0.030. The target in the plan was +0.05 on two of three sets. It is not met.
- `Qwen3-Reranker-0.6B` helps on SciFact and NFCorpus but makes FiQA worse. Why is not known yet. It uses the prompt from Qwen's model card; FiQA's financial questions may need a task instruction of their own.
- The hosted rerankers (Cohere, Voyage, Jina) and the server ones (TEI, Cohere-compatible) were not run: no keys or servers were set. The eval prints them as not run.
- 100 queries per set is a sample. A difference under about 0.01 can be noise.
- The seconds per query are rough: the machine was busy, and each query scores 50 passages on the CPU. `bench/rerank.bench.ts` is the timing.

## Benchmarks

<!-- bench:start -->

No published numbers yet. README numbers come only from `bun run bench --profile publish --write-readme` on an idle machine.

<!-- bench:end -->

