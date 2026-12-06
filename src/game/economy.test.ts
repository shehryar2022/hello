import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BOOSTERS,
  BUILDING_POLICIES,
  BUILDINGS,
  CLOUD_MAX_RANK,
  FISCAL_COMMIT_CD_MS,
  getBuildingLevelMultiplier,
  GX_PROJECT_TYPES,
  MAX_BUILDING_LEVEL,
  MAX_CONSTRUCTION_QUEUE,
  MAX_RANK,
  MAX_UPGRADE_QUEUE,
  MIN_RANK,
  NATIONAL_DECISIONS,
  NATIONAL_POLICIES,
  POLICY_CATEGORY_CD_MS,
  QUEUE_SUBSCRIPTIONS,
  RANKS,
  SUBSCRIPTIONS,
  TECH_TREE,
} from './constants';
import { CITY_PLOTS, PLOT_BY_ID } from '../city3d/cityLayout';
import {
  applyAdvanceLocalMegaProjectStage,
  applyBuyBooster,
  applyBuyBuilding,
  applyBuyQueueSubscription,
  applyBuyRank,
  applyBuySubscription,
  applyChangePolicyStance,
  applyCollectTax,
  applyCommitFiscalReform,
  applyDemolishBuilding,
  applyEnactNationalDecision,
  applySetBuildingPolicy,
  applyStartBuildingUpgrade,
  applyStartLocalMegaProject,
  applyUnlockTech,
  calculateGdp,
  calculateIncome,
  claimLocalMegaProject,
  claimLocalMegaProjectStageMilestone,
  cleanSavePayload,
  computeEconomySnapshot,
  extractFiscalDraft,
  freshState,
  getBoosterActivationInfo,
  getBuildingUpgradeQuote,
  getBuildSpeedMultiplier,
  getConstructionQueue,
  getDemolishRefund,
  getMaxConstructionQueueSlots,
  getRankEligibility,
  getUpgradeQueue,
  karachiDateInt,
  migrateState,
  presetToFiscalDraft,
  PROJECT_STAGES,
  tickConstructionQueue,
  tickLocalMegaProjects,
  tickUpgradeQueue,
  totalBuildings,
} from './rules';

test('1. Idempotent legacy migration consolidates provinces & 24 old buildings without wiping cash/sub/gems', () => {
  const legacyRaw = {
    cash: 1_234_567,
    gems: 42,
    rank: 0, // legacy starting rank
    pop: 48,
    b: {
      farm: 4,
      fact: 2,
      solar: 3,
      tech: 1,
      quantum: 2,
      port: 1,
    },
    gx: {
      cond: { parl: 95 },
      lvl: { farm: 3, tech: 2 },
      acc: 10,
      blk: 0,
      pb: 0,
      ph: 0,
      log: [],
      exp: null,
    },
    sub: { tier: 'weekly' as const, exp: Date.now() + 86_400_000, lastClaimDay: '2026-11-26' },
    provinces: [
      { id: 'prov_1', slot: 1, name: 'Capital', flagId: 'crest_star', color: '#3fd2ff', gdp: 100_000, pop: 12, allocTotal: 50_000 },
      { id: 'prov_2', slot: 2, name: 'Harbor Zone', flagId: 'harbor_stripes', color: '#ffc23d', paidPrice: 200_000, gdp: 400_000, pop: 10, allocTotal: 100_000 },
    ],
  };

  const migrated1 = migrateState(legacyRaw);
  assert.equal(migrated1.gems, 42);
  assert.equal(migrated1.rank, MIN_RANK); // clamped safely from 0 to 1
  assert.equal(migrated1.b.farms, 4);
  assert.equal(migrated1.b.factories, 2);
  assert.equal(migrated1.b.solar_plants, 3);
  assert.equal(migrated1.b.tech_parks, 1);
  assert.equal(migrated1.b.data_centers, 2);
  assert.equal(migrated1.b.ports, 1);
  assert.equal(migrated1.gx.lvl.farms, 3);
  // Preserves original cash + adds proportional consolidation credit for slot > 1 & allocated budgets
  const expectedBonus = Math.round(50_000 * 0.8 + (200_000 * 0.5 + 100_000 * 0.8 + 400_000 * 0.25));
  assert.equal(migrated1.cash, 1_234_567 + expectedBonus);
  assert.ok(migrated1.pop > 48);
  assert.equal(migrated1.milestones?.__prov_migrated_v1, 1);
  assert.equal(migrated1.sub?.tier, 'weekly');
  assert.equal('provinces' in migrated1, false);

  // Idempotent replay: migrating already-migrated state does NOT double-credit or re-add buildings
  const migrated2 = migrateState(migrated1 as unknown as Record<string, unknown>);
  assert.equal(migrated2.cash, migrated1.cash);
  assert.equal(migrated2.pop, migrated1.pop);
  assert.equal(migrated2.b.farms, 4);
  assert.equal(migrated2.milestones?.__prov_migrated_v1, 1);

  // Clean save payload never exceeds Firestore caps (<=35 building keys) and omits provinces
  const cleaned = cleanSavePayload(migrated2);
  assert.equal('provinces' in cleaned, false);
  assert.ok(Object.keys(cleaned.b as Record<string, unknown>).length <= 35);
  assert.equal(Object.keys(cleaned.b as Record<string, unknown>).length, 35);
});

