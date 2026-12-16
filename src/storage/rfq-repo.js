import { kvs, WhereConditions } from '@forge/kvs';
import { buildRfqId, buildRfqRecord } from '../domain/rfq-generation.js';

const RFQ_KEY_PREFIX = 'rfq:';

/**
 * Builds the deterministic KVS storage key for a (briefId, supplierId) RFQ.
 * Using a deterministic composite key prevents duplicate RFQ records.
 *
 * @param {string} briefId
 * @param {string} supplierId
 * @returns {string}
 */
export function buildRfqStorageKey(briefId, supplierId) {
  return `${RFQ_KEY_PREFIX}${String(briefId || '').trim()}:${String(supplierId || '').trim()}`;
}

/**
 * Queries all persisted RFQs for a Sourcing Brief using WhereConditions.beginsWith()
 * at Forge KVS max limit(20) with cursor pagination and ID deduplication.
 *
 * @param {string} briefId
 * @param {object} [kvsClient] Optional KVS client override for unit testing
 * @returns {Promise<object[]>}
 */
export async function listRfqsForBrief(briefId, kvsClient = kvs) {
  const normalizedBriefId = String(briefId || '').trim();
  if (!normalizedBriefId) {
    return [];
  }

  const prefix = `${RFQ_KEY_PREFIX}${normalizedBriefId}:`;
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
 * Retrieves a single RFQ record by (briefId, supplierId) directly from Forge KVS.
 *
 * @param {string} briefId
 * @param {string} supplierId
 * @param {object} [kvsClient]
 * @returns {Promise<object|null>}
 */
export async function getRfq(briefId, supplierId, kvsClient = kvs) {
  if (!briefId || !supplierId) {
    return null;
  }
  const value = await kvsClient.get(buildRfqStorageKey(briefId, supplierId));
  return value || null;
}

/**
 * Validates and persists a supplier-specific RFQ draft or lifecycle update in Forge KVS.
 * Updates existing records in place under `rfq:<briefId>:<supplierId>` to prevent duplicates.
 *
 * @param {object} params
 * @param {object} [deps] Optional overrides for unit testing
 * @returns {Promise<{ ok: boolean, rfq?: object, errors?: Record<string, string>, missingLabels?: string[] }>}
 */
export async function saveRfqDraft(params, deps = {}) {
  const kvsClient = deps.kvsClient || kvs;
  const { brief, supplier, rfqInput, targetStatus, humanApproved } = params || {};

  if (!brief?.id || !supplier?.id) {
    return {
      ok: false,
      errors: { general: 'Both a valid Sourcing Brief and Supplier are required.' }
    };
  }

  const existingRfq = await getRfq(brief.id, supplier.id, kvsClient);
  const built = buildRfqRecord({
    brief,
    supplier,
    rfqInput,
    targetStatus,
    humanApproved,
    existingRfq
  });

  if (!built.ok) {
    return built;
  }

  built.rfq.id = existingRfq?.id || buildRfqId(brief.id, supplier.id);
  await kvsClient.set(buildRfqStorageKey(brief.id, supplier.id), built.rfq);
  return built;
}
