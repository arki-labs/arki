---
'@arki/live': patch
---

A client that cancels the response body now detaches from the hub at once. Before, cancelling the body called the stream's `return()`, and `return()` waited for the pending `next()`, which waited for the next hub frame. On a quiet stream that frame never came, so the stream kept its hub slot and its `live.stream` span stayed open until the max age or a write. Every dead tab behind a server that does not abort the request signal held a slot. The streams (endpoint, hub feed and client) now run their cleanup on `return()` without waiting for a pending `next()`. That `next()` then ends done.

no docs impact: the docs never described the old wait; this makes a cancelled stream behave as the README expects.
no demo impact: the demos never cancel a stream body by hand.
