import {
  ALL_MARKET_ASSETS,
  BANK_UPGRADE_TIERS,
  BE_ECONOMY_CONFIG,
  BUSINESS_CATALOG,
  PREMIUM_THEMES,
  PROPERTY_CATALOG,
  SIM_PACKAGES,
  VEHICLE_CATALOG,
  getUtcDayKey,
  type BusinessCatalogItem,
  type BusinessLevelStepDef,
  type CurrencyCode,
  type MarketAssetDef,
  type PropertyCatalogItem,
  type SimPackageDef,
  type VehicleCatalogItem,
} from './config';
import type {
  ActiveSimState,
  BusinessFinancials,
  DigitalReceipt,
  EconomyAdminOverrides,
  EmpireState,
  EmpireTransaction,
  ErrorReportEntry,
  LegacyArchiveMeta,
  MarketQuote,
  OwnedBusiness,
  OwnedProperty,
} from './types';

export const DEFAULT_ECONOMY_ADMIN_OVERRIDES: EconomyAdminOverrides = {
  businessPriceMult: 1,
  businessRevenueMult: 1,
  businessExpenseMult: 1,
  propertyPriceMult: 1,
  propertyRentMult: 1,
  bankInterestBonusPct: 0,
  stockVolatilityMult: 1,
  cryptoVolatilityMult: 1,
  stockFeeRate: BE_ECONOMY_CONFIG.STOCK_TRADING_FEE_RATE,
  cryptoFeeRate: BE_ECONOMY_CONFIG.CRYPTO_TRADING_FEE_RATE,
};

function clampNumber(val: unknown, fallback: number, min: number, max: number): number {
  const n = typeof val === 'number' && Number.isFinite(val) ? val : fallback;
  return Math.max(min, Math.min(max, n));
}

export function sanitizeEconomyOverrides(raw: unknown): EconomyAdminOverrides {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_ECONOMY_ADMIN_OVERRIDES };
  const r = raw as Record<string, unknown>;
  return {
    businessPriceMult: clampNumber(r.businessPriceMult, 1, 0.5, 3),
    businessRevenueMult: clampNumber(r.businessRevenueMult, 1, 0.5, 2.5),
    businessExpenseMult: clampNumber(r.businessExpenseMult, 1, 0.5, 2.5),
    propertyPriceMult: clampNumber(r.propertyPriceMult, 1, 0.5, 3),
    propertyRentMult: clampNumber(r.propertyRentMult, 1, 0.5, 2.5),
    bankInterestBonusPct: clampNumber(r.bankInterestBonusPct, 0, 0, 0.5),
    stockVolatilityMult: clampNumber(r.stockVolatilityMult, 1, 0.4, 2.5),
    cryptoVolatilityMult: clampNumber(r.cryptoVolatilityMult, 1, 0.4, 2.5),
    stockFeeRate: clampNumber(r.stockFeeRate, BE_ECONOMY_CONFIG.STOCK_TRADING_FEE_RATE, 0, 0.05),
    cryptoFeeRate: clampNumber(r.cryptoFeeRate, BE_ECONOMY_CONFIG.CRYPTO_TRADING_FEE_RATE, 0, 0.05),
    activeMarketEventLabel:
      typeof r.activeMarketEventLabel === 'string' && r.activeMarketEventLabel.trim()
        ? r.activeMarketEventLabel.trim().slice(0, 64)
        : undefined,
    updatedAtMs: typeof r.updatedAtMs === 'number' ? r.updatedAtMs : undefined,
    updatedByEmail: typeof r.updatedByEmail === 'string' ? r.updatedByEmail : undefined,
  };
}

const NPC_TENANTS = [
  'M. Holloway',
  'S. Alvarez',
  'K. Patel',
  'J. Mercer',
  'L. Moreau',
  'D. Brooks',
  'R. Tanaka',
  'E. Lindqvist',
  'A. Farooq',
  'N. Russo',
];

const MARKET_EVENTS_STOCK = [
  'Quarterly Freight Throughput Surge',
  'Central Rate Hold Steady',
  'Consumer Retail Spending Up',
  'Supply Chain Margin Compression',
  'Institutional Rebalance Flow',
];

const MARKET_EVENTS_CRYPTO = [
  'Protocol Validator Upgrade Window',
  'Cross-Chain Liquidity Rotation',
  'High-Volatility Derivatives Flush',
  'Staking Lockup Expansion',
  'Thin Orderbook Swing',
];

function safeFloor(n: number): number {
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.floor(n);
}

