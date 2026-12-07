import React, { memo, useCallback, useEffect, useMemo, useState } from 'react';
import {
  AD_MILESTONES,
  DAILY_AD_LIMIT,
  formatAdCountdown,
  type AdMilestoneId,
  type AdWeeklySubscriptionChoice,
} from '../../game/ads';
import {
  GLOBAL_AI_AD_DAILY_LIMIT,
  type AiAdRestrictionInfo,
  type AiAdSystemStatePayload,
} from '../../game/aiAds';
import { QUEUE_SUBSCRIPTIONS, SUBSCRIPTIONS } from '../../game/constants';
import { getActiveQueueSubscription, getActiveSubscription } from '../../game/rules';
import type { GameState } from '../../game/types';
import type { AdsProgressPayload, AdsStatusPayload } from '../../firebase/api';
import type { LegalDocId } from '../legal/LegalPages';
import { AiPromoVideosSection } from '../ads/AiPromoVideosSection';
import {
  AlertTriangle,
  BuddyCoinIcon,
  CheckCircle2,
  Clock,
  Crown,
  GemDiamondIcon,
  LoaderSpinnerIcon,
  Lock,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from '../GameIcons';

function usePktCountdownText(nextResetAtMs: number, serverOffsetMs: number): string {
  const [nowMs, setNowMs] = useState<number>(() => Date.now() + serverOffsetMs);

  useEffect(() => {
    setNowMs(Date.now() + serverOffsetMs);
    if (nextResetAtMs <= 0) return;
    const id = window.setInterval(() => {
      setNowMs(Date.now() + serverOffsetMs);
    }, 1000);
    return () => window.clearInterval(id);
  }, [nextResetAtMs, serverOffsetMs]);

  if (nextResetAtMs <= 0) return '--h --m --s';
  return formatAdCountdown(Math.max(0, nextResetAtMs - nowMs));
}

const KarachiCountdownCard: React.FC<{
  nextResetAtMs: number;
  karachiDayKey: string;
  serverOffsetMs: number;
}> = memo(({ nextResetAtMs, karachiDayKey, serverOffsetMs }) => {
  const countdownText = usePktCountdownText(nextResetAtMs, serverOffsetMs);
  return (
    <div className="ads-stat-card ads-stat-card-wide">
      <small>Next Reset (Asia/Karachi)</small>
      <b className="ads-countdown-val" data-testid="ads-reset-countdown">
        <Clock size={15} />
        <span>{countdownText}</span>
      </b>
      <span>00:00 PKT ({karachiDayKey})</span>
    </div>
  );
});
KarachiCountdownCard.displayName = 'KarachiCountdownCard';

const KarachiCountdownInline: React.FC<{
  nextResetAtMs: number;
  serverOffsetMs: number;
}> = memo(({ nextResetAtMs, serverOffsetMs }) => {
  const countdownText = usePktCountdownText(nextResetAtMs, serverOffsetMs);
  return <b>{countdownText}</b>;
});
KarachiCountdownInline.displayName = 'KarachiCountdownInline';

interface AdsTabProps {
  state: GameState;
  uid: string | null;
  isOnline: boolean;
  serverOffsetMs: number;
  adsProgress: AdsProgressPayload | null;
  adsServerStatus?: AdsStatusPayload | null;
  adsLoading: boolean;
  adsError: string | null;
  onRefreshProgress: (options?: { force?: boolean }) => void;
  onReconcileAds?: () => Promise<{
    ok: boolean;
    message: string;
    pendingSubscriptionChoice?: boolean;
  }>;
  onClaimMilestone: (
    milestoneId: AdMilestoneId,
    choice?: AdWeeklySubscriptionChoice,
  ) => Promise<{ ok: boolean; message: string }>;
  onOpenLogin: () => void;
  onOpenLegalDoc: (docId: LegalDocId) => void;
  onRestrictionTriggered?: (info: AiAdRestrictionInfo) => void;
}

export const AdsTab: React.FC<AdsTabProps> = ({
  state,
  uid,
  isOnline,
  serverOffsetMs,
  adsProgress,
  adsServerStatus,
  adsLoading,
  adsError,
  onRefreshProgress,
  onReconcileAds,
  onClaimMilestone,
  onOpenLogin,
  onOpenLegalDoc,
  onRestrictionTriggered,
}) => {
  const [aiStateSnapshot, setAiStateSnapshot] = useState<AiAdSystemStatePayload | null>(null);
  const [aiSyncNonce, setAiSyncNonce] = useState(0);
  const [aiSyncing, setAiSyncing] = useState(false);
  const [reconciling, setReconciling] = useState(false);

  const [weeklyModalOpen, setWeeklyModalOpen] = useState(false);
  const [selectedChoice, setSelectedChoice] = useState<AdWeeklySubscriptionChoice>('monthly');
  const [weeklyConfirmStep, setWeeklyConfirmStep] = useState(false);
  const [claimBusyId, setClaimBusyId] = useState<AdMilestoneId | null>(null);
  const [claimFeedback, setClaimFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const serverStatus = adsServerStatus ?? adsProgress?.status ?? null;
  const dailyLimit =
    aiStateSnapshot?.playerProgress?.dailyLimit ??
    adsProgress?.dailyLimit ??
    serverStatus?.dailyLimit ??
    DAILY_AD_LIMIT;

  const hasVerifiedPlayerData = Boolean(
    !uid || adsProgress || aiStateSnapshot?.playerProgress?.authenticated,
  );

  const todayViewedVideos = Math.min(
    dailyLimit,
    Math.max(
      adsProgress?.todayVerifiedAds ?? 0,
      aiStateSnapshot?.playerProgress?.todayCompletedAds ?? 0,
    ),
  );
  const remainingToday = Math.max(0, dailyLimit - todayViewedVideos);
  const cumulativeCompleted = Math.max(
    adsProgress?.cumulativeVerifiedAds ?? 0,
    aiStateSnapshot?.playerProgress?.cumulativeCompletedAds ?? 0,
    todayViewedVideos,
  );

  const globalInv = aiStateSnapshot?.globalInventory;
  const globalLimit = globalInv?.totalSlots ?? serverStatus?.globalDailyLimit ?? GLOBAL_AI_AD_DAILY_LIMIT;
  const globalCompleted = globalInv?.completedCount ?? 0;
  const globalReserved = globalInv?.activeReservedCount ?? 0;
  const globalRemaining = globalInv?.remainingSlots ?? globalLimit;
  const globalExhausted = Boolean(globalInv?.exhausted);

  const nextResetAtMs = Math.max(
    adsProgress?.nextResetAtMs ?? 0,
    aiStateSnapshot?.nextResetAtMs ?? 0,
    serverStatus?.nextResetAtMs ?? 0,
  );
  const karachiDayKey =
    aiStateSnapshot?.karachiDayKey ||
    adsProgress?.karachiDayKey ||
    serverStatus?.karachiDayKey ||
    '--';

  const adminConfigured = Boolean(
    aiStateSnapshot?.adminConfigured ?? serverStatus?.adminConfigured,
  );
  const adminConfigKnown = Boolean(serverStatus || aiStateSnapshot);
  const adminSetupNotice =
    uid && adminConfigKnown && !adminConfigured && !adsError
      ? serverStatus?.adminConfigIssue ||
        'Server Ads Progress sync is unavailable because Firebase Admin SDK credentials are not configured on the server.'
      : null;

  const ultimatePlanDef = useMemo(() => SUBSCRIPTIONS.find((x) => x.id === 'monthly'), []);
  const weeklyQueueDef = useMemo(() => QUEUE_SUBSCRIPTIONS.find((x) => x.id === 'q_7d'), []);
  const refNowMs = Date.now() + serverOffsetMs;
  const activeSub = getActiveSubscription(state, refNowMs);
  const activeQueue = getActiveQueueSubscription(state, refNowMs);

  const isBusyRefreshing = adsLoading || aiSyncing || reconciling;

  const handleUnifiedRefresh = useCallback(() => {
    onRefreshProgress({ force: true });
    setAiSyncNonce((n) => n + 1);
  }, [onRefreshProgress]);

  const handleReconcileSync = useCallback(async () => {
    if (!onReconcileAds || reconciling) return;
    setReconciling(true);
    setClaimFeedback(null);
    try {
      const res = await onReconcileAds();
      setClaimFeedback({ ok: res.ok, text: res.message });
      setAiSyncNonce((n) => n + 1);
      if (res.ok && res.pendingSubscriptionChoice) {
        setWeeklyConfirmStep(false);
        setWeeklyModalOpen(true);
      }
    } finally {
      setReconciling(false);
    }
  }, [onReconcileAds, reconciling]);

  const handleRestrictionCallback = useCallback(
    (info: AiAdRestrictionInfo) => {
      onRestrictionTriggered?.(info);
    },
    [onRestrictionTriggered],
  );

  const handleDirectMilestoneClaim = async (milestoneId: AdMilestoneId) => {
    if (milestoneId === 'weekly_sub_30') {
      setWeeklyConfirmStep(false);
      setWeeklyModalOpen(true);
      return;
    }
    setClaimBusyId(milestoneId);
    setClaimFeedback(null);
    try {
      const res = await onClaimMilestone(milestoneId);
      setClaimFeedback({ ok: res.ok, text: res.message });
    } finally {
      setClaimBusyId(null);
    }
  };

  const handleConfirmWeeklySubscriptionClaim = async () => {
    setClaimBusyId('weekly_sub_30');
    setClaimFeedback(null);
    try {
      const res = await onClaimMilestone('weekly_sub_30', selectedChoice);
      setClaimFeedback({ ok: res.ok, text: res.message });
      if (res.ok) {
        setWeeklyModalOpen(false);
        setWeeklyConfirmStep(false);
      }
    } finally {
      setClaimBusyId(null);
    }
  };

  return (
    <div className="ads-dash" data-testid="ads-dashboard">
      {/* Unified Header Card */}
      <section className="ads-hero-card">
        <div className="ads-hero-top-row">
          <div className="ads-hero-kicker">
            <Sparkles size={14} color="#059669" />
            <span>Original CETY Promotional Videos &middot; Separate From Daily Rewards</span>
          </div>
          <div className="ads-hero-actions">
            {uid && onReconcileAds && (
              <button
                type="button"
                className="btn sm ghost ads-refresh-btn"
                disabled={isBusyRefreshing || !isOnline}
                onClick={() => void handleReconcileSync()}
                aria-label="Sync and reconcile verified ad rewards"
              >
                <ShieldCheck size={14} />
                <span>{reconciling ? 'Reconciling…' : 'Sync Rewards'}</span>
              </button>
            )}
            <button
              type="button"
              className="btn sm ghost ads-refresh-btn"
              disabled={isBusyRefreshing}
              onClick={handleUnifiedRefresh}
              aria-label="Sync CETY AI promotional videos and milestone progress"
            >
              {isBusyRefreshing ? <LoaderSpinnerIcon size={14} /> : <RefreshCw size={14} />}
              <span>{isBusyRefreshing ? 'Syncing…' : 'Refresh'}</span>
            </button>
          </div>
        </div>

        <div className="ads-hero-main">
          <div className="ads-hero-copy">
            <h1 className="ads-hero-title">CETY AI Promotional Videos</h1>
            <p>
              Watch original Country Economy Tycoon showcases and unlock cumulative rewards: +50 Diamonds at 5
              verified ads, +5 Buddy Coins at 15 verified ads, and choose ONE free 7-day subscription at 30
              cumulative verified ads.
            </p>
          </div>

          {!uid && (
            <div className="ads-hero-actions">
              <button type="button" className="btn primary ads-watch-cta" onClick={onOpenLogin}>
                <Lock size={15} />
                <span>Sign In to Track Rewards</span>
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Unified KPI Grid */}
      <section className="ads-stats-grid" aria-label="CETY AI Promotional Video Progress & Limits">
        <div className="ads-stat-card">
          <small>Today&apos;s Viewed</small>
          <b className="ads-stat-val-num" data-testid="ads-today-progress">
            {hasVerifiedPlayerData ? `${todayViewedVideos} / ${dailyLimit}` : `-- / ${dailyLimit}`}
          </b>
          <span>Max {dailyLimit} videos per PKT day</span>
        </div>

        <div className="ads-stat-card">
          <small>Remaining Today</small>
          <b className="ads-stat-val-num" data-testid="ads-remaining-today">
            {hasVerifiedPlayerData ? remainingToday : '--'}
          </b>
          <span>
            {!hasVerifiedPlayerData
              ? 'Unavailable until sync succeeds'
              : remainingToday <= 0
                ? 'Daily cap reached'
                : `${remainingToday} available for credit`}
          </span>
        </div>

        <div className="ads-stat-card">
          <small>Global Daily Pool</small>
          <b className="ads-stat-val-num" data-testid="ai-ads-global-inventory">
            {globalCompleted + globalReserved} / {globalLimit}
          </b>
          <span>
            {globalExhausted
              ? 'Full until midnight PKT'
              : `${globalRemaining} global ${globalRemaining === 1 ? 'slot' : 'slots'} left`}
          </span>
        </div>

        <div className="ads-stat-card">
          <small>Cumulative Videos</small>
          <b className="ads-stat-val-num" data-testid="ads-cumulative-progress">
            {hasVerifiedPlayerData ? cumulativeCompleted : '--'}
          </b>
          <span>Carries permanently across days</span>
        </div>

        <KarachiCountdownCard
          nextResetAtMs={nextResetAtMs}
          karachiDayKey={karachiDayKey}
          serverOffsetMs={serverOffsetMs}
        />
      </section>

      {/* Daily Limit / Global Exhausted / Error Feedback Banners */}
      {uid && hasVerifiedPlayerData && remainingToday <= 0 && (
        <div className="ads-inline-notice is-limit" role="status" data-testid="ads-daily-limit-banner">
          <Clock size={17} />
          <div className="ads-notice-copy">
            <b>Daily Viewing Limit Reached ({todayViewedVideos}/{dailyLimit})</b>
            <span>
              You have completed today&apos;s {dailyLimit}-video reward limit. New reward views unlock in{' '}
              <KarachiCountdownInline nextResetAtMs={nextResetAtMs} serverOffsetMs={serverOffsetMs} /> (00:00
              Asia/Karachi). Unlocked milestones below remain claimable anytime, and preview playback stays
              available.
            </span>
          </div>
        </div>
      )}

      {uid && adsLoading && !adsProgress && !adsError && (
        <div className="ads-inline-notice is-loading" role="status" data-testid="ads-loading-banner">
          <LoaderSpinnerIcon size={17} />
          <div className="ads-notice-copy">
            <b>Syncing Ads Progress…</b>
            <span>Loading your server-verified daily count, cumulative progress, and milestone claims.</span>
          </div>
        </div>
      )}

      {adminSetupNotice && (
        <div className="ads-inline-notice is-error" role="alert" data-testid="ads-admin-config-notice">
          <AlertTriangle size={17} />
          <div className="ads-notice-copy">
            <b>Progress Sync Issue</b>
            <span>{adminSetupNotice}</span>
          </div>
          {!isBusyRefreshing && (
            <div className="ads-hero-actions">
              <button
                type="button"
                className="btn sm ghost ads-retry-btn"
                onClick={handleUnifiedRefresh}
              >
                Retry Sync
              </button>
            </div>
          )}
        </div>
      )}

      {adsError && (
        <div className="ads-inline-notice is-error" role="alert">
          <AlertTriangle size={17} />
          <div className="ads-notice-copy">
            <b>Progress Sync Issue</b>
            <span>{adsError}</span>
          </div>
          {!isBusyRefreshing && (
            <div className="ads-hero-actions">
              {uid && onReconcileAds && (
                <button
                  type="button"
                  className="btn sm ghost ads-retry-btn"
                  onClick={() => void handleReconcileSync()}
                >
                  Sync Rewards
                </button>
              )}
              <button
                type="button"
                className="btn sm ghost ads-retry-btn"
                onClick={handleUnifiedRefresh}
              >
                Retry
              </button>
            </div>
          )}
        </div>
      )}

      {claimFeedback && (
        <div className={`ads-inline-notice ${claimFeedback.ok ? 'is-ok' : 'is-error'}`} role="status">
          {claimFeedback.ok ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
          <div className="ads-notice-copy">
            <span>{claimFeedback.text}</span>
          </div>
        </div>
      )}

      {/* Original CETY AI Promotional Videos Library, HTML5 Player & Admin Studio */}
      <AiPromoVideosSection
        uid={uid}
        isOnline={isOnline}
        serverOffsetMs={serverOffsetMs}
        hideHeaderAndStats
        syncNonce={aiSyncNonce}
        overrideTodayCount={hasVerifiedPlayerData ? todayViewedVideos : undefined}
        onLoadingChange={setAiSyncing}
        onStateSync={setAiStateSnapshot}
        onRefreshAdsProgress={onRefreshProgress}
        onOpenLogin={onOpenLogin}
        onRestrictionTriggered={handleRestrictionCallback}
      />

      {/* Cumulative Milestone Cards (Permanent across daily resets; claimable even at 5/5) */}
      <section className="ads-milestones-sec">
        <div className="ads-sec-head">
          <div className="ads-sec-title-wrap">
            <h3>Verified Ad Milestones</h3>
            <small className="dim">
              Cumulative across all days (5, 15, and 30 verified ads). Claim unlocked rewards even if today&apos;s
              5/5 daily limit is reached.
            </small>
          </div>
          {adminConfigured && (
            <span className="ads-verified-chip">
              <ShieldCheck size={13} />
              <span>Server Verified</span>
            </span>
          )}
        </div>

        <div className="ads-milestones-grid">
          {AD_MILESTONES.map((m) => {
            const claimState = adsProgress?.claims?.[m.id];
            const claimed = Boolean(claimState?.claimed);
            const pct = hasVerifiedPlayerData
              ? Math.min(100, Math.round((cumulativeCompleted / m.requiredAds) * 100))
              : 0;
            const unlocked = hasVerifiedPlayerData && cumulativeCompleted >= m.requiredAds;
            const canTriggerLogin = !uid && unlocked && !claimed;
            const canClaim = Boolean(
              canTriggerLogin ||
                (uid && isOnline && adminConfigured && unlocked && !claimed && claimBusyId !== m.id),
            );
            const blockedReasonLabel = !isOnline
              ? 'Offline · Connect to Claim'
              : adminConfigKnown && !adminConfigured
                ? 'Server Sync Unavailable'
                : 'Syncing Progress…';

            return (
              <article
                key={m.id}
                className={`ads-milestone-card${claimed ? ' is-claimed' : unlocked ? ' is-ready' : ''}`}
                data-testid={`ads-milestone-${m.id}`}
              >
                <div className="ads-milestone-top">
                  <span className="ads-milestone-req">{m.requiredAds} Ads</span>
                  <span className={`ads-milestone-badge ${claimed ? 'claimed' : unlocked ? 'ready' : 'locked'}`}>
                    {claimed
                      ? 'Claimed'
                      : unlocked
                        ? 'Ready to Claim'
                        : hasVerifiedPlayerData
                          ? `${cumulativeCompleted}/${m.requiredAds}`
                          : `--/${m.requiredAds}`}
                  </span>
                </div>

                <h4>{m.title}</h4>
                <p className="dim">{m.subtitle}</p>

                <div className="ads-reward-box">
                  {m.rewardKind === 'buddy_coins' && (
                    <>
                      <BuddyCoinIcon size={20} className={unlocked && !claimed ? 'li-reward-ready' : 'li-buddy-gleam'} />
                      <b>+{m.buddyCoins} Buddy Coins</b>
                    </>
                  )}
                  {m.rewardKind === 'diamonds' && (
                    <>
                      <GemDiamondIcon size={20} className={unlocked && !claimed ? 'li-reward-ready' : 'li-gem-gleam'} />
                      <b>+{m.diamonds} Diamonds</b>
                    </>
                  )}
                  {m.rewardKind === 'weekly_subscription' && (
                    <>
                      <Crown size={20} color="#d97706" className={unlocked && !claimed ? 'li-reward-ready' : undefined} />
                      <b>Choose 1 Weekly Plan (7 Days &middot; Free)</b>
                    </>
                  )}
                </div>

                {m.rewardKind === 'weekly_subscription' && claimed && claimState?.choice && (
                  <small className="ads-chosen-note">
                    Selected:{' '}
                    {claimState.choice === 'monthly'
                      ? ultimatePlanDef?.n || 'Ultimate Plan'
                      : weeklyQueueDef?.n || 'Weekly Mega Queue'}
                  </small>
                )}

                <div className="ui-progress" aria-label={`${m.title} progress`}>
                  <i
                    style={{
                      width: `${pct}%`,
                      background: claimed
                        ? 'linear-gradient(90deg, #10b981, #34d399)'
                        : 'linear-gradient(90deg, #3b82f6, #6366f1)',
                    }}
                  />
                </div>

                <button
                  type="button"
                  className={`btn sm ads-claim-btn ${claimed ? 'ghost' : canClaim && unlocked ? 'mint' : 'ghost'}`}
                  disabled={!canClaim}
                  onClick={() => {
                    if (canTriggerLogin) {
                      onOpenLogin();
                      return;
                    }
                    void handleDirectMilestoneClaim(m.id);
                  }}
                >
                  {claimed ? (
                    <>
                      <CheckCircle2 size={14} />
                      <span>Claimed</span>
                    </>
                  ) : claimBusyId === m.id ? (
                    <>
                      <LoaderSpinnerIcon size={14} />
                      <span>Claiming…</span>
                    </>
                  ) : canTriggerLogin ? (
                    <>
                      <Lock size={14} />
                      <span>Sign In to Claim</span>
                    </>
                  ) : unlocked ? (
                    canClaim ? (
                      <span>{m.rewardKind === 'weekly_subscription' ? 'Choose Weekly Plan' : 'Claim Reward'}</span>
                    ) : (
                      <>
                        <AlertTriangle size={14} />
                        <span>{blockedReasonLabel}</span>
                      </>
                    )
                  ) : !hasVerifiedPlayerData && uid ? (
                    <span>{adsLoading ? 'Loading…' : 'Sync Required'}</span>
                  ) : (
                    <>
                      <Lock size={14} />
                      <span>Need {Math.max(0, m.requiredAds - cumulativeCompleted)} more</span>
                    </>
                  )}
                </button>
              </article>
            );
          })}
        </div>
      </section>

      {/* Transparency Footer */}
      <footer className="ads-footer-links">
        <span>CETY Promotional Program &amp; Legal Information:</span>
        <div>
          <button type="button" className="legal-inline-link" onClick={() => onOpenLegalDoc('about')}>
            About
          </button>
          <button type="button" className="legal-inline-link" onClick={() => onOpenLegalDoc('advertising-disclosure')}>
            Advertising Disclosure
          </button>
          <button type="button" className="legal-inline-link" onClick={() => onOpenLegalDoc('privacy')}>
            Privacy Policy
          </button>
          <button type="button" className="legal-inline-link" onClick={() => onOpenLegalDoc('terms')}>
            Terms of Service
          </button>
          <button type="button" className="legal-inline-link" onClick={() => onOpenLegalDoc('contact')}>
            Contact
          </button>
        </div>
      </footer>

      {/* 30-Ad Milestone Weekly Subscription Selector & Confirmation Modal */}
      {weeklyModalOpen && (
        <div
          className="modal"
          role="dialog"
          aria-modal="true"
          aria-label="Choose Your 7-Day Milestone Subscription"
          onClick={() => {
            if (claimBusyId) return;
            setWeeklyModalOpen(false);
            setWeeklyConfirmStep(false);
          }}
        >
          <div className="card ads-modal-card" onClick={(e) => e.stopPropagation()}>
            <h2>{weeklyConfirmStep ? 'Confirm Subscription Choice' : '30-Ad Milestone · Choose ONE 7-Day Plan'}</h2>
            {!weeklyConfirmStep ? (
              <>
                <p className="dim">
                  Pick ONE of the following 7-day subscriptions for <b>0 Buddy Coins and 0 Diamonds</b>. If the chosen
                  plan is already active, its expiration is extended by 7 days. You can only claim one plan.
                </p>

                <div className="ads-choice-list">
                  <label className={`ads-choice-card${selectedChoice === 'monthly' ? ' on' : ''}`}>
                    <input
                      type="radio"
                      name="ad-weekly-choice"
                      checked={selectedChoice === 'monthly'}
                      onChange={() => setSelectedChoice('monthly')}
                    />
                    <div className="ads-choice-body">
                      <div className="ads-choice-head">
                        <b>{ultimatePlanDef?.n || 'Ultimate Plan'}</b>
                        <span>7 Days &middot; Free</span>
                      </div>
                      <p>{ultimatePlanDef?.d}</p>
                      {activeSub?.def.id === 'monthly' && (
                        <small className="ads-extend-pill">
                          Currently active — will extend expiration by +7 days
                        </small>
                      )}
                    </div>
                  </label>

                  <label className={`ads-choice-card${selectedChoice === 'q_7d' ? ' on' : ''}`}>
                    <input
                      type="radio"
                      name="ad-weekly-choice"
                      checked={selectedChoice === 'q_7d'}
                      onChange={() => setSelectedChoice('q_7d')}
                    />
                    <div className="ads-choice-body">
                      <div className="ads-choice-head">
                        <b>{weeklyQueueDef?.n || 'Weekly Mega Queue'}</b>
                        <span>7 Days &middot; Free</span>
                      </div>
                      <p>{weeklyQueueDef?.d}</p>
                      {activeQueue?.def.id === 'q_7d' && (
                        <small className="ads-extend-pill">
                          Currently active — will extend expiration by +7 days
                        </small>
                      )}
                    </div>
                  </label>
                </div>

                <div className="acts">
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => setWeeklyModalOpen(false)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn primary"
                    onClick={() => setWeeklyConfirmStep(true)}
                  >
                    Review &amp; Confirm
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="ads-confirm-summary">
                  <b>
                    {selectedChoice === 'monthly'
                      ? ultimatePlanDef?.n || 'Ultimate Plan'
                      : weeklyQueueDef?.n || 'Weekly Mega Queue'}
                  </b>
                  <p>
                    Duration: <b>7 Days</b> &middot; Cost: <b>0 Buddy Coins / 0 Diamonds</b>
                  </p>
                  <p className="dim">
                    Once claimed, the 30-Ad milestone is permanently marked claimed and the other plan cannot be
                    claimed for this milestone.
                  </p>
                </div>
                <div className="acts">
                  <button
                    type="button"
                    className="btn ghost"
                    disabled={claimBusyId === 'weekly_sub_30'}
                    onClick={() => setWeeklyConfirmStep(false)}
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    className="btn mint"
                    disabled={claimBusyId === 'weekly_sub_30'}
                    onClick={() => void handleConfirmWeeklySubscriptionClaim()}
                  >
                    {claimBusyId === 'weekly_sub_30' ? (
                      <>
                        <LoaderSpinnerIcon size={14} />
                        <span>Claiming…</span>
                      </>
                    ) : (
                      'Confirm & Activate'
                    )}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
