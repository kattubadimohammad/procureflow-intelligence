import { assessSupplierFit } from './supplier-intelligence.js';

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Checks whether a string is a valid calendar date in YYYY-MM-DD format.
 * Kept local to avoid importing Node built-ins into frontend-shared domain helpers.
 *
 * @param {string} dateStr
 * @returns {boolean}
 */
function isValidIsoDate(dateStr) {
  if (typeof dateStr !== 'string' || !ISO_DATE_REGEX.test(dateStr.trim())) {
    return false;
  }
  const [year, month, day] = dateStr.trim().split('-').map(Number);
  const utcDate = new Date(Date.UTC(year, month - 1, day));
  return (
    utcDate.getUTCFullYear() === year &&
    utcDate.getUTCMonth() === month - 1 &&
    utcDate.getUTCDate() === day
  );
}

/**
 * Allowed lifecycle statuses for an RFQ record.
 * Transitions to "Approved for Issue" and "Issued" require explicit human confirmation.
 */
export const RFQ_STATUSES = [
  'Draft',
  'Ready for Review',
  'Approved for Issue',
  'Issued'
];

const BUYER_INPUT_REQUIRED = 'Buyer Input Required';

/**
 * Builds a deterministic RFQ ID for a (Sourcing Brief, Supplier) pair.
 * Using a deterministic ID prevents accidental duplicate RFQs for the same pair.
 *
 * @param {string} sourcingBriefId
 * @param {string} supplierId
 * @returns {string}
 */
export function buildRfqId(sourcingBriefId, supplierId) {
  return `RFQ-${String(sourcingBriefId || '').trim()}-${String(supplierId || '').trim()}`;
}

/**
 * Attempts to extract an explicit quantity and unit from the brief's scope/requirements.
 * Never invents numbers or units if not explicitly present.
 *
 * @param {object} brief
 * @returns {{ quantity: string, unitOfMeasure: string }}
 */
export function extractQuantityAndUnit(brief) {
  const text = [
    brief?.scope || '',
    ...(Array.isArray(brief?.requirements) ? brief.requirements : [])
  ].join(' ');

  const match = text.match(
    /(\d[\d,]*)\s+(?:custom-printed\s+|pre-bagged\s+|standard\s+)?([a-zA-Z][a-zA-Z-]{2,20})/
  );

  if (!match) {
    return { quantity: '', unitOfMeasure: '' };
  }

  return {
    quantity: match[1],
    unitOfMeasure: match[2]
  };
}

/**
 * Extracts explicit certification mentions from a brief without inventing any.
 *
 * @param {object} brief
 * @returns {string[]}
 */
export function extractBriefCertifications(brief) {
  const text = [
    brief?.scope || '',
    ...(Array.isArray(brief?.requirements) ? brief.requirements : [])
  ]
    .join(' ')
    .toUpperCase();

  const known = ['ISO 9001', 'ISO 14001', 'FSC', 'ROHS', 'SOC 2', 'GMP', 'OHSAS 18001'];
  return known.filter((cert) => text.includes(cert));
}

/**
 * Returns a list of mandatory field names that are currently missing or incomplete
 * for finalizing an RFQ beyond Draft.
 *
 * @param {object} fields
 * @returns {{ errors: Record<string, string>, missingLabels: string[] }}
 */
export function validateRfqFields(fields) {
  const errors = {};
  const missingLabels = [];

  const checkRequired = (key, label, value) => {
    const trimmed = String(value ?? '').trim();
    if (!trimmed || trimmed === BUYER_INPUT_REQUIRED) {
      errors[key] = `${label} is required (${BUYER_INPUT_REQUIRED}).`;
      missingLabels.push(label);
    }
  };

  checkRequired('quantity', 'Quantity', fields?.quantity);
  checkRequired('unitOfMeasure', 'Unit of Measure', fields?.unitOfMeasure);
  checkRequired('deliveryRequirements', 'Delivery Requirements', fields?.deliveryRequirements);
  checkRequired('quotationValidityPeriod', 'Quotation Validity Period', fields?.quotationValidityPeriod);
  checkRequired('paymentTerms', 'Payment Terms', fields?.paymentTerms);
  checkRequired('shippingTerms', 'Shipping & Delivery Terms', fields?.shippingTerms);

  const targetDate = String(fields?.targetDate ?? '').trim();
  const hasValidTargetDate = isValidIsoDate(targetDate);
  if (!hasValidTargetDate) {
    errors.targetDate = 'Target Date must be a valid YYYY-MM-DD date.';
    missingLabels.push('Target Date');
  }

  const responseDeadline = String(fields?.responseDeadline ?? '').trim();
  const hasValidResponseDeadline = isValidIsoDate(responseDeadline);
  if (!hasValidResponseDeadline) {
    errors.responseDeadline = 'Supplier Response Deadline must be a valid YYYY-MM-DD date.';
    missingLabels.push('Supplier Response Deadline');
  } else if (hasValidTargetDate && responseDeadline > targetDate) {
    errors.responseDeadline =
      'Supplier Response Deadline must be on or before the Target Date.';
    missingLabels.push('Supplier Response Deadline (must be on or before Target Date)');
  }

  return { errors, missingLabels };
}

