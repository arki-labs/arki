---
"@arki/tanstack-start": minor
---

Fix: the service worker Nitro served was cut off, so no browser ever installed it (no offline, no
push). Nitro recorded `/service-worker.js` with the size of an early copy, before `public/` was
copied in, and the final file was written later; browsers got the old `content-length` and a
truncated script. `createPwaPlugin` now writes the final service worker during the Nitro build,
after `public/` and before Nitro records sizes, and fails the build if it is missing. The service
worker no longer lists itself in its own precache. Every app using `createPwaPlugin` gets the fix on
its next build; no config change.

Fix: `registerPwa`'s stale-chunk reload no longer reloads offline, where a failed chunk means no
network, not a new deploy; the reload swapped a working page for the browser's offline error page.

New `isomorphicRpcLink({ requestRpc, browser })` in `@arki/tanstack-start/orpc/client`: one oRPC
client that calls the request's in-process `rpc` during a server render (the visitor's cookie, no
HTTP round trip) and `browser` (an `RPCLink`) in the browser, so route loaders share one client and
one set of query keys on both sides.

Offline pages never opened as a document: `setupOfflineNavigation({ shellUrl })` serves a user-free
page of the app (a route with `ssr: false`) at the asked URL when a navigation fails and was never
cached, so the client router renders it from the device's data instead of redirecting to
`fallbackUrl`; with no cached `fallbackUrl` either, the fallback URL gets the shell too. Pass the
same URL to `createPwaPlugin({ shellUrl })`: it is precached with the build (revision = a hash of
the other precached files, so it is fetched again exactly when the build changes) and survives
`clearCachesOnUserChange`, which deletes every cache but the precache on a first sign-in.
