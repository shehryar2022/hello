import assert from 'node:assert/strict';
import test from 'node:test';
import {
  OFFLINE_CAP_SEC,
  OFFLINE_RATE,
  QUEUE_SUBSCRIPTIONS,
  SUBSCRIPTIONS,
  TAB_META,
} from './constants';
import { auditLegacyBalance } from './numberSafety';
import {
  ALLOWED_SAVE_KEYS,
  applyOfflineEarnings,
  calculateGdp,
  cleanSavePayload,
  computeBuildingOperationalInfo,
  computeEconomySnapshot,
  freshState,
  migrateState,
  tickMacroEconomy,
} from './rules';

test('real economy: power shortages and missing input resources reduce building utilization and GDP', () => {
  const base = freshState();
  base.b.steel_plants = 4;
  base.b.factories = 4;
  base.b.farms = 6;
  base.b.homes = 6;
  base.resources = {
    stock: { iron_ore: 0, oil: 0, grain: 0, coal: 0 },
  };

  // Scenario A: severe power deficit + input shortage
  const starvedSnap = computeEconomySnapshot(base, { nowMs: 1_780_000_000_000 });
  const starvedOp = computeBuildingOperationalInfo(base, 'steel_plants', starvedSnap);
  assert.ok((starvedSnap.downtimePenaltyPct ?? 0) > 0, 'Downtime penalty should reflect power/input shortfall');
  assert.ok((starvedSnap.capacityUtilPct ?? 100) < 95, 'Capacity utilization should drop below 95% under shortages');
  assert.ok(starvedOp.utilizationPct < 95);
  assert.notEqual(starvedOp.statusLabel, 'Optimal');

  // Scenario B: add power plants and stockpile essential inputs
  const supplied = structuredClone(base);
  supplied.b.power_stations = 6;
  supplied.b.mines = 6;
  supplied.b.oil_rigs = 4;
  supplied.resources = {
    stock: { iron_ore: 250, oil: 250, grain: 250, coal: 250 },
  };
  const poweredSnap = computeEconomySnapshot(supplied, { nowMs: 1_780_000_000_000 });
  const poweredOp = computeBuildingOperationalInfo(supplied, 'steel_plants', poweredSnap);

  assert.ok(poweredOp.utilizationPct > starvedOp.utilizationPct, 'Supplying inputs & power should lift utilization');
  assert.ok(poweredSnap.realGdp > starvedSnap.realGdp, 'Value-added GDP should rise with active supplied capacity');
});

test('real economy: simulates both inflation on tight supply and deflation on oversupply/tight credit without sudden jumps', () => {
  const now = 1_780_000_000_000;

  // High-demand / high-tax / starved supply -> upward inflation equilibrium
  const tight = freshState();
  tight.b.markets = 12;
  tight.b.shopping_centers = 4;
  tight.b.factories = 6;
  tight.tax = 22;
  tight.gst = 15;
  tight.hap = 78;
  tight.resources = { stock: {} };
  const tightSnap = computeEconomySnapshot(tight, { nowMs: now });
  assert.ok(tightSnap.inflationRate > 2.5, `Expected positive inflation under excess demand/tax, got ${tightSnap.inflationRate}`);

  // Oversupply + tight monetary stance / low demand -> genuine deflationary pressure (< 0%)
  const glut = freshState();
  glut.b.farms = 20;
  glut.b.solar_plants = 8;
  glut.b.chemical_plants = 2;
  glut.tax = 12;
  glut.wel = 2;
  glut.edu = 2;
  glut.gov = 'minimal';
  glut.hap = 34;
  glut.pol = { pol_fin: 2, pol_agr: 1, pol_trd: 1 };
  glut.finance = { debt: 500_000, borrowedTotal: 500_000, interestPaid: 0 };
  glut.resources = {
    stock: { grain: 900, food: 900, fertilizers: 500 },
  };
  const glutSnap = computeEconomySnapshot(glut, { nowMs: now });
  assert.ok(glutSnap.inflationRate < 0, `Expected genuine deflation under oversupply & tight credit, got ${glutSnap.inflationRate}`);

  // Gradual price movement on macro ticks (never single-tick extreme spikes)
  let stepped = structuredClone(tight);
  for (let i = 0; i < 10; i += 1) {
    const snap = computeEconomySnapshot(stepped, { nowMs: now + i * 1000 });
    stepped = tickMacroEconomy(stepped, snap, 1, now + (i + 1) * 1000);
  }
  assert.ok(stepped.macro);
  const priceMove = Math.abs((stepped.macro!.priceIndex || 100) - 100);
  assert.ok(priceMove < 2, `CPI price index must move gradually, moved ${priceMove}`);
});

test('real economy: GDP declines on contraction/demolition and remains cash-independent', () => {
  const thriving = freshState();
  thriving.b.farms = 6;
  thriving.b.homes = 6;
  thriving.b.power_stations = 3;
  thriving.b.factories = 3;
  thriving.b.schools = 2;
  thriving.hap = 82;
  const peakGdp = calculateGdp(thriving);

  // Contraction when power & factories collapse
  const contracted = structuredClone(thriving);
  contracted.b.power_stations = 0;
  contracted.b.factories = 0;
  contracted.hap = 34;
  const troughGdp = calculateGdp(contracted);
  assert.ok(troughGdp < peakGdp, `Expected GDP contraction (${troughGdp} < ${peakGdp})`);

  // Wallet cash hoarding does not inflate GDP
  const richSameProd = { ...thriving, cash: 50_000_000_000 };
  assert.equal(calculateGdp(richSameProd), peakGdp);

  // 0 buildings baseline
  assert.equal(calculateGdp(freshState()), 1000);
});

