import { QUEUE_SUBSCRIPTIONS, SUBSCRIPTIONS } from './constants.js';
import type { GameState } from './types.js';

export const DAILY_AD_LIMIT = 5;
export const AD_TIMEZONE = 'Asia/Karachi';
export const AD_WEEKLY_DURATION_MS = 7 * 86_400_000;
const KARACHI_OFFSET_MS = 5 * 3_600_000;

export type AdMilestoneId = 'diamonds_5' | 'buddy_15' | 'weekly_sub_30';
export type AdWeeklySubscriptionChoice = 'monthly' | 'q_7d';

export interface AdMilestoneDef {
  id: AdMilestoneId;
  requiredAds: number;
  title: string;
  subtitle: string;
  rewardSummary: string;
  rewardKind: 'buddy_coins' | 'diamonds' | 'weekly_subscription';
  buddyCoins: number;
  diamonds: number;
  choices?: readonly AdWeeklySubscriptionChoice[];
}

export const AD_MILESTONES: readonly AdMilestoneDef[] = [
  {
    id: 'diamonds_5',
    requiredAds: 5,
    title: '5 Verified Ads',
    subtitle: 'Complete 5 cumulative verified CETY promotional ads.',
    rewardSummary: '50 Diamonds',
    rewardKind: 'diamonds',
    buddyCoins: 0,
    diamonds: 50,
  },
  {
    id: 'buddy_15',
    requiredAds: 15,
    title: '15 Verified Ads',
    subtitle: 'Complete 15 cumulative verified CETY promotional ads.',
    rewardSummary: '5 Buddy Coins',
    rewardKind: 'buddy_coins',
    buddyCoins: 5,
    diamonds: 0,
  },
  {
    id: 'weekly_sub_30',
    requiredAds: 30,
    title: '30 Verified Ads',
    subtitle: 'At 30 cumulative verified ads, choose one 7-day subscription.',
    rewardSummary: 'Ultimate Plan (7 Days) OR Weekly Mega Queue (7 Days)',
    rewardKind: 'weekly_subscription',
    buddyCoins: 0,
    diamonds: 0,
    choices: ['monthly', 'q_7d'],
  },
] as const;

const KARACHI_YMD_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: AD_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function getKarachiDayKey(ms = Date.now()): string {
  const safeMs = Number.isFinite(ms) ? ms : Date.now();
  return KARACHI_YMD_FORMATTER.format(new Date(safeMs));
}

export function getNextKarachiMidnightMs(nowMs = Date.now()): number {
  const safeMs = Number.isFinite(nowMs) ? Math.floor(nowMs) : Date.now();
  const ymd = getKarachiDayKey(safeMs);
  const [y, m, d] = ymd.split('-').map((part) => Number(part));
  // Asia/Karachi is permanently UTC+05:00 with no DST.
  const nextMidnightUtcMs = Date.UTC(y, m - 1, d + 1, 0, 0, 0, 0) - KARACHI_OFFSET_MS;
  return nextMidnightUtcMs;
}

