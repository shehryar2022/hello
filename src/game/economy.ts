import {
  ACHIEVEMENTS,
  BOOSTERS,
  BUILDING_META_OVERRIDES_16,
  BUILDING_POLICIES,
  BUILDING_UPGRADE_TIERS,
  BUILDINGS,
  CHALLENGES_ALL,
  FISCAL_COMMIT_BASE_COST,
  FISCAL_COMMIT_CD_MS,
  GOVS,
  GX_GOV_BUILDINGS,
  GX_PROJECT_TYPES,
  GX_ROADS,
  LEGACY_BUILDING_MIGRATION_MAP,
  LEGACY_RANK_V2_MAP,
  MAX_BUILDING_LEVEL,
  MAX_CONSTRUCTION_QUEUE,
  MAX_CONSTRUCTION_QUEUE_CAP,
  MAX_RANK,
  MAX_UPGRADE_QUEUE,
  MIN_RANK,
  NATIONAL_DECISIONS,
  NATIONAL_POLICIES,
  POLICY_CATEGORY_CD_MS,
  POLICY_PRESETS,
  QUEUE_SUBSCRIPTIONS,
  RANKS,
  STICKERS,
  SUBSCRIPTIONS,
  TECH_TREE,
  TZ,
  WORLD_EVENTS,
  EV_LEN_MS,
  EV_SLOT_MS,
  getBuildingLevelMultiplier,
} from './constants.js';
import { getDiamondAssetBonuses } from './cosmetics.js';
import {
  computeMegaProjectMaintPerSec,
  computeNationalStability,
  computeResourceEcosystem,
  computeWorkforceMetrics,
  getActiveDynamicEvent,
  getBondLimits,
  getDiplomacyBonuses,
} from './ecosystem16.js';
import { computeCitizenEconomyModifiers } from './citizenEconomy.js';
import {
  MAX_CLOUD_CASH,
  clampCurrency,
  safeFinite,
  softCapMultiplier,
} from './numberSafety.js';
import type {
  BoosterDef,
  BoosterId,
  BuildingDef,
  BuildingPolicyDef,
  BuildingPolicyId,
  ConstructionSlot,
  EconomicCyclePhase,
  EconomySnapshot,
  ExcludeAllBuildingCategory,
  GameState,
  LocalMegaProjectSlot,
  MacroEconomyState,
  NationalDecisionDef,
  PolicyCategoryId,
  ProjectType,
  QueueSubscriptionDef,
  RankDef,
  ResourceId,
  UpgradeHistoryEntry,
  UpgradeQueueSlot,
} from './types.js';

// Pre-indexed O(1) lookup tables for static catalogs
const BUILDINGS_BY_ID = new Map(BUILDINGS.map((b) => [b.id, b] as const));
const TECH_BY_ID = new Map(TECH_TREE.map((t) => [t.id, t] as const));
const BUILDING_POLICIES_BY_ID = new Map(BUILDING_POLICIES.map((p) => [p.id, p] as const));
const BOOSTERS_BY_ID = new Map(BOOSTERS.map((b) => [b.id, b] as const));
const SUBSCRIPTIONS_BY_ID = new Map(SUBSCRIPTIONS.map((s) => [s.id, s] as const));
const QUEUE_SUBSCRIPTIONS_BY_ID = new Map(QUEUE_SUBSCRIPTIONS.map((q) => [q.id, q] as const));
const STICKERS_BY_ID = new Map(STICKERS.map((s) => [s.id, s] as const));
const NATIONAL_POLICIES_BY_ID = new Map(NATIONAL_POLICIES.map((p) => [p.id, p] as const));
const NATIONAL_DECISIONS_BY_ID = new Map(NATIONAL_DECISIONS.map((d) => [d.id, d] as const));
const CHALLENGES_BY_ID = new Map(CHALLENGES_ALL.map((c) => [c.id, c] as const));
const GOVS_BY_ID = new Map(GOVS.map((g) => [g.id, g] as const));
const POLICY_PRESETS_BY_ID = new Map(POLICY_PRESETS.map((p) => [p.id, p] as const));

export const LEGACY_PROVINCE_MIGRATED_KEY = '__prov_migrated_v1';
export const RANK_V2_MIGRATION_KEY = 'rankV2';
export const POLICY_COOLDOWN_PREFIX = 'pc_';
export const FISCAL_COOLDOWN_KEY = 'pc_fiscal';
export const QUEUE_FINISH_PREFIX = 'cq_';
export const QUEUE_QTY_PREFIX = 'cb_';
export const BOOSTER_ACTIVE_PREFIX = 'ba_';
export const BOOSTER_DAILY_PREFIX = 'bc_';
export { MAX_UPGRADE_QUEUE };
export const MAX_CONCURRENT_LOCAL_PROJECTS = 2;

export const POLICY_BOUNDS: Record<string, [number, number]> = {
  tax: [5, 45],
  fuel: [0, 50],
  carbon: [0, 30],
  luxury: [0, 25],
  corp: [0, 30],
  gst: [0, 25],
  prop: [0, 15],
  duty: [0, 30],
  tourism: [0, 20],
  digital: [0, 20],
  wealth: [0, 20],
  wel: [0, 50],
  edu: [0, 30],
  rd: [0, 25],
  green: [0, 25],
  transitSub: [0, 25],
};

const KARACHI_YMD_COMPACT = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function karachiDateInt(ms = Date.now()): number {
  const safe = Number.isFinite(ms) ? ms : Date.now();
  const str = KARACHI_YMD_COMPACT.format(new Date(safe)).replace(/-/g, '');
  return Math.max(20200101, Math.min(20991231, Number(str) || 20260101));
}

export function totalBuildings(s: GameState): number {
  return Object.values(s.b || {}).reduce((acc, v) => acc + (Number(v) || 0), 0);
}

export function gxLevelMult(s: GameState, id: string): number {
  const l = Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.floor(Number(s.gx?.lvl?.[id]) || 1)));
  return getBuildingLevelMultiplier(l);
}

export function gxAverageCondition(
  s: GameState,
  list: Array<[string, string, string, number]>,
): number {
  const cond = s.gx?.cond || {};
  let total = 0;
  for (const item of list) {
    total += cond[item[0]] == null ? 100 : cond[item[0]];
  }
  return total / list.length;
}

export function gxMultiplier(s: GameState): number {
  const b = gxAverageCondition(s, GX_GOV_BUILDINGS);
  const r = gxAverageCondition(s, GX_ROADS);
  const pb = s.gx?.pb || 0;
  const blk = s.gx?.blk || 0;
  return (b >= 60 ? 1 : 0.88 + (0.12 * b) / 60) * (0.92 + (0.08 * r) / 100) * (1 + pb) * (blk > 0 ? 0.85 : 1);
}

export function gxHappinessMod(s: GameState): number {
  const b = gxAverageCondition(s, GX_GOV_BUILDINGS);
  const r = gxAverageCondition(s, GX_ROADS);
  const ph = s.gx?.ph || 0;
  return ph - (Math.max(0, 60 - b) / 60) * 10 - (Math.max(0, 50 - r) / 50) * 3;
}

export function getGovDefinition(s: GameState) {
  return GOVS_BY_ID.get(s.gov) || GOVS[0];
}

export function currentWorldEvent(nowMs: number) {
  const slot = Math.floor(nowMs / EV_SLOT_MS);
  const hash = Math.imul(slot, 2654435761) >>> 0;
  if (hash % 2 !== 0) return null;
  const start = slot * EV_SLOT_MS;
  if (nowMs - start >= EV_LEN_MS) return null;
  return {
    ev: WORLD_EVENTS[(hash >>> 3) % WORLD_EVENTS.length],
    left: EV_LEN_MS - (nowMs - start),
  };
}

export function stickerUniqueCount(s: GameState): number {
  const st = s.stk || {};
  let count = 0;
  for (const [k, v] of Object.entries(st)) {
    if (v > 0 && STICKERS_BY_ID.has(k)) count += 1;
  }
  return count;
}

export function stickerBonus(s: GameState): number {
  // Medium-difficulty diminishing bonus across 70 stickers (caps at +28%)
  const uniq = stickerUniqueCount(s);
  return Math.min(0.28, uniq * 0.004);
}

export function getTechLevel(s: GameState, techId: string): number {
  const lvlRaw = Number(s.techLvls?.[techId]);
  if (Number.isFinite(lvlRaw) && lvlRaw > 0) return Math.floor(lvlRaw);
  return s.tech && (s.tech[techId] || 0) > 0 ? 1 : 0;
}

export function hasTech(s: GameState, techId: string): boolean {
  return getTechLevel(s, techId) > 0;
}

export function techCount(s: GameState): number {
  let count = 0;
  for (const t of TECH_TREE) {
    if (getTechLevel(s, t.id) > 0) count += 1;
  }
  return count;
}

export function getActiveSubscription(s: GameState, nowMs = Date.now()) {
  const sub = s.sub;
  if (!sub?.tier || !sub.exp || sub.exp <= nowMs) return null;
  const def = SUBSCRIPTIONS_BY_ID.get(sub.tier);
  if (!def) return null;
  return {
    def,
    startedAt: Math.max(0, sub.exp - def.durMs),
    exp: sub.exp,
    leftMs: Math.max(0, sub.exp - nowMs),
    lastClaimDay: sub.lastClaimDay || '',
  };
}

export function getActiveQueueSubscription(s: GameState, nowMs = Date.now()) {
  const qSub = s.queueSub;
  if (!qSub?.tier || !qSub.exp || qSub.exp <= nowMs) return null;
  const def = QUEUE_SUBSCRIPTIONS_BY_ID.get(qSub.tier);
  if (!def) return null;
  return {
    def,
    slotsBonus: def.slotsBonus,
    startedAt: Math.max(0, qSub.exp - def.durMs),
    exp: qSub.exp,
    leftMs: Math.max(0, qSub.exp - nowMs),
  };
}

export function getMaxConstructionQueueSlots(s: GameState, nowMs = Date.now()): number {
  const active = getActiveQueueSubscription(s, nowMs);
  return Math.min(MAX_CONSTRUCTION_QUEUE_CAP, MAX_CONSTRUCTION_QUEUE + (active?.slotsBonus || 0));
}

export function canBuyQueueSubscription(
  s: GameState,
  qDef: QueueSubscriptionDef,
  nowMs = Date.now(),
): { ok: boolean; reason?: string; shortfall?: number; required?: number; available?: number } {
  const active = getActiveQueueSubscription(s, nowMs);
  if (active && active.slotsBonus >= qDef.slotsBonus) {
    return {
      ok: false,
      reason: `${active.def.n} (+${active.slotsBonus} slots) is already active`,
    };
  }
  const safeGems = Number.isFinite(s.gems) ? Math.max(0, Math.floor(s.gems)) : 0;
  if (!Number.isFinite(s.gems) || qDef.cost <= 0 || safeGems < qDef.cost) {
    return {
      ok: false,
      reason: `Not enough Diamonds (need ${qDef.cost}, have ${safeGems})`,
      shortfall: Math.max(0, qDef.cost - safeGems),
      required: qDef.cost,
      available: safeGems,
    };
  }
  return { ok: true, required: qDef.cost, available: safeGems };
}

export function applyBuyQueueSubscription(
  s: GameState,
  qDef: QueueSubscriptionDef,
  nowMs = Date.now(),
): { ok: boolean; state: GameState; paidDiamonds?: number; startAt?: number; exp?: number; reason?: string } {
  const check = canBuyQueueSubscription(s, qDef, nowMs);
  if (!check.ok) return { ok: false, state: s, reason: check.reason };
  const safeGems = Number.isFinite(s.gems) ? Math.max(0, Math.floor(s.gems)) : 0;
  if (safeGems < qDef.cost) {
    return {
      ok: false,
      state: s,
      reason: `Not enough Diamonds (need ${qDef.cost}, have ${safeGems})`,
    };
  }
  const startAt = Math.max(0, Math.floor(nowMs));
  const exp = startAt + qDef.durMs;
  const stamp = new Date(startAt).toISOString().slice(5, 16).replace('T', ' ');
  const existingLog = Array.isArray(s.gx?.log) ? s.gx.log : [];
  const txEntry = `Queue Pass: ${qDef.n} (+${qDef.slotsBonus} slots) · −${qDef.cost} Diamonds · ${stamp}`.slice(0, 120);

  return {
    ok: true,
    paidDiamonds: qDef.cost,
    startAt,
    exp,
    state: {
      ...s,
      gems: Math.max(0, safeGems - qDef.cost),
      gx: {
        ...s.gx,
        log: [txEntry, ...existingLog].slice(0, 8),
      },
      queueSub: {
        tier: qDef.id,
        exp,
        slotsBonus: qDef.slotsBonus,
      },
    },
  };
}

export function getTechMaintReduction(s: GameState): number {
  let pct = 0;
  for (const t of TECH_TREE) {
    const lvl = getTechLevel(s, t.id);
    if (t.maintReductionPct && lvl > 0) pct += t.maintReductionPct * lvl;
  }
  return Math.min(0.34, pct / 100);
}

export function getTechEnergyBonus(s: GameState): number {
  let pct = 0;
  for (const t of TECH_TREE) {
    const lvl = getTechLevel(s, t.id);
    if (t.energyBonusPct && lvl > 0) pct += t.energyBonusPct * lvl;
  }
  return Math.min(0.6, pct / 100);
}

export function getTechHapBonus(s: GameState): number {
  let hap = 0;
  for (const t of TECH_TREE) {
    const lvl = getTechLevel(s, t.id);
    if (t.hapBonus && lvl > 0) hap += t.hapBonus * lvl;
  }
  return Math.min(24, hap);
}

export function getTechTradeBonus(s: GameState): number {
  let pct = 0;
  for (const t of TECH_TREE) {
    const lvl = getTechLevel(s, t.id);
    if (t.tradeBonusPct && lvl > 0) pct += t.tradeBonusPct * lvl;
  }
  return Math.min(0.42, pct / 100);
}

export function getTechBuildSpeedBonus(s: GameState): number {
  let pct = 0;
  for (const t of TECH_TREE) {
    const lvl = getTechLevel(s, t.id);
    if (t.buildSpeedPct && lvl > 0) pct += t.buildSpeedPct * lvl;
  }
  return Math.min(0.65, pct / 100);
}

export function getTechResearchSpeedBonus(s: GameState): number {
  let pct = 0;
  for (const t of TECH_TREE) {
    const lvl = getTechLevel(s, t.id);
    if (t.researchSpeedPct && lvl > 0) pct += t.researchSpeedPct * lvl;
  }
  return Math.min(0.7, pct / 100);
}

export function getDevelopmentDiscount(s: GameState, nowMs = Date.now()): number {
  const active = getActiveSubscription(s, nowMs);
  const subDisc = active ? active.def.discountRate : 0;
  const techDisc = hasTech(s, 'civil_corps') ? 0.05 : 0;
  const policyDisc = getPolicyStance(s, 'p_hou') === 2 ? 0.04 : 0;
  return Math.min(0.35, subDisc + techDisc + policyDisc);
}

// ---------- National Policy System (20 categories, 3 stances each, 5-min cooldown) ----------

export function policyCooldownKey(catId: PolicyCategoryId): string {
  return `${POLICY_COOLDOWN_PREFIX}${catId.replace(/^p_/, '')}`;
}

export function getPolicyStance(s: GameState, catId: PolicyCategoryId): 0 | 1 | 2 {
  const rawPol = Math.floor(Number(s.pol?.[catId]) || 0);
  if (rawPol === 1 || rawPol === 2) return rawPol;
  const rawLegacy = Math.floor(Number(s.tech?.[catId]) || 0);
  if (rawLegacy === 1 || rawLegacy === 2) return rawLegacy;
  return 0;
}

export function getPolicyCooldownLeftMs(
  s: GameState,
  catId: PolicyCategoryId,
  nowMs = Date.now(),
): number {
  const key = policyCooldownKey(catId);
  const until = Number(s.milestones?.[key] ?? s.decisionsCd?.[key] ?? 0);
  return Math.max(0, Math.floor(until - nowMs));
}

export function canChangePolicyStance(
  s: GameState,
  catId: PolicyCategoryId,
  stance: 0 | 1 | 2,
  nowMs = Date.now(),
): { ok: boolean; reason?: string; cost: number; cooldownLeftMs: number } {
  const cat = NATIONAL_POLICIES_BY_ID.get(catId);
  if (!cat) return { ok: false, reason: 'Unknown policy category', cost: 0, cooldownLeftMs: 0 };
  const cur = getPolicyStance(s, catId);
  if (cur === stance) return { ok: false, reason: 'Already active', cost: 0, cooldownLeftMs: 0 };
  const cooldownLeftMs = getPolicyCooldownLeftMs(s, catId, nowMs);
  if (cooldownLeftMs > 0) {
    return {
      ok: false,
      reason: `Cooldown: ${Math.ceil(cooldownLeftMs / 1000)}s remaining`,
      cost: cat.options[stance].cost,
      cooldownLeftMs,
    };
  }
  const opt = cat.options[stance];
  const cost = Math.max(0, opt.cost);
  if (!Number.isFinite(s.cash) || s.cash < cost) {
    return { ok: false, reason: 'Not enough Coins', cost, cooldownLeftMs: 0 };
  }
  return { ok: true, cost, cooldownLeftMs: 0 };
}

const LEGACY_POLICY_SET = new Set<string>([
  'p_tax', 'p_ind', 'p_agr', 'p_edu', 'p_hlth', 'p_emp', 'p_trd', 'p_nrg', 'p_inf',
]);

export function applyChangePolicyStance(
  s: GameState,
  catId: PolicyCategoryId,
  stance: 0 | 1 | 2,
  nowMs = Date.now(),
): { ok: boolean; state: GameState; cost: number; label?: string; reason?: string } {
  const check = canChangePolicyStance(s, catId, stance, nowMs);
  if (!check.ok) return { ok: false, state: s, cost: check.cost, reason: check.reason };
  const cat = NATIONAL_POLICIES_BY_ID.get(catId)!;
  const opt = cat.options[stance];

  const nextPol: Record<string, 0 | 1 | 2> = { ...(s.pol || {}) };
  const nextTech = { ...(s.tech || {}) };

  if (stance === 0) {
    delete nextPol[catId];
    delete nextTech[catId];
  } else {
    nextPol[catId] = stance;
    if (LEGACY_POLICY_SET.has(catId)) {
      nextTech[catId] = stance;
    } else {
      delete nextTech[catId];
    }
  }

  const cdKey = policyCooldownKey(catId);
  const cdUntil = Math.floor(nowMs + POLICY_CATEGORY_CD_MS);
  const nextMilestones = { ...(s.milestones || {}) };
  const nextDecisionsCd = { ...(s.decisionsCd || {}) };
  if (LEGACY_POLICY_SET.has(catId)) {
    nextMilestones[cdKey] = cdUntil;
  } else {
    nextDecisionsCd[cdKey] = cdUntil;
  }

  const safeCash = Number.isFinite(s.cash) ? Math.max(0, s.cash) : 0;
  return {
    ok: true,
    cost: check.cost,
    label: opt.label,
    state: {
      ...s,
      cash: Math.max(0, safeCash - check.cost),
      pol: nextPol,
      tech: nextTech,
      milestones: nextMilestones,
      decisionsCd: nextDecisionsCd,
    },
  };
}

