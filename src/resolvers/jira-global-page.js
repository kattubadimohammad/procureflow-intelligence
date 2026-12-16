import Resolver from '@forge/resolver';
import {
  createBrief,
  getBriefById,
  listBriefs,
  seedDemoBriefs,
  updateBriefStatus
} from '../storage/sourcing-brief-repo.js';
import { assessSupplierFit } from '../domain/supplier-intelligence.js';
import {
  buildSupplierComparisonRow,
  summarizeEvaluations
} from '../domain/supplier-evaluation.js';
import {
  addSupplierToBriefShortlist,
  getBriefShortlist,
  getSupplierById,
  listSuppliers,
  removeSupplierFromBriefShortlist
} from '../storage/supplier-repo.js';
import {
  getEvaluation,
  listEvaluationsForBrief,
  saveSupplierEvaluation
} from '../storage/evaluation-repo.js';
import {
  getRfq,
  listRfqsForBrief,
  saveRfqDraft
} from '../storage/rfq-repo.js';
import {
  analyzeQuotations,
  recomputeQuotationsAnalysis
} from '../domain/quotation-analysis.js';
import {
  getQuotation,
  listQuotationsForBrief,
  saveQuotation
} from '../storage/quotation-repo.js';
import { buildSelectionWorkspaceData } from '../domain/supplier-selection.js';
import {
  listSelectionAuditForBrief,
  listSelectionsForBrief,
  reopenSupplierDecision,
  saveSupplierDecision
} from '../storage/selection-repo.js';

const resolver = new Resolver();

/**
 * Returns all persisted Sourcing Briefs for the Global Page workspace.
 */
resolver.define('listBriefs', async () => {
  try {
    const briefs = await listBriefs();
    return { ok: true, briefs };
  } catch (error) {
    console.error('listBriefs failed:', error);
    return {
      ok: false,
      error: 'Unable to load sourcing briefs from Forge storage.'
    };
  }
});

/**
 * Validates and persists a new Sourcing Brief from the Global Page form.
 */
resolver.define('createBrief', async (req) => {
  try {
    return await createBrief(req?.payload || {});
  } catch (error) {
    console.error('createBrief failed:', error);
    return {
      ok: false,
      error: 'Unable to save sourcing brief to Forge storage.',
      warnings: []
    };
  }
});

/**
 * Updates the status of a Sourcing Brief via an explicit human action.
 */
resolver.define('updateBriefStatus', async (req) => {
  try {
    const { id, status } = req?.payload || {};
    return await updateBriefStatus(id, status);
  } catch (error) {
    console.error('updateBriefStatus failed:', error);
    return {
      ok: false,
      error: 'Unable to update sourcing brief status.'
    };
  }
});

/**
 * Loads synthetic demo Sourcing Briefs into Forge KVS when requested by the user.
 */
resolver.define('seedDemoBriefs', async () => {
  try {
    const result = await seedDemoBriefs();
    return { ok: true, ...result };
  } catch (error) {
    console.error('seedDemoBriefs failed:', error);
    return {
      ok: false,
      error: 'Unable to load synthetic demo sourcing briefs.'
    };
  }
});

/**
 * Module 2: Returns the synthetic supplier directory and filter options.
 * Supports optional local search/filter parameters.
 */
resolver.define('listSuppliers', async (req) => {
  try {
    const result = await listSuppliers(req?.payload || {});
    return { ok: true, ...result };
  } catch (error) {
    console.error('listSuppliers failed:', error);
    return {
      ok: false,
      error: 'Unable to load supplier directory.'
    };
  }
});

/**
 * Module 2: Returns a single supplier profile by ID.
 */
resolver.define('getSupplierProfile', async (req) => {
  try {
    const supplier = await getSupplierById(req?.payload?.supplierId);
    if (!supplier) {
      return { ok: false, error: 'Supplier profile not found.' };
    }
    return { ok: true, supplier };
  } catch (error) {
    console.error('getSupplierProfile failed:', error);
    return {
      ok: false,
      error: 'Unable to load supplier profile.'
    };
  }
});

