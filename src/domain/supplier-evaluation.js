import { assessSupplierFit } from './supplier-intelligence.js';

/**
 * Allowed lifecycle statuses for a Supplier Evaluation record.
 * Completing an evaluation is strictly distinct from approving or selecting a supplier.
 */
export const EVALUATION_STATUSES = ['Draft', 'Completed'];

const WEIGHT_SUM_TOLERANCE = 0.001;

/**
 * Generates the deterministic composite identifier for a (brief, supplier) pair.
 * Using a deterministic ID ensures duplicate evaluation records cannot be created
 * for the same Sourcing Brief and Supplier.
 *
 * @param {string} sourcingBriefId
 * @param {string} supplierId
 * @returns {string}
 */
export function buildEvaluationId(sourcingBriefId, supplierId) {
  return `${String(sourcingBriefId || '').trim()}__${String(supplierId || '').trim()}`;
}

/**
 * Validates that a Sourcing Brief's evaluation criteria are non-empty, have positive
 * weights, and total exactly 100%.
 *
 * @param {Array<{ name: string, weight: number }>} criteria
 * @returns {{ valid: boolean, error?: string }}
 */
export function validateCriteriaWeights(criteria) {
  if (!Array.isArray(criteria) || criteria.length === 0) {
    return { valid: false, error: 'Sourcing Brief has no evaluation criteria defined.' };
  }

  let sum = 0;
  for (let i = 0; i < criteria.length; i += 1) {
    const item = criteria[i];
    const name = String(item?.name ?? '').trim();
    const weight = Number(item?.weight);
    if (!name) {
      return { valid: false, error: `Evaluation criterion #${i + 1} is missing a name.` };
    }
    if (!Number.isFinite(weight) || weight <= 0) {
      return {
        valid: false,
        error: `Criterion "${name}" must have a positive weight greater than 0.`
      };
    }
    sum += weight;
  }

  if (Math.abs(sum - 100) > WEIGHT_SUM_TOLERANCE) {
    return {
      valid: false,
      error: `Evaluation criteria weights must total 100% (currently ${Number(sum.toFixed(2))}%).`
    };
  }

  return { valid: true };
}

/**
 * Validates human-entered criterion scores and computes the deterministic weighted score.
 * Never invents missing scores; missing inputs are flagged explicitly.
 *
 * @param {Array<{ name: string, weight: number }>} criteria
 * @param {Array<{ criterionName: string, score?: number|string|null, comment?: string }>} rawScores
 * @returns {{ valid: boolean, errors: Record<string, string>, normalizedScores: object[], weightedScore: number, isComplete: boolean, missingCriteria: string[] }}
 */
export function calculateWeightedEvaluation(criteria, rawScores = []) {
  const errors = {};
  const weightCheck = validateCriteriaWeights(criteria);
  if (!weightCheck.valid) {
    errors.criteria = weightCheck.error;
    return {
      valid: false,
      errors,
      normalizedScores: [],
      weightedScore: 0,
      isComplete: false,
      missingCriteria: []
    };
  }

  const scoreByName = new Map();
  for (const entry of Array.isArray(rawScores) ? rawScores : []) {
    const key = String(entry?.criterionName ?? '').trim();
    if (key) {
      scoreByName.set(key, entry);
    }
  }

  const normalizedScores = [];
  const missingCriteria = [];
  let weightedTotal = 0;

  for (const criterion of criteria) {
    const entry = scoreByName.get(criterion.name) || {};
    const rawVal = entry.score;
    const comment = String(entry.comment ?? '').trim();
    const hasValue = rawVal !== undefined && rawVal !== null && String(rawVal).trim() !== '';

    if (!hasValue) {
      missingCriteria.push(criterion.name);
      normalizedScores.push({
        criterionName: criterion.name,
        weight: Number(criterion.weight),
        score: null,
        weightedPoints: 0,
        comment
      });
      continue;
    }

    const numericScore = Number(rawVal);
    if (!Number.isFinite(numericScore) || numericScore < 0 || numericScore > 100) {
      errors[`score:${criterion.name}`] =
        `Score for "${criterion.name}" must be a number between 0 and 100.`;
      normalizedScores.push({
        criterionName: criterion.name,
        weight: Number(criterion.weight),
        score: null,
        weightedPoints: 0,
        comment
      });
      continue;
    }

    const weightedPoints = Number(((numericScore * Number(criterion.weight)) / 100).toFixed(2));
    weightedTotal += (numericScore * Number(criterion.weight)) / 100;

    normalizedScores.push({
      criterionName: criterion.name,
      weight: Number(criterion.weight),
      score: numericScore,
      weightedPoints,
      comment
    });
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    normalizedScores,
    weightedScore: Number(weightedTotal.toFixed(2)),
    isComplete: missingCriteria.length === 0 && Object.keys(errors).length === 0,
    missingCriteria
  };
}

