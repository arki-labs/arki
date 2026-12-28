---
'@arki/env': patch
---

`import { defineEnv, secret, reveal, presets } from '@arki/env'` now works. The root entry used to export only `presets`. The `@arki/env/core` and `@arki/env/presets` subpaths are unchanged. The README, llms.txt and agent guide show the root import first.
