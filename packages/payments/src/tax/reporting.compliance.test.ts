// Fixture setup needs scalar IDs; stop before the scenario if entropy is unavailable.
/**
 * Tax compliance reports, exports, audit trail and checks: from stored data
 *
 * These used to answer fixed numbers (50,000 USD of sales, a 2024-01-15 CSV row,
 * "registered in the US" always true, an audit entry that only logged). Each
 * test here stores real rows and reads them back through the real repositories
 * on PGlite.
 */
import type { PGlite } from '@electric-sql/pglite';
import { defineRelations } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { instant } from '@arki/date';
import { FAILURE_ERROR_CODES, InvalidInput, orThrow } from '@arki/failure';

import type { PaymentId } from '../core/types.js';
import { createCustomerId } from '../core/primitives.js';
import { PaymentRepository } from '../core/repository.js';
import { runnerOn } from '../service-test-support.js';
import { adminId, core, customerId, openDb, rejectionOf, schema, typed, userId } from '../test-support.js';
import { createTaxReportingService } from './reporting.js';
import { createTaxRepositories } from './repository.js';
import { createTaxTables } from './tables.js';

const tax = createTaxTables({ schema });
const otherCustomerId = orThrow(createCustomerId());

const relations = defineRelations(
  { plans: core.plans, customers: core.customers, subscriptions: core.subscriptions, payments: core.payments },
  r => ({
    subscriptions: {
      plan: r.one.plans({ from: r.subscriptions.planId, to: r.plans.id }),
      customer: r.one.customers({ from: r.subscriptions.customerId, to: r.customers.id }),
    },
    payments: {
      subscription: r.one.subscriptions({ from: r.payments.subscriptionId, to: r.subscriptions.id }),
      customer: r.one.customers({ from: r.payments.customerId, to: r.customers.id }),
    },
  }),
);

const year = 2033;
const period = {
  year,
  startDate: instant(`${year}-01-01T00:00:00Z`),
  endDate: instant(`${year}-12-31T23:59:59Z`),
};

let client: PGlite;
let writes: ReturnType<typeof typed.core.writes>;
let reporting: ReturnType<typeof createTaxReportingService>;
let repos: ReturnType<typeof createTaxRepositories>;
let counter = 0;

async function payment(options: { customer?: typeof customerId; amount: string; description?: string }): Promise<PaymentId> {
  counter += 1;
  const customer = options.customer ?? customerId;
  const created = await orThrow(
    writes.initiatePayment({
      userId: customer === customerId ? userId : adminId,
      customerId: customer,
      providerPaymentId: `pi_cmp_${counter}`,
      amount: { amount: options.amount, currency: 'EUR' },
      description: options.description,
    }),
  );
  await orThrow(writes.completePayment({ paymentId: created.id }));

  return created.id;
}

beforeAll(async () => {
  const opened = await openDb({
    ...tax.enums,
    taxJurisdictions: tax.taxJurisdictions,
    taxExemptions: tax.taxExemptions,
    taxConfigurations: tax.taxConfigurations,
    taxRecords: tax.taxRecords,
    taxAuditEntries: tax.taxAuditEntries,
  });
  client = opened.client;
  writes = typed.core.writes(runnerOn(opened.db));
  await opened.db
    .insert(core.customers)
    .values({ id: otherCustomerId, userId: adminId, providerCustomerId: 'cus_o', email: 'o@example.com' });

  const db = drizzle({ client, relations });
  repos = createTaxRepositories(db, tax);
  reporting = createTaxReportingService({ payments: new PaymentRepository(db, core), ...repos });
});

afterAll(async () => {
  await client.close();
});

/** Payments are created now, so the report period is the current year; records are dated in it too. */
function thisYearPeriod() {
  const y = new Date().getUTCFullYear();

  return { year: y, startDate: instant(`${y}-01-01T00:00:00Z`), endDate: instant(`${y + 1}-01-01T00:00:00Z`) };
}

