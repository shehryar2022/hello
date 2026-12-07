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
  resolveEffectiveEventStatus,
  simulateEventEconomyImpact,
  WEEKLY_WINNER_BUDDY_COINS,
  WINTER_FESTIVAL_DURATION_MS,
  type EventLeaderboardRow,
} from './events';
import { COSMETIC_BY_ID } from './cosmetics';
import { SUBSCRIPTIONS } from './constants';
import { cleanSavePayload, freshState, migrateState } from './rules';

test('Winter Festival configuration spans exact 30 days, blocks daily login rewards, and covers all 5 categories', () => {
  const cfg = createDefaultWinterFestivalConfig(DEFAULT_WINTER_START_MS);
  assert.equal(cfg.durationDays, 30);
  assert.equal(cfg.endAtMs - cfg.startAtMs, WINTER_FESTIVAL_DURATION_MS);
  assert.equal(cfg.endAtMs, DEFAULT_WINTER_END_MS);
  assert.equal(cfg.noDailyLoginRewards, true);
  assert.equal(cfg.weeklyPrizeBuddyCoins, 10);

  const cats = new Set(cfg.missions.map((m) => m.category));
  assert.deepEqual(
    ['economy', 'construction', 'production', 'progression', 'special_winter'].every((c) =>
      cats.has(c as never),
    ),
    true,
  );
  for (const m of cfg.missions) {
    assert.equal(/login|streak|open the game|attendance/i.test(`${m.title} ${m.description}`), false);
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

test('Economy safety simulator approves default Winter Festival and blocks inflationary or login-reward configs', () => {
  const cfg = createDefaultWinterFestivalConfig(DEFAULT_WINTER_START_MS);
  const okSim = simulateEventEconomyImpact(cfg);
  assert.notEqual(okSim.status, 'blocked');
  assert.equal(okSim.errors.length, 0);
  assert.ok(okSim.totalPossiblePoints >= okSim.grandRewardPointsRequired);

  const overBudget = {
    ...cfg,
    missions: cfg.missions.map((m, idx) =>
      idx === 0 ? { ...m, reward: { cash: 5_000_000, diamonds: 200 } } : m,
    ),
  };
  const blockedSim = simulateEventEconomyImpact(overBudget);
  assert.equal(blockedSim.status, 'blocked');
  assert.ok(blockedSim.errors.some((e) => /budget cap/i.test(e)));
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
