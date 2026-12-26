---
'@arki/offline': minor
---

`registerOfflineRoutes` takes a `downloadedMedia` option: `{ cacheName }`. Audio and video requests for files the app saved in that cache are answered from it, including `Range` requests, so a saved file plays with no network. Other media goes to the network as before.

docs: README `@arki/offline/pwa` section describes the option.
no demo impact: the service worker has no demo.