// ---------- Draft & Commit Fiscal Reform ----------

export function getFiscalCommitCost(s: GameState): number {
  const bCount = totalBuildings(s);
  return Math.max(FISCAL_COMMIT_BASE_COST, Math.floor(FISCAL_COMMIT_BASE_COST * (1 + bCount * 0.2)));
}

export function getFiscalCooldownLeftMs(s: GameState, nowMs = Date.now()): number {
  const until = Number(s.milestones?.[FISCAL_COOLDOWN_KEY] || 0);
  return Math.max(0, Math.floor(until - nowMs));
}

export function hasFiscalDraftChanges(
  s: GameState,
  draft: Partial<Record<keyof GameState, number>>,
): boolean {
  for (const [k, bounds] of Object.entries(POLICY_BOUNDS)) {
    const curVal = Math.round(Number((s as unknown as Record<string, number>)[k]) || 0);
    const rawDraft = draft[k as keyof GameState];
    if (typeof rawDraft !== 'number' || !Number.isFinite(rawDraft)) continue;
    const clamped = Math.round(Math.max(bounds[0], Math.min(bounds[1], rawDraft)));
    if (clamped !== curVal) return true;
  }
  return false;
}

export function canCommitFiscalReform(
  s: GameState,
  draft: Partial<Record<keyof GameState, number>>,
  nowMs = Date.now(),
): { ok: boolean; reason?: string; cost: number; cooldownLeftMs: number } {
  const cost = getFiscalCommitCost(s);
  if (!hasFiscalDraftChanges(s, draft)) {
    return { ok: false, reason: 'No pending tax/spending changes', cost, cooldownLeftMs: 0 };
  }
  const cdLeft = getFiscalCooldownLeftMs(s, nowMs);
  if (cdLeft > 0) {
    return {
      ok: false,
      reason: `Fiscal reform cooldown: ${Math.ceil(cdLeft / 1000)}s`,
      cost,
      cooldownLeftMs: cdLeft,
    };
  }
  if (!Number.isFinite(s.cash) || s.cash < cost) {
    return { ok: false, reason: `Need ₨ ${Math.floor(cost).toLocaleString('en-US')} to enact reform`, cost, cooldownLeftMs: 0 };
  }
  return { ok: true, cost, cooldownLeftMs: 0 };
}

export function applyCommitFiscalReform(
  s: GameState,
  draft: Partial<Record<keyof GameState, number>>,
  nowMs = Date.now(),
): { ok: boolean; state: GameState; cost: number; reason?: string } {
  const check = canCommitFiscalReform(s, draft, nowMs);
  if (!check.ok) return { ok: false, state: s, cost: check.cost, reason: check.reason };
  const next: GameState = {
    ...s,
    cash: Math.max(0, s.cash - check.cost),
    milestones: {
      ...(s.milestones || {}),
      [FISCAL_COOLDOWN_KEY]: Math.floor(nowMs + FISCAL_COMMIT_CD_MS),
    },
  };
  for (const [k, bounds] of Object.entries(POLICY_BOUNDS)) {
    const rawDraft = draft[k as keyof GameState];
    if (typeof rawDraft === 'number' && Number.isFinite(rawDraft)) {
      (next as unknown as Record<string, number>)[k] = Math.round(
        Math.max(bounds[0], Math.min(bounds[1], rawDraft)),
      );
    }
  }
  return { ok: true, state: next, cost: check.cost };
}

export function extractFiscalDraft(s: GameState): Record<string, number> {
  const out: Record<string, number> = {};
  for (const k of Object.keys(POLICY_BOUNDS)) {
    out[k] = Number((s as unknown as Record<string, number>)[k]) || 0;
  }
  return out;
}

export function presetToFiscalDraft(
  baseDraft: Record<string, number>,
  presetId: 'balanced' | 'revenue' | 'welfare',
): Record<string, number> {
  const preset = POLICY_PRESETS_BY_ID.get(presetId);
  if (!preset) return baseDraft;
  const next = { ...baseDraft };
  for (const [k, rawVal] of Object.entries(preset.values)) {
    const bounds = POLICY_BOUNDS[k];
    if (bounds && typeof rawVal === 'number') {
      next[k] = Math.round(Math.max(bounds[0], Math.min(bounds[1], rawVal)));
    }
  }
  return next;
}

// ---------- Boosters V2 ----------

export function boosterActiveKey(id: BoosterId): string {
  return `${BOOSTER_ACTIVE_PREFIX}${id}`;
}

export function boosterDailyKey(id: BoosterId): string {
  return `${BOOSTER_DAILY_PREFIX}${id}`;
}

export function getBoosterActivationInfo(
  s: GameState,
  boosterId: BoosterId,
  nowMs = Date.now(),
): {
  active: boolean;
  activeLeftSec: number;
  cooldownLeftSec: number;
  usedToday: number;
  dailyLimit: number;
} {
  const def = BOOSTERS_BY_ID.get(boosterId);
  if (!def) {
    return { active: false, activeLeftSec: 0, cooldownLeftSec: 0, usedToday: 0, dailyLimit: 1 };
  }
  const rawCd = s.boosterCd || {};
  const activatedAt = Number(rawCd[boosterActiveKey(boosterId)] || rawCd[boosterId] || 0);
  const activeEnd = def.dur > 0 && activatedAt > 0 ? activatedAt + def.dur * 1000 : 0;
  const cdEnd = activatedAt > 0 ? activatedAt + def.cd * 1000 : 0;
  const activeLeftSec = activeEnd > nowMs ? Math.ceil((activeEnd - nowMs) / 1000) : 0;
  const cooldownLeftSec = cdEnd > nowMs ? Math.ceil((cdEnd - nowMs) / 1000) : 0;

  const isTaxActive = boosterId === 'tax_boost' && Boolean(s.activeFx?.taxSurge);

  const todayInt = karachiDateInt(nowMs);
  const packedDaily = Math.floor(Number(rawCd[boosterDailyKey(boosterId)] || 0));
  const storedDate = Math.floor(packedDaily / 100);
  const storedCount = packedDaily % 100;
  const usedToday = storedDate === todayInt ? Math.max(0, storedCount) : 0;

  return {
    active: activeLeftSec > 0 || isTaxActive,
    activeLeftSec,
    cooldownLeftSec,
    usedToday,
    dailyLimit: def.dailyLimit,
  };
}

export function isBoosterActive(s: GameState, boosterId: BoosterId, nowMs = Date.now()): boolean {
  return getBoosterActivationInfo(s, boosterId, nowMs).active;
}

export function getActiveShopIncomeBooster(s: GameState, nowMs = Date.now()) {
  const fx = s.activeFx || {};
  if (fx.incomeBoostEnd && fx.incomeBoostEnd > nowMs && fx.incomeBoostMult && fx.incomeBoostMult > 1) {
    return {
      active: true,
      id: fx.incomeBoostId || '',
      mult: Math.min(1.6, fx.incomeBoostMult),
      leftSec: Math.ceil((fx.incomeBoostEnd - nowMs) / 1000),
    };
  }
  return { active: false, id: '', mult: 1, leftSec: 0 };
}

export function halveRemainingConstructionTimers(s: GameState, nowMs = Date.now()): Record<string, number> {
  const nextMilestones = { ...(s.milestones || {}) };
  for (const [k, rawVal] of Object.entries(nextMilestones)) {
    if (!k.startsWith(QUEUE_FINISH_PREFIX)) continue;
    const finishAt = Number(rawVal);
    if (Number.isFinite(finishAt) && finishAt > nowMs) {
      const rem = finishAt - nowMs;
      nextMilestones[k] = Math.floor(nowMs + Math.max(1000, rem * 0.5));
    }
  }
  return nextMilestones;
}

export function canBuyBoosterV2(
  s: GameState,
  booster: BoosterDef,
  nowMs = Date.now(),
): { ok: boolean; reason?: string; cooldownLeftSec: number; usedToday: number; dailyLimit: number } {
  const info = getBoosterActivationInfo(s, booster.id, nowMs);
  if (info.usedToday >= booster.dailyLimit) {
    return {
      ok: false,
      reason: `Daily limit reached (${info.usedToday}/${booster.dailyLimit})`,
      cooldownLeftSec: info.cooldownLeftSec,
      usedToday: info.usedToday,
      dailyLimit: booster.dailyLimit,
    };
  }
  if (info.cooldownLeftSec > 0) {
    return {
      ok: false,
      reason: `Cooldown: ${info.cooldownLeftSec}s`,
      cooldownLeftSec: info.cooldownLeftSec,
      usedToday: info.usedToday,
      dailyLimit: booster.dailyLimit,
    };
  }
  if (booster.isIncomeBoost && getActiveShopIncomeBooster(s, nowMs).active) {
    return {
      ok: false,
      reason: 'Another income booster is already active',
      cooldownLeftSec: 0,
      usedToday: info.usedToday,
      dailyLimit: booster.dailyLimit,
    };
  }
  if (booster.id === 'tax_boost' && s.activeFx?.taxSurge) {
    return {
      ok: false,
      reason: 'Tax Collection Boost is already primed',
      cooldownLeftSec: 0,
      usedToday: info.usedToday,
      dailyLimit: booster.dailyLimit,
    };
  }
  if (!Number.isFinite(s.cash) || booster.cost <= 0 || s.cash < booster.cost) {
    return {
      ok: false,
      reason: 'Not enough Coins',
      cooldownLeftSec: 0,
      usedToday: info.usedToday,
      dailyLimit: booster.dailyLimit,
    };
  }
  return {
    ok: true,
    cooldownLeftSec: 0,
    usedToday: info.usedToday,
    dailyLimit: booster.dailyLimit,
  };
}

export function applyBuyBoosterV2(
  s: GameState,
  booster: BoosterDef,
  nowMs = Date.now(),
): { ok: boolean; state: GameState; reason?: string } {
  const check = canBuyBoosterV2(s, booster, nowMs);
  if (!check.ok) return { ok: false, state: s, reason: check.reason };

  const todayInt = karachiDateInt(nowMs);
  const nextCount = Math.min(99, check.usedToday + 1);
  const nextCd = {
    ...(s.boosterCd || {}),
    [boosterActiveKey(booster.id)]: Math.floor(nowMs),
    [boosterDailyKey(booster.id)]: todayInt * 100 + nextCount,
  };

  let nextMilestones = s.milestones || {};
  let nextHap = s.hap;
  const nextFx = { ...(s.activeFx || {}) };

  if (booster.id === 'income_boost') {
    nextFx.incomeBoostEnd = Math.floor(nowMs + booster.dur * 1000);
    nextFx.incomeBoostMult = 1.35;
    nextFx.incomeBoostId = booster.id;
  } else if (booster.id === 'growth_boost') {
    nextFx.incomeBoostEnd = Math.floor(nowMs + booster.dur * 1000);
    nextFx.incomeBoostMult = 1.6;
    nextFx.incomeBoostId = booster.id;
  } else if (booster.id === 'tax_boost') {
    nextFx.taxSurge = 1;
  } else if (booster.id === 'build_speed_boost') {
    nextMilestones = halveRemainingConstructionTimers(s, nowMs);
  } else if (booster.id === 'emp_boost') {
    nextHap = Math.min(100, Math.max(0, (s.hap || 60) + 8));
  }

  return {
    ok: true,
    state: {
      ...s,
      cash: Math.max(0, s.cash - booster.cost),
      hap: nextHap,
      boosterCd: nextCd,
      activeFx: nextFx,
      milestones: nextMilestones,
    },
  };
}

// ---------- National Building Construction Queue & Speed ----------

export function getBuildSpeedMultiplier(s: GameState, nowMs = Date.now()): number {
  let mult = 1 + getTechBuildSpeedBonus(s);
  if (isBoosterActive(s, 'build_speed_boost', nowMs)) {
    mult *= 2.0;
  }
  const pInf = getPolicyStance(s, 'p_inf');
  if (pInf === 1) mult += 0.25;
  else if (pInf === 2) mult -= 0.1;
  if (getPolicyStance(s, 'p_urb') === 1) mult += 0.1;
  if (getPolicyStance(s, 'p_hou') === 2) mult += 0.15;
  if (getPolicyStance(s, 'p_tou') === 2) mult -= 0.04;
  return Math.max(0.5, mult);
}

export function buildingCost(def: BuildingDef, level: number, discountRate = 0): number {
  const scale = def.costScale || 1.22;
  const raw = def.cost * Math.pow(scale, Math.max(0, level));
  const clampedDisc = Math.max(0, Math.min(0.45, discountRate));
  return Math.max(1, Math.ceil(raw * (1 - clampedDisc)));
}

export function bulkBuildingCost(
  def: BuildingDef,
  startCount: number,
  qty: number,
  discountRate = 0,
): number {
  if (!Number.isFinite(qty) || qty < 1 || !Number.isFinite(startCount) || startCount < 0) {
    return Number.MAX_SAFE_INTEGER;
  }
  const safeStart = Math.max(0, Math.floor(startCount));
  const count = Math.max(1, Math.min(50, Math.floor(qty)));
  const safeDisc = Number.isFinite(discountRate) ? discountRate : 0;
  let total = 0;
  for (let i = 0; i < count; i++) {
    total += buildingCost(def, safeStart + i, safeDisc);
  }
  return total;
}

export function getConstructionQueue(s: GameState, nowMs = Date.now()): ConstructionSlot[] {
  const ms = s.milestones || {};
  const out: ConstructionSlot[] = [];
  const speed = getBuildSpeedMultiplier(s, nowMs);
  for (const [k, rawFinish] of Object.entries(ms)) {
    if (!k.startsWith(QUEUE_FINISH_PREFIX)) continue;
    const buildingId = k.slice(QUEUE_FINISH_PREFIX.length);
    const def = BUILDINGS_BY_ID.get(buildingId);
    if (!def) continue;
    const finishAt = Math.floor(Number(rawFinish) || 0);
    if (finishAt <= 0) continue;
    const qty = Math.max(1, Math.min(50, Math.floor(Number(ms[`${QUEUE_QTY_PREFIX}${buildingId}`]) || 1)));
    const totalSec = Math.max(1, Math.ceil((def.buildSec * (1 + (qty - 1) * 0.4)) / speed));
    out.push({ buildingId, qty, finishAt, totalSec });
  }
  return out.sort((a, b) => a.finishAt - b.finishAt);
}

export function canStartBuildingConstruction(
  s: GameState,
  id: string,
  qty: 1 | 5,
  nowMs = Date.now(),
): { ok: boolean; reason?: string; cost: number; durationSec: number } {
  const def = BUILDINGS_BY_ID.get(id);
  if (!def) return { ok: false, reason: 'Unknown building', cost: 0, durationSec: 0 };
  if (!Number.isFinite(qty) || Math.floor(qty) !== qty || qty < 1 || qty > 50) {
    return { ok: false, reason: 'Invalid quantity', cost: 0, durationSec: 0 };
  }

  const currentRank = Math.max(MIN_RANK, Math.floor(Number(s.rank) || MIN_RANK));
  if (currentRank < def.reqRank) {
    const reqRankDef = RANKS[def.reqRank] || RANKS[MIN_RANK];
    return {
      ok: false,
      reason: `Requires Rank ${def.reqRank} (${reqRankDef.n})`,
      cost: 0,
      durationSec: 0,
    };
  }

  const ownedTotal = totalBuildings(s);
  const reqB = def.reqBuildings || 0;
  if (ownedTotal < reqB) {
    return {
      ok: false,
      reason: `Requires ${reqB} total buildings (${ownedTotal}/${reqB})`,
      cost: 0,
      durationSec: 0,
    };
  }

  if (def.reqTech && !hasTech(s, def.reqTech)) {
    const techDef = TECH_BY_ID.get(def.reqTech);
    return {
      ok: false,
      reason: `Requires ${techDef?.n || def.reqTech} research`,
      cost: 0,
      durationSec: 0,
    };
  }

  const count = s.b?.[id] || 0;
  if (count >= 10_000) {
    return { ok: false, reason: 'Max building count reached', cost: 0, durationSec: 0 };
  }

  const queue = getConstructionQueue(s, nowMs);
  const maxQueueSlots = getMaxConstructionQueueSlots(s, nowMs);
  if (def.buildSec > 0) {
    if (queue.some((q) => q.buildingId === id)) {
      return { ok: false, reason: 'Already under construction', cost: 0, durationSec: 0 };
    }
    if (queue.length >= maxQueueSlots) {
      return { ok: false, reason: `Construction queue full (${queue.length}/${maxQueueSlots})`, cost: 0, durationSec: 0 };
    }
  }

  const clampedQty = Math.min(qty, 10_000 - count);
  const cost = bulkBuildingCost(def, count, clampedQty, getDevelopmentDiscount(s, nowMs));
  const speed = getBuildSpeedMultiplier(s, nowMs);
  const durationSec = def.buildSec <= 0 ? 0 : Math.max(2, Math.ceil((def.buildSec * (1 + (clampedQty - 1) * 0.4)) / speed));

  if (!Number.isFinite(s.cash) || cost <= 0 || s.cash < cost) {
    return { ok: false, reason: 'Not enough Coins', cost, durationSec };
  }
  return { ok: true, cost, durationSec };
}

export function applyStartBuildingConstruction(
  s: GameState,
  id: string,
  qty: 1 | 5,
  nowMs = Date.now(),
): {
  ok: boolean;
  state: GameState;
  instant: boolean;
  newCount: number;
  cost: number;
  durationSec: number;
  reason?: string;
} {
  const check = canStartBuildingConstruction(s, id, qty, nowMs);
  if (!check.ok) {
    return {
      ok: false,
      state: s,
      instant: false,
      newCount: s.b?.[id] || 0,
      cost: check.cost,
      durationSec: check.durationSec,
      reason: check.reason,
    };
  }

  const def = BUILDINGS_BY_ID.get(id)!;
  const count = s.b?.[id] || 0;
  const clampedQty = Math.min(qty, 10_000 - count);
  const nextCash = Math.max(0, s.cash - check.cost);

  if (check.durationSec <= 0 || def.buildSec <= 0) {
    const newCount = count + clampedQty;
    return {
      ok: true,
      instant: true,
      newCount,
      cost: check.cost,
      durationSec: 0,
      state: {
        ...s,
        cash: nextCash,
        b: { ...s.b, [id]: newCount },
      },
    };
  }

  const finishAt = Math.floor(nowMs + check.durationSec * 1000);
  return {
    ok: true,
    instant: false,
    newCount: count,
    cost: check.cost,
    durationSec: check.durationSec,
    state: {
      ...s,
      cash: nextCash,
      milestones: {
        ...(s.milestones || {}),
        [`${QUEUE_FINISH_PREFIX}${id}`]: finishAt,
        [`${QUEUE_QTY_PREFIX}${id}`]: clampedQty,
      },
    },
  };
}

