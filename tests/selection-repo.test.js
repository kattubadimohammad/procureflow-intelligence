import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSelectionLockKey,
  buildSelectionStorageKey,
  getSelection,
  getSelectionLock,
  listSelectionAuditForBrief,
  listSelectionsForBrief,
  reopenSupplierDecision,
  saveSupplierDecision
} from '../src/storage/selection-repo.js';
import { getSyntheticDemoBriefs } from '../src/domain/sourcing-brief.js';
import { getSyntheticSuppliers } from '../src/domain/supplier-intelligence.js';

function createInMemorySelectionKvs() {
  const store = new Map();

  return {
    store,
    async get(key) {
      return store.get(key);
    },
    async set(key, value, options) {
      if (options?.keyPolicy === 'FAIL_IF_EXISTS' && store.has(key)) {
        const err = new Error('Key already exists (FAIL_IF_EXISTS)');
        err.code = 'KEY_ALREADY_EXISTS';
        throw err;
      }
      store.set(key, value);
    },
    async delete(key) {
      store.delete(key);
    },
    query() {
      let prefix = '';
      let limitVal = 20;
      let cursorToken;
      const builder = {
        where(_field, condition) {
          prefix = condition?.value || condition?.values?.[0] || '';
          return builder;
        },
        limit(n) {
          limitVal = n;
          return builder;
        },
        cursor(c) {
          cursorToken = c;
          return builder;
        },
        async getMany() {
          assert.equal(limitVal, 20);
          const matching = [];
          for (const [key, value] of store.entries()) {
            if (!prefix || key.startsWith(prefix)) {
              matching.push({ key, value });
            }
          }
          if (!cursorToken && matching.length > 1) {
            return { results: matching.slice(0, 1), nextCursor: 'page2' };
          }
          if (cursorToken === 'page2') {
            return { results: matching.slice(1) };
          }
          return { results: matching };
        }
      };
      return builder;
    }
  };
}

