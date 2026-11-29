export interface AiUpgradeLevelDef {
  level: number;
  name: string;
  dailyMessages: number;
  baseDiamondsCost: number;
  description: string;
}

/**
 * Central configurable AI Assistant tier & allowance table.
 * All daily message limits and base Diamond prices live here.
 */
export const AI_UPGRADE_LEVELS: readonly AiUpgradeLevelDef[] = [
  {
    level: 0,
    name: 'Starter',
    dailyMessages: 10,
    baseDiamondsCost: 0,
    description: 'Included baseline daily allowance for every nation.',
  },
  {
    level: 1,
    name: 'Level 1',
    dailyMessages: 20,
    baseDiamondsCost: 100,
    description: 'Double your daily advisor consultations.',
  },
  {
    level: 2,
    name: 'Level 2',
    dailyMessages: 35,
    baseDiamondsCost: 250,
    description: 'Expanded planning capacity for growing cities.',
  },
  {
    level: 3,
    name: 'Level 3',
    dailyMessages: 50,
    baseDiamondsCost: 500,
    description: 'Dedicated daily strategy briefings across sectors.',
  },
  {
    level: 4,
    name: 'Level 4',
    dailyMessages: 75,
    baseDiamondsCost: 900,
    description: 'High-frequency policy & supply-chain analysis.',
  },
  {
    level: 5,
    name: 'Level 5',
    dailyMessages: 100,
    baseDiamondsCost: 1500,
    description: 'Cabinet-grade treasury & expansion guidance.',
  },
  {
    level: 6,
    name: 'Level 6',
    dailyMessages: 150,
    baseDiamondsCost: 2500,
    description: 'Deep economic modeling for regional powers.',
  },
  {
    level: 7,
    name: 'Level 7',
    dailyMessages: 200,
    baseDiamondsCost: 4000,
    description: 'Continuous strategic modeling for industrial giants.',
  },
  {
    level: 8,
    name: 'Level 8',
    dailyMessages: 300,
    baseDiamondsCost: 6500,
    description: 'High-volume research, diplomacy & fiscal optimization.',
  },
  {
    level: 9,
    name: 'Level 9',
    dailyMessages: 400,
    baseDiamondsCost: 10000,
    description: 'Superpower advisory desk with deep daily throughput.',
  },
  {
    level: 10,
    name: 'Level 10',
    dailyMessages: 500,
    baseDiamondsCost: 15000,
    description: 'Maximum sovereign AI Assistant daily capacity.',
  },
] as const;

export const MAX_AI_UPGRADE_LEVEL = AI_UPGRADE_LEVELS.length - 1;
export const STARTER_DAILY_AI_LIMIT = AI_UPGRADE_LEVELS[0].dailyMessages;

export const AI_CHAT_LIMITS = {
  maxQuestionChars: 1000,
  maxHistoryTurnsForContext: 16,
  maxHistoryItemChars: 1200,
  cooldownMs: 2500,
  reservationTtlMs: 45_000,
  maxConversationsList: 30,
  messagesPageSize: 50,
  maxConversationTitleChars: 64,
} as const;

export const AI_GDP_PRICING_CONFIG = {
  /** GDP at or below this threshold pays exactly 1.0x base Diamond cost. */
  baselineGdp: 100_000,
  /** Maximum valid game GDP used for scaling (aligned with rules.ts / firestore.rules 1e13 cap). */
  maxGdp: 10_000_000_000_000,
  /** Additional multiplier per order of magnitude (10x GDP) above baselineGdp. */
  perDecadeSlope: 0.5,
  /** Hard upper bound on GDP multiplier to prevent unreasonable pricing. */
  maxMultiplier: 6.0,
  /** Absolute maximum Diamond price for any single upgrade. */
  maxFinalDiamonds: 250_000,
} as const;

export interface AiUpgradePriceQuote {
  level: number;
  baseDiamondsCost: number;
  gdpUsed: number;
  multiplier: number;
  tierLabel: string;
  finalDiamonds: number;
}

