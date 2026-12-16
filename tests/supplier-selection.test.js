import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessCandidateGovernance,
  buildApprovalConfirmationSummary,
  buildDecisionAndAuditRecords,
  buildReopenAndAuditRecords,
  buildSelectionWorkspaceData
} from '../src/domain/supplier-selection.js';
import { getSyntheticDemoBriefs } from '../src/domain/sourcing-brief.js';
import { getSyntheticSuppliers } from '../src/domain/supplier-intelligence.js';

function makeValidContext() {
  const brief = getSyntheticDemoBriefs()[1]; // SB-DEMO-002
  const supplier = getSyntheticSuppliers().find((s) => s.id === 'SUP-005');
  const fitAssessment = { eligibilityPassed: true, fitLevel: 'Strong Fit', gaps: [] };
  const evaluation = {
    id: `${brief.id}__${supplier.id}`,
    sourcingBriefId: brief.id,
    supplierId: supplier.id,
    status: 'Completed',
    weightedScore: 88.5,
    isComplete: true
  };
  const rfq = {
    id: `RFQ-${brief.id}-${supplier.id}`,
    sourcingBriefId: brief.id,
    supplierId: supplier.id,
    paymentTerms: 'Net 30 days',
    shippingTerms: 'DDP Regional Hub',
    targetDate: '2026-10-15',
    status: 'Issued'
  };
  const quotation = {
    id: `Q-${rfq.id}`,
    sourcingBriefId: brief.id,
    rfqId: rfq.id,
    supplierId: supplier.id,
    currency: 'USD',
    unitPrice: 4.25,
    quantity: 25000,
    extendedPrice: 106250,
    totalQuotedCost: 106250,
    freightCost: null,
    dutiesCost: null,
    otherCosts: null,
    leadTimeDays: null,
    paymentTerms: 'Net 30',
    shippingTerms: 'DDP Regional Hub',
    validityDate: '2026-10-31',
    technicalCompliance: 'Compliant',
    approvalState: 'Pending Module 6 Human Selection'
  };

  return { brief, supplier, fitAssessment, evaluation, rfq, quotation };
}

test('governance blocks approval for ineligible, missing/draft eval, non-Issued RFQ, missing or mismatched quotation', () => {
  const base = makeValidContext();

  // 1. Ineligible supplier
  const ineligible = assessCandidateGovernance({
    ...base,
    isShortlisted: true,
    fitAssessment: { eligibilityPassed: false }
  });
  assert.equal(ineligible.eligibleForApproval, false);
  assert.equal(
    ineligible.blockingReasons.some((r) => r.includes('eligibility')),
    true
  );

  // 2. Missing evaluation
  const missingEval = assessCandidateGovernance({
    ...base,
    isShortlisted: true,
    evaluation: null
  });
  assert.equal(missingEval.eligibleForApproval, false);

  // 3. Draft evaluation
  const draftEval = assessCandidateGovernance({
    ...base,
    isShortlisted: true,
    evaluation: { ...base.evaluation, status: 'Draft' }
  });
  assert.equal(draftEval.eligibleForApproval, false);

  // 4. Non-Issued RFQ
  const nonIssuedRfq = assessCandidateGovernance({
    ...base,
    isShortlisted: true,
    rfq: { ...base.rfq, status: 'Approved for Issue' }
  });
  assert.equal(nonIssuedRfq.eligibleForApproval, false);

  // 5. Missing quotation
  const missingQuote = assessCandidateGovernance({
    ...base,
    isShortlisted: true,
    quotation: null
  });
  assert.equal(missingQuote.eligibleForApproval, false);

  // 6. Quotation linked to another RFQ
  const mismatchedQuote = assessCandidateGovernance({
    ...base,
    isShortlisted: true,
    quotation: { ...base.quotation, rfqId: 'RFQ-OTHER-999' }
  });
  assert.equal(mismatchedQuote.eligibleForApproval, false);
});

test('decision submission requires explicit human confirmation and >=10 char justification for all actions', () => {
  const base = makeValidContext();

  for (const action of ['Approve Selection', 'Reject Supplier', 'Request Clarification']) {
    const noConfirm = buildDecisionAndAuditRecords({
      ...base,
      isShortlisted: true,
      action,
      justification: 'Sufficient procurement rationale provided here.',
      humanConfirmed: false
    });
    assert.equal(noConfirm.ok, false);
    assert.ok(noConfirm.errors.humanConfirmed);

    const shortJust = buildDecisionAndAuditRecords({
      ...base,
      isShortlisted: true,
      action,
      justification: 'Too short',
      humanConfirmed: true
    });
    assert.equal(shortJust.ok, false);
    assert.ok(shortJust.errors.justification);
  }
});

