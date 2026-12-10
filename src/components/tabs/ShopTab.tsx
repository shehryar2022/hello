import React, { memo, useMemo } from 'react';
import {
  BOOSTERS,
  MAX_CONSTRUCTION_QUEUE,
  MAX_CONSTRUCTION_QUEUE_CAP,
  MAX_RANK,
  QUEUE_SUBSCRIPTIONS,
  RANKS,
  SUBSCRIPTIONS,
} from '../../game/constants';
import {
  canBuyBooster,
  canBuyQueueSubscription,
  canBuySubscription,
  formatBuddyCoins,
  formatCoinsCompact,
  formatNumber,
  getActiveQueueSubscription,
  getActiveShopIncomeBooster,
  getActiveSubscription,
  getBoosterActivationInfo,
  getMaxConstructionQueueSlots,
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
  QueueSubscriptionTierId,
  ShopSubTab,
  SubscriptionTierId,
  ThemeTrialDurationKey,
} from '../../game/types';
import {
  ArrowRight,
  Award,
  BoosterIcon,
  BuddyCoinIcon,
  Calendar,
  CashCoinIcon,
  Check,
  CheckCircle2,
  Clock,
  Coins,
  Crown,
  GemDiamondIcon,
  Hammer,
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
  uid?: string | null;
  subTab: ShopSubTab;
  dayKey: string;
  serverOffsetMs?: number;
  username?: string;
  countryCode?: string;
  avatarUrl?: string | null;
  previewLoadout: CosmeticPreviewLoadout;
  onChangeSubTab: (sub: ShopSubTab) => void;
  onBuyRank: (rankId: number, e: React.MouseEvent<HTMLButtonElement>) => void;
  onBuySubscription: (tierId: SubscriptionTierId, e: React.MouseEvent<HTMLButtonElement>) => void;
  onBuyQueueSubscription?: (tierId: QueueSubscriptionTierId, e: React.MouseEvent<HTMLButtonElement>) => void;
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
  onStartThemeTrial?: (themeId: GameThemeId, durationKey: ThemeTrialDurationKey) => void;
}

