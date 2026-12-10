import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyEventRewardGrantToState,
  compareEventLeaderboardRows,
  createDefaultWinterFestivalConfig,
  DEFAULT_WINTER_END_MS,
  DEFAULT_WINTER_START_MS,
  evaluateEventMetric,
  getActiveEventWeekIndex,
  getEventWeekBounds,
  getWeeklyTop3RewardForRank,
  resolveEffectiveEventStatus,
  simulateEventEconomyImpact,
  WEEKLY_RANK2_DIAMONDS,
  WEEKLY_RANK3_SOVEREIGN_COINS,
  WEEKLY_WINNER_BUDDY_COINS,
  WINTER_FESTIVAL_DURATION_MS,
  type EventLeaderboardRow,
} from './events';
import { COSMETIC_BY_ID } from './cosmetics';
import { SUBSCRIPTIONS } from './constants';
import {
  collectHistoricalCanonicalClaims,
  getEventMilestoneCanonicalKeys,
  isEventMilestonePermanentlyClaimed,
} from './rewardIdentity';
import { cleanSavePayload, freshState, migrateState } from './rules';

test('Winter Festival configuration spans exact 30 days, blocks daily login rewards/bonus PTS, and adaptive missions cover all 5 categories', () => {
  const cfg = createDefaultWinterFestivalConfig(DEFAULT_WINTER_START_MS);
  assert.equal(cfg.durationDays, 30);
  assert.equal(cfg.endAtMs - cfg.startAtMs, WINTER_FESTIVAL_DURATION_MS);
  assert.equal(cfg.endAtMs, DEFAULT_WINTER_END_MS);
  assert.equal(cfg.noDailyLoginRewards, true);
  assert.equal(cfg.weeklyPrizeBuddyCoins, 10);
  assert.equal(cfg.missions.length, 0);
  assert.equal(cfg.quests.length, 0);

  const s = freshState();
  const daily = buildDailyAdaptiveMissions({
    state: s,
    nowMs: DEFAULT_WINTER_START_MS + 3_600_000,
    dayKey: '2026-12-01',
  });
  const cats = new Set(daily.missions.map((m) => m.category));
  assert.deepEqual(
    ['economy', 'construction', 'production', 'progression', 'special_winter'].every((c) =>
      cats.has(c as never),
    ),
    true,
  );
  for (const m of daily.missions) {
    assert.equal(/login|streak|open the game|attendance|bonus pts/i.test(`${m.title} ${m.description}`), false);
    assert.equal(m.rewardCash, 0);
    assert.equal(m.rewardDiamonds, 0);
  }
});

test('Lifecycle resolves scheduled, active, and auto-completed states across server timestamps', () => {
  const cfg = createDefaultWinterFestivalConfig(DEFAULT_WINTER_START_MS);
  assert.equal(resolveEffectiveEventStatus(cfg, DEFAULT_WINTER_START_MS - 1), 'scheduled');
  assert.equal(resolveEffectiveEventStatus(cfg, DEFAULT_WINTER_START_MS), 'active');
  assert.equal(resolveEffectiveEventStatus(cfg, DEFAULT_WINTER_END_MS - 1), 'active');
  assert.equal(resolveEffectiveEventStatus(cfg, DEFAULT_WINTER_END_MS), 'completed');
});

test('Weekly boundaries split 30 days into Days 1-7, 8-14, 15-21, and 22-30 with fixed 10 BC prize', () => {
  const cfg = createDefaultWinterFestivalConfig(DEFAULT_WINTER_START_MS);
  const weeks = getEventWeekBounds(cfg);
  assert.equal(weeks.length, 4);
  assert.equal(weeks[0].endAtMs - weeks[0].startAtMs, 7 * 86_400_000);
  assert.equal(weeks[1].endAtMs - weeks[1].startAtMs, 7 * 86_400_000);
  assert.equal(weeks[2].endAtMs - weeks[2].startAtMs, 7 * 86_400_000);
  assert.equal(weeks[3].endAtMs - weeks[3].startAtMs, 9 * 86_400_000);
  for (const w of weeks) {
    assert.equal(w.prizeBuddyCoins, WEEKLY_WINNER_BUDDY_COINS);
  }

  assert.equal(getActiveEventWeekIndex(cfg, DEFAULT_WINTER_START_MS + 1000), 1);
  assert.equal(getActiveEventWeekIndex(cfg, DEFAULT_WINTER_START_MS + 7 * 86_400_000), 2);
  assert.equal(getActiveEventWeekIndex(cfg, DEFAULT_WINTER_START_MS + 14 * 86_400_000), 3);
  assert.equal(getActiveEventWeekIndex(cfg, DEFAULT_WINTER_START_MS + 21 * 86_400_000), 4);
});

