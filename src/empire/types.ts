import type { BusinessExpenseBreakdown, CurrencyCode } from './config';
export type { BusinessExpenseBreakdown, CurrencyCode };

export type EmpireSectionId =
  | 'home'
  | 'wallet'
  | 'exchange'
  | 'businesses'
  | 'properties'
  | 'bank'
  | 'stocks'
  | 'crypto'
  | 'dealership'
  | 'garage'
  | 'phone'
  | 'purchase_history'
  | 'documents'
  | 'leaderboard'
  | 'profile'
  | 'notifications'
  | 'settings'
  | 'whats_new'
  | 'support';

export type PhoneAppId =
  | 'home'
  | 'wallet'
  | 'exchange'
  | 'bank'
  | 'stocks'
  | 'crypto'
  | 'businesses'
  | 'properties'
  | 'dealership'
  | 'garage'
  | 'messages'
  | 'contacts'
  | 'sim'
  | 'purchase_history'
  | 'documents'
  | 'profile'
  | 'leaderboard'
  | 'notifications'
  | 'settings'
  | 'whats_new'
  | 'support';

export interface UpgradeHistoryEntry {
  fromLevel: number;
  toLevel: number;
  currency: 'whiteCash' | 'be';
  cost: number;
  startedAtMs: number;
  completedAtMs: number;
}

export interface PendingBusinessUpgrade {
  fromLevel: number;
  targetLevel: number;
  currency: 'whiteCash' | 'be';
  cost: number;
  startedAtMs: number;
  completesAtMs: number;
}

export interface OwnedBusiness {
  id: string;
  catalogId: string;
  level: number; // Level 1..10
  operational: boolean;
  purchasedAtMs: number;
  purchasePriceWhiteCash: number;
  lastProfitCalcAtMs: number;
  // Operating time accrued at current level (used for eligibility timer)
  operatingMsAtCurrentLevel: number;
  // Manual Profit Collection: Option A (Black Cash) vs Option B (BE after 24h wait)
  uncollectedProfitBlackCash: number;
  collectedBlackCashTotal: number;
  // Option B: 24h BE cycle state (null = normal profit accrual, active = locked for BE instead of BC)
  beCycleLockedAtMs: number | null;
  beCycleReadyAtMs: number | null;
  pendingBeRewardAmount: number;
  lifetimeBeEarned: number;
  // Lifetime accounting (in operating unit breakdown)
  lifetimeGrossRevenue: number;
  lifetimeOperatingExpenses: number;
  lifetimeTaxesAndFees: number;
  lifetimeNetProfit: number;
  // Time-based upgrade state
  pendingUpgrade: PendingBusinessUpgrade | null;
  upgradeHistory: UpgradeHistoryEntry[];
  ownershipDocId: string;
}

export interface OwnedProperty {
  id: string;
  catalogId: string;
  purchasedAtMs: number;
  purchaseCurrency: 'blackCash' | 'be';
  purchasePrice: number;
  lastRentCalcAtMs: number;
  occupied: boolean;
  tenantName: string | null;
  occupancyCheckSeed: number;
  pendingRentWhiteCash: number;
  lifetimeRentWhiteCash: number;
  lifetimeMaintenanceWhiteCash: number;
  ownershipDocId: string;
}

export interface OwnedVehicle {
  id: string;
  catalogId: string;
  purchasedAtMs: number;
  purchaseCurrency: CurrencyCode;
  purchasePrice: number;
  conditionPct: number;
  ownershipDocId: string;
}

export interface BankAccountState {
  principalWhiteCash: number;
  accruedInterestWhiteCash: number; // Simple interest only — never compounds
  upgradeLevel: number;
  lastInterestCalcAtMs: number;
  lifetimeInterestWhiteCash: number;
  totalDepositedWhiteCash: number;
  totalWithdrawnWhiteCash: number;
}

export interface MarketHolding {
  symbol: string;
  quantity: number;
  avgCostWhiteCash: number;
  avgCostBlackCash?: number;
  realizedPnlWhiteCash: number;
  realizedPnlBlackCash?: number;
}

export interface ActiveSimState {
  packageId: string;
  name: string;
  tier: 'basic' | 'premium';
  purchasedAtMs: number;
  expiresAtMs: number;
  messagesRemaining: number;
  messagesTotal: number;
  tradesRemaining: number;
  tradesTotal: number;
  ownershipDocId: string;
}

export interface DigitalReceipt {
  docId: string;
  txId: string;
  buyerUid: string;
  buyerName: string;
  itemId: string;
  itemName: string;
  itemCategory: string;
  itemDescription: string;
  amount: number;
  currency: CurrencyCode;
  tax: number;
  fees: number;
  discount: number;
  total: number;
  tsMs: number;
  status: 'approved' | 'failed';
  failureReason?: string;
  ownershipRef?: string;
  termsSummary: string;
  signatureStatus: 'signed_in_game' | 'cancelled' | 'declined';
}

