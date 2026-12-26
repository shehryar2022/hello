/**
 * BUSINESS EMPIRE — BY DOWNFALL
 * Central Configurable Economy & Catalog Definitions
 *
 * Confirmed rules are marked [LOCKED].
 * Balanced tunable parameters are marked [BALANCED / CONFIGURABLE].
 */

export type CurrencyCode = 'blackCash' | 'whiteCash' | 'be';

export interface BusinessExpenseBreakdown {
  salaries: number;
  rent: number;
  electricity: number;
  maintenance: number;
  other: number;
}

export interface BusinessLevelStepDef {
  fromLevel: number;
  toLevel: number;
  currency: 'whiteCash' | 'be'; // [LOCKED] 1->2 & 2->3 White Cash; 3->4..9->10 BE Currency
  cost: number;
  eligibilityHoursRequired: number; // Operating hours needed at current level before upgrade purchase
  upgradeDurationMinutes: number; // Completion timer after purchase
  revenueMultiplier: number; // Multiplier on base gross revenue
  expenseMultiplier: number; // Multiplier on base operating expenses
}

export interface BusinessCatalogItem {
  id: string;
  name: string;
  category: string;
  businessModel: string;
  revenueModel: string;
  description: string;
  purchasePriceWhiteCash: number; // [BALANCED / CONFIGURABLE]
  baseGrossPerHour: number; // [BALANCED / CONFIGURABLE]
  baseExpensesPerHour: BusinessExpenseBreakdown; // [BALANCED / CONFIGURABLE]
  taxRate: number; // Applied to positive operating margin
  beRewardPerCycle: number; // BE awarded when choosing Option B (24h wait) [BALANCED / CONFIGURABLE]
  resaleRate: number; // Strictly < 1.0
  upgradeSchedule: BusinessLevelStepDef[]; // Levels 1 -> 10
}

export interface PropertyCatalogItem {
  id: string;
  name: string;
  category: string;
  tier: 'starter' | 'standard' | 'luxury' | 'exclusive';
  district: string;
  description: string;
  currency: 'blackCash' | 'be'; // [LOCKED] Regular = Black Cash; Exclusive = BE
  purchasePrice: number;
  resaleRate: number; // < 1.0
  hourlyRentWhiteCash: number; // [LOCKED] Paid in White Cash when occupied by NPC
  maintenancePerHourWhiteCash: number;
  baseOccupancyRate: number;
  turnoverVolatility: number;
  imageKey: 'propTower' | 'propSkyline';
}

export interface VehicleCatalogItem {
  id: string;
  name: string;
  brand: string;
  category: 'cars' | 'bikes' | 'airplanes';
  tier: 'economy' | 'luxury' | 'exclusive';
  currency: CurrencyCode; // Economy=Black Cash, Luxury=White Cash, Exclusive=BE
  purchasePrice: number;
  resaleRate: number; // [LOCKED] Strictly < 1.0
  upkeepPerHourWhiteCash: number;
  specs: string;
  imageKey: 'economySedan' | 'luxurySupercar' | 'streetBike' | 'privateJet';
}

export interface MarketAssetDef {
  symbol: string;
  name: string;
  kind: 'stock' | 'crypto';
  sector: string;
  profile: string;
  basePrice: number;
  volatility: number;
  minPriceFactor: number;
  maxPriceFactor: number;
  seedOffset: number;
}

export interface SimPackageDef {
  id: string;
  name: string;
  duration: 'daily' | 'weekly' | 'monthly';
  durationHours: number;
  tier: 'basic' | 'premium';
  currency: CurrencyCode; // [LOCKED] Premium SIM packages require BE
  price: number;
  messageQuota: number;
  tradeQuota: number; // [LOCKED] Direct P2P cash transfers only
  highlights: string;
}

export interface BankUpgradeTierDef {
  level: number;
  label: string;
  hourlyRate: number; // Simple interest on principal only (base 0.20%/hr)
  beCost: number; // [LOCKED] Bank upgrades require BE
  description: string;
}

export interface PremiumThemeDef {
  id: string;
  name: string;
  beCost: number; // [LOCKED] All Premium themes require BE
  accent: string;
  surface: string;
  previewNote: string;
}

