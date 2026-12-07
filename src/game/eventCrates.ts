import {
  BOOSTERS,
  QUEUE_SUBSCRIPTIONS,
  RESOURCE_CATALOG_16,
  STICKERS,
  SUBSCRIPTIONS,
} from './constants.js';
import { COSMETIC_BY_ID } from './cosmetics.js';
import {
  getActiveShopIncomeBooster,
  getBoosterActivationInfo,
  tickConstructionQueue,
  tickResearchQueue,
  tickUpgradeQueue,
} from './economy.js';
import { clampCurrency, safeFinite } from './numberSafety.js';
import type {
  BoosterId,
  GameState,
  QueueSubscriptionTierId,
  ResourceId,
  SubscriptionTierId,
} from './types.js';

const BOOSTERS_BY_ID = new Map(BOOSTERS.map((b) => [b.id, b] as const));

export const EVENT_CRATE_IDS = [
  'crate_normal',
  'crate_epic',
  'crate_advanced',
  'crate_rare',
  'crate_premium',
  'crate_industrial',
  'crate_elite',
  'crate_royal',
  'crate_legendary',
  'crate_grand',
] as const;

export type EventCrateId = (typeof EVENT_CRATE_IDS)[number];

export type EventCrateRarity =
  | 'Common'
  | 'Uncommon'
  | 'Rare'
  | 'Epic'
  | 'Premium'
  | 'Industrial'
  | 'Elite'
  | 'Royal'
  | 'Legendary'
  | 'Grand';

export type EventItemCategory =
  | 'repair'
  | 'construction'
  | 'upgrade'
  | 'research'
  | 'resources'
  | 'booster';

export type EventConsumableEffectKind =
  | 'repair_all_infra'
  | 'accel_construction_sec'
  | 'accel_construction_and_upgrade_sec'
  | 'accel_upgrade_sec'
  | 'accel_research_sec'
  | 'grant_resource_pack'
  | 'activate_booster';

export interface EventConsumableItemDef {
  id: string;
  name: string;
  category: EventItemCategory;
  rarity: 'Common' | 'Uncommon' | 'Rare' | 'Epic' | 'Legendary';
  iconKey: string;
  shortTag: string;
  description: string;
  usageCondition: string;
  economyImpact: string;
  durationSec?: number;
  effectKind: EventConsumableEffectKind;
  effectAmount?: number;
  boosterId?: BoosterId;
  resourceBundle?: Partial<Record<ResourceId, number>>;
}