/**
 * Module 2: Computes an explainable, deterministic supplier fit assessment
 * against a specific Sourcing Brief.
 */
resolver.define('assessSupplierFitForBrief', async (req) => {
  try {
    const { supplierId, briefId } = req?.payload || {};
    const [supplier, brief] = await Promise.all([
      getSupplierById(supplierId),
      getBriefById(briefId)
    ]);

    if (!supplier) {
      return { ok: false, error: 'Supplier profile not found.' };
    }
    if (!brief) {
      return { ok: false, error: 'Sourcing Brief not found.' };
    }

    const assessment = assessSupplierFit(supplier, brief);
    return { ok: true, assessment, supplierId: supplier.id, briefId: brief.id };
  } catch (error) {
    console.error('assessSupplierFitForBrief failed:', error);
    return {
      ok: false,
      error: 'Unable to compute supplier fit assessment.'
    };
  }
});

/**
 * Module 2: Loads the persisted shortlist for a Sourcing Brief.
 */
resolver.define('getBriefShortlist', async (req) => {
  try {
    const shortlist = await getBriefShortlist(req?.payload?.briefId);
    return { ok: true, shortlist };
  } catch (error) {
    console.error('getBriefShortlist failed:', error);
    return {
      ok: false,
      error: 'Unable to load sourcing brief shortlist.'
    };
  }
});

/**
 * Module 2: Adds a supplier to a Sourcing Brief shortlist.
 */
resolver.define('addToBriefShortlist', async (req) => {
  try {
    const { briefId, supplierId } = req?.payload || {};
    return await addSupplierToBriefShortlist(briefId, supplierId);
  } catch (error) {
    console.error('addToBriefShortlist failed:', error);
    return {
      ok: false,
      error: 'Unable to add supplier to shortlist.'
    };
  }
});

/**
 * Module 2: Removes a supplier from a Sourcing Brief shortlist.
 */
resolver.define('removeFromBriefShortlist', async (req) => {
  try {
    const { briefId, supplierId } = req?.payload || {};
    return await removeSupplierFromBriefShortlist(briefId, supplierId);
  } catch (error) {
    console.error('removeFromBriefShortlist failed:', error);
    return {
      ok: false,
      error: 'Unable to remove supplier from shortlist.'
    };
  }
});

/**
 * Module 3: Loads the full Evaluation & Comparison workspace for a Sourcing Brief,
 * including shortlisted suppliers, side-by-side comparison rows, persisted
 * evaluations, and deterministic decision-support summary.
 */
resolver.define('getEvaluationWorkspace', async (req) => {
  try {
    const briefId = String(req?.payload?.briefId || '').trim();
    if (!briefId) {
      return { ok: false, error: 'Sourcing Brief ID is required.' };
    }

    const [brief, shortlist, supplierDirectory, evaluations] = await Promise.all([
      getBriefById(briefId),
      getBriefShortlist(briefId),
      listSuppliers({}),
      listEvaluationsForBrief(briefId)
    ]);

    if (!brief) {
      return { ok: false, error: `Sourcing Brief "${briefId}" was not found.` };
    }

    const supplierById = new Map(
      (supplierDirectory.suppliers || []).map((s) => [s.id, s])
    );
    const evalBySupplierId = new Map(evaluations.map((e) => [e.supplierId, e]));

    const shortlistedSuppliers = [];
    const comparisonRows = [];

    for (const supId of shortlist.supplierIds || []) {
      const supplier = supplierById.get(supId);
      if (!supplier) {
        continue;
      }
      shortlistedSuppliers.push(supplier);
      const fitAssessment = assessSupplierFit(supplier, brief);
      const evaluation = evalBySupplierId.get(supId) || null;
      comparisonRows.push(buildSupplierComparisonRow(supplier, evaluation, fitAssessment));
    }

    return {
      ok: true,
      brief,
      shortlistedSuppliers,
      comparisonRows,
      evaluations,
      summary: summarizeEvaluations(evaluations)
    };
  } catch (error) {
    console.error('getEvaluationWorkspace failed:', error);
    return {
      ok: false,
      error: 'Unable to load evaluation workspace.'
    };
  }
});

