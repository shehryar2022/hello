import React, { memo, useEffect, useState } from 'react';
import { FIREBASE_CONFIG, isFirebaseConfigured } from '../../firebase/config';
import { formatErrorLogReport, type AppErrorEntry } from '../../firebase/errorLog';
import {
  CURRENT_APP_VERSION,
  hasUnreadChangelog,
  resolveViewedChangelogVersion,
} from '../../game/changelog';
import { COUNTRIES, MAX_RANK, RANKS, SUBSCRIPTIONS } from '../../game/constants';
import {
  formatBuddyCoins,
  formatNumber,
  getAuthoritativeBuddyCoins,
  isProfileSubActive,
  MAX_PLAYER_LEVEL,
} from '../../game/rules';
import {
  PREMIUM_DESIGN_THEME_IDS,
  getActiveThemeId,
  getActiveThemeTrial,
  getCosmeticDef,
  isThemeOwnedOrTrial,
} from '../../game/cosmetics';
import type {
  EquippedCosmetics,
  GameState,
  GameThemeId,
  GraphicsSettings,
  NotificationItem,
  PlayerProfile,
  RuntimePerfStats,
} from '../../game/types';
import { THEME_DESIGN_PROFILES } from '../../themes/themeSystem';
import { CosmeticBadgeChip, CosmeticCardWrap, CosmeticName } from '../CosmeticIdentity';
import { GraphicsSettingsPanel } from '../GraphicsSettingsPanel';
import { PlayerAvatar } from '../PlayerAvatar';
import { PwaInstallSection } from '../pwa/PwaInstallSection';
import type { PwaControllerResult } from '../../pwa/usePwaController';
import type { LegalDocId } from '../legal/LegalPages';
import {
  AlertTriangle,
  ArrowLeft,
  BadgeCheck,
  Ban,
  Bell,
  BuddyCoinIcon,
  Camera,
  ChevronRight,
  Cloud,
  Copy,
  CountryFlag,
  Flag,
  GemDiamondIcon,
  Gift,
  Globe,
  HelpCircle,
  Info,
  Landmark,
  Lock,
  LogOut,
  Mail,
  NotifIcon,
  Palette,
  RankEmblem,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  StickerArt,
  SubIcon,
  Trash2,
  User,
  UserCheck,
  UserPlus,
  Volume2,
} from '../GameIcons';

interface ProfileModalProps {
  profile: PlayerProfile | null;
  isMe: boolean;
  uid: string | null;
  ownCosmetics?: EquippedCosmetics;
  ownEqStk?: string;
  animationsEnabled?: boolean;
  isFriend?: boolean;
  isBlocked?: boolean;
  ownAvatarUrl?: string | null;
  ownAvatarVer?: number;
  onClose: () => void;
  onOpenAvatarEditor?: () => void;
  onGift: (profile: PlayerProfile) => void;
  onMessage: (profile: PlayerProfile) => void;
  onAddFriend?: (profile: PlayerProfile) => void;
  onBlockPlayer?: (profile: PlayerProfile) => void;
  onReportPlayer?: (profile: PlayerProfile) => void;
  signingOut?: boolean;
  onSignOut: () => void;
}

const NOTIF_TIME_FORMATTER = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit',
  minute: '2-digit',
});

function useEscapeClose(active: boolean, onClose: () => void) {
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, onClose]);
}

