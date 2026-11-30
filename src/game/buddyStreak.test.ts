import test from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyBuddyStreak,
  evaluateBuddyStreakOnDm,
  getEffectiveBuddyStreakCount,
  isBuddyStreakAtRisk,
  karachiDayKey,
  pairIdFor,
  prevKarachiDayKey,
} from './buddyStreak';

test('karachiDayKey and prevKarachiDayKey follow Asia/Karachi UTC+5 calendar day boundary', () => {
  // 2026-05-10 19:30:00Z = 2026-05-11 00:30:00 PKT (UTC+5)
  const afterMidnightPkt = Date.UTC(2026, 4, 10, 19, 30, 0);
  // 2026-05-10 18:30:00Z = 2026-05-10 23:30:00 PKT (UTC+5)
  const beforeMidnightPkt = Date.UTC(2026, 4, 10, 18, 30, 0);

  assert.equal(karachiDayKey(beforeMidnightPkt), '2026-05-10');
  assert.equal(karachiDayKey(afterMidnightPkt), '2026-05-11');
  assert.equal(prevKarachiDayKey('2026-05-11'), '2026-05-10');
  assert.equal(prevKarachiDayKey('2026-03-01'), '2026-02-28');
});

test('pairIdFor is deterministic and order-independent', () => {
  assert.equal(pairIdFor('u_b', 'u_a'), 'u_a_u_b');
  assert.equal(pairIdFor('u_a', 'u_b'), 'u_a_u_b');
});

test('mutual DM on the same Asia/Karachi day increments Buddy Streak and grants +1 Buddy Coin once/day', () => {
  const day1MorningPkt = Date.UTC(2026, 4, 10, 5, 0, 0); // 10:00 PKT on May 10
  const day1EveningPkt = Date.UTC(2026, 4, 10, 14, 0, 0); // 19:00 PKT on May 10
  const day2Pkt = Date.UTC(2026, 4, 11, 8, 0, 0); // 13:00 PKT on May 11
  const day4Pkt = Date.UTC(2026, 4, 13, 8, 0, 0); // skipped May 12 -> streak resets

  // 1. Only Alice sends on Day 1 -> streak does NOT complete yet
  const s0 = emptyBuddyStreak('alice', 'bob', day1MorningPkt);
  const res1 = evaluateBuddyStreakOnDm({
    streak: s0,
    senderUid: 'alice',
    recipientUid: 'bob',
    sentAtMs: day1MorningPkt,
    senderAlreadyClaimedBuddyCoinToday: false,
    recipientAlreadyClaimedBuddyCoinToday: false,
  });
  assert.equal(res1.completedToday, false);
  assert.equal(res1.streakMaintainedNow, false);
  assert.equal(res1.senderEligibleForCoin, false);
  assert.equal(res1.nextStreak.streakCount, 0);

  // 2. Bob replies on Day 1 -> mutual completion! Streak becomes 1, both eligible
  const res2 = evaluateBuddyStreakOnDm({
    streak: res1.nextStreak,
    senderUid: 'bob',
    recipientUid: 'alice',
    sentAtMs: day1EveningPkt,
    senderAlreadyClaimedBuddyCoinToday: false,
    recipientAlreadyClaimedBuddyCoinToday: false,
  });
  assert.equal(res2.completedToday, true);
  assert.equal(res2.streakMaintainedNow, true);
  assert.equal(res2.nextStreak.streakCount, 1);
  assert.equal(res2.nextStreak.lastCompletedDay, '2026-05-10');
  assert.equal(res2.senderEligibleForCoin, true);
  assert.equal(res2.recipientEligibleForCoin, true);

  // 3. Another mutual exchange on Day 1 respects daily +1 Buddy Coin cap
  const res2Extra = evaluateBuddyStreakOnDm({
    streak: res2.nextStreak,
    senderUid: 'alice',
    recipientUid: 'bob',
    sentAtMs: day1EveningPkt + 60_000,
    senderAlreadyClaimedBuddyCoinToday: true,
    recipientAlreadyClaimedBuddyCoinToday: true,
  });
  assert.equal(res2Extra.streakMaintainedNow, false);
  assert.equal(res2Extra.nextStreak.streakCount, 1);
  assert.equal(res2Extra.senderEligibleForCoin, false);
  assert.equal(res2Extra.recipientEligibleForCoin, false);

  // 4. Day 2 consecutive mutual exchange -> streak increments to 2
  const res3a = evaluateBuddyStreakOnDm({
    streak: res2.nextStreak,
    senderUid: 'alice',
    recipientUid: 'bob',
    sentAtMs: day2Pkt,
  });
  assert.equal(res3a.completedToday, false);
  assert.equal(res3a.nextStreak.streakCount, 1); // still yesterday's streak until Bob replies

  const res3b = evaluateBuddyStreakOnDm({
    streak: res3a.nextStreak,
    senderUid: 'bob',
    recipientUid: 'alice',
    sentAtMs: day2Pkt + 120_000,
  });
  assert.equal(res3b.completedToday, true);
  assert.equal(res3b.streakMaintainedNow, true);
  assert.equal(res3b.nextStreak.streakCount, 2);

  // 5. Missing Day 3 resets streak back to 1 when both chat again on Day 4
  const res4a = evaluateBuddyStreakOnDm({
    streak: res3b.nextStreak,
    senderUid: 'alice',
    recipientUid: 'bob',
    sentAtMs: day4Pkt,
  });
  const res4b = evaluateBuddyStreakOnDm({
    streak: res4a.nextStreak,
    senderUid: 'bob',
    recipientUid: 'alice',
    sentAtMs: day4Pkt + 10_000,
  });
  assert.equal(res4b.nextStreak.streakCount, 1);
  assert.equal(res4b.nextStreak.lastCompletedDay, '2026-05-13');
});

test('isBuddyStreakAtRisk and getEffectiveBuddyStreakCount detect active, at-risk, and expired streaks', () => {
  const day1EveningPkt = Date.UTC(2026, 4, 10, 14, 0, 0);
  const day2Pkt = Date.UTC(2026, 4, 11, 8, 0, 0);
  const day3Pkt = Date.UTC(2026, 4, 12, 8, 0, 0);

  const streak = {
    pairId: 'alice_bob',
    users: ['alice', 'bob'] as [string, string],
    streakCount: 4,
    lastCompletedDay: '2026-05-10',
    dayActivityDay: '2026-05-10',
    sentTodayByUser: { alice: true, bob: true },
    updatedMs: day1EveningPkt,
  };

  // Same day -> completed, NOT at risk
  assert.equal(isBuddyStreakAtRisk(streak, day1EveningPkt), false);
  assert.equal(getEffectiveBuddyStreakCount(streak, day1EveningPkt), 4);

  // Next day before mutual completion -> AT RISK, effective count still 4
  assert.equal(isBuddyStreakAtRisk(streak, day2Pkt), true);
  assert.equal(getEffectiveBuddyStreakCount(streak, day2Pkt), 4);

  // Day after next -> expired (effective count 0, no longer just at risk)
  assert.equal(isBuddyStreakAtRisk(streak, day3Pkt), false);
  assert.equal(getEffectiveBuddyStreakCount(streak, day3Pkt), 0);
});