export const BE_ECONOMY_CONFIG = {
  GAME_VERSION: '3.0.0',
  GAME_TITLE: 'BUSINESS EMPIRE — BY DOWNFALL',

  // [LOCKED] Starting balances
  STARTING_BLACK_CASH: 10_000,
  STARTING_WHITE_CASH: 0,
  STARTING_BE: 0,

  // [LOCKED] Exchange Shop rules: Black Cash -> White Cash ONLY
  BLACK_TO_WHITE_BLOCK: 100,
  WHITE_PER_BLOCK: 25,
  EXCHANGE_TAX_RATE: 0.02, // 2%
  DAILY_EXCHANGE_LIMIT_BLACK: 500_000, // 500,000 BC/day

  // [LOCKED] 24-hour waiting period for Option B BE business profit choice
  BE_GENERATION_INTERVAL_MS: 24 * 60 * 60 * 1000,
  MAX_BUSINESS_LEVEL: 10,
  RENOVATION_EARNING_FACTOR: 0.5, // Balanced 50% capacity during active upgrade construction

  // [LOCKED] Base bank interest: 0.20% per eligible hour SIMPLE interest on principal only
  BANK_BASE_HOURLY_RATE: 0.002,
  BANK_INTEREST_INTERVAL_MS: 60 * 60 * 1000,
  BANK_WITHDRAWAL_TAX_RATE: 0,
  BANK_DEPOSIT_CAP: 100_000_000,

  // [BALANCED / CONFIGURABLE] Bounded offline accrual window (prevents infinite idle inflation)
  MAX_OFFLINE_ACCRUAL_HOURS: 36,
  // [LOCKED] Authoritative 60-second market update interval & separated fee/settlement rules
  MARKET_BUCKET_MS: 60 * 1000,
  STOCK_TRADING_FEE_RATE: 0.002, // 0.2% equity brokerage fee in White Cash
  CRYPTO_TRADING_FEE_RATE: 0.005, // 0.5% crypto exchange fee in Black Cash
  CRYPTO_PROFIT_WC_RATIO: 0.25, // Crypto gains convert 100 BC net profit -> 25 WC (prevents exchange bypass)
  MAX_TX_LOG_ENTRIES: 150,
  MAX_RECEIPTS: 200,
} as const;

function buildUpgradeSchedule(
  baseWcCost: number,
  wcStepMultiplier: number,
  baseBeCost: number,
  beStep: number,
  eligibilityBaseHours: number,
  durationBaseMins: number,
): BusinessLevelStepDef[] {
  const steps: BusinessLevelStepDef[] = [];
  for (let from = 1; from <= 9; from += 1) {
    const to = from + 1;
    // [LOCKED] Level 1->2 & Level 2->3 = White Cash; Level 3->4..9->10 = BE Currency
    const currency: 'whiteCash' | 'be' = from <= 2 ? 'whiteCash' : 'be';
    const cost =
      currency === 'whiteCash'
        ? Math.round(baseWcCost * Math.pow(wcStepMultiplier, from - 1))
        : baseBeCost + (from - 3) * beStep;
    const eligibilityHoursRequired = Math.round(eligibilityBaseHours * Math.pow(1.45, from - 1) * 10) / 10;
    const upgradeDurationMinutes = Math.round(durationBaseMins * Math.pow(1.55, from - 1));
    const revenueMultiplier = Math.round((1 + (to - 1) * 0.24) * 100) / 100;
    const expenseMultiplier = Math.round((1 + (to - 1) * 0.12) * 100) / 100;
    steps.push({
      fromLevel: from,
      toLevel: to,
      currency,
      cost,
      eligibilityHoursRequired,
      upgradeDurationMinutes,
      revenueMultiplier,
      expenseMultiplier,
    });
  }
  return steps;
}

/**
 * EXACTLY 10 BUSINESS TYPES (Section 7)
 * Every business has unique costs, operating expense structure, upgrade curve, and BE payout.
 */