test('valid approval, competing approval block, rejection, clarification, and explicit reopen', () => {
  const base = makeValidContext();

  // Valid approval
  const approved = buildDecisionAndAuditRecords({
    ...base,
    isShortlisted: true,
    action: 'Approve Selection',
    justification: 'Highest weighted score (88.5) and compliant USD quotation.',
    humanConfirmed: true,
    decisionMaker: 'account-123',
    nowIso: '2026-12-07T10:00:00.000Z'
  });
  assert.equal(approved.ok, true);
  assert.equal(approved.decisionRecord.decision, 'Approved');
  assert.equal(approved.auditEntry.previousDecision, 'Pending');
  assert.equal(approved.auditEntry.newDecision, 'Approved');
  assert.equal(approved.auditEntry.decisionMaker, 'account-123');

  // Competing second approval blocked
  const competing = buildDecisionAndAuditRecords({
    ...base,
    isShortlisted: true,
    supplier: { ...base.supplier, id: 'SUP-003', name: 'Apex Precision Components' },
    activeApprovedDecision: approved.decisionRecord,
    action: 'Approve Selection',
    justification: 'Trying to approve a second supplier on the same brief.',
    humanConfirmed: true
  });
  assert.equal(competing.ok, false);
  assert.ok(competing.errors.governance);

  // Rejection succeeds with justification
  const rejected = buildDecisionAndAuditRecords({
    ...base,
    isShortlisted: true,
    action: 'Reject Supplier',
    justification: 'Lead time and commercial terms do not align with target schedule.',
    humanConfirmed: true
  });
  assert.equal(rejected.ok, true);
  assert.equal(rejected.decisionRecord.decision, 'Rejected');

  // Clarification request succeeds
  const clarified = buildDecisionAndAuditRecords({
    ...base,
    isShortlisted: true,
    action: 'Request Clarification',
    justification: 'Clarify missing freight and duties landed-cost breakdown.',
    humanConfirmed: true
  });
  assert.equal(clarified.ok, true);
  assert.equal(clarified.decisionRecord.decision, 'Clarification Requested');

  // Reopen requires confirmation & justification
  const reopenFail = buildReopenAndAuditRecords({
    brief: base.brief,
    supplier: base.supplier,
    existingDecision: approved.decisionRecord,
    justification: 'short',
    humanConfirmed: false
  });
  assert.equal(reopenFail.ok, false);

  const reopened = buildReopenAndAuditRecords({
    brief: base.brief,
    supplier: base.supplier,
    existingDecision: approved.decisionRecord,
    justification: 'Reopening approval due to revised freight quote from supplier.',
    humanConfirmed: true,
    decisionMaker: 'account-123',
    nowIso: '2026-12-07T11:00:00.000Z'
  });
  assert.equal(reopened.ok, true);
  assert.equal(reopened.decisionRecord.decision, 'Pending');
  assert.equal(reopened.decisionRecord.reopenedFromDecisionId, approved.decisionRecord.decisionId);
  assert.equal(reopened.auditEntry.action, 'Reopen Decision');
  assert.equal(reopened.auditEntry.previousDecision, 'Approved');
  assert.equal(reopened.auditEntry.newDecision, 'Pending');
});

