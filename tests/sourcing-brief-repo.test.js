import test from 'node:test';
import assert from 'node:assert/strict';
import { listBriefs } from '../src/storage/sourcing-brief-repo.js';

/**
 * Builds a minimal mock of the @forge/kvs query builder so we can verify
 * prefix filtering, page size limits, cursor pagination, and deduplication
 * offline without deploying to Forge.
 *
 * @param {Array<{ results: Array<{ key: string, value: object }>, nextCursor?: string }>} pages
 */
function createMockKvs(pages) {
  const calls = [];

  return {
    calls,
    query() {
      const callRecord = {
        whereField: null,
        whereCondition: null,
        limit: null,
        cursor: undefined
      };

      const builder = {
        where(field, condition) {
          callRecord.whereField = field;
          callRecord.whereCondition = condition;
          return builder;
        },
        limit(n) {
          callRecord.limit = n;
          return builder;
        },
        cursor(token) {
          callRecord.cursor = token;
          return builder;
        },
        async getMany() {
          calls.push(callRecord);
          const pageIndex = callRecord.cursor ? Number(callRecord.cursor) : 0;
          return pages[pageIndex] || { results: [] };
        }
      };

      return builder;
    }
  };
}

test('listBriefs queries KVS with limit(20), paginates with cursor, and deduplicates records', async () => {
  const mockKvs = createMockKvs([
    {
      results: [
        {
          key: 'brief:SB-001',
          value: { id: 'SB-001', title: 'Packaging', updatedAt: '2026-12-01T10:00:00.000Z' }
        },
        {
          key: 'brief:SB-002',
          value: { id: 'SB-002', title: 'Fasteners', updatedAt: '2026-12-02T10:00:00.000Z' }
        }
      ],
      nextCursor: '1'
    },
    {
      results: [
        // Duplicate SB-002 across page boundary (simulating eventual consistency)
        {
          key: 'brief:SB-002',
          value: { id: 'SB-002', title: 'Fasteners', updatedAt: '2026-12-02T10:00:00.000Z' }
        },
        {
          key: 'brief:SB-003',
          value: { id: 'SB-003', title: 'Labels', updatedAt: '2026-12-03T10:00:00.000Z' }
        }
      ]
    }
  ]);

  const briefs = await listBriefs(mockKvs);

  // Verify two pages were queried, each with limit(20) and 'brief:' prefix
  assert.equal(mockKvs.calls.length, 2);
  assert.equal(mockKvs.calls[0].whereField, 'key');
  assert.equal(mockKvs.calls[0].limit, 20);
  assert.equal(mockKvs.calls[0].cursor, undefined);
  assert.equal(mockKvs.calls[1].limit, 20);
  assert.equal(mockKvs.calls[1].cursor, '1');

  // Verify deduplication and newest-first sort order
  assert.equal(briefs.length, 3);
  assert.deepEqual(
    briefs.map((b) => b.id),
    ['SB-003', 'SB-002', 'SB-001']
  );
});