export const BUSINESS_CATALOG: BusinessCatalogItem[] = [
  {
    id: 'biz_grocery',
    name: 'Grocery Store',
    category: 'Neighborhood Retail',
    businessModel: 'High-frequency daily essentials storefront',
    revenueModel: 'Walk-in staple basket volume with slim stable margins',
    description: 'Accessible starter store converting steady foot traffic into reliable Black Cash or 1 BE per 24h cycle.',
    purchasePriceWhiteCash: 2_200,
    baseGrossPerHour: 820,
    baseExpensesPerHour: { salaries: 170, rent: 120, electricity: 45, maintenance: 25, other: 20 },
    taxRate: 0.08,
    beRewardPerCycle: 1,
    resaleRate: 0.65,
    upgradeSchedule: buildUpgradeSchedule(1_100, 1.85, 2, 1, 1.5, 10),
  },
  {
    id: 'biz_coffee',
    name: 'Coffee Shop',
    category: 'Food & Beverage',
    businessModel: 'Specialty espresso & commuter pastry bar',
    revenueModel: 'Morning peak beverage markup with low inventory spoilage',
    description: 'Compact boutique cafe offering higher gross markup per customer and rapid early payback.',
    purchasePriceWhiteCash: 4_800,
    baseGrossPerHour: 1_560,
    baseExpensesPerHour: { salaries: 340, rent: 230, electricity: 80, maintenance: 45, other: 35 },
    taxRate: 0.09,
    beRewardPerCycle: 1,
    resaleRate: 0.66,
    upgradeSchedule: buildUpgradeSchedule(2_300, 1.9, 2, 2, 2, 15),
  },
  {
    id: 'biz_clothing',
    name: 'Clothing Store',
    category: 'Fashion Retail',
    businessModel: 'Curated urban apparel showroom',
    revenueModel: 'Seasonal collection drops with strong unit retail margin',
    description: 'Mid-tier fashion storefront balancing curated floor rent against elevated apparel margins.',
    purchasePriceWhiteCash: 11_500,
    baseGrossPerHour: 3_250,
    baseExpensesPerHour: { salaries: 710, rent: 520, electricity: 145, maintenance: 95, other: 90 },
    taxRate: 0.1,
    beRewardPerCycle: 1,
    resaleRate: 0.67,
    upgradeSchedule: buildUpgradeSchedule(5_200, 1.95, 3, 2, 3, 20),
  },
  {
    id: 'biz_restaurant',
    name: 'Restaurant',
    category: 'Hospitality',
    businessModel: 'Full-service evening dining & private kitchen',
    revenueModel: 'Table turnover, tasting menus, and beverage pairing',
    description: 'Staff-intensive kitchen operation delivering strong evening profit once overhead is managed.',
    purchasePriceWhiteCash: 24_000,
    baseGrossPerHour: 6_200,
    baseExpensesPerHour: { salaries: 1_450, rent: 880, electricity: 310, maintenance: 195, other: 175 },
    taxRate: 0.11,
    beRewardPerCycle: 1,
    resaleRate: 0.68,
    upgradeSchedule: buildUpgradeSchedule(10_800, 2.0, 4, 2, 4, 30),
  },
  {
    id: 'biz_supermarket',
    name: 'Supermarket',
    category: 'Mass Retail',
    businessModel: 'Multi-aisle cold-chain & household hyper-mart',
    revenueModel: 'High-volume basket checkout + supplier slotting allowances',
    description: 'Large neighborhood anchor requiring significant refrigeration power and logistics staffing.',
    purchasePriceWhiteCash: 52_000,
    baseGrossPerHour: 11_900,
    baseExpensesPerHour: { salaries: 2_850, rent: 1_750, electricity: 780, maintenance: 420, other: 340 },
    taxRate: 0.11,
    beRewardPerCycle: 2,
    resaleRate: 0.68,
    upgradeSchedule: buildUpgradeSchedule(22_000, 2.05, 5, 3, 5, 45),
  },
  {
    id: 'biz_logistics',
    name: 'Logistics Company',
    category: 'Freight & Supply Chain',
    businessModel: 'Regional parcel fleet & port warehouse hub',
    revenueModel: 'B2B freight contracts + express route surcharges',
    description: 'Commercial delivery network converting fuel and fleet maintenance into dependable contract cashflow.',
    purchasePriceWhiteCash: 115_000,
    baseGrossPerHour: 23_600,
    baseExpensesPerHour: { salaries: 5_600, rent: 3_200, electricity: 1_100, maintenance: 1_700, other: 950 },
    taxRate: 0.12,
    beRewardPerCycle: 2,
    resaleRate: 0.7,
    upgradeSchedule: buildUpgradeSchedule(48_000, 2.05, 6, 3, 6, 60),
  },
  {
    id: 'biz_esports',
    name: 'eSports Arena',
    category: 'Gaming & Live Media',
    businessModel: 'Tournament venue, broadcast studios & VIP booths',
    revenueModel: 'Ticket gates, team sponsorships & streaming licensing',
    description: 'High-energy competitive venue powered by tournament ticket demand and media rights.',
    purchasePriceWhiteCash: 240_000,
    baseGrossPerHour: 44_500,
    baseExpensesPerHour: { salaries: 10_400, rent: 6_600, electricity: 3_100, maintenance: 2_100, other: 1_800 },
    taxRate: 0.12,
    beRewardPerCycle: 2,
    resaleRate: 0.7,
    upgradeSchedule: buildUpgradeSchedule(96_000, 2.1, 7, 4, 7, 75),
  },
  {
    id: 'biz_tech',
    name: 'Tech Company',
    category: 'Enterprise Software & R&D',
    businessModel: 'B2B cloud platform & hardware engineering studio',
    revenueModel: 'Recurring enterprise licenses & deployment retainers',
    description: 'Lean high-margin engineering enterprise where top talent salaries drive scalable software royalties.',
    purchasePriceWhiteCash: 480_000,
    baseGrossPerHour: 82_000,
    baseExpensesPerHour: { salaries: 21_000, rent: 8_200, electricity: 3_600, maintenance: 2_500, other: 3_200 },
    taxRate: 0.14,
    beRewardPerCycle: 3,
    resaleRate: 0.72,
    upgradeSchedule: buildUpgradeSchedule(185_000, 2.1, 8, 4, 8, 90),
  },
  {
    id: 'biz_bank',
    name: 'Bank',
    category: 'Financial Institution',
    businessModel: 'Private commercial charter & credit underwriting',
    revenueModel: 'Loan spread interest, underwriting & custody fees',
    description: 'Regulated commercial bank carrying heavy compliance costs alongside institutional fee yield.',
    purchasePriceWhiteCash: 920_000,
    baseGrossPerHour: 148_000,
    baseExpensesPerHour: { salaries: 35_000, rent: 17_000, electricity: 5_400, maintenance: 4_900, other: 10_700 },
    taxRate: 0.15,
    beRewardPerCycle: 3,
    resaleRate: 0.72,
    upgradeSchedule: buildUpgradeSchedule(340_000, 2.15, 10, 5, 10, 120),
  },
  {
    id: 'biz_mall',
    name: 'Shopping Mall',
    category: 'Commercial Real Estate',
    businessModel: 'Flagship multi-anchor retail & entertainment complex',
    revenueModel: 'Tenant store leases, atrium events & parking revenue',
    description: 'Pinnacle commercial complex generating massive gross collections offset by city-scale power & upkeep.',
    purchasePriceWhiteCash: 1_750_000,
    baseGrossPerHour: 258_000,
    baseExpensesPerHour: { salaries: 54_000, rent: 28_000, electricity: 16_800, maintenance: 15_600, other: 12_300 },
    taxRate: 0.16,
    beRewardPerCycle: 4,
    resaleRate: 0.74,
    upgradeSchedule: buildUpgradeSchedule(620_000, 2.15, 12, 6, 12, 150),
  },
];

