import {
  BUILDINGS,
  CLOUD_MAX_RANK,
  MIN_RANK,
  QUEUE_SUBSCRIPTIONS,
  SUBSCRIPTIONS,
  TECH_TREE,
} from './constants.js';
import { COSMETIC_BY_ID } from './cosmetics.js';
import { computeResourceEcosystem } from './ecosystem16.js';
import {
  computeEconomySnapshot,
  getPlayerLevelInfo,
  totalBuildings,
} from './economy.js';
import { clampCurrency, safeFinite } from './numberSafety.js';
import type {
  GameState,
  QueueSubscriptionTierId,
  SubscriptionTierId,
} from './types.js';
import {
  EVENT_CRATES,
  EVENT_CRATES_BY_ID,
  EVENT_ITEMS_BY_ID,
  type EventCrateId,
} from './eventCrates.js';
import type {
  AdaptiveDifficultyTier,
  LockedMissionRecord,
} from './eventAdaptive.js';

export * from './eventCrates.js';
export * from './eventAdaptive.js';

export const EVENT_DAY_MS = 86_400_000;
export const WINTER_FESTIVAL_DURATION_DAYS = 30;
export const WINTER_FESTIVAL_DURATION_MS = WINTER_FESTIVAL_DURATION_DAYS * EVENT_DAY_MS;
export const WINTER_FESTIVAL_ID = 'cety_winter_festival_v1';
export const WEEKLY_WINNER_BUDDY_COINS = 10; // Fixed 10 Buddy Coins for Rank #1 weekly winner, never scaled
export const WEEKLY_RANK2_DIAMONDS = 150; // Fixed 150 Diamonds for Rank #2 weekly winner
export const WEEKLY_RANK3_SOVEREIGN_COINS = 500_000; // Fixed 500,000 Sovereign Coins for Rank #3 weekly winner
export const MAX_EVENT_MILESTONE_POINTS = 50_000;

// Anchor default 30-day Winter Festival window: Dec 1 2026 00:00:00Z -> Dec 31 2026 00:00:00Z
export const DEFAULT_WINTER_START_MS = Date.UTC(2026, 11, 1, 0, 0, 0, 0);
export const DEFAULT_WINTER_END_MS = DEFAULT_WINTER_START_MS + WINTER_FESTIVAL_DURATION_MS;

export type EventLifecycleStatus =
  | 'draft'
  | 'scheduled'
  | 'active'
  | 'paused'
  | 'completed';

export type EventMissionCategory =
  | 'economy'
  | 'construction'
  | 'production'
  | 'progression'
  | 'special_winter';

export type EventDifficulty = 'Medium' | 'Hard' | 'Expert';

export type EventMetricKey =
  | 'net_income_per_sec'
  | 'gross_income_per_sec'
  | 'real_gdp'
  | 'happiness_pct'
  | 'fiscal_surplus_balanced'
  | 'total_buildings'
  | 'total_building_upgrades'
  | 'energy_buildings_with_grid'
  | 'resource_stock_total'
  | 'active_production_chains'
  | 'heavy_industry_utilized'
  | 'tech_unlocked_count'
  | 'completed_mega_projects'
  | 'national_rank'
  | 'green_aurora_efficiency'
  | 'polar_logistics_and_stickers'
  | 'winter_sovereign_readiness'
  | 'industrial_supply_step'
  | 'factory_modernization_step'
  | 'energy_ratio_pct'
  | 'smart_grid_green_doctrine'
  | 'civic_morale_pair'
  | 'trade_hubs_and_stickers'
  | 'fused_and_megaproject';

export interface EventRewardGrant {
  cash?: number;
  diamonds?: number;
  buddyCoins?: number;
  subscriptionTier?: SubscriptionTierId;
  queueSubscriptionTier?: QueueSubscriptionTierId;
  cosmeticIds?: string[];
  achievementId?: string;
  crateId?: EventCrateId;
  items?: Record<string, number>;
  requiresSubscriptionChoice?: boolean;
}

export interface EventMissionDef {
  id: string;
  category: EventMissionCategory;
  title: string;
  description: string;
  difficulty: EventDifficulty;
  objectiveLabel: string;
  metric: EventMetricKey;
  target: number;
  points: number;
  reward?: EventRewardGrant;
}

export interface EventQuestStepDef {
  stepId: string;
  order: number;
  title: string;
  description: string;
  objectiveLabel: string;
  metric: EventMetricKey;
  target: number;
  points: number;
  reward?: EventRewardGrant;
}

export interface EventQuestDef {
  id: string;
  title: string;
  category: EventMissionCategory;
  description: string;
  difficulty: EventDifficulty;
  steps: EventQuestStepDef[];
}

export interface EventMilestoneDef {
  id: string;
  order: number;
  title: string;
  description: string;
  pointsRequired: number;
  isGrandReward?: boolean;
  requiresSubscriptionChoice?: boolean;
  crateId?: EventCrateId;
  visualAsset?: 'chest' | 'frozen_castle' | 'crate_3d' | 'subscription_crown';
  reward: EventRewardGrant;
}

export interface EventEconomyBudget {
  maxCoinsPerPlayer: number;
  maxDiamondsPerPlayer: number;
  maxBuddyCoinsFromMilestonesPerPlayer: number;
  maxWeeklyWinnerBuddyCoins: number;
  maxSubscriptionDaysPerPlayer: number;
}

export interface EventWeekBounds {
  weekIndex: 1 | 2 | 3 | 4;
  label: string;
  dayRangeLabel: string;
  startAtMs: number;
  endAtMs: number;
  prizeBuddyCoins: number;
}

export interface EventConfig {
  id: string;
  title: string;
  subtitle: string;
  theme: 'winter_festival' | 'seasonal_classic';
  bannerIcon: string;
  status: EventLifecycleStatus;
  published: boolean;
  noDailyLoginRewards: true;
  enforceExact30Days: boolean;
  durationDays: number;
  startAtMs: number;
  endAtMs: number;
  weeklyResetDays: [7, 7, 7, 9];
  weeklyPrizeBuddyCoins: number;
  rulesSummary: string[];
  missions: EventMissionDef[];
  quests: EventQuestDef[];
  milestones: EventMilestoneDef[];
  economyBudget: EventEconomyBudget;
  updatedAtMs: number;
  updatedByUid?: string;
  publishedAtMs?: number;
}

export interface EventLeaderboardRow {
  uid: string;
  username: string;
  countryCode: string;
  countryName: string;
  rank: number;
  gdp: number;
  cosFrame?: string;
  cosNameFx?: string;
  cosBadge?: string;
  cosLbAnim?: string;
  overallPoints: number;
  weeklyPoints: number;
  reachedWeeklyAtMs: number;
  reachedOverallAtMs: number;
  weekIndex: 1 | 2 | 3 | 4;
  restrictedUntilMs?: number;
  updatedAtMs: number;
}

