# Runtime support

Where @arki/payments-native is tested.

This package wraps a native module (`react-native-purchases`), so it runs only inside a React Native app. That is why the Node, Bun, Deno and browser rows say `n/a`. The `purity` row loads the package in plain Node. That fails because the native module is missing there, which is expected, not a broken check. Only the `hermes` row (the React Native engine) is a real result.

<!-- runtimes:start -->

| Runtime | Result | Version tested    | Date (UTC) |
| ------- | ------ | ----------------- | ---------- |
| purity  | fail   | unknown           | 2026-11-05 |
| node    | n/a    | -                 | 2026-11-05 |
| bun     | n/a    | -                 | 2026-11-05 |
| deno    | n/a    | -                 | 2026-11-05 |
| browser | n/a    | -                 | 2026-11-05 |
| hermes  | pass   | V1 250829098.0.17 | 2026-11-05 |

<!-- runtimes:end -->
