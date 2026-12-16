import { assessSupplierFit } from './supplier-intelligence.js';
import {
  analyzeQuotations,
  recomputeQuotationsAnalysis
} from './quotation-analysis.js';

/**
 * Allowed Module 6 supplier selection states.
 * Never automatically transitions to Approved without explicit human confirmation.
 */
export const SELECTION_STATES = [
  'Pending',
  'Approved',
  'Rejected',
  'Clarification Requested'
];

/**
 * Supported human decision actions in Module 6.
 */
export const DECISION_ACTIONS = [
  'Approve Selection',
  'Reject Supplier',
  'Request Clarification'
];

/**
 * Minimum trimmed character length required for any decision or reopen justification.
 */
export const MIN_JUSTIFICATION_LENGTH = 10;

/**
 * Builds the deterministic ID for a (brief, supplier) current selection state record.
 *
 * @param {string} briefId
 * @param {string} supplierId
 * @returns {string}
 */
export function buildSelectionId(briefId, supplierId) {
  return `SEL-${String(briefId || '').trim()}-${String(supplierId || '').trim()}`;
}

/**
 * Builds a unique decision event identifier for immutable audit trail entries.
 *
 * @param {string} briefId
 * @param {string} supplierId
 * @param {string} [nowIso]
 * @returns {string}
 */
export function buildDecisionId(briefId, supplierId, nowIso = new Date().toISOString()) {
  const compactTs = String(nowIso).replace(/[-:.TZ]/g, '');
  return `DEC-${String(briefId || '').trim()}-${String(supplierId || '').trim()}-${compactTs}`;
}

/**
 * Maps a human decision action to its resulting selection state.
 *
 * @param {string} action
 * @returns {string|null}
 */
export function mapActionToState(action) {
  switch (action) {
    case 'Approve Selection':
      return 'Approved';
    case 'Reject Supplier':
      return 'Rejected';
    case 'Request Clarification':
      return 'Clarification Requested';
    default:
      return null;
  }
}

/**
 * Evaluates all deterministic governance gates required before a shortlisted supplier
 * can be approved for final selection on a Sourcing Brief.
 *
 * @param {object} params
 * @returns {{ eligibleForApproval: boolean, blockingReasons: string[] }}
 */
export function assessCandidateGovernance({
  brief,
  supplier,
  isShortlisted = false,
  fitAssessment = null,
  evaluation = null,
  rfq = null,
  quotation = null,
  currentDecision = null,
  activeApprovedDecision = null
}) {
  const blockingReasons = [];

  if (!brief?.id) {
    blockingReasons.push('A valid Sourcing Brief is required.');
  }
  if (!supplier?.id) {
    blockingReasons.push('A valid Supplier profile is required.');
  }
  if (!isShortlisted) {
    blockingReasons.push('Supplier must belong to the Sourcing Brief shortlist.');
  }
  if (!fitAssessment?.eligibilityPassed) {
    blockingReasons.push(
      'Supplier failed mandatory Sourcing Brief eligibility checks (Module 2).'
    );
  }
  if (!evaluation) {
    blockingReasons.push('Supplier evaluation has not been started (Module 3).');
  } else if (evaluation.status !== 'Completed') {
    blockingReasons.push(
      `Supplier evaluation status is "${evaluation.status}"; Completed evaluation is required.`
    );
  }
  if (!rfq) {
    blockingReasons.push('No RFQ exists for this supplier on the Sourcing Brief (Module 4).');
  } else if (rfq.status !== 'Issued') {
    blockingReasons.push(
      `Linked RFQ status is "${rfq.status}"; RFQ must be Issued before final selection.`
    );
  }
  if (!quotation) {
    blockingReasons.push('No supplier quotation has been recorded (Module 5).');
  } else if (rfq && quotation.rfqId !== rfq.id) {
    blockingReasons.push(
      `Quotation "${quotation.id}" is linked to RFQ "${quotation.rfqId}" rather than "${rfq.id}".`
    );
  }
  if (
    activeApprovedDecision &&
    activeApprovedDecision.decision === 'Approved' &&
    activeApprovedDecision.supplierId !== supplier?.id
  ) {
    blockingReasons.push(
      `Competing supplier "${activeApprovedDecision.supplierName || activeApprovedDecision.supplierId}" is already Approved. Reopen the existing selection before approving another supplier.`
    );
  }
  if (currentDecision?.decision === 'Approved') {
    blockingReasons.push(
      'This supplier is already Approved. Reopen the decision explicitly if you need to revise it.'
    );
  }
  if (currentDecision?.decision === 'Rejected') {
    blockingReasons.push(
      'This supplier is currently Rejected. Reopen the decision explicitly before approving.'
    );
  }

  return {
    eligibleForApproval: blockingReasons.length === 0,
    blockingReasons
  };
}

