import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DAILY_QUEST_POOL,
  DAILY_SLOT_REWARDS,
  applyClaimDailyQuest,
  applyClaimDailySlot,
  computeReadyAchievementCount,
  getDailyRewardsView,
  msUntilNextKarachiDay,
  rewardsDayKey,
} from './rewards';
import {
  applyClaimWeeklyMission,
  cleanSavePayload,
  dayKeyFor,
  freshState,
  getUnclaimedRewardsSummary,
  migrateState,
  selectWeeklyMissionIds,
  weekKeyFor,
} from './rules';
import {
  canonicalDocIdFromKey,
  collectHistoricalCanonicalClaims,
  getStandardRewardCanonicalKey,
  isStandardRewardPermanentlyClaimed,
} from './rewardIdentity';
import { ACHIEVEMENTS, CHALLENGES_ALL, WEEKLY_MISSIONS } from './constants';

test('Daily Rewards blocks passive free claims on fresh state, gates Days 1-5 by gameplay challenges, and cycles after Day 5', () => {
  assert.equal(DAILY_SLOT_REWARDS.length, 5);

  const day1 = Date.UTC(2026, 10, 20, 10, 0, 0);
  let s = freshState();

  // Fresh account cannot claim Day 1 without owning 15+ buildings
  const freshView = getDailyRewardsView(s, day1);
  assert.equal(freshView.canClaimToday, false);
  assert.equal(freshView.activeSlotMet, false);
  assert.equal(freshView.slots[0].status, 'in_progress');
  const blockedDay1 = applyClaimDailySlot(s, day1, () => 0.25);
  assert.equal(blockedDay1.ok, false);
  assert.match(blockedDay1.reason || '', /Own 15\+ Buildings/);

  const applySlotProgress = (state: ReturnType<typeof freshState>, dayIndex: number) => {
    const next = {
      ...state,
      b: { ...state.b },
      gx: { ...state.gx, lvl: { ...state.gx.lvl } },
      tech: { ...state.tech },
      pol: { ...state.pol },
    };
    if (dayIndex === 0) {
      next.b.farms = 15;
    } else if (dayIndex === 1) {
      next.gx.lvl.farms = 9; // +8 upgrade levels
    } else if (dayIndex === 2) {
      next.tech = { t1: 1, t2: 1, t3: 1, t4: 1, t5: 1, t6: 1 };
      next.pol = { p1: 1, p2: 1, p3: 1 };
    } else if (dayIndex === 3) {
      next.rank = 4;
      next.hap = 78;
      next.b.farms = 42;
    } else if (dayIndex === 4) {
      next.rank = 6;
      next.hap = 85;
      next.b.farms = 76;
      next.gx.lvl.farms = 16; // +15 upgrade levels
    }
    return next;
  };

  for (let i = 0; i < 5; i += 1) {
    const now = day1 + i * 86_400_000;
    if (i > 0) {
      // Without hitting the higher tier requirement on Days 2-5, claim is rejected
      const blockedHigher = applyClaimDailySlot(s, now, () => 0.25);
      assert.equal(blockedHigher.ok, false);
    }

    s = applySlotProgress(s, i);
    const viewBefore = getDailyRewardsView(s, now);
    assert.equal(viewBefore.slots.length, 5);
    assert.equal(viewBefore.canClaimToday, true);
    assert.equal(viewBefore.activeSlotMet, true);
    assert.equal(viewBefore.activeSlotDay, i + 1);
    assert.equal(viewBefore.slots[i].status, 'available');

    const claim = applyClaimDailySlot(s, now, () => 0.25);
    assert.equal(claim.ok, true);
    assert.equal(claim.slot?.day, i + 1);
    assert.ok(claim.coinsAdded > 0 && claim.diamondsAdded > 0);
    if (i === 4) {
      assert.ok(claim.sticker !== null, 'Day 5 must award bonus Rare Sticker');
    }
    s = claim.state;

    // Same-day duplicate claim strictly rejected
    const dup = applyClaimDailySlot(s, now + 60_000, () => 0.25);
    assert.equal(dup.ok, false);
  }

  // On Day 6, cycle resets smoothly back to Day 1 (still qualified with 76 buildings >= 15)
  const day6 = day1 + 5 * 86_400_000;
  const viewDay6 = getDailyRewardsView(s, day6);
  assert.equal(viewDay6.canClaimToday, true);
  assert.equal(viewDay6.activeSlotDay, 1);
  assert.equal(viewDay6.completedInCycle, 0);
  assert.equal(viewDay6.history.length, 5);
});