export interface EmpireTransaction {
  id: string;
  tsMs: number;
  kind:
    | 'convert'
    | 'business_buy'
    | 'business_sell'
    | 'business_upgrade'
    | 'business_profit_bc'
    | 'business_be_lock'
    | 'be_claim'
    | 'property_buy'
    | 'property_sell'
    | 'property_rent'
    | 'bank_deposit'
    | 'bank_withdraw'
    | 'bank_interest'
    | 'bank_upgrade'
    | 'stock_buy'
    | 'stock_sell'
    | 'crypto_buy'
    | 'crypto_sell'
    | 'vehicle_buy'
    | 'vehicle_sell'
    | 'sim_buy'
    | 'p2p_send'
    | 'p2p_receive'
    | 'theme_buy';
  currency: CurrencyCode;
  amount: number;
  label: string;
  docId?: string;
  counterparty?: string;
}

export interface EmpireNotification {
  id: string;
  tsMs: number;
  title: string;
  body: string;
  read: boolean;
  app?: PhoneAppId;
}

export interface ContactEntry {
  uid: string;
  username: string;
  note?: string;
  blocked?: boolean;
  addedAtMs: number;
}

export interface DirectMessageEntry {
  id: string;
  pairId: string;
  fromUid: string;
  fromName: string;
  toUid: string;
  text: string;
  tsMs: number;
}

export interface LeaderboardEntry {
  uid: string;
  username: string;
  netWorthWhiteCash: number;
  businessCount: number;
  propertyCount: number;
  vehicleCount?: number;
  stockValueWhiteCash?: number;
  cryptoValueBlackCash?: number;
  isSelf?: boolean;
}

export interface LegacyArchiveMeta {
  hadLegacySave: boolean;
  legacyUsername?: string;
  legacyCountryName?: string;
  legacyCash?: number;
  legacyGems?: number;
  legacyBuddyCoins?: number;
  legacyRank?: number;
  legacyLevel?: number;
  legacyBuildingsCount?: number;
  archivedAtMs?: number;
}

export interface ErrorReportEntry {
  id: string;
  tsMs: number;
  category: 'bug' | 'economy' | 'payment' | 'ui' | 'other';
  message: string;
  context?: string;
  status?: 'open' | 'reviewing' | 'resolved';
}

export interface EconomyAdminOverrides {
  businessPriceMult: number;
  businessRevenueMult: number;
  businessExpenseMult: number;
  propertyPriceMult: number;
  propertyRentMult: number;
  bankInterestBonusPct: number;
  stockVolatilityMult: number;
  cryptoVolatilityMult: number;
  stockFeeRate: number;
  cryptoFeeRate: number;
  activeMarketEventLabel?: string;
  updatedAtMs?: number;
  updatedByEmail?: string;
}

export interface AdminAuditEntry {
  id: string;
  tsMs: number;
  adminUid: string;
  adminEmail: string;
  summary: string;
  overrides: EconomyAdminOverrides;
  previousOverrides?: EconomyAdminOverrides;
}

export interface EmpireState {
  schemaVersion: 3;
  uid: string;
  username: string;
  createdAtMs: number;
  updatedAtMs: number;
  rev: number;

  // Three exact currencies (no additional currencies)
  blackCash: number;
  whiteCash: number;
  be: number;

  // Exchange daily quota tracking (500,000 BC/day limit)
  dailyExchangeDayKey: string;
  dailyExchangeUsedBlack: number;

  // Core assets
  businesses: OwnedBusiness[];
  // Prevents sell+rebuy timer resets for BE or upgrades
  catalogBeCooldownUntilMs: Record<string, number>;
  properties: OwnedProperty[];
  vehicles: OwnedVehicle[];
  bank: BankAccountState;
  stocks: Record<string, MarketHolding>;
  crypto: Record<string, MarketHolding>;

  // Social / SIM
  activeSim: ActiveSimState | null;
  contacts: ContactEntry[];
  messages: DirectMessageEntry[];
  blockedUids: string[];

  // Customization & UX state
  ownedThemes: string[];
  activeThemeId: string;
  onboardingCompleted: boolean;
  seenWhatsNewVersion: string;
  reducedGlassMode: boolean;
  soundEnabled: boolean;
  musicEnabled?: boolean;
  notificationsEnabled?: boolean;
  language?: 'en' | 'ur' | 'es';
  compactMode?: boolean;

  // Permanent audit ledgers
  receipts: DigitalReceipt[];
  transactions: EmpireTransaction[];
  notifications: EmpireNotification[];
  errorReports: ErrorReportEntry[];

  // Read-only legacy CETY archive (never wiped)
  legacyArchive?: LegacyArchiveMeta;
}

export interface BusinessFinancials {
  grossPerHour: number;
  expenses: BusinessExpenseBreakdown;
  expensePerHour: number;
  taxPerHour: number;
  netPerHour: number;
  roiPctPerDay: number;
  paybackHours: number;
}

export interface MarketQuote {
  symbol: string;
  price: number;
  previousPrice: number;
  change1mPct: number;
  change24hPct: number;
  high24h: number;
  low24h: number;
  volatilityPct: number;
  currency: 'whiteCash' | 'blackCash';
  nextTickAtMs: number;
  marketEventLabel: string;
  history: Array<{ tsMs: number; price: number }>;
}

export interface PurchasePreviewRequest {
  action: string;
  itemId: string;
  itemName: string;
  itemCategory: string;
  itemDescription: string;
  currency: CurrencyCode;
  amount: number;
  tax?: number;
  fees?: number;
  discount?: number;
  ownershipRef?: string;
  payload: Record<string, unknown>;
}
