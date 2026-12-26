import assert from 'node:assert/strict';
import {
  ALL_MARKET_ASSETS,
  BANK_UPGRADE_TIERS,
  BE_ECONOMY_CONFIG,
  BUSINESS_CATALOG,
  CRYPTO_CATALOG,
  PROPERTY_CATALOG,
  SIM_PACKAGES,
  VEHICLE_CATALOG,
} from './config';
import {
  accrueEmpireState,
  applyBankClaimInterest,
  applyBankDeposit,
  applyBankUpgrade,
  applyBankWithdraw,
  applyBuyBusiness,
  applyBuyProperty,
  applyBuySimPackage,
  applyBuyVehicle,
  applyChooseBusinessBeCycle,
  applyClaimBusinessBeReward,
  applyClaimPropertyRent,
  applyCollectBusinessProfitAsBlackCash,
  applyConvertBlackToWhite,
  applyLocalP2pValidation,
  applyMarketTrade,
  applyRecordFailedPurchase,
  applySellBusiness,
  applySellProperty,
  applySellVehicle,
  applyStartBusinessUpgrade,
  applySubmitErrorReport,
  computeBusinessFinancials,
  computeMarketPriceAtBucket,
  computeNetWorthWhiteCash,
  createInitialEmpireState,
  getBusinessUpgradeStatus,
  getMarketQuote,
  normalizeEmpireState,
  sanitizeEconomyOverrides,
} from './engine';

const T0 = Date.UTC(2026, 5, 1, 12, 0, 0);