export const EVENT_CONSUMABLE_ITEMS: readonly EventConsumableItemDef[] = [
  {
    id: 'item_repair_kit',
    name: 'National Repair Kit',
    category: 'repair',
    rarity: 'Common',
    iconKey: 'wrench',
    shortTag: '100% Infra Repair',
    description:
      'Immediately restores every degraded national infrastructure asset (Parliament, Treasury, Hospitals, Schools, Roads, Highways) to 100% condition at zero Coin cost.',
    usageCondition: 'Requires at least one infrastructure asset below 100% condition.',
    economyImpact: 'Eliminates downtime penalties and saves maintenance repair Cash without inflating Coin supply.',
    effectKind: 'repair_all_infra',
  },
  {
    id: 'item_build_accel_2m',
    name: 'Rapid Construction Permit',
    category: 'construction',
    rarity: 'Common',
    iconKey: 'hammer',
    shortTag: '-2m Build Queue',
    description: 'Cuts 2 minutes (120s) off all currently active building construction timers.',
    usageCondition: 'Requires at least 1 active building in the Construction Queue.',
    economyImpact: 'Compresses active build time cleanly while preserving building Coin costs.',
    durationSec: 120,
    effectKind: 'accel_construction_sec',
    effectAmount: 120,
  },
  {
    id: 'item_upgrade_voucher',
    name: 'Civic Upgrade Accelerator',
    category: 'upgrade',
    rarity: 'Uncommon',
    iconKey: 'arrow_up',
    shortTag: '-7.5m Upgrade Queue',
    description: 'Reduces all active building upgrade queue timers by 7.5 minutes (450s) and finishes completed slots.',
    usageCondition: 'Requires at least 1 active building upgrade in progress.',
    economyImpact: 'Accelerates vertical building level scaling without bypassing upgrade costs.',
    durationSec: 450,
    effectKind: 'accel_upgrade_sec',
    effectAmount: 450,
  },
  {
    id: 'item_research_accel',
    name: 'Arctic Research Accelerator',
    category: 'research',
    rarity: 'Uncommon',
    iconKey: 'flask',
    shortTag: '-5m Research',
    description: 'Accelerates the active national Research Queue technology timer by 5 minutes (300s).',
    usageCondition: 'Requires an active technology currently under research.',
    economyImpact: 'Speeds science doctrine completion while keeping lab and prerequisite rules intact.',
    durationSec: 300,
    effectKind: 'accel_research_sec',
    effectAmount: 300,
  },
  {
    id: 'item_supply_drop',
    name: 'Strategic Supply Drop',
    category: 'resources',
    rarity: 'Common',
    iconKey: 'package',
    shortTag: '+90 Resources',
    description:
      'Delivers +20 Iron Ore, +15 Steel, +15 Cement, +15 Fuel, +15 Clean Energy, and +10 Machinery into national resource stockpiles.',
    usageCondition: 'Usable whenever resource stockpile cap has available room.',
    economyImpact: 'Feeds domestic production chains and industrial utilization directly without minting Cash.',
    effectKind: 'grant_resource_pack',
    resourceBundle: {
      iron_ore: 20,
      steel: 15,
      cement: 15,
      fuel: 15,
      clean_energy: 15,
      machinery: 10,
    },
  },
  {
    id: 'item_build_accel_10m',
    name: 'Master Engineering Charter',
    category: 'construction',
    rarity: 'Rare',
    iconKey: 'crane',
    shortTag: '-10m Build & Upgrade',
    description: 'Accelerates all active construction slots and building upgrade queue timers by 10 minutes (600s).',
    usageCondition: 'Requires at least 1 active construction or building upgrade slot.',
    economyImpact: 'High-impact engineering speedup for multi-queue expansion without bypassing capital cost.',
    durationSec: 600,
    effectKind: 'accel_construction_and_upgrade_sec',
    effectAmount: 600,
  },
  {
    id: 'item_heavy_supply_convoy',
    name: 'Grand Industrial Convoy',
    category: 'resources',
    rarity: 'Epic',
    iconKey: 'truck',
    shortTag: '+240 Resources',
    description:
      'Delivers +40 Iron Ore, +40 Steel, +35 Cement, +35 Fuel, +30 Silicon, +30 Semiconductors, and +30 Machinery into national stockpiles.',
    usageCondition: 'Usable whenever resource stockpile cap has available room.',
    economyImpact: 'Sustains advanced semiconductor, machinery, and energy chains at scale.',
    effectKind: 'grant_resource_pack',
    resourceBundle: {
      iron_ore: 40,
      steel: 40,
      cement: 35,
      fuel: 35,
      silicon: 30,
      semiconductors: 30,
      machinery: 30,
    },
  },
  {
    id: 'item_prod_overdrive',
    name: 'Industrial Overdrive Token',
    category: 'booster',
    rarity: 'Uncommon',
    iconKey: 'zap',
    shortTag: '+30% Prod (3m)',
    description: 'Activates Production Boost (+30% Factory, Farm & Energy output for 3m) without spending Coins or daily shop uses.',
    usageCondition: 'Usable when Production Boost is not currently active.',
    economyImpact: 'Timed 3-minute output boost capped cleanly by existing booster multipliers.',
    durationSec: 180,
    effectKind: 'activate_booster',
    boosterId: 'prod_boost',
  },
  {
    id: 'item_civic_harmony',
    name: 'Civic Harmony Charter',
    category: 'booster',
    rarity: 'Rare',
    iconKey: 'heart',
    shortTag: '+20% Labor & +8 Hap',
    description: 'Activates Employment Boost (+20% Workforce efficiency for 3m & +8 Happiness) without spending Coins.',
    usageCondition: 'Usable when Employment Boost is not currently active.',
    economyImpact: 'Supports employment and morale targets temporarily with a strict 3-minute window.',
    durationSec: 180,
    effectKind: 'activate_booster',
    boosterId: 'emp_boost',
  },
  {
    id: 'item_income_charter',
    name: 'Treasury Dividend Charter',
    category: 'booster',
    rarity: 'Epic',
    iconKey: 'trending_up',
    shortTag: '+35% Income (2m)',
    description: 'Activates Income Boost (+35% National Income for 2m) without spending Coins or daily shop quota.',
    usageCondition: 'Usable when no other income booster is active.',
    economyImpact: 'Bounded 2-minute cashflow surge respecting single-income-booster non-stacking rules.',
    durationSec: 120,
    effectKind: 'activate_booster',
    boosterId: 'income_boost',
  },
  {
    id: 'item_sovereign_stimulus',
    name: 'Apex Growth Stimulus',
    category: 'booster',
    rarity: 'Legendary',
    iconKey: 'rocket',
    shortTag: '+60% Income (2m)',
    description: 'Activates Economic Growth Boost (+60% Income & +20% Trade Bonus for 2m) without spending Coins.',
    usageCondition: 'Usable when no other income booster is active.',
    economyImpact: 'Flagship non-stacking 2-minute stimulus capped at official shop ceiling.',
    durationSec: 120,
    effectKind: 'activate_booster',
    boosterId: 'growth_boost',
  },
];

export const EVENT_ITEMS_BY_ID = new Map<string, EventConsumableItemDef>(
  EVENT_CONSUMABLE_ITEMS.map((item) => [item.id, item]),
);

export interface EventCrateDropEntry {
  dropId: string;
  label: string;
  weightBps: number; // Must sum to exactly 10000 (100.00%) per crate
  cash?: number;
  diamonds?: number;
  items?: Record<string, number>;
  stickerGrantCount?: number;
  cosmeticIds?: string[];
  fallbackDiamondsIfOwnedCosmetic?: number;
}

export interface EventCrateDef {
  id: EventCrateId;
  tierOrder: number;
  pointsRequired: number;
  name: string;
  rarity: EventCrateRarity;
  shortTheme: string;
  description: string;
  accentColor: string;
  secondaryColor: string;
  glowColor: string;
  metalFinish: 'slate' | 'violet' | 'cyan' | 'sapphire' | 'rose' | 'amber' | 'emerald' | 'crimson' | 'gold' | 'aurora';
  pool: EventCrateDropEntry[];
}

