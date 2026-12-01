import test from 'node:test';
import assert from 'node:assert/strict';
import { freshState } from './rules';
import {
  AD_MILESTONES,
  AD_WEEKLY_DURATION_MS,
  DAILY_AD_LIMIT,
  applyAdMilestoneReward,
  formatAdCountdown,
  getKarachiDayKey,
  getNextKarachiMidnightMs,
} from './ads';

test('Asia/Karachi day key and midnight reset boundaries roll over at 19:00:00 UTC', () => {
  assert.equal(DAILY_AD_LIMIT, 15);
  assert.equal(AD_MILESTONES.length, 3);

  // 2026-06-15 18:59:59 UTC == 2026-06-15 23:59:59 Asia/Karachi
  const beforeMidnight = Date.UTC(2026, 5, 15, 18, 59, 59);
  assert.equal(getKarachiDayKey(beforeMidnight), '2026-06-15');
  const nextMidnight = getNextKarachiMidnightMs(beforeMidnight);
  assert.equal(nextMidnight, Date.UTC(2026, 5, 15, 19, 0, 0));
  assert.equal(formatAdCountdown(nextMidnight - beforeMidnight), '00h 00m 01s');

  // 2026-06-15 19:00:00 UTC == 2026-06-16 00:00:00 Asia/Karachi
  const atMidnight = Date.UTC(2026, 5, 15, 19, 0, 0);
  assert.equal(getKarachiDayKey(atMidnight), '2026-06-16');
  assert.equal(getNextKarachiMidnightMs(atMidnight), Date.UTC(2026, 5, 16, 19, 0, 0));
});

test('applyAdMilestoneReward grants 5 Buddy Coins at 5 ads and 50 Diamonds at 8 ads', () => {
  const base = freshState();
  base.buddyCoins = 2.5;
  base.gems = 10;

  const failLow = applyAdMilestoneReward({
    state: base,
    milestoneId: 'buddy_5',
    cumulativeVerifiedAds: 4,
    alreadyClaimed: false,
    nowMs: 1_780_000_000_000,
  });
  assert.equal(failLow.ok, false);

  const claim5 = applyAdMilestoneReward({
    state: base,
    milestoneId: 'buddy_5',
    cumulativeVerifiedAds: 5,
    alreadyClaimed: false,
    nowMs: 1_780_000_000_000,
  });
  assert.equal(claim5.ok, true);
  assert.equal(claim5.buddyCoinsAdded, 5);
  assert.equal(claim5.state.buddyCoins, 7.5);
  assert.equal(claim5.state.gems, 10);

  const claim8 = applyAdMilestoneReward({
    state: claim5.state,
    milestoneId: 'diamonds_8',
    cumulativeVerifiedAds: 8,
    alreadyClaimed: false,
    nowMs: 1_780_000_000_000,
  });
  assert.equal(claim8.ok, true);
  assert.equal(claim8.diamondsAdded, 50);
  assert.equal(claim8.state.gems, 60);
  assert.equal(claim8.state.buddyCoins, 7.5);
});

test('15-ad weekly subscription milestone costs 0 currency, enforces single choice, and extends active plan by 7 days', () => {
  const nowMs = 1_780_000_000_000;
  const base = freshState();
  base.buddyCoins = 0;
  base.gems = 0;

  const missingChoice = applyAdMilestoneReward({
    state: base,
    milestoneId: 'weekly_sub_15',
    cumulativeVerifiedAds: 15,
    alreadyClaimed: false,
    choice: 'invalid',
    nowMs,
  });
  assert.equal(missingChoice.ok, false);

  // Fresh Ultimate Plan (monthly)
  const freshMonthly = applyAdMilestoneReward({
    state: base,
    milestoneId: 'weekly_sub_15',
    cumulativeVerifiedAds: 15,
    alreadyClaimed: false,
    choice: 'monthly',
    nowMs,
  });
  assert.equal(freshMonthly.ok, true);
  assert.equal(freshMonthly.state.buddyCoins, 0);
  assert.equal(freshMonthly.state.gems, 0);
  assert.equal(freshMonthly.state.sub?.tier, 'monthly');
  assert.equal(freshMonthly.state.sub?.exp, nowMs + AD_WEEKLY_DURATION_MS);
  assert.equal(freshMonthly.subscriptionGranted?.extended, false);

  // Active Ultimate Plan gets extended by +7 days from existing expiry
  const existingExp = nowMs + 2 * 86_400_000;
  const activeState = {
    ...base,
    sub: { tier: 'monthly' as const, exp: existingExp, lastClaimDay: '' },
  };
  const extendedMonthly = applyAdMilestoneReward({
    state: activeState,
    milestoneId: 'weekly_sub_15',
    cumulativeVerifiedAds: 15,
    alreadyClaimed: false,
    choice: 'monthly',
    nowMs,
  });
  assert.equal(extendedMonthly.ok, true);
  assert.equal(extendedMonthly.state.sub?.exp, existingExp + AD_WEEKLY_DURATION_MS);
  assert.equal(extendedMonthly.subscriptionGranted?.extended, true);

  // Active Weekly Mega Queue (q_7d) gets extended by +7 days at 0 cost
  const qExp = nowMs + 86_400_000;
  const activeQueueState = {
    ...base,
    queueSub: { tier: 'q_7d' as const, exp: qExp, slotsBonus: 15 },
  };
  const extendedQueue = applyAdMilestoneReward({
    state: activeQueueState,
    milestoneId: 'weekly_sub_15',
    cumulativeVerifiedAds: 15,
    alreadyClaimed: false,
    choice: 'q_7d',
    nowMs,
  });
  assert.equal(extendedQueue.ok, true);
  assert.equal(extendedQueue.state.queueSub?.tier, 'q_7d');
  assert.equal(extendedQueue.state.queueSub?.slotsBonus, 15);
  assert.equal(extendedQueue.state.queueSub?.exp, qExp + AD_WEEKLY_DURATION_MS);
  assert.equal(extendedQueue.state.gems, 0);

  // Duplicate claim is blocked
  const dup = applyAdMilestoneReward({
    state: extendedQueue.state,
    milestoneId: 'weekly_sub_15',
    cumulativeVerifiedAds: 15,
    alreadyClaimed: true,
    choice: 'monthly',
    nowMs,
  });
  assert.equal(dup.ok, false);
});