export type WeeklyTop3RewardKind = 'buddy_coins' | 'diamonds' | 'cash';
export type WeeklyTop3DeliveryStatus = 'delivered' | 'pending' | 'failed';

export interface WeeklyTop3RewardSpec {
  rank: 1 | 2 | 3;
  rewardKind: WeeklyTop3RewardKind;
  amount: number;
  label: string;
}

export function getWeeklyTop3RewardForRank(rank: number): WeeklyTop3RewardSpec | null {
  if (rank === 1) {
    return {
      rank: 1,
      rewardKind: 'buddy_coins',
      amount: WEEKLY_WINNER_BUDDY_COINS,
      label: `${WEEKLY_WINNER_BUDDY_COINS} Buddy Coins`,
    };
  }
  if (rank === 2) {
    return {
      rank: 2,
      rewardKind: 'diamonds',
      amount: WEEKLY_RANK2_DIAMONDS,
      label: `${WEEKLY_RANK2_DIAMONDS} Diamonds`,
    };
  }
  if (rank === 3) {
    return {
      rank: 3,
      rewardKind: 'cash',
      amount: WEEKLY_RANK3_SOVEREIGN_COINS,
      label: `${WEEKLY_RANK3_SOVEREIGN_COINS.toLocaleString('en-US')} Sovereign Coins`,
    };
  }
  return null;
}

export interface WeeklyTop3Placement {
  rank: 1 | 2 | 3;
  uid: string;
  username: string;
  countryCode: string;
  countryName: string;
  cosFrame?: string;
  cosNameFx?: string;
  cosBadge?: string;
  weeklyPoints: number;
  reachedAtMs: number;
  rewardKind: WeeklyTop3RewardKind;
  rewardAmount: number;
  rewardLabel: string;
  deliveryStatus: WeeklyTop3DeliveryStatus;
  txId?: string;
  distributedAtMs?: number;
  lastAttemptAtMs?: number;
  errorMsg?: string;
}

export interface EventWeeklyWinnerRecord {
  eventId: string;
  weekIndex: 1 | 2 | 3 | 4;
  weekLabel: string;
  winnerUid: string;
  winnerUsername: string;
  winnerCountryCode: string;
  winnerCountryName: string;
  winningPoints: number;
  reachedAtMs: number;
  prizeBuddyCoins: number;
  finalizedAtMs: number;
  claimedAtMs?: number;
  claimTxId?: string;
  tieBreakApplied: boolean;
  runnerUpUid?: string;
  runnerUpPoints?: number;
  placements?: WeeklyTop3Placement[];
  distributionStatus?: 'completed' | 'partial' | 'pending';
  lastDistributionAtMs?: number;
}

export interface EventCrateOpenHistoryEntry {
  txId: string;
  crateId: EventCrateId;
  crateName: string;
  dropId: string;
  dropLabel: string;
  cashGranted: number;
  diamondsGranted: number;
  itemsGranted: Record<string, number>;
  stickersGranted: string[];
  cosmeticsGranted: string[];
  openedAtMs: number;
}

export interface EventSubscriptionRewardClaim {
  tier: SubscriptionTierId | QueueSubscriptionTierId;
  subKind: 'account' | 'queue';
  title: string;
  activatedAtMs: number;
  expiresAtMs: number;
}

export interface EventPointLedgerEntry {
  txId: string;
  eventId: string;
  uid: string;
  sourceType:
    | 'mission'
    | 'quest_step'
    | 'milestone'
    | 'weekly_winner'
    | 'admin_adjustment'
    | 'crate_open'
    | 'sub_choice';
  sourceId: string;
  title: string;
  overallPointsDelta: number;
  weeklyPointsDelta: number;
  weekIndex: number;
  cashGranted: number;
  diamondsGranted: number;
  buddyCoinsGranted: number;
  subscriptionGranted?: string;
  cosmeticsGranted?: string[];
  achievementGranted?: string;
  createdAtMs: number;
}

export interface EventParticipantState {
  uid: string;
  eventId: string;
  overallPoints: number;
  weeklyPointsByWeek: Record<string, number>;
  weeklyReachedAtByWeek: Record<string, number>;
  overallReachedAtMs: number;
  claimedMissions: Record<string, number>;
  claimedQuestSteps: Record<string, number>;
  claimedMilestones: Record<string, number>;
  claimedWeeklyWins: Record<string, number>;
  crates?: Record<string, number>;
  inventory?: Record<string, number>;
  crateHistory?: EventCrateOpenHistoryEntry[];
  acceptedMissions?: Record<string, LockedMissionRecord>;
  adaptiveTier?: AdaptiveDifficultyTier;
  subscriptionRewardClaim?: EventSubscriptionRewardClaim;
  lastActiveAtMs: number;
  updatedAtMs: number;
}

export interface EventAuditLogEntry {
  id: string;
  eventId: string;
  actorUid: string;
  actorEmail?: string;
  action: string;
  summary: string;
  simulationStatus?: 'safe' | 'caution' | 'blocked';
  createdAtMs: number;
}

export interface EventSuspiciousEntry {
  id: string;
  eventId: string;
  uid: string;
  code: string;
  reason: string;
  detail?: string;
  severity?: 'low' | 'medium' | 'high';
  createdAtMs: number;
  resolved: boolean;
}

export interface EventEconomySimulationResult {
  status: 'safe' | 'caution' | 'blocked';
  errors: string[];
  warnings: string[];
  maxMissionPoints: number;
  maxQuestPoints: number;
  totalPossiblePoints: number;
  grandRewardPointsRequired: number;
  maxCoinsPerPlayer: number;
  maxDiamondsPerPlayer: number;
  maxBuddyCoinsPerPlayerFromMilestones: number;
  totalWeeklyWinnerBuddyCoins: number;
  maxSubscriptionDaysPerPlayer: number;
  estimatedInflationPct: number;
}

export const EVENT_MISSION_CATEGORY_META: Record<
  EventMissionCategory,
  { label: string; badge: string; desc: string }
> = {
  economy: {
    label: 'Economy',
    badge: 'GDP & Surplus',
    desc: 'Revenue stability, GDP milestones, and balanced inflation targets.',
  },
  construction: {
    label: 'Construction',
    badge: 'Skyline & Grid',
    desc: 'Strategic civic construction, retrofits, and winter grid capacity.',
  },
  production: {
    label: 'Production',
    badge: 'Supply & Output',
    desc: 'Resource reserves, supply chains, and industrial utilization.',
  },
  progression: {
    label: 'Progression',
    badge: 'Tech & Ranks',
    desc: 'Research breakthroughs, mega projects, and national charter advancement.',
  },
  special_winter: {
    label: 'Special Winter',
    badge: 'Seasonal Mastery',
    desc: 'High-discipline alpine sustainability, logistics, and winter readiness.',
  },
};

