---
'@arki/clock': minor
---

`clock.sleep(ms, signal?)` is now `clock.sleep(ms, { signal }?)`, the same options shape as `sleep` in `@arki/async`. A custom `Clock` takes the same `options?: ClockSleepOptions` argument. `ClockSleepOptions` is exported.

Upgrade: docs/upgrades/0.2.4-to-0.3.0.md
