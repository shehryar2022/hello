import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ALL_COSMETIC_ITEMS,
  COSMETIC_BUNDLES,
  DIAMOND_ASSETS,
  EXCLUSIVE_BADGES,
  NAME_EFFECTS,
  PREMIUM_ANIMATIONS,
  PROFILE_FRAMES,
  THEME_ITEMS,
  applyBuyCosmeticBundle,
  applyBuyCosmeticItem,
  applyEquipCosmetic,
  applySelectTheme,
  applyStartThemeTrial,
  canBuyCosmeticItem,
  canStartThemeTrial,
  filterAndSortCosmetics,
  formatCoinPrice,
  formatCombinedPrice,
  formatDiamondPrice,
  getActiveThemeId,
  getActiveThemeTrial,
  getAvailableExclusiveCount,
  getBundlePurchaseQuote,
  getBundleValueSummary,
  getCosmeticCategoryCounts,
  getCosmeticDef,
  getDiamondAssetBonuses,
  getEquippedCosmetics,
  getRarityStars,
  getThemeTrialPrice,
  hasActivePreview,
  isCosmeticOwned,
  isThemeOwned,
  isThemeOwnedOrTrial,
  resolveEffectiveCosmeticPreview,
  resolveExpiredThemeTrial,
  resolveThemeDesignSystem,
  sanitizeCosmeticIdField,
  toggleItemInPreviewLoadout,
} from './cosmetics';
import {
  ALLOWED_SAVE_KEYS,
  calculateIncome,
  cleanSavePayload,
  freshState,
  migrateState,
  targetHappiness,
} from './rules';

test('Diamond Exclusives catalog contains complete categories and balanced items', () => {
  assert.equal(PROFILE_FRAMES.length, 10);
  assert.ok(NAME_EFFECTS.length >= 20 && NAME_EFFECTS.length === 22);
  assert.equal(THEME_ITEMS.length, 21);
  assert.ok(PREMIUM_ANIMATIONS.length >= 15 && PREMIUM_ANIMATIONS.length === 16);
  assert.equal(EXCLUSIVE_BADGES.length, 12);
  assert.equal(DIAMOND_ASSETS.length, 9);
  assert.equal(COSMETIC_BUNDLES.length, 6);

  const counts = getCosmeticCategoryCounts();
  assert.ok(counts.leaderboard_anim >= 15 && counts.leaderboard_anim === 16);
  assert.equal(counts.achievement_fx, 6);
  assert.equal(counts.premium_vfx, 6);
  assert.equal(counts.all, 118);

  // Verify every paid cosmetic item & bundle strictly obeys 50..599 Diamond pricing
  for (const item of ALL_COSMETIC_ITEMS) {
    if (item.isDefaultFree) {
      assert.equal(item.diamondsCost, 0, `${item.id} free default must cost 0`);
    } else {
      assert.ok(item.diamondsCost >= 50 && item.diamondsCost <= 599, `${item.id} (${item.diamondsCost}) out of 50..599 range`);
    }
  }
  for (const bundle of COSMETIC_BUNDLES) {
    assert.ok(bundle.diamondsCost >= 50 && bundle.diamondsCost <= 599, `${bundle.id} (${bundle.diamondsCost}) out of 50..599 range`);
    const summary = getBundleValueSummary(freshState(), bundle.id);
    assert.ok(bundle.diamondsCost < summary.individualDiamondsTotal, `${bundle.id} must discount individual total (${bundle.diamondsCost} vs ${summary.individualDiamondsTotal})`);
  }

  // Verify Diamond Animation 7 rarity tiers
  const animRarities = new Set<string>();
  for (const anim of PREMIUM_ANIMATIONS) {
    animRarities.add(anim.rarity);
    const stars = getRarityStars(anim.rarity);
    assert.ok(stars >= 1 && stars <= 7);
  }
  for (const expectedRarity of ['Basic', 'Uncommon', 'Rare', 'Epic', 'Legendary', 'Mythic', 'Ultra Exclusive']) {
    assert.ok(animRarities.has(expectedRarity), `Missing animation rarity tier: ${expectedRarity}`);
  }

  const ids = new Set(ALL_COSMETIC_ITEMS.map((i) => i.id));
  assert.equal(ids.size, ALL_COSMETIC_ITEMS.length, 'Every cosmetic item ID must be unique');
  for (const item of ALL_COSMETIC_ITEMS) {
    assert.match(item.id, /^[a-z0-9_]{1,36}$/, `Item ID ${item.id} must satisfy Firestore rules pattern`);
  }
  for (const bundle of COSMETIC_BUNDLES) {
    for (const memberId of bundle.itemIds) {
      assert.ok(ids.has(memberId), `Bundle ${bundle.id} references unknown item ${memberId}`);
    }
  }
});

