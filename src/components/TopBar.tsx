import React, { useEffect, useRef, useState } from 'react';
import {
  CURRENT_APP_VERSION,
  hasUnreadChangelog,
  resolveViewedChangelogVersion,
} from '../game/changelog';
import { MAX_RANK, RANKS, TAB_META } from '../game/constants';
import { getActiveThemeTrial, getCosmeticDef, getEquippedCosmetics } from '../game/cosmetics';
import { formatCoinsCompact, formatNumber, getActiveSubscription } from '../game/rules';
import type { GameState, GovtSubTab, PlayerProfile, ShopSubTab, TabId } from '../game/types';
import { useThemeDesignSystem } from '../themes/ThemeContext';
import { THEME_DESIGN_PROFILES } from '../themes/themeSystem';
import { CosmeticName } from './CosmeticIdentity';
import { AnimatedNumber } from './ui';
import {
  BarChart3,
  Bell,
  CashCoinIcon,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Coins,
  Crown,
  FlaskConical,
  Gem,
  GemDiamondIcon,
  Hammer,
  Landmark,
  Lock,
  Megaphone,
  MoreHorizontal,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  StickerArt,
  TabIcon,
  X,
  Zap,
} from './GameIcons';
import { PlayerAvatar } from './PlayerAvatar';

interface TopBarProps {
  state: GameState;
  uid: string | null;
  pubProfile: PlayerProfile | null;
  ownAvatarUrl?: string | null;
  rankPosition: number;
  unreadNotifs: number;
  hasPendingUpdate?: boolean;
  serverOffsetMs?: number;
  previewFrameId?: string;
  previewNameEffectId?: string;
  onNavigateHome: () => void;
  onOpenProfile: () => void;
  onOpenSettings: () => void;
  onOpenNotifications: () => void;
  onOpenAuth: () => void;
  onOpenDiamondStore: () => void;
}

