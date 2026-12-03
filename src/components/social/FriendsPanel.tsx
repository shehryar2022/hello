import React, { memo, useEffect, useMemo, useState } from 'react';
import {
  emptyBuddyStreak,
  getEffectiveBuddyStreakCount,
  isBuddyStreakAtRisk,
  karachiDayKey,
  pairIdFor,
} from '../../game/buddyStreak';
import { MAX_RANK, RANKS } from '../../game/constants';
import { isPlayerOnline } from '../../firebase/presence';
import type {
  BuddyStreakInfo,
  FriendRequestItem,
  FriendshipItem,
  PlayerProfile,
} from '../../game/types';
import {
  Ban,
  BuddyCoinIcon,
  Check,
  CountryFlag,
  Flag,
  Flame,
  Gift,
  IdCard,
  LoaderSpinnerIcon,
  Mail,
  Search,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  X,
} from '../GameIcons';
import { PlayerAvatar } from '../PlayerAvatar';

export interface FriendsPanelProps {
  uid: string;
  nowSrvMs: number;
  leaderboard: PlayerProfile[];
  peerProfiles?: Record<string, PlayerProfile>;
  friendships: FriendshipItem[];
  friendRequests: FriendRequestItem[];
  blockedUids: string[];
  blockedProfiles?: Record<string, PlayerProfile>;
  buddyStreaks: BuddyStreakInfo[];
  onSearchPlayers: (q: string) => Promise<PlayerProfile[]>;
  onSendFriendRequest: (targetUid: string) => Promise<boolean>;
  onRespondFriendRequest: (
    requestId: string,
    action: 'accept' | 'reject' | 'cancel',
  ) => Promise<boolean>;
  onRemoveFriend: (targetUid: string) => Promise<boolean>;
  onBlockPlayer: (targetUid: string, action: 'block' | 'unblock') => Promise<boolean>;
  onReportPlayer: (
    targetUid: string,
    reason: string,
    details?: string,
  ) => Promise<boolean>;
  onOpenDm: (uid: string, name: string, cc: string, avatarUrl?: string) => void;
  onStartGift: (uid: string) => void;
  onOpenProfile: (uid: string) => void;
}

const REPORT_REASONS = [
  'Harassment or abuse',
  'Spam or scam',
  'Impersonation',
  'Inappropriate messages',
  'Other',
];

