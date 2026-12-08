import { BUILDINGS, TECH_TREE } from './constants.js';
import { computeResourceEcosystem } from './ecosystem16.js';
import {
  computeEconomySnapshot,
  getPlayerLevelInfo,
  totalBuildings,
} from './economy.js';
import { safeFinite } from './numberSafety.js';
import type { GameState } from './types.js';

export type AdaptiveDifficultyTier =
  | 'Beginner'
  | 'Intermediate'
  | 'Advanced'
  | 'Expert'
  | 'Elite'
  | 'Trillion-tier';

export interface PlayerProgressionAnalysis {
  tier: AdaptiveDifficultyTier;
  tierOrder: 1 | 2 | 3 | 4 | 5 | 6;
  level: number;
  xp: number;
  realGdp: number;
  cash: number;
  gems: number;
  totalBuildings: number;
  totalUpgradeLevels: number;
  activeConstructionCount: number;
  productionCapacityMW: number;
  activeChains: number;
  grossPerSec: number;
  netPerSec: number;
  expensesPerSec: number;
  operatingMarginPct: number;
  employmentRate: number;
  gdpGrowthPct: number;
  achievementsUnlocked: number;
  techUnlocked: number;
  historicalCompletionScore: number;
  summaryLabel: string;
}

export interface AdaptiveBaselineMetrics {
  buildings: number;
  upgrades: number;
  megaCompleted: number;
  resourceStock: number;
  techUnlocked: number;
  dayKey: string;
}

export type AdaptiveMissionMetricKey =
  | 'buildings_delta'
  | 'upgrades_delta'
  | 'resource_stock_delta'
  | 'operating_margin_and_emp'
  | 'net_income_scaled'
  | 'real_gdp_scaled'
  | 'grid_efficiency_and_pollution'
  | 'production_chains_and_stock'
  | 'tech_or_upgrade_mastery'
  | 'construction_volume_and_hap';

export interface AdaptiveMissionDef {
  id: string;
  slotKey: string;
  category: 'economy' | 'construction' | 'production' | 'progression' | 'special_winter';
  tier: AdaptiveDifficultyTier;
  title: string;
  description: string;
  objectiveLabel: string;
  metric: AdaptiveMissionMetricKey;
  target: number;
  points: number;
  dayKey: string;
  rewardCash: number;
  rewardDiamonds: number;
  isLocked?: boolean;
  baselineSnapshot?: number;
}

export interface AdaptiveQuestStepDef {
  stepId: string;
  order: number;
  title: string;
  description: string;
  objectiveLabel: string;
  metric: AdaptiveMissionMetricKey;
  target: number;
  points: number;
  rewardCash?: number;
  rewardDiamonds?: number;
}

export interface AdaptiveQuestDef {
  id: string;
  title: string;
  category: 'economy' | 'construction' | 'production' | 'progression' | 'special_winter';
  difficulty: AdaptiveDifficultyTier;
  description: string;
  steps: AdaptiveQuestStepDef[];
}

export interface LockedMissionRecord {
  missionId: string;
  dayKey: string;
  tier: AdaptiveDifficultyTier;
  metric: AdaptiveMissionMetricKey;
  target: number;
  baselineValue: number;
  points: number;
  title: string;
  objectiveLabel: string;
  lockedAtMs: number;
}

export const ADAPTIVE_DAILY_MAX_POINTS = 1_600;
export const ADAPTIVE_QUEST_CHAIN_TOTAL_POINTS = 10_000;

export const LOCKABLE_ADAPTIVE_METRICS = new Set<AdaptiveMissionMetricKey>([
  'buildings_delta',
  'upgrades_delta',
  'resource_stock_delta',
  'net_income_scaled',
  'real_gdp_scaled',
]);

export function getKarachiEventDayKey(nowMs: number): string {
  const karachiMs = Math.floor(nowMs) + 5 * 3_600_000;
  return new Date(karachiMs).toISOString().slice(0, 10);
}

