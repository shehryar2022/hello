import React, { memo, useMemo } from 'react';
import { GDP_TARGET, MAX_RANK, RANKS } from '../game/constants';
import {
  MILESTONES,
  computeEconomySnapshot,
  formatNumber,
  getActiveShopIncomeBooster,
  getActiveSubscription,
  getBoosterActivationInfo,
} from '../game/rules';
import { getEquippedCosmetics } from '../game/cosmetics';
import type {
  BuildingPolicyId,
  CityTimeMode,
  CityWeatherMode,
  GameState,
  GraphicsSettings,
  RuntimePerfStats,
  TabId,
} from '../game/types';
import { City3D } from './City3D';
import { CosmeticCardWrap } from './CosmeticIdentity';
import { useThemeDesignSystem } from '../themes/ThemeContext';
import { AnimatedNumber, ProgressIndicator } from './ui';
import {
  Activity,
  Award,
  Briefcase,
  CashCoinIcon,
  ChevronRight,
  Coins,
  Flame,
  GemDiamondIcon,
  Home,
  Shield,
  SlidersHorizontal,
  Smile,
  SubIcon,
  TrendingUp,
  Trophy,
  Users,
  Vote,
  Zap,
} from './GameIcons';

interface HeroPanelProps {
  state: GameState;
  graphics: GraphicsSettings;
  tradeTier: number;
  rankPosition?: number;
  serverOffsetMs?: number;
  showCity: boolean;
  hidden?: boolean;
  hiddenMobile?: boolean;
  selectedBuildingId: string | null;
  focusRequest?: { id: string; seq: number } | null;
  previewAnimId?: string;
  previewLandmarkId?: string | null;
  landmarkFocusRequest?: { id: string; seq: number } | null;
  onCollectTax: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onActivateGemBoost: () => void;
  onNavigateTab?: (tab: TabId) => void;
  onSelectBuilding: (id: string | null) => void;
  onBuyBuilding: (id: string, qty: 1 | 5) => void;
  onUpgradeBuilding: (id: string) => void;
  onDemolishBuilding: (id: string, qty: 1 | 5) => void;
  onSetBuildingPolicy: (id: string, policyId: BuildingPolicyId) => void;
  onChangeTimeMode: (mode: CityTimeMode) => void;
  onChangeWeather: (mode: CityWeatherMode) => void;
  onPerfStats: (stats: RuntimePerfStats) => void;
  economyRestriction?: {
    restricted: boolean;
    reason: string;
    restrictedUntilMs: number;
  } | null;
}

