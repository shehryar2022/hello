import React, { memo } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Landmark,
  LoaderSpinnerIcon,
  LogOut,
  RefreshCw,
  WifiOff,
} from './GameIcons';
import type { PlayerLoadingState } from '../firebase/playerLoader';

interface LoadingScreenProps {
  loadingState: PlayerLoadingState;
  playerEmail?: string | null;
  onRetryFailedStep: () => void;
  onReturnToLogin: () => void;
  onTriggerUpdateNow?: () => void;
}

export const LoadingScreen: React.FC<LoadingScreenProps> = memo(({
  loadingState,
  playerEmail,
  onRetryFailedStep,
  onReturnToLogin,
  onTriggerUpdateNow,
}) => {
  const {
    steps,
    completedCount,
    totalCount,
    progressPct,
    currentOperation,
    syncStatus,
    error,
    isOnline,
    phase,
  } = loadingState;

  const isError = phase === 'error' || phase === 'update_required' || Boolean(error);
  const completedSteps = steps.filter((s) => s.status === 'completed');
  const remainingSteps = steps.filter((s) => s.status !== 'completed');

  return (
    <div id="authBoot" role="status" aria-live="polite" data-testid="loading-screen">
      <div className="auth-boot-card card loading-boot-card">
        <div className="loading-boot-top">
          <div className="g-mark" aria-hidden="true">
            <Landmark size={24} strokeWidth={2.2} />
          </div>
          <div className="loading-boot-title">
            <h2>Country Economy Tycoon</h2>
            <p className="loading-boot-sync-status">
              {playerEmail ? `${playerEmail} · ` : ''}
              {syncStatus}
            </p>
          </div>
        </div>

        <div className="loading-progress-block" aria-label="Loading Progress">
          <div className="loading-progress-head">
            <span className="loading-progress-op" data-testid="loading-current-op">
              {!isError && <LoaderSpinnerIcon size={14} />}
              <span>{currentOperation}</span>
            </span>
            <span className="loading-progress-count" data-testid="loading-progress-pct">
              {completedCount}/{totalCount} · {progressPct}%
            </span>
          </div>
          <div
            className="loading-progress-track"
            role="progressbar"
            aria-valuenow={progressPct}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className={`loading-progress-fill${isError ? ' error' : ''}`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        {!isOnline && !isError && (
          <div className="loading-offline-pill" role="status">
            <WifiOff size={15} />
            <span>Connection offline — essential loading will resume automatically when back online.</span>
          </div>
        )}

        <div className="loading-steps-grid" aria-label="Essential synchronization steps">
          <div className="loading-steps-col">
            <div className="loading-steps-heading">
              Completed ({completedSteps.length})
            </div>
            {completedSteps.length === 0 ? (
              <div className="loading-steps-empty">Starting verification…</div>
            ) : (
              <ul className="loading-steps-list">
                {completedSteps.map((step) => (
                  <li key={step.id} className="loading-step-item completed">
                    <CheckCircle2 size={14} />
                    <span>{step.label}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="loading-steps-col">
            <div className="loading-steps-heading">
              Remaining ({remainingSteps.length})
            </div>
            {remainingSteps.length === 0 ? (
              <div className="loading-steps-empty">All essential checks complete</div>
            ) : (
              <ul className="loading-steps-list">
                {remainingSteps.map((step) => (
                  <li key={step.id} className={`loading-step-item ${step.status}`}>
                    {step.status === 'running' ? (
                      <LoaderSpinnerIcon size={14} />
                    ) : step.status === 'failed' ? (
                      <AlertTriangle size={14} />
                    ) : (
                      <span className="loading-step-dot" aria-hidden="true" />
                    )}
                    <span>{step.label}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {error && (
          <div
            className="loading-error-panel"
            role="alert"
            aria-live="assertive"
            data-testid="loading-error-panel"
          >
            <div className="loading-error-header">
              <AlertTriangle size={18} />
              <div>
                <h3 data-testid="loading-error-title">{error.title}</h3>
                <span className="loading-error-op">Failed step: {error.failedOperation}</span>
              </div>
              <code className="loading-error-code" data-testid="loading-error-code">
                {error.code}
              </code>
            </div>

            <p className="loading-error-explanation" data-testid="loading-error-explanation">
              {error.explanation}
            </p>
            <p className="loading-error-action">
              <strong>Next step:</strong> {error.recommendedAction}
            </p>

            <div className="loading-error-buttons">
              {error.isUpdateError && onTriggerUpdateNow ? (
                <button
                  type="button"
                  className="btn primary"
                  data-testid="loading-update-btn"
                  onClick={onTriggerUpdateNow}
                >
                  <RefreshCw size={15} />
                  <span>Update Now</span>
                </button>
              ) : null}

              <button
                type="button"
                className="btn primary"
                data-testid="loading-retry-btn"
                onClick={onRetryFailedStep}
              >
                <RefreshCw size={15} />
                <span>Retry Failed Step</span>
              </button>

              {error.showReturnToLogin && (
                <button
                  type="button"
                  className="btn ghost"
                  data-testid="loading-return-login-btn"
                  onClick={onReturnToLogin}
                >
                  <LogOut size={15} />
                  <span>Return to Login</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
});
