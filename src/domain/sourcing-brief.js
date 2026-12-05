import crypto from 'node:crypto';

/**
 * Allowed lifecycle statuses for a Sourcing Brief.
 * Status transitions are always triggered explicitly by a human user.
 */
export const BRIEF_STATUSES = ['Draft', 'In Review', 'Approved', 'Archived'];

/**
 * Default weighted evaluation criteria applied to new Sourcing Briefs.
 * Weights must always be positive numbers that total exactly 100%.
 */
export const DEFAULT_EVALUATION_CRITERIA = [
  { name: 'Price', weight: 40 },
  { name: 'Quality & Compliance', weight: 35 },
  { name: 'Lead Time', weight: 25 }
];

const JIRA_ISSUE_KEY_REGEX = /^[A-Z][A-Z0-9_]+-\d+$/;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const WEIGHT_SUM_TOLERANCE = 0.001;

/**
 * Generates a collision-resistant Sourcing Brief ID without relying on a
 * non-atomic sequential counter in Forge KVS.
 *
 * @returns {string} Unique ID formatted as SB-YYYYMMDD-XXXXXXXX
 */
export function generateBriefId() {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randomPart = crypto.randomUUID().slice(0, 8).toUpperCase();
  return `SB-${datePart}-${randomPart}`;
}

/**
 * Normalizes requirements from either a multiline/semicolon string or an array
 * into a clean array of non-empty requirement strings.
 *
 * @param {string|string[]} rawRequirements
 * @returns {string[]}
 */
export function parseRequirements(rawRequirements) {
  if (Array.isArray(rawRequirements)) {
    return rawRequirements
      .map((item) => String(item ?? '').trim())
      .filter((item) => item.length > 0);
  }

  if (typeof rawRequirements === 'string') {
    return rawRequirements
      .split(/\r?\n|;/)
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
  }

  return [];
}

/**
 * Checks whether a string is a valid calendar date in YYYY-MM-DD format.
 * Uses UTC date round-tripping so invalid dates like 2026-02-30 are rejected.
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
 * Returns true if the given valid YYYY-MM-DD date is strictly before today's UTC date.
 * Used to surface a non-blocking warning while still allowing demo/historical dates.
 *
 * @param {string} dateStr
 * @param {string} [referenceDateStr] Optional YYYY-MM-DD override for deterministic tests
 * @returns {boolean}
 */
export function isPastDate(dateStr, referenceDateStr) {
  if (!isValidIsoDate(dateStr)) {
    return false;
  }
  const today = referenceDateStr || new Date().toISOString().slice(0, 10);
  return dateStr.trim() < today;
}

/**
 * Normalizes evaluation criteria entries into `{ name, weight }` objects.
 *
 * @param {Array<{ name?: string, weight?: number|string }>} rawCriteria
 * @returns {Array<{ name: string, weight: number }>}
 */
export function normalizeEvaluationCriteria(rawCriteria) {
  if (!Array.isArray(rawCriteria)) {
    return [];
  }

  return rawCriteria.map((entry) => ({
    name: String(entry?.name ?? '').trim(),
    weight: Number(entry?.weight)
  }));
}

/**
 * Normalizes optional Jira issue keys from a comma/whitespace-separated string
 * or an array into a deduplicated list of uppercase keys (e.g. ["PROC-12"]).
 *
 * @param {string|string[]|undefined|null} rawKeys
 * @returns {{ validKeys: string[], invalidKeys: string[] }}
 */
export function normalizeLinkedIssueKeys(rawKeys) {
  const tokens = Array.isArray(rawKeys)
    ? rawKeys.map((item) => String(item ?? '').trim().toUpperCase())
    : typeof rawKeys === 'string'
      ? rawKeys
          .split(/[\s,;]+/)
          .map((item) => item.trim().toUpperCase())
      : [];

  const validSet = new Set();
  const invalidKeys = [];

  for (const token of tokens) {
    if (!token) {
      continue;
    }
    if (JIRA_ISSUE_KEY_REGEX.test(token)) {
      validSet.add(token);
    } else {
      invalidKeys.push(token);
    }
  }

  return {
    validKeys: Array.from(validSet),
    invalidKeys
  };
}