function runUnitAndRegressionTests() {
  // 1. Exact starting balances (BC 10,000, WC 0, BE 0)
  const s0 = createInitialEmpireState('uid_starter', 'Starter', T0, {
    hadLegacySave: true,
    legacyCountryName: 'Avalon',
    legacyCash: 999999,
  });
  assert.equal(s0.blackCash, 10_000);
  assert.equal(s0.whiteCash, 0);
  assert.equal(s0.be, 0);
  assert.equal(s0.legacyArchive?.hadLegacySave, true);
  assert.equal(s0.legacyArchive?.legacyCash, 999999);

  // 2. Exact 10 business types visible immediately (no level locks)
  assert.equal(BUSINESS_CATALOG.length, 10);
  const expectedNames = [
    'Grocery Store',
    'Coffee Shop',
    'Clothing Store',
    'Restaurant',
    'Supermarket',
    'Bank',
    'Logistics Company',
    'Tech Company',
    'eSports Arena',
    'Shopping Mall',
  ];
  for (const name of expectedNames) {
    assert.ok(
      BUSINESS_CATALOG.some((b) => b.name === name),
      `Missing required business: ${name}`,
    );
  }

  // 3. Exchange Shop Math: 500,000 BC -> 10,000 BC tax (2%) -> 490,000 -> 122,500 WC
  let rich = { ...s0, blackCash: 600_000 };
  const ex500k = applyConvertBlackToWhite(rich, 500_000, T0);
  assert.equal(ex500k.ok, true);
  assert.equal(ex500k.whiteGained, 122_500);
  assert.equal(ex500k.state?.blackCash, 100_000);
  assert.equal(ex500k.state?.whiteCash, 122_500);
  assert.equal(ex500k.state?.dailyExchangeUsedBlack, 500_000);
  assert.equal(ex500k.state?.receipts[0]?.tax, 10_000);

  // 4. Daily limit rejection & failed transaction preserves money, tax & quota
  const exOver = applyConvertBlackToWhite(ex500k.state!, 1_000, T0 + 1000);
  assert.equal(exOver.ok, false);
  const failedRecorded = applyRecordFailedPurchase(
    ex500k.state!,
    {
      txId: 'tx_fail_ex',
      itemId: 'currency_exchange_bc_wc',
      itemName: 'Exchange WC 245',
      itemCategory: 'Currency Exchange Shop',
      itemDescription: 'Blocked over daily cap',
      currency: 'blackCash',
      amount: 1000,
      tax: 20,
      total: 1000,
      reason: exOver.error || 'Limit reached',
    },
    T0 + 1000,
  );
  assert.equal(failedRecorded.blackCash, 100_000);
  assert.equal(failedRecorded.whiteCash, 122_500);
  assert.equal(failedRecorded.dailyExchangeUsedBlack, 500_000);
  assert.equal(failedRecorded.receipts[0]?.status, 'failed');

  // 5. Next UTC day resets daily exchange quota cleanly
  const nextDayRes = applyConvertBlackToWhite(failedRecorded, 10_000, T0 + 24 * 3600_000);
  assert.equal(nextDayRes.ok, true);
  assert.equal(nextDayRes.state?.dailyExchangeUsedBlack, 10_000);

  // 6. Business Purchase + Receipt + Option A (BC) vs Option B (24h BE) mutual exclusivity
  const buyBizRes = applyBuyBusiness(nextDayRes.state!, 'biz_grocery', T0 + 25 * 3600_000);
  assert.equal(buyBizRes.ok, true);
  assert.equal(buyBizRes.state?.receipts[0]?.status, 'approved');
  const bizId = buyBizRes.state!.businesses[0].id;

  // Accrue 6 hours of operation -> earns uncollected Black Cash + eligibility time
  const after6h = accrueEmpireState(buyBizRes.state!, T0 + 31 * 3600_000);
  assert.ok(after6h.businesses[0].uncollectedProfitBlackCash > 0);

  // Option A: Collect Black Cash -> adds BC, grants 0 BE
  const beBeforeOptA = after6h.be;
  const optA = applyCollectBusinessProfitAsBlackCash(after6h, bizId, T0 + 31 * 3600_000);
  assert.equal(optA.ok, true);
  assert.equal(optA.state!.be, beBeforeOptA);
  assert.ok(optA.state!.blackCash > after6h.blackCash);

  // Option B: Choose BE -> forfeits accrued Black Cash, locks for 24h, early claim rejected
  const afterMoreHours = accrueEmpireState(optA.state!, T0 + 34 * 3600_000);
  const bcBeforeOptB = afterMoreHours.blackCash;
  const optB = applyChooseBusinessBeCycle(afterMoreHours, bizId, T0 + 34 * 3600_000);
  assert.equal(optB.ok, true);
  assert.equal(optB.state!.businesses[0].uncollectedProfitBlackCash, 0);
  assert.equal(optB.state!.blackCash, bcBeforeOptB);

  const earlyClaim = applyClaimBusinessBeReward(optB.state!, bizId, T0 + 44 * 3600_000);
  assert.equal(earlyClaim.ok, false);

  const after24h = accrueEmpireState(optB.state!, T0 + 59 * 3600_000);
  // While locked into BE cycle, Black Cash did not accumulate
  assert.equal(after24h.businesses[0].uncollectedProfitBlackCash, 0);
  const claimBe = applyClaimBusinessBeReward(after24h, bizId, T0 + 59 * 3600_000);
  assert.equal(claimBe.ok, true);
  assert.equal(claimBe.state!.be, 1);

  // 7. Business Upgrades Lv 1 -> 10: rules for eligibility timer + currency (WC 1-3, BE 3-10) + completion timer
  let upgState = claimBe.state!;
  // Try buying Lv 2 before eligibility hours met -> blocked on a brand new business
  const freshBiz = applyBuyBusiness(upgState, 'biz_coffee', T0 + 60 * 3600_000).state!;
  const coffeeId = freshBiz.businesses[0].id;
  const blockedEarlyUpg = applyStartBusinessUpgrade(freshBiz, coffeeId, T0 + 60 * 3600_000);
  assert.equal(blockedEarlyUpg.ok, false);

  // Verify Grocery schedule: 1->2 & 2->3 White Cash, 3->4..9->10 BE
  const groceryDef = BUSINESS_CATALOG[0];
  assert.equal(groceryDef.upgradeSchedule[0].currency, 'whiteCash'); // 1->2
  assert.equal(groceryDef.upgradeSchedule[1].currency, 'whiteCash'); // 2->3
  for (let i = 2; i < groceryDef.upgradeSchedule.length; i += 1) {
    assert.equal(groceryDef.upgradeSchedule[i].currency, 'be'); // 3->4 .. 9->10
  }

  // Upgrade grocery 1 -> 2 (already operated > 1.5h)
  const startLv2 = applyStartBusinessUpgrade(upgState, bizId, T0 + 60 * 3600_000);
  assert.equal(startLv2.ok, true);
  assert.equal(startLv2.state!.businesses.find((b) => b.id === bizId)?.level, 1); // Still Lv 1 until timer completes!
  assert.equal(startLv2.state!.businesses.find((b) => b.id === bizId)?.pendingUpgrade?.targetLevel, 2);

  // Selling while upgrade is pending is blocked
  const blockedSell = applySellBusiness(startLv2.state!, bizId, T0 + 60 * 3600_000 + 60_000);
  assert.equal(blockedSell.ok, false);

  // After completion timer elapses, accrueEmpireState upgrades business to Level 2
  const doneTime =
    startLv2.state!.businesses.find((b) => b.id === bizId)!.pendingUpgrade!.completesAtMs + 1000;
  const lv2Done = accrueEmpireState(startLv2.state!, doneTime);
  const doneBiz = lv2Done.businesses.find((b) => b.id === bizId)!;
  assert.equal(doneBiz.level, 2);
  assert.equal(doneBiz.pendingUpgrade, null);
  assert.equal(doneBiz.upgradeHistory.length, 1);

  // Upgrade sell+rebuy preserves BE cooldown
  const soldBiz = applySellBusiness(lv2Done, bizId, doneTime + 1000);
  assert.equal(soldBiz.ok, true);
  assert.ok((soldBiz.state!.catalogBeCooldownUntilMs['biz_grocery'] || 0) > doneTime + 1000);

  // 8. Properties (Regular BC + Exclusive BE + NPC rent in WC + resale)
  const propBuy = applyBuyProperty(soldBiz.state!, 'prop_studio_flat', doneTime + 2000);
  assert.equal(propBuy.ok, true);
  const propAccrued = accrueEmpireState(propBuy.state!, doneTime + 2000 + 12 * 3600_000);
  const propRentClaim = applyClaimPropertyRent(propAccrued, 'all', doneTime + 2000 + 12 * 3600_000);
  assert.equal(propRentClaim.ok, true);
  assert.ok((propRentClaim.rentGained || 0) > 0);
  const propSell = applySellProperty(
    propRentClaim.state!,
    propRentClaim.state!.properties[0].id,
    doneTime + 2000 + 12 * 3600_000,
  );
  assert.equal(propSell.ok, true);
  assert.ok((propSell.refund || 0) < PROPERTY_CATALOG[0].purchasePrice);

  // 9. Bank simple interest 0.20%/hr strictly on principal (non-compounding) + BE upgrades
  const T9 = doneTime + 3000 + 12 * 3600_000;
  const dep = applyBankDeposit(propSell.state!, 10_000, T9);
  assert.equal(dep.ok, true);
  const bank10h = accrueEmpireState(dep.state!, T9 + 10 * 3600_000);
  // 10,000 * 0.002 * 10 = 200 WC exact simple interest
  assert.equal(bank10h.bank.accruedInterestWhiteCash, 200);
  const bankAnother10h = accrueEmpireState(bank10h, T9 + 20 * 3600_000);
  // Must remain strictly 200 + 200 = 400 (NO compounding)
  assert.equal(bankAnother10h.bank.accruedInterestWhiteCash, 400);
  const claimInt = applyBankClaimInterest(bankAnother10h, T9 + 20 * 3600_000);
  assert.equal(claimInt.ok, true);
  assert.equal(claimInt.interest, 400);
  const withdrawRes = applyBankWithdraw(claimInt.state!, 5_000, T9 + 20 * 3600_000);
  assert.equal(withdrawRes.ok, true);
  assert.equal(withdrawRes.state!.bank.principalWhiteCash, 5_000);
  // Bank upgrade blocked without BE
  const bankUpgFail = applyBankUpgrade({ ...withdrawRes.state!, be: 0 }, T9 + 20 * 3600_000);
  assert.equal(bankUpgFail.ok, false);
  const bankUpgOk = applyBankUpgrade(
    { ...withdrawRes.state!, be: BANK_UPGRADE_TIERS[1].beCost },
    T9 + 20 * 3600_000,
  );
  assert.equal(bankUpgOk.ok, true);

  // 10. Market volatility + buy/sell + vehicle depreciated resale
  const q1 = getMarketQuote(ALL_MARKET_ASSETS[0], T9);
  assert.ok(q1.price > 0 && q1.history.length > 5);
  const mktBuy = applyMarketTrade(bankUpgOk.state!, 'EPL', 'buy', 10, T9 + 21 * 3600_000);
  assert.equal(mktBuy.ok, true);
  const mktSell = applyMarketTrade(mktBuy.state!, 'EPL', 'sell', 5, T9 + 22 * 3600_000);
  assert.equal(mktSell.ok, true);

  const vehBuy = applyBuyVehicle(mktSell.state!, 'veh_civic_compact', T9 + 22 * 3600_000);
  assert.equal(vehBuy.ok, true);
  const vehSell = applySellVehicle(
    vehBuy.state!,
    vehBuy.state!.vehicles[0].id,
    T9 + 46 * 3600_000,
  );
  assert.equal(vehSell.ok, true);
  assert.ok((vehSell.refund || 0) < VEHICLE_CATALOG[0].purchasePrice);

  // 11. SIM package + failed P2P preserves SIM trade quota
  const simBuy = applyBuySimPackage(vehSell.state!, SIM_PACKAGES[0].id, T9 + 47 * 3600_000);
  assert.equal(simBuy.ok, true);
  const p2pFail = applyLocalP2pValidation(
    { ...simBuy.state!, whiteCash: 10 },
    'whiteCash',
    10_000,
    T9 + 47 * 3600_000 + 1000,
  );
  assert.equal(p2pFail.ok, false);
  assert.equal(simBuy.state!.activeSim?.tradesRemaining, SIM_PACKAGES[0].tradeQuota);

  // 12. Legacy v2 state normalization & error reporting
  const legacyV2 = {
    uid: 'legacy_u1',
    username: 'Veteran',
    blackCash: 55_000,
    whiteCash: 12_000,
    be: 5,
    businesses: [
      {
        id: 'old_b1',
        catalogId: 'biz_coffee',
        level: 0,
        operational: true,
        pendingProfitWhiteCash: 800,
      },
    ],
  };
  const norm = normalizeEmpireState(legacyV2, T0)!;
  assert.equal(norm.schemaVersion, 3);
  assert.equal(norm.businesses[0].level, 1);
  assert.equal(norm.businesses[0].uncollectedProfitBlackCash, 800);
  const withErr = applySubmitErrorReport(norm, 'economy', 'Test issue note', 'exchange', T0);
  assert.equal(withErr.errorReports.length, 1);
  assert.equal(withErr.errorReports[0].status, 'open');

  // 13. 60-second market bucket ticks, Crypto BC buy + WC profit / BC loss / BC break-even, Dealership BC luxury & admin overrides
  assert.equal(BE_ECONOMY_CONFIG.MARKET_BUCKET_MS, 60_000);
  const btcDef = CRYPTO_CATALOG[0];
  const baseBucket = Math.floor(T0 / 60_000);
  let lowTime = T0;
  let highTime = T0;
  let lowPrice = Infinity;
  let highPrice = -Infinity;
  for (let b = baseBucket; b < baseBucket + 200; b += 1) {
    const p = computeMarketPriceAtBucket(btcDef, b, 1);
    if (p < lowPrice) {
      lowPrice = p;
      lowTime = b * 60_000 + 1000;
    }
    if (p > highPrice) {
      highPrice = p;
      highTime = b * 60_000 + 1000;
    }
  }
  assert.ok(highPrice > lowPrice * 1.05, 'Crypto should produce distinct low and high 60s ticks');

  // Profitable Crypto cycle: buy at lowTime (in BC), sell at highTime -> BC principal returned + WC profit
  const cryptoWallet = {
    ...createInitialEmpireState('uid_crypto', 'CryptoTester', lowTime),
    blackCash: 500_000,
    whiteCash: 0,
  };
  const buyLow = applyMarketTrade(cryptoWallet, btcDef.symbol, 'buy', 2, lowTime);
  assert.equal(buyLow.ok, true);
  assert.equal(buyLow.state!.whiteCash, 0, 'Crypto buy must NOT touch White Cash');
  assert.ok(buyLow.state!.blackCash < 500_000, 'Crypto buy must deduct Black Cash');
  const bcAfterBuy = buyLow.state!.blackCash;
  const principalCostBC = Math.round(buyLow.state!.crypto[btcDef.symbol].avgCostBlackCash! * 2 * 100) / 100;

  const sellHigh = applyMarketTrade(buyLow.state!, btcDef.symbol, 'sell', 2, highTime);
  assert.equal(sellHigh.ok, true);
  assert.equal(
    Math.round((sellHigh.state!.blackCash - bcAfterBuy) * 100) / 100,
    principalCostBC,
    'Profitable crypto sell must return exact original BC principal',
  );
  assert.ok(sellHigh.state!.whiteCash > 0, 'Profitable crypto sell must credit profit in White Cash');

  // Loss Crypto cycle: buy at highTime, sell at lowTime -> reduced BC only, ZERO WC
  const lossStart = {
    ...createInitialEmpireState('uid_crypto_loss', 'CryptoLoss', highTime),
    blackCash: 500_000,
    whiteCash: 0,
  };
  const buyHigh = applyMarketTrade(lossStart, btcDef.symbol, 'buy', 2, highTime);
  assert.equal(buyHigh.ok, true);
  const sellLow = applyMarketTrade(buyHigh.state!, btcDef.symbol, 'sell', 2, lowTime);
  assert.equal(sellLow.ok, true);
  assert.equal(sellLow.state!.whiteCash, 0, 'Losing crypto sell must award ZERO White Cash');
  assert.ok(
    sellLow.state!.blackCash < 500_000 && sellLow.state!.blackCash > buyHigh.state!.blackCash,
    'Losing crypto sell must return reduced Black Cash proceeds',
  );

  // Break-even Crypto cycle: buy and sell in the same 60s bucket -> fee creates slight net loss -> BC only, ZERO WC
  const evenStart = {
    ...createInitialEmpireState('uid_crypto_even', 'CryptoEven', lowTime),
    blackCash: 500_000,
    whiteCash: 0,
  };
  const buyEven = applyMarketTrade(evenStart, btcDef.symbol, 'buy', 1, lowTime);
  const sellEven = applyMarketTrade(buyEven.state!, btcDef.symbol, 'sell', 1, lowTime + 500);
  assert.equal(sellEven.ok, true);
  assert.equal(sellEven.state!.whiteCash, 0, 'Same-tick break-even sell after fee yields 0 WC');
  assert.ok(sellEven.state!.blackCash < 500_000);

  // Dealership default currency (standard & luxury BC; exclusives BE) + admin override clamping
  const luxuryCar = VEHICLE_CATALOG.find((v) => v.id === 'veh_gt_coupe')!;
  const exclusiveJet = VEHICLE_CATALOG.find((v) => v.id === 'veh_be_hypercar')!;
  assert.equal(luxuryCar.currency, 'blackCash');
  assert.equal(exclusiveJet.currency, 'be');
  const clamped = sanitizeEconomyOverrides({
    businessPriceMult: 99,
    businessRevenueMult: -5,
    cryptoFeeRate: 0.9,
  });
  assert.equal(clamped.businessPriceMult, 3);
  assert.equal(clamped.businessRevenueMult, 0.5);
  assert.equal(clamped.cryptoFeeRate, 0.05);

  console.log('ALL 13 CORE & REGRESSION TEST GROUPS PASSED.');
}