export const PROPERTY_CATALOG: PropertyCatalogItem[] = [
  {
    id: 'prop_studio_flat',
    name: 'Bayview Studio Flat',
    category: 'Starter Apartment',
    tier: 'starter',
    district: 'Old Quarter',
    description: 'Compact starter flat popular with single NPC commuters paying hourly White Cash rent.',
    currency: 'blackCash',
    purchasePrice: 2_500,
    resaleRate: 0.68,
    hourlyRentWhiteCash: 18,
    maintenancePerHourWhiteCash: 4,
    baseOccupancyRate: 0.84,
    turnoverVolatility: 0.12,
    imageKey: 'propTower',
  },
  {
    id: 'prop_loft_duplex',
    name: 'Mercer Loft Duplex',
    category: 'Urban Loft',
    tier: 'standard',
    district: 'Midtown Grid',
    description: 'Two-level residential loft maintaining solid occupancy and consistent White Cash leases.',
    currency: 'blackCash',
    purchasePrice: 6_500,
    resaleRate: 0.7,
    hourlyRentWhiteCash: 42,
    maintenancePerHourWhiteCash: 8,
    baseOccupancyRate: 0.8,
    turnoverVolatility: 0.15,
    imageKey: 'propTower',
  },
  {
    id: 'prop_corner_residence',
    name: 'Harborview Residence',
    category: 'Multi-Unit Residence',
    tier: 'standard',
    district: 'Harbor Plaza',
    description: 'Waterfront corner apartment block offering dependable NPC tenant cashflow.',
    currency: 'blackCash',
    purchasePrice: 15_000,
    resaleRate: 0.7,
    hourlyRentWhiteCash: 92,
    maintenancePerHourWhiteCash: 18,
    baseOccupancyRate: 0.77,
    turnoverVolatility: 0.17,
    imageKey: 'propSkyline',
  },
  {
    id: 'prop_sky_suite',
    name: 'Obsidian Sky Suite',
    category: 'Executive Condominium',
    tier: 'luxury',
    district: 'Financial Core',
    description: 'High-floor glass suite attracting corporate expatriate NPC leases.',
    currency: 'blackCash',
    purchasePrice: 38_000,
    resaleRate: 0.72,
    hourlyRentWhiteCash: 225,
    maintenancePerHourWhiteCash: 45,
    baseOccupancyRate: 0.74,
    turnoverVolatility: 0.2,
    imageKey: 'propTower',
  },
  {
    id: 'prop_downfall_penthouse',
    name: 'Crown Sovereign Penthouse',
    category: 'Exclusive Estate',
    tier: 'exclusive',
    district: 'Private Skyline',
    description: 'BE-exclusive flagship sky residence delivering elite White Cash executive leases.',
    currency: 'be',
    purchasePrice: 24,
    resaleRate: 0.65,
    hourlyRentWhiteCash: 1_850,
    maintenancePerHourWhiteCash: 240,
    baseOccupancyRate: 0.9,
    turnoverVolatility: 0.08,
    imageKey: 'propSkyline',
  },
];