/**
 * Validates and normalizes Sourcing Brief input deterministically.
 *
 * @param {object} input Raw Sourcing Brief payload from the UI or resolver
 * @param {object} [options] Optional test overrides (e.g., referenceDateStr)
 * @returns {{ valid: boolean, errors: Record<string, string>, warnings: string[], normalized: object }}
 */
export function validateSourcingBrief(input, options = {}) {
  const errors = {};
  const warnings = [];

  const title = String(input?.title ?? '').trim();
  const businessNeed = String(input?.businessNeed ?? '').trim();
  const scope = String(input?.scope ?? '').trim();
  const requirements = parseRequirements(input?.requirements);
  const targetDate = String(input?.targetDate ?? '').trim();
  const status = String(input?.status ?? 'Draft').trim() || 'Draft';
  const evaluationCriteria = normalizeEvaluationCriteria(input?.evaluationCriteria);
  const { validKeys: linkedIssueKeys, invalidKeys } = normalizeLinkedIssueKeys(
    input?.linkedIssueKeys
  );

  if (title.length < 3 || title.length > 150) {
    errors.title = 'Title must be between 3 and 150 characters.';
  }

  if (businessNeed.length < 10) {
    errors.businessNeed = 'Business Need must be at least 10 characters.';
  }

  if (scope.length < 5) {
    errors.scope = 'Scope must be at least 5 characters.';
  }

  if (requirements.length === 0) {
    errors.requirements = 'Provide at least one requirement.';
  }

  if (!isValidIsoDate(targetDate)) {
    errors.targetDate = 'Target Date must be a valid calendar date in YYYY-MM-DD format.';
  } else if (isPastDate(targetDate, options.referenceDateStr)) {
    warnings.push(
      `Target Date (${targetDate}) is in the past. Saved as allowed, but review timeline before issuing an RFQ.`
    );
  }

  if (evaluationCriteria.length === 0) {
    errors.evaluationCriteria = 'Provide at least one evaluation criterion.';
  } else {
    let weightSum = 0;
    let criteriaError = '';

    for (let i = 0; i < evaluationCriteria.length; i += 1) {
      const item = evaluationCriteria[i];
      if (!item.name) {
        criteriaError = `Criterion #${i + 1} must have a non-empty name.`;
        break;
      }
      if (!Number.isFinite(item.weight) || item.weight <= 0) {
        criteriaError = `Criterion "${item.name}" must have a positive weight greater than 0.`;
        break;
      }
      weightSum += item.weight;
    }

    if (!criteriaError && Math.abs(weightSum - 100) > WEIGHT_SUM_TOLERANCE) {
      criteriaError = `Evaluation criteria weights must total exactly 100% (currently ${Number(weightSum.toFixed(2))}%).`;
    }

    if (criteriaError) {
      errors.evaluationCriteria = criteriaError;
    }
  }

  if (!BRIEF_STATUSES.includes(status)) {
    errors.status = `Status must be one of: ${BRIEF_STATUSES.join(', ')}.`;
  }

  if (invalidKeys.length > 0) {
    errors.linkedIssueKeys = `Invalid Jira issue key format: ${invalidKeys.join(', ')} (expected e.g. PROC-12).`;
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    warnings,
    normalized: {
      id: input?.id ? String(input.id).trim() : generateBriefId(),
      title,
      businessNeed,
      scope,
      requirements,
      targetDate,
      evaluationCriteria,
      status,
      linkedIssueKeys
    }
  };
}

/**
 * Builds a complete Sourcing Brief record ready for @forge/kvs persistence.
 * Throws or returns validation details cleanly via `{ ok, brief, errors, warnings }`.
 *
 * @param {object} input
 * @param {object} [options]
 * @returns {{ ok: boolean, brief?: object, errors?: Record<string, string>, warnings: string[] }}
 */