export const ShopTab: React.FC<ShopTabProps> = memo(({
  state,
  uid = null,
  subTab,
  dayKey,
  serverOffsetMs = 0,
  username = 'Governor',
  countryCode = 'PK',
  avatarUrl = null,
  previewLoadout,
  onChangeSubTab,
  onBuyRank,
  onBuySubscription,
  onBuyQueueSubscription,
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
  onStartThemeTrial,
}) => {
  const nowMs = state.t || Date.now() + serverOffsetMs;
  const currentRankNum = Math.max(1, Math.min(MAX_RANK, Math.floor(state.rank || 1)));
  const currentRank = RANKS[currentRankNum] || RANKS[1];
  const activeIncomeBoost = useMemo(() => getActiveShopIncomeBooster(state, nowMs), [state, nowMs]);
  const activeSub = useMemo(() => getActiveSubscription(state, nowMs), [state, nowMs]);
  const activeQueueSub = useMemo(() => getActiveQueueSubscription(state, nowMs), [state, nowMs]);
  const maxQueueSlots = useMemo(() => getMaxConstructionQueueSlots(state, nowMs), [state, nowMs]);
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
  const safeBuddyCoins = Number.isFinite(state.buddyCoins) ? Math.max(0, Number(state.buddyCoins)) : 0;
  const isRegularWing = subTab !== 'diamond';

  return (
    <div className="store-shell" data-testid="shop-marketplace">
      {/* Store Bar: STORE title + clean 3-currency balance counters */}
      <div className="store-topbar">
        <div className="store-topbar-title">
          <span className="store-wordmark">STORE</span>
          <span className="store-wing-tag">
            {isRegularWing ? 'Regular Store & Subscriptions' : 'Diamond Marketplace'}
          </span>
        </div>
        <div className="store-balances" data-testid="store-currency-bar">
          <span className="store-bal-chip store-bal-chip--dia" title="Diamond Balance (Queue Passes, Exclusives & Crates)">
            <GemDiamondIcon size={15} className="li-gem-gleam" />
            <b>{safeGems.toLocaleString('en-US')}</b>
            <small>Diamonds</small>
          </span>
          <span className="store-bal-chip store-bal-chip--buddy" title="Buddy Coins (Earned via mutual Friends Buddy Streak DMs)">
            <BuddyCoinIcon size={15} className="li-buddy-gleam" />
            <b data-testid="store-buddy-balance">{formatBuddyCoins(safeBuddyCoins)}</b>
            <small>Buddy Coins</small>
          </span>
          <span className="store-bal-chip store-bal-chip--coin" title="Sovereign Coins Balance">
            <CashCoinIcon size={15} />
            <b>{formatNumber(safeCash)}</b>
            <small>Sovereign Coins</small>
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
          <small>Ranks, Buddy Coin Subscriptions, Queue Passes &amp; Boosters</small>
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
            <h3>Expand Queue Slots &amp; Collectibles</h3>
            <p>Use Diamonds for Construction Queue Passes (up to 20 slots), signature collections &amp; 3D capital monuments!</p>
            <button
              type="button"
              className="store-dia-cta"
              onClick={() => onChangeSubTab('sub')}
            >
              <span>View Queue &amp; Sub Plans</span>
              <ArrowRight size={14} />
            </button>
          </div>
          <div className="store-dia-visual" aria-hidden="true">
            <GemDiamondIcon size={44} className="li-gem-gleam" />
            <GemDiamondIcon size={28} className="li-gem-gleam" />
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
            <span>Subscriptions</span>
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
          uid={uid}
          serverOffsetMs={serverOffsetMs}
          username={username}
          countryCode={countryCode}
          avatarUrl={avatarUrl}
          previewLoadout={previewLoadout}
          onTogglePreviewItem={(item) => onTogglePreviewCosmetic?.(item)}
          onCancelPreview={() => onCancelCosmeticPreview?.()}
          onResetToDefault={() => onResetCosmeticPreview?.()}
          onPreviewLandmarkInCity={(asset) => onPreviewLandmarkInCity?.(asset)}
          onBuyItem={(itemId) => onBuyCosmeticItem?.(itemId)}
          onBuyBundle={(bundleId) => onBuyCosmeticBundle?.(bundleId)}
          onEquipCosmetic={(slot, itemId) => onEquipCosmetic?.(slot, itemId)}
          onSelectTheme={(themeId) => onSelectTheme?.(themeId)}
          onStartThemeTrial={(themeId, durationKey) => onStartThemeTrial?.(themeId, durationKey)}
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
                  <div className={`em${!owned && elig.eligible ? ' li-store-new' : ''}`}>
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
              <h2>Buddy Coin Subscriptions</h2>
              <p>
                Earn <b>+1 Buddy Coin/day</b> via mutual Friends Buddy Streak DMs (Asia/Karachi calendar day) and unlock Premium Benefits!
              </p>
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
                  <BuddyCoinIcon size={12} />
                  {formatBuddyCoins(activePromoPrice.baseCost)} Buddy Coins
                </span>
                <b className="ok" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <BuddyCoinIcon size={13} />
                  {formatBuddyCoins(activePromoPrice.finalCost)} Buddy Coins
                </b>
              </p>
            </div>
          )}

          <div className={`gxc ${activeSub ? `sub-card sub-card--${activeSub.def.id}` : ''}`} style={{ marginBottom: 14 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
              <p style={{ display: 'flex', alignItems: 'center', gap: 6, margin: 0 }}>
                <Calendar size={15} color="var(--vio)" />
                <b>{activeSub ? 'Active Premium Benefits Plan' : 'Choose Your Buddy Coin Plan'}</b>
              </p>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12.5, fontWeight: 700, color: '#0f766e' }}>
                <BuddyCoinIcon size={14} />
                <span>{formatBuddyCoins(safeBuddyCoins)} Buddy Coins</span>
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
                        <CashCoinIcon size={14} className="li-reward-ready" />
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
                Basic Plan ({formatBuddyCoins(SUBSCRIPTIONS[0].cost)} Buddy Coins · {SUBSCRIPTIONS[0].durationLabel}), Pro Plan ({formatBuddyCoins(SUBSCRIPTIONS[1].cost)} Buddy Coins · {SUBSCRIPTIONS[1].durationLabel}), or Ultimate Plan ({formatBuddyCoins(SUBSCRIPTIONS[2].cost)} Buddy Coins · {SUBSCRIPTIONS[2].durationLabel}). Sovereign Coins &amp; Diamonds never pay for these plans.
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
                  ? `${formatCoinsCompact(sub.dailyCash)} Coins + ${sub.dailyGems} Diamond${sub.dailyGems === 1 ? '' : 's'}/day`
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
                  <div className={`sub-plan-emblem${!isCurrent && check.ok ? ' li-store-new' : ''}`}>
                    <SubIcon tier={sub.id} size={22} />
                  </div>
                  <h3>{sub.n}</h3>
                  <span className="sub-plan-dur">{sub.durationLabel}</span>
                  <div className="sub-plan-price">
                    <BuddyCoinIcon size={18} />
                    <strong>{formatBuddyCoins(price.finalCost)}</strong>
                    <span className="sub-plan-unit">Buddy Coins</span>
                  </div>
                  {price.promoActive && (
                    <div className="sub-plan-strike">
                      {formatBuddyCoins(price.baseCost)} Buddy Coins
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
                      Need {formatBuddyCoins(shortfall)} more Buddy Coins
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

          {/* Construction Queue Subscriptions (Diamonds ONLY) */}
          <section
            id="queue-passes"
            className="qsub-section"
            data-testid="queue-subscriptions-panel"
          >
            <div className="sub-hero-head sub-hero-head--dia">
              <div>
                <h2>Construction Queue Passes</h2>
                <p>
                  Expand parallel building capacity from <b>{MAX_CONSTRUCTION_QUEUE}</b> up to <b>{MAX_CONSTRUCTION_QUEUE_CAP} slots</b> using <b>Diamonds</b>. Active queued builds always finish safely if a pass expires.
                </p>
              </div>
              <div className="sub-hero-crown sub-hero-crown--dia" aria-hidden="true">
                <Hammer size={32} />
              </div>
            </div>

            <div className="gxc" style={{ marginBottom: 14 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
                <p style={{ display: 'flex', alignItems: 'center', gap: 6, margin: 0 }}>
                  <Clock size={15} color="var(--cy)" />
                  <b>
                    Current Capacity: {maxQueueSlots} / {MAX_CONSTRUCTION_QUEUE_CAP} Active Queue Slots
                  </b>
                </p>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12.5, fontWeight: 700, color: 'var(--cy)' }}>
                  <GemDiamondIcon size={14} />
                  <span>{safeGems.toLocaleString('en-US')} Diamonds</span>
                </span>
              </div>
              {activeQueueSub ? (
                <div style={{ marginTop: 8 }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
                    <span className="qsub-active-pill">
                      <Hammer size={13} />
                      <span>
                        {activeQueueSub.def.n} (+{activeQueueSub.slotsBonus} slots) · {formatSubRemaining(activeQueueSub.leftMs)} left
                      </span>
                    </span>
                  </div>
                  <p className="dim" style={{ marginTop: 6, fontSize: 11.5 }}>
                    Started: {formatSubTimestamp(activeQueueSub.startedAt)} · Expires: {formatSubTimestamp(activeQueueSub.exp)}
                  </p>
                </div>
              ) : (
                <p className="dim" style={{ marginTop: 6 }}>
                  Base queue includes {MAX_CONSTRUCTION_QUEUE} active slots. Activate a Diamond Queue Pass to run 7, 10, or 20 builds in parallel.
                </p>
              )}
            </div>

            <div className="sub-plan-grid">
              {QUEUE_SUBSCRIPTIONS.map((q) => {
                const isCurrent = activeQueueSub?.def.id === q.id;
                const qCheck = canBuyQueueSubscription(state, q, nowMs);
                const isHigher = activeQueueSub ? q.slotsBonus > activeQueueSub.slotsBonus : false;
                const isLowerOrSameBlocked = Boolean(activeQueueSub && !isHigher && !isCurrent);
                const totalSlots = Math.min(MAX_CONSTRUCTION_QUEUE_CAP, MAX_CONSTRUCTION_QUEUE + q.slotsBonus);
                const shortfall = !isCurrent && !isLowerOrSameBlocked && qCheck.shortfall ? qCheck.shortfall : 0;

                return (
                  <article
                    key={q.id}
                    data-testid={`queue-plan-${q.id}`}
                    className={`sub-plan-card sub-card sub-card--queue${q.id === 'q_7d' ? ' is-featured' : ''}${isCurrent ? ' is-active' : ''}`}
                  >
                    {q.id === 'q_7d' && <span className="sub-best-badge">Max Capacity</span>}
                    <div className={`sub-plan-emblem sub-plan-emblem--dia${!isCurrent && qCheck.ok ? ' li-store-new' : ''}`}>
                      <GemDiamondIcon size={22} className="li-gem-gleam" />
                    </div>
                    <h3>{q.n}</h3>
                    <span className="sub-plan-dur">{q.durationLabel}</span>
                    <div className="sub-plan-price">
                      <GemDiamondIcon size={18} />
                      <strong>{q.cost.toLocaleString('en-US')}</strong>
                      <span className="sub-plan-unit">Diamonds</span>
                    </div>
                    <ul className="sub-plan-perks">
                      <li>
                        <Check size={13} color="var(--cy)" strokeWidth={2.8} />
                        <span>+{q.slotsBonus} extra queue slots ({totalSlots} total)</span>
                      </li>
                      <li>
                        <Check size={13} color="var(--cy)" strokeWidth={2.8} />
                        <span>Runs in parallel across all sectors</span>
                      </li>
                      <li>
                        <Check size={13} color="var(--cy)" strokeWidth={2.8} />
                        <span>Queued builds finish safely after expiry</span>
                      </li>
                    </ul>
                    {shortfall > 0 && (
                      <p className="sub-plan-shortfall">
                        Need {shortfall.toLocaleString('en-US')} more Diamonds
                      </p>
                    )}
                    {isCurrent ? (
                      <span className="sub-plan-active-pill">
                        <CheckCircle2 size={14} />
                        <span>Active Pass</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        className={`sub-plan-cta ${qCheck.ok ? 'is-ready' : 'is-disabled'}`}
                        disabled={isLowerOrSameBlocked}
                        aria-disabled={!qCheck.ok}
                        title={qCheck.reason}
                        onClick={(e) => onBuyQueueSubscription?.(q.id, e)}
                      >
                        {isLowerOrSameBlocked
                          ? 'Active Tier Higher'
                          : isHigher
                            ? 'Upgrade Queue Pass'
                            : 'Unlock Slots'}
                      </button>
                    )}
                  </article>
                );
              })}
            </div>
          </section>

          {(() => {
            const subLogs = (state.gx?.log || []).filter(
              (entry) => entry.startsWith('Subscription:') || entry.startsWith('Queue Pass:'),
            );
            if (!subLogs.length) return null;
            return (
              <div className="gxc" style={{ marginTop: 12 }}>
                <p style={{ fontWeight: 700, fontSize: 12.5, marginBottom: 4 }}>
                  Recent Subscription &amp; Queue Pass Transactions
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
                  <div className={`em${check.ok && !info.active ? ' li-store-new' : info.active ? ' li-bldg-active' : ''}`}>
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
    prev.uid !== next.uid ||
    prev.subTab !== next.subTab ||
    prev.dayKey !== next.dayKey ||
    prev.serverOffsetMs !== next.serverOffsetMs ||
    prev.username !== next.username ||
    prev.countryCode !== next.countryCode ||
    prev.avatarUrl !== next.avatarUrl ||
    prev.previewLoadout !== next.previewLoadout ||
    prev.onChangeSubTab !== next.onChangeSubTab ||
    prev.onBuyRank !== next.onBuyRank ||
    prev.onBuySubscription !== next.onBuySubscription ||
    prev.onBuyQueueSubscription !== next.onBuyQueueSubscription ||
    prev.onClaimSubDaily !== next.onClaimSubDaily ||
    prev.onBuyBooster !== next.onBuyBooster ||
    prev.onTogglePreviewCosmetic !== next.onTogglePreviewCosmetic ||
    prev.onCancelCosmeticPreview !== next.onCancelCosmeticPreview ||
    prev.onResetCosmeticPreview !== next.onResetCosmeticPreview ||
    prev.onPreviewLandmarkInCity !== next.onPreviewLandmarkInCity ||
    prev.onBuyCosmeticItem !== next.onBuyCosmeticItem ||
    prev.onBuyCosmeticBundle !== next.onBuyCosmeticBundle ||
    prev.onEquipCosmetic !== next.onEquipCosmetic ||
    prev.onSelectTheme !== next.onSelectTheme ||
    prev.onStartThemeTrial !== next.onStartThemeTrial
  ) {
    return false;
  }
  const p = prev.state;
  const n = next.state;
  if (
    p.cash !== n.cash ||
    p.gems !== n.gems ||
    (p.buddyCoins || 0) !== (n.buddyCoins || 0) ||
    p.rank !== n.rank ||
    p.b !== n.b ||
    p.tech !== n.tech ||
    p.gx?.lvl !== n.gx?.lvl ||
    p.gx?.log !== n.gx?.log ||
    p.sub !== n.sub ||
    p.queueSub !== n.queueSub ||
    p.subPromo !== n.subPromo ||
    p.activeFx !== n.activeFx ||
    p.boosterCd !== n.boosterCd ||
    p.cos !== n.cos ||
    p.cosEq !== n.cosEq ||
    p.theme !== n.theme ||
    p.themeTrial !== n.themeTrial
  ) {
    return false;
  }
  if (prev.subTab === 'diamond') {
    if (p.themeTrial || n.themeTrial) {
      return Math.floor((p.t || 0) / 1000) === Math.floor((n.t || 0) / 1000);
    }
    return true;
  }
  const pNow = p.t || 0;
  const nNow = n.t || 0;
  const pSubActive = !!getActiveSubscription(p, pNow);
  const nSubActive = !!getActiveSubscription(n, nNow);
  if (pSubActive !== nSubActive) return false;
  const pQSubActive = !!getActiveQueueSubscription(p, pNow);
  const nQSubActive = !!getActiveQueueSubscription(n, nNow);
  if (pQSubActive !== nQSubActive) return false;
  const pPromoActive = (p.subPromo?.exp || 0) > pNow;
  const nPromoActive = (n.subPromo?.exp || 0) > nNow;
  if (pPromoActive !== nPromoActive) return false;
  if (prev.subTab === 'rank') {
    return Math.round(p.hap) === Math.round(n.hap) && Math.round(p.pop) === Math.round(n.pop);
  }
  if (prev.subTab === 'sub') {
    if (pSubActive || nSubActive || pQSubActive || nQSubActive || pPromoActive || nPromoActive) {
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