describe('compliance report and export from stored data', () => {
  let taxed: PaymentId;

  beforeAll(async () => {
    taxed = await payment({ customer: customerId, amount: '119', description: 'He said "hi", ok\nsecond line' });
    await payment({ customer: otherCustomerId, amount: '50', description: '=HYPERLINK("http://evil")' });
    await payment({ customer: customerId, amount: '10', description: 'Fish & <chips>\u{7}' });
    orThrow(await repos.records.recordMany([
      { reference: 'o1', type: 'sale', jurisdiction: 'Germany', rate: '19', taxAmountMinor: 1900, currency: 'EUR', customerId, paymentId: taxed },
    ]));
    orThrow(await repos.exemptions.createExemption({
      type: 'customer',
      status: 'active',
      customerId: otherCustomerId,
      exemptionCode: 'NONPROFIT',
      reason: 'Charity, "registered"',
      validFrom: instant('2020-01-01T00:00:00Z'),
    }));
  });

  it('adds up real payments and tax: sales, tax collected, exempt sales, counts and categories', async () => {
    const report = orThrow(await reporting.generateComplianceReport({ reportType: 'vat', period: thisYearPeriod() }));

    expect(report.totalSales.map(t => t.toJSON())).toEqual([{ amount: '179.00', currency: 'EUR' }]);
    expect(report.totalTaxCollected.map(t => t.toJSON())).toEqual([{ amount: '19.00', currency: 'EUR' }]);
    expect(report.exemptSales.map(t => t.toJSON())).toEqual([{ amount: '50.00', currency: 'EUR' }]);
    expect(report.transactions).toBe(3);
    expect(report.summary.taxableTransactions).toBe(1);
    expect(report.summary.exemptTransactions).toBe(1);
    // 19 tax on 100 before tax
    expect(report.summary.averageTaxRate).toBeCloseTo(0.19, 10);
    expect(report.summary.topTaxCategories.map(c => [c.category, c.sales.toDecimalString(), c.tax.toDecimalString()])).toEqual([
      ['One-time payments', '179.00', '19.00'],
    ]);
  });

  it('limits the report to one jurisdiction, in any case', async () => {
    const report = orThrow(await reporting.generateComplianceReport({ reportType: 'vat', period: thisYearPeriod(), jurisdiction: 'germany' }));

    expect(report.transactions).toBe(1);
    expect(report.totalSales.map(t => t.toDecimalString())).toEqual(['119.00']);
    expect(report.jurisdiction).toBe('germany');
  });

  it('is empty for a period without sales, not a made-up 50,000', async () => {
    const report = orThrow(await reporting.generateComplianceReport({ reportType: 'vat', period }));

    expect(report.transactions).toBe(0);
    expect(report.totalSales).toEqual([]);
    expect(report.summary.averageTaxRate).toBe(0);
  });

  // Postgres refuses a time past the year 9999 as a parameter (raw 22009): the stated precondition fails first
  it('fails as an invariant for a period past the year 9999, before the first query', async () => {
    const beyond = { year: 2100, startDate: instant('2100-01-01T00:00:00Z'), endDate: instant('+010000-01-01T00:00:00Z') };

    expect(await rejectionOf(reporting.generateComplianceReport({ reportType: 'vat', period: beyond }))).toMatchObject({
      code: FAILURE_ERROR_CODES.invariant,
    });
    expect(await rejectionOf(reporting.exportTaxData({ format: 'json', period: beyond }))).toMatchObject({
      code: FAILURE_ERROR_CODES.invariant,
    });
  });

  it('exports CSV that a parser reads back: quotes, commas and line breaks quoted, formulas defused', async () => {
    const { data, filename } = orThrow(await reporting.exportTaxData({ format: 'csv', period: thisYearPeriod(), includeExemptions: true }));

    expect(filename).toBe(`tax_export_${thisYearPeriod().year}.csv`);
    expect(data).not.toContain('2024-01-15');
    expect(data).toContain(`"He said ""hi"", ok\nsecond line"`);
    // The formula is neutralised and, holding quotes, still a single quoted field
    expect(data).toContain(`"'=HYPERLINK(""http://evil"")"`);
    expect(data.split('\r\n')[0]).toBe('record_type,id,date,customer_id,type,currency,amount,tax,exempt,description');
    expect(data).toContain('exemption,');
    expect(data).toContain('"Charity, ""registered"""');
    expect(data).toContain(',EUR,119.00,19.00,false,');
  });

  it('exports XML with text escaped and characters XML cannot hold dropped', async () => {
    const { data } = orThrow(await reporting.exportTaxData({ format: 'xml', period: thisYearPeriod() }));

    expect(data).toContain('<description>Fish &amp; &lt;chips&gt;</description>');
    expect(data).not.toContain('\u{7}');
    expect(data).toContain('<description>He said &quot;hi&quot;, ok\nsecond line</description>');
    expect(data).not.toContain('<exemptions>');
    expect(data.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
  });

  it('exports JSON with the same rows', async () => {
    const { data } = orThrow(await reporting.exportTaxData({ format: 'json', period: thisYearPeriod() }));
    const parsed: { transactions: { amount: { amount: string }; tax: { amount: string } }[] } = JSON.parse(data);

    expect(parsed.transactions.map(t => [t.amount.amount, t.tax.amount]).toSorted()).toEqual([
      ['10.00', '0.00'],
      ['119.00', '19.00'],
      ['50.00', '0.00'],
    ]);
  });
});

describe('audit trail', () => {
  it('stores the entry, and reads it back with the id and time the database gave', async () => {
    const created = orThrow(await reporting.createAuditEntry({
      action: 'exempt',
      entity: 'exemption',
      entityId: 'txe_1',
      details: { reason: 'certificate checked', userId: 'usr_admin', metadata: { certificate: 'CERT-1' } },
    }));
    orThrow(await reporting.createAuditEntry({ action: 'report', entity: 'customer', entityId: 'cust_x', details: {} }));

    const trail = await reporting.getAuditTrail('exemption', 'txe_1');

    expect(created.id).toMatch(/^txa_/);
    expect(trail).toEqual([created]);
    expect(trail[0]?.details.metadata).toEqual({ certificate: 'CERT-1' });
  });
});

describe('compliance status and deadlines', () => {
  const config = async (registrations: { country: string; type: string; number: string; status: 'active' | 'inactive' | 'pending' }[]) =>
    orThrow(await repos.configurations.createConfiguration({
      name: `config ${registrations.length}`,
      status: 'active',
      isDefault: true,
      businessDetails: {
        businessName: 'Acme',
        address: { line1: 'x', city: 'x', state: 'x', country: 'US', postalCode: '1' },
        registrations,
      },
    }));

  it('is compliant when nothing requires registration', async () => {
    expect(await reporting.validateComplianceStatus()).toEqual({ status: 'compliant', issues: [] });
  });

  it('is non-compliant when a jurisdiction requires registration and none is stored, then follows the registration', async () => {
    orThrow(await repos.jurisdictions.createJurisdiction({
      name: 'Germany',
      code: 'DE',
      type: 'country',
      countryCode: 'DE',
      registrationRequired: true,
      filingFrequency: 'quarterly',
    }));

    const missing = await reporting.validateComplianceStatus();
    expect(missing.status).toBe('non_compliant');
    expect(missing.issues).toEqual([
      expect.objectContaining({ type: 'missing_registration', jurisdiction: 'DE', severity: 'critical' }),
    ]);

    const pending = await config([{ country: 'DE', type: 'vat', number: 'DE123456789', status: 'pending' }]);
    const compliance = await reporting.validateComplianceStatus();
    expect(compliance.status).toBe('warning');

    orThrow(await repos.configurations.updateConfiguration(pending.id, {
      businessDetails: {
        businessName: 'Acme',
        address: { line1: 'x', city: 'x', state: 'x', country: 'US', postalCode: '1' },
        registrations: [{ country: 'DE', type: 'vat', number: 'DE123456789', status: 'active' }],
      },
    }));
    expect(await reporting.validateComplianceStatus()).toEqual({ status: 'compliant', issues: [] });
  });

  it('lists the next filing deadline of a registered jurisdiction: the end of the month after the quarter closes', async () => {
    const deadlines = await reporting.getUpcomingDeadlines(instant('2033-10-14T00:00:00Z'));

    expect(deadlines).toHaveLength(1);
    expect(deadlines[0]).toMatchObject({ jurisdiction: 'Germany', type: 'Quarterly filing', priority: 'medium' });
    // Q3 closed on 30 September; the deadline is 31 October
    expect(deadlines[0]?.deadline.toString()).toBe('2033-10-31T23:59:59.999Z');
    const next = await reporting.getUpcomingDeadlines(instant('2033-11-01T00:00:00Z'));
    expect(next[0]?.deadline.toString()).toBe('2034-01-31T23:59:59.999Z');
  });

  // The frequency is free text in the jurisdiction row: an Object.prototype name once made the loop run forever
  it('skips a jurisdiction whose filing frequency is named like an object member', async () => {
    orThrow(await repos.jurisdictions.createJurisdiction({
      name: 'Germany (odd row)',
      code: 'DE-X',
      type: 'country',
      countryCode: 'DE',
      registrationRequired: true,
      filingFrequency: 'constructor',
    }));

    const deadlines = await reporting.getUpcomingDeadlines(instant('2033-10-14T00:00:00Z'));
    expect(deadlines.map(deadline => deadline.jurisdiction)).toEqual(['Germany']);
  }, 10_000);
});

describe('an export format outside csv, json and xml', () => {
  it('is refused as schema.invalid_input before any query', async () => {
    for (const format of ['a\u0000b', '\u{D800}', 'x'.repeat(300), 'pdf']) {
      // @ts-expect-error a hostile format: the type only lets the three formats in
      expect(await reporting.exportTaxData({ format, period })).toMatchObject({ code: InvalidInput.code });
    }
  });
});

describe('audit entries the table cannot store', () => {
  /** An array nested `levels` deep around one string. */
  function nested(levels: number): unknown {
    let tree: unknown = 'leaf';
    for (let level = 0; level < levels; level++) tree = [tree];
    return tree;
  }

  // The depth check skipped `toJSON`, which `JSON.stringify` follows: 101 levels were stored, 200,000 overflowed the stack
  it('measure what toJSON returns: too deep is schema.invalid_input, a throwing toJSON keeps schema.async_required', async () => {
    const entry = { action: 'report' as const, entity: 'customer' as const, entityId: 'cust_audit_json' };
    const deepAs = (levels: number) => ({ metadata: { toJSON: () => nested(levels) } });

    expect(await reporting.createAuditEntry({ ...entry, details: deepAs(101) })).toMatchObject({ code: 'schema.invalid_input' });
    expect(await reporting.createAuditEntry({ ...entry, details: deepAs(200_000) })).toMatchObject({ code: 'schema.invalid_input' });
    const refusing = { metadata: { toJSON: () => { throw new Error('no JSON for this value'); } } };
    expect(await reporting.createAuditEntry({ ...entry, details: refusing })).toMatchObject({ code: 'schema.async_required' });
    expect(await reporting.getAuditTrail('customer', 'cust_audit_json')).toEqual([]);

    // 98 levels under `details` and `metadata` is 99 in all, within the cap: stored as `toJSON` wrote it
    const stored = orThrow(await reporting.createAuditEntry({ ...entry, details: deepAs(98) }));
    expect(stored.details.metadata).toEqual(nested(98));
  });

  // An entityId over 255, U+0000 or a bigint in details used to reach Postgres (22001, 22P05) or throw from the driver
  it('return schema.invalid_input and store nothing; an id already used returns payments.tax_row_exists', async () => {
    const entry = { action: 'report' as const, entity: 'customer' as const, entityId: 'cust_audit', details: {} };

    expect(await reporting.createAuditEntry({ ...entry, entityId: 'x'.repeat(256) })).toMatchObject({ code: InvalidInput.code });
    expect(await reporting.createAuditEntry({ ...entry, details: { reason: 'a\u0000b' } })).toMatchObject({ code: InvalidInput.code });
    expect(await reporting.createAuditEntry({ ...entry, details: { metadata: { count: 1n } } })).toMatchObject({ code: InvalidInput.code });
    // A lone surrogate is refused by the jsonb column (raw 22P02)
    expect(await reporting.createAuditEntry({ ...entry, details: { reason: 'a\u{D800}' } })).toMatchObject({ code: InvalidInput.code });
    expect(await repos.audit.record({ ...entry, id: 'txa_a\u0000b' })).toMatchObject({ code: InvalidInput.code });
    // An action or entity outside the lists (or over the column's 20 characters) used to reach Postgres as a raw 22001, 22021 or 22P02
    for (const hostile of ['a\u0000b', 'x'.repeat(300), 'nope']) {
      // @ts-expect-error a hostile action: the type only lets the five actions in
      expect(await reporting.createAuditEntry({ ...entry, action: hostile })).toMatchObject({ code: InvalidInput.code });
      // @ts-expect-error a hostile entity: the type only lets the four entities in
      expect(await reporting.createAuditEntry({ ...entry, entity: hostile })).toMatchObject({ code: InvalidInput.code });
      // @ts-expect-error a hostile entity: no entry can hold it, so the trail is empty
      expect(await reporting.getAuditTrail(hostile, 'cust_audit')).toEqual([]);
    }
    expect(await reporting.getAuditTrail('customer', 'cust_audit')).toEqual([]);

    const stored = orThrow(await repos.audit.record(entry));
    expect(await repos.audit.record({ ...entry, id: stored.id })).toMatchObject({
      code: 'payments.tax_row_exists',
      data: { kind: 'audit_entry', id: stored.id },
    });
    expect(await reporting.getAuditTrail('customer', 'a\u0000b')).toEqual([]);
  });
});

describe('deadlines near the last date a Date holds', () => {
  // Date.UTC is NaN past +275760-09-13, so no candidate reached asOf and the loop never ended
  it('leaves out a deadline no date can hold, and returns', async () => {
    expect(await reporting.getUpcomingDeadlines(instant('+275760-09-01T00:00:00Z'))).toEqual([]);
  }, 10_000);
});

describe('getCustomerTaxSummary for a year the contract would refuse', () => {
  it('fails as an invariant before anything is read', async () => {
    const error = await rejectionOf(reporting.getCustomerTaxSummary(customerId, Number.NaN));

    expect(error).toMatchObject({ code: FAILURE_ERROR_CODES.invariant });
    // A fractional year used to pass and be read as the year below it
    expect(await rejectionOf(reporting.getCustomerTaxSummary(customerId, 2024.5))).toMatchObject({ code: FAILURE_ERROR_CODES.invariant });
  });
});

describe('the average tax rate', () => {
  // tax / (amount - tax) divided by zero for a payment whose tax was all of its amount, so the mean was Infinity
  it('leaves out a payment whose tax equals its amount, and averages the others', async () => {
    const allTax = await payment({ amount: '10' });
    const tenth = await payment({ amount: '11' });
    orThrow(await repos.records.recordMany([
      { reference: 'o_all', type: 'sale', jurisdiction: 'Taxonly', rate: '100', taxAmountMinor: 1000, currency: 'EUR', customerId, paymentId: allTax },
      { reference: 'o_tenth', type: 'sale', jurisdiction: 'Taxonly', rate: '10', taxAmountMinor: 100, currency: 'EUR', customerId, paymentId: tenth },
    ]));

    const report = orThrow(await reporting.generateComplianceReport({ reportType: 'vat', period: thisYearPeriod(), jurisdiction: 'taxonly' }));

    expect(report.summary.taxableTransactions).toBe(2);
    expect(report.summary.averageTaxRate).toBeCloseTo(0.1, 10);
  });
});

describe('tax records that add up past 2^53 minor units', () => {
  // The sums came back through `Number`, and `Money.fromMinor` of an unsafe number threw a raw NumericRangeError
  it('are reported exactly by the compliance report and the export', async () => {
    const paid = await payment({ amount: '10' });
    const row = { type: 'sale' as const, jurisdiction: 'Hugeland', rate: '1', taxAmountMinor: Number.MAX_SAFE_INTEGER, currency: 'EUR', customerId, paymentId: paid };
    orThrow(await repos.records.recordMany([{ ...row, reference: 'o_huge_1' }, { ...row, reference: 'o_huge_2' }]));

    const report = orThrow(await reporting.generateComplianceReport({ reportType: 'vat', period: thisYearPeriod(), jurisdiction: 'hugeland' }));
    expect(report.totalTaxCollected.map(total => total.toJSON())).toEqual([{ amount: '180143985094819.82', currency: 'EUR' }]);
    // Tax above the amount leaves no taxable base: no rate
    expect(report.summary.averageTaxRate).toBe(0);
    const exported = orThrow(await reporting.exportTaxData({ format: 'csv', period: thisYearPeriod() }));
    expect(exported.data).toContain('180143985094819.82');
  });
});

// Last: the record below would change every report of the year
describe('a tax record in another currency than its payment', () => {
  // createTaxTransaction does not know the payment's currency, so the public API can store one; the sum used to throw CurrencyMismatchError
  it('is refused as payments.stored_tax_invalid by the report and the export, never a wrong total', async () => {
    const eurPayment = await payment({ amount: '20' });
    orThrow(await repos.records.recordMany([
      { reference: 'o_usd', type: 'sale', jurisdiction: 'Germany', rate: '19', taxAmountMinor: 380, currency: 'USD', customerId, paymentId: eurPayment },
    ]));
    const otherCurrency = {
      code: 'payments.stored_tax_invalid',
      data: { paymentId: eurPayment, problem: 'other_currency', paymentCurrency: 'EUR', taxCurrency: 'USD' },
    };

    expect(await reporting.generateComplianceReport({ reportType: 'vat', period: thisYearPeriod() })).toMatchObject(otherCurrency);
    expect(await reporting.exportTaxData({ format: 'json', period: thisYearPeriod() })).toMatchObject(otherCurrency);
  });
});
