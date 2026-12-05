import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_EVALUATION_CRITERIA,
  applyBriefStatusUpdate,
  createSourcingBriefRecord,
  generateBriefId,
  getSyntheticDemoBriefs,
  isValidIsoDate,
  validateSourcingBrief
} from '../src/domain/sourcing-brief.js';

const BASE_VALID_INPUT = {
  title: 'Recycled Mailer Boxes Q4 Sourcing',
  businessNeed: 'Secure reliable regional packaging supply for holiday fulfillment volume.',
  scope: '200,000 custom corrugated mailers delivered to 3 distribution hubs.',
  requirements: '32 ECT corrugated board\nWater-based ink\n14-day lead time',
  targetDate: '2026-12-31',
  evaluationCriteria: DEFAULT_EVALUATION_CRITERIA,
  linkedIssueKeys: 'proc-101, PROC-101, PROC-102'
};

test('generateBriefId produces collision-resistant SB-YYYYMMDD-XXXXXXXX IDs', () => {
  const id1 = generateBriefId();
  const id2 = generateBriefId();
  assert.match(id1, /^SB-\d{8}-[A-F0-9]{8}$/);
  assert.match(id2, /^SB-\d{8}-[A-F0-9]{8}$/);
  assert.notEqual(id1, id2);
});

test('createSourcingBriefRecord normalizes requirements, linkedIssueKeys, and defaults', () => {
  const result = createSourcingBriefRecord(BASE_VALID_INPUT, {
    referenceDateStr: '2026-12-04',
    nowIso: '2026-12-04T00:00:00.000Z'
  });

  assert.equal(result.ok, true);
  assert.equal(result.warnings.length, 0);
  assert.equal(result.brief.status, 'Draft');
  assert.equal(result.brief.isSynthetic, true);
  assert.deepEqual(result.brief.requirements, [
    '32 ECT corrugated board',
    'Water-based ink',
    '14-day lead time'
  ]);
  assert.deepEqual(result.brief.linkedIssueKeys, ['PROC-101', 'PROC-102']);
  assert.equal(result.brief.createdAt, '2026-12-04T00:00:00.000Z');
});

test('validateSourcingBrief rejects invalid evaluation criteria weights and non-100 sums', () => {
  const badSum = validateSourcingBrief(
    {
      ...BASE_VALID_INPUT,
      evaluationCriteria: [
        { name: 'Price', weight: 50 },
        { name: 'Quality', weight: 30 }
      ]
    },
    { referenceDateStr: '2026-12-04' }
  );
  assert.equal(badSum.valid, false);
  assert.match(badSum.errors.evaluationCriteria, /100%/);

  const zeroWeight = validateSourcingBrief(
    {
      ...BASE_VALID_INPUT,
      evaluationCriteria: [
        { name: 'Price', weight: 100 },
        { name: 'Lead Time', weight: 0 }
      ]
    },
    { referenceDateStr: '2026-12-04' }
  );
  assert.equal(zeroWeight.valid, false);
  assert.match(zeroWeight.errors.evaluationCriteria, /positive weight/);
});

test('isValidIsoDate rejects impossible calendar dates and validateSourcingBrief warns on past dates', () => {
  assert.equal(isValidIsoDate('2026-02-30'), false);
  assert.equal(isValidIsoDate('2026/12/04'), false);
  assert.equal(isValidIsoDate('2026-12-04'), true);

  const pastResult = validateSourcingBrief(
    {
      ...BASE_VALID_INPUT,
      targetDate: '2026-01-15'
    },
    { referenceDateStr: '2026-12-04' }
  );
  assert.equal(pastResult.valid, true);
  assert.equal(pastResult.warnings.length, 1);
  assert.match(pastResult.warnings[0], /in the past/);
});

test('validateSourcingBrief rejects invalid Jira issue keys and missing required fields', () => {
  const result = validateSourcingBrief(
    {
      title: 'AB',
      businessNeed: 'Short',
      scope: 'Tiny',
      requirements: '',
      targetDate: '2026-02-30',
      evaluationCriteria: [],
      linkedIssueKeys: 'NOT_A_KEY'
    },
    { referenceDateStr: '2026-12-04' }
  );

  assert.equal(result.valid, false);
  assert.ok(result.errors.title);
  assert.ok(result.errors.businessNeed);
  assert.ok(result.errors.scope);
  assert.ok(result.errors.requirements);
  assert.ok(result.errors.targetDate);
  assert.ok(result.errors.evaluationCriteria);
  assert.ok(result.errors.linkedIssueKeys);
});

test('applyBriefStatusUpdate enforces allowed human-approved statuses', () => {
  const created = createSourcingBriefRecord(BASE_VALID_INPUT, {
    referenceDateStr: '2026-12-04'
  });
  const approved = applyBriefStatusUpdate(created.brief, 'Approved', '2026-12-05T12:00:00.000Z');
  assert.equal(approved.ok, true);
  assert.equal(approved.brief.status, 'Approved');
  assert.equal(approved.brief.updatedAt, '2026-12-05T12:00:00.000Z');

  const invalid = applyBriefStatusUpdate(created.brief, 'AutoSelected');
  assert.equal(invalid.ok, false);
  assert.match(invalid.error, /Invalid status/);
});

test('getSyntheticDemoBriefs returns valid synthetic demo records', () => {
  const demos = getSyntheticDemoBriefs();
  assert.ok(demos.length >= 2);
  for (const demo of demos) {
    assert.equal(demo.isSynthetic, true);
    const check = validateSourcingBrief(demo, { referenceDateStr: '2026-01-01' });
    assert.equal(check.valid, true);
  }
});

test('createSourcingBriefRecord ignores caller-supplied id to prevent overwriting existing records', () => {
  const result = createSourcingBriefRecord(
    {
      ...BASE_VALID_INPUT,
      id: 'SB-DEMO-001'
    },
    { referenceDateStr: '2026-12-04' }
  );

  assert.equal(result.ok, true);
  assert.notEqual(result.brief.id, 'SB-DEMO-001');
  assert.match(result.brief.id, /^SB-\d{8}-[A-F0-9]{8}$/);
});