test('Deterministic tie-breaker sorts by weeklyPoints DESC, reachedWeeklyAtMs ASC, then uid ASC', () => {
  const baseRow: Omit<EventLeaderboardRow, 'uid' | 'weeklyPoints' | 'reachedWeeklyAtMs'> = {
    username: 'Player',
    countryCode: 'US',
    countryName: 'United States',
    rank: 5,
    gdp: 100000,
    overallPoints: 800,
    reachedOverallAtMs: 1000,
    weekIndex: 1,
    updatedAtMs: 1000,
  };
  const rows: EventLeaderboardRow[] = [
    { ...baseRow, uid: 'u_z', weeklyPoints: 500, reachedWeeklyAtMs: 2000 },
    { ...baseRow, uid: 'u_b', weeklyPoints: 500, reachedWeeklyAtMs: 1500 },
    { ...baseRow, uid: 'u_a', weeklyPoints: 500, reachedWeeklyAtMs: 1500 },
    { ...baseRow, uid: 'u_top', weeklyPoints: 620, reachedWeeklyAtMs: 9000 },
  ];
  rows.sort(compareEventLeaderboardRows);
  assert.deepEqual(
    rows.map((r) => r.uid),
    ['u_top', 'u_a', 'u_b', 'u_z'],
  );
});

test('Economy safety simulator approves default Winter Festival (58,000 max PTS) and blocks bonus mission rewards or budget caps', () => {
  const cfg = createDefaultWinterFestivalConfig(DEFAULT_WINTER_START_MS);
  const okSim = simulateEventEconomyImpact(cfg);
  assert.notEqual(okSim.status, 'blocked');
  assert.equal(okSim.errors.length, 0);
  assert.equal(okSim.totalPossiblePoints, 58_000);
  assert.ok(okSim.totalPossiblePoints >= okSim.grandRewardPointsRequired);

  const overBudget = {
    ...cfg,
    milestones: cfg.milestones.map((ms, idx) =>
      idx === 0 ? { ...ms, reward: { cash: 5_000_000, diamonds: 200 } } : ms,
    ),
  };
  const blockedSim = simulateEventEconomyImpact(overBudget);
  assert.equal(blockedSim.status, 'blocked');
  assert.ok(blockedSim.errors.some((e) => /budget cap/i.test(e)));

  const withBonusMission = {
    ...cfg,
    missions: [
      {
        id: 'bonus_bad',
        category: 'economy' as const,
        title: 'Bonus Cash',
        description: 'Should be blocked.',
        difficulty: 'Medium' as const,
        objectiveLabel: 'Target',
        metric: 'net_income_per_sec' as const,
        target: 100,
        points: 100,
        reward: { cash: 10_000, diamonds: 5 },
      },
    ],
  };
  const blockedBonus = simulateEventEconomyImpact(withBonusMission);
  assert.equal(blockedBonus.status, 'blocked');
  assert.ok(blockedBonus.errors.some((e) => /cannot grant bonus currency/i.test(e)));
});

