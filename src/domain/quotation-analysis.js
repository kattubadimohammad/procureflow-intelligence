/**
 * Pure, deterministic domain logic for Module 5: Quotation Analysis.
 *
 * Strictly zero `node:*` imports so this module can be shared safely between
 * backend resolvers and UI Kit frontend previews.
 *
 * Business rules:
 * - Quotations must link to an existing RFQ and matching Sourcing Brief.
 * - Original supplier values are preserved verbatim; missing optional costs stay null.
 * - Unlike currencies are never compared or ranked as equivalent.
 * - Final supplier selection is deferred to Module 6 (human approval mandatory).
 */

export const TECHNICAL_COMPLIANCE_STATUSES = [
  'Compliant',
  'Compliant with Exceptions',
  'Non-Compliant'
];

const ISO_CURRENCY_REGEX = /^[A-Z]{3}$/;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Generates a deterministic Quotation ID for a given RFQ ID.
 *
 * @param {string} rfqId
 * @returns {string}
 */
export function buildQuotationId(rfqId) {
  return `QT-${String(rfqId || '').trim()}`;
}

/**
 * Checks whether a string is a valid 3-letter uppercase ISO currency code.
 *
 * @param {string} code
 * @returns {boolean}
 */
export function isValidCurrencyCode(code) {
  return typeof code === 'string' && ISO_CURRENCY_REGEX.test(code.trim().toUpperCase());
}

/**
 * Checks whether a string is a valid calendar date in YYYY-MM-DD format.
 *
 * @param {string} dateStr
 * @returns {boolean}
 */
export function isValidIsoDate(dateStr) {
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
 * Parses an optional non-negative numeric field (e.g., freight, duties, otherCosts).
 * Returns `null` when omitted so missing commercial terms are never invented.
 *
 * @param {string|number|null|undefined} raw
 * @param {string} fieldLabel
 * @returns {{ ok: boolean, value: number|null, error?: string }}
 */
export function parseOptionalNonNegativeNumber(raw, fieldLabel) {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return { ok: true, value: null };
  }

  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) {
    return {
      ok: false,
      value: null,
      error: `${fieldLabel} must be a non-negative number (0 or greater) when provided.`
    };
  }

  return { ok: true, value: Number(num.toFixed(2)) };
}

/**
 * Computes deterministic extended price and total quoted cost from unit price,
 * quantity, and any provided optional landed-cost components.
 *
 * @param {object} params
 * @returns {{ extendedPrice: number, totalQuotedCost: number, formula: string }}
 */
export function calculateQuotationTotals({
  unitPrice,
  quantity,
  freightCost = null,
  dutiesCost = null,
  otherCosts = null
}) {
  const safeUnit = Number(unitPrice);
  const safeQty = Number(quantity);
  const extendedPrice =
    Number.isFinite(safeUnit) && Number.isFinite(safeQty) && safeUnit > 0 && safeQty > 0
      ? Number((safeUnit * safeQty).toFixed(2))
      : 0;

  const extras =
    (freightCost ?? 0) + (dutiesCost ?? 0) + (otherCosts ?? 0);
  const totalQuotedCost = Number((extendedPrice + extras).toFixed(2));

  const parts = [`Extended (${safeUnit || 0} x ${safeQty || 0} = ${extendedPrice})`];
  if (freightCost !== null && freightCost !== undefined) {
    parts.push(`Freight (${freightCost})`);
  }
  if (dutiesCost !== null && dutiesCost !== undefined) {
    parts.push(`Duties (${dutiesCost})`);
  }
  if (otherCosts !== null && otherCosts !== undefined) {
    parts.push(`Other (${otherCosts})`);
  }

  return {
    extendedPrice,
    totalQuotedCost,
    formula: parts.join(' + ')
  };
}

/**
 * Extracts a numeric day limit from RFQ delivery requirements if present.
 *
 * @param {string} deliveryRequirements
 * @returns {number|null}
 */
function extractDeliveryTargetDays(deliveryRequirements) {
  const match = String(deliveryRequirements || '').match(/(\d+)\s*(?:-|\s)?(?:calendar\s+)?days?/i);
  if (!match) {
    return null;
  }
  const days = Number(match[1]);
  return Number.isFinite(days) && days > 0 ? days : null;
}

