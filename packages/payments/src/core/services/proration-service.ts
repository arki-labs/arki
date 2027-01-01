import type { Instant } from '@arki/date';
import { fromDate, isAfter, isBefore, now, toDate, toMillis } from '@arki/date';
import type { FailureOf } from '@arki/failure';
import { invariant, isFailure } from '@arki/failure';
import { max, Money } from '@arki/money';
import { formatMoney } from '@arki/money/format';
import { z } from '@arki/contracts';
import { parse } from '@arki/schema';

import type { PaymentRepository } from '../repository.js';
import type { Plan, PlanId, Subscription, SubscriptionId, SubscriptionPreview } from '../types.js';
import { EffectiveDateOutsidePeriod, PlanCurrencyMismatch, PlanInactive } from '../failures.js';
import { planPrice } from '../money.js';
import { MAX_BATCH_ITEMS } from '../pg-values.js';
import { ReferenceNotFound } from '../providers/provider-error.js';


export type ProrationCalculation = {
  currentPlan: Plan;
  newPlan: Plan;
  subscription: Subscription;
  remainingTime: RemainingTime;
  costs: ProrationCosts;
  effectiveDate: Instant;
};

/** What is left of the current period. `percentage` is for display; costs use the exact milliseconds. */
type RemainingTime = {
  days: number;
  percentage: number;
  remainingMs: number;
  totalPeriodMs: number;
};

/** All in the plans' currency. Plans in two currencies are refused with `PlanCurrencyMismatch`. */
export type ProrationCosts = {
  unusedCredit: Money;
  newPlanProrated: Money;
  immediateCharge: Money;
  nextInvoiceTotal: Money;
};

export type ProrationOptions = {
  effectiveDate?: Instant;
  prorationBehavior: 'create_prorations' | 'none' | 'always_invoice';
  previewOnly?: boolean;
};

/** The plan ids of one `previewMultiplePlanChanges` call: at most `MAX_BATCH_ITEMS`. */
const planIdBatchSchema = z.array(z.string()).max(MAX_BATCH_ITEMS);

/** A change charged and credited for the time left, starting now. */
const DEFAULT_PRORATION: ProrationOptions = { prorationBehavior: 'create_prorations' };

/** The reads the service makes. A `PaymentRepository` fits. */
type ProrationReads = Pick<PaymentRepository, 'findSubscriptionById' | 'findPlanById'>;

export class ProrationService {
  constructor(private readonly paymentRepository: ProrationReads) {}

  /**
   * What moving the subscription to `newPlanId` at `options.effectiveDate` (default now) credits and
   * charges. Returns the calculation, or a failure: `ReferenceNotFound` (subscription or plan),
   * `PlanInactive`, `PlanCurrencyMismatch`, or `EffectiveDateOutsidePeriod`.
   */
  async calculateProration(subscriptionId: SubscriptionId, newPlanId: PlanId, options: ProrationOptions) {
    const subscriptionWithPlan = await this.paymentRepository.findSubscriptionById(subscriptionId);
    if (!subscriptionWithPlan) return ReferenceNotFound({ kind: 'subscription', id: subscriptionId, missing: 'row' });

    const newPlan = await this.paymentRepository.findPlanById(newPlanId);
    if (!newPlan) return ReferenceNotFound({ kind: 'plan', id: newPlanId, missing: 'row' });
    if (!newPlan.isActive) return PlanInactive({ planId: newPlanId });

    const { plan: currentPlan, ...subscription } = subscriptionWithPlan;
    if (currentPlan.currency !== newPlan.currency) {
      return PlanCurrencyMismatch({
        currentPlanId: currentPlan.id,
        newPlanId,
        currentCurrency: currentPlan.currency,
        newCurrency: newPlan.currency,
      });
    }

    const effectiveDate = options.effectiveDate || now();

    const remainingTime = this.calculateRemainingTime(subscription, effectiveDate);
    if (isFailure(remainingTime)) return remainingTime;

    const costs = this.calculateProrationCosts(
      currentPlan,
      newPlan,
      remainingTime,
      options.prorationBehavior,
    );

    const calculation: ProrationCalculation = {
      currentPlan,
      newPlan,
      subscription,
      remainingTime,
      costs,
      effectiveDate,
    };
    return calculation;
  }

  /** The preview of a move to `newPlanId`, or a failure of `calculateProration`. */
  async previewSubscriptionChange(
    subscriptionId: SubscriptionId,
    newPlanId: PlanId,
    options: ProrationOptions = DEFAULT_PRORATION,
  ) {
    const proration = await this.calculateProration(subscriptionId, newPlanId, options);
    if (isFailure(proration)) return proration;

    const nextBillingDate = this.calculateNextBillingDate(
      proration.subscription,
      proration.currentPlan,
      proration.newPlan,
      proration.effectiveDate,
    );

    const preview: SubscriptionPreview = {
      planId: newPlanId,
      proration: {
        immediateTotal: proration.costs.immediateCharge.toJSON(),
        nextInvoiceTotal: proration.costs.nextInvoiceTotal.toJSON(),
        creditApplied: proration.costs.unusedCredit.toJSON(),
      },
      trialEnd: proration.subscription.trialEnd ?? undefined,
      nextBillingDate,
    };
    return preview;
  }

