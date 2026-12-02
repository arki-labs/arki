---
'@arki/tanstack-start': patch
---

`registerPwa` takes `onNeedReload`. In `autoUpdate` mode the page reloads by itself when a deploy's service worker takes control; pass `onNeedReload` to show a notice instead and reload when the reader chooses. `RegisterPwaOptions` is now typed from `vite-plugin-pwa`'s own `RegisterSWOptions`, so it cannot drift from the plugin.

no docs impact: the option is documented on `RegisterPwaOptions`; `llms.txt` already lists the type.
no demo impact: no demo registers a service worker.
