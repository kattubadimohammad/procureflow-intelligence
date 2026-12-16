/**
 * Pure, deterministic domain logic for Module 2: Supplier Discovery & Intelligence.
 *
 * All supplier profiles, performance indicators, and fit assessments in this
 * module are built on synthetic demo data and transparent rules—never opaque AI
 * scores or external APIs.
 */

export const SUPPLIER_STATUSES = ['Active', 'Provisional', 'Under Review', 'Inactive'];

const KNOWN_CERTIFICATION_KEYWORDS = [
  'ISO 9001',
  'ISO 14001',
  'FSC',
  'ROHS',
  'SOC 2',
  'GMP',
  'OHSAS 18001'
];

/**
 * Generic procurement words that must never qualify a supplier on their own
 * during mandatory category/capability eligibility checks.
 */
const GENERIC_NON_PRODUCT_TOKENS = new Set([
  'custom',
  'delivery',
  'general',
  'light',
  'based',
  'supplies',
  'supply',
  'materials',
  'material',
  'products',
  'product',
  'services',
  'service',
  'standard',
  'technical',
  'documentation',
  'warehouse',
  'regional',
  'annual',
  'quarterly',
  'replenishment',
  'works',
  'partners',
  'partner'
]);

/**
 * Returns the canonical synthetic supplier directory for zero-cost development
 * and demonstrations. Extends the synthetic examples in data/sample/suppliers.json.
 *
 * @returns {object[]}
 */