export const VEHICLE_CATALOG: VehicleCatalogItem[] = [
  {
    id: 'veh_civic_compact',
    name: 'Kestrel Touring Sedan',
    brand: 'Kestrel Motors',
    category: 'cars',
    tier: 'economy',
    currency: 'blackCash',
    purchasePrice: 4_200,
    resaleRate: 0.68,
    upkeepPerHourWhiteCash: 4,
    specs: '1.8L Inline-4 · 6-Speed Auto · 155 HP',
    imageKey: 'economySedan',
  },
  {
    id: 'veh_commuter_bike',
    name: 'Apex 650 Street',
    brand: 'Apex Moto',
    category: 'bikes',
    tier: 'economy',
    currency: 'blackCash',
    purchasePrice: 2_800,
    resaleRate: 0.66,
    upkeepPerHourWhiteCash: 3,
    specs: '649cc Parallel Twin · ABS · 68 HP',
    imageKey: 'streetBike',
  },
  {
    id: 'veh_gt_coupe',
    name: 'Valence V8 Coupe',
    brand: 'Valence',
    category: 'cars',
    tier: 'luxury',
    currency: 'blackCash',
    purchasePrice: 192_000,
    resaleRate: 0.72,
    upkeepPerHourWhiteCash: 32,
    specs: '4.0L Twin-Turbo V8 · RWD · 540 HP',
    imageKey: 'luxurySupercar',
  },
  {
    id: 'veh_obsidian_supercar',
    name: 'Nocturne GT-R Carbon',
    brand: 'Nocturne Works',
    category: 'cars',
    tier: 'luxury',
    currency: 'blackCash',
    purchasePrice: 740_000,
    resaleRate: 0.7,
    upkeepPerHourWhiteCash: 88,
    specs: '5.2L Mid-Engine V10 · Carbon Aero · 760 HP',
    imageKey: 'luxurySupercar',
  },
  {
    id: 'veh_track_superbike',
    name: 'Phantom R1000 Matte',
    brand: 'Phantom Cycle',
    category: 'bikes',
    tier: 'luxury',
    currency: 'blackCash',
    purchasePrice: 96_000,
    resaleRate: 0.68,
    upkeepPerHourWhiteCash: 16,
    specs: '998cc Titanium Inline-4 · Quickshifter · 205 HP',
    imageKey: 'streetBike',
  },
  {
    id: 'veh_exec_jet',
    name: 'Meridian G650 Charter',
    brand: 'Meridian Aviation',
    category: 'airplanes',
    tier: 'luxury',
    currency: 'blackCash',
    purchasePrice: 2_720_000,
    resaleRate: 0.74,
    upkeepPerHourWhiteCash: 360,
    specs: 'Twin Jet · 7,000 nm Range · 14-Seat Cabin',
    imageKey: 'privateJet',
  },
  {
    id: 'veh_be_hypercar',
    name: 'Downfall Sovereign Hypercar',
    brand: 'Downfall Bespoke',
    category: 'cars',
    tier: 'exclusive',
    currency: 'be',
    purchasePrice: 35,
    resaleRate: 0.65,
    upkeepPerHourWhiteCash: 110,
    specs: 'BE Exclusive · Active Aero · 1,180 HP Hybrid',
    imageKey: 'luxurySupercar',
  },
  {
    id: 'veh_be_flagship_jet',
    name: 'Downfall One Executive Jet',
    brand: 'Downfall Aviation',
    category: 'airplanes',
    tier: 'exclusive',
    currency: 'be',
    purchasePrice: 90,
    resaleRate: 0.65,
    upkeepPerHourWhiteCash: 490,
    specs: 'BE Exclusive · Mach 0.92 · Private Sky Suite',
    imageKey: 'privateJet',
  },
];

