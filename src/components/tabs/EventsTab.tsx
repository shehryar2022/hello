import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import frozenCastleImg from '../../assets/images/winter_frozen_castle_1796664671969.jpg';
import {
  acceptEventMissionOnline,
  claimEventMilestoneOnline,
  claimEventWeeklyWinnerOnline,
  fetchEventHistoryOnline,
  fetchEventLeaderboardOnline,
  fetchEventsOverviewOnline,
  openEventCrateOnline,
  useEventItemOnline,
  verifyEventMissionOnline,
  verifyEventQuestStepOnline,
  type EventMutationResponse,
} from '../../firebase/api';
import { COSMETIC_BY_ID } from '../../game/cosmetics';
import {
  ADAPTIVE_DAILY_MAX_POINTS,
  ADAPTIVE_QUEST_CHAIN_TOTAL_POINTS,
  analyzePlayerProgression,
  buildAdaptiveQuestChains,
  buildDailyAdaptiveMissions,
  evaluateAdaptiveMetric,
  getKarachiEventDayKey,
  LOCKABLE_ADAPTIVE_METRICS,
  type AdaptiveDifficultyTier,
  type AdaptiveMissionDef,
  type AdaptiveQuestDef,
  type PlayerProgressionAnalysis,
} from '../../game/eventAdaptive';
import {
  EVENT_CRATES,
  EVENT_CRATES_BY_ID,
  getEligibleSevenDaySubscriptionOptions,
  type EligibleSevenDaySubscriptionOption,
  type EventCrateDef,
  type EventCrateId,
} from '../../game/eventCrates';
import {
  createDefaultWinterFestivalConfig,
  DEFAULT_WINTER_START_MS,
  formatEventCountdown,
  getActiveEventWeekIndex,
  getEventWeekBounds,
  getWeeklyTop3RewardForRank,
  MAX_EVENT_MILESTONE_POINTS,
  resolveEffectiveEventStatus,
  WEEKLY_RANK2_DIAMONDS,
  WEEKLY_RANK3_SOVEREIGN_COINS,
  WEEKLY_WINNER_BUDDY_COINS,
  type EventConfig,
  type EventLeaderboardRow,
  type EventMissionCategory,
  type EventParticipantState,
  type EventPointLedgerEntry,
  type EventRewardGrant,
  type EventWeeklyWinnerRecord,
  type WeeklyTop3Placement,
} from '../../game/events';
import {
  isEventMilestonePermanentlyClaimed,
  type PermanentRewardClaimRecord,
} from '../../game/rewardIdentity';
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
  Package,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Snowflake,
  Sparkles,
  Trophy,
} from '../GameIcons';
import { Crate3DModal } from '../events/Crate3DModal';
import { Crate3DVisual } from '../events/Crate3DVisual';
import { EventAdminPanel } from '../events/EventAdminPanel';
import { EventInventoryPanel } from '../events/EventInventoryPanel';
import { SubscriptionChoiceModal } from '../events/SubscriptionChoiceModal';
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
  serverTimeVerified?: boolean;
  claimedCanonicalKeys?: readonly string[];
  permanentClaimHistory?: readonly PermanentRewardClaimRecord[];
  onClaimHistorySynced?: (
    keys?: string[],
    record?: PermanentRewardClaimRecord | null,
    bulkRecords?: PermanentRewardClaimRecord[],
  ) => void;
  onServerTimeSync?: (serverNowMs: number) => void;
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

