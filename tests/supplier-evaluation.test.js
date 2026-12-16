import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSupplierComparisonRow,
  buildSupplierEvaluationRecord,
  calculateWeightedEvaluation,
  summarizeEvaluations
} from '../src/domain/supplier-evaluation.js';
import { getSyntheticSuppliers } from '../src/domain/supplier-intelligence.js';
import { getSyntheticDemoBriefs } from '../src/domain/sourcing-brief.js';

test('calculateWeightedEvaluation supports dynamic sourcing brief weights and deterministic math', () => {
  const customCriteria = [
    { name: 'Price', weight: 50 },
    { name: 'Quality & Compliance', weight: 30 },
    { name: 'Sustainability', weight: 20 }
  ];

  const result = calculateWeightedEvaluation(customCriteria, [
    { criterionName: 'Price', score: 80, comment: 'Competitive unit pricing' },
    { criterionName: 'Quality & Compliance', score: 90, comment: 'ISO 9001 verified in demo' },
    { criterionName: 'Sustainability', score: 70, comment: 'Recycled board' }
  ]);

  assert.equal(result.valid, true);
  assert.equal(result.isComplete, true);
  // 80*0.5 + 90*0.3 + 70*0.2 = 40 + 27 + 14 = 81
  assert.equal(result.weightedScore, 81);
});

test('calculateWeightedEvaluation rejects invalid scores and flags missing scores', () => {
  const criteria = [
    { name: 'Price', weight: 40 },
    { name: 'Quality & Compliance', weight: 35 },
    { name: 'Lead Time', weight: 25 }
  ];

  const invalid = calculateWeightedEvaluation(criteria, [
    { criterionName: 'Price', score: 120 },
    { criterionName: 'Quality & Compliance', score: -5 }
  ]);
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors['score:Price']);
  assert.ok(invalid.errors['score:Quality & Compliance']);

  const incomplete = calculateWeightedEvaluation(criteria, [
    { criterionName: 'Price', score: 85 }
  ]);
  assert.equal(incomplete.valid, true);
  assert.equal(incomplete.isComplete, false);
  assert.deepEqual(incomplete.missingCriteria, ['Quality & Compliance', 'Lead Time']);
});

test('buildSupplierEvaluationRecord blocks Completed status when scores are missing', () => {
  const brief = getSyntheticDemoBriefs()[0];
  const supplier = getSyntheticSuppliers()[0];

  const res = buildSupplierEvaluationRecord({
    brief,
    supplier,
    criteriaScores: [{ criterionName: 'Price', score: 90 }],
    status: 'Completed'
  });

  assert.equal(res.ok, false);
  assert.match(res.errors.status, /missing/i);
});

test('ineligible supplier cannot become recommended winner even with 100/100 evaluator scores', () => {
  const suppliers = getSyntheticSuppliers();
  const northstarPackaging = suppliers.find((s) => s.id === 'SUP-001'); // Packaging Materials
  const safetyBrief = {
    id: 'SB-SAFETY-001',
    title: 'Warehouse Safety Supplies – Q1 Replenishment',
    businessNeed: 'Supply PPE and safety gear.',
    scope: 'Safety vests and hard hats in United States.',
    requirements: ['ISO 9001', 'Delivery within 14 days'],
    targetDate: '2026-09-30',
    evaluationCriteria: [
      { name: 'Price', weight: 40 },
      { name: 'Quality & Compliance', weight: 35 },
      { name: 'Lead Time', weight: 25 }
    ]
  };

  const built = buildSupplierEvaluationRecord({
    brief: safetyBrief,
    supplier: northstarPackaging,
    criteriaScores: [
      { criterionName: 'Price', score: 100 },
      { criterionName: 'Quality & Compliance', score: 100 },
      { criterionName: 'Lead Time', score: 100 }
    ],
    status: 'Completed'
  });

  assert.equal(built.ok, true);
  assert.equal(built.evaluation.weightedScore, 100);
  assert.equal(built.evaluation.eligibilityPassed, false);
  assert.equal(built.evaluation.recommendationEligible, false);
  assert.equal(built.evaluation.approvalState, 'Pending Human Selection (Not Approved)');

  const summary = summarizeEvaluations([built.evaluation]);
  assert.equal(summary.topCandidateSupplierId, null);
  assert.deepEqual(summary.ineligibleSupplierIds, ['SUP-001']);
});

test('buildSupplierComparisonRow marks missing supplier data as Not Provided', () => {
  const row = buildSupplierComparisonRow(
    {
      id: 'SUP-MISSING',
      name: 'Minimal Demo Vendor',
      category: '',
      capabilities: [],
      certifications: [],
      country: '',
      operatingLocations: [],
      leadTimeDays: null,
      moq: null,
      isSynthetic: true
    },
    null,
    null
  );

  assert.equal(row.category, 'Not Provided');
  assert.equal(row.capabilities, 'Not Provided');
  assert.equal(row.certifications, 'Not Provided');
  assert.equal(row.location, 'Not Provided');
  assert.equal(row.leadTime, 'Not Provided');
  assert.equal(row.moq, 'Not Provided');
  assert.equal(row.evaluationStatus, 'Not Started');
  assert.equal(row.weightedScore, null);
});
