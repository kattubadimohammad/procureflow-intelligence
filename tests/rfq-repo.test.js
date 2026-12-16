import test from 'node:test';
import assert from 'node:assert/strict';
import { listRfqsForBrief, saveRfqDraft } from '../src/storage/rfq-repo.js';
import { getSyntheticSuppliers } from '../src/domain/supplier-intelligence.js';
import { getSyntheticDemoBriefs } from '../src/domain/sourcing-brief.js';

function createInMemoryRfqKvs() {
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
      const builder = {
        where(_field, condition) {
          prefix = condition?.value || '';
          return builder;
        },
        limit(n) {
          limitVal = n;
          return builder;
        },
        cursor() {
          return builder;
        },
        async getMany() {
          assert.equal(limitVal, 20);
          const results = [];
          for (const [key, value] of store.entries()) {
            if (!prefix || key.startsWith(prefix)) {
              results.push({ key, value });
            }
          }
          return { results };
        }
      };
      return builder;
    }
  };
}

test('saveRfqDraft persists, prevents duplicates on edit, and enforces human approval lifecycle in mocked KVS', async () => {
  const mockKvs = createInMemoryRfqKvs();
  const brief = getSyntheticDemoBriefs()[0]; // SB-DEMO-001
  const supplier = getSyntheticSuppliers()[0]; // SUP-001

  const completeInput = {
    quantity: '500,000',
    unitOfMeasure: 'cartons',
    requiredCertifications: 'FSC, ISO 9001',
    deliveryRequirements: 'Palletized delivery within 14 calendar days',
    targetDate: '2026-09-30',
    quotationValidityPeriod: '30 days',
    paymentTerms: 'Net 30',
    shippingTerms: 'DDP Destination',
    responseDeadline: '2026-07-15',
    buyerInstructions: 'Provide volume breaks.'
  };

  // 1. Save Draft
  const draft = await saveRfqDraft(
    { brief, supplier, rfqInput: completeInput, targetStatus: 'Draft' },
    { kvsClient: mockKvs }
  );
  assert.equal(draft.ok, true);
  assert.equal(mockKvs.store.size, 1);

  // 2. Update same (brief, supplier) to Approved for Issue with human confirmation — no duplicate
  const approved = await saveRfqDraft(
    {
      brief,
      supplier,
      rfqInput: completeInput,
      targetStatus: 'Approved for Issue',
      humanApproved: true
    },
    { kvsClient: mockKvs }
  );
  assert.equal(approved.ok, true);
  assert.equal(approved.rfq.status, 'Approved for Issue');
  assert.equal(approved.rfq.id, draft.rfq.id);
  assert.equal(mockKvs.store.size, 1);

  // 3. Mark Issued with human confirmation and verify retrieval
  const issued = await saveRfqDraft(
    {
      brief,
      supplier,
      rfqInput: completeInput,
      targetStatus: 'Issued',
      humanApproved: true
    },
    { kvsClient: mockKvs }
  );
  assert.equal(issued.ok, true);
  assert.equal(issued.rfq.status, 'Issued');
  assert.ok(issued.rfq.issuedAt);

  const listed = await listRfqsForBrief(brief.id, mockKvs);
  assert.equal(listed.length, 1);
  assert.equal(listed[0].status, 'Issued');

  // 4. Attempt to overwrite or revert Issued RFQ — must be rejected and preserve timestamps
  const overwriteAttempt = await saveRfqDraft(
    {
      brief,
      supplier,
      rfqInput: { ...completeInput, paymentTerms: 'Net 60' },
      targetStatus: 'Draft',
      humanApproved: true
    },
    { kvsClient: mockKvs }
  );
  assert.equal(overwriteAttempt.ok, false);
  assert.equal(
    overwriteAttempt.errors.status,
    'Issued RFQs are locked for audit integrity and cannot be modified.'
  );

  const afterAttempt = await listRfqsForBrief(brief.id, mockKvs);
  assert.equal(afterAttempt[0].status, 'Issued');
  assert.equal(afterAttempt[0].paymentTerms, 'Net 30');
  assert.equal(afterAttempt[0].humanApprovedAt, issued.rfq.humanApprovedAt);
  assert.equal(afterAttempt[0].issuedAt, issued.rfq.issuedAt);
});