test('real economy: economic cycles & tickMacroEconomy only advance when active dtSec > 0', () => {
  const s = freshState();
  s.b.farms = 6;
  s.b.homes = 4;
  s.b.power_plants = 2;
  const snap = computeEconomySnapshot(s, { nowMs: 1_780_000_000_000 });

  // Paused / hidden dt = 0 leaves macro untouched
  const frozen = tickMacroEconomy(s, snap, 0, 1_780_000_005_000);
  assert.equal(frozen, s);

  const validCycles = new Set(['expansion', 'stable', 'recession']);
  assert.ok(snap.cycle && validCycles.has(snap.cycle));
  assert.ok(typeof snap.cycleReason === 'string' && snap.cycleReason.length > 10);
});

test('real economy: macro state packs losslessly and legacy saves with removed systems preserve progression', () => {
  const s = freshState();
  s.cash = 12_345_678;
  s.gems = 250;
  s.rank = 6;
  s.b.farms = 8;
  s.b.homes = 4;
  s.b.power_plants = 2;
  s.macro = {
    priceIndex: 94.2,
    inflationPct: -1.4,
    cycle: 'recession',
    cycleStrength: -0.45,
    prevGdp: 32000,
    gdpGrowthPct: -3.2,
    updatedAtMs: 1_780_000_000_000,
  };

  // Verify cleanSavePayload + migrateState preserves macro without adding disallowed Firestore top-level keys
  const payload = cleanSavePayload(s, 1_780_000_000_000);
  for (const key of Object.keys(payload)) {
    assert.ok(ALLOWED_SAVE_KEYS.has(key), `Unexpected save key ${key}`);
  }
  assert.ok(Array.isArray(payload.provBudgetLog));
  assert.ok(payload.provBudgetLog.length <= 50);

  const restored = migrateState(payload as Partial<ReturnType<typeof freshState>>, 1_780_000_000_000);
  assert.equal(restored.macro?.cycle, 'recession');
  assert.ok(Math.abs((restored.macro?.priceIndex || 0) - 94.2) < 0.05);
  assert.ok(Math.abs((restored.macro?.inflationPct || 0) - (-1.4)) < 0.05);

  // Existing player saves that stored legacy citizen, recovery/slowdown cycle, or ev_global_slowdown migrate safely
  const legacyWithRemovedSystems = {
    ...s,
    citizen: {
      confidence: 18,
      engagement: 42,
      tourism: 7,
      sharesDay: '2026-12-05',
      sharesToday: 4,
      lastActionMs: 1_779_999_000_000,
      recentActionMs: [],
      endorsedIds: ['cit_clean_air'],
      sharedMilestones: ['ms_infra_growth'],
      updatedAtMs: 1_779_999_000_000,
    },
    macro: {
      ...s.macro,
      cycle: 'recovery',
    },
    dynEvent: {
      id: 'ev_global_slowdown',
      expiresAt: 1_780_005_000_000,
      resolved: false,
    },
  } as unknown as Partial<ReturnType<typeof freshState>>;

  const migratedLegacy = migrateState(legacyWithRemovedSystems, 1_780_000_000_000);
  assert.equal(migratedLegacy.cash, 12_345_678);
  assert.equal(migratedLegacy.gems, 250);
  assert.equal(migratedLegacy.rank, 6);
  assert.equal(migratedLegacy.b.farms, 8);
  assert.equal('citizen' in migratedLegacy, false);
  assert.equal(migratedLegacy.macro?.cycle, 'stable');
  assert.equal(migratedLegacy.dynEvent ?? null, null);
});

test('constraints check: no bank tab, unchanged subscription prices/durations, exact 20% 30m offline, legacy sextillion preservation', () => {
  assert.equal('bank' in TAB_META, false);

  assert.deepEqual(
    SUBSCRIPTIONS.map((s) => ({ id: s.id, cost: s.cost, durMs: s.durMs })),
    [
      { id: 'daily', cost: 2, durMs: 2 * 3_600_000 },
      { id: 'weekly', cost: 5, durMs: 3 * 86_400_000 },
      { id: 'monthly', cost: 12, durMs: 7 * 86_400_000 },
    ],
  );
  assert.deepEqual(
    QUEUE_SUBSCRIPTIONS.map((q) => ({ id: q.id, cost: q.cost, durMs: q.durMs })),
    [
      { id: 'q_2h', cost: 25, durMs: 2 * 3_600_000 },
      { id: 'q_3d', cost: 150, durMs: 3 * 86_400_000 },
      { id: 'q_7d', cost: 350, durMs: 7 * 86_400_000 },
    ],
  );

  assert.equal(OFFLINE_RATE, 0.2);
  assert.equal(OFFLINE_CAP_SEC, 1800);

  const leg = auditLegacyBalance({
    cash: 2.5e21,
    gems: 500,
    rank: 20,
    totalBuildings: 90,
    realGdp: 8_000_000_000,
  });
  assert.equal(leg.preservedWithoutReset, true);

  const offState = freshState();
  offState.b.farms = 8;
  offState.t = 1_780_000_000_000;
  const res = applyOfflineEarnings(offState, offState.t + 3_600_000, 0);
  assert.equal(res.awaySec, 1800);
  assert.equal(res.wasCapped, true);
  assert.equal(res.credited, Math.floor(res.equivalentOnlineEarnings * 0.2));
});
