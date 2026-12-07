import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatAdCountdown } from '../../game/ads';
import {
  AI_AD_THEME_LABELS,
  GLOBAL_AI_AD_DAILY_LIMIT,
  PLAYER_AI_AD_DAILY_LIMIT,
  formatVideoDuration,
  isVideoReadyForPublishing,
  type AiAdActiveSessionInfo,
  type AiAdBrowserCheckProof,
  type AiAdRestrictionInfo,
  type AiAdSystemStatePayload,
  type AiAdTheme,
  type AiAdVideoMeta,
} from '../../game/aiAds';
import {
  completeAiAdSessionOnline,
  endAiAdSessionOnline,
  fetchAiAdAdminListOnline,
  fetchAiAdsStateOnline,
  postAiAdAdminActionOnline,
  reportAiAdProgressOnline,
  reserveAiAdSlotOnline,
} from '../../firebase/api';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Info,
  LoaderSpinnerIcon,
  Lock,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Volume2,
  X,
} from '../GameIcons';
import { VolumeX } from 'lucide-react';

interface AiPromoVideosSectionProps {
  uid: string | null;
  isOnline: boolean;
  serverOffsetMs: number;
  hideHeaderAndStats?: boolean;
  syncNonce?: number;
  overrideTodayCount?: number;
  onLoadingChange?: (loading: boolean) => void;
  onStateSync?: (state: AiAdSystemStatePayload | null) => void;
  onRefreshAdsProgress: (options?: { force?: boolean }) => void;
  onOpenLogin: () => void;
  onRestrictionTriggered: (info: AiAdRestrictionInfo) => void;
}

interface AdminDraftState {
  id: string;
  title: string;
  description: string;
  theme: AiAdTheme;
  videoUrl: string;
  thumbnailUrl: string;
  durationSec: number;
  codec: string;
}

const EMPTY_ADMIN_DRAFT: AdminDraftState = {
  id: '',
  title: '',
  description: '',
  theme: 'smart_cities',
  videoUrl: '',
  thumbnailUrl: '',
  durationSec: 20,
  codec: 'H.264 / AAC',
};

const AiSectionCountdown: React.FC<{
  nextResetAtMs: number;
  karachiDayKey: string;
  serverOffsetMs: number;
}> = memo(({ nextResetAtMs, karachiDayKey, serverOffsetMs }) => {
  const [nowMs, setNowMs] = useState<number>(() => Date.now() + serverOffsetMs);

  useEffect(() => {
    setNowMs(Date.now() + serverOffsetMs);
    if (nextResetAtMs <= 0) return;
    const id = window.setInterval(() => {
      setNowMs(Date.now() + serverOffsetMs);
    }, 1000);
    return () => window.clearInterval(id);
  }, [nextResetAtMs, serverOffsetMs]);

  const text = nextResetAtMs > 0 ? formatAdCountdown(Math.max(0, nextResetAtMs - nowMs)) : '--h --m --s';
  return (
    <div className="ads-stat-card">
      <small>Next PKT Reset</small>
      <b className="ads-countdown-val" data-testid="ai-ads-reset-countdown">
        <Clock size={15} />
        <span>{text}</span>
      </b>
      <span>00:00 Asia/Karachi ({karachiDayKey || '--'})</span>
    </div>
  );
});
AiSectionCountdown.displayName = 'AiSectionCountdown';

