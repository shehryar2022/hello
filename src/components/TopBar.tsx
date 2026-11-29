import React, { useEffect, useRef, useState } from 'react';
import { MAX_RANK, RANKS, TAB_META } from '../game/constants';
import { getEquippedCosmetics } from '../game/cosmetics';
import { formatNumber } from '../game/rules';
import type { GameState, PlayerProfile, TabId } from '../game/types';
import { CosmeticAvatar, CosmeticName } from './CosmeticIdentity';
import { AnimatedNumber } from './ui';
import {
  Bell,
  CashCoinIcon,
  ChevronRight,
  Cloud,
  CountryFlag,
  GemDiamondIcon,
  IdCard,
  Landmark,
  Layers,
  Lock,
  SlidersHorizontal,
  Smile,
  StickerArt,
  TabIcon,
  X,
} from './GameIcons';

interface TopBarProps {
  state: GameState;
  uid: string | null;
  pubProfile: PlayerProfile | null;
  rankPosition: number;
  unreadNotifs: number;
  previewFrameId?: string;
  previewNameEffectId?: string;
  onOpenProfile: () => void;
  onOpenSettings: () => void;
  onOpenNotifications: () => void;
  onOpenAuth: () => void;
}

const MONTH_YEAR_FORMATTER = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' });

