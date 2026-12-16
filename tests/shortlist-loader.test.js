import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchBriefShortlistWithRetry } from '../src/frontend/global-page/shortlist-loader.js';

test('fetchBriefShortlistWithRetry returns empty shortlist without invoking backend when briefId is empty', async () => {
  let called = 0;
  const result = await fetchBriefShortlistWithRetry('', async () => {
    called += 1;
    return { ok: true };
  });

  assert.equal(called, 0);
  assert.equal(result.ok, true);
  assert.equal(result.attempts, 0);
  assert.deepEqual(result.shortlist.supplierIds, []);
});

test('fetchBriefShortlistWithRetry recovers after one transient thrown error', async () => {
  let calls = 0;
  const expectedShortlist = {
    sourcingBriefId: 'SB-DEMO-002',
    supplierIds: ['SUP-005'],
    updatedAt: '2026-12-10T00:00:00.000Z'
  };

  const result = await fetchBriefShortlistWithRetry(
    'SB-DEMO-002',
    async (name, payload) => {
      calls += 1;
      assert.equal(name, 'getBriefShortlist');
      assert.deepEqual(payload, { briefId: 'SB-DEMO-002' });
      if (calls === 1) {
        throw new Error('Transient Forge bridge error');
      }
      return { ok: true, shortlist: expectedShortlist };
    },
    { maxRetries: 1, retryDelayMs: 0 }
  );

  assert.equal(calls, 2);
  assert.equal(result.ok, true);
  assert.equal(result.attempts, 2);
  assert.deepEqual(result.shortlist, expectedShortlist);
});

test('fetchBriefShortlistWithRetry recovers after one unsuccessful resolver response', async () => {
  let calls = 0;
  const expectedShortlist = {
    sourcingBriefId: 'SB-DEMO-002',
    supplierIds: ['SUP-003', 'SUP-005'],
    updatedAt: '2026-12-10T00:00:00.000Z'
  };

  const result = await fetchBriefShortlistWithRetry(
    'SB-DEMO-002',
    async () => {
      calls += 1;
      if (calls === 1) {
        return { ok: false, error: 'Unable to load sourcing brief shortlist.' };
      }
      return { ok: true, shortlist: expectedShortlist };
    },
    { maxRetries: 1, retryDelayMs: 0 }
  );

  assert.equal(calls, 2);
  assert.equal(result.ok, true);
  assert.equal(result.attempts, 2);
  assert.deepEqual(result.shortlist, expectedShortlist);
});

test('fetchBriefShortlistWithRetry surfaces error after exhausting retry', async () => {
  let calls = 0;
  const result = await fetchBriefShortlistWithRetry(
    'SB-DEMO-002',
    async () => {
      calls += 1;
      return { ok: false, error: 'Unable to load sourcing brief shortlist.' };
    },
    { maxRetries: 1, retryDelayMs: 0 }
  );

  assert.equal(calls, 2);
  assert.equal(result.ok, false);
  assert.equal(result.attempts, 2);
  assert.equal(result.error, 'Unable to load sourcing brief shortlist.');
});
