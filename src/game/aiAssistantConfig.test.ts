import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AI_CHAT_LIMITS,
  AI_GDP_PRICING_CONFIG,
  AI_UPGRADE_LEVELS,
  MAX_AI_UPGRADE_LEVEL,
  STARTER_DAILY_AI_LIMIT,
  calculateAiUpgradePrice,
  commitAiUsageSlot,
  computeAiQuotaStatus,
  getNextAiUpgradeDef,
  getNextUtcResetMs,
  getUtcDayKey,
  releaseAiUsageSlot,
  reserveAiUsageSlot,
} from './aiAssistantConfig';

test('AI upgrade table matches starter and level progression config', () => {
  assert.equal(STARTER_DAILY_AI_LIMIT, 10);
  assert.equal(MAX_AI_UPGRADE_LEVEL, 10);
  assert.deepEqual(
    AI_UPGRADE_LEVELS.map((l) => [l.level, l.dailyMessages, l.baseDiamondsCost]),
    [
      [0, 10, 0],
      [1, 20, 100],
      [2, 35, 250],
      [3, 50, 500],
      [4, 75, 900],
      [5, 100, 1500],
      [6, 150, 2500],
      [7, 200, 4000],
      [8, 300, 6500],
      [9, 400, 10000],
      [10, 500, 15000],
    ],
  );
  assert.equal(getNextAiUpgradeDef(0)?.level, 1);
  assert.equal(getNextAiUpgradeDef(10), null);
});

test('GDP-based Diamond pricing scales smoothly and prevents overflow', () => {
  const lowGdp = calculateAiUpgradePrice({ baseDiamondsCost: 100, gdp: 50_000, level: 1 });
  const baselineGdp = calculateAiUpgradePrice({ baseDiamondsCost: 100, gdp: 100_000, level: 1 });
  const medGdp = calculateAiUpgradePrice({ baseDiamondsCost: 100, gdp: 10_000_000, level: 1 });
  const highGdp = calculateAiUpgradePrice({ baseDiamondsCost: 100, gdp: 1_000_000_000, level: 1 });
  const ultraGdp = calculateAiUpgradePrice({ baseDiamondsCost: 100, gdp: 10_000_000_000_000, level: 1 });

  assert.equal(lowGdp.finalDiamonds, 100);
  assert.equal(baselineGdp.finalDiamonds, 100);
  assert.ok(medGdp.finalDiamonds > baselineGdp.finalDiamonds);
  assert.ok(highGdp.finalDiamonds > medGdp.finalDiamonds);
  assert.ok(ultraGdp.finalDiamonds > highGdp.finalDiamonds);

  // Overflow & invalid GDP safety
  const absurd = calculateAiUpgradePrice({
    baseDiamondsCost: 15_000,
    gdp: Number.MAX_SAFE_INTEGER,
    level: 10,
  });
  assert.ok(Number.isFinite(absurd.finalDiamonds));
  assert.ok(absurd.finalDiamonds <= AI_GDP_PRICING_CONFIG.maxFinalDiamonds);

  const nanCase = calculateAiUpgradePrice({
    baseDiamondsCost: 100,
    gdp: Number.NaN,
    level: 1,
  });
  assert.equal(nanCase.finalDiamonds, 100);
});

test('UTC daily reset clears previous day usage automatically', () => {
  const day1 = Date.UTC(2026, 4, 10, 23, 55, 0);
  const day2 = Date.UTC(2026, 4, 11, 0, 1, 0);

  assert.equal(getUtcDayKey(day1), '2026-05-10');
  assert.equal(getUtcDayKey(day2), '2026-05-11');
  assert.equal(getNextUtcResetMs(day1), Date.UTC(2026, 4, 11, 0, 0, 0, 0));

  const exhaustedDay1 = {
    upgradeLevel: 1,
    dayKey: '2026-05-10',
    usedToday: 20,
    reservations: [],
    lastRequestMs: day1,
    totalMessagesAllTime: 20,
  };

  const statusAtDay1 = computeAiQuotaStatus(exhaustedDay1, day1);
  assert.equal(statusAtDay1.dailyLimit, 20);
  assert.equal(statusAtDay1.usedToday, 20);
  assert.equal(statusAtDay1.remainingToday, 0);
  assert.equal(statusAtDay1.canSend, false);

  const statusAtDay2 = computeAiQuotaStatus(exhaustedDay1, day2);
  assert.equal(statusAtDay2.dailyLimit, 20);
  assert.equal(statusAtDay2.usedToday, 0);
  assert.equal(statusAtDay2.remainingToday, 20);
  assert.equal(statusAtDay2.canSend, true);
});

test('Atomic reservation prevents concurrent over-limit and refunds on AI failure', () => {
  const t0 = Date.UTC(2026, 4, 12, 12, 0, 0);
  const initialDoc = {
    upgradeLevel: 0,
    dayKey: getUtcDayKey(t0),
    usedToday: 9,
    reservations: [],
    lastRequestMs: t0 - AI_CHAT_LIMITS.cooldownMs - 100,
    totalMessagesAllTime: 9,
  };

  // First concurrent request reserves the final 10th slot
  const r1 = reserveAiUsageSlot({ prev: initialDoc, reservationId: 'res_1', nowMs: t0 });
  assert.equal(r1.allowed, true);
  if (!r1.allowed) throw new Error('expected allowed');
  assert.equal(r1.statusAfterReserve.remainingToday, 0);

  // Second request after cooldown sees 0 remaining because res_1 is active
  const r2 = reserveAiUsageSlot({
    prev: r1.nextDoc,
    reservationId: 'res_2',
    nowMs: t0 + AI_CHAT_LIMITS.cooldownMs + 100,
  });
  assert.equal(r2.allowed, false);
  if (r2.allowed) throw new Error('expected denied');
  assert.equal(r2.code, 'DAILY_LIMIT_REACHED');

  // If Gemini fails, releasing res_1 restores remainingToday back to 1 (usedToday stays 9)
  const released = releaseAiUsageSlot({
    prev: r1.nextDoc,
    reservationId: 'res_1',
    nowMs: t0 + 3000,
  });
  assert.equal(released.status.usedToday, 9);
  assert.equal(released.status.remainingToday, 1);

  // Re-reserve and commit on success
  const r3 = reserveAiUsageSlot({
    prev: released.nextDoc,
    reservationId: 'res_3',
    nowMs: t0 + AI_CHAT_LIMITS.cooldownMs + 500,
  });
  assert.equal(r3.allowed, true);
  if (!r3.allowed) throw new Error('expected allowed');

  const committed = commitAiUsageSlot({
    prev: r3.nextDoc,
    reservationId: 'res_3',
    reserveDayKey: getUtcDayKey(t0),
    nowMs: t0 + AI_CHAT_LIMITS.cooldownMs + 1200,
  });
  assert.equal(committed.status.usedToday, 10);
  assert.equal(committed.status.remainingToday, 0);
  assert.equal(committed.status.totalMessagesAllTime, 10);
});
