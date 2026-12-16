import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addSupplierIdToShortlist,
  assessSupplierFit,
  filterSuppliers,
  getSupplierFilterOptions,
  getSyntheticSuppliers,
  removeSupplierIdFromShortlist
} from '../src/domain/supplier-intelligence.js';
import { getSyntheticDemoBriefs } from '../src/domain/sourcing-brief.js';

test('getSyntheticSuppliers returns fictional synthetic supplier directory with required fields', () => {
  const suppliers = getSyntheticSuppliers();
  assert.ok(suppliers.length >= 3);

  for (const sup of suppliers) {
    assert.ok(sup.id);
    assert.ok(sup.name);
    assert.ok(sup.category);
    assert.ok(sup.country);
    assert.ok(Array.isArray(sup.operatingLocations));
    assert.ok(Array.isArray(sup.capabilities));
    assert.ok(Array.isArray(sup.certifications));
    assert.equal(typeof sup.yearsInBusiness, 'number');
    assert.equal(typeof sup.leadTimeDays, 'number');
    assert.ok(sup.status);
    assert.ok(sup.summary);
    assert.equal(sup.isSynthetic, true);
    assert.equal(sup.performanceIndicators.isSynthetic, true);
  }
});

test('filterSuppliers supports search by name, category, location, certification, status, and capability', () => {
  const suppliers = getSyntheticSuppliers();

  const byName = filterSuppliers(suppliers, { query: 'Northstar' });
  assert.deepEqual(byName.map((s) => s.id), ['SUP-001']);

  const byCategory = filterSuppliers(suppliers, { category: 'Packaging Materials' });
  assert.deepEqual(byCategory.map((s) => s.id), ['SUP-001', 'SUP-004']);

  const byCertification = filterSuppliers(suppliers, { certification: 'RoHS Compliant' });
  assert.deepEqual(byCertification.map((s) => s.id), ['SUP-003', 'SUP-005']);

  const byLocation = filterSuppliers(suppliers, { location: 'Canada' });
  assert.deepEqual(byLocation.map((s) => s.id), ['SUP-003']);

  const byStatus = filterSuppliers(suppliers, { status: 'Inactive' });
  assert.deepEqual(byStatus.map((s) => s.id), ['SUP-006']);

  const byCapability = filterSuppliers(suppliers, { capability: 'stainless fasteners' });
  assert.deepEqual(byCapability.map((s) => s.id), ['SUP-003', 'SUP-005']);
});

test('getSupplierFilterOptions returns sorted unique filter values', () => {
  const options = getSupplierFilterOptions(getSyntheticSuppliers());
  assert.ok(options.categories.includes('Packaging Materials'));
  assert.ok(options.certifications.includes('ISO 9001'));
  assert.ok(options.statuses.includes('Active'));
  assert.ok(options.locations.includes('United States'));
});

test('assessSupplierFit explains matching and missing requirements deterministically', () => {
  const suppliers = getSyntheticSuppliers();
  const packagingBrief = getSyntheticDemoBriefs()[0]; // SB-DEMO-001: FSC, 14 days, corrugated cartons

  const northstar = suppliers.find((s) => s.id === 'SUP-001');
  const strongFit = assessSupplierFit(northstar, packagingBrief);
  assert.equal(strongFit.eligibilityPassed, true);
  assert.equal(strongFit.fitLevel, 'Strong Fit');
  assert.equal(strongFit.fitScore, 100);
  assert.equal(strongFit.isSyntheticAssessment, true);
  assert.ok(strongFit.matchingRequirements.length >= 4);
  assert.equal(strongFit.missingRequirements.length, 0);
  assert.match(strongFit.explanation, /human review is required/i);

  const greenLeaf = suppliers.find((s) => s.id === 'SUP-004'); // 21 days > 14 days target
  const partialFit = assessSupplierFit(greenLeaf, packagingBrief);
  assert.equal(partialFit.eligibilityPassed, true);
  assert.equal(partialFit.fitLevel, 'Strong Fit'); // 80/100 (40 cap + 20 cert + 20 loc, 0 lead time)
  assert.equal(partialFit.fitScore, 80);
  assert.ok(
    partialFit.missingRequirements.some((msg) => msg.includes('Lead-time gap'))
  );

  const harborline = suppliers.find((s) => s.id === 'SUP-006'); // Logistics, no FSC, inactive
  const weakFit = assessSupplierFit(harborline, packagingBrief);
  assert.equal(weakFit.eligibilityPassed, true); // matches "palletized delivery" full phrase
  assert.ok(weakFit.missingRequirements.some((msg) => msg.includes('Missing requested certification')));
  assert.ok(weakFit.missingRequirements.some((msg) => msg.includes('Inactive')));
});