export const EVENT_CRATES: readonly EventCrateDef[] = [
  {
    id: 'crate_normal',
    tierOrder: 1,
    pointsRequired: 500,
    name: 'Normal Crate',
    rarity: 'Common',
    shortTheme: 'Glacier Steel',
    description: 'Starter Winter supply crate containing balanced Coins, Diamonds, and essential city repair or supply items.',
    accentColor: '#94a3b8',
    secondaryColor: '#475569',
    glowColor: 'rgba(148, 163, 184, 0.45)',
    metalFinish: 'slate',
    pool: [
      {
        dropId: 'norm_repair_bundle',
        label: '4 Diamonds + $15,000 + National Repair Kit',
        weightBps: 3500,
        diamonds: 4,
        cash: 15_000,
        items: { item_repair_kit: 1 },
      },
      {
        dropId: 'norm_supply_bundle',
        label: '4 Diamonds + $12,000 + Strategic Supply Drop',
        weightBps: 3000,
        diamonds: 4,
        cash: 12_000,
        items: { item_supply_drop: 1 },
      },
      {
        dropId: 'norm_build_bundle',
        label: '5 Diamonds + Rapid Construction Permit (2m)',
        weightBps: 2500,
        diamonds: 5,
        cash: 10_000,
        items: { item_build_accel_2m: 1 },
      },
      {
        dropId: 'norm_sticker_bonus',
        label: '6 Diamonds + $20,000 + 1 Collectible Sticker',
        weightBps: 1000,
        diamonds: 6,
        cash: 20_000,
        stickerGrantCount: 1,
      },
    ],
  },
  {
    id: 'crate_epic',
    tierOrder: 2,
    pointsRequired: 1_000,
    name: 'Epic Crate',
    rarity: 'Epic',
    shortTheme: 'Amethyst Frost',
    description: 'Crystal-trimmed crate granting Diamonds, workforce boosters, upgrade speedups, or the Frost Crown Frame.',
    accentColor: '#c084fc',
    secondaryColor: '#7e22ce',
    glowColor: 'rgba(192, 132, 252, 0.52)',
    metalFinish: 'violet',
    pool: [
      {
        dropId: 'epic_prod_pack',
        label: '6 Diamonds + $25,000 + Industrial Overdrive Token',
        weightBps: 3200,
        diamonds: 6,
        cash: 25_000,
        items: { item_prod_overdrive: 1 },
      },
      {
        dropId: 'epic_upgrade_pack',
        label: '7 Diamonds + Civic Upgrade Accelerator + Repair Kit',
        weightBps: 3000,
        diamonds: 7,
        cash: 18_000,
        items: { item_upgrade_voucher: 1, item_repair_kit: 1 },
      },
      {
        dropId: 'epic_research_pack',
        label: '8 Diamonds + Arctic Research Accelerator + Supply Drop',
        weightBps: 2300,
        diamonds: 8,
        cash: 22_000,
        items: { item_research_accel: 1, item_supply_drop: 1 },
      },
      {
        dropId: 'epic_frost_crown',
        label: '10 Diamonds + Frost Crown Frame (+6 Diamonds if owned)',
        weightBps: 1500,
        diamonds: 10,
        cash: 30_000,
        cosmeticIds: ['frame_frost_crown'],
        fallbackDiamondsIfOwnedCosmetic: 6,
      },
    ],
  },
  {
    id: 'crate_advanced',
    tierOrder: 3,
    pointsRequired: 2_000,
    name: 'Advanced Crate',
    rarity: 'Uncommon',
    shortTheme: 'Cryo Teal',
    description: 'Precision engineering vault stocked with multi-minute build permits, research accelerators, and treasury support.',
    accentColor: '#2dd4bf',
    secondaryColor: '#0f766e',
    glowColor: 'rgba(45, 212, 191, 0.5)',
    metalFinish: 'cyan',
    pool: [
      {
        dropId: 'adv_engineering',
        label: '9 Diamonds + $35,000 + 2× Rapid Construction Permits',
        weightBps: 3400,
        diamonds: 9,
        cash: 35_000,
        items: { item_build_accel_2m: 2 },
      },
      {
        dropId: 'adv_harmony',
        label: '9 Diamonds + Civic Harmony Charter + Supply Drop',
        weightBps: 3100,
        diamonds: 9,
        cash: 30_000,
        items: { item_civic_harmony: 1, item_supply_drop: 1 },
      },
      {
        dropId: 'adv_research',
        label: '11 Diamonds + $40,000 + Arctic Research Accelerator',
        weightBps: 2300,
        diamonds: 11,
        cash: 40_000,
        items: { item_research_accel: 1, item_repair_kit: 1 },
      },
      {
        dropId: 'adv_sticker_cache',
        label: '12 Diamonds + $45,000 + 2 Stickers',
        weightBps: 1200,
        diamonds: 12,
        cash: 45_000,
        stickerGrantCount: 2,
        items: { item_prod_overdrive: 1 },
      },
    ],
  },
  {
    id: 'crate_rare',
    tierOrder: 4,
    pointsRequired: 4_000,
    name: 'Rare Crate',
    rarity: 'Rare',
    shortTheme: 'Deep Sapphire',
    description: 'Sapphire-armored chest combining Master Engineering Charters, Diamonds, and Blizzard Crystal cosmetic prestige.',
    accentColor: '#60a5fa',
    secondaryColor: '#1d4ed8',
    glowColor: 'rgba(96, 165, 250, 0.55)',
    metalFinish: 'sapphire',
    pool: [
      {
        dropId: 'rare_master_build',
        label: '12 Diamonds + $55,000 + Master Engineering Charter (10m)',
        weightBps: 3300,
        diamonds: 12,
        cash: 55_000,
        items: { item_build_accel_10m: 1 },
      },
      {
        dropId: 'rare_dividend',
        label: '13 Diamonds + $50,000 + Treasury Dividend Charter',
        weightBps: 2900,
        diamonds: 13,
        cash: 50_000,
        items: { item_income_charter: 1 },
      },
      {
        dropId: 'rare_logistics',
        label: '14 Diamonds + Civic Upgrade Accelerator + Grand Supply',
        weightBps: 2300,
        diamonds: 14,
        cash: 60_000,
        items: { item_upgrade_voucher: 1, item_supply_drop: 2 },
      },
      {
        dropId: 'rare_blizzard_nfx',
        label: '16 Diamonds + Blizzard Crystal Name FX (+8 Diamonds if owned)',
        weightBps: 1500,
        diamonds: 16,
        cash: 65_000,
        cosmeticIds: ['nfx_blizzard_ice'],
        fallbackDiamondsIfOwnedCosmetic: 8,
        items: { item_repair_kit: 1 },
      },
    ],
  },
  {
    id: 'crate_premium',
    tierOrder: 5,
    pointsRequired: 7_000,
    name: 'Premium Crate',
    rarity: 'Premium',
    shortTheme: 'Rose Aureate',
    description: 'Luxury Winter reserve chest delivering high-yield Dividends, Diamonds, and Alpine Snowfall cosmetics.',
    accentColor: '#fb7185',
    secondaryColor: '#be123c',
    glowColor: 'rgba(251, 113, 133, 0.52)',
    metalFinish: 'rose',
    pool: [
      {
        dropId: 'prem_dividend_pack',
        label: '16 Diamonds + $80,000 + Treasury Dividend & Overdrive',
        weightBps: 3200,
        diamonds: 16,
        cash: 80_000,
        items: { item_income_charter: 1, item_prod_overdrive: 1 },
      },
      {
        dropId: 'prem_eng_pack',
        label: '18 Diamonds + $75,000 + Master Engineering + Research Accel',
        weightBps: 3000,
        diamonds: 18,
        cash: 75_000,
        items: { item_build_accel_10m: 1, item_research_accel: 1 },
      },
      {
        dropId: 'prem_civic_pack',
        label: '19 Diamonds + $90,000 + Civic Harmony + Repair Kit',
        weightBps: 2300,
        diamonds: 19,
        cash: 90_000,
        items: { item_civic_harmony: 1, item_repair_kit: 2 },
      },
      {
        dropId: 'prem_snowfall_aura',
        label: '22 Diamonds + Alpine Snowfall Aura (+10 Diamonds if owned)',
        weightBps: 1500,
        diamonds: 22,
        cash: 95_000,
        cosmeticIds: ['anim_snowfall_aura'],
        fallbackDiamondsIfOwnedCosmetic: 10,
        items: { item_upgrade_voucher: 1 },
      },
    ],
  },
  {
    id: 'crate_industrial',
    tierOrder: 6,
    pointsRequired: 11_000,
    name: 'Industrial Crate',
    rarity: 'Industrial',
    shortTheme: 'Molten Forge',
    description: 'Heavy-sector logistics container packed with Grand Industrial Convoys, factory overdrive tokens, and Diamonds.',
    accentColor: '#fb923c',
    secondaryColor: '#c2410c',
    glowColor: 'rgba(251, 146, 60, 0.55)',
    metalFinish: 'amber',
    pool: [
      {
        dropId: 'ind_convoy',
        label: '20 Diamonds + $110,000 + Grand Industrial Convoy (+240 Res)',
        weightBps: 3500,
        diamonds: 20,
        cash: 110_000,
        items: { item_heavy_supply_convoy: 1, item_prod_overdrive: 1 },
      },
      {
        dropId: 'ind_mega_build',
        label: '22 Diamonds + $100,000 + 2× Master Engineering Charters',
        weightBps: 3000,
        diamonds: 22,
        cash: 100_000,
        items: { item_build_accel_10m: 2 },
      },
      {
        dropId: 'ind_retrofit',
        label: '24 Diamonds + 2× Civic Upgrade Accelerators + 2× Repair Kits',
        weightBps: 2200,
        diamonds: 24,
        cash: 120_000,
        items: { item_upgrade_voucher: 2, item_repair_kit: 2 },
      },
      {
        dropId: 'ind_sticker_surge',
        label: '26 Diamonds + Grand Convoy + 3 Collectible Stickers',
        weightBps: 1300,
        diamonds: 26,
        cash: 135_000,
        stickerGrantCount: 3,
        items: { item_heavy_supply_convoy: 1 },
      },
    ],
  },
  {
    id: 'crate_elite',
    tierOrder: 7,
    pointsRequired: 16_000,
    name: 'Elite Crate',
    rarity: 'Elite',
    shortTheme: 'Glacier Emerald',
    description: 'High-command vault granting Apex Growth Stimulus tokens, Glacier Frost FX, and substantial Diamonds.',
    accentColor: '#34d399',
    secondaryColor: '#047857',
    glowColor: 'rgba(52, 211, 153, 0.52)',
    metalFinish: 'emerald',
    pool: [
      {
        dropId: 'elite_growth',
        label: '25 Diamonds + $140,000 + Apex Growth Stimulus (+60% Inc)',
        weightBps: 3200,
        diamonds: 25,
        cash: 140_000,
        items: { item_sovereign_stimulus: 1, item_repair_kit: 1 },
      },
      {
        dropId: 'elite_science',
        label: '26 Diamonds + $150,000 + 2× Research Accel + Master Eng',
        weightBps: 3000,
        diamonds: 26,
        cash: 150_000,
        items: { item_research_accel: 2, item_build_accel_10m: 1 },
      },
      {
        dropId: 'elite_industry',
        label: '28 Diamonds + Grand Convoy + Dividend Charter',
        weightBps: 2300,
        diamonds: 28,
        cash: 165_000,
        items: { item_heavy_supply_convoy: 1, item_income_charter: 1 },
      },
      {
        dropId: 'elite_lb_frost',
        label: '30 Diamonds + Glacier Frost Leaderboard FX (+12 Diamonds if owned)',
        weightBps: 1500,
        diamonds: 30,
        cash: 175_000,
        cosmeticIds: ['lb_winter_frost'],
        fallbackDiamondsIfOwnedCosmetic: 12,
        items: { item_civic_harmony: 1 },
      },
    ],
  },
  {
    id: 'crate_royal',
    tierOrder: 8,
    pointsRequired: 22_000,
    name: 'Royal Crate',
    rarity: 'Royal',
    shortTheme: 'Imperial Crimson',
    description: 'Sovereign treasury casket stocked with multi-booster combinations, engineering mastery, and Royal Diamonds.',
    accentColor: '#f43f5e',
    secondaryColor: '#9f1239',
    glowColor: 'rgba(244, 63, 94, 0.56)',
    metalFinish: 'crimson',
    pool: [
      {
        dropId: 'royal_stimulus_suite',
        label: '30 Diamonds + $190,000 + Apex Stimulus + Civic Harmony',
        weightBps: 3300,
        diamonds: 30,
        cash: 190_000,
        items: { item_sovereign_stimulus: 1, item_civic_harmony: 1 },
      },
      {
        dropId: 'royal_builder_vault',
        label: '32 Diamonds + $210,000 + 2× Master Eng + 2× Upgrade Accel',
        weightBps: 3000,
        diamonds: 32,
        cash: 210_000,
        items: { item_build_accel_10m: 2, item_upgrade_voucher: 2 },
      },
      {
        dropId: 'royal_supply_empire',
        label: '35 Diamonds + 2× Grand Industrial Convoys + Overdrive',
        weightBps: 2400,
        diamonds: 35,
        cash: 225_000,
        items: { item_heavy_supply_convoy: 2, item_prod_overdrive: 1 },
      },
      {
        dropId: 'royal_sticker_crown',
        label: '38 Diamonds + 3 Stickers + Apex Growth Stimulus',
        weightBps: 1300,
        diamonds: 38,
        cash: 240_000,
        stickerGrantCount: 3,
        items: { item_sovereign_stimulus: 1, item_repair_kit: 2 },
      },
    ],
  },
  {
    id: 'crate_legendary',
    tierOrder: 9,
    pointsRequired: 30_000,
    name: 'Legendary Crate',
    rarity: 'Legendary',
    shortTheme: 'Solar Bullion',
    description: 'Radiant bullion chest carrying flagship growth tokens, rare castle cosmetics, and high-tier research/build kits.',
    accentColor: '#facc15',
    secondaryColor: '#b45309',
    glowColor: 'rgba(250, 204, 21, 0.6)',
    metalFinish: 'gold',
    pool: [
      {
        dropId: 'leg_apex_cache',
        label: '38 Diamonds + $260,000 + 2× Apex Growth Stimulus',
        weightBps: 3200,
        diamonds: 38,
        cash: 260_000,
        items: { item_sovereign_stimulus: 2, item_repair_kit: 2 },
      },
      {
        dropId: 'leg_citadel_kit',
        label: '40 Diamonds + $280,000 + 2× Master Eng + 2× Research Accel',
        weightBps: 3000,
        diamonds: 40,
        cash: 280_000,
        items: { item_build_accel_10m: 2, item_research_accel: 2, item_upgrade_voucher: 1 },
      },
      {
        dropId: 'leg_logistics_core',
        label: '42 Diamonds + 2× Grand Convoys + Dividend & Overdrive',
        weightBps: 2200,
        diamonds: 42,
        cash: 300_000,
        items: { item_heavy_supply_convoy: 2, item_income_charter: 1, item_prod_overdrive: 1 },
      },
      {
        dropId: 'leg_frozen_castle_frame',
        label: '46 Diamonds + Frozen Castle Frame (+18 Diamonds if owned)',
        weightBps: 1600,
        diamonds: 46,
        cash: 320_000,
        cosmeticIds: ['frame_frozen_castle'],
        fallbackDiamondsIfOwnedCosmetic: 18,
        items: { item_sovereign_stimulus: 1 },
      },
    ],
  },
  {
    id: 'crate_grand',
    tierOrder: 10,
    pointsRequired: 40_000,
    name: 'Grand Crate',
    rarity: 'Grand',
    shortTheme: 'Aurora Prismatic',
    description: 'The pinnacle 40,000-pt event vault overflowing with Diamonds, Sovereign Cash, multi-item command kits, and Sovereign Badge.',
    accentColor: '#e0f2fe',
    secondaryColor: '#0284c7',
    glowColor: 'rgba(125, 211, 252, 0.72)',
    metalFinish: 'aurora',
    pool: [
      {
        dropId: 'grand_sovereign_vault',
        label: '48 Diamonds + $360,000 + 2× Apex Stimulus + Grand Convoy',
        weightBps: 3400,
        diamonds: 48,
        cash: 360_000,
        items: { item_sovereign_stimulus: 2, item_heavy_supply_convoy: 1, item_repair_kit: 2 },
      },
      {
        dropId: 'grand_architect_vault',
        label: '50 Diamonds + $380,000 + 3× Master Eng + 2× Upgrade + 2× Research',
        weightBps: 3000,
        diamonds: 50,
        cash: 380_000,
        items: { item_build_accel_10m: 3, item_upgrade_voucher: 2, item_research_accel: 2 },
      },
      {
        dropId: 'grand_prosperity_vault',
        label: '54 Diamonds + $420,000 + Full Booster Quartet + 4 Stickers',
        weightBps: 2100,
        diamonds: 54,
        cash: 420_000,
        stickerGrantCount: 4,
        items: {
          item_sovereign_stimulus: 1,
          item_income_charter: 1,
          item_civic_harmony: 1,
          item_prod_overdrive: 1,
        },
      },
      {
        dropId: 'grand_sovereign_badge',
        label: '60 Diamonds + $450,000 + Frozen Sovereign Badge (+22 Diamonds if owned)',
        weightBps: 1500,
        diamonds: 60,
        cash: 450_000,
        cosmeticIds: ['badge_frozen_sovereign'],
        fallbackDiamondsIfOwnedCosmetic: 22,
        items: { item_sovereign_stimulus: 1, item_build_accel_10m: 2 },
      },
    ],
  },
];