/**
 * Normalizes a payment-term string for deterministic equivalence comparison
 * without altering the original stored value.
 * Examples:
 * - "Net 30 days" / "Net 30" / "net-30." / "N30" -> "net 30"
 * - "Net 45 days" -> "net 45"
 *
 * @param {string} term
 * @returns {string}
 */
export function normalizePaymentTerms(term) {
  const cleaned = String(term || '')
    .toLowerCase()
    .replace(/[.,;:()/-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) {
    return '';
  }

  // Normalize "net 30 days", "net 30 day", "net30", "n30" -> "net 30"
  const netMatch = cleaned.match(/^(?:net|n)\s*(\d+)(?:\s*(?:days?|d))?$/);
  if (netMatch) {
    return `net ${Number(netMatch[1])}`;
  }

  return cleaned;
}

/**
 * Identifies explicit RFQ compliance deviations and missing-information commercial risks.
 *
 * @param {object} params
 * @returns {{ deviations: string[], riskFlags: string[] }}
 */
export function detectRfqDeviationsAndRisks({ quotationFields, rfq }) {
  const deviations = [];
  const riskFlags = [];

  if (
    rfq?.paymentTerms &&
    normalizePaymentTerms(quotationFields.paymentTerms) !==
      normalizePaymentTerms(rfq.paymentTerms)
  ) {
    deviations.push(
      `Payment terms differ from RFQ: quoted "${quotationFields.paymentTerms}" vs RFQ "${rfq.paymentTerms}".`
    );
  }

  if (
    rfq?.shippingTerms &&
    quotationFields.shippingTerms.toLowerCase() !== String(rfq.shippingTerms).trim().toLowerCase()
  ) {
    deviations.push(
      `Shipping terms differ from RFQ: quoted "${quotationFields.shippingTerms}" vs RFQ "${rfq.shippingTerms}".`
    );
  }

  const rfqLeadDays = extractDeliveryTargetDays(rfq?.deliveryRequirements);
  if (
    rfqLeadDays !== null &&
    quotationFields.leadTimeDays !== null &&
    quotationFields.leadTimeDays > rfqLeadDays
  ) {
    deviations.push(
      `Quoted lead time (${quotationFields.leadTimeDays} days) exceeds RFQ delivery requirement (${rfqLeadDays} days).`
    );
  }

  if (rfq?.targetDate && quotationFields.validityDate < rfq.targetDate) {
    riskFlags.push(
      `Quotation validity (${quotationFields.validityDate}) expires before Sourcing Brief target date (${rfq.targetDate}).`
    );
  }

  if (quotationFields.technicalCompliance === 'Compliant with Exceptions') {
    deviations.push('Supplier quotation is marked Compliant with Exceptions.');
  } else if (quotationFields.technicalCompliance === 'Non-Compliant') {
    deviations.push('Supplier quotation is marked Non-Compliant with RFQ technical requirements.');
  }

  if (quotationFields.freightCost === null) {
    riskFlags.push('Missing landed-cost component: Freight (Not Provided).');
  }
  if (quotationFields.dutiesCost === null) {
    riskFlags.push('Missing landed-cost component: Duties (Not Provided).');
  }
  if (quotationFields.otherCosts === null) {
    riskFlags.push('Missing landed-cost component: Other Costs (Not Provided).');
  }
  if (quotationFields.leadTimeDays === null) {
    riskFlags.push('Quoted lead time: Not Provided.');
  }

  return { deviations, riskFlags };
}

/**
 * Recomputes `deviations` and `riskFlags` for an array of persisted quotations
 * against their linked RFQs using current domain rules, without mutating the
 * original quotation or RFQ objects.
 *
 * @param {object[]} quotations
 * @param {object[]} rfqs
 * @returns {object[]}
 */
export function recomputeQuotationsAnalysis(quotations = [], rfqs = []) {
  const rfqById = new Map((rfqs || []).map((rfq) => [rfq.id, rfq]));

  return (quotations || []).map((quotation) => {
    const linkedRfq = rfqById.get(quotation?.rfqId) || null;
    const { deviations, riskFlags } = detectRfqDeviationsAndRisks({
      quotationFields: quotation,
      rfq: linkedRfq
    });

    return {
      ...quotation,
      deviations,
      riskFlags
    };
  });
}

/**
 * Validates and builds a Quotation record linked to an existing RFQ and Sourcing Brief.
 * Never mutates the RFQ or invents missing commercial values.
 *
 * @param {object} params
 * @returns {{ ok: boolean, quotation?: object, errors?: Record<string, string> }}
 */
export function buildQuotationRecord({
  brief,
  rfq,
  supplier,
  quotationInput = {},
  existingQuotation = null,
  nowIso = new Date().toISOString()
}) {
  const errors = {};

  if (!brief?.id) {
    errors.brief = 'A valid Sourcing Brief is required.';
  }
  if (!rfq?.id) {
    errors.rfq = 'A valid existing RFQ is required before entering a quotation.';
  }
  if (!supplier?.id) {
    errors.supplier = 'A valid Supplier ID is required.';
  }

  if (rfq?.id && brief?.id && rfq.sourcingBriefId !== brief.id) {
    errors.rfq = `RFQ "${rfq.id}" does not belong to Sourcing Brief "${brief.id}".`;
  }
  if (rfq?.id && supplier?.id && rfq.supplierId !== supplier.id) {
    errors.supplier = `RFQ "${rfq.id}" is issued for "${rfq.supplierId}", not "${supplier.id}".`;
  }

  const currency = String(quotationInput.currency ?? '').trim().toUpperCase();
  if (!isValidCurrencyCode(currency)) {
    errors.currency = 'Currency must be a valid 3-letter ISO code (e.g., USD, INR, EUR).';
  }

  const unitPrice = Number(quotationInput.unitPrice);
  if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
    errors.unitPrice = 'Unit Price must be a positive number greater than 0.';
  }

  const quantity = Number(quotationInput.quantity);
  if (!Number.isFinite(quantity) || quantity <= 0) {
    errors.quantity = 'Quantity must be a positive number greater than 0.';
  }

  const validityDate = String(quotationInput.validityDate ?? '').trim();
  if (!isValidIsoDate(validityDate)) {
    errors.validityDate = 'Quotation Validity Date must be a valid YYYY-MM-DD date.';
  }

  const paymentTerms = String(quotationInput.paymentTerms ?? '').trim();
  if (!paymentTerms) {
    errors.paymentTerms = 'Payment Terms are required.';
  }

  const shippingTerms = String(quotationInput.shippingTerms ?? '').trim();
  if (!shippingTerms) {
    errors.shippingTerms = 'Shipping Terms are required.';
  }

  const technicalCompliance = String(quotationInput.technicalCompliance ?? '').trim();
  if (!TECHNICAL_COMPLIANCE_STATUSES.includes(technicalCompliance)) {
    errors.technicalCompliance = `Technical Compliance must be one of: ${TECHNICAL_COMPLIANCE_STATUSES.join(', ')}.`;
  }

  const freightRes = parseOptionalNonNegativeNumber(quotationInput.freightCost, 'Freight');
  if (!freightRes.ok) errors.freightCost = freightRes.error;

  const dutiesRes = parseOptionalNonNegativeNumber(quotationInput.dutiesCost, 'Duties');
  if (!dutiesRes.ok) errors.dutiesCost = dutiesRes.error;

  const otherRes = parseOptionalNonNegativeNumber(quotationInput.otherCosts, 'Other Costs');
  if (!otherRes.ok) errors.otherCosts = otherRes.error;

  let leadTimeDays = null;
  if (
    quotationInput.leadTimeDays !== undefined &&
    quotationInput.leadTimeDays !== null &&
    String(quotationInput.leadTimeDays).trim() !== ''
  ) {
    const parsedLead = Number(quotationInput.leadTimeDays);
    if (!Number.isFinite(parsedLead) || parsedLead <= 0) {
      errors.leadTimeDays = 'Lead Time (days) must be a positive number when provided.';
    } else {
      leadTimeDays = parsedLead;
    }
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  const preservedUnitPrice = Number(unitPrice.toFixed(4));
  const preservedQuantity = Number(quantity);
  const totals = calculateQuotationTotals({
    unitPrice: preservedUnitPrice,
    quantity: preservedQuantity,
    freightCost: freightRes.value,
    dutiesCost: dutiesRes.value,
    otherCosts: otherRes.value
  });

  const normalizedFields = {
    currency,
    unitPrice: preservedUnitPrice,
    quantity: preservedQuantity,
    unitOfMeasure: String(
      quotationInput.unitOfMeasure ?? rfq.unitOfMeasure ?? ''
    ).trim() || 'Not Provided',
    freightCost: freightRes.value,
    dutiesCost: dutiesRes.value,
    otherCosts: otherRes.value,
    leadTimeDays,
    paymentTerms,
    shippingTerms,
    validityDate,
    technicalCompliance,
    complianceNotes: String(quotationInput.complianceNotes ?? '').trim()
  };

  const { deviations, riskFlags } = detectRfqDeviationsAndRisks({
    quotationFields: normalizedFields,
    rfq
  });

  const quotation = {
    id: existingQuotation?.id || buildQuotationId(rfq.id),
    sourcingBriefId: brief.id,
    rfqId: rfq.id,
    rfqStatusSnapshot: rfq.status,
    supplierId: supplier.id,
    supplierName: supplier.name,
    ...normalizedFields,
    extendedPrice: totals.extendedPrice,
    totalQuotedCost: totals.totalQuotedCost,
    calculationFormula: totals.formula,
    deviations,
    riskFlags,
    status: 'Submitted',
    approvalState: 'Pending Module 6 Human Selection',
    createdAt: existingQuotation?.createdAt || nowIso,
    updatedAt: nowIso,
    isSynthetic: true
  };

  return { ok: true, quotation };
}

/**
 * Analyzes quotations grouped strictly by currency.
 * Never compares or ranks unlike currencies against one another.
 *
 * @param {object[]} quotations
 * @returns {{ currencySummaries: object[], hasMixedCurrencies: boolean, currenciesPresent: string[], explanation: string }}
 */
export function analyzeQuotations(quotations = []) {
  const byCurrency = new Map();

  for (const quote of quotations) {
    const curr = String(quote?.currency || '').toUpperCase();
    if (!curr) continue;
    if (!byCurrency.has(curr)) {
      byCurrency.set(curr, []);
    }
    byCurrency.get(curr).push(quote);
  }

  const currenciesPresent = Array.from(byCurrency.keys()).sort();
  const hasMixedCurrencies = currenciesPresent.length > 1;
  const currencySummaries = [];

  for (const curr of currenciesPresent) {
    const group = [...byCurrency.get(curr)].sort(
      (a, b) => a.totalQuotedCost - b.totalQuotedCost
    );
    const lowest = group[0];
    const highest = group[group.length - 1];
    const spreadAmount = Number((highest.totalQuotedCost - lowest.totalQuotedCost).toFixed(2));
    const spreadPct =
      lowest.totalQuotedCost > 0
        ? Number(((spreadAmount / lowest.totalQuotedCost) * 100).toFixed(2))
        : 0;

    currencySummaries.push({
      currency: curr,
      count: group.length,
      lowestSupplierId: lowest.supplierId,
      lowestSupplierName: lowest.supplierName,
      lowestTotal: lowest.totalQuotedCost,
      highestTotal: highest.totalQuotedCost,
      spreadAmount,
      spreadPct
    });
  }

  let explanation = 'No quotations submitted yet for this Sourcing Brief.';
  if (quotations.length > 0 && hasMixedCurrencies) {
    explanation =
      `Mixed currencies detected (${currenciesPresent.join(', ')}). ` +
      `Direct cross-currency comparison or ranking is blocked without a documented exchange rate. ` +
      `Variance is shown separately per currency; final supplier selection belongs to Module 6.`;
  } else if (currencySummaries.length === 1) {
    const s = currencySummaries[0];
    explanation =
      s.count > 1
        ? `Analyzed ${s.count} ${s.currency} quotations. Lowest total quoted cost: ${s.lowestSupplierName} (${s.currency} ${s.lowestTotal}); ` +
          `price variance spread: ${s.currency} ${s.spreadAmount} (${s.spreadPct}%). Decision support only—final selection belongs to Module 6.`
        : `1 ${s.currency} quotation recorded (${s.lowestSupplierName}: ${s.currency} ${s.lowestTotal}). ` +
          `Enter additional quotations to compute multi-supplier variance. Final selection belongs to Module 6.`;
  }

  return {
    currencySummaries,
    hasMixedCurrencies,
    currenciesPresent,
    explanation
  };
}