export function captureAdaptiveBaseline(state: GameState, nowMs: number): AdaptiveBaselineMetrics {
  const bTotal = totalBuildings(state);
  const upgrades = Object.values(state.gx?.lvl || {}).reduce(
    (acc, v) => acc + Math.max(0, Math.floor(Number(v) || 1) - 1),
    0,
  );
  const megaCompleted = (state.megaProjects || []).filter((p) => Boolean(p?.claimed)).length;
  const resourceStock = Math.floor(
    Object.values(state.resources?.stock || {}).reduce(
      (acc, v) => acc + Math.max(0, Number(v) || 0),
      0,
    ),
  );
  const techUnlocked = TECH_TREE.reduce(
    (acc, t) => acc + ((state.tech?.[t.id] || 0) > 0 || (state.techLvls?.[t.id] || 0) > 0 ? 1 : 0),
    0,
  );
  return {
    buildings: bTotal,
    upgrades,
    megaCompleted,
    resourceStock,
    techUnlocked,
    dayKey: getKarachiEventDayKey(nowMs),
  };
}

export function analyzePlayerProgression(
  state: GameState,
  opts?: {
    claimedMissionsCount?: number;
    claimedQuestStepsCount?: number;
    nowMs?: number;
  },
): PlayerProgressionAnalysis {
  const nowMs = opts?.nowMs ?? Date.now();
  const snap = computeEconomySnapshot(state, { nowMs, ignoreTempBoosters: true });
  const lvlInfo = getPlayerLevelInfo(state);
  const bCount = totalBuildings(state);
  const upgradeSum = Object.values(state.gx?.lvl || {}).reduce(
    (acc, v) => acc + Math.max(0, Math.floor(Number(v) || 1) - 1),
    0,
  );
  const cqCount = Object.keys(state.milestones || {}).filter(
    (k) => k.startsWith('cq_') && Number(state.milestones?.[k] || 0) > nowMs,
  ).length;
  const upgCount = (state.upgQueue || []).filter((q) => q.finishAt > nowMs).length;
  const eco = computeResourceEcosystem(state);
  const achievementsUnlocked = Object.values(state.achievements || {}).filter((v) => Number(v) > 0).length;
  const techUnlocked = TECH_TREE.reduce(
    (acc, t) => acc + ((state.tech?.[t.id] || 0) > 0 || (state.techLvls?.[t.id] || 0) > 0 ? 1 : 0),
    0,
  );
  const realGdp = Math.max(0, safeFinite(snap.realGdp, 0));
  const cash = Math.max(0, safeFinite(state.cash, 0));
  const gems = Math.max(0, Math.floor(safeFinite(state.gems, 0)));
  const grossPerSec = Math.max(0, safeFinite(snap.gross, 0));
  const netPerSec = safeFinite(snap.net, 0);
  const expensesPerSec = Math.max(
    0,
    safeFinite(snap.maintCost, 0) + safeFinite(snap.salaryCost, 0) + safeFinite(snap.welfareCost, 0),
  );
  const operatingMarginPct =
    grossPerSec > 0 ? Math.round((netPerSec / grossPerSec) * 1000) / 10 : 0;
  const employmentRate = Math.round(safeFinite(snap.employmentRate, 1) * 100);
  const gdpGrowthPct = safeFinite(snap.gdpGrowthPct ?? state.macro?.gdpGrowthPct, 0);
  const historicalCompletionScore =
    (opts?.claimedMissionsCount || 0) + (opts?.claimedQuestStepsCount || 0);

  let tier: AdaptiveDifficultyTier = 'Beginner';
  let tierOrder: 1 | 2 | 3 | 4 | 5 | 6 = 1;

  if (realGdp >= 500_000_000_000 || cash >= 500_000_000_000 || (lvlInfo.level >= 32 && realGdp >= 100_000_000_000)) {
    tier = 'Trillion-tier';
    tierOrder = 6;
  } else if (realGdp >= 5_000_000_000 || (lvlInfo.level >= 23 && bCount >= 180)) {
    tier = 'Elite';
    tierOrder = 5;
  } else if (realGdp >= 150_000_000 || (lvlInfo.level >= 15 && bCount >= 95)) {
    tier = 'Expert';
    tierOrder = 4;
  } else if (realGdp >= 5_000_000 || (lvlInfo.level >= 9 && bCount >= 42)) {
    tier = 'Advanced';
    tierOrder = 3;
  } else if (realGdp >= 250_000 || lvlInfo.level >= 4 || bCount >= 16) {
    tier = 'Intermediate';
    tierOrder = 2;
  }

  return {
    tier,
    tierOrder,
    level: lvlInfo.level,
    xp: lvlInfo.xp,
    realGdp,
    cash,
    gems,
    totalBuildings: bCount,
    totalUpgradeLevels: upgradeSum,
    activeConstructionCount: cqCount + upgCount,
    productionCapacityMW: Math.max(0, Math.round(safeFinite(snap.energySupply, 0))),
    activeChains: Math.max(0, Math.floor(eco.activeChains || 0)),
    grossPerSec,
    netPerSec,
    expensesPerSec,
    operatingMarginPct,
    employmentRate,
    gdpGrowthPct,
    achievementsUnlocked,
    techUnlocked,
    historicalCompletionScore,
    summaryLabel: `${tier} Economy · Lv.${lvlInfo.level} · ${bCount} Bld · +${upgradeSum} Upg`,
  };
}

