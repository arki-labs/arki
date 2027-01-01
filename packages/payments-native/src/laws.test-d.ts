/**
 * The laws in `AGENTS.md` that the compiler holds. Each check breaks one law under a
 * `@ts-expect-error`, next to a twin that keeps it and compiles. If a change lets the broken
 * line compile, the directive is unused, tsc reports TS2578 and `bun run typecheck` fails.
 *
 * Not held by types:
 * - law 1, no entitlement read: what a package leaves out is not in the types;
 * - law 2, `react-native-purchases` is a peer: a `package.json` field;
 * - law 3, beyond the return type: TypeScript does not type what a function throws, so it cannot
 *   show that only `configureRevenueCat` throws;
 * - law 6, beyond a required `appUserId`: any `string` fits, so the types cannot check it is the backend's id;
 * - law 7, span attributes: the attributes are a runtime value, held by the telemetry tests;
 * - law 8, JSDoc on every error code: held by `arki-library-check`;
 * - law 9, write each type once: a restated type still compiles when it is right;
 * - law 10, exports and changesets: a process rule.
 */
import { describe, it } from 'vitest';

import { isFailure } from '@arki/failure';

import type { getOffering, purchasePackage, restorePurchases } from './index.js';
import { configureRevenueCat } from './index.js';

// Compile-time only: tsc checks this file, vitest does not run it.
declare const offering: Awaited<ReturnType<typeof getOffering>>;
declare const purchase: Awaited<ReturnType<typeof purchasePackage>>;
declare const restored: Awaited<ReturnType<typeof restorePurchases>>;

describe('the laws the compiler holds', () => {
  it('law 3: a failure is in the return type, so it is checked before the value is used', () => {
    if (!isFailure(restored)) void restored.entitlements;
    // @ts-expect-error -- the result may be `payments_native.restore_failed`, which has no `entitlements`
    void restored.entitlements;
    // @ts-expect-error -- the result may be a failure, which has no `availablePackages`
    void offering?.availablePackages;
  });

  it('law 4: a cancelled purchase is an outcome, never a failure', () => {
    if (isFailure(purchase)) {
      const failed: 'payments_native.purchase_failed' = purchase.code;
      // @ts-expect-error -- no failure code means "cancelled": the only purchase failure is `purchase_failed`
      const cancelled: 'payments_native.purchase_cancelled' = purchase.code;
      void [failed, cancelled];
      return;
    }
    if (purchase.status === 'cancelled') {
      // @ts-expect-error -- a cancelled outcome carries no `customerInfo`
      void purchase.customerInfo;
      return;
    }
    void purchase.customerInfo;
  });

  it('law 5: the SDK error stays private as an `unknown` cause', () => {
    if (!isFailure(restored)) return;
    void restored.cause;
    // @ts-expect-error -- the cause is `unknown`: no SDK error field is part of the public type
    void restored.cause.userCancelled;
  });

  it('law 6: `configureRevenueCat` needs the `appUserId`', () => {
    configureRevenueCat({ apiKey: 'appl_key', appUserId: 'user_1' });
    // @ts-expect-error -- without `appUserId` the webhook cannot attribute the purchase
    configureRevenueCat({ apiKey: 'appl_key' });
  });
});