function simulatePlayerArchetype(
  label: string,
  days: number,
  options: {
    sessionsPerDay: number;
    beCycleShare: number;
    reinvestRatio: number;
    focus?: 'balanced' | 'investor' | 'business' | 'property' | 'market_losses';
    startAsEstablished?: boolean;
  },
) {
  let state = createInitialEmpireState(`sim_${label}`, label, T0);
  if (options.startAsEstablished) {
    state = {
      ...state,
      whiteCash: 120_000,
      blackCash: 80_000,
      be: 10,
    };
  }
  let timeToFirstBizHours: number | null = null;
  let timeToMillionHours: number | null = null;

  const initEx = applyConvertBlackToWhite(state, 10_000, T0);
  if (initEx.ok && initEx.state) state = initEx.state;
  if (options.focus !== 'property' && options.focus !== 'market_losses' && state.whiteCash >= BUSINESS_CATALOG[0].purchasePriceWhiteCash) {
    const b0 = applyBuyBusiness(state, 'biz_grocery', T0);
    if (b0.ok && b0.state) {
      state = b0.state;
      timeToFirstBizHours = 0;
    }
  }

  const totalHours = days * 24;
  const stepHours = Math.max(2, Math.floor(24 / options.sessionsPerDay));

  for (let h = stepHours; h <= totalHours; h += stepHours) {
    const now = T0 + h * 3600_000;
    state = accrueEmpireState(state, now);

    for (const biz of [...state.businesses]) {
      const beReady = biz.beCycleReadyAtMs && now >= biz.beCycleReadyAtMs;
      if (beReady) {
        const res = applyClaimBusinessBeReward(state, biz.id, now);
        if (res.ok && res.state) state = res.state;
      } else if (!biz.beCycleLockedAtMs && biz.uncollectedProfitBlackCash >= 50) {
        const canAffordBeCycle =
          options.beCycleShare >= 0.7
            ? h >= 48 && state.businesses.length >= 2
            : state.businesses.length >= 2;
        const chooseBe = canAffordBeCycle && ((h + state.businesses.length) % 4 === 0) && options.beCycleShare > 0.2;
        if (chooseBe) {
          const res = applyChooseBusinessBeCycle(state, biz.id, now);
          if (res.ok && res.state) state = res.state;
        } else {
          const res = applyCollectBusinessProfitAsBlackCash(state, biz.id, now);
          if (res.ok && res.state) state = res.state;
        }
      }
      const def = BUSINESS_CATALOG.find((d) => d.id === biz.catalogId);
      if (def) {
        const upg = getBusinessUpgradeStatus(biz, def, now);
        if (upg.eligible && upg.nextStep && state[upg.nextStep.currency] >= upg.nextStep.cost) {
          const r = applyStartBusinessUpgrade(state, biz.id, now);
          if (r.ok && r.state) state = r.state;
        }
      }
    }

    // Property collection + acquisition for Property-Focused / Balanced
    if (state.properties.length > 0) {
      const rentRes = applyClaimPropertyRent(state, 'all', now);
      if (rentRes.ok && rentRes.state) state = rentRes.state;
    }
    if (options.focus === 'property' && state.properties.length < 10) {
      const propCand = [...PROPERTY_CATALOG].reverse().find((p) => p.currency === 'blackCash' && state.blackCash >= p.purchasePrice);
      if (propCand) {
        const pb = applyBuyProperty(state, propCand.id, now);
        if (pb.ok && pb.state) state = pb.state;
      }
    }

    // Market activity for Investor vs Repeated Market Losses archetypes
    if (options.focus === 'investor') {
      const q = getMarketQuote(ALL_MARKET_ASSETS[0], now);
      if (q.change24hPct < -2 && state.whiteCash >= q.price * 5) {
        const b = applyMarketTrade(state, ALL_MARKET_ASSETS[0].symbol, 'buy', 5, now);
        if (b.ok && b.state) state = b.state;
      } else if (q.change24hPct > 2 && state.stocks[ALL_MARKET_ASSETS[0].symbol]?.quantity >= 5) {
        const s = applyMarketTrade(state, ALL_MARKET_ASSETS[0].symbol, 'sell', 5, now);
        if (s.ok && s.state) state = s.state;
      }
    } else if (options.focus === 'market_losses') {
      const btc = CRYPTO_CATALOG[0];
      const q = getMarketQuote(btc, now);
      // Intentionally simulate chasing pumps and panic selling dips
      if (q.change24hPct > 4 && state.blackCash >= q.price * 1.02) {
        const b = applyMarketTrade(state, btc.symbol, 'buy', 1, now);
        if (b.ok && b.state) state = b.state;
      } else if (q.change24hPct < -2 && (state.crypto[btc.symbol]?.quantity || 0) >= 1) {
        const s = applyMarketTrade(state, btc.symbol, 'sell', 1, now);
        if (s.ok && s.state) state = s.state;
      }
    }

    // Exchange BC -> WC
    const exLimit = options.focus === 'property' ? 50_000 : 200_000;
    const exchangeable = Math.min(exLimit, Math.floor(state.blackCash / 100) * 100);
    if (exchangeable >= 100) {
      const ex = applyConvertBlackToWhite(state, exchangeable, now);
      if (ex.ok && ex.state) state = ex.state;
    }

    // Acquire businesses
    if (options.focus !== 'property') {
      const investBudget = state.whiteCash * options.reinvestRatio;
      const maxPerSector = options.focus === 'business' ? 4 : 2;
      const candidates = [...BUSINESS_CATALOG].reverse();
      for (const cand of candidates) {
        const ownedOfKind = state.businesses.filter((b) => b.catalogId === cand.id).length;
        if (ownedOfKind < maxPerSector && investBudget >= cand.purchasePriceWhiteCash) {
          const buy = applyBuyBusiness(state, cand.id, now);
          if (buy.ok && buy.state) {
            state = buy.state;
            if (timeToFirstBizHours === null) timeToFirstBizHours = h;
            break;
          }
        }
      }
    }

    // Bank simple interest reserve
    const excessWc = Math.floor(state.whiteCash * 0.25);
    if (excessWc >= 2_000 && state.bank.principalWhiteCash < 1_000_000) {
      const dep = applyBankDeposit(state, excessWc, now);
      if (dep.ok && dep.state) state = dep.state;
    }
    if (state.bank.accruedInterestWhiteCash >= 50) {
      const ci = applyBankClaimInterest(state, now);
      if (ci.ok && ci.state) state = ci.state;
    }

    const nw = computeNetWorthWhiteCash(state, now);
    if (timeToMillionHours === null && nw >= 1_000_000) {
      timeToMillionHours = h;
    }
  }

  const finalNw = computeNetWorthWhiteCash(state, T0 + totalHours * 3600_000);
  assert.ok(Number.isFinite(finalNw) && finalNw > 0);
  // Bounded progression check even over 90 days (no runaway exponential exploits)
  const cap90d = days >= 90 ? 1_500_000_000 : 250_000_000;
  assert.ok(finalNw < cap90d, `Runaway inflation detected for ${label}: ${finalNw}`);

  return {
    label,
    days,
    businesses: state.businesses.length,
    properties: state.properties.length,
    maxLevel: state.businesses.reduce((m, b) => Math.max(m, b.level), 0),
    blackCash: Math.round(state.blackCash),
    whiteCash: Math.round(state.whiteCash),
    be: state.be,
    netWorthWc: Math.round(finalNw),
    millionH: timeToMillionHours,
  };
}