test('selection-repo persists decisions, enforces single-winner lock, preserves append-only audit across reopen, paginates, and leaves Modules 1-5 untouched', async () => {
  const mockKvs = createInMemorySelectionKvs();
  const brief = getSyntheticDemoBriefs()[1]; // SB-DEMO-002
  const sup5 = getSyntheticSuppliers().find((s) => s.id === 'SUP-005');
  const sup3 = getSyntheticSuppliers().find((s) => s.id === 'SUP-003');

  // Seed existing Module 1-5 records to prove they are never mutated
  const eval5 = { id: `${brief.id}__${sup5.id}`, status: 'Completed', weightedScore: 90 };
  const rfq5 = {
    id: `RFQ-${brief.id}-${sup5.id}`,
    sourcingBriefId: brief.id,
    supplierId: sup5.id,
    status: 'Issued',
    issuedAt: '2026-12-06T12:05:00.000Z'
  };
  const quote5 = {
    id: `Q-${rfq5.id}`,
    sourcingBriefId: brief.id,
    rfqId: rfq5.id,
    supplierId: sup5.id,
    currency: 'USD',
    totalQuotedCost: 110000,
    approvalState: 'Pending Module 6 Human Selection'
  };
  const eval3 = { id: `${brief.id}__${sup3.id}`, status: 'Completed', weightedScore: 84 };
  const rfq3 = { ...rfq5, id: `RFQ-${brief.id}-${sup3.id}`, supplierId: sup3.id };
  const quote3 = { ...quote5, id: `Q-${rfq3.id}`, rfqId: rfq3.id, supplierId: sup3.id };

  mockKvs.store.set(`brief:${brief.id}`, structuredClone(brief));
  mockKvs.store.set(`eval:${brief.id}:${sup5.id}`, structuredClone(eval5));
  mockKvs.store.set(`rfq:${brief.id}:${sup5.id}`, structuredClone(rfq5));
  mockKvs.store.set(`quote:${brief.id}:${rfq5.id}`, structuredClone(quote5));

  // 1. Approve SUP-005
  const approve5 = await saveSupplierDecision(
    {
      brief,
      supplier: sup5,
      isShortlisted: true,
      fitAssessment: { eligibilityPassed: true },
      evaluation: eval5,
      rfq: rfq5,
      quotation: quote5,
      action: 'Approve Selection',
      justification: 'Top weighted score and compliant issued RFQ quotation.',
      humanConfirmed: true,
      decisionMaker: 'user-abc',
      nowIso: '2026-12-07T10:00:00.000Z'
    },
    { kvsClient: mockKvs }
  );
  assert.equal(approve5.ok, true);
  assert.equal((await getSelectionLock(brief.id, mockKvs)).supplierId, sup5.id);

  // 2. Competing approval for SUP-003 is rejected
  const competing3 = await saveSupplierDecision(
    {
      brief,
      supplier: sup3,
      isShortlisted: true,
      fitAssessment: { eligibilityPassed: true },
      evaluation: eval3,
      rfq: rfq3,
      quotation: quote3,
      action: 'Approve Selection',
      justification: 'Attempting competing approval on same Sourcing Brief.',
      humanConfirmed: true,
      decisionMaker: 'user-xyz',
      nowIso: '2026-12-07T10:01:00.000Z'
    },
    { kvsClient: mockKvs }
  );
  assert.equal(competing3.ok, false);

  // 3. Reject SUP-003 succeeds & triggers cursor pagination on listSelectionsForBrief
  const reject3 = await saveSupplierDecision(
    {
      brief,
      supplier: sup3,
      isShortlisted: true,
      fitAssessment: { eligibilityPassed: true },
      evaluation: eval3,
      rfq: rfq3,
      quotation: quote3,
      action: 'Reject Supplier',
      justification: 'Higher total landed cost and lower evaluation score.',
      humanConfirmed: true,
      decisionMaker: 'user-abc',
      nowIso: '2026-12-07T10:02:00.000Z'
    },
    { kvsClient: mockKvs }
  );
  assert.equal(reject3.ok, true);

  const selections = await listSelectionsForBrief(brief.id, mockKvs);
  assert.equal(selections.length, 2);

  // 4. Reopen SUP-005 releases lock and appends Reopen Decision without deleting prior audit
  const reopen5 = await reopenSupplierDecision(
    {
      brief,
      supplier: sup5,
      justification: 'Reopening selection after revised delivery schedule review.',
      humanConfirmed: true,
      decisionMaker: 'user-abc',
      nowIso: '2026-12-07T10:05:00.000Z'
    },
    { kvsClient: mockKvs }
  );
  assert.equal(reopen5.ok, true);
  assert.equal(await getSelectionLock(brief.id, mockKvs), null);
  assert.equal((await getSelection(brief.id, sup5.id, mockKvs)).decision, 'Pending');

  // Audit history is append-only (3 entries: Approve SUP-005, Reject SUP-003, Reopen SUP-005)
  const auditEntries = await listSelectionAuditForBrief(brief.id, mockKvs);
  assert.equal(auditEntries.length, 3);
  assert.equal(auditEntries[0].action, 'Reopen Decision');
  assert.equal(
    auditEntries.some((e) => e.action === 'Approve Selection' && e.supplierId === sup5.id),
    true
  );

  // 5. Verify Module 1-5 records remain completely untouched
  assert.deepEqual(mockKvs.store.get(`brief:${brief.id}`), brief);
  assert.deepEqual(mockKvs.store.get(`eval:${brief.id}:${sup5.id}`), eval5);
  assert.deepEqual(mockKvs.store.get(`rfq:${brief.id}:${sup5.id}`), rfq5);
  assert.deepEqual(mockKvs.store.get(`quote:${brief.id}:${rfq5.id}`), quote5);
});