export function sanitizeCountryGdp(rawGdp: unknown): number {
  const n = Number(rawGdp);
  if (!Number.isFinite(n) || n <= 0) return 1_000;
  return Math.max(1_000, Math.min(AI_GDP_PRICING_CONFIG.maxGdp, Math.floor(n)));
}

export function getGdpPricingTierLabel(gdp: number): string {
  const cleanGdp = sanitizeCountryGdp(gdp);
  if (cleanGdp <= AI_GDP_PRICING_CONFIG.baselineGdp) return 'Starter Economy (1.0×)';
  if (cleanGdp < 10_000_000) return 'Emerging Nation';
  if (cleanGdp < 1_000_000_000) return 'Industrial Economy';
  if (cleanGdp < 100_000_000_000) return 'Global Powerhouse';
  return 'Sovereign Superpower';
}

function roundScaledDiamonds(raw: number): number {
  if (raw <= 0) return 0;
  if (raw < 200) return Math.round(raw);
  if (raw < 2_000) return Math.round(raw / 5) * 5;
  if (raw < 20_000) return Math.round(raw / 10) * 10;
  return Math.round(raw / 25) * 25;
}

/**
 * Calculates the GDP-scaled Diamond price for an AI daily limit upgrade.
 * Uses the nation's real GDP and enforces strict overflow & ceiling bounds.
 */
export function calculateAiUpgradePrice(params: {
  baseDiamondsCost: number;
  gdp: number;
  level?: number;
}): AiUpgradePriceQuote {
  const level = Math.max(0, Math.min(MAX_AI_UPGRADE_LEVEL, Math.floor(Number(params.level) || 0)));
  const base = Math.max(0, Math.floor(Number(params.baseDiamondsCost) || 0));
  const gdpUsed = sanitizeCountryGdp(params.gdp);

  if (base === 0) {
    return {
      level,
      baseDiamondsCost: 0,
      gdpUsed,
      multiplier: 1,
      tierLabel: getGdpPricingTierLabel(gdpUsed),
      finalDiamonds: 0,
    };
  }

  let multiplier = 1;
  if (gdpUsed > AI_GDP_PRICING_CONFIG.baselineGdp) {
    const decadesAbove = Math.log10(gdpUsed / AI_GDP_PRICING_CONFIG.baselineGdp);
    multiplier = Math.min(
      AI_GDP_PRICING_CONFIG.maxMultiplier,
      1 + Math.max(0, decadesAbove) * AI_GDP_PRICING_CONFIG.perDecadeSlope,
    );
  }
  const roundedMultiplier = Math.round(multiplier * 100) / 100;
  const rawPrice = base * roundedMultiplier;
  const finalDiamonds = Math.max(
    base,
    Math.min(AI_GDP_PRICING_CONFIG.maxFinalDiamonds, roundScaledDiamonds(rawPrice)),
  );

  return {
    level,
    baseDiamondsCost: base,
    gdpUsed,
    multiplier: roundedMultiplier,
    tierLabel: getGdpPricingTierLabel(gdpUsed),
    finalDiamonds,
  };
}

export function getAiUpgradeLevelDef(level: number): AiUpgradeLevelDef {
  const idx = Math.max(0, Math.min(MAX_AI_UPGRADE_LEVEL, Math.floor(Number(level) || 0)));
  return AI_UPGRADE_LEVELS[idx];
}

export function getNextAiUpgradeDef(currentLevel: number): AiUpgradeLevelDef | null {
  const cur = Math.max(0, Math.min(MAX_AI_UPGRADE_LEVEL, Math.floor(Number(currentLevel) || 0)));
  if (cur >= MAX_AI_UPGRADE_LEVEL) return null;
  return AI_UPGRADE_LEVELS[cur + 1] ?? null;
}

/**
 * Returns the UTC day key ('YYYY-MM-DD') for consistent worldwide daily resets.
 */
export function getUtcDayKey(nowMs = Date.now()): string {
  const safeMs = Number.isFinite(nowMs) ? nowMs : Date.now();
  return new Date(safeMs).toISOString().slice(0, 10);
}

