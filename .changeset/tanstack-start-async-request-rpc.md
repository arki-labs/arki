---
'@arki/tanstack-start': patch
---

`isomorphicRpcLink`: `requestRpc` may return a promise of the request's client, for apps whose gateway builds it on demand (`rpc.client(headers)`). The call waits for it instead of treating the promise as a client.