test('2. 227 buildings across 10 categories & 227 3D city plots, unlock gates, timed construction queue (max 5), and completion', () => {
  assert.equal(BUILDINGS.length, 227);
  assert.equal(CITY_PLOTS.length, 227);
  for (const def of BUILDINGS) {
    assert.ok(PLOT_BY_ID[def.id], `Missing 3D city plot for building ${def.id}`);
  }
  const cats = new Set(BUILDINGS.map((b) => b.cat));
  assert.deepEqual(
    [...cats].sort(),
    [
      'agriculture',
      'commercial',
      'energy',
      'healthcare_edu',
      'industry',
      'infrastructure',
      'public_services',
      'residential',
      'special',
      'technology',
    ],
  );

  const now = 1_750_000_000_000;
  let state = freshState();
  state.cash = 10_000_000;

  // Higher-rank building blocked at Rank 1
  const blockedRank = applyBuyBuilding(state, 'factories', 1, now);
  assert.equal(blockedRank.ok, false);
  assert.match(blockedRank.reason || '', /Rank 2/i);

  // Instant farm builds immediately (buildSec === 0)
  const bFarm = applyBuyBuilding(state, 'farms', 1, now);
  assert.equal(bFarm.ok, true);
  assert.equal(bFarm.instant, true);
  assert.equal(bFarm.newCount, 1);
  state = bFarm.state;

  // Give enough buildings to unlock greenhouses/roads/solar_plants/textile_mills/markets
  state.b.farms = 5;
  const q1 = applyBuyBuilding(state, 'markets', 1, now);
  assert.equal(q1.ok, true);
  assert.equal(q1.instant, false);
  assert.ok(q1.durationSec >= 2);
  state = q1.state;
  assert.equal(state.b.markets, 0); // Not added until timer finishes
  assert.equal(getConstructionQueue(state, now).length, 1);

  // Duplicate queue for same building blocked while active
  assert.equal(applyBuyBuilding(state, 'markets', 1, now + 1000).ok, false);

  // Queue up to MAX_CONSTRUCTION_QUEUE (5) slots, reject 6th
  state = applyBuyBuilding(state, 'textile_mills', 1, now).state;
  state = applyBuyBuilding(state, 'greenhouses', 1, now).state;
  state = applyBuyBuilding(state, 'roads', 1, now).state;
  state = applyBuyBuilding(state, 'solar_plants', 1, now).state;
  assert.equal(getConstructionQueue(state, now).length, MAX_CONSTRUCTION_QUEUE);

  // Wait before finishAt -> nothing completes early
  const before = tickConstructionQueue(state, now + 1000);
  assert.equal(before.completed.length, 0);

  // Advance past markets finishAt -> completes cleanly and grants building
  const finishMarketsAt = getConstructionQueue(state, now)[0].finishAt;
  const after = tickConstructionQueue(state, finishMarketsAt + 10);
  assert.ok(after.completed.some((c) => c.buildingId === 'markets' && c.qty === 1));
  assert.equal(after.state.b.markets, 1);
  assert.equal(getConstructionQueue(after.state, finishMarketsAt + 10).length, 4);
});

test('3. 20 National Policies have pros/cons, enforce 5-minute cooldown per category, and cleanSavePayload preserves caps', () => {
  assert.equal(NATIONAL_POLICIES.length, 20);
  const now = 1_750_000_000_000;
  let state = freshState();
  state.cash = 1_000_000;
  state.b.factories = 4;

  // All 20 policy categories fit via v2: packing while staying within top-level tech <= 16 Firestore limit
  for (const cat of NATIONAL_POLICIES) {
    assert.equal(cat.options.length, 3);
    assert.ok(cat.options[1].pros.length > 0 && cat.options[1].cons.length > 0);
    const res = applyChangePolicyStance(state, cat.id, 1, now);
    assert.equal(res.ok, true, `Failed activating stance 1 for ${cat.id}: ${res.reason}`);
    state = res.state;
  }

  // Cooldown blocks rapid toggling of p_tax
  const flip = applyChangePolicyStance(state, 'p_tax', 2, now + 10_000);
  assert.equal(flip.ok, false);
  assert.match(flip.reason || '', /Cooldown/i);

  // Allowed after 5-minute cooldown expires
  const afterCd = applyChangePolicyStance(state, 'p_tax', 2, now + POLICY_CATEGORY_CD_MS + 100);
  assert.equal(afterCd.ok, true);

  // Check all 6 doctrines + 9 policies stay <= 16 entries in cleanSavePayload
  let maxedTech = afterCd.state;
  maxedTech.cash = 500_000_000;
  maxedTech.b.farms = 60;
  for (const t of TECH_TREE) {
    maxedTech = applyUnlockTech(maxedTech, t.id, now).state;
  }
  const cleaned = cleanSavePayload(maxedTech);
  assert.ok(Object.keys(cleaned.tech as Record<string, unknown>).length <= 16);
  assert.ok(Object.keys(cleaned.milestones as Record<string, unknown>).length <= 40);
});