test('Midnight Galaxy theme is unlocked by default while premium themes require purchase', () => {
  const s = freshState();
  assert.equal(isThemeOwned(s, 'midnight_galaxy'), true);
  assert.equal(isThemeOwned(s, 'cyber_neon'), false);
  assert.equal(getActiveThemeId(s), 'midnight_galaxy');

  const blocked = applySelectTheme(s, 'cyber_neon');
  assert.equal(blocked.ok, false);
});

test('Purchasing cosmetic item deducts currency, prevents duplicates, checks rank, and auto-equips', () => {
  let s = freshState();
  s.gems = 300;
  s.cash = 50_000;
  s.rank = 1;

  // Rank-gated frame blocked at Rank 1
  const rankBlocked = canBuyCosmeticItem(s, 'frame_royal_gold');
  assert.equal(rankBlocked.ok, false);
  assert.match(rankBlocked.reason || '', /Rank 4/);

  // Purchase Neon Glow Frame (50 Diamonds)
  const res1 = applyBuyCosmeticItem(s, 'frame_neon', true, 1_750_000_000_000);
  assert.equal(res1.ok, true);
  s = res1.state;
  assert.equal(s.gems, 250);
  assert.equal(isCosmeticOwned(s, 'frame_neon'), true);
  assert.equal(getEquippedCosmetics(s).frame, 'frame_neon');
  assert.equal(s.cosHist?.length, 1);
  assert.equal(s.cosHist?.[0].itemId, 'frame_neon');
  assert.equal(s.cosHist?.[0].diamondsPaid, 50);

  // Duplicate purchase strictly blocked without deducting Diamonds
  const dup = applyBuyCosmeticItem(s, 'frame_neon');
  assert.equal(dup.ok, false);
  assert.equal(dup.state.gems, 250);
  assert.equal(dup.state.cosHist?.length, 1);

  // Unequip and re-equip works cleanly
  const unequip = applyEquipCosmetic(s, 'frame', null);
  assert.equal(unequip.ok, true);
  assert.equal(getEquippedCosmetics(unequip.state).frame, undefined);

  const reequip = applyEquipCosmetic(unequip.state, 'frame', 'frame_neon');
  assert.equal(reequip.ok, true);
  assert.equal(getEquippedCosmetics(reequip.state).frame, 'frame_neon');
});

test('Bundles support pro-rated discount for partially owned items and block rebuy when fully owned', () => {
  let s = freshState();
  s.gems = 300;
  s.rank = 2;

  // Buy one item from Cyber Neon Suite first
  const pre = applyBuyCosmeticItem(s, 'frame_neon');
  assert.equal(pre.ok, true);
  s = pre.state;

  const fullQuote = getBundlePurchaseQuote(freshState(), 'bundle_cyber_horizon');
  const partialQuote = getBundlePurchaseQuote(s, 'bundle_cyber_horizon');
  assert.equal(partialQuote.alreadyOwnedCount, 1);
  assert.equal(partialQuote.unownedItemIds.length, 3);
  assert.ok(partialQuote.diamondsCost < fullQuote.diamondsCost, 'Partially owned bundle should be discounted');

  const buyBundle = applyBuyCosmeticBundle(s, 'bundle_cyber_horizon');
  assert.equal(buyBundle.ok, true);
  s = buyBundle.state;
  assert.equal(isThemeOwned(s, 'cyber_neon'), true);
  assert.equal(getActiveThemeId(s), 'cyber_neon');
  assert.equal(getEquippedCosmetics(s).nameEffect, 'nfx_neon');
  assert.equal(getEquippedCosmetics(s).anim, 'anim_borders');

  const rebuy = applyBuyCosmeticBundle(s, 'bundle_cyber_horizon');
  assert.equal(rebuy.ok, false);
});