export function createDefaultWinterFestivalConfig(
  startAtMs = DEFAULT_WINTER_START_MS,
  updatedAtMs = DEFAULT_WINTER_START_MS,
): EventConfig {
  const safeStart = Math.floor(startAtMs);
  const safeEnd = safeStart + WINTER_FESTIVAL_DURATION_MS;
  return {
    id: WINTER_FESTIVAL_ID,
    title: 'CETY Winter Festival',
    subtitle: '30-Day Adaptive Economic Championship · 10 Crate Tiers & 50,000-Pt 7-Day Subscription',
    theme: 'winter_festival',
    bannerIcon: '☃️',
    status: 'active',
    published: true,
    noDailyLoginRewards: true,
    enforceExact30Days: true,
    durationDays: WINTER_FESTIVAL_DURATION_DAYS,
    startAtMs: safeStart,
    endAtMs: safeEnd,
    weeklyResetDays: [7, 7, 7, 9],
    weeklyPrizeBuddyCoins: WEEKLY_WINNER_BUDDY_COINS,
    rulesSummary: [
      'Exactly 30 days on the server-authoritative clock for every nation worldwide.',
      'Zero daily login rewards — Event Points come strictly from verified Adaptive Daily Missions and Multi-Step Quest Chains tailored to your real economy.',
      'Cumulative Overall Event Points progress from 500 to 50,000 across 10 functional 3D Crate milestones and the final 50,000-pt 7-Day Subscription choice.',
      'Weekly Competition Points reset every week across 4 rounds (Days 1–7, 8–14, 15–21, 22–30) and never erase your 30-day Overall Points.',
      'Buddy Coin Week Top 3 Rewards (auto-distributed at week end): #1 = 10 Buddy Coins, #2 = 150 Diamonds, #3 = 500,000 Sovereign Coins (Rank #4+ receive seasonal points only). Deterministic tie-break: earliest score timestamp, then UID.',
      'Crate openings and mission verifications execute authoritatively on the server; tampering triggers the 30-minute restriction.',
    ],
    missions: [
      // A. Economy Missions
      {
        id: 'wf_eco_revenue',
        category: 'economy',
        title: 'Winter Treasury Cashflow',
        description: 'Build a resilient winter budget generating at least $180/sec in real net income.',
        difficulty: 'Medium',
        objectiveLabel: 'Reach $180/s Net National Income',
        metric: 'net_income_per_sec',
        target: 180,
        points: 180,
        reward: { cash: 25_000 },
      },
      {
        id: 'wf_eco_gdp',
        category: 'economy',
        title: 'Snowbelt Sovereign GDP',
        description: 'Expand total economic output across buildings and productivity to $2.5M Real GDP.',
        difficulty: 'Hard',
        objectiveLabel: 'Reach $2.5M Real GDP',
        metric: 'real_gdp',
        target: 2_500_000,
        points: 260,
        reward: { diamonds: 5 },
      },
      {
        id: 'wf_eco_profit_eff',
        category: 'economy',
        title: 'Balanced Winter Prosperity',
        description: 'Maintain 68%+ citizen happiness while keeping positive net income and inflation at or below 6%.',
        difficulty: 'Hard',
        objectiveLabel: '68%+ Happiness, Positive Net & <= 6% Inflation',
        metric: 'fiscal_surplus_balanced',
        target: 1,
        points: 240,
        reward: { cash: 60_000 },
      },

      // B. Construction Missions
      {
        id: 'wf_con_urban',
        category: 'construction',
        title: 'Frost-Proof Capital',
        description: 'Expand your national skyline with 24 completed buildings across sectors.',
        difficulty: 'Medium',
        objectiveLabel: 'Own 24 Total Buildings',
        metric: 'total_buildings',
        target: 24,
        points: 160,
        reward: { cash: 20_000 },
      },
      {
        id: 'wf_con_upgrades',
        category: 'construction',
        title: 'Winter Retrofit Program',
        description: 'Reinforce infrastructure durability by completing 8 cumulative building level upgrades.',
        difficulty: 'Hard',
        objectiveLabel: 'Accumulate 8 Building Upgrades',
        metric: 'total_building_upgrades',
        target: 8,
        points: 240,
        reward: { diamonds: 4 },
      },
      {
        id: 'wf_con_energy',
        category: 'construction',
        title: 'Sub-Zero Power Grid',
        description: 'Operate at least 6 energy facilities with 100%+ grid supply coverage.',
        difficulty: 'Hard',
        objectiveLabel: '6 Power Plants & >= 100% Grid Coverage',
        metric: 'energy_buildings_with_grid',
        target: 6,
        points: 230,
        reward: { cash: 45_000 },
      },

      // C. Production Missions
      {
        id: 'wf_pro_stock',
        category: 'production',
        title: 'Strategic Winter Reserve',
        description: 'Build an active domestic stockpile holding at least 120 combined resource units.',
        difficulty: 'Medium',
        objectiveLabel: 'Hold 120 Total Resource Units',
        metric: 'resource_stock_total',
        target: 120,
        points: 180,
        reward: { cash: 30_000 },
      },
      {
        id: 'wf_pro_chains',
        category: 'production',
        title: 'Alpine Supply Chains',
        description: 'Keep 2 industrial resource production chains operating simultaneously.',
        difficulty: 'Hard',
        objectiveLabel: 'Activate 2 Production Chains',
        metric: 'active_production_chains',
        target: 2,
        points: 250,
        reward: { diamonds: 5 },
      },
      {
        id: 'wf_pro_heavy',
        category: 'production',
        title: 'Winter Foundry Efficiency',
        description: 'Operate at least 6 industrial plants (Factories / Steel / Heavy Machinery) at >= 75% utilization.',
        difficulty: 'Hard',
        objectiveLabel: '6 Heavy Industry Plants at >= 75% Util',
        metric: 'heavy_industry_utilized',
        target: 6,
        points: 240,
        reward: { cash: 55_000 },
      },

      // D. Progression Missions
      {
        id: 'wf_prg_tech',
        category: 'progression',
        title: 'Arctic Research Directive',
        description: 'Advance your scientific base by unlocking 4 national technologies.',
        difficulty: 'Medium',
        objectiveLabel: 'Unlock 4 Research Technologies',
        metric: 'tech_unlocked_count',
        target: 4,
        points: 190,
        reward: { diamonds: 4 },
      },
      {
        id: 'wf_prg_mega',
        category: 'progression',
        title: 'Grand Civic Monument',
        description: 'Finish and claim at least 1 national Mega Project.',
        difficulty: 'Hard',
        objectiveLabel: 'Complete 1 Mega Project',
        metric: 'completed_mega_projects',
        target: 1,
        points: 270,
        reward: { cash: 75_000 },
      },
      {
        id: 'wf_prg_rank',
        category: 'progression',
        title: 'Sovereign Charter',
        description: 'Advance your national standing to Rank 4 (Entrepreneur) or higher.',
        difficulty: 'Medium',
        objectiveLabel: 'Reach National Rank 4',
        metric: 'national_rank',
        target: 4,
        points: 200,
        reward: { diamonds: 4 },
      },

      // E. Special Winter Missions
      {
        id: 'wf_win_green_warmth',
        category: 'special_winter',
        title: 'Aurora Clean Warmth',
        description: 'Fund >= 8% Green Subsidies, sustain 72%+ Happiness, and keep pollution at or below 35.',
        difficulty: 'Hard',
        objectiveLabel: 'Green >= 8%, Hap >= 72%, Pollution <= 35',
        metric: 'green_aurora_efficiency',
        target: 1,
        points: 260,
        reward: { diamonds: 6 },
      },
      {
        id: 'wf_win_trade_convoy',
        category: 'special_winter',
        title: 'Polar Freight & Emblems',
        description: 'Operate >= 3 Freight/Logistics Hubs and collect at least 8 unique Stickers.',
        difficulty: 'Hard',
        objectiveLabel: '3 Freight Hubs & 8 Unique Stickers',
        metric: 'polar_logistics_and_stickers',
        target: 1,
        points: 240,
        reward: { cash: 50_000 },
      },
      {
        id: 'wf_win_citadel_ready',
        category: 'special_winter',
        title: 'Frozen Sovereign Readiness',
        description: 'Reach Player Level 8, maintain 40+ buildings, and enact stances in 3+ Policy categories.',
        difficulty: 'Expert',
        objectiveLabel: 'Level 8, 40 Buildings & 3 Policy Stances',
        metric: 'winter_sovereign_readiness',
        target: 1,
        points: 320,
        reward: { diamonds: 8 },
      },
    ],
    quests: [
      {
        id: 'q_winter_industrial',
        title: 'Winter Industrial Expansion',
        category: 'production',
        description: 'Scale raw material supply, modernize factories, and lock in high-margin industrial revenue.',
        difficulty: 'Hard',
        steps: [
          {
            stepId: 'step_1_supply',
            order: 1,
            title: 'Raw Material & Cashflow Base',
            description: 'Generate $100/s gross revenue and accumulate 60 resource units in stock.',
            objectiveLabel: 'Gross >= $100/s & 60 Resource Stock',
            metric: 'industrial_supply_step',
            target: 1,
            points: 90,
          },
          {
            stepId: 'step_2_upgrade_factories',
            order: 2,
            title: 'Factory Modernization',
            description: 'Own 4+ Factories/Steel Plants with at least +4 total industrial upgrade levels.',
            objectiveLabel: '4 Industrial Plants & +4 Factory Upgrade Lvls',
            metric: 'factory_modernization_step',
            target: 1,
            points: 110,
            reward: { cash: 40_000 },
          },
          {
            stepId: 'step_3_business_revenue',
            order: 3,
            title: 'Sovereign Revenue Scale',
            description: 'Achieve $250/s verified net national income.',
            objectiveLabel: 'Net Income >= $250/s',
            metric: 'net_income_per_sec',
            target: 250,
            points: 130,
          },
          {
            stepId: 'step_4_industrial_apex',
            order: 4,
            title: 'Final Production Mastery',
            description: 'Run 2 active production chains with 200+ resource reserve units.',
            objectiveLabel: '2 Active Chains & 200 Resource Stock',
            metric: 'active_production_chains',
            target: 2,
            points: 170,
            reward: { diamonds: 6, achievementId: 'ach_winter_industrial' },
          },
        ],
      },
      {
        id: 'q_polar_clean_grid',
        title: 'Polar Clean Energy Grid',
        category: 'construction',
        description: 'Engineer a surplus winter electricity grid powered by renewables and Smart Grid doctrine.',
        difficulty: 'Medium',
        steps: [
          {
            stepId: 'step_1_grid_plants',
            order: 1,
            title: 'Power Expansion',
            description: 'Operate at least 4 power facilities covering 100% of national demand.',
            objectiveLabel: '4 Power Facilities & Balanced Grid',
            metric: 'energy_buildings_with_grid',
            target: 4,
            points: 80,
          },
          {
            stepId: 'step_2_surplus',
            order: 2,
            title: 'Winter Reserve Margin',
            description: 'Raise grid supply capacity to 110%+ of demand.',
            objectiveLabel: 'Grid Coverage >= 110%',
            metric: 'energy_ratio_pct',
            target: 110,
            points: 100,
          },
          {
            stepId: 'step_3_smart_grid',
            order: 3,
            title: 'Smart Grid Accord',
            description: 'Research Smart Power Grid and enact Clean Grid Mandate (Energy Policy).',
            objectiveLabel: 'Smart Grid Tech & Clean Grid Policy',
            metric: 'smart_grid_green_doctrine',
            target: 1,
            points: 140,
            reward: { cash: 45_000, diamonds: 4 },
          },
        ],
      },
      {
        id: 'q_arctic_diplomacy',
        title: 'Arctic Trade & Civic Accord',
        category: 'special_winter',
        description: 'Unite citizen morale, trade emblems, and monumental civic construction.',
        difficulty: 'Hard',
        steps: [
          {
            stepId: 'step_1_morale',
            order: 1,
            title: 'Civic Morale Stability',
            description: 'Sustain 70%+ Happiness and 55%+ Government Approval.',
            objectiveLabel: '70% Hap & 55% Approval',
            metric: 'civic_morale_pair',
            target: 1,
            points: 80,
          },
          {
            stepId: 'step_2_trade',
            order: 2,
            title: 'Trade & Emblems Network',
            description: 'Own 5+ Commercial/Trade structures and 6+ unique Stickers.',
            objectiveLabel: '5 Commercial/Trade & 6 Stickers',
            metric: 'trade_hubs_and_stickers',
            target: 1,
            points: 110,
          },
          {
            stepId: 'step_3_accord',
            order: 3,
            title: 'Sovereign Accord',
            description: 'Fuse 2 Stickers and complete 1 Mega Project.',
            objectiveLabel: '2 Fused Stickers & 1 Mega Project',
            metric: 'fused_and_megaproject',
            target: 1,
            points: 150,
            reward: { diamonds: 6 },
          },
        ],
      },
      {
        id: 'q_sovereign_citadel',
        title: 'Frozen Citadel Foundations',
        category: 'progression',
        description: 'Prove multi-sector readiness to claim the Frozen Castle architectural crown.',
        difficulty: 'Expert',
        steps: [
          {
            stepId: 'step_1_gdp',
            order: 1,
            title: 'Treasury Foundations',
            description: 'Grow your economy to at least $1.5M Real GDP.',
            objectiveLabel: 'Real GDP >= $1.5M',
            metric: 'real_gdp',
            target: 1_500_000,
            points: 100,
          },
          {
            stepId: 'step_2_tech',
            order: 2,
            title: 'Scientific Vanguard',
            description: 'Complete 5 Research Technologies across national doctrines.',
            objectiveLabel: '5 Unlocked Technologies',
            metric: 'tech_unlocked_count',
            target: 5,
            points: 120,
          },
          {
            stepId: 'step_3_citadel',
            order: 3,
            title: 'Frozen Citadel Readiness',
            description: 'Operate 45+ buildings across your nation.',
            objectiveLabel: 'Own 45 Total Buildings',
            metric: 'total_buildings',
            target: 45,
            points: 160,
            reward: { diamonds: 8, cash: 80_000 },
          },
        ],
      },
    ],
    milestones: [
      ...EVENT_CRATES.map((crate) => ({
        id: `ms_wf_${crate.pointsRequired}`,
        order: crate.tierOrder,
        title: crate.name,
        description: crate.description,
        pointsRequired: crate.pointsRequired,
        crateId: crate.id,
        visualAsset: 'crate_3d' as const,
        reward: {
          crateId: crate.id,
        },
      })),
      {
        id: 'ms_wf_50000',
        order: 11,
        title: '7-Day Subscription Choice',
        description:
          'Reach 50,000 cumulative Event Points to choose ONE genuine 7-day subscription: Ultimate Plan (7 Days) OR Weekly Mega Queue (7 Days).',
        pointsRequired: MAX_EVENT_MILESTONE_POINTS,
        isGrandReward: true,
        requiresSubscriptionChoice: true,
        visualAsset: 'subscription_crown' as const,
        reward: {
          requiresSubscriptionChoice: true,
          achievementId: 'ach_winter_grand_castle',
        },
      },
    ],
    economyBudget: {
      maxCoinsPerPlayer: 4_500_000,
      maxDiamondsPerPlayer: 500,
      maxBuddyCoinsFromMilestonesPerPlayer: 0,
      maxWeeklyWinnerBuddyCoins: WEEKLY_WINNER_BUDDY_COINS,
      maxSubscriptionDaysPerPlayer: 7,
    },
    updatedAtMs,
  };
}