function getTierScaleFactors(tierOrder: 1 | 2 | 3 | 4 | 5 | 6) {
  switch (tierOrder) {
    case 1: // Beginner
      return {
        buildDelta: 5,
        upgradeDelta: 4,
        stockDelta: 70,
        minMarginPct: 18,
        minEmpPct: 75,
        netMult: 1.3,
        minNetFloor: 90,
        gdpMult: 1.35,
        minGdpFloor: 140_000,
        minChains: 2,
        maxPollution: 42,
        minGridPct: 105,
        minHap: 70,
      };
    case 2: // Intermediate
      return {
        buildDelta: 8,
        upgradeDelta: 7,
        stockDelta: 130,
        minMarginPct: 22,
        minEmpPct: 80,
        netMult: 1.32,
        minNetFloor: 500,
        gdpMult: 1.3,
        minGdpFloor: 1_250_000,
        minChains: 3,
        maxPollution: 38,
        minGridPct: 108,
        minHap: 74,
      };
    case 3: // Advanced
      return {
        buildDelta: 11,
        upgradeDelta: 10,
        stockDelta: 200,
        minMarginPct: 25,
        minEmpPct: 84,
        netMult: 1.35,
        minNetFloor: 5_000,
        gdpMult: 1.28,
        minGdpFloor: 18_000_000,
        minChains: 4,
        maxPollution: 34,
        minGridPct: 110,
        minHap: 78,
      };
    case 4: // Expert
      return {
        buildDelta: 14,
        upgradeDelta: 13,
        stockDelta: 280,
        minMarginPct: 28,
        minEmpPct: 87,
        netMult: 1.38,
        minNetFloor: 48_000,
        gdpMult: 1.24,
        minGdpFloor: 420_000_000,
        minChains: 5,
        maxPollution: 30,
        minGridPct: 112,
        minHap: 80,
      };
    case 5: // Elite
      return {
        buildDelta: 18,
        upgradeDelta: 16,
        stockDelta: 380,
        minMarginPct: 30,
        minEmpPct: 90,
        netMult: 1.4,
        minNetFloor: 800_000,
        gdpMult: 1.2,
        minGdpFloor: 12_000_000_000,
        minChains: 6,
        maxPollution: 28,
        minGridPct: 115,
        minHap: 82,
      };
    case 6: // Trillion-tier
      return {
        buildDelta: 22,
        upgradeDelta: 20,
        stockDelta: 480,
        minMarginPct: 32,
        minEmpPct: 92,
        netMult: 1.42,
        minNetFloor: 14_000_000,
        gdpMult: 1.16,
        minGdpFloor: 950_000_000_000,
        minChains: 7,
        maxPollution: 25,
        minGridPct: 118,
        minHap: 84,
      };
  }
}

