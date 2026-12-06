/**
 * Safe large-number arithmetic, precision protection, formatting,
 * and non-destructive legacy balance auditing for Country Economy Tycoon.
 */

export const MAX_CLOUD_CASH = 1e13; // 10 Trillion Sovereign Coins (matches firestore.rules)
export const MAX_CLOUD_GEMS = 1e9; // 1 Billion Diamonds (matches firestore.rules)
export const MAX_BUDDY_COINS = 1_000_000;
export const MAX_TAX_POOL = 1e13;
export const MAX_FINITE_ECONOMY = 1e15;

export function safeFinite(value: unknown, fallback = 0): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return Number.isFinite(fallback) ? fallback : 0;
  return Object.is(n, -0) ? 0 : n;
}

export function clampCurrency(value: unknown, max = MAX_CLOUD_CASH, min = 0): number {
  const n = safeFinite(value, min);
  const clamped = Math.min(max, Math.max(min, n));
  return Object.is(clamped, -0) ? 0 : clamped + 0;
}

export function quantizeCurrency(value: unknown, max = MAX_CLOUD_CASH): number {
  const clamped = clampCurrency(value, max, 0);
  if (clamped >= 1e9) return Math.floor(clamped);
  return Math.round(clamped * 100) / 100;
}

export function quantizeBuddyCoins(value: unknown): number {
  const clamped = clampCurrency(value, MAX_BUDDY_COINS, 0);
  return Math.round(clamped * 10) / 10;
}

export function safeAdd(a: unknown, b: unknown, max = MAX_CLOUD_CASH): number {
  const x = clampCurrency(a, max, 0);
  const y = clampCurrency(b, max, 0);
  return clampCurrency(x + y, max, 0);
}

export function safeSub(a: unknown, b: unknown, max = MAX_CLOUD_CASH): { ok: boolean; remaining: number } {
  const balance = clampCurrency(a, max, 0);
  const cost = safeFinite(b, -1);
  if (!Number.isFinite(cost) || cost < 0) {
    return { ok: false, remaining: balance };
  }
  if (balance + 1e-9 < cost) {
    return { ok: false, remaining: balance };
  }
  return { ok: true, remaining: clampCurrency(Math.max(0, balance - cost), max, 0) };
}

export function safeMul(a: unknown, b: unknown, max = MAX_FINITE_ECONOMY, min = 0): number {
  const x = safeFinite(a, 0);
  const y = safeFinite(b, 0);
  const prod = x * y;
  if (!Number.isFinite(prod)) return prod > 0 ? max : min;
  return Math.min(max, Math.max(min, prod)) + 0;
}

export function safeDiv(numerator: unknown, denominator: unknown, fallback = 0): number {
  const num = safeFinite(numerator, 0);
  const den = safeFinite(denominator, 0);
  if (!Number.isFinite(den) || Math.abs(den) < 1e-12) return fallback;
  const q = num / den;
  return Number.isFinite(q) ? q : fallback;
}

/**
 * Soft diminishing returns ceiling for compounded economy multipliers.
 * Linear up to `softKnee`, smoothly compressed above it, strictly finite <= `hardMax`.
 */
export function softCapMultiplier(rawMult: number, softKnee = 4.5, hardMax = 18): number {
  const safe = safeFinite(rawMult, 1);
  if (safe <= 0) return 0;
  if (safe <= softKnee) return safe;
  const excess = safe - softKnee;
  const compressed = softKnee + excess / (1 + excess * 0.14);
  return Math.min(hardMax, Math.max(softKnee, compressed));
}

const COMPACT_SUFFIXES: ReadonlyArray<{ threshold: number; divisor: number; suffix: string }> = [
  { threshold: 1e27, divisor: 1e27, suffix: 'Oc' },
  { threshold: 1e24, divisor: 1e24, suffix: 'Sp' },
  { threshold: 1e21, divisor: 1e21, suffix: 'Sx' },
  { threshold: 1e18, divisor: 1e18, suffix: 'Qi' },
  { threshold: 1e15, divisor: 1e15, suffix: 'Qa' },
  { threshold: 1e12, divisor: 1e12, suffix: 'T' },
  { threshold: 1e9, divisor: 1e9, suffix: 'B' },
  { threshold: 1e6, divisor: 1e6, suffix: 'M' },
  { threshold: 1e4, divisor: 1e3, suffix: 'K' },
];