export function getSyntheticSuppliers() {
  return [
    {
      id: 'SUP-001',
      name: 'Northstar Packaging Co.',
      category: 'Packaging Materials',
      country: 'United States',
      operatingLocations: ['Chicago, IL', 'Dallas, TX'],
      capabilities: ['corrugated packaging', 'custom cartons', 'water-based ink printing', 'palletized delivery'],
      certifications: ['ISO 9001', 'FSC Certified'],
      yearsInBusiness: 14,
      moq: 5000,
      moqUnit: 'cartons',
      leadTimeDays: 12,
      status: 'Active',
      summary: 'Synthetic regional manufacturer specializing in custom corrugated cartons and retail-ready packaging.',
      performanceIndicators: {
        onTimeRatePct: 96,
        qualityPassRatePct: 99,
        responseSlaHours: 12,
        isSynthetic: true,
        disclaimer: 'Synthetic demo indicator only; not verified real-world performance.'
      },
      dataSource: 'Synthetic Demo Directory (Not Verified)',
      lastUpdated: '2026-12-01',
      isSynthetic: true
    },
    {
      id: 'SUP-002',
      name: 'Evergreen Supply Works',
      category: 'General Merchandise & Assembly',
      country: 'United States',
      operatingLocations: ['Columbus, OH', 'Atlanta, GA'],
      capabilities: ['general merchandise', 'light assembly', 'kitting', 'warehouse consumables'],
      certifications: ['ISO 9001'],
      yearsInBusiness: 9,
      moq: 1000,
      moqUnit: 'kits',
      leadTimeDays: 15,
      status: 'Provisional',
      summary: 'Synthetic general sourcing and light assembly partner for standardized facility and fulfillment kits.',
      performanceIndicators: {
        onTimeRatePct: 91,
        qualityPassRatePct: 95,
        responseSlaHours: 24,
        isSynthetic: true,
        disclaimer: 'Synthetic demo indicator only; not verified real-world performance.'
      },
      dataSource: 'Synthetic Demo Directory (Not Verified)',
      lastUpdated: '2026-12-01',
      isSynthetic: true
    },
    {
      id: 'SUP-003',
      name: 'BlueRiver Industrial Partners',
      category: 'Industrial Components',
      country: 'Canada',
      operatingLocations: ['Toronto, ON', 'Detroit, MI'],
      capabilities: ['industrial components', 'stainless fasteners', 'material traceability', 'technical documentation'],
      certifications: ['ISO 9001', 'RoHS Compliant'],
      yearsInBusiness: 18,
      moq: 2500,
      moqUnit: 'units',
      leadTimeDays: 10,
      status: 'Active',
      summary: 'Synthetic industrial fastener and hardware supplier with lot-level traceability documentation.',
      performanceIndicators: {
        onTimeRatePct: 98,
        qualityPassRatePct: 99,
        responseSlaHours: 8,
        isSynthetic: true,
        disclaimer: 'Synthetic demo indicator only; not verified real-world performance.'
      },
      dataSource: 'Synthetic Demo Directory (Not Verified)',
      lastUpdated: '2026-12-01',
      isSynthetic: true
    },
    {
      id: 'SUP-004',
      name: 'GreenLeaf EcoCartons Ltd.',
      category: 'Packaging Materials',
      country: 'United Kingdom',
      operatingLocations: ['Manchester, UK', 'Birmingham, UK'],
      capabilities: ['corrugated packaging', 'recycled mailers', 'custom cartons', 'water-based ink printing'],
      certifications: ['ISO 14001', 'FSC Certified'],
      yearsInBusiness: 11,
      moq: 10000,
      moqUnit: 'cartons',
      leadTimeDays: 21,
      status: 'Active',
      summary: 'Synthetic sustainable packaging specialist focused on recycled corrugated board and eco-friendly inks.',
      performanceIndicators: {
        onTimeRatePct: 94,
        qualityPassRatePct: 97,
        responseSlaHours: 16,
        isSynthetic: true,
        disclaimer: 'Synthetic demo indicator only; not verified real-world performance.'
      },
      dataSource: 'Synthetic Demo Directory (Not Verified)',
      lastUpdated: '2026-12-01',
      isSynthetic: true
    },
    {
      id: 'SUP-005',
      name: 'Apex Precision Fasteners',
      category: 'Industrial Components',
      country: 'India',
      operatingLocations: ['Pune, IN', 'Chennai, IN'],
      capabilities: ['stainless fasteners', 'cnc brackets', 'light assembly', 'rohs zinc finishes'],
      certifications: ['ISO 9001', 'RoHS Compliant', 'ISO 14001'],
      yearsInBusiness: 16,
      moq: 5000,
      moqUnit: 'kits',
      leadTimeDays: 18,
      status: 'Under Review',
      summary: 'Synthetic precision hardware and bracket manufacturer serving high-volume industrial replenishment.',
      performanceIndicators: {
        onTimeRatePct: 93,
        qualityPassRatePct: 98,
        responseSlaHours: 18,
        isSynthetic: true,
        disclaimer: 'Synthetic demo indicator only; not verified real-world performance.'
      },
      dataSource: 'Synthetic Demo Directory (Not Verified)',
      lastUpdated: '2026-12-01',
      isSynthetic: true
    },
    {
      id: 'SUP-006',
      name: 'Harborline Logistics & Fulfillment',
      category: 'Logistics & Warehousing',
      country: 'United States',
      operatingLocations: ['Seattle, WA', 'Los Angeles, CA'],
      capabilities: ['palletized delivery', 'cross-docking', 'regional freight', 'kitting'],
      certifications: ['ISO 9001'],
      yearsInBusiness: 7,
      moq: null,
      moqUnit: 'N/A',
      leadTimeDays: 5,
      status: 'Inactive',
      summary: 'Synthetic west-coast logistics and cross-docking provider currently marked inactive in demo directory.',
      performanceIndicators: {
        onTimeRatePct: 88,
        qualityPassRatePct: 94,
        responseSlaHours: 24,
        isSynthetic: true,
        disclaimer: 'Synthetic demo indicator only; not verified real-world performance.'
      },
      dataSource: 'Synthetic Demo Directory (Not Verified)',
      lastUpdated: '2026-12-01',
      isSynthetic: true
    }
  ];
}

/**
 * Extracts unique sorted filter dropdown options from a supplier directory.
 *
 * @param {object[]} suppliers
 * @returns {{ categories: string[], locations: string[], certifications: string[], statuses: string[], capabilities: string[] }}
 */
export function getSupplierFilterOptions(suppliers) {
  const categories = new Set();
  const locations = new Set();
  const certifications = new Set();
  const statuses = new Set();
  const capabilities = new Set();

  for (const supplier of suppliers || []) {
    if (supplier.category) categories.add(supplier.category);
    if (supplier.country) locations.add(supplier.country);
    if (supplier.status) statuses.add(supplier.status);
    for (const loc of supplier.operatingLocations || []) {
      if (loc) locations.add(loc);
    }
    for (const cert of supplier.certifications || []) {
      if (cert) certifications.add(cert);
    }
    for (const cap of supplier.capabilities || []) {
      if (cap) capabilities.add(cap);
    }
  }

  return {
    categories: Array.from(categories).sort(),
    locations: Array.from(locations).sort(),
    certifications: Array.from(certifications).sort(),
    statuses: Array.from(statuses).sort(),
    capabilities: Array.from(capabilities).sort()
  };
}