export function buildDailyAdaptiveMissions(params: {
  state: GameState;
  nowMs: number;
  dayKey?: string;
  lockedMissions?: Record<string, LockedMissionRecord>;
  claimedMissionsCount?: number;
  claimedQuestStepsCount?: number;
}): {
  analysis: PlayerProgressionAnalysis;
  dayKey: string;
  missions: AdaptiveMissionDef[];
} {
  const { state, nowMs, lockedMissions = {} } = params;
  const dayKey = params.dayKey || getKarachiEventDayKey(nowMs);
  const analysis = analyzePlayerProgression(state, {
    claimedMissionsCount: params.claimedMissionsCount,
    claimedQuestStepsCount: params.claimedQuestStepsCount,
    nowMs,
  });
  const base = captureAdaptiveBaseline(state, nowMs);
  const sc = getTierScaleFactors(analysis.tierOrder);
  const scaledNetTarget = Math.max(
    sc.minNetFloor,
    Math.round(Math.max(10, analysis.netPerSec) * sc.netMult),
  );

  // Calibrated 6 daily missions = 1,600 pts/day -> ~25+ active days to 50,000 pts combined with 10,000-pt quest chains (no bonus PTS/rewards).
  const templates: Array<Omit<AdaptiveMissionDef, 'isLocked' | 'baselineSnapshot'>> = [
    {
      id: `adp_${dayKey}_con_expand`,
      slotKey: 'con_expand',
      category: 'construction',
      tier: analysis.tier,
      title: `${analysis.tier} Urban Expansion`,
      description: `Construct +${sc.buildDelta} new buildings above your locked mission baseline.`,
      objectiveLabel: `Build +${sc.buildDelta} New Buildings (from baseline ${base.buildings})`,
      metric: 'buildings_delta',
      target: sc.buildDelta,
      points: 250,
      dayKey,
      rewardCash: 0,
      rewardDiamonds: 0,
    },
    {
      id: `adp_${dayKey}_prg_upgrade`,
      slotKey: 'prg_upgrade',
      category: 'progression',
      tier: analysis.tier,
      title: `${analysis.tier} Infrastructure Retrofit`,
      description: `Complete +${sc.upgradeDelta} building level upgrades above your locked mission baseline.`,
      objectiveLabel: `Complete +${sc.upgradeDelta} Building Upgrades`,
      metric: 'upgrades_delta',
      target: sc.upgradeDelta,
      points: 275,
      dayKey,
      rewardCash: 0,
      rewardDiamonds: 0,
    },
    {
      id: `adp_${dayKey}_pro_stock`,
      slotKey: 'pro_stock',
      category: 'production',
      tier: analysis.tier,
      title: `${analysis.tier} Strategic Reserve Surge`,
      description: `Grow your national resource stockpiles by +${sc.stockDelta} net units and sustain ${sc.minChains}+ supply chains.`,
      objectiveLabel: `+${sc.stockDelta} Stockpile Units & ${sc.minChains} Chains`,
      metric: 'resource_stock_delta',
      target: sc.stockDelta,
      points: 260,
      dayKey,
      rewardCash: 0,
      rewardDiamonds: 0,
    },
    {
      id: `adp_${dayKey}_eco_margin`,
      slotKey: 'eco_margin',
      category: 'economy',
      tier: analysis.tier,
      title: `${analysis.tier} Fiscal & Labor Discipline`,
      description: `Achieve >= ${sc.minMarginPct}% net operating margin alongside >= ${sc.minEmpPct}% workforce employment.`,
      objectiveLabel: `Margin >= ${sc.minMarginPct}% & Employment >= ${sc.minEmpPct}%`,
      metric: 'operating_margin_and_emp',
      target: 1,
      points: 240,
      dayKey,
      rewardCash: 0,
      rewardDiamonds: 0,
    },
    {
      id: `adp_${dayKey}_win_grid`,
      slotKey: 'win_grid',
      category: 'special_winter',
      tier: analysis.tier,
      title: `${analysis.tier} Clean Winter Power Grid`,
      description: `Maintain >= ${sc.minGridPct}% power supply coverage and keep pollution at or below ${sc.maxPollution}.`,
      objectiveLabel: `Grid >= ${sc.minGridPct}% & Pollution <= ${sc.maxPollution}`,
      metric: 'grid_efficiency_and_pollution',
      target: 1,
      points: 275,
      dayKey,
      rewardCash: 0,
      rewardDiamonds: 0,
    },
    {
      id: `adp_${dayKey}_eco_net_scale`,
      slotKey: 'eco_net_scale',
      category: 'economy',
      tier: analysis.tier,
      title: `${analysis.tier} Sovereign Net Output`,
      description: `Lock and scale your real Net Income to $${scaledNetTarget.toLocaleString('en-US')}/s while maintaining ${sc.minHap}%+ Happiness.`,
      objectiveLabel: `Reach $${scaledNetTarget.toLocaleString('en-US')}/s & ${sc.minHap}%+ Hap`,
      metric: 'net_income_scaled',
      target: scaledNetTarget,
      points: 300,
      dayKey,
      rewardCash: 0,
      rewardDiamonds: 0,
    },
  ];

  const missions: AdaptiveMissionDef[] = templates.map((tpl) => {
    const locked = lockedMissions[tpl.id];
    if (locked && locked.dayKey === dayKey) {
      return {
        ...tpl,
        tier: locked.tier,
        target: locked.target,
        points: Math.min(locked.points, tpl.points),
        objectiveLabel: locked.objectiveLabel,
        isLocked: true,
        baselineSnapshot: locked.baselineValue,
      };
    }
    const baselineVal =
      tpl.metric === 'buildings_delta'
        ? base.buildings
        : tpl.metric === 'upgrades_delta'
          ? base.upgrades
          : tpl.metric === 'resource_stock_delta'
            ? base.resourceStock
            : 0;
    return {
      ...tpl,
      isLocked: false,
      baselineSnapshot: baselineVal,
    };
  });

  return { analysis, dayKey, missions };
}