test('4. Draft & Commit Fiscal Reform costs Coins and enforces 45s cooldown against tax-flipping exploits', () => {
  const now = 1_750_000_000_000;
  let state = freshState();
  state.cash = 50_000;
  state.b.farms = 5;

  const baseDraft = extractFiscalDraft(state);
  assert.equal(applyCommitFiscalReform(state, baseDraft, now).ok, false); // No changes

  const revDraft = presetToFiscalDraft(baseDraft, 'revenue');
  const enacted = applyCommitFiscalReform(state, revDraft, now);
  assert.equal(enacted.ok, true);
  assert.ok(enacted.cost >= 500);
  assert.equal(enacted.state.cash, 50_000 - enacted.cost);
  assert.equal(enacted.state.tax, 22);
  state = enacted.state;

  // Immediate tax flip before Collect Tax is blocked by 45s cooldown
  const blissDraft = presetToFiscalDraft(extractFiscalDraft(state), 'welfare');
  const blocked = applyCommitFiscalReform(state, blissDraft, now + 5_000);
  assert.equal(blocked.ok, false);
  assert.match(blocked.reason || '', /cooldown/i);

  const afterCd = applyCommitFiscalReform(state, blissDraft, now + FISCAL_COMMIT_CD_MS + 100);
  assert.equal(afterCd.ok, true);
  assert.equal(afterCd.state.tax, 12);
});

test('5. 7 Boosters enforce daily Karachi limits, cooldowns, mutual exclusion, construction speed boost, and <=2.5x cap', () => {
  assert.equal(BOOSTERS.length, 7);
  const now = Date.UTC(2026, 10, 26, 10, 0, 0);
  let state = freshState();
  state.cash = 50_000_000;
  state.b.farms = 10;
  state.b.solar_plants = 2;

  // Queuing markets, then triggering build_speed_boost halves remaining time and sets 2.0x build speed
  state = applyBuyBuilding(state, 'markets', 1, now).state;
  const beforeFinish = getConstructionQueue(state, now)[0].finishAt;
  const speedDef = BOOSTERS.find((b) => b.id === 'build_speed_boost')!;
  const spdRes = applyBuyBooster(state, speedDef, now + 1000);
  assert.equal(spdRes.ok, true);
  state = spdRes.state;
  assert.equal(getBuildSpeedMultiplier(state, now + 2000), 2);
  const afterFinish = getConstructionQueue(state, now + 1000)[0].finishAt;
  assert.ok(afterFinish < beforeFinish);

  // Mutual exclusion between income_boost and growth_boost
  const incDef = BOOSTERS.find((b) => b.id === 'income_boost')!;
  const groDef = BOOSTERS.find((b) => b.id === 'growth_boost')!;
  state = applyBuyBooster(state, groDef, now + 2000).state;
  const blockedInc = applyBuyBooster(state, incDef, now + 5000);
  assert.equal(blockedInc.ok, false);

  // Combining growth_boost (1.6x + 20% trade) + gem 2x boost (2.0x) MUST stay capped <= 2.5x on gross output!
  const normalGross = calculateIncome(state, { nowMs: now + 5000, ignoreTempBoosters: true }).gross;
  state.boost = 30;
  const cappedGross = calculateIncome(state, { nowMs: now + 5000 }).gross;
  assert.ok(cappedGross / normalGross <= 2.501, `Expected capped temp mult <= 2.5x, got ${cappedGross / normalGross}`);

  // Daily cap rolls over on next Asia/Karachi calendar day
  let capState = freshState();
  capState.cash = 100_000_000;
  const taxDef = BOOSTERS.find((b) => b.id === 'tax_boost')!;
  let t = now;
  for (let i = 0; i < taxDef.dailyLimit; i++) {
    const r = applyBuyBooster(capState, taxDef, t);
    assert.equal(r.ok, true);
    capState = r.state;
    capState = applyCollectTax({ ...capState, taxPool: 1000 }, 0, t + 1000, () => 0.9).state;
    t += (taxDef.cd + 5) * 1000;
  }
  assert.equal(getBoosterActivationInfo(capState, 'tax_boost', t).usedToday, taxDef.dailyLimit);
  assert.equal(applyBuyBooster(capState, taxDef, t).ok, false);

  const nextDayMs = now + 86_400_000 * 2;
  assert.notEqual(karachiDateInt(now), karachiDateInt(nextDayMs));
  assert.equal(getBoosterActivationInfo(capState, 'tax_boost', nextDayMs).usedToday, 0);
  assert.equal(applyBuyBooster(capState, taxDef, nextDayMs).ok, true);
});

test('6. Multi-factor Rank 1..25 progression gates, promotion rewards, & Real GDP stability on cash spend', () => {
  assert.equal(MIN_RANK, 1);
  assert.equal(CLOUD_MAX_RANK, 25);
  assert.equal(MAX_RANK, 25);
  assert.equal(RANKS.length, 26);

  let state = freshState();
  state.cash = 100_000;
  // Cannot jump to Rank 2 without 6 buildings & 14K Real GDP
  const early = getRankEligibility(state, 2);
  assert.equal(early.eligible, false);
  assert.ok(early.missingBuildings > 0);
  assert.equal(applyBuyRank(state, 2).ok, false);

  // Meet Rank 2 gates cleanly
  state.b.farms = 6;
  state.hap = 60;
  state.cash = 150_000;
  const gemsBefore = state.gems;
  const ready2 = getRankEligibility(state, 2);
  assert.equal(ready2.eligible, true);

  const promoted2 = applyBuyRank(state, 2);
  assert.equal(promoted2.ok, true);
  assert.equal(promoted2.state.rank, 2);
  assert.equal(promoted2.state.cash, 150_000 - RANKS[2].cost + (RANKS[2].rewardCoins ?? 0));
  assert.equal(promoted2.state.gems, gemsBefore + (RANKS[2].rewardGems ?? 0));

  // Buying a building invests cash into capital equity -> Real GDP stays resilient rather than crashing to 0
  const rich = { ...freshState(), cash: 50_000, b: { ...freshState().b, farms: 10, solar_plants: 2 } };
  const gdpBefore = calculateGdp(rich);
  const bought = applyBuyBuilding(rich, 'markets', 1, Date.now());
  assert.equal(bought.ok, true);
  assert.ok(calculateGdp(bought.state) > 0 && gdpBefore > 0);

  // Energy shortage creates drag penalty, Grid surplus lifts prodMult
  const starved = { ...freshState(), b: { ...freshState().b, steel_plants: 2 } };
  const powered = { ...freshState(), b: { ...freshState().b, steel_plants: 2, power_stations: 1 } };
  const sStarved = computeEconomySnapshot(starved);
  const sPowered = computeEconomySnapshot(powered);
  assert.ok(sStarved.energyFactor < 1);
  assert.ok(sPowered.energyFactor > 1);
  assert.ok(sPowered.net > sStarved.net);
});