function makeRepoTestFixture() {
  const brief = getSyntheticDemoBriefs()[1]; // SB-DEMO-002
  const sup5 = getSyntheticSuppliers().find((s) => s.id === 'SUP-005');
  const sup3 = getSyntheticSuppliers().find((s) => s.id === 'SUP-003');
  const eval5 = { id: `${brief.id}__${sup5.id}`, status: 'Completed', weightedScore: 90 };
  const rfq5 = {
    id: `RFQ-${brief.id}-${sup5.id}`,
    sourcingBriefId: brief.id,
    supplierId: sup5.id,
    status: 'Issued'
  };
  const quote5 = {
    id: `Q-${rfq5.id}`,
    sourcingBriefId: brief.id,
    rfqId: rfq5.id,
    supplierId: sup5.id,
    currency: 'USD',
    totalQuotedCost: 110000
  };
  const eval3 = { id: `${brief.id}__${sup3.id}`, status: 'Completed', weightedScore: 84 };
  const rfq3 = { ...rfq5, id: `RFQ-${brief.id}-${sup3.id}`, supplierId: sup3.id };
  const quote3 = { ...quote5, id: `Q-${rfq3.id}`, rfqId: rfq3.id, supplierId: sup3.id };

  return { brief, sup5, sup3, eval5, rfq5, quote5, eval3, rfq3, quote3 };
}

test('KEY_ALREADY_EXISTS during FAIL_IF_EXISTS race cleanly rejects competing approval', async () => {
  const mockKvs = createInMemorySelectionKvs();
  const { brief, sup5, eval5, rfq5, quote5 } = makeRepoTestFixture();

  const racingKvs = {
    ...mockKvs,
    async set(key, value, options) {
      if (options?.keyPolicy === 'FAIL_IF_EXISTS') {
        const err = new Error('Key already exists');
        err.code = 'KEY_ALREADY_EXISTS';
        throw err;
      }
      return mockKvs.set(key, value, options);
    }
  };

  const res = await saveSupplierDecision(
    {
      brief,
      supplier: sup5,
      isShortlisted: true,
      fitAssessment: { eligibilityPassed: true },
      evaluation: eval5,
      rfq: rfq5,
      quotation: quote5,
      action: 'Approve Selection',
      justification: 'Race condition test during FAIL_IF_EXISTS lock acquisition.',
      humanConfirmed: true,
      decisionMaker: 'user-race',
      nowIso: '2026-12-07T12:00:00.000Z'
    },
    { kvsClient: racingKvs }
  );

  assert.equal(res.ok, false);
  assert.equal(res.error.includes('Another supplier approval'), true);
  assert.equal(await getSelection(brief.id, sup5.id, mockKvs), null);
});

test('stale lock recovery: active lock cannot be stolen, expired ACQUIRING lock recovers, Approved prevents recovery', async () => {
  const mockKvs = createInMemorySelectionKvs();
  const { brief, sup5, sup3, eval5, rfq5, quote5, eval3, rfq3, quote3 } = makeRepoTestFixture();
  const lockKey = buildSelectionLockKey(brief.id);

  // Seed an active (unexpired) ACQUIRING lock held by SUP-005
  mockKvs.store.set(lockKey, {
    sourcingBriefId: brief.id,
    supplierId: sup5.id,
    supplierName: sup5.name,
    decisionId: 'DEC-INFLIGHT',
    ownerToken: 'token-active-1',
    state: 'ACQUIRING',
    lockedAt: '2026-12-07T12:00:00.000Z',
    leaseExpiresAt: '2026-12-07T12:01:00.000Z'
  });

  // 1. Active lock cannot be stolen by SUP-003 before lease expires
  const stealAttempt = await saveSupplierDecision(
    {
      brief,
      supplier: sup3,
      isShortlisted: true,
      fitAssessment: { eligibilityPassed: true },
      evaluation: eval3,
      rfq: rfq3,
      quotation: quote3,
      action: 'Approve Selection',
      justification: 'Attempting to steal active in-flight approval lock.',
      humanConfirmed: true,
      nowIso: '2026-12-07T12:00:30.000Z'
    },
    { kvsClient: mockKvs }
  );
  assert.equal(stealAttempt.ok, false);
  assert.equal((await getSelectionLock(brief.id, mockKvs)).ownerToken, 'token-active-1');

  // 2. After lease expires and no Approved decision exists, SUP-003 recovers stale lock
  const recovered = await saveSupplierDecision(
    {
      brief,
      supplier: sup3,
      isShortlisted: true,
      fitAssessment: { eligibilityPassed: true },
      evaluation: eval3,
      rfq: rfq3,
      quotation: quote3,
      action: 'Approve Selection',
      justification: 'Recovering expired abandoned ACQUIRING lock cleanly.',
      humanConfirmed: true,
      nowIso: '2026-12-07T12:02:00.000Z'
    },
    { kvsClient: mockKvs }
  );
  assert.equal(recovered.ok, true);
  assert.equal((await getSelectionLock(brief.id, mockKvs)).supplierId, sup3.id);

  // 3. Even if lock leaseExpiresAt is in the past, an existing Approved decision prevents recovery
  mockKvs.store.set(lockKey, {
    sourcingBriefId: brief.id,
    supplierId: sup3.id,
    supplierName: sup3.name,
    decisionId: recovered.decisionRecord.decisionId,
    ownerToken: 'token-expired-but-approved',
    state: 'ACQUIRING',
    lockedAt: '2026-12-07T12:02:00.000Z',
    leaseExpiresAt: '2026-12-07T12:02:05.000Z'
  });
  const blockedByApproved = await saveSupplierDecision(
    {
      brief,
      supplier: sup5,
      isShortlisted: true,
      fitAssessment: { eligibilityPassed: true },
      evaluation: eval5,
      rfq: rfq5,
      quotation: quote5,
      action: 'Approve Selection',
      justification: 'Must be blocked because SUP-003 has an Approved decision.',
      humanConfirmed: true,
      nowIso: '2026-12-07T12:05:00.000Z'
    },
    { kvsClient: mockKvs }
  );
  assert.equal(blockedByApproved.ok, false);
});

