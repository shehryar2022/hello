import React, { useEffect, useMemo, useState } from 'react';
import {
  AD_MILESTONES,
  DAILY_AD_LIMIT,
  formatAdCountdown,
  type AdMilestoneId,
  type AdWeeklySubscriptionChoice,
} from '../../game/ads';
import { QUEUE_SUBSCRIPTIONS, SUBSCRIPTIONS } from '../../game/constants';
import { getActiveQueueSubscription, getActiveSubscription } from '../../game/rules';
import type { GameState } from '../../game/types';
import type { AdsProgressPayload } from '../../firebase/api';
import type { AiAdRestrictionInfo } from '../../game/aiAds';
import type { LegalDocId } from '../legal/LegalPages';
import { AiPromoVideosSection } from '../ads/AiPromoVideosSection';
import {
  AlertTriangle,
  BuddyCoinIcon,
  CheckCircle2,
  Clock,
  Crown,
  GemDiamondIcon,
  Info,
  LoaderSpinnerIcon,
  Lock,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from '../GameIcons';
import { runGptRewardedSlot, type RewardedAdOutcome } from '../../ads/gptRewardedClient';
import { getClientAdsReadiness } from '../../ads/adsConfig';

interface AdsTabProps {
  state: GameState;
  uid: string | null;
  isOnline: boolean;
  serverOffsetMs: number;
  adsProgress: AdsProgressPayload | null;
  adsLoading: boolean;
  adsError: string | null;
  onRefreshProgress: () => void;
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
  adsLoading,
  adsError,
  onRefreshProgress,
  onClaimMilestone,
  onOpenLogin,
  onOpenLegalDoc,
  onRestrictionTriggered,
}) => {
  const [nowTickMs, setNowTickMs] = useState<number>(() => Date.now() + serverOffsetMs);
  const [optInOpen, setOptInOpen] = useState(false);
  const [optInResolver, setOptInResolver] = useState<((ok: boolean) => void) | null>(null);
  const [adPlaybackBusy, setAdPlaybackBusy] = useState(false);
  const [adOutcomeNote, setAdOutcomeNote] = useState<string | null>(null);
  const [weeklyModalOpen, setWeeklyModalOpen] = useState(false);
  const [selectedChoice, setSelectedChoice] = useState<AdWeeklySubscriptionChoice>('monthly');
  const [weeklyConfirmStep, setWeeklyConfirmStep] = useState(false);
  const [claimBusyId, setClaimBusyId] = useState<AdMilestoneId | null>(null);
  const [claimFeedback, setClaimFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => {
      setNowTickMs(Date.now() + serverOffsetMs);
    }, 1000);
    return () => window.clearInterval(id);
  }, [serverOffsetMs]);

  const clientAds = useMemo(() => getClientAdsReadiness(), []);
  const serverStatus = adsProgress?.status;
  const cumulativeVerifiedAds = adsProgress?.cumulativeVerifiedAds ?? 0;
  const todayVerifiedAds = adsProgress?.todayVerifiedAds ?? 0;
  const dailyLimit = adsProgress?.dailyLimit ?? DAILY_AD_LIMIT;
  const remainingToday = adsProgress?.remainingToday ?? Math.max(0, dailyLimit - todayVerifiedAds);
  const nextResetAtMs = adsProgress?.nextResetAtMs ?? 0;
  const msUntilReset = nextResetAtMs > 0 ? Math.max(0, nextResetAtMs - nowTickMs) : 0;
  const countdownText = nextResetAtMs > 0 ? formatAdCountdown(msUntilReset) : '--h --m --s';

  const verificationOperational = Boolean(serverStatus?.rewardVerificationOperational);
  const gamConfigured = Boolean(serverStatus?.gamConfigured || clientAds.gamAdUnitPath);
  const adsenseConfigured = Boolean(serverStatus?.adsenseConfigured || clientAds.adsenseClient);
  const adminConfigured = Boolean(serverStatus?.adminConfigured);

  const ultimatePlanDef = useMemo(() => SUBSCRIPTIONS.find((x) => x.id === 'monthly'), []);
  const weeklyQueueDef = useMemo(() => QUEUE_SUBSCRIPTIONS.find((x) => x.id === 'q_7d'), []);
  const activeSub = getActiveSubscription(state, nowTickMs);
  const activeQueue = getActiveQueueSubscription(state, nowTickMs);

  const canAttemptWatch =
    Boolean(uid) &&
    isOnline &&
    verificationOperational &&
    gamConfigured &&
    adminConfigured &&
    remainingToday > 0 &&
    !adPlaybackBusy;

  const watchDisabledReason = !uid
    ? 'Sign in with a cloud account to track verified rewarded ads.'
    : !isOnline
      ? 'You are offline. Rewarded ads require an active internet connection.'
      : !verificationOperational
        ? 'Reward verification is currently unavailable on web (GPT Web lacks cryptographic server-side verification signatures). Rewards cannot be credited from browser callbacks.'
        : !adminConfigured
          ? 'Server Firebase Admin configuration is pending.'
          : !gamConfigured
            ? 'Google Ad Manager rewarded ad unit path is not configured yet.'
            : remainingToday <= 0
              ? `Daily limit reached (${dailyLimit}/${dailyLimit}). Resets at 00:00 Asia/Karachi.`
              : null;

  const handleWatchRewardedAd = async () => {
    if (!canAttemptWatch) return;
    setAdOutcomeNote(null);
    setAdPlaybackBusy(true);
    try {
      const outcome: RewardedAdOutcome = await runGptRewardedSlot({
        adUnitPath: clientAds.gamAdUnitPath,
        confirmOptIn: () =>
          new Promise<boolean>((resolve) => {
            setOptInResolver(() => resolve);
            setOptInOpen(true);
          }),
      });
      if (outcome.status === 'declined_opt_in') {
        setAdOutcomeNote('You declined watching the rewarded ad. No reward was issued.');
      } else if (outcome.status === 'no_fill') {
        setAdOutcomeNote('No rewarded ad inventory is currently available (no fill). Please try again later.');
      } else if (outcome.status === 'unsupported_browser') {
        setAdOutcomeNote('Your browser or environment does not support GPT Web rewarded ad slots.');
      } else if (outcome.status === 'closed_early') {
        setAdOutcomeNote('Ad closed before completion. No verified ad view was recorded.');
      } else if (outcome.status === 'not_configured') {
        setAdOutcomeNote('Google Ad Manager ad unit path is not configured yet.');
      } else if (outcome.status === 'load_error') {
        setAdOutcomeNote(outcome.message);
      } else if (outcome.status === 'granted_client_only') {
        setAdOutcomeNote(
          'Browser slot finished, awaiting verified server-side confirmation before counting toward milestones.',
        );
        onRefreshProgress();
      }
    } finally {
      setAdPlaybackBusy(false);
    }
  };

  const handleDirectMilestoneClaim = async (milestoneId: AdMilestoneId) => {
    if (milestoneId === 'weekly_sub_15') {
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
    setClaimBusyId('weekly_sub_15');
    setClaimFeedback(null);
    try {
      const res = await onClaimMilestone('weekly_sub_15', selectedChoice);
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
      {/* Hero Status Banner */}
      <section className="ads-hero-card">
        <div className="ads-hero-top-row">
          <div className="ads-hero-kicker">
            <Sparkles size={14} color="#2563eb" />
            <span>Voluntary Rewarded Ads &middot; Separate From Rewards Centre</span>
          </div>
          <button
            type="button"
            className="btn sm ghost ads-refresh-btn"
            disabled={adsLoading}
            onClick={onRefreshProgress}
            aria-label="Refresh ads progress"
          >
            {adsLoading ? <LoaderSpinnerIcon size={14} /> : <RefreshCw size={14} />}
            <span>{adsLoading ? 'Syncing…' : 'Refresh'}</span>
          </button>
        </div>

        <div className="ads-hero-main">
          <div className="ads-hero-copy">
            <h2>Verified Ad Milestones</h2>
            <p>
              Watch voluntary advertisements when verified inventory is available to unlock Buddy Coins and
              Diamonds. At 15 cumulative verified views, choose one 7-day subscription.
            </p>
          </div>

          <div className="ads-hero-actions">
            {uid ? (
              <button
                type="button"
                className="btn primary ads-watch-cta"
                disabled={!canAttemptWatch}
                title={watchDisabledReason || 'Watch Rewarded Ad'}
                onClick={() => void handleWatchRewardedAd()}
                data-testid="ads-watch-btn"
              >
                {adPlaybackBusy ? <LoaderSpinnerIcon size={15} /> : <Play size={15} />}
                <span>
                  {adPlaybackBusy
                    ? 'Loading Ad…'
                    : remainingToday <= 0
                      ? `Daily Limit Reached (${todayVerifiedAds}/${dailyLimit})`
                      : verificationOperational
                        ? 'Watch Rewarded Ad'
                        : 'Ad Verification Unavailable'}
                </span>
              </button>
            ) : (
              <button type="button" className="btn primary ads-watch-cta" onClick={onOpenLogin}>
                <Lock size={15} />
                <span>Sign In to Track Ads</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Error & Loading Feedback Banners */}
      {adsLoading && !adsProgress && (
        <div className="ads-inline-notice is-loading" role="status" aria-live="polite">
          <LoaderSpinnerIcon size={16} />
          <div className="ads-notice-copy">
            <b>Loading Ads Progress</b>
            <span>Checking server time, verification status, and daily milestone progress…</span>
          </div>
        </div>
      )}

      {adsError && (
        <div className="ads-inline-notice is-error" role="alert">
          <AlertTriangle size={17} />
          <div className="ads-notice-copy">
            <b>Ads Progress Sync Issue</b>
            <span>{adsError}</span>
          </div>
          {!adsLoading && (
            <button
              type="button"
              className="btn sm ghost ads-retry-btn"
              onClick={onRefreshProgress}
            >
              Retry
            </button>
          )}
        </div>
      )}

      {/* Honest Verification & Setup Status Banner */}
      <section
        className={`ads-status-banner ${verificationOperational ? 'is-ready' : 'is-blocked'}`}
        role="status"
      >
        <div className="ads-status-head">
          <div className="ads-status-ic">
            {verificationOperational ? (
              <ShieldCheck size={20} color="#059669" />
            ) : (
              <ShieldAlert size={20} color="#d97706" />
            )}
          </div>
          <div className="ads-status-title-wrap">
            <b>
              {verificationOperational
                ? 'Server-Side Ad Verification Active'
                : 'Ad Verification & Serving Safeguard Active (Fail-Closed)'}
            </b>
            <p>
              {serverStatus?.verificationUnavailableReason ||
                'Rewarded ad completion requires cryptographic server-side verification. Browser-side callbacks alone cannot credit ad counts or issue milestone rewards.'}
            </p>
          </div>
        </div>

        <div className="ads-status-grid" role="list" aria-label="Advertising integration status">
          <div className="ads-status-item" role="listitem">
            <span className="ads-status-label">AdSense ID</span>
            <span className={adsenseConfigured ? 'ads-chip ok' : 'ads-chip wait'}>
              {adsenseConfigured ? 'Configured' : 'Pending'}
            </span>
          </div>
          <div className="ads-status-item" role="listitem">
            <span className="ads-status-label">GAM Rewarded Slot</span>
            <span className={gamConfigured ? 'ads-chip ok' : 'ads-chip wait'}>
              {gamConfigured ? 'Configured' : 'Pending'}
            </span>
          </div>
          <div className="ads-status-item" role="listitem">
            <span className="ads-status-label">Server Admin SDK</span>
            <span className={adminConfigured ? 'ads-chip ok' : 'ads-chip wait'}>
              {adminConfigured ? 'Configured' : 'Pending'}
            </span>
          </div>
          <div className="ads-status-item" role="listitem">
            <span className="ads-status-label">Cryptographic Verification</span>
            <span className={verificationOperational ? 'ads-chip ok' : 'ads-chip warn'}>
              {verificationOperational ? 'Operational' : 'Disabled on GPT Web'}
            </span>
          </div>
        </div>

        {!verificationOperational && (
          <small className="ads-alt-note">
            {serverStatus?.recommendedAlternative ||
              'Minimum viable alternative: integrate Google Mobile Ads SDK SSV with ECDSA key verification inside a native Android wrapper (TWA/Play Store), or use a web rewarded-ad network that signs server-to-server (S2S) completion webhooks.'}
          </small>
        )}
      </section>

      {watchDisabledReason && (
        <div className="ads-inline-notice">
          <Info size={16} />
          <div className="ads-notice-copy">
            <span>{watchDisabledReason}</span>
          </div>
        </div>
      )}

      {adOutcomeNote && (
        <div className="ads-inline-notice">
          <AlertTriangle size={16} />
          <div className="ads-notice-copy">
            <span>{adOutcomeNote}</span>
          </div>
        </div>
      )}

      {claimFeedback && (
        <div className={`ads-inline-notice ${claimFeedback.ok ? 'is-ok' : 'is-error'}`}>
          {claimFeedback.ok ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
          <div className="ads-notice-copy">
            <span>{claimFeedback.text}</span>
          </div>
        </div>
      )}

      {/* KPI Grid */}
      <section className="ads-stats-grid" aria-label="Rewarded advertisement progress">
        <div className="ads-stat-card">
          <small>Today&apos;s Verified Ads</small>
          <b data-testid="ads-today-progress">
            {todayVerifiedAds} / {dailyLimit}
          </b>
          <span>Server-verified today</span>
        </div>
        <div className="ads-stat-card">
          <small>Remaining Today</small>
          <b>{remainingToday}</b>
          <span>Max {dailyLimit} per PKT day</span>
        </div>
        <div className="ads-stat-card">
          <small>Cumulative Verified Ads</small>
          <b data-testid="ads-cumulative-progress">{cumulativeVerifiedAds}</b>
          <span>Carries across days</span>
        </div>
        <div className="ads-stat-card">
          <small>Next Reset (Asia/Karachi)</small>
          <b className="ads-countdown-val" data-testid="ads-reset-countdown">
            <Clock size={15} />
            <span>{countdownText}</span>
          </b>
          <span>00:00 PKT server time</span>
        </div>
      </section>

      {/* Original CETY AI Promotional Videos (Strictly separate from Google Ads) */}
      <AiPromoVideosSection
        uid={uid}
        isOnline={isOnline}
        serverOffsetMs={serverOffsetMs}
        onRefreshAdsProgress={onRefreshProgress}
        onOpenLogin={onOpenLogin}
        onRestrictionTriggered={(info) => onRestrictionTriggered?.(info)}
      />

      {/* Milestone Cards */}
      <section className="ads-milestones-sec">
        <div className="ads-sec-head">
          <h3>Verified Ad Milestones</h3>
          <small className="dim">Each milestone can be claimed once per account after verification.</small>
        </div>

        <div className="ads-milestones-grid">
          {AD_MILESTONES.map((m) => {
            const claimState = adsProgress?.claims?.[m.id];
            const claimed = Boolean(claimState?.claimed);
            const pct = Math.min(100, Math.round((cumulativeVerifiedAds / m.requiredAds) * 100));
            const unlocked = cumulativeVerifiedAds >= m.requiredAds;
            const canClaim = Boolean(uid && isOnline && adminConfigured && unlocked && !claimed && claimBusyId !== m.id);

            return (
              <article
                key={m.id}
                className={`ads-milestone-card${claimed ? ' is-claimed' : unlocked ? ' is-ready' : ''}`}
                data-testid={`ads-milestone-${m.id}`}
              >
                <div className="ads-milestone-top">
                  <span className="ads-milestone-req">{m.requiredAds} Ads</span>
                  <span className={`ads-milestone-badge ${claimed ? 'claimed' : unlocked ? 'ready' : 'locked'}`}>
                    {claimed ? 'Claimed' : unlocked ? 'Ready to Claim' : `${cumulativeVerifiedAds}/${m.requiredAds}`}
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
                      <b>Choose 1 Weekly Plan (7 Days · Free)</b>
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
                  className={`btn sm ${claimed ? 'ghost' : unlocked ? 'mint' : 'ghost'}`}
                  disabled={!canClaim}
                  onClick={() => void handleDirectMilestoneClaim(m.id)}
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
                  ) : unlocked ? (
                    <span>{m.rewardKind === 'weekly_subscription' ? 'Choose Weekly Plan' : 'Claim Reward'}</span>
                  ) : (
                    <>
                      <Lock size={14} />
                      <span>Need {Math.max(0, m.requiredAds - cumulativeVerifiedAds)} more</span>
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
        <span>Advertising &amp; Legal Information:</span>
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

      {/* Voluntary Pre-View Opt-In Modal */}
      {optInOpen && (
        <div
          className="modal"
          role="dialog"
          aria-modal="true"
          aria-label="Voluntary Rewarded Advertisement"
        >
          <div className="card ads-modal-card">
            <h2>Watch Rewarded Advertisement?</h2>
            <p className="dim">
              Ads are completely optional. You may decline with no penalty. A verified view counts toward
              today&apos;s 15-ad limit (resets midnight Asia/Karachi) and cumulative ad milestones only after
              server-side verification completes.
            </p>
            <div className="acts">
              <button
                type="button"
                className="btn ghost"
                onClick={() => {
                  setOptInOpen(false);
                  optInResolver?.(false);
                  setOptInResolver(null);
                }}
              >
                Decline
              </button>
              <button
                type="button"
                className="btn primary"
                onClick={() => {
                  setOptInOpen(false);
                  optInResolver?.(true);
                  setOptInResolver(null);
                }}
              >
                Watch Ad Now
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 15-Ad Milestone Weekly Subscription Selector & Confirmation Modal */}
      {weeklyModalOpen && (
        <div
          className="modal"
          role="dialog"
          aria-modal="true"
          aria-label="Choose Your 7-Day Ad Milestone Subscription"
          onClick={() => {
            if (claimBusyId) return;
            setWeeklyModalOpen(false);
            setWeeklyConfirmStep(false);
          }}
        >
          <div className="card ads-modal-card" onClick={(e) => e.stopPropagation()}>
            <h2>{weeklyConfirmStep ? 'Confirm Subscription Choice' : '15-Ad Milestone · Choose ONE Weekly Plan'}</h2>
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
                        <span>7 Days · Free</span>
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
                        <span>7 Days · Free</span>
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
                    Duration: <b>7 Days</b> · Cost: <b>0 Buddy Coins / 0 Diamonds</b>
                  </p>
                  <p className="dim">
                    Once claimed, the 15-Ad milestone is permanently marked claimed and the other plan cannot be claimed
                    for this milestone.
                  </p>
                </div>
                <div className="acts">
                  <button
                    type="button"
                    className="btn ghost"
                    disabled={claimBusyId === 'weekly_sub_15'}
                    onClick={() => setWeeklyConfirmStep(false)}
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    className="btn mint"
                    disabled={claimBusyId === 'weekly_sub_15'}
                    onClick={() => void handleConfirmWeeklySubscriptionClaim()}
                  >
                    {claimBusyId === 'weekly_sub_15' ? (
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