export function tickConstructionQueue(
  s: GameState,
  nowMs = Date.now(),
): { state: GameState; completed: Array<{ buildingId: string; qty: number; name: string }> } {
  const ms = s.milestones;
  if (!ms) return { state: s, completed: [] };

  let anyCompleted = false;
  const nextB = { ...(s.b || {}) };
  const nextMilestones = { ...ms };
  const completed: Array<{ buildingId: string; qty: number; name: string }> = [];

  for (const [k, rawFinish] of Object.entries(ms)) {
    if (!k.startsWith(QUEUE_FINISH_PREFIX)) continue;
    const buildingId = k.slice(QUEUE_FINISH_PREFIX.length);
    const finishAt = Number(rawFinish) || 0;
    const def = BUILDINGS_BY_ID.get(buildingId);
    if (!def) {
      delete nextMilestones[k];
      delete nextMilestones[`${QUEUE_QTY_PREFIX}${buildingId}`];
      anyCompleted = true;
      continue;
    }
    if (finishAt > 0 && finishAt <= nowMs) {
      const qty = Math.max(1, Math.min(50, Math.floor(Number(ms[`${QUEUE_QTY_PREFIX}${buildingId}`]) || 1)));
      const cur = nextB[buildingId] || 0;
      nextB[buildingId] = Math.min(10_000, cur + qty);
      delete nextMilestones[k];
      delete nextMilestones[`${QUEUE_QTY_PREFIX}${buildingId}`];
      completed.push({ buildingId, qty, name: def.n });
      anyCompleted = true;
    }
  }

  if (!anyCompleted) return { state: s, completed };
  return {
    state: {
      ...s,
      b: nextB,
      milestones: nextMilestones,
    },
    completed,
  };
}

// ---------- Building Upgrade System (Levels 1..50 with 5 progression tiers & diminishing returns) ----------

export function getBuildingUpgradeTier(lvl: number) {
  const safe = Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.floor(Number(lvl) || 1)));
  return (
    BUILDING_UPGRADE_TIERS.find((t) => safe >= t.minLvl && safe <= t.maxLvl) ||
    BUILDING_UPGRADE_TIERS[BUILDING_UPGRADE_TIERS.length - 1]
  );
}

export function getBuildingUpgradeCostAndDur(
  s: GameState,
  def: BuildingDef,
  curLevel: number,
  count: number,
  nowMs = Date.now(),
): { cost: number; durSec: number } {
  if (curLevel >= MAX_BUILDING_LEVEL || count < 1) return { cost: 0, durSec: 0 };
  const disc = getDevelopmentDiscount(s, nowMs);
  const countFactor = Math.max(1, Math.pow(count, 0.72));
  const lvlIdx = Math.max(0, Math.floor(curLevel) - 1);
  const rawCost = def.cost * countFactor * 0.48 * Math.pow(1.095, lvlIdx);
  const cost = Math.max(25, Math.ceil(rawCost * (1 - disc)));

  const speed = getBuildSpeedMultiplier(s, nowMs);
  const rawDur = 8 + lvlIdx * 4;
  const durSec = Math.max(3, Math.ceil(rawDur / speed));
  return { cost, durSec };
}

export interface BuildingLevelStats {
  level: number;
  incPerSec: number;
  maintPerSec: number;
  jobs: number;
  energy: number;
}

export interface BuildingUpgradeQuote {
  def: BuildingDef;
  count: number;
  curLevel: number;
  nextLevel: number;
  curMult: number;
  nextMult: number;
  isMax: boolean;
  tier: (typeof BUILDING_UPGRADE_TIERS)[number];
  cost: number;
  durSec: number;
  curStats: BuildingLevelStats;
  nextStats: BuildingLevelStats;
  deltas: {
    incDelta: number;
    maintDelta: number;
    jobsDelta: number;
    energyDelta: number;
  };
}

function statsForLevel(def: BuildingDef, count: number, lvl: number): BuildingLevelStats {
  const safeCount = Math.max(0, count);
  const safeLvl = Math.max(1, Math.min(MAX_BUILDING_LEVEL, lvl));
  const mult = getBuildingLevelMultiplier(safeLvl);
  const incPerSec = Number((def.inc * safeCount * mult).toFixed(2));
  const maintPerSec = Number((def.maint * safeCount * (1 + Math.pow(safeLvl - 1, 0.85) * 0.14)).toFixed(2));
  const jobs = Math.round(def.jobs * safeCount * (1 + (safeLvl - 1) * 0.04));
  const energy =
    def.energy >= 0
      ? Math.round(def.energy * safeCount * (1 + Math.pow(safeLvl - 1, 0.72) * 0.12))
      : -Math.round(Math.abs(def.energy) * safeCount * (1 + Math.pow(safeLvl - 1, 0.65) * 0.06));
  return { level: safeLvl, incPerSec, maintPerSec, jobs, energy };
}

export function getBuildingUpgradeQuote(
  s: GameState,
  buildingId: string,
  nowMs = Date.now(),
): BuildingUpgradeQuote | null {
  const def = BUILDINGS_BY_ID.get(buildingId);
  if (!def) return null;
  const count = Math.max(0, Math.floor(Number(s.b?.[buildingId]) || 0));
  const curLevel = Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.floor(Number(s.gx?.lvl?.[buildingId]) || 1)));
  const isMax = curLevel >= MAX_BUILDING_LEVEL;
  const nextLevel = isMax ? MAX_BUILDING_LEVEL : curLevel + 1;
  const tier = getBuildingUpgradeTier(nextLevel);
  const { cost, durSec } = isMax || count < 1 ? { cost: 0, durSec: 0 } : getBuildingUpgradeCostAndDur(s, def, curLevel, count, nowMs);
  const curStats = statsForLevel(def, Math.max(1, count), curLevel);
  const nextStats = statsForLevel(def, Math.max(1, count), nextLevel);
  const curMult = getBuildingLevelMultiplier(curLevel);
  const nextMult = getBuildingLevelMultiplier(nextLevel);
  return {
    def,
    count,
    curLevel,
    nextLevel,
    curMult,
    nextMult,
    isMax,
    tier,
    cost,
    durSec,
    curStats,
    nextStats,
    deltas: {
      incDelta: Number((nextStats.incPerSec - curStats.incPerSec).toFixed(2)),
      maintDelta: Number((nextStats.maintPerSec - curStats.maintPerSec).toFixed(2)),
      jobsDelta: nextStats.jobs - curStats.jobs,
      energyDelta: nextStats.energy - curStats.energy,
    },
  };
}

export function getUpgradeQueue(s: GameState): UpgradeQueueSlot[] {
  return Array.isArray(s.upgQueue) ? s.upgQueue : [];
}

export function canStartBuildingUpgrade(
  s: GameState,
  buildingId: string,
  nowMs = Date.now(),
): { ok: boolean; reason?: string; cost: number; durSec: number; targetLevel: number } {
  const quote = getBuildingUpgradeQuote(s, buildingId, nowMs);
  if (!quote) return { ok: false, reason: 'Unknown building', cost: 0, durSec: 0, targetLevel: 1 };
  if (quote.count < 1) {
    return { ok: false, reason: 'Construct at least 1 unit first', cost: 0, durSec: 0, targetLevel: quote.nextLevel };
  }
  if (quote.isMax) {
    return { ok: false, reason: `Max level (${MAX_BUILDING_LEVEL}) reached`, cost: 0, durSec: 0, targetLevel: MAX_BUILDING_LEVEL };
  }
  const queue = getUpgradeQueue(s);
  if (queue.some((q) => q.buildingId === buildingId)) {
    return { ok: false, reason: 'Upgrade already in progress', cost: quote.cost, durSec: quote.durSec, targetLevel: quote.nextLevel };
  }
  if (queue.length >= MAX_UPGRADE_QUEUE) {
    return { ok: false, reason: `Upgrade queue full (${MAX_UPGRADE_QUEUE}/${MAX_UPGRADE_QUEUE})`, cost: quote.cost, durSec: quote.durSec, targetLevel: quote.nextLevel };
  }
  if (!Number.isFinite(s.cash) || s.cash < quote.cost) {
    return { ok: false, reason: 'Not enough Coins', cost: quote.cost, durSec: quote.durSec, targetLevel: quote.nextLevel };
  }
  return { ok: true, cost: quote.cost, durSec: quote.durSec, targetLevel: quote.nextLevel };
}

export function applyStartBuildingUpgrade(
  s: GameState,
  buildingId: string,
  nowMs = Date.now(),
): { ok: boolean; state: GameState; cost: number; durSec: number; targetLevel: number; slot?: UpgradeQueueSlot; reason?: string } {
  const check = canStartBuildingUpgrade(s, buildingId, nowMs);
  if (!check.ok) {
    return { ok: false, state: s, cost: check.cost, durSec: check.durSec, targetLevel: check.targetLevel, reason: check.reason };
  }
  const slot: UpgradeQueueSlot = {
    buildingId,
    fromLevel: check.targetLevel - 1,
    toLevel: check.targetLevel,
    finishAt: Math.floor(nowMs + check.durSec * 1000),
    totalSec: check.durSec,
    costPaid: check.cost,
  };
  return {
    ok: true,
    cost: check.cost,
    durSec: check.durSec,
    targetLevel: check.targetLevel,
    slot,
    state: {
      ...s,
      cash: Math.max(0, s.cash - check.cost),
      upgQueue: [...getUpgradeQueue(s), slot],
    },
  };
}

export function tickUpgradeQueue(
  s: GameState,
  nowMs = Date.now(),
): { state: GameState; completed: Array<{ buildingId: string; name: string; toLevel: number }> } {
  const queue = getUpgradeQueue(s);
  if (queue.length === 0) return { state: s, completed: [] };

  const remaining: UpgradeQueueSlot[] = [];
  const nextLvl = { ...(s.gx?.lvl || {}) };
  const nextHist: UpgradeHistoryEntry[] = Array.isArray(s.upgHist) ? [...s.upgHist] : [];
  const completed: Array<{ buildingId: string; name: string; toLevel: number }> = [];
  let changed = false;

  for (const slot of queue) {
    const def = BUILDINGS_BY_ID.get(slot.buildingId);
    const ownedCount = Math.max(0, Math.floor(Number(s.b?.[slot.buildingId]) || 0));
    if (!def || ownedCount <= 0) {
      changed = true;
      continue;
    }
    if (slot.finishAt <= nowMs) {
      const cur = Math.max(1, Math.floor(Number(nextLvl[slot.buildingId]) || 1));
      const newLvl = Math.min(MAX_BUILDING_LEVEL, Math.max(cur + 1, slot.toLevel));
      nextLvl[slot.buildingId] = newLvl;
      nextHist.unshift({
        buildingId: slot.buildingId,
        name: def.n,
        fromLevel: cur,
        toLevel: newLvl,
        cost: slot.costPaid,
        atMs: Math.floor(slot.finishAt),
      });
      completed.push({ buildingId: slot.buildingId, name: def.n, toLevel: newLvl });
      changed = true;
    } else {
      remaining.push(slot);
    }
  }

  if (!changed) return { state: s, completed: [] };
  return {
    state: {
      ...s,
      gx: { ...s.gx, lvl: nextLvl },
      upgQueue: remaining,
      upgHist: nextHist.slice(0, 40),
    },
    completed,
  };
}

// ---------- Building Demolition ----------

export function getDemolishRefund(def: BuildingDef, qty = 1): number {
  if (!Number.isFinite(qty) || qty < 1 || !Number.isFinite(def.cost) || def.cost <= 0) {
    return 0;
  }
  const pct = Number.isFinite(def.demolishRefundPct) ? (def.demolishRefundPct as number) : 0.45;
  return Math.max(1, Math.floor(def.cost * pct * Math.floor(qty)));
}

export function canDemolishBuilding(
  s: GameState,
  id: string,
  qty = 1,
): { ok: boolean; reason?: string; refund: number } {
  const def = BUILDINGS_BY_ID.get(id);
  if (!def) return { ok: false, reason: 'Unknown building', refund: 0 };
  if (!Number.isFinite(qty) || qty < 1 || Math.floor(qty) !== qty) {
    return { ok: false, reason: 'Invalid demolish quantity', refund: 0 };
  }
  const count = Math.max(0, Math.floor(Number(s.b?.[id]) || 0));
  const clamped = Math.floor(qty);
  if (count < clamped) {
    return { ok: false, reason: 'Not enough owned buildings to demolish', refund: 0 };
  }
  return { ok: true, refund: getDemolishRefund(def, clamped) };
}

export function applyDemolishBuilding(
  s: GameState,
  id: string,
  qty = 1,
): { ok: boolean; state: GameState; refund: number; newCount: number; reason?: string } {
  const check = canDemolishBuilding(s, id, qty);
  if (!check.ok) {
    return { ok: false, state: s, refund: 0, newCount: s.b?.[id] || 0, reason: check.reason };
  }
  const cur = Math.max(0, Math.floor(Number(s.b?.[id]) || 0));
  const clamped = Math.floor(qty);
  const newCount = Math.max(0, cur - clamped);
  const nextB = { ...(s.b || {}), [id]: newCount };
  const nextPolicies = { ...(s.bPolicies || {}) };
  let nextUpgQueue = getUpgradeQueue(s);
  if (newCount === 0) {
    delete nextPolicies[id];
    nextUpgQueue = nextUpgQueue.filter((slot) => slot.buildingId !== id);
  }
  const safeCash = clampCurrency(s.cash, MAX_CLOUD_CASH, 0);
  return {
    ok: true,
    refund: check.refund,
    newCount,
    state: {
      ...s,
      cash: clampCurrency(safeCash + check.refund, MAX_CLOUD_CASH, 0),
      b: nextB,
      bPolicies: nextPolicies,
      upgQueue: nextUpgQueue,
    },
  };
}

// ---------- Per-Building Management Policies ----------

export function getBuildingPolicyDef(id?: BuildingPolicyId | string): BuildingPolicyDef {
  return (id ? BUILDING_POLICIES_BY_ID.get(id as BuildingPolicyId) : undefined) || BUILDING_POLICIES[0];
}

export function getActiveBuildingPolicyId(s: GameState, buildingId: string): BuildingPolicyId {
  const raw = s.bPolicies?.[buildingId];
  if (raw && BUILDING_POLICIES_BY_ID.has(raw)) return raw;
  return 'standard';
}

export function isBuildingPolicyAllowedFor(def: BuildingDef, policy: BuildingPolicyDef): boolean {
  return policy.categories.includes(def.cat);
}

export function canSetBuildingPolicy(
  s: GameState,
  buildingId: string,
  policyId: BuildingPolicyId,
): { ok: boolean; reason?: string; cost: number } {
  const def = BUILDINGS_BY_ID.get(buildingId);
  if (!def) return { ok: false, reason: 'Unknown building', cost: 0 };
  const owned = Math.max(0, Math.floor(Number(s.b?.[buildingId]) || 0));
  if (owned < 1) return { ok: false, reason: 'Build at least 1 unit first', cost: 0 };
  const pol = BUILDING_POLICIES_BY_ID.get(policyId);
  if (!pol) return { ok: false, reason: 'Unknown policy', cost: 0 };
  if (!isBuildingPolicyAllowedFor(def, pol)) {
    return { ok: false, reason: `Not applicable to ${def.cat} sector`, cost: 0 };
  }
  const curId = getActiveBuildingPolicyId(s, buildingId);
  if (curId === policyId) {
    return { ok: false, reason: 'Policy already active', cost: 0 };
  }

  if (pol.id !== 'standard' && pol.incompatibleWith?.length) {
    for (const sibling of BUILDINGS) {
      if (sibling.id === buildingId || sibling.cat !== def.cat) continue;
      if ((s.b?.[sibling.id] || 0) <= 0) continue;
      const sibPol = getActiveBuildingPolicyId(s, sibling.id);
      if (pol.incompatibleWith.includes(sibPol)) {
        const sibDef = getBuildingPolicyDef(sibPol);
        return {
          ok: false,
          reason: `Conflicts with ${sibDef.name} on ${sibling.n}`,
          cost: pol.applyCost,
        };
      }
    }
  }

  const cost = pol.id === 'standard' ? 0 : pol.applyCost;
  if (!Number.isFinite(s.cash) || s.cash < cost) {
    return { ok: false, reason: 'Not enough Coins', cost };
  }
  return { ok: true, cost };
}

export function applySetBuildingPolicy(
  s: GameState,
  buildingId: string,
  policyId: BuildingPolicyId,
): { ok: boolean; state: GameState; cost: number; reason?: string } {
  const check = canSetBuildingPolicy(s, buildingId, policyId);
  if (!check.ok) return { ok: false, state: s, cost: check.cost, reason: check.reason };
  const nextPolicies = { ...(s.bPolicies || {}) };
  if (policyId === 'standard') {
    delete nextPolicies[buildingId];
  } else {
    nextPolicies[buildingId] = policyId;
  }
  const safeCash = Number.isFinite(s.cash) ? Math.max(0, s.cash) : 0;
  return {
    ok: true,
    cost: check.cost,
    state: {
      ...s,
      cash: Math.max(0, safeCash - check.cost),
      bPolicies: nextPolicies,
    },
  };
}

// ---------- National Cabinet Decisions ----------

export function getNationalDecisionCooldownLeftSec(
  s: GameState,
  decisionId: string,
  nowMs = Date.now(),
): number {
  const until = Number(s.decisionsCd?.[decisionId] || 0);
  if (!Number.isFinite(until) || until <= nowMs) return 0;
  return Math.ceil((until - nowMs) / 1000);
}

export function canEnactNationalDecision(
  s: GameState,
  decision: NationalDecisionDef,
  nowMs = Date.now(),
): { ok: boolean; reason?: string; cdLeftSec: number } {
  const curRank = Math.max(MIN_RANK, Math.floor(Number(s.rank) || MIN_RANK));
  if (curRank < decision.reqRank) {
    return { ok: false, reason: `Requires Rank ${decision.reqRank}`, cdLeftSec: 0 };
  }
  const totalB = totalBuildings(s);
  if (totalB < decision.reqBuildings) {
    return { ok: false, reason: `Requires ${decision.reqBuildings} buildings`, cdLeftSec: 0 };
  }
  const cdLeftSec = getNationalDecisionCooldownLeftSec(s, decision.id, nowMs);
  if (cdLeftSec > 0) {
    return { ok: false, reason: `Cooldown: ${cdLeftSec}s`, cdLeftSec };
  }
  if (!Number.isFinite(s.cash) || s.cash < decision.cost) {
    return { ok: false, reason: 'Not enough Coins', cdLeftSec: 0 };
  }
  return { ok: true, cdLeftSec: 0 };
}

