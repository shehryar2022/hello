import React, { memo } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  LoaderSpinnerIcon,
  RefreshCw,
  ShieldCheck,
  WifiOff,
} from '../GameIcons';
import { CURRENT_APP_VERSION, getLatestChangelogEntry } from '../../game/changelog';
import type { PwaUpdateError, PwaUpdateInfo, PwaUpdatePhase } from '../../pwa/usePwaController';

interface MandatoryUpdateScreenProps {
  visible: boolean;
  isOnline: boolean;
  updateInfo: PwaUpdateInfo | null;
  updatePhase: PwaUpdatePhase;
  updateStatusText: string;
  updateError: PwaUpdateError | null;
  hasCriticalOpsActive: boolean;
  onUpdateNow: () => void;
  onRecheckVersion: () => void;
}

export const MandatoryUpdateScreen: React.FC<MandatoryUpdateScreenProps> = memo(({
  visible,
  isOnline,
  updateInfo,
  updatePhase,
  updateStatusText,
  updateError,
  hasCriticalOpsActive,
  onUpdateNow,
  onRecheckVersion,
}) => {
  if (!visible) return null;

  const latestLocal = getLatestChangelogEntry();
  const targetVersion = (updateInfo?.appVersion || latestLocal.version || CURRENT_APP_VERSION).trim();
  const whatsNewTitle = updateInfo?.whatsNewTitle || latestLocal.title;
  const whatsNewSummary = updateInfo?.whatsNewSummary || latestLocal.summary;
  const highlights =
    updateInfo?.whatsNewHighlights && updateInfo.whatsNewHighlights.length > 0
      ? updateInfo.whatsNewHighlights
      : latestLocal.sections.flatMap((sec) => sec.items.map((item) => item.title)).slice(0, 5);

  const isWaiting = updatePhase === 'waiting';
  const isUpdating = updatePhase === 'updating';
  const busy = isWaiting || isUpdating;

  let buttonText = 'Update Now';
  if (isWaiting || (hasCriticalOpsActive && isUpdating)) {
    buttonText = 'Finishing Save…';
  } else if (isUpdating) {
    buttonText = 'Installing Update…';
  }

  return (
    <div
      className="mandatory-update-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mandatoryUpdateHeading"
      data-testid="mandatory-update-screen"
    >
      <div className="mandatory-update-card">
        <div className="mandatory-update-badge-row">
          <span className="mandatory-update-badge">
            <ShieldCheck size={14} />
            <span>Required Update</span>
          </span>
          <span className="mandatory-update-versions">
            v{CURRENT_APP_VERSION} → <b>v{targetVersion}</b>
          </span>
        </div>

        <div className="mandatory-update-header">
          <div className="mandatory-update-icon" aria-hidden="true">
            {busy ? <LoaderSpinnerIcon size={24} /> : <RefreshCw size={24} />}
          </div>
          <div>
            <h1 id="mandatoryUpdateHeading">Game Update Required</h1>
            <p className="mandatory-update-subtitle">
              Update Country Economy Tycoon to continue playing with synchronized servers and economy rules.
            </p>
          </div>
        </div>

        {!isOnline && (
          <div className="mandatory-update-alert warn" role="status">
            <WifiOff size={16} />
            <div>
              <strong>Connection Offline</strong>
              <span>Reconnect to the internet so the latest version can download and verify.</span>
            </div>
          </div>
        )}

        {updateError && (
          <div className="mandatory-update-alert error" role="alert" data-testid="mandatory-update-error">
            <AlertTriangle size={18} />
            <div>
              <strong>{updateError.title}</strong>
              <p>{updateError.message}</p>
              <div className="mandatory-update-err-meta">
                <span>Code: {updateError.code}</span>
                <span>{updateError.action}</span>
              </div>
            </div>
          </div>
        )}

        <div className="mandatory-update-whatsnew">
          <div className="mandatory-update-whatsnew-title">
            What’s New in v{targetVersion}
          </div>
          <div className="mandatory-update-whatsnew-headline">{whatsNewTitle}</div>
          <p className="mandatory-update-whatsnew-summary">{whatsNewSummary}</p>
          {highlights.length > 0 && (
            <ul className="mandatory-update-highlights">
              {highlights.map((item) => (
                <li key={item}>
                  <CheckCircle2 size={14} />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {(busy || updateStatusText) && (
          <div className="mandatory-update-progress" role="status" aria-live="polite">
            <LoaderSpinnerIcon size={16} />
            <span>
              {updateStatusText ||
                (isWaiting || hasCriticalOpsActive
                  ? 'Safely completing your active cloud save before installing…'
                  : 'Downloading and verifying the latest version…')}
            </span>
          </div>
        )}

        {updateInfo?.loopDetected && !updateError && (
          <div className="mandatory-update-alert warn" role="status">
            <AlertTriangle size={16} />
            <div>
              <strong>Cached Files Detected</strong>
              <span>Tap Update Now to purge stale browser cache and load v{targetVersion}.</span>
            </div>
          </div>
        )}

        <div className="mandatory-update-actions">
          <button
            type="button"
            className="btn primary mandatory-update-btn"
            data-testid="mandatory-update-now-btn"
            disabled={busy || !isOnline}
            onClick={onUpdateNow}
          >
            {busy ? <LoaderSpinnerIcon size={16} /> : <RefreshCw size={16} />}
            <span>{buttonText}</span>
          </button>

          {!busy && (
            <button
              type="button"
              className="btn ghost mandatory-update-recheck-btn"
              data-testid="mandatory-update-recheck-btn"
              disabled={!isOnline}
              onClick={onRecheckVersion}
            >
              Verify Server Version
            </button>
          )}
        </div>
      </div>
    </div>
  );
});