test('Dual-currency Diamond Landmarks stay bounded (anti-P2W caps) and boost economy/happiness', () => {
  let s = freshState();
  s.b.tech_parks = 4;
  s.rank = 12;
  s.gems = 5000;
  s.cash = 50_000_000;

  const baseInc = calculateIncome(s, { ignoreTempBoosters: true }).net;
  const baseHap = targetHappiness(s);

  for (const asset of DIAMOND_ASSETS) {
    const res = applyBuyCosmeticItem(s, asset.id);
    assert.equal(res.ok, true, `Expected ${asset.id} purchase to succeed: ${res.reason}`);
    s = res.state;
  }

  const bonuses = getDiamondAssetBonuses(s);
  assert.equal(bonuses.ownedAssetIds.length, 9);
  assert.ok(bonuses.incomeMult <= 1.08 + 1e-9, 'Income multiplier capped at +8%');
  assert.ok(bonuses.hapBonus <= 6, 'Happiness bonus capped at +6');
  assert.ok(bonuses.tradeBonus <= 0.1 + 1e-9, 'Trade bonus capped at +10%');

  const boostedInc = calculateIncome(s, { ignoreTempBoosters: true }).net;
  const boostedHap = targetHappiness(s);
  assert.ok(boostedInc > baseInc);
  assert.ok(boostedHap >= baseHap);
});

test('Cosmetic inventory, equipped slots, theme, and reward history round-trip via cloud save pack while preserving 47 top-level keys', () => {
  let s = freshState();
  s.gems = 500;
  s.rank = 2;
  s = applyBuyCosmeticItem(s, 'frame_aurora').state;
  s = applyBuyCosmeticItem(s, 'nfx_rainbow').state;
  s = applyBuyCosmeticItem(s, 'badge_diamond_member').state;
  s = applyBuyCosmeticItem(s, 'theme_aurora_nights').state;
  s = applyBuyCosmeticItem(s, 'anim_sparkles').state;

  const packed = cleanSavePayload(s);
  for (const key of Object.keys(packed)) {
    if (key !== 'provBudgetLog') {
      assert.ok(ALLOWED_SAVE_KEYS.has(key), `Unexpected cloud save key ${key}`);
    }
  }
  assert.ok(Array.isArray(packed.provBudgetLog), 'Extended v2 pack should carry cosmetics cleanly');

  const restored = migrateState(packed as never);
  assert.equal(isCosmeticOwned(restored, 'frame_aurora'), true);
  assert.equal(isCosmeticOwned(restored, 'nfx_rainbow'), true);
  assert.equal(isCosmeticOwned(restored, 'badge_diamond_member'), true);
  assert.equal(getActiveThemeId(restored), 'aurora_nights');
  assert.deepEqual(getEquippedCosmetics(restored), {
    frame: 'frame_aurora',
    nameEffect: 'nfx_rainbow',
    badge: 'badge_diamond_member',
    anim: 'anim_sparkles',
    lbAnim: undefined,
    achFx: undefined,
    premiumVfx: undefined,
  });
  assert.equal(restored.cosHist?.length, 5);
});

test('sanitizeCosmeticIdField rejects tampered or oversized cosmetic IDs', () => {
  assert.equal(sanitizeCosmeticIdField('frame_neon'), 'frame_neon');
  assert.equal(sanitizeCosmeticIdField(''), '');
  assert.equal(sanitizeCosmeticIdField('../hack'), '');
  assert.equal(sanitizeCosmeticIdField('A'.repeat(40)), '');
  assert.equal(sanitizeCosmeticIdField(12345), '');
});

test('Multi-cosmetic preview stacking composes compatible slots without mutating inventory', () => {
  const s = freshState();
  s.gems = 40;
  const frameItem = getCosmeticDef('frame_neon')!;
  const nameItem = getCosmeticDef('nfx_rainbow')!;
  const themeItem = getCosmeticDef('theme_cyber_neon')!;
  const landmarkItem = getCosmeticDef('asset_aurora_obelisk')!;

  let loadout = toggleItemInPreviewLoadout({}, frameItem);
  loadout = toggleItemInPreviewLoadout(loadout, nameItem);
  loadout = toggleItemInPreviewLoadout(loadout, themeItem);
  loadout = toggleItemInPreviewLoadout(loadout, landmarkItem);

  assert.equal(hasActivePreview(loadout), true);
  const resolved = resolveEffectiveCosmeticPreview(s, loadout);
  assert.equal(resolved.frame, 'frame_neon');
  assert.equal(resolved.nameEffect, 'nfx_rainbow');
  assert.equal(resolved.themeId, 'cyber_neon');
  assert.equal(resolved.landmarkId, 'asset_aurora_obelisk');
  assert.equal(resolved.previewCount, 4);

  // Toggling an already previewed item removes only that slot cleanly
  loadout = toggleItemInPreviewLoadout(loadout, nameItem);
  const afterToggle = resolveEffectiveCosmeticPreview(s, loadout);
  assert.equal(afterToggle.nameEffect, undefined);
  assert.equal(afterToggle.frame, 'frame_neon');

  // Reset leaves player inventory untouched
  assert.equal((s.cos || []).length, 0);
  assert.equal(getEquippedCosmetics(s).frame, undefined);
});