export function applyEnactNationalDecision(
  s: GameState,
  decisionId: string,
  nowMs = Date.now(),
): { ok: boolean; state: GameState; summary?: string; reason?: string } {
  const def = NATIONAL_DECISIONS_BY_ID.get(decisionId);
  if (!def) return { ok: false, state: s, reason: 'Unknown decision' };
  const check = canEnactNationalDecision(s, def, nowMs);
  if (!check.ok) return { ok: false, state: s, reason: check.reason };

  const snap = computeEconomySnapshot(s, { nowMs, ignoreTempBoosters: true });
  const baseGross = Math.max(25, snap.gross);
  const baseNet = Math.max(20, snap.net);
  const safeCash = Number.isFinite(s.cash) ? Math.max(0, s.cash) : 0;
  const cashGain = def.cashDeltaPctGross ? Math.floor(baseGross * def.cashDeltaPctGross) : 0;
  const poolGain = def.taxPoolBoostSec ? Math.floor(baseNet * def.taxPoolBoostSec) : 0;
  const nextCash = Math.min(1e13, Math.max(0, safeCash - def.cost + cashGain));
  const capPool = Math.max(0, baseNet * (hasTech(s, 'sovereign_vault') ? 2400 : 1800));
  const nextPool =
    poolGain > 0
      ? (s.taxPool >= capPool ? s.taxPool : Math.min(capPool, (s.taxPool || 0) + poolGain))
      : s.taxPool;

  let nextCond = s.gx.cond;
  if (def.infraRepairBoost && def.infraRepairBoost > 0) {
    nextCond = { ...s.gx.cond };
    for (const k of Object.keys(nextCond)) {
      nextCond[k] = Math.min(100, (nextCond[k] ?? 100) + def.infraRepairBoost);
    }
  }

  const nextGems = Math.min(1e9, Math.max(0, Math.floor(s.gems || 0) + (def.gemsDelta || 0)));
  const nextHap = Math.min(100, Math.max(0, (s.hap || 60) + def.hapDelta));
  const nextAppr = Math.min(100, Math.max(0, (s.appr || 55) + def.apprDelta));
  const nextLog = [`Cabinet Decree: ${def.name}`, ...(s.gx?.log || [])].slice(0, 8);

  return {
    ok: true,
    summary: `${def.name} enacted`,
    state: {
      ...s,
      cash: nextCash,
      gems: nextGems,
      taxPool: nextPool,
      hap: nextHap,
      appr: nextAppr,
      decisionsCd: {
        ...(s.decisionsCd || {}),
        [def.id]: Math.floor(nowMs + def.cdSec * 1000),
      },
      gx: {
        ...s.gx,
        cond: nextCond,
        log: nextLog,
      },
    },
  };
}

export function unlockedAchievementCount(s: GameState): number {
  let count = 0;
  for (const a of ACHIEVEMENTS) {
    if (s.achievements?.[a.id]) count += 1;
  }
  return count;
}

// ---------- Timed National Research Queue (110 Techs across 18 Categories) ----------

export function canStartResearch(
  s: GameState,
  techId: string,
  nowMs = Date.now(),
): { ok: boolean; reason?: string; cost: number; durSec: number } {
  const def = TECH_BY_ID.get(techId);
  if (!def) return { ok: false, reason: 'Unknown research', cost: 0, durSec: 0 };
  const curLvl = getTechLevel(s, techId);
  const maxLvl = Math.max(1, def.maxLevel ?? 1);
  if (curLvl >= maxLvl) {
    return {
      ok: false,
      reason: maxLvl > 1 ? `Max Level ${maxLvl} mastered` : 'Already researched',
      cost: def.cost,
      durSec: 0,
    };
  }
  if (s.resQueue && s.resQueue.finishAt > nowMs) {
    return { ok: false, reason: 'Another research project is underway', cost: def.cost, durSec: def.durSec };
  }
  const curRank = Math.max(MIN_RANK, Math.floor(Number(s.rank) || MIN_RANK));
  if (def.reqRank && curRank < def.reqRank) {
    return { ok: false, reason: `Requires Rank ${def.reqRank}`, cost: def.cost, durSec: def.durSec };
  }
  if (def.reqLabBuilding && (s.b?.[def.reqLabBuilding] || 0) <= 0) {
    const labDef = BUILDINGS_BY_ID.get(def.reqLabBuilding);
    return {
      ok: false,
      reason: `Requires ${labDef?.n || def.reqLabBuilding} facility`,
      cost: def.cost,
      durSec: def.durSec,
    };
  }
  if (def.prereq?.length) {
    const missing = def.prereq.find((pid) => !hasTech(s, pid));
    if (missing) {
      const mDef = TECH_BY_ID.get(missing);
      return { ok: false, reason: `Requires prerequisite: ${mDef?.n || missing}`, cost: def.cost, durSec: def.durSec };
    }
  }
  const ownedBldgs = totalBuildings(s);
  if (ownedBldgs < def.reqBuildings) {
    return { ok: false, reason: `Requires ${def.reqBuildings} total buildings (${ownedBldgs}/${def.reqBuildings})`, cost: def.cost, durSec: def.durSec };
  }
  const lvlScale = Math.pow(1.65, curLvl);
  const cost = Math.max(1, Math.ceil(def.cost * lvlScale * getResearchCostMult(s, nowMs)));
  const durSec = Math.max(5, Math.ceil(((def.durSec || 25) * (1 + curLvl * 0.35)) / getResearchSpeedMult(s, nowMs)));
  if (!Number.isFinite(s.cash) || s.cash < cost) {
    return { ok: false, reason: 'Not enough Coins', cost, durSec };
  }
  return { ok: true, cost, durSec };
}

export function applyStartResearch(
  s: GameState,
  techId: string,
  nowMs = Date.now(),
): { ok: boolean; state: GameState; cost: number; durSec: number; reason?: string } {
  const check = canStartResearch(s, techId, nowMs);
  if (!check.ok) return { ok: false, state: s, cost: check.cost, durSec: check.durSec, reason: check.reason };
  return {
    ok: true,
    cost: check.cost,
    durSec: check.durSec,
    state: {
      ...s,
      cash: Math.max(0, s.cash - check.cost),
      resQueue: {
        techId,
        finishAt: Math.floor(nowMs + check.durSec * 1000),
        totalSec: check.durSec,
      },
    },
  };
}

export function tickResearchQueue(
  s: GameState,
  nowMs = Date.now(),
): { state: GameState; completedTechId: string | null; completedName: string | null } {
  const q = s.resQueue;
  if (!q || !q.techId) return { state: s, completedTechId: null, completedName: null };
  const def = TECH_BY_ID.get(q.techId);
  if (!def) {
    return { state: { ...s, resQueue: null }, completedTechId: null, completedName: null };
  }
  if (q.finishAt > nowMs) {
    return { state: s, completedTechId: null, completedName: null };
  }
  const curLvl = getTechLevel(s, def.id);
  const maxLvl = Math.max(1, def.maxLevel ?? 1);
  const nextLvl = Math.min(maxLvl, curLvl + 1);
  const nextTechLvls = { ...(s.techLvls || {}), [def.id]: nextLvl };
  return {
    completedTechId: def.id,
    completedName: maxLvl > 1 ? `${def.n} (Lv ${nextLvl})` : def.n,
    state: {
      ...s,
      tech: { ...(s.tech || {}), [def.id]: 1 },
      techLvls: nextTechLvls,
      resQueue: null,
      gx: {
        ...s.gx,
        log: [`Research Completed: ${def.n}${maxLvl > 1 ? ` Lv ${nextLvl}` : ''}`, ...(s.gx?.log || [])].slice(0, 8),
      },
    },
  };
}

// ---------- Local Mega Projects & Long-Term Challenges ----------

export const PROJECT_STAGES = 3;
const MEGA_PROJECT_STAGE_WEIGHTS = [0.3, 0.35, 0.35] as const;

function getMegaProjectTotalCostAndDur(
  s: GameState,
  type: ProjectType,
  nowMs = Date.now(),
): { totalCost: number; totalDurSec: number } {
  const def = GX_PROJECT_TYPES[type];
  if (!def) return { totalCost: 0, totalDurSec: 0 };
  const disc = getDevelopmentDiscount(s, nowMs);
  const totalCost = Math.max(100, Math.ceil(def.cost * (1 - disc)));
  const speed = 1 + (hasTech(s, 'civil_corps') ? 0.15 : 0);
  const totalDurSec = Math.max(20, Math.ceil(def.dur / 1000 / speed));
  return { totalCost, totalDurSec };
}

function getStageMilestones(type: ProjectType): {
  s1Coins: number;
  s1Gems: number;
  s2Coins: number;
  s2Gems: number;
} {
  const def = GX_PROJECT_TYPES[type];
  const rCoins = Math.max(0, def?.rewardCoins || 0);
  const rGems = Math.max(0, def?.rewardGems || 0);
  const s1Coins = Math.floor(rCoins * 0.25);
  const s1Gems = Math.floor(rGems * 0.25);
  const s2Coins = Math.floor(rCoins * 0.3);
  const s2Gems = Math.floor(rGems * 0.3);
  return { s1Coins, s1Gems, s2Coins, s2Gems };
}

export function canStartLocalMegaProject(
  s: GameState,
  type: ProjectType,
  nowMs = Date.now(),
): { ok: boolean; reason?: string; cost: number; durSec: number; totalCost: number; totalDurSec: number } {
  const def = GX_PROJECT_TYPES[type];
  if (!def) return { ok: false, reason: 'Unknown mega project', cost: 0, durSec: 0, totalCost: 0, totalDurSec: 0 };
  const { totalCost, totalDurSec } = getMegaProjectTotalCostAndDur(s, type, nowMs);
  const stage1Cost = Math.max(50, Math.ceil(totalCost * MEGA_PROJECT_STAGE_WEIGHTS[0]));
  const stage1DurSec = Math.max(8, Math.ceil(totalDurSec * MEGA_PROJECT_STAGE_WEIGHTS[0]));
  const active = (s.megaProjects || []).filter((p) => !p.claimed);
  if (active.some((p) => p.type === type)) {
    return { ok: false, reason: 'Project already active or awaiting claim', cost: stage1Cost, durSec: stage1DurSec, totalCost, totalDurSec };
  }
  if (active.length >= MAX_CONCURRENT_LOCAL_PROJECTS) {
    return { ok: false, reason: `Max ${MAX_CONCURRENT_LOCAL_PROJECTS} active Mega Projects`, cost: stage1Cost, durSec: stage1DurSec, totalCost, totalDurSec };
  }
  if (def.reqRank && (s.rank || MIN_RANK) < def.reqRank) {
    return { ok: false, reason: `Requires Rank ${def.reqRank}`, cost: stage1Cost, durSec: stage1DurSec, totalCost, totalDurSec };
  }
  const snap = computeEconomySnapshot(s, { nowMs, ignoreTempBoosters: true });
  if (def.minJobs && snap.jobsCreated < def.minJobs) {
    return { ok: false, reason: `Requires ${def.minJobs} active jobs`, cost: stage1Cost, durSec: stage1DurSec, totalCost, totalDurSec };
  }
  if (def.minEnergySupply && snap.energySupply < def.minEnergySupply) {
    return { ok: false, reason: `Requires ${def.minEnergySupply} MW grid capacity`, cost: stage1Cost, durSec: stage1DurSec, totalCost, totalDurSec };
  }
  if (!Number.isFinite(s.cash) || s.cash < stage1Cost) {
    return { ok: false, reason: 'Not enough Coins', cost: stage1Cost, durSec: stage1DurSec, totalCost, totalDurSec };
  }
  return { ok: true, cost: stage1Cost, durSec: stage1DurSec, totalCost, totalDurSec };
}

export function applyStartLocalMegaProject(
  s: GameState,
  type: ProjectType,
  nowMs = Date.now(),
): { ok: boolean; state: GameState; project?: LocalMegaProjectSlot; reason?: string } {
  const check = canStartLocalMegaProject(s, type, nowMs);
  if (!check.ok) return { ok: false, state: s, reason: check.reason };
  const slot: LocalMegaProjectSlot = {
    id: `mp_${type}_${nowMs}`,
    type,
    paid: check.cost,
    startedAt: nowMs,
    finishAt: Math.floor(nowMs + check.durSec * 1000),
    totalSec: check.durSec,
    status: 'active',
    claimed: false,
    stage: 1,
    totalStages: PROJECT_STAGES,
    stagePaid: 1,
    milestoneClaimedStage: 0,
  };
  return {
    ok: true,
    project: slot,
    state: {
      ...s,
      cash: Math.max(0, s.cash - check.cost),
      megaProjects: [...(s.megaProjects || []), slot],
    },
  };
}

export function getLocalMegaProjectStageQuote(
  s: GameState,
  slot: LocalMegaProjectSlot,
  nowMs = Date.now(),
): {
  currentStage: number;
  totalStages: number;
  nextStage: number | null;
  nextCost: number;
  nextDurSec: number;
  currentMilestoneCoins: number;
  currentMilestoneGems: number;
  stageFinished: boolean;
} {
  const totalStages = Math.max(1, slot.totalStages ?? 1);
  const currentStage = Math.max(1, Math.min(totalStages, slot.stage ?? 1));
  const stageFinished = slot.finishAt <= nowMs || slot.status === 'done';
  const nextStage = currentStage < totalStages ? currentStage + 1 : null;
  const { totalCost, totalDurSec } = getMegaProjectTotalCostAndDur(s, slot.type, nowMs);
  const nextWeight = nextStage ? (MEGA_PROJECT_STAGE_WEIGHTS[nextStage - 1] ?? 0.35) : 0;
  const nextCost = nextStage ? Math.max(50, Math.ceil(totalCost * nextWeight)) : 0;
  const nextDurSec = nextStage ? Math.max(8, Math.ceil(totalDurSec * nextWeight)) : 0;
  const ms = getStageMilestones(slot.type);
  const currentMilestoneCoins = currentStage === 1 ? ms.s1Coins : currentStage === 2 ? ms.s2Coins : 0;
  const currentMilestoneGems = currentStage === 1 ? ms.s1Gems : currentStage === 2 ? ms.s2Gems : 0;
  return {
    currentStage,
    totalStages,
    nextStage,
    nextCost,
    nextDurSec,
    currentMilestoneCoins,
    currentMilestoneGems,
    stageFinished,
  };
}

export function canClaimLocalMegaProjectStageMilestone(
  s: GameState,
  projectId: string,
  nowMs = Date.now(),
): { ok: boolean; reason?: string; stage: number; coinsAdded: number; gemsAdded: number } {
  const slot = (s.megaProjects || []).find((p) => p.id === projectId);
  if (!slot) return { ok: false, reason: 'Project not found', stage: 0, coinsAdded: 0, gemsAdded: 0 };
  if (slot.claimed) return { ok: false, reason: 'Already claimed', stage: slot.stage ?? 1, coinsAdded: 0, gemsAdded: 0 };
  const quote = getLocalMegaProjectStageQuote(s, slot, nowMs);
  if (quote.currentStage >= quote.totalStages) {
    return { ok: false, reason: 'Use final project claim on final stage', stage: quote.currentStage, coinsAdded: 0, gemsAdded: 0 };
  }
  if (!quote.stageFinished) {
    return { ok: false, reason: `Stage ${quote.currentStage} still under construction`, stage: quote.currentStage, coinsAdded: 0, gemsAdded: 0 };
  }
  if ((slot.milestoneClaimedStage ?? 0) >= quote.currentStage) {
    return { ok: false, reason: `Stage ${quote.currentStage} milestone already claimed`, stage: quote.currentStage, coinsAdded: 0, gemsAdded: 0 };
  }
  return {
    ok: true,
    stage: quote.currentStage,
    coinsAdded: quote.currentMilestoneCoins,
    gemsAdded: quote.currentMilestoneGems,
  };
}

export function claimLocalMegaProjectStageMilestone(
  s: GameState,
  projectId: string,
  nowMs = Date.now(),
): { ok: boolean; state: GameState; stage: number; coinsAdded: number; gemsAdded: number; reason?: string } {
  const check = canClaimLocalMegaProjectStageMilestone(s, projectId, nowMs);
  if (!check.ok) {
    return { ok: false, state: s, stage: check.stage, coinsAdded: 0, gemsAdded: 0, reason: check.reason };
  }
  const nextList = (s.megaProjects || []).map((p) =>
    p.id === projectId ? { ...p, milestoneClaimedStage: check.stage } : p,
  );
  return {
    ok: true,
    stage: check.stage,
    coinsAdded: check.coinsAdded,
    gemsAdded: check.gemsAdded,
    state: {
      ...s,
      cash: Math.min(1e13, (s.cash || 0) + check.coinsAdded),
      gems: Math.min(1e9, Math.floor((s.gems || 0) + check.gemsAdded)),
      megaProjects: nextList,
    },
  };
}

export function canAdvanceLocalMegaProjectStage(
  s: GameState,
  projectId: string,
  nowMs = Date.now(),
): { ok: boolean; reason?: string; nextStage: number; cost: number; durSec: number } {
  const slot = (s.megaProjects || []).find((p) => p.id === projectId);
  if (!slot) return { ok: false, reason: 'Project not found', nextStage: 1, cost: 0, durSec: 0 };
  if (slot.claimed) return { ok: false, reason: 'Already claimed', nextStage: slot.stage ?? 1, cost: 0, durSec: 0 };
  const quote = getLocalMegaProjectStageQuote(s, slot, nowMs);
  if (quote.nextStage === null) {
    return { ok: false, reason: 'Final stage already reached', nextStage: quote.currentStage, cost: 0, durSec: 0 };
  }
  if (!quote.stageFinished) {
    return { ok: false, reason: `Stage ${quote.currentStage} still under construction`, nextStage: quote.nextStage, cost: quote.nextCost, durSec: quote.nextDurSec };
  }
  if (!Number.isFinite(s.cash) || s.cash < quote.nextCost) {
    return { ok: false, reason: 'Not enough Coins', nextStage: quote.nextStage, cost: quote.nextCost, durSec: quote.nextDurSec };
  }
  return { ok: true, nextStage: quote.nextStage, cost: quote.nextCost, durSec: quote.nextDurSec };
}

export function applyAdvanceLocalMegaProjectStage(
  s: GameState,
  projectId: string,
  nowMs = Date.now(),
): { ok: boolean; state: GameState; nextStage: number; cost: number; durSec: number; reason?: string } {
  const check = canAdvanceLocalMegaProjectStage(s, projectId, nowMs);
  if (!check.ok) {
    return { ok: false, state: s, nextStage: check.nextStage, cost: check.cost, durSec: check.durSec, reason: check.reason };
  }
  const nextList = (s.megaProjects || []).map((p) =>
    p.id === projectId
      ? {
          ...p,
          paid: (p.paid || 0) + check.cost,
          finishAt: Math.floor(nowMs + check.durSec * 1000),
          totalSec: check.durSec,
          status: 'active' as const,
          stage: check.nextStage,
          stagePaid: check.nextStage,
        }
      : p,
  );
  return {
    ok: true,
    nextStage: check.nextStage,
    cost: check.cost,
    durSec: check.durSec,
    state: {
      ...s,
      cash: Math.max(0, s.cash - check.cost),
      megaProjects: nextList,
    },
  };
}

