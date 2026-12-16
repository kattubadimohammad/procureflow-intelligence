import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeQuotations,
  buildQuotationRecord,
  calculateQuotationTotals,
  normalizePaymentTerms
} from '../src/domain/quotation-analysis.js';
import { getSyntheticSuppliers } from '../src/domain/supplier-intelligence.js';
import { getSyntheticDemoBriefs } from '../src/domain/sourcing-brief.js';

const SAMPLE_RFQ = {
  id: 'RFQ-SB-DEMO-002-SUP-005',
  sourcingBriefId: 'SB-DEMO-002',
  supplierId: 'SUP-005',
  unitOfMeasure: 'kits',
  deliveryRequirements: 'Palletized delivery within 14 calendar days',
  targetDate: '2026-10-15',
  paymentTerms: 'Net 30',
  shippingTerms: 'DDP Regional Hub',
  status: 'Issued',
  humanApprovedAt: '2026-12-06T12:00:00.000Z',
  issuedAt: '2026-12-06T12:05:00.000Z'
};

test('calculateQuotationTotals computes extendedPrice and totalQuotedCost deterministically', () => {
  const withExtras = calculateQuotationTotals({
    unitPrice: 4.5,
    quantity: 25000,
    freightCost: 1800,
    dutiesCost: 450,
    otherCosts: 150
  });
  assert.equal(withExtras.extendedPrice, 112500);
  assert.equal(withExtras.totalQuotedCost, 114900);
  assert.match(withExtras.formula, /Freight \(1800\)/);

  const withoutExtras = calculateQuotationTotals({
    unitPrice: 4.5,
    quantity: 25000,
    freightCost: null,
    dutiesCost: null,
    otherCosts: null
  });
  assert.equal(withoutExtras.extendedPrice, 112500);
  assert.equal(withoutExtras.totalQuotedCost, 112500);
});

test('buildQuotationRecord preserves null optional costs, detects RFQ deviations, and flags risks', () => {
  const brief = getSyntheticDemoBriefs()[1]; // SB-DEMO-002
  const supplier = getSyntheticSuppliers().find((s) => s.id === 'SUP-005');

  const res = buildQuotationRecord({
    brief,
    rfq: SAMPLE_RFQ,
    supplier,
    quotationInput: {
      currency: 'usd',
      unitPrice: 4.5,
      quantity: 25000,
      freightCost: '',
      dutiesCost: '',
      otherCosts: '',
      leadTimeDays: 18,
      paymentTerms: 'Net 15',
      shippingTerms: 'EXW Pune',
      validityDate: '2026-10-01',
      technicalCompliance: 'Compliant with Exceptions',
      complianceNotes: 'Needs 18 days lead time.'
    }
  });

  assert.equal(res.ok, true);
  assert.equal(res.quotation.currency, 'USD');
  assert.equal(res.quotation.freightCost, null);
  assert.equal(res.quotation.dutiesCost, null);
  assert.equal(res.quotation.otherCosts, null);
  assert.equal(res.quotation.approvalState, 'Pending Module 6 Human Selection');

  // Verify RFQ deviations & risk flags
  assert.ok(res.quotation.deviations.some((d) => d.includes('Payment terms differ')));
  assert.ok(res.quotation.deviations.some((d) => d.includes('Shipping terms differ')));
  assert.ok(res.quotation.deviations.some((d) => d.includes('exceeds RFQ delivery requirement')));
  assert.ok(res.quotation.deviations.some((d) => d.includes('Compliant with Exceptions')));
  assert.ok(res.quotation.riskFlags.some((r) => r.includes('Freight (Not Provided)')));
  assert.ok(res.quotation.riskFlags.some((r) => r.includes('expires before')));
});

test('buildQuotationRecord rejects missing mandatory fields, invalid numbers, invalid dates, and mismatched RFQ', () => {
  const brief = getSyntheticDemoBriefs()[1];
  const supplier = getSyntheticSuppliers().find((s) => s.id === 'SUP-005');

  const res = buildQuotationRecord({
    brief,
    rfq: { ...SAMPLE_RFQ, sourcingBriefId: 'OTHER-BRIEF' },
    supplier,
    quotationInput: {
      currency: 'US',
      unitPrice: 0,
      quantity: -10,
      freightCost: -5,
      validityDate: '2026-02-30',
      paymentTerms: '',
      shippingTerms: '',
      technicalCompliance: 'Unknown'
    }
  });

  assert.equal(res.ok, false);
  assert.ok(res.errors.rfq);
  assert.ok(res.errors.currency);
  assert.ok(res.errors.unitPrice);
  assert.ok(res.errors.quantity);
  assert.ok(res.errors.freightCost);
  assert.ok(res.errors.validityDate);
  assert.ok(res.errors.paymentTerms);
  assert.ok(res.errors.shippingTerms);
  assert.ok(res.errors.technicalCompliance);
});

