import { ACHIEVEMENTS, CHALLENGES_ALL, WEEKLY_MISSIONS } from './constants.js';
import { EVENT_CRATES_BY_ID, type EventCrateId } from './eventCrates.js';
import type {
  EventConfig,
  EventCrateOpenHistoryEntry,
  EventMilestoneDef,
  EventParticipantState,
  EventPointLedgerEntry,
  EventRewardGrant,
} from './events.js';
import { DAILY_QUEST_POOL, DAILY_SLOT_REWARDS } from './rewards.js';
import { MILESTONES } from './rules.js';
import type { GameState, RewardHistoryEntry } from './types.js';

export type PermanentRewardKind =
  | 'daily_slot'
  | 'weekly_mission'
  | 'achievement'
  | 'milestone'
  | 'daily_quest'
  | 'challenge'
  | 'sub_daily'
  | 'event_milestone'
  | 'event_sub_choice'
  | 'event_crate'
  | 'event_mission'
  | 'event_quest'
  | 'event_weekly_winner'
  | 'ad_milestone'
  | 'canonical_lock';

export type RewardHistoryCategory =
  | 'daily_vault'
  | 'daily_quest'
  | 'weekly_mission'
  | 'achievement'
  | 'challenge'
  | 'milestone'
  | 'subscription_stipend'
  | 'event_milestone'
  | 'event_subscription'
  | 'event_crate'
  | 'event_mission'
  | 'event_quest'
  | 'event_weekly_winner'
  | 'ad_milestone';

export interface PermanentRewardClaimRecord {
  uid: string;
  claimId: string;
  kind: PermanentRewardKind;
  rewardId: string;
  canonicalRewardKey: string;
  source: 'rewards' | 'events' | 'ads' | 'legacy_save';
  eventId?: string;
  category: RewardHistoryCategory;
  rewardType: string;
  rewardQuantity: number;
  rewardSummary: string;
  cashAdded: number;
  gemsAdded: number;
  buddyCoinsAdded: number;
  cosmeticsGranted?: string[];
  crateGranted?: string;
  subscriptionGranted?: string;
  periodKey?: string;
  repeatable: boolean;
  txId: string;
  claimedAtMs: number;
  reconciledFromLegacy?: boolean;
}

const REPEATABLE_KINDS = new Set<PermanentRewardKind>([
  'daily_slot',
  'daily_quest',
  'weekly_mission',
  'sub_daily',
  'event_mission',
  'event_crate',
  'event_weekly_winner',
]);

export function isRepeatableRewardKind(kind: string): boolean {
  return REPEATABLE_KINDS.has(kind as PermanentRewardKind);
}

/**
 * Pure-JS deterministic 128-bit digest (4x 32-bit seeded FNV-1a/Murmur-mix passes)
 * matching Firestore doc ID constraints: ^[a-z0-9_]{37}$ (no colons or slashes).
 */
function fnvRound(input: string, seed: number): string {
  let h = seed >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
    h ^= h >>> 13;
  }
  h ^= input.length >>> 0;
  h = Math.imul(h ^ (h >>> 16), 2246822507) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 3266489909) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h.toString(16).padStart(8, '0');
}

export function deterministicDigestHex(input: string): string {
  const rev = input.split('').reverse().join('');
  return (
    fnvRound(input, 0x811c9dc5) +
    fnvRound(`salt1:${input}`, 0x9e3779b1) +
    fnvRound(`salt2:${rev}`, 0x85ebca6b) +
    fnvRound(`${input.length}:${rev}`, 0xc2b2ae35)
  );
}

export function canonicalDocIdFromKey(canonicalKey: string): string {
  return `lock_${deterministicDigestHex(canonicalKey)}`;
}

const AD_MILESTONE_CANONICAL_ALIAS: Record<string, string> = {
  ad5: 'diamonds_5',
  ad_bonus_5: 'diamonds_5',
  diamonds_5: 'diamonds_5',
  diamonds_8: 'diamonds_5',
  ad15: 'buddy_15',
  ad_pack_15: 'buddy_15',
  buddy_15: 'buddy_15',
  buddy_5: 'buddy_15',
  ad30: 'weekly_sub_30',
  weekly_sub_30: 'weekly_sub_30',
  weekly_sub_15: 'weekly_sub_30',
};

export function normalizeAdMilestoneCanonicalId(rewardId: string): string {
  const clean = String(rewardId || '').trim();
  return AD_MILESTONE_CANONICAL_ALIAS[clean] || clean;
}

export function getAdMilestoneEquivalentIds(rewardId: string): string[] {
  const canon = normalizeAdMilestoneCanonicalId(rewardId);
  const out = new Set<string>([String(rewardId || '').trim(), canon]);
  for (const [alias, target] of Object.entries(AD_MILESTONE_CANONICAL_ALIAS)) {
    if (target === canon) out.add(alias);
  }
  return Array.from(out).filter(Boolean);
}