export const EVENT_CRATES_BY_ID = new Map<EventCrateId, EventCrateDef>(
  EVENT_CRATES.map((crate) => [crate.id, crate]),
);

export function validateCratePoolTotalBps(crate: EventCrateDef): number {
  return crate.pool.reduce((sum, entry) => sum + entry.weightBps, 0);
}

export function pickWeightedCrateDrop(
  crate: EventCrateDef,
  rollBps: number, // 0..9999
): EventCrateDropEntry {
  const clamped = Math.max(0, Math.min(9999, Math.floor(rollBps)));
  let acc = 0;
  for (const entry of crate.pool) {
    acc += entry.weightBps;
    if (clamped < acc) {
      return entry;
    }
  }
  return crate.pool[crate.pool.length - 1];
}

export interface EligibleSevenDaySubscriptionOption {
  tier: SubscriptionTierId | QueueSubscriptionTierId;
  subKind: 'account' | 'queue';
  title: string;
  durationLabel: '7 Days';
  durMs: number;
  summary: string;
  benefits: string[];
  badge: string;
}

export function getEligibleSevenDaySubscriptionOptions(): EligibleSevenDaySubscriptionOption[] {
  const ultimate = SUBSCRIPTIONS.find((s) => s.id === 'monthly');
  const megaQueue = QUEUE_SUBSCRIPTIONS.find((q) => q.id === 'q_7d');
  const out: EligibleSevenDaySubscriptionOption[] = [];
  if (ultimate && ultimate.durMs === 7 * 86_400_000) {
    out.push({
      tier: ultimate.id,
      subKind: 'account',
      title: ultimate.n,
      durationLabel: '7 Days',
      durMs: ultimate.durMs,
      summary: ultimate.d,
      badge: `${ultimate.e} 7-Day Economic Charter`,
      benefits: [
        '+12% Total National Income multiplier',
        '10% Construction & Building Upgrade Coin discount',
        '+15% Mega Project construction speed',
        '+750,000 Coins & +2 Diamonds claimable daily during 7-day window',
      ],
    });
  }
  if (megaQueue && megaQueue.durMs === 7 * 86_400_000) {
    out.push({
      tier: megaQueue.id,
      subKind: 'queue',
      title: megaQueue.n,
      durationLabel: '7 Days',
      durMs: megaQueue.durMs,
      summary: megaQueue.d,
      badge: `${megaQueue.e} 7-Day Queue Expansion`,
      benefits: [
        `+${megaQueue.slotsBonus} Concurrent Construction Queue Slots (5 -> ${5 + megaQueue.slotsBonus} active builds)`,
        'Dramatically accelerates wide multi-sector urban & industrial expansion',
        'Valid for exactly 7 days from activation',
      ],
    });
  }
  return out;
}