/**
 * Module 3: Validates and persists a human evaluator's scorecard for a
 * shortlisted supplier against a Sourcing Brief.
 */
resolver.define('saveSupplierEvaluation', async (req) => {
  try {
    const { briefId, supplierId, criteriaScores, evaluatorNotes, status } = req?.payload || {};
    const [brief, supplier] = await Promise.all([
      getBriefById(briefId),
      getSupplierById(supplierId)
    ]);

    if (!brief) {
      return { ok: false, error: 'Sourcing Brief not found.' };
    }
    if (!supplier) {
      return { ok: false, error: 'Supplier profile not found.' };
    }

    return await saveSupplierEvaluation({
      brief,
      supplier,
      criteriaScores,
      evaluatorNotes,
      status
    });
  } catch (error) {
    console.error('saveSupplierEvaluation failed:', error);
    return {
      ok: false,
      error: 'Unable to save supplier evaluation.'
    };
  }
});

/**
 * Module 4: Loads the RFQ Generation workspace for a Sourcing Brief, including
 * shortlisted suppliers with eligibility & evaluation status, plus saved RFQs.
 */
resolver.define('getRfqWorkspace', async (req) => {
  try {
    const briefId = String(req?.payload?.briefId || '').trim();
    if (!briefId) {
      return { ok: false, error: 'Sourcing Brief ID is required.' };
    }

    const [brief, shortlist, supplierDirectory, evaluations, rfqs] = await Promise.all([
      getBriefById(briefId),
      getBriefShortlist(briefId),
      listSuppliers({}),
      listEvaluationsForBrief(briefId),
      listRfqsForBrief(briefId)
    ]);

    if (!brief) {
      return { ok: false, error: `Sourcing Brief "${briefId}" was not found.` };
    }

    const supplierById = new Map(
      (supplierDirectory.suppliers || []).map((s) => [s.id, s])
    );
    const evalBySupplierId = new Map(evaluations.map((e) => [e.supplierId, e]));
    const rfqBySupplierId = new Map(rfqs.map((r) => [r.supplierId, r]));

    const shortlistedItems = [];
    for (const supId of shortlist.supplierIds || []) {
      const supplier = supplierById.get(supId);
      if (!supplier) {
        continue;
      }
      const fitAssessment = assessSupplierFit(supplier, brief);
      const evaluation = evalBySupplierId.get(supId) || null;
      const rfq = rfqBySupplierId.get(supId) || null;

      shortlistedItems.push({
        supplier,
        eligibilityPassed: Boolean(fitAssessment.eligibilityPassed),
        fitLevel: fitAssessment.fitLevel,
        evaluationStatus: evaluation?.status || 'Not Started',
        weightedScore: evaluation?.weightedScore ?? null,
        rfq
      });
    }

    return {
      ok: true,
      brief,
      shortlistedItems,
      rfqs
    };
  } catch (error) {
    console.error('getRfqWorkspace failed:', error);
    return {
      ok: false,
      error: 'Unable to load RFQ generation workspace.'
    };
  }
});

/**
 * Module 4: Validates and persists a supplier-specific RFQ draft or human-approved
 * lifecycle transition in Forge KVS.
 */
resolver.define('saveRfqDraft', async (req) => {
  try {
    const { briefId, supplierId, rfqInput, targetStatus, humanApproved } = req?.payload || {};
    const [brief, supplier] = await Promise.all([
      getBriefById(briefId),
      getSupplierById(supplierId)
    ]);

    if (!brief) {
      return { ok: false, error: 'Sourcing Brief not found.' };
    }
    if (!supplier) {
      return { ok: false, error: 'Supplier profile not found.' };
    }

    return await saveRfqDraft({
      brief,
      supplier,
      rfqInput,
      targetStatus,
      humanApproved
    });
  } catch (error) {
    console.error('saveRfqDraft failed:', error);
    return {
      ok: false,
      error: 'Unable to save RFQ draft.'
    };
  }
});