test('Weekly Strategic Missions & Achievements still count toward unclaimed summary and Daily Quests enforce raised baselines', () => {
  const now = Date.UTC(2026, 10, 27, 10, 0, 0);
  const wk = weekKeyFor(now);
  const s = freshState();
  s.b.farms = 60;
  s.b.tech_parks = 4;
  s.b.airports = 2;
  s.b.hospitals = 3;
  s.b.shopping_centers = 3;
  s.b.textile_mills = 4;
  s.b.solar_plants = 4;
  s.b.greenhouses = 4;
  s.b.universities = 2;
  s.b.railways = 3;
  s.b.data_centers = 2;
  s.b.research_centers = 3;
  s.b.business_districts = 3;
  s.b.wind_farms = 3;
  s.b.ports = 2;
  s.b.food_plant = 3;
  s.b.roads = 4;
  s.b.steel_plants = 2;
  s.b.training_centers = 3;
  s.cash = 30_000_000;
  s.gems = 50;
  s.hap = 92;
  s.appr = 95;
  s.pop = 90;
  s.rank = 10;

  assert.equal(DAILY_QUEST_POOL.find((q) => q.id === 'dq_bld_20')?.g, 25);
  assert.equal(DAILY_QUEST_POOL.find((q) => q.id === 'dq_stk_8')?.g, 10);
  assert.equal(DAILY_QUEST_POOL.find((q) => q.id === 'dq_cash_50k')?.g, 75_000);

  const summary = getUnclaimedRewardsSummary(s, now, 1);
  assert.equal(summary.dailyReady, 1);
  assert.ok(summary.questReady > 0);
  assert.equal(summary.readyQuestIds.length, summary.questReady);
  assert.ok(summary.achReady > 0);
  assert.equal(
    summary.total,
    summary.dailyReady + summary.weeklyReady + summary.questReady + summary.achReady + summary.challengeReady,
  );

  const weeklyIndices = selectWeeklyMissionIds(wk);
  const readyWeekly = weeklyIndices
    .map((i) => WEEKLY_MISSIONS[i])
    .find((m) => m && m.f(s, { rank: 1 }) >= m.g);
  if (readyWeekly) {
    const res = applyClaimWeeklyMission(s, readyWeekly.id, wk, 1);
    assert.equal(res.ok, true);
    assert.equal(res.gemsAdded, readyWeekly.r);
  }

  // Round-trip via cloud save preserves daily reward history cleanly
  const dailyClaim = applyClaimDailySlot(s, now, () => 0.25);
  const packed = cleanSavePayload(dailyClaim.state);
  const migrated = migrateState(packed as never);
  assert.equal(migrated.dHist?.length, 1);
});

test('Karachi countdown helper returns strictly positive bounded interval', () => {
  const now = Date.UTC(2026, 10, 27, 15, 30, 0);
  assert.match(rewardsDayKey(now), /^\d{4}-\d{2}-\d{2}$/);
  const dayMs = msUntilNextKarachiDay(now);
  assert.ok(dayMs >= 1000 && dayMs <= 86_400_000);
});

test('Diamond rewards remain moderate across Daily Slots, Weekly Missions, and Milestones', () => {
  for (const slot of DAILY_SLOT_REWARDS) {
    assert.ok(slot.diamonds >= 1 && slot.diamonds <= 6, `Daily slot ${slot.day} out of range`);
  }
  for (const m of WEEKLY_MISSIONS) {
    assert.ok(m.r >= 2 && m.r <= 6, `Weekly mission ${m.id} out of 2..6 range`);
  }
});