export function buildAdaptiveQuestChains(
  state: GameState,
  nowMs: number,
  lockedQuests?: Record<string, LockedMissionRecord>,
): AdaptiveQuestDef[] {
  const analysis = analyzePlayerProgression(state, { nowMs });
  const sc = getTierScaleFactors(analysis.tierOrder);
  const bNow = totalBuildings(state);
  const upgNow = analysis.totalUpgradeLevels;
  const stockNow = Math.floor(
    Object.values(state.resources?.stock || {}).reduce(
      (acc, v) => acc + Math.max(0, Number(v) || 0),
      0,
    ),
  );
  const requiredTechs = Math.min(24, analysis.tierOrder * 3 + 3);
  const requiredUpgrades = Math.max(8, analysis.tierOrder * 6);

  const lockOrDefault = (key: string, defaultTarget: number, defaultBaseline = 0) => {
    const rec = lockedQuests?.[key];
    return rec ? { target: rec.target, baseline: rec.baselineValue } : { target: defaultTarget, baseline: defaultBaseline };
  };

  const q1s1 = lockOrDefault('aq_industrial__step_1', sc.buildDelta + 1, bNow);
  const q1s2 = lockOrDefault('aq_industrial__step_2', Math.max(80, Math.round(sc.stockDelta * 1.5)), stockNow);
  const q1s3 = lockOrDefault('aq_industrial__step_3', sc.upgradeDelta + 3, upgNow);
  const q1s4 = lockOrDefault('aq_industrial__step_4', 1, 0);

  const q2s1 = lockOrDefault('aq_grid__step_1', 1, 0);
  const q2s2 = lockOrDefault('aq_grid__step_2', sc.buildDelta + 3, bNow);
  const q2s3 = lockOrDefault('aq_grid__step_3', 1, 0);
  const q2s4 = lockOrDefault('aq_grid__step_4', 1, 0);

  const q3s1 = lockOrDefault('aq_fiscal__step_1', 1, 0);
  const q3s2 = lockOrDefault('aq_fiscal__step_2', sc.upgradeDelta + 4, upgNow);
  const q3s3 = lockOrDefault('aq_fiscal__step_3', 1, 0);
  const q3s4 = lockOrDefault('aq_fiscal__step_4', Math.max(sc.minGdpFloor, Math.round(analysis.realGdp * sc.gdpMult)), 0);

  const q4s1 = lockOrDefault('aq_sovereign__step_1', 1, 0);
  const q4s2 = lockOrDefault('aq_sovereign__step_2', sc.buildDelta + 5, bNow);
  const q4s3 = lockOrDefault('aq_sovereign__step_3', sc.upgradeDelta + 6, upgNow);
  const q4s4 = lockOrDefault('aq_sovereign__step_4', 1, 0);

  // Sum of 4 adaptive quest chains = 10,000 points (400 + 550 + 700 + 850 = 2,500 per chain), zero bonus rewards.
  return [
    {
      id: 'aq_industrial',
      title: `${analysis.tier} Industrial Overhaul`,
      category: 'production',
      difficulty: analysis.tier,
      description: 'Scale physical buildings, active supply chains, and upgraded factories.',
      steps: [
        {
          stepId: 'step_1',
          order: 1,
          title: 'Foundation Buildout',
          description: `Construct +${q1s1.target} additional buildings.`,
          objectiveLabel: `Build +${q1s1.target} Buildings`,
          metric: 'buildings_delta',
          target: q1s1.target,
          points: 400,
        },
        {
          stepId: 'step_2',
          order: 2,
          title: 'Supply Reserve Expansion',
          description: `Accumulate +${q1s2.target} additional resource stockpile units with ${sc.minChains}+ chains.`,
          objectiveLabel: `+${q1s2.target} Resource Stockpile`,
          metric: 'resource_stock_delta',
          target: q1s2.target,
          points: 550,
        },
        {
          stepId: 'step_3',
          order: 3,
          title: 'Industrial Retrofitting',
          description: `Complete +${q1s3.target} building level upgrades.`,
          objectiveLabel: `+${q1s3.target} Building Upgrades`,
          metric: 'upgrades_delta',
          target: q1s3.target,
          points: 700,
        },
        {
          stepId: 'step_4',
          order: 4,
          title: 'High-Chain Synergy',
          description: `Sustain ${sc.minChains + 1} active production chains with ${sc.minEmpPct}%+ employment.`,
          objectiveLabel: `${sc.minChains + 1} Active Chains & ${sc.minEmpPct}% Emp`,
          metric: 'production_chains_and_stock',
          target: q1s4.target,
          points: 850,
        },
      ],
    },
    {
      id: 'aq_grid',
      title: `${analysis.tier} Polar Clean Grid`,
      category: 'construction',
      difficulty: analysis.tier,
      description: 'Engineer surplus clean electricity while controlling national pollution.',
      steps: [
        {
          stepId: 'step_1',
          order: 1,
          title: 'Balanced Clean Power',
          description: `Maintain >= ${sc.minGridPct}% Grid Coverage and <= ${sc.maxPollution} Pollution.`,
          objectiveLabel: `Grid >= ${sc.minGridPct}% & Pollution <= ${sc.maxPollution}`,
          metric: 'grid_efficiency_and_pollution',
          target: q2s1.target,
          points: 400,
        },
        {
          stepId: 'step_2',
          order: 2,
          title: 'Winter Civic Skyline',
          description: `Construct +${q2s2.target} new buildings across sectors.`,
          objectiveLabel: `Build +${q2s2.target} Buildings`,
          metric: 'buildings_delta',
          target: q2s2.target,
          points: 550,
        },
        {
          stepId: 'step_3',
          order: 3,
          title: 'High Morale Operations',
          description: `Reach ${sc.minHap}%+ Happiness with >= ${sc.minMarginPct}% Net Operating Margin.`,
          objectiveLabel: `${sc.minHap}% Hap & >= ${sc.minMarginPct}% Margin`,
          metric: 'construction_volume_and_hap',
          target: q2s3.target,
          points: 700,
        },
        {
          stepId: 'step_4',
          order: 4,
          title: 'Research & Modernization',
          description: `Unlock ${requiredTechs} technologies, +${requiredUpgrades} upgrades, and a Lv.${Math.min(5, analysis.tierOrder + 1)}+ building.`,
          objectiveLabel: `${requiredTechs} Techs & +${requiredUpgrades} Upgrades`,
          metric: 'tech_or_upgrade_mastery',
          target: q2s4.target,
          points: 850,
        },
      ],
    },
    {
      id: 'aq_fiscal',
      title: `${analysis.tier} Treasury Discipline`,
      category: 'economy',
      difficulty: analysis.tier,
      description: 'Deliver disciplined operating margins, employment, and Real GDP growth.',
      steps: [
        {
          stepId: 'step_1',
          order: 1,
          title: 'Workforce Efficiency',
          description: `Maintain >= ${sc.minMarginPct}% Margin and >= ${sc.minEmpPct}% Employment.`,
          objectiveLabel: `Margin >= ${sc.minMarginPct}% & Emp >= ${sc.minEmpPct}%`,
          metric: 'operating_margin_and_emp',
          target: q3s1.target,
          points: 400,
        },
        {
          stepId: 'step_2',
          order: 2,
          title: 'Asset Optimization',
          description: `Upgrade buildings +${q3s2.target} cumulative times.`,
          objectiveLabel: `+${q3s2.target} Building Upgrades`,
          metric: 'upgrades_delta',
          target: q3s2.target,
          points: 550,
        },
        {
          stepId: 'step_3',
          order: 3,
          title: 'Clean Fiscal Growth',
          description: `Sustain >= ${sc.minGridPct}% Grid & <= ${sc.maxPollution} Pollution.`,
          objectiveLabel: `Grid >= ${sc.minGridPct}% & Low Pollution`,
          metric: 'grid_efficiency_and_pollution',
          target: q3s3.target,
          points: 700,
        },
        {
          stepId: 'step_4',
          order: 4,
          title: 'Sovereign GDP Expansion',
          description: `Lock and grow Real GDP to $${q3s4.target.toLocaleString('en-US')}.`,
          objectiveLabel: `Real GDP >= $${q3s4.target.toLocaleString('en-US')}`,
          metric: 'real_gdp_scaled',
          target: q3s4.target,
          points: 850,
        },
      ],
    },
    {
      id: 'aq_sovereign',
      title: `${analysis.tier} Grand Summit`,
      category: 'special_winter',
      difficulty: analysis.tier,
      description: 'Prove end-to-end national resilience across production, skyline, upgrades, and welfare.',
      steps: [
        {
          stepId: 'step_1',
          order: 1,
          title: 'Active Supply Summit',
          description: `Sustain ${sc.minChains + 1} production chains and ${sc.minEmpPct}%+ employment.`,
          objectiveLabel: `${sc.minChains + 1} Chains & ${sc.minEmpPct}% Emp`,
          metric: 'production_chains_and_stock',
          target: q4s1.target,
          points: 400,
        },
        {
          stepId: 'step_2',
          order: 2,
          title: 'Metropolitan Growth',
          description: `Build +${q4s2.target} additional structures.`,
          objectiveLabel: `Build +${q4s2.target} Buildings`,
          metric: 'buildings_delta',
          target: q4s2.target,
          points: 550,
        },
        {
          stepId: 'step_3',
          order: 3,
          title: 'National Upgrade Drive',
          description: `Complete +${q4s3.target} building upgrades.`,
          objectiveLabel: `+${q4s3.target} Building Upgrades`,
          metric: 'upgrades_delta',
          target: q4s3.target,
          points: 700,
        },
        {
          stepId: 'step_4',
          order: 4,
          title: '50K Sovereign Apex',
          description: `Hold >= ${sc.minHap}% Happiness & >= ${sc.minMarginPct}% Operating Margin.`,
          objectiveLabel: `${sc.minHap}% Hap & ${sc.minMarginPct}% Margin`,
          metric: 'construction_volume_and_hap',
          target: q4s4.target,
          points: 850,
        },
      ],
    },
  ];
}

