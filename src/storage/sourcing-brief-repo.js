import { kvs, WhereConditions } from '@forge/kvs';
import {
  applyBriefStatusUpdate,
  createSourcingBriefRecord,
  getSyntheticDemoBriefs,
  normalizeLinkedIssueKeys
} from '../domain/sourcing-brief.js';

/**
 * Key prefix for all Sourcing Brief records stored in Forge Key-Value Store.
 * Using a consistent prefix lets us query all briefs via WhereConditions.beginsWith().
 */
const BRIEF_KEY_PREFIX = 'brief:';

/**
 * Builds the KVS storage key for a given Sourcing Brief ID.
 *
 * @param {string} id
 * @returns {string}
 */
function buildBriefKey(id) {
  return `${BRIEF_KEY_PREFIX}${id}`;
}

/**
 * Sorts Sourcing Briefs deterministically (newest updatedAt first, then ID).
 *
 * @param {object[]} briefs
 * @returns {object[]}
 */
function sortBriefs(briefs) {
  return [...briefs].sort((a, b) => {
    const timeDiff = String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
    if (timeDiff !== 0) {
      return timeDiff;
    }
    return String(a.id || '').localeCompare(String(b.id || ''));
  });
}

/**
 * Queries all Sourcing Briefs from Forge KVS using WhereConditions.beginsWith().
 * Paginates with nextCursor (at Forge KVS max limit of 20 per page) and
 * deduplicates by brief ID to safely handle eventual consistency across pages.
 *
 * @param {object} [kvsClient] Optional KVS client override for unit testing
 * @returns {Promise<object[]>}
 */
export async function listBriefs(kvsClient = kvs) {
  const byId = new Map();
  let cursor;

  do {
    let query = kvsClient
      .query()
      .where('key', WhereConditions.beginsWith(BRIEF_KEY_PREFIX))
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

  return sortBriefs(Array.from(byId.values()));
}

/**
 * Reads a single Sourcing Brief directly by key (strongly consistent get).
 *
 * @param {string} id
 * @returns {Promise<object|null>}
 */
export async function getBriefById(id) {
  if (!id) {
    return null;
  }
  const value = await kvs.get(buildBriefKey(id));
  return value || null;
}

/**
 * Validates and persists a new Sourcing Brief in Forge KVS.
 * Returns the saved brief directly so callers do not have to re-query KVS
 * immediately (avoiding eventual-consistency read-after-write issues).
 *
 * @param {object} input
 * @returns {Promise<{ ok: boolean, brief?: object, errors?: Record<string, string>, warnings: string[] }>}
 */
export async function createBrief(input) {
  const result = createSourcingBriefRecord(input);
  if (!result.ok) {
    return result;
  }

  await kvs.set(buildBriefKey(result.brief.id), result.brief);
  return result;
}

/**
 * Updates the status of an existing Sourcing Brief via a single get + single set.
 *
 * @param {string} id
 * @param {string} nextStatus
 * @returns {Promise<{ ok: boolean, brief?: object, error?: string }>}
 */
export async function updateBriefStatus(id, nextStatus) {
  const existing = await getBriefById(id);
  const updated = applyBriefStatusUpdate(existing, nextStatus);
  if (!updated.ok) {
    return updated;
  }

  await kvs.set(buildBriefKey(updated.brief.id), updated.brief);
  return updated;
}

/**
 * Links a Jira issue key to an existing Sourcing Brief.
 * Skips the KVS write if the issue key is already linked.
 *
 * @param {string} id
 * @param {string} issueKey
 * @returns {Promise<{ ok: boolean, brief?: object, error?: string }>}
 */
export async function linkBriefToIssue(id, issueKey) {
  const { validKeys, invalidKeys } = normalizeLinkedIssueKeys([issueKey]);
  if (invalidKeys.length > 0 || validKeys.length === 0) {
    return {
      ok: false,
      error: 'A valid Jira issue key (e.g. PROC-12) is required.'
    };
  }

  const normalizedKey = validKeys[0];
  const existing = await getBriefById(id);
  if (!existing) {
    return { ok: false, error: `Sourcing Brief "${id}" was not found.` };
  }

  const currentKeys = Array.isArray(existing.linkedIssueKeys) ? existing.linkedIssueKeys : [];
  if (currentKeys.includes(normalizedKey)) {
    return { ok: true, brief: existing };
  }

  const updatedBrief = {
    ...existing,
    linkedIssueKeys: [...currentKeys, normalizedKey],
    updatedAt: new Date().toISOString()
  };

  await kvs.set(buildBriefKey(updatedBrief.id), updatedBrief);
  return { ok: true, brief: updatedBrief };
}

/**
 * Seeds synthetic demo Sourcing Briefs into Forge KVS if they do not already exist.
 * Merges newly seeded briefs with existing records in memory to avoid relying on
 * an immediate KVS prefix query after writing.
 *
 * @returns {Promise<{ seededCount: number, briefs: object[] }>}
 */
export async function seedDemoBriefs() {
  const existingBriefs = await listBriefs();
  const byId = new Map(existingBriefs.map((brief) => [brief.id, brief]));
  const demos = getSyntheticDemoBriefs();
  let seededCount = 0;

  for (const demo of demos) {
    if (!byId.has(demo.id)) {
      await kvs.set(buildBriefKey(demo.id), demo);
      byId.set(demo.id, demo);
      seededCount += 1;
    }
  }

  return {
    seededCount,
    briefs: sortBriefs(Array.from(byId.values()))
  };
}