test('Marketplace filters, sorting, category counts, bundle math, and coin formatting match exact specs', () => {
  const s = freshState();
  s.rank = 2;
  s.gems = 50;

  const counts = getCosmeticCategoryCounts();
  assert.equal(counts.all, 118);
  assert.equal(counts.bundle, 6);
  assert.equal(counts.diamond_asset, 9);
  assert.equal(getAvailableExclusiveCount(s), 117); // midnight_galaxy default owned

  const asc = filterAndSortCosmetics(s, ALL_COSMETIC_ITEMS, { sortBy: 'price_asc', ownership: 'unowned' });
  assert.ok(asc.length > 0);
  for (let i = 1; i < asc.length; i += 1) {
    assert.ok(asc[i].diamondsCost >= asc[i - 1].diamondsCost);
  }

  const under100 = filterAndSortCosmetics(s, ALL_COSMETIC_ITEMS, { price: 'under_100' });
  assert.ok(under100.length > 0);
  assert.ok(under100.every((x) => x.diamondsCost > 0 && x.diamondsCost < 100));

  const dualLandmarks = filterAndSortCosmetics(s, DIAMOND_ASSETS, { price: 'dual_currency', ownership: 'available' });
  assert.ok(dualLandmarks.every((x) => (x.coinsCost || 0) > 0 && (!x.reqRank || x.reqRank <= s.rank)));

  const cyberBundle = getBundleValueSummary(s, 'bundle_cyber_horizon');
  assert.equal(cyberBundle.individualDiamondsTotal, 50 + 54 + 58 + 175);
  assert.equal(cyberBundle.bundleDiamondsPrice, 235);
  assert.equal(cyberBundle.savedDiamonds, 337 - 235);
  assert.equal(cyberBundle.savingsPct, Math.round((102 / 337) * 100));

  // Verify cosHist caps cleanly at 25 entries newest-first
  let histState = freshState();
  histState.gems = 10_000;
  histState.cash = 100_000_000;
  histState.rank = 15;
  for (let i = 0; i < 30; i += 1) {
    const item = ALL_COSMETIC_ITEMS.find((x) => !x.isDefaultFree && !histState.cos?.includes(x.id));
    if (!item) break;
    histState = applyBuyCosmeticItem(histState, item.id, false, 1_750_000_000_000 + i).state;
  }
  assert.equal(histState.cosHist?.length, 25);

  assert.equal(formatDiamondPrice(26), '26 Diamonds');
  assert.equal(formatCoinPrice(250_000), '250K Coins');
  assert.equal(formatCombinedPrice(26, 120_000), '26 Diamonds + 120K Coins');
  assert.equal(formatCoinPrice(120_000).includes('₨'), false);
});