/**
 * Returns the UTC epoch ms for the next midnight (00:00:00.000Z) reset.
 */
export function getNextUtcResetMs(nowMs = Date.now()): number {
  const safeMs = Number.isFinite(nowMs) ? nowMs : Date.now();
  const d = new Date(safeMs);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0, 0);
}

export interface AiReservationEntry {
  id: string;
  atMs: number;
}

export interface AiQuotaDocState {
  upgradeLevel?: number;
  dayKey?: string;
  usedToday?: number;
  reservations?: AiReservationEntry[];
  lastRequestMs?: number;
  totalMessagesAllTime?: number;
}

export interface AiQuotaStatusSnapshot {
  upgradeLevel: number;
  levelName: string;
  dailyLimit: number;
  usedToday: number;
  activeReserved: number;
  remainingToday: number;
  dayKey: string;
  resetAtMs: number;
  totalMessagesAllTime: number;
  canSend: boolean;
}

export function normalizeAiQuotaDoc(
  raw: AiQuotaDocState | null | undefined,
  nowMs = Date.now(),
): {
  upgradeLevel: number;
  dayKey: string;
  usedToday: number;
  reservations: AiReservationEntry[];
  lastRequestMs: number;
  totalMessagesAllTime: number;
} {
  const todayKey = getUtcDayKey(nowMs);
  const upgradeLevel = Math.max(
    0,
    Math.min(MAX_AI_UPGRADE_LEVEL, Math.floor(Number(raw?.upgradeLevel) || 0)),
  );
  const sameDay = raw?.dayKey === todayKey;
  const usedToday = sameDay ? Math.max(0, Math.floor(Number(raw?.usedToday) || 0)) : 0;

  const rawReservations = sameDay && Array.isArray(raw?.reservations) ? raw.reservations : [];
  const reservations: AiReservationEntry[] = [];
  for (const item of rawReservations) {
    if (!item || typeof item !== 'object') continue;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const atMs = Number(item.atMs);
    if (!id || !Number.isFinite(atMs)) continue;
    if (nowMs - atMs >= 0 && nowMs - atMs < AI_CHAT_LIMITS.reservationTtlMs) {
      reservations.push({ id, atMs });
    }
  }

  return {
    upgradeLevel,
    dayKey: todayKey,
    usedToday,
    reservations,
    lastRequestMs: Math.max(0, Math.floor(Number(raw?.lastRequestMs) || 0)),
    totalMessagesAllTime: Math.max(0, Math.floor(Number(raw?.totalMessagesAllTime) || 0)),
  };
}

export function computeAiQuotaStatus(
  raw: AiQuotaDocState | null | undefined,
  nowMs = Date.now(),
): AiQuotaStatusSnapshot {
  const norm = normalizeAiQuotaDoc(raw, nowMs);
  const levelDef = getAiUpgradeLevelDef(norm.upgradeLevel);
  const dailyLimit = levelDef.dailyMessages;
  const occupied = norm.usedToday + norm.reservations.length;
  const remainingToday = Math.max(0, dailyLimit - occupied);

  return {
    upgradeLevel: norm.upgradeLevel,
    levelName: levelDef.name,
    dailyLimit,
    usedToday: Math.min(dailyLimit, norm.usedToday),
    activeReserved: norm.reservations.length,
    remainingToday,
    dayKey: norm.dayKey,
    resetAtMs: getNextUtcResetMs(nowMs),
    totalMessagesAllTime: norm.totalMessagesAllTime,
    canSend: remainingToday > 0,
  };
}

export type SlotReservationResult =
  | {
      allowed: true;
      nextDoc: {
        upgradeLevel: number;
        dayKey: string;
        usedToday: number;
        reservations: AiReservationEntry[];
        lastRequestMs: number;
        totalMessagesAllTime: number;
      };
      statusAfterReserve: AiQuotaStatusSnapshot;
    }
  | {
      allowed: false;
      code: 'RATE_COOLDOWN' | 'DAILY_LIMIT_REACHED';
      retryAfterSec: number;
      reason: string;
      status: AiQuotaStatusSnapshot;
    };