export function formatCompactLargeNumber(
  value: unknown,
  options?: { trimTrailingZeros?: boolean; kThreshold?: number },
): string {
  const raw = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(raw)) return '0';
  const sign = raw < 0 ? '-' : '';
  const abs = Math.floor(Math.abs(raw));
  const kThreshold = options?.kThreshold ?? 1e4;

  for (const tier of COMPACT_SUFFIXES) {
    const activeThreshold = tier.suffix === 'K' ? kThreshold : tier.threshold;
    if (abs >= activeThreshold) {
      const decimals = tier.suffix === 'K' ? 1 : 2;
      const scaled = abs / tier.divisor;
      const formatted = options?.trimTrailingZeros
        ? String(Number(scaled.toFixed(decimals)))
        : scaled.toFixed(decimals);
      return `${sign}${formatted}${tier.suffix}`;
    }
  }
  return `${sign}${abs.toLocaleString('en-US')}`;
}

export function formatFullSafeNumber(value: unknown): string {
  const raw = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(raw)) return '0';
  const abs = Math.floor(raw);
  return (Object.is(abs, -0) ? 0 : abs).toLocaleString('en-US');
}

export interface BalanceAuditReport {
  status: 'healthy' | 'high_legitimate' | 'legacy_extreme' | 'corrupt_nan';
  rawCashFinite: boolean;
  cash: number;
  gems: number;
  rank: number;
  totalBuildings: number;
  estimatedExpectedCeiling: number;
  preservedWithoutReset: boolean;
  notes: string[];
}

/**
 * Non-destructive audit of player balances (never deletes, resets, or lowers legitimate holdings).
 * Distinguishes corrupt NaN/Infinity strings/values from legitimate or pre-rebalance extreme balances.
 */
export function auditLegacyBalance(input: {
  cash: unknown;
  gems: unknown;
  rank?: unknown;
  totalBuildings?: unknown;
  realGdp?: unknown;
}): BalanceAuditReport {
  const rawCashNum = typeof input.cash === 'number' ? input.cash : Number(input.cash);
  const rawGemsNum = typeof input.gems === 'number' ? input.gems : Number(input.gems);
  const rawCashFinite = Number.isFinite(rawCashNum) && Number.isFinite(rawGemsNum);
  const cash = clampCurrency(rawCashNum, MAX_CLOUD_CASH, 0);
  const gems = Math.floor(clampCurrency(rawGemsNum, MAX_CLOUD_GEMS, 0));
  const rank = Math.max(1, Math.min(25, Math.floor(safeFinite(input.rank, 1))));
  const totalBuildings = Math.max(0, Math.floor(safeFinite(input.totalBuildings, 0)));
  const realGdp = Math.max(1000, safeFinite(input.realGdp, 1000));

  const notes: string[] = [];
  if (!rawCashFinite) {
    notes.push('Non-finite wallet number normalized safely without wiping other data.');
    return {
      status: 'corrupt_nan',
      rawCashFinite: false,
      cash,
      gems,
      rank,
      totalBuildings,
      estimatedExpectedCeiling: Math.max(100_000, realGdp * 20),
      preservedWithoutReset: false,
      notes,
    };
  }

  // Progression-based legitimate ceiling heuristic (generous so real grinders & rank-25 accounts pass cleanly)
  const rankCeiling = Math.pow(3.2, Math.max(0, rank - 1)) * 50_000;
  const estimatedExpectedCeiling = Math.min(
    MAX_CLOUD_CASH,
    Math.max(500_000, rankCeiling, realGdp * 80, totalBuildings * 5_000_000),
  );

  if (rawCashNum > MAX_CLOUD_CASH || cash >= 1e12 && rank < 10 && totalBuildings < 25) {
    notes.push('Extreme legacy balance preserved under audit guard for review without silent reset.');
    return {
      status: 'legacy_extreme',
      rawCashFinite: true,
      cash,
      gems,
      rank,
      totalBuildings,
      estimatedExpectedCeiling,
      preservedWithoutReset: true,
      notes,
    };
  }

  if (cash > estimatedExpectedCeiling * 4) {
    notes.push('Elevated treasury relative to city scale; preserved with future transaction validation active.');
    return {
      status: 'high_legitimate',
      rawCashFinite: true,
      cash,
      gems,
      rank,
      totalBuildings,
      estimatedExpectedCeiling,
      preservedWithoutReset: true,
      notes,
    };
  }

  return {
    status: 'healthy',
    rawCashFinite: true,
    cash,
    gems,
    rank,
    totalBuildings,
    estimatedExpectedCeiling,
    preservedWithoutReset: true,
    notes,
  };
}