test('7. Buddy Coin subscriptions (2/5/12) and Diamond Queue Passes (25/150/350 -> 7/10/20 slots) enforce strict currency separation', () => {
  const now = 1_750_000_000_000;
  assert.equal(SUBSCRIPTIONS[0].currency, 'buddyCoins');
  assert.equal(SUBSCRIPTIONS[0].cost, 2);
  assert.equal(SUBSCRIPTIONS[0].durMs, 2 * 3_600_000);
  assert.equal(SUBSCRIPTIONS[1].currency, 'buddyCoins');
  assert.equal(SUBSCRIPTIONS[1].cost, 5);
  assert.equal(SUBSCRIPTIONS[1].durMs, 3 * 86_400_000);
  assert.equal(SUBSCRIPTIONS[2].currency, 'buddyCoins');
  assert.equal(SUBSCRIPTIONS[2].cost, 12);
  assert.equal(SUBSCRIPTIONS[2].durMs, 7 * 86_400_000);

  let s = freshState();
  s.cash = 1_000_000_000;
  s.gems = 500;
  s.buddyCoins = 5;
  const r1 = applyBuySubscription(s, SUBSCRIPTIONS[0], now);
  assert.equal(r1.ok, true);
  assert.equal(r1.exp, now + 2 * 3_600_000);
  assert.equal(r1.state.buddyCoins, 3);
  assert.equal(r1.state.cash, 1_000_000_000);
  assert.equal(r1.state.gems, 500);
  assert.equal(applyBuySubscription(r1.state, SUBSCRIPTIONS[0], now + 1000).ok, false);

  // Queue Pass requires Diamonds only and expands slots 5 -> 7 -> 10 -> 20
  assert.equal(getMaxConstructionQueueSlots(s, now), 5);
  assert.equal(QUEUE_SUBSCRIPTIONS[0].cost, 25);
  assert.equal(QUEUE_SUBSCRIPTIONS[1].cost, 150);
  assert.equal(QUEUE_SUBSCRIPTIONS[2].cost, 350);

  const qBuy = applyBuyQueueSubscription(r1.state, QUEUE_SUBSCRIPTIONS[0], now);
  assert.equal(qBuy.ok, true);
  assert.equal(qBuy.state.gems, 475);
  assert.equal(qBuy.state.cash, 1_000_000_000);
  assert.equal(qBuy.state.buddyCoins, 3);
  assert.equal(getMaxConstructionQueueSlots(qBuy.state, now + 1000), 7);
  // Cannot re-buy same queue pass tier while active
  assert.equal(applyBuyQueueSubscription(qBuy.state, QUEUE_SUBSCRIPTIONS[0], now + 1000).ok, false);

  // Upgrade to 3d Queue Pass (+5 slots -> 10 total)
  const qUpgrade = applyBuyQueueSubscription(qBuy.state, QUEUE_SUBSCRIPTIONS[1], now + 1000);
  assert.equal(qUpgrade.ok, true);
  assert.equal(qUpgrade.state.gems, 325);
  assert.equal(getMaxConstructionQueueSlots(qUpgrade.state, now + 2000), 10);

  // Active builds in queue slots 6..7 still finish even after Queue Pass expires!
  let queuedState = qUpgrade.state;
  queuedState.rank = 5;
  queuedState.b.farms = 20;
  for (const id of ['markets', 'textile_mills', 'greenhouses', 'roads', 'solar_plants', 'food_plant', 'power_stations']) {
    const res = applyBuyBuilding(queuedState, id, 1, now + 3000);
    assert.equal(res.ok, true, `Expected ${id} to queue into expanded slots: ${res.reason}`);
    queuedState = res.state;
  }
  assert.equal(getConstructionQueue(queuedState, now + 3000).length, 7);
  const afterQueuePassExpiry = QUEUE_SUBSCRIPTIONS[1].durMs + now + 10_000;
  assert.equal(getMaxConstructionQueueSlots(queuedState, afterQueuePassExpiry), 5);
  const finished = tickConstructionQueue(queuedState, afterQueuePassExpiry);
  assert.equal(finished.completed.length, 7);
  assert.equal(finished.state.b.power_stations, 1);
});