test('Permanent one-time locks hide claimed Achievements/Challenges/Milestones even if local save flags are cleared, while preserving balances & rotating daily/weekly cycles', () => {
  const s = freshState();
  s.cash = 5_000_000;
  s.gems = 250;
  s.buddyCoins = 12;
  s.b.farms = 160;
  s.rank = 6;
  s.hap = 90;

  const firstAch = ACHIEVEMENTS.find((a) => !s.achievements?.[a.id] && a.f(s) >= a.goal)!;
  const firstChallenge = CHALLENGES_ALL.find((c) => !s.challenges?.[c.id] && c.f(s) >= c.goal)!;
  assert.ok(firstAch && firstChallenge);
  const achCanonical = getStandardRewardCanonicalKey('achievement', firstAch.id);
  const chCanonical = getStandardRewardCanonicalKey('challenge', firstChallenge.id);
  const msCanonical = getStandardRewardCanonicalKey('milestone', 'ms_1');

  // Even when saveState flags are missing (e.g. reinstall/new device before save hydration), canonical keys lock them permanently
  assert.equal(isStandardRewardPermanentlyClaimed('achievement', firstAch.id, [achCanonical], s), true);
  assert.equal(isStandardRewardPermanentlyClaimed('challenge', firstChallenge.id, [chCanonical], s), true);
  assert.equal(isStandardRewardPermanentlyClaimed('milestone', 'ms_1', [msCanonical], s), true);

  const summaryWithoutFlags = getUnclaimedRewardsSummary(s, Date.UTC(2026, 10, 27, 10, 0, 0), 1);
  const summaryWithLocks = getUnclaimedRewardsSummary(s, Date.UTC(2026, 10, 27, 10, 0, 0), 1, [achCanonical, chCanonical]);
  assert.equal(summaryWithLocks.achReady, summaryWithoutFlags.achReady - 1);
  assert.equal(summaryWithLocks.challengeReady, summaryWithoutFlags.challengeReady - 1);
  assert.equal(
    computeReadyAchievementCount(s, [achCanonical]),
    computeReadyAchievementCount(s) - 1,
  );

  // Reconcile historical claims across legacy saves, rewardClaims lock docs, and legacy ad aliases without touching cash/gems/buddyCoins
  const legacySaved = {
    ...s,
    achievements: { [ACHIEVEMENTS[1].id]: 1 },
    challenges: { [firstChallenge.id]: 1 },
    milestones: { ms_1: 1 },
  };
  const reconciled = collectHistoricalCanonicalClaims({
    uid: 'u_reconcile',
    saveState: legacySaved,
    rewardClaimDocs: [
      {
        id: canonicalDocIdFromKey(achCanonical),
        data: {
          uid: 'u_reconcile',
          kind: 'canonical_lock',
          rewardId: firstAch.id,
          canonicalRewardKey: achCanonical,
          txId: 'tx_server_ach0',
          claimedAtMs: 1_780_000_000_000,
          repeatable: false,
        },
      },
    ],
    adClaimDocs: [
      {
        id: 'ad5',
        data: {
          milestoneId: 'ad5',
          gemsGranted: 5,
          claimedAtMs: 1_780_000_001_000,
        },
      },
    ],
  });
  assert.ok(reconciled.claimedCanonicalKeys.includes(achCanonical));
  assert.ok(reconciled.claimedCanonicalKeys.includes('std:ad_milestone:diamonds_5'));
  assert.deepEqual(reconciled.missingSaveFlags.achievements, [firstAch.id]);
  assert.equal(legacySaved.cash, 5_000_000);
  assert.equal(legacySaved.gems, 250);
  assert.equal(legacySaved.buddyCoins, 12);

  // Repeatable Daily Quests & Weekly Missions block same-cycle repeats yet allow new valid day/week cycles
  const day1 = Date.UTC(2026, 10, 27, 10, 0, 0);
  const day2 = day1 + 86_400_000;
  const qRes1 = applyClaimDailyQuest(s, 'dq_bld_20', dayKeyFor(day1), 1);
  assert.equal(qRes1.ok, true);
  const qDupSameDay = applyClaimDailyQuest(qRes1.state, 'dq_bld_20', dayKeyFor(day1), 1);
  assert.equal(qDupSameDay.ok, false);
  const qNewDay = applyClaimDailyQuest(qRes1.state, 'dq_bld_20', dayKeyFor(day2), 1);
  assert.equal(qNewDay.ok, true);

  const wk1 = weekKeyFor(day1);
  const wk2 = weekKeyFor(day1 + 7 * 86_400_000);
  const wk1Id = WEEKLY_MISSIONS[selectWeeklyMissionIds(wk1)[0]]?.id || 'wk_build_60';
  const w1 = applyClaimWeeklyMission(s, wk1Id, wk1, 1);
  if (w1.ok) {
    const wDup = applyClaimWeeklyMission(w1.state, wk1Id, wk1, 1);
    assert.equal(wDup.ok, false);
    if (selectWeeklyMissionIds(wk2).some((idx) => WEEKLY_MISSIONS[idx]?.id === wk1Id)) {
      const wNextCycle = applyClaimWeeklyMission(w1.state, wk1Id, wk2, 1);
      assert.equal(wNextCycle.ok, true);
    }
  }
});

