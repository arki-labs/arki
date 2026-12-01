---
"@arki/offline": minor
---

`queueRpcClient(link)` from `@arki/offline/orpc` turns an oRPC link into the queue's `rpc`. It passes the idempotency key and the queuing user in the call's context (`QueueCallContext`) and answers `QueueTransportUnavailable` when the request never reaches a server, so a write sent while the network drops is retried with the same key. Before, each app wrote this adapter itself, and one that let fetch's `TypeError` through stopped the replay as a defect instead of retrying it. `@orpc/client` is now an optional peer dependency.

no demo impact: no demo replays offline writes.