/**
 * Validates a human decision submission (Approve Selection, Reject Supplier, or
 * Request Clarification) against confirmation, justification, and governance rules.
 *
 * @param {object} params
 * @returns {{ ok: boolean, errors: Record<string, string>, error?: string }}
 */
export function validateDecisionSubmission({
  action,
  justification,
  humanConfirmed,
  governance,
  currentDecision = null
}) {
  const errors = {};

  if (!DECISION_ACTIONS.includes(action)) {
    errors.action = `Decision action must be one of: ${DECISION_ACTIONS.join(', ')}.`;
  }

  if (humanConfirmed !== true) {
    errors.humanConfirmed =
      'Explicit human confirmation is required before recording any supplier decision.';
  }

  const trimmedJustification = String(justification ?? '').trim();
  if (trimmedJustification.length < MIN_JUSTIFICATION_LENGTH) {
    errors.justification = `Justification is required and must be at least ${MIN_JUSTIFICATION_LENGTH} characters.`;
  }

  if (currentDecision?.decision === 'Approved') {
    errors.state =
      'This supplier selection is already Approved. Reopen the decision explicitly before submitting a new decision.';
  } else if (
    currentDecision?.decision === 'Rejected' &&
    action === 'Approve Selection'
  ) {
    errors.state =
      'Rejected supplier decisions must be explicitly reopened before they can be approved.';
  }

  if (action === 'Approve Selection' && governance && !governance.eligibleForApproval) {
    errors.governance =
      governance.blockingReasons[0] ||
      'Supplier does not meet all eligibility and governance requirements for approval.';
  }

  if (Object.keys(errors).length > 0) {
    const firstError = Object.values(errors)[0];
    return { ok: false, errors, error: firstError };
  }

  return { ok: true, errors: {} };
}

/**
 * Validates and builds both the updated current selection record and the
 * append-only immutable audit trail entry for a human decision.
 *
 * @param {object} params
 * @returns {{ ok: boolean, decisionRecord?: object, auditEntry?: object, errors?: Record<string, string>, error?: string }}
 */
export function buildDecisionAndAuditRecords({
  brief,
  supplier,
  isShortlisted = false,
  fitAssessment = null,
  evaluation = null,
  rfq = null,
  quotation = null,
  action,
  justification,
  humanConfirmed,
  decisionMaker = 'Not Provided',
  existingDecision = null,
  activeApprovedDecision = null,
  nowIso = new Date().toISOString()
}) {
  const governance = assessCandidateGovernance({
    brief,
    supplier,
    isShortlisted,
    fitAssessment,
    evaluation,
    rfq,
    quotation,
    currentDecision: existingDecision,
    activeApprovedDecision
  });

  const validation = validateDecisionSubmission({
    action,
    justification,
    humanConfirmed,
    governance,
    currentDecision: existingDecision
  });

  if (!validation.ok) {
    return validation;
  }

  const nextState = mapActionToState(action);
  const previousDecision = existingDecision?.decision || 'Pending';
  const trimmedJustification = String(justification).trim();
  const normalizedMaker = String(decisionMaker || '').trim() || 'Not Provided';
  const decisionId = buildDecisionId(brief.id, supplier.id, nowIso);

  const decisionRecord = {
    id: existingDecision?.id || buildSelectionId(brief.id, supplier.id),
    decisionId,
    sourcingBriefId: brief.id,
    supplierId: supplier.id,
    supplierName: supplier.name,
    evaluationId: evaluation?.id || null,
    rfqId: rfq?.id || null,
    quotationId: quotation?.id || null,
    decision: nextState,
    justification: trimmedJustification,
    humanConfirmed: true,
    decisionMaker: normalizedMaker,
    decidedAt: nowIso,
    reopenedFromDecisionId: existingDecision?.reopenedFromDecisionId || null,
    createdAt: existingDecision?.createdAt || nowIso,
    updatedAt: nowIso,
    isSynthetic: true
  };

  const auditEntry = {
    id: decisionId,
    decisionId,
    sourcingBriefId: brief.id,
    supplierId: supplier.id,
    supplierName: supplier.name,
    evaluationId: evaluation?.id || null,
    rfqId: rfq?.id || null,
    quotationId: quotation?.id || null,
    action,
    previousDecision,
    newDecision: nextState,
    justification: trimmedJustification,
    humanConfirmed: true,
    decisionMaker: normalizedMaker,
    timestamp: nowIso,
    isSynthetic: true
  };

  return { ok: true, decisionRecord, auditEntry };
}

