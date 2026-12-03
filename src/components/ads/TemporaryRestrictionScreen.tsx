import React, { useEffect, useRef, useState } from 'react';
import { formatRestrictionCountdown, type AiAdRestrictionInfo } from '../../game/aiAds';
import {
  shouldAutoCheckRestrictionUnlock,
  type RestrictionUnlockSchedulerState,
} from '../../firebase/adsSync';
import { submitAiAdAppealOnline } from '../../firebase/api';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  LoaderSpinnerIcon,
  LogOut,
  ShieldAlert,
} from '../GameIcons';

interface TemporaryRestrictionScreenProps {
  restriction: AiAdRestrictionInfo;
  serverOffsetMs: number;
  email?: string | null;
  onUnlocked: (options?: { force?: boolean }) => void | Promise<void>;
  onRestrictionUpdated: (next: AiAdRestrictionInfo) => void;
  onSignOut: () => void;
}

export const TemporaryRestrictionScreen: React.FC<TemporaryRestrictionScreenProps> = ({
  restriction,
  serverOffsetMs,
  email,
  onUnlocked,
  onRestrictionUpdated,
  onSignOut,
}) => {
  const [nowMs, setNowMs] = useState<number>(() => Date.now() + serverOffsetMs);
  const [appealText, setAppealText] = useState(restriction.appealMessage || '');
  const [appealBusy, setAppealBusy] = useState(false);
  const [appealFeedback, setAppealFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [unlockChecking, setUnlockChecking] = useState(false);

  const onUnlockedRef = useRef(onUnlocked);
  onUnlockedRef.current = onUnlocked;
  const autoUnlockRef = useRef<RestrictionUnlockSchedulerState>({
    checkedForUntilMs: null,
    inFlight: false,
    attempts: 0,
  });

  const remainingMs = Math.max(0, restriction.restrictedUntilMs - nowMs);
  const expired = remainingMs <= 0;

  useEffect(() => {
    const id = window.setInterval(() => {
      setNowMs(Date.now() + serverOffsetMs);
    }, 1000);
    return () => window.clearInterval(id);
  }, [serverOffsetMs]);

  useEffect(() => {
    if (
      !shouldAutoCheckRestrictionUnlock({
        expired,
        restrictedUntilMs: restriction.restrictedUntilMs,
        state: autoUnlockRef.current,
        maxAutoAttempts: 1,
      })
    ) {
      return;
    }
    const targetUntilMs = restriction.restrictedUntilMs;
    autoUnlockRef.current = {
      checkedForUntilMs: targetUntilMs,
      inFlight: true,
      attempts:
        autoUnlockRef.current.checkedForUntilMs === targetUntilMs
          ? autoUnlockRef.current.attempts + 1
          : 1,
    };
    const t = window.setTimeout(() => {
      void Promise.resolve(onUnlockedRef.current({ force: true })).finally(() => {
        if (autoUnlockRef.current.checkedForUntilMs === targetUntilMs) {
          autoUnlockRef.current = {
            ...autoUnlockRef.current,
            inFlight: false,
          };
        }
      });
    }, 500);
    return () => window.clearTimeout(t);
  }, [expired, restriction.restrictedUntilMs]);

  const handleCheckUnlock = async () => {
    setUnlockChecking(true);
    try {
      await onUnlockedRef.current({ force: true });
    } finally {
      setUnlockChecking(false);
    }
  };

  const handleSubmitAppeal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (appealBusy) return;
    setAppealBusy(true);
    setAppealFeedback(null);
    try {
      const res = await submitAiAdAppealOnline(appealText);
      if (res.ok && res.unlocked) {
        onUnlocked();
        return;
      }
      if (res.ok) {
        if (res.restriction) onRestrictionUpdated(res.restriction);
        setAppealFeedback({
          ok: true,
          text:
            res.message ||
            'Your appeal has been logged for review. Normal access automatically unlocks when the timer expires.',
        });
      } else {
        setAppealFeedback({
          ok: false,
          text: res.error || 'Unable to submit appeal right now.',
        });
      }
    } finally {
      setAppealBusy(false);
    }
  };

  return (
    <main className="ai-restrict-shell" role="alertdialog" aria-modal="true" aria-labelledby="ai-restrict-title">
      <div className="card ai-restrict-card">
        <div className="ai-restrict-head">
          <div className="ai-restrict-icon">
            <ShieldAlert size={28} color="#dc2626" />
          </div>
          <div>
            <span className="ai-restrict-badge">Server-Enforced Security Safeguard</span>
            <h1 id="ai-restrict-title">Temporary Access Restriction</h1>
          </div>
        </div>

        <p className="ai-restrict-body">
          Your account has been temporarily restricted for 30 minutes due to invalid or automated advertisement
          verification attempts. Your saved progress remains safe. Access will unlock automatically when the
          countdown finishes.
        </p>

        <div className="ai-restrict-meta">
          <div className="ai-restrict-timer-box">
            <small>Time Remaining</small>
            <strong className="ai-restrict-countdown" data-testid="restriction-countdown">
              <Clock size={18} />
              <span>{expired ? '00m 00s (Unlocking…)' : formatRestrictionCountdown(remainingMs)}</span>
            </strong>
            <span>
              Unlocks automatically at{' '}
              {restriction.restrictedUntilMs > 0
                ? new Date(restriction.restrictedUntilMs).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : '--:--'}
            </span>
          </div>

          <div className="ai-restrict-reason-box">
            <small>Trigger Reason</small>
            <p>{restriction.reason || 'Repeated invalid or automated ad verification attempts detected.'}</p>
            {email && <span className="dim">Account: {email}</span>}
          </div>
        </div>

        <form className="ai-restrict-appeal" onSubmit={(e) => void handleSubmitAppeal(e)}>
          <label htmlFor="ai-appeal-input">
            <b>Appeal or Report Issue (Optional)</b>
            <small className="dim">
              If you believe this restriction was triggered in error, you can attach a note for review.
            </small>
          </label>
          <textarea
            id="ai-appeal-input"
            rows={3}
            maxLength={280}
            value={appealText}
            onChange={(e) => setAppealText(e.target.value)}
            placeholder="Describe what happened..."
            disabled={appealBusy || Boolean(restriction.appealSubmittedAtMs)}
          />
          {restriction.appealSubmittedAtMs ? (
            <div className="ads-inline-notice is-ok">
              <CheckCircle2 size={16} />
              <div className="ads-notice-copy">
                <span>
                  Appeal logged ({new Date(restriction.appealSubmittedAtMs).toLocaleTimeString()}). Your
                  progress and balances remain fully preserved.
                </span>
              </div>
            </div>
          ) : (
            <button type="submit" className="btn ghost sm" disabled={appealBusy || appealText.trim().length < 5}>
              {appealBusy ? (
                <>
                  <LoaderSpinnerIcon size={14} />
                  <span>Submitting Appeal…</span>
                </>
              ) : (
                'Submit Appeal'
              )}
            </button>
          )}

          {appealFeedback && (
            <div className={`ads-inline-notice ${appealFeedback.ok ? 'is-ok' : 'is-error'}`}>
              {appealFeedback.ok ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
              <div className="ads-notice-copy">
                <span>{appealFeedback.text}</span>
              </div>
            </div>
          )}
        </form>

        <div className="ai-restrict-actions">
          <button
            type="button"
            className="btn primary"
            disabled={unlockChecking}
            onClick={() => void handleCheckUnlock()}
          >
            {unlockChecking ? (
              <>
                <LoaderSpinnerIcon size={15} />
                <span>Checking Status…</span>
              </>
            ) : (
              'Retry Unlock Check'
            )}
          </button>

          <button type="button" className="btn ghost" onClick={onSignOut}>
            <LogOut size={15} />
            <span>Sign Out</span>
          </button>
        </div>
      </div>
    </main>
  );
};