export function evaluateAdaptiveMetric(params: {
  state: GameState;
  metric: AdaptiveMissionMetricKey;
  tierOrder: 1 | 2 | 3 | 4 | 5 | 6;
  baselineValue?: number;
  nowMs?: number;
}): { current: number; displayValue: string } {
  const { state, metric, tierOrder, baselineValue = 0, nowMs = Date.now() } = params;
  const sc = getTierScaleFactors(tierOrder);
  const snap = computeEconomySnapshot(state, { nowMs, ignoreTempBoosters: true });
  const eco = computeResourceEcosystem(state);
  const bTotal = totalBuildings(state);
  const upgradeSum = Object.values(state.gx?.lvl || {}).reduce(
    (acc, v) => acc + Math.max(0, Math.floor(Number(v) || 1) - 1),
    0,
  );
  const stockSum = Math.floor(
    Object.values(state.resources?.stock || {}).reduce(
      (acc, v) => acc + Math.max(0, Number(v) || 0),
      0,
    ),
  );
  const gross = Math.max(0, safeFinite(snap.gross, 0));
  const net = safeFinite(snap.net, 0);
  const marginPct = gross > 0 ? Math.round((net / gross) * 1000) / 10 : 0;
  const empPct = Math.round(safeFinite(snap.employmentRate, 1) * 100);
  const gridPct = Math.round(safeFinite(snap.energyRatio, 1) * 100);
  const poll = Math.round(safeFinite(snap.pollutionLevel, 0));
  const hap = Math.floor(safeFinite(state.hap, 0));
  const techCount = TECH_TREE.reduce(
    (acc, t) => acc + ((state.tech?.[t.id] || 0) > 0 || (state.techLvls?.[t.id] || 0) > 0 ? 1 : 0),
    0,
  );

  switch (metric) {
    case 'buildings_delta': {
      const delta = Math.max(0, bTotal - Math.max(0, Math.floor(baselineValue)));
      return { current: delta, displayValue: `+${delta} built (${bTotal} total)` };
    }
    case 'upgrades_delta': {
      const delta = Math.max(0, upgradeSum - Math.max(0, Math.floor(baselineValue)));
      return { current: delta, displayValue: `+${delta} upgrades (${upgradeSum} total)` };
    }
    case 'resource_stock_delta': {
      const delta = Math.max(0, stockSum - Math.max(0, Math.floor(baselineValue)));
      const chainsOk = (eco.activeChains || 0) >= sc.minChains;
      const val = chainsOk ? delta : Math.min(delta, Math.max(0, sc.stockDelta - 1));
      return {
        current: val,
        displayValue: `+${delta} stock · ${eco.activeChains || 0}/${sc.minChains} chains`,
      };
    }
    case 'operating_margin_and_emp': {
      const ok = marginPct >= sc.minMarginPct && empPct >= sc.minEmpPct ? 1 : 0;
      return {
        current: ok,
        displayValue: `${marginPct}% Margin · ${empPct}% Emp`,
      };
    }
    case 'net_income_scaled': {
      const hapOk = hap >= sc.minHap;
      const val = hapOk ? Math.max(0, Math.round(net)) : 0;
      return {
        current: val,
        displayValue: `$${Math.max(0, Math.round(net)).toLocaleString('en-US')}/s · ${hap}% Hap`,
      };
    }
    case 'real_gdp_scaled': {
      const val = Math.max(0, Math.round(safeFinite(snap.realGdp, 0)));
      return { current: val, displayValue: `$${val.toLocaleString('en-US')}` };
    }
    case 'grid_efficiency_and_pollution': {
      const ok = gridPct >= sc.minGridPct && poll <= sc.maxPollution ? 1 : 0;
      return {
        current: ok,
        displayValue: `${gridPct}% Grid · ${poll} Poll`,
      };
    }
    case 'production_chains_and_stock': {
      const ok = (eco.activeChains || 0) >= sc.minChains + 1 && empPct >= sc.minEmpPct ? 1 : 0;
      return {
        current: ok,
        displayValue: `${eco.activeChains || 0}/${sc.minChains + 1} chains · ${empPct}% Emp`,
      };
    }
    case 'tech_or_upgrade_mastery': {
      const hasHighBld = BUILDINGS.some((b) => (state.gx?.lvl?.[b.id] || 1) >= Math.min(5, tierOrder + 1));
      const reqTechs = Math.min(24, tierOrder * 3 + 3);
      const reqUpgrades = Math.max(8, tierOrder * 6);
      const ok = techCount >= reqTechs && upgradeSum >= reqUpgrades && hasHighBld ? 1 : 0;
      return {
        current: ok,
        displayValue: `${techCount}/${reqTechs} techs · +${upgradeSum}/${reqUpgrades} upg`,
      };
    }
    case 'construction_volume_and_hap': {
      const ok = hap >= sc.minHap && marginPct >= sc.minMarginPct ? 1 : 0;
      return {
        current: ok,
        displayValue: `${hap}% Hap · ${marginPct}% Margin`,
      };
    }
  }
}
