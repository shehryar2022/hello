import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  CHANGELOG_ENTRIES,
  CURRENT_APP_VERSION,
  hasUnreadChangelog,
  resolveViewedChangelogVersion,
} from '../game/changelog';
import {
  calculateGdp,
  computeEconomySnapshot,
  formatCoinsCompact,
  formatNumber,
  getPlayerLevelInfo,
} from '../game/rules';
import type {
  GameState,
  PlayerProfile,
  ShopSubTab,
  TabId,
} from '../game/types';
import { useThemeDesignSystem } from '../themes/ThemeContext';
import { GdpChart } from './GdpChart';
import {
  ArrowRight,
  BadgeCheck,
  Building2,
  Camera,
  CashCoinIcon,
  CheckCircle2,
  Crown,
  Gem,
  GemDiamondIcon,
  Gift,
  LoaderSpinnerIcon,
  Megaphone,
  Play,
  Plus,
  TrendingUp,
  Trophy,
} from './GameIcons';
import { PlayerAvatar } from './PlayerAvatar';

interface HomeDashboardProps {
  state: GameState;
  uid: string | null;
  pubProfile: PlayerProfile | null;
  ownAvatarUrl?: string | null;
  leaderboard: PlayerProfile[];
  lbLoaded?: boolean;
  friendUids?: string[];
  rankPosition: number;
  serverOffsetMs: number;
  heroSlot: React.ReactNode;
  onNavigateTab: (tab: TabId) => void;
  onNavigateShopSub?: (sub: ShopSubTab) => void;
  onOpenAvatarEditor: () => void;
  onOpenPlayerProfile?: (targetUid: string) => void;
}

