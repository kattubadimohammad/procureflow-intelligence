import test from 'node:test';
import assert from 'node:assert/strict';
import {
  listQuotationsForBrief,
  saveQuotation
} from '../src/storage/quotation-repo.js';
import {
  analyzeQuotations,
  recomputeQuotationsAnalysis
} from '../src/domain/quotation-analysis.js';
import { getSyntheticSuppliers } from '../src/domain/supplier-intelligence.js';
import { getSyntheticDemoBriefs } from '../src/domain/sourcing-brief.js';

function createInMemoryQuotationKvs() {
  const store = new Map();

  return {
    store,
    async get(key) {
      return store.get(key);
    },
    async set(key, value) {
      store.set(key, value);
    },
    query() {
      let prefix = '';
      let limitVal = 20;
      let cursorToken;
      const builder = {
        where(_field, condition) {
          prefix = condition?.value || condition?.values?.[0] || 'quote:';
          return builder;
        },
        limit(n) {
          limitVal = n;
          return builder;
        },
        cursor(c) {
          cursorToken = c;
          return builder;
        },
        async getMany() {
          assert.equal(limitVal, 20);
          const matching = [];
          for (const [key, value] of store.entries()) {
            if (!prefix || key.startsWith(prefix)) {
              matching.push({ key, value });
            }
          }
          // Support 2-page simulation when cursor is used
          if (!cursorToken && matching.length > 1) {
            return { results: matching.slice(0, 1), nextCursor: 'page2' };
          }
          if (cursorToken === 'page2') {
            return { results: matching.slice(1) };
          }
          return { results: matching };
        }
      };
      return builder;
    }
  };
}

test('saveQuotation persists, paginates, prevents duplicates, and leaves existing Issued RFQ untouched', async () => {
  const mockKvs = createInMemoryQuotationKvs();
  const brief = getSyntheticDemoBriefs()[1]; // SB-DEMO-002
  const sup5 = getSyntheticSuppliers().find((s) => s.id === 'SUP-005');
  const sup3 = getSyntheticSuppliers().find((s) => s.id === 'SUP-003');

  const issuedRfq = {
    id: 'RFQ-SB-DEMO-002-SUP-005',
    sourcingBriefId: 'SB-DEMO-002',
    supplierId: 'SUP-005',
    unitOfMeasure: 'kits',
    paymentTerms: 'Net 30',
    shippingTerms: 'DDP Regional Hub',
    targetDate: '2026-10-15',
    status: 'Issued',
    humanApprovedAt: '2026-12-06T12:00:00.000Z',
    issuedAt: '2026-12-06T12:05:00.000Z'
  };
  mockKvs.store.set('rfq:SB-DEMO-002:SUP-005', issuedRfq);

  const rfqSup3 = {
    ...issuedRfq,
    id: 'RFQ-SB-DEMO-002-SUP-003',
    supplierId: 'SUP-003'
  };

  // 1. Save initial quotation for SUP-005
  const first = await saveQuotation(
    {
      brief,
      rfq: issuedRfq,
      supplier: sup5,
      quotationInput: {
        currency: 'USD',
        unitPrice: 4.5,
        quantity: 25000,
        paymentTerms: 'Net 30',
        shippingTerms: 'DDP Regional Hub',
        validityDate: '2026-10-31',
        technicalCompliance: 'Compliant'
      }
    },
    { kvsClient: mockKvs }
  );
  assert.equal(first.ok, true);

  // 2. Update same (brief, rfq) — must not create duplicate
  const updated = await saveQuotation(
    {
      brief,
      rfq: issuedRfq,
      supplier: sup5,
      quotationInput: {
        currency: 'USD',
        unitPrice: 4.25,
        quantity: 25000,
        freightCost: 1500,
        paymentTerms: 'Net 30',
        shippingTerms: 'DDP Regional Hub',
        validityDate: '2026-10-31',
        technicalCompliance: 'Compliant'
      }
    },
    { kvsClient: mockKvs }
  );
  assert.equal(updated.ok, true);
  assert.equal(updated.quotation.id, first.quotation.id);

  // 3. Save second quotation (SUP-003) to exercise cursor pagination
  await saveQuotation(
    {
      brief,
      rfq: rfqSup3,
      supplier: sup3,
      quotationInput: {
        currency: 'USD',
        unitPrice: 4.4,
        quantity: 25000,
        paymentTerms: 'Net 30',
        shippingTerms: 'DDP Regional Hub',
        validityDate: '2026-10-31',
        technicalCompliance: 'Compliant'
      }
    },
    { kvsClient: mockKvs }
  );

  const listed = await listQuotationsForBrief(brief.id, mockKvs);
  assert.equal(listed.length, 2);

  // 4. Verify existing Issued RFQ and its audit timestamps were never modified
  const rfqAfter = mockKvs.store.get('rfq:SB-DEMO-002:SUP-005');
  assert.equal(rfqAfter.status, 'Issued');
  assert.equal(rfqAfter.humanApprovedAt, '2026-12-06T12:00:00.000Z');
  assert.equal(rfqAfter.issuedAt, '2026-12-06T12:05:00.000Z');
});