function formatPresenceStatus(seenMs: number | undefined, nowSrvMs: number): { online: boolean; label: string } {
  const online = isPlayerOnline(seenMs, nowSrvMs);
  if (online) return { online: true, label: 'Online now' };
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

export const FriendsPanel: React.FC<FriendsPanelProps> = memo(({
  uid,
  nowSrvMs,
  leaderboard,
  peerProfiles = {},
  friendships,
  friendRequests,
  blockedUids,
  blockedProfiles = {},
  buddyStreaks,
  onSearchPlayers,
  onSendFriendRequest,
  onRespondFriendRequest,
  onRemoveFriend,
  onBlockPlayer,
  onReportPlayer,
  onOpenDm,
  onStartGift,
  onOpenProfile,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [searchResults, setSearchResults] = useState<PlayerProfile[]>([]);
  const [searchBusy, setSearchBusy] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [busyKey, setBusyKey] = useState<string>('');
  const [confirmRemoveUid, setConfirmRemoveUid] = useState<string | null>(null);
  const [reportTarget, setReportTarget] = useState<{ uid: string; name: string } | null>(null);
  const [reportReason, setReportReason] = useState(REPORT_REASONS[0]);
  const [reportDetails, setReportDetails] = useState('');
  const [showBlocked, setShowBlocked] = useState(false);

  const todayKey = useMemo(() => karachiDayKey(nowSrvMs), [nowSrvMs]);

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

  const friendUidSet = useMemo(
    () => new Set(friendships.map((f) => f.friendUid)),
    [friendships],
  );
  const blockedUidSet = useMemo(() => new Set(blockedUids), [blockedUids]);

  const incomingRequests = useMemo(
    () => friendRequests.filter((r) => r.status === 'pending' && r.toUid === uid && !blockedUidSet.has(r.fromUid)),
    [friendRequests, uid, blockedUidSet],
  );
  const outgoingRequests = useMemo(
    () => friendRequests.filter((r) => r.status === 'pending' && r.fromUid === uid && !blockedUidSet.has(r.toUid)),
    [friendRequests, uid, blockedUidSet],
  );

  const incomingByUid = useMemo(() => {
    const map = new Map<string, FriendRequestItem>();
    for (const r of incomingRequests) map.set(r.fromUid, r);
    return map;
  }, [incomingRequests]);

  const outgoingByUid = useMemo(() => {
    const map = new Map<string, FriendRequestItem>();
    for (const r of outgoingRequests) map.set(r.toUid, r);
    return map;
  }, [outgoingRequests]);

  const streakByPairId = useMemo(() => {
    const map = new Map<string, BuddyStreakInfo>();
    for (const s of buddyStreaks) map.set(s.pairId, s);
    return map;
  }, [buddyStreaks]);

  const streakSummary = useMemo(() => {
    let activeStreaks = 0;
    let bestStreak = 0;
    let earnedToday = false;
    let atRiskCount = 0;
    for (const f of friendships) {
      const st = streakByPairId.get(pairIdFor(uid, f.friendUid));
      if (!st) continue;
      const eff = getEffectiveBuddyStreakCount(st, nowSrvMs);
      if (eff > 0) {
        activeStreaks += 1;
        if (eff > bestStreak) bestStreak = eff;
      }
      if (st.lastCompletedDay === todayKey) {
        earnedToday = true;
      }
      if (isBuddyStreakAtRisk(st, nowSrvMs)) {
        atRiskCount += 1;
      }
    }
    return { activeStreaks, bestStreak, earnedToday, atRiskCount };
  }, [friendships, streakByPairId, uid, nowSrvMs, todayKey]);

  useEffect(() => {
    const q = searchTerm.trim();
    if (q.length < 2) {
      setSearchResults([]);
      setHasSearched(false);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setSearchBusy(true);
      try {
        const res = await onSearchPlayers(q);
        if (!cancelled) {
          setSearchResults(res.filter((p) => p.id !== uid));
          setHasSearched(true);
        }
      } finally {
        if (!cancelled) setSearchBusy(false);
      }
    }, 240);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchTerm, onSearchPlayers, uid]);

  const runAction = async (key: string, fn: () => Promise<unknown>) => {
    if (busyKey) return;
    setBusyKey(key);
    try {
      await fn();
    } finally {
      setBusyKey('');
    }
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportTarget) return;
    await runAction(`report:${reportTarget.uid}`, async () => {
      const ok = await onReportPlayer(
        reportTarget.uid,
        reportReason,
        reportDetails.trim() || undefined,
      );
      if (ok) {
        setReportTarget(null);
        setReportDetails('');
      }
    });
  };

  return (
    <div className="friends-panel" data-testid="friends-panel">
      {/* Buddy Streak & Buddy Coin Overview */}
      <div className="buddy-streak-banner" data-testid="buddy-streak-summary">
        <div className="buddy-streak-banner-head">
          <span className="buddy-streak-banner-ic" aria-hidden="true">
            <BuddyCoinIcon size={22} className="li-buddy-gleam" />
          </span>
          <div className="buddy-streak-banner-copy">
            <h3>Buddy Streaks &amp; Buddy Coins</h3>
            <p>
              Exchange a DM with a friend on the same Asia/Karachi day to maintain your{' '}
              <strong className="buddy-streak-hl-streak">Buddy Streak</strong> and earn{' '}
              <strong className="buddy-streak-hl-coin">+1 Buddy Coin/day</strong> across all friends.
            </p>
          </div>
        </div>
        <div className="buddy-streak-pills" data-testid="buddy-streak-pills">
          <span className="streak-pill streak-pill--fire">
            <Flame size={13} className={streakSummary.activeStreaks > 0 ? 'li-buddy-gleam' : undefined} />
            <span>{streakSummary.activeStreaks} active</span>
          </span>
          {streakSummary.earnedToday ? (
            <span className="streak-pill streak-pill--done">
              <Check size={12} />
              <span>+1 Earned Today</span>
            </span>
          ) : (
            <span className="streak-pill streak-pill--pending">
              <span>Daily Coin Available</span>
            </span>
          )}
          {streakSummary.atRiskCount > 0 && (
            <span className="streak-pill streak-pill--risk">
              <span>{streakSummary.atRiskCount} at risk</span>
            </span>
          )}
        </div>
      </div>

      {/* Add Friends Search */}
      <div className="friends-section-card" data-testid="friends-search-panel">
        <div className="friends-section-head">
          <h3 className="f">
            <UserPlus size={16} color="var(--cy)" />
            <span>Find &amp; Add Friends</span>
          </h3>
          <small className="dim">Search by username (2+ chars)</small>
        </div>
        <div className="build-search-wrap" style={{ marginBottom: searchResults.length || hasSearched ? 10 : 0 }}>
          <Search size={14} color="var(--mu)" />
          <input
            type="search"
            className="inp build-search-inp"
            placeholder="Search player username…"
            aria-label="Search players to add as friends"
            data-testid="friends-search-input"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
          {searchTerm && (
            <button
              type="button"
              className="btn sm"
              style={{ minWidth: 0, padding: '4px 8px' }}
              onClick={() => setSearchTerm('')}
              aria-label="Clear friend search"
            >
              <X size={12} />
            </button>
          )}
        </div>

        {searchBusy && <p className="dim" style={{ fontSize: 12 }}>Searching players…</p>}
        {!searchBusy && hasSearched && searchTerm.trim().length >= 2 && searchResults.length === 0 && (
          <p className="dim" style={{ fontSize: 12 }}>No matching players found.</p>
        )}
        {searchResults.length > 0 && (
          <div className="list">
            {searchResults.map((p) => {
              const isFriend = friendUidSet.has(p.id);
              const isBlocked = blockedUidSet.has(p.id);
              const incoming = incomingByUid.get(p.id);
              const outgoing = outgoingByUid.get(p.id);
              const rk = RANKS[Math.max(1, Math.min(MAX_RANK, p.rank || 1))] || RANKS[1];
              return (
                <div key={p.id} className="row friend-row" data-testid={`friend-search-row-${p.id}`}>
                  <PlayerAvatar
                    uid={p.id}
                    name={p.username}
                    countryCode={p.countryCode}
                    frameId={p.cosFrame}
                    avatarUrl={resolveLiveAvatar(p.id, p.avatarUrl)}
                    avatarVer={leaderboardByUid.get(p.id)?.avatarVer ?? p.avatarVer}
                    isAuthoritativeUrl
                    size="sm"
                    showCountryBadge={false}
                  />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <h2 className="friend-row-title">
                      <span className="truncate">{p.username}</span>
                      <CountryFlag code={p.countryCode} alt={p.countryName} className="flagimg-inline" />
                    </h2>
                    <p>
                      {p.countryName} · {rk.n} · Lv {Math.min(250, Math.max(1, p.level || 1))}
                    </p>
                  </div>
                  <div className="friend-row-actions">
                    {isBlocked ? (
                      <button
                        type="button"
                        className="btn sm"
                        disabled={Boolean(busyKey)}
                        onClick={() => void runAction(`unblock:${p.id}`, () => onBlockPlayer(p.id, 'unblock'))}
                      >
                        Unblock
                      </button>
                    ) : isFriend ? (
                      <>
                        <span className="friend-status-chip is-friend">
                          <UserCheck size={12} /> Friends
                        </span>
                        <button
                          type="button"
                          className="btn sm mint"
                          onClick={() => onOpenDm(p.id, p.username, p.countryCode, resolveLiveAvatar(p.id, p.avatarUrl))}
                        >
                          <Mail size={13} /> DM
                        </button>
                      </>
                    ) : incoming ? (
                      <>
                        <button
                          type="button"
                          className="btn sm mint"
                          disabled={Boolean(busyKey)}
                          onClick={() =>
                            void runAction(`accept:${incoming.id}`, () =>
                              onRespondFriendRequest(incoming.id, 'accept'),
                            )
                          }
                        >
                          Accept
                        </button>
                        <button
                          type="button"
                          className="btn sm"
                          disabled={Boolean(busyKey)}
                          onClick={() =>
                            void runAction(`reject:${incoming.id}`, () =>
                              onRespondFriendRequest(incoming.id, 'reject'),
                            )
                          }
                        >
                          Decline
                        </button>
                      </>
                    ) : outgoing ? (
                      <button
                        type="button"
                        className="btn sm"
                        disabled={Boolean(busyKey)}
                        onClick={() =>
                          void runAction(`cancel:${outgoing.id}`, () =>
                            onRespondFriendRequest(outgoing.id, 'cancel'),
                          )
                        }
                      >
                        Requested · Cancel
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn sm gold"
                        disabled={Boolean(busyKey)}
                        data-testid={`add-friend-btn-${p.id}`}
                        onClick={() => void runAction(`add:${p.id}`, () => onSendFriendRequest(p.id))}
                      >
                        {busyKey === `add:${p.id}` ? <LoaderSpinnerIcon size={13} /> : <UserPlus size={13} />} Add Friend
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Pending Friend Requests */}
      {(incomingRequests.length > 0 || outgoingRequests.length > 0) && (
        <div className="friends-section-card" data-testid="friend-requests-section">
          <div className="friends-section-head">
            <h3 className="f">
              <Users size={16} color="var(--gold)" />
              <span>Friend Requests</span>
            </h3>
            <span className="lv">{incomingRequests.length + outgoingRequests.length}</span>
          </div>
          <div className="list">
            {incomingRequests.map((req) => {
              const live = leaderboardByUid.get(req.fromUid);
              const av = resolveLiveAvatar(req.fromUid, req.fromAvatarUrl);
              const fromName = live?.username || req.fromName || 'Player';
              const fromCc = live?.countryCode || req.fromCc;
              return (
                <div key={req.id} className="row friend-row" data-testid={`incoming-req-${req.id}`}>
                  <PlayerAvatar
                    uid={req.fromUid}
                    name={fromName}
                    countryCode={fromCc}
                    avatarUrl={av}
                    avatarVer={live?.avatarVer}
                    isAuthoritativeUrl={Boolean(live)}
                    size="sm"
                    showCountryBadge={false}
                  />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <h2 className="friend-row-title">
                      <span className="truncate">{fromName}</span>
                      {fromCc && <CountryFlag code={fromCc} className="flagimg-inline" />}
                      <span className="friend-status-chip is-incoming">Incoming</span>
                    </h2>
                    <p>Wants to become friends &amp; start a Buddy Streak</p>
                  </div>
                  <div className="friend-row-actions">
                    <button
                      type="button"
                      className="btn sm mint"
                      disabled={Boolean(busyKey)}
                      onClick={() =>
                        void runAction(`accept:${req.id}`, () => onRespondFriendRequest(req.id, 'accept'))
                      }
                    >
                      {busyKey === `accept:${req.id}` ? <LoaderSpinnerIcon size={13} /> : <Check size={13} />} Accept
                    </button>
                    <button
                      type="button"
                      className="btn sm"
                      disabled={Boolean(busyKey)}
                      onClick={() =>
                        void runAction(`reject:${req.id}`, () => onRespondFriendRequest(req.id, 'reject'))
                      }
                    >
                      Decline
                    </button>
                  </div>
                </div>
              );
            })}
            {outgoingRequests.map((req) => {
              const live = leaderboardByUid.get(req.toUid);
              const av = resolveLiveAvatar(req.toUid, req.toAvatarUrl);
              const toName = live?.username || req.toName || 'Player';
              const toCc = live?.countryCode || req.toCc;
              return (
                <div key={req.id} className="row friend-row" data-testid={`outgoing-req-${req.id}`}>
                  <PlayerAvatar
                    uid={req.toUid}
                    name={toName}
                    countryCode={toCc}
                    avatarUrl={av}
                    avatarVer={live?.avatarVer}
                    isAuthoritativeUrl={Boolean(live)}
                    size="sm"
                    showCountryBadge={false}
                  />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <h2 className="friend-row-title">
                      <span className="truncate">{toName}</span>
                      {toCc && <CountryFlag code={toCc} className="flagimg-inline" />}
                      <span className="friend-status-chip">Sent</span>
                    </h2>
                    <p>Awaiting their response</p>
                  </div>
                  <div className="friend-row-actions">
                    <button
                      type="button"
                      className="btn sm"
                      disabled={Boolean(busyKey)}
                      onClick={() =>
                        void runAction(`cancel:${req.id}`, () => onRespondFriendRequest(req.id, 'cancel'))
                      }
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Accepted Friends List */}
      <div className="friends-section-card" data-testid="friends-list">
        <div className="friends-section-head">
          <h3 className="f">
            <UserCheck size={16} color="var(--mint)" />
            <span>Your Friends</span>
          </h3>
          <span className="lv">{friendships.length}</span>
        </div>

        {friendships.length === 0 ? (
          <div className="empty" style={{ padding: '20px 14px' }}>
            <div className="big">
              <Users size={26} />
            </div>
            <p className="dim">
              No friends yet. Search for a player above or tap Add Friend on the leaderboard to unlock private DMs and daily Buddy Coins.
            </p>
          </div>
        ) : (
          <div className="list">
            {friendships.map((f) => {
              const live = leaderboardByUid.get(f.friendUid);
              const name = live?.username || f.friendName || 'Player';
              const cc = live?.countryCode || f.friendCc || 'PK';
              const avatarUrl = resolveLiveAvatar(f.friendUid, f.friendAvatarUrl);
              const seenMs = live?.seen ?? f.friendSeen;
              const presence = formatPresenceStatus(seenMs, nowSrvMs);
              const online = presence.online;
              const pairId = f.pairId || pairIdFor(uid, f.friendUid);
              const st = streakByPairId.get(pairId) || emptyBuddyStreak(uid, f.friendUid, nowSrvMs);
              const streakCount = getEffectiveBuddyStreakCount(st, nowSrvMs);
              const atRisk = isBuddyStreakAtRisk(st, nowSrvMs);
              const completedToday = st.lastCompletedDay === todayKey;
              const sentByMeToday = st.dayActivityDay === todayKey && Boolean(st.sentTodayByUser?.[uid]);
              const isReporting = reportTarget?.uid === f.friendUid;
              const isConfirmingRemove = confirmRemoveUid === f.friendUid;

              return (
                <div key={f.friendUid} className="friend-row-wrap">
                  <div className="row friend-row" data-testid={`friend-row-${f.friendUid}`}>
                    <PlayerAvatar
                      uid={f.friendUid}
                      name={name}
                      countryCode={cc}
                      frameId={live?.cosFrame}
                      avatarUrl={avatarUrl}
                      avatarVer={live?.avatarVer}
                      isAuthoritativeUrl={Boolean(live)}
                      size="sm"
                      showCountryBadge={false}
                    />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <h2 className="friend-row-title">
                        <i className={`onl${online ? '' : ' off'}`} aria-hidden="true" />
                        <span className="truncate">{name}</span>
                        <CountryFlag code={cc} className="flagimg-inline" />
                        <span
                          className={`streak-pill ${
                            completedToday
                              ? 'streak-pill--done'
                              : atRisk
                                ? 'streak-pill--risk'
                                : streakCount > 0
                                  ? 'streak-pill--fire'
                                  : 'streak-pill--idle'
                          }`}
                          title={
                            completedToday
                              ? 'Mutual Buddy Streak completed today'
                              : atRisk
                                ? 'Send a mutual message today or your streak resets!'
                                : 'Daily mutual DM builds your Buddy Streak'
                          }
                        >
                          <Flame size={12} className={completedToday || streakCount > 0 ? 'li-buddy-gleam' : undefined} />
                          <span>{streakCount}d</span>
                        </span>
                      </h2>
                      <p>
                        {presence.label} ·{' '}
                        {completedToday
                          ? 'Streak synced today (+1 Buddy Coin eligible)'
                          : atRisk
                            ? 'Streak at risk — reply mutually today!'
                            : sentByMeToday
                              ? 'Sent today · waiting for their reply'
                              : 'Send a DM today to build streak'}
                      </p>
                    </div>
                    <div className="friend-row-actions">
                      <button
                        type="button"
                        className="btn sm mint"
                        title="Direct Message"
                        aria-label={`Message ${name}`}
                        onClick={() => onOpenDm(f.friendUid, name, cc, avatarUrl)}
                      >
                        <Mail size={14} />
                        <span className="hide-xs">DM</span>
                      </button>
                      <button
                        type="button"
                        className="btn sm"
                        style={{ minWidth: 0 }}
                        title="Send Gift"
                        aria-label={`Gift ${name}`}
                        onClick={() => onStartGift(f.friendUid)}
                      >
                        <Gift size={14} />
                      </button>
                      <button
                        type="button"
                        className="btn sm"
                        style={{ minWidth: 0 }}
                        title="View Profile"
                        aria-label={`View ${name} profile`}
                        onClick={() => onOpenProfile(f.friendUid)}
                      >
                        <IdCard size={14} />
                      </button>
                      <button
                        type="button"
                        className="btn sm"
                        style={{ minWidth: 0 }}
                        title="Remove Friend"
                        aria-label={`Remove ${name}`}
                        onClick={() =>
                          setConfirmRemoveUid((cur) => (cur === f.friendUid ? null : f.friendUid))
                        }
                      >
                        <UserX size={14} />
                      </button>
                      <button
                        type="button"
                        className="btn sm"
                        style={{ minWidth: 0 }}
                        title="Block Player"
                        aria-label={`Block ${name}`}
                        disabled={Boolean(busyKey)}
                        onClick={() =>
                          void runAction(`block:${f.friendUid}`, () =>
                            onBlockPlayer(f.friendUid, 'block'),
                          )
                        }
                      >
                        <Ban size={14} />
                      </button>
                      <button
                        type="button"
                        className="btn sm"
                        style={{ minWidth: 0 }}
                        title="Report Player"
                        aria-label={`Report ${name}`}
                        onClick={() => {
                          setReportTarget((cur) =>
                            cur?.uid === f.friendUid ? null : { uid: f.friendUid, name },
                          );
                          setReportReason(REPORT_REASONS[0]);
                          setReportDetails('');
                        }}
                      >
                        <Flag size={14} />
                      </button>
                    </div>
                  </div>

                  {isConfirmingRemove && (
                    <div className="friend-inline-confirm">
                      <span>Remove <strong>{name}</strong> from friends? You won&apos;t be able to DM until added again.</span>
                      <div className="friend-row-actions">
                        <button
                          type="button"
                          className="btn sm red"
                          disabled={Boolean(busyKey)}
                          onClick={() =>
                            void runAction(`remove:${f.friendUid}`, async () => {
                              const ok = await onRemoveFriend(f.friendUid);
                              if (ok) setConfirmRemoveUid(null);
                            })
                          }
                        >
                          Remove
                        </button>
                        <button
                          type="button"
                          className="btn sm"
                          onClick={() => setConfirmRemoveUid(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {isReporting && (
                    <form className="friend-report-form" onSubmit={(e) => void handleSubmitReport(e)}>
                      <div className="friend-report-head">
                        <strong>Report {name}</strong>
                        <button
                          type="button"
                          className="btn sm"
                          style={{ minWidth: 0, padding: '3px 7px' }}
                          onClick={() => setReportTarget(null)}
                        >
                          <X size={12} />
                        </button>
                      </div>
                      <select
                        className="inp"
                        value={reportReason}
                        onChange={(e) => setReportReason(e.target.value)}
                        aria-label="Report reason"
                      >
                        {REPORT_REASONS.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        className="inp"
                        maxLength={240}
                        placeholder="Optional context (max 240 chars)…"
                        value={reportDetails}
                        onChange={(e) => setReportDetails(e.target.value)}
                      />
                      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                        <button type="button" className="btn sm" onClick={() => setReportTarget(null)}>
                          Cancel
                        </button>
                        <button type="submit" className="btn sm red" disabled={Boolean(busyKey)}>
                          Submit Report
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Blocked Players */}
      {blockedUids.length > 0 && (
        <div className="friends-section-card" data-testid="blocked-players-section">
          <div className="friends-section-head">
            <h3 className="f">
              <Ban size={15} color="var(--red)" />
              <span>Blocked Players ({blockedUids.length})</span>
            </h3>
            <button
              type="button"
              className="btn sm"
              onClick={() => setShowBlocked((v) => !v)}
            >
              {showBlocked ? 'Hide' : 'Manage'}
            </button>
          </div>
          {showBlocked && (
            <div className="list">
              {blockedUids.map((bUid) => {
                const prof = blockedProfiles[bUid] || leaderboardByUid.get(bUid);
                const label = prof?.username || `Player ${bUid.slice(0, 6)}`;
                return (
                  <div key={bUid} className="row friend-row">
                    <PlayerAvatar
                      uid={bUid}
                      name={label}
                      countryCode={prof?.countryCode}
                      avatarUrl={resolveLiveAvatar(bUid, prof?.avatarUrl)}
                      avatarVer={prof?.avatarVer}
                      isAuthoritativeUrl={Boolean(prof)}
                      size="xs"
                      showCountryBadge={false}
                    />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <h2>{label}</h2>
                      <p>Blocked from friend requests and direct messages</p>
                    </div>
                    <button
                      type="button"
                      className="btn sm"
                      disabled={Boolean(busyKey)}
                      onClick={() =>
                        void runAction(`unblock:${bUid}`, () => onBlockPlayer(bUid, 'unblock'))
                      }
                    >
                      Unblock
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
});
