import { safeFinite } from './numberSafety.js';
import type { CitizenSentimentState, EconomySnapshot, GameState } from './types.js';

function countOwnedBuildings(s: GameState): number {
  let sum = 0;
  for (const val of Object.values(s.b || {})) {
    const n = Math.floor(Number(val) || 0);
    if (Number.isFinite(n) && n > 0) sum += n;
  }
  return sum;
}

export const CITIZEN_MAX_RECENT_ACTIONS = 12;
export const CITIZEN_WINDOW_MS = 10 * 60 * 1000; // 10-minute sliding window
export const CITIZEN_WINDOW_LIMIT = 5;
export const CITIZEN_DAY_LIMIT = 20;
export const CITIZEN_COOLDOWN_MS = 12_000; // 12s minimum spacing between citizen actions
export const CITIZEN_HALF_LIFE_MS = 20 * 60 * 1000; // Decays 50% back to neutral every 20m

export type CitizenActionKind = 'endorse_comment' | 'share_milestone';
export type CitizenTone = 'positive' | 'mixed' | 'concern';

export interface CitizenCommentItem {
  id: string;
  author: string;
  district: string;
  tone: CitizenTone;
  topic: 'jobs' | 'taxes' | 'power' | 'environment' | 'welfare' | 'growth';
  text: string;
  endorsed: boolean;
  confidenceDelta: number;
}

export interface CitizenMilestoneOption {
  id: string;
  label: string;
  metricText: string;
  shared: boolean;
  eligible: boolean;
}

export interface CitizenEconomyModifiers {
  decayedConfidence: number; // -20 .. +25
  decayedEngagement: number; // 0 .. 100
  decayedTourism: number; // -10 .. +15
  consumerConfidencePct: number; // -6 .. +8
  publicEngagementPct: number; // 0 .. +100
  tourismInvestmentBonus: number; // -0.04 .. +0.05
  productivityMod: number; // 0.90 .. 1.14
  happinessDelta: number; // -3 .. +4
  confidencePctDisplay: number; // 0 .. 100
}

export interface CitizenActionResult {
  ok: boolean;
  state: GameState;
  reason?: string;
  appliedWeight: number;
  confidenceDelta: number;
  engagementDelta: number;
  tourismDelta: number;
  coinTip: number;
}

const CITIZEN_DAY_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Karachi',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function citizenDayKey(nowMs = Date.now()): string {
  return CITIZEN_DAY_FORMATTER.format(new Date(Number.isFinite(nowMs) ? nowMs : Date.now()));
}

export function normalizeCitizenState(raw: unknown, nowMs = Date.now()): CitizenSentimentState {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const today = citizenDayKey(nowMs);
  const rawDay = typeof obj.sharesDay === 'string' ? obj.sharesDay.slice(0, 16) : '';
  const sameDay = rawDay === today;

  const recentActionMs = Array.isArray(obj.recentActionMs)
    ? obj.recentActionMs
        .map((x) => Math.floor(safeFinite(x, 0)))
        .filter((ts) => ts > 0 && ts <= nowMs + 60_000 && nowMs - ts < CITIZEN_WINDOW_MS)
        .slice(-CITIZEN_MAX_RECENT_ACTIONS)
    : [];

  const endorsedIds = Array.isArray(obj.endorsedIds)
    ? Array.from(
        new Set(
          obj.endorsedIds
            .filter((x): x is string => typeof x === 'string' && /^[a-z0-9_:-]{2,48}$/i.test(x))
            .slice(0, 40),
        ),
      )
    : [];

  const sharedMilestones = Array.isArray(obj.sharedMilestones)
    ? Array.from(
        new Set(
          obj.sharedMilestones
            .filter((x): x is string => typeof x === 'string' && /^[a-z0-9_:-]{2,48}$/i.test(x))
            .slice(0, 40),
        ),
      )
    : [];

  return {
    confidence: Math.max(-20, Math.min(25, Math.round(safeFinite(obj.confidence, 0) * 100) / 100)),
    engagement: Math.max(0, Math.min(100, Math.round(safeFinite(obj.engagement, 0) * 100) / 100)),
    tourism: Math.max(-10, Math.min(15, Math.round(safeFinite(obj.tourism, 0) * 100) / 100)),
    sharesDay: sameDay ? rawDay : today,
    sharesToday: sameDay ? Math.max(0, Math.min(CITIZEN_DAY_LIMIT, Math.floor(safeFinite(obj.sharesToday, 0)))) : 0,
    lastActionMs: Math.max(0, Math.min(nowMs + 60_000, Math.floor(safeFinite(obj.lastActionMs, 0)))),
    recentActionMs,
    endorsedIds,
    sharedMilestones,
    updatedAtMs: Math.max(0, Math.min(nowMs + 60_000, Math.floor(safeFinite(obj.updatedAtMs, nowMs)))),
  };
}