export function tickLocalMegaProjects(
  s: GameState,
  nowMs = Date.now(),
): { state: GameState; finishedTypes: ProjectType[] } {
  const list = s.megaProjects || [];
  if (list.length === 0) return { state: s, finishedTypes: [] };
  const finishedTypes: ProjectType[] = [];
  let changed = false;
  const nextList = list.map((p) => {
    const totalStages = p.totalStages ?? 1;
    const stagePaid = p.stagePaid ?? 1;
    if (p.status === 'active' && p.finishAt <= nowMs && stagePaid >= totalStages) {
      changed = true;
      finishedTypes.push(p.type);
      return { ...p, status: 'done' as const };
    }
    return p;
  });
  if (!changed) return { state: s, finishedTypes: [] };
  return { state: { ...s, megaProjects: nextList }, finishedTypes };
}

export function claimLocalMegaProject(
  s: GameState,
  projectId: string,
  nowMs = Date.now(),
): { ok: boolean; state: GameState; coinsAdded: number; gemsAdded: number; reason?: string } {
  const ticked = tickLocalMegaProjects(s, nowMs).state;
  const list = ticked.megaProjects || [];
  const target = list.find((p) => p.id === projectId);
  if (!target) return { ok: false, state: ticked, coinsAdded: 0, gemsAdded: 0, reason: 'Project not found' };
  if (target.claimed) return { ok: false, state: ticked, coinsAdded: 0, gemsAdded: 0, reason: 'Already claimed' };
  const totalStages = target.totalStages ?? 1;
  const stagePaid = target.stagePaid ?? 1;
  if (stagePaid < totalStages) {
    return { ok: false, state: ticked, coinsAdded: 0, gemsAdded: 0, reason: `Complete Stage ${stagePaid}/${totalStages} first` };
  }
  if (target.status !== 'done') return { ok: false, state: ticked, coinsAdded: 0, gemsAdded: 0, reason: 'Project still under construction' };
  const def = GX_PROJECT_TYPES[target.type];
  const ms = getStageMilestones(target.type);
  const claimedStage = target.milestoneClaimedStage ?? 0;
  const alreadyCoins = (claimedStage >= 1 ? ms.s1Coins : 0) + (claimedStage >= 2 ? ms.s2Coins : 0);
  const alreadyGems = (claimedStage >= 1 ? ms.s1Gems : 0) + (claimedStage >= 2 ? ms.s2Gems : 0);
  const coinsAdded = Math.max(0, (def?.rewardCoins || 0) - alreadyCoins);
  const gemsAdded = Math.max(0, (def?.rewardGems || 0) - alreadyGems);
  const pbAdd = def?.pb || 0.01;
  const phAdd = def?.ph || 1;
  const nextList = list.map((p) => (p.id === projectId ? { ...p, claimed: true } : p));
  return {
    ok: true,
    coinsAdded,
    gemsAdded,
    state: {
      ...ticked,
      cash: Math.min(1e13, (ticked.cash || 0) + coinsAdded),
      gems: Math.min(1e9, Math.floor((ticked.gems || 0) + gemsAdded)),
      megaProjects: nextList,
      gx: {
        ...ticked.gx,
        pb: Math.min(0.4, (ticked.gx.pb || 0) + pbAdd),
        ph: Math.min(16, (ticked.gx.ph || 0) + phAdd),
        log: [`Completed Mega Project: ${def?.n || target.type}`, ...(ticked.gx.log || [])].slice(0, 8),
      },
    },
  };
}

export function claimChallenge(
  s: GameState,
  challengeId: string,
): { ok: boolean; state: GameState; coinsAdded: number; gemsAdded: number; reason?: string } {
  const def = CHALLENGES_BY_ID.get(challengeId);
  if (!def) return { ok: false, state: s, coinsAdded: 0, gemsAdded: 0, reason: 'Unknown challenge' };
  if (s.challenges?.[challengeId]) {
    return { ok: false, state: s, coinsAdded: 0, gemsAdded: 0, reason: 'Challenge already claimed' };
  }
  if (def.f(s) < def.goal) {
    return { ok: false, state: s, coinsAdded: 0, gemsAdded: 0, reason: 'Challenge goal not reached' };
  }
  return {
    ok: true,
    coinsAdded: def.rewardCoins,
    gemsAdded: def.rewardGems,
    state: {
      ...s,
      cash: Math.min(1e13, (s.cash || 0) + def.rewardCoins),
      gems: Math.min(1e9, Math.floor((s.gems || 0) + def.rewardGems)),
      challenges: { ...(s.challenges || {}), [challengeId]: 1 },
    },
  };
}

// ---------- Centralized National Economy Engine (MEDIUM DIFFICULTY) ----------

export function taxInfo(s: GameState) {
  const t = s.tax || 20;
  const c = s.carbon || 0;
  const l = s.luxury || 0;
  const co = s.corp || 0;
  const g = s.gst || 0;
  const p = s.prop || 0;
  const d = s.duty || 0;
  const f = s.fuel || 0;
  const tr = s.tourism || 0;
  const dg = s.digital || 0;
  const w = s.wealth || 0;

  const pTax = getPolicyStance(s, 'p_tax');
  const pEmp = getPolicyStance(s, 'p_emp');
  const pSci = getPolicyStance(s, 'p_sci');
  const pMar = getPolicyStance(s, 'p_mar');
  const pDig = getPolicyStance(s, 'p_dig');

  const corpPatentMult = pSci === 2 ? 0.95 : 1;
  const customsDutyMult = pMar === 2 ? 0.95 : 1;

  const b = s.b || {};
  const corpBase = Math.min(0.8, (b.business_districts || 0) * 0.05);
  const gstBase = Math.min(0.65, (b.shopping_centers || 0) * 0.04);
  const portCount =
    (b.ports || 0) + (b.airports || 0) + (b.deep_sea_port || 0) + (b.intl_airport_terminal || 0);
  const dutyBase = Math.min(0.85, portCount * 0.06);
  const tourBase = Math.min(0.75, ((b.airports || 0) + (b.shopping_centers || 0) + (b.intl_hotel || 0)) * 0.05);
  const digBase = Math.min(0.75, ((b.tech_parks || 0) + (b.data_centers || 0)) * 0.05);
  const wealthBase = Math.min(0.65, (b.business_districts || 0) * 0.04);
  const raw =
    0.45 +
    t / 50 +
    c / 100 +
    l / 120 +
    (co / 150) * corpPatentMult * (1 + corpBase) +
    (g / 70) * (1 + gstBase) +
    (p / 60) * Math.max(0.6, Math.min(2, (s.pop || 48) / 50)) +
    (d / 90) * customsDutyMult * (1 + dutyBase) +
    (tr / 85) * (1 + tourBase) +
    (dg / 90) * (1 + digBase) +
    (w / 105) * (1 + wealthBase);

  const burden =
    t + co * 0.8 + g + p + d * 0.6 + c * 0.7 + l * 0.5 + f * 0.4 + tr * 0.4 + dg * 0.5 + w * 0.35;

  const evBase = Math.max(0, Math.min(0.75, (burden - 30) / 70 + Math.max(0, 50 - (s.appr ?? 50)) / 400));
  const ev = evBase * (pTax === 1 ? 0.75 : 1) * (pDig === 2 ? 0.85 : 1);

  let policyTaxMult = 1;
  if (pTax === 1) policyTaxMult *= 0.9;
  else if (pTax === 2) policyTaxMult *= 1.14;
  if (pEmp === 1) policyTaxMult *= 0.94;

  return { mult: Math.max(0.1, raw * (1 - ev) * policyTaxMult), raw, burden, ev };
}

export function getTechIncomeMult(s: GameState): number {
  let bonusPct = 0;
  for (const t of TECH_TREE) {
    const lvl = getTechLevel(s, t.id);
    if (t.incomeBonusPct && lvl > 0) {
      bonusPct += t.incomeBonusPct * lvl;
    }
  }
  // Controlled diminishing cap so unlocking all 101 techs scales fairly without runaway inflation
  return 1 + Math.min(1.05, bonusPct / 100);
}

export function getResearchCostMult(s: GameState, nowMs = Date.now()): number {
  let mult = 1;
  if (isBoosterActive(s, 'research_boost', nowMs)) mult *= 0.8;
  if (getPolicyStance(s, 'p_edu') === 2) mult *= 0.88;
  if (getPolicyStance(s, 'p_sci') === 1) mult *= 0.92;
  return Math.max(0.5, mult);
}

export function getResearchSpeedMult(s: GameState, nowMs = Date.now()): number {
  let mult = 1 + getTechResearchSpeedBonus(s);
  if (isBoosterActive(s, 'research_boost', nowMs)) mult += 0.25;
  if (getPolicyStance(s, 'p_sci') === 1) mult += 0.18;
  if (getPolicyStance(s, 'p_ai') === 1) mult += 0.1;
  return Math.max(0.6, mult);
}

const SNAPSHOT_WEAK_CACHE = new WeakMap<GameState, Map<string, EconomySnapshot>>();

interface StructuralSnapshotEntry {
  state: GameState;
  cacheKey: string;
  cashVal: number;
  snapshot: EconomySnapshot;
}

let lastStructuralSnapshot: StructuralSnapshotEntry | null = null;

export function normalizeMacroState(raw: unknown, nowMs = Date.now()): MacroEconomyState {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const validCycles = new Set<EconomicCyclePhase>(['expansion', 'stable', 'slowdown', 'recession', 'recovery']);
  const rawCycle = typeof obj.cycle === 'string' && validCycles.has(obj.cycle as EconomicCyclePhase)
    ? (obj.cycle as EconomicCyclePhase)
    : 'stable';
  return {
    priceIndex: Math.max(70, Math.min(220, Math.round(safeFinite(obj.priceIndex, 100) * 100) / 100)),
    inflationPct: Math.max(-4.5, Math.min(22, Math.round(safeFinite(obj.inflationPct, 2.0) * 100) / 100)),
    cycle: rawCycle,
    cycleStrength: Math.max(-1, Math.min(1, Math.round(safeFinite(obj.cycleStrength, 0) * 100) / 100)),
    prevGdp: Math.max(1000, Math.min(MAX_CLOUD_CASH, Math.round(safeFinite(obj.prevGdp, 1000)))),
    gdpGrowthPct: Math.max(-35, Math.min(45, Math.round(safeFinite(obj.gdpGrowthPct, 0) * 100) / 100)),
    updatedAtMs: Math.max(0, Math.min(nowMs + 86_400_000, Math.floor(safeFinite(obj.updatedAtMs, nowMs)))),
  };
}

function classifyEconomicCycle(params: {
  gdpGrowthPct: number;
  capacityUtilPct: number;
  inflationRate: number;
  unemploymentPct: number;
  stabilityScore: number;
  net: number;
  prevCycle: EconomicCyclePhase;
  totalOwnedBuildings: number;
}): { cycle: EconomicCyclePhase; cycleStrength: number; cycleReason: string } {
  const {
    gdpGrowthPct,
    capacityUtilPct,
    inflationRate,
    unemploymentPct,
    stabilityScore,
    net,
    prevCycle,
    totalOwnedBuildings,
  } = params;

  if (totalOwnedBuildings <= 0) {
    return {
      cycle: 'stable',
      cycleStrength: 0,
      cycleReason: 'Foundational stage — build farms, markets, or utilities to activate domestic production.',
    };
  }

  const severeStress =
    net < 0 ||
    capacityUtilPct < 60 ||
    inflationRate > 12 ||
    inflationRate < -2.2 ||
    stabilityScore < 38 ||
    (unemploymentPct > 68 && totalOwnedBuildings >= 18);

  if (gdpGrowthPct <= -1.2 || (severeStress && gdpGrowthPct < 0.2)) {
    return {
      cycle: 'recession',
      cycleStrength: -0.75,
      cycleReason:
        net < 0
          ? 'Operating losses and tight cashflow are contracting national output.'
          : capacityUtilPct < 65
            ? 'Power/input shortages and idle capacity are dragging GDP downward.'
            : 'Weak demand and macro instability triggered a temporary downturn.',
    };
  }

  if ((prevCycle === 'recession' || prevCycle === 'slowdown') && gdpGrowthPct >= 0.45 && stabilityScore >= 48) {
    return {
      cycle: 'recovery',
      cycleStrength: 0.45,
      cycleReason: 'Production utilization and household spending are rebounding from earlier slowdown.',
    };
  }

  if (gdpGrowthPct < -0.25 || capacityUtilPct < 74 || inflationRate > 7.5 || inflationRate < -0.8) {
    return {
      cycle: 'slowdown',
      cycleStrength: -0.35,
      cycleReason:
        capacityUtilPct < 74
          ? 'Supply bottlenecks or power strain are capping plant utilization.'
          : inflationRate > 7.5
            ? 'Elevated price inflation is eroding household purchasing power.'
            : 'Soft demand or price deflation is tempering business momentum.',
    };
  }

  if (gdpGrowthPct >= 1.1 && capacityUtilPct >= 78 && stabilityScore >= 58 && net > 0) {
    return {
      cycle: 'expansion',
      cycleStrength: 0.8,
      cycleReason: 'High capacity utilization, steady prices, and rising consumption are driving expansion.',
    };
  }

  return {
    cycle: 'stable',
    cycleStrength: 0.2,
    cycleReason: 'Supply, employment, and consumer prices are in balanced equilibrium.',
  };
}

/**
 * Advances live macroeconomic indicators (price level, gradual inflation/deflation,
 * real GDP growth trend EMA, and natural cycle transitions) only during verified active play.
 */
export function tickMacroEconomy(
  s: GameState,
  snap: EconomySnapshot,
  dtSec: number,
  nowMs = Date.now(),
): GameState {
  const dt = Math.max(0, Math.min(30, Number(dtSec) || 0));
  if (dt <= 0) return s;

  const prev = normalizeMacroState(s.macro, nowMs);
  const owned = totalBuildings(s);
  if (owned <= 0) {
    return {
      ...s,
      macro: {
        priceIndex: 100,
        inflationPct: 2.0,
        cycle: 'stable',
        cycleStrength: 0,
        prevGdp: snap.realGdp,
        gdpGrowthPct: 0,
        updatedAtMs: nowMs,
      },
    };
  }

  // Smooth inflation rate toward equilibrium without abrupt spikes
  const targetInf = safeFinite(snap.inflationRate, 2.0);
  const infStep = Math.max(-0.08 * dt, Math.min(0.08 * dt, (targetInf - prev.inflationPct) * Math.min(0.25, dt * 0.08)));
  const nextInf = Math.max(-4.5, Math.min(22, Math.round((prev.inflationPct + infStep) * 100) / 100));

  // Integrate annualized inflation gradually into CPI priceIndex (time-compressed smoothly per active minute)
  const priceDelta = prev.priceIndex * (nextInf / 100) * (dt / 1800);
  const nextPriceIndex = Math.max(70, Math.min(220, Math.round((prev.priceIndex + priceDelta) * 1000) / 1000));

  // Track smoothed real GDP percentage trend from actual GDP changes (mean-reverting gently on plateau)
  const baseGdp = Math.max(1000, prev.prevGdp || snap.realGdp);
  const instGrowthPct = ((snap.realGdp - baseGdp) / baseGdp) * 100;
  const clampedInst = Math.max(-20, Math.min(25, instGrowthPct * 6));
  const emaAlpha = Math.min(0.35, dt * 0.06);
  const nextGrowthPct = Math.max(
    -30,
    Math.min(35, Math.round((prev.gdpGrowthPct * (1 - emaAlpha) + clampedInst * emaAlpha) * 100) / 100),
  );

  const cycleRes = classifyEconomicCycle({
    gdpGrowthPct: nextGrowthPct,
    capacityUtilPct: snap.capacityUtilPct ?? 90,
    inflationRate: nextInf,
    unemploymentPct: snap.unemploymentPct ?? 25,
    stabilityScore: snap.stabilityScore ?? 65,
    net: snap.net,
    prevCycle: prev.cycle,
    totalOwnedBuildings: owned,
  });

  // Roll prevGdp smoothly so structural growth shows cleanly for several ticks before settling
  const nextPrevGdp = Math.round(baseGdp * 0.92 + snap.realGdp * 0.08);

  return {
    ...s,
    macro: {
      priceIndex: nextPriceIndex,
      inflationPct: nextInf,
      cycle: cycleRes.cycle,
      cycleStrength: cycleRes.cycleStrength,
      prevGdp: Math.max(1000, Math.min(MAX_CLOUD_CASH, nextPrevGdp)),
      gdpGrowthPct: nextGrowthPct,
      updatedAtMs: nowMs,
    },
  };
}

export interface BuildingOperationalInfo {
  utilizationPct: number;
  powerOk: boolean;
  missingInputs: ResourceId[];
  operatingMarginPct: number;
  statusLabel: 'Optimal' | 'Power Strain' | 'Input Shortage' | 'Soft Demand' | 'Margin Squeeze';
}

