import React, { memo, useMemo } from 'react';
import { BOOSTERS, MAX_RANK, RANKS, SUBSCRIPTIONS } from '../../game/constants';
import {
  canBuyBooster,
  canBuySubscription,
  formatCoinsCompact,
  formatNumber,
  getActiveShopIncomeBooster,
  getActiveSubscription,
  getBoosterActivationInfo,
  getRankEligibility,
  getRecommendedBoosters,
  getRecommendedShopItems,
  getSubscriptionPrice,
  type CosmeticPreviewLoadout,
} from '../../game/rules';
import type {
  CosmeticItemDef,
  DiamondAssetDef,
  EquippedCosmetics,
  GameState,
  GameThemeId,
  ShopSubTab,
  SubscriptionTierId,
} from '../../game/types';
import {
  ArrowRight,
  Award,
  BoosterIcon,
  Calendar,
  CashCoinIcon,
  Check,
  CheckCircle2,
  Coins,
  Crown,
  GemDiamondIcon,
  RankEmblem,
  Sparkles,
  SubIcon,
  Zap,
} from '../GameIcons';
import { DiamondExclusivesShop } from '../shop/DiamondExclusivesShop';

function formatSubRemaining(ms: number): string {
  if (ms <= 0) return 'Expired';
  const totalSec = Math.floor(ms / 1000);
  const d = Math.floor(totalSec / 86_400);
  const h = Math.floor((totalSec % 86_400) / 3_600);
  const m = Math.floor((totalSec % 3_600) / 60);
  const s = totalSec % 60;
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function formatSubTimestamp(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '—';
  return new Date(ms).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

interface ShopTabProps {
  state: GameState;
  subTab: ShopSubTab;
  dayKey: string;
  serverOffsetMs?: number;
  username?: string;
  countryCode?: string;
  previewLoadout: CosmeticPreviewLoadout;
  onChangeSubTab: (sub: ShopSubTab) => void;
  onBuyRank: (rankId: number, e: React.MouseEvent<HTMLButtonElement>) => void;
  onBuySubscription: (tierId: SubscriptionTierId, e: React.MouseEvent<HTMLButtonElement>) => void;
  onClaimSubDaily: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onBuyBooster: (boosterId: string, e: React.MouseEvent<HTMLButtonElement>) => void;
  onTogglePreviewCosmetic?: (item: CosmeticItemDef) => void;
  onCancelCosmeticPreview?: () => void;
  onResetCosmeticPreview?: () => void;
  onPreviewLandmarkInCity?: (asset: DiamondAssetDef) => void;
  onBuyCosmeticItem?: (itemId: string) => void;
  onBuyCosmeticBundle?: (bundleId: string) => void;
  onEquipCosmetic?: (slot: keyof EquippedCosmetics, itemId: string | null) => void;
  onSelectTheme?: (themeId: GameThemeId) => void;
}

export const ShopTab: React.FC<ShopTabProps> = memo(({
  state,
  subTab,
  dayKey,
  serverOffsetMs = 0,
  username = 'Governor',
  countryCode = 'PK',
  previewLoadout,
  onChangeSubTab,
  onBuyRank,
  onBuySubscription,
  onClaimSubDaily,
  onBuyBooster,
  onTogglePreviewCosmetic,
  onCancelCosmeticPreview,
  onResetCosmeticPreview,
  onPreviewLandmarkInCity,
  onBuyCosmeticItem,
  onBuyCosmeticBundle,
  onEquipCosmetic,
  onSelectTheme,
}) => {
  const nowMs = (state.t || Date.now()) + serverOffsetMs;
  const currentRankNum = Math.max(1, Math.min(MAX_RANK, Math.floor(state.rank || 1)));
  const currentRank = RANKS[currentRankNum] || RANKS[1];
  const activeIncomeBoost = useMemo(() => getActiveShopIncomeBooster(state, nowMs), [state, nowMs]);
  const activeSub = useMemo(() => getActiveSubscription(state, nowMs), [state, nowMs]);
  const canClaimDaily = !!activeSub && activeSub.lastClaimDay !== dayKey;

  const shopRec = useMemo(() => getRecommendedShopItems(state, nowMs), [state, nowMs]);
  const boosterRec = useMemo(() => getRecommendedBoosters(state, nowMs), [state, nowMs]);

  const activePromoSub = useMemo(
    () => SUBSCRIPTIONS.find((sub) => getSubscriptionPrice(state, sub, nowMs).promoActive),
    [state, nowMs],
  );
  const activePromoPrice = useMemo(
    () => (activePromoSub ? getSubscriptionPrice(state, activePromoSub, nowMs) : null),
    [activePromoSub, state, nowMs],
  );

  const safeGems = Math.max(0, Math.floor(Number.isFinite(state.gems) ? state.gems : 0));
  const safeCash = Math.max(0, Math.floor(Number.isFinite(state.cash) ? state.cash : 0));
  const isRegularWing = subTab !== 'diamond';

  return (
    <div className="store-shell" data-testid="shop-marketplace">
      {/* Ref 1 Store Bar: STORE title + clean Coin & Diamond balance counters */}
      <div className="store-topbar">
        <div className="store-topbar-title">
          <span className="store-wordmark">STORE</span>
          <span className="store-wing-tag">
            {isRegularWing ? 'Regular Coin Store' : 'Diamond Marketplace'}
          </span>
        </div>
        <div className="store-balances">
          <span className="store-bal-chip store-bal-chip--dia" title="Diamond Balance">
            <GemDiamondIcon size={15} />
            <b>{safeGems.toLocaleString('en-US')}</b>
            <small>Diamonds</small>
          </span>
          <span className="store-bal-chip store-bal-chip--coin" title="Coin Balance">
            <CashCoinIcon size={15} />
            <b>{formatNumber(safeCash)}</b>
            <small>Coins</small>
          </span>
        </div>
      </div>

      {/* 1. TWO-WING MAIN SHOP NAVIGATION */}
      <div className="shop-wings" role="group" aria-label="Main Shop Navigation">
        <button
          type="button"
          className={`shop-wing-btn shop-wing-btn--coins ${isRegularWing ? 'on' : ''}`}
          data-testid="shop-wing-regular"
          onClick={() => {
            if (!isRegularWing) onChangeSubTab('rank');
          }}
        >
          <b>
            <CashCoinIcon size={16} />
            <span>Regular Shop</span>
          </b>
          <small>Ranks, Subscriptions, National Boosters &amp; Economy Items</small>
        </button>

        <button
          type="button"
          className={`shop-wing-btn shop-wing-btn--diamond ${!isRegularWing ? 'on' : ''}`}
          data-testid="shop-wing-diamond"
          onClick={() => onChangeSubTab('diamond')}
        >
          <b>
            <GemDiamondIcon size={16} />
            <span>Diamond Store</span>
          </b>
          <small>Profile FX, Themes, Badges, Animations &amp; 3D Landmarks</small>
        </button>
      </div>

      {!isRegularWing && (
        <div className="store-dia-promo" data-testid="diamond-store-banner">
          <div>
            <h3>Get More Diamonds</h3>
            <p>Unlock premium features, signature collections &amp; 3D capital monuments!</p>
            <button
              type="button"
              className="store-dia-cta"
              onClick={() => onChangeSubTab('sub')}
            >
              <span>View Plans</span>
              <ArrowRight size={14} />
            </button>
          </div>
          <div className="store-dia-visual" aria-hidden="true">
            <GemDiamondIcon size={44} />
            <GemDiamondIcon size={28} />
          </div>
        </div>
      )}

      {isRegularWing && (
        <div className="subtabs">
          <button type="button" className={subTab === 'rank' ? 'on' : ''} onClick={() => onChangeSubTab('rank')}>
            <Award size={14} />
            <span>Ranks</span>
          </button>
          <button type="button" className={subTab === 'sub' ? 'on' : ''} onClick={() => onChangeSubTab('sub')}>
            <Crown size={14} />
            <span>Subscription</span>
            {activePromoPrice?.promoActive && <em>−{activePromoPrice.discountPct}%</em>}
          </button>
          <button type="button" className={subTab === 'boost' ? 'on' : ''} onClick={() => onChangeSubTab('boost')}>
            <Zap size={14} />
            <span>Boosters</span>
          </button>
        </div>
      )}

      {!isRegularWing ? (
        <DiamondExclusivesShop
          state={state}
          username={username}
          countryCode={countryCode}
          previewLoadout={previewLoadout}
          onTogglePreviewItem={(item) => onTogglePreviewCosmetic?.(item)}
          onCancelPreview={() => onCancelCosmeticPreview?.()}
          onResetToDefault={() => onResetCosmeticPreview?.()}
          onPreviewLandmarkInCity={(asset) => onPreviewLandmarkInCity?.(asset)}
          onBuyItem={(itemId) => onBuyCosmeticItem?.(itemId)}
          onBuyBundle={(bundleId) => onBuyCosmeticBundle?.(bundleId)}
          onEquipCosmetic={(slot, itemId) => onEquipCosmetic?.(slot, itemId)}
          onSelectTheme={(themeId) => onSelectTheme?.(themeId)}
        />
      ) : subTab === 'rank' ? (
        <div>
          <div className="rk-hero">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
              <RankEmblem rank={currentRank.id} size={30} />
              <span>
                <small className="dim" style={{ display: 'block', fontSize: 11 }}>
                  Current Sovereign Rank ({currentRank.id}/{MAX_RANK})
                </small>
                <b style={{ fontSize: 15 }}>{currentRank.n}</b>
              </span>
            </span>
            <span style={{ textAlign: 'right' }}>
              <small className="dim" style={{ display: 'block', fontSize: 11 }}>
                Permanent Income Bonus
              </small>
              <b className="ok" style={{ fontSize: 15 }}>
                +{currentRank.incomeBonusPct}% income
              </b>
            </span>
          </div>

          <div className="list g2">
            {RANKS.slice(1).map((r) => {
              const elig = getRankEligibility(state, r.id);
              const owned = elig.alreadyOwned;
              const isNext = r.id === currentRankNum + 1;
              const isRec = shopRec.nextRankId === r.id;

              return (
                <div
                  key={r.id}
                  className={`row rank-row${isRec ? ' rec-card' : ''}`}
                  style={{ '--c': r.c } as React.CSSProperties}
                >
                  <div className="em">
                    <RankEmblem rank={r.id} size={28} />
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <h2>
                      <span>
                        {r.id}. {r.n}
                      </span>
                      <span className="lv">+{r.incomeBonusPct}% inc</span>
                      {r.id > 1 && (r.rewardCoins ?? 0) > 0 && (
                        <span className="lv" style={{ borderColor: 'rgba(255,194,61,0.45)', color: 'var(--gold)' }}>
                          +₨ {formatCoinsCompact(r.rewardCoins ?? 0)}
                        </span>
                      )}
                      {r.id > 1 && (r.rewardGems ?? 0) > 0 && (
                        <span className="lv" style={{ borderColor: 'rgba(2,132,199,0.3)', color: 'var(--cy)', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                          +{r.rewardGems ?? 0} <GemDiamondIcon size={11} />
                        </span>
                      )}
                    </h2>
                    {isRec && (
                      <div style={{ marginTop: 3 }}>
                        <span className="rec-badge">
                          <Sparkles size={10} />
                          <span>{shopRec.rankReason}</span>
                        </span>
                      </div>
                    )}
                    <p>{r.d}</p>
                    {!owned && r.id > 1 && (
                      <div className="rk-reqs">
                        <span className={`rk-req ${elig.missingGdp === 0 ? 'met' : 'miss'}`}>
                          {elig.missingGdp === 0 ? <CheckCircle2 size={11} /> : <span className="rk-dot" />}
                          <span>GDP {formatNumber(r.minGdp)}</span>
                        </span>
                        <span className={`rk-req ${elig.missingBuildings === 0 ? 'met' : 'miss'}`}>
                          {elig.missingBuildings === 0 ? <CheckCircle2 size={11} /> : <span className="rk-dot" />}
                          <span>{r.minBuildings} Bldgs</span>
                        </span>
                        {r.minHap > 0 && (
                          <span className={`rk-req ${elig.missingHap === 0 ? 'met' : 'miss'}`}>
                            {elig.missingHap === 0 ? <CheckCircle2 size={11} /> : <span className="rk-dot" />}
                            <span>{r.minHap}% Hap</span>
                          </span>
                        )}
                        {r.minTech > 0 && (
                          <span className={`rk-req ${elig.missingTech === 0 ? 'met' : 'miss'}`}>
                            {elig.missingTech === 0 ? <CheckCircle2 size={11} /> : <span className="rk-dot" />}
                            <span>{r.minTech} Tech</span>
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                  {owned ? (
                    <span className="lv" style={{ borderColor: 'var(--mint)', color: 'var(--mint)', background: 'rgba(63,224,176,0.14)' }}>
                      Unlocked
                    </span>
                  ) : (
                    <button
                      type="button"
                      className={`btn sm ${elig.eligible ? 'gold btn-glow' : 'no'}`}
                      disabled={!elig.eligible}
                      title={elig.reason}
                      onClick={(e) => onBuyRank(r.id, e)}
                    >
                      {isNext ? (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <span>Promote ·</span>
                          <CashCoinIcon size={12} />
                          <span>{formatCoinsCompact(r.cost)} Coins</span>
                        </span>
                      ) : (
                        `Rank ${r.id - 1} req`
                      )}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : subTab === 'sub' ? (
        <div data-testid="subscription-panel">
          <div className="sub-hero-head">
            <div>
              <h2>Unlock Premium Benefits</h2>
              <p>Get the most out of your game with sovereign Coin subscriptions!</p>
            </div>
            <div className="sub-hero-crown" aria-hidden="true">
              <Crown size={34} />
            </div>
          </div>

          {activePromoSub && activePromoPrice?.promoActive && (
            <div className="promo-banner" data-testid="weekly-sub-promo">
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
                <span className="rec-badge">
                  <Sparkles size={11} />
                  <span>Weekly Flash Deal · {activePromoPrice.discountPct}% OFF</span>
                </span>
                <span className="dim" style={{ fontSize: 12 }}>
                  Ends in <b style={{ color: 'var(--gold)' }}>{formatSubRemaining(activePromoPrice.msLeft)}</b>
                </span>
              </div>
              <p style={{ margin: '6px 0 0', fontSize: 13, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 5 }}>
                <span>Weekly offer unlocked on <b>{activePromoSub.n}</b>:</span>
                <span className="price-strike" style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                  <CashCoinIcon size={12} />
                  {formatCoinsCompact(activePromoPrice.baseCost)} Coins
                </span>
                <b className="ok" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <CashCoinIcon size={13} />
                  {formatCoinsCompact(activePromoPrice.finalCost)} Coins
                </b>
              </p>
            </div>
          )}

          <div className={`gxc ${activeSub ? `sub-card sub-card--${activeSub.def.id}` : ''}`} style={{ marginBottom: 14 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
              <p style={{ display: 'flex', alignItems: 'center', gap: 6, margin: 0 }}>
                <Calendar size={15} color="var(--vio)" />
                <b>{activeSub ? 'Active Subscription' : 'Choose Your Subscription Plan'}</b>
              </p>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12.5, fontWeight: 700, color: 'var(--gold)' }}>
                <CashCoinIcon size={14} />
                <span>{formatNumber(safeCash)} Coins</span>
              </span>
            </div>
            {activeSub ? (
              <div style={{ marginTop: 8 }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
                  <span className={`sub-crest sub-crest--${activeSub.def.id}`}>
                    <span className="sub-crest-ic">
                      <SubIcon tier={activeSub.def.id} size={13} />
                    </span>
                    <span>
                      {activeSub.def.n} · {formatSubRemaining(activeSub.leftMs)} left
                    </span>
                  </span>
                  <button
                    type="button"
                    className={`btn sm ${canClaimDaily ? 'gold btn-glow' : 'no'}`}
                    disabled={!canClaimDaily}
                    onClick={onClaimSubDaily}
                  >
                    {canClaimDaily ? (
                      <>
                        <CashCoinIcon size={14} />
                        <span>
                          {activeSub.def.id === 'daily' ? 'Claim Stipend' : 'Claim Daily'} ({formatCoinsCompact(activeSub.def.dailyCash)} Coins
                        </span>
                        {activeSub.def.dailyGems > 0 && (
                          <>
                            <span>+ {activeSub.def.dailyGems}</span>
                            <GemDiamondIcon size={13} />
                          </>
                        )}
                        <span>)</span>
                      </>
                    ) : (
                      'Claimed today'
                    )}
                  </button>
                </div>
                <p className="dim" style={{ marginTop: 6, fontSize: 11.5 }}>
                  Started: {formatSubTimestamp(activeSub.startedAt)} · Expires: {formatSubTimestamp(activeSub.exp)}
                </p>
              </div>
            ) : (
              <p className="dim" style={{ marginTop: 6 }}>
                Basic Plan ({formatCoinsCompact(SUBSCRIPTIONS[0].cost)} Coins · {SUBSCRIPTIONS[0].durationLabel}), Pro Plan ({formatCoinsCompact(SUBSCRIPTIONS[1].cost)} Coins · {SUBSCRIPTIONS[1].durationLabel}), or Ultimate Plan ({formatCoinsCompact(SUBSCRIPTIONS[2].cost)} Coins · {SUBSCRIPTIONS[2].durationLabel}).
              </p>
            )}
          </div>

          <div className="sub-plan-grid">
            {SUBSCRIPTIONS.map((sub) => {
              const isCurrent = activeSub?.def.id === sub.id;
              const check = canBuySubscription(state, sub, nowMs);
              const price = getSubscriptionPrice(state, sub, nowMs);
              const isHigherTier = activeSub
                ? SUBSCRIPTIONS.findIndex((x) => x.id === sub.id) >
                  SUBSCRIPTIONS.findIndex((x) => x.id === activeSub.def.id)
                : false;
              const isLowerTierBlocked = Boolean(activeSub && !isHigherTier && !isCurrent);
              const isBestValue = sub.id === 'daily';
              const shortfall = !isCurrent && !isLowerTierBlocked && check.shortfall ? check.shortfall : 0;
              const incomePct = Math.round((sub.incomeMult - 1) * 100);
              const discPct = Math.round(sub.discountRate * 100);
              const perks = [
                `+${incomePct}% Tax & Economy Income`,
                `-${discPct}% Build & Repair Costs`,
                sub.dailyGems > 0
                  ? `${formatCoinsCompact(sub.dailyCash)} Coins + ${sub.dailyGems} Diamonds/day`
                  : `${formatCoinsCompact(sub.dailyCash)} Coins Stipend`,
                `${sub.periodLabel} Leaderboard Crest`,
              ];

              return (
                <article
                  key={sub.id}
                  data-testid={`sub-plan-${sub.id}`}
                  className={`sub-plan-card sub-card sub-card--${sub.id}${isBestValue ? ' is-featured' : ''}${isCurrent ? ' is-active' : ''}`}
                >
                  {isBestValue && <span className="sub-best-badge">Best Value</span>}
                  {price.promoActive && (
                    <span className="sub-deal-badge">−{price.discountPct}% Off</span>
                  )}
                  <div className="sub-plan-emblem">
                    <SubIcon tier={sub.id} size={22} />
                  </div>
                  <h3>{sub.n}</h3>
                  <span className="sub-plan-dur">{sub.durationLabel}</span>
                  <div className="sub-plan-price">
                    <CashCoinIcon size={18} />
                    <strong>{formatCoinsCompact(price.finalCost)}</strong>
                  </div>
                  {price.promoActive && (
                    <div className="sub-plan-strike">
                      {formatCoinsCompact(price.baseCost)} Coins
                    </div>
                  )}
                  <ul className="sub-plan-perks">
                    {perks.map((perk) => (
                      <li key={perk}>
                        <Check size={13} color="var(--mint)" strokeWidth={2.8} />
                        <span>{perk}</span>
                      </li>
                    ))}
                  </ul>
                  {shortfall > 0 && (
                    <p className="sub-plan-shortfall">
                      Need {formatCoinsCompact(shortfall)} more Coins
                    </p>
                  )}
                  {isCurrent ? (
                    <span className="sub-plan-active-pill">
                      <CheckCircle2 size={14} />
                      <span>Active Plan</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      className={`sub-plan-cta ${check.ok ? 'is-ready' : 'is-disabled'}`}
                      disabled={isLowerTierBlocked}
                      aria-disabled={!check.ok}
                      title={check.reason}
                      onClick={(e) => onBuySubscription(sub.id, e)}
                    >
                      {isLowerTierBlocked
                        ? 'Lower Tier'
                        : isHigherTier
                          ? 'Upgrade'
                          : 'Subscribe'}
                    </button>
                  )}
                </article>
              );
            })}
          </div>

          {(() => {
            const subLogs = (state.gx?.log || []).filter((entry) => entry.startsWith('Subscription:'));
            if (!subLogs.length) return null;
            return (
              <div className="gxc" style={{ marginTop: 12 }}>
                <p style={{ fontWeight: 700, fontSize: 12.5, marginBottom: 4 }}>
                  Recent Subscription Transactions
                </p>
                {subLogs.map((entry, idx) => (
                  <p key={`${idx}-${entry}`} className="dim" style={{ fontSize: 12 }}>
                    {entry}
                  </p>
                ))}
              </div>
            );
          })()}
        </div>
      ) : (
        <div>
          <div className="gxc" style={{ marginBottom: 10 }}>
            <p style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Coins size={15} color="var(--gold)" />
              <b>National Boosters (7 Categories)</b>
            </p>
            <p className="dim">
              Only <b>1 income multiplier booster</b> (Income Boost or Growth Boost) can run at a time, combined temporary multipliers are capped at <b>×2.5</b>, and each booster enforces daily activation limits &amp; cooldowns.
            </p>
            {activeIncomeBoost.active && (
              <p className="ok" style={{ marginTop: 4 }}>
                Income Multiplier Active: ×{activeIncomeBoost.mult} ({activeIncomeBoost.leftSec}s left)
              </p>
            )}
            {!!state.activeFx?.taxSurge && (
              <p className="ok" style={{ marginTop: 4 }}>
                Tax Collection Boost Primed: +30% bonus on your next Collect tax (capped at 2m base income)
              </p>
            )}
          </div>

          <div className="list g2">
            {BOOSTERS.map((b) => {
              const info = getBoosterActivationInfo(state, b.id, nowMs);
              const check = canBuyBooster(state, b, nowMs);
              const recReason = boosterRec[b.id];
              const priceLabel = (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <CashCoinIcon size={12} />
                  <span>{formatCoinsCompact(b.cost)} Coins</span>
                </span>
              );
              const statusLabel = info.active && b.dur > 0
                ? `Active ${info.activeLeftSec}s`
                : check.cooldownLeftSec > 0
                  ? `${check.cooldownLeftSec}s CD`
                  : b.isIncomeBoost && activeIncomeBoost.active
                    ? 'Income Active'
                    : b.id === 'tax_boost' && state.activeFx?.taxSurge
                      ? 'Primed'
                      : info.usedToday >= info.dailyLimit
                        ? `Limit ${info.usedToday}/${info.dailyLimit}`
                        : null;

              return (
                <div
                  key={b.id}
                  className={`row${recReason ? ' rec-card' : ''}`}
                  style={{ '--c': b.tier === 'rare' ? 'var(--gold)' : 'var(--cy)' } as React.CSSProperties}
                >
                  <div className="em">
                    <BoosterIcon id={b.id} size={23} />
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <h2>
                      <span>{b.n}</span>
                      <span className="lv">{b.effectLabel}</span>
                      {recReason && (
                        <span className="rec-badge">
                          <Sparkles size={10} />
                          <span>{recReason}</span>
                        </span>
                      )}
                    </h2>
                    <p>{b.d}</p>
                    <div className="bst-meta">
                      <span>
                        Daily: <b style={{ color: info.usedToday >= info.dailyLimit ? 'var(--pink)' : 'var(--tx)' }}>{info.usedToday}/{info.dailyLimit}</b>
                      </span>
                      <span>Cooldown: {Math.round(b.cd / 60)}m</span>
                      {info.active && b.dur > 0 && <span className="ok">{info.activeLeftSec}s remaining</span>}
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`btn sm ${check.ok ? 'mint' : 'no'}`}
                    disabled={!check.ok}
                    title={check.reason}
                    onClick={(e) => onBuyBooster(b.id, e)}
                  >
                    {statusLabel || priceLabel}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}, (prev, next) => {
  if (
    prev.subTab !== next.subTab ||
    prev.dayKey !== next.dayKey ||
    prev.serverOffsetMs !== next.serverOffsetMs ||
    prev.username !== next.username ||
    prev.countryCode !== next.countryCode ||
    prev.previewLoadout !== next.previewLoadout ||
    prev.onChangeSubTab !== next.onChangeSubTab ||
    prev.onBuyRank !== next.onBuyRank ||
    prev.onBuySubscription !== next.onBuySubscription ||
    prev.onClaimSubDaily !== next.onClaimSubDaily ||
    prev.onBuyBooster !== next.onBuyBooster ||
    prev.onTogglePreviewCosmetic !== next.onTogglePreviewCosmetic ||
    prev.onCancelCosmeticPreview !== next.onCancelCosmeticPreview ||
    prev.onResetCosmeticPreview !== next.onResetCosmeticPreview ||
    prev.onPreviewLandmarkInCity !== next.onPreviewLandmarkInCity ||
    prev.onBuyCosmeticItem !== next.onBuyCosmeticItem ||
    prev.onBuyCosmeticBundle !== next.onBuyCosmeticBundle ||
    prev.onEquipCosmetic !== next.onEquipCosmetic ||
    prev.onSelectTheme !== next.onSelectTheme
  ) {
    return false;
  }
  const p = prev.state;
  const n = next.state;
  if (
    p.cash !== n.cash ||
    p.gems !== n.gems ||
    p.rank !== n.rank ||
    p.b !== n.b ||
    p.tech !== n.tech ||
    p.gx?.lvl !== n.gx?.lvl ||
    p.gx?.log !== n.gx?.log ||
    p.sub !== n.sub ||
    p.subPromo !== n.subPromo ||
    p.activeFx !== n.activeFx ||
    p.boosterCd !== n.boosterCd ||
    p.cos !== n.cos ||
    p.cosEq !== n.cosEq ||
    p.theme !== n.theme
  ) {
    return false;
  }
  if (prev.subTab === 'diamond') {
    return true;
  }
  const pNow = (p.t || 0) + (prev.serverOffsetMs || 0);
  const nNow = (n.t || 0) + (next.serverOffsetMs || 0);
  const pSubActive = !!getActiveSubscription(p, pNow);
  const nSubActive = !!getActiveSubscription(n, nNow);
  if (pSubActive !== nSubActive) return false;
  const pPromoActive = (p.subPromo?.exp || 0) > pNow;
  const nPromoActive = (n.subPromo?.exp || 0) > nNow;
  if (pPromoActive !== nPromoActive) return false;
  if (prev.subTab === 'rank') {
    return Math.round(p.hap) === Math.round(n.hap) && Math.round(p.pop) === Math.round(n.pop);
  }
  if (prev.subTab === 'sub') {
    if (pSubActive || nSubActive || pPromoActive || nPromoActive) {
      return Math.floor(pNow / 1000) === Math.floor(nNow / 1000);
    }
    return true;
  }
  if (getActiveShopIncomeBooster(p, pNow).active || getActiveShopIncomeBooster(n, nNow).active) {
    return Math.floor(pNow / 1000) === Math.floor(nNow / 1000);
  }
  for (const b of BOOSTERS) {
    const pInfo = getBoosterActivationInfo(p, b.id, pNow);
    const nInfo = getBoosterActivationInfo(n, b.id, nNow);
    if (pInfo.active || nInfo.active || pInfo.cooldownLeftSec > 0 || nInfo.cooldownLeftSec > 0) {
      return Math.floor(pNow / 1000) === Math.floor(nNow / 1000);
    }
  }
  return true;
});