/**
 * Computes time-decayed, strictly bounded Citizen Social Economy modifiers.
 * Never produces unbounded loops: returns productivity multiplier strictly in [0.90, 1.14].
 */
export function computeCitizenEconomyModifiers(
  s: GameState,
  nowMs = Date.now(),
): CitizenEconomyModifiers {
  const c = normalizeCitizenState(s.citizen, nowMs);
  const elapsedMs = Math.max(0, nowMs - c.updatedAtMs);
  const decayFactor = elapsedMs > 0 ? Math.pow(0.5, elapsedMs / CITIZEN_HALF_LIFE_MS) : 1;

  const decayedConfidence = Math.max(-20, Math.min(25, c.confidence * decayFactor));
  const decayedEngagement = Math.max(0, Math.min(100, c.engagement * decayFactor));
  const decayedTourism = Math.max(-10, Math.min(15, c.tourism * decayFactor));

  // Connect live national stats gently to consumer sentiment baseline
  const hap = safeFinite(s.hap, 60);
  const appr = safeFinite(s.appr, 55);
  const tax = safeFinite(s.tax, 20);
  const macroSentiment = (hap - 55) * 0.14 + (appr - 50) * 0.1 - Math.max(0, tax - 26) * 0.25;

  const combinedScore = Math.max(-25, Math.min(30, decayedConfidence + macroSentiment * 0.35));
  const consumerConfidencePct = Math.round(Math.max(-6, Math.min(8, combinedScore * 0.25)) * 100) / 100;
  const tourismInvestmentBonus = Math.round(Math.max(-0.04, Math.min(0.05, decayedTourism * 0.0033)) * 1000) / 1000;
  const engagementBonus = Math.min(0.035, (decayedEngagement / 100) * 0.035);
  const rawProdMod = 1 + consumerConfidencePct / 100 + engagementBonus + tourismInvestmentBonus * 0.45;
  const productivityMod = Math.round(Math.max(0.9, Math.min(1.14, rawProdMod)) * 1000) / 1000;
  const happinessDelta = Math.round(Math.max(-3, Math.min(4, decayedConfidence * 0.15)) * 10) / 10;
  const confidencePctDisplay = Math.round(Math.max(5, Math.min(99, 58 + combinedScore * 1.15)));

  return {
    decayedConfidence: Math.round(decayedConfidence * 100) / 100,
    decayedEngagement: Math.round(decayedEngagement * 100) / 100,
    decayedTourism: Math.round(decayedTourism * 100) / 100,
    consumerConfidencePct,
    publicEngagementPct: Math.round(decayedEngagement),
    tourismInvestmentBonus,
    productivityMod,
    happinessDelta,
    confidencePctDisplay,
  };
}

/**
 * Generates grounded citizen comments reacting to actual national metrics.
 */
