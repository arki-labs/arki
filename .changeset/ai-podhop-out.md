---
'@arki/ai': minor
---

Four capabilities written for one private product are removed from the library: `@arki/ai/capabilities/episode-analysis`, `/pips`, `/queue` and `/podhop`, with their types and functions (`analyzeEpisode`, `validateTranscript`, `pipIntervalCandidates`, `suggestPipIntervals`, `arrangeQueue`, `validateQueueOrder`, `selectPodHopMoments`, `synthesizePodHopNarration`, `podHopVoices`). `@arki/ai/zod` no longer exports `queueOrderSchema`, `hopSelectionSchema`, `transcriptDocumentSchema`, `analysisDocumentSchema` or `passageSchema`. `@arki/ai/capabilities/ask` and `askQuestionSchema` stay. `@arki/ai/capabilities/ask` now names its transcript type `AskTranscript` (it used the removed `HopTranscript`). The moved code uses only public `@arki/ai` entries, so move it into your app.

Upgrade: docs/upgrades/0.5.0-to-0.6.0.md