function runEconomySimulations() {
  for (const b of BUSINESS_CATALOG) {
    const fin = computeBusinessFinancials(b, 1);
    assert.ok(fin.netPerHour > 0, `${b.name} has non-positive net/hr`);
    assert.ok(
      fin.paybackHours >= 18 && fin.paybackHours <= 70,
      `${b.name} payback off balance: ${fin.paybackHours}h`,
    );
  }

  const archetypes = [
    simulatePlayerArchetype('1d Casual', 1, { sessionsPerDay: 2, beCycleShare: 0.2, reinvestRatio: 0.75 }),
    simulatePlayerArchetype('7d Casual', 7, { sessionsPerDay: 2, beCycleShare: 0.25, reinvestRatio: 0.8 }),
    simulatePlayerArchetype('7d Daily Active', 7, { sessionsPerDay: 4, beCycleShare: 0.35, reinvestRatio: 0.9 }),
    simulatePlayerArchetype('30d Highly Active', 30, { sessionsPerDay: 6, beCycleShare: 0.45, reinvestRatio: 0.95 }),
    simulatePlayerArchetype('90d Casual', 90, { sessionsPerDay: 2, beCycleShare: 0.25, reinvestRatio: 0.8 }),
    simulatePlayerArchetype('90d Daily Active', 90, { sessionsPerDay: 4, beCycleShare: 0.4, reinvestRatio: 0.9 }),
    simulatePlayerArchetype('90d Highly Active', 90, { sessionsPerDay: 6, beCycleShare: 0.5, reinvestRatio: 0.95 }),
    simulatePlayerArchetype('90d Investment-Focused', 90, { sessionsPerDay: 4, beCycleShare: 0.35, reinvestRatio: 0.85, focus: 'investor' }),
    simulatePlayerArchetype('90d Business-Focused', 90, { sessionsPerDay: 5, beCycleShare: 0.65, reinvestRatio: 0.95, focus: 'business' }),
    simulatePlayerArchetype('90d Property-Focused', 90, { sessionsPerDay: 4, beCycleShare: 0.1, reinvestRatio: 0.7, focus: 'property', startAsEstablished: true }),
    simulatePlayerArchetype('90d Repeated Market Losses', 90, { sessionsPerDay: 4, beCycleShare: 0.2, reinvestRatio: 0.5, focus: 'market_losses', startAsEstablished: true }),
  ];

  console.log('\n--- ECONOMY SIMULATION REPORT (1d / 7d / 30d / 90d) ---');
  for (const row of archetypes) {
    console.log(
      `${row.label}: Biz=${row.businesses}, Prop=${row.properties}, MaxLv=${row.maxLevel}, BC=${row.blackCash.toLocaleString()}, WC=${row.whiteCash.toLocaleString()}, BE=${row.be}, NetWorth=WC ${row.netWorthWc.toLocaleString()}, First1M=${row.millionH ? `${row.millionH}h` : 'N/A'}`,
    );
  }
}

runUnitAndRegressionTests();
runEconomySimulations();