import {
  applyClaimAchievement,
  applyClaimWeeklyMission,
  rotateWeeklyMissionsIfNeeded,
  selectWeeklyMissionIds,
  sortLeaderboardProfiles,
  weekKeyFor,
} from './rules';
import { ACHIEVEMENTS, WEEKLY_MISSIONS } from './constants';

test('8. Building demolition refunds 45%, per-building policies enforce exclusions, and Cabinet Decisions enforce cooldowns', () => {
  const now = 1_750_000_000_000;
  let state = freshState();
  state.cash = 5_000_000;
  state.b.factories = 4;
  state.b.textile_mills = 2;
  state.b.solar_plants = 2;

  assert.ok(BUILDING_POLICIES.length >= 6);
  const baseSnap = computeEconomySnapshot(state, { nowMs: now });
  const pol1 = applySetBuildingPolicy(state, 'factories', 'overtime_shift');
  assert.equal(pol1.ok, true);
  state = pol1.state;
  assert.equal(state.bPolicies?.factories, 'overtime_shift');
  const overtimeSnap = computeEconomySnapshot(state, { nowMs: now });
  assert.ok(overtimeSnap.sectorIncome.industry > baseSnap.sectorIncome.industry);

  const conflict = applySetBuildingPolicy(state, 'textile_mills', 'eco_operation');
  assert.equal(conflict.ok, false);
  assert.match(conflict.reason || '', /Conflicts/i);

  const cashBeforeDemolish = state.cash;
  const factoryDef = BUILDINGS.find((b) => b.id === 'factories')!;
  const dem = applyDemolishBuilding(state, 'factories', 1);
  assert.equal(dem.ok, true);
  assert.equal(dem.newCount, 3);
  assert.equal(dem.refund, getDemolishRefund(factoryDef, 1));
  assert.equal(dem.state.cash, cashBeforeDemolish + dem.refund);
  state = dem.state;

  const demAll = applyDemolishBuilding(state, 'factories', 3);
  assert.equal(demAll.ok, true);
  assert.equal(demAll.newCount, 0);
  assert.equal(demAll.state.bPolicies?.factories, undefined);
  assert.equal(applyDemolishBuilding(demAll.state, 'factories', 1).ok, false);

  state.rank = 5;
  state.b.farms = 25;
  state.gx.cond.parl = 70;
  const dec = NATIONAL_DECISIONS.find((d) => d.id === 'grid_modernization')!;
  const decRes = applyEnactNationalDecision(state, dec.id, now);
  assert.equal(decRes.ok, true);
  assert.equal(decRes.state.gx.cond.parl, 85);
  assert.equal(applyEnactNationalDecision(decRes.state, dec.id, now + 5000).ok, false);
});

test('9. Lossless v2 packing preserves Rank 25, all 107 active buildings, policies & achievements through Firestore rule cap', () => {
  const rich = freshState();
  rich.rank = 25;
  for (const d of BUILDINGS) {
    rich.b[d.id] = 5;
    rich.gx.lvl[d.id] = 3;
  }
  rich.bPolicies = { farms: 'eco_operation', space_center: 'premium_service' };
  rich.achievements = { ach_city_15: 1, ach_rank_15: 1, ach_sectors_10: 1 };
  rich.weeklyDay = '2026-W48';
  rich.weeklyClaimed = { wk_build_60: 1 };
  rich.cityTimeMode = 'night';
  rich.cityWeather = 'rain';

  const packed = cleanSavePayload(rich);
  assert.ok(Object.keys(packed.b as Record<string, unknown>).length <= 60);
  assert.ok(Object.keys((packed.gx as Record<string, unknown>).lvl as Record<string, unknown>).length <= 60);
  assert.equal(packed.rank, 25);
  assert.ok(Array.isArray(packed.provBudgetLog));
  assert.ok((packed.provBudgetLog as string[]).length <= 50);

  const restored = migrateState(packed as never);
  assert.equal(restored.rank, 25);
  assert.equal(totalBuildings(restored), BUILDINGS.length * 5);
  assert.equal(restored.b.space_center, 5);
  assert.equal(restored.gx.lvl.space_center, 3);
  assert.equal(restored.bPolicies?.space_center, 'premium_service');
  assert.equal(restored.achievements?.ach_sectors_10, 1);
  assert.equal(restored.weeklyDay, '2026-W48');
  assert.equal(restored.weeklyClaimed?.wk_build_60, 1);
  assert.equal(restored.cityTimeMode, 'night');
  assert.equal(restored.cityWeather, 'rain');
});