function roundMoney(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

export function makeId(prefix: string, nowMs: number): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${nowMs.toString(36)}_${rand}`;
}

export function makeDocId(txId: string): string {
  const clean = txId.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 14);
  return `DOC-${clean || Date.now().toString(36).toUpperCase()}`;
}

export function pushTx(
  state: EmpireState,
  tx: Omit<EmpireTransaction, 'id' | 'tsMs'>,
  nowMs: number,
  explicitId?: string,
): EmpireTransaction[] {
  const entry: EmpireTransaction = {
    id: explicitId || makeId(tx.kind, nowMs),
    tsMs: nowMs,
    ...tx,
  };
  return [entry, ...state.transactions].slice(0, BE_ECONOMY_CONFIG.MAX_TX_LOG_ENTRIES);
}

export function pushReceipt(state: EmpireState, receipt: DigitalReceipt): DigitalReceipt[] {
  return [receipt, ...(state.receipts || [])].slice(0, BE_ECONOMY_CONFIG.MAX_RECEIPTS);
}

export function pushNotification(
  state: EmpireState,
  title: string,
  body: string,
  nowMs: number,
  app?: EmpireState['notifications'][number]['app'],
) {
  return [
    {
      id: makeId('ntf', nowMs),
      tsMs: nowMs,
      title,
      body,
      read: false,
      app,
    },
    ...(state.notifications || []),
  ].slice(0, 80);
}

export function createInitialEmpireState(
  uid: string,
  username: string,
  nowMs = Date.now(),
  legacyArchive?: LegacyArchiveMeta,
): EmpireState {
  const dayKey = getUtcDayKey(nowMs);
  return {
    schemaVersion: 3,
    uid,
    username: username.trim().slice(0, 24) || 'Operator',
    createdAtMs: nowMs,
    updatedAtMs: nowMs,
    rev: 1,
    blackCash: BE_ECONOMY_CONFIG.STARTING_BLACK_CASH,
    whiteCash: BE_ECONOMY_CONFIG.STARTING_WHITE_CASH,
    be: BE_ECONOMY_CONFIG.STARTING_BE,
    dailyExchangeDayKey: dayKey,
    dailyExchangeUsedBlack: 0,
    businesses: [],
    catalogBeCooldownUntilMs: {},
    properties: [],
    vehicles: [],
    bank: {
      principalWhiteCash: 0,
      accruedInterestWhiteCash: 0,
      upgradeLevel: 0,
      lastInterestCalcAtMs: nowMs,
      lifetimeInterestWhiteCash: 0,
      totalDepositedWhiteCash: 0,
      totalWithdrawnWhiteCash: 0,
    },
    stocks: {},
    crypto: {},
    activeSim: null,
    contacts: [],
    messages: [],
    blockedUids: [],
    ownedThemes: ['obsidian_gold'],
    activeThemeId: 'obsidian_gold',
    onboardingCompleted: false,
    seenWhatsNewVersion: '',
    reducedGlassMode: false,
    soundEnabled: true,
    musicEnabled: false,
    notificationsEnabled: true,
    language: 'en',
    compactMode: false,
    receipts: [],
    transactions: [
      {
        id: `init_${uid.slice(0, 6)}_${nowMs.toString(36)}`,
        tsMs: nowMs,
        kind: 'convert',
        currency: 'blackCash',
        amount: BE_ECONOMY_CONFIG.STARTING_BLACK_CASH,
        label: 'Starting Black Cash grant',
      },
    ],
    notifications: [
      {
        id: `welcome_${nowMs.toString(36)}`,
        tsMs: nowMs,
        title: 'Welcome to Business Empire',
        body: 'You start with BC 10,000. Visit the Currency Exchange Shop (100 BC = 25 WC, 2% tax) or acquire starter properties to begin growing White Cash.',
        read: false,
        app: 'wallet',
      },
    ],
    errorReports: [],
    ...(legacyArchive ? { legacyArchive } : {}),
  };
}

/**
 * Normalizes any persisted save (v2 or v3) into a valid v3 EmpireState without losing progress.
 */
export function normalizeEmpireState(raw: unknown, nowMs = Date.now()): EmpireState | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const uid = typeof r.uid === 'string' ? r.uid : '';
  if (!uid) return null;
  const base = createInitialEmpireState(
    uid,
    typeof r.username === 'string' ? r.username : 'Operator',
    typeof r.createdAtMs === 'number' ? r.createdAtMs : nowMs,
    r.legacyArchive as LegacyArchiveMeta | undefined,
  );
  const rawBusinesses = Array.isArray(r.businesses) ? r.businesses : [];
  const migratedBusinesses: OwnedBusiness[] = rawBusinesses
    .map((b) => {
      if (!b || typeof b !== 'object') return null;
      const ob = b as Record<string, unknown>;
      const catalogId = typeof ob.catalogId === 'string' ? ob.catalogId : 'biz_grocery';
      const def = findBusinessDef(catalogId) || BUSINESS_CATALOG[0];
      const rawLevel = typeof ob.level === 'number' ? ob.level : 1;
      const level = Math.max(1, Math.min(BE_ECONOMY_CONFIG.MAX_BUSINESS_LEVEL, rawLevel === 0 ? 1 : rawLevel));
      return {
        id: typeof ob.id === 'string' ? ob.id : makeId('biz', nowMs),
        catalogId: def.id,
        level,
        operational: typeof ob.operational === 'boolean' ? ob.operational : true,
        purchasedAtMs: typeof ob.purchasedAtMs === 'number' ? ob.purchasedAtMs : nowMs,
        purchasePriceWhiteCash:
          typeof ob.purchasePriceWhiteCash === 'number'
            ? ob.purchasePriceWhiteCash
            : def.purchasePriceWhiteCash,
        lastProfitCalcAtMs: typeof ob.lastProfitCalcAtMs === 'number' ? ob.lastProfitCalcAtMs : nowMs,
        operatingMsAtCurrentLevel:
          typeof ob.operatingMsAtCurrentLevel === 'number' ? ob.operatingMsAtCurrentLevel : 0,
        uncollectedProfitBlackCash:
          typeof ob.uncollectedProfitBlackCash === 'number'
            ? ob.uncollectedProfitBlackCash
            : typeof ob.pendingProfitWhiteCash === 'number'
              ? ob.pendingProfitWhiteCash
              : 0,
        collectedBlackCashTotal:
          typeof ob.collectedBlackCashTotal === 'number' ? ob.collectedBlackCashTotal : 0,
        beCycleLockedAtMs: typeof ob.beCycleLockedAtMs === 'number' ? ob.beCycleLockedAtMs : null,
        beCycleReadyAtMs: typeof ob.beCycleReadyAtMs === 'number' ? ob.beCycleReadyAtMs : null,
        pendingBeRewardAmount:
          typeof ob.pendingBeRewardAmount === 'number' ? ob.pendingBeRewardAmount : 0,
        lifetimeBeEarned: typeof ob.lifetimeBeEarned === 'number' ? ob.lifetimeBeEarned : 0,
        lifetimeGrossRevenue:
          typeof ob.lifetimeGrossRevenue === 'number'
            ? ob.lifetimeGrossRevenue
            : typeof ob.lifetimeGrossWhiteCash === 'number'
              ? ob.lifetimeGrossWhiteCash
              : 0,
        lifetimeOperatingExpenses:
          typeof ob.lifetimeOperatingExpenses === 'number'
            ? ob.lifetimeOperatingExpenses
            : typeof ob.lifetimeExpensesWhiteCash === 'number'
              ? ob.lifetimeExpensesWhiteCash
              : 0,
        lifetimeTaxesAndFees:
          typeof ob.lifetimeTaxesAndFees === 'number'
            ? ob.lifetimeTaxesAndFees
            : typeof ob.lifetimeTaxWhiteCash === 'number'
              ? ob.lifetimeTaxWhiteCash
              : 0,
        lifetimeNetProfit:
          typeof ob.lifetimeNetProfit === 'number'
            ? ob.lifetimeNetProfit
            : typeof ob.lifetimeNetWhiteCash === 'number'
              ? ob.lifetimeNetWhiteCash
              : 0,
        pendingUpgrade:
          ob.pendingUpgrade && typeof ob.pendingUpgrade === 'object'
            ? (ob.pendingUpgrade as OwnedBusiness['pendingUpgrade'])
            : null,
        upgradeHistory: Array.isArray(ob.upgradeHistory)
          ? (ob.upgradeHistory as OwnedBusiness['upgradeHistory'])
          : [],
        ownershipDocId:
          typeof ob.ownershipDocId === 'string' ? ob.ownershipDocId : makeDocId(String(ob.id || uid)),
      } satisfies OwnedBusiness;
    })
    .filter((x): x is OwnedBusiness => x !== null);

  return {
    ...base,
    ...r,
    schemaVersion: 3,
    blackCash: typeof r.blackCash === 'number' ? roundMoney(Math.max(0, r.blackCash)) : base.blackCash,
    whiteCash: typeof r.whiteCash === 'number' ? roundMoney(Math.max(0, r.whiteCash)) : base.whiteCash,
    be: typeof r.be === 'number' ? safeFloor(r.be) : base.be,
    dailyExchangeDayKey:
      typeof r.dailyExchangeDayKey === 'string' ? r.dailyExchangeDayKey : getUtcDayKey(nowMs),
    dailyExchangeUsedBlack:
      typeof r.dailyExchangeUsedBlack === 'number' ? safeFloor(r.dailyExchangeUsedBlack) : 0,
    businesses: migratedBusinesses,
    catalogBeCooldownUntilMs:
      r.catalogBeCooldownUntilMs && typeof r.catalogBeCooldownUntilMs === 'object'
        ? (r.catalogBeCooldownUntilMs as Record<string, number>)
        : {},
    receipts: Array.isArray(r.receipts) ? (r.receipts as DigitalReceipt[]) : [],
    errorReports: Array.isArray(r.errorReports) ? (r.errorReports as ErrorReportEntry[]) : [],
    onboardingCompleted: Boolean(r.onboardingCompleted),
    seenWhatsNewVersion: typeof r.seenWhatsNewVersion === 'string' ? r.seenWhatsNewVersion : '',
    reducedGlassMode: Boolean(r.reducedGlassMode),
    soundEnabled: typeof r.soundEnabled === 'boolean' ? r.soundEnabled : true,
    musicEnabled: Boolean(r.musicEnabled),
    notificationsEnabled:
      typeof r.notificationsEnabled === 'boolean' ? r.notificationsEnabled : true,
    language:
      r.language === 'ur' || r.language === 'es' || r.language === 'en' ? r.language : 'en',
    compactMode: Boolean(r.compactMode),
  };
}

export function findBusinessDef(catalogId: string): BusinessCatalogItem | undefined {
  return BUSINESS_CATALOG.find((b) => b.id === catalogId);
}

export function findPropertyDef(catalogId: string): PropertyCatalogItem | undefined {
  return PROPERTY_CATALOG.find((p) => p.id === catalogId);
}

export function findVehicleDef(catalogId: string): VehicleCatalogItem | undefined {
  return VEHICLE_CATALOG.find((v) => v.id === catalogId);
}

export function findMarketAssetDef(symbol: string): MarketAssetDef | undefined {
  return ALL_MARKET_ASSETS.find((a) => a.symbol === symbol);
}

export function findSimPackageDef(packageId: string): SimPackageDef | undefined {
  return SIM_PACKAGES.find((s) => s.id === packageId);
}

export function computeBusinessFinancials(
  def: BusinessCatalogItem,
  level: number,
  isUpgrading = false,
  overrides?: EconomyAdminOverrides,
): BusinessFinancials {
  const safeLvl = Math.max(1, Math.min(BE_ECONOMY_CONFIG.MAX_BUSINESS_LEVEL, Math.floor(level)));
  const step = safeLvl === 1 ? null : def.upgradeSchedule.find((s) => s.toLevel === safeLvl) || null;
  const revMult = (step ? step.revenueMultiplier : 1) * (overrides?.businessRevenueMult ?? 1);
  const expMult = (step ? step.expenseMultiplier : 1) * (overrides?.businessExpenseMult ?? 1);
  const activeFactor = isUpgrading ? BE_ECONOMY_CONFIG.RENOVATION_EARNING_FACTOR : 1;

  const grossPerHour = roundMoney(def.baseGrossPerHour * revMult * activeFactor);
  const expenses = {
    salaries: roundMoney(def.baseExpensesPerHour.salaries * expMult),
    rent: roundMoney(def.baseExpensesPerHour.rent * expMult),
    electricity: roundMoney(def.baseExpensesPerHour.electricity * expMult),
    maintenance: roundMoney(def.baseExpensesPerHour.maintenance * expMult),
    other: roundMoney(def.baseExpensesPerHour.other * expMult),
  };
  const expensePerHour = roundMoney(
    expenses.salaries + expenses.rent + expenses.electricity + expenses.maintenance + expenses.other,
  );
  const preTax = Math.max(0, grossPerHour - expensePerHour);
  const taxPerHour = roundMoney(preTax * def.taxRate);
  const netPerHour = roundMoney(Math.max(0, preTax - taxPerHour));

  // Net profit is earned in Black Cash (which exchanges 100 BC = 24.5 WC after tax -> ~0.245 WC/BC)
  const effectivePrice = roundMoney(def.purchasePriceWhiteCash * (overrides?.businessPriceMult ?? 1));
  const wcEquivPerDay = netPerHour * 24 * 0.245;
  const roiPctPerDay =
    effectivePrice > 0 ? roundMoney((wcEquivPerDay / effectivePrice) * 100) : 0;
  const paybackHours =
    netPerHour > 0 ? roundMoney(effectivePrice / (netPerHour * 0.245)) : 99999;

  return {
    grossPerHour,
    expenses,
    expensePerHour,
    taxPerHour,
    netPerHour,
    roiPctPerDay,
    paybackHours,
  };
}

export function getNextBusinessUpgradeStep(
  def: BusinessCatalogItem,
  currentLevel: number,
): BusinessLevelStepDef | null {
  if (currentLevel >= BE_ECONOMY_CONFIG.MAX_BUSINESS_LEVEL) return null;
  return def.upgradeSchedule.find((s) => s.fromLevel === currentLevel) || null;
}

export function getBusinessUpgradeStatus(b: OwnedBusiness, def: BusinessCatalogItem, nowMs = Date.now()) {
  if (b.level >= BE_ECONOMY_CONFIG.MAX_BUSINESS_LEVEL) {
    return {
      isMaxLevel: true,
      nextStep: null as BusinessLevelStepDef | null,
      eligible: false,
      eligibilityRemainingMs: 0,
      isUpgrading: false,
      upgradeRemainingMs: 0,
    };
  }
  const nextStep = getNextBusinessUpgradeStep(def, b.level);
  if (b.pendingUpgrade) {
    const rem = Math.max(0, b.pendingUpgrade.completesAtMs - nowMs);
    return {
      isMaxLevel: false,
      nextStep,
      eligible: false,
      eligibilityRemainingMs: 0,
      isUpgrading: true,
      upgradeRemainingMs: rem,
    };
  }
  const reqMs = nextStep ? nextStep.eligibilityHoursRequired * 3600_000 : 0;
  const eligibilityRemainingMs = Math.max(0, reqMs - b.operatingMsAtCurrentLevel);
  return {
    isMaxLevel: false,
    nextStep,
    eligible: eligibilityRemainingMs <= 0 && b.operational,
    eligibilityRemainingMs,
    isUpgrading: false,
    upgradeRemainingMs: 0,
  };
}

export function getBusinessBeCycleStatus(b: OwnedBusiness, nowMs = Date.now()) {
  if (!b.beCycleLockedAtMs || !b.beCycleReadyAtMs) {
    return { locked: false, ready: false, remainingMs: 0 };
  }
  const rem = Math.max(0, b.beCycleReadyAtMs - nowMs);
  return { locked: true, ready: rem <= 0, remainingMs: rem };
}

function deterministicUnit(bucket: number, seedOffset: number): number {
  let x = (bucket * 374761393 + seedOffset * 668265263) | 0;
  x = ((x ^ (x >>> 13)) * 1274126177) | 0;
  x = x ^ (x >>> 16);
  return (x >>> 0) / 4294967296;
}

export function computeMarketPriceAtBucket(
  def: MarketAssetDef,
  bucket: number,
  volMult = 1,
): number {
  const macroWave =
    Math.sin((bucket + def.seedOffset * 7) / (def.kind === 'crypto' ? 42 : 95)) * 0.42;
  const midWave =
    Math.cos((bucket + def.seedOffset * 13) / (def.kind === 'crypto' ? 14 : 32)) * 0.28;
  const jitter = (deterministicUnit(bucket, def.seedOffset) - 0.5) * 0.48;
  const combined = macroWave + midWave + jitter;
  const effVol = Math.max(0.05, def.volatility * volMult);
  const factor = 1 + combined * effVol;
  const clamped = Math.max(def.minPriceFactor, Math.min(def.maxPriceFactor, factor));
  return Math.round(def.basePrice * clamped * 100) / 100;
}

export function getMarketQuote(
  def: MarketAssetDef,
  nowMs = Date.now(),
  range: '5m' | '1h' | '24h' | '7d' | '30d' | 'all' = '24h',
  overrides?: EconomyAdminOverrides,
): MarketQuote {
  const bucketMs = BE_ECONOMY_CONFIG.MARKET_BUCKET_MS;
  const currentBucket = Math.floor(nowMs / bucketMs);
  const nextTickAtMs = (currentBucket + 1) * bucketMs;
  const volMult =
    def.kind === 'stock'
      ? (overrides?.stockVolatilityMult ?? 1)
      : (overrides?.cryptoVolatilityMult ?? 1);

  const price = computeMarketPriceAtBucket(def, currentBucket, volMult);
  const previousPrice = computeMarketPriceAtBucket(def, currentBucket - 1, volMult);
  const change1mPct =
    previousPrice > 0 ? roundMoney(((price - previousPrice) / previousPrice) * 100) : 0;

  let rangeBuckets = 1440;
  let stepBuckets = 30;
  if (range === '5m') {
    rangeBuckets = 5;
    stepBuckets = 1;
  } else if (range === '1h') {
    rangeBuckets = 60;
    stepBuckets = 2;
  } else if (range === '7d') {
    rangeBuckets = 10080;
    stepBuckets = 210;
  } else if (range === '30d' || range === 'all') {
    rangeBuckets = 43200;
    stepBuckets = 900;
  }

  const history: Array<{ tsMs: number; price: number }> = [];
  let high24h = price;
  let low24h = price;
  for (let b = currentBucket - rangeBuckets; b <= currentBucket; b += stepBuckets) {
    const p = computeMarketPriceAtBucket(def, b, volMult);
    history.push({ tsMs: b * bucketMs, price: p });
    if (p > high24h) high24h = p;
    if (p < low24h) low24h = p;
  }
  if (history.length === 0 || history[history.length - 1].tsMs !== currentBucket * bucketMs) {
    history.push({ tsMs: currentBucket * bucketMs, price });
  }

  const ref24h = computeMarketPriceAtBucket(def, currentBucket - 1440, volMult);
  const change24hPct = ref24h > 0 ? roundMoney(((price - ref24h) / ref24h) * 100) : 0;

  const eventPool = def.kind === 'stock' ? MARKET_EVENTS_STOCK : MARKET_EVENTS_CRYPTO;
  const eventIdx = Math.floor(
    deterministicUnit(Math.floor(currentBucket / 15), def.seedOffset) * eventPool.length,
  );
  const volatilityPct = Math.round(def.volatility * volMult * 100);

  return {
    symbol: def.symbol,
    price,
    previousPrice,
    change1mPct,
    change24hPct,
    high24h,
    low24h,
    volatilityPct,
    currency: def.kind === 'stock' ? 'whiteCash' : 'blackCash',
    nextTickAtMs,
    marketEventLabel:
      overrides?.activeMarketEventLabel || eventPool[eventIdx % eventPool.length],
    history,
  };
}

export function computeNpcOccupancy(prop: OwnedProperty, def: PropertyCatalogItem, hourBucket: number): boolean {
  const roll = deterministicUnit(hourBucket, prop.occupancyCheckSeed);
  const wave = Math.sin((hourBucket + prop.occupancyCheckSeed) / 14) * def.turnoverVolatility;
  const effectiveRate = Math.max(0.25, Math.min(0.98, def.baseOccupancyRate + wave));
  return roll <= effectiveRate;
}

export function getBankHourlyRate(upgradeLevel: number, overrides?: EconomyAdminOverrides): number {
  const tier = BANK_UPGRADE_TIERS[Math.max(0, Math.min(BANK_UPGRADE_TIERS.length - 1, upgradeLevel))];
  const base = tier ? tier.hourlyRate : BE_ECONOMY_CONFIG.BANK_BASE_HOURLY_RATE;
  const bonus = overrides?.bankInterestBonusPct ?? 0;
  return base * (1 + bonus);
}

export function getExchangeDailyStatus(state: EmpireState, nowMs = Date.now()) {
  const dayKey = getUtcDayKey(nowMs);
  const used = state.dailyExchangeDayKey === dayKey ? state.dailyExchangeUsedBlack : 0;
  const remaining = Math.max(0, BE_ECONOMY_CONFIG.DAILY_EXCHANGE_LIMIT_BLACK - used);
  return { dayKey, used, limit: BE_ECONOMY_CONFIG.DAILY_EXCHANGE_LIMIT_BLACK, remaining };
}

export function previewBlackToWhiteExchange(
  state: EmpireState,
  submittedBlack: number,
  nowMs = Date.now(),
) {
  const cleanSubmitted = safeFloor(submittedBlack);
  const daily = getExchangeDailyStatus(state, nowMs);
  const validBlock =
    cleanSubmitted >= BE_ECONOMY_CONFIG.BLACK_TO_WHITE_BLOCK &&
    cleanSubmitted % BE_ECONOMY_CONFIG.BLACK_TO_WHITE_BLOCK === 0;
  const taxBlack = roundMoney(cleanSubmitted * BE_ECONOMY_CONFIG.EXCHANGE_TAX_RATE);
  const netBlackAfterTax = roundMoney(cleanSubmitted - taxBlack);
  const whiteReceived = roundMoney(
    (netBlackAfterTax / BE_ECONOMY_CONFIG.BLACK_TO_WHITE_BLOCK) * BE_ECONOMY_CONFIG.WHITE_PER_BLOCK,
  );
  return {
    cleanSubmitted,
    validBlock,
    taxBlack,
    netBlackAfterTax,
    whiteReceived,
    daily,
  };
}

export function computeStockValueWhiteCash(
  state: EmpireState,
  nowMs: number,
  overrides?: EconomyAdminOverrides,
): number {
  let total = 0;
  for (const h of Object.values(state.stocks)) {
    const def = findMarketAssetDef(h.symbol);
    if (!def || h.quantity <= 0) continue;
    total += h.quantity * getMarketQuote(def, nowMs, '24h', overrides).price;
  }
  return roundMoney(total);
}

export function computeCryptoValueBlackCash(
  state: EmpireState,
  nowMs: number,
  overrides?: EconomyAdminOverrides,
): number {
  let total = 0;
  for (const h of Object.values(state.crypto)) {
    const def = findMarketAssetDef(h.symbol);
    if (!def || h.quantity <= 0) continue;
    total += h.quantity * getMarketQuote(def, nowMs, '24h', overrides).price;
  }
  return roundMoney(total);
}

export function computePortfolioValueWhiteCash(
  state: EmpireState,
  nowMs: number,
  overrides?: EconomyAdminOverrides,
): number {
  const stockWc = computeStockValueWhiteCash(state, nowMs, overrides);
  const cryptoBc = computeCryptoValueBlackCash(state, nowMs, overrides);
  const cryptoWcEquiv =
    (cryptoBc * BE_ECONOMY_CONFIG.WHITE_PER_BLOCK) / BE_ECONOMY_CONFIG.BLACK_TO_WHITE_BLOCK;
  return roundMoney(stockWc + cryptoWcEquiv);
}

export function computeNetWorthWhiteCash(
  state: EmpireState,
  nowMs: number,
  overrides?: EconomyAdminOverrides,
): number {
  const bizVal = state.businesses.reduce((acc, b) => {
    const wcUpgrades = b.upgradeHistory
      .filter((u) => u.currency === 'whiteCash')
      .reduce((s, u) => s + u.cost * 0.7, 0);
    return acc + b.purchasePriceWhiteCash + wcUpgrades;
  }, 0);
  const propVal = state.properties.reduce((acc, p) => {
    const def = findPropertyDef(p.catalogId);
    if (!def) return acc;
    if (def.currency === 'blackCash') {
      return acc + (p.purchasePrice * BE_ECONOMY_CONFIG.WHITE_PER_BLOCK) / BE_ECONOMY_CONFIG.BLACK_TO_WHITE_BLOCK;
    }
    return acc;
  }, 0);
  const vehVal = state.vehicles.reduce((acc, v) => {
    const def = findVehicleDef(v.catalogId);
    if (!def) return acc;
    const resale = Math.floor(v.purchasePrice * def.resaleRate);
    if (v.purchaseCurrency === 'whiteCash') return acc + resale;
    if (v.purchaseCurrency === 'blackCash') {
      return acc + (resale * BE_ECONOMY_CONFIG.WHITE_PER_BLOCK) / BE_ECONOMY_CONFIG.BLACK_TO_WHITE_BLOCK;
    }
    return acc;
  }, 0);
  const blackEquiv = (state.blackCash * BE_ECONOMY_CONFIG.WHITE_PER_BLOCK) / BE_ECONOMY_CONFIG.BLACK_TO_WHITE_BLOCK;
  const portfolio = computePortfolioValueWhiteCash(state, nowMs, overrides);
  return roundMoney(
    state.whiteCash +
      state.bank.principalWhiteCash +
      state.bank.accruedInterestWhiteCash +
      blackEquiv +
      portfolio +
      bizVal +
      propVal +
      vehVal,
  );
}

export function computeHourlyCashflowBreakdown(
  state: EmpireState,
  overrides?: EconomyAdminOverrides,
) {
  let bizNetBlackCash = 0;
  let propRentWhiteCash = 0;
  let propMaintWhiteCash = 0;
  let vehUpkeepWhiteCash = 0;
  let operationalCount = 0;

  for (const b of state.businesses) {
    if (!b.operational) continue;
    operationalCount += 1;
    const def = findBusinessDef(b.catalogId);
    if (def && !b.beCycleLockedAtMs) {
      bizNetBlackCash += computeBusinessFinancials(def, b.level, Boolean(b.pendingUpgrade), overrides).netPerHour;
    }
  }

  const rentMult = overrides?.propertyRentMult ?? 1;
  for (const p of state.properties) {
    const def = findPropertyDef(p.catalogId);
    if (!def) continue;
    propMaintWhiteCash += def.maintenancePerHourWhiteCash;
    if (p.occupied) propRentWhiteCash += def.hourlyRentWhiteCash * rentMult;
  }

  for (const v of state.vehicles) {
    const def = findVehicleDef(v.catalogId);
    if (def) vehUpkeepWhiteCash += def.upkeepPerHourWhiteCash;
  }

  const bankInterestWhiteCash = roundMoney(
    state.bank.principalWhiteCash * getBankHourlyRate(state.bank.upgradeLevel, overrides),
  );
  const netWhiteCashPerHour = roundMoney(
    propRentWhiteCash + bankInterestWhiteCash - propMaintWhiteCash - vehUpkeepWhiteCash,
  );

  return {
    bizNetBlackCash: roundMoney(bizNetBlackCash),
    propRentWhiteCash: roundMoney(propRentWhiteCash),
    propMaintWhiteCash: roundMoney(propMaintWhiteCash),
    vehUpkeepWhiteCash: roundMoney(vehUpkeepWhiteCash),
    bankInterestWhiteCash,
    netWhiteCashPerHour,
    operationalCount,
  };
}

/**
 * Lazily accrues time-based earnings, operating eligibility, completed upgrades, NPC property rent,
 * and simple bank interest using trusted timestamps bounded to MAX_OFFLINE_ACCRUAL_HOURS.
 */
export function accrueEmpireState(
  state: EmpireState,
  nowMs: number,
  overrides?: EconomyAdminOverrides,
): EmpireState {
  const maxMs = BE_ECONOMY_CONFIG.MAX_OFFLINE_ACCRUAL_HOURS * 3600_000;
  let changed = false;
  let nextNotifications = state.notifications || [];

  // Roll over daily exchange counter on UTC day change
  const todayKey = getUtcDayKey(nowMs);
  let nextDayKey = state.dailyExchangeDayKey;
  let nextDailyUsed = state.dailyExchangeUsedBlack;
  if (nextDayKey !== todayKey) {
    nextDayKey = todayKey;
    nextDailyUsed = 0;
    changed = true;
  }

  // 1. Businesses: finish any completed upgrades, track operating eligibility & uncollected BC profit
  const nextBusinesses: OwnedBusiness[] = state.businesses.map((b) => {
    const def = findBusinessDef(b.catalogId);
    if (!def) return b;

    let current = b;
    // Finalize completed time-based upgrade cleanly
    if (current.pendingUpgrade && nowMs >= current.pendingUpgrade.completesAtMs) {
      changed = true;
      const done = current.pendingUpgrade;
      current = {
        ...current,
        level: Math.min(BE_ECONOMY_CONFIG.MAX_BUSINESS_LEVEL, done.targetLevel),
        operatingMsAtCurrentLevel: 0,
        pendingUpgrade: null,
        upgradeHistory: [
          {
            fromLevel: done.fromLevel,
            toLevel: done.targetLevel,
            currency: done.currency,
            cost: done.cost,
            startedAtMs: done.startedAtMs,
            completedAtMs: done.completesAtMs,
          },
          ...current.upgradeHistory,
        ],
      };
      nextNotifications = [
        {
          id: makeId('ntf', nowMs),
          tsMs: nowMs,
          title: 'Upgrade Completed',
          body: `${def.name} reached Level ${current.level}.`,
          read: false,
          app: 'businesses' as const,
        },
        ...nextNotifications,
      ].slice(0, 80);
    }

    if (!current.operational) {
      return current.lastProfitCalcAtMs < nowMs
        ? { ...current, lastProfitCalcAtMs: nowMs }
        : current;
    }

    const elapsedMs = Math.max(0, Math.min(maxMs, nowMs - current.lastProfitCalcAtMs));
    if (elapsedMs < 15_000) return current;
    changed = true;

    const nextOperatingMs = current.operatingMsAtCurrentLevel + elapsedMs;
    // When locked into a 24h BE choice cycle, the business yields BE instead of Black Cash profit
    if (current.beCycleLockedAtMs) {
      return {
        ...current,
        lastProfitCalcAtMs: nowMs,
        operatingMsAtCurrentLevel: nextOperatingMs,
      };
    }

    const hours = elapsedMs / 3600_000;
    const fin = computeBusinessFinancials(def, current.level, Boolean(current.pendingUpgrade), overrides);
    const earnedNet = roundMoney(fin.netPerHour * hours);
    const earnedGross = roundMoney(fin.grossPerHour * hours);
    const earnedExp = roundMoney(fin.expensePerHour * hours);
    const earnedTax = roundMoney(fin.taxPerHour * hours);

    return {
      ...current,
      lastProfitCalcAtMs: nowMs,
      operatingMsAtCurrentLevel: nextOperatingMs,
      uncollectedProfitBlackCash: roundMoney(current.uncollectedProfitBlackCash + earnedNet),
      lifetimeGrossRevenue: roundMoney(current.lifetimeGrossRevenue + earnedGross),
      lifetimeOperatingExpenses: roundMoney(current.lifetimeOperatingExpenses + earnedExp),
      lifetimeTaxesAndFees: roundMoney(current.lifetimeTaxesAndFees + earnedTax),
      lifetimeNetProfit: roundMoney(current.lifetimeNetProfit + earnedNet),
    };
  });

  // 2. Properties: NPC occupancy turnover + hourly White Cash rent (only when occupied)
  const currentHourBucket = Math.floor(nowMs / 3600_000);
  const propRentMult = overrides?.propertyRentMult ?? 1;
  const nextProperties: OwnedProperty[] = state.properties.map((p) => {
    const def = findPropertyDef(p.catalogId);
    if (!def) return p;
    const lastHourBucket = Math.floor(p.lastRentCalcAtMs / 3600_000);
    const elapsedHours = Math.max(
      0,
      Math.min(BE_ECONOMY_CONFIG.MAX_OFFLINE_ACCRUAL_HOURS, currentHourBucket - lastHourBucket),
    );
    const occupiedNow = computeNpcOccupancy(p, def, currentHourBucket);
    const tenantName = occupiedNow
      ? p.tenantName || NPC_TENANTS[Math.abs(propHash(p.id, currentHourBucket)) % NPC_TENANTS.length]
      : null;

    if (elapsedHours <= 0 && occupiedNow === p.occupied && tenantName === p.tenantName) {
      return p;
    }

    changed = true;
    let rentEarned = 0;
    let maint = 0;
    for (let h = 1; h <= elapsedHours; h += 1) {
      const bucket = lastHourBucket + h;
      maint += def.maintenancePerHourWhiteCash;
      if (computeNpcOccupancy(p, def, bucket)) {
        rentEarned += def.hourlyRentWhiteCash * propRentMult;
      }
    }
    const netRent = Math.max(0, roundMoney(rentEarned - maint));
    return {
      ...p,
      occupied: occupiedNow,
      tenantName,
      lastRentCalcAtMs: elapsedHours > 0 ? currentHourBucket * 3600_000 : p.lastRentCalcAtMs,
      pendingRentWhiteCash: roundMoney(p.pendingRentWhiteCash + netRent),
      lifetimeRentWhiteCash: roundMoney(p.lifetimeRentWhiteCash + rentEarned),
      lifetimeMaintenanceWhiteCash: roundMoney(p.lifetimeMaintenanceWhiteCash + maint),
    };
  });

  // 3. Bank: SIMPLE INTEREST strictly on eligible deposited principal
  let nextBank = state.bank;
  if (state.bank.principalWhiteCash > 0) {
    const elapsedMs = Math.max(0, Math.min(maxMs, nowMs - state.bank.lastInterestCalcAtMs));
    const fullHours = Math.floor(elapsedMs / BE_ECONOMY_CONFIG.BANK_INTEREST_INTERVAL_MS);
    if (fullHours > 0) {
      changed = true;
      const rate = getBankHourlyRate(state.bank.upgradeLevel, overrides);
      const earned = roundMoney(state.bank.principalWhiteCash * rate * fullHours);
      nextBank = {
        ...state.bank,
        accruedInterestWhiteCash: roundMoney(state.bank.accruedInterestWhiteCash + earned),
        lifetimeInterestWhiteCash: roundMoney(state.bank.lifetimeInterestWhiteCash + earned),
        lastInterestCalcAtMs:
          state.bank.lastInterestCalcAtMs + fullHours * BE_ECONOMY_CONFIG.BANK_INTEREST_INTERVAL_MS,
      };
    }
  } else if (state.bank.lastInterestCalcAtMs < nowMs) {
    changed = true;
    nextBank = { ...state.bank, lastInterestCalcAtMs: nowMs };
  }

  // 4. SIM expiration
  let nextSim = state.activeSim;
  if (nextSim && nextSim.expiresAtMs <= nowMs) {
    changed = true;
    nextSim = null;
  }

  if (!changed) return state;

  return {
    ...state,
    updatedAtMs: nowMs,
    dailyExchangeDayKey: nextDayKey,
    dailyExchangeUsedBlack: nextDailyUsed,
    businesses: nextBusinesses,
    properties: nextProperties,
    bank: nextBank,
    activeSim: nextSim,
    notifications: nextNotifications,
  };
}

function propHash(id: string, bucket: number): number {
  let h = bucket | 0;
  for (let i = 0; i < id.length; i += 1) {
    h = ((h << 5) - h + id.charCodeAt(i)) | 0;
  }
  return h;
}

export function getSimStatus(sim: ActiveSimState | null, nowMs = Date.now()) {
  if (!sim || sim.expiresAtMs <= nowMs) {
    return { active: false, remainingMs: 0, canMessage: false, canTrade: false };
  }
  return {
    active: true,
    remainingMs: sim.expiresAtMs - nowMs,
    canMessage: sim.messagesRemaining > 0,
    canTrade: sim.tradesRemaining > 0,
  };
}

function buildReceipt(
  state: EmpireState,
  txId: string,
  nowMs: number,
  params: {
    itemId: string;
    itemName: string;
    itemCategory: string;
    itemDescription: string;
    amount: number;
    currency: CurrencyCode;
    tax?: number;
    fees?: number;
    discount?: number;
    total: number;
    status: 'approved' | 'failed';
    failureReason?: string;
    ownershipRef?: string;
    termsSummary?: string;
  },
): DigitalReceipt {
  return {
    docId: makeDocId(txId),
    txId,
    buyerUid: state.uid,
    buyerName: state.username,
    itemId: params.itemId,
    itemName: params.itemName,
    itemCategory: params.itemCategory,
    itemDescription: params.itemDescription,
    amount: params.amount,
    currency: params.currency,
    tax: params.tax ?? 0,
    fees: params.fees ?? 0,
    discount: params.discount ?? 0,
    total: params.total,
    tsMs: nowMs,
    status: params.status,
    failureReason: params.failureReason,
    ownershipRef: params.ownershipRef,
    termsSummary:
      params.termsSummary ||
      'Final in-game virtual asset deed issued by BUSINESS EMPIRE — BY DOWNFALL.',
    signatureStatus: params.status === 'approved' ? 'signed_in_game' : 'declined',
  };
}

export function applyRecordFailedPurchase(
  state: EmpireState,
  params: {
    txId: string;
    itemId: string;
    itemName: string;
    itemCategory: string;
    itemDescription: string;
    currency: CurrencyCode;
    amount: number;
    tax?: number;
    fees?: number;
    total: number;
    reason: string;
  },
  nowMs: number,
): EmpireState {
  const receipt = buildReceipt(state, params.txId, nowMs, {
    ...params,
    status: 'failed',
    failureReason: params.reason,
  });
  return {
    ...state,
    updatedAtMs: nowMs,
    receipts: pushReceipt(state, receipt),
    notifications: pushNotification(
      state,
      'Payment Declined',
      `${params.itemName}: ${params.reason}. No funds were deducted.`,
      nowMs,
      'purchase_history',
    ),
  };
}

/**
 * Exchange Shop: Black Cash -> White Cash ONLY
 * 100 BC = 25 WC, 2% tax, 500,000 BC daily limit per player.
 * Example: 500,000 BC -> 10,000 BC tax -> 490,000 BC -> 122,500 WC.
 */
export function applyConvertBlackToWhite(
  state: EmpireState,
  submittedBlack: number,
  nowMs: number,
  txId?: string,
): { ok: boolean; error?: string; state?: EmpireState; whiteGained?: number; receipt?: DigitalReceipt } {
  const accrued = accrueEmpireState(state, nowMs);
  const preview = previewBlackToWhiteExchange(accrued, submittedBlack, nowMs);
  const { cleanSubmitted, validBlock, taxBlack, whiteReceived, daily } = preview;

  if (!validBlock) {
    return {
      ok: false,
      error: `Enter multiples of BC ${BE_ECONOMY_CONFIG.BLACK_TO_WHITE_BLOCK} (100 BC = 25 WC before 2% tax).`,
    };
  }
  if (cleanSubmitted > daily.remaining) {
    return {
      ok: false,
      error: `Daily conversion limit reached. Remaining today: BC ${daily.remaining.toLocaleString()} / ${daily.limit.toLocaleString()}.`,
    };
  }
  if (accrued.blackCash < cleanSubmitted) {
    return { ok: false, error: 'INSUFFICIENT BALANCE' };
  }

  const realTxId = txId || makeId('exch', nowMs);
  const receipt = buildReceipt(accrued, realTxId, nowMs, {
    itemId: 'currency_exchange_bc_wc',
    itemName: `Currency Exchange (WC ${whiteReceived.toLocaleString()})`,
    itemCategory: 'Currency Exchange Shop',
    itemDescription: `Submitted BC ${cleanSubmitted.toLocaleString()} · Remaining after 2% tax: BC ${preview.netBlackAfterTax.toLocaleString()}`,
    amount: cleanSubmitted,
    currency: 'blackCash',
    tax: taxBlack,
    fees: 0,
    total: cleanSubmitted,
    status: 'approved',
    ownershipRef: realTxId,
    termsSummary: 'One-way exchange settlement (100 BC = 25 WC, 2% exchange tax, 500,000 BC daily cap).',
  });

  const next: EmpireState = {
    ...accrued,
    updatedAtMs: nowMs,
    rev: accrued.rev + 1,
    blackCash: roundMoney(accrued.blackCash - cleanSubmitted),
    whiteCash: roundMoney(accrued.whiteCash + whiteReceived),
    dailyExchangeDayKey: daily.dayKey,
    dailyExchangeUsedBlack: daily.used + cleanSubmitted,
    receipts: pushReceipt(accrued, receipt),
    transactions: pushTx(
      accrued,
      {
        kind: 'convert',
        currency: 'whiteCash',
        amount: whiteReceived,
        docId: receipt.docId,
        label: `Exchanged BC ${cleanSubmitted.toLocaleString()} (tax BC ${taxBlack.toLocaleString()}) → WC ${whiteReceived.toLocaleString()}`,
      },
      nowMs,
      realTxId,
    ),
  };
  return { ok: true, state: next, whiteGained: whiteReceived, receipt };
}

export function applyBuyBusiness(
  state: EmpireState,
  catalogId: string,
  nowMs: number,
  txId?: string,
  overrides?: EconomyAdminOverrides,
): { ok: boolean; error?: string; state?: EmpireState; receipt?: DigitalReceipt } {
  const accrued = accrueEmpireState(state, nowMs, overrides);
  const def = findBusinessDef(catalogId);
  if (!def) return { ok: false, error: 'Business not found.' };
  const price = roundMoney(def.purchasePriceWhiteCash * (overrides?.businessPriceMult ?? 1));
  if (accrued.whiteCash < price) {
    return { ok: false, error: 'INSUFFICIENT BALANCE' };
  }

  const realTxId = txId || makeId('bizbuy', nowMs);
  const bizId = makeId('biz', nowMs);
  const docId = makeDocId(realTxId);

  // Prevent selling/repurchasing from bypassing prior BE cooldown on the same business catalog
  const existingCooldown = accrued.catalogBeCooldownUntilMs[def.id] || 0;
  const lockUntil = existingCooldown > nowMs ? existingCooldown : null;

  const instance: OwnedBusiness = {
    id: bizId,
    catalogId: def.id,
    level: 1,
    operational: true,
    purchasedAtMs: nowMs,
    purchasePriceWhiteCash: price,
    lastProfitCalcAtMs: nowMs,
    operatingMsAtCurrentLevel: 0,
    uncollectedProfitBlackCash: 0,
    collectedBlackCashTotal: 0,
    beCycleLockedAtMs: lockUntil ? nowMs : null,
    beCycleReadyAtMs: lockUntil,
    pendingBeRewardAmount: lockUntil ? def.beRewardPerCycle : 0,
    lifetimeBeEarned: 0,
    lifetimeGrossRevenue: 0,
    lifetimeOperatingExpenses: 0,
    lifetimeTaxesAndFees: 0,
    lifetimeNetProfit: 0,
    pendingUpgrade: null,
    upgradeHistory: [],
    ownershipDocId: docId,
  };

  const receipt = buildReceipt(accrued, realTxId, nowMs, {
    itemId: def.id,
    itemName: def.name,
    itemCategory: `Business · ${def.category}`,
    itemDescription: `${def.businessModel} — Initial Level 1 License`,
    amount: price,
    currency: 'whiteCash',
    tax: 0,
    fees: 0,
    total: price,
    status: 'approved',
    ownershipRef: bizId,
    termsSummary: 'Perpetual corporate deed for Level 1 commercial operations under BUSINESS EMPIRE — BY DOWNFALL.',
  });

  return {
    ok: true,
    receipt,
    state: {
      ...accrued,
      updatedAtMs: nowMs,
      rev: accrued.rev + 1,
      whiteCash: roundMoney(accrued.whiteCash - price),
      businesses: [instance, ...accrued.businesses],
      receipts: pushReceipt(accrued, receipt),
      transactions: pushTx(
        accrued,
        {
          kind: 'business_buy',
          currency: 'whiteCash',
          amount: -price,
          docId,
          label: `Purchased ${def.name} (Lv.1)`,
        },
        nowMs,
        realTxId,
      ),
      notifications: pushNotification(
        accrued,
        'Business Acquired',
        `${def.name} is open at Level 1. Choose manual Black Cash or 24h BE profit collection.`,
        nowMs,
        'businesses',
      ),
    },
  };
}

export function applyStartBusinessUpgrade(
  state: EmpireState,
  businessId: string,
  nowMs: number,
  txId?: string,
): { ok: boolean; error?: string; state?: EmpireState; receipt?: DigitalReceipt } {
  const accrued = accrueEmpireState(state, nowMs);
  const idx = accrued.businesses.findIndex((b) => b.id === businessId);
  if (idx < 0) return { ok: false, error: 'Business not found.' };
  const biz = accrued.businesses[idx];
  const def = findBusinessDef(biz.catalogId);
  if (!def) return { ok: false, error: 'Business definition missing.' };

  const status = getBusinessUpgradeStatus(biz, def, nowMs);
  if (status.isMaxLevel || !status.nextStep) {
    return { ok: false, error: 'Business has reached maximum Level 10.' };
  }
  if (status.isUpgrading) {
    return { ok: false, error: 'An upgrade is already in progress for this business.' };
  }
  if (!biz.operational) {
    return { ok: false, error: 'Resume operations before starting an upgrade.' };
  }
  if (status.eligibilityRemainingMs > 0) {
    return {
      ok: false,
      error: `Operating eligibility period incomplete (${Math.ceil(status.eligibilityRemainingMs / 60000)}m left).`,
    };
  }

  const step = status.nextStep;
  if (accrued[step.currency] < step.cost) {
    return { ok: false, error: 'INSUFFICIENT BALANCE' };
  }

  const realTxId = txId || makeId('upg', nowMs);
  const durationMs = step.upgradeDurationMinutes * 60_000;
  const updated = [...accrued.businesses];
  updated[idx] = {
    ...biz,
    pendingUpgrade: {
      fromLevel: step.fromLevel,
      targetLevel: step.toLevel,
      currency: step.currency,
      cost: step.cost,
      startedAtMs: nowMs,
      completesAtMs: nowMs + durationMs,
    },
  };

  const receipt = buildReceipt(accrued, realTxId, nowMs, {
    itemId: `${def.id}_lv${step.toLevel}`,
    itemName: `${def.name} — Upgrade to Level ${step.toLevel}`,
    itemCategory: 'Business Expansion Contract',
    itemDescription: `Expansion timer: ${step.upgradeDurationMinutes}m · Rev multiplier ${step.revenueMultiplier}x`,
    amount: step.cost,
    currency: step.currency,
    tax: 0,
    fees: 0,
    total: step.cost,
    status: 'approved',
    ownershipRef: biz.id,
  });

  return {
    ok: true,
    receipt,
    state: {
      ...accrued,
      updatedAtMs: nowMs,
      rev: accrued.rev + 1,
      whiteCash:
        step.currency === 'whiteCash'
          ? roundMoney(accrued.whiteCash - step.cost)
          : accrued.whiteCash,
      be: step.currency === 'be' ? safeFloor(accrued.be - step.cost) : accrued.be,
      businesses: updated,
      receipts: pushReceipt(accrued, receipt),
      transactions: pushTx(
        accrued,
        {
          kind: 'business_upgrade',
          currency: step.currency,
          amount: -step.cost,
          docId: receipt.docId,
          label: `Started ${def.name} Lv.${step.fromLevel}→${step.toLevel} (${step.upgradeDurationMinutes}m)`,
        },
        nowMs,
        realTxId,
      ),
    },
  };
}

export function applyToggleBusinessOperational(
  state: EmpireState,
  businessId: string,
  nowMs: number,
): { ok: boolean; error?: string; state?: EmpireState } {
  const accrued = accrueEmpireState(state, nowMs);
  const idx = accrued.businesses.findIndex((b) => b.id === businessId);
  if (idx < 0) return { ok: false, error: 'Business not found.' };
  const target = accrued.businesses[idx];
  const updated = [...accrued.businesses];
  updated[idx] = {
    ...target,
    operational: !target.operational,
    lastProfitCalcAtMs: nowMs,
  };
  return {
    ok: true,
    state: {
      ...accrued,
      updatedAtMs: nowMs,
      rev: accrued.rev + 1,
      businesses: updated,
    },
  };
}

/**
 * Option A — Collect Eligible Business Profit as Black Cash (0 BE awarded for that collection)
 */
export function applyCollectBusinessProfitAsBlackCash(
  state: EmpireState,
  businessId: string,
  nowMs: number,
): { ok: boolean; error?: string; state?: EmpireState; collected?: number } {
  const accrued = accrueEmpireState(state, nowMs);
  const idx = accrued.businesses.findIndex((b) => b.id === businessId);
  if (idx < 0) return { ok: false, error: 'Business not found.' };
  const biz = accrued.businesses[idx];
  const def = findBusinessDef(biz.catalogId);
  if (!biz.operational) {
    return { ok: false, error: 'Suspended businesses cannot collect rewards.' };
  }
  if (biz.beCycleLockedAtMs) {
    return {
      ok: false,
      error: 'This collection cycle was committed to BE Currency. Claim BE after the 24-hour wait.',
    };
  }
  if (biz.uncollectedProfitBlackCash < 1) {
    return { ok: false, error: 'No eligible operating profit ready to collect yet.' };
  }

  const collected = roundMoney(biz.uncollectedProfitBlackCash);
  const updated = [...accrued.businesses];
  updated[idx] = {
    ...biz,
    uncollectedProfitBlackCash: 0,
    collectedBlackCashTotal: roundMoney(biz.collectedBlackCashTotal + collected),
  };

  return {
    ok: true,
    collected,
    state: {
      ...accrued,
      updatedAtMs: nowMs,
      rev: accrued.rev + 1,
      blackCash: roundMoney(accrued.blackCash + collected),
      businesses: updated,
      transactions: pushTx(
        accrued,
        {
          kind: 'business_profit_bc',
          currency: 'blackCash',
          amount: collected,
          label: `Collected ${def?.name || 'Business'} profit in Black Cash (0 BE)`,
        },
        nowMs,
      ),
    },
  };
}

/**
 * Option B (Step 1) — Choose BE Currency instead of Black Cash:
 * Forfeits current cycle Black Cash profit and starts 24-hour waiting period.
 */
export function applyChooseBusinessBeCycle(
  state: EmpireState,
  businessId: string,
  nowMs: number,
): { ok: boolean; error?: string; state?: EmpireState } {
  const accrued = accrueEmpireState(state, nowMs);
  const idx = accrued.businesses.findIndex((b) => b.id === businessId);
  if (idx < 0) return { ok: false, error: 'Business not found.' };
  const biz = accrued.businesses[idx];
  const def = findBusinessDef(biz.catalogId);
  if (!def) return { ok: false, error: 'Business definition missing.' };
  if (!biz.operational) {
    return { ok: false, error: 'Operational business required to initiate a 24h BE cycle.' };
  }
  if (biz.beCycleLockedAtMs) {
    return { ok: false, error: 'A 24h BE collection cycle is already active for this business.' };
  }
  const cooldownUntil = accrued.catalogBeCooldownUntilMs[def.id] || 0;
  const readyAt = Math.max(nowMs + BE_ECONOMY_CONFIG.BE_GENERATION_INTERVAL_MS, cooldownUntil);

  const updated = [...accrued.businesses];
  updated[idx] = {
    ...biz,
    uncollectedProfitBlackCash: 0, // [LOCKED] Black Cash not awarded when BE chosen for that collection
    beCycleLockedAtMs: nowMs,
    beCycleReadyAtMs: readyAt,
    pendingBeRewardAmount: def.beRewardPerCycle,
  };

  return {
    ok: true,
    state: {
      ...accrued,
      updatedAtMs: nowMs,
      rev: accrued.rev + 1,
      businesses: updated,
      transactions: pushTx(
        accrued,
        {
          kind: 'business_be_lock',
          currency: 'be',
          amount: 0,
          label: `Locked ${def.name} for BE ${def.beRewardPerCycle} (24h wait; BC forfeited)`,
        },
        nowMs,
      ),
      notifications: pushNotification(
        accrued,
        '24h BE Cycle Started',
        `${def.name} will release BE ${def.beRewardPerCycle} in 24 hours. Black Cash is paused during this cycle.`,
        nowMs,
        'businesses',
      ),
    },
  };
}

/**
 * Option B (Step 2) — Claim BE Currency after 24-hour wait completes.
 */
export function applyClaimBusinessBeReward(
  state: EmpireState,
  businessId: string,
  nowMs: number,
): { ok: boolean; error?: string; state?: EmpireState; beGained?: number } {
  const accrued = accrueEmpireState(state, nowMs);
  const idx = accrued.businesses.findIndex((b) => b.id === businessId);
  if (idx < 0) return { ok: false, error: 'Business not found.' };
  const biz = accrued.businesses[idx];
  const def = findBusinessDef(biz.catalogId);
  if (!biz.operational) return { ok: false, error: 'Suspended businesses cannot claim BE.' };
  const status = getBusinessBeCycleStatus(biz, nowMs);
  if (!status.locked || !status.ready) {
    return {
      ok: false,
      error: status.locked
        ? `BE claim unlocks in ${Math.ceil(status.remainingMs / 60000)}m.`
        : 'Select Option B (Collect BE Currency) first to begin the 24h cycle.',
    };
  }

  const reward = Math.max(1, biz.pendingBeRewardAmount || def?.beRewardPerCycle || 1);
  const updated = [...accrued.businesses];
  updated[idx] = {
    ...biz,
    beCycleLockedAtMs: null,
    beCycleReadyAtMs: null,
    pendingBeRewardAmount: 0,
    uncollectedProfitBlackCash: 0,
    lastProfitCalcAtMs: nowMs,
    lifetimeBeEarned: biz.lifetimeBeEarned + reward,
  };

  return {
    ok: true,
    beGained: reward,
    state: {
      ...accrued,
      updatedAtMs: nowMs,
      rev: accrued.rev + 1,
      be: safeFloor(accrued.be + reward),
      businesses: updated,
      transactions: pushTx(
        accrued,
        {
          kind: 'be_claim',
          currency: 'be',
          amount: reward,
          label: `Claimed BE ${reward} from ${def?.name || 'Business'}`,
        },
        nowMs,
      ),
    },
  };
}

export function applySellBusiness(
  state: EmpireState,
  businessId: string,
  nowMs: number,
): { ok: boolean; error?: string; state?: EmpireState; refund?: number } {
  const accrued = accrueEmpireState(state, nowMs);
  const idx = accrued.businesses.findIndex((b) => b.id === businessId);
  if (idx < 0) return { ok: false, error: 'Business not found.' };
  const biz = accrued.businesses[idx];
  const def = findBusinessDef(biz.catalogId);
  if (biz.pendingUpgrade) {
    return { ok: false, error: 'Cannot sell a business while an upgrade is underway.' };
  }
  const refund = Math.min(
    biz.purchasePriceWhiteCash - 1,
    Math.max(1, Math.floor(biz.purchasePriceWhiteCash * (def?.resaleRate || 0.65))),
  );
  // Anti-reset lock: record 24h BE cooldown for this business catalog if sold
  const prevLock = Math.max(
    accrued.catalogBeCooldownUntilMs[biz.catalogId] || 0,
    biz.beCycleReadyAtMs || nowMs + BE_ECONOMY_CONFIG.BE_GENERATION_INTERVAL_MS,
  );
  return {
    ok: true,
    refund,
    state: {
      ...accrued,
      updatedAtMs: nowMs,
      rev: accrued.rev + 1,
      whiteCash: roundMoney(accrued.whiteCash + refund),
      businesses: accrued.businesses.filter((b) => b.id !== businessId),
      catalogBeCooldownUntilMs: {
        ...accrued.catalogBeCooldownUntilMs,
        [biz.catalogId]: prevLock,
      },
      transactions: pushTx(
        accrued,
        {
          kind: 'business_sell',
          currency: 'whiteCash',
          amount: refund,
          label: `Sold ${def?.name || 'Business'} (${Math.round((def?.resaleRate || 0.65) * 100)}% liquidation)`,
        },
        nowMs,
      ),
    },
  };
}

export function applyBuyProperty(
  state: EmpireState,
  catalogId: string,
  nowMs: number,
  txId?: string,
  overrides?: EconomyAdminOverrides,
): { ok: boolean; error?: string; state?: EmpireState; receipt?: DigitalReceipt } {
  const accrued = accrueEmpireState(state, nowMs, overrides);
  const def = findPropertyDef(catalogId);
  if (!def) return { ok: false, error: 'Property not found.' };
  const mult = def.currency === 'be' ? 1 : (overrides?.propertyPriceMult ?? 1);
  const price = def.currency === 'be' ? def.purchasePrice : roundMoney(def.purchasePrice * mult);
  if (accrued[def.currency] < price) {
    return { ok: false, error: 'INSUFFICIENT BALANCE' };
  }

  const realTxId = txId || makeId('propbuy', nowMs);
  const propId = makeId('prop', nowMs);
  const docId = makeDocId(realTxId);
  const seed = Math.floor(Math.random() * 10_000) + 1;
  const hourBucket = Math.floor(nowMs / 3600_000);
  const instance: OwnedProperty = {
    id: propId,
    catalogId: def.id,
    purchasedAtMs: nowMs,
    purchaseCurrency: def.currency,
    purchasePrice: price,
    lastRentCalcAtMs: nowMs,
    occupied: true,
    tenantName: NPC_TENANTS[seed % NPC_TENANTS.length],
    occupancyCheckSeed: seed,
    pendingRentWhiteCash: 0,
    lifetimeRentWhiteCash: 0,
    lifetimeMaintenanceWhiteCash: 0,
    ownershipDocId: docId,
  };
  instance.occupied = computeNpcOccupancy(instance, def, hourBucket);
  if (!instance.occupied) instance.tenantName = null;

  const receipt = buildReceipt(accrued, realTxId, nowMs, {
    itemId: def.id,
    itemName: def.name,
    itemCategory: `Real Estate · ${def.category}`,
    itemDescription: `${def.district} — NPC Hourly Rent: WC ${def.hourlyRentWhiteCash}/h`,
    amount: price,
    currency: def.currency,
    total: price,
    status: 'approved',
    ownershipRef: propId,
    termsSummary: 'Real estate title deed. Earns White Cash strictly from occupied NPC leases.',
  });

  return {
    ok: true,
    receipt,
    state: {
      ...accrued,
      updatedAtMs: nowMs,
      rev: accrued.rev + 1,
      blackCash:
        def.currency === 'blackCash'
          ? roundMoney(accrued.blackCash - price)
          : accrued.blackCash,
      be: def.currency === 'be' ? safeFloor(accrued.be - price) : accrued.be,
      properties: [instance, ...accrued.properties],
      receipts: pushReceipt(accrued, receipt),
      transactions: pushTx(
        accrued,
        {
          kind: 'property_buy',
          currency: def.currency,
          amount: -price,
          docId,
          label: `Purchased ${def.name}`,
        },
        nowMs,
        realTxId,
      ),
    },
  };
}

export function applySellProperty(
  state: EmpireState,
  propertyId: string,
  nowMs: number,
): { ok: boolean; error?: string; state?: EmpireState; refund?: number } {
  const accrued = accrueEmpireState(state, nowMs);
  const prop = accrued.properties.find((p) => p.id === propertyId);
  if (!prop) return { ok: false, error: 'Property not found.' };
  const def = findPropertyDef(prop.catalogId);
  const rate = def?.resaleRate ?? 0.68;
  const refund = Math.min(prop.purchasePrice - 1, Math.max(1, Math.floor(prop.purchasePrice * rate)));
  const cur = prop.purchaseCurrency;
  return {
    ok: true,
    refund,
    state: {
      ...accrued,
      updatedAtMs: nowMs,
      rev: accrued.rev + 1,
      [cur]: cur === 'be' ? safeFloor(accrued.be + refund) : roundMoney(accrued[cur] + refund),
      properties: accrued.properties.filter((p) => p.id !== propertyId),
      transactions: pushTx(
        accrued,
        {
          kind: 'property_sell',
          currency: cur,
          amount: refund,
          label: `Sold ${def?.name || 'Property'} (${Math.round(rate * 100)}% resale)`,
        },
        nowMs,
      ),
    },
  };
}

export function applyClaimPropertyRent(
  state: EmpireState,
  propertyId: string | 'all',
  nowMs: number,
): { ok: boolean; error?: string; state?: EmpireState; rentGained?: number } {
  const accrued = accrueEmpireState(state, nowMs);
  let rentGained = 0;
  const nextProperties = accrued.properties.map((p) => {
    if (propertyId !== 'all' && p.id !== propertyId) return p;
    if (p.pendingRentWhiteCash <= 0) return p;
    rentGained = roundMoney(rentGained + p.pendingRentWhiteCash);
    return { ...p, pendingRentWhiteCash: 0 };
  });
  if (rentGained <= 0) return { ok: false, error: 'No NPC rent ready to collect yet.' };
  return {
    ok: true,
    rentGained,
    state: {
      ...accrued,
      updatedAtMs: nowMs,
      rev: accrued.rev + 1,
      whiteCash: roundMoney(accrued.whiteCash + rentGained),
      properties: nextProperties,
      transactions: pushTx(
        accrued,
        {
          kind: 'property_rent',
          currency: 'whiteCash',
          amount: rentGained,
          label: 'Collected hourly NPC property rent',
        },
        nowMs,
      ),
    },
  };
}

export function applyBankDeposit(
  state: EmpireState,
  amount: number,
  nowMs: number,
): { ok: boolean; error?: string; state?: EmpireState } {
  const accrued = accrueEmpireState(state, nowMs);
  const clean = roundMoney(Math.max(0, amount));
  if (clean < 1) return { ok: false, error: 'Minimum deposit is WC 1.' };
  if (accrued.whiteCash < clean) return { ok: false, error: 'Insufficient White Cash.' };
  if (accrued.bank.principalWhiteCash + clean > BE_ECONOMY_CONFIG.BANK_DEPOSIT_CAP) {
    return { ok: false, error: `Deposit exceeds bank cap of WC ${BE_ECONOMY_CONFIG.BANK_DEPOSIT_CAP.toLocaleString()}.` };
  }
  return {
    ok: true,
    state: {
      ...accrued,
      updatedAtMs: nowMs,
      rev: accrued.rev + 1,
      whiteCash: roundMoney(accrued.whiteCash - clean),
      bank: {
        ...accrued.bank,
        principalWhiteCash: roundMoney(accrued.bank.principalWhiteCash + clean),
        totalDepositedWhiteCash: roundMoney(accrued.bank.totalDepositedWhiteCash + clean),
        lastInterestCalcAtMs:
          accrued.bank.principalWhiteCash <= 0
            ? Math.max(nowMs, accrued.bank.lastInterestCalcAtMs)
            : accrued.bank.lastInterestCalcAtMs,
      },
      transactions: pushTx(
        accrued,
        {
          kind: 'bank_deposit',
          currency: 'whiteCash',
          amount: -clean,
          label: 'Deposited principal to Business Empire Bank',
        },
        nowMs,
      ),
    },
  };
}

export function applyBankWithdraw(
  state: EmpireState,
  amount: number,
  nowMs: number,
): { ok: boolean; error?: string; state?: EmpireState } {
  const accrued = accrueEmpireState(state, nowMs);
  const clean = roundMoney(Math.max(0, amount));
  if (clean < 1) return { ok: false, error: 'Minimum withdrawal is WC 1.' };
  if (accrued.bank.principalWhiteCash < clean) {
    return { ok: false, error: 'Insufficient deposited principal.' };
  }
  const tax = roundMoney(clean * BE_ECONOMY_CONFIG.BANK_WITHDRAWAL_TAX_RATE);
  const net = roundMoney(clean - tax);
  return {
    ok: true,
    state: {
      ...accrued,
      updatedAtMs: nowMs,
      rev: accrued.rev + 1,
      whiteCash: roundMoney(accrued.whiteCash + net),
      bank: {
        ...accrued.bank,
        principalWhiteCash: roundMoney(accrued.bank.principalWhiteCash - clean),
        totalWithdrawnWhiteCash: roundMoney(accrued.bank.totalWithdrawnWhiteCash + net),
      },
      transactions: pushTx(
        accrued,
        {
          kind: 'bank_withdraw',
          currency: 'whiteCash',
          amount: net,
          label: 'Withdrew principal from Business Empire Bank',
        },
        nowMs,
      ),
    },
  };
}

export function applyBankClaimInterest(
  state: EmpireState,
  nowMs: number,
): { ok: boolean; error?: string; state?: EmpireState; interest?: number } {
  const accrued = accrueEmpireState(state, nowMs);
  const interest = accrued.bank.accruedInterestWhiteCash;
  if (interest <= 0) return { ok: false, error: 'No simple interest accrued yet.' };
  return {
    ok: true,
    interest,
    state: {
      ...accrued,
      updatedAtMs: nowMs,
      rev: accrued.rev + 1,
      whiteCash: roundMoney(accrued.whiteCash + interest),
      bank: { ...accrued.bank, accruedInterestWhiteCash: 0 },
      transactions: pushTx(
        accrued,
        {
          kind: 'bank_interest',
          currency: 'whiteCash',
          amount: interest,
          label: 'Claimed simple bank interest',
        },
        nowMs,
      ),
    },
  };
}

export function applyBankUpgrade(
  state: EmpireState,
  nowMs: number,
  txId?: string,
): { ok: boolean; error?: string; state?: EmpireState; receipt?: DigitalReceipt } {
  const accrued = accrueEmpireState(state, nowMs);
  const nextLevel = accrued.bank.upgradeLevel + 1;
  const tier = BANK_UPGRADE_TIERS[nextLevel];
  if (!tier) return { ok: false, error: 'Bank is already at maximum tier.' };
  if (accrued.be < tier.beCost) return { ok: false, error: 'INSUFFICIENT BALANCE' };

  const realTxId = txId || makeId('bnkupg', nowMs);
  const receipt = buildReceipt(accrued, realTxId, nowMs, {
    itemId: `bank_tier_${nextLevel}`,
    itemName: `Bank Tier: ${tier.label}`,
    itemCategory: 'Banking Charter Upgrade',
    itemDescription: `${(tier.hourlyRate * 100).toFixed(2)}%/hr simple interest rate on principal`,
    amount: tier.beCost,
    currency: 'be',
    total: tier.beCost,
    status: 'approved',
    ownershipRef: `bank_tier_${nextLevel}`,
  });

  return {
    ok: true,
    receipt,
    state: {
      ...accrued,
      updatedAtMs: nowMs,
      rev: accrued.rev + 1,
      be: safeFloor(accrued.be - tier.beCost),
      bank: { ...accrued.bank, upgradeLevel: nextLevel },
      receipts: pushReceipt(accrued, receipt),
      transactions: pushTx(
        accrued,
        {
          kind: 'bank_upgrade',
          currency: 'be',
          amount: -tier.beCost,
          docId: receipt.docId,
          label: `Upgraded Bank to ${tier.label} (${(tier.hourlyRate * 100).toFixed(2)}%/hr)`,
        },
        nowMs,
        realTxId,
      ),
    },
  };
}

export function applyMarketTrade(
  state: EmpireState,
  symbol: string,
  side: 'buy' | 'sell',
  quantity: number,
  nowMs: number,
  txId?: string,
  overrides?: EconomyAdminOverrides,
): {
  ok: boolean;
  error?: string;
  state?: EmpireState;
  total?: number;
  fee?: number;
  returnedBlackCash?: number;
  profitWhiteCash?: number;
  receipt?: DigitalReceipt;
} {
  const accrued = accrueEmpireState(state, nowMs);
  const def = findMarketAssetDef(symbol);
  if (!def) return { ok: false, error: 'Market asset not found.' };
  const cleanQty = def.kind === 'crypto' ? roundMoney(Math.max(0, quantity)) : safeFloor(quantity);
  if (cleanQty <= 0) return { ok: false, error: 'Enter a valid quantity.' };

  const quote = getMarketQuote(def, nowMs, '24h', overrides);
  const price = quote.price;
  const realTxId = txId || makeId('mkt', nowMs);

  // ================= CRYPTO MARKET (BLACK CASH PRINCIPAL + WC PROFIT SETTLEMENT) =================
  if (def.kind === 'crypto') {
    const feeRate = overrides?.cryptoFeeRate ?? BE_ECONOMY_CONFIG.CRYPTO_TRADING_FEE_RATE;
    const currentHoldings = { ...accrued.crypto };
    const existing = currentHoldings[symbol] || {
      symbol,
      quantity: 0,
      avgCostWhiteCash: 0,
      avgCostBlackCash: 0,
      realizedPnlWhiteCash: 0,
      realizedPnlBlackCash: 0,
    };
    const avgCostBC = existing.avgCostBlackCash ?? existing.avgCostWhiteCash ?? 0;

    if (side === 'buy') {
      const principalBC = roundMoney(price * cleanQty);
      const feeBC = roundMoney(principalBC * feeRate);
      const totalDebitBC = roundMoney(principalBC + feeBC);
      if (accrued.blackCash < totalDebitBC) return { ok: false, error: 'INSUFFICIENT BALANCE' };

      const newQty = roundMoney(existing.quantity + cleanQty);
      const newAvgBC = roundMoney((avgCostBC * existing.quantity + principalBC) / newQty);
      currentHoldings[symbol] = {
        ...existing,
        quantity: newQty,
        avgCostBlackCash: newAvgBC,
        avgCostWhiteCash: newAvgBC,
      };

      const receipt = buildReceipt(accrued, realTxId, nowMs, {
        itemId: def.symbol,
        itemName: `Buy ${cleanQty} ${def.symbol} (${def.name})`,
        itemCategory: 'Crypto Market Order',
        itemDescription: `Executed @ BC ${price.toFixed(2)} + ${Math.round(feeRate * 1000) / 10}% trading fee`,
        amount: principalBC,
        fees: feeBC,
        currency: 'blackCash',
        total: totalDebitBC,
        status: 'approved',
        ownershipRef: `${def.symbol}_${realTxId}`,
        termsSummary:
          'Crypto order settled in Black Cash. Profitable sales return principal in BC and net gain in White Cash.',
      });

      return {
        ok: true,
        total: totalDebitBC,
        fee: feeBC,
        receipt,
        state: {
          ...accrued,
          updatedAtMs: nowMs,
          rev: accrued.rev + 1,
          blackCash: roundMoney(accrued.blackCash - totalDebitBC),
          crypto: currentHoldings,
          receipts: pushReceipt(accrued, receipt),
          transactions: pushTx(
            accrued,
            {
              kind: 'crypto_buy',
              currency: 'blackCash',
              amount: -totalDebitBC,
              docId: receipt.docId,
              label: `Bought ${cleanQty} ${symbol} @ BC ${price.toFixed(2)} (Fee BC ${feeBC.toFixed(2)})`,
            },
            nowMs,
            realTxId,
          ),
        },
      };
    }

    // Crypto SELL:
    // Profit -> Return original BC principal + net profit converted to WC
    // Loss / Break-Even -> Return reduced/equal net BC sale value (0 WC)
    if (existing.quantity < cleanQty) {
      return { ok: false, error: `Insufficient ${symbol} holdings.` };
    }
    const grossSaleBC = roundMoney(price * cleanQty);
    const feeBC = roundMoney(grossSaleBC * feeRate);
    const netSaleBC = roundMoney(Math.max(0, grossSaleBC - feeBC));
    const originalInvestmentBC = roundMoney(avgCostBC * cleanQty);
    const isProfit = netSaleBC > originalInvestmentBC;

    const profitBC = isProfit ? roundMoney(netSaleBC - originalInvestmentBC) : 0;
    const profitWC = isProfit
      ? roundMoney(profitBC * BE_ECONOMY_CONFIG.CRYPTO_PROFIT_WC_RATIO)
      : 0;
    const returnedBC = isProfit ? originalInvestmentBC : netSaleBC;
    const realizedLossBC = isProfit ? 0 : roundMoney(netSaleBC - originalInvestmentBC);

    const remainingQty = roundMoney(existing.quantity - cleanQty);
    if (remainingQty <= 0) {
      delete currentHoldings[symbol];
    } else {
      currentHoldings[symbol] = {
        ...existing,
        quantity: remainingQty,
        realizedPnlWhiteCash: roundMoney(existing.realizedPnlWhiteCash + profitWC),
        realizedPnlBlackCash: roundMoney((existing.realizedPnlBlackCash ?? 0) + realizedLossBC),
      };
    }

    const settlementLabel = isProfit
      ? `Sold ${cleanQty} ${symbol} @ BC ${price.toFixed(2)} · Returned BC ${returnedBC.toLocaleString()} + Profit WC ${profitWC.toLocaleString()}`
      : `Sold ${cleanQty} ${symbol} @ BC ${price.toFixed(2)} · Settled BC ${returnedBC.toLocaleString()} (${realizedLossBC >= 0 ? 'Break-even' : `Loss BC ${Math.abs(realizedLossBC).toLocaleString()}`})`;

    const receipt = buildReceipt(accrued, realTxId, nowMs, {
      itemId: def.symbol,
      itemName: `Sell ${cleanQty} ${def.symbol} (${def.name})`,
      itemCategory: 'Crypto Market Settlement',
      itemDescription: settlementLabel,
      amount: grossSaleBC,
      fees: feeBC,
      currency: 'blackCash',
      total: returnedBC,
      status: 'approved',
      ownershipRef: `${def.symbol}_${realTxId}`,
      termsSummary: isProfit
        ? `Original BC ${returnedBC.toLocaleString()} returned + net profit WC ${profitWC.toLocaleString()} credited.`
        : 'Sale settled strictly in Black Cash with zero White Cash profit.',
    });

    let nextTxs = pushTx(
      accrued,
      {
        kind: 'crypto_sell',
        currency: 'blackCash',
        amount: returnedBC,
        docId: receipt.docId,
        label: settlementLabel,
      },
      nowMs,
      realTxId,
    );
    if (profitWC > 0) {
      const profitTx: EmpireTransaction = {
        id: `${realTxId}_wc`,
        tsMs: nowMs,
        kind: 'crypto_sell',
        currency: 'whiteCash',
        amount: profitWC,
        docId: receipt.docId,
        label: `Crypto profit payout (${cleanQty} ${symbol})`,
      };
      nextTxs = [profitTx, ...nextTxs].slice(0, BE_ECONOMY_CONFIG.MAX_TX_LOG_ENTRIES);
    }

    return {
      ok: true,
      total: netSaleBC,
      fee: feeBC,
      returnedBlackCash: returnedBC,
      profitWhiteCash: profitWC,
      receipt,
      state: {
        ...accrued,
        updatedAtMs: nowMs,
        rev: accrued.rev + 1,
        blackCash: roundMoney(accrued.blackCash + returnedBC),
        whiteCash: roundMoney(accrued.whiteCash + profitWC),
        crypto: currentHoldings,
        receipts: pushReceipt(accrued, receipt),
        transactions: nextTxs,
      },
    };
  }

  // ================= STOCK MARKET (WHITE CASH EQUITIES + BROKERAGE FEE) =================
  const stockFeeRate = overrides?.stockFeeRate ?? BE_ECONOMY_CONFIG.STOCK_TRADING_FEE_RATE;
  const grossTotalWC = roundMoney(price * cleanQty);
  const feeWC = roundMoney(grossTotalWC * stockFeeRate);
  const currentHoldings = { ...accrued.stocks };
  const existing = currentHoldings[symbol] || {
    symbol,
    quantity: 0,
    avgCostWhiteCash: 0,
    realizedPnlWhiteCash: 0,
  };

  if (side === 'buy') {
    const totalDebitWC = roundMoney(grossTotalWC + feeWC);
    if (accrued.whiteCash < totalDebitWC) return { ok: false, error: 'INSUFFICIENT BALANCE' };
    const newQty = roundMoney(existing.quantity + cleanQty);
    const newAvg = roundMoney((existing.avgCostWhiteCash * existing.quantity + grossTotalWC) / newQty);
    currentHoldings[symbol] = { ...existing, quantity: newQty, avgCostWhiteCash: newAvg };

    const receipt = buildReceipt(accrued, realTxId, nowMs, {
      itemId: def.symbol,
      itemName: `Buy ${cleanQty} ${def.symbol} (${def.name})`,
      itemCategory: 'Stock Market Order',
      itemDescription: `Equity buy @ WC ${price.toFixed(2)}/share + WC ${feeWC.toFixed(2)} fee`,
      amount: grossTotalWC,
      fees: feeWC,
      currency: 'whiteCash',
      total: totalDebitWC,
      status: 'approved',
      ownershipRef: `${def.symbol}_${realTxId}`,
    });

    return {
      ok: true,
      total: totalDebitWC,
      fee: feeWC,
      receipt,
      state: {
        ...accrued,
        updatedAtMs: nowMs,
        rev: accrued.rev + 1,
        whiteCash: roundMoney(accrued.whiteCash - totalDebitWC),
        stocks: currentHoldings,
        receipts: pushReceipt(accrued, receipt),
        transactions: pushTx(
          accrued,
          {
            kind: 'stock_buy',
            currency: 'whiteCash',
            amount: -totalDebitWC,
            docId: receipt.docId,
            label: `Bought ${cleanQty} ${symbol} @ WC ${price.toFixed(2)} (Fee WC ${feeWC.toFixed(2)})`,
          },
          nowMs,
          realTxId,
        ),
      },
    };
  }

  if (existing.quantity < cleanQty) {
    return { ok: false, error: `Insufficient ${symbol} holdings.` };
  }
  const netProceedsWC = roundMoney(Math.max(0, grossTotalWC - feeWC));
  const realized = roundMoney(netProceedsWC - existing.avgCostWhiteCash * cleanQty);
  const remainingQty = roundMoney(existing.quantity - cleanQty);
  if (remainingQty <= 0) {
    delete currentHoldings[symbol];
  } else {
    currentHoldings[symbol] = {
      ...existing,
      quantity: remainingQty,
      realizedPnlWhiteCash: roundMoney(existing.realizedPnlWhiteCash + realized),
    };
  }

  const receipt = buildReceipt(accrued, realTxId, nowMs, {
    itemId: def.symbol,
    itemName: `Sell ${cleanQty} ${def.symbol} (${def.name})`,
    itemCategory: 'Stock Market Order',
    itemDescription: `Equity sale @ WC ${price.toFixed(2)}/share · P&L ${realized >= 0 ? '+' : ''}WC ${realized.toFixed(2)}`,
    amount: grossTotalWC,
    fees: feeWC,
    currency: 'whiteCash',
    total: netProceedsWC,
    status: 'approved',
    ownershipRef: `${def.symbol}_${realTxId}`,
  });

  return {
    ok: true,
    total: netProceedsWC,
    fee: feeWC,
    receipt,
    state: {
      ...accrued,
      updatedAtMs: nowMs,
      rev: accrued.rev + 1,
      whiteCash: roundMoney(accrued.whiteCash + netProceedsWC),
      stocks: currentHoldings,
      receipts: pushReceipt(accrued, receipt),
      transactions: pushTx(
        accrued,
        {
          kind: 'stock_sell',
          currency: 'whiteCash',
          amount: netProceedsWC,
          docId: receipt.docId,
          label: `Sold ${cleanQty} ${symbol} @ WC ${price.toFixed(2)} (${realized >= 0 ? '+' : ''}${realized.toFixed(0)} P&L)`,
        },
        nowMs,
        realTxId,
      ),
    },
  };
}

export function applyBuyVehicle(
  state: EmpireState,
  catalogId: string,
  nowMs: number,
  txId?: string,
): { ok: boolean; error?: string; state?: EmpireState; receipt?: DigitalReceipt } {
  const accrued = accrueEmpireState(state, nowMs);
  const def = findVehicleDef(catalogId);
  if (!def) return { ok: false, error: 'Vehicle not found.' };
  if (accrued[def.currency] < def.purchasePrice) {
    return { ok: false, error: 'INSUFFICIENT BALANCE' };
  }

  const realTxId = txId || makeId('vehbuy', nowMs);
  const vehId = makeId('veh', nowMs);
  const docId = makeDocId(realTxId);

  const receipt = buildReceipt(accrued, realTxId, nowMs, {
    itemId: def.id,
    itemName: def.name,
    itemCategory: `Vehicle · ${def.category}`,
    itemDescription: `${def.brand} — ${def.specs}`,
    amount: def.purchasePrice,
    currency: def.currency,
    total: def.purchasePrice,
    status: 'approved',
    ownershipRef: vehId,
    termsSummary: 'Vehicle Certificate of Title. Resale returns a depreciated fraction in purchase currency.',
  });

  return {
    ok: true,
    receipt,
    state: {
      ...accrued,
      updatedAtMs: nowMs,
      rev: accrued.rev + 1,
      [def.currency]:
        def.currency === 'be'
          ? safeFloor(accrued.be - def.purchasePrice)
          : roundMoney(accrued[def.currency] - def.purchasePrice),
      vehicles: [
        {
          id: vehId,
          catalogId: def.id,
          purchasedAtMs: nowMs,
          purchaseCurrency: def.currency,
          purchasePrice: def.purchasePrice,
          conditionPct: 100,
          ownershipDocId: docId,
        },
        ...accrued.vehicles,
      ],
      receipts: pushReceipt(accrued, receipt),
      transactions: pushTx(
        accrued,
        {
          kind: 'vehicle_buy',
          currency: def.currency,
          amount: -def.purchasePrice,
          docId,
          label: `Purchased ${def.name}`,
        },
        nowMs,
        realTxId,
      ),
    },
  };
}

export function applySellVehicle(
  state: EmpireState,
  vehicleId: string,
  nowMs: number,
): { ok: boolean; error?: string; state?: EmpireState; refund?: number } {
  const accrued = accrueEmpireState(state, nowMs);
  const idx = accrued.vehicles.findIndex((v) => v.id === vehicleId);
  if (idx < 0) return { ok: false, error: 'Vehicle not found.' };
  const owned = accrued.vehicles[idx];
  const def = findVehicleDef(owned.catalogId);
  const baseRate = def ? Math.min(0.9, def.resaleRate) : 0.6;
  const ageDays = Math.max(0, (nowMs - owned.purchasedAtMs) / (24 * 3600_000));
  const agePenalty = Math.min(0.15, ageDays * 0.004);
  const effectiveRate = Math.max(0.35, baseRate - agePenalty);
  const refund = Math.min(
    Math.max(1, owned.purchasePrice - 1),
    Math.max(1, Math.floor(owned.purchasePrice * effectiveRate)),
  );
  const cur = owned.purchaseCurrency;
  return {
    ok: true,
    refund,
    state: {
      ...accrued,
      updatedAtMs: nowMs,
      rev: accrued.rev + 1,
      [cur]: cur === 'be' ? safeFloor(accrued.be + refund) : roundMoney(accrued[cur] + refund),
      vehicles: accrued.vehicles.filter((v) => v.id !== vehicleId),
      transactions: pushTx(
        accrued,
        {
          kind: 'vehicle_sell',
          currency: cur,
          amount: refund,
          label: `Sold ${def?.name || 'Vehicle'} (${Math.round(effectiveRate * 100)}% resale)`,
        },
        nowMs,
      ),
    },
  };
}

export function applyBuySimPackage(
  state: EmpireState,
  packageId: string,
  nowMs: number,
  txId?: string,
): { ok: boolean; error?: string; state?: EmpireState; receipt?: DigitalReceipt } {
  const accrued = accrueEmpireState(state, nowMs);
  const pkg = findSimPackageDef(packageId);
  if (!pkg) return { ok: false, error: 'SIM package not found.' };
  if (accrued[pkg.currency] < pkg.price) {
    return { ok: false, error: 'INSUFFICIENT BALANCE' };
  }

  const realTxId = txId || makeId('simbuy', nowMs);
  const docId = makeDocId(realTxId);
  const activeSim: ActiveSimState = {
    packageId: pkg.id,
    name: pkg.name,
    tier: pkg.tier,
    purchasedAtMs: nowMs,
    expiresAtMs: nowMs + pkg.durationHours * 3600_000,
    messagesRemaining: pkg.messageQuota,
    messagesTotal: pkg.messageQuota,
    tradesRemaining: pkg.tradeQuota,
    tradesTotal: pkg.tradeQuota,
    ownershipDocId: docId,
  };

  const receipt = buildReceipt(accrued, realTxId, nowMs, {
    itemId: pkg.id,
    itemName: pkg.name,
    itemCategory: `Telecom · ${pkg.tier.toUpperCase()} SIM`,
    itemDescription: `${pkg.durationHours}h · ${pkg.messageQuota} messages · ${pkg.tradeQuota} P2P transfers`,
    amount: pkg.price,
    currency: pkg.currency,
    total: pkg.price,
    status: 'approved',
    ownershipRef: docId,
  });

  return {
    ok: true,
    receipt,
    state: {
      ...accrued,
      updatedAtMs: nowMs,
      rev: accrued.rev + 1,
      [pkg.currency]:
        pkg.currency === 'be'
          ? safeFloor(accrued.be - pkg.price)
          : roundMoney(accrued[pkg.currency] - pkg.price),
      activeSim,
      receipts: pushReceipt(accrued, receipt),
      transactions: pushTx(
        accrued,
        {
          kind: 'sim_buy',
          currency: pkg.currency,
          amount: -pkg.price,
          docId,
          label: `Activated SIM: ${pkg.name}`,
        },
        nowMs,
        realTxId,
      ),
      notifications: pushNotification(
        accrued,
        'SIM Activated',
        `${pkg.name} active with ${pkg.messageQuota} messages and ${pkg.tradeQuota} P2P trade slots.`,
        nowMs,
        'sim',
      ),
    },
  };
}

export function applyBuyOrEquipTheme(
  state: EmpireState,
  themeId: string,
  nowMs: number,
  txId?: string,
): { ok: boolean; error?: string; state?: EmpireState; receipt?: DigitalReceipt } {
  const def = PREMIUM_THEMES.find((t) => t.id === themeId);
  if (!def) return { ok: false, error: 'Theme not found.' };
  if (state.ownedThemes.includes(themeId)) {
    return {
      ok: true,
      state: { ...state, activeThemeId: themeId, updatedAtMs: nowMs },
    };
  }
  if (state.be < def.beCost) return { ok: false, error: 'INSUFFICIENT BALANCE' };
  const realTxId = txId || makeId('thm', nowMs);
  const receipt = buildReceipt(state, realTxId, nowMs, {
    itemId: def.id,
    itemName: `${def.name} Phone Theme`,
    itemCategory: 'Premium Customization',
    itemDescription: def.previewNote,
    amount: def.beCost,
    currency: 'be',
    total: def.beCost,
    status: 'approved',
    ownershipRef: def.id,
  });
  return {
    ok: true,
    receipt,
    state: {
      ...state,
      updatedAtMs: nowMs,
      rev: state.rev + 1,
      be: safeFloor(state.be - def.beCost),
      ownedThemes: [...state.ownedThemes, themeId],
      activeThemeId: themeId,
      receipts: pushReceipt(state, receipt),
      transactions: pushTx(
        state,
        {
          kind: 'theme_buy',
          currency: 'be',
          amount: -def.beCost,
          docId: receipt.docId,
          label: `Unlocked phone theme: ${def.name}`,
        },
        nowMs,
        realTxId,
      ),
    },
  };
}

export function applyLocalP2pValidation(
  state: EmpireState,
  currency: 'blackCash' | 'whiteCash',
  amount: number,
  nowMs: number,
): { ok: boolean; error?: string } {
  const sim = getSimStatus(state.activeSim, nowMs);
  if (!sim.active) return { ok: false, error: 'An active SIM package is required for P2P transfers.' };
  if (!sim.canTrade) return { ok: false, error: 'Your SIM trade quota is exhausted. Renew or upgrade.' };
  const clean = roundMoney(Math.max(0, amount));
  if (clean < 1) return { ok: false, error: 'Minimum transfer amount is 1.' };
  if (state[currency] < clean) {
    return {
      ok: false,
      error: `Insufficient ${currency === 'blackCash' ? 'Black Cash' : 'White Cash'}. (Trade quota not consumed.)`,
    };
  }
  return { ok: true };
}

export function applySubmitErrorReport(
  state: EmpireState,
  category: ErrorReportEntry['category'],
  message: string,
  context: string | undefined,
  nowMs: number,
): EmpireState {
  const clean = message.trim().slice(0, 400);
  if (!clean) return state;
  const entry: ErrorReportEntry = {
    id: makeId('err', nowMs),
    tsMs: nowMs,
    category,
    message: clean,
    context: context?.slice(0, 200),
    status: 'open',
  };
  return {
    ...state,
    updatedAtMs: nowMs,
    errorReports: [entry, ...(state.errorReports || [])].slice(0, 40),
    notifications: pushNotification(
      state,
      'Report Recorded',
      'Your issue report has been logged for review.',
      nowMs,
      'support',
    ),
  };
}

export function computeEmpireAchievements(state: EmpireState, nowMs: number) {
  const netWorth = computeNetWorthWhiteCash(state, nowMs);
  const maxBizLevel = state.businesses.reduce((m, b) => Math.max(m, b.level), 0);
  return [
    {
      id: 'first_biz',
      title: 'First Commercial Deed',
      desc: 'Acquire your first business with White Cash.',
      done: state.businesses.length >= 1,
    },
    {
      id: 'diversified_3',
      title: 'Portfolio Operator',
      desc: 'Own at least 3 businesses simultaneously.',
      done: state.businesses.length >= 3,
    },
    {
      id: 'first_be',
      title: 'BE Earner',
      desc: 'Earn or hold BE currency via 24h cycles.',
      done: state.be >= 1 || state.businesses.some((b) => b.lifetimeBeEarned >= 1),
    },
    {
      id: 'landlord',
      title: 'Urban Landlord',
      desc: 'Collect NPC rent from rental properties.',
      done: state.properties.some((p) => p.lifetimeRentWhiteCash > 0),
    },
    {
      id: 'lv5_expansion',
      title: 'Corporate Expansion',
      desc: 'Upgrade any business to Level 5 using BE.',
      done: maxBizLevel >= 5,
    },
    {
      id: 'million_net',
      title: 'Millionaire Valuation',
      desc: 'Reach WC 1,000,000 total net worth.',
      done: netWorth >= 1_000_000,
    },
  ];
}