/**
 * Module 5: Loads the Quotation Analysis workspace for a Sourcing Brief,
 * including linked RFQs (read-only), persisted quotations with dynamically
 * recomputed RFQ deviations/risks, and per-currency variance analysis.
 * Never modifies RFQs or rewrites KVS records on load.
 */
resolver.define('getQuotationWorkspace', async (req) => {
  try {
    const briefId = String(req?.payload?.briefId || '').trim();
    if (!briefId) {
      return { ok: false, error: 'Sourcing Brief ID is required.' };
    }

    const [brief, rfqs, quotations] = await Promise.all([
      getBriefById(briefId),
      listRfqsForBrief(briefId),
      listQuotationsForBrief(briefId)
    ]);

    if (!brief) {
      return { ok: false, error: `Sourcing Brief "${briefId}" was not found.` };
    }

    const refreshedQuotations = recomputeQuotationsAnalysis(quotations, rfqs);

    return {
      ok: true,
      brief,
      rfqs,
      quotations: refreshedQuotations,
      analysis: analyzeQuotations(refreshedQuotations)
    };
  } catch (error) {
    console.error('getQuotationWorkspace failed:', error);
    return {
      ok: false,
      error: 'Unable to load quotation analysis workspace.'
    };
  }
});

/**
 * Module 5: Validates and persists a supplier quotation linked to an existing
 * RFQ and Sourcing Brief. Never calls saveRfqDraft or modifies existing RFQs.
 */
resolver.define('saveSupplierQuotation', async (req) => {
  try {
    const { briefId, rfqId, supplierId, quotationInput } = req?.payload || {};
    const [brief, rfq, supplier] = await Promise.all([
      getBriefById(briefId),
      getRfq(briefId, supplierId),
      getSupplierById(supplierId)
    ]);

    if (!brief) {
      return { ok: false, error: 'Sourcing Brief not found.' };
    }
    if (!rfq || (rfqId && rfq.id !== rfqId)) {
      return {
        ok: false,
        error: 'Matching RFQ was not found for this Sourcing Brief and Supplier.'
      };
    }
    if (!supplier) {
      return { ok: false, error: 'Supplier profile not found.' };
    }

    const saved = await saveQuotation({
      brief,
      rfq,
      supplier,
      quotationInput
    });

    if (!saved.ok) {
      return saved;
    }

    return saved;
  } catch (error) {
    console.error('saveSupplierQuotation failed:', error);
    return {
      ok: false,
      error: 'Unable to save supplier quotation.'
    };
  }
});

/**
 * Module 6: Loads the Human Approval & Supplier Selection workspace for a
 * Sourcing Brief, combining shortlist, eligibility, evaluations, RFQs,
 * quotations (with recomputed deviations/risks), current decisions, and
 * append-only audit history. Never mutates Module 1-5 records.
 */
resolver.define('getSelectionWorkspace', async (req) => {
  try {
    const briefId = String(req?.payload?.briefId || '').trim();
    if (!briefId) {
      return { ok: false, error: 'Sourcing Brief ID is required.' };
    }

    const [
      brief,
      shortlist,
      supplierDirectory,
      evaluations,
      rfqs,
      quotations,
      decisions,
      auditHistory
    ] = await Promise.all([
      getBriefById(briefId),
      getBriefShortlist(briefId),
      listSuppliers({}),
      listEvaluationsForBrief(briefId),
      listRfqsForBrief(briefId),
      listQuotationsForBrief(briefId),
      listSelectionsForBrief(briefId),
      listSelectionAuditForBrief(briefId)
    ]);

    if (!brief) {
      return { ok: false, error: `Sourcing Brief "${briefId}" was not found.` };
    }

    const workspaceData = buildSelectionWorkspaceData({
      brief,
      shortlistIds: shortlist.supplierIds || [],
      suppliers: supplierDirectory.suppliers || [],
      evaluations,
      rfqs,
      quotations,
      decisions
    });

    return {
      ok: true,
      brief,
      ...workspaceData,
      auditHistory
    };
  } catch (error) {
    console.error('getSelectionWorkspace failed:', error);
    return {
      ok: false,
      error: 'Unable to load human approval and selection workspace.'
    };
  }
});