/**
 * Atomically reserves an in-flight AI message slot without incrementing usedToday yet.
 * Call commitAiUsageSlot() after Gemini returns a valid response, or releaseAiUsageSlot() if Gemini fails.
 */
export function reserveAiUsageSlot(params: {
  prev: AiQuotaDocState | null | undefined;
  reservationId: string;
  nowMs?: number;
}): SlotReservationResult {
  const nowMs = params.nowMs ?? Date.now();
  const norm = normalizeAiQuotaDoc(params.prev, nowMs);
  const status = computeAiQuotaStatus(norm, nowMs);

  if (norm.lastRequestMs > 0 && nowMs - norm.lastRequestMs < AI_CHAT_LIMITS.cooldownMs) {
    const retryAfterSec = Math.max(
      1,
      Math.ceil((AI_CHAT_LIMITS.cooldownMs - (nowMs - norm.lastRequestMs)) / 1000),
    );
    return {
      allowed: false,
      code: 'RATE_COOLDOWN',
      retryAfterSec,
      reason: `Please wait ${retryAfterSec}s before sending another message.`,
      status,
    };
  }

  if (status.remainingToday <= 0) {
    const retryAfterSec = Math.max(1, Math.ceil((status.resetAtMs - nowMs) / 1000));
    return {
      allowed: false,
      code: 'DAILY_LIMIT_REACHED',
      retryAfterSec,
      reason: 'You have used all your AI messages for today.',
      status,
    };
  }

  const nextDoc = {
    upgradeLevel: norm.upgradeLevel,
    dayKey: norm.dayKey,
    usedToday: norm.usedToday,
    reservations: [...norm.reservations, { id: params.reservationId, atMs: nowMs }],
    lastRequestMs: Math.floor(nowMs),
    totalMessagesAllTime: norm.totalMessagesAllTime,
  };

  return {
    allowed: true,
    nextDoc,
    statusAfterReserve: computeAiQuotaStatus(nextDoc, nowMs),
  };
}

export function commitAiUsageSlot(params: {
  prev: AiQuotaDocState | null | undefined;
  reservationId: string;
  reserveDayKey: string;
  nowMs?: number;
}) {
  const nowMs = params.nowMs ?? Date.now();
  const norm = normalizeAiQuotaDoc(params.prev, nowMs);
  const filtered = norm.reservations.filter((r) => r.id !== params.reservationId);
  const sameDay = norm.dayKey === params.reserveDayKey;
  const nextUsed = sameDay ? norm.usedToday + 1 : 1;

  const nextDoc = {
    upgradeLevel: norm.upgradeLevel,
    dayKey: norm.dayKey,
    usedToday: nextUsed,
    reservations: filtered,
    lastRequestMs: norm.lastRequestMs,
    totalMessagesAllTime: norm.totalMessagesAllTime + 1,
  };

  return {
    nextDoc,
    status: computeAiQuotaStatus(nextDoc, nowMs),
  };
}

export function releaseAiUsageSlot(params: {
  prev: AiQuotaDocState | null | undefined;
  reservationId: string;
  nowMs?: number;
}) {
  const nowMs = params.nowMs ?? Date.now();
  const norm = normalizeAiQuotaDoc(params.prev, nowMs);
  const filtered = norm.reservations.filter((r) => r.id !== params.reservationId);

  const nextDoc = {
    upgradeLevel: norm.upgradeLevel,
    dayKey: norm.dayKey,
    usedToday: norm.usedToday,
    reservations: filtered,
    lastRequestMs: norm.lastRequestMs,
    totalMessagesAllTime: norm.totalMessagesAllTime,
  };

  return {
    nextDoc,
    status: computeAiQuotaStatus(nextDoc, nowMs),
  };
}

export function formatUtcCountdown(resetAtMs: number, nowMs = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((resetAtMs - nowMs) / 1000));
  const hrs = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