/**
 * Filters a supplier directory locally using deterministic, case-insensitive rules.
 *
 * @param {object[]} suppliers
 * @param {object} [filters]
 * @returns {object[]}
 */
export function filterSuppliers(suppliers, filters = {}) {
  const query = String(filters.query ?? '').trim().toLowerCase();
  const category = String(filters.category ?? '').trim().toLowerCase();
  const location = String(filters.location ?? '').trim().toLowerCase();
  const certification = String(filters.certification ?? '').trim().toLowerCase();
  const status = String(filters.status ?? '').trim().toLowerCase();
  const capability = String(filters.capability ?? '').trim().toLowerCase();

  return (suppliers || []).filter((supplier) => {
    if (category && String(supplier.category || '').toLowerCase() !== category) {
      return false;
    }

    if (status && String(supplier.status || '').toLowerCase() !== status) {
      return false;
    }

    if (location) {
      const locationHaystack = [supplier.country, ...(supplier.operatingLocations || [])]
        .join(' ')
        .toLowerCase();
      if (!locationHaystack.includes(location)) {
        return false;
      }
    }

    if (certification) {
      const hasCert = (supplier.certifications || []).some(
        (c) => String(c || '').toLowerCase() === certification
      );
      if (!hasCert) {
        return false;
      }
    }

    if (capability) {
      const hasCap = (supplier.capabilities || []).some((cap) =>
        String(cap || '').toLowerCase().includes(capability)
      );
      if (!hasCap) {
        return false;
      }
    }

    if (query) {
      const searchableText = [
        supplier.id,
        supplier.name,
        supplier.category,
        supplier.country,
        supplier.summary,
        ...(supplier.operatingLocations || []),
        ...(supplier.capabilities || []),
        ...(supplier.certifications || [])
      ]
        .join(' ')
        .toLowerCase();

      if (!searchableText.includes(query)) {
        return false;
      }
    }

    return true;
  });
}

/**
 * Extracts explicit certification keywords referenced in a Sourcing Brief.
 *
 * @param {string} briefText
 * @returns {string[]}
 */
function extractRequiredCertifications(briefText) {
  const upper = briefText.toUpperCase();
  return KNOWN_CERTIFICATION_KEYWORDS.filter((cert) => upper.includes(cert));
}

/**
 * Extracts a numeric lead-time requirement in days from brief text (e.g. "14 days", "14-day").
 *
 * @param {string} briefText
 * @returns {number|null}
 */
function extractRequestedLeadTimeDays(briefText) {
  const match = briefText.match(/(\d+)\s*(?:-|\s)?(?:calendar\s+)?days?/i);
  if (!match) {
    return null;
  }
  const days = Number(match[1]);
  return Number.isFinite(days) && days > 0 ? days : null;
}

/**
 * Extracts specific, non-generic domain tokens from a capability or category string.
 *
 * @param {string} text
 * @returns {string[]}
 */
function extractDomainTokens(text) {
  return String(text || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 4 && !GENERIC_NON_PRODUCT_TOKENS.has(t));
}

/**
 * Evaluates mandatory category and product/service capability eligibility.
 * Generic words like "delivery", "custom", or "warehouse" alone cannot pass
 * eligibility; either a full capability phrase or specific domain tokens must match.
 *
 * @param {object} supplier
 * @param {string} briefLower
 * @returns {{ eligible: boolean, matchedCapabilities: string[], matchedCategoryTokens: string[] }}
 */
function checkMandatoryCapabilityEligibility(supplier, briefLower) {
  const supplierCapabilities = Array.isArray(supplier.capabilities) ? supplier.capabilities : [];
  const matchedCapabilities = supplierCapabilities.filter((cap) => {
    const capLower = String(cap || '').toLowerCase().trim();
    if (!capLower) {
      return false;
    }
    if (briefLower.includes(capLower)) {
      return true;
    }
    const domainTokens = extractDomainTokens(capLower);
    return domainTokens.length > 0 && domainTokens.some((token) => briefLower.includes(token));
  });

  const categoryTokens = extractDomainTokens(supplier.category);
  const matchedCategoryTokens = categoryTokens.filter((token) => briefLower.includes(token));

  return {
    eligible: matchedCapabilities.length > 0 || matchedCategoryTokens.length > 0,
    matchedCapabilities,
    matchedCategoryTokens
  };
}