test('partial-write compensation: selection failure & audit failure preserve previous state and prevent phantom committed audits', async () => {
  const mockKvs = createInMemorySelectionKvs();
  const { brief, sup5, eval5, rfq5, quote5 } = makeRepoTestFixture();

  // Seed prior Clarification Requested state
  await saveSupplierDecision(
    {
      brief,
      supplier: sup5,
      isShortlisted: true,
      fitAssessment: { eligibilityPassed: true },
      evaluation: eval5,
      rfq: rfq5,
      quotation: quote5,
      action: 'Request Clarification',
      justification: 'Initial clarification request before approval attempt.',
      humanConfirmed: true,
      nowIso: '2026-12-07T12:00:00.000Z'
    },
    { kvsClient: mockKvs }
  );

  // 1. Fail on selectionKey write
  const failSelectionKvs = {
    ...mockKvs,
    async set(key, value, options) {
      if (key === buildSelectionStorageKey(brief.id, sup5.id)) {
        throw new Error('Simulated selectionKey write failure');
      }
      return mockKvs.set(key, value, options);
    }
  };

  await assert.rejects(
    () =>
      saveSupplierDecision(
        {
          brief,
          supplier: sup5,
          isShortlisted: true,
          fitAssessment: { eligibilityPassed: true },
          evaluation: eval5,
          rfq: rfq5,
          quotation: quote5,
          action: 'Approve Selection',
          justification: 'Approval attempt that fails on selectionKey write.',
          humanConfirmed: true,
          nowIso: '2026-12-07T12:01:00.000Z'
        },
        { kvsClient: failSelectionKvs }
      ),
    /Simulated selectionKey write failure/
  );

  // Previous decision preserved, lock released, failed audit marked FAILED_COMPENSATED
  assert.equal((await getSelection(brief.id, sup5.id, mockKvs)).decision, 'Clarification Requested');
  assert.equal(await getSelectionLock(brief.id, mockKvs), null);
  const auditsAfterSelFail = await listSelectionAuditForBrief(brief.id, mockKvs);
  assert.equal(auditsAfterSelFail[0].auditStatus, 'FAILED_COMPENSATED');

  // 2. Fail on audit COMMITTED write (after selectionKey succeeded) -> rolls back selectionKey
  let auditWriteCount = 0;
  const failCommitAuditKvs = {
    ...mockKvs,
    async set(key, value, options) {
      if (key.startsWith('selection_audit:')) {
        auditWriteCount += 1;
        if (auditWriteCount === 2) {
          throw new Error('Simulated audit COMMITTED write failure');
        }
      }
      return mockKvs.set(key, value, options);
    }
  };

  await assert.rejects(
    () =>
      saveSupplierDecision(
        {
          brief,
          supplier: sup5,
          isShortlisted: true,
          fitAssessment: { eligibilityPassed: true },
          evaluation: eval5,
          rfq: rfq5,
          quotation: quote5,
          action: 'Approve Selection',
          justification: 'Approval attempt that fails on audit commit write.',
          humanConfirmed: true,
          nowIso: '2026-12-07T12:02:00.000Z'
        },
        { kvsClient: failCommitAuditKvs }
      ),
    /Simulated audit COMMITTED write failure/
  );

  // Selection rolled back to Clarification Requested and lock released
  assert.equal((await getSelection(brief.id, sup5.id, mockKvs)).decision, 'Clarification Requested');
  assert.equal(await getSelectionLock(brief.id, mockKvs), null);

  // 3. Deterministic retry after failed operations succeeds cleanly
  const retry = await saveSupplierDecision(
    {
      brief,
      supplier: sup5,
      isShortlisted: true,
      fitAssessment: { eligibilityPassed: true },
      evaluation: eval5,
      rfq: rfq5,
      quotation: quote5,
      action: 'Approve Selection',
      justification: 'Deterministic retry after transient failure.',
      humanConfirmed: true,
      nowIso: '2026-12-07T12:03:00.000Z'
    },
    { kvsClient: mockKvs }
  );
  assert.equal(retry.ok, true);
  assert.equal(retry.auditEntry.auditStatus, 'COMMITTED');
  assert.equal((await getSelectionLock(brief.id, mockKvs)).state, 'COMMITTED');
});

