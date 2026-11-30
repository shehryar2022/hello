import test from 'node:test';
import assert from 'node:assert/strict';
import { BUILDINGS, TECH_TREE } from './constants';
import { freshState } from './rules';
import {
  analyzeRecommendedBuildings,
  formatPaybackPeriod,
  RECOMMENDED_CATEGORY_META,
} from './recommendedBuildings';
import type { RecommendedCategoryKey } from './types';

test('RECOMMENDED_CATEGORY_META defines all 6 required advisor categories', () => {
  const keys = RECOMMENDED_CATEGORY_META.map((c) => c.key);
  assert.deepEqual(keys, [
    'most_profitable',
    'best_roi',
    'best_for_beginners',
    'best_long_term',
    'affordable',
    'highest_income',
  ]);
});

test('formatPaybackPeriod handles invalid, seconds, minutes, and hours', () => {
  assert.equal(formatPaybackPeriod(null), 'N/A');
  assert.equal(formatPaybackPeriod(0), 'N/A');
  assert.equal(formatPaybackPeriod(-15), 'N/A');
  assert.equal(formatPaybackPeriod(Number.NaN), 'N/A');
  assert.equal(formatPaybackPeriod(42.2), '43s');
  assert.equal(formatPaybackPeriod(125), '2m 5s');
  assert.equal(formatPaybackPeriod(3600), '1h');
  assert.equal(formatPaybackPeriod(5400), '1h 30m');
});

test('analyzeRecommendedBuildings excludes non-profitable buildings from all 6 recommendation lists', () => {
  const s = freshState();
  s.rank = 12;
  s.cash = 10_000_000;
  s.b.farms = 30;
  s.tech = s.tech || {};
  for (const t of TECH_TREE) {
    s.tech[t.id] = 1;
  }

  const analysis = analyzeRecommendedBuildings(s, 1_700_000_000_000);

  const allKeys: RecommendedCategoryKey[] = [
    'most_profitable',
    'best_roi',
    'best_for_beginners',
    'best_long_term',
    'affordable',
    'highest_income',
  ];

  for (const key of allKeys) {
    const list = analysis.categories[key];
    assert.ok(list.length > 0, `Category ${key} should have recommendations for a high-rank treasury`);
    for (const entry of list) {
      assert.ok(
        entry.netProfitPerSec > 0,
        `Building ${entry.def.id} in ${key} must have strictly positive netProfitPerSec (got ${entry.netProfitPerSec})`,
      );
      if (key === 'affordable') {
        assert.equal(entry.unlocked, true);
        assert.equal(entry.affordable, true);
      }
    }
  }

  // Ensure most_profitable is sorted descending by netProfitPerSec
  const mp = analysis.categories.most_profitable;
  for (let i = 1; i < mp.length; i++) {
    assert.ok(mp[i - 1].netProfitPerSec >= mp[i].netProfitPerSec);
  }

  // Ensure best_roi is sorted descending by roiPctPerMin
  const roi = analysis.categories.best_roi;
  for (let i = 1; i < roi.length; i++) {
    assert.ok(roi[i - 1].roiPctPerMin >= roi[i].roiPctPerMin);
  }

  // Ensure highest_income is sorted descending by grossIncomePerSec
  const hi = analysis.categories.highest_income;
  for (let i = 1; i < hi.length; i++) {
    assert.ok(hi[i - 1].grossIncomePerSec >= hi[i].grossIncomePerSec);
  }
});

test('affordable category is empty when player has zero cash', () => {
  const s = freshState();
  s.cash = 0;
  const analysis = analyzeRecommendedBuildings(s, 1_700_000_000_000);
  assert.equal(analysis.categories.affordable.length, 0);
  assert.equal(Object.keys(analysis.byBuildingId).length, BUILDINGS.length);
});

test('energyDeficit and lowHappiness heuristics prioritize power and positive-happiness picks for beginners', () => {
  const s = freshState();
  s.cash = 250_000;
  s.hap = 35; // lowHappiness (< 55)
  // Force an energy deficit by placing heavy energy consumers without grid plants
  s.b.factories = 8;
  s.b.solar = 0;
  s.b.hydro = 0;
  s.b.nuclear = 0;

  const analysis = analyzeRecommendedBuildings(s, 1_700_000_000_000);
  assert.equal(analysis.energyDeficit, true);
  assert.equal(analysis.lowHappiness, true);
  assert.ok(analysis.categories.best_for_beginners.length > 0);
  const hasPowerReason = analysis.categories.best_for_beginners.some(
    (entry) => entry.energyDelta > 0 && entry.categoryReasons.best_for_beginners === 'Power + Profit',
  );
  assert.equal(hasPowerReason, true);
});