test('assessSupplierFit regression: category/capability mismatch marks supplier Unsuitable even when secondary factors match', () => {
  const suppliers = getSyntheticSuppliers();
  const northstar = suppliers.find((s) => s.id === 'SUP-001'); // Packaging Materials

  const warehouseSafetyBrief = {
    id: 'SB-SAFETY-001',
    title: 'Warehouse Safety Supplies – Q1 Replenishment',
    businessNeed: 'Equip fulfillment associates with compliant PPE and safety gear.',
    scope: 'Annual supply of safety vests, hard hats, and cut-resistant gloves in United States.',
    requirements: [
      'ISO 9001 quality management certification',
      'Delivery within 14 calendar days of PO release'
    ],
    targetDate: '2026-06-30'
  };

  const result = assessSupplierFit(northstar, warehouseSafetyBrief);
  assert.equal(result.eligibilityPassed, false);
  assert.equal(result.fitLevel, 'Unsuitable');
  assert.equal(result.fitScore, 0);
  assert.ok(
    result.missingRequirements.some((msg) => msg.includes('Mandatory capability/category mismatch'))
  );
  assert.match(result.explanation, /Unsuitable/i);
});

test('assessSupplierFit regression: missing certifications and lead-time failure reduce weighted score and list gaps', () => {
  const suppliers = getSyntheticSuppliers();
  const evergreen = suppliers.find((s) => s.id === 'SUP-002'); // ISO 9001 only, 15 days lead time, light assembly

  const strictBrief = {
    id: 'SB-STRICT-001',
    title: 'Light Assembly Kits with RoHS and Fast Lead Time',
    businessNeed: 'Urgent replenishment of light assembly kits.',
    scope: '5,000 light assembly kits in United States.',
    requirements: [
      'RoHS compliant finish required',
      'Delivery within 10 calendar days'
    ],
    targetDate: '2026-07-15'
  };

  const result = assessSupplierFit(evergreen, strictBrief);
  assert.equal(result.eligibilityPassed, true);
  assert.equal(result.fitLevel, 'Partial Fit');
  assert.equal(result.fitScore, 60); // 40 capability + 0 cert + 20 location + 0 lead time
  assert.ok(result.missingRequirements.some((msg) => msg.includes('Missing requested certification(s): ROHS')));
  assert.ok(result.missingRequirements.some((msg) => msg.includes('Lead-time gap')));
});

test('shortlist pure helpers add without duplicates and remove cleanly', () => {
  const initial = { sourcingBriefId: 'SB-DEMO-001', supplierIds: [] };
  const afterAdd = addSupplierIdToShortlist(initial, 'SUP-001', '2026-12-06T10:00:00.000Z');
  assert.deepEqual(afterAdd.supplierIds, ['SUP-001']);

  const afterDup = addSupplierIdToShortlist(afterAdd, 'SUP-001', '2026-12-06T10:01:00.000Z');
  assert.deepEqual(afterDup.supplierIds, ['SUP-001']);

  const afterRemove = removeSupplierIdFromShortlist(afterDup, 'SUP-001', '2026-12-06T10:02:00.000Z');
  assert.deepEqual(afterRemove.supplierIds, []);
});
