# @arki/payments-native

> In-app purchases for React Native apps, through RevenueCat, with failures returned as values.

`@arki/payments-native` wraps the [RevenueCat](https://www.revenuecat.com/) SDK (`react-native-purchases`) so your app can load the offering, buy a package and restore purchases on the device. Use it when you sell a subscription inside an iOS or Android app.

It is the purchase rail only. It does not tell you whether the user is Pro. Your app reads that from its own backend. RevenueCat reaches that backend through a webhook, which `@arki/payments` handles on the server.
## Install

```sh
bun add @arki/payments-native @arki/failure react-native-purchases
# or: npm install @arki/payments-native @arki/failure react-native-purchases
```

`react-native-purchases` (version 8 or later) is a peer dependency. Your app owns its install and native setup (Expo prebuild or a bare project). Create one public SDK key per platform in the RevenueCat dashboard (Apple and Google keys differ) and keep them in your app config.

## Quick start

Configure once after the user is known. Then load the offering, buy its monthly package and handle the result.

```ts skip="needs the RevenueCat native module, which only exists inside a React Native app"
import { Platform } from 'react-native';

import { isFailure } from '@arki/failure';
import { configureRevenueCat, getOffering, purchasePackage } from '@arki/payments-native';

const apiKey = Platform.select({ ios: 'appl_your_public_sdk_key', default: 'goog_your_public_sdk_key' });

export async function buyMonthly(userId: string): Promise<'bought' | 'cancelled' | 'unavailable' | 'failed'> {
  configureRevenueCat({ apiKey, appUserId: userId }); // call this before any other function

  const offering = await getOffering(); // RevenueCat's current offering; pass an id for a named one
  if (isFailure(offering) || offering === null) return 'unavailable'; // no network, or nothing set up yet

  const monthly = offering.monthly; // null when the offering has no monthly package
  if (!monthly) return 'unavailable';

  const outcome = await purchasePackage(monthly);
  if (isFailure(outcome)) return 'failed';
  return outcome.status === 'purchased' ? 'bought' : 'cancelled';
}
```

After `'purchased'`, the entitlement reaches your backend through the webhook a moment later. Fetch it from your backend again.

## When not to use this

- You need to know whether the user is Pro. Ask your own backend. This package has no entitlement read.
- You build for the web. Use `@arki/payments` on the server and a web checkout.
- You want hooks or a state layer. These are plain async functions. Wrap them in your own query layer.

## Runtime support

React Native on iOS and Android, through Metro or Expo. `react-native-purchases` is a native module, so the package does not run in plain Node, Deno or a browser. The test table, and why some rows show `n/a` or `fail`, are in [docs/runtimes.md](docs/runtimes.md).

## Common tasks

Each task builds on the quick start. `configureRevenueCat` must run first.

**Switch the user after sign-in.** Call `configureRevenueCat` again with the new id. It must be the id your backend signs users in with, so the webhook can find the user.

```ts skip="needs the RevenueCat native module, which only exists inside a React Native app"
import { configureRevenueCat } from '@arki/payments-native';

export function onSignedIn(userId: string, apiKey: string): void {
  configureRevenueCat({ apiKey, appUserId: userId });
}
```

**Restore purchases** (a "Restore" button, required by the App Store).

```ts skip="needs the RevenueCat native module, which only exists inside a React Native app"
import { isFailure } from '@arki/failure';
import { restorePurchases } from '@arki/payments-native';

export async function restore(): Promise<boolean> {
  const info = await restorePurchases();
  if (isFailure(info)) return false; // payments_native.restore_failed
  return Object.keys(info.entitlements.active).length > 0; // something was restored
}
```

**Show a price before buying.** Read `offering.monthly?.product.priceString` and render it. Buying stays `purchasePackage(pkg)`.

## Observability

Spans (OpenTelemetry API only; nothing is exported until the app configures an SDK). Named like the web `@arki/payments` spans (`payments.stripe.<resource>.<method>`):

| Span                                    | When                    | Attributes                                                                                              |
| --------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------- |
| `payments.revenuecat.get_offerings`     | each `getOffering`   | `payments.provider`, `failure.code` on failure                                                          |
| `payments.revenuecat.purchase_package`  | each `purchasePackage`  | `payments.provider`, `payments.purchase_status` (`purchased` or `cancelled`), `failure.code` on failure |
| `payments.revenuecat.restore_purchases` | each `restorePurchases` | `payments.provider`, `failure.code` on failure                                                          |

A returned failure sets `failure.code`. All three failures are faults (status 502 or 503), so they also set the span status to error. A cancelled purchase is the user's answer: no failure code, status unset. The API key, the app user id, package and product ids, prices and `CustomerInfo` are never attributes.

Metrics: `payments.operations` (counter; `operation` such as `revenuecat.purchase_package`, `outcome` = `success`, `failure` or `error`).

Not instrumented: `configureRevenueCat` — it only stores the key and user id in the SDK; no request is made.

## Failure behaviour

`configureRevenueCat` throws (it calls the SDK directly; it is a bug or bad config if it fails). The other functions return a failure instead of throwing: check with `isFailure` from `@arki/failure`. The SDK error is kept as the failure's `cause`.

| Failure (import)      | Code                                    | When                                                                | What you do                                          |
| --------------------- | --------------------------------------- | ------------------------------------------------------------------- | ---------------------------------------------------- |
| `OfferingNotFound` | `payments_native.offering_not_found` | `getOffering(id)` found no offering with that id. Status 404. | Check the id against the RevenueCat dashboard. |
| `OfferingsUnavailable` | `payments_native.offerings_unavailable` | `getOffering` could not load offerings (network, store, bad key). Status 503. | Show "unavailable" and let the user retry. Check the key if it never works. |
| `PurchaseFailed`      | `payments_native.purchase_failed`       | The store or RevenueCat refused the purchase. Status 502.            | Tell the user the purchase did not go through.       |
| `RestoreFailed`       | `payments_native.restore_failed`        | `restorePurchases` could not restore. Status 502.                    | Let the user try again later.                        |

A user who backs out of the purchase sheet is not a failure. `purchasePackage` returns `{ status: 'cancelled' }`.

## Limits

- `configureRevenueCat` is the only call that can throw. Call it once at app start, and before every other function.
- One offering: the current (default) one in RevenueCat.

## Public imports

The package has one entry, `@arki/payments-native`.

| Import                  | What it gives you                                                                                                                                  |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@arki/payments-native` | `configureRevenueCat`, `getOffering`, `purchasePackage`, `restorePurchases`, the three failure constructors and the SDK types used by them.     |

What each export does:

| Export                                                                                                  | What it does                                                                                                                                                          |
| ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `configureRevenueCat({ apiKey, appUserId })`                                                            | Starts the SDK. `appUserId` must be the id your backend signs users in with. Call again with a new id to re-identify after sign-in.                                    |
| `getOffering()`                                                                                      | With no id, loads RevenueCat's current offering (whichever one you mark as current in the dashboard), or `null` when none is set up. With an id, loads that offering, or returns `OfferingNotFound`. |
| `purchasePackage(pkg)`                                                                                  | Buys a package. Returns `{ status: 'purchased', customerInfo }` or `{ status: 'cancelled' }`.                                                                         |
| `restorePurchases()`                                                                                    | Restores earlier purchases and returns RevenueCat's `CustomerInfo`.                                                                                                   |
| `OfferingsUnavailable`, `OfferingNotFound`, `PurchaseFailed`, `RestoreFailed`                                             | The failure constructors.                                                                                                                                             |
| `CustomerInfo`, `PurchasesOffering`, `PurchasesPackage`, `PurchaseOutcome`, `ConfigureRevenueCatParams` | Types.                                                                                                                                                                |

## Documentation

- [Agent guide](docs/agent-guide.md): the model, the task map, the rules and the errors.
- [llms.txt](llms.txt): the import map for agents.
- [`@arki/payments`](https://www.npmjs.com/package/@arki/payments): the server side, which handles the RevenueCat webhook.

## Support

Questions and bugs: <https://github.com/arki-labs/arki/issues>. Include the package version, the `react-native-purchases` version, the platform and the failure `code`.