test('workspace assembly handles mixed currencies, missing landed costs, and missing linked records safely', () => {
  const base = makeValidContext();
  const sup3 = getSyntheticSuppliers().find((s) => s.id === 'SUP-003');
  const supMissing = getSyntheticSuppliers().find((s) => s.id === 'SUP-001');

  const eurRfq = {
    ...base.rfq,
    id: `RFQ-${base.brief.id}-${sup3.id}`,
    supplierId: sup3.id
  };
  const eurQuote = {
    ...base.quotation,
    id: `Q-${eurRfq.id}`,
    rfqId: eurRfq.id,
    supplierId: sup3.id,
    currency: 'EUR',
    totalQuotedCost: 98000
  };

  const workspace = buildSelectionWorkspaceData({
    brief: base.brief,
    shortlistIds: [base.supplier.id, sup3.id, supMissing.id],
    suppliers: getSyntheticSuppliers(),
    evaluations: [base.evaluation],
    rfqs: [base.rfq, eurRfq],
    quotations: [base.quotation, eurQuote],
    decisions: []
  });

  // Mixed currencies are flagged and never directly ranked
  assert.equal(workspace.currencyAnalysis.hasMixedCurrencies, true);
  assert.deepEqual(workspace.currencyAnalysis.currenciesPresent, ['EUR', 'USD']);
  assert.equal(
    workspace.currencyAnalysis.explanation.includes('Cross-currency') ||
      workspace.currencyAnalysis.explanation.includes('cross-currency'),
    true
  );

  // Missing landed costs remain null and flagged
  const sup5Candidate = workspace.candidates.find((c) => c.supplier.id === base.supplier.id);
  assert.equal(sup5Candidate.quotation.freightCost, null);
  assert.equal(
    sup5Candidate.quotation.riskFlags.some((f) => f.includes('Freight (Not Provided)')),
    true
  );

  // Missing linked records for SUP-001 handled safely
  const missingCandidate = workspace.candidates.find((c) => c.supplier.id === supMissing.id);
  assert.ok(missingCandidate);
  assert.equal(missingCandidate.evaluation, null);
  assert.equal(missingCandidate.rfq, null);
  assert.equal(missingCandidate.quotation, null);
  assert.equal(missingCandidate.governance.eligibleForApproval, false);
});

test('approval confirmation summary surfaces missing landed costs, deviations, and enforces risk acknowledgement only when needed', () => {
  const riskyCandidate = {
    supplier: { id: 'SUP-005', name: 'Vanguard Medical Packaging' },
    quotation: {
      currency: 'USD',
      totalQuotedCost: 112500,
      freightCost: null,
      dutiesCost: null,
      otherCosts: null,
      deviations: ['Shipping terms differ from RFQ: quoted "FOB" vs RFQ "DDP".'],
      riskFlags: [
        'Missing landed-cost component: Freight (Not Provided).',
        'Missing landed-cost component: Duties (Not Provided).',
        'Missing landed-cost component: Other Costs (Not Provided).'
      ]
    }
  };

  // 1. Initially unchecked acknowledgement disables confirmation even when humanConfirmed + justification are valid
  const unacknowledged = buildApprovalConfirmationSummary(riskyCandidate, {
    humanConfirmed: true,
    justification: 'Approved with explicit review of commercial terms.',
    riskAcknowledged: false
  });
  assert.deepEqual(unacknowledged.missingLandedCostComponents, [
    'Freight',
    'Duties',
    'Other Costs'
  ]);
  assert.equal(unacknowledged.hasMissingLandedCosts, true);
  assert.equal(
    unacknowledged.quotedAmountNotice,
    'USD 112,500 is the quoted amount, not a verified fully landed cost.'
  );
  assert.equal(unacknowledged.deviations.length, 1);
  assert.equal(unacknowledged.riskFlags.length, 3);
  assert.equal(unacknowledged.requiresRiskAcknowledgement, true);
  assert.equal(unacknowledged.canConfirmFinalApproval, false);

  // 2. Enabling risk acknowledgement enables final confirmation
  const acknowledged = buildApprovalConfirmationSummary(riskyCandidate, {
    humanConfirmed: true,
    justification: 'Approved with explicit review of commercial terms.',
    riskAcknowledged: true
  });
  assert.equal(acknowledged.canConfirmFinalApproval, true);

  // 3. Still disabled if humanConfirmed is false or justification is too short
  const missingHumanConfirm = buildApprovalConfirmationSummary(riskyCandidate, {
    humanConfirmed: false,
    justification: 'Approved with explicit review of commercial terms.',
    riskAcknowledged: true
  });
  assert.equal(missingHumanConfirm.canConfirmFinalApproval, false);

  // 4. No-risk case (all landed costs provided, zero deviations/riskFlags) does not require risk acknowledgement
  const cleanCandidate = {
    supplier: { id: 'SUP-003', name: 'Apex Precision Components' },
    quotation: {
      currency: 'USD',
      totalQuotedCost: 118000,
      freightCost: 2500,
      dutiesCost: 1500,
      otherCosts: 500,
      deviations: [],
      riskFlags: []
    }
  };
  const cleanSummary = buildApprovalConfirmationSummary(cleanCandidate, {
    humanConfirmed: true,
    justification: 'Fully landed quote with zero deviations or risk flags.',
    riskAcknowledged: false
  });
  assert.equal(cleanSummary.hasMissingLandedCosts, false);
  assert.equal(cleanSummary.quotedAmountNotice, '');
  assert.equal(cleanSummary.requiresRiskAcknowledgement, false);
  assert.equal(cleanSummary.canConfirmFinalApproval, true);
});