/**
 * Formats a side-by-side comparison row for a shortlisted supplier.
 * Missing fields are explicitly labeled "Not Provided" rather than invented.
 *
 * @param {object} supplier
 * @param {object|null} evaluation
 * @param {object|null} fitAssessment
 * @returns {object}
 */
export function buildSupplierComparisonRow(supplier, evaluation, fitAssessment) {
  const formatList = (arr) =>
    Array.isArray(arr) && arr.length > 0 ? arr.join(', ') : 'Not Provided';

  const locations = [
    supplier?.country || '',
    ...(Array.isArray(supplier?.operatingLocations) ? supplier.operatingLocations : [])
  ].filter(Boolean);

  return {
    supplierId: supplier?.id || 'Not Provided',
    name: supplier?.name || 'Not Provided',
    category: supplier?.category || 'Not Provided',
    status: supplier?.status || 'Not Provided',
    capabilities: formatList(supplier?.capabilities),
    certifications: formatList(supplier?.certifications),
    location: locations.length > 0 ? locations.join(' — ') : 'Not Provided',
    leadTime:
      Number.isFinite(Number(supplier?.leadTimeDays)) && supplier?.leadTimeDays !== null
        ? `${supplier.leadTimeDays} days`
        : 'Not Provided',
    moq:
      supplier?.moq !== null && supplier?.moq !== undefined
        ? `${supplier.moq} ${supplier.moqUnit || ''}`.trim()
        : 'Not Provided',
    dataOrigin: supplier?.isSynthetic
      ? 'Synthetic Demo Data (Unverified)'
      : 'Verified Record',
    eligibilityPassed: Boolean(fitAssessment?.eligibilityPassed),
    fitLevel: fitAssessment?.fitLevel || 'Not Provided',
    evaluationStatus: evaluation?.status || 'Not Started',
    weightedScore:
      evaluation && typeof evaluation.weightedScore === 'number'
        ? evaluation.weightedScore
        : null,
    isComplete: Boolean(evaluation?.isComplete),
    hasEvaluatorComments:
      Boolean(evaluation?.evaluatorNotes) ||
      Boolean(evaluation?.criteriaScores?.some((c) => Boolean(c.comment)))
  };
}

/**
 * Validates and builds an evaluation record for persistence in Forge KVS.
 * Enforces:
 * - Mandatory eligibility separation (ineligible suppliers cannot be recommended).
 * - Complete scores required before marking status as "Completed".
 * - Deterministic composite ID to prevent duplicate records.
 * - Explicit human decision boundary (never auto-approves or selects).
 *
 * @param {object} params
 * @returns {{ ok: boolean, evaluation?: object, errors?: Record<string, string> }}
 */