export const ProfileModal: React.FC<ProfileModalProps> = memo(({
  profile,
  isMe,
  uid,
  ownCosmetics,
  ownEqStk,
  animationsEnabled = true,
  isFriend = false,
  isBlocked = false,
  ownAvatarUrl,
  ownAvatarVer,
  onClose,
  onOpenAvatarEditor,
  onGift,
  onMessage,
  onAddFriend,
  onBlockPlayer,
  onReportPlayer,
  signingOut = false,
  onSignOut,
}) => {
  useEscapeClose(Boolean(profile), onClose);
  if (!profile) return null;
  const rk = RANKS[Math.max(1, Math.min(MAX_RANK, profile.rank || 1))] || RANKS[1];
  const subTier = isProfileSubActive(profile, Date.now());
  const subDef = subTier ? SUBSCRIPTIONS.find((x) => x.id === subTier) : null;
  const clampedLevel = Math.min(MAX_PLAYER_LEVEL, Math.max(1, Math.floor(profile.level || 1)));
  const frameId = (isMe ? ownCosmetics?.frame : undefined) || profile.cosFrame;
  const nameFxId = (isMe ? ownCosmetics?.nameEffect : undefined) || profile.cosNameFx;
  const badgeId = (isMe ? ownCosmetics?.badge : undefined) || profile.cosBadge;
  const animId = (isMe ? ownCosmetics?.anim : undefined) || profile.cosAnim;
  const eqStkId = (isMe ? ownEqStk : undefined) || profile.eqStk;
  const resolvedProfileAvatar = isMe
    ? (ownAvatarUrl !== undefined ? (ownAvatarUrl ?? '') : profile.avatarUrl)
    : (typeof profile.avatarUrl === 'string' ? profile.avatarUrl : '');

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="Player Profile" onClick={onClose}>
      <CosmeticCardWrap
        animId={animId}
        premiumVfxId={isMe ? ownCosmetics?.premiumVfx : undefined}
        animationsEnabled={animationsEnabled}
        className={`card profile-modal-card ${subTier ? `sub-card sub-card--${subTier}` : ''}`}
      >
        <div onClick={(e) => e.stopPropagation()} style={{ position: 'relative', zIndex: 1 }}>
          <div className="profile-modal-avatar-wrap">
            <PlayerAvatar
              uid={isMe ? uid : profile.id}
              username={profile.username}
              countryCode={profile.countryCode}
              size={84}
              frameId={frameId}
              animEnabled={animationsEnabled}
              avatarUrlOverride={resolvedProfileAvatar}
              avatarVer={isMe ? (ownAvatarVer ?? profile.avatarVer) : profile.avatarVer}
              isAuthoritativeUrl={!isMe || ownAvatarUrl !== undefined || typeof profile.avatarUrl === 'string'}
            />
            {isMe && onOpenAvatarEditor && (
              <button
                type="button"
                className="btn sm ghost profile-change-photo-btn"
                data-testid="profile-change-photo-btn"
                onClick={() => {
                  onClose();
                  onOpenAvatarEditor();
                }}
              >
                <Camera size={14} />
                <span>Change Photo</span>
              </button>
            )}
          </div>
          {rk.id > 0 && (
            <div className="rank-badge big" style={{ '--c': rk.c } as React.CSSProperties} title={rk.n}>
              <RankEmblem rank={rk.id} size={26} />
            </div>
          )}
          <h2 style={{ flexWrap: 'wrap', gap: 6, justifyContent: 'center' }}>
            <CosmeticName name={profile.username} nameEffectId={nameFxId} />
            <BadgeCheck size={17} color="#2563eb" />
          </h2>
          {(badgeId || eqStkId) && (
            <div style={{ marginTop: 4, display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              {badgeId && <CosmeticBadgeChip badgeId={badgeId} />}
              {eqStkId && (
                <span className="lb-stk-badge" title="Equipped Sticker">
                  <StickerArt id={eqStkId} size={18} />
                </span>
              )}
            </div>
          )}
          <p style={{ margin: '4px 0 8px' }}>
            {profile.countryName} · {rk.n}
          </p>
          {subTier && subDef && (
            <div style={{ marginBottom: 8, display: 'flex', justifyContent: 'center' }}>
              <span className={`sub-crest sub-crest--${subTier}`}>
                <span className="sub-crest-ic">
                  <SubIcon tier={subTier} size={13} />
                </span>
                <span>{subDef.n}</span>
              </span>
            </div>
          )}

        <div className="pstat">
          <div>
            <span>GDP</span>
            <b>₨ {formatNumber(profile.gdp || 0)}</b>
          </div>
          <div>
            <span>Cash</span>
            <b>₨ {formatNumber(profile.cash || 0)}</b>
          </div>
          <div>
            <span>Diamonds</span>
            <b>
              <GemDiamondIcon size={14} /> {Math.floor(profile.gems || 0)}
            </b>
          </div>
          <div>
            <span>Buddy Coins</span>
            <b data-testid="profile-buddy-coins">
              <BuddyCoinIcon size={14} /> {formatBuddyCoins(getAuthoritativeBuddyCoins(profile))}
            </b>
          </div>
          <div>
            <span>Level</span>
            <b>Lv {clampedLevel}</b>
          </div>
          <div>
            <span>Buildings</span>
            <b>{profile.stats?.buildings || 0}</b>
          </div>
          <div>
            <span>Gifts Done</span>
            <b>{profile.stats?.completedTrades || 0}</b>
          </div>
          <div>
            <span>Gifts Sent</span>
            <b>{profile.stats?.tradesSent || 0}</b>
          </div>
          <div>
            <span>Cash Gifted</span>
            <b>₨ {formatNumber(profile.stats?.cashTraded || 0)}</b>
          </div>
        </div>

        <div className="pid">Player ID: #{String(profile.id || 'offline').slice(0, 10)}</div>

        <div className="acts" style={{ marginTop: 14, flexWrap: 'wrap' }}>
          {!isMe && uid && (
            <>
              <button type="button" className="btn mint" onClick={() => onGift(profile)}>
                <Gift size={15} />
                <span>Send Gift</span>
              </button>
              {isFriend ? (
                <button type="button" className="btn" onClick={() => onMessage(profile)}>
                  <Mail size={15} />
                  <span>Message</span>
                </button>
              ) : !isBlocked && onAddFriend ? (
                <button type="button" className="btn gold" onClick={() => onAddFriend(profile)}>
                  <UserPlus size={15} />
                  <span>Add Friend</span>
                </button>
              ) : (
                <span className="btn sm" style={{ opacity: 0.72, cursor: 'default' }}>
                  <UserCheck size={14} />
                  <span>{isBlocked ? 'Blocked' : 'Friends Only DM'}</span>
                </span>
              )}
              {onBlockPlayer && (
                <button type="button" className="btn sm" onClick={() => onBlockPlayer(profile)}>
                  <Ban size={14} />
                  <span>{isBlocked ? 'Unblock' : 'Block'}</span>
                </button>
              )}
              {onReportPlayer && (
                <button type="button" className="btn sm" onClick={() => onReportPlayer(profile)}>
                  <Flag size={14} />
                  <span>Report</span>
                </button>
              )}
            </>
          )}
          {isMe && uid && (
            <button
              type="button"
              className="btn red"
              data-testid="profile-signout-btn"
              disabled={signingOut}
              onClick={onSignOut}
            >
              <LogOut size={14} />
              <span>{signingOut ? 'Signing out…' : 'Sign out'}</span>
            </button>
          )}
          <button type="button" className="btn sm primary" onClick={onClose}>
            Close
          </button>
        </div>
        </div>
      </CosmeticCardWrap>
    </div>
  );
});

interface SettingsModalProps {
  open: boolean;
  state: GameState;
  graphics: GraphicsSettings;
  perfStats: RuntimePerfStats;
  uid: string | null;
  email: string | null;
  username: string;
  countryCode: string;
  serverOffsetMs?: number;
  avatarUrl?: string | null;
  avatarVer?: number;
  viewedChangelogVersion?: string;
  errorCount: number;
  pwa?: PwaControllerResult;
  onToggleSetting: (key: 'sfx' | 'vib' | 'anim') => void;
  onApplyGraphics: (next: GraphicsSettings) => void;
  onOpenAuth: () => void;
  onOpenAvatarEditor: () => void;
  onOpenWhatsNew: () => void;
  onOpenErrorLog: () => void;
  onOpenLegalDoc?: (docId: LegalDocId) => void;
  onRequestReset: () => void;
  isAdmin?: boolean;
  onOpenBuddyCoinAdmin?: () => void;
  isOwnerCoAdmin?: boolean;
  onOpenOwnerCoAdmin?: () => void;
  signingOut?: boolean;
  onSignOut: () => void;
  onSelectTheme?: (themeId: GameThemeId) => void;
  onOpenDiamondStore?: () => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = memo(({
  open,
  state,
  graphics,
  perfStats,
  uid,
  email,
  username,
  countryCode,
  serverOffsetMs = 0,
  avatarUrl,
  avatarVer,
  viewedChangelogVersion,
  errorCount,
  pwa,
  onToggleSetting,
  onApplyGraphics,
  onOpenAuth,
  onOpenAvatarEditor,
  onOpenWhatsNew,
  onOpenErrorLog,
  onOpenLegalDoc,
  onRequestReset,
  isAdmin = false,
  onOpenBuddyCoinAdmin,
  isOwnerCoAdmin = false,
  onOpenOwnerCoAdmin,
  signingOut = false,
  onSignOut,
  onSelectTheme,
  onOpenDiamondStore,
  onClose,
}) => {
  const [section, setSection] = useState<'general' | 'graphics' | 'about' | 'help'>('general');
  useEscapeClose(open, onClose);
  useEffect(() => {
    if (open) setSection('general');
  }, [open]);
  if (!open) return null;

  const hasUnread = hasUnreadChangelog(
    resolveViewedChangelogVersion(viewedChangelogVersion, uid),
  );
  const playerIdDisplay = uid ? `#${uid.slice(0, 8).toUpperCase()}` : '#OFFLINE';
  const qualityLabel = graphics.preset
    ? `${graphics.preset[0].toUpperCase()}${graphics.preset.slice(1)}`
    : 'Balanced';

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="Settings" onClick={onClose}>
      <div
        className={`card settings-modal-card${section === 'graphics' ? ' settings-wide' : ''}`}
        data-testid="settings-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="settings-hdr">
          {section !== 'general' ? (
            <button
              type="button"
              className="ref-back-btn"
              aria-label="Back to Settings"
              onClick={() => setSection('general')}
            >
              <ArrowLeft size={16} />
            </button>
          ) : (
            <span className="settings-hdr-ic" aria-hidden="true">
              <SlidersHorizontal size={18} color="#2563eb" />
            </span>
          )}
          <h2>
            {section === 'graphics'
              ? 'Graphics Quality'
              : section === 'about'
                ? 'About Game'
                : section === 'help'
                  ? 'Help & Support'
                  : 'Settings'}
          </h2>
          <button type="button" className="btn sm ghost" onClick={onClose} style={{ marginLeft: 'auto' }}>
            Done
          </button>
        </div>

        {section === 'general' ? (
          <div className="settings-body">
            {/* Profile Banner matching Reference */}
            <div className="settings-profile-card">
              <button
                type="button"
                className="home-avatar-edit-btn"
                onClick={() => {
                  onClose();
                  onOpenAvatarEditor();
                }}
                title="Change profile photo"
                aria-label="Change profile photo"
              >
                <PlayerAvatar
                  uid={uid}
                  username={username}
                  countryCode={countryCode}
                  avatarUrl={avatarUrl === '' ? '' : avatarUrl || undefined}
                  avatarVer={avatarVer}
                  isAuthoritativeUrl
                  size={56}
                  frameId={state.cosEq?.frame}
                  animEnabled={Boolean(state.set.anim)}
                />
                <span className="home-avatar-cam" aria-hidden="true">
                  <Camera size={11} />
                </span>
              </button>
              <div className="settings-profile-copy">
                <div className="settings-profile-name">
                  <b>{username || state.country?.[1] || 'National Leader'}</b>
                  <BadgeCheck size={16} color="#2563eb" />
                </div>
                <small>Player ID: {playerIdDisplay}</small>
                <button
                  type="button"
                  className="settings-photo-link"
                  data-testid="settings-change-photo-btn"
                  onClick={() => {
                    onClose();
                    onOpenAvatarEditor();
                  }}
                >
                  Change Profile Photo
                </button>
              </div>
            </div>

            {/* Clean Rounded Grouped List */}
            <div className="settings-group">
              <button type="button" className="settings-row-btn" onClick={onOpenAuth}>
                <span className="settings-row-ic settings-row-ic--slate"><User size={16} /></span>
                <span className="settings-row-copy">
                  <b>Account Settings</b>
                  <small>{uid ? email || 'Cloud sync enabled' : 'Offline — Sign in to link cloud save'}</small>
                </span>
                <ChevronRight size={16} color="var(--mu)" />
              </button>

              <div className="settings-row-item">
                <span className="settings-row-ic settings-row-ic--blue"><Volume2 size={16} /></span>
                <span className="settings-row-copy">
                  <b>Sound Effects</b>
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-label="Sound effects"
                  aria-checked={!!state.set.sfx}
                  className={`ref-switch ${state.set.sfx ? 'on' : ''}`}
                  onClick={() => onToggleSetting('sfx')}
                >
                  <span />
                </button>
              </div>

              <div className="settings-row-item">
                <span className="settings-row-ic settings-row-ic--indigo"><Sparkles size={16} /></span>
                <span className="settings-row-copy">
                  <b>UI Animations</b>
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-label="UI Animations"
                  aria-checked={!!state.set.anim}
                  className={`ref-switch ${state.set.anim ? 'on' : ''}`}
                  onClick={() => onToggleSetting('anim')}
                >
                  <span />
                </button>
              </div>

              <div className="settings-row-item">
                <span className="settings-row-ic settings-row-ic--mint"><Smartphone size={16} /></span>
                <span className="settings-row-copy">
                  <b>Haptic Vibration</b>
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-label="Haptic vibration"
                  aria-checked={!!state.set.vib}
                  className={`ref-switch ${state.set.vib ? 'on' : ''}`}
                  onClick={() => onToggleSetting('vib')}
                >
                  <span />
                </button>
              </div>

              <div className="settings-row-item">
                <span className="settings-row-ic settings-row-ic--slate"><Globe size={16} /></span>
                <span className="settings-row-copy">
                  <b>Language</b>
                </span>
                <span className="settings-row-val">English</span>
              </div>

              <button type="button" className="settings-row-btn" onClick={() => setSection('graphics')}>
                <span className="settings-row-ic settings-row-ic--sky"><SlidersHorizontal size={16} /></span>
                <span className="settings-row-copy">
                  <b>Graphics Quality</b>
                </span>
                <span className="settings-row-val">{qualityLabel}</span>
                <ChevronRight size={16} color="var(--mu)" />
              </button>

              {(() => {
                const nowMs = Date.now() + serverOffsetMs;
                const currentTheme = getActiveThemeId(state, nowMs);
                const trial = getActiveThemeTrial(state, nowMs);
                const switchOptions: GameThemeId[] = ['midnight_galaxy', ...PREMIUM_DESIGN_THEME_IDS];
                return (
                  <div className="settings-row-item" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                        <span className="settings-row-ic settings-row-ic--indigo"><Palette size={16} /></span>
                        <span className="settings-row-copy">
                          <b>UI Design System</b>
                          <small>
                            {trial
                              ? `Trial active: ${getCosmeticDef(`theme_${trial.themeId}`)?.name || trial.themeId}`
                              : `Active: ${getCosmeticDef(`theme_${currentTheme}`)?.name || 'Classic'}`}
                          </small>
                        </span>
                      </span>
                      {onOpenDiamondStore && (
                        <button type="button" className="btn sm" onClick={onOpenDiamondStore}>
                          Store &amp; Trials
                        </button>
                      )}
                    </div>
                    <div className="theme-sys-switcher" role="group" aria-label="Switch UI Design System">
                      {switchOptions.map((tid) => {
                        const def = getCosmeticDef(`theme_${tid}`);
                        const sysProfile =
                          tid === 'midnight_galaxy'
                            ? THEME_DESIGN_PROFILES.default
                            : THEME_DESIGN_PROFILES[tid as keyof typeof THEME_DESIGN_PROFILES] || THEME_DESIGN_PROFILES.default;
                        const unlocked = isThemeOwnedOrTrial(state, tid, nowMs);
                        const isActive = currentTheme === tid;
                        return (
                          <button
                            key={tid}
                            type="button"
                            className={`theme-sys-chip${isActive ? ' on' : ''}`}
                            data-testid={`settings-theme-chip-${tid}`}
                            onClick={() => {
                              if (unlocked && onSelectTheme) {
                                onSelectTheme(tid);
                              } else if (onOpenDiamondStore) {
                                onOpenDiamondStore();
                              }
                            }}
                          >
                            <b>{tid === 'midnight_galaxy' ? 'Classic' : def?.name || sysProfile.name}</b>
                            <small>
                              {isActive
                                ? 'Active'
                                : unlocked
                                  ? 'Tap to Equip'
                                  : `${def?.diamondsCost || 150} 💎 · Store`}
                            </small>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {pwa && <PwaInstallSection pwa={pwa} />}

              {isAdmin && onOpenBuddyCoinAdmin && (
                <button
                  type="button"
                  className="settings-row-btn"
                  data-testid="settings-buddy-coin-admin-btn"
                  onClick={onOpenBuddyCoinAdmin}
                >
                  <span className="settings-row-ic settings-row-ic--amber"><ShieldAlert size={16} /></span>
                  <span className="settings-row-copy">
                    <b>Buddy Coins &amp; Anti-Cheat Monitor</b>
                    <small>Inspect balances, transactions, and flagged activity</small>
                  </span>
                  <ChevronRight size={16} color="var(--mu)" />
                </button>
              )}

              {isOwnerCoAdmin && onOpenOwnerCoAdmin && (
                <button
                  type="button"
                  className="settings-row-btn"
                  data-testid="settings-owner-coadmin-btn"
                  onClick={onOpenOwnerCoAdmin}
                >
                  <span className="settings-row-ic settings-row-ic--amber"><ShieldCheck size={16} /></span>
                  <span className="settings-row-copy">
                    <b>Private Co-Admin</b>
                    <small>View player accounts, login methods, and account activity</small>
                  </span>
                  <ChevronRight size={16} color="var(--mu)" />
                </button>
              )}

              <button
                type="button"
                className="settings-row-btn"
                data-testid="settings-update-info-btn"
                onClick={onOpenWhatsNew}
              >
                <span className="settings-row-ic settings-row-ic--purple"><RefreshCw size={16} /></span>
                <span className="settings-row-copy">
                  <b>Update Information</b>
                </span>
                {hasUnread && <span className="settings-unread-dot">1</span>}
                <ChevronRight size={16} color="var(--mu)" />
              </button>

              <button type="button" className="settings-row-btn" onClick={() => setSection('help')}>
                <span className="settings-row-ic settings-row-ic--amber"><HelpCircle size={16} /></span>
                <span className="settings-row-copy">
                  <b>Help &amp; Support</b>
                </span>
                {errorCount > 0 && <span className="settings-unread-dot">{errorCount}</span>}
                <ChevronRight size={16} color="var(--mu)" />
              </button>

              <button type="button" className="settings-row-btn" onClick={() => setSection('about')}>
                <span className="settings-row-ic settings-row-ic--slate"><Info size={16} /></span>
                <span className="settings-row-copy">
                  <b>About Game</b>
                </span>
                <span className="settings-row-val">v{CURRENT_APP_VERSION}</span>
                <ChevronRight size={16} color="var(--mu)" />
              </button>
            </div>

            <div className="settings-bottom-acts">
              {!uid && (
                <button type="button" className="btn sm" onClick={onRequestReset}>
                  <RefreshCw size={14} />
                  <span>New Offline Game</span>
                </button>
              )}
              {uid ? (
                <button
                  type="button"
                  className="settings-logout-btn"
                  data-testid="settings-logout-btn"
                  disabled={signingOut}
                  onClick={onSignOut}
                >
                  <LogOut size={16} />
                  <span>{signingOut ? 'Signing out…' : 'Logout'}</span>
                </button>
              ) : (
                <button type="button" className="btn primary" onClick={onOpenAuth}>
                  <Cloud size={15} />
                  <span>Sign in / Link Cloud</span>
                </button>
              )}
            </div>
          </div>
        ) : section === 'graphics' ? (
          <GraphicsSettingsPanel
            settings={graphics}
            perfStats={perfStats}
            onApply={(next) => onApplyGraphics(next)}
            onCancel={() => setSection('general')}
          />
        ) : section === 'help' ? (
          <div className="settings-subpanel">
            <div className="gxc" style={{ marginBottom: 12 }}>
              <b>Quick Gameplay Tips</b>
              <p className="dim" style={{ marginTop: 6 }}>
                Construct balanced Residential, Power, and Industrial assets to raise Real GDP while keeping power supply above 100% and public approval high.
              </p>
            </div>
            <button
              type="button"
              className={`btn sm ${errorCount > 0 ? 'red' : ''}`}
              onClick={onOpenErrorLog}
            >
              <AlertTriangle size={15} />
              <span>{errorCount > 0 ? `Inspect Error Log (${errorCount})` : 'Open Diagnostics Log'}</span>
            </button>
          </div>
        ) : (
          <div className="settings-subpanel">
            <div className="gxc">
              <b>Country Economy Tycoon · v{CURRENT_APP_VERSION}</b>
              <p className="dim" style={{ marginTop: 6 }}>
                Build and manage a modern digital nation across 3D urban infrastructure, supply chains, international treaties, and live global rankings.
              </p>
              <button
                type="button"
                className="btn sm primary"
                style={{ marginTop: 10 }}
                onClick={onOpenWhatsNew}
              >
                View Changelog
              </button>
              {onOpenLegalDoc && (
                <div className="settings-legal-links">
                  <button type="button" className="legal-inline-link" onClick={() => onOpenLegalDoc('about')}>
                    About
                  </button>
                  <button type="button" className="legal-inline-link" onClick={() => onOpenLegalDoc('privacy')}>
                    Privacy Policy
                  </button>
                  <button type="button" className="legal-inline-link" onClick={() => onOpenLegalDoc('terms')}>
                    Terms of Service
                  </button>
                  <button
                    type="button"
                    className="legal-inline-link"
                    onClick={() => onOpenLegalDoc('advertising-disclosure')}
                  >
                    Advertising Disclosure
                  </button>
                  <button type="button" className="legal-inline-link" onClick={() => onOpenLegalDoc('contact')}>
                    Contact
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}, (prev, next) => {
  if (!prev.open && !next.open) return true;
  return (
    prev.open === next.open &&
    prev.state.set === next.state.set &&
    prev.state.cosEq === next.state.cosEq &&
    prev.state.cos === next.state.cos &&
    prev.state.theme === next.state.theme &&
    prev.state.themeTrial === next.state.themeTrial &&
    (prev.serverOffsetMs || 0) === (next.serverOffsetMs || 0) &&
    (!(prev.state.themeTrial || next.state.themeTrial) ||
      Math.floor((prev.state.t || 0) / 1000) === Math.floor((next.state.t || 0) / 1000)) &&
    prev.graphics === next.graphics &&
    prev.perfStats === next.perfStats &&
    prev.uid === next.uid &&
    prev.email === next.email &&
    prev.username === next.username &&
    prev.countryCode === next.countryCode &&
    prev.avatarUrl === next.avatarUrl &&
    prev.avatarVer === next.avatarVer &&
    prev.viewedChangelogVersion === next.viewedChangelogVersion &&
    prev.errorCount === next.errorCount &&
    prev.pwa?.installUiState === next.pwa?.installUiState &&
    prev.pwa?.guideExpanded === next.pwa?.guideExpanded &&
    prev.pwa?.isOnline === next.pwa?.isOnline &&
    prev.pwa?.platformInfo.supported === next.pwa?.platformInfo.supported &&
    prev.pwa?.pushUiStatus === next.pwa?.pushUiStatus &&
    prev.pwa?.pushBusy === next.pwa?.pushBusy &&
    prev.pwa?.hasDismissedUpdatePending === next.pwa?.hasDismissedUpdatePending &&
    prev.onToggleSetting === next.onToggleSetting &&
    prev.onApplyGraphics === next.onApplyGraphics &&
    prev.onOpenAuth === next.onOpenAuth &&
    prev.onOpenAvatarEditor === next.onOpenAvatarEditor &&
    prev.onOpenWhatsNew === next.onOpenWhatsNew &&
    prev.onOpenErrorLog === next.onOpenErrorLog &&
    prev.onRequestReset === next.onRequestReset &&
    prev.signingOut === next.signingOut &&
    prev.onSignOut === next.onSignOut &&
    prev.onSelectTheme === next.onSelectTheme &&
    prev.onOpenDiamondStore === next.onOpenDiamondStore &&
    prev.onClose === next.onClose
  );
});

interface NotificationsModalProps {
  open: boolean;
  notifications: NotificationItem[];
  liveAvatarByUid?: Record<string, string>;
  onClose: () => void;
  onSelectNotification: (n: NotificationItem) => void;
}

export const NotificationsModal: React.FC<NotificationsModalProps> = memo(({
  open,
  notifications,
  liveAvatarByUid,
  onClose,
  onSelectNotification,
}) => {
  useEscapeClose(open, onClose);
  if (!open) return null;

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="Notifications" onClick={onClose}>
      <div className="card" onClick={(e) => e.stopPropagation()}>
        <h2>
          <Bell size={20} color="var(--gold)" />
          <span>Notifications</span>
        </h2>
        <div className="nlist" style={{ marginTop: 10 }}>
          {notifications.length ? (
            notifications.map((n) => (
              <div
                key={n.id}
                className={`nitem ${!n.read ? 'un' : ''}`}
                onClick={() => onSelectNotification(n)}
              >
                <div className="ni">
                  {n.from ? (
                    <div className="ni-avatar-wrap">
                      <PlayerAvatar
                        uid={n.from}
                        name={n.fromName || 'Player'}
                        countryCode={n.fromCc}
                        avatarUrl={
                          liveAvatarByUid && Object.prototype.hasOwnProperty.call(liveAvatarByUid, n.from)
                            ? liveAvatarByUid[n.from]
                            : n.fromAvatarUrl
                        }
                        isAuthoritativeUrl={Boolean(
                          liveAvatarByUid && Object.prototype.hasOwnProperty.call(liveAvatarByUid, n.from),
                        )}
                        size="sm"
                        showCountryBadge={false}
                      />
                      <span className="ni-avatar-badge" aria-hidden="true">
                        <NotifIcon type={n.type} size={11} />
                      </span>
                    </div>
                  ) : (
                    <NotifIcon type={n.type} size={18} />
                  )}
                </div>
                <div>
                  <p>{n.text}</p>
                  <small>
                    {n.ms ? NOTIF_TIME_FORMATTER.format(new Date(n.ms)) : 'Now'}
                  </small>
                </div>
              </div>
            ))
          ) : (
            <p className="dim" style={{ textAlign: 'center', margin: '18px 0' }}>
              No notifications yet.
            </p>
          )}
        </div>
        <div className="acts" style={{ marginTop: 12 }}>
          <button type="button" className="btn gold" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
});

interface OnboardingModalProps {
  open: boolean;
  defaultCountryCode?: string;
  onCheckUsername: (u: string) => Promise<{ available: boolean; reason?: string }>;
  onSubmitProfile: (username: string, countryCode: string) => Promise<void>;
  signingOut?: boolean;
  onSignOut: () => void;
}

export const OnboardingModal: React.FC<OnboardingModalProps> = memo(({
  open,
  defaultCountryCode,
  onCheckUsername,
  onSubmitProfile,
  signingOut = false,
  onSignOut,
}) => {
  const [username, setUsername] = useState('');
  const [countryCode, setCountryCode] = useState(defaultCountryCode || COUNTRIES[0][0]);
  const [status, setStatus] = useState<{ msg: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setUsername('');
      setStatus(null);
      setBusy(false);
    }
  }, [open]);

  useEffect(() => {
    if (defaultCountryCode) setCountryCode(defaultCountryCode);
  }, [defaultCountryCode, open]);

  useEffect(() => {
    const trimmed = username.trim();
    if (trimmed.length < 3) {
      setStatus(trimmed ? { msg: 'Min 3 characters (letters, numbers, _)', ok: false } : null);
      return;
    }
    if (!/^[A-Za-z0-9_]{3,16}$/.test(trimmed)) {
      setStatus({ msg: 'Only letters, numbers, and _ (3-16 chars)', ok: false });
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const res = await onCheckUsername(trimmed);
        if (!cancelled) {
          setStatus({
            msg: res.available ? 'Username available' : res.reason || 'Already taken',
            ok: res.available,
          });
        }
      } catch {
        if (!cancelled) setStatus(null);
      }
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [username, onCheckUsername]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await onSubmitProfile(username.trim(), countryCode);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="Create Country">
      <div className="card">
        <h2>
          <Landmark size={20} color="var(--gold)" />
          <span>Establish Your Country</span>
        </h2>
        <p>Pick a unique leader username and national flag.</p>

        <form onSubmit={(e) => void handleSubmit(e)}>
          <input
            className="inp"
            maxLength={16}
            placeholder="Username (e.g. Pak_Tycoon)"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            required
          />
          {status && (
            <p className={status.ok ? 'ok' : 'bad'} style={{ fontSize: 12, margin: '0 0 8px' }}>
              {status.msg}
            </p>
          )}

          <div className="cpick">
            {COUNTRIES.map(([code, name]) => (
              <button
                key={code}
                type="button"
                className={countryCode === code ? 'on' : ''}
                onClick={() => setCountryCode(code)}
              >
                <CountryFlag code={code} alt={code} className="" />
                <span>{name}</span>
              </button>
            ))}
          </div>

          <div className="acts" style={{ marginTop: 10 }}>
            <button
              type="submit"
              className={`btn gold${status?.ok ? ' btn-glow' : ''}${busy ? ' is-loading' : ''}`}
              disabled={busy || !status?.ok}
            >
              {busy ? 'Creating…' : 'Start Ruling'}
            </button>
            <button type="button" className="lnk" disabled={signingOut || busy} onClick={onSignOut}>
              {signingOut ? 'Signing out…' : 'Cancel & Sign out'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
});

export interface DialogConfig {
  title: string;
  body: React.ReactNode;
  actions: Array<{
    label: string;
    variant?: 'gold' | 'mint' | 'red' | '';
    onClick: () => void;
  }>;
}

export const DialogModal: React.FC<{ dialog: DialogConfig | null; onClose: () => void }> = memo(({
  dialog,
  onClose,
}) => {
  useEscapeClose(Boolean(dialog), onClose);
  if (!dialog) return null;
  return (
    <div className="modal" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="card" onClick={(e) => e.stopPropagation()}>
        <h2>{dialog.title}</h2>
        <div style={{ margin: '10px 0 16px' }}>{dialog.body}</div>
        <div className="acts">
          {dialog.actions.map((a, i) => (
            <button
              key={`${a.label}-${i}`}
              type="button"
              className={`btn ${a.variant || ''}`}
              onClick={a.onClick}
            >
              {a.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
});

interface ErrorLogModalProps {
  open: boolean;
  errors: AppErrorEntry[];
  uid: string | null;
  email: string | null;
  onRetrySync: () => void;
  onClear: () => void;
  onCopied: () => void;
  onClose: () => void;
}

export const ErrorLogModal: React.FC<ErrorLogModalProps> = memo(({
  open,
  errors,
  uid,
  email,
  onRetrySync,
  onClear,
  onCopied,
  onClose,
}) => {
  useEscapeClose(open, onClose);
  if (!open) return null;

  const hasPermDenied = errors.some(
    (e) =>
      e.code === 'permission-denied' ||
      /permission-denied|Missing or insufficient permissions/i.test(`${e.code || ''} ${e.message}`),
  );

  const handleCopyAll = async () => {
    const header = [
      `Project: ${FIREBASE_CONFIG.projectId || 'unset'}`,
      'Database: (default)',
      `Auth UID: ${uid || 'signed-out'}${email ? ` (${email})` : ''}`,
    ].join(' | ');
    const report = `${header}\n\n${formatErrorLogReport(errors)}`;
    try {
      await navigator.clipboard.writeText(report);
      onCopied();
    } catch {
      const ta = document.createElement('textarea');
      ta.value = report;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      onCopied();
    }
  };

  return (
    <div
      className="modal err-modal-wrap"
      role="dialog"
      aria-modal="true"
      aria-label="Error Log"
      onClick={onClose}
    >
      <div className="card err-modal" onClick={(e) => e.stopPropagation()}>
        <h2>
          <AlertTriangle size={20} color="var(--pink)" />
          <span>Live Error Log</span>
        </h2>
        <p style={{ margin: '6px 0 10px' }}>
          {errors.length
            ? `${errors.length} recorded ${errors.length === 1 ? 'issue' : 'issues'} with exact paths and codes.`
            : 'Everything is running cleanly — no errors recorded.'}
        </p>

        <div className="err-diag">
          <div>
            <span>Project</span>
            <code>{isFirebaseConfigured ? FIREBASE_CONFIG.projectId : 'Not configured'}</code>
          </div>
          <div>
            <span>Firestore DB</span>
            <code>(default)</code>
          </div>
          <div>
            <span>Account</span>
            <code>{uid ? `${email || uid}` : 'Offline / Signed out'}</code>
          </div>
        </div>

        {hasPermDenied && (
          <div className="err-perm-hint">
            <b>Permission Denied Fix:</b> Publish <code>firestore.rules</code> to database{' '}
            <code>(default)</code> in Firebase Console →
            Firestore Database → Rules.
          </div>
        )}

        <div className="err-list">
          {errors.length ? (
            errors.map((err) => (
              <div key={err.id} className="err-item">
                <div className="err-head">
                  <span className={`err-badge err-badge--${err.source}`}>{err.source.toUpperCase()}</span>
                  {err.code && <code className="err-code">{err.code}</code>}
                  {err.operationType && <code className="err-code">{err.operationType}</code>}
                  <small className="dim" style={{ marginLeft: 'auto' }}>
                    {NOTIF_TIME_FORMATTER.format(new Date(err.time))}
                  </small>
                </div>
                {err.path && <div className="err-path">Path: {err.path}</div>}
                <div className="err-msg">{err.message}</div>
                {err.details && (
                  <details className="err-details-wrap">
                    <summary>Raw details</summary>
                    <pre className="err-details">{err.details}</pre>
                  </details>
                )}
              </div>
            ))
          ) : (
            <div className="err-empty">No errors recorded yet.</div>
          )}
        </div>

        <div className="acts" style={{ marginTop: 12 }}>
          {errors.length > 0 && (
            <button type="button" className="btn mint" onClick={() => void handleCopyAll()}>
              <Copy size={15} />
              <span>Copy All Details</span>
            </button>
          )}
          {uid && (
            <button type="button" className="btn" onClick={onRetrySync}>
              <RefreshCw size={15} />
              <span>Retry Cloud Sync</span>
            </button>
          )}
          {errors.length > 0 && (
            <button type="button" className="btn red" onClick={onClear}>
              <Trash2 size={15} />
              <span>Clear Log</span>
            </button>
          )}
          <button type="button" className="btn gold" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
});
