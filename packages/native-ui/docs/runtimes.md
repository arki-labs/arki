# @arki/native-ui: runtime support details

Runs on React Native with Expo or Metro, on Hermes. The component entries import `react-native`, so they do not load in plain Node, Deno or a browser. The helpers in `lib/cn`, `lib/utils` and `lib/colors` import no React Native code and run on any runtime.

The `purity` row is a check that loads the package in a plain runtime to see that importing it has no side effects. `react-native` cannot load there, so the row reports `fail`. It is not a bug in the components. The `hermes` row is the real test.

The `hermes` row has two proofs:

- The helpers run on the bare Hermes V1 runner.
- The components run in a small Expo app built in release mode on Hermes V1 and run in an iOS simulator. The app renders every component once, opens every overlay (dialog, alert dialog, popover, tooltip, hover card, dropdown menu, context menu, select), and passes only when each one has laid out natively.

The version column says which proof ran: `runner + iOS release app`, or `runner only (app not run)`.

<!-- runtimes:start -->
| Runtime | Result | Version tested | Date (UTC) |
| --- | --- | --- | --- |
| purity | fail | unknown | 2026-11-05 |
| node | n/a | - | 2026-11-05 |
| bun | n/a | - | 2026-11-05 |
| deno | n/a | - | 2026-11-05 |
| browser | n/a | - | 2026-11-05 |
| hermes | pass | V1 250829098.0.17, runner + iOS release app | 2026-11-05 |
<!-- runtimes:end -->