  /**
   * A preview per plan, for comparing plans. At most `MAX_BATCH_ITEMS` (1,000) plan ids: more
   * returns `schema.invalid_input` before anything is read. `ReferenceNotFound` (kind `subscription`)
   * when no subscription has this id. Otherwise `previews` holds each plan that can be previewed, by plan id,
   * and `refused` each plan that cannot, with the failure `previewSubscriptionChange` returned for it
   * (inactive, another currency, unknown), in the order asked.
   */
  async previewMultiplePlanChanges(subscriptionId: SubscriptionId, planIds: PlanId[], options: ProrationOptions = DEFAULT_PRORATION) {
    const checked = parse(planIdBatchSchema, planIds);
    if (isFailure(checked)) return checked;
    const subscription = await this.paymentRepository.findSubscriptionById(subscriptionId);
    if (!subscription) return ReferenceNotFound({ kind: 'subscription', id: subscriptionId, missing: 'row' });

    const previews: Record<string, SubscriptionPreview> = {};
    const refused: { planId: PlanId; failure: FailureOf<ProrationService['previewSubscriptionChange']> }[] = [];
    for (const planId of planIds) {
      const preview = await this.previewSubscriptionChange(subscriptionId, planId, options);
      if (isFailure(preview)) refused.push({ planId, failure: preview });
      else previews[planId] = preview;
    }

    return { previews, refused };
  }

  /** Whether to change now or at the next billing cycle, or a failure of `calculateProration`. */
  async getOptimalChangeTimings(subscriptionId: SubscriptionId, newPlanId: PlanId) {
    const immediate = await this.calculateProration(subscriptionId, newPlanId, {
      prorationBehavior: 'create_prorations',
      effectiveDate: now(),
    });
    if (isFailure(immediate)) return immediate;

    const nextBillingCycle = await this.calculateProration(subscriptionId, newPlanId, {
      prorationBehavior: 'none',
      effectiveDate: immediate.subscription.currentPeriodEnd,
    });
    if (isFailure(nextBillingCycle)) return nextBillingCycle;

    let bestOption: 'immediate' | 'next_cycle' = 'immediate';
    let reason = 'Immediate change provides better value';
    let savings: Money | undefined;

    const immediateCost = immediate.costs.immediateCharge;
    const nextCycleCost = nextBillingCycle.costs.nextInvoiceTotal;
    const newPrice = planPrice(immediate.newPlan);
    const currentPrice = planPrice(immediate.currentPlan);

    if (nextCycleCost.lt(immediateCost)) {
      bestOption = 'next_cycle';
      reason = 'Waiting until next billing cycle saves money';
      savings = immediateCost.minus(nextCycleCost);
    } else if (newPrice.lt(currentPrice)) {
      bestOption = 'immediate';
      reason = 'Start saving immediately with lower-tier plan';
    } else if (newPrice.gt(currentPrice) && immediateCost.gt(newPrice)) {
      bestOption = 'next_cycle';
      reason = 'Avoid double-billing by waiting for next cycle';
      savings = immediateCost.minus(nextCycleCost);
    }

    const recommendations: { bestOption: 'immediate' | 'next_cycle'; reason: string; savings?: Money } = {
      bestOption,
      reason,
      savings,
    };
    return { immediate, nextBillingCycle, recommendations };
  }

  /** What is left of the period at `effectiveDate`, or `EffectiveDateOutsidePeriod`. */
  private calculateRemainingTime(subscription: Subscription, effectiveDate: Instant) {
    const currentPeriodStart = subscription.currentPeriodStart;
    const currentPeriodEnd = subscription.currentPeriodEnd;
    const effective = effectiveDate;

    // An empty stored period (start == end) has no time to split, so no date is inside it
    if (
      !isBefore(currentPeriodStart, currentPeriodEnd) ||
      isBefore(effective, currentPeriodStart) ||
      isAfter(effective, currentPeriodEnd)
    ) {
      return EffectiveDateOutsidePeriod({
        subscriptionId: subscription.id,
        effectiveDate: effective.toString(),
        periodStart: currentPeriodStart.toString(),
        periodEnd: currentPeriodEnd.toString(),
      });
    }

    const totalPeriodMs = toMillis(currentPeriodEnd) - toMillis(currentPeriodStart);
    const remainingMs = toMillis(currentPeriodEnd) - toMillis(effective);

    const days = Math.ceil(remainingMs / (1000 * 60 * 60 * 24));
    const percentage = (remainingMs / totalPeriodMs) * 100;

    const remaining: RemainingTime = {
      days,
      percentage: Math.round(percentage * 100) / 100,
      remainingMs,
      totalPeriodMs,
    };
    return remaining;
  }