export function formatAdCountdown(msRemaining: number): string {
  const totalSec = Math.max(0, Math.floor(msRemaining / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  return `${String(hrs).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
}

export function isValidAdMilestoneId(raw: unknown): raw is AdMilestoneId {
  return raw === 'diamonds_5' || raw === 'buddy_15' || raw === 'weekly_sub_30';
}

export function isValidAdWeeklyChoice(raw: unknown): raw is AdWeeklySubscriptionChoice {
  return raw === 'monthly' || raw === 'q_7d';
}

export interface AdMilestoneClaimResult {
  ok: boolean;
  reason?: string;
  state: GameState;
  buddyCoinsAdded: number;
  diamondsAdded: number;
  subscriptionGranted?: {
    choice: AdWeeklySubscriptionChoice;
    label: string;
    startAt: number;
    exp: number;
    extended: boolean;
  };
}

export function applyAdMilestoneReward(params: {
  state: GameState;
  milestoneId: AdMilestoneId;
  cumulativeVerifiedAds: number;
  alreadyClaimed: boolean;
  choice?: unknown;
  nowMs?: number;
}): AdMilestoneClaimResult {
  const { state, milestoneId, cumulativeVerifiedAds, alreadyClaimed, choice } = params;
  const nowMs = Math.max(0, Math.floor(params.nowMs ?? Date.now()));
  const def = AD_MILESTONES.find((m) => m.id === milestoneId);

  if (!def) {
    return { ok: false, reason: 'Unknown ad milestone.', state, buddyCoinsAdded: 0, diamondsAdded: 0 };
  }
  if (alreadyClaimed) {
    return { ok: false, reason: 'This ad milestone has already been claimed.', state, buddyCoinsAdded: 0, diamondsAdded: 0 };
  }
  if (!Number.isFinite(cumulativeVerifiedAds) || cumulativeVerifiedAds < def.requiredAds) {
    return {
      ok: false,
      reason: `Requires ${def.requiredAds} verified ads (currently ${Math.max(0, Math.floor(cumulativeVerifiedAds))}).`,
      state,
      buddyCoinsAdded: 0,
      diamondsAdded: 0,
    };
  }

  const existingLog = Array.isArray(state.gx?.log) ? state.gx.log : [];
  const stamp = new Date(nowMs).toISOString().slice(5, 16).replace('T', ' ');

  if (def.id === 'diamonds_5') {
    const baseGems = Number.isFinite(state.gems) ? Math.max(0, Math.floor(Number(state.gems))) : 0;
    const nextGems = Math.min(1_000_000_000, baseGems + def.diamonds);
    const txEntry = `Ad Milestone (5 Ads): +${def.diamonds} Diamonds · ${stamp}`.slice(0, 120);
    return {
      ok: true,
      buddyCoinsAdded: 0,
      diamondsAdded: def.diamonds,
      state: {
        ...state,
        gems: nextGems,
        gx: { ...state.gx, log: [txEntry, ...existingLog].slice(0, 8) },
      },
    };
  }

  if (def.id === 'buddy_15') {
    const baseBuddy = Number.isFinite(state.buddyCoins) ? Math.max(0, Number(state.buddyCoins)) : 0;
    const nextBuddyCoins = Math.min(1_000_000, Math.round((baseBuddy + def.buddyCoins) * 10) / 10);
    const txEntry = `Ad Milestone (15 Ads): +${def.buddyCoins} Buddy Coins · ${stamp}`.slice(0, 120);
    return {
      ok: true,
      buddyCoinsAdded: def.buddyCoins,
      diamondsAdded: 0,
      state: {
        ...state,
        buddyCoins: nextBuddyCoins,
        gx: { ...state.gx, log: [txEntry, ...existingLog].slice(0, 8) },
      },
    };
  }

  if (!isValidAdWeeklyChoice(choice)) {
    return {
      ok: false,
      reason: 'Select either Ultimate Plan (7 Days) or Weekly Mega Queue (7 Days).',
      state,
      buddyCoinsAdded: 0,
      diamondsAdded: 0,
    };
  }

  if (choice === 'monthly') {
    const subDef = SUBSCRIPTIONS.find((x) => x.id === 'monthly');
    if (!subDef) {
      return { ok: false, reason: 'Ultimate Plan definition unavailable.', state, buddyCoinsAdded: 0, diamondsAdded: 0 };
    }
    const existingActiveSame = Boolean(
      state.sub && state.sub.tier === 'monthly' && Number(state.sub.exp) > nowMs,
    );
    const baseStart = existingActiveSame ? Math.floor(Number(state.sub!.exp)) : nowMs;
    const nextExp = baseStart + AD_WEEKLY_DURATION_MS;
    const txEntry = `Ad Milestone (30 Ads): ${subDef.n} (7 Days Free) · ${stamp}`.slice(0, 120);

    return {
      ok: true,
      buddyCoinsAdded: 0,
      diamondsAdded: 0,
      subscriptionGranted: {
        choice: 'monthly',
        label: subDef.n,
        startAt: nowMs,
        exp: nextExp,
        extended: existingActiveSame,
      },
      state: {
        ...state,
        gx: { ...state.gx, log: [txEntry, ...existingLog].slice(0, 8) },
        sub: {
          tier: 'monthly',
          exp: nextExp,
          lastClaimDay: state.sub?.lastClaimDay || '',
        },
      },
    };
  }

  const qDef = QUEUE_SUBSCRIPTIONS.find((x) => x.id === 'q_7d');
  if (!qDef) {
    return { ok: false, reason: 'Weekly Mega Queue definition unavailable.', state, buddyCoinsAdded: 0, diamondsAdded: 0 };
  }
  const existingActiveSame = Boolean(
    state.queueSub && state.queueSub.tier === 'q_7d' && Number(state.queueSub.exp) > nowMs,
  );
  const baseStart = existingActiveSame ? Math.floor(Number(state.queueSub!.exp)) : nowMs;
  const nextExp = baseStart + AD_WEEKLY_DURATION_MS;
  const txEntry = `Ad Milestone (30 Ads): ${qDef.n} (7 Days Free) · ${stamp}`.slice(0, 120);

  return {
    ok: true,
    buddyCoinsAdded: 0,
    diamondsAdded: 0,
    subscriptionGranted: {
      choice: 'q_7d',
      label: qDef.n,
      startAt: nowMs,
      exp: nextExp,
      extended: existingActiveSame,
    },
    state: {
      ...state,
      gx: { ...state.gx, log: [txEntry, ...existingLog].slice(0, 8) },
      queueSub: {
        tier: 'q_7d',
        exp: nextExp,
        slotsBonus: qDef.slotsBonus,
      },
    },
  };
}