/**
 * Computes a deterministic, explainable fit assessment of a Supplier against a
 * Sourcing Brief.
 *
 * Step 1 (Mandatory Eligibility Gate): Category / product-service capability
 * compatibility is mandatory. If it fails, the supplier is marked "Unsuitable"
 * (fitScore: 0) regardless of certifications, location, or lead time.
 *
 * Step 2 (Weighted Scoring, 100 pts total when eligible):
 * - Category / Capability match: 40 pts
 * - Required certifications: 20 pts
 * - Location suitability: 20 pts
 * - Lead-time suitability: 20 pts
 *
 * @param {object} supplier
 * @param {object} brief
 * @returns {{ eligibilityPassed: boolean, fitLevel: string, fitScore: number, matchingRequirements: string[], missingRequirements: string[], explanation: string, isSyntheticAssessment: boolean }}
 */
export function assessSupplierFit(supplier, brief) {
  if (!supplier || !brief) {
    return {
      eligibilityPassed: false,
      fitLevel: 'Unsuitable',
      fitScore: 0,
      matchingRequirements: [],
      missingRequirements: ['Supplier or Sourcing Brief data is missing.'],
      explanation: 'Cannot assess supplier fit without both a supplier profile and a sourcing brief.',
      isSyntheticAssessment: true
    };
  }

  const matchingRequirements = [];
  const missingRequirements = [];

  const briefText = [
    brief.title,
    brief.businessNeed,
    brief.scope,
    ...(Array.isArray(brief.requirements) ? brief.requirements : [brief.requirements])
  ]
    .filter(Boolean)
    .join(' ');
  const briefLower = briefText.toLowerCase();

  // 1. Mandatory Eligibility: Category & Capability Compatibility (40 points if eligible)
  const eligibility = checkMandatoryCapabilityEligibility(supplier, briefLower);
  let weightedScore = 0;

  if (eligibility.eligible) {
    weightedScore += 40;
    const matchedLabel =
      eligibility.matchedCapabilities.length > 0
        ? eligibility.matchedCapabilities.join(', ')
        : eligibility.matchedCategoryTokens.join(', ');
    matchingRequirements.push(
      `Mandatory capability/category match: ${matchedLabel} (${supplier.category}).`
    );
  } else {
    missingRequirements.push(
      `Mandatory capability/category mismatch: ${supplier.category} (${(supplier.capabilities || []).join(', ') || 'no listed capabilities'}) does not match "${brief.title}".`
    );
  }

  // 2. Required Certifications (20 points)
  const requestedCerts = extractRequiredCertifications(briefText);
  const supplierCertsUpper = (supplier.certifications || []).map((c) => c.toUpperCase());

  if (requestedCerts.length === 0) {
    weightedScore += 20;
    matchingRequirements.push(
      `Certifications: No specific certification keyword required by brief; supplier holds ${(supplier.certifications || []).join(', ') || 'none listed'}.`
    );
  } else {
    const matchedCerts = requestedCerts.filter((reqCert) =>
      supplierCertsUpper.some((supCert) => supCert.includes(reqCert))
    );
    const missingCerts = requestedCerts.filter((reqCert) => !matchedCerts.includes(reqCert));

    if (missingCerts.length === 0) {
      weightedScore += 20;
      matchingRequirements.push(`Certifications match: ${matchedCerts.join(', ')}.`);
    } else {
      if (matchedCerts.length > 0) {
        weightedScore += 10;
        matchingRequirements.push(`Partial certification match: ${matchedCerts.join(', ')}.`);
      }
      missingRequirements.push(`Missing requested certification(s): ${missingCerts.join(', ')}.`);
    }
  }

  // 3. Location Suitability (20 points)
  const locationTerms = ['united states', 'us ', 'north america', 'canada', 'uk', 'united kingdom', 'india'];
  const requestedLocations = locationTerms.filter((loc) => briefLower.includes(loc));
  const supplierLocationText = [supplier.country, ...(supplier.operatingLocations || [])]
    .join(' ')
    .toLowerCase();

  if (requestedLocations.length === 0) {
    weightedScore += 20;
    matchingRequirements.push(
      `Location suitability: Brief specifies no geographic restriction; operates in ${supplier.country} (${(supplier.operatingLocations || []).join(', ')}).`
    );
  } else if (requestedLocations.some((loc) => supplierLocationText.includes(loc.trim()))) {
    weightedScore += 20;
    matchingRequirements.push(
      `Location match: Operates in ${supplier.country} (${(supplier.operatingLocations || []).join(', ')}).`
    );
  } else {
    missingRequirements.push(
      `Location gap: Brief mentions ${requestedLocations.join(', ')}, while supplier operates in ${supplier.country}.`
    );
  }

  // 4. Lead-Time Suitability (20 points)
  const requestedDays = extractRequestedLeadTimeDays(briefText);
  const supplierDays = Number(supplier.leadTimeDays);

  if (!Number.isFinite(supplierDays)) {
    missingRequirements.push('Supplier lead time is not specified.');
  } else if (requestedDays === null) {
    weightedScore += 20;
    matchingRequirements.push(
      `Lead time: Typical lead time is ${supplierDays} days (no explicit day limit in brief).`
    );
  } else if (supplierDays <= requestedDays) {
    weightedScore += 20;
    matchingRequirements.push(
      `Lead-time match: ${supplierDays} days meets brief requirement of <= ${requestedDays} days.`
    );
  } else {
    missingRequirements.push(
      `Lead-time gap: Typical lead time (${supplierDays} days) exceeds brief target (${requestedDays} days).`
    );
  }

  if (supplier.status === 'Inactive') {
    missingRequirements.push('Supplier status is currently Inactive in demo directory.');
  }

  // Enforce mandatory eligibility gate: secondary checks cannot qualify an
  // ineligible supplier.
  if (!eligibility.eligible) {
    return {
      eligibilityPassed: false,
      fitLevel: 'Unsuitable',
      fitScore: 0,
      matchingRequirements,
      missingRequirements,
      explanation:
        `Unsuitable: ${supplier.name} (${supplier.category}) failed mandatory product/category eligibility for "${brief.title}". ` +
        `Secondary factors (certifications, location, lead time) do not qualify an ineligible supplier. ` +
        `Deterministic rule-based assessment on synthetic data; human review is required.`,
      isSyntheticAssessment: true
    };
  }

  let fitLevel = 'Weak Fit';
  if (weightedScore >= 75) {
    fitLevel = 'Strong Fit';
  } else if (weightedScore >= 50) {
    fitLevel = 'Partial Fit';
  }

  const explanation =
    `${supplier.name} passed mandatory category/capability eligibility and scored ${weightedScore}/100 (${fitLevel}) against "${brief.title}" ` +
    `based on ${matchingRequirements.length} matching item(s) and ${missingRequirements.length} gap(s). ` +
    `Deterministic rule-based assessment on synthetic data; human review is required before RFQ or selection.`;

  return {
    eligibilityPassed: true,
    fitLevel,
    fitScore: weightedScore,
    matchingRequirements,
    missingRequirements,
    explanation,
    isSyntheticAssessment: true
  };
}

