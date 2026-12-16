import { kvs, WhereConditions } from '@forge/kvs';
import {
  buildQuotationId,
  buildQuotationRecord
} from '../domain/quotation-analysis.js';

const QUOTATION_KEY_PREFIX = 'quote:';

/**
 * Builds the deterministic KVS storage key for a (briefId, rfqId) quotation.
 * Using `quote:<briefId>:<rfqId>` prevents duplicate quotation records per RFQ.
 *
 * @param {string} briefId
 * @param {string} rfqId
 * @returns {string}
 */
export function buildQuotationStorageKey(briefId, rfqId) {
  return `${QUOTATION_KEY_PREFIX}${String(briefId || '').trim()}:${String(rfqId || '').trim()}`;
}

/**
 * Queries all quotations for a Sourcing Brief using WhereConditions.beginsWith()
 * at Forge KVS max limit(20) with cursor pagination and ID deduplication.
 *
 * @param {string} briefId
 * @param {object} [kvsClient] Optional KVS client override for unit testing
 * @returns {Promise<object[]>}
 */
export async function listQuotationsForBrief(briefId, kvsClient = kvs) {
  const normalizedBriefId = String(briefId || '').trim();
  if (!normalizedBriefId) {
    return [];
  }

  const prefix = `${QUOTATION_KEY_PREFIX}${normalizedBriefId}:`;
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
 * Retrieves a single Quotation record by (briefId, rfqId) directly from Forge KVS.
 *
 * @param {string} briefId
 * @param {string} rfqId
 * @param {object} [kvsClient]
 * @returns {Promise<object|null>}
 */
export async function getQuotation(briefId, rfqId, kvsClient = kvs) {
  if (!briefId || !rfqId) {
    return null;
  }
  const value = await kvsClient.get(buildQuotationStorageKey(briefId, rfqId));
  return value || null;
}

/**
 * Validates and persists a supplier quotation linked to an existing RFQ in Forge KVS.
 * Updates existing quotation in place under `quote:<briefId>:<rfqId>` to prevent
 * duplicates, and never modifies the underlying RFQ record or its audit timestamps.
 *
 * @param {object} params
 * @param {object} [deps] Optional overrides for unit testing
 * @returns {Promise<{ ok: boolean, quotation?: object, errors?: Record<string, string> }>}
 */
export async function saveQuotation(params, deps = {}) {
  const kvsClient = deps.kvsClient || kvs;
  const { brief, rfq, supplier, quotationInput } = params || {};

  if (!brief?.id || !rfq?.id || !supplier?.id) {
    return {
      ok: false,
      errors: { general: 'Valid Sourcing Brief, RFQ, and Supplier are required.' }
    };
  }

  const existingQuotation = await getQuotation(brief.id, rfq.id, kvsClient);
  const built = buildQuotationRecord({
    brief,
    rfq,
    supplier,
    quotationInput,
    existingQuotation
  });

  if (!built.ok) {
    return built;
  }

  built.quotation.id = existingQuotation?.id || buildQuotationId(rfq.id);
  await kvsClient.set(buildQuotationStorageKey(brief.id, rfq.id), built.quotation);
  return built;
}