test('10. Weekly missions rotate per ISO week, achievements grant idempotent rewards, and leaderboard sorting is deterministic', () => {
  const now = 1_750_000_000_000;
  const wk = weekKeyFor(now);
  let state = rotateWeeklyMissionsIfNeeded(freshState(), now);
  state.b.farms = 65;
  state.pop = 90;
  state.hap = 90;
  state.fused = 5;
  state.tech = { smart_grid: 1, eco_catalysis: 1, healthcare_act: 1, auto_customs: 1 };

  const activeIdx = selectWeeklyMissionIds(wk);
  assert.equal(activeIdx.length, 3);
  const firstWeekly = WEEKLY_MISSIONS[activeIdx[0]];
  const wClaim = applyClaimWeeklyMission(state, firstWeekly.id, wk, 1);
  if (firstWeekly.f(state) >= firstWeekly.g) {
    assert.equal(wClaim.ok, true);
    assert.equal(applyClaimWeeklyMission(wClaim.state, firstWeekly.id, wk, 1).ok, false);
  }

  const ach = ACHIEVEMENTS.find((a) => a.id === 'ach_city_15')!;
  const aClaim = applyClaimAchievement(state, ach.id);
  assert.equal(aClaim.ok, true);
  assert.equal(aClaim.gemsAdded, ach.rewardGems);
  assert.equal(aClaim.cashAdded, ach.rewardCash);
  assert.equal(applyClaimAchievement(aClaim.state, ach.id).ok, false);

  const pA = { id: 'a', username: 'Alpha', usernameLower: 'alpha', countryCode: 'PK', countryName: 'Pakistan', gdp: 1_000_000, cash: 50_000, gems: 5, level: 2, rank: 2, stats: { buildings: 100, completedTrades: 1, tradesSent: 0, tradesReceived: 0, cashTraded: 0, gemsTraded: 0 } };
  const pB = { id: 'b', username: 'Beta', usernameLower: 'beta', countryCode: 'US', countryName: 'United States', gdp: 2_000_000, cash: 100_000, gems: 10, level: 3, rank: 3, stats: { buildings: 10, completedTrades: 0, tradesSent: 0, tradesReceived: 0, cashTraded: 0, gemsTraded: 0 } };
  assert.equal(sortLeaderboardProfiles([pA, pB], 'overall')[0].id, 'b');
  assert.equal(sortLeaderboardProfiles([pA, pB], 'buildingDev')[0].id, 'a');
});

test('11. Building Levels 1..50 enforce 5 progression tiers, diminishing returns, queue cap (3), and Lv 50 max cap', () => {
  assert.equal(MAX_BUILDING_LEVEL, 50);
  const m1 = getBuildingLevelMultiplier(1);
  const m10 = getBuildingLevelMultiplier(10);
  const m25 = getBuildingLevelMultiplier(25);
  const m50 = getBuildingLevelMultiplier(50);
  assert.equal(m1, 1);
  assert.ok(m10 > m1 && m25 > m10 && m50 > m25);
  // Diminishing marginal gain per level: (m50 - m25)/25 < (m10 - m1)/9
  assert.ok((m50 - m25) / 25 < (m10 - m1) / 9);

  const now = 1_750_000_000_000;
  let state = freshState();
  state.cash = 10_000_000;
  state.b.farms = 3;
  state.b.markets = 2;
  state.b.solar_plants = 2;
  state.b.roads = 2;

  const qQuote = getBuildingUpgradeQuote(state, 'farms', now);
  assert.ok(qQuote && !qQuote.isMax && qQuote.cost > 0 && qQuote.durSec >= 3);

  const u1 = applyStartBuildingUpgrade(state, 'farms', now);
  assert.equal(u1.ok, true);
  assert.equal(u1.targetLevel, 2);
  state = u1.state;
  assert.equal(applyStartBuildingUpgrade(state, 'farms', now + 1000).ok, false); // Duplicate blocked

  state = applyStartBuildingUpgrade(state, 'markets', now).state;
  state = applyStartBuildingUpgrade(state, 'solar_plants', now).state;
  assert.equal(getUpgradeQueue(state).length, MAX_UPGRADE_QUEUE);
  assert.equal(applyStartBuildingUpgrade(state, 'roads', now).ok, false); // Queue cap 3

  const finishAt = getUpgradeQueue(state)[0].finishAt;
  const completed = tickUpgradeQueue(state, finishAt + 5000);
  assert.ok(completed.completed.length >= 1);
  assert.equal(completed.state.gx.lvl.farms, 2);

  const maxed = { ...completed.state, upgQueue: [], gx: { ...completed.state.gx, lvl: { ...completed.state.gx.lvl, farms: MAX_BUILDING_LEVEL } } };
  const maxQuote = getBuildingUpgradeQuote(maxed, 'farms', now);
  assert.equal(maxQuote?.isMax, true);
  assert.equal(applyStartBuildingUpgrade(maxed, 'farms', now).ok, false);
});

