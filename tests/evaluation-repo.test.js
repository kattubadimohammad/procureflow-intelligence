import test from 'node:test';
import assert from 'node:assert/strict';
import {
  listEvaluationsForBrief,
  saveSupplierEvaluation
} from '../src/storage/evaluation-repo.js';
import { getSyntheticSuppliers } from '../src/domain/supplier-intelligence.js';
import { getSyntheticDemoBriefs } from '../src/domain/sourcing-brief.js';

function createInMemoryEvaluationKvs() {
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
      let prefix = '';
      let limitVal = 20;
      const builder = {
        where(_field, condition) {
          prefix = condition?.value || '';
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
          const results = [];
          for (const [key, value] of store.entries()) {
            if (!prefix || key.startsWith(prefix)) {
              results.push({ key, value });
            }
          }
          return { results };
        }
      };
      return builder;
    }
  };
}

test('saveSupplierEvaluation persists, prevents duplicates on update, and preserves Draft -> Completed transition', async () => {
  const mockKvs = createInMemoryEvaluationKvs();
  const brief = getSyntheticDemoBriefs()[0]; // SB-DEMO-001
  const supplier = getSyntheticSuppliers()[0]; // SUP-001

  // 1. Save Draft with partial score
  const draftRes = await saveSupplierEvaluation(
    {
      brief,
      supplier,
      criteriaScores: [{ criterionName: 'Price', score: 85, comment: 'Initial quote check' }],
      evaluatorNotes: 'Pending quality review',
      status: 'Draft'
    },
    { kvsClient: mockKvs }
  );

  assert.equal(draftRes.ok, true);
  assert.equal(draftRes.evaluation.status, 'Draft');
  assert.equal(draftRes.evaluation.isComplete, false);
  assert.equal(mockKvs.store.size, 1);

  // 2. Update same (brief, supplier) to Completed — must not create duplicate record
  const completedRes = await saveSupplierEvaluation(
    {
      brief,
      supplier,
      criteriaScores: [
        { criterionName: 'Price', score: 85, comment: 'Confirmed' },
        { criterionName: 'Quality & Compliance', score: 90, comment: 'FSC & ISO verified in demo' },
        { criterionName: 'Lead Time', score: 95, comment: '12 days meets 14-day target' }
      ],
      evaluatorNotes: 'Ready for human approval review',
      status: 'Completed'
    },
    { kvsClient: mockKvs }
  );

  assert.equal(completedRes.ok, true);
  assert.equal(completedRes.evaluation.status, 'Completed');
  assert.equal(completedRes.evaluation.isComplete, true);
  assert.equal(completedRes.evaluation.id, draftRes.evaluation.id);
  assert.equal(mockKvs.store.size, 1);

  // 3. Simulate refresh retrieval
  const listed = await listEvaluationsForBrief(brief.id, mockKvs);
  assert.equal(listed.length, 1);
  assert.equal(listed[0].evaluatorNotes, 'Ready for human approval review');
  // 85*0.4 + 90*0.35 + 95*0.25 = 34 + 31.5 + 23.75 = 89.25
  assert.equal(listed[0].weightedScore, 89.25);
});