export function getStandardRewardCanonicalKey(
  kind: PermanentRewardKind | string,
  rewardId: string,
  periodKey?: string,
): string {
  const cleanId = String(rewardId || '').trim();
  const cleanPeriod = String(periodKey || '').trim();
  switch (kind) {
    case 'achievement':
      return `std:achievement:${cleanId}`;
    case 'challenge':
      return `std:challenge:${cleanId}`;
    case 'milestone':
      return `std:milestone:${cleanId}`;
    case 'ad_milestone':
      return `std:ad_milestone:${normalizeAdMilestoneCanonicalId(cleanId)}`;
    case 'daily_slot':
      return `cycle:daily_slot:${cleanPeriod || cleanId || 'today'}`;
    case 'daily_quest':
      return `cycle:daily_quest:${cleanPeriod || 'today'}:${cleanId}`;
    case 'weekly_mission':
      return `cycle:weekly_mission:${cleanPeriod || 'week'}:${cleanId}`;
    case 'sub_daily':
      return `cycle:sub_daily:${cleanPeriod || 'today'}`;
    default:
      return `${kind}:${cleanPeriod ? `${cleanPeriod}:` : ''}${cleanId}`;
  }
}

export function getStandardRewardLockKeys(
  kind: PermanentRewardKind | string,
  rewardId: string,
): string[] {
  if (kind === 'achievement' || kind === 'challenge' || kind === 'milestone' || kind === 'ad_milestone') {
    return [getStandardRewardCanonicalKey(kind, rewardId)];
  }
  return [];
}

export function serializeNormalizedRewardGrant(grant: EventRewardGrant | undefined): string {
  if (!grant) return 'empty';
  const sortedCosmetics = Array.from(
    new Set((grant.cosmeticIds || []).map((c) => String(c || '').trim()).filter(Boolean)),
  ).sort();
  const sortedItems = Object.entries(grant.items || {})
    .map(([k, v]) => [String(k || '').trim(), Math.max(0, Math.floor(Number(v) || 0))] as const)
    .filter(([k, v]) => Boolean(k) && v > 0)
    .sort(([a], [b]) => a.localeCompare(b));
  const payload = {
    cash: Math.max(0, Math.floor(Number(grant.cash) || 0)),
    diamonds: Math.max(0, Math.floor(Number(grant.diamonds) || 0)),
    buddyCoins: Math.max(0, Math.round((Number(grant.buddyCoins) || 0) * 10) / 10),
    subscriptionTier: grant.subscriptionTier ? String(grant.subscriptionTier) : '',
    queueSubscriptionTier: grant.queueSubscriptionTier ? String(grant.queueSubscriptionTier) : '',
    crateId: grant.crateId ? String(grant.crateId) : '',
    requiresSubscriptionChoice: Boolean(grant.requiresSubscriptionChoice),
    cosmeticIds: sortedCosmetics,
    items: sortedItems,
    achievementId: grant.achievementId ? String(grant.achievementId) : '',
  };
  return JSON.stringify(payload);
}

/**
 * Resolves the canonical identity of an Event Milestone based on its actual reward content
 * (crateId, subscription choice, or normalized reward payload) rather than its display title,
 * image, milestone ID, or event ID. This guarantees claimed one-time event rewards cannot be
 * recycled in future events under a new title, icon, or milestone ID.
 */
export function getEventMilestoneCanonicalKeys(ms: Pick<
  EventMilestoneDef,
  'id' | 'crateId' | 'requiresSubscriptionChoice' | 'reward'
>): {
  primaryCanonicalKey: string;
  lockKeys: string[];
  rewardSignature: string;
} {
  const isSubChoice = Boolean(
    ms.requiresSubscriptionChoice || ms.reward?.requiresSubscriptionChoice,
  );
  const crateId = ms.crateId || ms.reward?.crateId;
  const achId = ms.reward?.achievementId ? String(ms.reward.achievementId).trim() : '';
  const lockSet = new Set<string>();
  let primaryCanonicalKey = '';

  if (isSubChoice) {
    primaryCanonicalKey = 'event_once:sub_choice_7d';
    lockSet.add(primaryCanonicalKey);
  } else if (crateId) {
    primaryCanonicalKey = `event_once:crate:${String(crateId).trim()}`;
    lockSet.add(primaryCanonicalKey);
  } else {
    const serialized = serializeNormalizedRewardGrant(ms.reward);
    const sig = deterministicDigestHex(serialized);
    primaryCanonicalKey = `event_once:grant:${sig}`;
    lockSet.add(primaryCanonicalKey);
    if (achId && achId !== 'ach_winter_grand_castle') {
      lockSet.add(`std:achievement:${achId}`);
    }
  }

  return {
    primaryCanonicalKey,
    lockKeys: Array.from(lockSet),
    rewardSignature: primaryCanonicalKey,
  };
}

export function getEventQuestStepCanonicalKey(questId: string, stepId: string): string {
  const cleanQuest = String(questId || '').trim();
  const cleanStep = String(stepId || '').trim();
  // Adaptive quest chains share deterministic step IDs across seasons
  if (cleanQuest.startsWith('aq_')) {
    return `event_once:quest_step:${cleanQuest}__${cleanStep}`;
  }
  return `event_once:quest_step:${cleanQuest}__${cleanStep}`;
}

