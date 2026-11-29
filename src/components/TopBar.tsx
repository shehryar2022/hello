import React from 'react';
import { MAX_RANK, RANKS, TAB_META } from '../game/constants';
import { getEquippedCosmetics } from '../game/cosmetics';
import { formatNumber } from '../game/rules';
import type { GameState, PlayerProfile, TabId } from '../game/types';
import { CosmeticAvatar, CosmeticName } from './CosmeticIdentity';
import { AnimatedNumber } from './ui';
import {
  Bell,
  CashCoinIcon,
  Cloud,
  CountryFlag,
  GemDiamondIcon,
  IdCard,
  Landmark,
  Lock,
  SlidersHorizontal,
  StickerArt,
  TabIcon,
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
  const equipped = getEquippedCosmetics(state);
  const activeFrame = previewFrameId || equipped.frame;
  const activeNameFx = previewNameEffectId || equipped.nameEffect;

  return (
    <header className="top">
      <div className="who">
        {cc ? (
          <button
            type="button"
            className="flag"
            style={activeFrame ? { padding: 0, background: 'transparent', overflow: 'visible', boxShadow: 'none' } : undefined}
            title="View profile"
            aria-label="View profile"
            onClick={onOpenProfile}
          >
            {activeFrame ? (
              <CosmeticAvatar countryCode={cc} frameId={activeFrame} size="md" />
            ) : (
              <CountryFlag code={cc} alt={state.country[1]} />
            )}
          </button>
        ) : (
          <button type="button" className="flag" title="View profile" aria-label="View profile" onClick={onOpenProfile}>
            <Landmark size={20} color="var(--gold)" />
          </button>
        )}
        <div>
          <h1>Country Economy Tycoon</h1>
          <small>{dateLabel}</small>
        </div>
      </div>

      <div className="pill res">
        <b title="Coins">
          <i>
            <CashCoinIcon size={20} />
          </i>
          <AnimatedNumber value={state.cash} format={formatNumber} data-testid="hud-cash" />
        </b>
        <b className="g" title="Diamonds">
          <i>
            <GemDiamondIcon size={19} />
          </i>
          <AnimatedNumber value={Math.floor(state.gems)} format={(n) => String(Math.round(n))} data-testid="hud-gems" />
        </b>
      </div>

      <div className="acts2">
        <button type="button" className="profbtn" title="Profile" aria-label="Profile" onClick={onOpenProfile}>
          <IdCard size={18} strokeWidth={2} />
        </button>
        <button type="button" className="profbtn" title="Settings" aria-label="Settings" onClick={onOpenSettings}>
          <SlidersHorizontal size={18} strokeWidth={2} />
        </button>
        <button type="button" className="profbtn bell" title="Notifications" aria-label="Notifications" onClick={onOpenNotifications}>
          <Bell size={18} strokeWidth={2} />
          {unreadNotifs > 0 && <i>{unreadNotifs > 9 ? '9+' : unreadNotifs}</i>}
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

export const NavBar = React.memo<NavBarProps>(({
  activeTab,
  pendingIncomingGifts,
  unclaimedRewardsCount = 0,
  onSelectTab,
}) => {
  const navRef = React.useRef<HTMLElement | null>(null);

  React.useEffect(() => {
    const navEl = navRef.current;
    if (!navEl || typeof window === 'undefined' || window.innerWidth >= 1024) return;
    const activeBtn = navEl.querySelector<HTMLButtonElement>(`button[data-t="${activeTab}"]`);
    if (activeBtn && typeof activeBtn.scrollIntoView === 'function') {
      activeBtn.scrollIntoView({ behavior: 'auto', inline: 'nearest', block: 'nearest' });
    }
  }, [activeTab]);

  const entries = Object.entries(TAB_META) as Array<[TabId, (typeof TAB_META)[TabId]]>;
  return (
    <nav id="nav" ref={navRef} aria-label="Main navigation">
      {entries.map(([key, meta]) => (
        <button
          key={key}
          type="button"
          className={activeTab === key ? 'on' : ''}
          data-t={key}
          onClick={() => onSelectTab(key)}
        >
          <span aria-hidden="true">
            <TabIcon tab={key} size={18} />
          </span>
          {meta.label}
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

