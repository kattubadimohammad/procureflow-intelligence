import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRfqRecord,
  formatRfqDocumentText,
  validateRfqFields,
  validateRfqTransition
} from '../src/domain/rfq-generation.js';
import { getSyntheticSuppliers } from '../src/domain/supplier-intelligence.js';
import { getSyntheticDemoBriefs } from '../src/domain/sourcing-brief.js';

const COMPLETE_COMMERCIAL_INPUT = {
  quantity: '500,000',
  unitOfMeasure: 'cartons',
  requiredCertifications: 'FSC, ISO 9001',
  deliveryRequirements: 'Palletized delivery within 14 calendar days of PO',
  targetDate: '2026-09-30',
  quotationValidityPeriod: '30 days',
  paymentTerms: 'Net 30',
  shippingTerms: 'DDP Regional Fulfillment Center',
  responseDeadline: '2026-07-15',
  buyerInstructions: 'Include unit pricing tiers for 100k and 500k.'
};

test('buildRfqRecord generates supplier-specific RFQ for eligible supplier and marks missing fields as Buyer Input Required in preview', () => {
  const brief = getSyntheticDemoBriefs()[0]; // SB-DEMO-001
  const supplier = getSyntheticSuppliers()[0]; // SUP-001 Northstar Packaging Co.

  const res = buildRfqRecord({
    brief,
    supplier,
    rfqInput: {},
    targetStatus: 'Draft'
  });

  assert.equal(res.ok, true);
  assert.equal(res.rfq.id, 'RFQ-SB-DEMO-001-SUP-001');
  assert.equal(res.rfq.status, 'Draft');
  assert.ok(res.missingLabels.includes('Payment Terms'));
  assert.ok(res.missingLabels.includes('Shipping & Delivery Terms'));

  const preview = formatRfqDocumentText(res.rfq);
  assert.match(preview, /Buyer Input Required/);
  assert.match(preview, /Synthetic Demo Document/);
});

test('buildRfqRecord blocks ineligible supplier from receiving an RFQ draft', () => {
  const northstarPackaging = getSyntheticSuppliers()[0]; // SUP-001 Packaging Materials
  const safetyBrief = {
    id: 'SB-SAFETY-001',
    title: 'Warehouse Safety Supplies – Q1 Replenishment',
    businessNeed: 'Supply PPE and safety gear.',
    scope: 'Safety vests and hard hats in United States.',
    requirements: ['ISO 9001', 'Delivery within 14 days'],
    targetDate: '2026-09-30'
  };

  const res = buildRfqRecord({
    brief: safetyBrief,
    supplier: northstarPackaging,
    rfqInput: COMPLETE_COMMERCIAL_INPUT,
    targetStatus: 'Draft'
  });

  assert.equal(res.ok, false);
  assert.match(res.errors.eligibility, /ineligible/i);
});

test('buildRfqRecord prevents finalization when mandatory commercial or delivery fields are missing', () => {
  const brief = getSyntheticDemoBriefs()[0];
  const supplier = getSyntheticSuppliers()[0];

  const res = buildRfqRecord({
    brief,
    supplier,
    rfqInput: { quantity: '500,000', unitOfMeasure: 'cartons' },
    targetStatus: 'Ready for Review'
  });

  assert.equal(res.ok, false);
  assert.match(res.errors.status, /missing/i);
  assert.ok(res.missingLabels.includes('Payment Terms'));
});

test('validateRfqTransition enforces human approval and Draft -> Ready for Review -> Approved for Issue -> Issued lifecycle', () => {
  const noApproval = validateRfqTransition('Ready for Review', 'Approved for Issue', false);
  assert.equal(noApproval.ok, false);
  assert.match(noApproval.error, /human approval/i);

  const skipStep = validateRfqTransition('Draft', 'Issued', true);
  assert.equal(skipStep.ok, false);
  assert.match(skipStep.error, /Approved for Issue/);

  const approved = validateRfqTransition('Ready for Review', 'Approved for Issue', true);
  assert.equal(approved.ok, true);

  const issued = validateRfqTransition('Approved for Issue', 'Issued', true);
  assert.equal(issued.ok, true);
});

test('validateRfqFields enforces responseDeadline <= targetDate and valid YYYY-MM-DD date formats', () => {
  const before = validateRfqFields({
    ...COMPLETE_COMMERCIAL_INPUT,
    targetDate: '2026-09-30',
    responseDeadline: '2026-09-15'
  });
  assert.equal(Object.keys(before.errors).length, 0);

  const equal = validateRfqFields({
    ...COMPLETE_COMMERCIAL_INPUT,
    targetDate: '2026-09-30',
    responseDeadline: '2026-09-30'
  });
  assert.equal(Object.keys(equal.errors).length, 0);

  const after = validateRfqFields({
    ...COMPLETE_COMMERCIAL_INPUT,
    targetDate: '2026-09-30',
    responseDeadline: '2026-10-05'
  });
  assert.match(after.errors.responseDeadline, /on or before the Target Date/i);
  assert.ok(after.missingLabels.length > 0);

  const invalidFormat = validateRfqFields({
    ...COMPLETE_COMMERCIAL_INPUT,
    targetDate: '2026/09/30',
    responseDeadline: '2026-02-30'
  });
  assert.match(invalidFormat.errors.targetDate, /YYYY-MM-DD/);
  assert.match(invalidFormat.errors.responseDeadline, /YYYY-MM-DD/);
});

test('validateRfqTransition rejects all transitions and overwrites once an RFQ is Issued', () => {
  const expectedError = 'Issued RFQs are locked for audit integrity and cannot be modified.';

  for (const target of ['Draft', 'Ready for Review', 'Approved for Issue', 'Issued']) {
    const res = validateRfqTransition('Issued', target, true);
    assert.equal(res.ok, false);
    assert.equal(res.error, expectedError);
  }
});
