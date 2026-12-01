---
"@arki/tanstack-start": patch
---

`startServer` also accepts a function that returns the app: `startServer(() => app, options)`. It runs once, at boot (the first request, or at once with `eager`), never when the module loads. An app whose entrypoints depend on the env can now be built from it: `vite build` loads the server entry without the app's env. A throw from the function is a boot failure, logged and answered 503. The README section "An app built at boot" shows it.
