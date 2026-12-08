---
'@arki/auth': patch
---

Added `@arki/auth/native`: `nativePasskeys({ fetch, device })` runs passkey ceremonies in a React Native or Expo app. It calls the engine's passkey routes through the app's auth client fetch (`authClient.$fetch`, so the session and challenge cookies travel), and the platform passkey API (`Passkey` from `react-native-passkey`) answers on the device. `add`, `signIn`, `list` and `remove` return their value or one of `auth.passkey_cancelled`, `auth.passkey_device_failed`, `auth.passkey_refused` (with the engine's code, such as `SESSION_NOT_FRESH`) and `auth.passkey_unreachable`. A passkey sign-in makes a stale session fresh again.

Added `runtime().passkeyOrigins` to `@arki/auth/pg` and `@arki/auth/sqlite`: more origins a passkey answer may name besides the origin of `url`, for a native Android app's `android:apk-key-hash:<hash>`. Boot refuses an entry that is neither an http(s) origin nor an Android app origin, and refuses the option when the `passkey` method is off.

Docs: README "Public imports", `llms.txt`.
no demo impact: no demo has a native app.