export const DEFAULT_WINTER_FESTIVAL_CONFIG: EventConfig = createDefaultWinterFestivalConfig();

export function resolveEffectiveEventStatus(
  event: EventConfig,
  nowMs: number,
): EventLifecycleStatus {
  if (!event.published || event.status === 'draft') return 'draft';
  if (event.status === 'paused') return 'paused';
  if (event.status === 'completed' || nowMs >= event.endAtMs) return 'completed';
  if (nowMs < event.startAtMs) return 'scheduled';
  return 'active';
}

export function getEventWeekBounds(
  event: Pick<EventConfig, 'startAtMs' | 'endAtMs' | 'weeklyPrizeBuddyCoins'>,
): EventWeekBounds[] {
  const s = Math.floor(event.startAtMs);
  const e = Math.floor(event.endAtMs);
  const w1End = Math.min(e, s + 7 * EVENT_DAY_MS);
  const w2End = Math.min(e, s + 14 * EVENT_DAY_MS);
  const w3End = Math.min(e, s + 21 * EVENT_DAY_MS);
  const prize = WEEKLY_WINNER_BUDDY_COINS;
  return [
    {
      weekIndex: 1,
      label: 'Week 1',
      dayRangeLabel: 'Days 1–7',
      startAtMs: s,
      endAtMs: w1End,
      prizeBuddyCoins: prize,
    },
    {
      weekIndex: 2,
      label: 'Week 2',
      dayRangeLabel: 'Days 8–14',
      startAtMs: w1End,
      endAtMs: w2End,
      prizeBuddyCoins: prize,
    },
    {
      weekIndex: 3,
      label: 'Week 3',
      dayRangeLabel: 'Days 15–21',
      startAtMs: w2End,
      endAtMs: w3End,
      prizeBuddyCoins: prize,
    },
    {
      weekIndex: 4,
      label: 'Week 4',
      dayRangeLabel: 'Days 22–30',
      startAtMs: w3End,
      endAtMs: e,
      prizeBuddyCoins: prize,
    },
  ];
}