export function generateCitizenComments(
  s: GameState,
  snap: Pick<
    EconomySnapshot,
    'inflationRate' | 'employmentRate' | 'pollutionLevel' | 'energyRatio' | 'realGdp'
  >,
  nowMs = Date.now(),
): CitizenCommentItem[] {
  const c = normalizeCitizenState(s.citizen, nowMs);
  const endorsedSet = new Set(c.endorsedIds);
  const comments: CitizenCommentItem[] = [];
  const countryName = s.country?.[1] || 'our nation';
  const totalB = countOwnedBuildings(s);

  if (snap.energyRatio < 1) {
    comments.push({
      id: 'cit_power_deficit',
      author: 'Amina K.',
      district: 'Industrial Grid',
      tone: 'concern',
      topic: 'power',
      text: `Rolling power brownouts in ${countryName} are slowing factory shifts. Adding solar or wind plants will restore confidence.`,
      endorsed: endorsedSet.has('cit_power_deficit'),
      confidenceDelta: 1.5,
    });
  } else if (snap.energyRatio >= 1.12 && totalB > 0) {
    comments.push({
      id: 'cit_power_surplus',
      author: 'Tariq M.',
      district: 'Energy Corridor',
      tone: 'positive',
      topic: 'power',
      text: `Stable surplus electricity (${Math.round(snap.energyRatio * 100)}% capacity) is keeping shops and plants humming all day.`,
      endorsed: endorsedSet.has('cit_power_surplus'),
      confidenceDelta: 2.2,
    });
  }

  if (snap.inflationRate > 6.5 || (s.tax || 20) >= 30) {
    comments.push({
      id: 'cit_cost_living',
      author: 'Sara N.',
      district: 'Market Square',
      tone: 'concern',
      topic: 'taxes',
      text: `Household prices (${snap.inflationRate.toFixed(1)}% inflation, ${s.tax}% income tax) feel tight. Balanced taxes would lift retail spending.`,
      endorsed: endorsedSet.has('cit_cost_living'),
      confidenceDelta: 1.6,
    });
  } else {
    comments.push({
      id: 'cit_price_stability',
      author: 'Zainab R.',
      district: 'Commerce Ward',
      tone: 'positive',
      topic: 'taxes',
      text: `Affordable prices (${snap.inflationRate.toFixed(1)}% inflation) and fair tax policy make families eager to spend locally.`,
      endorsed: endorsedSet.has('cit_price_stability'),
      confidenceDelta: 2.1,
    });
  }

  if (snap.pollutionLevel >= 45) {
    comments.push({
      id: 'cit_air_quality',
      author: 'Bilal H.',
      district: 'Harbor Heights',
      tone: 'concern',
      topic: 'environment',
      text: `Heavy industry haze (${snap.pollutionLevel}/100 pollution) worries parents. Clean energy or green subsidies would help.`,
      endorsed: endorsedSet.has('cit_air_quality'),
      confidenceDelta: 1.8,
    });
  } else {
    comments.push({
      id: 'cit_clean_air',
      author: 'Hina S.',
      district: 'Green Valley',
      tone: 'positive',
      topic: 'environment',
      text: `Clean streets and parks keep ${countryName} attractive to skilled workers and international visitors.`,
      endorsed: endorsedSet.has('cit_clean_air'),
      confidenceDelta: 2.0,
    });
  }

  if (snap.employmentRate >= 0.72 && totalB > 0) {
    comments.push({
      id: 'cit_jobs_boom',
      author: 'Omar F.',
      district: 'Tech Metro',
      tone: 'positive',
      topic: 'jobs',
      text: `${Math.round(snap.employmentRate * 100)}% employment means local businesses are hiring and consumer morale is rising.`,
      endorsed: endorsedSet.has('cit_jobs_boom'),
      confidenceDelta: 2.4,
    });
  } else {
    comments.push({
      id: 'cit_jobs_needed',
      author: 'Nadia W.',
      district: 'Riverside Town',
      tone: 'mixed',
      topic: 'jobs',
      text: `Citizens are ready for work (${Math.round(snap.employmentRate * 100)}% employed). New farms, markets, or workshops would boost livelihoods.`,
      endorsed: endorsedSet.has('cit_jobs_needed'),
      confidenceDelta: 1.9,
    });
  }

  return comments.slice(0, 4);
}

export function getCitizenMilestoneOptions(
  s: GameState,
  snap: Pick<EconomySnapshot, 'realGdp' | 'stabilityScore'>,
  nowMs = Date.now(),
): CitizenMilestoneOption[] {
  const c = normalizeCitizenState(s.citizen, nowMs);
  const sharedSet = new Set(c.sharedMilestones);
  const totalB = countOwnedBuildings(s);
  const rank = Math.max(1, Math.floor(safeFinite(s.rank, 1)));
  const hap = Math.round(safeFinite(s.hap, 60));

  return [
    {
      id: 'ms_infra_growth',
      label: 'Infrastructure Milestone',
      metricText: `${totalB} buildings active`,
      shared: sharedSet.has('ms_infra_growth'),
      eligible: totalB >= 1,
    },
    {
      id: 'ms_civic_morale',
      label: 'Civic Harmony Report',
      metricText: `${hap}% citizen happiness`,
      shared: sharedSet.has('ms_civic_morale'),
      eligible: hap >= 50,
    },
    {
      id: 'ms_gdp_expansion',
      label: 'National GDP Bulletin',
      metricText: `Rank ${rank} · ₨ ${Math.floor(snap.realGdp).toLocaleString('en-US')}`,
      shared: sharedSet.has('ms_gdp_expansion'),
      eligible: snap.realGdp >= 1_000 && rank >= 1,
    },
  ];
}