function formatTrialCountdown(msLeft: number): string {
  if (!Number.isFinite(msLeft) || msLeft <= 0) return '0m';
  const totalSec = Math.floor(msLeft / 1000);
  const d = Math.floor(totalSec / 86_400);
  const h = Math.floor((totalSec % 86_400) / 3_600);
  const m = Math.floor((totalSec % 3_600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m`;
  return `${Math.max(1, totalSec)}s`;
}

export const TopBar = React.memo<TopBarProps>(({
  state,
  uid,
  pubProfile,
  ownAvatarUrl,
  rankPosition,
  unreadNotifs,
  hasPendingUpdate = false,
  serverOffsetMs = 0,
  previewFrameId,
  previewNameEffectId,
  onNavigateHome,
  onOpenProfile,
  onOpenSettings,
  onOpenNotifications,
  onOpenAuth,
  onOpenDiamondStore,
}) => {
  const designSystem = useThemeDesignSystem();
  const designProfile = THEME_DESIGN_PROFILES[designSystem] || THEME_DESIGN_PROFILES.default;
  const nowMs = Date.now() + serverOffsetMs;
  const rankDef = RANKS[Math.max(1, Math.min(MAX_RANK, state.rank || 1))] || RANKS[1];
  const cc = state.country?.[0] || 'PK';
  const countryName = state.country?.[1] || 'Pakistan';
  const equipped = getEquippedCosmetics(state);
  const activeFrame = previewFrameId || equipped.frame;
  const activeNameFx = previewNameEffectId || equipped.nameEffect;
  const activeSub = getActiveSubscription(state, nowMs);
  const activeTrial = getActiveThemeTrial(state, nowMs);
  const trialThemeName = activeTrial ? getCosmeticDef(`theme_${activeTrial.themeId}`)?.name || 'Theme' : null;
  const displayName = pubProfile?.username || countryName;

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

  const prevUnreadRef = useRef<number>(unreadNotifs);
  const [bellRinging, setBellRinging] = useState(false);
  useEffect(() => {
    const prev = prevUnreadRef.current;
    prevUnreadRef.current = unreadNotifs;
    if (unreadNotifs <= prev) return;
    setBellRinging(true);
    const tid = window.setTimeout(() => setBellRinging(false), 760);
    return () => window.clearTimeout(tid);
  }, [unreadNotifs]);

  return (
    <header className={`top top--${designSystem}`} data-ui-system={designSystem} data-testid="top-bar">
      <div className="who">
        <button
          type="button"
          className="who-capsule"
          title="Go to Home Dashboard"
          aria-label="Go to Home Dashboard"
          onClick={onNavigateHome}
        >
          <span className="who-emblem" aria-hidden="true">
            <Landmark size={18} color="#ffffff" />
          </span>
          <span className="who-meta">
            <span className="who-country-row">
              <b>Country</b>
              <small className="who-app-sub">
                {designSystem === 'futuristic_neon'
                  ? 'ECON // HUD'
                  : designSystem === 'fintech_pro'
                    ? 'Capital Terminal'
                    : designSystem === 'aurora_glass'
                      ? 'Aurora OS'
                      : designSystem === 'neumorphism'
                        ? 'Soft Relief'
                        : 'Economy Tycoon'}
              </small>
            </span>
            <small className="who-date-desktop">
              {countryName} · #{rankPosition} Global · {designSystem === 'default' ? rankDef.n : designProfile.name}
            </small>
          </span>
        </button>
      </div>

      <div className="pill res" aria-label="National treasury and Diamonds">
        {activeSub ? (
          <button
            type="button"
            className="vip-chip"
            title={`${activeSub.def.n} active`}
            onClick={onOpenDiamondStore}
          >
            <Crown size={14} color="#d97706" />
            <span>VIP</span>
          </button>
        ) : (
          <span className="vip-chip vip-chip--rank" title={rankDef.n}>
            <Crown size={14} color="#d97706" />
            <span>#{rankPosition}</span>
          </span>
        )}

        <b className="kpi-pill kpi-pill--cash" title="Treasury Coins">
          <i className={`kpi-3d-ic kpi-3d-ic--cash${cashSurging ? ' li-cash-surge' : ''}`}>
            <CashCoinIcon size={17} />
          </i>
          <span className="kpi-val-wrap">
            <small className="kpi-lbl">Treasury</small>
            <AnimatedNumber value={state.cash} format={formatCoinsCompact} data-testid="hud-cash" />
          </span>
        </b>

        <b className="g kpi-pill kpi-pill--gems" title="Diamonds" onClick={onOpenDiamondStore} style={{ cursor: 'pointer' }}>
          <i className="kpi-3d-ic kpi-3d-ic--gems li-gem-gleam">
            <GemDiamondIcon size={16} />
          </i>
          <span className="kpi-val-wrap">
            <small className="kpi-lbl">Diamonds</small>
            <AnimatedNumber value={Math.floor(state.gems)} format={(n) => formatNumber(Math.round(n))} data-testid="hud-gems" />
          </span>
        </b>
      </div>

      <div className="acts2">
        {activeTrial && (
          <button
            type="button"
            className="trial-top-pill"
            data-testid="active-theme-trial-pill"
            title={`${trialThemeName} Trial (${activeTrial.paused ? 'Paused' : `${formatTrialCountdown(activeTrial.expiresAtMs - nowMs)} left`}) — Open Diamond Store`}
            onClick={onOpenDiamondStore}
          >
            <Clock size={12} />
            <span>
              {activeTrial.paused
                ? `${trialThemeName?.split(' ')[0]} · Paused`
                : `${trialThemeName?.split(' ')[0]} · ${formatTrialCountdown(activeTrial.expiresAtMs - nowMs)}`}
            </span>
          </button>
        )}
        <button type="button" className="profbtn bell" title="Notifications" aria-label="Notifications" onClick={onOpenNotifications}>
          <Bell size={18} strokeWidth={2.1} className={bellRinging ? 'li-bell-ring' : undefined} />
          {unreadNotifs > 0 && <i>{unreadNotifs > 9 ? '9+' : unreadNotifs}</i>}
        </button>
        <button
          type="button"
          className="profbtn profbtn--settings"
          title={hasPendingUpdate ? 'Settings · Update Ready' : 'Settings'}
          aria-label="Settings"
          onClick={onOpenSettings}
        >
          <Settings size={18} strokeWidth={2.1} />
          {hasPendingUpdate && <i className="pwa-settings-dot" aria-label="Update ready" />}
        </button>
        <button
          type="button"
          className="hdr-profile-btn"
          title="National Profile & Photo"
          aria-label="Open player profile"
          onClick={onOpenProfile}
        >
          <PlayerAvatar
            uid={uid}
            username={displayName}
            countryCode={cc}
            avatarUrl={ownAvatarUrl !== undefined ? (ownAvatarUrl ?? '') : pubProfile?.avatarUrl}
            avatarVer={pubProfile?.avatarVer}
            isAuthoritativeUrl={ownAvatarUrl !== undefined || pubProfile !== null}
            size={34}
            frameId={activeFrame}
            showCountryBadge={false}
            animEnabled={Boolean(state.set.anim)}
          />
          <ChevronDown size={14} color="var(--mu)" className="hdr-profile-chev" />
        </button>
        <button type="button" className="btn sm hdr-auth-chip" id="login" onClick={onOpenAuth}>
          {!uid && <Lock size={13} strokeWidth={2.2} />}
          {state.eqStk && (
            <span className="lb-stk-badge" title="Equipped Sticker">
              <StickerArt id={state.eqStk} size={13} />
            </span>
          )}
          {uid && pubProfile ? (
            <CosmeticName name={pubProfile.username} nameEffectId={activeNameFx} />
          ) : (
            <span>{uid ? 'Syncing' : 'Sign in'}</span>
          )}
        </button>
      </div>
    </header>
  );
}, (prev, next) => {
  if (
    prev.uid !== next.uid ||
    prev.pubProfile?.username !== next.pubProfile?.username ||
    prev.pubProfile?.id !== next.pubProfile?.id ||
    prev.pubProfile?.avatarUrl !== next.pubProfile?.avatarUrl ||
    prev.pubProfile?.avatarVer !== next.pubProfile?.avatarVer ||
    prev.ownAvatarUrl !== next.ownAvatarUrl ||
    prev.rankPosition !== next.rankPosition ||
    prev.unreadNotifs !== next.unreadNotifs ||
    Boolean(prev.hasPendingUpdate) !== Boolean(next.hasPendingUpdate) ||
    (prev.serverOffsetMs || 0) !== (next.serverOffsetMs || 0) ||
    prev.previewFrameId !== next.previewFrameId ||
    prev.previewNameEffectId !== next.previewNameEffectId ||
    prev.onNavigateHome !== next.onNavigateHome ||
    prev.onOpenProfile !== next.onOpenProfile ||
    prev.onOpenSettings !== next.onOpenSettings ||
    prev.onOpenNotifications !== next.onOpenNotifications ||
    prev.onOpenAuth !== next.onOpenAuth ||
    prev.onOpenDiamondStore !== next.onOpenDiamondStore
  ) {
    return false;
  }
  const p = prev.state;
  const n = next.state;
  if ((p.themeTrial || n.themeTrial) && Math.floor((p.t || 0) / 1000) !== Math.floor((n.t || 0) / 1000)) {
    return false;
  }
  return (
    Math.floor(p.day) === Math.floor(n.day) &&
    p.rank === n.rank &&
    Math.floor(p.cash) === Math.floor(n.cash) &&
    Math.floor(p.gems) === Math.floor(n.gems) &&
    Math.round(p.hap) === Math.round(n.hap) &&
    p.country?.[0] === n.country?.[0] &&
    p.eqStk === n.eqStk &&
    p.cosEq === n.cosEq &&
    p.cos === n.cos &&
    p.theme === n.theme &&
    p.themeTrial === n.themeTrial &&
    p.sub?.tier === n.sub?.tier &&
    p.sub?.exp === n.sub?.exp &&
    p.queueSub?.tier === n.queueSub?.tier &&
    p.queueSub?.exp === n.queueSub?.exp &&
    p.set.anim === n.set.anim
  );
});

interface NavBarProps {
  activeTab: TabId;
  shopSubTab?: ShopSubTab;
  govtSubTab?: GovtSubTab;
  pendingIncomingGifts: number;
  unclaimedRewardsCount?: number;
  viewedChangelogVersion?: string;
  uid?: string | null;
  onSelectTab: (tab: TabId) => void;
  onOpenShopSub?: (sub: ShopSubTab) => void;
  onOpenGovtSub?: (sub: GovtSubTab) => void;
  onOpenSettings?: () => void;
}

const MOBILE_PRIMARY_TABS: TabId[] = ['home', 'build', 'gov', 'quest'];

export const NavBar = React.memo<NavBarProps>(({
  activeTab,
  shopSubTab = 'rank',
  govtSubTab = 'infra',
  pendingIncomingGifts,
  unclaimedRewardsCount = 0,
  viewedChangelogVersion,
  uid,
  onSelectTab,
  onOpenShopSub,
  onOpenGovtSub,
  onOpenSettings,
}) => {
  const designSystem = useThemeDesignSystem();
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 1024 : false,
  );
  const [moreOpen, setMoreOpen] = useState(false);
  const [desktopMoreOpen, setDesktopMoreOpen] = useState(false);
  const dockRef = useRef<HTMLDivElement | null>(null);

  const hasUnread = hasUnreadChangelog(
    resolveViewedChangelogVersion(viewedChangelogVersion, uid),
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 1023px)');
    const sync = () => {
      setIsMobile(mq.matches);
      if (!mq.matches) setMoreOpen(false);
    };
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    if (!moreOpen) return;
    const onPointerDown = (ev: PointerEvent) => {
      if (dockRef.current && !dockRef.current.contains(ev.target as Node)) {
        setMoreOpen(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setMoreOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [moreOpen]);

  const isMoreActive =
    !MOBILE_PRIMARY_TABS.includes(activeTab);
  const moreBadgeTotal = pendingIncomingGifts + (hasUnread ? 1 : 0);

  if (isMobile) {
    return (
      <div className={`mob-dock-wrap mob-dock-wrap--${designSystem}`} data-ui-system={designSystem} ref={dockRef}>
        {moreOpen && (
          <div className="nav-more-backdrop" aria-hidden="true" onClick={() => setMoreOpen(false)} />
        )}
        {moreOpen && (
          <div className="nav-more-sheet" data-ui-system={designSystem} role="menu" aria-label="More destinations">
            <div className="nav-more-head">
              <span>Explore Nation</span>
              <button
                type="button"
                className="nav-more-close"
                aria-label="Close menu"
                onClick={() => setMoreOpen(false)}
              >
                <X size={14} />
              </button>
            </div>
            <div className="nav-more-grid">
              <button
                type="button"
                role="menuitem"
                className={`nav-more-item${activeTab === 'policy' ? ' on' : ''}`}
                onClick={() => {
                  onSelectTab('policy');
                  setMoreOpen(false);
                }}
              >
                <span className="nav-ic"><TabIcon tab="policy" size={18} active={activeTab === 'policy'} /></span>
                <span className="nav-more-text">
                  <b>Policies</b>
                  <small>Taxes &amp; laws</small>
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                className={`nav-more-item${activeTab === 'rivals' ? ' on' : ''}`}
                onClick={() => {
                  onSelectTab('rivals');
                  setMoreOpen(false);
                }}
              >
                <span className="nav-ic"><TabIcon tab="rivals" size={18} active={activeTab === 'rivals'} /></span>
                <span className="nav-more-text">
                  <b>Leaderboard</b>
                  <small>Friends, rankings &amp; DMs</small>
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                className={`nav-more-item${activeTab === 'stickers' ? ' on' : ''}`}
                onClick={() => {
                  onSelectTab('stickers');
                  setMoreOpen(false);
                }}
              >
                <span className="nav-ic"><TabIcon tab="stickers" size={18} active={activeTab === 'stickers'} /></span>
                <span className="nav-more-text">
                  <b>Stickers</b>
                  <small>Albums &amp; crates</small>
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                className={`nav-more-item${activeTab === 'trade' ? ' on' : ''}`}
                onClick={() => {
                  onSelectTab('trade');
                  setMoreOpen(false);
                }}
              >
                <span className="nav-ic"><TabIcon tab="trade" size={18} active={activeTab === 'trade'} /></span>
                <span className="nav-more-text">
                  <b>Gifts</b>
                  <small>Send &amp; receive</small>
                </span>
                {pendingIncomingGifts > 0 && <em className="nb">{pendingIncomingGifts}</em>}
              </button>

              <button
                type="button"
                role="menuitem"
                className={`nav-more-item${activeTab === 'shop' && shopSubTab !== 'sub' ? ' on' : ''}`}
                onClick={() => {
                  onOpenShopSub?.('diamond');
                  onSelectTab('shop');
                  setMoreOpen(false);
                }}
              >
                <span className="nav-ic"><Gem size={18} active={activeTab === 'shop' && shopSubTab !== 'sub'} /></span>
                <span className="nav-more-text">
                  <b>Diamond Store</b>
                  <small>Exclusives &amp; ranks</small>
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                className={`nav-more-item${activeTab === 'shop' && shopSubTab === 'sub' ? ' on' : ''}`}
                onClick={() => {
                  onOpenShopSub?.('sub');
                  onSelectTab('shop');
                  setMoreOpen(false);
                }}
              >
                <span className="nav-ic"><ShieldCheck size={18} active={activeTab === 'shop' && shopSubTab === 'sub'} /></span>
                <span className="nav-more-text">
                  <b>Subscription</b>
                  <small>Basic, Pro &amp; Ultimate</small>
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                className={`nav-more-item${activeTab === 'ads' ? ' on' : ''}`}
                data-testid="nav-ads-mobile"
                onClick={() => {
                  onSelectTab('ads');
                  setMoreOpen(false);
                }}
              >
                <span className="nav-ic"><TabIcon tab="ads" size={18} active={activeTab === 'ads'} /></span>
                <span className="nav-more-text">
                  <b>Ads</b>
                  <small>Rewarded ads &amp; perks</small>
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                className={`nav-more-item${activeTab === 'events' ? ' on' : ''}`}
                data-testid="nav-events-mobile"
                onClick={() => {
                  onSelectTab('events');
                  setMoreOpen(false);
                }}
              >
                <span className="nav-ic"><TabIcon tab="events" size={18} active={activeTab === 'events'} /></span>
                <span className="nav-more-text">
                  <b>Events</b>
                  <small>Winter Festival &amp; rewards</small>
                </span>
                <em className="nb">Live</em>
              </button>

              <button
                type="button"
                role="menuitem"
                className={`nav-more-item${activeTab === 'whatsnew' ? ' on' : ''}`}
                onClick={() => {
                  onSelectTab('whatsnew');
                  setMoreOpen(false);
                }}
              >
                <span className="nav-ic"><Megaphone size={18} /></span>
                <span className="nav-more-text">
                  <b>What&apos;s New</b>
                  <small>Update notes v{CURRENT_APP_VERSION}</small>
                </span>
                {hasUnread && <em className="nb">New</em>}
              </button>

              <button
                type="button"
                role="menuitem"
                className="nav-more-item"
                onClick={() => {
                  onOpenSettings?.();
                  setMoreOpen(false);
                }}
              >
                <span className="nav-ic"><Settings size={18} /></span>
                <span className="nav-more-text">
                  <b>Settings</b>
                  <small>Graphics, audio &amp; account</small>
                </span>
              </button>
            </div>
          </div>
        )}

        <nav id="nav" className={`nav--mobile nav--${designSystem}`} data-ui-system={designSystem} aria-label="Main navigation">
          {MOBILE_PRIMARY_TABS.map((key) => {
            const meta = TAB_META[key];
            const isOn = activeTab === key;
            return (
              <button
                key={key}
                type="button"
                className={isOn ? 'on' : ''}
                data-t={key}
                onClick={() => {
                  onSelectTab(key);
                  setMoreOpen(false);
                }}
              >
                <span className={`nav-ic${key === 'quest' && unclaimedRewardsCount > 0 ? ' li-reward-ready' : ''}`} aria-hidden="true">
                  <TabIcon tab={key} size={18} active={isOn} />
                </span>
                <span className="nav-lbl">{meta.label}</span>
                {key === 'quest' && unclaimedRewardsCount > 0 && (
                  <em className="nb" data-testid="nav-rewards-badge">
                    {unclaimedRewardsCount > 9 ? '9+' : unclaimedRewardsCount}
                  </em>
                )}
              </button>
            );
          })}

          <button
            type="button"
            className={`nav-more-btn${isMoreActive || moreOpen ? ' on' : ''}`}
            aria-expanded={moreOpen}
            aria-haspopup="menu"
            data-t={isMoreActive ? activeTab : 'more'}
            onClick={() => setMoreOpen((v) => !v)}
          >
            <span className="nav-ic" aria-hidden="true">
              {isMoreActive ? <TabIcon tab={activeTab} size={18} active /> : <MoreHorizontal size={18} strokeWidth={2.2} />}
            </span>
            <span className="nav-lbl">{isMoreActive ? TAB_META[activeTab].label : 'More'}</span>
            {moreBadgeTotal > 0 && (
              <em className="nb">
                {moreBadgeTotal > 9 ? '9+' : moreBadgeTotal}
              </em>
            )}
          </button>
        </nav>
      </div>
    );
  }

  return (
    <nav id="nav" className={`nav--desktop nav--${designSystem}`} data-ui-system={designSystem} aria-label="Main navigation">
      <button
        type="button"
        className={activeTab === 'home' ? 'on' : ''}
        data-t="home"
        onClick={() => onSelectTab('home')}
      >
        <span className="nav-ic"><TabIcon tab="home" size={17} active={activeTab === 'home'} /></span>
        <span className="nav-lbl">Home</span>
      </button>

      <button
        type="button"
        className={activeTab === 'build' ? 'on' : ''}
        data-t="build"
        onClick={() => onSelectTab('build')}
      >
        <span className="nav-ic"><TabIcon tab="build" size={17} active={activeTab === 'build'} /></span>
        <span className="nav-lbl">Buildings</span>
      </button>

      <button
        type="button"
        className={activeTab === 'gov' ? 'on' : ''}
        data-t="gov"
        onClick={() => onSelectTab('gov')}
      >
        <span className="nav-ic"><TabIcon tab="gov" size={17} active={activeTab === 'gov'} /></span>
        <span className="nav-lbl">Economy</span>
      </button>

      <button
        type="button"
        className={activeTab === 'policy' ? 'on' : ''}
        data-t="policy"
        onClick={() => onSelectTab('policy')}
      >
        <span className="nav-ic"><TabIcon tab="policy" size={17} active={activeTab === 'policy'} /></span>
        <span className="nav-lbl">Policies</span>
      </button>

      <button
        type="button"
        className={activeTab === 'quest' ? 'on' : ''}
        data-t="quest"
        onClick={() => onSelectTab('quest')}
      >
        <span className={`nav-ic${unclaimedRewardsCount > 0 ? ' li-reward-ready' : ''}`}><TabIcon tab="quest" size={17} active={activeTab === 'quest'} /></span>
        <span className="nav-lbl">Rewards</span>
        {unclaimedRewardsCount > 0 && (
          <em className="nb" data-testid="nav-rewards-badge">
            {unclaimedRewardsCount > 9 ? '9+' : unclaimedRewardsCount}
          </em>
        )}
      </button>

      <button
        type="button"
        className={activeTab === 'ads' ? 'on' : ''}
        data-t="ads"
        data-testid="nav-ads-desktop"
        onClick={() => onSelectTab('ads')}
      >
        <span className="nav-ic"><TabIcon tab="ads" size={17} active={activeTab === 'ads'} /></span>
        <span className="nav-lbl">Ads</span>
      </button>

      <button
        type="button"
        className={activeTab === 'events' ? 'on' : ''}
        data-t="events"
        data-testid="nav-events-desktop"
        onClick={() => onSelectTab('events')}
      >
        <span className="nav-ic"><TabIcon tab="events" size={17} active={activeTab === 'events'} /></span>
        <span className="nav-lbl">Events</span>
        <em className="nb">Live</em>
      </button>

      <button
        type="button"
        className={activeTab === 'rivals' ? 'on' : ''}
        data-t="rivals"
        onClick={() => onSelectTab('rivals')}
      >
        <span className="nav-ic"><TabIcon tab="rivals" size={17} active={activeTab === 'rivals'} /></span>
        <span className="nav-lbl">Leaderboard</span>
      </button>

      <button
        type="button"
        className={activeTab === 'stickers' ? 'on' : ''}
        data-t="stickers"
        onClick={() => onSelectTab('stickers')}
      >
        <span className="nav-ic"><TabIcon tab="stickers" size={17} active={activeTab === 'stickers'} /></span>
        <span className="nav-lbl">Stickers</span>
      </button>

      <button
        type="button"
        className={activeTab === 'trade' ? 'on' : ''}
        data-t="trade"
        onClick={() => onSelectTab('trade')}
      >
        <span className="nav-ic"><TabIcon tab="trade" size={17} active={activeTab === 'trade'} /></span>
        <span className="nav-lbl">Gifts</span>
        {pendingIncomingGifts > 0 && <em className="nb">{pendingIncomingGifts}</em>}
      </button>

      <button
        type="button"
        className={activeTab === 'shop' && shopSubTab !== 'sub' ? 'on' : ''}
        data-t="shop"
        onClick={() => {
          onOpenShopSub?.('diamond');
          onSelectTab('shop');
        }}
      >
        <span className="nav-ic"><Gem size={17} active={activeTab === 'shop' && shopSubTab !== 'sub'} /></span>
        <span className="nav-lbl">Diamond Store</span>
      </button>

      <button
        type="button"
        className={activeTab === 'shop' && shopSubTab === 'sub' ? 'on' : ''}
        data-t="sub"
        onClick={() => {
          onOpenShopSub?.('sub');
          onSelectTab('shop');
        }}
      >
        <span className="nav-ic"><ShieldCheck size={17} active={activeTab === 'shop' && shopSubTab === 'sub'} /></span>
        <span className="nav-lbl">Subscription</span>
      </button>

      <button
        type="button"
        className={activeTab === 'whatsnew' ? 'on' : ''}
        data-t="whatsnew"
        onClick={() => onSelectTab('whatsnew')}
      >
        <span className="nav-ic"><Megaphone size={17} /></span>
        <span className="nav-lbl">What&apos;s New</span>
        {hasUnread && <em className="nb nb--new">New</em>}
      </button>

      <button
        type="button"
        data-t="settings"
        onClick={() => onOpenSettings?.()}
      >
        <span className="nav-ic"><Settings size={17} /></span>
        <span className="nav-lbl">Settings</span>
      </button>

      <button
        type="button"
        className={`nav-more-desktop-toggle ${desktopMoreOpen ? 'is-open' : ''}`}
        onClick={() => setDesktopMoreOpen((v) => !v)}
      >
        <span className="nav-ic"><MoreHorizontal size={17} /></span>
        <span className="nav-lbl">More Views</span>
        <span className="nav-chev">
          {desktopMoreOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </span>
      </button>

      {desktopMoreOpen && (
        <div className="nav-sub-links">
          <button
            type="button"
            className={activeTab === 'gov' && govtSubTab === 'stats' ? 'on' : ''}
            onClick={() => {
              onOpenGovtSub?.('stats');
              onSelectTab('gov');
            }}
          >
            <BarChart3 size={15} />
            <span>Economy Stats</span>
          </button>
          <button
            type="button"
            className={activeTab === 'gov' && govtSubTab === 'ecosystem' ? 'on' : ''}
            onClick={() => {
              onOpenGovtSub?.('ecosystem');
              onSelectTab('gov');
            }}
          >
            <Coins size={15} />
            <span>Ecosystem &amp; Finance</span>
          </button>
          <button
            type="button"
            className={activeTab === 'gov' && govtSubTab === 'research' ? 'on' : ''}
            onClick={() => {
              onOpenGovtSub?.('research');
              onSelectTab('gov');
            }}
          >
            <FlaskConical size={15} />
            <span>Research Lab</span>
          </button>
          <button
            type="button"
            className={activeTab === 'gov' && govtSubTab === 'projects' ? 'on' : ''}
            onClick={() => {
              onOpenGovtSub?.('projects');
              onSelectTab('gov');
            }}
          >
            <Hammer size={15} />
            <span>Mega Projects</span>
          </button>
          <button
            type="button"
            className={activeTab === 'gov' && govtSubTab === 'decisions' ? 'on' : ''}
            onClick={() => {
              onOpenGovtSub?.('decisions');
              onSelectTab('gov');
            }}
          >
            <Zap size={15} />
            <span>Cabinet Decisions</span>
          </button>
          <button
            type="button"
            className={activeTab === 'shop' && (shopSubTab === 'rank' || shopSubTab === 'boost') ? 'on' : ''}
            onClick={() => {
              onOpenShopSub?.('rank');
              onSelectTab('shop');
            }}
          >
            <SlidersHorizontal size={15} />
            <span>Ranks &amp; Boosters</span>
          </button>
        </div>
      )}
    </nav>
  );
});