/**
 * Module 6: Validates all eligibility and governance gates server-side and
 * persists a human supplier decision (Approve Selection, Reject Supplier, or
 * Request Clarification) with an immutable audit entry.
 */
resolver.define('submitSupplierDecision', async (req) => {
  try {
    const { briefId, supplierId, action, justification, humanConfirmed } =
      req?.payload || {};
    const normalizedBriefId = String(briefId || '').trim();
    const normalizedSupplierId = String(supplierId || '').trim();

    if (!normalizedBriefId || !normalizedSupplierId) {
      return {
        ok: false,
        error: 'Sourcing Brief ID and Supplier ID are required.'
      };
    }

    const [brief, supplier, shortlist, evaluation, rfq] = await Promise.all([
      getBriefById(normalizedBriefId),
      getSupplierById(normalizedSupplierId),
      getBriefShortlist(normalizedBriefId),
      getEvaluation(normalizedBriefId, normalizedSupplierId),
      getRfq(normalizedBriefId, normalizedSupplierId)
    ]);

    if (!brief) {
      return { ok: false, error: 'Sourcing Brief not found.' };
    }
    if (!supplier) {
      return { ok: false, error: 'Supplier profile not found.' };
    }

    const quotation = rfq ? await getQuotation(normalizedBriefId, rfq.id) : null;
    const isShortlisted = (shortlist.supplierIds || []).includes(normalizedSupplierId);
    const fitAssessment = assessSupplierFit(supplier, brief);
    const decisionMaker = req?.context?.accountId || 'Not Provided';

    return await saveSupplierDecision({
      brief,
      supplier,
      isShortlisted,
      fitAssessment,
      evaluation,
      rfq,
      quotation,
      action,
      justification,
      humanConfirmed,
      decisionMaker
    });
  } catch (error) {
    console.error('submitSupplierDecision failed:', error);
    return {
      ok: false,
      error: 'Unable to submit supplier selection decision.'
    };
  }
});

/**
 * Module 6: Explicitly reopens an Approved or Rejected supplier decision back
 * to Pending with mandatory human confirmation and justification, preserving
 * all prior audit history.
 */
resolver.define('reopenSupplierDecision', async (req) => {
  try {
    const { briefId, supplierId, justification, humanConfirmed } =
      req?.payload || {};
    const normalizedBriefId = String(briefId || '').trim();
    const normalizedSupplierId = String(supplierId || '').trim();

    if (!normalizedBriefId || !normalizedSupplierId) {
      return {
        ok: false,
        error: 'Sourcing Brief ID and Supplier ID are required.'
      };
    }

    const [brief, supplier] = await Promise.all([
      getBriefById(normalizedBriefId),
      getSupplierById(normalizedSupplierId)
    ]);

    if (!brief) {
      return { ok: false, error: 'Sourcing Brief not found.' };
    }
    if (!supplier) {
      return { ok: false, error: 'Supplier profile not found.' };
    }

    const decisionMaker = req?.context?.accountId || 'Not Provided';

    return await reopenSupplierDecision({
      brief,
      supplier,
      justification,
      humanConfirmed,
      decisionMaker
    });
  } catch (error) {
    console.error('reopenSupplierDecision failed:', error);
    return {
      ok: false,
      error: 'Unable to reopen supplier selection decision.'
    };
  }
});

export const handler = resolver.getDefinitions();