export interface AppliedCrateDropResult {
  state: GameState;
  drop: EventCrateDropEntry;
  cashGranted: number;
  diamondsGranted: number;
  itemsGranted: Record<string, number>;
  stickersGranted: string[];
  cosmeticsGranted: string[];
}

export function applyCrateDropToState(
  state: GameState,
  crate: EventCrateDef,
  drop: EventCrateDropEntry,
  nowMs: number,
  seedUnit = 0, // deterministic or server-random index helper for sticker picks
): AppliedCrateDropResult {
  const nextCashBase = clampCurrency(state.cash, 1e13, 0);
  const cashGranted = Math.max(0, Math.floor(drop.cash || 0));
  const nextCash = clampCurrency(nextCashBase + cashGranted, 1e13, 0);

  let diamondsGranted = Math.max(0, Math.floor(drop.diamonds || 0));
  const ownedCosSet = new Set(Array.isArray(state.cos) ? state.cos : []);
  const cosmeticsGranted: string[] = [];
  for (const cid of drop.cosmeticIds || []) {
    if (COSMETIC_BY_ID.has(cid)) {
      if (!ownedCosSet.has(cid)) {
        ownedCosSet.add(cid);
        cosmeticsGranted.push(cid);
      } else if (drop.fallbackDiamondsIfOwnedCosmetic) {
        diamondsGranted += Math.max(0, Math.floor(drop.fallbackDiamondsIfOwnedCosmetic));
      }
    }
  }
  const nextGems = Math.min(1_000_000_000, Math.max(0, Math.floor(safeFinite(state.gems, 0))) + diamondsGranted);

  const nextInventory: Record<string, number> = { ...(state.eventInventory || {}) };
  const itemsGranted: Record<string, number> = {};
  for (const [itemId, rawQty] of Object.entries(drop.items || {})) {
    if (!EVENT_ITEMS_BY_ID.has(itemId)) continue;
    const qty = Math.max(0, Math.floor(Number(rawQty) || 0));
    if (qty <= 0) continue;
    nextInventory[itemId] = Math.min(999, (nextInventory[itemId] || 0) + qty);
    itemsGranted[itemId] = (itemsGranted[itemId] || 0) + qty;
  }

  const nextStk: Record<string, number> = { ...(state.stk || {}) };
  const stickersGranted: string[] = [];
  const stkCount = Math.max(0, Math.min(10, Math.floor(drop.stickerGrantCount || 0)));
  if (stkCount > 0 && STICKERS.length > 0) {
    for (let i = 0; i < stkCount; i++) {
      const idx = Math.abs(Math.floor(seedUnit + i * 7)) % STICKERS.length;
      const stkDef = STICKERS[idx];
      if (stkDef) {
        nextStk[stkDef.id] = Math.min(999, (nextStk[stkDef.id] || 0) + 1);
        stickersGranted.push(stkDef.id);
      }
    }
  }

  const existingLog = Array.isArray(state.gx?.log) ? state.gx.log : [];
  const logEntry = `Opened ${crate.name}: ${drop.label}`.slice(0, 120);

  return {
    state: {
      ...state,
      cash: nextCash,
      gems: nextGems,
      cos: Array.from(ownedCosSet),
      stk: nextStk,
      eventInventory: nextInventory,
      gx: {
        ...state.gx,
        log: [logEntry, ...existingLog].slice(0, 8),
      },
    },
    drop,
    cashGranted,
    diamondsGranted,
    itemsGranted,
    stickersGranted,
    cosmeticsGranted,
  };
}