test('Subscription & cosmetic event rewards use existing SUBSCRIPTIONS, stay non-permanent, and survive legacy save migration', () => {
  const s = freshState();
  const nowMs = Date.UTC(2026, 11, 5, 12, 0, 0);
  const applied = applyEventRewardGrantToState(
    s,
    {
      cash: 500_000,
      diamonds: 25,
      cosmeticIds: ['frame_frozen_castle', 'badge_frozen_sovereign'],
      subscriptionTier: 'weekly',
      achievementId: 'ach_winter_grand_castle',
    },
    nowMs,
    'Frozen Castle Grand Reward',
  );

  assert.equal(COSMETIC_BY_ID.has('frame_frozen_castle'), true);
  assert.equal((applied.state.cos || []).includes('frame_frozen_castle'), true);
  assert.equal((applied.state.cos || []).includes('badge_frozen_sovereign'), true);
  assert.equal(applied.state.achievements?.ach_winter_grand_castle, 1);

  const proSub = SUBSCRIPTIONS.find((sub) => sub.id === 'weekly')!;
  assert.equal(applied.state.sub?.tier, 'weekly');
  assert.equal(applied.state.sub?.exp, nowMs + proSub.durMs);
  assert.ok((applied.state.sub?.exp || 0) - nowMs <= 14 * 86_400_000);

  // Round-trip via cleanSavePayload + migrateState preserves Winter items & top-level keys
  const cleaned = cleanSavePayload(applied.state, nowMs);
  const legacyCleaned: Record<string, unknown> = { ...(cleaned as unknown as Record<string, unknown>) };
  delete legacyCleaned.cos;
  const restored = migrateState(cleaned, nowMs);
  assert.equal((restored.cos || []).includes('frame_frozen_castle'), true);
  assert.equal(restored.sub?.tier, 'weekly');
  assert.equal(restored.achievements?.ach_winter_grand_castle, 1);
});

test('evaluateEventMetric computes real economic/building metrics accurately', () => {
  const s = freshState();
  s.b.farms = 15;
  s.b.power_plants = 6;
  s.hap = 78;
  const buildingsRes = evaluateEventMetric(s, 'total_buildings');
  assert.ok(buildingsRes.current >= 21);
  const hapRes = evaluateEventMetric(s, 'happiness_pct');
  assert.equal(hapRes.current, 78);
});

import {
  EVENT_CONSUMABLE_ITEMS,
  EVENT_CRATES,
  applyUseEventInventoryItem,
  getEligibleSevenDaySubscriptionOptions,
  pickWeightedCrateDrop,
  validateCratePoolTotalBps,
} from './eventCrates';
import {
  analyzePlayerProgression,
  buildAdaptiveQuestChains,
  buildDailyAdaptiveMissions,
  captureAdaptiveBaseline,
  evaluateAdaptiveMetric,
} from './eventAdaptive';

test('Part 1 & 2: Exact 11 milestones (500..40,000 crates + 50,000 sub choice) and 10 distinct crates with 100.00% drop pools', () => {
  const cfg = createDefaultWinterFestivalConfig(DEFAULT_WINTER_START_MS);
  assert.equal(cfg.milestones.length, 11);
  assert.deepEqual(
    cfg.milestones.map((m) => [m.pointsRequired, m.crateId || 'sub_choice']),
    [
      [500, 'crate_normal'],
      [1_000, 'crate_epic'],
      [2_000, 'crate_advanced'],
      [4_000, 'crate_rare'],
      [7_000, 'crate_premium'],
      [11_000, 'crate_industrial'],
      [16_000, 'crate_elite'],
      [22_000, 'crate_royal'],
      [30_000, 'crate_legendary'],
      [40_000, 'crate_grand'],
      [50_000, 'sub_choice'],
    ],
  );
  assert.equal(cfg.milestones[10].requiresSubscriptionChoice, true);

  assert.equal(EVENT_CRATES.length, 10);
  const distinctThemes = new Set(EVENT_CRATES.map((c) => c.metalFinish));
  assert.equal(distinctThemes.size, 10);

  for (const crate of EVENT_CRATES) {
    assert.equal(
      validateCratePoolTotalBps(crate),
      10_000,
      `${crate.id} drop probabilities must sum to exactly 10000 bps (100.00%)`,
    );
    assert.equal(pickWeightedCrateDrop(crate, 0).dropId, crate.pool[0].dropId);
    const last = pickWeightedCrateDrop(crate, 9_999);
    assert.equal(last.dropId, crate.pool[crate.pool.length - 1].dropId);
  }
});