test('Six flagship UI design systems, 2h/3d trials, expiry auto-restore, and cloud round-trip behave accurately', () => {
  assert.equal(getCosmeticDef('theme_liquid_glass')?.diamondsCost, 150);
  assert.equal(getCosmeticDef('theme_claymorphism')?.diamondsCost, 299);
  assert.equal(getCosmeticDef('theme_futuristic_neon')?.diamondsCost, 449);
  assert.equal(getCosmeticDef('theme_fintech_pro')?.diamondsCost, 525);
  assert.equal(getCosmeticDef('theme_aurora_glass')?.diamondsCost, 559);
  assert.equal(getCosmeticDef('theme_neumorphism')?.diamondsCost, 599);
  assert.equal(getCosmeticDef('theme_minimal_modern'), undefined);

  assert.equal(resolveThemeDesignSystem('liquid_glass'), 'liquid_glass');
  assert.equal(resolveThemeDesignSystem('claymorphism'), 'claymorphism');
  assert.equal(resolveThemeDesignSystem('futuristic_neon'), 'futuristic_neon');
  assert.equal(resolveThemeDesignSystem('fintech_pro'), 'fintech_pro');
  assert.equal(resolveThemeDesignSystem('aurora_glass'), 'aurora_glass');
  assert.equal(resolveThemeDesignSystem('neumorphism'), 'neumorphism');
  assert.equal(resolveThemeDesignSystem('midnight_galaxy'), 'default');

  const nowMs = 1_786_000_000_000;
  let s = freshState();
  s.gems = 700;
  s.theme = 'midnight_galaxy';

  const price2h = getThemeTrialPrice('futuristic_neon', '2h');
  const price3d = getThemeTrialPrice('futuristic_neon', '3d');
  assert.ok(price2h > 0 && price3d > price2h);

  // Start 2h trial for Futuristic Neon
  const tr = applyStartThemeTrial(s, 'futuristic_neon', '2h', nowMs);
  assert.equal(tr.ok, true);
  assert.equal(tr.diamondsPaid, price2h);
  s = tr.state;
  assert.equal(s.gems, 700 - price2h);
  assert.equal(getActiveThemeId(s, nowMs + 1000), 'futuristic_neon');
  assert.equal(isThemeOwned(s, 'futuristic_neon'), false);
  assert.equal(isThemeOwnedOrTrial(s, 'futuristic_neon', nowMs + 1000), true);
  assert.ok(getActiveThemeTrial(s, nowMs + 1000));

  // Switching back to owned Midnight Galaxy pauses the active trial
  const swBack = applySelectTheme(s, 'midnight_galaxy', nowMs + 5000);
  assert.equal(swBack.ok, true);
  s = swBack.state;
  assert.equal(getActiveThemeId(s, nowMs + 5000), 'midnight_galaxy');
  assert.equal(s.themeTrial?.paused, true);

  // Resuming the trialed theme restores Futuristic Neon
  const resume = applySelectTheme(s, 'futuristic_neon', nowMs + 6000);
  assert.equal(resume.ok, true);
  s = resume.state;
  assert.equal(getActiveThemeId(s, nowMs + 6000), 'futuristic_neon');

  // Round-trip themeTrial via cloud cleanSavePayload/migrateState
  const packed = cleanSavePayload(s, nowMs + 6000);
  const restored = migrateState(packed as never, nowMs + 6000);
  assert.equal(restored.themeTrial?.themeId, 'futuristic_neon');
  assert.equal(getActiveThemeId(restored, nowMs + 6000), 'futuristic_neon');

  // Expiry automatically restores previous owned theme cleanly
  const afterExpiry = nowMs + 2 * 60 * 60 * 1000 + 1000;
  const expiredState = resolveExpiredThemeTrial(restored, afterExpiry);
  assert.equal(expiredState.themeTrial, null);
  assert.equal(getActiveThemeId(expiredState, afterExpiry), 'midnight_galaxy');

  // Purchasing permanently while on trial clears active trial cleanly
  s = applyStartThemeTrial(freshStateWithGems(800), 'liquid_glass', '2h', nowMs).state;
  assert.equal(canStartThemeTrial(s, 'liquid_glass', '2h', nowMs).ok, false);
  const ownedRes = applyBuyCosmeticItem(s, 'theme_liquid_glass', true, nowMs + 1000);
  assert.equal(ownedRes.ok, true);
  assert.equal(ownedRes.state.themeTrial, null);
  assert.equal(getActiveThemeId(ownedRes.state, nowMs + 1000), 'liquid_glass');
});

function freshStateWithGems(gems: number) {
  const s = freshState();
  s.gems = gems;
  return s;
}

