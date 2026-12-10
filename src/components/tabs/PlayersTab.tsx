import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  emptyBuddyStreak,
  getEffectiveBuddyStreakCount,
  isBuddyStreakAtRisk,
  karachiDayKey,
  pairIdFor,
} from '../../game/buddyStreak';
import { MAX_RANK, RANKS, SUBSCRIPTIONS } from '../../game/constants';
import { isPlayerOnline } from '../../firebase/presence';
import {
  calculateGdp,
  computeLeaderboardMetrics,
  formatBuddyCoins,
  formatNumber,
  getAuthoritativeBuddyCoins,
  isProfileSubActive,
  sortLeaderboardProfiles,
} from '../../game/rules';
import type {
  BuddyStreakInfo,
  DmMessageExtended,
  DmRecipient,
  FriendRequestItem,
  FriendshipItem,
  GameState,
  LeaderboardMode,
  PlayerProfile,
  PlayersSubTab,
} from '../../game/types';
import {
  ArrowLeft,
  Ban,
  BuddyCoinIcon,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  CountryFlag,
  Crown,
  Flag,
  Flame,
  Gift,
  Globe,
  IdCard,
  LoaderSpinnerIcon,
  Lock,
  Mail,
  RankEmblem,
  Search,
  Smile,
  StickerArt,
  SubIcon,
  TrendingUp,
  UserCheck,
  UserPlus,
  Users,
} from '../GameIcons';
import { CosmeticBadgeChip, CosmeticName } from '../CosmeticIdentity';
import { GdpChart } from '../GdpChart';
import { PlayerAvatar } from '../PlayerAvatar';
import { FriendsPanel } from '../social/FriendsPanel';

export interface DmThreadSummary {
  pairId: string;
  otherUid: string;
  otherName: string;
  otherCc: string;
  otherAvatarUrl?: string;
  otherAvatarVer?: number;
  lastText: string;
  lastFrom: string;
  lastMs: number;
  unreadCount: number;
}

interface PlayersTabProps {
  state: GameState;
  uid: string | null;
  ready: boolean;
  subTab: PlayersSubTab;
  leaderboard: PlayerProfile[];
  peerProfiles?: Record<string, PlayerProfile>;
  ownAvatarUrl?: string | null;
  ownAvatarVer?: number;
  lbLoaded: boolean;
  serverOffsetMs?: number;
  friendships: FriendshipItem[];
  friendRequests: FriendRequestItem[];
  blockedUids: string[];
  blockedProfiles?: Record<string, PlayerProfile>;
  buddyStreaks: BuddyStreakInfo[];
  dmThreads: DmThreadSummary[];
  dmMessages: DmMessageExtended[];
  dmRecipient: DmRecipient | null;
  dmHasMoreOlder?: boolean;
  dmLoadingOlder?: boolean;
  onChangeSubTab: (sub: PlayersSubTab) => void;
  onOpenLogin: () => void;
  onOpenProfile: (uid: string) => void;
  onStartGift: (uid: string) => void;
  onOpenDm: (uid: string, name: string, cc: string, avatarUrl?: string) => void;
  onBackDm: () => void;
  onSendDm: (text: string) => Promise<boolean>;
  onMarkDmRead: (targetUid: string, unreadIds?: string[]) => void;
  onLoadOlderDm?: () => void | Promise<void>;
  onSearchPlayers: (q: string) => Promise<PlayerProfile[]>;
  onSendFriendRequest: (targetUid: string) => Promise<boolean>;
  onRespondFriendRequest: (
    requestId: string,
    action: 'accept' | 'reject' | 'cancel',
  ) => Promise<boolean>;
  onRemoveFriend: (targetUid: string) => Promise<boolean>;
  onBlockPlayer: (targetUid: string, action: 'block' | 'unblock') => Promise<boolean>;
  onReportPlayer: (targetUid: string, reason: string, details?: string) => Promise<boolean>;
}

const LB_MODES: Array<{ id: LeaderboardMode; label: string; unit: string }> = [
  { id: 'overall', label: 'Overall GDP', unit: 'GDP' },
  { id: 'netWorth', label: 'Net Worth', unit: 'Wealth' },
  { id: 'buildingDev', label: 'City Dev', unit: 'Dev Pts' },
  { id: 'production', label: 'Production', unit: 'Output/s' },
  { id: 'contribution', label: 'Contribution', unit: 'Contrib' },
  { id: 'natDev', label: 'Nat Dev', unit: 'NDI' },
  { id: 'population', label: 'Population', unit: 'Pop' },
  { id: 'researchProg', label: 'Research', unit: 'Techs' },
  { id: 'megaProjects', label: 'Mega Projects', unit: 'Megas' },
  { id: 'stability', label: 'Stability', unit: 'Stab' },
  { id: 'weekly', label: 'Weekly', unit: 'Wk Score' },
  { id: 'monthly', label: 'Monthly', unit: 'Mo Score' },
];
const PAGE_SIZE = 10;

const WHEN_FORMATTER = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

function formatWhen(ms: number): string {
  if (!ms) return '';
  return WHEN_FORMATTER.format(new Date(ms));
}

function formatDmPresenceLabel(seenMs: number | undefined, nowSrvMs: number): { online: boolean; label: string } {
  if (isPlayerOnline(seenMs, nowSrvMs)) return { online: true, label: 'Online now' };
  if (!seenMs || !Number.isFinite(seenMs) || seenMs <= 0) {
    return { online: false, label: 'Offline' };
  }
  const diffMin = Math.max(1, Math.floor((nowSrvMs - seenMs) / 60_000));
  if (diffMin < 60) return { online: false, label: `Last seen ${diffMin}m ago` };
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return { online: false, label: `Last seen ${diffHr}h ago` };
  const diffDay = Math.floor(diffHr / 24);
  return { online: false, label: `Last seen ${diffDay}d ago` };
}

const DM_QUICK_EMOJIS = ['👍', '🔥', '🎉', '🤝', '💎', '🚀', '😄', '❤️'] as const;