test('recomputeQuotationsAnalysis clears stale payment-term deviations on load without mutating KVS', async () => {
  const mockKvs = createInMemoryQuotationKvs();
  let setCalls = 0;
  const kvsWithoutWrites = {
    ...mockKvs,
    async set(key, value) {
      setCalls += 1;
      return mockKvs.set(key, value);
    }
  };

  const rfqEquivalent = {
    id: 'RFQ-SB-DEMO-002-SUP-005',
    sourcingBriefId: 'SB-DEMO-002',
    supplierId: 'SUP-005',
    unitOfMeasure: 'kits',
    paymentTerms: 'Net 30 days',
    shippingTerms: 'DDP Regional Hub',
    deliveryRequirements: 'Delivery within 21 days',
    targetDate: '2026-10-15',
    status: 'Issued'
  };
  const rfqDifferent = {
    ...rfqEquivalent,
    id: 'RFQ-SB-DEMO-002-SUP-003',
    supplierId: 'SUP-003'
  };

  // Seed legacy persisted quotations containing a stale false payment-term deviation
  const staleQuote = {
    id: 'Q-RFQ-SB-DEMO-002-SUP-005',
    sourcingBriefId: 'SB-DEMO-002',
    rfqId: 'RFQ-SB-DEMO-002-SUP-005',
    supplierId: 'SUP-005',
    supplierName: 'Vanguard Medical Packaging',
    currency: 'USD',
    unitPrice: 4.5,
    quantity: 25000,
    totalQuotedCost: 112500,
    freightCost: null,
    dutiesCost: null,
    otherCosts: null,
    leadTimeDays: null,
    paymentTerms: 'Net 30',
    shippingTerms: 'DDP Regional Hub',
    validityDate: '2026-10-31',
    technicalCompliance: 'Compliant',
    deviations: [
      'Payment terms differ from RFQ: quoted "Net 30" vs RFQ "Net 30 days".'
    ],
    riskFlags: [],
    createdAt: '2026-12-06T10:00:00.000Z',
    updatedAt: '2026-12-06T10:00:00.000Z'
  };

  const genuineDeviationQuote = {
    ...staleQuote,
    id: 'Q-RFQ-SB-DEMO-002-SUP-003',
    rfqId: 'RFQ-SB-DEMO-002-SUP-003',
    supplierId: 'SUP-003',
    supplierName: 'Apex Precision Components',
    paymentTerms: 'Net 45',
    shippingTerms: 'FOB Factory',
    deviations: [],
    riskFlags: []
  };

  const orphanQuote = {
    ...staleQuote,
    id: 'Q-RFQ-MISSING',
    rfqId: 'RFQ-DOES-NOT-EXIST',
    supplierId: 'SUP-999'
  };

  mockKvs.store.set('quote:SB-DEMO-002:RFQ-SB-DEMO-002-SUP-005', staleQuote);
  mockKvs.store.set('quote:SB-DEMO-002:RFQ-SB-DEMO-002-SUP-003', genuineDeviationQuote);
  mockKvs.store.set('quote:SB-DEMO-002:RFQ-MISSING', orphanQuote);

  const staleSnapshotBefore = structuredClone(staleQuote);

  const loadedFromKvs = await listQuotationsForBrief('SB-DEMO-002', kvsWithoutWrites);
  const refreshedQuotations = recomputeQuotationsAnalysis(loadedFromKvs, [
    rfqEquivalent,
    rfqDifferent
  ]);
  const analysis = analyzeQuotations(refreshedQuotations);

  assert.equal(setCalls, 0);
  assert.equal(analysis.currenciesPresent[0], 'USD');

  const loadedSup5 = refreshedQuotations.find((q) => q.supplierId === 'SUP-005');
  assert.ok(loadedSup5);
  // Stale false payment-terms deviation is cleared
  assert.equal(loadedSup5.deviations.length, 0);
  // Missing landed-cost and lead-time warnings are recomputed
  assert.equal(
    loadedSup5.riskFlags.some((f) => f.includes('Freight (Not Provided)')),
    true
  );
  assert.equal(
    loadedSup5.riskFlags.some((f) => f.includes('Duties (Not Provided)')),
    true
  );
  assert.equal(
    loadedSup5.riskFlags.some((f) => f.includes('Other Costs (Not Provided)')),
    true
  );
  // Original quotation fields, IDs, and timestamps remain unchanged
  assert.equal(loadedSup5.paymentTerms, 'Net 30');
  assert.equal(loadedSup5.id, 'Q-RFQ-SB-DEMO-002-SUP-005');
  assert.equal(loadedSup5.createdAt, '2026-12-06T10:00:00.000Z');
  assert.equal(loadedSup5.updatedAt, '2026-12-06T10:00:00.000Z');

  // Genuine deviations remain
  const loadedSup3 = refreshedQuotations.find((q) => q.supplierId === 'SUP-003');
  assert.ok(loadedSup3);
  assert.equal(
    loadedSup3.deviations.some((d) => d.includes('Payment terms differ from RFQ')),
    true
  );
  assert.equal(
    loadedSup3.deviations.some((d) => d.includes('Shipping terms differ from RFQ')),
    true
  );

  // Missing linked RFQ handled safely without crashing
  const loadedOrphan = refreshedQuotations.find((q) => q.rfqId === 'RFQ-DOES-NOT-EXIST');
  assert.ok(loadedOrphan);
  assert.equal(Array.isArray(loadedOrphan.deviations), true);
  assert.equal(Array.isArray(loadedOrphan.riskFlags), true);

  // Stored KVS record was not mutated or rewritten
  assert.deepEqual(
    mockKvs.store.get('quote:SB-DEMO-002:RFQ-SB-DEMO-002-SUP-005'),
    staleSnapshotBefore
  );
});