/**
 * Pure helper to add a supplier ID to a Sourcing Brief shortlist without duplicates.
 *
 * @param {object} shortlist
 * @param {string} supplierId
 * @param {string} [nowIso]
 * @returns {object}
 */
export function addSupplierIdToShortlist(shortlist, supplierId, nowIso = new Date().toISOString()) {
  const currentIds = Array.isArray(shortlist?.supplierIds) ? shortlist.supplierIds : [];
  const nextIds = currentIds.includes(supplierId) ? currentIds : [...currentIds, supplierId];

  return {
    sourcingBriefId: shortlist.sourcingBriefId,
    supplierIds: nextIds,
    updatedAt: nowIso,
    isSynthetic: true
  };
}

/**
 * Pure helper to remove a supplier ID from a Sourcing Brief shortlist.
 *
 * @param {object} shortlist
 * @param {string} supplierId
 * @param {string} [nowIso]
 * @returns {object}
 */
export function removeSupplierIdFromShortlist(shortlist, supplierId, nowIso = new Date().toISOString()) {
  const currentIds = Array.isArray(shortlist?.supplierIds) ? shortlist.supplierIds : [];

  return {
    sourcingBriefId: shortlist.sourcingBriefId,
    supplierIds: currentIds.filter((id) => id !== supplierId),
    updatedAt: nowIso,
    isSynthetic: true
  };
}
