import { kvs, WhereConditions } from '@forge/kvs';
import {
  addSupplierIdToShortlist,
  filterSuppliers,
  getSupplierFilterOptions,
  getSyntheticSuppliers,
  removeSupplierIdFromShortlist
} from '../domain/supplier-intelligence.js';
import { getBriefById } from './sourcing-brief-repo.js';

const SUPPLIER_KEY_PREFIX = 'supplier:';
const SHORTLIST_KEY_PREFIX = 'shortlist:';

function buildSupplierKey(id) {
  return `${SUPPLIER_KEY_PREFIX}${id}`;
}

function buildShortlistKey(briefId) {
  return `${SHORTLIST_KEY_PREFIX}${briefId}`;
}

/**
 * Loads all suppliers from Forge KVS (using limit(20) cursor pagination) and
 * falls back to the built-in synthetic directory when KVS has no custom entries.
 *
 * @param {object} [filters]
 * @param {object} [kvsClient] Optional KVS client override for unit testing
 * @returns {Promise<{ suppliers: object[], allCount: number, filterOptions: object }>}
 */
export async function listSuppliers(filters = {}, kvsClient = kvs) {
  const byId = new Map();
  let cursor;

  do {
    let query = kvsClient
      .query()
      .where('key', WhereConditions.beginsWith(SUPPLIER_KEY_PREFIX))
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

  const allSuppliers =
    byId.size > 0
      ? Array.from(byId.values()).sort((a, b) => String(a.id).localeCompare(String(b.id)))
      : getSyntheticSuppliers();

  return {
    suppliers: filterSuppliers(allSuppliers, filters),
    allCount: allSuppliers.length,
    filterOptions: getSupplierFilterOptions(allSuppliers)
  };
}

/**
 * Retrieves a single supplier profile by ID from KVS or the synthetic directory.
 *
 * @param {string} supplierId
 * @param {object} [kvsClient]
 * @returns {Promise<object|null>}
 */
export async function getSupplierById(supplierId, kvsClient = kvs) {
  const normalizedId = String(supplierId || '').trim();
  if (!normalizedId) {
    return null;
  }

  const stored = await kvsClient.get(buildSupplierKey(normalizedId));
  if (stored) {
    return stored;
  }

  return getSyntheticSuppliers().find((item) => item.id === normalizedId) || null;
}

/**
 * Reads the persisted supplier shortlist for a Sourcing Brief.
 *
 * @param {string} briefId
 * @param {object} [kvsClient]
 * @returns {Promise<{ sourcingBriefId: string, supplierIds: string[], updatedAt: string|null, isSynthetic: boolean }>}
 */
export async function getBriefShortlist(briefId, kvsClient = kvs) {
  const normalizedBriefId = String(briefId || '').trim();
  if (!normalizedBriefId) {
    return {
      sourcingBriefId: '',
      supplierIds: [],
      updatedAt: null,
      isSynthetic: true
    };
  }

  const existing = await kvsClient.get(buildShortlistKey(normalizedBriefId));
  if (existing && Array.isArray(existing.supplierIds)) {
    return existing;
  }

  return {
    sourcingBriefId: normalizedBriefId,
    supplierIds: [],
    updatedAt: null,
    isSynthetic: true
  };
}

/**
 * Adds a supplier to a Sourcing Brief's persisted shortlist in Forge KVS.
 * Skips the KVS write if the supplier is already shortlisted.
 *
 * @param {string} briefId
 * @param {string} supplierId
 * @param {object} [deps] Optional overrides for unit testing
 * @returns {Promise<{ ok: boolean, shortlist?: object, error?: string }>}
 */
export async function addSupplierToBriefShortlist(briefId, supplierId, deps = {}) {
  const kvsClient = deps.kvsClient || kvs;
  const loadBrief = deps.getBriefById || getBriefById;

  const normalizedBriefId = String(briefId || '').trim();
  const normalizedSupplierId = String(supplierId || '').trim();

  if (!normalizedBriefId || !normalizedSupplierId) {
    return { ok: false, error: 'Both Sourcing Brief ID and Supplier ID are required.' };
  }

  const [brief, supplier] = await Promise.all([
    loadBrief(normalizedBriefId),
    getSupplierById(normalizedSupplierId, kvsClient)
  ]);

  if (!brief) {
    return { ok: false, error: `Sourcing Brief "${normalizedBriefId}" was not found.` };
  }
  if (!supplier) {
    return { ok: false, error: `Supplier "${normalizedSupplierId}" was not found.` };
  }

  const current = await getBriefShortlist(normalizedBriefId, kvsClient);
  if (current.supplierIds.includes(normalizedSupplierId)) {
    return { ok: true, shortlist: current };
  }

  const updated = addSupplierIdToShortlist(current, normalizedSupplierId);
  await kvsClient.set(buildShortlistKey(normalizedBriefId), updated);
  return { ok: true, shortlist: updated };
}

/**
 * Removes a supplier from a Sourcing Brief's persisted shortlist in Forge KVS.
 * Skips the KVS write if the supplier is not currently in the shortlist.
 *
 * @param {string} briefId
 * @param {string} supplierId
 * @param {object} [kvsClient]
 * @returns {Promise<{ ok: boolean, shortlist?: object, error?: string }>}
 */
export async function removeSupplierFromBriefShortlist(briefId, supplierId, kvsClient = kvs) {
  const normalizedBriefId = String(briefId || '').trim();
  const normalizedSupplierId = String(supplierId || '').trim();

  if (!normalizedBriefId || !normalizedSupplierId) {
    return { ok: false, error: 'Both Sourcing Brief ID and Supplier ID are required.' };
  }

  const current = await getBriefShortlist(normalizedBriefId, kvsClient);
  if (!current.supplierIds.includes(normalizedSupplierId)) {
    return { ok: true, shortlist: current };
  }

  const updated = removeSupplierIdFromShortlist(current, normalizedSupplierId);
  await kvsClient.set(buildShortlistKey(normalizedBriefId), updated);
  return { ok: true, shortlist: updated };
}