export const STOCK_CATALOG: MarketAssetDef[] = [
  {
    symbol: 'EPL',
    name: 'Empire Logistics Corp',
    kind: 'stock',
    sector: 'Freight & Supply Chain',
    profile: 'Fictional global parcel & shipping carrier with steady container yields.',
    basePrice: 180,
    volatility: 0.14,
    minPriceFactor: 0.65,
    maxPriceFactor: 1.65,
    seedOffset: 101,
  },
  {
    symbol: 'EGL',
    name: 'Eagle Banking Group',
    kind: 'stock',
    sector: 'Commercial Banking',
    profile: 'Fictional commercial lender & clearing network sensitive to credit spreads.',
    basePrice: 310,
    volatility: 0.12,
    minPriceFactor: 0.68,
    maxPriceFactor: 1.55,
    seedOffset: 202,
  },
  {
    symbol: 'MHD',
    name: 'Meridian Holdings',
    kind: 'stock',
    sector: 'Real Estate & Retail',
    profile: 'Fictional REIT owning flagship urban towers and mixed-use retail halls.',
    basePrice: 95,
    volatility: 0.16,
    minPriceFactor: 0.6,
    maxPriceFactor: 1.75,
    seedOffset: 303,
  },
  {
    symbol: 'AMZ',
    name: 'Amaze Commerce Tech',
    kind: 'stock',
    sector: 'Digital Commerce',
    profile: 'Fictional fulfillment cloud and consumer marketplace operator.',
    basePrice: 420,
    volatility: 0.2,
    minPriceFactor: 0.55,
    maxPriceFactor: 1.9,
    seedOffset: 404,
  },
  {
    symbol: 'TSL',
    name: 'Tessler Mobility',
    kind: 'stock',
    sector: 'Electric Fleet Mfg',
    profile: 'Fictional automated EV and urban battery grid manufacturer.',
    basePrice: 265,
    volatility: 0.24,
    minPriceFactor: 0.5,
    maxPriceFactor: 2.0,
    seedOffset: 505,
  },
  {
    symbol: 'SMG',
    name: 'Summit Media & Gaming',
    kind: 'stock',
    sector: 'eSports & Broadcast',
    profile: 'Fictional stadium operator & interactive digital media publisher.',
    basePrice: 68,
    volatility: 0.22,
    minPriceFactor: 0.52,
    maxPriceFactor: 1.95,
    seedOffset: 606,
  },
];