export function activateBoosterFromInventory(
  s: GameState,
  boosterId: BoosterId,
  nowMs: number,
): { ok: boolean; state: GameState; reason?: string; effectSummary?: string } {
  const def = BOOSTERS_BY_ID.get(boosterId);
  if (!def) return { ok: false, state: s, reason: 'Unknown booster.' };

  const info = getBoosterActivationInfo(s, boosterId, nowMs);
  if (info.activeLeftSec > 0) {
    return { ok: false, state: s, reason: `${def.n} is already active (${info.activeLeftSec}s left).` };
  }
  if (def.isIncomeBoost && getActiveShopIncomeBooster(s, nowMs).active) {
    return { ok: false, state: s, reason: 'Another income booster is already active.' };
  }
  if (boosterId === 'tax_boost' && s.activeFx?.taxSurge) {
    return { ok: false, state: s, reason: 'Tax Collection Boost is already primed.' };
  }

  const nextCd: Record<string, number> = {
    ...(s.boosterCd || {}),
    [`b_act_${boosterId}`]: Math.floor(nowMs),
  };
  let nextHap = s.hap;
  const nextFx = { ...(s.activeFx || {}) };

  if (boosterId === 'income_boost') {
    nextFx.incomeBoostEnd = Math.floor(nowMs + def.dur * 1000);
    nextFx.incomeBoostMult = 1.35;
    nextFx.incomeBoostId = boosterId;
  } else if (boosterId === 'growth_boost') {
    nextFx.incomeBoostEnd = Math.floor(nowMs + def.dur * 1000);
    nextFx.incomeBoostMult = 1.6;
    nextFx.incomeBoostId = boosterId;
  } else if (boosterId === 'tax_boost') {
    nextFx.taxSurge = 1;
  } else if (boosterId === 'emp_boost') {
    nextHap = Math.min(100, Math.max(0, (s.hap || 60) + 8));
  }

  return {
    ok: true,
    effectSummary: `${def.n} activated (${def.effectLabel})`,
    state: {
      ...s,
      hap: nextHap,
      boosterCd: nextCd,
      activeFx: nextFx,
    },
  };
}

