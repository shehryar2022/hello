import { BUILDINGS, MAX_RANK, MIN_RANK, RANKS, TECH_TREE } from './constants';
import {
  buildingCost,
  canStartBuildingConstruction,
  computeEconomySnapshot,
  getDevelopmentDiscount,
  hasTech,
  totalBuildings,
} from './economy';
import type {
  BuildingDef,
  GameState,
  RecommendedBuildingEntry,
  RecommendedCategoryKey,
} from './types';

const TECH_BY_ID = new Map(TECH_TREE.map((t) => [t.id, t] as const));

export const RECOMMENDED_CATEGORY_META: ReadonlyArray<{
  key: RecommendedCategoryKey;
  label: string;
  shortLabel: string;
  desc: string;
}> = [
  {
    key: 'most_profitable',
    label: 'Most Profitable',
    shortLabel: 'Most Profitable',
    desc: 'Highest net profit per second after upkeep, energy & labor drag.',
  },
  {
    key: 'best_roi',
    label: 'Best ROI',
    shortLabel: 'Best ROI',
    desc: 'Fastest return on investment (% per minute) & shortest payback.',
  },
  {
    key: 'best_for_beginners',
    label: 'Best for Beginners',
    shortLabel: 'Beginners',
    desc: 'Unlocked, low-cost, high-efficiency starter picks for fast early growth.',
  },
  {
    key: 'best_long_term',
    label: 'Best Long-Term Investment',
    shortLabel: 'Long-Term',
    desc: 'High-output strategic infrastructure & elite tier revenue engines.',
  },
  {
    key: 'affordable',
    label: 'Affordable Buildings',
    shortLabel: 'Affordable',
    desc: 'Unlocked profitable buildings you can construct right now.',
  },
  {
    key: 'highest_income',
    label: 'Highest Income Potential',
    shortLabel: 'Top Income',
    desc: 'Maximum gross revenue expansion for large national treasuries.',
  },
];

export interface RecommendedAnalysis {
  categories: Record<RecommendedCategoryKey, RecommendedBuildingEntry[]>;
  byBuildingId: Record<string, RecommendedBuildingEntry>;
  energyDeficit: boolean;
  lowHappiness: boolean;
}

export function formatPaybackPeriod(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec) || sec <= 0) return 'N/A';
  if (sec < 60) return `${Math.ceil(sec)}s`;
  if (sec < 3600) {
    const mins = Math.floor(sec / 60);
    const remSec = Math.round(sec % 60);
    return remSec > 0 ? `${mins}m ${remSec}s` : `${mins}m`;
  }
  const hrs = Math.floor(sec / 3600);
  const remMins = Math.round((sec % 3600) / 60);
  return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
}

function resolveUnlockAndBlock(
  s: GameState,
  d: BuildingDef,
  cost: number,
  nowMs: number,
): { unlocked: boolean; affordable: boolean; buildable: boolean; blockReason: string } {
  const rankNow = Math.max(MIN_RANK, Math.min(MAX_RANK, Math.floor(Number(s.rank) || MIN_RANK)));
  const ownedTotal = totalBuildings(s);
  const reqB = d.reqBuildings || 0;

  let unlocked = true;
  let unlockReason = '';
  if (rankNow < d.reqRank) {
    unlocked = false;
    const reqRankDef = RANKS[d.reqRank] || RANKS[MIN_RANK];
    unlockReason = `Requires Rank ${d.reqRank} (${reqRankDef.n})`;
  } else if (ownedTotal < reqB) {
    unlocked = false;
    unlockReason = `Requires ${reqB} total buildings`;
  } else if (d.reqTech && !hasTech(s, d.reqTech)) {
    unlocked = false;
    const techDef = TECH_BY_ID.get(d.reqTech);
    unlockReason = `Requires ${techDef?.n || d.reqTech} research`;
  }

  const affordable = Number.isFinite(s.cash) && s.cash >= cost;
  const check = canStartBuildingConstruction(s, d.id, 1, nowMs);

  let blockReason = '';
  if (!unlocked) {
    blockReason = unlockReason;
  } else if (!affordable) {
    blockReason = 'Not enough Coins';
  } else if (!check.ok) {
    blockReason = check.reason || '';
  }

  return {
    unlocked,
    affordable,
    buildable: check.ok,
    blockReason,
  };
}

function tierWeight(tier?: BuildingDef['tier']): number {
  switch (tier) {
    case 'national_wonder':
      return 5;
    case 'elite':
      return 4;
    case 'premium':
      return 3;
    case 'advanced':
      return 2;
    default:
      return 1;
  }
}

