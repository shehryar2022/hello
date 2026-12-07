import React, { useCallback, useEffect, useMemo, useState } from 'react';
import frozenCastleImg from '../../assets/images/winter_frozen_castle_1796664671969.jpg';
import rewardChestImg from '../../assets/images/winter_reward_chest_1796664672036.jpg';
import {
  claimEventMilestoneOnline,
  claimEventWeeklyWinnerOnline,
  fetchEventHistoryOnline,
  fetchEventLeaderboardOnline,
  fetchEventsOverviewOnline,
  verifyEventMissionOnline,
  verifyEventQuestStepOnline,
  type EventMutationResponse,
} from '../../firebase/api';
import { COSMETIC_BY_ID } from '../../game/cosmetics';
import {
  createDefaultWinterFestivalConfig,
  DEFAULT_WINTER_START_MS,
  evaluateEventMetric,
  getActiveEventWeekIndex,
  getEventWeekBounds,
  resolveEffectiveEventStatus,
  WEEKLY_WINNER_BUDDY_COINS,
  type EventConfig,
  type EventLeaderboardRow,
  type EventMissionCategory,
  type EventParticipantState,
  type EventPointLedgerEntry,
  type EventRewardGrant,
  type EventWeeklyWinnerRecord,
} from '../../game/events';
import type { EquippedCosmetics, GameState } from '../../game/types';
import {
  CosmeticAvatar,
  CosmeticBadgeChip,
  CosmeticName,
  type UnlockCelebrationInfo,
} from '../CosmeticIdentity';
import {
  Award,
  BuddyCoinIcon,
  CashCoinIcon,
  CheckCircle2,
  Clock,
  CountryFlag,
  Crown,
  GemDiamondIcon,
  Gift,
  Info,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Snowflake,
  Sparkles,
  Trophy,
} from '../GameIcons';
import { EventAdminPanel } from '../events/EventAdminPanel';
import { WinterSceneBanner } from '../events/WinterSceneBanner';

type EventsSubTab =
  | 'overview'
  | 'missions'
  | 'quests'
  | 'rewards'
  | 'arena'
  | 'rules'
  | 'admin';

type EventDirectoryBucket = 'active' | 'upcoming' | 'completed';

interface EventsTabProps {
  state: GameState;
  uid: string | null;
  sid: string;
  isOnline: boolean;
  serverOffsetMs: number;
  onServerStateSynced: (res: EventMutationResponse, toastMsg: string, celebration?: UnlockCelebrationInfo) => void;
  onEquipCosmetic: (slot: keyof EquippedCosmetics, itemId: string) => void;
  onOpenLogin: () => void;
  onToast: (msg: string) => void;
}

const SNOWFLAKE_PARTICLES = Array.from({ length: 18 }, (_, i) => ({
  id: i,
  leftPct: `${(i * 5.7 + 2) % 98}%`,
  sizePx: 3 + (i % 4),
  durSec: `${9 + (i % 6) * 1.4}s`,
  delaySec: `-${(i * 1.1) % 9}s`,
  driftPx: `${i % 2 === 0 ? 18 : -16}px`,
}));

const MISSION_CATEGORY_LABELS: Array<{ id: 'all' | EventMissionCategory; label: string }> = [
  { id: 'all', label: 'All Categories' },
  { id: 'economy', label: 'Economy' },
  { id: 'construction', label: 'Construction' },
  { id: 'production', label: 'Production' },
  { id: 'progression', label: 'Progression' },
  { id: 'special_winter', label: 'Special Winter' },
];