export function createSourcingBriefRecord(input, options = {}) {
  const validation = validateSourcingBrief(input, options);
  if (!validation.valid) {
    return {
      ok: false,
      errors: validation.errors,
      warnings: validation.warnings
    };
  }

  const nowIso = options.nowIso || new Date().toISOString();
  // Always generate a fresh collision-resistant ID on creation so a
  // caller-supplied `id` can never overwrite an existing KVS record.
  const brief = {
    ...validation.normalized,
    id: generateBriefId(),
    createdAt: nowIso,
    updatedAt: nowIso,
    isSynthetic: true
  };

  return {
    ok: true,
    brief,
    warnings: validation.warnings
  };
}

/**
 * Applies a human-triggered status update to an existing Sourcing Brief.
 *
 * @param {object} brief Existing Sourcing Brief record
 * @param {string} nextStatus Target status from BRIEF_STATUSES
 * @param {string} [nowIso]
 * @returns {{ ok: boolean, brief?: object, error?: string }}
 */
export function applyBriefStatusUpdate(brief, nextStatus, nowIso = new Date().toISOString()) {
  if (!brief || typeof brief !== 'object') {
    return { ok: false, error: 'Sourcing Brief not found.' };
  }

  const target = String(nextStatus ?? '').trim();
  if (!BRIEF_STATUSES.includes(target)) {
    return {
      ok: false,
      error: `Invalid status "${target}". Allowed values: ${BRIEF_STATUSES.join(', ')}.`
    };
  }

  return {
    ok: true,
    brief: {
      ...brief,
      status: target,
      updatedAt: nowIso
    }
  };
}

/**
 * Returns synthetic demo Sourcing Briefs for zero-cost development and demos.
 * Matches the synthetic supplier themes in data/sample/suppliers.json.
 *
 * @returns {object[]}
 */
export function getSyntheticDemoBriefs() {
  return [
    {
      id: 'SB-DEMO-001',
      title: 'Corrugated Packaging & Custom Cartons Q3 Replenishment',
      businessNeed:
        'Consolidate regional corrugated carton sourcing to reduce damage rates and improve lead-time predictability across fulfillment centers.',
      scope:
        'Annual supply of 500,000 custom-printed double-wall corrugated cartons across three standard box sizes (synthetic demo scope).',
      requirements: [
        'FSC-certified or recycled corrugated board (minimum 32 ECT)',
        'Custom 2-color water-based ink exterior branding',
        'Palletized delivery within 14 calendar days of PO release'
      ],
      targetDate: '2026-09-30',
      evaluationCriteria: [
        { name: 'Price', weight: 40 },
        { name: 'Quality & Compliance', weight: 35 },
        { name: 'Lead Time', weight: 25 }
      ],
      status: 'In Review',
      linkedIssueKeys: [],
      createdAt: '2026-06-01T09:00:00.000Z',
      updatedAt: '2026-06-01T09:00:00.000Z',
      isSynthetic: true
    },
    {
      id: 'SB-DEMO-002',
      title: 'Industrial Fasteners & Light Assembly Kit Supply',
      businessNeed:
        'Establish a qualified secondary supplier for standardized industrial fastener kits to mitigate single-source disruption risk.',
      scope:
        'Quarterly replenishment of 25,000 pre-bagged stainless steel fastener and bracket kits for warehouse maintenance.',
      requirements: [
        'Full material traceability and lot-level inspection certificates',
        'RoHS-compliant zinc or stainless finishes',
        'Minimum 98% on-time-in-full (OTIF) SLA commitment'
      ],
      targetDate: '2026-10-15',
      evaluationCriteria: [
        { name: 'Price', weight: 40 },
        { name: 'Quality & Compliance', weight: 35 },
        { name: 'Lead Time', weight: 25 }
      ],
      status: 'Draft',
      linkedIssueKeys: [],
      createdAt: '2026-06-02T10:30:00.000Z',
      updatedAt: '2026-06-02T10:30:00.000Z',
      isSynthetic: true
    }
  ];
}