export const CRYPTO_CATALOG: MarketAssetDef[] = [
  {
    symbol: 'DFC',
    name: 'Downfall Coin',
    kind: 'crypto',
    sector: 'Layer-1 Settlement',
    profile: 'Fictional blue-chip settlement token with cyclical liquidity swings.',
    basePrice: 1_250,
    volatility: 0.34,
    minPriceFactor: 0.38,
    maxPriceFactor: 2.4,
    seedOffset: 707,
  },
  {
    symbol: 'SLR',
    name: 'Solaris Token',
    kind: 'crypto',
    sector: 'High-Throughput Chain',
    profile: 'Fictional fast-finality smart contract token with sharp momentum waves.',
    basePrice: 145,
    volatility: 0.42,
    minPriceFactor: 0.3,
    maxPriceFactor: 2.8,
    seedOffset: 808,
  },
  {
    symbol: 'VXM',
    name: 'Vortex Mesh',
    kind: 'crypto',
    sector: 'DePIN Compute',
    profile: 'Fictional decentralized GPU cluster network asset.',
    basePrice: 38,
    volatility: 0.46,
    minPriceFactor: 0.25,
    maxPriceFactor: 3.0,
    seedOffset: 909,
  },
  {
    symbol: 'NBX',
    name: 'Nebula Exchange',
    kind: 'crypto',
    sector: 'DEX Liquidity',
    profile: 'Fictional protocol governance coin tied to volume cycles.',
    basePrice: 19.5,
    volatility: 0.48,
    minPriceFactor: 0.25,
    maxPriceFactor: 3.1,
    seedOffset: 1010,
  },
  {
    symbol: 'KRP',
    name: 'Krypton Reserve',
    kind: 'crypto',
    sector: 'Synthetic Collateral',
    profile: 'Fictional high-beta collateral token — no guaranteed returns.',
    basePrice: 82,
    volatility: 0.38,
    minPriceFactor: 0.32,
    maxPriceFactor: 2.5,
    seedOffset: 1111,
  },
];

export const ALL_MARKET_ASSETS: MarketAssetDef[] = [...STOCK_CATALOG, ...CRYPTO_CATALOG];

export const SIM_PACKAGES: SimPackageDef[] = [
  {
    id: 'sim_daily_basic',
    name: 'City SIM — Daily',
    duration: 'daily',
    durationHours: 24,
    tier: 'basic',
    currency: 'whiteCash',
    price: 450,
    messageQuota: 20,
    tradeQuota: 3,
    highlights: '24h P2P line · 20 messages · 3 direct cash transfers',
  },
  {
    id: 'sim_weekly_basic',
    name: 'Metro SIM — Weekly',
    duration: 'weekly',
    durationHours: 168,
    tier: 'basic',
    currency: 'whiteCash',
    price: 2_400,
    messageQuota: 140,
    tradeQuota: 18,
    highlights: '7-day P2P line · 140 messages · 18 direct cash transfers',
  },
  {
    id: 'sim_monthly_basic',
    name: 'Executive SIM — Monthly',
    duration: 'monthly',
    durationHours: 720,
    tier: 'basic',
    currency: 'whiteCash',
    price: 8_500,
    messageQuota: 650,
    tradeQuota: 75,
    highlights: '30-day line · 650 messages · 75 direct cash transfers',
  },
  {
    id: 'sim_daily_premium',
    name: 'Downfall Priority — Daily',
    duration: 'daily',
    durationHours: 24,
    tier: 'premium',
    currency: 'be',
    price: 1,
    messageQuota: 120,
    tradeQuota: 15,
    highlights: 'BE Exclusive · 120 messages · 15 transfers/24h',
  },
  {
    id: 'sim_weekly_premium',
    name: 'Downfall Priority — Weekly',
    duration: 'weekly',
    durationHours: 168,
    tier: 'premium',
    currency: 'be',
    price: 4,
    messageQuota: 900,
    tradeQuota: 90,
    highlights: 'BE Exclusive · 900 messages · 90 transfers/7d',
  },
  {
    id: 'sim_monthly_premium',
    name: 'Downfall Sovereign — Monthly',
    duration: 'monthly',
    durationHours: 720,
    tier: 'premium',
    currency: 'be',
    price: 12,
    messageQuota: 5_000,
    tradeQuota: 400,
    highlights: 'BE Exclusive · 5,000 messages · 400 transfers/30d',
  },
];