export const HeroPanel: React.FC<HeroPanelProps> = memo(({
  state,
  graphics,
  tradeTier,
  rankPosition = 1,
  serverOffsetMs = 0,
  showCity,
  hidden = false,
  hiddenMobile = false,
  selectedBuildingId,
  focusRequest,
  previewAnimId,
  previewLandmarkId = null,
  landmarkFocusRequest,
  onCollectTax,
  onActivateGemBoost,
  onNavigateTab,
  onSelectBuilding,
  onBuyBuilding,
  onUpgradeBuilding,
  onDemolishBuilding,
  onSetBuildingPolicy,
  onChangeTimeMode,
  onChangeWeather,
  onPerfStats,
  economyRestriction,
}) => {
  const designSystem = useThemeDesignSystem();
  const now = state.t || Date.now() + serverOffsetMs;
  const isTaxCollectionRestricted = Boolean(
    economyRestriction?.restricted && economyRestriction.restrictedUntilMs > now,
  );
  const equipped = getEquippedCosmetics(state);
  const heroAnimId = previewAnimId || equipped.anim;
  const snap = useMemo(
    () => computeEconomySnapshot(state, { tradeTier, nowMs: now }),
    [state, tradeTier, now],
  );
  const perMin = snap.net * 60;
  const shopBoost = useMemo(() => getActiveShopIncomeBooster(state, now), [state, now]);
  const activeSub = useMemo(() => getActiveSubscription(state, now), [state, now]);
  const prodInfo = useMemo(() => getBoosterActivationInfo(state, 'prod_boost', now), [state, now]);
  const speedInfo = useMemo(() => getBoosterActivationInfo(state, 'build_speed_boost', now), [state, now]);

  const nextGoal = useMemo(() => {
    const nextMilestone = MILESTONES.find((m) => !state.milestones?.[m.id]);
    if (nextMilestone) {
      const cur = Math.max(0, nextMilestone.f(state, { rank: rankPosition }));
      const pct = Math.max(0, Math.min(100, (cur / Math.max(1, nextMilestone.g)) * 100));
      return {
        label: 'Next Goal',
        title: nextMilestone.t,
        pct,
        rewardLabel: `+${nextMilestone.r} Diamonds`,
        targetTab: 'quest' as TabId,
      };
    }
    const nextRankNum = Math.min(MAX_RANK, (state.rank || 1) + 1);
    const nextRank = RANKS[nextRankNum] || RANKS[MAX_RANK];
    const gdpPct = Math.max(0, Math.min(100, (snap.realGdp / Math.max(1, nextRank.minGdp)) * 100));
    return {
      label: 'Next Rank',
      title: `Promote to ${nextRank.n}`,
      pct: gdpPct,
      rewardLabel: `+${nextRank.incomeBonusPct}% income`,
      targetTab: 'shop' as TabId,
    };
  }, [state, rankPosition, snap.realGdp]);

  const sparkBars = useMemo(() => {
    const base = [
      Math.min(100, Math.max(22, snap.energyRatio * 75)),
      Math.min(100, Math.max(26, snap.housingRatio * 78)),
      Math.min(100, Math.max(30, snap.publicSafetyScore)),
      Math.min(100, Math.max(34, snap.employmentRate * 95)),
      Math.min(100, Math.max(40, state.hap)),
      Math.min(100, Math.max(48, Math.max(state.appr, perMin > 0 ? 78 : 48))),
    ];
    return base.map((h) => Math.round(h));
  }, [snap.energyRatio, snap.housingRatio, snap.publicSafetyScore, snap.employmentRate, state.hap, state.appr, perMin]);

  const statItems = [
    { icon: <Smile size={16} color="#ffffff" />, tone: 'mint', label: 'Happiness', pct: state.hap, color: 'var(--mint)', text: `${Math.round(state.hap)}%` },
    { icon: <Vote size={16} color="#ffffff" />, tone: 'cy', label: 'Approval', pct: state.appr, color: 'var(--cy)', text: `${Math.round(state.appr)}%` },
    { icon: <Users size={16} color="#ffffff" />, tone: 'vio', label: 'Population', pct: Math.min(100, state.pop), color: 'var(--vio)', text: `${state.pop.toFixed(1)}M` },
    { icon: <TrendingUp size={16} color="#ffffff" />, tone: 'gold', label: 'Real GDP', pct: Math.min(100, (snap.realGdp / GDP_TARGET) * 100), color: 'var(--gold)', text: `₨ ${formatNumber(snap.realGdp)}` },
  ];

  return (
    <div
      className={`list hero-col hero-col--${designSystem}${hidden || hiddenMobile ? ' is-hidden-dashboard' : ''}`}
      data-ui-system={designSystem}
      data-testid="city-dashboard"
    >
      <CosmeticCardWrap
        animId={heroAnimId}
        premiumVfxId={equipped.premiumVfx}
        animationsEnabled={state.set?.anim !== 0 && !graphics.reducedMotion && graphics.uiEffectsEnabled !== false}
        className="card hero"
      >
        <div className="hero-city-stage">
          <City3D
            state={state}
            graphics={graphics}
            visible={showCity}
            tradeTier={tradeTier}
            serverOffsetMs={serverOffsetMs}
            selectedBuildingId={selectedBuildingId}
            focusRequest={focusRequest}
            previewLandmarkId={previewLandmarkId}
            landmarkFocusRequest={landmarkFocusRequest}
            onSelectBuilding={onSelectBuilding}
            onBuyBuilding={onBuyBuilding}
            onUpgradeBuilding={onUpgradeBuilding}
            onDemolishBuilding={onDemolishBuilding}
            onSetBuildingPolicy={onSetBuildingPolicy}
            onChangeTimeMode={onChangeTimeMode}
            onChangeWeather={onChangeWeather}
            onPerfStats={onPerfStats}
          />
        </div>

        <div className="inc hero-gdp-panel">
          <div className="hero-gdp-main">
            <div className="hero-gdp-copy">
              <span className="lab">
                <span className="icon-3d icon-3d--cy" aria-hidden="true">
                  <TrendingUp size={15} color="#ffffff" />
                </span>
                <span>National Income / min</span>
              </span>
              <div className="num">
                <AnimatedNumber
                  value={perMin}
                  format={(val) => (val < 100 ? val.toFixed(1) : formatNumber(val))}
                  data-testid="income-per-min"
                />
                <em>/min</em>
              </div>
              <div className="hero-gdp-subline">
                <span className="hero-gdp-tag">
                  Real GDP <b>₨ {formatNumber(snap.realGdp)}</b>
                </span>
                <span className="hero-gdp-delta">
                  {snap.net >= 0 ? '▲' : '▼'} ₨ {formatNumber(Math.abs(snap.net))}/s
                </span>
              </div>
            </div>

            <div className="hero-spark-bars" aria-hidden="true">
              {sparkBars.map((h, i) => (
                <span key={i} style={{ height: `${h}%` }} />
              ))}
            </div>
          </div>

          <small id="net">
            <span>
              <CashCoinIcon size={14} /> Tax Pool: ₨ {formatNumber(state.taxPool || 0)}
            </span>
            {activeSub && (
              <span className={`sub-crest sub-crest--${activeSub.def.id}`}>
                <span className="sub-crest-ic">
                  <SubIcon tier={activeSub.def.id} size={12} />
                </span>
                <span>
                  {activeSub.def.periodLabel} (+{Math.round((activeSub.def.incomeMult - 1) * 100)}% inc · {Math.round(activeSub.def.discountRate * 100)}% off)
                </span>
              </span>
            )}
            {state.boost > 0 && (
              <span className="boost">
                <Zap size={13} animated /> ×2 {Math.ceil(state.boost)}s
              </span>
            )}
            {shopBoost.active && (
              <span className="boost">
                <Flame size={13} /> ×{shopBoost.mult} {shopBoost.leftSec}s
              </span>
            )}
            {prodInfo.active && (
              <span className="boost">
                <Activity size={13} /> +30% Prod {prodInfo.activeLeftSec}s
              </span>
            )}
            {speedInfo.active && (
              <span className="boost">
                <Zap size={13} /> 2× Build {speedInfo.activeLeftSec}s
              </span>
            )}
            {!!state.activeFx?.taxSurge && (
              <span className="boost">
                <Coins size={13} /> Tax Surge Ready
              </span>
            )}
          </small>
        </div>

        <div className="hero-goal-card">
          <span className="icon-3d icon-3d--gold hero-goal-ic" aria-hidden="true">
            <Trophy size={18} color="#4d2600" />
          </span>
          <div className="hero-goal-body">
            <div className="hero-goal-head">
              <b>{nextGoal.label}: {nextGoal.title}</b>
              <small>{Math.round(nextGoal.pct)}%</small>
            </div>
            <ProgressIndicator value={nextGoal.pct} max={100} color="var(--mint)" height={8} />
          </div>
          {onNavigateTab && (
            <button
              type="button"
              className="hero-goal-go"
              title={`Open ${nextGoal.targetTab === 'quest' ? 'Rewards' : 'Shop'} (${nextGoal.rewardLabel})`}
              aria-label={`Open ${nextGoal.targetTab === 'quest' ? 'Rewards' : 'Shop'}`}
              onClick={() => onNavigateTab(nextGoal.targetTab)}
            >
              <ChevronRight size={16} />
            </button>
          )}
        </div>

        <div className="hero-acts">
          <button
            type="button"
            className="btn gold collect btn-glow"
            id="col"
            disabled={isTaxCollectionRestricted}
            title={isTaxCollectionRestricted ? economyRestriction?.reason || 'Mining & tax collection temporarily paused' : undefined}
            onClick={onCollectTax}
          >
            <CashCoinIcon size={20} />
            <span>
              {isTaxCollectionRestricted
                ? 'Mining paused · 30m restriction'
                : `Collect tax (₨ ${formatNumber(Math.floor(state.taxPool || 0))})`}
            </span>
          </button>
          <button
            type="button"
            className="btn sm"
            id="bst"
            disabled={state.gems < 5 || state.boost > 0}
            onClick={onActivateGemBoost}
          >
            <Zap size={15} color="var(--gold)" />
            {state.boost > 0 ? (
              <span>Boost active ({Math.ceil(state.boost)}s)</span>
            ) : (
              <>
                <span>Boost ×2 for 30s · 5</span>
                <GemDiamondIcon size={14} />
              </>
            )}
          </button>
        </div>

        <div className="hero-macro">
          <div className="hero-macro-cell">
            <small>
              <Zap size={11} color={snap.energyRatio >= 1 ? 'var(--mint)' : 'var(--pink)'} />
              Grid MW
            </small>
            <b style={{ color: snap.energyRatio >= 1 ? 'var(--mint)' : 'var(--pink)' }}>
              {snap.energySupply}/{snap.energyDemand}
            </b>
          </div>
          <div className="hero-macro-cell">
            <small>
              <Home size={11} color={snap.housingRatio >= 1 ? 'var(--mint)' : 'var(--gold)'} />
              Housing
            </small>
            <b style={{ color: snap.housingRatio >= 0.9 ? 'var(--mint)' : 'var(--gold)' }}>
              {Math.round(snap.housingRatio * 100)}%
            </b>
          </div>
          <div className="hero-macro-cell">
            <small>
              <Shield size={11} color="var(--cy)" />
              Safety
            </small>
            <b style={{ color: snap.publicSafetyScore >= 60 ? 'var(--mint)' : 'var(--gold)' }}>
              {Math.round(snap.publicSafetyScore)}%
            </b>
          </div>
          <div className="hero-macro-cell">
            <small>
              <Briefcase size={11} color="var(--vio)" />
              Jobs
            </small>
            <b style={{ color: snap.employmentRate >= 0.65 ? 'var(--mint)' : 'var(--gold)' }}>
              {Math.round(snap.employmentRate * 100)}%
            </b>
          </div>
          <div className="hero-macro-cell">
            <small>
              <Activity size={11} color={snap.pollutionLevel <= 35 ? 'var(--mint)' : 'var(--pink)'} />
              Pollution
            </small>
            <b style={{ color: snap.pollutionLevel <= 30 ? 'var(--mint)' : snap.pollutionLevel <= 55 ? 'var(--gold)' : 'var(--pink)' }}>
              {Math.round(snap.pollutionLevel)}%
            </b>
          </div>
          <div className="hero-macro-cell">
            <small>
              <TrendingUp size={11} color={snap.inflationRate <= 3.5 ? 'var(--mint)' : 'var(--gold)'} />
              Inflation
            </small>
            <b style={{ color: snap.inflationRate <= 3.2 ? 'var(--mint)' : snap.inflationRate <= 6 ? 'var(--gold)' : 'var(--pink)' }}>
              {snap.inflationRate.toFixed(1)}%
            </b>
          </div>
        </div>

        {onNavigateTab && (
          <div className="hero-quick-actions" aria-label="Quick navigation">
            <button type="button" className="quick-tile" onClick={() => onNavigateTab('policy')}>
              <span className="icon-3d icon-3d--blue" aria-hidden="true">
                <SlidersHorizontal size={14} color="#ffffff" />
              </span>
              <span>Manage Taxes</span>
            </button>
            <button type="button" className="quick-tile" onClick={() => onNavigateTab('rivals')}>
              <span className="icon-3d icon-3d--gold" aria-hidden="true">
                <Trophy size={14} color="#4d2600" />
              </span>
              <span>Rankings</span>
            </button>
            <button type="button" className="quick-tile" onClick={() => onNavigateTab('quest')}>
              <span className="icon-3d icon-3d--mint" aria-hidden="true">
                <Award size={14} color="#ffffff" />
              </span>
              <span>Rewards</span>
            </button>
          </div>
        )}
      </CosmeticCardWrap>

      <div className="card stats" id="stats">
        {statItems.map((item) => (
          <div key={item.label} className="st">
            <span className="ic">
              <span className={`icon-3d icon-3d--${item.tone}`} aria-hidden="true">
                {item.icon}
              </span>
              <span>{item.label}</span>
            </span>
            <b>{item.text}</b>
            <ProgressIndicator value={item.pct} max={100} color={item.color} />
          </div>
        ))}
      </div>
    </div>
  );
}, (prev, next) => {
  if (
    prev.showCity !== next.showCity ||
    prev.graphics !== next.graphics ||
    prev.hidden !== next.hidden ||
    prev.hiddenMobile !== next.hiddenMobile ||
    prev.economyRestriction !== next.economyRestriction
  ) {
    return false;
  }
  if (!next.showCity && (next.hidden || next.hiddenMobile || !prev.showCity)) {
    return true;
  }
  if (
    prev.tradeTier !== next.tradeTier ||
    prev.rankPosition !== next.rankPosition ||
    prev.serverOffsetMs !== next.serverOffsetMs ||
    prev.selectedBuildingId !== next.selectedBuildingId ||
    prev.focusRequest !== next.focusRequest ||
    prev.previewAnimId !== next.previewAnimId ||
    prev.previewLandmarkId !== next.previewLandmarkId ||
    prev.landmarkFocusRequest !== next.landmarkFocusRequest ||
    prev.onCollectTax !== next.onCollectTax ||
    prev.onActivateGemBoost !== next.onActivateGemBoost ||
    prev.onNavigateTab !== next.onNavigateTab ||
    prev.onSelectBuilding !== next.onSelectBuilding ||
    prev.onBuyBuilding !== next.onBuyBuilding ||
    prev.onUpgradeBuilding !== next.onUpgradeBuilding ||
    prev.onDemolishBuilding !== next.onDemolishBuilding ||
    prev.onSetBuildingPolicy !== next.onSetBuildingPolicy ||
    prev.onChangeTimeMode !== next.onChangeTimeMode ||
    prev.onChangeWeather !== next.onChangeWeather ||
    prev.onPerfStats !== next.onPerfStats
  ) {
    return false;
  }
  const p = prev.state;
  const n = next.state;
  if (
    p.b !== n.b ||
    p.gx.lvl !== n.gx.lvl ||
    p.tech !== n.tech ||
    p.techLvls !== n.techLvls ||
    p.pol !== n.pol ||
    p.bPolicies !== n.bPolicies ||
    p.milestones !== n.milestones ||
    p.rank !== n.rank ||
    p.gov !== n.gov ||
    p.tax !== n.tax ||
    p.sub !== n.sub ||
    p.queueSub !== n.queueSub ||
    p.cos !== n.cos ||
    p.cosEq !== n.cosEq ||
    p.set !== n.set ||
    p.upgQueue !== n.upgQueue ||
    p.megaProjects !== n.megaProjects ||
    p.resources !== n.resources ||
    p.finance !== n.finance ||
    p.diplomacy !== n.diplomacy ||
    p.dynEvent !== n.dynEvent ||
    p.activeFx !== n.activeFx ||
    p.boosterCd !== n.boosterCd ||
    p.cityTimeMode !== n.cityTimeMode ||
    p.cityWeather !== n.cityWeather ||
    Math.floor(p.taxPool || 0) !== Math.floor(n.taxPool || 0) ||
    Math.floor(p.gems || 0) !== Math.floor(n.gems || 0) ||
    Math.round(p.hap) !== Math.round(n.hap) ||
    Math.round(p.appr) !== Math.round(n.appr) ||
    p.pop.toFixed(1) !== n.pop.toFixed(1)
  ) {
    return false;
  }
  if (next.selectedBuildingId && Math.floor(p.cash) !== Math.floor(n.cash)) {
    return false;
  }
  const pNow = p.t || 0;
  const nNow = n.t || 0;
  const hasActiveCountdown =
    (p.boost || 0) > 0 ||
    (n.boost || 0) > 0 ||
    Boolean(p.activeFx?.incomeBoostEnd && p.activeFx.incomeBoostEnd > pNow) ||
    Boolean(n.activeFx?.incomeBoostEnd && n.activeFx.incomeBoostEnd > nNow) ||
    getBoosterActivationInfo(p, 'prod_boost', pNow).active ||
    getBoosterActivationInfo(n, 'prod_boost', nNow).active ||
    getBoosterActivationInfo(p, 'build_speed_boost', pNow).active ||
    getBoosterActivationInfo(n, 'build_speed_boost', nNow).active ||
    (p.upgQueue?.length || 0) > 0 ||
    (n.upgQueue?.length || 0) > 0 ||
    Boolean(next.selectedBuildingId);
  if (hasActiveCountdown) {
    return (
      Math.ceil(p.boost || 0) === Math.ceil(n.boost || 0) &&
      Math.floor(pNow / 1000) === Math.floor(nNow / 1000)
    );
  }
  return Math.floor(pNow / 30_000) === Math.floor(nNow / 30_000);
});