export function computeBuildingOperationalInfo(
  s: GameState,
  buildingId: string,
  snap?: EconomySnapshot,
): BuildingOperationalInfo {
  const def = BUILDINGS_BY_ID.get(buildingId);
  if (!def) {
    return {
      utilizationPct: 100,
      powerOk: true,
      missingInputs: [],
      operatingMarginPct: 50,
      statusLabel: 'Optimal',
    };
  }
  const activeSnap = snap || computeEconomySnapshot(s);
  const eco = computeResourceEcosystem(s);
  const meta = BUILDING_META_OVERRIDES_16[def.id];
  const consumes = def.consumes || meta?.consumes;
  const missingInputs: ResourceId[] = [];
  let inputFactor = 1;
  if (consumes) {
    let wSum = 0;
    let wCount = 0;
    for (const [k, v] of Object.entries(consumes)) {
      const amt = Number(v) || 0;
      if (amt <= 0) continue;
      const rid = k as ResourceId;
      const cov = eco.resourceCoverage[rid] ?? 1;
      if (cov < 0.96) missingInputs.push(rid);
      wSum += cov;
      wCount += 1;
    }
    if (wCount > 0) {
      const tier = def.tier || meta?.tier || 'basic';
      const rawAvg = wSum / wCount;
      inputFactor = tier === 'basic' && def.cat === 'agriculture' ? Math.max(0.84, rawAvg) : rawAvg;
    }
  }

  const powerOk = def.energy >= 0 || activeSnap.energyRatio >= 0.99;
  const powerFactor =
    def.energy < 0 && activeSnap.energyRatio < 1
      ? Math.max(0.55, 0.52 + 0.48 * activeSnap.energyRatio)
      : 1;
  const sectorUtilVal = activeSnap.sectorUtil?.[def.cat] ?? activeSnap.capacityUtilPct ?? 100;
  const utilPct = Math.round(
    Math.max(35, Math.min(105, Math.min(sectorUtilVal, inputFactor * powerFactor * 100))),
  );
  const lvl = Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.floor(Number(s.gx?.lvl?.[def.id]) || 1)));
  const unitGross = def.inc * getBuildingLevelMultiplier(lvl) * (utilPct / 100);
  const unitMaint = def.maint * (1 + Math.pow(lvl - 1, 0.85) * 0.14);
  const unitWage = def.jobs * 0.011;
  const unitCost = unitMaint + unitWage;
  const marginPct = unitGross > 0 ? Math.round(((unitGross - unitCost) / unitGross) * 100) : 0;

  let statusLabel: BuildingOperationalInfo['statusLabel'] = 'Optimal';
  if (!powerOk) statusLabel = 'Power Strain';
  else if (missingInputs.length > 0) statusLabel = 'Input Shortage';
  else if (marginPct < 15) statusLabel = 'Margin Squeeze';
  else if ((def.cat === 'commercial' || def.cat === 'special') && (activeSnap.purchasingPowerIdx ?? 100) < 88) {
    statusLabel = 'Soft Demand';
  }

  return {
    utilizationPct: utilPct,
    powerOk,
    missingInputs,
    operatingMarginPct: marginPct,
    statusLabel,
  };
}

function hashMapValues(rec?: Record<string, unknown>): string {
  if (!rec) return '';
  const keys = Object.keys(rec);
  if (keys.length === 0) return '';
  keys.sort();
  let out = '';
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const v = rec[k];
    if (v !== undefined && v !== null && v !== 0 && v !== false && v !== '') {
      out += `${k}=${v};`;
    }
  }
  return out;
}

function buildSnapshotCacheKey(
  s: GameState,
  tradeTier: number,
  ignoreTemp: boolean,
  worldEvKey: string,
  dynEvId: string,
  subTier: string,
  shopBoostId: string,
  shopBoostMult: number,
  prodBoost: boolean,
  empBoost: boolean,
  resBoost: boolean,
  bldSpeedBoost: boolean,
  gemBoost: boolean,
): string {
  const bSig = hashMapValues(s.b);
  const lvlSig = hashMapValues(s.gx?.lvl);
  const condSig = hashMapValues(s.gx?.cond);
  const polSig = hashMapValues(s.pol);
  const bPolSig = hashMapValues(s.bPolicies);
  const techSig = hashMapValues(s.tech);
  const techLvlSig = hashMapValues(s.techLvls);
  const stkSig = hashMapValues(s.stk);
  const resSig = hashMapValues(s.resources);
  const treatySig = Array.isArray(s.diplomacy?.treaties) ? s.diplomacy!.treaties.join(',') : '';
  const cosSig = Array.isArray(s.cos) ? s.cos.join(',') : '';
  const citizenSig = s.citizen
    ? `${s.citizen.confidence}:${s.citizen.engagement}:${s.citizen.tourism}:${s.citizen.updatedAtMs}`
    : '';
  const macroSig = s.macro
    ? `${Math.round(s.macro.priceIndex * 10)}:${Math.round(s.macro.inflationPct * 10)}:${s.macro.cycle}:${Math.round(s.macro.gdpGrowthPct * 10)}`
    : '';
  const megaSig = Array.isArray(s.megaProjects)
    ? s.megaProjects.map((m) => `${m.type}:${m.paid}:${m.claimed ? 1 : 0}`).join(',')
    : '';
  return [
    tradeTier,
    ignoreTemp ? 1 : 0,
    worldEvKey,
    dynEvId,
    subTier,
    `${shopBoostId}:${shopBoostMult}`,
    `${prodBoost ? 1 : 0}${empBoost ? 1 : 0}${resBoost ? 1 : 0}${bldSpeedBoost ? 1 : 0}${gemBoost ? 1 : 0}`,
    s.rank,
    s.hap,
    s.appr ?? 55,
    s.pop,
    s.gov,
    s.tax,
    s.wel,
    s.edu,
    s.fuel ?? 0,
    s.carbon ?? 0,
    s.luxury ?? 0,
    s.corp ?? 0,
    s.gst ?? 0,
    s.prop ?? 0,
    s.duty ?? 0,
    s.tourism ?? 0,
    s.digital ?? 0,
    s.wealth ?? 0,
    s.rd ?? 0,
    s.green ?? 0,
    s.transitSub ?? 0,
    s.finance?.debt ?? 0,
    s.diplomacy?.rep ?? 52,
    s.diplomacy?.sanctionTarget ?? '',
    citizenSig,
    macroSig,
    bSig,
    lvlSig,
    condSig,
    polSig,
    bPolSig,
    techSig,
    techLvlSig,
    stkSig,
    resSig,
    treatySig,
    cosSig,
    megaSig,
  ].join('|');
}

function sameEconomyInputs(a: GameState, b: GameState): boolean {
  return (
    a.b === b.b &&
    a.gx === b.gx &&
    a.pol === b.pol &&
    a.tech === b.tech &&
    a.techLvls === b.techLvls &&
    a.bPolicies === b.bPolicies &&
    a.gov === b.gov &&
    a.hap === b.hap &&
    a.appr === b.appr &&
    a.pop === b.pop &&
    a.rank === b.rank &&
    a.tax === b.tax &&
    a.wel === b.wel &&
    a.edu === b.edu &&
    a.fuel === b.fuel &&
    a.carbon === b.carbon &&
    a.luxury === b.luxury &&
    a.corp === b.corp &&
    a.gst === b.gst &&
    a.prop === b.prop &&
    a.duty === b.duty &&
    a.tourism === b.tourism &&
    a.digital === b.digital &&
    a.wealth === b.wealth &&
    a.rd === b.rd &&
    a.green === b.green &&
    a.transitSub === b.transitSub &&
    a.stk === b.stk &&
    a.resources === b.resources &&
    a.finance === b.finance &&
    a.diplomacy === b.diplomacy &&
    a.citizen === b.citizen &&
    a.macro === b.macro &&
    a.megaProjects === b.megaProjects &&
    a.cos === b.cos
  );
}