export const BANK_UPGRADE_TIERS: BankUpgradeTierDef[] = [
  {
    level: 0,
    label: 'Standard Ledger',
    hourlyRate: 0.002, // [LOCKED] 0.20%/hr simple interest base
    beCost: 0,
    description: '0.20%/hr simple interest strictly on deposited principal.',
  },
  {
    level: 1,
    label: 'Silver Treasury',
    hourlyRate: 0.0024,
    beCost: 6,
    description: '0.24%/hr simple interest on principal.',
  },
  {
    level: 2,
    label: 'Gold Reserve',
    hourlyRate: 0.0028,
    beCost: 14,
    description: '0.28%/hr simple interest on principal.',
  },
  {
    level: 3,
    label: 'Obsidian Private Bank',
    hourlyRate: 0.0033,
    beCost: 26,
    description: '0.33%/hr simple interest on principal.',
  },
  {
    level: 4,
    label: 'Downfall Sovereign Vault',
    hourlyRate: 0.004,
    beCost: 45,
    description: '0.40%/hr max simple interest tier.',
  },
];

export const PREMIUM_THEMES: PremiumThemeDef[] = [
  {
    id: 'obsidian_gold',
    name: 'Obsidian Gold (Default)',
    beCost: 0,
    accent: '#d4a84f',
    surface: '#11151d',
    previewNote: 'Matte slate glass & brushed gold',
  },
  {
    id: 'emerald_vault',
    name: 'Emerald Private Vault',
    beCost: 4,
    accent: '#22c55e',
    surface: '#0e1714',
    previewNote: 'Deep alpine obsidian & emerald mint',
  },
  {
    id: 'crimson_syndicate',
    name: 'Crimson Syndicate',
    beCost: 8,
    accent: '#e05d5d',
    surface: '#191014',
    previewNote: 'Charcoal velvet & crimson trim',
  },
  {
    id: 'platinum_sovereign',
    name: 'Platinum Sovereign',
    beCost: 14,
    accent: '#a3b1c6',
    surface: '#10141c',
    previewNote: 'Brushed steel glass bezel',
  },
];

export const WHATS_NEW_RELEASES = [
  {
    version: '3.0.0',
    title: 'Business Empire — By Downfall Launch Edition',
    date: 'Release 3.0',
    notes: [
      'Apple Glass + Claymorphism dark-luxury interface with separate dedicated Mobile and Desktop game shells.',
      'Universal Purchase Agreement with biometric-style Fingerprint Hold authorization, Credit Card Tap-to-Pay NFC terminal, and reopenable Digital Ownership Deeds.',
      'Currency Exchange Shop enforcing 100 BC = 25 WC, 2% exchange tax, and 500,000 BC daily conversion cap.',
      '10 balanced businesses with itemized operating expenses (salaries, rent, electricity, maintenance, taxes), Levels 1–10 time-gated upgrades, and mutual Profit Collection Choice A (Black Cash) vs Choice B (24h BE Currency).',
      'Non-destructive read-only preservation of legacy CETY player records and Firebase UIDs.',
    ],
  },
] as const;

export function formatCurrency(amount: number, currency: CurrencyCode, decimals = 0): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const prefix = currency === 'blackCash' ? 'BC' : currency === 'whiteCash' ? 'WC' : 'BE';
  const absFormatted = Math.abs(safe).toLocaleString(undefined, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: Math.max(decimals, currency === 'be' ? 0 : 2),
  });
  return `${safe < 0 ? '-' : ''}${prefix} ${absFormatted}`;
}

export function formatCompactCurrency(amount: number, currency: CurrencyCode): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const prefix = currency === 'blackCash' ? 'BC' : currency === 'whiteCash' ? 'WC' : 'BE';
  const abs = Math.abs(safe);
  const sign = safe < 0 ? '-' : '';
  if (abs >= 1_000_000_000) return `${sign}${prefix} ${(abs / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${sign}${prefix} ${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 10_000) return `${sign}${prefix} ${(abs / 1_000).toFixed(1)}K`;
  return `${sign}${prefix} ${Math.round(abs).toLocaleString()}`;
}

export function formatDurationRemaining(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return 'Ready';
  const totalSecs = Math.ceil(ms / 1000);
  const days = Math.floor(totalSecs / 86400);
  const hrs = Math.floor((totalSecs % 86400) / 3600);
  const mins = Math.floor((totalSecs % 3600) / 60);
  if (days > 0) return `${days}d ${hrs}h`;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m`;
  return `${totalSecs}s`;
}

export function getUtcDayKey(ms: number): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