export function applyUseEventInventoryItem(
  state: GameState,
  itemId: string,
  nowMs = Date.now(),
): {
  ok: boolean;
  state: GameState;
  effectSummary?: string;
  reason?: string;
} {
  const def = EVENT_ITEMS_BY_ID.get(itemId);
  if (!def) {
    return { ok: false, state, reason: 'Unknown inventory item.' };
  }
  const ownedQty = Math.max(0, Math.floor(Number(state.eventInventory?.[itemId]) || 0));
  if (ownedQty <= 0) {
    return { ok: false, state, reason: `You do not own any ${def.name}.` };
  }

  let nextState: GameState = state;
  let effectSummary = '';

  switch (def.effectKind) {
    case 'repair_all_infra': {
      const cond = { ...(state.gx?.cond || {}) };
      const keys = Object.keys(cond);
      const targetKeys = keys.length > 0 ? keys : ['parl', 'gov', 'hosp', 'sch', 'road', 'hway'];
      let repairedCount = 0;
      for (const k of targetKeys) {
        const cur = Number(cond[k] ?? 100);
        if (cur < 100) {
          cond[k] = 100;
          repairedCount += 1;
        }
      }
      if (repairedCount === 0) {
        return { ok: false, state, reason: 'All national infrastructure is already at 100% condition.' };
      }
      nextState = {
        ...state,
        gx: { ...state.gx, cond },
      };
      effectSummary = `Restored ${repairedCount} infrastructure asset${repairedCount > 1 ? 's' : ''} to 100% condition.`;
      break;
    }

    case 'accel_construction_sec': {
      const cutMs = Math.max(1, Number(def.effectAmount || 120)) * 1000;
      const msMap = { ...(state.milestones || {}) };
      let touched = 0;
      for (const [k, rawVal] of Object.entries(msMap)) {
        if (!k.startsWith('cq_')) continue;
        const finishAt = Number(rawVal);
        if (Number.isFinite(finishAt) && finishAt > nowMs) {
          msMap[k] = Math.max(nowMs, Math.floor(finishAt - cutMs));
          touched += 1;
        }
      }
      if (touched === 0) {
        return { ok: false, state, reason: 'No active building constructions in queue.' };
      }
      const ticked = tickConstructionQueue({ ...state, milestones: msMap }, nowMs);
      nextState = ticked.state;
      effectSummary = `Accelerated ${touched} active construction${touched > 1 ? 's' : ''} by ${Math.round(cutMs / 60000)}m.`;
      break;
    }

    case 'accel_upgrade_sec': {
      const cutMs = Math.max(1, Number(def.effectAmount || 450)) * 1000;
      const queue = Array.isArray(state.upgQueue) ? state.upgQueue : [];
      const activeSlots = queue.filter((q) => q.finishAt > nowMs);
      if (activeSlots.length === 0) {
        return { ok: false, state, reason: 'No active building upgrades in queue.' };
      }
      const nextQueue = queue.map((slot) =>
        slot.finishAt > nowMs
          ? { ...slot, finishAt: Math.max(nowMs, Math.floor(slot.finishAt - cutMs)) }
          : slot,
      );
      const ticked = tickUpgradeQueue({ ...state, upgQueue: nextQueue }, nowMs);
      nextState = ticked.state;
      effectSummary = `Accelerated ${activeSlots.length} building upgrade${activeSlots.length > 1 ? 's' : ''} by ${Math.round(cutMs / 60000)}m${ticked.completed.length > 0 ? ` (${ticked.completed.length} finished!)` : '.'}`;
      break;
    }

    case 'accel_construction_and_upgrade_sec': {
      const cutMs = Math.max(1, Number(def.effectAmount || 600)) * 1000;
      const msMap = { ...(state.milestones || {}) };
      let cqTouched = 0;
      for (const [k, rawVal] of Object.entries(msMap)) {
        if (!k.startsWith('cq_')) continue;
        const finishAt = Number(rawVal);
        if (Number.isFinite(finishAt) && finishAt > nowMs) {
          msMap[k] = Math.max(nowMs, Math.floor(finishAt - cutMs));
          cqTouched += 1;
        }
      }
      const queue = Array.isArray(state.upgQueue) ? state.upgQueue : [];
      let upgTouched = 0;
      const nextUpg = queue.map((slot) => {
        if (slot.finishAt > nowMs) {
          upgTouched += 1;
          return { ...slot, finishAt: Math.max(nowMs, Math.floor(slot.finishAt - cutMs)) };
        }
        return slot;
      });
      if (cqTouched + upgTouched === 0) {
        return { ok: false, state, reason: 'Start a construction or building upgrade first to use this charter.' };
      }
      const cTicked = tickConstructionQueue({ ...state, milestones: msMap, upgQueue: nextUpg }, nowMs);
      const uTicked = tickUpgradeQueue(cTicked.state, nowMs);
      nextState = uTicked.state;
      effectSummary = `Accelerated ${cqTouched} build(s) and ${upgTouched} upgrade(s) by ${Math.round(cutMs / 60000)}m.`;
      break;
    }

    case 'accel_research_sec': {
      const cutMs = Math.max(1, Number(def.effectAmount || 300)) * 1000;
      const rq = state.resQueue;
      if (!rq || !rq.techId || rq.finishAt <= nowMs) {
        return { ok: false, state, reason: 'No active technology research in progress.' };
      }
      const bumped = {
        ...state,
        resQueue: {
          ...rq,
          finishAt: Math.max(nowMs, Math.floor(rq.finishAt - cutMs)),
        },
      };
      const ticked = tickResearchQueue(bumped, nowMs);
      nextState = ticked.state;
      effectSummary = ticked.completedName
        ? `Research completed immediately: ${ticked.completedName}!`
        : `Accelerated active technology research by ${Math.round(cutMs / 60000)}m.`;
      break;
    }

    case 'grant_resource_pack': {
      const bundle = def.resourceBundle || {};
      const validIds = new Set(RESOURCE_CATALOG_16.map((r) => r.id));
      const curStock = { ...(state.resources?.stock || {}) };
      const cap = Math.max(1500, Math.floor(Number(state.resources?.cap) || 1500));
      let addedUnits = 0;
      for (const [rid, amt] of Object.entries(bundle)) {
        if (!validIds.has(rid as ResourceId) && !['iron_ore', 'steel', 'cement', 'fuel', 'clean_energy', 'machinery', 'silicon', 'semiconductors'].includes(rid)) {
          continue;
        }
        const add = Math.max(0, Math.floor(Number(amt) || 0));
        if (add <= 0) continue;
        const prev = Math.max(0, Number(curStock[rid]) || 0);
        const nextVal = Math.min(cap, prev + add);
        addedUnits += Math.max(0, Math.floor(nextVal - prev));
        curStock[rid] = nextVal;
      }
      if (addedUnits === 0) {
        return { ok: false, state, reason: 'All resource stockpiles in this drop are already at storage capacity.' };
      }
      nextState = {
        ...state,
        resources: {
          stock: curStock,
          cap,
        },
      };
      effectSummary = `Added +${addedUnits} strategic resource units to national stockpiles.`;
      break;
    }

    case 'activate_booster': {
      if (!def.boosterId) {
        return { ok: false, state, reason: 'Invalid booster configuration.' };
      }
      const res = activateBoosterFromInventory(state, def.boosterId, nowMs);
      if (!res.ok) {
        return { ok: false, state, reason: res.reason };
      }
      nextState = res.state;
      effectSummary = res.effectSummary || `Activated ${def.name}.`;
      break;
    }
  }

  const nextInv = { ...(nextState.eventInventory || {}) };
  if (ownedQty <= 1) {
    delete nextInv[itemId];
  } else {
    nextInv[itemId] = ownedQty - 1;
  }

  const existingLog = Array.isArray(nextState.gx?.log) ? nextState.gx.log : [];
  const logLine = `Item Used (${def.name}): ${effectSummary}`.slice(0, 120);

  return {
    ok: true,
    effectSummary,
    state: {
      ...nextState,
      eventInventory: nextInv,
      gx: {
        ...nextState.gx,
        log: [logLine, ...existingLog].slice(0, 8),
      },
    },
  };
}
