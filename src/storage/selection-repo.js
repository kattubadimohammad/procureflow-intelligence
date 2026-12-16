import { kvs, WhereConditions } from '@forge/kvs';
import {
  buildDecisionAndAuditRecords,
  buildReopenAndAuditRecords
} from '../domain/supplier-selection.js';

const SELECTION_KEY_PREFIX = 'selection:';
const SELECTION_LOCK_PREFIX = 'selection_lock:';
const SELECTION_AUDIT_PREFIX = 'selection_audit:';

/**
 * Default lease duration (60 seconds) for an in-flight ACQUIRING approval lock.
 * Locks older than this without a matching Approved decision record may be
 * recovered as abandoned.
 */
export const DEFAULT_LOCK_LEASE_MS = 60_000;

/**
 * Builds the deterministic KVS key for a (briefId, supplierId) current selection state.
 *
 * @param {string} briefId
 * @param {string} supplierId
 * @returns {string}
 */
export function buildSelectionStorageKey(briefId, supplierId) {
  return `${SELECTION_KEY_PREFIX}${String(briefId || '').trim()}:${String(supplierId || '').trim()}`;
}

/**
 * Builds the deterministic KVS key for the brief-level single-approval lock.
 * Written with `{ keyPolicy: 'FAIL_IF_EXISTS' }` to block competing concurrent approvals.
 *
 * @param {string} briefId
 * @returns {string}
 */
export function buildSelectionLockKey(briefId) {
  return `${SELECTION_LOCK_PREFIX}${String(briefId || '').trim()}`;
}

/**
 * Builds the append-only KVS key for an immutable Module 6 audit trail entry.
 *
 * @param {string} briefId
 * @param {string} timestampIso
 * @param {string} decisionId
 * @returns {string}
 */
export function buildSelectionAuditStorageKey(briefId, timestampIso, decisionId) {
  return `${SELECTION_AUDIT_PREFIX}${String(briefId || '').trim()}:${String(timestampIso || '').trim()}:${String(decisionId || '').trim()}`;
}

/**
 * Generates a unique per-request ownership token for lock acquisition/release checks.
 *
 * @param {string} decisionId
 * @returns {string}
 */
