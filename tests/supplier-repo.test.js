import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addSupplierToBriefShortlist,
  getBriefShortlist,
  getSupplierById,
  listSuppliers,
  removeSupplierFromBriefShortlist
} from '../src/storage/supplier-repo.js';

function createInMemoryMockKvs() {
  const store = new Map();

  return {
    store,
    async get(key) {
      return store.get(key);
    },
    async set(key, value) {
      store.set(key, value);
    },
    query() {
      let limitVal = 20;
      const builder = {
        where() {
          return builder;
        },
        limit(n) {
          limitVal = n;
          return builder;
        },
        cursor() {
          return builder;
        },
        async getMany() {
          assert.equal(limitVal, 20);
          return { results: [] };
        }
      };
      return builder;
    }
  };
}

test('listSuppliers falls back to synthetic directory and getSupplierById returns profile', async () => {
  const mockKvs = createInMemoryMockKvs();
  const result = await listSuppliers({ category: 'Packaging Materials' }, mockKvs);
  assert.equal(result.allCount, 6);
  assert.equal(result.suppliers.length, 2);

  const profile = await getSupplierById('SUP-001', mockKvs);
  assert.equal(profile.name, 'Northstar Packaging Co.');
});

test('shortlist persists across reads and supports add and remove in mocked Forge KVS', async () => {
  const mockKvs = createInMemoryMockKvs();
  const mockGetBriefById = async (id) =>
    id === 'SB-DEMO-001' ? { id: 'SB-DEMO-001', title: 'Demo Brief' } : null;

  const added = await addSupplierToBriefShortlist('SB-DEMO-001', 'SUP-001', {
    kvsClient: mockKvs,
    getBriefById: mockGetBriefById
  });
  assert.equal(added.ok, true);
  assert.deepEqual(added.shortlist.supplierIds, ['SUP-001']);

  // Simulate page refresh by reading back from KVS
  const afterRefresh = await getBriefShortlist('SB-DEMO-001', mockKvs);
  assert.deepEqual(afterRefresh.supplierIds, ['SUP-001']);

  const removed = await removeSupplierFromBriefShortlist('SB-DEMO-001', 'SUP-001', mockKvs);
  assert.equal(removed.ok, true);
  assert.deepEqual(removed.shortlist.supplierIds, []);

  const afterRemoveRefresh = await getBriefShortlist('SB-DEMO-001', mockKvs);
  assert.deepEqual(afterRemoveRefresh.supplierIds, []);
});