test('reopenSupplierDecision preserves lock on write failure and releases lock only after Pending & audit commit', async () => {
  const mockKvs = createInMemorySelectionKvs();
  const { brief, sup5, eval5, rfq5, quote5 } = makeRepoTestFixture();

  await saveSupplierDecision(
    {
      brief,
      supplier: sup5,
      isShortlisted: true,
      fitAssessment: { eligibilityPassed: true },
      evaluation: eval5,
      rfq: rfq5,
      quotation: quote5,
      action: 'Approve Selection',
      justification: 'Approved supplier before testing reopen failure order.',
      humanConfirmed: true,
      nowIso: '2026-12-07T13:00:00.000Z'
    },
    { kvsClient: mockKvs }
  );

  // Fail on Pending selectionKey write during reopen -> lock and Approved state remain intact
  const failReopenSelectionKvs = {
    ...mockKvs,
    async set(key, value, options) {
      if (key === buildSelectionStorageKey(brief.id, sup5.id)) {
        throw new Error('Simulated reopen selection write failure');
      }
      return mockKvs.set(key, value, options);
    }
  };

  await assert.rejects(
    () =>
      reopenSupplierDecision(
        {
          brief,
          supplier: sup5,
          justification: 'Reopen attempt that fails on selection write.',
          humanConfirmed: true,
          nowIso: '2026-12-07T13:01:00.000Z'
        },
        { kvsClient: failReopenSelectionKvs }
      ),
    /Simulated reopen selection write failure/
  );

  assert.equal((await getSelection(brief.id, sup5.id, mockKvs)).decision, 'Approved');
  assert.ok(await getSelectionLock(brief.id, mockKvs));

  // Verify operation order on successful reopen: audit & selectionKey written BEFORE lock delete
  const opOrder = [];
  const trackingKvs = {
    ...mockKvs,
    async set(key, value, options) {
      opOrder.push(`set:${key.split(':')[0]}:${value.auditStatus || value.decision || ''}`);
      return mockKvs.set(key, value, options);
    },
    async delete(key) {
      opOrder.push(`delete:${key.split(':')[0]}`);
      return mockKvs.delete(key);
    }
  };

  const reopenOk = await reopenSupplierDecision(
    {
      brief,
      supplier: sup5,
      justification: 'Reopening cleanly after transient error.',
      humanConfirmed: true,
      nowIso: '2026-12-07T13:02:00.000Z'
    },
    { kvsClient: trackingKvs }
  );
  assert.equal(reopenOk.ok, true);
  assert.deepEqual(opOrder, [
    'set:selection_audit:PENDING_COMMIT',
    'set:selection:Pending',
    'set:selection_audit:COMMITTED',
    'delete:selection_lock'
  ]);
});