export function analyzeRecommendedBuildings(
  s: GameState,
  nowMs = Date.now(),
): RecommendedAnalysis {
  const baseSnap = computeEconomySnapshot(s, { nowMs, ignoreTempBoosters: true });
  const disc = getDevelopmentDiscount(s, nowMs);
  const energyDeficit = baseSnap.energyRatio < 1.0;
  const lowHappiness = (s.hap ?? 60) < 55;
  const rankNow = Math.max(MIN_RANK, Math.floor(Number(s.rank) || MIN_RANK));
  const ownedTotal = totalBuildings(s);
  const cashNow = Number.isFinite(s.cash) ? Math.max(0, s.cash) : 0;

  const entries: RecommendedBuildingEntry[] = [];
  const byBuildingId: Record<string, RecommendedBuildingEntry> = {};

  for (const d of BUILDINGS) {
    const ownedCount = Math.max(0, Math.floor(Number(s.b?.[d.id]) || 0));
    const cost = buildingCost(d, ownedCount, disc);
    const { unlocked, affordable, buildable, blockReason } = resolveUnlockAndBlock(s, d, cost, nowMs);

    const simState: GameState = {
      ...s,
      b: {
        ...(s.b || {}),
        [d.id]: Math.min(10_000, ownedCount + 1),
      },
    };
    const nextSnap = computeEconomySnapshot(simState, { nowMs, ignoreTempBoosters: true });

    const grossIncomePerSec = Number((nextSnap.gross - baseSnap.gross).toFixed(2));
    const netProfitPerSec = Number((nextSnap.net - baseSnap.net).toFixed(2));
    const upkeepPerSec = Math.max(
      0,
      Number(
        (
          nextSnap.maintCost +
          nextSnap.salaryCost -
          (baseSnap.maintCost + baseSnap.salaryCost)
        ).toFixed(2),
      ),
    );

    const roiPctPerMin =
      netProfitPerSec > 0 && cost > 0
        ? Number((((netProfitPerSec * 60) / cost) * 100).toFixed(2))
        : 0;
    const paybackSec =
      netProfitPerSec > 0.01 && cost > 0 ? Math.ceil(cost / netProfitPerSec) : null;

    const entry: RecommendedBuildingEntry = {
      def: d,
      ownedCount,
      cost,
      grossIncomePerSec,
      upkeepPerSec,
      netProfitPerSec,
      roiPctPerMin,
      paybackSec,
      energyDelta: d.energy,
      hapDelta: d.hapDelta,
      unlocked,
      affordable,
      buildable,
      blockReason,
      badgeText: '',
      categoryReasons: {},
    };
    entries.push(entry);
    byBuildingId[d.id] = entry;
  }

  // Only strictly positive net-profit buildings qualify as profitable recommendations
  const positiveProfit = entries.filter((e) => e.netProfitPerSec > 0);
  const unlockedPositive = positiveProfit.filter((e) => e.unlocked);

  const pickUnlockedOrFallback = (sortedUnlocked: RecommendedBuildingEntry[], sortedAll: RecommendedBuildingEntry[], limit = 8) => {
    if (sortedUnlocked.length >= 3) return sortedUnlocked.slice(0, limit);
    const seen = new Set(sortedUnlocked.map((x) => x.def.id));
    const combined = [...sortedUnlocked];
    for (const item of sortedAll) {
      if (!seen.has(item.def.id)) {
        combined.push(item);
        seen.add(item.def.id);
      }
      if (combined.length >= limit) break;
    }
    return combined;
  };

  // 1. Most Profitable (netProfitPerSec > 0)
  const byNetDesc = (a: RecommendedBuildingEntry, b: RecommendedBuildingEntry) =>
    b.netProfitPerSec - a.netProfitPerSec || b.roiPctPerMin - a.roiPctPerMin;
  const mostProfitable = pickUnlockedOrFallback(
    [...unlockedPositive].sort(byNetDesc),
    [...positiveProfit].sort(byNetDesc),
  );
  for (const e of mostProfitable) {
    e.categoryReasons.most_profitable = `+₨ ${e.netProfitPerSec.toFixed(1)}/s net`;
  }

  // 2. Best ROI (roiPctPerMin > 0)
  const byRoiDesc = (a: RecommendedBuildingEntry, b: RecommendedBuildingEntry) =>
    b.roiPctPerMin - a.roiPctPerMin || b.netProfitPerSec - a.netProfitPerSec;
  const bestRoi = pickUnlockedOrFallback(
    [...unlockedPositive].sort(byRoiDesc),
    [...positiveProfit].sort(byRoiDesc),
  );
  for (const e of bestRoi) {
    e.categoryReasons.best_roi = `${e.roiPctPerMin.toFixed(1)}%/m ROI`;
  }

  // 3. Best for Beginners (unlocked low-barrier, positive net profit, high ROI, grid/happiness friendly)
  const beginnerPool = unlockedPositive.filter(
    (e) =>
      e.def.reqRank <= Math.max(3, rankNow) &&
      (e.cost <= Math.max(15_000, cashNow * 2.5) || ownedTotal < 10 || e.def.reqRank <= 2),
  );
  const scoreBeginner = (e: RecommendedBuildingEntry) => {
    const affordBoost = e.affordable ? 1.45 : 1.0;
    const gridBoost = energyDeficit && e.energyDelta > 0 ? 1.6 : 1.0;
    const hapBoost = lowHappiness && e.hapDelta > 0 ? 1.4 : e.hapDelta < 0 ? 0.85 : 1.05;
    const lowCostFactor = 1 / Math.pow(Math.max(100, e.cost), 0.12);
    return e.roiPctPerMin * affordBoost * gridBoost * hapBoost * lowCostFactor;
  };
  const bestForBeginners = [...(beginnerPool.length > 0 ? beginnerPool : unlockedPositive)]
    .sort((a, b) => scoreBeginner(b) - scoreBeginner(a))
    .slice(0, 8);
  for (const e of bestForBeginners) {
    if (energyDeficit && e.energyDelta > 0) {
      e.categoryReasons.best_for_beginners = 'Power + Profit';
    } else if (e.affordable) {
      e.categoryReasons.best_for_beginners = 'Starter Value';
    } else {
      e.categoryReasons.best_for_beginners = 'Early Goal';
    }
  }

  // 4. Best Long-Term Investment (netProfitPerSec > 0, strong absolute yield & tier scaling)
  const scoreLongTerm = (e: RecommendedBuildingEntry) => {
    const tierMult = 1 + (tierWeight(e.def.tier) - 1) * 0.25;
    const unlockedBoost = e.unlocked ? 1.2 : 0.85;
    return e.netProfitPerSec * tierMult * unlockedBoost + (e.def.cat === 'infrastructure' || e.def.cat === 'technology' ? e.netProfitPerSec * 0.15 : 0);
  };
  const bestLongTerm = [...positiveProfit]
    .sort((a, b) => scoreLongTerm(b) - scoreLongTerm(a))
    .slice(0, 8);
  for (const e of bestLongTerm) {
    e.categoryReasons.best_long_term =
      e.paybackSec !== null ? `Payback ${formatPaybackPeriod(e.paybackSec)}` : 'Strategic Yield';
  }

  // 5. Affordable Buildings (strictly unlocked & currently affordable & positive net profit)
  const affordableList = unlockedPositive
    .filter((e) => e.affordable && e.ownedCount < 10_000)
    .sort((a, b) => b.roiPctPerMin - a.roiPctPerMin || b.netProfitPerSec - a.netProfitPerSec)
    .slice(0, 8);
  for (const e of affordableList) {
    e.categoryReasons.affordable = e.buildable ? 'Build Ready' : 'Queue Full';
  }

  // 6. Highest Income Potential (strictly netProfitPerSec > 0, sorted by grossIncomePerSec)
  const byGrossDesc = (a: RecommendedBuildingEntry, b: RecommendedBuildingEntry) =>
    b.grossIncomePerSec - a.grossIncomePerSec || b.netProfitPerSec - a.netProfitPerSec;
  const highestIncome = pickUnlockedOrFallback(
    [...unlockedPositive].sort(byGrossDesc),
    [...positiveProfit].sort(byGrossDesc),
  );
  for (const e of highestIncome) {
    e.categoryReasons.highest_income = `+₨ ${e.grossIncomePerSec.toFixed(1)}/s gross`;
  }

  // Assign concise primary badge on top picks for card integration
  if (mostProfitable[0]) mostProfitable[0].badgeText = 'Most Profitable';
  if (bestRoi[0] && !bestRoi[0].badgeText) bestRoi[0].badgeText = 'Best ROI';
  if (bestForBeginners[0] && !bestForBeginners[0].badgeText) bestForBeginners[0].badgeText = 'Starter Pick';
  if (bestLongTerm[0] && !bestLongTerm[0].badgeText) bestLongTerm[0].badgeText = 'Long-Term';
  if (highestIncome[0] && !highestIncome[0].badgeText) highestIncome[0].badgeText = 'Top Income';

  return {
    categories: {
      most_profitable: mostProfitable,
      best_roi: bestRoi,
      best_for_beginners: bestForBeginners,
      best_long_term: bestLongTerm,
      affordable: affordableList,
      highest_income: highestIncome,
    },
    byBuildingId,
    energyDeficit,
    lowHappiness,
  };
}