export function getEventMissionCanonicalKey(
  eventId: string,
  missionId: string,
  dayKey?: string,
): { canonicalKey: string; repeatable: boolean } {
  const cleanEvent = String(eventId || '').trim();
  const cleanMission = String(missionId || '').trim();
  if (cleanMission.startsWith('adp_')) {
    // Adaptive daily missions are tied strictly to their active Karachi day cycle (`adp_YYYY-MM-DD_...`).
    return {
      canonicalKey: `cycle:event_mission:${cleanEvent}:${cleanMission}`,
      repeatable: true,
    };
  }
  return {
    canonicalKey: `event_once:mission:${cleanEvent}:${cleanMission}`,
    repeatable: false,
  };
}

export function isStandardRewardPermanentlyClaimed(
  kind: 'achievement' | 'challenge' | 'milestone',
  rewardId: string,
  claimedCanonicalKeys?: ReadonlySet<string> | readonly string[],
  state?: Pick<GameState, 'achievements' | 'challenges' | 'milestones'>,
): boolean {
  if (kind === 'achievement' && state?.achievements?.[rewardId]) return true;
  if (kind === 'challenge' && state?.challenges?.[rewardId]) return true;
  if (kind === 'milestone' && state?.milestones?.[rewardId]) return true;
  const canonicalKey = getStandardRewardCanonicalKey(kind, rewardId);
  if (!claimedCanonicalKeys) return false;
  if (claimedCanonicalKeys instanceof Set) return claimedCanonicalKeys.has(canonicalKey);
  return (claimedCanonicalKeys as readonly string[]).includes(canonicalKey);
}

export function isEventMilestonePermanentlyClaimed(
  ms: Pick<EventMilestoneDef, 'id' | 'crateId' | 'requiresSubscriptionChoice' | 'reward'>,
  claimedCanonicalKeys?: ReadonlySet<string> | readonly string[],
  participant?: Pick<EventParticipantState, 'claimedMilestones' | 'subscriptionRewardClaim'> | null,
): boolean {
  if (participant?.claimedMilestones?.[ms.id]) return true;
  const isSubChoice = Boolean(
    ms.requiresSubscriptionChoice || ms.reward?.requiresSubscriptionChoice,
  );
  if (isSubChoice && participant?.subscriptionRewardClaim) return true;
  if (!claimedCanonicalKeys) return false;
  const { lockKeys } = getEventMilestoneCanonicalKeys(ms);
  if (claimedCanonicalKeys instanceof Set) {
    return lockKeys.some((k) => claimedCanonicalKeys.has(k));
  }
  const arr = claimedCanonicalKeys as readonly string[];
  return lockKeys.some((k) => arr.includes(k));
}

export function buildStandardRewardMetadata(params: {
  kind: 'daily_slot' | 'weekly_mission' | 'achievement' | 'milestone' | 'daily_quest' | 'challenge' | 'sub_daily';
  rewardId: string;
  cashAdded?: number;
  gemsAdded?: number;
  periodKey?: string;
}): {
  category: RewardHistoryCategory;
  rewardType: string;
  rewardQuantity: number;
  rewardSummary: string;
  repeatable: boolean;
  canonicalRewardKey: string;
} {
  const { kind, rewardId, periodKey } = params;
  const cashAdded = Math.max(0, Math.floor(Number(params.cashAdded) || 0));
  const gemsAdded = Math.max(0, Math.floor(Number(params.gemsAdded) || 0));
  const canonicalRewardKey = getStandardRewardCanonicalKey(kind, rewardId, periodKey);
  const repeatable = isRepeatableRewardKind(kind);

  let category: RewardHistoryCategory = 'achievement';
  let label = rewardId;
  if (kind === 'daily_slot') {
    category = 'daily_vault';
    const dayNum = Number(String(rewardId).replace(/[^0-9]/g, '')) || 1;
    const def = DAILY_SLOT_REWARDS.find((d) => d.day === dayNum);
    label = def ? `Day ${def.day}: ${def.title}` : `Daily Vault (${rewardId})`;
  } else if (kind === 'daily_quest') {
    category = 'daily_quest';
    const def = DAILY_QUEST_POOL.find((q) => q.id === rewardId);
    label = def ? def.t : `Daily Quest (${rewardId})`;
  } else if (kind === 'weekly_mission') {
    category = 'weekly_mission';
    const def = WEEKLY_MISSIONS.find((w) => w.id === rewardId);
    label = def ? def.t : `Weekly Mission (${rewardId})`;
  } else if (kind === 'achievement') {
    category = 'achievement';
    const def = ACHIEVEMENTS.find((a) => a.id === rewardId);
    label = def ? def.n : `Achievement (${rewardId})`;
  } else if (kind === 'challenge') {
    category = 'challenge';
    const def = CHALLENGES_ALL.find((c) => c.id === rewardId);
    label = def ? def.name : `Challenge (${rewardId})`;
  } else if (kind === 'milestone') {
    category = 'milestone';
    const def = MILESTONES.find((m) => m.id === rewardId);
    label = def ? def.t : `National Milestone (${rewardId})`;
  } else if (kind === 'sub_daily') {
    category = 'subscription_stipend';
    label = 'Subscription Daily Stipend';
  }

  const parts: string[] = [];
  if (gemsAdded > 0) parts.push(`+${gemsAdded} 💎`);
  if (cashAdded > 0) parts.push(`+₨ ${cashAdded.toLocaleString('en-US')}`);
  const rewardType =
    gemsAdded > 0 && cashAdded > 0
      ? 'Diamonds & Coins'
      : gemsAdded > 0
        ? 'Diamonds'
        : cashAdded > 0
          ? 'Coins'
          : 'Badge / Unlock';
  const rewardQuantity = gemsAdded > 0 ? gemsAdded : cashAdded > 0 ? cashAdded : 1;

  return {
    category,
    rewardType,
    rewardQuantity,
    rewardSummary: parts.length > 0 ? `${label} (${parts.join(' · ')})` : label,
    repeatable,
    canonicalRewardKey,
  };
}