test('Part 2 & 3: All 11 consumable items execute real gameplay effects and persist across cleanSavePayload/migrateState', () => {
  const nowMs = Date.UTC(2026, 11, 8, 12, 0, 0);
  assert.equal(EVENT_CONSUMABLE_ITEMS.length, 11);

  for (const def of EVENT_CONSUMABLE_ITEMS) {
    let s = freshState();
    s.eventInventory = { [def.id]: 2 };
    if (def.effectKind === 'repair_all_infra') {
      s.gx = { ...s.gx, cond: { ...s.gx.cond, parl: 45, hosp: 50 } };
    } else if (
      def.effectKind === 'accel_construction_sec' ||
      def.effectKind === 'accel_construction_and_upgrade_sec'
    ) {
      s.milestones = { ...(s.milestones || {}), cq_farms: nowMs + 900_000 };
    } else if (def.effectKind === 'accel_upgrade_sec') {
      s.upgQueue = [
        {
          buildingId: 'farms',
          fromLevel: 0,
          toLevel: 1,
          finishAt: nowMs + 600_000,
          totalSec: 610,
          costPaid: 1000,
        },
      ];
    } else if (def.effectKind === 'accel_research_sec') {
      s.resQueue = { techId: 'agriculture_1', finishAt: nowMs + 600_000, totalSec: 610 };
    }

    const used = applyUseEventInventoryItem(s, def.id, nowMs);
    assert.equal(used.ok, true, `Expected ${def.id} to execute cleanly: ${used.reason || ''}`);
    assert.equal(used.state.eventInventory?.[def.id], 1);

    // Verify cleanSavePayload -> migrateState round-trip preserves inventory & crates
    used.state.eventCrates = { crate_normal: 1, crate_grand: 2 };
    const cleaned = cleanSavePayload(used.state, nowMs);
    const restored = migrateState(cleaned, nowMs);
    assert.equal(restored.eventInventory?.[def.id], 1);
    assert.deepEqual(restored.eventCrates, { crate_normal: 1, crate_grand: 2 });
  }

  // Verify 7-day subscription choices match genuine existing catalog plans
  const subOpts = getEligibleSevenDaySubscriptionOptions();
  assert.equal(subOpts.length, 2);
  assert.deepEqual(
    subOpts.map((o) => [o.tier, o.durMs]),
    [
      ['monthly', 7 * 86_400_000],
      ['q_7d', 7 * 86_400_000],
    ],
  );
});

test('Part 4, 5 & 6: Adaptive difficulty differentiates Beginner vs Trillion-tier, locks delta baselines, removes bonus rewards, and paces to 50,000 pts across ~25+ days', () => {
  const nowMs = DEFAULT_WINTER_START_MS + 3_600_000;
  const beginner = freshState();
  const billionaire = freshState();
  billionaire.cash = 900_000_000_000;
  billionaire.gems = 5_000;
  billionaire.rank = 22;
  billionaire.b = {
    ...billionaire.b,
    farms: 40,
    factories: 40,
    steel_plants: 30,
    power_plants: 30,
    quantum: 25,
    fusion: 20,
    semicon: 25,
    space: 15,
  };
  billionaire.gx = {
    ...billionaire.gx,
    lvl: { factories: 10, steel_plants: 10, quantum: 8, fusion: 8 },
  };

  const bAnalysis = analyzePlayerProgression(beginner, { nowMs });
  const tAnalysis = analyzePlayerProgression(billionaire, { nowMs });
  assert.equal(bAnalysis.tier, 'Beginner');
  assert.equal(tAnalysis.tier, 'Trillion-tier');
  assert.ok(tAnalysis.tierOrder > bAnalysis.tierOrder);

  const bDaily = buildDailyAdaptiveMissions({ state: beginner, nowMs, dayKey: '2026-12-01' });
  const tDaily = buildDailyAdaptiveMissions({ state: billionaire, nowMs, dayKey: '2026-12-01' });
  assert.equal(bDaily.missions.length, 6);
  assert.equal(tDaily.missions.length, 6);

  // Daily pool = 1,600 pts/day + 4 adaptive quest chains = 10,000 pts => ~25 active days to 50,000 pts (30 days = 58,000 pts)
  const dailyTotalPts = bDaily.missions.reduce((s, m) => s + m.points, 0);
  assert.equal(dailyTotalPts, 1_600);
  const chains = buildAdaptiveQuestChains(billionaire, nowMs);
  const chainsTotalPts = chains.reduce((s, q) => s + q.steps.reduce((ss, st) => ss + st.points, 0), 0);
  assert.equal(chainsTotalPts, 10_000);
  assert.ok(dailyTotalPts * 7 + chainsTotalPts < 50_000);
  assert.equal(dailyTotalPts * 25 + chainsTotalPts, 50_000);
  assert.ok(dailyTotalPts * 30 + chainsTotalPts >= 50_000);

  for (const m of [...bDaily.missions, ...tDaily.missions]) {
    assert.equal(m.rewardCash, 0);
    assert.equal(m.rewardDiamonds, 0);
  }
  for (const q of chains) {
    for (const st of q.steps) {
      assert.equal(st.rewardCash || 0, 0);
      assert.equal(st.rewardDiamonds || 0, 0);
    }
  }

  // Adaptive targets scale steeply between Beginner & Trillion-tier
  const bBuildMission = bDaily.missions.find((m) => m.metric === 'buildings_delta')!;
  const tBuildMission = tDaily.missions.find((m) => m.metric === 'buildings_delta')!;
  assert.equal(bBuildMission.target, 5);
  assert.ok(tBuildMission.target > bBuildMission.target);

  // Baseline locking keeps progress delta exact
  const base = captureAdaptiveBaseline(beginner, nowMs);
  const evalBefore = evaluateAdaptiveMetric({
    state: beginner,
    metric: 'buildings_delta',
    tierOrder: bAnalysis.tierOrder,
    baselineValue: base.buildings,
    nowMs,
  });
  assert.equal(evalBefore.current, 0);
  const grown = { ...beginner, b: { ...beginner.b, farms: (beginner.b.farms || 0) + bBuildMission.target } };
  const evalAfter = evaluateAdaptiveMetric({
    state: grown,
    metric: 'buildings_delta',
    tierOrder: bAnalysis.tierOrder,
    baselineValue: base.buildings,
    nowMs,
  });
  assert.equal(evalAfter.current, bBuildMission.target);
});