/**
 * Validates human-controlled RFQ lifecycle transitions.
 * - Never allows skipping directly to "Issued" without "Approved for Issue".
 * - Requires explicit `humanApproved: true` for "Approved for Issue" and "Issued".
 *
 * @param {string} currentStatus
 * @param {string} nextStatus
 * @param {boolean} humanApproved
 * @returns {{ ok: boolean, error?: string }}
 */
export function validateRfqTransition(currentStatus, nextStatus, humanApproved) {
  if (currentStatus === 'Issued') {
    return {
      ok: false,
      error: 'Issued RFQs are locked for audit integrity and cannot be modified.'
    };
  }

  if (!RFQ_STATUSES.includes(nextStatus)) {
    return {
      ok: false,
      error: `Invalid RFQ status "${nextStatus}". Allowed: ${RFQ_STATUSES.join(', ')}.`
    };
  }

  if (nextStatus === 'Draft' || nextStatus === 'Ready for Review') {
    return { ok: true };
  }

  if (nextStatus === 'Approved for Issue') {
    if (!humanApproved) {
      return {
        ok: false,
        error: 'Explicit human approval confirmation is required before approving an RFQ for issue.'
      };
    }
    return { ok: true };
  }

  if (nextStatus === 'Issued') {
    if (currentStatus !== 'Approved for Issue' && currentStatus !== 'Issued') {
      return {
        ok: false,
        error: 'An RFQ must be "Approved for Issue" by a human before it can be marked "Issued".'
      };
    }
    if (!humanApproved) {
      return {
        ok: false,
        error: 'Explicit human confirmation is required before marking an RFQ as Issued.'
      };
    }
    return { ok: true };
  }

  return { ok: true };
}

/**
 * Builds and validates a supplier-specific RFQ record from a Sourcing Brief,
 * eligible Supplier, and buyer inputs.
 *
 * @param {object} params
 * @returns {{ ok: boolean, rfq?: object, errors?: Record<string, string>, missingLabels?: string[] }}
 */
export function buildRfqRecord({
  brief,
  supplier,
  rfqInput = {},
  targetStatus = 'Draft',
  humanApproved = false,
  existingRfq = null,
  nowIso = new Date().toISOString()
}) {
  if (!brief?.id || !supplier?.id) {
    return {
      ok: false,
      errors: { general: 'Both a valid Sourcing Brief and Supplier are required.' }
    };
  }

  // Enforce mandatory product/category eligibility before allowing RFQ creation
  const fitAssessment = assessSupplierFit(supplier, brief);
  if (!fitAssessment.eligibilityPassed) {
    return {
      ok: false,
      errors: {
        eligibility:
          `${supplier.name} (${supplier.category}) is ineligible for "${brief.title}" and cannot receive an RFQ draft.`
      }
    };
  }

  const currentStatus = existingRfq?.status || 'Draft';
  const transition = validateRfqTransition(currentStatus, targetStatus, humanApproved);
  if (!transition.ok) {
    return {
      ok: false,
      errors: { status: transition.error }
    };
  }

  const extractedQty = extractQuantityAndUnit(brief);
  const extractedCerts = extractBriefCertifications(brief);

  const mergedFields = {
    quantity: String(rfqInput.quantity ?? existingRfq?.quantity ?? extractedQty.quantity ?? '').trim(),
    unitOfMeasure: String(
      rfqInput.unitOfMeasure ?? existingRfq?.unitOfMeasure ?? extractedQty.unitOfMeasure ?? ''
    ).trim(),
    requiredCertifications: String(
      rfqInput.requiredCertifications ??
        existingRfq?.requiredCertifications ??
        (extractedCerts.length > 0 ? extractedCerts.join(', ') : '')
    ).trim(),
    deliveryRequirements: String(
      rfqInput.deliveryRequirements ?? existingRfq?.deliveryRequirements ?? ''
    ).trim(),
    targetDate: String(rfqInput.targetDate ?? existingRfq?.targetDate ?? brief.targetDate ?? '').trim(),
    quotationValidityPeriod: String(
      rfqInput.quotationValidityPeriod ?? existingRfq?.quotationValidityPeriod ?? ''
    ).trim(),
    paymentTerms: String(rfqInput.paymentTerms ?? existingRfq?.paymentTerms ?? '').trim(),
    shippingTerms: String(rfqInput.shippingTerms ?? existingRfq?.shippingTerms ?? '').trim(),
    responseDeadline: String(
      rfqInput.responseDeadline ?? existingRfq?.responseDeadline ?? ''
    ).trim(),
    buyerInstructions: String(
      rfqInput.buyerInstructions ?? existingRfq?.buyerInstructions ?? ''
    ).trim()
  };

  const validation = validateRfqFields(mergedFields);

  // Prevent finalization (Ready for Review / Approved for Issue / Issued) when
  // mandatory commercial or delivery fields are missing.
  if (targetStatus !== 'Draft' && validation.missingLabels.length > 0) {
    return {
      ok: false,
      errors: {
        ...validation.errors,
        status: `Cannot set status to "${targetStatus}" while required fields are missing: ${validation.missingLabels.join(', ')}.`
      },
      missingLabels: validation.missingLabels
    };
  }

  const rfq = {
    id: existingRfq?.id || buildRfqId(brief.id, supplier.id),
    sourcingBriefId: brief.id,
    sourcingBriefTitle: brief.title,
    supplierId: supplier.id,
    supplierName: supplier.name,
    supplierCategory: supplier.category,
    supplierLocation: `${supplier.country || ''}${
      Array.isArray(supplier.operatingLocations) && supplier.operatingLocations.length > 0
        ? ` (${supplier.operatingLocations.join(', ')})`
        : ''
    }`.trim(),
    businessNeed: brief.businessNeed,
    scope: brief.scope,
    requirements: Array.isArray(brief.requirements) ? brief.requirements : [],
    ...mergedFields,
    missingFields: validation.missingLabels,
    status: targetStatus,
    humanApprovedAt:
      targetStatus === 'Approved for Issue' || targetStatus === 'Issued'
        ? existingRfq?.humanApprovedAt || nowIso
        : existingRfq?.humanApprovedAt || null,
    issuedAt:
      targetStatus === 'Issued' ? existingRfq?.issuedAt || nowIso : existingRfq?.issuedAt || null,
    createdAt: existingRfq?.createdAt || nowIso,
    updatedAt: nowIso,
    isSynthetic: true
  };

  return {
    ok: true,
    rfq,
    missingLabels: validation.missingLabels
  };
}