/**
 * Validates and builds the reopened state record and immutable audit entry when
 * a human explicitly reopens an Approved or Rejected decision for correction.
 *
 * @param {object} params
 * @returns {{ ok: boolean, decisionRecord?: object, auditEntry?: object, errors?: Record<string, string>, error?: string }}
 */
export function buildReopenAndAuditRecords({
  brief,
  supplier,
  existingDecision,
  justification,
  humanConfirmed,
  decisionMaker = 'Not Provided',
  nowIso = new Date().toISOString()
}) {
  const errors = {};

  if (!brief?.id || !supplier?.id) {
    errors.general = 'Valid Sourcing Brief and Supplier are required.';
  }

  if (!existingDecision || (existingDecision.decision !== 'Approved' && existingDecision.decision !== 'Rejected')) {
    errors.state =
      'Only Approved or Rejected decisions can be explicitly reopened.';
  }

  if (humanConfirmed !== true) {
    errors.humanConfirmed =
      'Explicit human confirmation is required to reopen a decision.';
  }

  const trimmedJustification = String(justification ?? '').trim();
  if (trimmedJustification.length < MIN_JUSTIFICATION_LENGTH) {
    errors.justification = `Reopen justification is required and must be at least ${MIN_JUSTIFICATION_LENGTH} characters.`;
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors, error: Object.values(errors)[0] };
  }

  const normalizedMaker = String(decisionMaker || '').trim() || 'Not Provided';
  const decisionId = buildDecisionId(brief.id, supplier.id, nowIso);
  const previousDecision = existingDecision.decision;

  const decisionRecord = {
    ...existingDecision,
    decisionId,
    decision: 'Pending',
    justification: trimmedJustification,
    humanConfirmed: true,
    decisionMaker: normalizedMaker,
    decidedAt: nowIso,
    reopenedFromDecisionId: existingDecision.decisionId || null,
    updatedAt: nowIso
  };

  const auditEntry = {
    id: decisionId,
    decisionId,
    sourcingBriefId: brief.id,
    supplierId: supplier.id,
    supplierName: supplier.name,
    evaluationId: existingDecision.evaluationId || null,
    rfqId: existingDecision.rfqId || null,
    quotationId: existingDecision.quotationId || null,
    action: 'Reopen Decision',
    previousDecision,
    newDecision: 'Pending',
    justification: trimmedJustification,
    humanConfirmed: true,
    decisionMaker: normalizedMaker,
    timestamp: nowIso,
    isSynthetic: true
  };

  return { ok: true, decisionRecord, auditEntry };
}

/**
 * Assembles the read-only Module 6 Decision Workspace view for a Sourcing Brief,
 * combining shortlisted suppliers, Module 2 eligibility, Module 3 evaluations,
 * Module 4 RFQs, Module 5 quotations (with recomputed deviations/risks), and
 * Module 6 decision states without mutating any underlying records.
 *
 * @param {object} params
 * @returns {{ candidates: object[], currencyAnalysis: object, activeSelection: object|null }}
 */
