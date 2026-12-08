/**
 * `@arki/auth/native`: passkeys in a React Native or Expo app, over the engine's passkey routes.
 * Pass the app's auth client fetch and the platform passkey API (`react-native-passkey`).
 */
export {
  nativePasskeys,
  PasskeyCancelled,
  PasskeyDeviceFailed,
  PasskeyRefused,
  PasskeyUnreachable,
} from './passkeys.js';
export type {
  AuthFetch,
  NativePasskeys,
  PasskeyAuthenticateOptions,
  PasskeyDevice,
  PasskeyRegisterOptions,
  StoredPasskey,
} from './passkeys.js';