test('analyzeQuotations computes per-currency variance and blocks cross-currency comparison', () => {
  const sameCurrency = analyzeQuotations([
    {
      id: 'Q1',
      supplierId: 'SUP-003',
      supplierName: 'BlueRiver',
      currency: 'USD',
      totalQuotedCost: 100000
    },
    {
      id: 'Q2',
      supplierId: 'SUP-005',
      supplierName: 'Apex',
      currency: 'USD',
      totalQuotedCost: 115000
    }
  ]);

  assert.equal(sameCurrency.hasMixedCurrencies, false);
  assert.equal(sameCurrency.currencySummaries.length, 1);
  assert.equal(sameCurrency.currencySummaries[0].lowestSupplierId, 'SUP-003');
  assert.equal(sameCurrency.currencySummaries[0].spreadAmount, 15000);
  assert.equal(sameCurrency.currencySummaries[0].spreadPct, 15);

  const mixedCurrency = analyzeQuotations([
    {
      id: 'Q1',
      supplierId: 'SUP-003',
      supplierName: 'BlueRiver',
      currency: 'USD',
      totalQuotedCost: 100000
    },
    {
      id: 'Q2',
      supplierId: 'SUP-005',
      supplierName: 'Apex',
      currency: 'INR',
      totalQuotedCost: 8500000
    }
  ]);

  assert.equal(mixedCurrency.hasMixedCurrencies, true);
  assert.deepEqual(mixedCurrency.currenciesPresent, ['INR', 'USD']);
  assert.equal(mixedCurrency.currencySummaries.length, 2);
  assert.match(mixedCurrency.explanation, /Mixed currencies detected/i);
  assert.match(mixedCurrency.explanation, /blocked without a documented exchange rate/i);
});

test('payment terms normalization treats Net 30 and Net 30 days as equivalent while flagging genuinely different terms', () => {
  assert.equal(normalizePaymentTerms('Net 30 days'), 'net 30');
  assert.equal(normalizePaymentTerms('  net-30.  '), 'net 30');
  assert.equal(normalizePaymentTerms('N30'), 'net 30');
  assert.notEqual(normalizePaymentTerms('Net 30 days'), normalizePaymentTerms('Net 45 days'));

  const brief = getSyntheticDemoBriefs()[1]; // SB-DEMO-002
  const supplier = getSyntheticSuppliers().find((s) => s.id === 'SUP-005');
  const rfqWithNet30Days = {
    ...SAMPLE_RFQ,
    paymentTerms: 'Net 30 days'
  };

  // Equivalent: "Net 30" vs "Net 30 days" -> NO payment-term deviation, original value preserved
  const equivalentRes = buildQuotationRecord({
    brief,
    rfq: rfqWithNet30Days,
    supplier,
    quotationInput: {
      currency: 'USD',
      unitPrice: 4.5,
      quantity: 25000,
      freightCost: 500,
      dutiesCost: 0,
      otherCosts: 0,
      leadTimeDays: 14,
      paymentTerms: 'Net 30',
      shippingTerms: 'DDP Regional Hub',
      validityDate: '2026-10-31',
      technicalCompliance: 'Compliant'
    }
  });
  assert.equal(equivalentRes.ok, true);
  assert.equal(equivalentRes.quotation.paymentTerms, 'Net 30');
  assert.equal(
    equivalentRes.quotation.deviations.some((d) => d.includes('Payment terms differ')),
    false
  );

  // Genuinely different: "Net 45" vs "Net 30 days" -> MUST flag deviation
  const differentRes = buildQuotationRecord({
    brief,
    rfq: rfqWithNet30Days,
    supplier,
    quotationInput: {
      currency: 'USD',
      unitPrice: 4.5,
      quantity: 25000,
      paymentTerms: 'Net 45',
      shippingTerms: 'DDP Regional Hub',
      validityDate: '2026-10-31',
      technicalCompliance: 'Compliant'
    }
  });
  assert.equal(differentRes.ok, true);
  assert.equal(differentRes.quotation.paymentTerms, 'Net 45');
  assert.ok(
    differentRes.quotation.deviations.some((d) => d.includes('Payment terms differ'))
  );
});
