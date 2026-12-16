import { kvs, WhereConditions } from '@forge/kvs';
import {
  buildEvaluationId,
  buildSupplierEvaluationRecord
} from '../domain/supplier-evaluation.js';

const EVALUATION_KEY_PREFIX = 'eval:';

/**
 * Builds the deterministic KVS key for a (brief, supplier) evaluation record.
 * Using a deterministic composite key prevents duplicate evaluation records
 * for the same Sourcing Brief and Supplier.
 *
 * @param {string} briefId
 * @param {string} supplierId
 * @returns {string}
 */
export function buildEvaluationStorageKey(briefId, supplierId) {
  return `${EVALUATION_KEY_PREFIX}${String(briefId || '').trim()}:${String(supplierId || '').trim()}`;
}

/**
 * Lists all persisted evaluations for a specific Sourcing Brief using
 * WhereConditions.beginsWith() at Forge KVS max limit(20) with cursor pagination.
 *
 * @param {string} briefId
 * @param {object} [kvsClient] Optional KVS client override for unit testing
 * @returns {Promise<object[]>}
 */
export async function listEvaluationsForBrief(briefId, kvsClient = kvs) {
  const normalizedBriefId = String(briefId || '').trim();
  if (!normalizedBriefId) {
    return [];
  }

  const prefix = `${EVALUATION_KEY_PREFIX}${normalizedBriefId}:`;
  const byId = new Map();
  let cursor;

  do {
    let query = kvsClient
      .query()
      .where('key', WhereConditions.beginsWith(prefix))
      .limit(20);

    if (cursor) {
      query = query.cursor(cursor);
    }

    const page = await query.getMany();
    const results = Array.isArray(page?.results) ? page.results : [];

    for (const item of results) {
      if (item?.value && item.value.id) {
        byId.set(item.value.id, item.value);
      }
    }

    cursor = page?.nextCursor || undefined;
  } while (cursor);

  return Array.from(byId.values()).sort((a, b) =>
    String(a.supplierId || '').localeCompare(String(b.supplierId || ''))
  );
}

/**
 * Retrieves a single evaluation record by (briefId, supplierId) directly from KVS.
 *
 * @param {string} briefId
 * @param {string} supplierId
 * @param {object} [kvsClient]
 * @returns {Promise<object|null>}
 */
export async function getEvaluation(briefId, supplierId, kvsClient = kvs) {
  if (!briefId || !supplierId) {
    return null;
  }
  const value = await kvsClient.get(buildEvaluationStorageKey(briefId, supplierId));
  return value || null;
}

/**
 * Validates and persists a Supplier Evaluation in Forge KVS under a deterministic
 * key (`eval:<briefId>:<supplierId>`), updating in place rather than creating duplicates.
 *
 * @param {object} params
 * @param {object} [deps] Optional dependency overrides for unit testing
 * @returns {Promise<{ ok: boolean, evaluation?: object, errors?: Record<string, string> }>}
 */
export async function saveSupplierEvaluation(params, deps = {}) {
  const kvsClient = deps.kvsClient || kvs;
  const { brief, supplier, criteriaScores, evaluatorNotes, status } = params || {};

  if (!brief?.id || !supplier?.id) {
    return {
      ok: false,
      errors: { general: 'Both a valid Sourcing Brief and Supplier are required.' }
    };
  }

  const existingEvaluation = await getEvaluation(brief.id, supplier.id, kvsClient);
  const built = buildSupplierEvaluationRecord({
    brief,
    supplier,
    criteriaScores,
    evaluatorNotes,
    status,
    existingEvaluation
  });

  if (!built.ok) {
    return built;
  }

  // Ensure deterministic ID matches even if an older record is updated
  built.evaluation.id = existingEvaluation?.id || buildEvaluationId(brief.id, supplier.id);
  await kvsClient.set(buildEvaluationStorageKey(brief.id, supplier.id), built.evaluation);
  return built;
}