export const HomeDashboard: React.FC<HomeDashboardProps> = memo(({
  state,
  uid,
  pubProfile,
  ownAvatarUrl,
  leaderboard,
  lbLoaded = true,
  friendUids,
  rankPosition,
  serverOffsetMs,
  heroSlot,
  onNavigateTab,
  onNavigateShopSub,
  onOpenAvatarEditor,
  onOpenPlayerProfile,
}) => {
  const designSystem = useThemeDesignSystem();
  const [lbFilter, setLbFilter] = useState<'global' | 'friends' | 'country'>('global');

  const nowSrv = state.t || Date.now() + serverOffsetMs;
  const snap = useMemo(() => computeEconomySnapshot(state, { nowMs: nowSrv }), [state, nowSrv]);
  const levelInfo = useMemo(() => getPlayerLevelInfo(state), [state]);
  const level = levelInfo.level;
  const displayName = pubProfile?.username || 'National Leader';
  const countryName = state.country?.[1] || 'Pakistan';
  const countryCode = state.country?.[0] || 'PK';
  const latestUpdate = CHANGELOG_ENTRIES[0];
  const effectiveViewedVer = resolveViewedChangelogVersion(state.viewedChangelogVersion, uid);
  const hasUnread = hasUnreadChangelog(effectiveViewedVer);

  const prevCashRef = useRef<number>(Math.floor(state.cash));
  const [cashSurging, setCashSurging] = useState(false);
  useEffect(() => {
    const cur = Math.floor(state.cash);
    const prev = prevCashRef.current;
    prevCashRef.current = cur;
    if (cur <= prev) return;
    setCashSurging(true);
    const tid = window.setTimeout(() => setCashSurging(false), 620);
    return () => window.clearTimeout(tid);
  }, [state.cash]);

  const hist = state.hist || [];
  const hasHist = hist.length >= 2 && hist[Math.max(0, hist.length - 2)] > 0;
  const prevGdp = hasHist ? hist[Math.max(0, hist.length - 2)] : snap.realGdp;
  const rawHistDelta = hasHist
    ? Math.max(-99, Math.min(999, Math.round(((snap.realGdp - prevGdp) / prevGdp) * 1000) / 10))
    : 0;
  const growthDeltaPct =
    Math.abs(rawHistDelta) >= 0.1
      ? rawHistDelta
      : Math.round((snap.gdpGrowthPct ?? 0) * 10) / 10;
  const cycleLabel = snap.cycle
    ? `${snap.cycle.charAt(0).toUpperCase()}${snap.cycle.slice(1)}`
    : 'Stable';
  const inflationVal = Math.round((snap.inflationRate ?? 2) * 10) / 10;
  const purchasingPower = Math.round(snap.purchasingPowerIdx ?? 100);
  const capUtil = Math.round(snap.capacityUtilPct ?? 100);

  const stabilityPct = Math.max(
    18,
    Math.min(100, Math.round(snap.stabilityScore ?? Math.min(98, 46 + (state.hap || 60) * 0.48))),
  );
  const ringRadius = 38;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - stabilityPct / 100);

  const levelPct = levelInfo.isMaxLevel
    ? 100
    : Math.max(4, Math.min(100, Math.round(levelInfo.progressPct)));

  const friendSet = useMemo(() => new Set(friendUids || []), [friendUids]);

  const topPodium = useMemo(() => {
    const base = [...leaderboard];
    if (lbFilter === 'country') {
      const same = base.filter((p) => p.countryCode === countryCode);
      if (same.length > 0) return same.slice(0, 3);
    }
    if (lbFilter === 'friends') {
      const friendsOnly = friendSet.size > 0
        ? base.filter((p) => friendSet.has(p.id) || p.id === uid)
        : base.filter((p) => (p.stats?.completedTrades || 0) > 0);
      if (friendsOnly.length > 0) return friendsOnly.slice(0, 3);
    }
    if (base.length > 0) return base.slice(0, 3);
    return [
      {
        id: uid || 'offline',
        username: displayName,
        usernameLower: displayName.toLowerCase(),
        countryCode,
        countryName,
        gdp: calculateGdp(state),
        cash: state.cash,
        gems: state.gems,
        level,
        rank: state.rank,
        stats: {
          buildings: Object.values(state.b).reduce((a, b) => a + b, 0),
          completedTrades: 0,
          tradesSent: 0,
          tradesReceived: 0,
          cashTraded: 0,
          gemsTraded: 0,
        },
      },
    ];
  }, [leaderboard, lbFilter, countryCode, countryName, friendSet, uid, displayName, state, level]);

  const first = topPodium[0];
  const second = topPodium[1];
  const third = topPodium[2];

  return (
    <div className={`home-dash home-dash--${designSystem}`} data-ui-system={designSystem} data-testid="home-dashboard">
      {/* Top Profile & Currency + Promo Summary Row */}
      <div className="home-top-grid">
        <div className="ref-card home-profile-card">
          <button
            type="button"
            className="home-avatar-edit-btn"
            onClick={onOpenAvatarEditor}
            title="Change profile photo"
            aria-label="Change profile photo"
          >
            <PlayerAvatar
              uid={uid}
              username={displayName}
              countryCode={countryCode}
              avatarUrl={ownAvatarUrl !== undefined ? (ownAvatarUrl ?? '') : pubProfile?.avatarUrl}
              avatarVer={pubProfile?.avatarVer}
              isAuthoritativeUrl={ownAvatarUrl !== undefined || pubProfile !== null}
              size={54}
              frameId={state.cosEq?.frame}
              animEnabled={Boolean(state.set.anim)}
            />
            <span className="home-avatar-cam" aria-hidden="true">
              <Camera size={11} />
            </span>
          </button>
          <div className="home-profile-info">
            <div className="home-profile-name-row">
              <b>{displayName}</b>
              <BadgeCheck size={16} color="#2563eb" />
            </div>
            <span className="home-profile-sub">
              Leader of {countryName} · Rank #{rankPosition}
            </span>
            <div className="home-lvl-row">
              <span className="home-lvl-pill">
                <CashCoinIcon size={12} />
                Level {level}
              </span>
              <div className="home-lvl-bar" aria-hidden="true">
                <b style={{ width: `${levelPct}%` }} />
              </div>
            </div>
          </div>
        </div>

        <div className="home-wallets-row">
          <div className="ref-card home-wallet-card home-wallet-card--cash">
            <div className={`home-wallet-ic home-wallet-ic--cash${cashSurging ? ' li-cash-surge' : ''}`}>
              <CashCoinIcon size={24} />
            </div>
            <div className="home-wallet-copy">
              <b>₨ {formatCoinsCompact(state.cash)}</b>
              <span className="home-pos-delta">
                +₨ {formatCoinsCompact(Math.max(0, snap.net * 60))}/m ↑
              </span>
            </div>
          </div>

          <div className="ref-card home-wallet-card home-wallet-card--gems">
            <div className="home-wallet-ic home-wallet-ic--gems li-gem-gleam">
              <GemDiamondIcon size={22} />
            </div>
            <div className="home-wallet-copy">
              <b>{formatNumber(state.gems)}</b>
              <span className="dim">Diamonds</span>
            </div>
            <button
              type="button"
              className="home-wallet-add"
              aria-label="Open Diamond Store"
              onClick={() => {
                onNavigateShopSub?.('diamond');
                onNavigateTab('shop');
              }}
            >
              <Plus size={16} strokeWidth={2.4} />
            </button>
          </div>
        </div>

        <div className="home-promo-banner">
          <div className="home-promo-copy">
            <b>Get More Diamonds</b>
            <p>Unlock Weekly UI themes, landmarks &amp; exclusive assets!</p>
            <button
              type="button"
              className="home-promo-btn"
              onClick={() => {
                onNavigateShopSub?.('diamond');
                onNavigateTab('shop');
              }}
            >
              <span>View Offers</span>
              <ArrowRight size={14} />
            </button>
          </div>
          <div className="home-promo-art li-gem-gleam" aria-hidden="true">
            <Gem size={34} color="#e0f2fe" strokeWidth={1.8} />
          </div>
        </div>
      </div>

      {/* Main Two-Column Analytical Workspace */}
      <div className="home-main-grid">
        <div className="home-col-left">
          {/* Country GDP + Interactive 3D City Card */}
          <section className="ref-card home-gdp-card">
            <div className="home-gdp-hdr">
              <div>
                <span className="home-eyebrow">Country GDP · {cycleLabel}</span>
                <div className="home-gdp-val">₨ {formatCoinsCompact(snap.realGdp)}</div>
                <span className={growthDeltaPct >= 0 ? 'home-pos-delta' : 'home-neg-delta'}>
                  {growthDeltaPct >= 0 ? '↑ +' : '↓ '}
                  {growthDeltaPct}% trend · CPI {(snap.priceIndex ?? 100).toFixed(1)} ({inflationVal >= 0 ? `+${inflationVal}%` : `${inflationVal}%`})
                </span>
              </div>
              <button
                type="button"
                className="btn sm ghost"
                onClick={() => onNavigateTab('gov')}
              >
                <TrendingUp size={14} />
                <span>Stats</span>
              </button>
            </div>

            <div className="home-hero-embed">
              {heroSlot}
            </div>

            <button
              type="button"
              className="home-continue-cta"
              onClick={() => onNavigateTab('build')}
            >
              <Play size={16} fill="currentColor" />
              <span>Continue Playing</span>
            </button>
          </section>

          {/* Quick Actions */}
          <section className="ref-card home-quick-card">
            <div className="home-sec-head">
              <h3>Quick Actions</h3>
            </div>
            <div className="home-quick-grid">
              <button type="button" className="home-quick-tile" onClick={() => onNavigateTab('build')}>
                <span className="home-quick-ic home-quick-ic--amber">
                  <Building2 size={20} color="#d97706" />
                </span>
                <b>Build Building</b>
              </button>
              <button type="button" className="home-quick-tile" onClick={() => onNavigateTab('gov')}>
                <span className="home-quick-ic home-quick-ic--blue">
                  <TrendingUp size={20} color="#2563eb" />
                </span>
                <b>Manage Economy</b>
              </button>
              <button type="button" className="home-quick-tile" onClick={() => onNavigateTab('quest')}>
                <span className="home-quick-ic home-quick-ic--rose">
                  <Gift size={20} color="#e11d48" />
                </span>
                <b>View Rewards</b>
              </button>
              <button
                type="button"
                className="home-quick-tile"
                onClick={() => {
                  onNavigateShopSub?.('diamond');
                  onNavigateTab('shop');
                }}
              >
                <span className="home-quick-ic home-quick-ic--sky">
                  <Gem size={20} color="#0284c7" />
                </span>
                <b>Open Store</b>
              </button>
            </div>
          </section>

          {/* What's New Preview Card */}
          <section className="ref-card home-whatsnew-card">
            <div className="home-sec-head">
              <span className="home-sec-title-ic">
                <Megaphone size={17} color="#2563eb" />
                <h3>What&apos;s New</h3>
              </span>
              {hasUnread && <span className="wn-badge-new">New</span>}
            </div>
            <button
              type="button"
              className="home-wn-preview"
              onClick={() => onNavigateTab('whatsnew')}
            >
              <div>
                <b>{latestUpdate.title}</b>
                <p>{latestUpdate.summary}</p>
                <small>{latestUpdate.releaseDate} · v{CURRENT_APP_VERSION}</small>
              </div>
              <ArrowRight size={17} color="#2563eb" />
            </button>
          </section>
        </div>

        <div className="home-col-right">
          {/* Economy Overview + 2x2 KPIs */}
          <section className="ref-card home-econ-card">
            <div className="home-sec-head">
              <h3>Economy Overview</h3>
              <button
                type="button"
                className="home-range-pill"
                onClick={() => onNavigateTab('gov')}
              >
                Live Statistics
              </button>
            </div>

            <div className="home-chart-wrap">
              <GdpChart history={state.hist} currentGdp={snap.realGdp} />
            </div>

            <div className="home-kpi-2x2">
              <div className="home-kpi-tile">
                <span className="home-kpi-lbl home-kpi-lbl--up">Income / min</span>
                <b>₨ {formatCoinsCompact(snap.buildingGross * 60)}</b>
                <small className="home-pos-delta">{capUtil}% capacity · ×{snap.prodMult.toFixed(2)} output</small>
              </div>
              <div className="home-kpi-tile">
                <span className="home-kpi-lbl home-kpi-lbl--dn">Expenses / min</span>
                <b>₨ {formatCoinsCompact((snap.maintCost + snap.salaryCost + snap.welfareCost) * 60)}</b>
                <small className="dim">Upkeep, wages &amp; welfare</small>
              </div>
              <div className="home-kpi-tile">
                <span className="home-kpi-lbl home-kpi-lbl--blue">Purchasing Power</span>
                <b>{purchasingPower} idx</b>
                <small className="dim">Power {Math.round(snap.energyRatio * 100)}% · Export +{Math.round((snap.tradeExportBonus || 0) * 100)}%</small>
              </div>
              <div className="home-kpi-tile">
                <span className="home-kpi-lbl home-kpi-lbl--gold">Net Profit / min</span>
                <b style={{ color: snap.net < 0 ? '#e11d48' : undefined }}>
                  {snap.net < 0 ? '−' : ''}₨ {formatCoinsCompact(Math.abs(snap.net) * 60)}
                </b>
                <small className="home-pos-delta">{Math.round(snap.employmentRate * 100)}% employed</small>
              </div>
            </div>
          </section>

          {/* Economic Growth Ring */}
          <section className="ref-card home-growth-card">
            <div className="home-sec-head">
              <h3>Economic Growth</h3>
            </div>
            <div className="home-growth-body">
              <div className="home-ring-wrap" aria-label={`Economic stability ${stabilityPct}%`}>
                <svg width="96" height="96" viewBox="0 0 96 96">
                  <circle
                    cx="48"
                    cy="48"
                    r={ringRadius}
                    fill="none"
                    stroke="var(--track-bg, #e8edf8)"
                    strokeWidth="9"
                  />
                  <circle
                    cx="48"
                    cy="48"
                    r={ringRadius}
                    fill="none"
                    stroke="#10b981"
                    strokeWidth="9"
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringOffset}
                    transform="rotate(-90 48 48)"
                  />
                </svg>
                <span className="home-ring-val">{stabilityPct}%</span>
              </div>
              <div className="home-growth-meta">
                <div className="home-growth-status">
                  <CheckCircle2 size={18} color="#10b981" />
                  <b>{cycleLabel} · {stabilityPct >= 65 ? 'On Track' : stabilityPct >= 45 ? 'Developing' : 'Strained'}</b>
                </div>
                <span className="dim">
                  Happiness {Math.round(state.hap || 60)}% · Approval {Math.round(state.appr || 60)}%
                </span>
                <span className={inflationVal < -0.5 || inflationVal > 5.5 ? 'home-neg-delta' : 'home-pos-delta'}>
                  CPI {(snap.priceIndex ?? 100).toFixed(1)} ({inflationVal >= 0 ? `+${inflationVal}%` : `${inflationVal}%`}) · Margin {Math.round(snap.operatingMarginPct ?? 0)}%
                </span>
              </div>
            </div>
          </section>

          {/* Leaderboard Top 3 Podium Preview */}
          <section className="ref-card home-lb-card">
            <div className="home-sec-head">
              <span className="home-sec-title-ic">
                <Trophy size={17} color="#f59e0b" />
                <h3>Leaderboard</h3>
                {!lbLoaded && uid && (
                  <span className="bg-section-sync-chip" role="status" data-testid="home-lb-loading">
                    <LoaderSpinnerIcon size={12} />
                    <span>Syncing…</span>
                  </span>
                )}
              </span>
              <button
                type="button"
                className="btn sm ghost"
                onClick={() => onNavigateTab('rivals')}
              >
                View All
              </button>
            </div>
            <div className="ref-pill-tabs home-lb-tabs">
              {(['global', 'friends', 'country'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  className={`ref-pill-tab ${lbFilter === f ? 'on' : ''}`}
                  onClick={() => setLbFilter(f)}
                >
                  {f === 'global' ? 'Global' : f === 'friends' ? 'Friends' : 'Country'}
                </button>
              ))}
            </div>

            <div className="home-podium">
              {second && (
                <button
                  type="button"
                  className="podium-col podium-col--2"
                  onClick={() => onOpenPlayerProfile?.(second.id)}
                >
                  <span className="podium-crown podium-crown--silver">
                    <Crown size={15} color="#64748b" />
                  </span>
                  <PlayerAvatar
                    uid={second.id}
                    username={second.username}
                    countryCode={second.countryCode}
                    avatarUrl={second.avatarUrl}
                    avatarVer={second.avatarVer}
                    isAuthoritativeUrl
                    size={42}
                    frameId={second.cosFrame}
                    animEnabled={Boolean(state.set.anim)}
                  />
                  <b>{formatCoinsCompact(second.gdp)}</b>
                  <small>{second.username}</small>
                </button>
              )}
              {first && (
                <button
                  type="button"
                  className="podium-col podium-col--1"
                  onClick={() => onOpenPlayerProfile?.(first.id)}
                >
                  <span className="podium-crown podium-crown--gold">
                    <Crown size={18} color="#d97706" />
                  </span>
                  <PlayerAvatar
                    uid={first.id}
                    username={first.username}
                    countryCode={first.countryCode}
                    avatarUrl={first.avatarUrl}
                    avatarVer={first.avatarVer}
                    isAuthoritativeUrl
                    size={50}
                    frameId={first.cosFrame}
                    animEnabled={Boolean(state.set.anim)}
                  />
                  <b>{formatCoinsCompact(first.gdp)}</b>
                  <small>{first.username}</small>
                </button>
              )}
              {third && (
                <button
                  type="button"
                  className="podium-col podium-col--3"
                  onClick={() => onOpenPlayerProfile?.(third.id)}
                >
                  <span className="podium-crown podium-crown--bronze">
                    <Crown size={15} color="#b45309" />
                  </span>
                  <PlayerAvatar
                    uid={third.id}
                    username={third.username}
                    countryCode={third.countryCode}
                    avatarUrl={third.avatarUrl}
                    avatarVer={third.avatarVer}
                    isAuthoritativeUrl
                    size={40}
                    frameId={third.cosFrame}
                    animEnabled={Boolean(state.set.anim)}
                  />
                  <b>{formatCoinsCompact(third.gdp)}</b>
                  <small>{third.username}</small>
                </button>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}, (prev, next) => {
  if (
    prev.uid !== next.uid ||
    prev.pubProfile !== next.pubProfile ||
    prev.ownAvatarUrl !== next.ownAvatarUrl ||
    prev.leaderboard !== next.leaderboard ||
    prev.lbLoaded !== next.lbLoaded ||
    prev.friendUids !== next.friendUids ||
    prev.rankPosition !== next.rankPosition ||
    prev.serverOffsetMs !== next.serverOffsetMs ||
    prev.heroSlot !== next.heroSlot ||
    prev.onNavigateTab !== next.onNavigateTab ||
    prev.onNavigateShopSub !== next.onNavigateShopSub ||
    prev.onOpenAvatarEditor !== next.onOpenAvatarEditor ||
    prev.onOpenPlayerProfile !== next.onOpenPlayerProfile
  ) {
    return false;
  }
  const p = prev.state;
  const n = next.state;
  if (
    p.b !== n.b ||
    p.hist !== n.hist ||
    p.rank !== n.rank ||
    p.milestones !== n.milestones ||
    p.achievements !== n.achievements ||
    p.country !== n.country ||
    p.viewedChangelogVersion !== n.viewedChangelogVersion ||
    p.tech !== n.tech ||
    p.techLvls !== n.techLvls ||
    p.pol !== n.pol ||
    p.bPolicies !== n.bPolicies ||
    p.gov !== n.gov ||
    p.tax !== n.tax ||
    p.sub !== n.sub ||
    p.cos !== n.cos ||
    p.cosEq !== n.cosEq ||
    p.set !== n.set ||
    p.gx !== n.gx ||
    p.megaProjects !== n.megaProjects ||
    p.resources !== n.resources ||
    p.macro !== n.macro ||
    p.finance !== n.finance ||
    p.diplomacy !== n.diplomacy ||
    p.dynEvent !== n.dynEvent ||
    p.activeFx !== n.activeFx ||
    (p.boost > 0) !== (n.boost > 0) ||
    Math.round(p.hap) !== Math.round(n.hap) ||
    Math.round(p.appr) !== Math.round(n.appr) ||
    Math.floor(p.pop) !== Math.floor(n.pop) ||
    Math.floor(p.gems) !== Math.floor(n.gems) ||
    formatCoinsCompact(p.cash) !== formatCoinsCompact(n.cash)
  ) {
    return false;
  }
  const pNow = p.t || 0;
  const nNow = n.t || 0;
  return Math.floor(pNow / 30_000) === Math.floor(nNow / 30_000);
});