export const AiPromoVideosSection: React.FC<AiPromoVideosSectionProps> = ({
  uid,
  isOnline,
  serverOffsetMs,
  hideHeaderAndStats = false,
  syncNonce = 0,
  overrideTodayCount,
  onLoadingChange,
  onStateSync,
  onRefreshAdsProgress,
  onOpenLogin,
  onRestrictionTriggered,
}) => {
  const [aiState, setAiState] = useState<AiAdSystemStatePayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Player modal state
  const [reserveBusyId, setReserveBusyId] = useState<string | null>(null);
  const [activeVideo, setActiveVideo] = useState<AiAdVideoMeta | null>(null);
  const [activeSession, setActiveSession] = useState<AiAdActiveSessionInfo | null>(null);
  const [isPreviewPlayback, setIsPreviewPlayback] = useState<boolean>(false);
  const [playerReady, setPlayerReady] = useState(false);
  const [playerPlaying, setPlayerPlaying] = useState(false);
  const [playerMuted, setPlayerMuted] = useState(false);
  const [playerCurrentSec, setPlayerCurrentSec] = useState(0);
  const [playerDurationSec, setPlayerDurationSec] = useState(0);
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [playerCompleteNote, setPlayerCompleteNote] = useState<string | null>(null);
  const [playerBusyComplete, setPlayerBusyComplete] = useState(false);
  const [sectionFeedback, setSectionFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [cardProgressPct, setCardProgressPct] = useState<Record<string, number>>({});
  const [thumbFailedIds, setThumbFailedIds] = useState<Record<string, boolean>>({});

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const maxWatchedRef = useRef<number>(0);
  const lastSyncedProgressAtRef = useRef<number>(0);
  const sessionEndedRef = useRef<boolean>(false);
  const activeSessionRef = useRef<AiAdActiveSessionInfo | null>(null);
  activeSessionRef.current = activeSession;

  // Callback refs prevent parent re-renders or inline handlers from triggering infinite fetch loops
  const onLoadingChangeRef = useRef(onLoadingChange);
  onLoadingChangeRef.current = onLoadingChange;
  const onStateSyncRef = useRef(onStateSync);
  onStateSyncRef.current = onStateSync;
  const onRefreshAdsProgressRef = useRef(onRefreshAdsProgress);
  onRefreshAdsProgressRef.current = onRefreshAdsProgress;
  const onRestrictionTriggeredRef = useRef(onRestrictionTriggered);
  onRestrictionTriggeredRef.current = onRestrictionTriggered;

  const isMountedRef = useRef(true);
  const stateAbortRef = useRef<AbortController | null>(null);
  const fetchSeqRef = useRef<number>(0);

  // Admin management state
  const [adminOpen, setAdminOpen] = useState(false);
  const [adminVideos, setAdminVideos] = useState<AiAdVideoMeta[]>([]);
  const [adminLoading, setAdminLoading] = useState(false);
  const [adminBusyKey, setAdminBusyKey] = useState<string | null>(null);
  const [adminFeedback, setAdminFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [draft, setDraft] = useState<AdminDraftState>(EMPTY_ADMIN_DRAFT);
  const [testingVideo, setTestingVideo] = useState<AiAdVideoMeta | null>(null);
  const testVideoRef = useRef<HTMLVideoElement | null>(null);

  const prevSyncNonceRef = useRef<number>(syncNonce);
  const completingRef = useRef<boolean>(false);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      stateAbortRef.current?.abort();
      stateAbortRef.current = null;
      onLoadingChangeRef.current?.(false);
      const pendingSession = activeSessionRef.current;
      if (pendingSession && !sessionEndedRef.current) {
        sessionEndedRef.current = true;
        void endAiAdSessionOnline(pendingSession.sessionId, 'cancelled', 'unmounted');
      }
    };
  }, []);

  const loadAiState = useCallback(async (force = false) => {
    stateAbortRef.current?.abort();
    const controller = new AbortController();
    stateAbortRef.current = controller;
    const seq = ++fetchSeqRef.current;

    setLoading(true);
    onLoadingChangeRef.current?.(true);
    setErrorMsg(null);
    try {
      const res = await fetchAiAdsStateOnline({ signal: controller.signal, force });
      if (!isMountedRef.current || res.aborted || controller.signal.aborted || seq !== fetchSeqRef.current) {
        return;
      }
      if (!res.ok || !res.data) {
        setErrorMsg(res.error || 'Unable to load CETY AI promotional video status.');
        return;
      }
      setAiState(res.data);
      onStateSyncRef.current?.(res.data);
      if (res.data.restriction?.restricted) {
        onRestrictionTriggeredRef.current(res.data.restriction);
      }
    } finally {
      if (isMountedRef.current && seq === fetchSeqRef.current) {
        setLoading(false);
        onLoadingChangeRef.current?.(false);
      }
    }
  }, []);

  useEffect(() => {
    const force = syncNonce !== prevSyncNonceRef.current;
    prevSyncNonceRef.current = syncNonce;
    void loadAiState(force);
  }, [loadAiState, syncNonce, uid]);

  const loadAdminCatalog = useCallback(async () => {
    if (!aiState?.isAdmin) return;
    setAdminLoading(true);
    try {
      const res = await fetchAiAdAdminListOnline();
      if (!isMountedRef.current) return;
      if (res.ok && res.videos) {
        setAdminVideos(res.videos);
      } else if (res.error) {
        setAdminFeedback({ ok: false, text: res.error });
      }
    } finally {
      if (isMountedRef.current) {
        setAdminLoading(false);
      }
    }
  }, [aiState?.isAdmin]);

  useEffect(() => {
    if (adminOpen && aiState?.isAdmin) {
      void loadAdminCatalog();
    }
  }, [adminOpen, aiState?.isAdmin, loadAdminCatalog]);

  const nextResetAtMs = aiState?.nextResetAtMs ?? 0;

  const globalInv = aiState?.globalInventory;
  const globalCompleted = globalInv?.completedCount ?? 0;
  const globalReserved = globalInv?.activeReservedCount ?? 0;
  const globalRemaining = globalInv?.remainingSlots ?? GLOBAL_AI_AD_DAILY_LIMIT;
  const globalExhausted = Boolean(globalInv?.exhausted);

  const playerProg = aiState?.playerProgress;
  const playerLimit = playerProg?.dailyLimit ?? PLAYER_AI_AD_DAILY_LIMIT;
  const playerToday = Math.min(
    playerLimit,
    Math.max(playerProg?.todayCompletedAds ?? 0, overrideTodayCount ?? 0),
  );
  const playerRemaining = Math.max(0, playerLimit - playerToday);
  const playerLimitReached = playerRemaining <= 0;
  const cumulativeCompleted = playerProg?.cumulativeCompletedAds ?? 0;
  const completedIdsSet = useMemo(
    () => new Set(playerProg?.completedVideoIdsToday || []),
    [playerProg?.completedVideoIdsToday],
  );
  const activeRestriction = Boolean(aiState?.restriction?.restricted);
  const adminConfigKnown = Boolean(aiState);
  const adminConfigured = aiState?.adminConfigured ?? false;

  const videos = useMemo(() => aiState?.videos || [], [aiState?.videos]);

  const eligibilityReason = !uid
    ? 'Sign in with a cloud account to earn reward credit from Original CETY Promotional Videos. Preview playback is available below.'
    : !isOnline
      ? 'You are offline. Promotional video streaming and verification require an active internet connection.'
      : !adminConfigKnown
        ? null
        : !adminConfigured
          ? 'Firebase Admin SDK reward verification is not yet configured in environment variables. Preview playback is active without reward credit.'
          : activeRestriction
            ? 'Your account currently has an active Temporary Access Restriction.'
            : playerLimitReached
              ? `Your Daily Limit: ${playerToday}/${playerLimit}. Resets at midnight PKT.`
              : globalExhausted
                ? "Today's global AI advertisement inventory is exhausted. New slots will be available at midnight PKT."
                : null;

  const canWatchVerified = Boolean(
    uid &&
      isOnline &&
      adminConfigured &&
      !activeRestriction &&
      !playerLimitReached &&
      !globalExhausted &&
      !reserveBusyId &&
      !activeSession &&
      !activeVideo,
  );

  const canLaunchPreview = Boolean(
    isOnline &&
      !canWatchVerified &&
      !activeRestriction &&
      !reserveBusyId &&
      !activeVideo,
  );

  // Release slot cleanly if component unmounts or offline happens mid-playback
  useEffect(() => {
    if (!activeSession) return;
    const handleOffline = () => {
      if (sessionEndedRef.current) return;
      sessionEndedRef.current = true;
      setPlayerError('Internet connection lost during playback. Slot released without penalty.');
      void endAiAdSessionOnline(activeSession.sessionId, 'failed', 'offline_during_playback').then(() => {
        void loadAiState(true);
      });
    };
    window.addEventListener('offline', handleOffline);
    return () => window.removeEventListener('offline', handleOffline);
  }, [activeSession, loadAiState]);

  const handleStartVideo = async (video: AiAdVideoMeta) => {
    if (!isOnline || reserveBusyId || activeVideo || activeRestriction) return;
    setSectionFeedback(null);

    if (!canWatchVerified) {
      if (!canLaunchPreview) return;
      sessionEndedRef.current = false;
      maxWatchedRef.current = 0;
      lastSyncedProgressAtRef.current = 0;
      setIsPreviewPlayback(true);
      setPlayerReady(false);
      setPlayerPlaying(false);
      setPlayerCurrentSec(0);
      setPlayerDurationSec(video.durationSec);
      setPlayerError(null);
      setPlayerCompleteNote(null);
      setPlayerBusyComplete(false);
      setActiveSession(null);
      setActiveVideo(video);
      return;
    }

    setReserveBusyId(video.id);
    try {
      const res = await reserveAiAdSlotOnline(video.id);
      if (!res.ok || !res.session) {
        if (res.restriction?.restricted) {
          onRestrictionTriggeredRef.current(res.restriction);
        }
        setSectionFeedback({
          ok: false,
          text: res.error || 'Unable to reserve a global advertisement slot right now.',
        });
        if (
          res.code === 'ACTIVE_SESSION_EXISTS' ||
          res.code === 'GLOBAL_SLOTS_EXHAUSTED' ||
          res.code === 'DAILY_LIMIT_REACHED' ||
          res.code === 'VIDEO_NOT_AVAILABLE'
        ) {
          void loadAiState(true);
        }
        return;
      }

      sessionEndedRef.current = false;
      maxWatchedRef.current = 0;
      lastSyncedProgressAtRef.current = 0;
      setIsPreviewPlayback(false);
      setPlayerReady(false);
      setPlayerPlaying(false);
      setPlayerCurrentSec(0);
      setPlayerDurationSec(video.durationSec);
      setPlayerError(null);
      setPlayerCompleteNote(null);
      setPlayerBusyComplete(false);
      setActiveVideo(video);
      setActiveSession(res.session);
      setAiState((prev) =>
        prev
          ? {
              ...prev,
              ...(res.globalInventory ? { globalInventory: res.globalInventory } : {}),
              playerProgress: {
                ...prev.playerProgress,
                activeSession: res.session || null,
              },
            }
          : prev,
      );
    } finally {
      setReserveBusyId(null);
    }
  };

  const handleCloseOrCancelModal = async (asFailure = false, reasonText?: string) => {
    const curSession = activeSession;
    const wasCompleted = Boolean(playerCompleteNote);
    setActiveVideo(null);
    setActiveSession(null);
    setIsPreviewPlayback(false);
    setPlayerError(null);
    setPlayerCompleteNote(null);
    setPlayerPlaying(false);
    setPlayerReady(false);

    if (curSession && !wasCompleted && !sessionEndedRef.current) {
      sessionEndedRef.current = true;
      await endAiAdSessionOnline(
        curSession.sessionId,
        asFailure ? 'failed' : 'cancelled',
        reasonText || (asFailure ? 'playback_failed' : 'user_cancelled'),
      );
      if (!asFailure) {
        setSectionFeedback({
          ok: false,
          text: 'Video playback cancelled before completion. Your slot has been released and no completion was recorded.',
        });
      }
      await loadAiState(true);
    }
  };

  const handleCancelExistingServerSession = async () => {
    const sid = playerProg?.activeSession?.sessionId;
    if (!sid) return;
    await endAiAdSessionOnline(sid, 'cancelled', 'user_cleared_stale_session');
    await loadAiState(true);
  };

  const syncProgressNow = useCallback(
    async (sessionId: string, sec: number) => {
      const res = await reportAiAdProgressOnline(sessionId, sec);
      if (!res.ok && res.restriction?.restricted) {
        onRestrictionTriggeredRef.current(res.restriction);
      }
    },
    [],
  );

  const attemptCompleteSession = useCallback(
    async (session: AiAdActiveSessionInfo, video: AiAdVideoMeta, watchedSec: number) => {
      if (sessionEndedRef.current || completingRef.current) return;
      completingRef.current = true;
      sessionEndedRef.current = true;
      setPlayerBusyComplete(true);
      setPlayerError(null);
      try {
        await reportAiAdProgressOnline(session.sessionId, watchedSec);
        const res = await completeAiAdSessionOnline(session.sessionId, video.id, watchedSec);
        if (!res.ok) {
          sessionEndedRef.current = false;
          if (res.restriction?.restricted) {
            setActiveVideo(null);
            setActiveSession(null);
            onRestrictionTriggeredRef.current(res.restriction);
            return;
          }
          setPlayerError(res.error || 'Server could not verify video completion.');
          return;
        }
        setCardProgressPct((prev) => ({ ...prev, [video.id]: 100 }));
        setPlayerCompleteNote(res.message || 'Advertisement completed successfully.');
        setSectionFeedback({
          ok: true,
          text: `${res.message || 'Advertisement completed successfully.'} Progress synced to today's limit and cumulative milestones.`,
        });
        await loadAiState(true);
        onRefreshAdsProgressRef.current({ force: true });
      } finally {
        completingRef.current = false;
        setPlayerBusyComplete(false);
      }
    },
    [loadAiState],
  );

  // Playback timeout safeguard: fail gracefully if video stays stuck loading > 18s
  useEffect(() => {
    if (!activeVideo || playerReady || playerError || playerCompleteNote) return;
    const timer = window.setTimeout(() => {
      if (sessionEndedRef.current) return;
      sessionEndedRef.current = true;
      setPlayerError('Video failed to load within timeout. No penalty was applied.');
      if (activeSession) {
        void endAiAdSessionOnline(activeSession.sessionId, 'failed', 'load_timeout').then(() => {
          void loadAiState(true);
        });
      }
    }, 18_000);
    return () => window.clearTimeout(timer);
  }, [activeSession, activeVideo, loadAiState, playerCompleteNote, playerError, playerReady]);

  // Admin handlers
  const handleAdminUpsert = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminBusyKey('upsert');
    setAdminFeedback(null);
    try {
      const res = await postAiAdAdminActionOnline({
        action: 'upsert',
        video: {
          ...draft,
          durationSec: Math.round(Number(draft.durationSec) || 20),
        },
      });
      if (!res.ok) {
        setAdminFeedback({ ok: false, text: res.error || 'Failed to save video entry.' });
        return;
      }
      setAdminFeedback({
        ok: true,
        text: `Saved "${res.video?.title || draft.title}". Run Stage 1 Server Check and Stage 2 Browser Playback Test before publishing.`,
      });
      setDraft(EMPTY_ADMIN_DRAFT);
      await loadAdminCatalog();
    } finally {
      setAdminBusyKey(null);
    }
  };

  const handleAdminServerCheck = async (videoId: string) => {
    setAdminBusyKey(`srv:${videoId}`);
    setAdminFeedback(null);
    try {
      const res = await postAiAdAdminActionOnline({ action: 'validate-server', videoId });
      if (!res.ok) {
        setAdminFeedback({ ok: false, text: res.error || 'Server asset check failed.' });
      } else if (res.video && res.video.validationErrors.length > 0) {
        setAdminFeedback({
          ok: false,
          text: `Validation errors: ${res.video.validationErrors.join(' ')}`,
        });
      } else {
        setAdminFeedback({
          ok: true,
          text: `Stage 1 Server Check passed for "${videoId}". Now run Stage 2 Browser Playback Test.`,
        });
      }
      await loadAdminCatalog();
    } finally {
      setAdminBusyKey(null);
    }
  };

  const handleStartBrowserTest = (video: AiAdVideoMeta) => {
    setAdminFeedback(null);
    setTestingVideo(video);
  };

  useEffect(() => {
    if (!testingVideo || !testVideoRef.current) return;
    const vidEl = testVideoRef.current;
    let settled = false;

    const finishError = (msg: string) => {
      if (settled) return;
      settled = true;
      setAdminFeedback({ ok: false, text: `Browser playback test failed for "${testingVideo.id}": ${msg}` });
      setTestingVideo(null);
    };

    const failTimer = window.setTimeout(() => {
      finishError('Timed out waiting for browser video frames to decode and advance.');
    }, 12_000);

    const onLoadedMeta = () => {
      if (vidEl.videoWidth < 64 || vidEl.videoHeight < 64) {
        finishError('Decoded video dimensions are missing or invalid.');
        return;
      }
      void vidEl.play().catch((err: unknown) => {
        finishError(err instanceof Error ? err.message : 'Browser could not start playback.');
      });
    };

    const onTimeUpdate = () => {
      if (vidEl.currentTime >= 0.3 && !settled) {
        settled = true;
        window.clearTimeout(failTimer);
        const proof: AiAdBrowserCheckProof = {
          width: vidEl.videoWidth,
          height: vidEl.videoHeight,
          durationSec: Math.round(vidEl.duration || testingVideo.durationSec),
          playedSeconds: Number(vidEl.currentTime.toFixed(2)),
          canPlayType: vidEl.canPlayType('video/mp4') || vidEl.canPlayType('video/webm') || 'played',
          testedAtMs: Date.now(),
        };
        vidEl.pause();
        void postAiAdAdminActionOnline({
          action: 'confirm-validation',
          videoId: testingVideo.id,
          browserProof: proof,
        }).then(async (res) => {
          setTestingVideo(null);
          if (!res.ok) {
            setAdminFeedback({ ok: false, text: res.error || 'Could not confirm browser playback proof.' });
          } else {
            setAdminFeedback({
              ok: true,
              text: `Stage 2 Browser Playback Test passed (${proof.width}x${proof.height}, ${proof.durationSec}s). Video is ready to publish!`,
            });
          }
          await loadAdminCatalog();
        });
      }
    };

    const onError = () => {
      finishError('Browser failed to decode this video asset (unsupported codec, CORS block, or broken media).');
    };

    vidEl.addEventListener('loadedmetadata', onLoadedMeta);
    vidEl.addEventListener('timeupdate', onTimeUpdate);
    vidEl.addEventListener('error', onError);
    return () => {
      window.clearTimeout(failTimer);
      vidEl.removeEventListener('loadedmetadata', onLoadedMeta);
      vidEl.removeEventListener('timeupdate', onTimeUpdate);
      vidEl.removeEventListener('error', onError);
    };
  }, [loadAdminCatalog, testingVideo]);

  const handleAdminPublishToggle = async (video: AiAdVideoMeta) => {
    const action = video.published ? 'unpublish' : 'publish';
    setAdminBusyKey(`${action}:${video.id}`);
    setAdminFeedback(null);
    try {
      const res = await postAiAdAdminActionOnline({ action, videoId: video.id });
      if (!res.ok) {
        setAdminFeedback({ ok: false, text: res.error || `Failed to ${action} video.` });
        return;
      }
      setAdminFeedback({
        ok: true,
        text: video.published ? `Unpublished "${video.title}".` : `Published "${video.title}" live to players!`,
      });
      await Promise.all([loadAdminCatalog(), loadAiState(true)]);
    } finally {
      setAdminBusyKey(null);
    }
  };

  const handleAdminDelete = async (videoId: string) => {
    setAdminBusyKey(`del:${videoId}`);
    setAdminFeedback(null);
    try {
      const res = await postAiAdAdminActionOnline({ action: 'delete', videoId });
      if (!res.ok) {
        setAdminFeedback({ ok: false, text: res.error || 'Failed to delete video.' });
        return;
      }
      setAdminFeedback({ ok: true, text: `Removed video "${videoId}".` });
      await Promise.all([loadAdminCatalog(), loadAiState(true)]);
    } finally {
      setAdminBusyKey(null);
    }
  };

  const minReqWatchSec = activeSession?.requiredWatchSec || Math.max(5, Math.floor((activeVideo?.durationSec || 15) * 0.85));
  const playbackPct =
    playerDurationSec > 0 ? Math.min(100, Math.round((playerCurrentSec / playerDurationSec) * 100)) : 0;

  return (
    <section className="ai-ads-section" data-testid="ai-promo-videos-section" aria-labelledby="ai-ads-heading">
      {!hideHeaderAndStats ? (
        <>
          {/* Standalone Header Card */}
          <div className="ai-ads-hero">
            <div className="ads-hero-top-row">
              <div className="ai-ads-origin-badge">
                <Sparkles size={13} color="#059669" />
                <span>Original CETY Promotional Videos</span>
              </div>
              <button
                type="button"
                className="btn sm ghost ads-refresh-btn"
                disabled={loading}
                onClick={() => void loadAiState(true)}
              >
                {loading ? <LoaderSpinnerIcon size={14} /> : <RefreshCw size={14} />}
                <span>{loading ? 'Refreshing…' : 'Sync Inventory'}</span>
              </button>
            </div>

            <div className="ads-hero-main">
              <div className="ads-hero-copy">
                <h2 id="ai-ads-heading">CETY AI Promotional Videos</h2>
                <p>
                  Watch original Country Economy Tycoon showcases and unlock rewards.
                </p>
              </div>
              {!uid && (
                <button type="button" className="btn primary" onClick={onOpenLogin}>
                  <Lock size={14} />
                  <span>Sign In to Watch</span>
                </button>
              )}
            </div>
          </div>

          {/* Live Server KPIs: Global 50 / Personal 5 / Cumulative / Midnight PKT */}
          <div className="ads-stats-grid" aria-label="AI Promotional Video Inventory & Limits">
            <div className="ads-stat-card">
              <small>Daily Global Inventory</small>
              <b data-testid="ai-ads-global-inventory">
                {globalCompleted + globalReserved}/{GLOBAL_AI_AD_DAILY_LIMIT}
              </b>
              <span>
                {globalExhausted
                  ? 'Exhausted until midnight PKT'
                  : `${globalRemaining} ${globalRemaining === 1 ? 'slot' : 'slots'} remaining${
                      globalReserved > 0 ? ` (${globalReserved} watching now)` : ''
                    }`}
              </span>
            </div>

            <div className="ads-stat-card">
              <small>Your Daily Limit</small>
              <b data-testid="ai-ads-player-daily">
                {playerToday}/{playerLimit}
              </b>
              <span>{playerLimitReached ? 'Limit reached for today PKT' : `${playerRemaining} left today`}</span>
            </div>

            <div className="ads-stat-card">
              <small>Cumulative Completed</small>
              <b data-testid="ai-ads-cumulative">{cumulativeCompleted}</b>
              <span>Counts toward 5 / 15 / 30 milestones</span>
            </div>

            <AiSectionCountdown
              nextResetAtMs={nextResetAtMs}
              karachiDayKey={aiState?.karachiDayKey || '--'}
              serverOffsetMs={serverOffsetMs}
            />
          </div>
        </>
      ) : (
        <div className="ai-ads-catalog-head">
          <div>
            <h2 id="ai-ads-heading">Promotional Showcase Library</h2>
            <small className="dim">
              Select any Country Economy Tycoon showcase to watch and verify your view.
            </small>
          </div>
          <span className="ai-ads-origin-badge">
            <Sparkles size={12} color="#059669" />
            <span>
              {loading && !aiState
                ? 'Loading Catalog…'
                : !aiState && errorMsg
                  ? 'Catalog Unavailable'
                  : `${videos.length} Published Showcases`}
            </span>
          </span>
        </div>
      )}

      {/* Status Notices */}
      {errorMsg && (
        <div className="ads-inline-notice is-error" role="alert">
          <AlertTriangle size={16} />
          <div className="ads-notice-copy">
            <b>Sync Issue</b>
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            className="btn sm ghost ads-retry-btn"
            disabled={loading}
            onClick={() => void loadAiState(true)}
          >
            Retry
          </button>
        </div>
      )}

      {globalExhausted && (
        <div className="ads-inline-notice is-error" role="status" data-testid="ai-ads-global-exhausted">
          <AlertTriangle size={16} />
          <div className="ads-notice-copy">
            <b>Global Inventory Exhausted</b>
            <span>
              Today&apos;s global AI advertisement inventory is exhausted. New slots will be available at midnight PKT.
            </span>
          </div>
        </div>
      )}

      {!globalExhausted && eligibilityReason && !(hideHeaderAndStats && playerLimitReached && uid && adminConfigured) && (
        <div className="ads-inline-notice">
          <Info size={16} />
          <div className="ads-notice-copy">
            <span>{eligibilityReason}</span>
          </div>
        </div>
      )}

      {playerProg?.activeSession && !activeSession && (
        <div className="ads-inline-notice is-loading">
          <Clock size={16} />
          <div className="ads-notice-copy">
            <b>Active Slot Reservation Detected</b>
            <span>
              Your account already holds an active viewing slot for &ldquo;{playerProg.activeSession.videoId}&rdquo;.
              Release it if you closed the previous player window.
            </span>
          </div>
          <button
            type="button"
            className="btn sm ghost"
            onClick={() => void handleCancelExistingServerSession()}
          >
            Release Slot
          </button>
        </div>
      )}

      {sectionFeedback && (
        <div className={`ads-inline-notice ${sectionFeedback.ok ? 'is-ok' : 'is-error'}`} role="status">
          {sectionFeedback.ok ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
          <div className="ads-notice-copy">
            <span>{sectionFeedback.text}</span>
          </div>
        </div>
      )}

      {/* Video Grid OR Empty / Error State (Zero Infinite Loading) */}
      {loading && !aiState ? (
        <div className="ai-ads-loading-box" role="status">
          <LoaderSpinnerIcon size={20} />
          <span>Loading validated CETY promotional video catalog…</span>
        </div>
      ) : !aiState && errorMsg ? (
        <div className="ai-ads-empty-card" data-testid="ai-ads-load-error">
          <div className="ai-ads-empty-icon">
            <AlertTriangle size={22} />
          </div>
          <h3>Unable to Load Promotional Video Catalog</h3>
          <p>{errorMsg}</p>
          <button type="button" className="btn sm primary" disabled={loading} onClick={() => void loadAiState(true)}>
            <RefreshCw size={14} />
            <span>Retry Catalog Load</span>
          </button>
        </div>
      ) : videos.length === 0 ? (
        <div className="ai-ads-empty-card" data-testid="ai-ads-unavailable">
          <div className="ai-ads-empty-icon">
            <Play size={22} />
          </div>
          <h3>AI Promotional Videos Temporarily Unavailable</h3>
          <p>
            No published CETY promotional videos are currently available in the catalog. Please check back shortly.
          </p>
        </div>
      ) : (
        <div className="ai-ads-video-grid" data-testid="ai-ads-video-grid">
          {videos.map((v) => {
            const busyThis = reserveBusyId === v.id;
            const isCompletedToday = completedIdsSet.has(v.id);
            const isWatchingThis =
              activeVideo?.id === v.id || playerProg?.activeSession?.videoId === v.id;
            const activePctThis =
              activeVideo?.id === v.id && (playerDurationSec || v.durationSec) > 0
                ? Math.min(100, Math.round((playerCurrentSec / (playerDurationSec || v.durationSec)) * 100))
                : 0;
            const storedPct = cardProgressPct[v.id] ?? 0;
            const cardPct = isWatchingThis
              ? Math.max(activePctThis, storedPct)
              : isCompletedToday
                ? 100
                : storedPct;
            const statusLabel = isWatchingThis
              ? 'Playing'
              : isCompletedToday
                ? 'Watched Today'
                : cardPct > 0
                  ? `${cardPct}% Watched`
                  : 'Ready to Watch';
            const buttonEnabled = canWatchVerified || canLaunchPreview;
            const buttonText = canWatchVerified
              ? isCompletedToday
                ? 'Watch Again'
                : 'Watch Video'
              : 'Preview Video';
            return (
              <article key={v.id} className="ai-ads-video-card" data-testid={`ai-video-card-${v.id}`}>
                <div className="ai-ads-thumb-wrap">
                  {!thumbFailedIds[v.id] ? (
                    <img
                      src={v.thumbnailUrl}
                      alt={`${v.title} poster`}
                      loading="lazy"
                      decoding="async"
                      className="ai-ads-thumb"
                      onError={() => setThumbFailedIds((prev) => ({ ...prev, [v.id]: true }))}
                    />
                  ) : (
                    <div className="ai-ads-thumb-fallback" aria-hidden="true">
                      <Play size={28} />
                      <span>{v.title}</span>
                    </div>
                  )}
                  <span className="ai-ads-duration-tag">{formatVideoDuration(v.durationSec)}</span>
                  <span className="ai-ads-theme-tag">{AI_AD_THEME_LABELS[v.theme]}</span>
                  <span
                    className={`ai-ads-status-tag ${isCompletedToday ? 'is-done' : isWatchingThis ? 'is-live' : ''}`}
                    data-testid={`ai-video-status-${v.id}`}
                  >
                    {isCompletedToday && <CheckCircle2 size={11} />}
                    <span>{statusLabel}</span>
                  </span>
                </div>

                <div className="ai-ads-video-body">
                  <div>
                    <h4>{v.title}</h4>
                    <p className="dim">{v.description || 'Original CETY promotional showcase video.'}</p>
                  </div>

                  <div className="ai-ads-card-progress" aria-label={`Playback progress for ${v.title}`}>
                    <div className="ai-ads-card-progress-meta">
                      <span>{statusLabel}</span>
                      <span>{cardPct}%</span>
                    </div>
                    <div className="ai-ads-progress-bar is-card">
                      <i style={{ width: `${cardPct}%` }} />
                    </div>
                  </div>

                  <div className="ai-ads-video-foot">
                    <span className="ai-ads-origin-mini">{v.resolution || '16:9 HD'} &middot; MP4</span>
                    <button
                      type="button"
                      className="btn sm primary"
                      disabled={!buttonEnabled}
                      title={eligibilityReason || `Watch ${v.title}`}
                      onClick={() => void handleStartVideo(v)}
                      data-testid={`watch-ai-video-${v.id}`}
                    >
                      {busyThis ? (
                        <>
                          <LoaderSpinnerIcon size={14} />
                          <span>Reserving…</span>
                        </>
                      ) : (
                        <>
                          <Play size={14} />
                          <span>{buttonText}</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Protected Admin Video Management Panel (Verified Admin Only) */}
      {aiState?.isAdmin && (
        <section className="ai-ads-admin-panel" data-testid="ai-ads-admin-panel">
          <div className="ai-ads-admin-head">
            <div>
              <span className="ai-ads-origin-badge">
                <ShieldCheck size={13} color="#2563eb" />
                <span>Admin Video Management</span>
              </span>
              <h3>Manage &amp; Validate Original CETY Promotional Videos</h3>
            </div>
            <button
              type="button"
              className="btn sm ghost"
              onClick={() => setAdminOpen((prev) => !prev)}
            >
              {adminOpen ? 'Hide Admin Studio' : 'Open Admin Studio'}
            </button>
          </div>

          {adminOpen && (
            <div className="ai-ads-admin-body">
              {!adminConfigured && (
                <div className="ads-inline-notice is-error">
                  <ShieldAlert size={16} />
                  <div className="ads-notice-copy">
                    <span>
                      Firebase Admin SDK credentials (FIREBASE_SERVICE_ACCOUNT_JSON or FIREBASE_CLIENT_EMAIL /
                      FIREBASE_PRIVATE_KEY) must be configured in environment variables before saving or publishing
                      videos.
                    </span>
                  </div>
                </div>
              )}

              {adminFeedback && (
                <div className={`ads-inline-notice ${adminFeedback.ok ? 'is-ok' : 'is-error'}`}>
                  {adminFeedback.ok ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
                  <div className="ads-notice-copy">
                    <span>{adminFeedback.text}</span>
                  </div>
                </div>
              )}

              <form className="ai-ads-admin-form" onSubmit={(e) => void handleAdminUpsert(e)}>
                <div className="ai-ads-form-row">
                  <label>
                    <span>Video ID (slug)</span>
                    <input
                      type="text"
                      required
                      pattern="^[a-z0-9][a-z0-9_-]{2,63}$"
                      placeholder="cety_smart_city_01"
                      value={draft.id}
                      onChange={(e) => setDraft((d) => ({ ...d, id: e.target.value.toLowerCase() }))}
                    />
                  </label>
                  <label>
                    <span>Title</span>
                    <input
                      type="text"
                      required
                      minLength={3}
                      maxLength={90}
                      placeholder="Modern Smart City Skyline"
                      value={draft.title}
                      onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
                    />
                  </label>
                </div>

                <div className="ai-ads-form-row">
                  <label>
                    <span>Theme</span>
                    <select
                      value={draft.theme}
                      onChange={(e) => setDraft((d) => ({ ...d, theme: e.target.value as AiAdTheme }))}
                    >
                      {(Object.keys(AI_AD_THEME_LABELS) as AiAdTheme[]).map((k) => (
                        <option key={k} value={k}>
                          {AI_AD_THEME_LABELS[k]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span>Duration (seconds, 5–180)</span>
                    <input
                      type="number"
                      min={5}
                      max={180}
                      required
                      value={draft.durationSec}
                      onChange={(e) => setDraft((d) => ({ ...d, durationSec: Number(e.target.value) || 20 }))}
                    />
                  </label>
                </div>

                <div className="ai-ads-form-row">
                  <label>
                    <span>Video URL (HTTPS or /promo-videos/*.mp4)</span>
                    <input
                      type="text"
                      required
                      placeholder="/promo-videos/smart-city.mp4"
                      value={draft.videoUrl}
                      onChange={(e) => setDraft((d) => ({ ...d, videoUrl: e.target.value }))}
                    />
                  </label>
                  <label>
                    <span>Thumbnail URL (HTTPS or /promo-videos/*.webp)</span>
                    <input
                      type="text"
                      required
                      placeholder="/promo-videos/smart-city.webp"
                      value={draft.thumbnailUrl}
                      onChange={(e) => setDraft((d) => ({ ...d, thumbnailUrl: e.target.value }))}
                    />
                  </label>
                </div>

                <label>
                  <span>Description</span>
                  <input
                    type="text"
                    maxLength={280}
                    placeholder="Original CETY promotional video showcasing clean energy transit and skyscrapers."
                    value={draft.description}
                    onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
                  />
                </label>

                <div className="ai-ads-admin-form-acts">
                  <button type="submit" className="btn sm primary" disabled={!adminConfigured || adminBusyKey === 'upsert'}>
                    {adminBusyKey === 'upsert' ? 'Saving…' : 'Save Video Draft'}
                  </button>
                  <button type="button" className="btn sm ghost" onClick={() => setDraft(EMPTY_ADMIN_DRAFT)}>
                    Reset Form
                  </button>
                  <button
                    type="button"
                    className="btn sm ghost"
                    disabled={adminLoading}
                    onClick={() => void loadAdminCatalog()}
                  >
                    {adminLoading ? 'Refreshing…' : 'Reload List'}
                  </button>
                </div>
              </form>

              {testingVideo && (
                <div className="ai-ads-browser-tester">
                  <b>Testing Browser Playback: {testingVideo.title}</b>
                  <video
                    ref={testVideoRef}
                    src={testingVideo.videoUrl}
                    poster={testingVideo.thumbnailUrl}
                    muted
                    playsInline
                    preload="auto"
                    controls
                    className="ai-ads-test-video"
                  />
                </div>
              )}

              <div className="ai-ads-admin-list">
                {adminVideos.length === 0 ? (
                  <p className="dim">No CETY promotional video entries added yet.</p>
                ) : (
                  adminVideos.map((v) => {
                    const readyToPublish = isVideoReadyForPublishing(v);
                    return (
                      <div key={v.id} className="ai-ads-admin-row">
                        <div className="ai-ads-admin-row-info">
                          <div className="ai-ads-admin-row-title">
                            <b>{v.title}</b>
                            <span className={`ads-chip ${v.published ? 'ok' : readyToPublish ? 'warn' : 'wait'}`}>
                              {v.published ? 'Published' : v.validationStatus}
                            </span>
                          </div>
                          <small className="dim">
                            ID: {v.id} &middot; {formatVideoDuration(v.durationSec)} &middot; {v.resolution || 'Unverified resolution'}
                          </small>
                          {v.validationErrors.length > 0 && (
                            <small className="ai-ads-err-txt">{v.validationErrors.join(' | ')}</small>
                          )}
                        </div>

                        <div className="ai-ads-admin-row-acts">
                          <button
                            type="button"
                            className="btn sm ghost"
                            disabled={!adminConfigured || Boolean(adminBusyKey)}
                            onClick={() =>
                              setDraft({
                                id: v.id,
                                title: v.title,
                                description: v.description,
                                theme: v.theme,
                                videoUrl: v.videoUrl,
                                thumbnailUrl: v.thumbnailUrl,
                                durationSec: v.durationSec,
                                codec: v.codec,
                              })
                            }
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="btn sm ghost"
                            disabled={!adminConfigured || Boolean(adminBusyKey)}
                            onClick={() => void handleAdminServerCheck(v.id)}
                          >
                            {adminBusyKey === `srv:${v.id}` ? 'Checking…' : '1. Server Check'}
                          </button>
                          <button
                            type="button"
                            className="btn sm ghost"
                            disabled={!adminConfigured || !v.serverCheckedAtMs || Boolean(testingVideo)}
                            onClick={() => handleStartBrowserTest(v)}
                          >
                            2. Playback Test
                          </button>
                          <button
                            type="button"
                            className={`btn sm ${v.published ? 'ghost' : 'mint'}`}
                            disabled={!adminConfigured || (!v.published && !readyToPublish) || Boolean(adminBusyKey)}
                            onClick={() => void handleAdminPublishToggle(v)}
                          >
                            {v.published ? 'Unpublish' : '3. Publish'}
                          </button>
                          <button
                            type="button"
                            className="btn sm ghost"
                            disabled={!adminConfigured || Boolean(adminBusyKey)}
                            onClick={() => void handleAdminDelete(v.id)}
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Real Browser Video Playback Modal */}
      {activeVideo && (activeSession || isPreviewPlayback) && (
        <div
          className="modal ai-ads-player-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`Watching ${activeVideo.title}`}
        >
          <div className="card ai-ads-player-modal">
            <div className="ai-ads-player-top">
              <div>
                <span className="ai-ads-origin-badge">
                  <Sparkles size={12} color="#059669" />
                  <span>
                    {isPreviewPlayback ? 'CETY Showcase Preview (No Reward Credit)' : 'Original CETY Promotional Videos'}
                  </span>
                </span>
                <h3>{activeVideo.title}</h3>
              </div>
              <button
                type="button"
                className="btn sm ghost"
                aria-label="Close video player"
                onClick={() => void handleCloseOrCancelModal(false)}
              >
                <X size={16} />
                <span>{playerCompleteNote || isPreviewPlayback ? 'Close' : 'Cancel'}</span>
              </button>
            </div>

            {isPreviewPlayback && (
              <div className="ads-inline-notice">
                <Info size={16} />
                <div className="ads-notice-copy">
                  <span>
                    {!uid
                      ? 'Preview mode: sign in with a cloud account to count completions toward daily limits and milestones.'
                      : !adminConfigured
                        ? 'Preview mode: server Firebase Admin SDK credentials are not configured yet, so this preview does not credit rewards.'
                        : 'Preview mode: daily slot limit reached or global inventory full — playback runs without reward credit.'}
                  </span>
                </div>
              </div>
            )}

            <div className="ai-ads-video-stage">
              <video
                ref={videoRef}
                src={activeVideo.videoUrl}
                poster={activeVideo.thumbnailUrl}
                playsInline
                muted={playerMuted}
                preload="auto"
                className="ai-ads-video-el"
                onLoadedMetadata={(e) => {
                  const el = e.currentTarget;
                  if (el.videoWidth <= 0 || el.videoHeight <= 0) {
                    setPlayerError('Video has no visible video track.');
                    return;
                  }
                  if (Number.isFinite(el.duration) && el.duration > 0) {
                    setPlayerDurationSec(el.duration);
                  }
                }}
                onCanPlay={() => {
                  setPlayerReady(true);
                  const el = videoRef.current;
                  if (el && el.paused && !playerCompleteNote && !playerError) {
                    void el.play().catch(() => {
                      // Autoplay fallback handled by user Play button overlay
                    });
                  }
                }}
                onPlay={() => setPlayerPlaying(true)}
                onPause={() => setPlayerPlaying(false)}
                onSeeking={(e) => {
                  if (isPreviewPlayback || !activeSession) return;
                  const el = e.currentTarget;
                  if (el.currentTime > maxWatchedRef.current + 1.5) {
                    el.currentTime = maxWatchedRef.current;
                  }
                }}
                onTimeUpdate={(e) => {
                  const el = e.currentTarget;
                  const cur = el.currentTime || 0;
                  const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : activeVideo.durationSec;
                  if (cur > maxWatchedRef.current) {
                    maxWatchedRef.current = cur;
                  }
                  setPlayerCurrentSec(cur);
                  if (dur > 0) {
                    const pct = Math.min(100, Math.round((cur / dur) * 100));
                    setCardProgressPct((prev) => ({
                      ...prev,
                      [activeVideo.id]: Math.max(prev[activeVideo.id] ?? 0, pct),
                    }));
                  }
                  if (activeSession && !isPreviewPlayback) {
                    const now = Date.now();
                    if (now - lastSyncedProgressAtRef.current >= 4000) {
                      lastSyncedProgressAtRef.current = now;
                      void syncProgressNow(activeSession.sessionId, cur);
                    }
                  }
                }}
                onEnded={() => {
                  setCardProgressPct((prev) => ({ ...prev, [activeVideo.id]: 100 }));
                  if (isPreviewPlayback || !activeSession) {
                    setPlayerCompleteNote('Preview playback finished cleanly (no reward claimed in preview mode).');
                    return;
                  }
                  const watched = Math.max(maxWatchedRef.current, playerCurrentSec, minReqWatchSec);
                  void attemptCompleteSession(activeSession, activeVideo, watched);
                }}
                onError={() => {
                  if (sessionEndedRef.current) return;
                  sessionEndedRef.current = true;
                  setPlayerError(
                    'This promotional video failed to load or your browser does not support its format. No penalty applied.',
                  );
                  if (activeSession && !isPreviewPlayback) {
                    void endAiAdSessionOnline(activeSession.sessionId, 'failed', 'media_error').then(() => {
                      void loadAiState();
                    });
                  }
                }}
              />

              {!playerReady && !playerError && (
                <div className="ai-ads-stage-overlay">
                  <LoaderSpinnerIcon size={26} />
                  <span>Loading promotional video stream…</span>
                </div>
              )}

              {playerReady && !playerPlaying && !playerCompleteNote && !playerError && (
                <button
                  type="button"
                  className="ai-ads-big-play"
                  onClick={() => {
                    const el = videoRef.current;
                    if (el) void el.play();
                  }}
                >
                  <Play size={26} />
                  <span>Tap to Play Video</span>
                </button>
              )}
            </div>

            {/* Playback Progress & Audio Controls */}
            <div className="ai-ads-player-controls">
              <div className="ai-ads-progress-bar" aria-label="Video completion progress">
                <i style={{ width: `${playbackPct}%` }} />
              </div>
              <div className="ai-ads-player-meta">
                <span>
                  {formatVideoDuration(playerCurrentSec)} / {formatVideoDuration(playerDurationSec || activeVideo.durationSec)}
                  {!isPreviewPlayback && activeSession ? ` · Min required: ${minReqWatchSec}s` : ' · Preview'}
                </span>
                <button
                  type="button"
                  className="btn sm ghost"
                  onClick={() => setPlayerMuted((m) => !m)}
                >
                  {playerMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}
                  <span>{playerMuted ? 'Unmute' : 'Sound On'}</span>
                </button>
              </div>
            </div>

            {playerBusyComplete && (
              <div className="ads-inline-notice is-loading">
                <LoaderSpinnerIcon size={16} />
                <div className="ads-notice-copy">
                  <span>Verifying video completion with server…</span>
                </div>
              </div>
            )}

            {playerCompleteNote && (
              <div className="ads-inline-notice is-ok" data-testid="ai-ad-completed-banner">
                <CheckCircle2 size={17} />
                <div className="ads-notice-copy">
                  <b>{playerCompleteNote}</b>
                  <span>
                    {isPreviewPlayback
                      ? 'Playback verified locally.'
                      : 'Your daily limit and cumulative milestone counter have been updated on the server.'}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn sm mint"
                  onClick={() => void handleCloseOrCancelModal(false)}
                >
                  Done
                </button>
              </div>
            )}

            {playerError && (
              <div className="ads-inline-notice is-error" role="alert">
                <AlertTriangle size={17} />
                <div className="ads-notice-copy">
                  <span>{playerError}</span>
                </div>
                <button
                  type="button"
                  className="btn sm ghost"
                  onClick={() => void handleCloseOrCancelModal(true, 'player_error_closed')}
                >
                  Close
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