export const TopBar = React.memo<TopBarProps>(({
  state,
  uid,
  pubProfile,
  rankPosition,
  unreadNotifs,
  previewFrameId,
  previewNameEffectId,
  onOpenProfile,
  onOpenSettings,
  onOpenNotifications,
  onOpenAuth,
}) => {
  const dt = new Date(2000, 0, 1 + Math.floor(state.day));
  const rankDef = RANKS[Math.max(1, Math.min(MAX_RANK, state.rank || 1))] || RANKS[1];
  const dateLabel = `${MONTH_YEAR_FORMATTER.format(dt)} · ${rankDef.n} · #${rankPosition}`;
  const cc = state.country?.[0];
  const countryName = state.country?.[1] || 'Your Nation';
  const equipped = getEquippedCosmetics(state);
  const activeFrame = previewFrameId || equipped.frame;
  const activeNameFx = previewNameEffectId || equipped.nameEffect;

  return (
    <header className="top">
      <div className="who">
        <button
          type="button"
          className="who-capsule"
          title="View national profile"
          aria-label="View national profile"
          onClick={onOpenProfile}
        >
          <span
            className="flag"
            style={activeFrame ? { padding: 0, background: 'transparent', overflow: 'visible', boxShadow: 'none' } : undefined}
          >
            {cc ? (
              activeFrame ? (
                <CosmeticAvatar countryCode={cc} frameId={activeFrame} size="md" />
              ) : (
                <CountryFlag code={cc} alt={countryName} />
              )
            ) : (
              <Landmark size={20} color="var(--gold)" />
            )}
          </span>
          <span className="who-meta">
            <span className="who-country-row">
              <b>{countryName}</b>
              <ChevronRight size={14} className="who-chev" aria-hidden="true" />
            </span>
            <small className="who-rank-sub">#{rankPosition} Global · {rankDef.n}</small>
            <small className="who-date-desktop">{dateLabel}</small>
          </span>
        </button>
      </div>

      <div className="pill res" aria-label="National treasury and citizen mood">
        <b className="kpi-pill kpi-pill--cash" title="Treasury Coins">
          <i className="kpi-3d-ic kpi-3d-ic--cash">
            <CashCoinIcon size={18} />
          </i>
          <span className="kpi-val-wrap">
            <small className="kpi-lbl">Treasury</small>
            <AnimatedNumber value={state.cash} format={formatNumber} data-testid="hud-cash" />
          </span>
        </b>
        <b className="g kpi-pill kpi-pill--gems" title="Diamonds">
          <i className="kpi-3d-ic kpi-3d-ic--gems">
            <GemDiamondIcon size={17} />
          </i>
          <span className="kpi-val-wrap">
            <small className="kpi-lbl">Diamonds</small>
            <AnimatedNumber value={Math.floor(state.gems)} format={(n) => String(Math.round(n))} data-testid="hud-gems" />
          </span>
        </b>
        <b className="kpi-pill kpi-pill--hap" title="Citizen Happiness">
          <i className="kpi-3d-ic kpi-3d-ic--hap">
            <Smile size={16} color="#5e3a00" strokeWidth={2.4} />
          </i>
          <span className="kpi-val-wrap">
            <small className="kpi-lbl">Happiness</small>
            <span className="tabular-nums">{Math.round(state.hap)}%</span>
          </span>
        </b>
      </div>

      <div className="acts2">
        <button type="button" className="profbtn profbtn--profile" title="Profile" aria-label="Profile" onClick={onOpenProfile}>
          <IdCard size={18} strokeWidth={2.1} />
        </button>
        <button type="button" className="profbtn bell" title="Notifications" aria-label="Notifications" onClick={onOpenNotifications}>
          <Bell size={18} strokeWidth={2.1} />
          {unreadNotifs > 0 && <i>{unreadNotifs > 9 ? '9+' : unreadNotifs}</i>}
        </button>
        <button type="button" className="profbtn" title="Settings" aria-label="Settings" onClick={onOpenSettings}>
          <SlidersHorizontal size={18} strokeWidth={2.1} />
        </button>
        <button type="button" className="btn sm" id="login" onClick={onOpenAuth}>
          {uid ? <Cloud size={15} strokeWidth={2.2} /> : <Lock size={14} strokeWidth={2.2} />}
          {state.eqStk && (
            <span className="lb-stk-badge" title="Equipped Sticker">
              <StickerArt id={state.eqStk} size={14} />
            </span>
          )}
          {uid && pubProfile ? (
            <CosmeticName name={pubProfile.username} nameEffectId={activeNameFx} />
          ) : (
            <span>{uid ? 'Syncing' : 'Login'}</span>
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
    prev.rankPosition !== next.rankPosition ||
    prev.unreadNotifs !== next.unreadNotifs ||
    prev.previewFrameId !== next.previewFrameId ||
    prev.previewNameEffectId !== next.previewNameEffectId ||
    prev.onOpenProfile !== next.onOpenProfile ||
    prev.onOpenSettings !== next.onOpenSettings ||
    prev.onOpenNotifications !== next.onOpenNotifications ||
    prev.onOpenAuth !== next.onOpenAuth
  ) {
    return false;
  }
  const p = prev.state;
  const n = next.state;
  return (
    Math.floor(p.day) === Math.floor(n.day) &&
    p.rank === n.rank &&
    Math.floor(p.cash) === Math.floor(n.cash) &&
    Math.floor(p.gems) === Math.floor(n.gems) &&
    Math.round(p.hap) === Math.round(n.hap) &&
    p.country?.[0] === n.country?.[0] &&
    p.eqStk === n.eqStk &&
    p.cosEq === n.cosEq &&
    p.cos === n.cos
  );
});

interface NavBarProps {
  activeTab: TabId;
  pendingIncomingGifts: number;
  unclaimedRewardsCount?: number;
  onSelectTab: (tab: TabId) => void;
}

const MOBILE_PRIMARY_TABS: TabId[] = ['build', 'gov', 'policy', 'rivals'];
const MOBILE_MORE_TABS: TabId[] = ['stickers', 'trade', 'quest', 'shop'];
const MOBILE_MORE_SUBTITLES: Partial<Record<TabId, string>> = {
  stickers: 'Albums & crates',
  trade: 'Send & receive',
  quest: 'Streaks & goals',
  shop: 'Ranks, perks & gems',
};

export const NavBar = React.memo<NavBarProps>(({
  activeTab,
  pendingIncomingGifts,
  unclaimedRewardsCount = 0,
  onSelectTab,
}) => {
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 1024 : false,
  );
  const [moreOpen, setMoreOpen] = useState(false);
  const dockRef = useRef<HTMLDivElement | null>(null);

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

  const entries = Object.entries(TAB_META) as Array<[TabId, (typeof TAB_META)[TabId]]>;
  const isMoreActive = MOBILE_MORE_TABS.includes(activeTab);
  const moreBadgeTotal = pendingIncomingGifts + unclaimedRewardsCount;

  if (isMobile) {
    return (
      <div className="mob-dock-wrap" ref={dockRef}>
        {moreOpen && (
          <div className="nav-more-backdrop" aria-hidden="true" onClick={() => setMoreOpen(false)} />
        )}
        {moreOpen && (
          <div className="nav-more-sheet" role="menu" aria-label="More destinations">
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
              {MOBILE_MORE_TABS.map((key) => {
                const meta = TAB_META[key];
                const isOn = activeTab === key;
                return (
                  <button
                    key={key}
                    type="button"
                    role="menuitem"
                    className={`nav-more-item${isOn ? ' on' : ''}`}
                    data-t={key}
                    onClick={() => {
                      onSelectTab(key);
                      setMoreOpen(false);
                    }}
                  >
                    <span className="nav-ic" aria-hidden="true">
                      <TabIcon tab={key} size={18} />
                    </span>
                    <span className="nav-more-text">
                      <b>{meta.label}</b>
                      <small>{MOBILE_MORE_SUBTITLES[key] || meta.subtitle.split(',')[0]}</small>
                    </span>
                    {key === 'trade' && pendingIncomingGifts > 0 && (
                      <em className="nb">{pendingIncomingGifts}</em>
                    )}
                    {key === 'quest' && unclaimedRewardsCount > 0 && (
                      <em className="nb" data-testid="nav-rewards-badge">
                        {unclaimedRewardsCount > 9 ? '9+' : unclaimedRewardsCount}
                      </em>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <nav id="nav" className="nav--mobile" aria-label="Main navigation">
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
                <span className="nav-ic" aria-hidden="true">
                  <TabIcon tab={key} size={18} />
                </span>
                <span className="nav-lbl">{meta.label}</span>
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
              {isMoreActive ? <TabIcon tab={activeTab} size={18} /> : <Layers size={18} strokeWidth={2.2} />}
            </span>
            <span className="nav-lbl">{isMoreActive ? TAB_META[activeTab].label : 'More'}</span>
            {moreBadgeTotal > 0 && (
              <em className="nb" data-testid={unclaimedRewardsCount > 0 && !moreOpen ? 'nav-rewards-badge' : undefined}>
                {moreBadgeTotal > 9 ? '9+' : moreBadgeTotal}
              </em>
            )}
          </button>
        </nav>
      </div>
    );
  }

  return (
    <nav id="nav" aria-label="Main navigation">
      {entries.map(([key, meta]) => (
        <button
          key={key}
          type="button"
          className={activeTab === key ? 'on' : ''}
          data-t={key}
          onClick={() => onSelectTab(key)}
        >
          <span className="nav-ic" aria-hidden="true">
            <TabIcon tab={key} size={18} />
          </span>
          <span className="nav-lbl">{meta.label}</span>
          {key === 'trade' && pendingIncomingGifts > 0 && (
            <em className="nb">{pendingIncomingGifts}</em>
          )}
          {key === 'quest' && unclaimedRewardsCount > 0 && (
            <em className="nb" data-testid="nav-rewards-badge">
              {unclaimedRewardsCount > 9 ? '9+' : unclaimedRewardsCount}
            </em>
          )}
        </button>
      ))}
    </nav>
  );
});