interface LeaderboardRowProps {
  p: PlayerProfile;
  rankIndex: number;
  me: boolean;
  isOnline: boolean;
  isFriend: boolean;
  isPendingOut: boolean;
  isPendingIn: boolean;
  isBlocked: boolean;
  subTier: '' | 'daily' | 'weekly' | 'monthly';
  lbMode: LeaderboardMode;
  unitLabel: string;
  resolvedAvatarUrl?: string;
  resolvedAvatarVer?: number;
  onOpenProfile: (uid: string) => void;
  onStartGift: (uid: string) => void;
  onOpenDm: (uid: string, name: string, cc: string, avatarUrl?: string) => void;
  onSendFriendRequest: (targetUid: string) => Promise<boolean>;
  onOpenFriendsTab: () => void;
}

const LeaderboardRow: React.FC<LeaderboardRowProps> = memo(({
  p,
  rankIndex,
  me,
  isOnline,
  isFriend,
  isPendingOut,
  isPendingIn,
  isBlocked,
  subTier,
  lbMode,
  unitLabel,
  onOpenProfile,
  onStartGift,
  onOpenDm,
  onSendFriendRequest,
  onOpenFriendsTab,
  resolvedAvatarUrl,
  resolvedAvatarVer,
}) => {
  const rk = RANKS[Math.max(1, Math.min(MAX_RANK, p.rank || 1))] || RANKS[1];
  const subLabel = subTier
    ? SUBSCRIPTIONS.find((x) => x.id === subTier)?.periodLabel || subTier
    : '';
  const metricVal = computeLeaderboardMetrics(p)[lbMode];
  const lbFxClass = p.cosLbAnim ? `lb-fx lb-fx--${p.cosLbAnim}` : '';

  return (
    <div
      className={`row pcard ${me ? 'me' : ''} ${subTier ? `sub-card sub-card--${subTier}` : ''} ${lbFxClass}`.trim()}
      data-testid={`lb-row-${p.id}`}
    >
      <div className={`medal m${rankIndex + 1}`}>{rankIndex + 1}</div>
      <div style={{ minWidth: 0 }}>
        <h2 style={{ display: 'flex', gap: 7, alignItems: 'center', flexWrap: 'wrap' }}>
          <PlayerAvatar
            uid={p.id}
            name={p.username}
            countryCode={p.countryCode}
            frameId={p.cosFrame}
            avatarUrl={resolvedAvatarUrl ?? p.avatarUrl}
            avatarVer={resolvedAvatarVer ?? p.avatarVer}
            isAuthoritativeUrl
            size="xs"
            showCountryBadge={false}
          />
          {!me && <i className={`onl${isOnline ? '' : ' off'}`} aria-hidden="true" />}
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            <CosmeticName name={p.username} nameEffectId={p.cosNameFx} />
          </span>
          <CountryFlag code={p.countryCode} alt={p.countryName} className="flagimg-inline" />
          {p.cosBadge && <CosmeticBadgeChip badgeId={p.cosBadge} />}
          {p.eqStk && (
            <span className="lb-stk-badge" title="Equipped Sticker">
              <StickerArt id={p.eqStk} size={16} />
            </span>
          )}
          {rk.id > 0 && (
            <span className="rank-badge" style={{ '--c': rk.c } as React.CSSProperties} title={rk.n}>
              <RankEmblem rank={rk.id} size={18} />
            </span>
          )}
          {subTier && (
            <span className={`sub-crest sub-crest--${subTier}`} title={`${subLabel} Subscriber`}>
              <span className="sub-crest-ic">
                <SubIcon tier={subTier} size={11} />
              </span>
              <span>{subLabel}</span>
            </span>
          )}
        </h2>
        <p>
          {p.countryName} · {unitLabel}{' '}
          {lbMode === 'population'
            ? `${formatNumber(metricVal)}M`
            : lbMode === 'stability'
              ? `${Math.round(metricVal)}%`
              : lbMode === 'buildingDev' ||
                  lbMode === 'production' ||
                  lbMode === 'contribution' ||
                  lbMode === 'natDev' ||
                  lbMode === 'researchProg' ||
                  lbMode === 'megaProjects'
                ? formatNumber(metricVal)
                : `₨ ${formatNumber(metricVal)}`}
          {' · '}
          <span
            className="inline-flex items-center gap-1 align-middle"
            data-testid={`lb-buddy-coins-${p.id}`}
            title="Buddy Coins (Server Verified)"
          >
            <BuddyCoinIcon size={12} />
            <span>{formatBuddyCoins(getAuthoritativeBuddyCoins(p))}</span>
          </span>
          {me ? ' · you' : ''}
        </p>
      </div>
      <div className="tbtn" style={{ gridAutoFlow: 'column' }}>
        <button
          type="button"
          className="btn sm"
          style={{ minWidth: 0 }}
          title="Profile"
          aria-label={`View ${p.username} profile`}
          onClick={() => onOpenProfile(p.id)}
        >
          <IdCard size={15} />
        </button>
        {!me && (
          <>
            <button
              type="button"
              className="btn sm mint"
              style={{ minWidth: 0 }}
              title="Gift"
              aria-label={`Gift ${p.username}`}
              onClick={() => onStartGift(p.id)}
            >
              <Gift size={15} />
            </button>
            {isFriend ? (
              <button
                type="button"
                className="btn sm"
                style={{ minWidth: 0 }}
                title="Direct Message"
                aria-label={`Message ${p.username}`}
                onClick={() => onOpenDm(p.id, p.username, p.countryCode, resolvedAvatarUrl ?? p.avatarUrl)}
              >
                <Mail size={15} />
              </button>
            ) : isBlocked ? (
              <button
                type="button"
                className="btn sm"
                style={{ minWidth: 0 }}
                title="Blocked player — manage in Friends"
                aria-label={`Manage block for ${p.username}`}
                onClick={onOpenFriendsTab}
              >
                <Ban size={15} />
              </button>
            ) : isPendingOut ? (
              <button
                type="button"
                className="btn sm"
                style={{ minWidth: 0 }}
                title="Friend request pending"
                aria-label={`Friend request sent to ${p.username}`}
                onClick={onOpenFriendsTab}
              >
                <UserCheck size={15} />
              </button>
            ) : isPendingIn ? (
              <button
                type="button"
                className="btn sm gold"
                style={{ minWidth: 0 }}
                title="Incoming friend request — open Friends"
                aria-label={`Review friend request from ${p.username}`}
                onClick={onOpenFriendsTab}
              >
                <UserPlus size={15} />
              </button>
            ) : (
              <button
                type="button"
                className="btn sm gold"
                style={{ minWidth: 0 }}
                title="Add Friend to unlock private DMs & Buddy Streaks"
                aria-label={`Add ${p.username} as friend`}
                onClick={() => void onSendFriendRequest(p.id)}
              >
                <UserPlus size={15} />
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
});

export const PlayersTab: React.FC<PlayersTabProps> = memo(({
  state,
  uid,
  ready,
  subTab,
  leaderboard,
  peerProfiles = {},
  ownAvatarUrl,
  ownAvatarVer,
  lbLoaded,
  serverOffsetMs = 0,
  friendships,
  friendRequests,
  blockedUids,
  blockedProfiles = {},
  buddyStreaks,
  dmThreads,
  dmMessages,
  dmRecipient,
  dmHasMoreOlder = false,
  dmLoadingOlder = false,
  onChangeSubTab,
  onOpenLogin,
  onOpenProfile,
  onStartGift,
  onOpenDm,
  onBackDm,
  onSendDm,
  onMarkDmRead,
  onLoadOlderDm,
  onSearchPlayers,
  onSendFriendRequest,
  onRespondFriendRequest,
  onRemoveFriend,
  onBlockPlayer,
  onReportPlayer,
}) => {
  const [dmInput, setDmInput] = useState('');
  const [dmSending, setDmSending] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [lbScope, setLbScope] = useState<'global' | 'friends' | 'country'>('global');
  const [lbMode, setLbMode] = useState<LeaderboardMode>('overall');
  const [lbSearch, setLbSearch] = useState('');
  const [lbPage, setLbPage] = useState(1);
  const [threadReportOpen, setThreadReportOpen] = useState(false);
  const [threadReportReason, setThreadReportReason] = useState('Harassment or abuse');
  const listRef = useRef<HTMLDivElement>(null);
  const prevLastMsgIdRef = useRef<string>('');
  const prevThreadUidRef = useRef<string>('');

  const currentGdp = useMemo(() => calculateGdp(state), [state]);
  const sortedLb = useMemo(() => sortLeaderboardProfiles(leaderboard, lbMode), [leaderboard, lbMode]);

  const friendUidSet = useMemo(() => {
    const set = new Set<string>(friendships.map((f) => f.friendUid));
    if (uid) set.add(uid);
    return set;
  }, [friendships, uid]);

  const acceptedFriendOnlySet = useMemo(
    () => new Set<string>(friendships.map((f) => f.friendUid)),
    [friendships],
  );

  const blockedSet = useMemo(() => new Set<string>(blockedUids), [blockedUids]);

  const pendingOutUids = useMemo(
    () =>
      new Set(
        friendRequests
          .filter((r) => r.status === 'pending' && r.fromUid === uid && !blockedSet.has(r.toUid))
          .map((r) => r.toUid),
      ),
    [friendRequests, uid, blockedSet],
  );
  const pendingInUids = useMemo(
    () =>
      new Set(
        friendRequests
          .filter((r) => r.status === 'pending' && r.toUid === uid && !blockedSet.has(r.fromUid))
          .map((r) => r.fromUid),
      ),
    [friendRequests, uid, blockedSet],
  );
  const pendingInCount = pendingInUids.size;

  const leaderboardByUid = useMemo(() => {
    const map = new Map<string, PlayerProfile>();
    for (const p of leaderboard) map.set(p.id, p);
    for (const p of Object.values(peerProfiles)) {
      if (p?.id) map.set(p.id, p);
    }
    return map;
  }, [leaderboard, peerProfiles]);

  const resolveLiveAvatar = (targetUid: string, fallbackUrl?: string): string | undefined => {
    const live = leaderboardByUid.get(targetUid);
    if (live) {
      return typeof live.avatarUrl === 'string' ? live.avatarUrl : '';
    }
    return fallbackUrl;
  };

  const streakByPairId = useMemo(() => {
    const map = new Map<string, BuddyStreakInfo>();
    for (const s of buddyStreaks) map.set(s.pairId, s);
    return map;
  }, [buddyStreaks]);

  const unreadDmTotal = useMemo(
    () =>
      dmThreads.reduce(
        (sum, t) =>
          !t.otherUid || blockedSet.has(t.otherUid) ? sum : sum + Math.max(0, t.unreadCount || 0),
        0,
      ),
    [dmThreads, blockedSet],
  );

  const mergedDmContacts = useMemo(() => {
    const byPeer = new Map<
      string,
      {
        uid: string;
        name: string;
        cc: string;
        avatarUrl?: string;
        avatarVer?: number;
        lastText: string;
        lastMs: number;
        unreadCount: number;
        isFriend: boolean;
      }
    >();
    for (const t of dmThreads) {
      if (!t.otherUid || blockedSet.has(t.otherUid)) continue;
      const live = leaderboardByUid.get(t.otherUid);
      byPeer.set(t.otherUid, {
        uid: t.otherUid,
        name: live?.username || t.otherName || 'Player',
        cc: live?.countryCode || t.otherCc || 'PK',
        avatarUrl: live ? (typeof live.avatarUrl === 'string' ? live.avatarUrl : '') : t.otherAvatarUrl,
        avatarVer: live?.avatarVer ?? t.otherAvatarVer,
        lastText: t.lastText,
        lastMs: t.lastMs,
        unreadCount: t.unreadCount || 0,
        isFriend: acceptedFriendOnlySet.has(t.otherUid),
      });
    }
    for (const f of friendships) {
      if (blockedSet.has(f.friendUid)) continue;
      if (!byPeer.has(f.friendUid)) {
        const live = leaderboardByUid.get(f.friendUid);
        byPeer.set(f.friendUid, {
          uid: f.friendUid,
          name: live?.username || f.friendName || 'Player',
          cc: live?.countryCode || f.friendCc || 'PK',
          avatarUrl: live ? (typeof live.avatarUrl === 'string' ? live.avatarUrl : '') : f.friendAvatarUrl,
          avatarVer: live?.avatarVer,
          lastText: 'Friends — start chatting for Buddy Streak!',
          lastMs: f.createdMs || 0,
          unreadCount: 0,
          isFriend: true,
        });
      }
    }
    return Array.from(byPeer.values()).sort((a, b) => b.lastMs - a.lastMs);
  }, [dmThreads, friendships, blockedSet, leaderboardByUid, acceptedFriendOnlySet]);

  const filteredLb = useMemo(() => {
    const myCountryCode = state.country?.[0] || 'PK';
    const scoped =
      lbScope === 'country'
        ? sortedLb.filter((p) => p.countryCode === myCountryCode)
        : lbScope === 'friends'
          ? sortedLb.filter((p) => friendUidSet.has(p.id))
          : sortedLb;
    const q = lbSearch.trim().toLowerCase();
    if (!q) return scoped;
    return scoped.filter(
      (p) =>
        p.username.toLowerCase().includes(q) ||
        p.countryName.toLowerCase().includes(q) ||
        p.countryCode.toLowerCase().includes(q),
    );
  }, [sortedLb, lbScope, state.country, friendUidSet, lbSearch]);

  const podiumPlayers = useMemo(() => filteredLb.slice(0, 3), [filteredLb]);
  const totalPages = Math.max(1, Math.ceil(filteredLb.length / PAGE_SIZE));
  const safePage = Math.min(lbPage, totalPages);
  const pagedLb = useMemo(
    () => filteredLb.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filteredLb, safePage],
  );
  const activeModeMeta = LB_MODES.find((m) => m.id === lbMode) || LB_MODES[0];

  useEffect(() => {
    setLbPage(1);
  }, [lbMode, lbSearch, lbScope]);

  useEffect(() => {
    const activeUid = dmRecipient?.uid || '';
    const lastId = dmMessages.length > 0 ? dmMessages[dmMessages.length - 1].id : '';
    const threadChanged = activeUid !== prevThreadUidRef.current;
    const newestAppended = lastId !== prevLastMsgIdRef.current;
    prevThreadUidRef.current = activeUid;
    prevLastMsgIdRef.current = lastId;
    if (listRef.current && (threadChanged || newestAppended)) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [dmMessages, subTab, dmRecipient?.uid]);

  useEffect(() => {
    setThreadReportOpen(false);
    setEmojiOpen(false);
  }, [dmRecipient?.uid]);

  // Mark thread read automatically whenever active conversation has unread incoming messages
  useEffect(() => {
    if (!uid || subTab !== 'dm' || !dmRecipient?.uid) return;
    const thread = dmThreads.find((t) => t.otherUid === dmRecipient.uid);
    const unreadIds = dmMessages
      .filter((m) => m.from === dmRecipient.uid && !m.readBy?.[uid] && m.status !== 'read')
      .map((m) => m.id);
    if ((thread?.unreadCount || 0) > 0 || unreadIds.length > 0) {
      onMarkDmRead(dmRecipient.uid, unreadIds);
    }
  }, [uid, subTab, dmRecipient?.uid, dmThreads, dmMessages, onMarkDmRead]);

  if (!uid) {
    return (
      <div>
        <h2 className="f sec">
          <Globe size={18} color="var(--mint)" />
          <span>Real players</span>
          <span className="lv" style={{ background: 'var(--mint-soft)', color: 'var(--mint-ink)' }}>LIVE</span>
        </h2>
        <div className="empty">
          <div className="big">
            <Lock size={28} />
          </div>
          <p className="dim">Sign in to see rankings, add friends, and send private messages.</p>
          <button type="button" className="btn gold" onClick={onOpenLogin}>
            Sign in
          </button>
        </div>
        <GdpChart history={state.hist} currentGdp={currentGdp} />
      </div>
    );
  }

  const nowSrv = state.t || Date.now() + serverOffsetMs;
  const todayKey = karachiDayKey(nowSrv);

  const handleSendDm = async () => {
    const trimmed = dmInput.trim();
    if (!trimmed || dmSending) return;
    setDmSending(true);
    try {
      const ok = await onSendDm(trimmed);
      if (ok) setDmInput('');
    } finally {
      setDmSending(false);
    }
  };

  const peerIsFriend = dmRecipient ? acceptedFriendOnlySet.has(dmRecipient.uid) : false;
  const peerIsBlocked = dmRecipient ? blockedSet.has(dmRecipient.uid) : false;
  const activeStreak =
    dmRecipient && uid
      ? streakByPairId.get(pairIdFor(uid, dmRecipient.uid)) ||
        emptyBuddyStreak(uid, dmRecipient.uid, nowSrv)
      : null;
  const activeStreakCount = activeStreak ? getEffectiveBuddyStreakCount(activeStreak, nowSrv) : 0;
  const activeStreakAtRisk = activeStreak ? isBuddyStreakAtRisk(activeStreak, nowSrv) : false;
  const activeStreakDoneToday = activeStreak?.lastCompletedDay === todayKey;
  const activeSentByMeToday =
    Boolean(activeStreak && activeStreak.dayActivityDay === todayKey && activeStreak.sentTodayByUser?.[uid]);

  return (
    <div>
      <div className="subtabs" role="tablist" aria-label="Players navigation">
        <button
          type="button"
          className={subTab === 'lb' ? 'on' : ''}
          data-testid="players-subtab-lb"
          onClick={() => onChangeSubTab('lb')}
        >
          <TrendingUp size={14} />
          <span>Rankings</span>
        </button>
        <button
          type="button"
          className={subTab === 'friends' ? 'on' : ''}
          data-testid="players-subtab-friends"
          onClick={() => onChangeSubTab('friends')}
        >
          <Users size={14} />
          <span>Friends</span>
          {pendingInCount > 0 && <span className="subtab-badge">{pendingInCount}</span>}
        </button>
        <button
          type="button"
          className={subTab === 'dm' ? 'on' : ''}
          data-testid="players-subtab-dm"
          onClick={() => onChangeSubTab('dm')}
        >
          <Mail size={14} />
          <span>Messages</span>
          {unreadDmTotal > 0 && <span className="subtab-badge">{unreadDmTotal}</span>}
        </button>
      </div>

      {!ready ? (
        <div className="bg-section-loading" role="status" data-testid="players-bg-loading">
          <LoaderSpinnerIcon size={15} />
          <span>Synchronizing social hub in background…</span>
        </div>
      ) : subTab === 'lb' ? (
        <>
          <h2 className="f sec">
            <Crown size={18} color="var(--gold)" />
            <span>Leaderboard</span>
            <span className="lv" style={{ background: 'var(--mint-soft)', color: 'var(--mint-ink)' }}>LIVE</span>
          </h2>

          <div className="lb-scope-pills" role="tablist" aria-label="Leaderboard scope">
            {([
              { id: 'global', label: 'Global' },
              { id: 'friends', label: 'Friends' },
              { id: 'country', label: 'Country' },
            ] as const).map((sc) => (
              <button
                key={sc.id}
                type="button"
                role="tab"
                aria-selected={lbScope === sc.id}
                className={`lb-scope-pill${lbScope === sc.id ? ' on' : ''}`}
                onClick={() => setLbScope(sc.id)}
              >
                {sc.label}
              </button>
            ))}
          </div>

          <div className="lb-modes" role="group" aria-label="Leaderboard ranking mode">
            {LB_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                className={`fchip ${lbMode === m.id ? 'on' : ''}`}
                onClick={() => setLbMode(m.id)}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="build-search-wrap" style={{ marginBottom: 10 }}>
            <Search size={14} color="var(--mu)" />
            <input
              type="search"
              className="inp build-search-inp"
              placeholder="Search leaders or nations…"
              aria-label="Search leaderboard"
              value={lbSearch}
              onChange={(e) => setLbSearch(e.target.value)}
            />
          </div>

          {!lbLoaded ? (
            <div className="bg-section-loading" role="status" data-testid="lb-bg-loading">
              <LoaderSpinnerIcon size={15} />
              <span>Loading global leaderboard rankings &amp; online players…</span>
            </div>
          ) : (
            <>
              {safePage === 1 && !lbSearch.trim() && podiumPlayers.length > 0 && (
                <div className="lb-podium-stage" data-testid="leaderboard-podium">
                  {[
                    { p: podiumPlayers[1], place: 2 },
                    { p: podiumPlayers[0], place: 1 },
                    { p: podiumPlayers[2], place: 3 },
                  ].map(({ p, place }) => {
                    if (!p) {
                      return <div key={`empty-${place}`} className={`lb-pod lb-pod--${place} is-empty`} />;
                    }
                    const val = computeLeaderboardMetrics(p)[lbMode];
                    return (
                      <button
                        key={p.id}
                        type="button"
                        className={`lb-pod lb-pod--${place}`}
                        onClick={() => onOpenProfile(p.id)}
                      >
                        <span className="lb-pod-crown" aria-hidden="true">
                          <Crown size={place === 1 ? 20 : 16} />
                        </span>
                        <PlayerAvatar
                          uid={p.id}
                          name={p.username}
                          countryCode={p.countryCode}
                          frameId={p.cosFrame}
                          avatarUrl={
                            p.id === uid
                              ? (ownAvatarUrl !== undefined
                                ? (ownAvatarUrl ?? '')
                                : resolveLiveAvatar(p.id, p.avatarUrl))
                              : resolveLiveAvatar(p.id, p.avatarUrl)
                          }
                          avatarVer={p.id === uid ? (ownAvatarVer ?? p.avatarVer) : (leaderboardByUid.get(p.id)?.avatarVer ?? p.avatarVer)}
                          isAuthoritativeUrl
                          size={place === 1 ? 'md' : 'sm'}
                          showCountryBadge={false}
                        />
                        <span className="lb-pod-rank">#{place}</span>
                        <strong className="lb-pod-val">
                          {lbMode === 'population'
                            ? `${formatNumber(val)}M`
                            : lbMode === 'stability'
                              ? `${Math.round(val)}%`
                              : formatNumber(val)}
                        </strong>
                        <small className="lb-pod-name">
                          <CountryFlag code={p.countryCode} className="flagimg-inline" />
                          <span>{p.username}</span>
                        </small>
                        <small
                          className="inline-flex items-center justify-center gap-1 text-[11px] font-semibold opacity-85"
                          title="Buddy Coins (Server Verified)"
                        >
                          <BuddyCoinIcon size={11} />
                          <span>{formatBuddyCoins(getAuthoritativeBuddyCoins(p))}</span>
                        </small>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="list">
                {pagedLb.map((p, idx) => {
                  const globalIdx = (safePage - 1) * PAGE_SIZE + idx;
                  const me = p.id === uid;
                  const isOnline = !me && isPlayerOnline(p.seen, nowSrv);
                  const subTier = isProfileSubActive(p, nowSrv) || '';
                  return (
                    <LeaderboardRow
                      key={p.id}
                      p={p}
                      rankIndex={globalIdx}
                      me={me}
                      isOnline={isOnline}
                      isFriend={acceptedFriendOnlySet.has(p.id)}
                      isPendingOut={pendingOutUids.has(p.id)}
                      isPendingIn={pendingInUids.has(p.id)}
                      isBlocked={blockedSet.has(p.id)}
                      subTier={subTier}
                      lbMode={lbMode}
                      unitLabel={activeModeMeta.unit}
                      resolvedAvatarUrl={
                        me
                          ? (ownAvatarUrl !== undefined
                            ? (ownAvatarUrl ?? '')
                            : resolveLiveAvatar(p.id, p.avatarUrl))
                          : resolveLiveAvatar(p.id, p.avatarUrl)
                      }
                      resolvedAvatarVer={
                        me
                          ? (ownAvatarVer ?? p.avatarVer)
                          : (leaderboardByUid.get(p.id)?.avatarVer ?? p.avatarVer)
                      }
                      onOpenProfile={onOpenProfile}
                      onStartGift={onStartGift}
                      onOpenDm={onOpenDm}
                      onSendFriendRequest={onSendFriendRequest}
                      onOpenFriendsTab={() => onChangeSubTab('friends')}
                    />
                  );
                })}
              </div>
              {totalPages > 1 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10 }}>
                  <button
                    type="button"
                    className="btn sm"
                    disabled={safePage <= 1}
                    onClick={() => setLbPage((pg) => Math.max(1, pg - 1))}
                  >
                    <ChevronLeft size={14} /> Prev
                  </button>
                  <span className="dim" style={{ fontSize: 12 }}>
                    Page {safePage} / {totalPages} ({filteredLb.length} nations)
                  </span>
                  <button
                    type="button"
                    className="btn sm"
                    disabled={safePage >= totalPages}
                    onClick={() => setLbPage((pg) => Math.min(totalPages, pg + 1))}
                  >
                    Next <ChevronRight size={14} />
                  </button>
                </div>
              )}
              <p className="cnote" style={{ marginTop: 8 }}>
                {leaderboard.length < 2 ? 'Nobody else is online right now. ' : ''}
                Only players active in the last 5 minutes are listed. Ranks update live.
              </p>
            </>
          )}
          <GdpChart history={state.hist} currentGdp={currentGdp} />
        </>
      ) : subTab === 'friends' ? (
        <FriendsPanel
          uid={uid}
          nowSrvMs={nowSrv}
          leaderboard={leaderboard}
          peerProfiles={peerProfiles}
          friendships={friendships}
          friendRequests={friendRequests}
          blockedUids={blockedUids}
          blockedProfiles={blockedProfiles}
          buddyStreaks={buddyStreaks}
          onSearchPlayers={onSearchPlayers}
          onSendFriendRequest={onSendFriendRequest}
          onRespondFriendRequest={onRespondFriendRequest}
          onRemoveFriend={onRemoveFriend}
          onBlockPlayer={onBlockPlayer}
          onReportPlayer={onReportPlayer}
          onOpenDm={onOpenDm}
          onStartGift={onStartGift}
          onOpenProfile={onOpenProfile}
        />
      ) : !dmRecipient ? (
        <div className="dm-inbox" data-testid="dm-inbox">
          <div className="friends-section-head" style={{ marginBottom: 10 }}>
            <h3 className="f">
              <Mail size={16} color="var(--cy)" />
              <span>Private Friend Messages</span>
            </h3>
            <button
              type="button"
              className="btn sm"
              onClick={() => onChangeSubTab('friends')}
            >
              <UserPlus size={13} /> Manage Friends
            </button>
          </div>
          {mergedDmContacts.length ? (
            <div className="list">
              {mergedDmContacts.map((c) => {
                const st = streakByPairId.get(pairIdFor(uid, c.uid));
                const streakCount = getEffectiveBuddyStreakCount(st, nowSrv);
                const doneToday = st?.lastCompletedDay === todayKey;
                const atRisk = isBuddyStreakAtRisk(st, nowSrv);
                const live = leaderboardByUid.get(c.uid);
                const online = isPlayerOnline(live?.seen, nowSrv);
                return (
                  <div
                    key={c.uid}
                    className={`row friend-row dm-thread-row ${c.unreadCount > 0 ? 'is-unread' : ''}`}
                    data-testid={`dm-thread-${c.uid}`}
                  >
                    <PlayerAvatar
                      uid={c.uid}
                      name={c.name}
                      countryCode={c.cc}
                      avatarUrl={resolveLiveAvatar(c.uid, c.avatarUrl)}
                      avatarVer={live?.avatarVer ?? c.avatarVer}
                      isAuthoritativeUrl={Boolean(leaderboardByUid.get(c.uid))}
                      size="sm"
                      showCountryBadge={false}
                    />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <h2 className="friend-row-title">
                        <i className={`onl${online ? '' : ' off'}`} aria-hidden="true" />
                        <span className="truncate">{c.name}</span>
                        <CountryFlag code={c.cc} className="flagimg-inline" />
                        {(streakCount > 0 || doneToday) && (
                          <span
                            className={`streak-pill ${
                              doneToday ? 'streak-pill--done' : atRisk ? 'streak-pill--risk' : 'streak-pill--fire'
                            }`}
                          >
                            <Flame size={11} />
                            <span>{streakCount}d</span>
                          </span>
                        )}
                        {c.unreadCount > 0 && (
                          <span className="dm-unread-count">{c.unreadCount} new</span>
                        )}
                      </h2>
                      <p className="truncate">{c.lastText}</p>
                    </div>
                    <button
                      type="button"
                      className="btn sm mint"
                      onClick={() => onOpenDm(c.uid, c.name, c.cc, resolveLiveAvatar(c.uid, c.avatarUrl))}
                    >
                      <Mail size={14} />
                      <span>Open</span>
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="empty">
              <div className="big">
                <Mail size={28} />
              </div>
              <p className="dim">
                No private conversations yet. Add friends in the Friends tab to chat privately and earn daily Buddy Coins.
              </p>
              <button
                type="button"
                className="btn gold"
                onClick={() => onChangeSubTab('friends')}
              >
                <UserPlus size={14} /> Find Friends
              </button>
            </div>
          )}
        </div>
      ) : (
        (() => {
          const livePeer = leaderboardByUid.get(dmRecipient.uid);
          const dmPeerName = livePeer?.username || dmRecipient.name;
          const dmPeerCc = livePeer?.countryCode || dmRecipient.cc;
          const dmPeerAvatar = resolveLiveAvatar(dmRecipient.uid, dmRecipient.avatarUrl);
          const dmPresence = formatDmPresenceLabel(livePeer?.seen, nowSrv);
          return (
        <div className="chbox" data-testid="dm-thread-view">
          <div className="chhd chhd--dm">
            <button
              type="button"
              className="btn sm"
              style={{ minWidth: 0 }}
              onClick={onBackDm}
              aria-label="Back to DM list"
            >
              <ArrowLeft size={14} />
            </button>
            <PlayerAvatar
              uid={dmRecipient.uid}
              name={dmPeerName}
              countryCode={dmPeerCc}
              avatarUrl={dmPeerAvatar}
              avatarVer={livePeer?.avatarVer}
              isAuthoritativeUrl={Boolean(livePeer)}
              size="xs"
              showCountryBadge={false}
            />
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="friend-row-title">
                <i className={`onl${dmPresence.online ? '' : ' off'}`} aria-hidden="true" />
                <button
                  type="button"
                  className="cmn"
                  onClick={() => onOpenProfile(dmRecipient.uid)}
                >
                  {dmPeerName}
                </button>
                {dmPeerCc && <CountryFlag code={dmPeerCc} className="flagimg-inline" />}
                {peerIsFriend && (
                  <span
                    className={`streak-pill ${
                      activeStreakDoneToday
                        ? 'streak-pill--done'
                        : activeStreakAtRisk
                          ? 'streak-pill--risk'
                          : activeStreakCount > 0
                            ? 'streak-pill--fire'
                            : 'streak-pill--idle'
                    }`}
                    data-testid="dm-streak-pill"
                  >
                    <Flame size={11} />
                    <span>{activeStreakCount}d</span>
                  </span>
                )}
              </div>
              <small style={{ display: 'block', fontSize: 11, color: 'var(--mu)' }}>
                {dmPresence.label} ·{' '}
                {peerIsBlocked
                  ? 'Blocked player'
                  : !peerIsFriend
                    ? 'Friends-only messaging'
                    : activeStreakDoneToday
                      ? 'Buddy Streak synced today (+1 Buddy Coin eligible)'
                      : activeStreakAtRisk
                        ? 'Streak at risk — reply mutually today!'
                        : activeSentByMeToday
                          ? 'You messaged today · awaiting reply for streak'
                          : 'Send a message today to keep your Buddy Streak'}
              </small>
            </div>
            <div className="friend-row-actions">
              <button
                type="button"
                className="btn sm"
                style={{ minWidth: 0 }}
                title="Gift"
                aria-label={`Gift ${dmPeerName}`}
                onClick={() => onStartGift(dmRecipient.uid)}
              >
                <Gift size={13} />
              </button>
              <button
                type="button"
                className="btn sm"
                style={{ minWidth: 0 }}
                title={peerIsBlocked ? 'Unblock' : 'Block'}
                aria-label={peerIsBlocked ? `Unblock ${dmRecipient.name}` : `Block ${dmRecipient.name}`}
                onClick={() =>
                  void onBlockPlayer(dmRecipient.uid, peerIsBlocked ? 'unblock' : 'block')
                }
              >
                <Ban size={13} />
              </button>
              <button
                type="button"
                className="btn sm"
                style={{ minWidth: 0 }}
                title="Report"
                aria-label={`Report ${dmRecipient.name}`}
                onClick={() => setThreadReportOpen((v) => !v)}
              >
                <Flag size={13} />
              </button>
            </div>
          </div>

          {threadReportOpen && (
            <div className="friend-report-form" style={{ margin: '8px 12px 0' }}>
              <div className="friend-report-head">
                <strong>Report {dmRecipient.name}</strong>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <select
                  className="inp"
                  style={{ flex: 1, minWidth: 160 }}
                  value={threadReportReason}
                  onChange={(e) => setThreadReportReason(e.target.value)}
                >
                  <option value="Harassment or abuse">Harassment or abuse</option>
                  <option value="Spam or scam">Spam or scam</option>
                  <option value="Impersonation">Impersonation</option>
                  <option value="Other">Other</option>
                </select>
                <button
                  type="button"
                  className="btn sm red"
                  onClick={async () => {
                    const ok = await onReportPlayer(dmRecipient.uid, threadReportReason);
                    if (ok) setThreadReportOpen(false);
                  }}
                >
                  Submit
                </button>
                <button type="button" className="btn sm" onClick={() => setThreadReportOpen(false)}>
                  Cancel
                </button>
              </div>
            </div>
          )}

          <div className="chlist" ref={listRef}>
            {dmHasMoreOlder && onLoadOlderDm && (
              <div className="dm-load-older-wrap">
                <button
                  type="button"
                  className="btn sm"
                  data-testid="dm-load-older-btn"
                  disabled={dmLoadingOlder}
                  onClick={() => void onLoadOlderDm()}
                >
                  {dmLoadingOlder ? 'Loading…' : 'Load older messages'}
                </button>
              </div>
            )}
            {dmMessages.length ? (
              dmMessages.map((m) => {
                const isMine = m.from === uid;
                const isReadByPeer = Boolean(m.readBy?.[dmRecipient.uid]) || m.status === 'read';
                const senderAvatar = isMine
                  ? (ownAvatarUrl !== undefined ? (ownAvatarUrl ?? '') : m.fromAvatarUrl)
                  : resolveLiveAvatar(m.from, m.fromAvatarUrl ?? dmRecipient.avatarUrl);
                return (
                  <div key={m.id} className={`cm ${isMine ? 'me' : ''}`}>
                    <div className="cmh">
                      <PlayerAvatar
                        uid={m.from}
                        name={m.fromName || (isMine ? 'You' : dmPeerName)}
                        countryCode={m.fromCc}
                        avatarUrl={senderAvatar}
                        avatarVer={isMine ? ownAvatarVer : leaderboardByUid.get(m.from)?.avatarVer}
                        isAuthoritativeUrl={(isMine && ownAvatarUrl !== undefined) || Boolean(leaderboardByUid.get(m.from))}
                        size="xs"
                        showCountryBadge={false}
                      />
                      <button type="button" className="cmn" onClick={() => onOpenProfile(m.from)}>
                        {isMine ? 'You' : (leaderboardByUid.get(m.from)?.username || m.fromName || dmPeerName)}
                      </button>
                      <small style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <span>{formatWhen(m.ms)}</span>
                        {isMine && (
                          <span
                            className={`dm-receipt ${isReadByPeer ? 'is-read' : ''}`}
                            title={isReadByPeer ? 'Read' : 'Delivered'}
                          >
                            {isReadByPeer ? <CheckCheck size={12} /> : <Check size={12} />}
                          </span>
                        )}
                      </small>
                    </div>
                    <div className="cmt">{m.text}</div>
                  </div>
                );
              })
            ) : (
              <p className="dim" style={{ textAlign: 'center', margin: '16px 0' }}>
                No messages yet — say hello!
              </p>
            )}
          </div>

          {peerIsBlocked ? (
            <div className="dm-locked-bar">
              <span>You blocked {dmPeerName}. Unblock to message again.</span>
              <button
                type="button"
                className="btn sm"
                onClick={() => void onBlockPlayer(dmRecipient.uid, 'unblock')}
              >
                Unblock
              </button>
            </div>
          ) : !peerIsFriend ? (
            <div className="dm-locked-bar" data-testid="dm-friends-only-guard">
              <span>Private DMs are friends-only. Add {dmPeerName} as a friend to send messages.</span>
              {pendingOutUids.has(dmRecipient.uid) ? (
                <span className="friend-status-chip">Request Sent</span>
              ) : (
                <button
                  type="button"
                  className="btn sm gold"
                  onClick={() => void onSendFriendRequest(dmRecipient.uid)}
                >
                  <UserPlus size={13} /> Add Friend
                </button>
              )}
            </div>
          ) : (
            <>
              {emojiOpen && (
                <div className="dm-emoji-bar" role="group" aria-label="Quick reactions">
                  {DM_QUICK_EMOJIS.map((em) => (
                    <button
                      key={em}
                      type="button"
                      className="dm-emoji-btn"
                      onClick={() => {
                        setDmInput((prev) => `${prev}${em}`.slice(0, 300));
                      }}
                    >
                      {em}
                    </button>
                  ))}
                </div>
              )}
              <div className="chin">
                <button
                  type="button"
                  className="btn sm"
                  style={{ minWidth: 0, padding: '7px 9px' }}
                  aria-label="Toggle emoji picker"
                  aria-expanded={emojiOpen}
                  onClick={() => setEmojiOpen((v) => !v)}
                >
                  <Smile size={15} />
                </button>
                <input
                  className="inp"
                  maxLength={300}
                  placeholder={`Message ${dmPeerName}…`}
                  value={dmInput}
                  onChange={(e) => setDmInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleSendDm();
                    }
                  }}
                />
                <button
                  type="button"
                  className="btn sm mint"
                  disabled={dmSending || !dmInput.trim()}
                  onClick={() => void handleSendDm()}
                >
                  {dmSending ? 'Sending…' : 'Send'}
                </button>
              </div>
            </>
          )}
        </div>
          );
        })()
      )}
    </div>
  );
}, (prev, next) => {
  if (
    prev.serverOffsetMs !== next.serverOffsetMs ||
    prev.uid !== next.uid ||
    prev.ready !== next.ready ||
    prev.subTab !== next.subTab ||
    prev.leaderboard !== next.leaderboard ||
    prev.peerProfiles !== next.peerProfiles ||
    prev.ownAvatarUrl !== next.ownAvatarUrl ||
    prev.lbLoaded !== next.lbLoaded ||
    prev.friendships !== next.friendships ||
    prev.friendRequests !== next.friendRequests ||
    prev.blockedUids !== next.blockedUids ||
    prev.blockedProfiles !== next.blockedProfiles ||
    prev.buddyStreaks !== next.buddyStreaks ||
    prev.dmThreads !== next.dmThreads ||
    prev.dmMessages !== next.dmMessages ||
    prev.dmRecipient !== next.dmRecipient ||
    prev.dmHasMoreOlder !== next.dmHasMoreOlder ||
    prev.dmLoadingOlder !== next.dmLoadingOlder ||
    prev.onChangeSubTab !== next.onChangeSubTab ||
    prev.onOpenLogin !== next.onOpenLogin ||
    prev.onOpenProfile !== next.onOpenProfile ||
    prev.onStartGift !== next.onStartGift ||
    prev.onOpenDm !== next.onOpenDm ||
    prev.onBackDm !== next.onBackDm ||
    prev.onSendDm !== next.onSendDm ||
    prev.onMarkDmRead !== next.onMarkDmRead ||
    prev.onLoadOlderDm !== next.onLoadOlderDm ||
    prev.onSearchPlayers !== next.onSearchPlayers ||
    prev.onSendFriendRequest !== next.onSendFriendRequest ||
    prev.onRespondFriendRequest !== next.onRespondFriendRequest ||
    prev.onRemoveFriend !== next.onRemoveFriend ||
    prev.onBlockPlayer !== next.onBlockPlayer ||
    prev.onReportPlayer !== next.onReportPlayer
  ) {
    return false;
  }
  const p = prev.state;
  const n = next.state;
  if (
    p.hist !== n.hist ||
    p.cash !== n.cash ||
    p.rank !== n.rank ||
    p.b !== n.b ||
    p.tech !== n.tech ||
    p.techLvls !== n.techLvls ||
    p.megaProjects !== n.megaProjects ||
    p.diplomacy !== n.diplomacy ||
    p.finance !== n.finance ||
    Math.round(p.pop) !== Math.round(n.pop) ||
    Math.round(p.hap) !== Math.round(n.hap) ||
    p.gx?.lvl !== n.gx?.lvl ||
    p.sub !== n.sub ||
    p.eqStk !== n.eqStk ||
    (p.buddyCoins || 0) !== (n.buddyCoins || 0)
  ) {
    return false;
  }
  const pBucket = Math.floor((p.t || 0) / 30_000);
  const nBucket = Math.floor((n.t || 0) / 30_000);
  return pBucket === nBucket;
});
