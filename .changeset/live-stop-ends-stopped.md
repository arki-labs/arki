---
'@arki/live': patch
---

A connection that `stop()` ends now always counts as `stopped`. Before, a fetch that answered after `stop()` aborted it (an in-process fetch, a polyfill that ignores the signal, an answer already on its way) ended its `live.client.connection` span with the server's answer: `retry` for a 503, `unauthorized` for a 401, `bye` for a closing frame. The `live.client.connections` counter then showed a retry that never happened. A stop that lands while fetch is in flight also ends a quiet streaming body at once, instead of waiting for its first byte or the 35 s idle limit.

no docs impact: the README already says `stopped` means `stop()` ended the connection; this makes it true in every case.
no demo impact: the demos do not read the client telemetry.