const TIER_ORDER_MAP: Record<AdaptiveDifficultyTier, 1 | 2 | 3 | 4 | 5 | 6> = {
  Beginner: 1,
  Intermediate: 2,
  Advanced: 3,
  Expert: 4,
  Elite: 5,
  'Trillion-tier': 6,
};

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
  if (grant.crateId) {
    const crate = EVENT_CRATES_BY_ID.get(grant.crateId);
    if (crate) parts.push(`${crate.name} (${crate.rarity})`);
  }
  if (grant.requiresSubscriptionChoice) {
    parts.push('Choose ONE 7-Day Subscription (Ultimate Plan or Weekly Mega Queue)');
  }
  if (grant.cash) parts.push(`+$${grant.cash.toLocaleString('en-US')}`);
  if (grant.diamonds) parts.push(`+${grant.diamonds} Diamonds`);
  if (grant.buddyCoins) parts.push(`+${grant.buddyCoins} Buddy Coins`);
  if (grant.subscriptionTier) {
    parts.push(
      grant.subscriptionTier === 'monthly'
        ? 'Ultimate Plan (7 Days)'
        : grant.subscriptionTier === 'weekly'
          ? 'Pro Plan'
          : 'Basic Plan',
    );
  }
  if (grant.queueSubscriptionTier) {
    parts.push(
      grant.queueSubscriptionTier === 'q_7d' ? 'Weekly Mega Queue (7 Days)' : 'Express Queue Pass',
    );
  }
  if (grant.cosmeticIds?.length) {
    parts.push(grant.cosmeticIds.map((id) => COSMETIC_BY_ID.get(id)?.name || id).join(' + '));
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
  serverTimeVerified = false,
  claimedCanonicalKeys,
  permanentClaimHistory,
  onClaimHistorySynced,
  onServerTimeSync,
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
  const serverSyncedRef = useRef<boolean>(Boolean(serverTimeVerified));

  useEffect(() => {
    if (serverTimeVerified) {
      serverSyncedRef.current = true;
      const now = Date.now();
      setServerAnchor({ serverMs: now + serverOffsetMs, perfMs: now });
    }
  }, [serverTimeVerified, serverOffsetMs]);

  const syncAnchorFromServer = useCallback(
    (srvMs?: number) => {
      if (typeof srvMs === 'number' && srvMs > 0 && Number.isFinite(srvMs)) {
        serverSyncedRef.current = true;
        setServerAnchor({ serverMs: srvMs, perfMs: Date.now() });
        setTickNowMs(srvMs);
        onServerTimeSync?.(srvMs);
      }
    },
    [onServerTimeSync],
  );

  const getCalibratedClientNowMs = useCallback((): number | undefined => {
    if (!serverSyncedRef.current && !serverTimeVerified) {
      return undefined;
    }
    return Math.floor(serverAnchor.serverMs + (Date.now() - serverAnchor.perfMs));
  }, [serverAnchor, serverTimeVerified]);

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
  const [totalLeaderboardParticipants, setTotalLeaderboardParticipants] = useState<number>(0);
  const [myStandingRank, setMyStandingRank] = useState<number | null>(null);
  const [myStandingRow, setMyStandingRow] = useState<EventLeaderboardRow | null>(null);
  const [activeWeekStandingRank, setActiveWeekStandingRank] = useState<number | null>(null);
  const [activeWeekTotalParticipants, setActiveWeekTotalParticipants] = useState<number>(0);
  const [ledgerHistory, setLedgerHistory] = useState<EventPointLedgerEntry[]>([]);
  const [overviewClaimedKeys, setOverviewClaimedKeys] = useState<string[]>([]);
  const [overviewClaimHistory, setOverviewClaimHistory] = useState<PermanentRewardClaimRecord[]>([]);
  const [restrictionReason, setRestrictionReason] = useState<string>('');
  const lastAutoSyncAtRef = useRef<number>(0);

  const [serverAdaptive, setServerAdaptive] = useState<{
    analysis: PlayerProgressionAnalysis;
    dayKey: string;
    missions: AdaptiveMissionDef[];
    quests: AdaptiveQuestDef[];
  } | null>(null);
  const [eligibleSubs, setEligibleSubs] = useState<EligibleSevenDaySubscriptionOption[]>(() =>
    getEligibleSevenDaySubscriptionOptions(),
  );
  const [inspectCrate, setInspectCrate] = useState<EventCrateDef | null>(null);
  const [subChoiceModalMilestoneId, setSubChoiceModalMilestoneId] = useState<string | null>(null);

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

  // Local reactive adaptive computation (used offline & updated with server authoritative snapshot when online)
  const localAdaptive = useMemo(() => {
    const dayKey = getKarachiEventDayKey(tickNowMs);
    const daily = buildDailyAdaptiveMissions({
      state,
      nowMs: tickNowMs,
      dayKey,
      lockedMissions: participant?.acceptedMissions || {},
      claimedMissionsCount: Object.keys(participant?.claimedMissions || {}).length,
      claimedQuestStepsCount: Object.keys(participant?.claimedQuestSteps || {}).length,
    });
    const quests = buildAdaptiveQuestChains(state, tickNowMs, participant?.acceptedMissions || {});
    return {
      analysis: daily.analysis,
      dayKey: daily.dayKey,
      missions: daily.missions,
      quests,
    };
  }, [state, tickNowMs, participant]);

  const currentAnalysis: PlayerProgressionAnalysis = useMemo(
    () => analyzePlayerProgression(state, { nowMs: tickNowMs }),
    [state, tickNowMs],
  );

  const adaptiveMissions = useMemo(() => {
    if (serverAdaptive && serverAdaptive.dayKey === getKarachiEventDayKey(tickNowMs)) {
      return serverAdaptive.missions;
    }
    return localAdaptive.missions;
  }, [serverAdaptive, localAdaptive, tickNowMs]);

  const adaptiveQuests = useMemo(
    () => (serverAdaptive?.quests?.length ? serverAdaptive.quests : localAdaptive.quests),
    [serverAdaptive, localAdaptive],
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
      lastAutoSyncAtRef.current = Date.now();
      syncAnchorFromServer(res.serverNowMs);
      setIsAdmin(Boolean(res.isAdmin));
      if (res.activeEvents) setActiveEvents(res.activeEvents);
      if (res.upcomingEvents) setUpcomingEvents(res.upcomingEvents);
      if (res.completedEvents) setCompletedEvents(res.completedEvents);
      if (res.draftEvents) setDraftEvents(res.draftEvents);
      if (res.selectedEventId) setSelectedEventId(res.selectedEventId);
      if (res.participant !== undefined) setParticipant(res.participant || null);
      if (res.weeklyWinners) setWeeklyWinners(res.weeklyWinners);
      if (res.activeWeekIndex) setSelectedWeek(res.activeWeekIndex);
      if (res.leaderboardRows) setLeaderboardRows(res.leaderboardRows);
      if (res.totalParticipants !== undefined) {
        setTotalLeaderboardParticipants(res.totalParticipants);
        setActiveWeekTotalParticipants(res.totalParticipants);
      }
      if (res.myStandingRank !== undefined) {
        setMyStandingRank(res.myStandingRank ?? null);
        setActiveWeekStandingRank(res.myStandingRank ?? null);
      }
      if (res.myStanding !== undefined) setMyStandingRow(res.myStanding ?? null);
      if (res.adaptive) setServerAdaptive(res.adaptive);
      if (res.eligibleSubscriptions?.length) setEligibleSubs(res.eligibleSubscriptions);
      if (res.claimedCanonicalKeys) setOverviewClaimedKeys(res.claimedCanonicalKeys);
      if (res.permanentClaimHistory) setOverviewClaimHistory(res.permanentClaimHistory);
      if (res.claimedCanonicalKeys?.length || res.permanentClaimHistory?.length) {
        onClaimHistorySynced?.(res.claimedCanonicalKeys, undefined, res.permanentClaimHistory);
      }
      setRestrictionReason(res.restriction?.restricted ? res.restriction.reason : '');
    },
    [uid, isOnline, selectedEventId, onClaimHistorySynced, onToast, syncAnchorFromServer],
  );

  const loadLeaderboard = useCallback(
    async (eventId: string, wk: 1 | 2 | 3 | 4) => {
      if (!uid || !isOnline) return;
      const res = await fetchEventLeaderboardOnline(eventId, wk);
      if (!res.ok) return;
      lastAutoSyncAtRef.current = Date.now();
      if (res.rows) setLeaderboardRows(res.rows);
      const total = res.totalParticipants ?? res.rows?.length ?? 0;
      setTotalLeaderboardParticipants(total);
      if (res.weeklyWinners) setWeeklyWinners(res.weeklyWinners);
      setMyStandingRank(res.myStandingRank ?? null);
      setMyStandingRow(res.myStanding ?? null);
      if (wk === (res.activeWeekIndex ?? activeWeekIndex)) {
        setActiveWeekStandingRank(res.myStandingRank ?? null);
        setActiveWeekTotalParticipants(total);
      }
    },
    [uid, isOnline, activeWeekIndex],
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
    if (!uid || !isOnline) return;
    const handleForegroundSync = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastAutoSyncAtRef.current < 15_000) return;
      lastAutoSyncAtRef.current = now;
      void loadOverview(selectedEvent.id);
      void loadLeaderboard(selectedEvent.id, selectedWeek);
    };
    window.addEventListener('focus', handleForegroundSync);
    document.addEventListener('visibilitychange', handleForegroundSync);
    return () => {
      window.removeEventListener('focus', handleForegroundSync);
      document.removeEventListener('visibilitychange', handleForegroundSync);
    };
  }, [uid, isOnline, selectedEvent.id, selectedWeek, loadOverview, loadLeaderboard]);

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
    selectedEvent.milestones[selectedEvent.milestones.length - 1]?.pointsRequired ||
    MAX_EVENT_MILESTONE_POINTS;
  const overallProgressPct = Math.min(100, Math.round((overallPoints / maxMilestonePoints) * 100));

  const mergedClaimedCanonicalKeys = useMemo(() => {
    const set = new Set<string>(claimedCanonicalKeys || []);
    for (const k of overviewClaimedKeys) set.add(k);
    return set;
  }, [claimedCanonicalKeys, overviewClaimedKeys]);

  const mergedPermanentEventHistory = useMemo(() => {
    const map = new Map<string, PermanentRewardClaimRecord>();
    for (const r of [...(permanentClaimHistory || []), ...overviewClaimHistory]) {
      if (r.source !== 'events') continue;
      const dk = r.repeatable ? `${r.canonicalRewardKey}__${r.txId}` : r.canonicalRewardKey;
      const existing = map.get(dk);
      if (!existing || (existing.reconciledFromLegacy && !r.reconciledFromLegacy)) {
        map.set(dk, r);
      }
    }
    return Array.from(map.values()).sort((a, b) => (b.claimedAtMs || 0) - (a.claimedAtMs || 0));
  }, [permanentClaimHistory, overviewClaimHistory]);

  const availableMilestones = useMemo(
    () =>
      selectedEvent.milestones.filter(
        (m) => !isEventMilestonePermanentlyClaimed(m, mergedClaimedCanonicalKeys, participant),
      ),
    [selectedEvent.milestones, mergedClaimedCanonicalKeys, participant],
  );
  const claimedMilestonesCount = selectedEvent.milestones.length - availableMilestones.length;

  const nextUnclaimedMilestone = useMemo(
    () =>
      availableMilestones[0] ||
      selectedEvent.milestones[selectedEvent.milestones.length - 1],
    [availableMilestones, selectedEvent.milestones],
  );

  const unopenedCrateTotal = useMemo(
    () =>
      EVENT_CRATES.reduce(
        (sum, c) => sum + Math.max(participant?.crates?.[c.id] || 0, state.eventCrates?.[c.id] || 0),
        0,
      ),
    [participant, state.eventCrates],
  );

  const claimableMilestoneCount = useMemo(
    () => availableMilestones.filter((m) => overallPoints >= m.pointsRequired).length,
    [availableMilestones, overallPoints],
  );

  const handleAcceptMission = async (params: {
    missionId?: string;
    questId?: string;
    stepId?: string;
    title: string;
  }) => {
    if (!uid) {
      onOpenLogin();
      return;
    }
    if (!isOnline) {
      onToast('Connect online to lock this objective baseline.');
      return;
    }
    const busyKey = params.missionId
      ? `acc_m_${params.missionId}`
      : `acc_q_${params.questId}_${params.stepId}`;
    if (actionBusyId) return;
    setActionBusyId(busyKey);
    const calibratedNow = getCalibratedClientNowMs();
    const res = await acceptEventMissionOnline({
      eventId: selectedEvent.id,
      ...(params.missionId ? { missionId: params.missionId } : {}),
      ...(params.questId ? { questId: params.questId } : {}),
      ...(params.stepId ? { stepId: params.stepId } : {}),
      ...(calibratedNow !== undefined ? { clientNowMs: calibratedNow } : {}),
    });
    setActionBusyId(null);
    syncAnchorFromServer(res.serverNowMs);
    if (!res.ok) {
      if (res.restriction?.restricted) setRestrictionReason(res.restriction.reason);
      onToast(res.error || 'Could not accept mission.');
      return;
    }
    if (res.participant) setParticipant(res.participant);
    onToast(`Accepted & locked: ${params.title}. Progress tracked from your locked baseline!`);
  };

  const applyStandingsFromMutation = (res: EventMutationResponse) => {
    const mutatedWeek = res.weekIndex ?? res.activeWeekIndex ?? activeWeekIndex;
    if (res.myStandingRank !== undefined) {
      setActiveWeekStandingRank(res.myStandingRank ?? null);
    }
    if (res.totalParticipants !== undefined) {
      setActiveWeekTotalParticipants(res.totalParticipants);
    }
    if (selectedWeek === mutatedWeek) {
      if (res.leaderboardRows) setLeaderboardRows(res.leaderboardRows);
      if (res.totalParticipants !== undefined) setTotalLeaderboardParticipants(res.totalParticipants);
      if (res.myStandingRank !== undefined) setMyStandingRank(res.myStandingRank ?? null);
      if (res.myStanding !== undefined) setMyStandingRow(res.myStanding ?? null);
    }
  };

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
    const calibratedNow = getCalibratedClientNowMs();
    const res = await verifyEventMissionOnline({
      eventId: selectedEvent.id,
      missionId,
      weekIndex: activeWeekIndex,
      txId: makeClientTxId('ev_mis'),
      sid,
      ...(calibratedNow !== undefined ? { clientNowMs: calibratedNow } : {}),
    });
    setActionBusyId(null);
    syncAnchorFromServer(res.serverNowMs);
    if (!res.ok) {
      if (res.restriction?.restricted) setRestrictionReason(res.restriction.reason);
      if (res.code === 'EXPIRED_WEEK_CLAIM' || res.code === 'EXPIRED_WEEK_MISSION') {
        void loadOverview(selectedEvent.id);
      }
      onToast(res.error || 'Could not verify mission.');
      return;
    }
    if (res.participant) setParticipant(res.participant);
    if (res.ledgerEntry) setLedgerHistory((prev) => [res.ledgerEntry!, ...prev]);
    applyStandingsFromMutation(res);
    const rankSuffix = res.myStandingRank ? ` · Week ${activeWeekIndex} Rank #${res.myStandingRank}` : '';
    const awardedPts = res.ledgerEntry?.overallPointsDelta ?? points;
    onServerStateSynced(
      res,
      `Mission verified: ${title} (+${awardedPts.toLocaleString('en-US')} pts${rankSuffix})!`,
    );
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
    const calibratedNow = getCalibratedClientNowMs();
    const res = await verifyEventQuestStepOnline({
      eventId: selectedEvent.id,
      questId,
      stepId,
      weekIndex: activeWeekIndex,
      txId: makeClientTxId('ev_qst'),
      sid,
      ...(calibratedNow !== undefined ? { clientNowMs: calibratedNow } : {}),
    });
    setActionBusyId(null);
    syncAnchorFromServer(res.serverNowMs);
    if (!res.ok) {
      if (res.restriction?.restricted) setRestrictionReason(res.restriction.reason);
      if (res.code === 'EXPIRED_WEEK_CLAIM' || res.code === 'EXPIRED_WEEK_MISSION') {
        void loadOverview(selectedEvent.id);
      }
      onToast(res.error || 'Quest step objective not yet met.');
      return;
    }
    if (res.participant) setParticipant(res.participant);
    if (res.ledgerEntry) setLedgerHistory((prev) => [res.ledgerEntry!, ...prev]);
    applyStandingsFromMutation(res);
    const rankSuffix = res.myStandingRank ? ` · Week ${activeWeekIndex} Rank #${res.myStandingRank}` : '';
    const awardedPts = res.ledgerEntry?.overallPointsDelta ?? points;
    onServerStateSynced(
      res,
      `Quest step verified: ${stepTitle} (+${awardedPts.toLocaleString('en-US')} pts${rankSuffix})!`,
    );
    void loadLeaderboard(selectedEvent.id, selectedWeek);
  };

  const handleClaimMilestone = async (milestoneId: string, subscriptionChoice?: string) => {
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
    const needsSub = Boolean(ms?.requiresSubscriptionChoice || ms?.reward?.requiresSubscriptionChoice);
    if (needsSub && !subscriptionChoice) {
      setSubChoiceModalMilestoneId(milestoneId);
      return;
    }

    setActionBusyId(`ms_${milestoneId}`);
    const calibratedNow = getCalibratedClientNowMs();
    const res = await claimEventMilestoneOnline({
      eventId: selectedEvent.id,
      milestoneId,
      ...(subscriptionChoice ? { subscriptionChoice } : {}),
      txId: makeClientTxId('ev_ms'),
      sid,
      ...(calibratedNow !== undefined ? { clientNowMs: calibratedNow } : {}),
    });
    setActionBusyId(null);
    syncAnchorFromServer(res.serverNowMs);
    if (!res.ok) {
      if (res.restriction?.restricted) setRestrictionReason(res.restriction.reason);
      if (res.code === 'ALREADY_CLAIMED') {
        void loadOverview(selectedEvent.id);
      }
      onToast(res.error || 'Unable to claim milestone.');
      return;
    }
    setSubChoiceModalMilestoneId(null);
    if (res.participant) setParticipant(res.participant);
    if (res.ledgerEntry) setLedgerHistory((prev) => [res.ledgerEntry!, ...prev]);
    if (res.claimedCanonicalKeys?.length) {
      setOverviewClaimedKeys((prev) => Array.from(new Set([...prev, ...res.claimedCanonicalKeys!])));
    }
    if (res.claimRecord) {
      setOverviewClaimHistory((prev) => [res.claimRecord!, ...prev.filter((r) => r.txId !== res.claimRecord!.txId)]);
    }

    const grantedCrate = res.grantedCrateId ? EVENT_CRATES_BY_ID.get(res.grantedCrateId) : undefined;
    const celebration: UnlockCelebrationInfo | undefined = ms
      ? {
          title: grantedCrate ? `${grantedCrate.name} Unlocked!` : ms.title,
          subtitle: res.subscriptionClaim
            ? `${res.subscriptionClaim.title} activated for exactly 7 Days!`
            : grantedCrate
              ? `${grantedCrate.rarity} Crate added to your Event Vault — open it now!`
              : 'Milestone Reward Unlocked!',
          icon: ms.reward.cosmeticIds?.[0] || 'gift',
          rarityLabel: res.subscriptionClaim ? '7-Day Subscription' : grantedCrate?.rarity || 'Milestone',
          rewardSummary: res.subscriptionClaim
            ? `${res.subscriptionClaim.title} · Active 7 Days`
            : formatGrantSummary(ms.reward),
        }
      : undefined;
    onServerStateSynced(
      res,
      res.subscriptionClaim
        ? `Activated 7-day ${res.subscriptionClaim.title}!`
        : grantedCrate
          ? `Claimed ${grantedCrate.name}! Open it in your Vault or inspect odds now.`
          : `Claimed ${ms?.title || 'Milestone'}!`,
      celebration,
    );
    if (grantedCrate) {
      setInspectCrate(grantedCrate);
    }
  };

  const handleOpenCrate = async (crateId: EventCrateId): Promise<EventMutationResponse | null> => {
    if (!uid) {
      onOpenLogin();
      return null;
    }
    if (!isOnline) {
      onToast('Connect online to open server-verified crates.');
      return null;
    }
    if (actionBusyId) return null;
    setActionBusyId(`crate_${crateId}`);
    const calibratedNow = getCalibratedClientNowMs();
    const res = await openEventCrateOnline({
      eventId: selectedEvent.id,
      crateId,
      txId: makeClientTxId('ev_crate'),
      sid,
      ...(calibratedNow !== undefined ? { clientNowMs: calibratedNow } : {}),
    });
    setActionBusyId(null);
    syncAnchorFromServer(res.serverNowMs);
    if (!res.ok) {
      if (res.restriction?.restricted) setRestrictionReason(res.restriction.reason);
      onToast(res.error || 'Could not open crate.');
      return res;
    }
    if (res.participant) setParticipant(res.participant);
    if (res.ledgerEntry) setLedgerHistory((prev) => [res.ledgerEntry!, ...prev]);
    if (res.claimRecord) {
      setOverviewClaimHistory((prev) => [res.claimRecord!, ...prev.filter((r) => r.txId !== res.claimRecord!.txId)]);
    }
    onServerStateSynced(res, `Opened ${res.crate?.name || crateId}: ${res.drop?.label || 'Reward'}!`);
    return res;
  };

  const handleUseEventItem = async (itemId: string) => {
    if (!uid) {
      onOpenLogin();
      return;
    }
    if (!isOnline) {
      onToast('Connect online to activate event inventory items.');
      return;
    }
    if (actionBusyId) return;
    setActionBusyId(`use_${itemId}`);
    const calibratedNow = getCalibratedClientNowMs();
    const res = await useEventItemOnline({
      eventId: selectedEvent.id,
      itemId,
      txId: makeClientTxId('ev_use'),
      sid,
      ...(calibratedNow !== undefined ? { clientNowMs: calibratedNow } : {}),
    });
    setActionBusyId(null);
    syncAnchorFromServer(res.serverNowMs);
    if (!res.ok) {
      if (res.restriction?.restricted) setRestrictionReason(res.restriction.reason);
      onToast(res.error || 'Cannot use this item right now.');
      return;
    }
    if (res.participant) setParticipant(res.participant);
    onServerStateSynced(res, res.effectSummary || 'Activated event inventory item!');
  };

  const handleClaimWeeklyWin = async (wkIdx: 1 | 2 | 3 | 4) => {
    if (!uid) {
      onOpenLogin();
      return;
    }
    if (!isOnline) {
      onToast('Connect online to sync your Buddy Coin Week reward.');
      return;
    }
    if (actionBusyId) return;
    setActionBusyId(`win_${wkIdx}`);
    const calibratedNow = getCalibratedClientNowMs();
    const res = await claimEventWeeklyWinnerOnline({
      eventId: selectedEvent.id,
      weekIndex: wkIdx,
      txId: makeClientTxId('ev_win'),
      sid,
      ...(calibratedNow !== undefined ? { clientNowMs: calibratedNow } : {}),
    });
    setActionBusyId(null);
    syncAnchorFromServer(res.serverNowMs);
    if (!res.ok) {
      if (res.restriction?.restricted) setRestrictionReason(res.restriction.reason);
      onToast(res.error || 'Could not sync weekly reward.');
      return;
    }
    if (res.participant) setParticipant(res.participant);
    if (res.winner) {
      setWeeklyWinners((prev) =>
        prev.some((w) => w.weekIndex === wkIdx)
          ? prev.map((w) => (w.weekIndex === wkIdx ? res.winner! : w))
          : [...prev, res.winner!],
      );
    }
    if (res.ledgerEntry) setLedgerHistory((prev) => [res.ledgerEntry!, ...prev]);
    const awardedRank = res.awardedRank || 1;
    const rewardLabel =
      res.rewardLabel ||
      getWeeklyTop3RewardForRank(awardedRank)?.label ||
      `${WEEKLY_WINNER_BUDDY_COINS} Buddy Coins`;
    onServerStateSynced(
      res,
      `Synced Week ${wkIdx} Rank #${awardedRank} Reward: +${rewardLabel}!`,
      {
        title: `Week ${wkIdx} · Rank #${awardedRank}`,
        subtitle:
          awardedRank === 1
            ? `Awarded exact ${WEEKLY_WINNER_BUDDY_COINS} Buddy Coins & Winter Champion Emblem!`
            : `Delivered exact ${rewardLabel} to your account!`,
        icon: awardedRank === 1 ? 'badge_winter_champion' : awardedRank === 2 ? 'gem' : 'coin',
        rarityLabel: `Buddy Coin Week #${awardedRank}`,
        rewardSummary:
          awardedRank === 1
            ? `+${rewardLabel} · Winter Champion Emblem`
            : `+${rewardLabel}`,
      },
    );
  };

  const filteredAdaptiveMissions = useMemo(
    () => adaptiveMissions.filter((m) => missionCategory === 'all' || m.category === missionCategory),
    [adaptiveMissions, missionCategory],
  );

  const directoryEvents =
    directoryBucket === 'active'
      ? activeEvents
      : directoryBucket === 'upcoming'
        ? upcomingEvents
        : completedEvents;

  const nextCrateDef = nextUnclaimedMilestone?.crateId
    ? EVENT_CRATES_BY_ID.get(nextUnclaimedMilestone.crateId)
    : EVENT_CRATES[EVENT_CRATES.length - 1];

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
              <span className="winter-ev-badge" data-testid="adaptive-tier-badge">
                Tier: {currentAnalysis.tier}
              </span>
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
              No {directoryBucket} events in this category right now. Viewing <b>{selectedEvent.title}</b>.
            </p>
          )}
        </div>

        {/* Auth or Restriction Notice */}
        {!uid && (
          <div className="winter-ev-glass-card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Lock size={18} color="#7dd3fc" />
              <div>
                <strong style={{ fontSize: 13.5 }}>Sign in to earn persistent Event Points &amp; Open 3D Crates</strong>
                <div style={{ fontSize: 12, color: '#bae6fd' }}>
                  Preview your adaptive {currentAnalysis.tier} missions offline, then sign in to verify progress, open the 10 tier crates, and compete on the Weekly Leaderboard.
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
            <div className="winter-ev-kpi-label">Cumulative Event Points</div>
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
            <div className="winter-ev-kpi-hint" data-testid="winter-weekly-rank-hint">
              {activeWeekStandingRank
                ? `Verified Rank: #${activeWeekStandingRank}${activeWeekTotalParticipants > 0 ? ` of ${Math.max(activeWeekTotalParticipants, activeWeekStandingRank)}` : ''}`
                : 'Auto-enters leaderboard on 1st claim'}
            </div>
          </div>

          <div className="winter-ev-glass-card">
            <div className="winter-ev-kpi-label">Buddy Coin Week Top 3</div>
            <div className="winter-ev-kpi-val" style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <BuddyCoinIcon size={20} />
              <span>{WEEKLY_WINNER_BUDDY_COINS} BC</span>
              <span style={{ fontSize: 12, color: '#93c5fd', fontWeight: 700 }}>
                · {WEEKLY_RANK2_DIAMONDS}💎 · 500k
              </span>
            </div>
            <div className="winter-ev-kpi-hint">Top 3 weekly rewards · Auto-distributed</div>
          </div>

          <div className="winter-ev-glass-card">
            <div className="winter-ev-kpi-label">Crates Ready &amp; Tier</div>
            <div className="winter-ev-kpi-val">
              {unopenedCrateTotal} Ready · {currentAnalysis.tier}
            </div>
            <div className="winter-ev-kpi-hint">
              {claimableMilestoneCount > 0
                ? `${claimableMilestoneCount} milestone(s) ready to claim`
                : '10 Crates (500–40k) + 50k Sub Choice'}
            </div>
          </div>
        </div>

        {/* Sub-Navigation */}
        <div className="winter-ev-subnav" role="tablist" aria-label="Event sections">
          {(
            [
              { id: 'overview', label: 'Overview', icon: Snowflake },
              { id: 'missions', label: 'Adaptive Missions', icon: Award },
              { id: 'quests', label: 'Quest Chains', icon: Sparkles },
              {
                id: 'rewards',
                label:
                  unopenedCrateTotal + claimableMilestoneCount > 0
                    ? `Crates & Vault (${unopenedCrateTotal + claimableMilestoneCount})`
                    : 'Crates & Vault',
                icon: Gift,
              },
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
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                {nextCrateDef && !nextUnclaimedMilestone?.requiresSubscriptionChoice ? (
                  <Crate3DVisual crate={nextCrateDef} size="lg" stage="sealed" />
                ) : (
                  <div className="winter-ev-artwork-box">
                    <img src={frozenCastleImg} alt="50,000-Point 7-Day Subscription Final Reward" />
                  </div>
                )}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span className="winter-ev-badge">
                    <Crown size={13} /> Final Milestone · 50,000 Event Points
                  </span>
                  <span className="winter-ev-badge">
                    10 Crate Tiers + 7-Day Plan Choice
                  </span>
                </div>
                <h3 style={{ margin: 0, font: '900 20px/1.15 var(--d)' }}>
                  50,000-Point Crate Ladder &amp; 7-Day Plan Finale
                </h3>
                <p style={{ margin: 0, fontSize: 13, color: '#cfe9ff', lineHeight: 1.5 }}>
                  Complete your challenging adaptive <b>{currentAnalysis.tier}</b> missions ({ADAPTIVE_DAILY_MAX_POINTS.toLocaleString('en-US')} pts/day) and 4 adaptive quest chains ({ADAPTIVE_QUEST_CHAIN_TOTAL_POINTS.toLocaleString('en-US')} pts total) — Event PTS only, zero Bonus PTS — to unlock all <b>10 distinct 3D Crates</b> from 500 to 40,000 points, then choose ONE genuine 7-day subscription (<b>Ultimate Plan</b> or <b>Weekly Mega Queue</b>) at 50,000 points.
                </p>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 5 }}>
                    <span>Cumulative Ladder Progress (500 → 50,000 pts)</span>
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
                    Open {currentAnalysis.tier} Missions
                  </button>
                  <button type="button" className="winter-ev-btn winter-ev-btn--ghost" onClick={() => setSubTab('rewards')}>
                    Inspect 10 Crates &amp; Vault
                  </button>
                  <button type="button" className="winter-ev-btn winter-ev-btn--ghost" onClick={() => setSubTab('arena')}>
                    Buddy Coin Week Podium
                  </button>
                </div>
              </div>
            </div>

            {/* Player Progression Analysis Strip */}
            <div className="winter-ev-glass-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 6 }}>
                <strong style={{ fontSize: 14 }}>Adaptive Difficulty Analysis · {currentAnalysis.tier}</strong>
                <span className="winter-ev-badge">{currentAnalysis.summaryLabel}</span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8, fontSize: 12, color: '#cfe9ff' }}>
                <div>Level: <b>{currentAnalysis.level}</b></div>
                <div>Real GDP: <b>${Math.round(currentAnalysis.realGdp).toLocaleString('en-US')}</b></div>
                <div>Buildings: <b>{currentAnalysis.totalBuildings}</b> (+{currentAnalysis.totalUpgradeLevels} lvls)</div>
                <div>Net Income: <b>${Math.round(currentAnalysis.netPerSec).toLocaleString('en-US')}/s</b></div>
                <div>Employment: <b>{Math.round(currentAnalysis.employmentRate)}%</b></div>
                <div>Capacity: <b>{Math.round(currentAnalysis.productionCapacityMW)} MW</b></div>
              </div>
            </div>

            <div className="winter-ev-grid-2">
              <div className="winter-ev-glass-card">
                <h4 style={{ margin: '0 0 8px', font: '800 15px/1.2 var(--d)' }}>
                  Buddy Coin Week · {activeWeekObj.label} ({activeWeekObj.dayRangeLabel})
                </h4>
                <p style={{ margin: '0 0 10px', fontSize: 12.5, color: '#cfe9ff', lineHeight: 1.45 }}>
                  Top 3 weekly scorers win fixed prizes: #1 earns {WEEKLY_WINNER_BUDDY_COINS} Buddy Coins, #2 earns {WEEKLY_RANK2_DIAMONDS} Diamonds, #3 earns {WEEKLY_RANK3_SOVEREIGN_COINS.toLocaleString('en-US')} Sovereign Coins. Rank #4+ earn cumulative Event Points only.
                </p>
                {leaderboardRows.slice(0, 3).map((row, idx) => (
                  <div key={row.uid} className={`winter-ev-table-row${row.uid === uid ? ' is-me' : ''}`} style={{ marginBottom: 6 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                      <b style={{ width: 22 }}>#{idx + 1}</b>
                      <CountryFlag code={row.countryCode} />
                      <CosmeticName name={row.username} nameEffectId={row.cosNameFx} />
                    </div>
                    <b>{row.weeklyPoints.toLocaleString('en-US')} pts</b>
                  </div>
                ))}
                {leaderboardRows.length === 0 && (
                  <p style={{ margin: 0, fontSize: 12, color: '#93c5fd' }}>
                    Complete your first mission or quest step to enter the {activeWeekObj.label} podium!
                  </p>
                )}
              </div>

              <div className="winter-ev-glass-card">
                <h4 style={{ margin: '0 0 8px', font: '800 15px/1.2 var(--d)' }}>
                  Weekly Top 3 Hall of Fame
                </h4>
                {weeklyWinners.length === 0 ? (
                  <p style={{ margin: 0, fontSize: 12.5, color: '#bae6fd' }}>
                    Top 3 weekly standings finalize and distribute rewards automatically when each week closes (#1: {WEEKLY_WINNER_BUDDY_COINS} BC, #2: {WEEKLY_RANK2_DIAMONDS} Diamonds, #3: 500k Sovereign Coins).
                  </p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {weeklyWinners.map((w) => (
                      <div key={w.weekIndex} className="winter-ev-table-row">
                        <div style={{ fontSize: 12, minWidth: 0 }}>
                          <b>{w.weekLabel}</b>: #1 {w.winnerUsername} ({w.winningPoints.toLocaleString('en-US')} pts)
                          {w.placements && w.placements.length > 1 && (
                            <div style={{ fontSize: 11, color: '#bae6fd', marginTop: 2 }}>
                              {w.placements.slice(1).map((p) => `#${p.rank} ${p.username}`).join(' · ')}
                            </div>
                          )}
                        </div>
                        <span className="winter-ev-badge">
                          {w.distributionStatus === 'completed'
                            ? 'Top 3 Delivered'
                            : w.distributionStatus === 'partial'
                              ? 'Partial Sync'
                              : `+${w.prizeBuddyCoins} BC`}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ==================== ADAPTIVE MISSIONS ==================== */}
        {subTab === 'missions' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="winter-ev-glass-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div>
                  <div style={{ fontWeight: 900, fontSize: 15 }}>
                    Daily Adaptive Missions · {currentAnalysis.tier} Tier
                  </div>
                  <div style={{ fontSize: 12, color: '#bae6fd', marginTop: 2 }}>
                    Day {getKarachiEventDayKey(tickNowMs)} · Up to {ADAPTIVE_DAILY_MAX_POINTS.toLocaleString('en-US')} pts/day tailored to Level {currentAnalysis.level}, ${Math.round(currentAnalysis.realGdp).toLocaleString('en-US')} GDP &amp; {currentAnalysis.totalBuildings} buildings.
                  </div>
                </div>
                <span className="winter-ev-badge">PTS Only · Lockable Baselines</span>
              </div>
            </div>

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
              {filteredAdaptiveMissions.map((m) => {
                const claimedAt = participant?.claimedMissions?.[m.id];
                const locked = participant?.acceptedMissions?.[m.id];
                const metric = locked?.metric || m.metric;
                const isLockable = LOCKABLE_ADAPTIVE_METRICS.has(metric);
                const needsAccept = isLockable && !locked && !claimedAt;
                const evalRes = evaluateAdaptiveMetric({
                  state,
                  metric,
                  tierOrder: TIER_ORDER_MAP[locked?.tier || m.tier] || currentAnalysis.tierOrder,
                  baselineValue: locked?.baselineValue ?? m.baselineSnapshot ?? 0,
                  nowMs: tickNowMs,
                });
                const target = locked?.target || m.target;
                const displayPoints = locked ? Math.min(locked.points, m.points) : m.points;
                const pct = Math.min(100, Math.round((evalRes.current / Math.max(1, target)) * 100));
                const ready = !needsAccept && evalRes.current >= target;
                const busyVerify = actionBusyId === `m_${m.id}`;
                const busyAccept = actionBusyId === `acc_m_${m.id}`;
                const isCurrencyTarget = metric === 'net_income_scaled' || metric === 'real_gdp_scaled';

                return (
                  <div key={m.id} className="winter-ev-glass-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                      <div>
                        <span className="winter-ev-badge" style={{ marginBottom: 6 }}>
                          {m.category.replace('_', ' ')} · {locked?.tier || m.tier}
                        </span>
                        <h4 style={{ margin: '4px 0 2px', font: '800 15px/1.2 var(--d)' }}>{m.title}</h4>
                        <p style={{ margin: 0, fontSize: 12, color: '#cfe9ff', lineHeight: 1.45 }}>{m.description}</p>
                      </div>
                      <span className="winter-ev-badge" style={{ flexShrink: 0 }}>
                        +{displayPoints.toLocaleString('en-US')} pts
                      </span>
                    </div>

                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, marginBottom: 4 }}>
                        <span style={{ color: '#93c5fd' }}>{locked?.objectiveLabel || m.objectiveLabel}</span>
                        <b>
                          {needsAccept
                            ? `Locked Target: ${isCurrencyTarget ? `$${target.toLocaleString('en-US')}` : `+${target.toLocaleString('en-US')}`}`
                            : `${evalRes.displayValue} / ${target.toLocaleString('en-US')} (${pct}%)`}
                        </b>
                      </div>
                      <div className="winter-ev-progress-track">
                        <div className="winter-ev-progress-fill" style={{ width: `${needsAccept ? 0 : pct}%` }} />
                      </div>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 'auto' }}>
                      <span style={{ fontSize: 11.5, color: '#bae6fd' }}>
                        Verified Event PTS Only
                      </span>
                      {claimedAt ? (
                        <button type="button" disabled className="winter-ev-btn winter-ev-btn--claimed">
                          <CheckCircle2 size={14} /> Claimed
                        </button>
                      ) : needsAccept ? (
                        <button
                          type="button"
                          className="winter-ev-btn"
                          data-testid={`accept-mission-${m.id}`}
                          disabled={busyAccept || effectiveStatus !== 'active'}
                          onClick={() => void handleAcceptMission({ missionId: m.id, title: m.title })}
                        >
                          {busyAccept ? 'Locking…' : 'Accept & Lock'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="winter-ev-btn"
                          data-testid={`verify-mission-${m.id}`}
                          disabled={busyVerify || !ready || effectiveStatus !== 'active'}
                          onClick={() => void handleVerifyMission(m.id, m.title, displayPoints)}
                        >
                          {busyVerify ? 'Verifying…' : ready ? 'Verify & Claim' : 'In Progress'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ==================== ADAPTIVE QUEST CHAINS ==================== */}
        {subTab === 'quests' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="winter-ev-glass-card">
              <strong style={{ fontSize: 14.5 }}>
                Adaptive Event Quest Chains · {ADAPTIVE_QUEST_CHAIN_TOTAL_POINTS.toLocaleString('en-US')} Total Points
              </strong>
              <div style={{ fontSize: 12, color: '#bae6fd', marginTop: 2 }}>
                4 challenging multi-step progression chains scaled to your {currentAnalysis.tier} economy (Event PTS only). Start &amp; lock objectives when ready so targets stay fixed once accepted.
              </div>
            </div>

            {adaptiveQuests.map((q) => {
              const sortedSteps = [...q.steps].sort((a, b) => a.order - b.order);
              const completedSteps = sortedSteps.filter((s) =>
                Boolean(participant?.claimedQuestSteps?.[`${q.id}__${s.stepId}`]),
              ).length;
              return (
                <div key={q.id} className="winter-ev-glass-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
                    <div>
                      <span className="winter-ev-badge">{q.difficulty} Adaptive Chain</span>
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
                        Boolean(participant?.claimedQuestSteps?.[`${q.id}__${sortedSteps[idx - 1].stepId}`]);
                      const locked = participant?.acceptedMissions?.[claimKey];
                      const metric = locked?.metric || step.metric;
                      const isLockable = LOCKABLE_ADAPTIVE_METRICS.has(metric);
                      const needsAccept = prevDone && !claimedAt && isLockable && !locked;
                      const evalRes = evaluateAdaptiveMetric({
                        state,
                        metric,
                        tierOrder: TIER_ORDER_MAP[locked?.tier || q.difficulty] || currentAnalysis.tierOrder,
                        baselineValue: locked?.baselineValue ?? 0,
                        nowMs: tickNowMs,
                      });
                      const target = locked?.target || step.target;
                      const displayPoints = locked ? Math.min(locked.points, step.points) : step.points;
                      const ready = prevDone && !needsAccept && evalRes.current >= target;
                      const busyVerify = actionBusyId === `q_${q.id}_${step.stepId}`;
                      const busyAccept = actionBusyId === `acc_q_${q.id}_${step.stepId}`;
                      const isCurrencyTarget = metric === 'net_income_scaled' || metric === 'real_gdp_scaled';
                      return (
                        <div key={step.stepId} className="winter-ev-table-row" style={{ flexWrap: 'wrap' }}>
                          <div style={{ flex: '1 1 260px' }}>
                            <div style={{ fontSize: 13, fontWeight: 800 }}>
                              Step {step.order}: {step.title} (+{displayPoints.toLocaleString('en-US')} pts)
                            </div>
                            <div style={{ fontSize: 11.5, color: '#cfe9ff', marginTop: 2 }}>
                              {step.description} ·{' '}
                              {needsAccept ? (
                                <b>
                                  Target: {isCurrencyTarget ? `$${target.toLocaleString('en-US')}` : `+${target.toLocaleString('en-US')}`} (Lock to begin)
                                </b>
                              ) : (
                                <>
                                  Progress: <b>{evalRes.displayValue} / {target.toLocaleString('en-US')}</b>
                                </>
                              )}
                            </div>
                          </div>
                          {claimedAt ? (
                            <button type="button" disabled className="winter-ev-btn winter-ev-btn--claimed">
                              <CheckCircle2 size={14} /> Verified
                            </button>
                          ) : !prevDone ? (
                            <button type="button" disabled className="winter-ev-btn winter-ev-btn--ghost">
                              <Lock size={13} /> Complete Step {step.order - 1}
                            </button>
                          ) : needsAccept ? (
                            <button
                              type="button"
                              className="winter-ev-btn"
                              data-testid={`accept-quest-${q.id}-${step.stepId}`}
                              disabled={busyAccept || effectiveStatus !== 'active'}
                              onClick={() =>
                                void handleAcceptMission({
                                  questId: q.id,
                                  stepId: step.stepId,
                                  title: `${q.title}: ${step.title}`,
                                })
                              }
                            >
                              {busyAccept ? 'Locking…' : 'Start & Lock'}
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="winter-ev-btn"
                              data-testid={`verify-quest-${q.id}-${step.stepId}`}
                              disabled={busyVerify || !ready || effectiveStatus !== 'active'}
                              onClick={() =>
                                void handleVerifyQuestStep(
                                  q.id,
                                  step.stepId,
                                  step.title,
                                  displayPoints,
                                )
                              }
                            >
                              {busyVerify ? 'Verifying…' : ready ? 'Verify Step' : 'In Progress'}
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

        {/* ==================== 10 CRATES, 50K SUBSCRIPTION, VAULT & HISTORY ==================== */}
        {subTab === 'rewards' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="winter-ev-glass-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 6 }}>
                <strong style={{ fontSize: 15 }}>
                  Available Event Milestones ({availableMilestones.length} remaining · {claimedMilestonesCount}/{selectedEvent.milestones.length} Permanently Claimed)
                </strong>
                <b>
                  {overallPoints.toLocaleString('en-US')} / {maxMilestonePoints.toLocaleString('en-US')} pts ({overallProgressPct}%)
                </b>
              </div>
              <div className="winter-ev-progress-track">
                <div className="winter-ev-progress-fill" style={{ width: `${overallProgressPct}%` }} />
              </div>
              <div style={{ fontSize: 11.5, color: '#bae6fd', marginTop: 6 }}>
                Claimed one-time rewards disappear permanently from available milestones and move to Verified Claim History below. Unopened crates stay in your Vault.
              </div>
            </div>

            {availableMilestones.length === 0 ? (
              <div className="winter-ev-glass-card" data-testid="event-milestones-all-claimed">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#d1fae5', fontWeight: 800, fontSize: 13.5 }}>
                  <CheckCircle2 size={16} />
                  <span>
                    All one-time rewards in this milestone set have already been permanently claimed and recorded in your Claim History below.
                  </span>
                </div>
              </div>
            ) : (
              <div className="winter-ev-grid-2">
                {availableMilestones.map((ms) => {
                  const unlocked = overallPoints >= ms.pointsRequired;
                  const busy = actionBusyId === `ms_${ms.id}`;
                  const crateDef = ms.crateId ? EVENT_CRATES_BY_ID.get(ms.crateId) : undefined;
                  const ownedCrateQty = crateDef
                    ? Math.max(participant?.crates?.[crateDef.id] || 0, state.eventCrates?.[crateDef.id] || 0)
                    : 0;
                  const isSubMilestone = Boolean(
                    ms.requiresSubscriptionChoice || ms.reward?.requiresSubscriptionChoice,
                  );

                  return (
                    <div
                      key={ms.id}
                      className="crate3d-tier-card"
                      data-testid={`milestone-card-${ms.pointsRequired}`}
                      style={
                        ms.isGrandReward
                          ? { gridColumn: '1 / -1', borderColor: 'rgba(224,242,254,0.65)' }
                          : undefined
                      }
                    >
                      {crateDef ? (
                        <Crate3DVisual crate={crateDef} size="sm" stage="sealed" />
                      ) : (
                        <div className="winter-ev-artwork-box" style={{ width: 76, flexShrink: 0 }}>
                          <img src={frozenCastleImg} alt={ms.title} />
                        </div>
                      )}

                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                          <span className="winter-ev-badge">{ms.pointsRequired.toLocaleString('en-US')} pts</span>
                          {crateDef && <span className="winter-ev-badge">{crateDef.rarity} · {crateDef.shortTheme}</span>}
                          {isSubMilestone && <span className="winter-ev-badge">7-Day Plan Finale</span>}
                        </div>

                        <h4 style={{ margin: '6px 0 3px', font: '800 14.5px/1.2 var(--d)' }}>{ms.title}</h4>
                        <p style={{ margin: '0 0 8px', fontSize: 11.5, color: '#cfe9ff', lineHeight: 1.4 }}>
                          {ms.description}
                        </p>

                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {crateDef && (
                            <button
                              type="button"
                              className="winter-ev-btn winter-ev-btn--ghost"
                              data-testid={`inspect-crate-${crateDef.id}`}
                              onClick={() => setInspectCrate(crateDef)}
                            >
                              {ownedCrateQty > 0 ? `Open 3D (×${ownedCrateQty})` : 'View Odds'}
                            </button>
                          )}

                          <button
                            type="button"
                            className="winter-ev-btn"
                            data-testid={`claim-milestone-${ms.pointsRequired}`}
                            disabled={busy || !unlocked || effectiveStatus !== 'active'}
                            onClick={() => void handleClaimMilestone(ms.id)}
                          >
                            {busy
                              ? 'Claiming…'
                              : unlocked
                                ? isSubMilestone
                                  ? 'Choose 7-Day Subscription'
                                  : `Claim ${crateDef?.name || 'Reward'}`
                                : `Need ${(ms.pointsRequired - overallPoints).toLocaleString('en-US')} pts`}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Crate Vault & Functional Consumable Inventory */}
            <EventInventoryPanel
              state={state}
              participant={participant}
              busyId={actionBusyId}
              isActiveEvent={effectiveStatus === 'active'}
              onInspectOrOpenCrate={(c) => setInspectCrate(c)}
              onUseItem={(itemId) => void handleUseEventItem(itemId)}
            />

            {/* Permanent Event Claim History & Ledger */}
            <div className="winter-ev-glass-card" data-testid="event-permanent-claim-history">
              <h4 style={{ margin: '0 0 8px', font: '800 15px/1.2 var(--d)' }}>
                <Package size={15} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6 }} />
                Permanent Event Claim History ({Math.max(ledgerHistory.length, mergedPermanentEventHistory.length)})
              </h4>
              {ledgerHistory.length === 0 && mergedPermanentEventHistory.length === 0 ? (
                <p style={{ margin: 0, fontSize: 12, color: '#bae6fd' }}>
                  No claims recorded in this event ledger yet. Complete missions, quest steps, crates, or milestones to log server-verified payouts.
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
                          · ID: {entry.sourceId} · Event: {entry.eventId} · {new Date(entry.createdAtMs).toUTCString()} · Tx: {entry.txId}
                        </div>
                      </div>
                      <span className="winter-ev-badge">{entry.sourceType.replace('_', ' ')}</span>
                    </div>
                  ))}
                  {mergedPermanentEventHistory
                    .filter((rec) => !ledgerHistory.some((l) => l.txId === rec.txId))
                    .map((rec) => (
                      <div key={`${rec.canonicalRewardKey}-${rec.txId}`} className="winter-ev-table-row">
                        <div>
                          <div style={{ fontSize: 12.5, fontWeight: 800 }}>
                            {rec.rewardSummary}
                          </div>
                          <div style={{ fontSize: 11, color: '#bae6fd' }}>
                            ID: {rec.rewardId}
                            {rec.eventId ? ` · Event: ${rec.eventId}` : ''}
                            {` · ${rec.rewardType} (${rec.rewardQuantity})`}
                            {` · ${rec.claimedAtMs > 0 ? new Date(rec.claimedAtMs).toUTCString() : 'Legacy Record'}`}
                            {` · Tx: ${rec.txId}`}
                          </div>
                        </div>
                        <span className="winter-ev-badge">{rec.category.replace(/_/g, ' ')}</span>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ==================== BUDDY COIN WEEK ARENA & 3D PODIUM ==================== */}
        {subTab === 'arena' && (() => {
          const selectedBound =
            weekBounds.find((b) => b.weekIndex === selectedWeek) || weekBounds[0];
          const selectedWinnerRec = weeklyWinners.find(
            (w) => w.weekIndex === selectedWeek,
          );
          const isFinalized = Boolean(selectedWinnerRec);
          const hasEnded = Boolean(selectedBound && tickNowMs >= selectedBound.endAtMs);
          const isActiveRound = Boolean(
            selectedBound &&
              tickNowMs >= selectedBound.startAtMs &&
              tickNowMs < selectedBound.endAtMs &&
              !isFinalized,
          );
          const countdownText = selectedBound
            ? isFinalized
              ? 'Finalized'
              : hasEnded
                ? 'Closing Round'
                : tickNowMs < selectedBound.startAtMs
                  ? `Starts in ${formatEventCountdown(selectedBound.startAtMs - tickNowMs)}`
                  : `${formatEventCountdown(selectedBound.endAtMs - tickNowMs)} left`
            : '';

          const podiumSlots: Array<{
            rank: 1 | 2 | 3;
            placement: WeeklyTop3Placement | null;
            liveRow: EventLeaderboardRow | null;
          }> = ([1, 2, 3] as const).map((r) => {
            const finalizedSlot =
              selectedWinnerRec?.placements?.find((p) => p.rank === r) ||
              (r === 1 && selectedWinnerRec
                ? {
                    rank: 1 as const,
                    uid: selectedWinnerRec.winnerUid,
                    username: selectedWinnerRec.winnerUsername,
                    countryCode: selectedWinnerRec.winnerCountryCode,
                    countryName: selectedWinnerRec.winnerCountryName,
                    weeklyPoints: selectedWinnerRec.winningPoints,
                    reachedAtMs: selectedWinnerRec.reachedAtMs,
                    rewardKind: 'buddy_coins' as const,
                    rewardAmount: WEEKLY_WINNER_BUDDY_COINS,
                    rewardLabel: `${WEEKLY_WINNER_BUDDY_COINS} Buddy Coins`,
                    deliveryStatus: (selectedWinnerRec.claimedAtMs
                      ? 'delivered'
                      : 'pending') as WeeklyTop3Placement['deliveryStatus'],
                  }
                : null);
            const liveRow =
              !selectedWinnerRec && leaderboardRows[r - 1]?.weeklyPoints > 0
                ? leaderboardRows[r - 1]
                : null;
            return { rank: r, placement: finalizedSlot, liveRow };
          });

          const myFinalPlacement =
            uid && selectedWinnerRec?.placements
              ? selectedWinnerRec.placements.find((p) => p.uid === uid) || null
              : uid && selectedWinnerRec?.winnerUid === uid
                ? podiumSlots[0].placement
                : null;

          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="winter-ev-glass-card">
                <div className="bcw-arena-head">
                  <div style={{ minWidth: 0, flex: '1 1 280px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span className="winter-ev-badge">
                        <BuddyCoinIcon size={13} /> Buddy Coin Week
                      </span>
                      <span
                        className={`bcw-status-pill bcw-status-pill--${
                          isFinalized
                            ? selectedWinnerRec?.distributionStatus || 'completed'
                            : 'live'
                        }`}
                      >
                        {isFinalized
                          ? selectedWinnerRec?.distributionStatus === 'completed'
                            ? 'Top 3 Rewards Delivered'
                            : selectedWinnerRec?.distributionStatus === 'partial'
                              ? 'Partial Delivery'
                              : 'Pending Delivery'
                          : isActiveRound
                            ? 'Live Competition'
                            : hasEnded
                              ? 'Awaiting Finalization'
                              : 'Upcoming Round'}
                      </span>
                    </div>
                    <h3 style={{ margin: '6px 0 2px', font: '900 18px/1.2 var(--d)' }}>
                      {selectedBound?.label} ({selectedBound?.dayRangeLabel}) · Top 3 Podium
                    </h3>
                    <p style={{ margin: 0, fontSize: 12, color: '#cfe9ff', lineHeight: 1.45 }}>
                      Deterministic ranking: Highest Weekly Points → Earliest Timestamp → UID.
                      Rewards auto-distribute when each week ends.
                    </p>
                    <div className="bcw-arena-meta">
                      <span className="winter-ev-badge" style={{ fontVariantNumeric: 'tabular-nums' }}>
                        <Clock size={12} /> {countdownText}
                      </span>
                      <span className="winter-ev-badge">
                        Participants: {Math.max(totalLeaderboardParticipants, leaderboardRows.length)}
                      </span>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {weekBounds.map((w) => (
                      <button
                        key={w.weekIndex}
                        type="button"
                        data-testid={`weekly-tab-${w.weekIndex}`}
                        className={`winter-ev-subnav-btn${selectedWeek === w.weekIndex ? ' on' : ''}`}
                        onClick={() => setSelectedWeek(w.weekIndex)}
                      >
                        {w.label} ({w.dayRangeLabel})
                      </button>
                    ))}
                  </div>
                </div>

                {/* Top 3 Prize Tier Strip */}
                <div className="bcw-prize-legend">
                  <div className="bcw-prize-chip bcw-prize-chip--1">
                    <Crown size={15} color="#fbbf24" />
                    <div>
                      <div style={{ fontWeight: 900, color: '#fde68a' }}>Rank #1 · Gold</div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <BuddyCoinIcon size={12} />
                        <b>{WEEKLY_WINNER_BUDDY_COINS} Buddy Coins</b>
                      </div>
                    </div>
                  </div>
                  <div className="bcw-prize-chip bcw-prize-chip--2">
                    <Trophy size={15} color="#e2e8f0" />
                    <div>
                      <div style={{ fontWeight: 900, color: '#f1f5f9' }}>Rank #2 · Silver</div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <GemDiamondIcon size={12} />
                        <b>{WEEKLY_RANK2_DIAMONDS} Diamonds</b>
                      </div>
                    </div>
                  </div>
                  <div className="bcw-prize-chip bcw-prize-chip--3">
                    <Award size={15} color="#fb923c" />
                    <div>
                      <div style={{ fontWeight: 900, color: '#fed7aa' }}>Rank #3 · Bronze</div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <CashCoinIcon size={12} />
                        <b>{WEEKLY_RANK3_SOVEREIGN_COINS.toLocaleString('en-US')} Sovereign Coins</b>
                      </div>
                    </div>
                  </div>
                  <div className="bcw-prize-chip bcw-prize-chip--none">
                    <Info size={15} color="#93c5fd" />
                    <div>
                      <div style={{ fontWeight: 800, color: '#bae6fd' }}>Rank #4+</div>
                      <div style={{ color: '#93c5fd', fontSize: 11.5 }}>No weekly prize (Event Pts only)</div>
                    </div>
                  </div>
                </div>

                {/* 3D Top 3 Podium Stage */}
                <div className="bcw-podium-stage" data-testid="weekly-3d-podium">
                  {podiumSlots.map(({ rank, placement, liveRow }) => {
                    const spec = getWeeklyTop3RewardForRank(rank)!;
                    const entryUid = placement?.uid || liveRow?.uid || '';
                    const entryUsername = placement?.username || liveRow?.username || '';
                    const entryCountryCode = placement?.countryCode || liveRow?.countryCode || 'US';
                    const entryPoints = placement?.weeklyPoints ?? liveRow?.weeklyPoints ?? 0;
                    const entryFrame = placement?.cosFrame || liveRow?.cosFrame;
                    const entryNameFx = placement?.cosNameFx || liveRow?.cosNameFx;
                    const isMe = Boolean(uid && entryUid && entryUid === uid);
                    const isVacant = !entryUid;

                    return (
                      <div
                        key={rank}
                        data-testid={`weekly-podium-rank-${rank}`}
                        className={`bcw-pod bcw-pod--${rank}${isMe ? ' is-me' : ''}${isVacant ? ' is-vacant' : ''}`}
                      >
                        <div className="bcw-pod-rank-badge">
                          {rank === 1 && <Crown size={12} />}
                          {rank === 1 ? '#1 Gold' : rank === 2 ? '#2 Silver' : '#3 Bronze'}
                        </div>

                        {isVacant ? (
                          <>
                            <div
                              style={{
                                width: 46,
                                height: 46,
                                borderRadius: '50%',
                                border: '1.5px dashed rgba(186,230,253,0.4)',
                                display: 'grid',
                                placeItems: 'center',
                                color: '#93c5fd',
                                fontWeight: 800,
                                fontSize: 13,
                              }}
                            >
                              #{rank}
                            </div>
                            <div className="bcw-pod-name" style={{ color: '#93c5fd' }}>
                              Open Podium Spot
                            </div>
                            <div className="bcw-pod-score">0 pts</div>
                          </>
                        ) : (
                          <>
                            <CosmeticAvatar
                              uid={entryUid}
                              username={entryUsername}
                              countryCode={entryCountryCode}
                              frameId={entryFrame}
                              size="md"
                            />
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: 5,
                                maxWidth: '100%',
                              }}
                            >
                              <CountryFlag code={entryCountryCode} />
                              <span className="bcw-pod-name">
                                <CosmeticName name={entryUsername} nameEffectId={entryNameFx} />
                              </span>
                            </div>
                            <div className="bcw-pod-score">
                              {entryPoints.toLocaleString('en-US')} pts
                            </div>
                          </>
                        )}

                        <div className="bcw-pod-reward">
                          {spec.rewardKind === 'buddy_coins' && <BuddyCoinIcon size={13} />}
                          {spec.rewardKind === 'diamonds' && <GemDiamondIcon size={13} />}
                          {spec.rewardKind === 'cash' && <CashCoinIcon size={13} />}
                          <span>{spec.label}</span>
                        </div>

                        <div className="bcw-pod-base">
                          {placement ? (
                            <span
                              className={`bcw-status-pill bcw-status-pill--${placement.deliveryStatus}`}
                            >
                              {placement.deliveryStatus === 'delivered'
                                ? 'Delivered'
                                : placement.deliveryStatus === 'failed'
                                  ? 'Retry Needed'
                                  : 'Pending Sync'}
                            </span>
                          ) : liveRow ? (
                            <span className="bcw-status-pill bcw-status-pill--live">
                              Live Leader
                            </span>
                          ) : (
                            <span style={{ color: '#93c5fd' }}>Score points to qualify</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Personal Finalized Reward Status & Retry/Claim Action */}
                {selectedWinnerRec && myFinalPlacement && (
                  <div
                    className="winter-ev-table-row"
                    style={{
                      marginBottom: 12,
                      borderColor:
                        myFinalPlacement.deliveryStatus === 'delivered'
                          ? 'rgba(110,231,183,0.55)'
                          : 'rgba(251,191,36,0.65)',
                      background:
                        myFinalPlacement.deliveryStatus === 'delivered'
                          ? 'rgba(6,78,59,0.42)'
                          : 'rgba(120,53,15,0.38)',
                    }}
                  >
                    <div style={{ minWidth: 0, flex: '1 1 240px' }}>
                      <div style={{ fontSize: 13.5, fontWeight: 900 }}>
                        Your {selectedWinnerRec.weekLabel} Placement: Rank #{myFinalPlacement.rank} ·{' '}
                        {myFinalPlacement.rewardLabel}
                      </div>
                      <div style={{ fontSize: 11.5, color: '#e0f2fe', marginTop: 2 }}>
                        {myFinalPlacement.deliveryStatus === 'delivered'
                          ? `Delivered automatically on ${
                              myFinalPlacement.distributedAtMs
                                ? new Date(myFinalPlacement.distributedAtMs).toUTCString()
                                : 'week close'
                            }.`
                          : myFinalPlacement.errorMsg ||
                            'Reward ready for sync — click to deliver safely without duplicates.'}
                      </div>
                    </div>
                    {myFinalPlacement.deliveryStatus !== 'delivered' ? (
                      <button
                        type="button"
                        data-testid="claim-weekly-reward-btn"
                        className="winter-ev-btn"
                        disabled={actionBusyId === `win_${selectedWinnerRec.weekIndex}`}
                        onClick={() => void handleClaimWeeklyWin(selectedWinnerRec.weekIndex)}
                      >
                        {actionBusyId === `win_${selectedWinnerRec.weekIndex}`
                          ? 'Syncing…'
                          : myFinalPlacement.deliveryStatus === 'failed'
                            ? `Retry ${myFinalPlacement.rewardLabel}`
                            : `Claim ${myFinalPlacement.rewardLabel}`}
                      </button>
                    ) : (
                      <span className="bcw-status-pill bcw-status-pill--delivered">
                        <CheckCircle2 size={12} /> {myFinalPlacement.rewardLabel} Delivered
                      </span>
                    )}
                  </div>
                )}

                {/* Personal Verified Weekly Standing Card (Both Inside Top 3 and Rank #4+, Active & Post-Close) */}
                {uid && (() => {
                  const selectedParticipantPts =
                    myFinalPlacement?.weeklyPoints ??
                    myStandingRow?.weeklyPoints ??
                    participant?.weeklyPointsByWeek?.[String(selectedWeek)] ??
                    0;
                  const resolvedRank = myFinalPlacement?.rank ?? myStandingRank ?? null;
                  const resolvedTotal = Math.max(totalLeaderboardParticipants, leaderboardRows.length, resolvedRank ?? 0);
                  const liveRankReward = resolvedRank ? getWeeklyTop3RewardForRank(resolvedRank) : null;

                  return (
                    <div className="bcw-my-standing-card" data-testid="weekly-my-standing-card">
                      <div style={{ minWidth: 0, flex: '1 1 240px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <span className="winter-ev-badge">
                            {isFinalized ? `Final Verified Standing · Week ${selectedWeek}` : `Your Week ${selectedWeek} Standing`}
                          </span>
                          {resolvedRank ? (
                            <span
                              className={`bcw-status-pill ${
                                myFinalPlacement
                                  ? `bcw-status-pill--${myFinalPlacement.deliveryStatus}`
                                  : 'bcw-status-pill--live'
                              }`}
                            >
                              {myFinalPlacement
                                ? myFinalPlacement.deliveryStatus === 'delivered'
                                  ? 'Reward Delivered'
                                  : myFinalPlacement.deliveryStatus === 'failed'
                                    ? 'Reward Retry Needed'
                                    : 'Reward Pending'
                                : isFinalized
                                  ? 'Competition Ended · Outside Top 3'
                                  : resolvedRank <= 3
                                    ? `Prize Zone (#${resolvedRank})`
                                    : `Rank #${resolvedRank} · Active`}
                            </span>
                          ) : (
                            <span className="bcw-status-pill bcw-status-pill--pending">
                              {isFinalized || hasEnded ? 'Did Not Compete' : 'Not Entered Yet'}
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: 12.5, color: '#e0f2fe', marginTop: 6, lineHeight: 1.4 }}>
                          {isFinalized ? (
                            myFinalPlacement ? (
                              <>
                                Final Verified Rank <b>#{myFinalPlacement.rank}</b> with{' '}
                                <b>{myFinalPlacement.weeklyPoints.toLocaleString('en-US')} pts</b> ·{' '}
                                {myFinalPlacement.deliveryStatus === 'delivered'
                                  ? `Reward (${myFinalPlacement.rewardLabel}) delivered automatically.`
                                  : `Reward (${myFinalPlacement.rewardLabel}) awaiting sync.`}
                              </>
                            ) : resolvedRank ? (
                              <>
                                Competition ended — you finished at verified position <b>#{resolvedRank}</b>
                                {resolvedTotal > 0 ? ` of ${resolvedTotal}` : ''} with{' '}
                                <b>{selectedParticipantPts.toLocaleString('en-US')} pts</b>. Top 3 rewards go strictly to #1–#3.
                              </>
                            ) : (
                              <>No verified points were claimed in Week {selectedWeek}.</>
                            )
                          ) : resolvedRank ? (
                            <>
                              Automatically entered via verified claims ·{' '}
                              {liveRankReward
                                ? `Currently in line for ${liveRankReward.label}!`
                                : 'Score more points to climb into the Top 3 rewards!'}
                            </>
                          ) : selectedWeek === activeWeekIndex ? (
                            <>
                              Claim any eligible Adaptive Mission or Quest Step to enter Week {selectedWeek} automatically — no manual Join button needed.
                            </>
                          ) : (
                            <>No verified score recorded for Week {selectedWeek}.</>
                          )}
                        </div>
                      </div>
                      <div className="bcw-my-standing-stats">
                        <div style={{ textAlign: 'right' }}>
                          <div style={{ fontSize: 10.5, color: '#93c5fd', textTransform: 'uppercase', fontWeight: 700 }}>
                            {isFinalized ? 'Final Rank' : 'Current Rank'}
                          </div>
                          <div style={{ fontSize: 18, fontWeight: 900, color: '#f8fafc' }} data-testid="weekly-my-rank">
                            {resolvedRank ? `#${resolvedRank}` : '—'}
                            {resolvedRank && resolvedTotal > 0 ? (
                              <span style={{ fontSize: 11.5, fontWeight: 700, color: '#93c5fd' }}> / {resolvedTotal}</span>
                            ) : null}
                          </div>
                        </div>
                        <div style={{ textAlign: 'right', paddingLeft: 10, borderLeft: '1px solid rgba(186,230,253,0.22)' }}>
                          <div style={{ fontSize: 10.5, color: '#93c5fd', textTransform: 'uppercase', fontWeight: 700 }}>
                            Weekly Score
                          </div>
                          <div style={{ fontSize: 18, fontWeight: 900, color: '#7dd3fc' }} data-testid="weekly-my-score">
                            {selectedParticipantPts.toLocaleString('en-US')} pts
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* Full Verified Weekly Standings */}
                <h4 style={{ margin: '6px 0 8px', font: '800 14px/1.2 var(--d)' }}>
                  Full Week {selectedWeek} Standings
                </h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {leaderboardRows.map((row, idx) => {
                    const rankNum = idx + 1;
                    const rankSpec = row.weeklyPoints > 0 ? getWeeklyTop3RewardForRank(rankNum) : null;
                    return (
                      <div
                        key={row.uid}
                        className={`winter-ev-table-row${row.uid === uid ? ' is-me' : ''}${
                          row.cosLbAnim ? ` lb-fx lb-fx--${row.cosLbAnim}` : ''
                        }`}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: '1 1 210px' }}>
                          <strong style={{ width: 30, textAlign: 'center', fontVariantNumeric: 'tabular-nums' }}>
                            #{rankNum}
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
                              {rankSpec ? (
                                <span className="winter-ev-badge">{rankSpec.label}</span>
                              ) : (
                                <span style={{ fontSize: 10.5, color: '#93c5fd' }}>
                                  Rank #{rankNum} · Points Only
                                </span>
                              )}
                            </div>
                            <div style={{ fontSize: 11, color: '#bae6fd' }}>
                              <CountryFlag code={row.countryCode} /> {row.countryName} · Overall:{' '}
                              {row.overallPoints.toLocaleString('en-US')} pts
                            </div>
                          </div>
                        </div>
                        <div style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                          <div style={{ fontWeight: 900, fontSize: 14 }}>
                            {row.weeklyPoints.toLocaleString('en-US')} pts
                          </div>
                          {row.reachedWeeklyAtMs > 0 && (
                            <div style={{ fontSize: 10.5, color: '#93c5fd' }}>
                              {new Date(row.reachedWeeklyAtMs).toISOString().slice(5, 16).replace('T', ' ')} UTC
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  {myStandingRow && myStandingRank && myStandingRank > leaderboardRows.length && (
                    <div
                      className="winter-ev-table-row is-me"
                      data-testid="weekly-outside-top50-row"
                      style={{ borderStyle: 'dashed' }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: '1 1 210px' }}>
                        <strong style={{ width: 36, textAlign: 'center', fontVariantNumeric: 'tabular-nums' }}>
                          #{myStandingRank}
                        </strong>
                        <CosmeticAvatar
                          uid={myStandingRow.uid}
                          username={myStandingRow.username}
                          countryCode={myStandingRow.countryCode}
                          frameId={myStandingRow.cosFrame}
                          size="sm"
                        />
                        <div style={{ minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <CosmeticName name={myStandingRow.username} nameEffectId={myStandingRow.cosNameFx} />
                            <span style={{ fontSize: 10.5, color: '#93c5fd' }}>
                              Your Position · Outside Top {leaderboardRows.length}
                            </span>
                          </div>
                          <div style={{ fontSize: 11, color: '#bae6fd' }}>
                            <CountryFlag code={myStandingRow.countryCode} /> {myStandingRow.countryName} · Overall:{' '}
                            {myStandingRow.overallPoints.toLocaleString('en-US')} pts
                          </div>
                        </div>
                      </div>
                      <div style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                        <div style={{ fontWeight: 900, fontSize: 14 }}>
                          {myStandingRow.weeklyPoints.toLocaleString('en-US')} pts
                        </div>
                      </div>
                    </div>
                  )}
                  {leaderboardRows.length === 0 && (
                    <p style={{ margin: 0, fontSize: 12.5, color: '#bae6fd' }}>
                      No competitors logged in Week {selectedWeek} yet.
                    </p>
                  )}
                </div>
              </div>

              {/* Weekly Reward History (Weeks 1–4) */}
              <div className="winter-ev-glass-card" data-testid="weekly-reward-history">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
                  <div>
                    <h4 style={{ margin: 0, font: '900 15.5px/1.2 var(--d)' }}>
                      Buddy Coin Week · Weekly Reward History (Weeks 1–4)
                    </h4>
                    <div style={{ fontSize: 12, color: '#bae6fd', marginTop: 2 }}>
                      Verified Top 3 winners, exact payouts, and delivery statuses for every week of the season.
                    </div>
                  </div>
                </div>

                <div className="bcw-history-grid">
                  {weekBounds.map((wb) => {
                    const rec = weeklyWinners.find((w) => w.weekIndex === wb.weekIndex);
                    const placements = rec?.placements || [];
                    const wbEnded = tickNowMs >= wb.endAtMs;
                    const wbActive = tickNowMs >= wb.startAtMs && tickNowMs < wb.endAtMs;
                    const mySlot = uid ? placements.find((p) => p.uid === uid) : undefined;

                    return (
                      <div key={wb.weekIndex} className="bcw-history-week-card">
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <div>
                            <strong style={{ fontSize: 13.5 }}>
                              {wb.label} ({wb.dayRangeLabel})
                            </strong>
                          </div>
                          {rec ? (
                            <span
                              className={`bcw-status-pill bcw-status-pill--${rec.distributionStatus || 'completed'}`}
                            >
                              {rec.distributionStatus === 'completed'
                                ? 'Delivered'
                                : rec.distributionStatus === 'partial'
                                  ? 'Partial'
                                  : 'Pending'}
                            </span>
                          ) : wbActive ? (
                            <span className="bcw-status-pill bcw-status-pill--live">In Progress</span>
                          ) : wbEnded ? (
                            <span className="bcw-status-pill bcw-status-pill--pending">No Scorers</span>
                          ) : (
                            <span className="winter-ev-badge">Upcoming</span>
                          )}
                        </div>

                        {placements.length > 0 ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                            {placements.map((p) => (
                              <div
                                key={`${wb.weekIndex}_${p.rank}`}
                                className="winter-ev-table-row"
                                style={{ padding: '7px 9px' }}
                              >
                                <div style={{ fontSize: 12, minWidth: 0, flex: '1 1 140px' }}>
                                  <b>#{p.rank}</b> <CountryFlag code={p.countryCode} /> {p.username} ·{' '}
                                  <span style={{ color: '#bae6fd' }}>
                                    {p.weeklyPoints.toLocaleString('en-US')} pts
                                  </span>
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                  <span style={{ fontSize: 11.5, fontWeight: 800 }}>
                                    {p.rewardLabel}
                                  </span>
                                  <span
                                    className={`bcw-status-pill bcw-status-pill--${p.deliveryStatus}`}
                                  >
                                    {p.deliveryStatus === 'delivered'
                                      ? 'Sent'
                                      : p.deliveryStatus === 'failed'
                                        ? 'Retry'
                                        : 'Pending'}
                                  </span>
                                </div>
                              </div>
                            ))}
                            {mySlot && mySlot.deliveryStatus !== 'delivered' && (
                              <button
                                type="button"
                                className="winter-ev-btn"
                                disabled={actionBusyId === `win_${wb.weekIndex}`}
                                onClick={() => void handleClaimWeeklyWin(wb.weekIndex)}
                              >
                                {actionBusyId === `win_${wb.weekIndex}`
                                  ? 'Syncing…'
                                  : `Retry Week ${wb.weekIndex} #${mySlot.rank} Reward`}
                              </button>
                            )}
                          </div>
                        ) : (
                          <p style={{ margin: 0, fontSize: 11.5, color: '#93c5fd', lineHeight: 1.4 }}>
                            {wbActive
                              ? 'Live round active — Top 3 (#1: 10 Buddy Coins, #2: 150 Diamonds, #3: 500k Sovereign Coins) lock automatically at week close.'
                              : wbEnded
                                ? 'No eligible weekly scores recorded for this round.'
                                : 'Scheduled future week — rewards unlock once this week concludes.'}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })()}

        {/* ==================== RULES ==================== */}
        {subTab === 'rules' && (
          <div className="winter-ev-glass-card">
            <h3 style={{ margin: '0 0 10px', font: '900 17px/1.2 var(--d)' }}>
              Official Event Rules, 10-Crate Odds &amp; Economy Integrity
            </h3>
            <ul style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13, color: '#dbeafe', lineHeight: 1.5 }}>
              {selectedEvent.rulesSummary.map((rule, idx) => (
                <li key={idx}>{rule}</li>
              ))}
              <li>
                <b>Adaptive Progression &amp; Balanced Seasonal Pacing:</b> Daily missions ({ADAPTIVE_DAILY_MAX_POINTS.toLocaleString('en-US')} pts/day) and 4 adaptive quest chains ({ADAPTIVE_QUEST_CHAIN_TOTAL_POINTS.toLocaleString('en-US')} pts total) adapt to your actual progression tier (Beginner → Trillion-tier) with zero Bonus PTS and zero automatic mission/quest currency payouts. Accepting a lockable objective freezes your starting baseline and target so mid-task growth never shifts your requirement.
              </li>
              <li>
                <b>Buddy Coin Week Top 3 Rewards &amp; Currencies:</b> Weekly rewards distribute automatically and idempotently at week close: Rank #1 earns <b>{WEEKLY_WINNER_BUDDY_COINS} Buddy Coins</b>, Rank #2 earns <b>{WEEKLY_RANK2_DIAMONDS} Diamonds</b>, and Rank #3 earns <b>{WEEKLY_RANK3_SOVEREIGN_COINS.toLocaleString('en-US')} Sovereign Coins</b>. Rank #4+ earn cumulative seasonal Event Points only. All payouts, 3D Crate drops, consumable items, and the 50,000-pt 7-day subscription choice are verified server-side.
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

      {/* 3D Crate Inspector & Opener Modal */}
      {inspectCrate && (
        <Crate3DModal
          crate={inspectCrate}
          ownedCount={Math.max(
            participant?.crates?.[inspectCrate.id] || 0,
            state.eventCrates?.[inspectCrate.id] || 0,
          )}
          animationsAllowed={animationsAllowed}
          busy={actionBusyId === `crate_${inspectCrate.id}`}
          onOpenCrate={handleOpenCrate}
          onClose={() => setInspectCrate(null)}
        />
      )}

      {/* 50,000-Point 7-Day Subscription Choice Modal */}
      {subChoiceModalMilestoneId && (
        <SubscriptionChoiceModal
          options={eligibleSubs}
          busy={actionBusyId === `ms_${subChoiceModalMilestoneId}`}
          onConfirmChoice={(tier) => handleClaimMilestone(subChoiceModalMilestoneId, tier)}
          onClose={() => setSubChoiceModalMilestoneId(null)}
        />
      )}
    </div>
  );
};