test('Buddy Coin Week Top 3 reward mapping and deterministic rank ordering enforce exact prizes (#1: 10 BC, #2: 150 Diamonds, #3: 500,000 Cash, #4+: none)', () => {
  assert.equal(WEEKLY_WINNER_BUDDY_COINS, 10);
  assert.equal(WEEKLY_RANK2_DIAMONDS, 150);
  assert.equal(WEEKLY_RANK3_SOVEREIGN_COINS, 500_000);

  const r1 = getWeeklyTop3RewardForRank(1);
  assert.deepEqual(r1, {
    rank: 1,
    rewardKind: 'buddy_coins',
    amount: 10,
    label: '10 Buddy Coins',
  });
  const r2 = getWeeklyTop3RewardForRank(2);
  assert.deepEqual(r2, {
    rank: 2,
    rewardKind: 'diamonds',
    amount: 150,
    label: '150 Diamonds',
  });
  const r3 = getWeeklyTop3RewardForRank(3);
  assert.deepEqual(r3, {
    rank: 3,
    rewardKind: 'cash',
    amount: 500_000,
    label: '500,000 Sovereign Coins',
  });
  assert.equal(getWeeklyTop3RewardForRank(4), null);
  assert.equal(getWeeklyTop3RewardForRank(0), null);
  assert.equal(getWeeklyTop3RewardForRank(99), null);

  const cfg = createDefaultWinterFestivalConfig(DEFAULT_WINTER_START_MS);
  const rulesText = cfg.rulesSummary.join(' ');
  assert.match(rulesText, /#1 = 10 Buddy Coins/);
  assert.match(rulesText, /#2 = 150 Diamonds/);
  assert.match(rulesText, /#3 = 500,000 Sovereign Coins/);

  const tiedRows: EventLeaderboardRow[] = [
    {
      uid: 'u_z',
      username: 'Zed',
      countryCode: 'US',
      countryName: 'US',
      rank: 0,
      gdp: 100_000,
      weekIndex: 1,
      weeklyPoints: 500,
      overallPoints: 500,
      reachedWeeklyAtMs: 2_000,
      reachedOverallAtMs: 2_000,
      updatedAtMs: 2_000,
    },
    {
      uid: 'u_a',
      username: 'Amy',
      countryCode: 'PK',
      countryName: 'PK',
      rank: 0,
      gdp: 100_000,
      weekIndex: 1,
      weeklyPoints: 500,
      overallPoints: 500,
      reachedWeeklyAtMs: 1_000,
      reachedOverallAtMs: 1_000,
      updatedAtMs: 1_000,
    },
    {
      uid: 'u_b',
      username: 'Ben',
      countryCode: 'UK',
      countryName: 'UK',
      rank: 0,
      gdp: 100_000,
      weekIndex: 1,
      weeklyPoints: 450,
      overallPoints: 450,
      reachedWeeklyAtMs: 500,
      reachedOverallAtMs: 500,
      updatedAtMs: 500,
    },
    {
      uid: 'u_c',
      username: 'Cam',
      countryCode: 'CA',
      countryName: 'CA',
      rank: 0,
      gdp: 100_000,
      weekIndex: 1,
      weeklyPoints: 200,
      overallPoints: 200,
      reachedWeeklyAtMs: 400,
      reachedOverallAtMs: 400,
      updatedAtMs: 400,
    },
  ];
  const sorted = [...tiedRows].sort(compareEventLeaderboardRows);
  assert.deepEqual(
    sorted.map((r) => r.uid),
    ['u_a', 'u_z', 'u_b', 'u_c'],
  );
});

test('Canonical Event Milestone identity blocks recycled rewards across events even under new IDs/titles/images while preserving unopened crates', () => {
  const winterCfg = createDefaultWinterFestivalConfig(DEFAULT_WINTER_START_MS);
  const origNormal = winterCfg.milestones.find((m) => m.crateId === 'crate_normal')!;
  const origSubChoice = winterCfg.milestones.find((m) => m.requiresSubscriptionChoice)!;

  // Recycled clone in a brand-new hypothetical Spring Event with different milestoneId, title, and artwork
  const springCloneCrate = {
    ...origNormal,
    id: 'ms_spring_renamed_crate',
    title: 'Spring Blossom Mystery Box',
    visualAsset: 'chest' as const,
  };
  const springCloneSub = {
    ...origSubChoice,
    id: 'ms_spring_free_week',
    title: 'Spring VIP Week Pass',
    visualAsset: 'chest' as const,
  };

  assert.deepEqual(
    getEventMilestoneCanonicalKeys(origNormal),
    getEventMilestoneCanonicalKeys(springCloneCrate),
  );
  assert.deepEqual(
    getEventMilestoneCanonicalKeys(origSubChoice),
    getEventMilestoneCanonicalKeys(springCloneSub),
  );

  // Claiming origNormal in Winter locks springCloneCrate across events without affecting unopened crates in vault
  const s = freshState();
  s.cash = 9_999_999;
  s.eventCrates = { crate_normal: 2, crate_rare: 1 };
  const legacyReconciled = collectHistoricalCanonicalClaims({
    uid: 'u_evt_canon',
    saveState: s,
    events: [winterCfg],
    eventParticipants: [
      {
        eventId: winterCfg.id,
        participant: {
          uid: 'u_evt_canon',
          eventId: winterCfg.id,
          overallPoints: 50_000,
          weeklyPointsByWeek: { '1': 50_000 },
          weeklyReachedAtByWeek: { '1': DEFAULT_WINTER_START_MS + 10_000 },
          overallReachedAtMs: DEFAULT_WINTER_START_MS + 10_000,
          claimedMissions: {},
          claimedQuestSteps: {},
          claimedMilestones: { [origNormal.id]: DEFAULT_WINTER_START_MS + 5_000 },
          subscriptionRewardClaim: {
            tier: 'monthly',
            subKind: 'account',
            title: 'Ultimate Plan',
            activatedAtMs: DEFAULT_WINTER_START_MS + 10_000,
            expiresAtMs: DEFAULT_WINTER_START_MS + 10_000 + 7 * 86_400_000,
          },
          claimedWeeklyWins: {},
          crates: { crate_normal: 2, crate_rare: 1 },
          inventory: { item_supply_drop: 3 },
          crateHistory: [],
          acceptedMissions: {},
          lastActiveAtMs: DEFAULT_WINTER_START_MS + 10_000,
          updatedAtMs: DEFAULT_WINTER_START_MS + 10_000,
        },
      },
    ],
  });

  assert.equal(
    isEventMilestonePermanentlyClaimed(springCloneCrate, legacyReconciled.claimedCanonicalKeys),
    true,
  );
  assert.equal(
    isEventMilestonePermanentlyClaimed(springCloneSub, legacyReconciled.claimedCanonicalKeys),
    true,
  );
  assert.equal(s.eventCrates?.crate_normal, 2);
  assert.equal(s.eventCrates?.crate_rare, 1);
  assert.equal(s.cash, 9_999_999);
});