export function computeEconomySnapshot(
  s: GameState,
  options?: { tradeTier?: number; nowMs?: number; ignoreTempBoosters?: boolean },
): EconomySnapshot {
  const tradeTier = options?.tradeTier ?? 0;
  const nowMs = options?.nowMs ?? Date.now();
  const ignoreTemp = options?.ignoreTempBoosters ?? false;

  const worldEv = currentWorldEvent(nowMs);
  const worldEvKey = worldEv ? `${worldEv.ev.n}:${worldEv.ev.m}` : '';
  const activeDyn = getActiveDynamicEvent(s, nowMs);
  const dynEvId = activeDyn ? activeDyn.def.id : '';
  const activeSub = getActiveSubscription(s, nowMs);
  const subTier = activeSub ? activeSub.def.id : '';
  const prodBoostActive = !ignoreTemp && isBoosterActive(s, 'prod_boost', nowMs);
  const empBoostActive = !ignoreTemp && isBoosterActive(s, 'emp_boost', nowMs);
  const researchBoostActive = !ignoreTemp && isBoosterActive(s, 'research_boost', nowMs);
  const bldSpeedBoostActive = isBoosterActive(s, 'build_speed_boost', nowMs);
  const shopBoostInfo = ignoreTemp ? { active: false, id: '', mult: 1, leftSec: 0 } : getActiveShopIncomeBooster(s, nowMs);
  const growthBoostActive = !ignoreTemp && shopBoostInfo.active && shopBoostInfo.id === 'growth_boost';
  const gemBoostActive = !ignoreTemp && (s.boost || 0) > 0;

  const cacheKey = buildSnapshotCacheKey(
    s,
    tradeTier,
    ignoreTemp,
    worldEvKey,
    dynEvId,
    subTier,
    shopBoostInfo.id,
    shopBoostInfo.mult,
    prodBoostActive,
    empBoostActive,
    researchBoostActive,
    bldSpeedBoostActive,
    gemBoostActive,
  );

  let perStateMap = SNAPSHOT_WEAK_CACHE.get(s);
  const refHit = perStateMap?.get(cacheKey);
  if (refHit) return refHit;

  const cashVal = Number.isFinite(Number(s.cash)) ? Number(s.cash) : 0;
  if (
    lastStructuralSnapshot &&
    lastStructuralSnapshot.cacheKey === cacheKey &&
    lastStructuralSnapshot.cashVal === cashVal &&
    sameEconomyInputs(lastStructuralSnapshot.state, s)
  ) {
    if (!perStateMap) {
      perStateMap = new Map();
      SNAPSHOT_WEAK_CACHE.set(s, perStateMap);
    }
    perStateMap.set(cacheKey, lastStructuralSnapshot.snapshot);
    return lastStructuralSnapshot.snapshot;
  }

  const pTax = getPolicyStance(s, 'p_tax');
  const pInd = getPolicyStance(s, 'p_ind');
  const pAgr = getPolicyStance(s, 'p_agr');
  const pEdu = getPolicyStance(s, 'p_edu');
  const pHlth = getPolicyStance(s, 'p_hlth');
  const pEmp = getPolicyStance(s, 'p_emp');
  const pTrd = getPolicyStance(s, 'p_trd');
  const pNrg = getPolicyStance(s, 'p_nrg');
  const pInf = getPolicyStance(s, 'p_inf');
  const pAi = getPolicyStance(s, 'p_ai');
  const pFin = getPolicyStance(s, 'p_fin');
  const pDef = getPolicyStance(s, 'p_def');
  const pEnv = getPolicyStance(s, 'p_env');
  const pUrb = getPolicyStance(s, 'p_urb');
  const pSci = getPolicyStance(s, 'p_sci');
  const pMar = getPolicyStance(s, 'p_mar');
  const pDig = getPolicyStance(s, 'p_dig');
  const pTou = getPolicyStance(s, 'p_tou');
  const pHou = getPolicyStance(s, 'p_hou');
  const pRes = getPolicyStance(s, 'p_res');

  const sectorPotential: Record<ExcludeAllBuildingCategory, number> = {
    residential: 0,
    commercial: 0,
    industry: 0,
    energy: 0,
    infrastructure: 0,
    agriculture: 0,
    technology: 0,
    healthcare_edu: 0,
    public_services: 0,
    special: 0,
  };
  const sectorRaw: Record<ExcludeAllBuildingCategory, number> = {
    residential: 0,
    commercial: 0,
    industry: 0,
    energy: 0,
    infrastructure: 0,
    agriculture: 0,
    technology: 0,
    healthcare_edu: 0,
    public_services: 0,
    special: 0,
  };
  const sectorUtil: Record<ExcludeAllBuildingCategory, number> = {
    residential: 100,
    commercial: 100,
    industry: 100,
    energy: 100,
    infrastructure: 100,
    agriculture: 100,
    technology: 100,
    healthcare_edu: 100,
    public_services: 100,
    special: 100,
  };

  let energySupply = 12;
  let energyDemand = 0;
  let jobsCreated = 0;
  let maintCostRaw = 0;
  let housingCapacity = 80;
  let safetyPoints = 0;
  let pollutionRaw = 0;
  let cleanPoints = 0;

  let totalOwnedBuildings = 0;
  const ecoRes = computeResourceEcosystem(s);
  const dip = getDiplomacyBonuses(s);
  const citizenMods = computeCitizenEconomyModifiers(s, nowMs);

  const techMaintMult = 1 - getTechMaintReduction(s);
  const techEnergyMult = 1 + getTechEnergyBonus(s);
  const b = s.b || {};

  interface ActiveBuildingEval {
    d: BuildingDef;
    count: number;
    lvl: number;
    baseOut: number;
    skilledShare: number;
    inputCover: number;
  }
  const activeEvals: ActiveBuildingEval[] = [];

  for (const d of BUILDINGS) {
    const count = Math.max(0, Math.floor(Number(b[d.id]) || 0));
    if (count <= 0) continue;
    totalOwnedBuildings += count;
    const lvl = Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.floor(Number(s.gx?.lvl?.[d.id]) || 1)));
    const lvlMult = getBuildingLevelMultiplier(lvl);
    const bPol = getBuildingPolicyDef(getActiveBuildingPolicyId(s, d.id));
    const meta = BUILDING_META_OVERRIDES_16[d.id];
    const skilledShare = d.skilledShare ?? meta?.skilledShare ?? 0.25;
    const consumes = d.consumes || meta?.consumes;

    let inputCover = 1;
    if (consumes) {
      let cSum = 0;
      let cN = 0;
      for (const [rid, amt] of Object.entries(consumes)) {
        if ((Number(amt) || 0) <= 0) continue;
        cSum += ecoRes.resourceCoverage[rid as ResourceId] ?? 1;
        cN += 1;
      }
      if (cN > 0) {
        const tier = d.tier || meta?.tier || 'basic';
        const rawAvg = cSum / cN;
        inputCover = tier === 'basic' && d.cat === 'agriculture' ? Math.max(0.84, rawAvg) : rawAvg;
      }
    }

    const isCleanEnergy =
      d.id === 'solar_plants' ||
      d.id === 'wind_farms' ||
      d.id === 'offshore_wind' ||
      d.id === 'adv_solar_station' ||
      d.id === 'hydro_plant' ||
      d.id === 'geothermal_plant' ||
      d.id === 'battery_mega_facility';
    const isHeavyInd =
      d.id === 'steel_plants' ||
      d.id === 'steel_complex' ||
      d.id === 'heavy_industry' ||
      d.id === 'factories';
    const isRawExtract =
      d.id === 'farms' ||
      d.id === 'grain_mega_complex' ||
      d.id === 'steel_plants' ||
      d.id === 'steel_complex';

    let catIncomeMult = 1;
    if (d.cat === 'agriculture') {
      if (pAgr === 1) catIncomeMult *= 1.2;
      else if (pAgr === 2 && (d.id === 'food_plant' || d.id === 'dairy_plant' || d.id === 'grain_mega_complex')) {
        catIncomeMult *= 1.12;
      }
      if (pSci === 2) catIncomeMult *= 1.08;
      if (pRes === 2 && isRawExtract) catIncomeMult *= 0.95;
    } else if (d.cat === 'industry') {
      if (pInd === 1) catIncomeMult *= 1.18;
      else if (pInd === 2) catIncomeMult *= 1.1;
      if (pTrd === 2) catIncomeMult *= 1.15;
      else if (pTrd === 1) catIncomeMult *= 0.94;
      if (pDef === 2) catIncomeMult *= 1.04;
      if (pEnv === 2 && isHeavyInd) catIncomeMult *= 0.96;
      if (pRes === 2 && isRawExtract) catIncomeMult *= 0.95;
    } else if (d.cat === 'energy') {
      if (pNrg === 1 && isCleanEnergy) catIncomeMult *= 1.18;
      if (pEnv === 2 && isCleanEnergy) catIncomeMult *= 1.1;
    } else if (d.cat === 'infrastructure') {
      if (pInf === 1) catIncomeMult *= 1.1;
      if (pTrd === 1) catIncomeMult *= 1.16;
      else if (
        pTrd === 2 &&
        (d.id === 'ports' ||
          d.id === 'airports' ||
          d.id === 'logistics_center' ||
          d.id === 'deep_sea_port' ||
          d.id === 'intl_airport_terminal' ||
          d.id === 'trade_center')
      ) {
        catIncomeMult *= 0.92;
      }
      if (pMar === 1) catIncomeMult *= 1.1;
    } else if (d.cat === 'commercial') {
      if (pEmp === 2) catIncomeMult *= 1.08;
      if (pHlth === 2) catIncomeMult *= 0.97;
      if (pTrd === 1) catIncomeMult *= 1.16;
      if (pFin === 1) catIncomeMult *= 1.12;
      else if (pFin === 2) catIncomeMult *= 0.95;
      if (pMar === 2) catIncomeMult *= 1.08;
      if (pDig === 1) catIncomeMult *= 1.12;
      if (pTou === 1 && (d.id === 'intl_hotel' || d.id === 'luxury_boulevard')) catIncomeMult *= 1.14;
    } else if (d.cat === 'technology') {
      if (pEdu === 1) catIncomeMult *= 1.14;
      if (pAi === 1) catIncomeMult *= 1.14;
      if (pDig === 1) catIncomeMult *= 1.12;
      else if (pDig === 2) catIncomeMult *= 0.96;
      if (researchBoostActive) catIncomeMult *= 1.2;
    } else if (d.cat === 'healthcare_edu') {
      if (pEdu === 1) catIncomeMult *= 1.14;
      if (pSci === 2) catIncomeMult *= 1.08;
    } else if (d.cat === 'public_services') {
      if (pDef === 1) catIncomeMult *= 1.12;
    } else if (d.cat === 'residential') {
      if (pUrb === 1) catIncomeMult *= 1.12;
      else if (pUrb === 2) catIncomeMult *= 0.94;
      if (pHou === 2) catIncomeMult *= 1.1;
    } else if (d.cat === 'special') {
      if (pFin === 1) catIncomeMult *= 1.12;
      if (pTou === 1) catIncomeMult *= 1.14;
    }

    if (pAi === 2 && bPol.id === 'automated_floor') {
      catIncomeMult *= 0.94;
    }

    const baseOut = d.inc * count * lvlMult * catIncomeMult * bPol.incomeMult;
    sectorPotential[d.cat] += baseOut;
    activeEvals.push({ d, count, lvl, baseOut, skilledShare, inputCover });

    if (d.cat === 'residential' && d.capacity) {
      const urbCapMult = pUrb === 1 ? 1.12 : 1;
      housingCapacity += d.capacity * count * (1 + Math.pow(lvl - 1, 0.7) * 0.1) * urbCapMult;
    }
    if (d.cat === 'public_services') {
      safetyPoints +=
        count *
        (d.id === 'police_hq' || d.id === 'public_safety_hq'
          ? 4.5
          : d.id === 'fire_dept' || d.id === 'emergency_response_center'
            ? 3.5
            : 2.5);
    }
    if (d.hapDelta < 0) {
      const envCut = pEnv === 1 ? 0.75 : 1;
      pollutionRaw +=
        Math.abs(d.hapDelta) *
        count *
        envCut *
        (bPol.id === 'eco_operation' ? 0.55 : bPol.id === 'overtime_shift' ? 1.2 : 1);
    } else if (
      isCleanEnergy ||
      d.id === 'water_plant' ||
      d.id === 'smart_housing' ||
      d.id === 'eco_homes'
    ) {
      cleanPoints += count * 1.4;
    }

    if (d.energy > 0) {
      let gen = d.energy * count * (1 + Math.pow(lvl - 1, 0.72) * 0.12) * techEnergyMult;
      if (pNrg === 1 && isCleanEnergy) gen *= 1.18;
      if (pNrg === 2) gen *= 1.14;
      energySupply += gen;
    } else if (d.energy < 0) {
      let dem = Math.abs(d.energy) * count * (1 + Math.pow(lvl - 1, 0.65) * 0.06) * bPol.energyMult;
      if (d.cat === 'industry' && pInd === 2) dem *= 1.1;
      if (pAi === 1) dem *= 1.1;
      if (pDig === 1) dem *= 1.1;
      if (pUrb === 2) dem *= 0.92;
      energyDemand += dem;
    }

    let j = d.jobs * count * (1 + (lvl - 1) * 0.04) * bPol.jobsMult;
    if (d.cat === 'industry' && pInd === 2) j *= 0.92;
    if (pEmp === 1) j *= 1.12;
    jobsCreated += j;

    let m = d.maint * count * (1 + Math.pow(lvl - 1, 0.85) * 0.14) * techMaintMult * bPol.maintMult;
    if (d.cat === 'industry') {
      if (pInd === 1) m *= 1.12;
      if (pEnv === 1) m *= 1.1;
      if (pRes === 2) m *= 0.88;
    }
    if (d.cat === 'agriculture' && pAgr === 1) m *= 1.15;
    if (d.cat === 'healthcare_edu') {
      if (pEdu === 1) m *= 1.12;
      else if (pEdu === 2) m *= 1.22;
      if (pHlth === 1) m *= 1.14;
      else if (pHlth === 2) m *= 1.26;
    }
    if (d.id === 'power_stations' && pNrg === 1) m *= 1.12;
    if (d.cat === 'energy' && pNrg === 2) m *= 0.92;
    if (d.cat === 'infrastructure') {
      if (pInf === 1) m *= 1.15;
      if (pMar === 1) m *= 1.14;
      if (pRes === 1) m *= 1.1;
    }
    if (d.cat === 'technology' && pSci === 1) m *= 1.15;
    if (d.cat === 'public_services' && pDef === 1) m *= 1.14;
    if (d.cat === 'special' && pTou === 1) m *= 1.12;
    if (d.cat === 'residential' && pHou === 1) m *= 1.12;
    if (pInf === 2) m *= 0.9;
    maintCostRaw += m;
  }

  const energyRatio = energyDemand <= 0 ? 1.2 : energySupply / energyDemand;
  const energyFactor =
    energyRatio >= 1.15
      ? 1.05
      : energyRatio >= 1.0
        ? 1 + (energyRatio - 1) * 0.33
        : Math.max(0.62, 0.62 + 0.38 * energyRatio);
  const effEnergyFactor = activeDyn
    ? Math.max(0.58, Math.min(1.1, energyFactor * activeDyn.def.energyMult))
    : energyFactor;

  const popNow = Math.max(1, Number(s.pop) || 48);
  const laborPool = Math.max(15, Math.round(popNow * 12));
  const employmentRate = Math.max(0, Math.min(1, jobsCreated / laborPool));
  const unemploymentPct = Math.round((1 - employmentRate) * 1000) / 10;
  const employedWorkers = Math.min(laborPool, jobsCreated);
  const wf = computeWorkforceMetrics(s, jobsCreated, s.hap || 60);

  let empFactor =
    (0.86 + 0.24 * employmentRate) *
    (empBoostActive ? 1.2 : 1) *
    (pEdu === 1 ? 1.06 : 1) *
    (pHlth === 1 ? 1.04 : 1) *
    (pAi === 2 ? 1.06 : 1) *
    (pHou === 1 ? 1.1 : 1);
  empFactor = Math.max(0.75, Math.min(1.5, empFactor));

  const housingRatio = Number((housingCapacity / popNow).toFixed(2));
  const housingFactor = housingRatio >= 1 ? 1 + Math.min(0.04, (housingRatio - 1) * 0.04) : Math.max(0.9, 0.9 + housingRatio * 0.1);

  const pollutionLevel = Math.max(
    0,
    Math.min(100, Math.round(pollutionRaw * (hasTech(s, 'eco_catalysis') ? 0.7 : 1) - cleanPoints - (s.green || 0) * 0.4)),
  );
  const publicSafetyScore = Math.max(
    20,
    Math.min(100, Math.round(62 + safetyPoints - pollutionLevel * 0.18)),
  );

  // Productivity, Household Wages, Cost of Living & Purchasing Power
  const tCnt = techCount(s);
  const productivityIdx = Math.round(
    Math.max(
      70,
      Math.min(
        195,
        100 *
          wf.skilledRatio *
          wf.healthcareProductivity *
          (1 + (safeFinite(s.edu, 0) / 200)) *
          (1 + (safeFinite(s.rd, 0) / 180)) *
          (1 + Math.min(0.32, tCnt * 0.008)),
      ),
    ) * 10,
  ) / 10;

  const persistedMacro = s.macro ? normalizeMacroState(s.macro, nowMs) : null;
  const priceIndex = persistedMacro ? persistedMacro.priceIndex : 100;
  const laborTightnessWageMult = 0.88 + employmentRate * 0.28 + (pEmp === 2 ? 0.08 : 0);
  // Nominal wages adjust partially to productivity and price level (real purchasing power shrinks under sharp inflation)
  const nominalWageIdx =
    100 *
    (productivityIdx / 100) *
    laborTightnessWageMult *
    (0.62 + 0.38 * (priceIndex / 100));
  const taxPricePush =
    1 +
    (safeFinite(s.gst, 0) * 0.0028 +
      safeFinite(s.fuel, 0) * 0.0024 +
      safeFinite(s.duty, 0) * 0.002 +
      safeFinite(s.carbon, 0) * 0.0012 -
      safeFinite(s.wel, 0) * 0.0014 -
      safeFinite(s.transitSub, 0) * 0.0016);
  const livingCostIdx = Math.max(65, Math.min(260, Math.round(priceIndex * Math.max(0.84, taxPricePush) * 100) / 100));
  const purchasingPowerIdx = Math.max(
    40,
    Math.min(180, Math.round((nominalWageIdx / livingCostIdx) * 1000) / 10),
  );
  const realWage = Math.round(nominalWageIdx * 10) / 10;

  // Household consumption flows from employed wages, purchasing power, income tax headroom, and citizen sentiment
  const disposableRatio = Math.max(0.55, Math.min(1.12, 1 - Math.max(0, safeFinite(s.tax, 20) - 18) * 0.012));
  const confidencePropensity = Math.max(0.82, Math.min(1.16, citizenMods.productivityMod * (0.85 + (safeFinite(s.hap, 60) / 400))));
  const cycleState = persistedMacro?.cycle ?? 'stable';
  const cycleDemandMod =
    cycleState === 'expansion' ? 1.04 : cycleState === 'recession' ? 0.92 : cycleState === 'slowdown' ? 0.96 : 1;
  const householdConsumption =
    totalOwnedBuildings > 0
      ? Math.max(0, employedWorkers * (realWage / 100) * (purchasingPowerIdx / 100) * disposableRatio * confidencePropensity * cycleDemandMod * 0.95)
      : 0;

  const consumerDemandMult =
    (1 +
      Math.min(
        0.28,
        (b.markets || 0) * 0.012 +
          (b.shopping_centers || 0) * 0.025 +
          (b.intl_mall || 0) * 0.028 +
          (b.luxury_boulevard || 0) * 0.032 +
          (b.business_districts || 0) * 0.035 +
          (b.corporate_tower || 0) * 0.04 +
          (b.trading_tower || 0) * 0.04 +
          (b.intl_hotel || 0) * 0.022 +
          (b.national_stadium || 0) * 0.03,
      ) *
        (pEmp === 1 ? 1.04 : 1)) *
    Math.max(0.78, Math.min(1.18, 0.55 + (purchasingPowerIdx / 100) * 0.45 * confidencePropensity * cycleDemandMod));

  let baseTradeExportBonus =
    tradeTier * 0.05 +
    getTechTradeBonus(s) +
    dip.tradeBonusPct / 100 +
    citizenMods.tourismInvestmentBonus +
    Math.min(
      0.38,
      (b.ports || 0) * 0.02 +
        (b.airports || 0) * 0.03 +
        (b.intl_airport_terminal || 0) * 0.035 +
        (b.deep_sea_port || 0) * 0.035 +
        (b.food_plant || 0) * 0.008 +
        (b.logistics_center || 0) * 0.025 +
        (b.trade_center || 0) * 0.035 +
        (b.convention_center || 0) * 0.03 +
        (b.cargo_mega_hub || 0) * 0.04 +
        (b.inland_dry_port || 0) * 0.025,
    );
  const assetBonuses = getDiamondAssetBonuses(s);
  if (pInd === 1) baseTradeExportBonus += 0.1;
  if (pAgr === 2) baseTradeExportBonus += 0.12;
  if (pTrd === 1) baseTradeExportBonus += 0.16;
  if (pTrd === 2) baseTradeExportBonus -= 0.08;
  if (pFin === 1) baseTradeExportBonus += 0.06;
  if (pEnv === 2) baseTradeExportBonus += 0.04;
  if (pMar === 1) baseTradeExportBonus += 0.18;
  baseTradeExportBonus += assetBonuses.tradeBonus;
  baseTradeExportBonus = Math.max(-0.08, Math.min(0.72, baseTradeExportBonus));
  const tradeExportBonus = Math.max(
    -0.08,
    Math.min(0.72, baseTradeExportBonus + (growthBoostActive ? 0.2 : 0)),
  );
  const tradeImportDrag = pTrd === 1 ? 0.03 : 0;

  // Supply vs Demand Balance & Gradual Market Prices (Inflation & Deflation)
  const goodsSupplyPotential =
    sectorPotential.agriculture * 4.5 +
    sectorPotential.industry * 3.8 +
    sectorPotential.technology * 3.2 +
    sectorPotential.energy * 2.5 +
    employedWorkers * 0.48 +
    ecoRes.activeChains * 8;
  const supplyIdx =
    totalOwnedBuildings > 0
      ? Math.max(
          10,
          Math.round(
            (42 +
              goodsSupplyPotential *
                effEnergyFactor *
                ecoRes.resourceMult *
                (pAgr === 1 ? 1.08 : 1) *
                (pTrd === 1 ? 1.1 : 1) +
              ecoRes.surpluses.length * 16) *
              10,
          ) / 10,
        )
      : 100;
  const govtSpendSignal =
    (safeFinite(s.wel, 15) + safeFinite(s.edu, 8) + safeFinite(s.rd, 0) + safeFinite(s.transitSub, 0)) * 0.85;
  const demandIdx =
    totalOwnedBuildings > 0
      ? Math.max(
          10,
          Math.round(
            (40 +
              (householdConsumption * 0.44 +
                sectorPotential.commercial * 4.8 +
                sectorPotential.special * 3.2 +
                sectorPotential.industry * 0.9 +
                govtSpendSignal * 0.55) *
                (1 + Math.max(0, tradeExportBonus) * 0.45) *
                cycleDemandMod) *
              10,
          ) / 10,
        )
      : 100;
  const supplyDemandRatio = Math.max(0.45, Math.min(1.9, Math.round((supplyIdx / demandIdx) * 1000) / 1000));

  const ti = taxInfo(s);
  const demandImbalanceInf = (1 - supplyDemandRatio) * 16; // excess demand => +, excess supply => -
  const shortagePush = ecoRes.shortages.length * 1.15 + (energyRatio < 1 ? (1 - energyRatio) * 8.5 : 0);
  const taxCostPush = Math.max(0, ti.burden - 24) * 0.07 + safeFinite(s.gst, 0) * 0.08 + safeFinite(s.fuel, 0) * 0.07;
  const agrFoodSupplyOffset = Math.min(
    3.6,
    ((b.farms || 0) + (b.greenhouses || 0) + (b.automated_farm_complex || 0) + (b.global_food_ark || 0) * 2) * 0.1 +
      ((b.national_bank || 0) + (b.global_bullion_depository || 0)) * 0.35,
  );
  let eqInflationRate = 2.0 + demandImbalanceInf + shortagePush + taxCostPush - agrFoodSupplyOffset;
  if (pTax === 2) eqInflationRate *= 0.85;
  if (pAgr === 1) eqInflationRate -= 0.9;
  else if (pAgr === 2) eqInflationRate += 0.5;
  if (pTrd === 1) eqInflationRate -= 1.0;
  else if (pTrd === 2) eqInflationRate += 1.2;
  if (pNrg === 1) eqInflationRate -= 0.4;
  if (pFin === 1) eqInflationRate += 0.9;
  else if (pFin === 2) eqInflationRate -= 1.8;
  if (pRes === 1) eqInflationRate -= 0.8;
  if (cycleState === 'recession') eqInflationRate -= 1.2;
  else if (cycleState === 'expansion') eqInflationRate += 0.6;

  eqInflationRate = Math.max(-4.2, Math.min(22, eqInflationRate));
  const hasPersistedInflation = Boolean(persistedMacro && totalOwnedBuildings > 0 && persistedMacro.updatedAtMs > 0 && persistedMacro.prevGdp > 1000);
  const inflationRate = Number(
    Math.max(
      -4.5,
      Math.min(
        22,
        hasPersistedInflation
          ? persistedMacro!.inflationPct * 0.45 + eqInflationRate * 0.55
          : eqInflationRate,
      ),
    ).toFixed(2),
  );
  const inflationDrag =
    inflationRate >= 0
      ? Math.max(0.78, Math.min(1.02, 1 - Math.max(0, inflationRate - 2.8) * 0.014))
      : Math.max(0.84, Math.min(1.0, 1 + Math.max(-4, inflationRate + 0.4) * 0.032));

  // Second pass: compute true utilized production per active building using power, labor, input & demand linkages
  const commDemandUtil = Math.max(0.72, Math.min(1.12, 0.45 + (purchasingPowerIdx / 100) * 0.55 * cycleDemandMod));
  const supplyPressureUtil = Math.max(0.82, Math.min(1.08, 1.18 - supplyDemandRatio * 0.16));

  let weightedUtilNum = 0;
  let weightedUtilDen = 0;

  for (const ev of activeEvals) {
    const { d, baseOut, skilledShare, inputCover } = ev;
    const bPowerImpact =
      d.energy < 0
        ? Math.max(0.58, effEnergyFactor)
        : 1;
    const bLaborImpact =
      d.jobs > 0
        ? Math.max(0.72, Math.min(1.06, 0.72 + 0.28 * (wf.skilledRatio * skilledShare + (1 - skilledShare))))
        : 1;
    const bMarketImpact =
      d.cat === 'commercial' || d.cat === 'special'
        ? commDemandUtil
        : d.cat === 'industry' || d.cat === 'agriculture'
          ? supplyPressureUtil
          : 1;

    const utilRatio = Math.max(0.38, Math.min(1.06, inputCover * bPowerImpact * bLaborImpact * bMarketImpact));
    const realizedOut = baseOut * utilRatio;
    sectorRaw[d.cat] += realizedOut;
    weightedUtilNum += baseOut * utilRatio;
    weightedUtilDen += baseOut;
  }

  for (const k of Object.keys(sectorUtil) as ExcludeAllBuildingCategory[]) {
    sectorUtil[k] =
      sectorPotential[k] > 0
        ? Math.round(Math.max(35, Math.min(105, (sectorRaw[k] / sectorPotential[k]) * 100)))
        : 100;
  }

  const capacityUtilPct =
    weightedUtilDen > 0
      ? Math.round(Math.max(35, Math.min(105, (weightedUtilNum / weightedUtilDen) * 100)) * 10) / 10
      : 100;
  const downtimePenaltyPct = Math.max(0, Math.round((100 - Math.min(100, capacityUtilPct)) * 10) / 10);

  const rawBuildingSum = Object.values(sectorRaw).reduce((a, x) => a + x, 0);
  const baseGross = totalOwnedBuildings > 0 ? rawBuildingSum : 0;

  let prodMult =
    effEnergyFactor *
    empFactor *
    housingFactor *
    consumerDemandMult *
    inflationDrag *
    ecoRes.resourceMult *
    wf.skilledRatio *
    wf.healthcareProductivity *
    citizenMods.productivityMod *
    (1 + tradeExportBonus) *
    (1 - tradeImportDrag);
  if (prodBoostActive) prodMult *= 1.3;
  if (pTax === 1) prodMult *= 1.08;
  else if (pTax === 2) prodMult *= 0.96;

  const evMult = (worldEv ? worldEv.ev.m : 1) * (activeDyn ? activeDyn.def.incomeMult : 1);
  const gov = getGovDefinition(s);
  const subMult = activeSub?.def.incomeMult ?? 1;
  const gemBoost = gemBoostActive ? 2 : 1;
  const growthTradeLift = (1 + tradeExportBonus) / Math.max(0.5, 1 + baseTradeExportBonus);
  const tempMult = Math.min(2.5 / Math.max(1, growthTradeLift), shopBoostInfo.mult * gemBoost);

  const rankDef = RANKS[Math.max(MIN_RANK, Math.min(MAX_RANK, Math.floor(s.rank || MIN_RANK)))] || RANKS[MIN_RANK];
  const rankMult = 1 + (rankDef.incomeBonusPct || 0) / 100;

  const greenCount =
    (b.solar_plants || 0) +
    (b.wind_farms || 0) +
    (b.offshore_wind || 0) +
    (b.adv_solar_station || 0) +
    (b.highland_wind_array || 0) +
    (b.concentrated_solar_tower || 0);
  const greenSynergy = 1 + Math.min(0.42, greenCount * (s.green || 0) * 0.0025);
  const transitSynergy = 1 + Math.min(0.4, ((b.roads || 0) + (b.railways || 0) + (b.highway_network || 0) + (b.transit_hub || 0) + (b.hs_railway_station || 0) + (b.smart_transit_hub || 0) + (b.maglev_corridor || 0)) * (s.transitSub || 0) * 0.002);
  const rAndDSynergy = 1 + Math.min(0.35, ((b.research_centers || 0) + (b.universities || 0) + (b.central_lab || 0) + (b.space_center || 0) + (b.ai_research_campus || 0) + (b.quantum_lab || 0) + (b.national_space_center || 0) + (b.singularity_rnd_citadel || 0)) * 0.014);
  const fdiMult = 1 + dip.fdiBonusPct / 100;

  const nonRankMacroMult =
    ti.mult *
    (1 + (safeFinite(s.hap, 60) - 50) / 200) *
    rAndDSynergy *
    tempMult *
    (1 + safeFinite(s.edu, 0) / 200) *
    (1 + safeFinite(s.rd, 0) / 140) *
    greenSynergy *
    transitSynergy *
    (1 + safeFinite(s.fuel, 0) / 160) *
    (1 + stickerBonus(s)) *
    gxMultiplier(s) *
    evMult *
    gov.inc *
    subMult *
    getTechIncomeMult(s) *
    fdiMult *
    assetBonuses.incomeMult;

  const cappedNonRankMult = softCapMultiplier(nonRankMacroMult * prodMult, 4.5, 16);
  const totalMult = safeFinite(cappedNonRankMult * rankMult, 0);
  const buildingGross = Math.min(1e12, Math.max(0, safeFinite(baseGross * totalMult, 0)));

  const sectorIncome = { ...sectorRaw };
  for (const k of Object.keys(sectorIncome) as ExcludeAllBuildingCategory[]) {
    sectorIncome[k] = Math.min(1e12, Math.max(0, safeFinite(sectorIncome[k] * totalMult, 0)));
  }

  // Real operating costs: maintenance scales with upkeep & scarcity pressure; wages reflect actual employed workers
  const scarcityMaintMult = 1 + Math.min(0.25, ecoRes.shortages.length * 0.04) + (energyRatio < 1 ? (1 - energyRatio) * 0.2 : 0);
  const maintCost =
    buildingGross > 0
      ? Math.min(buildingGross * 0.45, maintCostRaw * Math.max(0.75, ti.mult * 0.48) * scarcityMaintMult)
      : 0;
  const salaryScale = 0.013 * (realWage / 100) * (pEmp === 2 ? 1.12 : 1);
  const salaryCost =
    buildingGross > 0
      ? Math.min(buildingGross * 0.34, employedWorkers * salaryScale)
      : 0;
  const policySpendShare = Math.min(
    0.55,
    (((safeFinite(s.wel, 0) + safeFinite(s.edu, 0)) * 0.65 + safeFinite(s.rd, 0) * 0.5 + safeFinite(s.green, 0) * 0.4 + safeFinite(s.transitSub, 0) * 0.35) / 100) * gov.wel,
  );
  const welfareCost = buildingGross * policySpendShare;
  const megaMaintCost = Math.min(buildingGross * 0.08, computeMegaProjectMaintPerSec(s));
  const storageCost = Math.min(buildingGross * 0.05, ecoRes.storageMaintCost);

  const preDebtNet = buildingGross - maintCost - salaryCost - welfareCost - storageCost - megaMaintCost;

  // Real Value-Added GDP (NO raw capitalEquity purchase price inflation, NO dependency on wallet cash)
  const utilizedGoodsFlow =
    sectorIncome.agriculture + sectorIncome.industry + sectorIncome.energy + sectorIncome.technology;
  const utilizedServicesFlow =
    sectorIncome.healthcare_edu + sectorIncome.public_services + sectorIncome.infrastructure + sectorIncome.special;
  const utilizedCommercialFlow = sectorIncome.commercial + sectorIncome.residential;
  const productionValueAdded = utilizedGoodsFlow * 185 + utilizedServicesFlow * 165 + utilizedCommercialFlow * 155;
  const consumptionValueAdded = householdConsumption * 96 * Math.max(0.8, 1 + (purchasingPowerIdx - 100) / 300);
  const laborProductivityGdp =
    employedWorkers * 44 * (productivityIdx / 100) * (capacityUtilPct / 100) +
    tCnt * 2_400 * (0.45 + 0.55 * (capacityUtilPct / 100));
  const baseSubsistenceGdp =
    totalOwnedBuildings > 0
      ? Math.min(28_000, popNow * 210 * (0.4 + 0.6 * employmentRate))
      : 1_000;
  const netTradeGdpFactor = Math.max(0.82, 1 + (tradeExportBonus - tradeImportDrag) * 0.25);

  const realGdp =
    totalOwnedBuildings > 0
      ? Math.max(
          1000,
          Math.min(
            MAX_CLOUD_CASH,
            Math.floor((productionValueAdded + consumptionValueAdded + laborProductivityGdp + baseSubsistenceGdp) * netTradeGdpFactor),
          ),
        )
      : 1000;

  const stabilityScore = computeNationalStability(s, energyRatio, inflationRate, realGdp);
  const bondLimits = getBondLimits(s, realGdp, stabilityScore);
  const bondInterestCost = Math.min(Math.max(0, Math.max(0, preDebtNet) * 0.35), bondLimits.interestPerSec);
  const net = safeFinite(preDebtNet - bondInterestCost, 0);

  const totalOpEx = maintCost + salaryCost + welfareCost + storageCost + megaMaintCost + bondInterestCost;
  const operatingMarginPct =
    buildingGross > 0
      ? Math.round(((buildingGross - totalOpEx) / buildingGross) * 1000) / 10
      : 0;

  // Derive GDP growth trend & Cycle explanation accurately for dashboards
  const rollingGrowthPct = persistedMacro
    ? persistedMacro.gdpGrowthPct
    : totalOwnedBuildings > 0 && Array.isArray(s.hist) && s.hist.length >= 2
      ? Math.round(((realGdp - Math.max(1, s.hist[Math.max(0, s.hist.length - 2)])) / Math.max(1, s.hist[Math.max(0, s.hist.length - 2)])) * 1000) / 10
      : 0;
  const cycleReport = classifyEconomicCycle({
    gdpGrowthPct: rollingGrowthPct,
    capacityUtilPct,
    inflationRate,
    unemploymentPct,
    stabilityScore,
    net,
    prevCycle: cycleState,
    totalOwnedBuildings,
  });

  const result: EconomySnapshot = {
    gross: buildingGross,
    net,
    buildingGross,
    maintCost,
    salaryCost,
    welfareCost,
    energySupply: Math.round(energySupply),
    energyDemand: Math.round(energyDemand),
    energyRatio: Number(energyRatio.toFixed(2)),
    energyFactor: Number(effEnergyFactor.toFixed(3)),
    jobsCreated: Math.round(jobsCreated),
    laborPool,
    employmentRate: Number(employmentRate.toFixed(3)),
    housingCapacity: Math.round(housingCapacity),
    housingRatio,
    publicSafetyScore,
    pollutionLevel,
    inflationRate,
    inflationDrag: Number(inflationDrag.toFixed(3)),
    tradeExportBonus: Number(tradeExportBonus.toFixed(3)),
    tradeImportDrag,
    consumerDemandMult: Number(consumerDemandMult.toFixed(3)),
    prodMult: Number(prodMult.toFixed(3)),
    buildSpeedMult: Number(getBuildSpeedMultiplier(s, nowMs).toFixed(2)),
    researchCostMult: Number(getResearchCostMult(s, nowMs).toFixed(2)),
    researchSpeedMult: Number(getResearchSpeedMult(s, nowMs).toFixed(2)),
    realGdp,
    sectorIncome,
    skilledJobs: wf.skilledJobs,
    skilledSupply: wf.skilledSupply,
    skilledRatio: wf.skilledRatio,
    healthcareProductivity: wf.healthcareProductivity,
    bondInterestCost,
    megaMaintCost,
    resourceMult: ecoRes.resourceMult,
    resourceCap: ecoRes.storageCap,
    fdiBonusPct: dip.fdiBonusPct,
    stabilityScore,
    netBudget: net,
    resourceNet: ecoRes.net,
    citizenMult: citizenMods.productivityMod,
    citizenConfidencePct: citizenMods.confidencePctDisplay,
    priceIndex: Math.round(priceIndex * 10) / 10,
    livingCostIdx,
    realWage,
    purchasingPowerIdx,
    supplyIdx,
    demandIdx,
    supplyDemandRatio,
    capacityUtilPct,
    unemploymentPct,
    operatingMarginPct,
    downtimePenaltyPct,
    householdConsumption: Math.round(householdConsumption * 10) / 10,
    productivityIdx,
    cycle: cycleReport.cycle,
    cycleReason: cycleReport.cycleReason,
    gdpGrowthPct: rollingGrowthPct,
    sectorUtil,
  };

  if (!perStateMap) {
    perStateMap = new Map();
    SNAPSHOT_WEAK_CACHE.set(s, perStateMap);
  }
  perStateMap.set(cacheKey, result);
  lastStructuralSnapshot = { state: s, cacheKey, cashVal, snapshot: result };
  return result;
}