  /**
   * The part of `price` for the time left, split by `allocate`: the part left
   * and the part used always add up to the price exactly, so a credit never
   * gives back a cent more or less than was paid for the period.
   */
  private remainingShare(price: Money, remainingTime: RemainingTime): Money {
    const [remaining] = price.allocate([
      remainingTime.remainingMs,
      remainingTime.totalPeriodMs - remainingTime.remainingMs,
    ]);
    invariant(remaining !== undefined, () => '[@arki/payments] allocate returned no parts');
    return remaining;
  }

  private calculateProrationCosts(
    currentPlan: Plan,
    newPlan: Plan,
    remainingTime: RemainingTime,
    prorationBehavior: 'create_prorations' | 'none' | 'always_invoice',
  ): ProrationCosts {
    const currentPrice = planPrice(currentPlan);
    const newPrice = planPrice(newPlan);
    // `calculateProration` refused plans in two currencies, so a credit always meets a charge in one currency
    const zero = Money.zero(newPrice.currency);
    const currentPlanProrated = this.remainingShare(currentPrice, remainingTime);
    const newPlanProrated = this.remainingShare(newPrice, remainingTime);

    let unusedCredit = zero;
    let immediateCharge = zero;
    const nextInvoiceTotal = newPrice;

    switch (prorationBehavior) {
      case 'create_prorations': {
        unusedCredit = currentPlanProrated;
        immediateCharge = max(zero, newPlanProrated.minus(unusedCredit));
        break;
      }
      case 'none': {
        break;
      }
      case 'always_invoice': {
        immediateCharge = newPlanProrated;
        break;
      }
    }

    return { unusedCredit, newPlanProrated, immediateCharge, nextInvoiceTotal };
  }

  private calculateNextBillingDate(
    subscription: Subscription,
    currentPlan: Plan,
    newPlan: Plan,
    effectiveDate: Instant,
  ): Instant {
    if (newPlan.interval !== currentPlan.interval) {
      // Local-time calendar steps, as before: the working value stays a `Date` until it is returned.
      const nextBilling = toDate(effectiveDate);

      switch (newPlan.interval) {
        case 'monthly': {
          nextBilling.setMonth(nextBilling.getMonth() + (newPlan.intervalCount || 1));
          break;
        }
        case 'yearly': {
          nextBilling.setFullYear(nextBilling.getFullYear() + (newPlan.intervalCount || 1));
          break;
        }
        case 'weekly': {
          nextBilling.setDate(nextBilling.getDate() + 7 * (newPlan.intervalCount || 1));
          break;
        }
        case 'daily': {
          nextBilling.setDate(nextBilling.getDate() + (newPlan.intervalCount || 1));
          break;
        }
      }

      return fromDate(nextBilling);
    }

    return subscription.currentPeriodEnd;
  }

  /** A plain-language summary of a move to `newPlanId`, or a failure of `calculateProration`. */
  async generateProrationSummary(subscriptionId: SubscriptionId, newPlanId: PlanId, options: ProrationOptions) {
    const proration = await this.calculateProration(subscriptionId, newPlanId, options);
    if (isFailure(proration)) return proration;
    const newPrice = planPrice(proration.newPlan);

    const isUpgrade = newPrice.gt(planPrice(proration.currentPlan));
    const title = isUpgrade ? 'Plan Upgrade' : 'Plan Downgrade';

    const breakdown: {
      label: string;
      amount: Money;
      description?: string;
    }[] = [];

    if (proration.costs.unusedCredit.isPositive()) {
      breakdown.push({
        label: 'Unused credit from current plan',
        amount: proration.costs.unusedCredit.negated(),
        description: `${proration.remainingTime.days} days remaining on ${proration.currentPlan.name}`,
      });
    }

    if (proration.costs.newPlanProrated.isPositive()) {
      breakdown.push({
        label: `Prorated charge for ${proration.newPlan.name}`,
        amount: proration.costs.newPlanProrated,
        description: `${proration.remainingTime.days} days at ${formatMoney(newPrice)}/${proration.newPlan.interval}`,
      });
    }

    const totalChange = proration.costs.immediateCharge;

    let description = `Your plan will change from ${proration.currentPlan.name} to ${proration.newPlan.name}`;
    if (totalChange.isPositive()) {
      description += ` with an immediate charge of ${formatMoney(totalChange)}.`;
    } else if (totalChange.isNegative()) {
      description += ` with a credit of ${formatMoney(totalChange.abs())}.`;
    } else {
      description += ' with no immediate charge.';
    }

    return {
      title,
      description,
      breakdown,
      totalChange,
      effectiveDate: proration.effectiveDate.toString().split('T')[0]!,
    };
  }
}

export function createProrationService(paymentRepository: ProrationReads): ProrationService {
  return new ProrationService(paymentRepository);
}