export function canPerformCitizenAction(
  s: GameState,
  kind: CitizenActionKind,
  targetId: string,
  nowMs = Date.now(),
): { ok: boolean; reason?: string; cooldownLeftSec: number; weight: number } {
  const cleanId = String(targetId || '').trim().slice(0, 48);
  if (!cleanId || !/^[a-z0-9_:-]{2,48}$/i.test(cleanId)) {
    return { ok: false, reason: 'Invalid citizen item', cooldownLeftSec: 0, weight: 0 };
  }
  const c = normalizeCitizenState(s.citizen, nowMs);

  const cdLeftMs = Math.max(0, c.lastActionMs + CITIZEN_COOLDOWN_MS - nowMs);
  if (cdLeftMs > 0) {
    return {
      ok: false,
      reason: `Please wait ${Math.ceil(cdLeftMs / 1000)}s before another citizen outreach.`,
      cooldownLeftSec: Math.ceil(cdLeftMs / 1000),
      weight: 0,
    };
  }

  if (c.sharesToday >= CITIZEN_DAY_LIMIT) {
    return {
      ok: false,
      reason: `Daily citizen outreach limit reached (${CITIZEN_DAY_LIMIT}/${CITIZEN_DAY_LIMIT}).`,
      cooldownLeftSec: 0,
      weight: 0,
    };
  }

  if (c.recentActionMs.length >= CITIZEN_WINDOW_LIMIT) {
    return {
      ok: false,
      reason: `Rate limit: max ${CITIZEN_WINDOW_LIMIT} citizen actions per 10 minutes.`,
      cooldownLeftSec: 0,
      weight: 0,
    };
  }

  if (kind === 'endorse_comment' && c.endorsedIds.includes(cleanId)) {
    return { ok: false, reason: 'Comment already endorsed', cooldownLeftSec: 0, weight: 0 };
  }
  if (kind === 'share_milestone' && c.sharedMilestones.includes(cleanId)) {
    return { ok: false, reason: 'Milestone bulletin already shared', cooldownLeftSec: 0, weight: 0 };
  }

  // Diminishing returns across recent actions in sliding 10-min window
  const recentCount = c.recentActionMs.length;
  const weight = Math.round((1 / (1 + recentCount * 0.5)) * 1000) / 1000;
  return { ok: true, cooldownLeftSec: 0, weight };
}

/**
 * Applies a validated citizen comment endorsement or milestone share with
 * deduplication, diminishing returns, time decay, and non-exploitable micro-tips.
 */
export function applyCitizenAction(
  s: GameState,
  kind: CitizenActionKind,
  targetId: string,
  nowMs = Date.now(),
  options?: { baseNetPerSec?: number; buildingCount?: number },
): CitizenActionResult {
  const check = canPerformCitizenAction(s, kind, targetId, nowMs);
  if (!check.ok) {
    return {
      ok: false,
      state: s,
      reason: check.reason,
      appliedWeight: 0,
      confidenceDelta: 0,
      engagementDelta: 0,
      tourismDelta: 0,
      coinTip: 0,
    };
  }

  const c = normalizeCitizenState(s.citizen, nowMs);
  const mods = computeCitizenEconomyModifiers(s, nowMs);
  const weight = check.weight;

  const confidenceDelta = Math.round((kind === 'endorse_comment' ? 2.4 : 3.2) * weight * 100) / 100;
  const engagementDelta = Math.round((kind === 'endorse_comment' ? 14 : 18) * weight * 100) / 100;
  const tourismDelta = Math.round((kind === 'share_milestone' ? 2.6 : 1.1) * weight * 100) / 100;

  // Bounded engagement stipend ONLY when city has active buildings (no empty-city farming)
  const bCount = options?.buildingCount ?? countOwnedBuildings(s);
  const net = Math.max(0, safeFinite(options?.baseNetPerSec, 0));
  const rawTip = bCount > 0 ? Math.min(25_000, Math.max(10, net * 4) * weight) : 0;
  const coinTip = Math.floor(rawTip);

  const nextCitizen: CitizenSentimentState = {
    confidence: Math.max(-20, Math.min(25, Math.round((mods.decayedConfidence + confidenceDelta) * 100) / 100)),
    engagement: Math.max(0, Math.min(100, Math.round((mods.decayedEngagement + engagementDelta) * 100) / 100)),
    tourism: Math.max(-10, Math.min(15, Math.round((mods.decayedTourism + tourismDelta) * 100) / 100)),
    sharesDay: citizenDayKey(nowMs),
    sharesToday: Math.min(CITIZEN_DAY_LIMIT, c.sharesToday + 1),
    lastActionMs: Math.floor(nowMs),
    recentActionMs: [...c.recentActionMs, Math.floor(nowMs)].slice(-CITIZEN_MAX_RECENT_ACTIONS),
    endorsedIds:
      kind === 'endorse_comment'
        ? [...c.endorsedIds, targetId].slice(-40)
        : c.endorsedIds,
    sharedMilestones:
      kind === 'share_milestone'
        ? [...c.sharedMilestones, targetId].slice(-40)
        : c.sharedMilestones,
    updatedAtMs: Math.floor(nowMs),
  };

  const nextCash = Math.min(1e13, Math.max(0, safeFinite(s.cash, 0) + coinTip));
  return {
    ok: true,
    appliedWeight: weight,
    confidenceDelta,
    engagementDelta,
    tourismDelta,
    coinTip,
    state: {
      ...s,
      cash: nextCash,
      citizen: nextCitizen,
    },
  };
}