function makeClientTxId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${Date.now()}_${rand}`.slice(0, 88);
}

function formatGrantSummary(grant?: EventRewardGrant): string {
  if (!grant) return '';
  const parts: string[] = [];
  if (grant.cash) parts.push(`+$${grant.cash.toLocaleString('en-US')}`);
  if (grant.diamonds) parts.push(`+${grant.diamonds} Diamonds`);
  if (grant.buddyCoins) parts.push(`+${grant.buddyCoins} Buddy Coins`);
  if (grant.subscriptionTier) {
    parts.push(grant.subscriptionTier === 'weekly' ? '3-Day Pro Plan' : grant.subscriptionTier === 'daily' ? '2h Basic Plan' : 'Monthly Plan');
  }
  if (grant.queueSubscriptionTier) parts.push('2h Express Queue Pass');
  if (grant.cosmeticIds?.length) {
    parts.push(
      grant.cosmeticIds
        .map((id) => COSMETIC_BY_ID.get(id)?.name || id)
        .join(' + '),
    );
  }
  return parts.join(' · ');
}

function getSlotForCosmetic(cosId: string): keyof EquippedCosmetics | null {
  const def = COSMETIC_BY_ID.get(cosId);
  if (!def) return null;
  if (def.category === 'profile_effect') return 'frame';
  if (def.category === 'name_effect') return 'nameEffect';
  if (def.category === 'badge') return 'badge';
  if (def.category === 'animation') return 'anim';
  if (def.category === 'leaderboard_anim') return 'lbAnim';
  return null;
}

export const EventsTab: React.FC<EventsTabProps> = ({
  state,
  uid,
  sid,
  isOnline,
  serverOffsetMs,
  onServerStateSynced,
  onEquipCosmetic,
  onOpenLogin,
  onToast,
}) => {
  const [subTab, setSubTab] = useState<EventsSubTab>('overview');
  const [directoryBucket, setDirectoryBucket] = useState<EventDirectoryBucket>('active');
  const [missionCategory, setMissionCategory] = useState<'all' | EventMissionCategory>('all');
  const [loading, setLoading] = useState(false);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [serverAnchor, setServerAnchor] = useState<{ serverMs: number; perfMs: number }>(() => ({
    serverMs: Date.now() + serverOffsetMs,
    perfMs: Date.now(),
  }));
  const [tickNowMs, setTickNowMs] = useState(() => Date.now() + serverOffsetMs);

  const fallbackWinter = useMemo(
    () => createDefaultWinterFestivalConfig(DEFAULT_WINTER_START_MS),
    [],
  );
  const [activeEvents, setActiveEvents] = useState<EventConfig[]>([fallbackWinter]);
  const [upcomingEvents, setUpcomingEvents] = useState<EventConfig[]>([]);
  const [completedEvents, setCompletedEvents] = useState<EventConfig[]>([]);
  const [draftEvents, setDraftEvents] = useState<EventConfig[]>([]);
  const [selectedEventId, setSelectedEventId] = useState<string>(fallbackWinter.id);

  const [participant, setParticipant] = useState<EventParticipantState | null>(null);
  const [weeklyWinners, setWeeklyWinners] = useState<EventWeeklyWinnerRecord[]>([]);
  const [selectedWeek, setSelectedWeek] = useState<1 | 2 | 3 | 4>(1);
  const [leaderboardRows, setLeaderboardRows] = useState<EventLeaderboardRow[]>([]);
  const [myStandingRank, setMyStandingRank] = useState<number | null>(null);
  const [ledgerHistory, setLedgerHistory] = useState<EventPointLedgerEntry[]>([]);
  const [restrictionReason, setRestrictionReason] = useState<string>('');

  const [reducedMotionPref, setReducedMotionPref] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false,
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReducedMotionPref(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const animationsAllowed = Boolean(state.set.anim) && !reducedMotionPref;

  useEffect(() => {
    const id = window.setInterval(() => {
      setTickNowMs(serverAnchor.serverMs + (Date.now() - serverAnchor.perfMs));
    }, 1000);
    return () => window.clearInterval(id);
  }, [serverAnchor]);

  const allListedEvents = useMemo(() => {
    const map = new Map<string, EventConfig>();
    for (const ev of [...activeEvents, ...upcomingEvents, ...completedEvents, ...draftEvents]) {
      map.set(ev.id, ev);
    }
    return Array.from(map.values());
  }, [activeEvents, upcomingEvents, completedEvents, draftEvents]);

  const selectedEvent = useMemo(
    () => allListedEvents.find((e) => e.id === selectedEventId) || activeEvents[0] || fallbackWinter,
    [allListedEvents, selectedEventId, activeEvents, fallbackWinter],
  );

  const weekBounds = useMemo(() => getEventWeekBounds(selectedEvent), [selectedEvent]);
  const activeWeekIndex = useMemo(
    () => getActiveEventWeekIndex(selectedEvent, tickNowMs),
    [selectedEvent, tickNowMs],
  );
  const activeWeekObj = useMemo(
    () => weekBounds.find((w) => w.weekIndex === activeWeekIndex) || weekBounds[0],
    [weekBounds, activeWeekIndex],
  );

  const loadOverview = useCallback(
    async (targetId?: string) => {
      if (!uid || !isOnline) return;
      setLoading(true);
      const res = await fetchEventsOverviewOnline(targetId || selectedEventId);
      setLoading(false);
      if (!res.ok) {
        if (res.error) onToast(res.error);
        return;
      }
      if (typeof res.serverNowMs === 'number' && res.serverNowMs > 0) {
        setServerAnchor({ serverMs: res.serverNowMs, perfMs: Date.now() });
        setTickNowMs(res.serverNowMs);
      }
      setIsAdmin(Boolean(res.isAdmin));
      if (res.activeEvents) setActiveEvents(res.activeEvents);
      if (res.upcomingEvents) setUpcomingEvents(res.upcomingEvents);
      if (res.completedEvents) setCompletedEvents(res.completedEvents);
      if (res.draftEvents) setDraftEvents(res.draftEvents);
      if (res.selectedEventId) setSelectedEventId(res.selectedEventId);
      if (res.participant !== undefined) setParticipant(res.participant || null);
      if (res.weeklyWinners) setWeeklyWinners(res.weeklyWinners);
      if (res.activeWeekIndex) setSelectedWeek(res.activeWeekIndex);
      setRestrictionReason(res.restriction?.restricted ? res.restriction.reason : '');
    },
    [uid, isOnline, selectedEventId, onToast],
  );

  const loadLeaderboard = useCallback(
    async (eventId: string, wk: 1 | 2 | 3 | 4) => {
      if (!uid || !isOnline) return;
      const res = await fetchEventLeaderboardOnline(eventId, wk);
      if (!res.ok) return;
      if (res.rows) setLeaderboardRows(res.rows);
      if (res.weeklyWinners) setWeeklyWinners(res.weeklyWinners);
      setMyStandingRank(res.myStandingRank ?? null);
    },
    [uid, isOnline],
  );

  const loadHistory = useCallback(
    async (eventId: string) => {
      if (!uid || !isOnline) return;
      const res = await fetchEventHistoryOnline(eventId);
      if (!res.ok) return;
      if (res.ledger) setLedgerHistory(res.ledger);
      if (res.weeklyWinners) setWeeklyWinners(res.weeklyWinners);
    },
    [uid, isOnline],
  );

  useEffect(() => {
    void loadOverview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, isOnline]);

  useEffect(() => {
    if (subTab === 'arena' || subTab === 'overview') {
      void loadLeaderboard(selectedEvent.id, selectedWeek);
    }
    if (subTab === 'rewards') {
      void loadHistory(selectedEvent.id);
    }
  }, [subTab, selectedEvent.id, selectedWeek, loadLeaderboard, loadHistory]);

  const effectiveStatus = resolveEffectiveEventStatus(selectedEvent, tickNowMs);
  const overallPoints = participant?.overallPoints || 0;
  const currentWeekPoints = participant?.weeklyPointsByWeek?.[String(activeWeekIndex)] || 0;
  const maxMilestonePoints =
    selectedEvent.milestones[selectedEvent.milestones.length - 1]?.pointsRequired || 3000;
  const overallProgressPct = Math.min(100, Math.round((overallPoints / maxMilestonePoints) * 100));

  const nextUnclaimedMilestone = useMemo(
    () =>
      selectedEvent.milestones.find(
        (m) => !participant?.claimedMilestones?.[m.id],
      ) || selectedEvent.milestones[selectedEvent.milestones.length - 1],
    [selectedEvent.milestones, participant],
  );

  const handleVerifyMission = async (missionId: string, title: string, points: number) => {
    if (!uid) {
      onOpenLogin();
      return;
    }
    if (!isOnline) {
      onToast('Connect online to verify event missions.');
      return;
    }
    if (actionBusyId) return;
    setActionBusyId(`m_${missionId}`);
    const res = await verifyEventMissionOnline({
      eventId: selectedEvent.id,
      missionId,
      txId: makeClientTxId('ev_mis'),
      sid,
      clientNowMs: Date.now() + serverOffsetMs,
    });
    setActionBusyId(null);
    if (!res.ok) {
      if (res.restriction?.restricted) setRestrictionReason(res.restriction.reason);
      onToast(res.error || 'Could not verify mission.');
      return;
    }
    if (res.participant) setParticipant(res.participant);
    if (res.ledgerEntry) setLedgerHistory((prev) => [res.ledgerEntry!, ...prev]);
    onServerStateSynced(res, `Mission verified: ${title} (+${points} pts)!`);
    void loadLeaderboard(selectedEvent.id, selectedWeek);
  };

  const handleVerifyQuestStep = async (
    questId: string,
    stepId: string,
    stepTitle: string,
    points: number,
  ) => {
    if (!uid) {
      onOpenLogin();
      return;
    }
    if (!isOnline) {
      onToast('Connect online to verify event quest steps.');
      return;
    }
    if (actionBusyId) return;
    setActionBusyId(`q_${questId}_${stepId}`);
    const res = await verifyEventQuestStepOnline({
      eventId: selectedEvent.id,
      questId,
      stepId,
      txId: makeClientTxId('ev_qst'),
      sid,
      clientNowMs: Date.now() + serverOffsetMs,
    });
    setActionBusyId(null);
    if (!res.ok) {
      if (res.restriction?.restricted) setRestrictionReason(res.restriction.reason);
      onToast(res.error || 'Quest step objective not yet met.');
      return;
    }
    if (res.participant) setParticipant(res.participant);
    if (res.ledgerEntry) setLedgerHistory((prev) => [res.ledgerEntry!, ...prev]);
    onServerStateSynced(res, `Quest step verified: ${stepTitle} (+${points} pts)!`);
    void loadLeaderboard(selectedEvent.id, selectedWeek);
  };

  const handleClaimMilestone = async (milestoneId: string) => {
    if (!uid) {
      onOpenLogin();
      return;
    }
    if (!isOnline) {
      onToast('Connect online to claim event rewards.');
      return;
    }
    if (actionBusyId) return;
    const ms = selectedEvent.milestones.find((m) => m.id === milestoneId);
    setActionBusyId(`ms_${milestoneId}`);
    const res = await claimEventMilestoneOnline({
      eventId: selectedEvent.id,
      milestoneId,
      txId: makeClientTxId('ev_ms'),
      sid,
      clientNowMs: Date.now() + serverOffsetMs,
    });
    setActionBusyId(null);
    if (!res.ok) {
      if (res.restriction?.restricted) setRestrictionReason(res.restriction.reason);
      onToast(res.error || 'Unable to claim milestone.');
      return;
    }
    if (res.participant) setParticipant(res.participant);
    if (res.ledgerEntry) setLedgerHistory((prev) => [res.ledgerEntry!, ...prev]);
    const celebration: UnlockCelebrationInfo | undefined = ms
      ? {
          title: ms.title,
          subtitle: ms.isGrandReward
            ? '30-Day Winter Festival Grand Reward Unlocked!'
            : 'Winter Festival Progression Chest Unlocked!',
          icon: ms.reward.cosmeticIds?.[0] || 'gift',
          rarityLabel: ms.isGrandReward ? 'Grand Reward' : 'Seasonal Chest',
          rewardSummary: formatGrantSummary(ms.reward),
        }
      : undefined;
    onServerStateSynced(res, `Claimed ${ms?.title || 'Milestone'}!`, celebration);
  };

  const handleClaimWeeklyWin = async (wkIdx: 1 | 2 | 3 | 4) => {
    if (!uid) {
      onOpenLogin();
      return;
    }
    if (!isOnline) {
      onToast('Connect online to claim weekly winner prize.');
      return;
    }
    if (actionBusyId) return;
    setActionBusyId(`win_${wkIdx}`);
    const res = await claimEventWeeklyWinnerOnline({
      eventId: selectedEvent.id,
      weekIndex: wkIdx,
      txId: makeClientTxId('ev_win'),
      sid,
      clientNowMs: Date.now() + serverOffsetMs,
    });
    setActionBusyId(null);
    if (!res.ok) {
      if (res.restriction?.restricted) setRestrictionReason(res.restriction.reason);
      onToast(res.error || 'Could not claim weekly prize.');
      return;
    }
    if (res.participant) setParticipant(res.participant);
    if (res.winner) {
      setWeeklyWinners((prev) =>
        prev.map((w) => (w.weekIndex === wkIdx ? res.winner! : w)),
      );
    }
    if (res.ledgerEntry) setLedgerHistory((prev) => [res.ledgerEntry!, ...prev]);
    onServerStateSynced(
      res,
      `Claimed Week ${wkIdx} #1 Prize: +${WEEKLY_WINNER_BUDDY_COINS} Buddy Coins!`,
      {
        title: `Week ${wkIdx} Champion`,
        subtitle: `Awarded fixed ${WEEKLY_WINNER_BUDDY_COINS} Buddy Coins & Winter Champion Emblem!`,
        icon: 'badge_winter_champion',
        rarityLabel: 'Weekly #1',
        rewardSummary: `+${WEEKLY_WINNER_BUDDY_COINS} Buddy Coins · Winter Champion Emblem`,
      },
    );
  };

  const filteredMissions = useMemo(
    () =>
      selectedEvent.missions.filter(
        (m) => missionCategory === 'all' || m.category === missionCategory,
      ),
    [selectedEvent.missions, missionCategory],
  );

  const directoryEvents =
    directoryBucket === 'active'
      ? activeEvents
      : directoryBucket === 'upcoming'
        ? upcomingEvents
        : completedEvents;

  return (
    <div
      className={`winter-ev-root${animationsAllowed ? '' : ' winter-ev-no-anim'}`}
      data-testid="winter-events-root"
    >
      {animationsAllowed && (
        <div className="winter-ev-snow-layer" aria-hidden="true">
          {SNOWFLAKE_PARTICLES.map((p) => (
            <span
              key={p.id}
              className="winter-ev-flake"
              style={
                {
                  left: p.leftPct,
                  width: p.sizePx,
                  height: p.sizePx,
                  '--dur': p.durSec,
                  '--delay': p.delaySec,
                  '--drift': p.driftPx,
                } as React.CSSProperties
              }
            />
          ))}
        </div>
      )}

      <div className="winter-ev-content">
        {/* Event Directory Switcher */}
        <div className="winter-ev-glass-card" style={{ padding: '10px 12px' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {(
                [
                  { id: 'active', label: `Active (${activeEvents.length})` },
                  { id: 'upcoming', label: `Upcoming (${upcomingEvents.length})` },
                  { id: 'completed', label: `Completed (${completedEvents.length})` },
                ] as const
              ).map((b) => (
                <button
                  key={b.id}
                  type="button"
                  className={`winter-ev-subnav-btn${directoryBucket === b.id ? ' on' : ''}`}
                  onClick={() => {
                    setDirectoryBucket(b.id);
                    const pool =
                      b.id === 'active'
                        ? activeEvents
                        : b.id === 'upcoming'
                          ? upcomingEvents
                          : completedEvents;
                    if (pool[0]) setSelectedEventId(pool[0].id);
                  }}
                >
                  {b.label}
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {directoryEvents.length > 1 && (
                <select
                  aria-label="Select Event"
                  value={selectedEvent.id}
                  onChange={(e) => setSelectedEventId(e.target.value)}
                  style={{
                    padding: '6px 10px',
                    borderRadius: 10,
                    background: 'rgba(7,20,38,0.85)',
                    color: '#e0f2fe',
                    border: '1px solid rgba(186,230,253,0.3)',
                    fontSize: 12,
                  }}
                >
                  {directoryEvents.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.title}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                className="winter-ev-btn winter-ev-btn--ghost"
                disabled={loading || !uid || !isOnline}
                onClick={() => void loadOverview(selectedEvent.id)}
              >
                <RefreshCw size={13} className={loading ? 'li-spin' : ''} /> Sync
              </button>
            </div>
          </div>
          {directoryEvents.length === 0 && (
            <p style={{ margin: '8px 0 0', fontSize: 12, color: '#bae6fd' }}>
              No {directoryBucket} events in this category right now. Viewing{' '}
              <b>{selectedEvent.title}</b>.
            </p>
          )}
        </div>

        {/* Auth or Restriction Notice */}
        {!uid && (
          <div className="winter-ev-glass-card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Lock size={18} color="#7dd3fc" />
              <div>
                <strong style={{ fontSize: 13.5 }}>Sign in to earn persistent Event Points</strong>
                <div style={{ fontSize: 12, color: '#bae6fd' }}>
                  You can preview Winter Festival missions and quests offline, then sign in to verify progress and compete on the Weekly Leaderboard.
                </div>
              </div>
            </div>
            <button type="button" className="winter-ev-btn" onClick={onOpenLogin}>
              Sign In
            </button>
          </div>
        )}

        {restrictionReason && (
          <div className="winter-ev-glass-card" style={{ borderColor: 'rgba(251,113,133,0.65)', background: 'rgba(69,10,24,0.65)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#fecdd3', fontWeight: 700, fontSize: 13 }}>
              <ShieldAlert size={16} />
              <span>Temporary Safeguard Active: {restrictionReason}</span>
            </div>
          </div>
        )}

        {/* Winter Banner */}
        <WinterSceneBanner
          event={selectedEvent}
          serverNowMs={tickNowMs}
          activeWeekLabel={`${activeWeekObj.label} (${activeWeekObj.dayRangeLabel})`}
        />

        {/* Dual Point & Arena KPI Strip */}
        <div className="winter-ev-kpi-grid">
          <div className="winter-ev-glass-card">
            <div className="winter-ev-kpi-label">30-Day Overall Points</div>
            <div className="winter-ev-kpi-val" data-testid="winter-overall-points">
              {overallPoints.toLocaleString('en-US')} pts
            </div>
            <div className="winter-ev-kpi-hint">
              Next: {nextUnclaimedMilestone.pointsRequired.toLocaleString('en-US')} pts ({overallProgressPct}%)
            </div>
          </div>

          <div className="winter-ev-glass-card">
            <div className="winter-ev-kpi-label">{activeWeekObj.label} Competition Points</div>
            <div className="winter-ev-kpi-val" data-testid="winter-weekly-points">
              {currentWeekPoints.toLocaleString('en-US')} pts
            </div>
            <div className="winter-ev-kpi-hint">
              {myStandingRank ? `Current Rank: #${myStandingRank}` : 'Resets every 7 days (Wk 4: 9d)'}
            </div>
          </div>

          <div className="winter-ev-glass-card">
            <div className="winter-ev-kpi-label">Weekly #1 Champion Prize</div>
            <div className="winter-ev-kpi-val" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <BuddyCoinIcon size={20} />
              <span>{WEEKLY_WINNER_BUDDY_COINS} Buddy Coins</span>
            </div>
            <div className="winter-ev-kpi-hint">Fixed payout · 1 winner per week</div>
          </div>

          <div className="winter-ev-glass-card">
            <div className="winter-ev-kpi-label">Missions &amp; Quests Done</div>
            <div className="winter-ev-kpi-val">
              {Object.keys(participant?.claimedMissions || {}).length}/{selectedEvent.missions.length} ·{' '}
              {Object.keys(participant?.claimedQuestSteps || {}).length}/
              {selectedEvent.quests.reduce((a, q) => a + q.steps.length, 0)}
            </div>
            <div className="winter-ev-kpi-hint">Strict server-verified objectives</div>
          </div>
        </div>

        {/* Sub-Navigation */}
        <div className="winter-ev-subnav" role="tablist" aria-label="Event sections">
          {(
            [
              { id: 'overview', label: 'Overview', icon: Snowflake },
              { id: 'missions', label: 'Missions', icon: Award },
              { id: 'quests', label: 'Quest Chains', icon: Sparkles },
              { id: 'rewards', label: 'Rewards & History', icon: Gift },
              { id: 'arena', label: 'Weekly Leaderboard', icon: Trophy },
              { id: 'rules', label: 'Info & Rules', icon: Info },
              ...(isAdmin ? [{ id: 'admin' as const, label: 'Admin Studio', icon: ShieldCheck }] : []),
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={subTab === item.id}
                data-testid={`events-subtab-${item.id}`}
                className={`winter-ev-subnav-btn${subTab === item.id ? ' on' : ''}`}
                onClick={() => setSubTab(item.id)}
              >
                <Icon size={15} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* ==================== OVERVIEW ==================== */}
        {subTab === 'overview' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="winter-ev-castle-hero">
              <div className="winter-ev-artwork-box">
                <img src={frozenCastleImg} alt="Frozen Castle Grand Reward" />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span className="winter-ev-badge">
                    <Crown size={13} /> Grand Reward · {maxMilestonePoints.toLocaleString('en-US')} Event Points
                  </span>
                </div>
                <h3 style={{ margin: 0, font: '900 20px/1.15 var(--d)' }}>
                  Frozen Castle Citadel Grand Reward
                </h3>
                <p style={{ margin: 0, fontSize: 13, color: '#cfe9ff', lineHeight: 1.5 }}>
                  Earn Event Points across all 5 mission categories and multi-step Quest Chains to unlock frosted chests and claim the sovereign Frozen Castle Frame, Frozen Sovereign Badge, 25 Diamonds, $500K Sovereign Cash, and a 3-Day Pro Plan.
                </p>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 5 }}>
                    <span>30-Day Ladder Progress</span>
                    <b>
                      {overallPoints.toLocaleString('en-US')} / {maxMilestonePoints.toLocaleString('en-US')} pts ({overallProgressPct}%)
                    </b>
                  </div>
                  <div className="winter-ev-progress-track">
                    <div className="winter-ev-progress-fill" style={{ width: `${overallProgressPct}%` }} />
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button type="button" className="winter-ev-btn" onClick={() => setSubTab('missions')}>
                    Browse 15 Missions
                  </button>
                  <button type="button" className="winter-ev-btn winter-ev-btn--ghost" onClick={() => setSubTab('quests')}>
                    Open Quest Chains
                  </button>
                  <button type="button" className="winter-ev-btn winter-ev-btn--ghost" onClick={() => setSubTab('arena')}>
                    View Weekly Arena (10 BC)
                  </button>
                </div>
              </div>
            </div>

            <div className="winter-ev-grid-2">
              <div className="winter-ev-glass-card">
                <h4 style={{ margin: '0 0 8px', font: '800 15px/1.2 var(--d)' }}>
                  {activeWeekObj.label} Competition ({activeWeekObj.dayRangeLabel})
                </h4>
                <p style={{ margin: '0 0 10px', fontSize: 12.5, color: '#cfe9ff', lineHeight: 1.45 }}>
                  Weekly competition resets after Days 7, 14, and 21 (final round Days 22–30) while your 30-day overall Event Points keep accumulating toward the Frozen Castle.
                </p>
                {leaderboardRows.slice(0, 3).map((row, idx) => (
                  <div key={row.uid} className={`winter-ev-table-row${row.uid === uid ? ' is-me' : ''}`} style={{ marginBottom: 6 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <b style={{ width: 22 }}>#{idx + 1}</b>
                      <CountryFlag code={row.countryCode} />
                      <CosmeticName name={row.username} nameEffectId={row.cosNameFx} />
                    </div>
                    <b>{row.weeklyPoints.toLocaleString('en-US')} pts</b>
                  </div>
                ))}
                {leaderboardRows.length === 0 && (
                  <p style={{ margin: 0, fontSize: 12, color: '#93c5fd' }}>
                    Complete your first mission or quest step to take #1 on {activeWeekObj.label}!
                  </p>
                )}
              </div>

              <div className="winter-ev-glass-card">
                <h4 style={{ margin: '0 0 8px', font: '800 15px/1.2 var(--d)' }}>
                  Weekly Winners Hall of Fame
                </h4>
                {weeklyWinners.length === 0 ? (
                  <p style={{ margin: 0, fontSize: 12.5, color: '#bae6fd' }}>
                    Weekly champions are finalized automatically at the close of Weeks 1–4. Each #1 winner earns exactly {WEEKLY_WINNER_BUDDY_COINS} Buddy Coins.
                  </p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {weeklyWinners.map((w) => (
                      <div key={w.weekIndex} className="winter-ev-table-row">
                        <div style={{ fontSize: 12 }}>
                          <b>{w.weekLabel}</b>: {w.winnerUsername} ({w.winningPoints} pts)
                        </div>
                        <span className="winter-ev-badge">+{w.prizeBuddyCoins} BC</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ==================== MISSIONS ==================== */}
        {subTab === 'missions' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {MISSION_CATEGORY_LABELS.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  className={`winter-ev-subnav-btn${missionCategory === cat.id ? ' on' : ''}`}
                  onClick={() => setMissionCategory(cat.id)}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            <div className="winter-ev-grid-2">
              {filteredMissions.map((m) => {
                const claimedAt = participant?.claimedMissions?.[m.id];
                const evalRes = evaluateEventMetric(state, m.metric, tickNowMs);
                const pct = Math.min(100, Math.round((evalRes.current / Math.max(1, m.target)) * 100));
                const ready = evalRes.current >= m.target;
                const busy = actionBusyId === `m_${m.id}`;
                return (
                  <div key={m.id} className="winter-ev-glass-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                      <div>
                        <span className="winter-ev-badge" style={{ marginBottom: 6 }}>
                          {m.category.replace('_', ' ')} · {m.difficulty}
                        </span>
                        <h4 style={{ margin: '4px 0 2px', font: '800 15px/1.2 var(--d)' }}>{m.title}</h4>
                        <p style={{ margin: 0, fontSize: 12, color: '#cfe9ff', lineHeight: 1.45 }}>{m.description}</p>
                      </div>
                      <span className="winter-ev-badge" style={{ flexShrink: 0 }}>+{m.points} pts</span>
                    </div>

                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, marginBottom: 4 }}>
                        <span style={{ color: '#93c5fd' }}>{m.objectiveLabel}</span>
                        <b>{evalRes.displayValue} ({pct}%)</b>
                      </div>
                      <div className="winter-ev-progress-track">
                        <div className="winter-ev-progress-fill" style={{ width: `${pct}%` }} />
                      </div>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 'auto' }}>
                      <span style={{ fontSize: 11.5, color: '#bae6fd' }}>
                        {m.reward ? `Bonus: ${formatGrantSummary(m.reward)}` : 'Event Points'}
                      </span>
                      {claimedAt ? (
                        <button type="button" disabled className="winter-ev-btn winter-ev-btn--claimed">
                          <CheckCircle2 size={14} /> Claimed
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="winter-ev-btn"
                          disabled={busy || !ready || effectiveStatus !== 'active'}
                          onClick={() => void handleVerifyMission(m.id, m.title, m.points)}
                        >
                          {busy ? 'Verifying…' : ready ? 'Verify & Claim' : 'In Progress'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ==================== QUESTS ==================== */}
        {subTab === 'quests' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {selectedEvent.quests.map((q) => {
              const sortedSteps = [...q.steps].sort((a, b) => a.order - b.order);
              const completedSteps = sortedSteps.filter(
                (s) => Boolean(participant?.claimedQuestSteps?.[`${q.id}__${s.stepId}`]),
              ).length;
              return (
                <div key={q.id} className="winter-ev-glass-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
                    <div>
                      <span className="winter-ev-badge">{q.difficulty} Quest Chain</span>
                      <h3 style={{ margin: '6px 0 3px', font: '900 17px/1.2 var(--d)' }}>{q.title}</h3>
                      <p style={{ margin: 0, fontSize: 12.5, color: '#cfe9ff' }}>{q.description}</p>
                    </div>
                    <span className="winter-ev-badge">
                      {completedSteps} / {sortedSteps.length} Steps Verified
                    </span>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {sortedSteps.map((step, idx) => {
                      const claimKey = `${q.id}__${step.stepId}`;
                      const claimedAt = participant?.claimedQuestSteps?.[claimKey];
                      const prevDone =
                        idx === 0 ||
                        Boolean(
                          participant?.claimedQuestSteps?.[
                            `${q.id}__${sortedSteps[idx - 1].stepId}`
                          ],
                        );
                      const evalRes = evaluateEventMetric(state, step.metric, tickNowMs);
                      const ready = prevDone && evalRes.current >= step.target;
                      const busy = actionBusyId === `q_${q.id}_${step.stepId}`;
                      return (
                        <div key={step.stepId} className="winter-ev-table-row" style={{ flexWrap: 'wrap' }}>
                          <div style={{ flex: '1 1 260px' }}>
                            <div style={{ fontSize: 13, fontWeight: 800 }}>
                              Step {step.order}: {step.title} (+{step.points} pts)
                            </div>
                            <div style={{ fontSize: 11.5, color: '#cfe9ff', marginTop: 2 }}>
                              {step.description} · Progress: <b>{evalRes.displayValue}</b>
                            </div>
                            {step.reward && (
                              <div style={{ fontSize: 11, color: '#7dd3fc', marginTop: 2 }}>
                                Bonus: {formatGrantSummary(step.reward)}
                              </div>
                            )}
                          </div>
                          {claimedAt ? (
                            <button type="button" disabled className="winter-ev-btn winter-ev-btn--claimed">
                              <CheckCircle2 size={14} /> Verified
                            </button>
                          ) : !prevDone ? (
                            <button type="button" disabled className="winter-ev-btn winter-ev-btn--ghost">
                              <Lock size={13} /> Complete Step {step.order - 1}
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="winter-ev-btn"
                              disabled={busy || !ready || effectiveStatus !== 'active'}
                              onClick={() => void handleVerifyQuestStep(q.id, step.stepId, step.title, step.points)}
                            >
                              {busy ? 'Verifying…' : ready ? 'Verify Step' : 'In Progress'}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* ==================== REWARDS & HISTORY ==================== */}
        {subTab === 'rewards' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="winter-ev-grid-2">
              {selectedEvent.milestones.map((ms) => {
                const claimed = Boolean(participant?.claimedMilestones?.[ms.id]);
                const unlocked = overallPoints >= ms.pointsRequired;
                const busy = actionBusyId === `ms_${ms.id}`;
                const artSrc = ms.visualAsset === 'frozen_castle' ? frozenCastleImg : rewardChestImg;
                return (
                  <div
                    key={ms.id}
                    className="winter-ev-glass-card"
                    style={{
                      display: 'flex',
                      gap: 12,
                      alignItems: 'center',
                      borderColor: ms.isGrandReward ? 'rgba(224,242,254,0.58)' : undefined,
                    }}
                  >
                    <div className="winter-ev-artwork-box" style={{ width: 82, flexShrink: 0 }}>
                      <img src={artSrc} alt={ms.title} />
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, alignItems: 'center' }}>
                        <span className="winter-ev-badge">{ms.pointsRequired.toLocaleString('en-US')} pts</span>
                        {ms.isGrandReward && <span className="winter-ev-badge">Grand Reward</span>}
                      </div>
                      <h4 style={{ margin: '6px 0 3px', font: '800 14.5px/1.2 var(--d)' }}>{ms.title}</h4>
                      <p style={{ margin: '0 0 6px', fontSize: 11.5, color: '#cfe9ff', lineHeight: 1.4 }}>
                        {formatGrantSummary(ms.reward)}
                      </p>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {claimed ? (
                          <button type="button" disabled className="winter-ev-btn winter-ev-btn--claimed">
                            <CheckCircle2 size={13} /> Claimed
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="winter-ev-btn"
                            disabled={busy || !unlocked || effectiveStatus !== 'active'}
                            onClick={() => void handleClaimMilestone(ms.id)}
                          >
                            {busy ? 'Claiming…' : unlocked ? 'Claim Reward' : `Need ${ms.pointsRequired - overallPoints} pts`}
                          </button>
                        )}
                        {(ms.reward.cosmeticIds || []).map((cid) => {
                          const slot = getSlotForCosmetic(cid);
                          const owned = state.cos?.includes(cid);
                          if (!slot || !owned) return null;
                          const def = COSMETIC_BY_ID.get(cid);
                          return (
                            <button
                              key={cid}
                              type="button"
                              className="winter-ev-btn winter-ev-btn--ghost"
                              onClick={() => onEquipCosmetic(slot, cid)}
                            >
                              Equip {def?.name || cid}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="winter-ev-glass-card">
              <h4 style={{ margin: '0 0 8px', font: '800 15px/1.2 var(--d)' }}>
                Verified Point &amp; Reward Claim History ({ledgerHistory.length})
              </h4>
              {ledgerHistory.length === 0 ? (
                <p style={{ margin: 0, fontSize: 12, color: '#bae6fd' }}>
                  No claims recorded in this event ledger yet. Complete missions, quest steps, or milestones to log server-verified payouts.
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {ledgerHistory.map((entry) => (
                    <div key={entry.txId} className="winter-ev-table-row">
                      <div>
                        <div style={{ fontSize: 12.5, fontWeight: 800 }}>
                          {entry.title}{' '}
                          {entry.overallPointsDelta > 0 && (
                            <span style={{ color: '#7dd3fc' }}>+{entry.overallPointsDelta} pts</span>
                          )}
                        </div>
                        <div style={{ fontSize: 11, color: '#bae6fd' }}>
                          {entry.cashGranted > 0 && `+$${entry.cashGranted.toLocaleString('en-US')} `}
                          {entry.diamondsGranted > 0 && `+${entry.diamondsGranted} Diamonds `}
                          {entry.buddyCoinsGranted > 0 && `+${entry.buddyCoinsGranted} Buddy Coins `}
                          {entry.subscriptionGranted && `· ${entry.subscriptionGranted} `}
                          · {new Date(entry.createdAtMs).toUTCString()}
                        </div>
                      </div>
                      <span className="winter-ev-badge">{entry.sourceType.replace('_', ' ')}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ==================== WEEKLY ARENA ==================== */}
        {subTab === 'arena' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="winter-ev-glass-card">
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 10 }}>
                <div>
                  <h3 style={{ margin: 0, font: '900 16px/1.2 var(--d)' }}>
                    Weekly Competition Arena · Fixed {WEEKLY_WINNER_BUDDY_COINS} Buddy Coins
                  </h3>
                  <p style={{ margin: '3px 0 0', fontSize: 12, color: '#cfe9ff' }}>
                    Tie-breaker order: Highest Weekly Points → Earliest Timestamp Reaching Score → Deterministic UID.
                  </p>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {weekBounds.map((w) => (
                    <button
                      key={w.weekIndex}
                      type="button"
                      className={`winter-ev-subnav-btn${selectedWeek === w.weekIndex ? ' on' : ''}`}
                      onClick={() => setSelectedWeek(w.weekIndex)}
                    >
                      {w.label} ({w.dayRangeLabel})
                    </button>
                  ))}
                </div>
              </div>

              {weeklyWinners
                .filter((w) => w.weekIndex === selectedWeek)
                .map((w) => (
                  <div
                    key={w.weekIndex}
                    className="winter-ev-table-row"
                    style={{ marginBottom: 10, borderColor: 'rgba(110,231,183,0.5)', background: 'rgba(6,78,59,0.4)' }}
                  >
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 800 }}>
                        🏆 {w.weekLabel} Champion: {w.winnerUsername} ({w.winningPoints} pts)
                      </div>
                      <div style={{ fontSize: 11.5, color: '#d1fae5' }}>
                        Reward: Exact {w.prizeBuddyCoins} Buddy Coins
                        {w.tieBreakApplied ? ' · Decided via earliest-score tie-breaker' : ''}
                      </div>
                    </div>
                    {w.winnerUid === uid && !w.claimedAtMs ? (
                      <button
                        type="button"
                        className="winter-ev-btn"
                        disabled={actionBusyId === `win_${w.weekIndex}`}
                        onClick={() => void handleClaimWeeklyWin(w.weekIndex)}
                      >
                        <BuddyCoinIcon size={15} /> Claim {WEEKLY_WINNER_BUDDY_COINS} Buddy Coins
                      </button>
                    ) : (
                      <span className="winter-ev-badge">
                        {w.claimedAtMs ? '10 BC Claimed' : '10 BC Awarded'}
                      </span>
                    )}
                  </div>
                ))}

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {leaderboardRows.map((row, idx) => (
                  <div
                    key={row.uid}
                    className={`winter-ev-table-row${row.uid === uid ? ' is-me' : ''}${row.cosLbAnim ? ` lb-fx lb-fx--${row.cosLbAnim}` : ''}`}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                      <strong style={{ width: 28, textAlign: 'center', fontVariantNumeric: 'tabular-nums' }}>
                        #{idx + 1}
                      </strong>
                      <CosmeticAvatar
                        uid={row.uid}
                        username={row.username}
                        countryCode={row.countryCode}
                        frameId={row.cosFrame}
                        size="sm"
                      />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <CosmeticName name={row.username} nameEffectId={row.cosNameFx} />
                          {row.cosBadge && <CosmeticBadgeChip badgeId={row.cosBadge} />}
                        </div>
                        <div style={{ fontSize: 11, color: '#bae6fd' }}>
                          <CountryFlag code={row.countryCode} /> {row.countryName} · Overall: {row.overallPoints.toLocaleString('en-US')} pts
                        </div>
                      </div>
                    </div>
                    <div style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                      <div style={{ fontWeight: 900, fontSize: 14 }}>{row.weeklyPoints.toLocaleString('en-US')} pts</div>
                      {row.reachedWeeklyAtMs > 0 && (
                        <div style={{ fontSize: 10.5, color: '#93c5fd' }}>
                          {new Date(row.reachedWeeklyAtMs).toISOString().slice(5, 16).replace('T', ' ')} UTC
                        </div>
                      )}
                    </div>
                  </div>
                ))}
                {leaderboardRows.length === 0 && (
                  <p style={{ margin: 0, fontSize: 12.5, color: '#bae6fd' }}>
                    No competitors logged in Week {selectedWeek} yet.
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ==================== RULES ==================== */}
        {subTab === 'rules' && (
          <div className="winter-ev-glass-card">
            <h3 style={{ margin: '0 0 10px', font: '900 17px/1.2 var(--d)' }}>
              Official Event Rules &amp; Economy Integrity
            </h3>
            <ul style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13, color: '#dbeafe', lineHeight: 1.5 }}>
              {selectedEvent.rulesSummary.map((rule, idx) => (
                <li key={idx}>{rule}</li>
              ))}
              <li>
                <b>Weekly Rewards &amp; Currencies:</b> Weekly competition winners receive an immutable fixed reward of{' '}
                <b>{WEEKLY_WINNER_BUDDY_COINS} Buddy Coins</b> regardless of participant count. All Sovereign Cash,{' '}
                <GemDiamondIcon size={12} style={{ display: 'inline' }} /> Diamonds,{' '}
                <CashCoinIcon size={12} style={{ display: 'inline' }} /> Coins, and non-permanent Subscription Charter grants are verified server-side.
              </li>
              <li>
                <b>Fair Play &amp; Anti-Cheat:</b> Tampering with device clocks, submitting fabricated scores, or attempting duplicate claim exploits logs an audit incident and triggers an automatic 30-minute temporary restriction. Network retries sharing the same transaction ID are safely deduplicated.
              </li>
            </ul>
            <div style={{ marginTop: 12, display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#93c5fd' }}>
              <Clock size={14} />
              <span>Authoritative Server UTC Time: {new Date(tickNowMs).toUTCString()}</span>
            </div>
          </div>
        )}

        {/* ==================== ADMIN ==================== */}
        {subTab === 'admin' && isAdmin && (
          <EventAdminPanel
            selectedEvent={selectedEvent}
            onEventUpdated={(updated) => {
              setActiveEvents((prev) =>
                prev.some((e) => e.id === updated.id)
                  ? prev.map((e) => (e.id === updated.id ? updated : e))
                  : [updated, ...prev],
              );
              setSelectedEventId(updated.id);
              void loadOverview(updated.id);
            }}
            onToast={onToast}
          />
        )}
      </div>
    </div>
  );
};