test('12. 3-stage Mega Projects enforce milestone payouts once per stage and deduct milestone payouts on final completion', () => {
  assert.equal(PROJECT_STAGES, 3);
  const now = 1_750_000_000_000;
  let state = freshState();
  state.cash = 10_000_000;
  state.gems = 10;
  const def = GX_PROJECT_TYPES.school;

  const s1 = applyStartLocalMegaProject(state, 'school', now);
  assert.equal(s1.ok, true);
  assert.equal(s1.project?.stage, 1);
  assert.equal(s1.project?.totalStages, 3);
  const projId = s1.project!.id;
  state = s1.state;

  // Stage 1 finish must NOT mark overall project done before Stage 2 & 3 advance
  const s1DoneAt = s1.project!.finishAt + 100;
  const earlyTick = tickLocalMegaProjects(state, s1DoneAt);
  assert.equal(earlyTick.finishedTypes.length, 0);
  assert.equal(claimLocalMegaProject(state, projId, s1DoneAt).ok, false);

  // Claim Stage 1 milestone once
  const ms1 = claimLocalMegaProjectStageMilestone(state, projId, s1DoneAt);
  assert.equal(ms1.ok, true);
  assert.equal(ms1.stage, 1);
  state = ms1.state;
  assert.equal(claimLocalMegaProjectStageMilestone(state, projId, s1DoneAt + 100).ok, false);

  // Advance Stage 1 -> Stage 2 -> wait -> Claim Stage 2 milestone -> Advance Stage 3 -> wait -> Final claim
  const adv2 = applyAdvanceLocalMegaProjectStage(state, projId, s1DoneAt + 200);
  assert.equal(adv2.ok, true);
  assert.equal(adv2.nextStage, 2);
  state = adv2.state;
  const s2DoneAt = state.megaProjects!.find((p) => p.id === projId)!.finishAt + 100;
  const ms2 = claimLocalMegaProjectStageMilestone(state, projId, s2DoneAt);
  assert.equal(ms2.ok, true);
  state = ms2.state;

  const adv3 = applyAdvanceLocalMegaProjectStage(state, projId, s2DoneAt + 200);
  assert.equal(adv3.ok, true);
  assert.equal(adv3.nextStage, 3);
  state = adv3.state;
  const s3DoneAt = state.megaProjects!.find((p) => p.id === projId)!.finishAt + 100;

  const fin = claimLocalMegaProject(state, projId, s3DoneAt);
  assert.equal(fin.ok, true);
  assert.equal(ms1.coinsAdded + ms2.coinsAdded + fin.coinsAdded, def.rewardCoins);
  assert.equal(ms1.gemsAdded + ms2.gemsAdded + fin.gemsAdded, def.rewardGems);
  assert.equal(claimLocalMegaProject(fin.state, projId, s3DoneAt + 100).ok, false);
});

test('13. Demolishing last unit of a building prunes its orphaned upgrade queue slot', () => {
  const now = 1_750_000_000_000;
  let state = freshState();
  state.cash = 10_000_000;
  state.b.farms = 1;

  const upg = applyStartBuildingUpgrade(state, 'farms', now);
  assert.equal(upg.ok, true);
  assert.equal(getUpgradeQueue(upg.state).length, 1);

  const demolished = applyDemolishBuilding(upg.state, 'farms', 1);
  assert.equal(demolished.ok, true);
  assert.equal(demolished.newCount, 0);
  assert.equal(getUpgradeQueue(demolished.state).length, 0);

  // Even if an orphaned slot exists in loaded save state, tickUpgradeQueue prunes it without upgrading unowned building
  const poisoned = {
    ...demolished.state,
    upgQueue: [{ buildingId: 'farms', fromLevel: 1, toLevel: 2, finishAt: now + 1000, totalSec: 1, costPaid: 100 }],
  };
  const ticked = tickUpgradeQueue(poisoned, now + 5000);
  assert.equal(ticked.completed.length, 0);
  assert.equal(ticked.state.gx.lvl.farms, 1);
  assert.equal(getUpgradeQueue(ticked.state).length, 0);
});

test('14. MEDIUM economy rebalance enforces 0-building zero income, cash-independent GDP, monotonic upgrades, and tech rank gates', () => {
  const now = 1_750_000_000_000;
  // 0 buildings produce 0 gross and 0 net (no free ghost income)
  const bare = freshState();
  const bareIncome = calculateIncome(bare, { nowMs: now });
  assert.equal(bareIncome.gross, 0);
  assert.equal(bareIncome.net, 0);

  // Real GDP does not inflate when cash changes from 260 to 100,000,000
  const lowCash = { ...freshState(), cash: 260, b: { ...freshState().b, farms: 6 }, hap: 60 };
  const hugeCash = { ...lowCash, cash: 100_000_000 };
  assert.equal(calculateGdp(lowCash), calculateGdp(hugeCash));

  // Monotonic Lv 1..49 building upgrade cost and duration without downward jumps
  const upgState = { ...freshState(), b: { ...freshState().b, farms: 5 }, cash: 10_000_000 };
  let prevCost = 0;
  let prevDur = 0;
  for (let lvl = 1; lvl < MAX_BUILDING_LEVEL; lvl++) {
    const q = getBuildingUpgradeQuote(
      { ...upgState, gx: { ...upgState.gx, lvl: { farms: lvl } } },
      'farms',
      now,
    )!;
    assert.ok(q && !q.isMax);
    assert.ok(q.cost > prevCost, `Upgrade Lv ${lvl}->${lvl + 1} cost ${q.cost} must exceed Lv ${lvl - 1}->${lvl} cost ${prevCost}`);
    assert.ok(q.durSec >= prevDur, `Upgrade Lv ${lvl}->${lvl + 1} dur ${q.durSec} must be >= ${prevDur}`);
    prevCost = q.cost;
    prevDur = q.durSec;
  }

  // High-rank tech is gated behind reqRank at Rank 1 and unlocks once rank requirement is met
  const techCheckLow = applyUnlockTech({ ...freshState(), cash: 1e12, b: { ...freshState().b, data_centers: 20 } }, 'agi_economics', now);
  assert.equal(techCheckLow.ok, false);
  assert.match(techCheckLow.reason || '', /Rank/i);
});