export function buildSupplierEvaluationRecord({
  brief,
  supplier,
  criteriaScores,
  evaluatorNotes = '',
  status = 'Draft',
  existingEvaluation = null,
  nowIso = new Date().toISOString()
}) {
  const errors = {};

  if (!brief || !brief.id) {
    errors.brief = 'A valid Sourcing Brief is required.';
  }
  if (!supplier || !supplier.id) {
    errors.supplier = 'A valid Supplier is required.';
  }

  const targetStatus = String(status || 'Draft').trim();
  if (!EVALUATION_STATUSES.includes(targetStatus)) {
    errors.status = `Evaluation status must be one of: ${EVALUATION_STATUSES.join(', ')}.`;
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  const scoreResult = calculateWeightedEvaluation(brief.evaluationCriteria, criteriaScores);
  if (!scoreResult.valid) {
    return { ok: false, errors: scoreResult.errors };
  }

  if (targetStatus === 'Completed' && !scoreResult.isComplete) {
    return {
      ok: false,
      errors: {
        status: `Cannot mark evaluation Completed while criterion score(s) are missing: ${scoreResult.missingCriteria.join(', ')}.`
      }
    };
  }

  const fitAssessment = assessSupplierFit(supplier, brief);
  const eligibilityPassed = Boolean(fitAssessment.eligibilityPassed);

  const evaluation = {
    id: existingEvaluation?.id || buildEvaluationId(brief.id, supplier.id),
    sourcingBriefId: brief.id,
    supplierId: supplier.id,
    criteriaScores: scoreResult.normalizedScores,
    weightedScore: scoreResult.weightedScore,
    isComplete: scoreResult.isComplete,
    missingCriteria: scoreResult.missingCriteria,
    eligibilityPassed,
    eligibilitySummary: fitAssessment.explanation,
    recommendationEligible:
      eligibilityPassed && scoreResult.isComplete && targetStatus === 'Completed',
    evaluatorNotes: String(evaluatorNotes ?? '').trim(),
    status: targetStatus,
    approvalState: 'Pending Human Selection (Not Approved)',
    createdAt: existingEvaluation?.createdAt || nowIso,
    updatedAt: nowIso,
    isSynthetic: true
  };

  return { ok: true, evaluation };
}

/**
 * Produces a deterministic comparison summary across evaluated shortlisted suppliers.
 * Only eligible, completed evaluations may be surfaced as a top decision-support
 * candidate; human approval remains mandatory.
 *
 * @param {object[]} evaluations
 * @returns {{ topCandidateSupplierId: string|null, topCandidateScore: number|null, ineligibleSupplierIds: string[], incompleteSupplierIds: string[], explanation: string }}
 */
export function summarizeEvaluations(evaluations = []) {
  const ineligibleSupplierIds = [];
  const incompleteSupplierIds = [];
  const eligibleCompleted = [];

  for (const ev of evaluations) {
    if (!ev.eligibilityPassed) {
      ineligibleSupplierIds.push(ev.supplierId);
      continue;
    }
    if (ev.status !== 'Completed' || !ev.isComplete) {
      incompleteSupplierIds.push(ev.supplierId);
      continue;
    }
    eligibleCompleted.push(ev);
  }

  eligibleCompleted.sort((a, b) => {
    const scoreDiff = (b.weightedScore || 0) - (a.weightedScore || 0);
    if (scoreDiff !== 0) {
      return scoreDiff;
    }
    return String(a.supplierId).localeCompare(String(b.supplierId));
  });

  const top = eligibleCompleted[0] || null;
  const explanation = top
    ? `Highest-scoring eligible completed evaluation: ${top.supplierId} (${top.weightedScore}/100). ` +
      `This is decision support only—explicit human approval is mandatory before supplier selection.`
    : `No eligible completed evaluation is ready for recommendation yet. ` +
      `Complete scoring for an eligible supplier; human approval remains mandatory.`;

  return {
    topCandidateSupplierId: top ? top.supplierId : null,
    topCandidateScore: top ? top.weightedScore : null,
    ineligibleSupplierIds,
    incompleteSupplierIds,
    explanation
  };
}
