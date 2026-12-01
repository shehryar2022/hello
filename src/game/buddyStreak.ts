import { TZ } from './constants.js';
import type { BuddyStreakInfo } from './types.js';

const KARACHI_YMD = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function karachiDayKey(ms = Date.now()): string {
  const safe = Number.isFinite(ms) ? ms : Date.now();
  return KARACHI_YMD.format(new Date(safe));
}

export function prevKarachiDayKey(dayKey: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayKey);
  if (!m) return dayKey;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const utcMid = Date.UTC(year, month - 1, day, 12, 0, 0) - 86_400_000;
  return karachiDayKey(utcMid);
}

export function pairIdFor(uidA: string, uidB: string): string {
  return [String(uidA || '').trim(), String(uidB || '').trim()].sort().join('_');
}

export function emptyBuddyStreak(uidA: string, uidB: string, nowMs = Date.now()): BuddyStreakInfo {
  const sorted = [String(uidA || '').trim(), String(uidB || '').trim()].sort() as [string, string];
  return {
    pairId: pairIdFor(sorted[0], sorted[1]),
    users: sorted,
    streakCount: 0,
    lastCompletedDay: '',
    dayActivityDay: '',
    sentTodayByUser: {},
    updatedMs: Math.floor(nowMs),
  };
}

export interface BuddyStreakDmEvalInput {
  streak: BuddyStreakInfo | null | undefined;
  senderUid: string;
  recipientUid: string;
  sentAtMs?: number;
  senderAlreadyClaimedBuddyCoinToday?: boolean;
  recipientAlreadyClaimedBuddyCoinToday?: boolean;
}

export interface BuddyStreakDmEvalResult {
  nextStreak: BuddyStreakInfo;
  todayKey: string;
  completedToday: boolean;
  streakMaintainedNow: boolean;
  senderEligibleForCoin: boolean;
  recipientEligibleForCoin: boolean;
}

export function evaluateBuddyStreakOnDm(
  input: BuddyStreakDmEvalInput,
): BuddyStreakDmEvalResult {
  const nowMs = Number.isFinite(input.sentAtMs) ? Number(input.sentAtMs) : Date.now();
  const todayKey = karachiDayKey(nowMs);
  const yesterdayKey = prevKarachiDayKey(todayKey);

  const sortedUsers = [input.senderUid.trim(), input.recipientUid.trim()].sort() as [string, string];
  const pairId = pairIdFor(sortedUsers[0], sortedUsers[1]);

  const base: BuddyStreakInfo = input.streak
    ? {
        pairId,
        users: sortedUsers,
        streakCount: Math.max(0, Math.floor(Number(input.streak.streakCount) || 0)),
        lastCompletedDay: String(input.streak.lastCompletedDay || ''),
        dayActivityDay: String(input.streak.dayActivityDay || ''),
        sentTodayByUser: { ...(input.streak.sentTodayByUser || {}) },
        updatedMs: Math.floor(nowMs),
      }
    : emptyBuddyStreak(sortedUsers[0], sortedUsers[1], nowMs);

  // Reset per-day flags when transitioning to a new Karachi calendar day
  if (base.dayActivityDay !== todayKey) {
    base.dayActivityDay = todayKey;
    base.sentTodayByUser = {};
  }

  base.sentTodayByUser[input.senderUid] = true;

  const senderSentToday = Boolean(base.sentTodayByUser[input.senderUid]);
  const recipientSentToday = Boolean(base.sentTodayByUser[input.recipientUid]);
  const bothSentToday = senderSentToday && recipientSentToday;
  const alreadyCompletedToday = base.lastCompletedDay === todayKey;

  let streakMaintainedNow = false;
  if (bothSentToday && !alreadyCompletedToday) {
    const continuedFromYesterday = base.lastCompletedDay === yesterdayKey && base.streakCount > 0;
    base.streakCount = continuedFromYesterday ? base.streakCount + 1 : 1;
    base.lastCompletedDay = todayKey;
    streakMaintainedNow = true;
  }

  const completedToday = base.lastCompletedDay === todayKey;

  const senderEligibleForCoin =
    completedToday && !input.senderAlreadyClaimedBuddyCoinToday;
  const recipientEligibleForCoin =
    completedToday && !input.recipientAlreadyClaimedBuddyCoinToday;

  return {
    nextStreak: base,
    todayKey,
    completedToday,
    streakMaintainedNow,
    senderEligibleForCoin,
    recipientEligibleForCoin,
  };
}

export function isBuddyStreakAtRisk(
  streak: BuddyStreakInfo | null | undefined,
  nowMs = Date.now(),
): boolean {
  if (!streak || (streak.streakCount || 0) <= 0) return false;
  const todayKey = karachiDayKey(nowMs);
  const yesterdayKey = prevKarachiDayKey(todayKey);
  if (streak.lastCompletedDay === todayKey) return false;
  if (streak.lastCompletedDay !== yesterdayKey) return false;

  const sentMap = streak.dayActivityDay === todayKey ? streak.sentTodayByUser || {} : {};
  const [u1, u2] = streak.users;
  return !(Boolean(sentMap[u1]) && Boolean(sentMap[u2]));
}

export function getEffectiveBuddyStreakCount(
  streak: BuddyStreakInfo | null | undefined,
  nowMs = Date.now(),
): number {
  if (!streak || (streak.streakCount || 0) <= 0) return 0;
  const todayKey = karachiDayKey(nowMs);
  const yesterdayKey = prevKarachiDayKey(todayKey);
  if (streak.lastCompletedDay === todayKey || streak.lastCompletedDay === yesterdayKey) {
    return Math.max(0, Math.floor(streak.streakCount));
  }
  return 0;
}