// ---------- Player Ranks (1..25, multi-factor economic gates) ----------

export interface RankEligibility {
  def: RankDef;
  eligible: boolean;
  seqOk: boolean;
  alreadyOwned: boolean;
  gdpNow: number;
  buildingsNow: number;
  hapNow: number;
  techNow: number;
  cashNow: number;
  missingGdp: number;
  missingBuildings: number;
  missingHap: number;
  missingTech: number;
  missingCash: number;
  reason?: string;
}

export function getRankEligibility(s: GameState, targetRankId: number): RankEligibility {
  const def = RANKS[targetRankId] || RANKS[MIN_RANK];
  const currentRank = Math.max(MIN_RANK, Math.min(MAX_RANK, Math.floor(Number(s.rank) || MIN_RANK)));
  const alreadyOwned = currentRank >= targetRankId;
  const seqOk = targetRankId === currentRank + 1;

  const snap = computeEconomySnapshot(s, { ignoreTempBoosters: true });
  const gdpNow = snap.realGdp;
  const buildingsNow = totalBuildings(s);
  const hapNow = Math.round(s.hap || 0);
  const techNow = techCount(s);
  const cashNow = Math.max(0, Math.floor(Number(s.cash) || 0));

  const missingGdp = Math.max(0, def.minGdp - gdpNow);
  const missingBuildings = Math.max(0, def.minBuildings - buildingsNow);
  const missingHap = Math.max(0, def.minHap - hapNow);
  const missingTech = Math.max(0, def.minTech - techNow);
  const missingCash = Math.max(0, def.cost - cashNow);

  let reason: string | undefined;
  if (targetRankId <= MIN_RANK || targetRankId > MAX_RANK) {
    reason = 'Invalid rank';
  } else if (alreadyOwned) {
    reason = 'Already unlocked';
  } else if (!seqOk) {
    reason = `Unlock Rank ${currentRank + 1} first`;
  } else if (missingGdp > 0) {
    reason = `Need ₨ ${def.minGdp.toLocaleString('en-US')} Real GDP`;
  } else if (missingBuildings > 0) {
    reason = `Need ${def.minBuildings} national buildings`;
  } else if (missingHap > 0) {
    reason = `Need ${def.minHap}% citizen happiness`;
  } else if (missingTech > 0) {
    reason = `Need ${def.minTech} researched tech(s)`;
  } else if (missingCash > 0) {
    reason = 'Not enough Coins';
  }

  return {
    def,
    eligible: !alreadyOwned && seqOk && missingGdp === 0 && missingBuildings === 0 && missingHap === 0 && missingTech === 0 && missingCash === 0 && targetRankId > MIN_RANK && targetRankId <= MAX_RANK,
    seqOk,
    alreadyOwned,
    gdpNow,
    buildingsNow,
    hapNow,
    techNow,
    cashNow,
    missingGdp,
    missingBuildings,
    missingHap,
    missingTech,
    missingCash,
    reason,
  };
}

export const MAX_PLAYER_LEVEL = 250;

export interface PlayerLevelInfo {
  level: number;
  xp: number;
  levelStartXp: number;
  nextLevelXp: number;
  xpIntoLevel: number;
  xpRequiredForNext: number;
  progressPct: number;
  isMaxLevel: boolean;
}

function cumulativeXpForLevel(level: number): number {
  if (level <= 1) return 0;
  const k = Math.min(MAX_PLAYER_LEVEL, Math.floor(level)) - 1;
  // Arithmetic sum of per-level steps (80 + i * 12) for i = 0 .. k-1
  return k * 80 + 6 * k * (k - 1);
}

export function getPlayerLevelInfo(s: GameState): PlayerLevelInfo {
  const snap = computeEconomySnapshot(s, { ignoreTempBoosters: true });
  const gdpVal = Math.max(1000, Number(snap.realGdp) || 1000);
  const logGdpXp = Math.max(0, Math.log10(gdpVal / 1000)) * 900;
  const blds = totalBuildings(s);
  const bldXp = blds * 28;
  let upgradeLevels = 0;
  for (const [id, count] of Object.entries(s.b || {})) {
    if ((Number(count) || 0) > 0) {
      upgradeLevels += Math.max(0, Math.floor(Number(s.gx?.lvl?.[id]) || 1) - 1);
    }
  }
  const upgradeXp = upgradeLevels * 18;
  const rankXp = Math.max(0, Math.floor(Number(s.rank) || MIN_RANK) - 1) * 320;
  const researchedXp = techCount(s) * 180;
  const megaCompleted = Array.isArray(s.megaProjects)
    ? s.megaProjects.filter((m) => m.claimed || m.status === 'done').length
    : 0;
  const megaXp = megaCompleted * 350;

  const xp = Math.max(0, Math.floor(logGdpXp + bldXp + upgradeXp + rankXp + researchedXp + megaXp));

  let level = 1;
  for (let l = 2; l <= MAX_PLAYER_LEVEL; l++) {
    if (xp >= cumulativeXpForLevel(l)) {
      level = l;
    } else {
      break;
    }
  }

  const isMaxLevel = level >= MAX_PLAYER_LEVEL;
  const levelStartXp = cumulativeXpForLevel(level);
  const nextLevelXp = isMaxLevel ? levelStartXp : cumulativeXpForLevel(level + 1);
  const xpIntoLevel = Math.max(0, xp - levelStartXp);
  const xpRequiredForNext = isMaxLevel ? 1 : Math.max(1, nextLevelXp - levelStartXp);
  const progressPct = isMaxLevel
    ? 100
    : Math.max(0, Math.min(100, (xpIntoLevel / xpRequiredForNext) * 100));

  return {
    level,
    xp,
    levelStartXp,
    nextLevelXp,
    xpIntoLevel,
    xpRequiredForNext,
    progressPct,
    isMaxLevel,
  };
}

// ---------- Idempotent Legacy Migrations ----------

interface LegacyProvinceShape {
  slot?: unknown;
  paidPrice?: unknown;
  allocTotal?: unknown;
  gdp?: unknown;
  pop?: unknown;
}

export function migrateRanksV2OneTime(s: GameState): GameState {
  if (Number(s.mig?.[RANK_V2_MIGRATION_KEY]) > 0) {
    return {
      ...s,
      rank: Math.max(MIN_RANK, Math.min(MAX_RANK, Math.floor(Number(s.rank) || MIN_RANK))),
      mig: { ...(s.mig || {}), [RANK_V2_MIGRATION_KEY]: 1 },
    };
  }
  const curRank = Math.max(MIN_RANK, Math.min(MAX_RANK, Math.floor(Number(s.rank) || MIN_RANK)));
  const mappedRank = LEGACY_RANK_V2_MAP[curRank] ?? curRank;
  const finalRank = Math.max(curRank, Math.min(MAX_RANK, mappedRank));
  return {
    ...s,
    rank: finalRank,
    mig: { ...(s.mig || {}), [RANK_V2_MIGRATION_KEY]: 1 },
  };
}

export function migrateLegacySaveToNational(
  raw: Record<string, unknown>,
  s: GameState,
): GameState {
  const rawMilestones = (raw.milestones && typeof raw.milestones === 'object' ? raw.milestones : {}) as Record<string, unknown>;
  if (Number(rawMilestones[LEGACY_PROVINCE_MIGRATED_KEY]) > 0) {
    return migrateRanksV2OneTime({
      ...s,
      rank: Math.max(MIN_RANK, s.rank || MIN_RANK),
      milestones: { ...(s.milestones || {}), [LEGACY_PROVINCE_MIGRATED_KEY]: 1 },
    });
  }

  const rawB = (raw.b && typeof raw.b === 'object' ? raw.b : {}) as Record<string, unknown>;
  const rawLvl = (
    raw.gx &&
    typeof raw.gx === 'object' &&
    (raw.gx as Record<string, unknown>).lvl &&
    typeof (raw.gx as Record<string, unknown>).lvl === 'object'
      ? (raw.gx as Record<string, unknown>).lvl
      : {}
  ) as Record<string, unknown>;

  const nextB = { ...s.b };
  const nextLvl = { ...s.gx.lvl };

  for (const [legacyKey, targetId] of Object.entries(LEGACY_BUILDING_MIGRATION_MAP)) {
    const qty = Math.floor(Number(rawB[legacyKey]));
    if (Number.isFinite(qty) && qty > 0) {
      nextB[targetId] = Math.min(10_000, (nextB[targetId] || 0) + qty);
      const oldLvl = Math.floor(Number(rawLvl[legacyKey]));
      if (Number.isFinite(oldLvl) && oldLvl >= 1 && oldLvl <= MAX_BUILDING_LEVEL) {
        nextLvl[targetId] = Math.max(nextLvl[targetId] || 1, oldLvl);
      }
    }
  }

  let cashBonus = 0;
  let popBonus = 0;
  let migratedProvCount = 0;
  const legacyProvs = Array.isArray(raw.provinces) ? (raw.provinces as LegacyProvinceShape[]) : [];
  for (const p of legacyProvs) {
    if (!p || typeof p !== 'object') continue;
    migratedProvCount += 1;
    const slot = Math.max(1, Math.floor(Number(p.slot) || 1));
    const paid = Math.max(0, Number(p.paidPrice) || 0);
    const alloc = Math.max(0, Number(p.allocTotal) || 0);
    const gdp = Math.max(0, Number(p.gdp) || 0);
    const pPop = Math.max(0, Number(p.pop) || 0);

    if (slot > 1) {
      cashBonus += Math.round(paid * 0.5 + alloc * 0.8 + gdp * 0.25);
      popBonus += Math.max(1, Math.round(pPop * 0.5));
    } else {
      cashBonus += Math.round(alloc * 0.8);
    }
  }

  cashBonus = Math.min(2e12, Math.max(0, Math.floor(cashBonus)));
  popBonus = Math.min(500, Math.max(0, popBonus));

  const nextLog = Array.isArray(s.gx?.log) ? [...s.gx.log] : [];
  if (migratedProvCount > 0 || Object.keys(rawB).some((k) => k in LEGACY_BUILDING_MIGRATION_MAP && Number(rawB[k]) > 0)) {
    const summary =
      cashBonus > 0
        ? `National Charter migration: consolidated ${migratedProvCount || 1} region(s) (+₨ ${cashBonus.toLocaleString('en-US')})`.slice(0, 120)
        : 'National Charter migration: consolidated buildings into unified national economy';
    nextLog.unshift(summary);
  }

  return migrateRanksV2OneTime({
    ...s,
    cash: Math.min(1e13, Math.max(0, (s.cash || 0) + cashBonus)),
    pop: Math.min(100_000, Math.max(1, (s.pop || 48) + popBonus)),
    rank: Math.max(MIN_RANK, s.rank || MIN_RANK),
    b: nextB,
    gx: {
      ...s.gx,
      lvl: nextLvl,
      log: nextLog.slice(0, 8),
    },
    milestones: {
      ...(s.milestones || {}),
      [LEGACY_PROVINCE_MIGRATED_KEY]: 1,
    },
  });
}