export function buildSelectionWorkspaceData({
  brief,
  shortlistIds = [],
  suppliers = [],
  evaluations = [],
  rfqs = [],
  quotations = [],
  decisions = []
}) {
  const supplierById = new Map((suppliers || []).map((s) => [s.id, s]));
  const evalBySupplierId = new Map((evaluations || []).map((e) => [e.supplierId, e]));
  const rfqBySupplierId = new Map((rfqs || []).map((r) => [r.supplierId, r]));

  const refreshedQuotations = recomputeQuotationsAnalysis(quotations || [], rfqs || []);
  const quoteByRfqId = new Map(refreshedQuotations.map((q) => [q.rfqId, q]));
  const decisionBySupplierId = new Map((decisions || []).map((d) => [d.supplierId, d]));

  const activeSelection =
    (decisions || []).find((d) => d.decision === 'Approved') || null;

  const candidates = [];
  const candidateQuotations = [];

  for (const supId of shortlistIds || []) {
    const supplier = supplierById.get(supId);
    if (!supplier) {
      continue;
    }

    const fitAssessment = assessSupplierFit(supplier, brief);
    const evaluation = evalBySupplierId.get(supId) || null;
    const rfq = rfqBySupplierId.get(supId) || null;
    const quotation = rfq ? quoteByRfqId.get(rfq.id) || null : null;
    const currentDecision = decisionBySupplierId.get(supId) || null;

    if (quotation) {
      candidateQuotations.push(quotation);
    }

    const governance = assessCandidateGovernance({
      brief,
      supplier,
      isShortlisted: true,
      fitAssessment,
      evaluation,
      rfq,
      quotation,
      currentDecision,
      activeApprovedDecision: activeSelection
    });

    candidates.push({
      supplier,
      eligibilityPassed: Boolean(fitAssessment.eligibilityPassed),
      fitLevel: fitAssessment.fitLevel,
      fitGaps: fitAssessment.gaps || [],
      evaluation: evaluation
        ? {
            id: evaluation.id,
            status: evaluation.status,
            weightedScore: evaluation.weightedScore ?? null,
            isComplete: Boolean(evaluation.isComplete)
          }
        : null,
      rfq: rfq
        ? {
            id: rfq.id,
            status: rfq.status,
            paymentTerms: rfq.paymentTerms || 'Not Provided',
            shippingTerms: rfq.shippingTerms || 'Not Provided'
          }
        : null,
      quotation: quotation
        ? {
            id: quotation.id,
            rfqId: quotation.rfqId,
            currency: quotation.currency,
            unitPrice: quotation.unitPrice,
            quantity: quotation.quantity,
            extendedPrice: quotation.extendedPrice,
            totalQuotedCost: quotation.totalQuotedCost,
            freightCost: quotation.freightCost,
            dutiesCost: quotation.dutiesCost,
            otherCosts: quotation.otherCosts,
            leadTimeDays: quotation.leadTimeDays,
            paymentTerms: quotation.paymentTerms,
            shippingTerms: quotation.shippingTerms,
            validityDate: quotation.validityDate,
            technicalCompliance: quotation.technicalCompliance,
            deviations: quotation.deviations || [],
            riskFlags: quotation.riskFlags || [],
            approvalState: quotation.approvalState || 'Pending Module 6 Human Selection'
          }
        : null,
      currentDecision: currentDecision || {
        id: buildSelectionId(brief?.id, supId),
        sourcingBriefId: brief?.id || '',
        supplierId: supId,
        supplierName: supplier.name,
        decision: 'Pending',
        justification: '',
        decisionMaker: 'Not Provided',
        decidedAt: null
      },
      governance
    });
  }

  return {
    candidates,
    currencyAnalysis: analyzeQuotations(candidateQuotations),
    activeSelection
  };
}

/**
 * Builds the deterministic risk, deviation, and acknowledgement summary for
 * the final approval confirmation modal without inventing missing costs.
 *
 * @param {object|null} candidate
 * @param {object} [confirmationState]
 * @returns {object}
 */
export function buildApprovalConfirmationSummary(
  candidate,
  { humanConfirmed = false, justification = '', riskAcknowledged = false } = {}
) {
  const quotation = candidate?.quotation || null;
  const riskFlags = Array.isArray(quotation?.riskFlags) ? quotation.riskFlags : [];
  const deviations = Array.isArray(quotation?.deviations) ? quotation.deviations : [];

  const missingLandedCostComponents = [];
  if (quotation) {
    if (quotation.freightCost === null || quotation.freightCost === undefined) {
      missingLandedCostComponents.push('Freight');
    }
    if (quotation.dutiesCost === null || quotation.dutiesCost === undefined) {
      missingLandedCostComponents.push('Duties');
    }
    if (quotation.otherCosts === null || quotation.otherCosts === undefined) {
      missingLandedCostComponents.push('Other Costs');
    }
  }

  const hasMissingLandedCosts = missingLandedCostComponents.length > 0;
  const requiresRiskAcknowledgement =
    riskFlags.length > 0 || deviations.length > 0 || hasMissingLandedCosts;

  const formattedTotal =
    quotation && Number.isFinite(Number(quotation.totalQuotedCost))
      ? `${quotation.currency} ${Number(quotation.totalQuotedCost).toLocaleString('en-US')}`
      : '';

  const quotedAmountNotice =
    hasMissingLandedCosts && formattedTotal
      ? `${formattedTotal} is the quoted amount, not a verified fully landed cost.`
      : '';

  const hasValidJustification =
    String(justification ?? '').trim().length >= MIN_JUSTIFICATION_LENGTH;

  const canConfirmFinalApproval =
    humanConfirmed === true &&
    hasValidJustification &&
    (!requiresRiskAcknowledgement || riskAcknowledged === true);

  return {
    missingLandedCostComponents,
    hasMissingLandedCosts,
    riskFlags,
    deviations,
    requiresRiskAcknowledgement,
    quotedAmountNotice,
    canConfirmFinalApproval
  };
}