function createOwnerToken(decisionId) {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${decisionId}-${rand}`;
}

/**
 * Queries KVS with WhereConditions.beginsWith() at Forge KVS max limit(20)
 * using cursor pagination and ID deduplication.
 *
 * @param {string} prefix
 * @param {object} kvsClient
 * @returns {Promise<object[]>}
 */
async function queryAllByPrefix(prefix, kvsClient) {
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

  return Array.from(byId.values());
}

/**
 * Lists all current supplier selection records for a Sourcing Brief.
 *
 * @param {string} briefId
 * @param {object} [kvsClient]
 * @returns {Promise<object[]>}
 */
export async function listSelectionsForBrief(briefId, kvsClient = kvs) {
  const normalizedBriefId = String(briefId || '').trim();
  if (!normalizedBriefId) {
    return [];
  }

  const items = await queryAllByPrefix(
    `${SELECTION_KEY_PREFIX}${normalizedBriefId}:`,
    kvsClient
  );
  return items.sort((a, b) =>
    String(a.supplierId || '').localeCompare(String(b.supplierId || ''))
  );
}

/**
 * Lists all append-only Module 6 audit trail entries for a Sourcing Brief,
 * sorted newest-first by timestamp.
 *
 * @param {string} briefId
 * @param {object} [kvsClient]
 * @returns {Promise<object[]>}
 */
export async function listSelectionAuditForBrief(briefId, kvsClient = kvs) {
  const normalizedBriefId = String(briefId || '').trim();
  if (!normalizedBriefId) {
    return [];
  }

  const items = await queryAllByPrefix(
    `${SELECTION_AUDIT_PREFIX}${normalizedBriefId}:`,
    kvsClient
  );
  return items.sort((a, b) =>
    String(b.timestamp || '').localeCompare(String(a.timestamp || ''))
  );
}

/**
 * Retrieves a single supplier selection state record from Forge KVS.
 *
 * @param {string} briefId
 * @param {string} supplierId
 * @param {object} [kvsClient]
 * @returns {Promise<object|null>}
 */
export async function getSelection(briefId, supplierId, kvsClient = kvs) {
  if (!briefId || !supplierId) {
    return null;
  }
  const value = await kvsClient.get(buildSelectionStorageKey(briefId, supplierId));
  return value || null;
}

/**
 * Retrieves the brief-level approval lock record from Forge KVS.
 *
 * @param {string} briefId
 * @param {object} [kvsClient]
 * @returns {Promise<object|null>}
 */
export async function getSelectionLock(briefId, kvsClient = kvs) {
  if (!briefId) {
    return null;
  }
  const value = await kvsClient.get(buildSelectionLockKey(briefId));
  return value || null;
}

/**
 * Detects whether a KVS error was caused by `keyPolicy: 'FAIL_IF_EXISTS'`.
 *
 * @param {Error} err
 * @returns {boolean}
 */
function isKeyAlreadyExistsError(err) {
  const name = String(err?.name || '');
  const code = String(err?.code || '');
  const message = String(err?.message || '').toLowerCase();
  return (
    name.includes('KeyAlreadyExists') ||
    code.includes('KEY_ALREADY_EXISTS') ||
    code.includes('FAIL_IF_EXISTS') ||
    message.includes('already exists') ||
    message.includes('fail_if_exists')
  );
}

/**
 * Checks whether an existing lock is an abandoned (expired) ACQUIRING lock with
 * no matching Approved decision record, and safely clears it if so.
 *
 * Forge KVS limitations:
 * - `kvs.delete(key)` is unconditional; a narrow race window exists between
 *   reading the lock and deleting it.
 * - Subsequent `kvs.set(lockKey, ..., { keyPolicy: 'FAIL_IF_EXISTS' })` ensures
 *   at most one concurrent writer acquires the replacement lock.
 * - `kvs.query()` has eventual consistency, so this check performs a direct
 *   `kvs.get()` on the lock holder's selection record before recovery.
 *
 * @param {object} params
 * @returns {Promise<{ recovered: boolean, reason?: string }>}
 */
async function tryRecoverStaleLock({
  briefId,
  lockKey,
  existingLock,
  allSelections,
  kvsClient,
  nowIso
}) {
  if (!existingLock) {
    return { recovered: false };
  }

  // Never recover if any supplier on the brief already has an Approved decision.
  if (allSelections.some((item) => item.decision === 'Approved')) {
    return { recovered: false, reason: 'Approved decision exists in selections.' };
  }

  // Direct point-read on the lock owner's selection record (avoids query lag).
  const lockOwnerSelection = existingLock.supplierId
    ? await getSelection(briefId, existingLock.supplierId, kvsClient)
    : null;
  if (lockOwnerSelection?.decision === 'Approved') {
    return { recovered: false, reason: 'Lock owner already has Approved decision.' };
  }

  // Committed locks are never treated as stale acquiring locks.
  if (existingLock.state === 'COMMITTED') {
    return { recovered: false, reason: 'Lock is marked COMMITTED.' };
  }

  const nowMs = Date.parse(nowIso);
  const expiresMs = Date.parse(existingLock.leaseExpiresAt || '');
  if (!Number.isFinite(expiresMs) || !Number.isFinite(nowMs) || nowMs <= expiresMs) {
    return { recovered: false, reason: 'Active lock lease has not expired.' };
  }

  // Re-verify lock ownership token before deleting stale lock.
  const latestLock = await getSelectionLock(briefId, kvsClient);
  if (!latestLock || latestLock.ownerToken !== existingLock.ownerToken) {
    return { recovered: false, reason: 'Lock changed before stale recovery.' };
  }

  await kvsClient.delete(lockKey);
  return { recovered: true };
}

/**
 * Best-effort release of an approval lock only when still owned by `ownerToken`.
 *
 * @param {string} briefId
 * @param {string} ownerToken
 * @param {object} kvsClient
 */
async function releaseOwnedLock(briefId, ownerToken, kvsClient) {
  const lockKey = buildSelectionLockKey(briefId);
  try {
    const currentLock = await getSelectionLock(briefId, kvsClient);
    if (currentLock && currentLock.ownerToken === ownerToken) {
      await kvsClient.delete(lockKey);
    }
  } catch (_cleanupErr) {
    // Best-effort cleanup only; expired ACQUIRING locks remain recoverable via lease expiry.
  }
}

/**
 * Validates and persists a human supplier decision (Approve Selection, Reject Supplier,
 * or Request Clarification), using an intent -> commit -> audit pattern with
 * compensation and a brief-level `FAIL_IF_EXISTS` lock for approvals.
 *
 * Concurrency & Forge KVS limitations:
 * - `keyPolicy: 'FAIL_IF_EXISTS'` atomically guards `selection_lock:<briefId>`
 *   against competing concurrent approvals.
 * - Because Forge KVS does not provide multi-key ACID transactions across
 *   arbitrary keys, `lockKey`, `auditKey`, and `selectionKey` are written in a
 *   compensated sequence (`PENDING_COMMIT` audit -> `selectionKey` -> `COMMITTED`).
 * - Lease-based stale lock recovery only applies to expired `ACQUIRING` locks
 *   that have no matching `Approved` decision record.
 *
 * @param {object} params
 * @param {object} [deps]
 * @returns {Promise<{ ok: boolean, decisionRecord?: object, auditEntry?: object, error?: string, errors?: Record<string, string> }>}
 */
export async function saveSupplierDecision(params, deps = {}) {
  const kvsClient = deps.kvsClient || kvs;
  const lockLeaseMs =
    Number.isFinite(deps.lockLeaseMs) && deps.lockLeaseMs > 0
      ? deps.lockLeaseMs
      : DEFAULT_LOCK_LEASE_MS;

  const {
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
    decisionMaker,
    nowIso = new Date().toISOString()
  } = params || {};

  if (!brief?.id || !supplier?.id) {
    return {
      ok: false,
      error: 'Valid Sourcing Brief and Supplier are required.',
      errors: { general: 'Valid Sourcing Brief and Supplier are required.' }
    };
  }

  const lockKey = buildSelectionLockKey(brief.id);

  const [existingDecision, initialLock, allSelections] = await Promise.all([
    getSelection(brief.id, supplier.id, kvsClient),
    getSelectionLock(brief.id, kvsClient),
    listSelectionsForBrief(brief.id, kvsClient)
  ]);

  let existingLock = initialLock;
  if (action === 'Approve Selection' && existingLock) {
    const recovery = await tryRecoverStaleLock({
      briefId: brief.id,
      lockKey,
      existingLock,
      allSelections,
      kvsClient,
      nowIso
    });
    if (recovery.recovered) {
      existingLock = null;
    }
  }

  let activeApprovedDecision =
    allSelections.find((item) => item.decision === 'Approved') || null;
  if (!activeApprovedDecision && existingLock?.supplierId) {
    activeApprovedDecision = {
      supplierId: existingLock.supplierId,
      supplierName: existingLock.supplierName || existingLock.supplierId,
      decision: 'Approved'
    };
  }

  // If an active in-flight lock is held by the same supplier on an unapproved
  // record, block concurrent duplicate approval attempts until lease expires.
  if (
    action === 'Approve Selection' &&
    existingLock &&
    existingLock.supplierId === supplier.id &&
    existingDecision?.decision !== 'Approved'
  ) {
    return {
      ok: false,
      error:
        'An approval request for this supplier is already in progress. Please wait or retry shortly.',
      errors: {
        governance: 'Active in-flight approval lock exists for this supplier.'
      }
    };
  }

  const built = buildDecisionAndAuditRecords({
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
    decisionMaker,
    existingDecision,
    activeApprovedDecision,
    nowIso
  });

  if (!built.ok) {
    return built;
  }

  const selectionKey = buildSelectionStorageKey(brief.id, supplier.id);
  const auditKey = buildSelectionAuditStorageKey(
    brief.id,
    built.auditEntry.timestamp,
    built.auditEntry.decisionId
  );

  const isApproval = built.decisionRecord.decision === 'Approved';
  const ownerToken = isApproval
    ? createOwnerToken(built.decisionRecord.decisionId)
    : null;

  if (isApproval) {
    const leaseExpiresAt = new Date(
      Date.parse(built.decisionRecord.decidedAt) + lockLeaseMs
    ).toISOString();

    try {
      await kvsClient.set(
        lockKey,
        {
          sourcingBriefId: brief.id,
          supplierId: supplier.id,
          supplierName: supplier.name,
          decisionId: built.decisionRecord.decisionId,
          ownerToken,
          state: 'ACQUIRING',
          lockedAt: built.decisionRecord.decidedAt,
          leaseExpiresAt
        },
        { keyPolicy: 'FAIL_IF_EXISTS' }
      );
    } catch (err) {
      if (isKeyAlreadyExistsError(err)) {
        return {
          ok: false,
          error:
            'Another supplier approval is already active or in progress for this Sourcing Brief. Reopen the existing approval first.',
          errors: {
            governance:
              'Competing approval blocked by brief-level single-selection lock.'
          }
        };
      }
      throw err;
    }
  }

  // Step 1: Write PENDING_COMMIT audit intent before modifying selectionKey.
  const pendingAudit = { ...built.auditEntry, auditStatus: 'PENDING_COMMIT' };
  try {
    await kvsClient.set(auditKey, pendingAudit);
  } catch (auditErr) {
    if (isApproval) {
      await releaseOwnedLock(brief.id, ownerToken, kvsClient);
    }
    throw auditErr;
  }

  // Step 2: Persist selectionKey. If this fails, compensate audit to FAILED_COMPENSATED.
  try {
    await kvsClient.set(selectionKey, built.decisionRecord);
  } catch (selectionErr) {
    try {
      await kvsClient.set(auditKey, {
        ...built.auditEntry,
        auditStatus: 'FAILED_COMPENSATED'
      });
    } catch (_compErr) {
      // Best-effort compensation
    }
    if (isApproval) {
      await releaseOwnedLock(brief.id, ownerToken, kvsClient);
    }
    throw selectionErr;
  }

  // Step 3: Commit audit entry (and mark lock COMMITTED for approvals).
  const committedAudit = { ...built.auditEntry, auditStatus: 'COMMITTED' };
  try {
    await kvsClient.set(auditKey, committedAudit);
    if (isApproval) {
      const currentLock = await getSelectionLock(brief.id, kvsClient);
      if (currentLock && currentLock.ownerToken === ownerToken) {
        await kvsClient.set(lockKey, {
          ...currentLock,
          state: 'COMMITTED'
        });
      }
    }
  } catch (commitErr) {
    // Roll back selectionKey to preserve previous decision when audit commit fails.
    let rollbackSucceeded = false;
    try {
      if (existingDecision) {
        await kvsClient.set(selectionKey, existingDecision);
      } else {
        await kvsClient.delete(selectionKey);
      }
      rollbackSucceeded = true;
      await kvsClient.set(auditKey, {
        ...built.auditEntry,
        auditStatus: 'FAILED_COMPENSATED'
      });
    } catch (_rollbackErr) {
      rollbackSucceeded = false;
    }

    // Only release lock if rollback succeeded; if selectionKey remains Approved,
    // keep the lock in place to prevent competing approvals.
    if (isApproval && rollbackSucceeded) {
      await releaseOwnedLock(brief.id, ownerToken, kvsClient);
    }
    throw commitErr;
  }

  return {
    ok: true,
    decisionRecord: built.decisionRecord,
    auditEntry: committedAudit
  };
}

/**
 * Explicitly reopens an Approved or Rejected supplier decision back to Pending,
 * persisting the reopening audit and Pending state BEFORE releasing the owned
 * brief-level approval lock.
 *
 * @param {object} params
 * @param {object} [deps]
 * @returns {Promise<{ ok: boolean, decisionRecord?: object, auditEntry?: object, error?: string, errors?: Record<string, string> }>}
 */
export async function reopenSupplierDecision(params, deps = {}) {
  const kvsClient = deps.kvsClient || kvs;
  const {
    brief,
    supplier,
    justification,
    humanConfirmed,
    decisionMaker,
    nowIso
  } = params || {};

  if (!brief?.id || !supplier?.id) {
    return {
      ok: false,
      error: 'Valid Sourcing Brief and Supplier are required.',
      errors: { general: 'Valid Sourcing Brief and Supplier are required.' }
    };
  }

  const existingDecision = await getSelection(brief.id, supplier.id, kvsClient);
  const built = buildReopenAndAuditRecords({
    brief,
    supplier,
    existingDecision,
    justification,
    humanConfirmed,
    decisionMaker,
    nowIso
  });

  if (!built.ok) {
    return built;
  }

  const lockKey = buildSelectionLockKey(brief.id);
  const wasApproved = existingDecision.decision === 'Approved';
  let currentLock = null;

  if (wasApproved) {
    currentLock = await getSelectionLock(brief.id, kvsClient);
    if (currentLock && currentLock.supplierId !== supplier.id) {
      return {
        ok: false,
        error:
          'Cannot reopen because the brief-level approval lock is owned by a different supplier.',
        errors: {
          governance: 'Approval lock ownership mismatch.'
        }
      };
    }
  }

  const selectionKey = buildSelectionStorageKey(brief.id, supplier.id);
  const auditKey = buildSelectionAuditStorageKey(
    brief.id,
    built.auditEntry.timestamp,
    built.auditEntry.decisionId
  );

  // Step 1: Write PENDING_COMMIT reopen audit intent.
  await kvsClient.set(auditKey, {
    ...built.auditEntry,
    auditStatus: 'PENDING_COMMIT'
  });

  // Step 2: Persist Pending decision state (lock remains intact if this fails).
  try {
    await kvsClient.set(selectionKey, built.decisionRecord);
  } catch (selectionErr) {
    try {
      await kvsClient.set(auditKey, {
        ...built.auditEntry,
        auditStatus: 'FAILED_COMPENSATED'
      });
    } catch (_compErr) {
      // Best-effort compensation
    }
    throw selectionErr;
  }

  // Step 3: Commit reopen audit entry before releasing the approval lock.
  const committedAudit = { ...built.auditEntry, auditStatus: 'COMMITTED' };
  try {
    await kvsClient.set(auditKey, committedAudit);
  } catch (commitErr) {
    try {
      await kvsClient.set(selectionKey, existingDecision);
      await kvsClient.set(auditKey, {
        ...built.auditEntry,
        auditStatus: 'FAILED_COMPENSATED'
      });
    } catch (_rollbackErr) {
      // Best-effort rollback; lock remains preserved
    }
    throw commitErr;
  }

  // Step 4: Release the owned approval lock only after Pending state & audit are committed.
  if (wasApproved && currentLock && currentLock.supplierId === supplier.id) {
    await kvsClient.delete(lockKey);
  }

  return {
    ok: true,
    decisionRecord: built.decisionRecord,
    auditEntry: committedAudit
  };
}