test('15. NaN/invalid quantity guards and complete computeEconomySnapshot cache invalidation', async () => {
  const { bulkBuildingCost } = await import('./rules');
  const farms = BUILDINGS.find((b) => b.id === 'farms')!;
  assert.equal(bulkBuildingCost(farms, 0, Number.NaN), Number.MAX_SAFE_INTEGER);
  assert.equal(bulkBuildingCost(farms, 0, 0), Number.MAX_SAFE_INTEGER);
  assert.equal(bulkBuildingCost(farms, 0, -5), Number.MAX_SAFE_INTEGER);

  const now = 1_750_000_000_000;
  const s = { ...freshState(), cash: 50_000, b: { ...freshState().b, farms: 5 } };
  for (const badQty of [Number.NaN, 0, -2, Number.POSITIVE_INFINITY, 1.5]) {
    const buyBad = applyBuyBuilding(s, 'farms', badQty as 1 | 5, now);
    assert.equal(buyBad.ok, false);
    assert.equal(buyBad.state.cash, 50_000);
    assert.equal(buyBad.state.b.farms, 5);

    const demBad = applyDemolishBuilding(s, 'farms', badQty);
    assert.equal(demBad.ok, false);
    assert.equal(demBad.state.cash, 50_000);
    assert.equal(demBad.state.b.farms, 5);
  }

  // Snapshot cache must reflect changes to secondary tax/spending sliders, approval, and buildings
  const snap1 = computeEconomySnapshot(s, { nowMs: now });
  const mutatedSlider = { ...s, rd: 25 };
  const snap2 = computeEconomySnapshot(mutatedSlider, { nowMs: now });
  assert.notEqual(snap2.gross, snap1.gross);

  const taxHighState = { ...s, tax: 30, appr: 60 };
  const snapHighAppr = computeEconomySnapshot(taxHighState, { nowMs: now });
  const snapLowAppr = computeEconomySnapshot({ ...taxHighState, appr: 0 }, { nowMs: now });
  assert.notEqual(snapLowAppr.net, snapHighAppr.net);
});

test('16. Safe large-number math, sextillion formatting, non-destructive balance audit & multiplier soft cap', async () => {
  const {
    auditLegacyBalance,
    formatCompactLargeNumber,
    MAX_CLOUD_CASH,
    safeAdd,
    safeDiv,
    safeMul,
    safeSub,
    softCapMultiplier,
  } = await import('./numberSafety');

  // Sextillion / Quadrillion / Quintillion formatting consistency
  assert.equal(formatCompactLargeNumber(1.5e21), '1.50Sx');
  assert.equal(formatCompactLargeNumber(2.25e18), '2.25Qi');
  assert.equal(formatCompactLargeNumber(3.5e15), '3.50Qa');
  assert.equal(formatCompactLargeNumber(9.1e12), '9.10T');
  assert.equal(formatCompactLargeNumber(Number.NaN), '0');

  // Negative cost & overflow safety
  assert.equal(safeSub(1000, -50).ok, false);
  assert.equal(safeSub(1000, Number.NaN).ok, false);
  assert.equal(safeSub(1000, 1200).ok, false);
  assert.deepEqual(safeSub(1000, 250), { ok: true, remaining: 750 });
  assert.equal(safeAdd(MAX_CLOUD_CASH, 500_000, MAX_CLOUD_CASH), MAX_CLOUD_CASH);
  assert.equal(safeMul(1e300, 1e300), 1e15);
  assert.equal(safeDiv(100, 0, 7), 7);

  // Soft cap compresses extreme compounding multipliers smoothly <= hardMax
  assert.equal(softCapMultiplier(2.5), 2.5);
  const capped25 = softCapMultiplier(25);
  assert.ok(capped25 > 4.5 && capped25 < 10.5);

  // Non-destructive audit flags extreme/NaN without wiping valid balances
  const healthyAudit = auditLegacyBalance({
    cash: 2_500_000,
    gems: 40,
    rank: 6,
    totalBuildings: 40,
    realGdp: 400_000,
  });
  assert.equal(healthyAudit.status, 'healthy');
  assert.equal(healthyAudit.preservedWithoutReset, true);
  assert.equal(healthyAudit.cash, 2_500_000);

  const extremeAudit = auditLegacyBalance({
    cash: 5e22,
    gems: 100,
    rank: 2,
    totalBuildings: 5,
    realGdp: 5_000,
  });
  assert.equal(extremeAudit.status, 'legacy_extreme');
  assert.equal(extremeAudit.preservedWithoutReset, true);
});

test('17. Citizen Social Economy state survives lossless v2 save packing within Firestore caps', async () => {
  const { citizenDayKey } = await import('./citizenEconomy');
  const now = Date.now();
  const s = freshState();
  s.b.farms = 4;
  s.citizen = {
    confidence: 6.4,
    engagement: 42,
    tourism: 4.1,
    sharesDay: citizenDayKey(now),
    sharesToday: 3,
    lastActionMs: now - 15_000,
    recentActionMs: [now - 60_000, now - 15_000],
    endorsedIds: ['cit_price_stability', 'cit_clean_air'],
    sharedMilestones: ['ms_infra_growth'],
    updatedAtMs: now - 15_000,
  };

  const cleaned = cleanSavePayload(s, now);
  assert.ok((cleaned.provBudgetLog as string[]).length <= 50);
  const restored = migrateState(cleaned as never);
  assert.equal(restored.citizen?.sharesToday, 3);
  assert.deepEqual(restored.citizen?.endorsedIds, ['cit_price_stability', 'cit_clean_air']);
  assert.deepEqual(restored.citizen?.sharedMilestones, ['ms_infra_growth']);
  assert.ok(Math.abs((restored.citizen?.confidence ?? 0) - 6.4) < 0.05);
});