export function getActiveEventWeekIndex(
  event: Pick<EventConfig, 'startAtMs' | 'endAtMs'>,
  nowMs: number,
): 1 | 2 | 3 | 4 {
  const s = Math.floor(event.startAtMs);
  if (nowMs < s) return 1;
  const elapsedDays = (nowMs - s) / EVENT_DAY_MS;
  if (elapsedDays < 7) return 1;
  if (elapsedDays < 14) return 2;
  if (elapsedDays < 21) return 3;
  return 4;
}

export function formatEventCountdown(msLeft: number): string {
  const clamped = Math.max(0, Math.floor(msLeft));
  const totalSec = Math.floor(clamped / 1000);
  const days = Math.floor(totalSec / 86_400);
  const hours = Math.floor((totalSec % 86_400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (days > 0) {
    return `${days}d ${String(hours).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m`;
  }
  return `${String(hours).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
}

export function compareEventLeaderboardRows(
  a: EventLeaderboardRow,
  b: EventLeaderboardRow,
): number {
  const ptsDiff = (b.weeklyPoints || 0) - (a.weeklyPoints || 0);
  if (ptsDiff !== 0) return ptsDiff;
  const reachedA = Number.isFinite(a.reachedWeeklyAtMs) && a.reachedWeeklyAtMs > 0 ? a.reachedWeeklyAtMs : Number.MAX_SAFE_INTEGER;
  const reachedB = Number.isFinite(b.reachedWeeklyAtMs) && b.reachedWeeklyAtMs > 0 ? b.reachedWeeklyAtMs : Number.MAX_SAFE_INTEGER;
  if (reachedA !== reachedB) return reachedA - reachedB;
  return String(a.uid || '').localeCompare(String(b.uid || ''));
}

export function evaluateEventMetric(
  state: GameState,
  metric: EventMetricKey,
  nowMs = Date.now(),
): { current: number; displayValue: string } {
  const snap = computeEconomySnapshot(state, { nowMs });
  const gdp = computeEconomySnapshot(state, { ignoreTempBoosters: true }).realGdp;
  const eco = computeResourceEcosystem(state);
  const b = state.b || {};
  const stockSum = Object.values(state.resources?.stock || {}).reduce(
    (acc, v) => acc + Math.max(0, Number(v) || 0),
    0,
  );
  const upgradeSum = Object.values(state.gx?.lvl || {}).reduce(
    (acc, v) => acc + Math.max(0, Math.floor(Number(v) || 1) - 1),
    0,
  );
  const techCount = TECH_TREE.reduce(
    (acc, t) => acc + ((state.tech?.[t.id] || 0) > 0 || (state.techLvls?.[t.id] || 0) > 0 ? 1 : 0),
    0,
  );
  const completedMega = (state.megaProjects || []).filter((p) => Boolean(p?.claimed)).length;
  const uniqueStickers = Object.values(state.stk || {}).filter((v) => Number(v) > 0).length;
  const activePolicies = Object.values(state.pol || {}).filter((v) => Number(v) > 0).length;
  const lvlInfo = getPlayerLevelInfo(state);

  switch (metric) {
    case 'net_income_per_sec': {
      const val = Math.max(0, Math.round(snap.net));
      return { current: val, displayValue: `$${val.toLocaleString('en-US')}/s` };
    }
    case 'gross_income_per_sec': {
      const val = Math.max(0, Math.round(snap.gross));
      return { current: val, displayValue: `$${val.toLocaleString('en-US')}/s` };
    }
    case 'real_gdp': {
      const val = Math.max(0, Math.round(gdp));
      return { current: val, displayValue: `$${val.toLocaleString('en-US')}` };
    }
    case 'happiness_pct': {
      const val = Math.max(0, Math.floor(safeFinite(state.hap, 0)));
      return { current: val, displayValue: `${val}%` };
    }
    case 'fiscal_surplus_balanced': {
      const hapOk = safeFinite(state.hap, 0) >= 68;
      const netOk = snap.net > 0;
      const infOk = safeFinite(snap.inflationRate, 2) <= 6;
      const ok = hapOk && netOk && infOk ? 1 : 0;
      return { current: ok, displayValue: ok ? 'Balanced' : 'In Progress' };
    }
    case 'total_buildings': {
      const val = totalBuildings(state);
      return { current: val, displayValue: `${val}` };
    }
    case 'total_building_upgrades': {
      return { current: upgradeSum, displayValue: `${upgradeSum}` };
    }
    case 'energy_buildings_with_grid': {
      const energyCount = BUILDINGS.reduce(
        (acc, def) => (def.cat === 'energy' ? acc + Math.max(0, Number(b[def.id]) || 0) : acc),
        0,
      );
      const gridOk = snap.energyRatio >= 1;
      const val = gridOk ? energyCount : Math.min(energyCount, 0);
      return {
        current: val,
        displayValue: `${energyCount} (${Math.round(snap.energyRatio * 100)}% Grid)`,
      };
    }
    case 'resource_stock_total': {
      const val = Math.floor(stockSum);
      return { current: val, displayValue: `${val} units` };
    }
    case 'active_production_chains': {
      const val = Math.max(0, Math.floor(eco.activeChains || 0));
      return { current: val, displayValue: `${val} chains` };
    }
    case 'heavy_industry_utilized': {
      const count =
        Math.max(0, Number(b.factories) || 0) +
        Math.max(0, Number(b.steel_plants) || 0) +
        Math.max(0, Number(b.heavy_machinery_plant) || 0);
      const utilOk = (snap.sectorUtil?.industry ?? snap.capacityUtilPct ?? 100) >= 75;
      const val = utilOk ? count : 0;
      return {
        current: val,
        displayValue: `${count} (${Math.round(snap.sectorUtil?.industry ?? 100)}% util)`,
      };
    }
    case 'tech_unlocked_count': {
      return { current: techCount, displayValue: `${techCount}` };
    }
    case 'completed_mega_projects': {
      return { current: completedMega, displayValue: `${completedMega}` };
    }
    case 'national_rank': {
      const val = Math.max(MIN_RANK, Math.min(CLOUD_MAX_RANK, Math.floor(Number(state.rank) || 1)));
      return { current: val, displayValue: `Rank ${val}` };
    }
    case 'green_aurora_efficiency': {
      const ok =
        safeFinite(state.green, 0) >= 8 &&
        safeFinite(state.hap, 0) >= 72 &&
        safeFinite(snap.pollutionLevel, 0) <= 35
          ? 1
          : 0;
      return { current: ok, displayValue: ok ? 'Verified' : 'In Progress' };
    }
    case 'polar_logistics_and_stickers': {
      const hubs =
        (b.roads || 0) +
        (b.railways || 0) +
        (b.ports || 0) +
        (b.airports || 0) +
        (b.logistics_center || 0) +
        (b.cargo_mega_hub || 0);
      const ok = hubs >= 3 && uniqueStickers >= 8 ? 1 : 0;
      return {
        current: ok,
        displayValue: `${hubs}/3 hubs · ${uniqueStickers}/8 stickers`,
      };
    }
    case 'winter_sovereign_readiness': {
      const ok = lvlInfo.level >= 8 && totalBuildings(state) >= 40 && activePolicies >= 3 ? 1 : 0;
      return {
        current: ok,
        displayValue: `Lv.${lvlInfo.level} · ${totalBuildings(state)} bld · ${activePolicies} pol`,
      };
    }
    case 'industrial_supply_step': {
      const ok = snap.gross >= 100 && stockSum >= 60 ? 1 : 0;
      return {
        current: ok,
        displayValue: `$${Math.round(snap.gross)}/s · ${Math.floor(stockSum)} stock`,
      };
    }
    case 'factory_modernization_step': {
      const indCount = (b.factories || 0) + (b.steel_plants || 0);
      const indUpgrades =
        Math.max(0, (state.gx?.lvl?.factories || 1) - 1) +
        Math.max(0, (state.gx?.lvl?.steel_plants || 1) - 1);
      const ok = indCount >= 4 && indUpgrades >= 4 ? 1 : 0;
      return {
        current: ok,
        displayValue: `${indCount}/4 plants · +${indUpgrades}/4 lvls`,
      };
    }
    case 'energy_ratio_pct': {
      const val = Math.round(snap.energyRatio * 100);
      return { current: val, displayValue: `${val}%` };
    }
    case 'smart_grid_green_doctrine': {
      const hasSmart = (state.tech?.smart_grid || 0) > 0 || (state.techLvls?.smart_grid || 0) > 0;
      const cleanPol = (state.pol?.p_nrg || 0) === 1;
      const ok = hasSmart && cleanPol ? 1 : 0;
      return { current: ok, displayValue: ok ? 'Verified' : 'Needs Tech & Clean Policy' };
    }
    case 'civic_morale_pair': {
      const ok = safeFinite(state.hap, 0) >= 70 && safeFinite(state.appr, 0) >= 55 ? 1 : 0;
      return {
        current: ok,
        displayValue: `${Math.floor(state.hap || 0)}% Hap · ${Math.floor(state.appr || 0)}% Appr`,
      };
    }
    case 'trade_hubs_and_stickers': {
      const comm =
        (b.markets || 0) +
        (b.shopping_centers || 0) +
        (b.ports || 0) +
        (b.airports || 0) +
        (b.trade_center || 0);
      const ok = comm >= 5 && uniqueStickers >= 6 ? 1 : 0;
      return {
        current: ok,
        displayValue: `${comm}/5 hubs · ${uniqueStickers}/6 stickers`,
      };
    }
    case 'fused_and_megaproject': {
      const ok = (state.fused || 0) >= 2 && completedMega >= 1 ? 1 : 0;
      return {
        current: ok,
        displayValue: `${state.fused || 0}/2 fused · ${completedMega}/1 project`,
      };
    }
  }
}

export function computeRewardGrantTotals(grant: EventRewardGrant | undefined): {
  cash: number;
  diamonds: number;
  buddyCoins: number;
  subscriptionDays: number;
} {
  if (!grant) return { cash: 0, diamonds: 0, buddyCoins: 0, subscriptionDays: 0 };
  let subDays = 0;
  if (grant.subscriptionTier) {
    const def = SUBSCRIPTIONS.find((s) => s.id === grant.subscriptionTier);
    if (def) subDays += def.durMs / EVENT_DAY_MS;
  }
  if (grant.queueSubscriptionTier) {
    const qDef = QUEUE_SUBSCRIPTIONS.find((q) => q.id === grant.queueSubscriptionTier);
    if (qDef) subDays += qDef.durMs / EVENT_DAY_MS;
  }
  return {
    cash: Math.max(0, Math.floor(grant.cash || 0)),
    diamonds: Math.max(0, Math.floor(grant.diamonds || 0)),
    buddyCoins: Math.max(0, Math.round((grant.buddyCoins || 0) * 10) / 10),
    subscriptionDays: subDays,
  };
}

export function simulateEventEconomyImpact(
  config: EventConfig,
): EventEconomySimulationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!config.title || config.title.trim().length < 3) {
    errors.push('Event title must be at least 3 characters.');
  }
  if (!config.noDailyLoginRewards) {
    errors.push('Daily login rewards are strictly prohibited for seasonal events.');
  }
  const durationMs = Math.floor(config.endAtMs) - Math.floor(config.startAtMs);
  if (durationMs <= 0) {
    errors.push('End timestamp must be strictly after start timestamp.');
  } else if (config.enforceExact30Days && durationMs !== WINTER_FESTIVAL_DURATION_MS) {
    errors.push('Event duration must be exactly 30 days (2,592,000,000 ms).');
  }
  if (config.weeklyPrizeBuddyCoins !== WEEKLY_WINNER_BUDDY_COINS) {
    errors.push(`Weekly winner reward must be fixed at exactly ${WEEKLY_WINNER_BUDDY_COINS} Buddy Coins.`);
  }

  let maxMissionPoints = 0;
  let maxQuestPoints = 0;
  let maxCoinsPerPlayer = 0;
  let maxDiamondsPerPlayer = 0;
  let maxBuddyCoinsPerPlayerFromMilestones = 0;
  let maxSubscriptionDaysPerPlayer = 0;

  const inspectGrant = (grant: EventRewardGrant | undefined, label: string) => {
    if (!grant) return;
    const t = computeRewardGrantTotals(grant);
    maxCoinsPerPlayer += t.cash;
    maxDiamondsPerPlayer += t.diamonds;
    maxBuddyCoinsPerPlayerFromMilestones += t.buddyCoins;
    maxSubscriptionDaysPerPlayer += t.subscriptionDays;
    if (grant.crateId) {
      const crateDef = EVENT_CRATES_BY_ID.get(grant.crateId);
      if (!crateDef) {
        errors.push(`${label} references an unknown crate '${grant.crateId}'.`);
      } else {
        const worstCash = Math.max(0, ...crateDef.pool.map((d) => d.cash || 0));
        const worstDiamonds = Math.max(
          0,
          ...crateDef.pool.map((d) => (d.diamonds || 0) + (d.fallbackDiamondsIfOwnedCosmetic || 0)),
        );
        maxCoinsPerPlayer += worstCash;
        maxDiamondsPerPlayer += worstDiamonds;
      }
    }
    if (grant.requiresSubscriptionChoice) {
      maxSubscriptionDaysPerPlayer += 7;
    }
    if (grant.subscriptionTier && !SUBSCRIPTIONS.some((s) => s.id === grant.subscriptionTier)) {
      errors.push(`${label} references an invalid subscription tier.`);
    }
    if (
      grant.queueSubscriptionTier &&
      !QUEUE_SUBSCRIPTIONS.some((q) => q.id === grant.queueSubscriptionTier)
    ) {
      errors.push(`${label} references an invalid queue subscription tier.`);
    }
    for (const cosId of grant.cosmeticIds || []) {
      if (!COSMETIC_BY_ID.has(cosId)) {
        errors.push(`${label} references unknown cosmetic '${cosId}'.`);
      }
    }
  };

  for (const m of config.missions) {
    if (m.points <= 0 || m.points > 2000) {
      errors.push(`Mission '${m.id}' points (${m.points}) out of safe bounds (1..2000).`);
    }
    maxMissionPoints += Math.max(0, m.points);
    inspectGrant(m.reward, `Mission '${m.id}'`);
  }

  for (const q of config.quests) {
    for (const s of q.steps) {
      if (s.points <= 0 || s.points > 2000) {
        errors.push(`Quest step '${q.id}/${s.stepId}' points out of safe bounds.`);
      }
      maxQuestPoints += Math.max(0, s.points);
      inspectGrant(s.reward, `Quest step '${q.id}/${s.stepId}'`);
    }
  }

  let grandRewardPointsRequired = 0;
  for (const ms of config.milestones) {
    if (ms.pointsRequired > grandRewardPointsRequired) {
      grandRewardPointsRequired = ms.pointsRequired;
    }
    inspectGrant(ms.reward, `Milestone '${ms.id}'`);
  }

  // Account for the adaptive mission & quest pool across the event period (5,200/day + 16,000 quests)
  const adaptiveDailyTotal = Math.max(1, config.durationDays) * 5_200;
  const adaptiveQuestTotal = 16_000;
  const totalPossiblePoints = Math.max(
    maxMissionPoints + maxQuestPoints,
    adaptiveDailyTotal + adaptiveQuestTotal,
  );
  if (grandRewardPointsRequired > totalPossiblePoints) {
    errors.push(
      `Grand milestone (${grandRewardPointsRequired} pts) exceeds total achievable points (${totalPossiblePoints} pts).`,
    );
  }

  const budget = config.economyBudget;
  if (maxCoinsPerPlayer > budget.maxCoinsPerPlayer) {
    errors.push(
      `Total Coin rewards (${maxCoinsPerPlayer.toLocaleString('en-US')}) exceed economy budget cap (${budget.maxCoinsPerPlayer.toLocaleString('en-US')}).`,
    );
  }
  if (maxDiamondsPerPlayer > budget.maxDiamondsPerPlayer) {
    errors.push(
      `Total Diamond rewards (${maxDiamondsPerPlayer}) exceed economy budget cap (${budget.maxDiamondsPerPlayer}).`,
    );
  }
  if (maxBuddyCoinsPerPlayerFromMilestones > budget.maxBuddyCoinsFromMilestonesPerPlayer) {
    errors.push(
      `Milestone Buddy Coins (${maxBuddyCoinsPerPlayerFromMilestones}) exceed cap (${budget.maxBuddyCoinsFromMilestonesPerPlayer}).`,
    );
  }
  if (maxSubscriptionDaysPerPlayer > budget.maxSubscriptionDaysPerPlayer) {
    errors.push(
      `Total subscription duration (${maxSubscriptionDaysPerPlayer.toFixed(2)} days) exceeds safe cap (${budget.maxSubscriptionDaysPerPlayer} days).`,
    );
  }

  const totalWeeklyWinnerBuddyCoins = 4 * WEEKLY_WINNER_BUDDY_COINS;
  const estimatedInflationPct =
    Math.round(
      ((maxCoinsPerPlayer / Math.max(1, budget.maxCoinsPerPlayer)) * 2.1 +
        (maxDiamondsPerPlayer / Math.max(1, budget.maxDiamondsPerPlayer)) * 1.4) *
        100,
    ) / 100;

  if (estimatedInflationPct > 3.0 && errors.length === 0) {
    warnings.push(
      `Moderate seasonal liquidity expansion (+${estimatedInflationPct}% index); within safe ceiling.`,
    );
  }

  const status: EventEconomySimulationResult['status'] =
    errors.length > 0 ? 'blocked' : warnings.length > 0 ? 'caution' : 'safe';

  return {
    status,
    errors,
    warnings,
    maxMissionPoints,
    maxQuestPoints,
    totalPossiblePoints,
    grandRewardPointsRequired,
    maxCoinsPerPlayer,
    maxDiamondsPerPlayer,
    maxBuddyCoinsPerPlayerFromMilestones,
    totalWeeklyWinnerBuddyCoins,
    maxSubscriptionDaysPerPlayer,
    estimatedInflationPct,
  };
}

export function applyEventRewardGrantToState(
  state: GameState,
  grant: EventRewardGrant,
  nowMs: number,
  label: string,
): {
  state: GameState;
  cashGranted: number;
  diamondsGranted: number;
  buddyCoinsGranted: number;
  subscriptionGranted?: string;
  cosmeticsGranted: string[];
  achievementGranted?: string;
} {
  let nextCash = clampCurrency(state.cash, 1e13, 0);
  let nextGems = Math.max(0, Math.floor(safeFinite(state.gems, 0)));
  let nextBuddyCoins = Math.max(
    0,
    Math.round(safeFinite(state.buddyCoins, 0) * 10) / 10,
  );
  const cashGranted = Math.max(0, Math.floor(grant.cash || 0));
  const diamondsGranted = Math.max(0, Math.floor(grant.diamonds || 0));
  const buddyCoinsGranted = Math.max(
    0,
    Math.round(safeFinite(grant.buddyCoins, 0) * 10) / 10,
  );

  nextCash = clampCurrency(nextCash + cashGranted, 1e13, 0);
  nextGems = Math.min(1_000_000_000, nextGems + diamondsGranted);
  nextBuddyCoins = Math.min(1_000_000, Math.round((nextBuddyCoins + buddyCoinsGranted) * 10) / 10);

  // Cosmetics
  const ownedSet = new Set(Array.isArray(state.cos) ? state.cos : []);
  const cosmeticsGranted: string[] = [];
  for (const cosId of grant.cosmeticIds || []) {
    if (COSMETIC_BY_ID.has(cosId) && !ownedSet.has(cosId)) {
      ownedSet.add(cosId);
      cosmeticsGranted.push(cosId);
    }
  }

  // Subscription (existing SUBSCRIPTIONS only, extends non-permanently)
  let nextSub = state.sub;
  let subscriptionGranted: string | undefined;
  if (grant.subscriptionTier) {
    const def = SUBSCRIPTIONS.find((s) => s.id === grant.subscriptionTier);
    if (def) {
      const currentExp =
        state.sub?.tier && state.sub.exp && state.sub.exp > nowMs
          ? state.sub.exp
          : nowMs;
      const tierOrder: Record<SubscriptionTierId, number> = {
        daily: 1,
        weekly: 2,
        monthly: 3,
      };
      const existingTier =
        state.sub?.exp && state.sub.exp > nowMs && state.sub.tier
          ? state.sub.tier
          : undefined;
      const chosenTier =
        existingTier && tierOrder[existingTier] > tierOrder[def.id]
          ? existingTier
          : def.id;
      const maxHorizon = nowMs + 14 * EVENT_DAY_MS;
      const newExp = Math.min(maxHorizon, currentExp + def.durMs);
      nextSub = {
        ...(state.sub || {}),
        tier: chosenTier,
        exp: newExp,
      };
      subscriptionGranted = def.n;
    }
  }

  // Queue subscription (existing QUEUE_SUBSCRIPTIONS only)
  let nextQueueSub = state.queueSub;
  if (grant.queueSubscriptionTier) {
    const qDef = QUEUE_SUBSCRIPTIONS.find(
      (q) => q.id === grant.queueSubscriptionTier,
    );
    if (qDef) {
      const currentExp =
        state.queueSub?.exp && state.queueSub.exp > nowMs
          ? state.queueSub.exp
          : nowMs;
      const existingSlots =
        state.queueSub?.exp && state.queueSub.exp > nowMs
          ? state.queueSub.slotsBonus || 0
          : 0;
      const maxHorizon = nowMs + 14 * EVENT_DAY_MS;
      nextQueueSub = {
        tier: existingSlots > qDef.slotsBonus && state.queueSub?.tier ? state.queueSub.tier : qDef.id,
        exp: Math.min(maxHorizon, currentExp + qDef.durMs),
        slotsBonus: Math.max(existingSlots, qDef.slotsBonus),
      };
      subscriptionGranted = subscriptionGranted
        ? `${subscriptionGranted} + ${qDef.n}`
        : qDef.n;
    }
  }

  // Achievements
  const nextAch = { ...(state.achievements || {}) };
  let achievementGranted: string | undefined;
  if (grant.achievementId) {
    nextAch[grant.achievementId] = 1;
    achievementGranted = grant.achievementId;
  }

  // Event Inventory Items
  const nextEventInv = { ...(state.eventInventory || {}) };
  for (const [itemId, rawQty] of Object.entries(grant.items || {})) {
    if (!EVENT_ITEMS_BY_ID.has(itemId)) continue;
    const qty = Math.max(0, Math.floor(Number(rawQty) || 0));
    if (qty > 0) {
      nextEventInv[itemId] = Math.min(999, (nextEventInv[itemId] || 0) + qty);
    }
  }

  // Sealed Event Crates
  const nextEventCrates = { ...(state.eventCrates || {}) };
  if (grant.crateId && EVENT_CRATES_BY_ID.has(grant.crateId)) {
    nextEventCrates[grant.crateId] = Math.min(99, (nextEventCrates[grant.crateId] || 0) + 1);
  }

  const existingLog = Array.isArray(state.gx?.log) ? state.gx.log : [];
  const logEntry = `Winter Event: ${label}`.slice(0, 120);

  return {
    state: {
      ...state,
      cash: nextCash,
      gems: nextGems,
      buddyCoins: nextBuddyCoins,
      cos: Array.from(ownedSet),
      sub: nextSub,
      queueSub: nextQueueSub,
      achievements: nextAch,
      eventInventory: nextEventInv,
      eventCrates: nextEventCrates,
      gx: {
        ...state.gx,
        log: [logEntry, ...existingLog].slice(0, 8),
      },
    },
    cashGranted,
    diamondsGranted,
    buddyCoinsGranted,
    ...(subscriptionGranted ? { subscriptionGranted } : {}),
    cosmeticsGranted,
    ...(achievementGranted ? { achievementGranted } : {}),
  };
}