/**
 * Formats an RFQ record into a print-ready plain-text/Markdown document so buyers
 * can review, copy, or print it cleanly inside Forge UI Kit.
 *
 * @param {object} rfq
 * @returns {string}
 */
export function formatRfqDocumentText(rfq) {
  if (!rfq) {
    return '';
  }

  const orRequired = (val) => (String(val ?? '').trim() ? val : BUYER_INPUT_REQUIRED);
  const reqLines = (rfq.requirements || []).map((r, i) => `  ${i + 1}. ${r}`).join('\n');

  return [
    `REQUEST FOR QUOTATION (RFQ): ${rfq.id}`,
    `Status: ${rfq.status} | Synthetic Demo Document (Do Not Send Externally)`,
    `====================================================================`,
    `1. BUYER & SOURCING BRIEF CONTEXT`,
    `   Sourcing Brief: ${rfq.sourcingBriefId} — ${rfq.sourcingBriefTitle}`,
    `   Business Need:  ${rfq.businessNeed}`,
    `   Scope:          ${rfq.scope}`,
    ``,
    `2. SUPPLIER DETAILS (SYNTHETIC DIRECTORY RECORD)`,
    `   Supplier ID:    ${rfq.supplierId}`,
    `   Supplier Name:  ${rfq.supplierName}`,
    `   Category:       ${rfq.supplierCategory}`,
    `   Location:       ${orRequired(rfq.supplierLocation)}`,
    ``,
    `3. PRODUCT / SERVICE REQUIREMENTS`,
    reqLines || `  ${BUYER_INPUT_REQUIRED}`,
    `   Quantity:       ${orRequired(rfq.quantity)} ${orRequired(rfq.unitOfMeasure)}`,
    `   Certifications: ${orRequired(rfq.requiredCertifications)}`,
    ``,
    `4. COMMERCIAL & DELIVERY TERMS`,
    `   Delivery Reqs:  ${orRequired(rfq.deliveryRequirements)}`,
    `   Target Date:    ${orRequired(rfq.targetDate)}`,
    `   Validity:       ${orRequired(rfq.quotationValidityPeriod)}`,
    `   Payment Terms:  ${orRequired(rfq.paymentTerms)}`,
    `   Shipping Terms: ${orRequired(rfq.shippingTerms)}`,
    `   Response Due:   ${orRequired(rfq.responseDeadline)}`,
    `   Instructions:   ${orRequired(rfq.buyerInstructions)}`,
    ``,
    `5. HUMAN APPROVAL & AUDIT`,
    `   Approved At:    ${rfq.humanApprovedAt || 'Pending Human Approval'}`,
    `   Issued At:      ${rfq.issuedAt || 'Not Issued'}`,
    `   Note:           Synthetic demo RFQ. No external email was sent.`
  ].join('\n');
}