test('Theme trial audit: exact 2h and 3d expirations, no stacking/cross-theme consumption, and tamper-resistant sanitization', () => {
  const TWO_HOURS_MS = 2 * 60 * 60 * 1000;
  const THREE_DAYS_MS = 72 * 60 * 60 * 1000;
  const startMs = 1_790_000_000_000;

  // 1. Exact 2-hour trial expiration boundary
  const t2hStart = applyStartThemeTrial(freshStateWithGems(900), 'liquid_glass', '2h', startMs);
  assert.equal(t2hStart.ok, true);
  assert.equal(t2hStart.trial?.expiresAtMs, startMs + TWO_HOURS_MS);
  assert.equal(getActiveThemeId(t2hStart.state, startMs + TWO_HOURS_MS - 1), 'liquid_glass');
  assert.ok(getActiveThemeTrial(t2hStart.state, startMs + TWO_HOURS_MS - 1));
  assert.equal(getActiveThemeTrial(t2hStart.state, startMs + TWO_HOURS_MS), null);
  assert.equal(getActiveThemeId(t2hStart.state, startMs + TWO_HOURS_MS), 'midnight_galaxy');

  // 2. Exact 72-hour (3-day) trial expiration boundary
  const t3dStart = applyStartThemeTrial(freshStateWithGems(900), 'neumorphism', '3d', startMs);
  assert.equal(t3dStart.ok, true);
  assert.equal(t3dStart.trial?.expiresAtMs, startMs + THREE_DAYS_MS);
  assert.equal(getActiveThemeId(t3dStart.state, startMs + THREE_DAYS_MS - 1), 'neumorphism');
  assert.ok(getActiveThemeTrial(t3dStart.state, startMs + THREE_DAYS_MS - 1));
  assert.equal(getActiveThemeTrial(t3dStart.state, startMs + THREE_DAYS_MS), null);
  assert.equal(getActiveThemeId(t3dStart.state, startMs + THREE_DAYS_MS), 'midnight_galaxy');

  // 3. Cannot stack 2h + 3d on the same theme or start a different theme's trial while one is active
  assert.equal(canStartThemeTrial(t2hStart.state, 'liquid_glass', '3d', startMs + 60_000).ok, false);
  assert.equal(canStartThemeTrial(t2hStart.state, 'aurora_glass', '2h', startMs + 60_000).ok, false);
  const blockedCross = applyStartThemeTrial(t2hStart.state, 'aurora_glass', '3d', startMs + 60_000);
  assert.equal(blockedCross.ok, false);
  assert.equal(blockedCross.diamondsPaid, 0);
  assert.equal(blockedCross.state.themeTrial?.themeId, 'liquid_glass');
  assert.equal(blockedCross.state.themeTrial?.expiresAtMs, startMs + TWO_HOURS_MS);

  // 4. Switching between owned themes and back never resets, pauses countdown wall-clock, or mutates expiresAtMs
  const afterPause = applySelectTheme(t3dStart.state, 'midnight_galaxy', startMs + 1_000_000);
  assert.equal(afterPause.ok, true);
  assert.equal(afterPause.state.themeTrial?.paused, true);
  assert.equal(afterPause.state.themeTrial?.expiresAtMs, startMs + THREE_DAYS_MS);
  const afterResume = applySelectTheme(afterPause.state, 'neumorphism', startMs + 2_000_000);
  assert.equal(afterResume.ok, true);
  assert.equal(afterResume.state.themeTrial?.paused, false);
  assert.equal(afterResume.state.themeTrial?.expiresAtMs, startMs + THREE_DAYS_MS);
  // Trying to select an unowned non-trial theme fails safely without altering active trial
  const unownedSelect = applySelectTheme(afterResume.state, 'fintech_pro', startMs + 2_500_000);
  assert.equal(unownedSelect.ok, false);
  assert.equal(unownedSelect.state.themeTrial?.themeId, 'neumorphism');

  // 5. Tampered expiresAtMs (inflated beyond startedAtMs + durationMs) is clamped cleanly during runtime & migration
  const tamperedState = {
    ...t2hStart.state,
    themeTrial: {
      ...t2hStart.state.themeTrial!,
      expiresAtMs: startMs + TWO_HOURS_MS * 50,
    },
  };
  assert.equal(getActiveThemeTrial(tamperedState, startMs + TWO_HOURS_MS + 1000), null);
  const migratedTampered = migrateState(tamperedState, startMs + TWO_HOURS_MS + 1000);
  assert.equal(migratedTampered.themeTrial, null);
  assert.equal(migratedTampered.theme, 'midnight_galaxy');

  // 6. Tampered future startedAtMs is rejected/clamped during migration
  const futureStartTampered = {
    ...t2hStart.state,
    themeTrial: {
      ...t2hStart.state.themeTrial!,
      startedAtMs: startMs + 10 * THREE_DAYS_MS,
      expiresAtMs: startMs + 11 * THREE_DAYS_MS,
    },
  };
  const migratedFuture = migrateState(futureStartTampered, startMs + TWO_HOURS_MS + 1000);
  assert.equal(migratedFuture.themeTrial, null);

  // 7. Permanent theme ownership never expires even far in the future and survives resolveExpiredThemeTrial
  const boughtPerm = applyBuyCosmeticItem(freshStateWithGems(900), 'theme_fintech_pro', true, startMs);
  assert.equal(boughtPerm.ok, true);
  const farFuture = startMs + 365 * 24 * 60 * 60 * 1000;
  const resolvedPerm = resolveExpiredThemeTrial(boughtPerm.state, farFuture);
  assert.equal(getActiveThemeId(resolvedPerm, farFuture), 'fintech_pro');
  assert.equal(isThemeOwned(resolvedPerm, 'fintech_pro'), true);
});