function inferWinterMilestoneFromId(msId: string): EventMilestoneDef | null {
  if (msId === 'ms_wf_50000') {
    return {
      id: msId,
      order: 11,
      title: '7-Day Subscription Choice',
      description: 'Reach 50,000 Event Points for a 7-Day Subscription Choice.',
      pointsRequired: 50_000,
      isGrandReward: true,
      requiresSubscriptionChoice: true,
      reward: { requiresSubscriptionChoice: true, achievementId: 'ach_winter_grand_castle' },
    };
  }
  const match = /^ms_wf_(\d+)$/.exec(msId);
  if (match) {
    const pts = Number(match[1]);
    for (const crate of EVENT_CRATES_BY_ID.values()) {
      if (crate.pointsRequired === pts) {
        return {
          id: msId,
          order: crate.tierOrder,
          title: crate.name,
          description: crate.description,
          pointsRequired: crate.pointsRequired,
          crateId: crate.id,
          reward: { crateId: crate.id },
        };
      }
    }
  }
  return null;
}

export function collectHistoricalCanonicalClaims(params: {
  uid: string;
  saveState?: GameState | null;
  rewardClaimDocs?: Array<{ id: string; data: Record<string, unknown> }>;
  adClaimDocs?: Array<{ id: string; data: Record<string, unknown> }>;
  events?: EventConfig[];
  eventParticipants?: Array<{ eventId: string; participant: EventParticipantState }>;
  eventLedgerEntries?: EventPointLedgerEntry[];
}): {
  claims: PermanentRewardClaimRecord[];
  claimedCanonicalKeys: string[];
  missingSaveFlags: {
    achievements: string[];
    challenges: string[];
    milestones: string[];
  };
} {
  const {
    uid,
    saveState,
    rewardClaimDocs = [],
    adClaimDocs = [],
    events = [],
    eventParticipants = [],
    eventLedgerEntries = [],
  } = params;

  const canonicalSet = new Set<string>();
  const recordsByDedupeKey = new Map<string, PermanentRewardClaimRecord>();
  const seenLedgerTxIds = new Set<string>();

  const milestoneByCompositeKey = new Map<string, EventMilestoneDef>();
  const milestoneById = new Map<string, EventMilestoneDef>();
  for (const ev of events) {
    for (const ms of ev.milestones || []) {
      milestoneByCompositeKey.set(`${ev.id}:${ms.id}`, ms);
      if (!milestoneById.has(ms.id)) milestoneById.set(ms.id, ms);
    }
  }

  const registerRecord = (rec: PermanentRewardClaimRecord) => {
    canonicalSet.add(rec.canonicalRewardKey);
    const dedupeKey = rec.repeatable
      ? `${rec.canonicalRewardKey}__${rec.txId}`
      : rec.canonicalRewardKey;
    const prev = recordsByDedupeKey.get(dedupeKey);
    if (!prev || (prev.reconciledFromLegacy && !rec.reconciledFromLegacy)) {
      recordsByDedupeKey.set(dedupeKey, rec);
    }
  };

  // 1. Authoritative rewardClaims subcollection docs (including lock_ canonical locks & standard receipts)
  for (const doc of rewardClaimDocs) {
    const d = doc.data || {};
    const kind = String(d.kind || '') as PermanentRewardKind;
    const rewardId = String(d.rewardId || doc.id || '').trim();
    const periodKey = typeof d.periodKey === 'string' ? d.periodKey : undefined;
    const rawCanonical =
      typeof d.canonicalRewardKey === 'string' && d.canonicalRewardKey.trim()
        ? d.canonicalRewardKey.trim()
        : getStandardRewardCanonicalKey(kind, rewardId, periodKey);

    canonicalSet.add(rawCanonical);
    if (Array.isArray(d.canonicalLockKeys)) {
      for (const k of d.canonicalLockKeys) {
        if (typeof k === 'string' && k.trim()) canonicalSet.add(k.trim());
      }
    }

    // Pure canonical_lock alias pointer documents don't need a duplicate history row if real claim exists
    if (kind === 'canonical_lock') continue;

    const claimedAtMs =
      Number(d.claimedAtMs) > 0
        ? Math.floor(Number(d.claimedAtMs))
        : typeof d.claimedAt === 'string'
          ? Date.parse(d.claimedAt) || 0
          : 0;
    const cashAdded = Math.max(0, Math.floor(Number(d.cashAdded) || 0));
    const gemsAdded = Math.max(0, Math.floor(Number(d.gemsAdded) || 0));
    const buddyCoinsAdded = Math.max(0, Math.round((Number(d.buddyCoinsAdded) || 0) * 10) / 10);
    const repeatable =
      typeof d.repeatable === 'boolean' ? d.repeatable : isRepeatableRewardKind(kind);

    let category = (d.category as RewardHistoryCategory | undefined);
    let rewardType = typeof d.rewardType === 'string' ? d.rewardType : '';
    let rewardQuantity = Number(d.rewardQuantity) || 0;
    let rewardSummary = typeof d.rewardSummary === 'string' ? d.rewardSummary : '';

    if (
      !category &&
      (kind === 'daily_slot' ||
        kind === 'weekly_mission' ||
        kind === 'achievement' ||
        kind === 'milestone' ||
        kind === 'daily_quest' ||
        kind === 'challenge' ||
        kind === 'sub_daily')
    ) {
      const built = buildStandardRewardMetadata({
        kind,
        rewardId,
        cashAdded,
        gemsAdded,
        periodKey,
      });
      category = built.category;
      rewardType = rewardType || built.rewardType;
      rewardQuantity = rewardQuantity || built.rewardQuantity;
      rewardSummary = rewardSummary || built.rewardSummary;
    }

    const txId = String(d.txId || d.claimId || doc.id);
    if (txId) seenLedgerTxIds.add(txId);

    registerRecord({
      uid: String(d.uid || uid),
      claimId: String(d.claimId || doc.id),
      kind: kind || 'achievement',
      rewardId,
      canonicalRewardKey: rawCanonical,
      source:
        d.source === 'events' || d.source === 'ads' || d.source === 'legacy_save'
          ? d.source
          : kind.startsWith('event_')
            ? 'events'
            : kind === 'ad_milestone'
              ? 'ads'
              : 'rewards',
      ...(typeof d.eventId === 'string' && d.eventId ? { eventId: d.eventId } : {}),
      category: category || 'achievement',
      rewardType: rewardType || (gemsAdded > 0 ? 'Diamonds' : cashAdded > 0 ? 'Coins' : 'Reward'),
      rewardQuantity: rewardQuantity || gemsAdded || cashAdded || 1,
      rewardSummary: rewardSummary || rewardId,
      cashAdded,
      gemsAdded,
      buddyCoinsAdded,
      ...(Array.isArray(d.cosmeticsGranted) && d.cosmeticsGranted.length > 0
        ? { cosmeticsGranted: d.cosmeticsGranted.map((c) => String(c)) }
        : {}),
      ...(typeof d.crateGranted === 'string' && d.crateGranted ? { crateGranted: d.crateGranted } : {}),
      ...(typeof d.subscriptionGranted === 'string' && d.subscriptionGranted
        ? { subscriptionGranted: d.subscriptionGranted }
        : {}),
      ...(periodKey ? { periodKey } : {}),
      repeatable,
      txId,
      claimedAtMs,
    });
  }

  // 2. Event Point Ledger entries (milestones, sub choice, crate opens, quest steps, weekly winners, missions)
  for (const entry of eventLedgerEntries) {
    if (!entry || !entry.txId) continue;
    let kind: PermanentRewardKind = 'event_mission';
    let category: RewardHistoryCategory = 'event_mission';
    let canonicalKey = `event_ledger:${entry.eventId}:${entry.sourceType}:${entry.sourceId}`;
    let repeatable = true;

    if (entry.sourceType === 'milestone' || entry.sourceType === 'sub_choice') {
      kind = entry.sourceType === 'sub_choice' ? 'event_sub_choice' : 'event_milestone';
      category = entry.sourceType === 'sub_choice' ? 'event_subscription' : 'event_milestone';
      repeatable = false;
      const ms =
        milestoneByCompositeKey.get(`${entry.eventId}:${entry.sourceId}`) ||
        milestoneById.get(entry.sourceId) ||
        inferWinterMilestoneFromId(entry.sourceId);
      if (ms) {
        const keys = getEventMilestoneCanonicalKeys(ms);
        canonicalKey = keys.primaryCanonicalKey;
        for (const k of keys.lockKeys) canonicalSet.add(k);
      } else if (entry.sourceType === 'sub_choice') {
        canonicalKey = 'event_once:sub_choice_7d';
      }
      if (entry.achievementGranted) {
        canonicalSet.add(`std:achievement:${entry.achievementGranted}`);
      }
    } else if (entry.sourceType === 'crate_open') {
      kind = 'event_crate';
      category = 'event_crate';
      canonicalKey = `cycle:event_crate:${entry.txId}`;
      repeatable = true;
    } else if (entry.sourceType === 'quest_step') {
      kind = 'event_quest';
      category = 'event_quest';
      const [qId, sId] = String(entry.sourceId || '').split(':');
      canonicalKey = getEventQuestStepCanonicalKey(qId || entry.sourceId, sId || '');
      repeatable = false;
    } else if (entry.sourceType === 'weekly_winner') {
      kind = 'event_weekly_winner';
      category = 'event_weekly_winner';
      canonicalKey = `cycle:event_weekly_winner:${entry.eventId}:${entry.sourceId}`;
      repeatable = true;
    } else if (entry.sourceType === 'mission') {
      kind = 'event_mission';
      category = 'event_mission';
      const mInfo = getEventMissionCanonicalKey(entry.eventId, entry.sourceId);
      canonicalKey = mInfo.canonicalKey;
      repeatable = mInfo.repeatable;
    }

    if (seenLedgerTxIds.has(entry.txId)) {
      canonicalSet.add(canonicalKey);
      continue;
    }

    const rewardQty =
      entry.buddyCoinsGranted > 0
        ? entry.buddyCoinsGranted
        : entry.diamondsGranted > 0
          ? entry.diamondsGranted
          : entry.cashGranted > 0
            ? entry.cashGranted
            : entry.overallPointsDelta > 0
              ? entry.overallPointsDelta
              : 1;
    const rewardType = entry.subscriptionGranted
      ? '7-Day Subscription'
      : entry.buddyCoinsGranted > 0
        ? 'Buddy Coins'
        : entry.diamondsGranted > 0
          ? 'Diamonds'
          : entry.cashGranted > 0
            ? 'Coins'
            : entry.sourceType === 'milestone'
              ? '3D Event Crate'
              : 'Event PTS';

    registerRecord({
      uid: entry.uid || uid,
      claimId: entry.txId,
      kind,
      rewardId: entry.sourceId,
      canonicalRewardKey: canonicalKey,
      source: 'events',
      eventId: entry.eventId,
      category,
      rewardType,
      rewardQuantity: rewardQty,
      rewardSummary: entry.title,
      cashAdded: Math.max(0, Math.floor(entry.cashGranted || 0)),
      gemsAdded: Math.max(0, Math.floor(entry.diamondsGranted || 0)),
      buddyCoinsAdded: Math.max(0, Math.round((entry.buddyCoinsGranted || 0) * 10) / 10),
      ...(entry.cosmeticsGranted?.length ? { cosmeticsGranted: entry.cosmeticsGranted } : {}),
      ...(entry.subscriptionGranted ? { subscriptionGranted: entry.subscriptionGranted } : {}),
      repeatable,
      txId: entry.txId,
      claimedAtMs: Math.floor(entry.createdAtMs || 0),
    });
  }

  // 3. Reconcile Event Participants (even if pointLedger or rewardClaims was never written)
  for (const { eventId, participant } of eventParticipants) {
    for (const [msId, rawTs] of Object.entries(participant.claimedMilestones || {})) {
      if (!rawTs) continue;
      const ms =
        milestoneByCompositeKey.get(`${eventId}:${msId}`) ||
        milestoneById.get(msId) ||
        inferWinterMilestoneFromId(msId);
      const keys = ms
        ? getEventMilestoneCanonicalKeys(ms)
        : {
            primaryCanonicalKey: `event_once:milestone:${eventId}:${msId}`,
            lockKeys: [`event_once:milestone:${eventId}:${msId}`],
          };
      for (const k of keys.lockKeys) canonicalSet.add(k);

      registerRecord({
        uid,
        claimId: canonicalDocIdFromKey(keys.primaryCanonicalKey),
        kind: ms?.requiresSubscriptionChoice ? 'event_sub_choice' : 'event_milestone',
        rewardId: msId,
        canonicalRewardKey: keys.primaryCanonicalKey,
        source: 'events',
        eventId,
        category: ms?.requiresSubscriptionChoice ? 'event_subscription' : 'event_milestone',
        rewardType: ms?.requiresSubscriptionChoice
          ? '7-Day Subscription'
          : ms?.crateId
            ? '3D Event Crate'
            : 'Event Milestone',
        rewardQuantity: 1,
        rewardSummary: ms?.title || msId,
        cashAdded: Math.max(0, Math.floor(ms?.reward?.cash || 0)),
        gemsAdded: Math.max(0, Math.floor(ms?.reward?.diamonds || 0)),
        buddyCoinsAdded: Math.max(0, Math.round((ms?.reward?.buddyCoins || 0) * 10) / 10),
        ...(ms?.crateId ? { crateGranted: ms.crateId } : {}),
        ...(participant.subscriptionRewardClaim?.title && ms?.requiresSubscriptionChoice
          ? { subscriptionGranted: participant.subscriptionRewardClaim.title }
          : {}),
        repeatable: false,
        txId: `legacy_evt_${eventId}_${msId}`,
        claimedAtMs: Math.floor(Number(rawTs) || 0),
        reconciledFromLegacy: true,
      });
    }

    if (participant.subscriptionRewardClaim) {
      canonicalSet.add('event_once:sub_choice_7d');
      registerRecord({
        uid,
        claimId: canonicalDocIdFromKey('event_once:sub_choice_7d'),
        kind: 'event_sub_choice',
        rewardId: 'ms_wf_50000',
        canonicalRewardKey: 'event_once:sub_choice_7d',
        source: 'events',
        eventId,
        category: 'event_subscription',
        rewardType: '7-Day Subscription',
        rewardQuantity: 1,
        rewardSummary: `7-Day Subscription Choice: ${participant.subscriptionRewardClaim.title}`,
        cashAdded: 0,
        gemsAdded: 0,
        buddyCoinsAdded: 0,
        subscriptionGranted: participant.subscriptionRewardClaim.title,
        repeatable: false,
        txId: `legacy_evt_sub_${eventId}`,
        claimedAtMs: Math.floor(participant.subscriptionRewardClaim.activatedAtMs || 0),
        reconciledFromLegacy: true,
      });
    }

    for (const [qKey, qTs] of Object.entries(participant.claimedQuestSteps || {})) {
      if (!qTs) continue;
      const parts = qKey.split('__');
      const canon = getEventQuestStepCanonicalKey(parts[0] || qKey, parts[1] || '');
      canonicalSet.add(canon);
    }

    for (const [mId, mTs] of Object.entries(participant.claimedMissions || {})) {
      if (!mTs) continue;
      const mInfo = getEventMissionCanonicalKey(eventId, mId);
      canonicalSet.add(mInfo.canonicalKey);
    }

    for (const crateOpen of (participant.crateHistory || []) as EventCrateOpenHistoryEntry[]) {
      if (!crateOpen?.txId || seenLedgerTxIds.has(crateOpen.txId)) continue;
      registerRecord({
        uid,
        claimId: crateOpen.txId,
        kind: 'event_crate',
        rewardId: `${crateOpen.crateId}:${crateOpen.dropId}`,
        canonicalRewardKey: `cycle:event_crate:${crateOpen.txId}`,
        source: 'events',
        eventId,
        category: 'event_crate',
        rewardType: 'Crate Drop',
        rewardQuantity: crateOpen.diamondsGranted || crateOpen.cashGranted || 1,
        rewardSummary: `${crateOpen.crateName} → ${crateOpen.dropLabel}`,
        cashAdded: Math.max(0, Math.floor(crateOpen.cashGranted || 0)),
        gemsAdded: Math.max(0, Math.floor(crateOpen.diamondsGranted || 0)),
        buddyCoinsAdded: 0,
        ...(crateOpen.cosmeticsGranted?.length ? { cosmeticsGranted: crateOpen.cosmeticsGranted } : {}),
        crateGranted: crateOpen.crateId,
        repeatable: true,
        txId: crateOpen.txId,
        claimedAtMs: Math.floor(crateOpen.openedAtMs || 0),
        reconciledFromLegacy: true,
      });
    }
  }

  // 4. Ad Milestones
  for (const adDoc of adClaimDocs) {
    const d = adDoc.data || {};
    const mId = String(d.milestoneId || adDoc.id || '').trim();
    if (!mId) continue;
    for (const eqId of getAdMilestoneEquivalentIds(mId)) {
      canonicalSet.add(`std:ad_milestone:${normalizeAdMilestoneCanonicalId(eqId)}`);
    }
    const canon = getStandardRewardCanonicalKey('ad_milestone', mId);
    registerRecord({
      uid,
      claimId: `ad_milestone_${normalizeAdMilestoneCanonicalId(mId)}`,
      kind: 'ad_milestone',
      rewardId: mId,
      canonicalRewardKey: canon,
      source: 'ads',
      category: 'ad_milestone',
      rewardType: typeof d.choice === 'string' && d.choice ? '7-Day Subscription' : 'Ad Milestone',
      rewardQuantity: Math.max(1, Number(d.gemsGranted || d.diamondsGranted || 1)),
      rewardSummary: `Ad Milestone (${mId})`,
      cashAdded: Math.max(0, Math.floor(Number(d.cashGranted || 0))),
      gemsAdded: Math.max(0, Math.floor(Number(d.gemsGranted || d.diamondsGranted || 0))),
      buddyCoinsAdded: Math.max(0, Math.round((Number(d.buddyCoinsGranted || 0)) * 10) / 10),
      repeatable: false,
      txId: String(d.txId || `ad_${mId}`),
      claimedAtMs: Math.floor(Number(d.claimedAtMs) || 0),
      reconciledFromLegacy: !d.txId,
    });
  }

  // 5. Reconcile Legacy Save Flags (`saves/{uid}`) without altering balances or resetting progress
  if (saveState) {
    for (const [achId, val] of Object.entries(saveState.achievements || {})) {
      if (!val) continue;
      const meta = buildStandardRewardMetadata({ kind: 'achievement', rewardId: achId });
      const def = ACHIEVEMENTS.find((a) => a.id === achId);
      registerRecord({
        uid,
        claimId: `achievement_${achId}`,
        kind: 'achievement',
        rewardId: achId,
        canonicalRewardKey: meta.canonicalRewardKey,
        source: 'legacy_save',
        category: 'achievement',
        rewardType: meta.rewardType,
        rewardQuantity: def ? def.rewardGems || def.rewardCash || 1 : 1,
        rewardSummary: def ? `${def.n}` : achId,
        cashAdded: def?.rewardCash || 0,
        gemsAdded: def?.rewardGems || 0,
        buddyCoinsAdded: 0,
        repeatable: false,
        txId: `legacy_ach_${achId}`,
        claimedAtMs: 0,
        reconciledFromLegacy: true,
      });
    }

    for (const [chId, val] of Object.entries(saveState.challenges || {})) {
      if (!val) continue;
      const meta = buildStandardRewardMetadata({ kind: 'challenge', rewardId: chId });
      const def = CHALLENGES_ALL.find((c) => c.id === chId);
      registerRecord({
        uid,
        claimId: `challenge_${chId}`,
        kind: 'challenge',
        rewardId: chId,
        canonicalRewardKey: meta.canonicalRewardKey,
        source: 'legacy_save',
        category: 'challenge',
        rewardType: meta.rewardType,
        rewardQuantity: def ? def.rewardGems || def.rewardCoins || 1 : 1,
        rewardSummary: def ? `${def.name}` : chId,
        cashAdded: def?.rewardCoins || 0,
        gemsAdded: def?.rewardGems || 0,
        buddyCoinsAdded: 0,
        repeatable: false,
        txId: `legacy_ch_${chId}`,
        claimedAtMs: 0,
        reconciledFromLegacy: true,
      });
    }

    for (const [msId, val] of Object.entries(saveState.milestones || {})) {
      if (!val) continue;
      const meta = buildStandardRewardMetadata({ kind: 'milestone', rewardId: msId });
      const def = MILESTONES.find((m) => m.id === msId);
      registerRecord({
        uid,
        claimId: `milestone_${msId}`,
        kind: 'milestone',
        rewardId: msId,
        canonicalRewardKey: meta.canonicalRewardKey,
        source: 'legacy_save',
        category: 'milestone',
        rewardType: 'Diamonds',
        rewardQuantity: def?.r || 1,
        rewardSummary: def ? def.t : msId,
        cashAdded: 0,
        gemsAdded: def?.r || 0,
        buddyCoinsAdded: 0,
        repeatable: false,
        txId: `legacy_ms_${msId}`,
        claimedAtMs: 0,
        reconciledFromLegacy: true,
      });
    }

    // Legacy daily/weekly cycle visual history fallback (only if not already captured in rewardClaims)
    const addLegacyCycleHist = (
      entries: RewardHistoryEntry[] | undefined,
      kind: 'daily_slot' | 'weekly_mission' | 'daily_quest',
      category: RewardHistoryCategory,
    ) => {
      for (let idx = 0; idx < (entries || []).length; idx += 1) {
        const h = entries![idx];
        if (!h || !h.day || !h.label) continue;
        const alreadyRecorded = Array.from(recordsByDedupeKey.values()).some(
          (r) =>
            r.kind === kind &&
            r.periodKey === h.day &&
            (r.rewardSummary.includes(h.label) || kind === 'daily_slot'),
        );
        if (alreadyRecorded) continue;
        const synthId = `${kind}_hist_${idx}`;
        registerRecord({
          uid,
          claimId: `${kind}_${h.day}_${idx}`,
          kind,
          rewardId: synthId,
          canonicalRewardKey: getStandardRewardCanonicalKey(kind, synthId, h.day),
          source: 'legacy_save',
          category,
          rewardType: h.diamonds > 0 ? 'Diamonds & Coins' : 'Coins',
          rewardQuantity: h.diamonds || h.coins || 1,
          rewardSummary: h.bonus ? `${h.label} (${h.bonus})` : h.label,
          cashAdded: Math.max(0, Math.floor(h.coins || 0)),
          gemsAdded: Math.max(0, Math.floor(h.diamonds || 0)),
          buddyCoinsAdded: 0,
          periodKey: h.day,
          repeatable: true,
          txId: `legacy_${kind}_${h.day}_${idx}`,
          claimedAtMs: Date.parse(`${h.day}T00:00:00Z`) || 0,
          reconciledFromLegacy: true,
        });
      }
    };
    addLegacyCycleHist(saveState.dHist, 'daily_slot', 'daily_vault');
    addLegacyCycleHist(saveState.wHist, 'weekly_mission', 'weekly_mission');
    addLegacyCycleHist(saveState.qHist, 'daily_quest', 'daily_quest');
  }

  // Detect any canonical standard claims recorded in rewardClaims that might be missing on saveState
  const missingSaveFlags = {
    achievements: [] as string[],
    challenges: [] as string[],
    milestones: [] as string[],
  };
  for (const key of canonicalSet) {
    if (key.startsWith('std:achievement:')) {
      const id = key.slice('std:achievement:'.length);
      if (id && !saveState?.achievements?.[id]) missingSaveFlags.achievements.push(id);
    } else if (key.startsWith('std:challenge:')) {
      const id = key.slice('std:challenge:'.length);
      if (id && !saveState?.challenges?.[id]) missingSaveFlags.challenges.push(id);
    } else if (key.startsWith('std:milestone:')) {
      const id = key.slice('std:milestone:'.length);
      if (id && !saveState?.milestones?.[id]) missingSaveFlags.milestones.push(id);
    }
  }

  const claims = Array.from(recordsByDedupeKey.values()).sort(
    (a, b) => (b.claimedAtMs || 0) - (a.claimedAtMs || 0),
  );

  return {
    claims,
    claimedCanonicalKeys: Array.from(canonicalSet),
    missingSaveFlags,
  };
}
