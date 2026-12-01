import React, { memo } from 'react';
import { Bell, BellOff, CheckCircle2, Download, ExternalLink, Info, RefreshCw, X } from 'lucide-react';
import type { PwaControllerResult } from '../../pwa/usePwaController';

interface PwaInstallSectionProps {
  pwa: PwaControllerResult;
}

export const PwaInstallSection: React.FC<PwaInstallSectionProps> = memo(({ pwa }) => {
  // Strictly hide all Android/Windows PWA & Update Push UI on unsupported platforms (iOS, macOS, etc.)
  if (!pwa.platformInfo.supported) {
    return null;
  }

  const state = pwa.installUiState;
  const platformLabel = pwa.platformInfo.platform === 'android' ? 'Android' : 'Windows';

  let buttonLabel = 'Install App';
  let subtitle = `Install on ${platformLabel} for quick launch & fullscreen mode`;
  let buttonDisabled = false;

  if (state === 'installing') {
    buttonLabel = 'Installing…';
    subtitle = 'Completing installation…';
    buttonDisabled = true;
  } else if (state === 'already-installed') {
    buttonLabel = 'Already Installed';
    subtitle = `Running in standalone ${platformLabel} app mode`;
    buttonDisabled = true;
  } else if (state === 'open-app') {
    buttonLabel = 'Open App';
    subtitle = 'Already installed — launch from your home screen or Start menu';
  } else if (state === 'unavailable') {
    buttonLabel = 'Unavailable';
    subtitle =
      pwa.platformInfo.platform === 'windows' && pwa.platformInfo.browser === 'firefox'
        ? 'Use Microsoft Edge or Google Chrome on Windows to install'
        : 'Direct install is unavailable in this browser';
  }

  const pushStatus = pwa.pushUiStatus;
  let pushSubtitle = `Get notified on ${platformLabel} when new production updates launch`;
  let pushButtonText = 'Enable Alerts';
  let pushButtonDisabled = pwa.pushBusy;
  let pushButtonClass = 'btn sm primary';
  let showPushSwitch = false;
  let pushSwitchOn = false;

  if (pushStatus === 'enabled') {
    pushSubtitle = `Active on this ${platformLabel} device`;
    showPushSwitch = true;
    pushSwitchOn = true;
  } else if (pushStatus === 'disabled') {
    pushSubtitle = 'Paused — in-app update banner stays active';
    showPushSwitch = true;
    pushSwitchOn = false;
  } else if (pushStatus === 'denied') {
    pushSubtitle = 'Blocked in browser settings — using in-app update banner';
    pushButtonText = 'Blocked';
    pushButtonDisabled = true;
    pushButtonClass = 'btn sm ghost';
  } else if (pushStatus === 'needs-auth') {
    pushSubtitle = 'Sign in to enable update alerts on this device';
    pushButtonText = 'Sign In First';
    pushButtonDisabled = true;
    pushButtonClass = 'btn sm ghost';
  } else if (pushStatus === 'unconfigured' || pushStatus === 'unsupported') {
    pushSubtitle = 'Using in-app update banner when updates arrive';
    pushButtonText = 'In-App Only';
    pushButtonDisabled = true;
    pushButtonClass = 'btn sm ghost';
  }

  return (
    <div className="pwa-settings-wrap" data-testid="pwa-install-section">
      <div className="settings-row-item pwa-install-row">
        <span className="settings-row-ic settings-row-ic--blue" aria-hidden="true">
          {state === 'already-installed' ? (
            <CheckCircle2 size={16} />
          ) : state === 'open-app' ? (
            <ExternalLink size={16} />
          ) : (
            <Download size={16} />
          )}
        </span>
        <span className="settings-row-copy">
          <b>Install App</b>
          <small>{subtitle}</small>
        </span>
        <button
          type="button"
          className={`btn sm pwa-install-btn ${
            state === 'already-installed'
              ? 'mint'
              : state === 'unavailable'
                ? 'ghost'
                : 'primary'
          }`}
          data-testid="pwa-install-btn"
          data-pwa-state={state}
          disabled={buttonDisabled}
          onClick={() => void pwa.triggerInstall()}
        >
          {buttonLabel}
        </button>
      </div>

      {pwa.guideExpanded && pwa.installInstructions && state !== 'already-installed' && (
        <div className="pwa-guide-card" data-testid="pwa-install-guide">
          <div className="pwa-guide-head">
            <span className="pwa-guide-title">
              <Info size={14} />
              <b>{pwa.installInstructions.title}</b>
            </span>
            <button
              type="button"
              className="pwa-guide-dismiss"
              aria-label="Dismiss install guide"
              data-testid="pwa-guide-dismiss-btn"
              onClick={pwa.dismissGuide}
            >
              <X size={14} />
            </button>
          </div>
          <ol className="pwa-guide-steps">
            {pwa.installInstructions.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <p className="pwa-guide-note">{pwa.installInstructions.note}</p>
        </div>
      )}

      <div className="settings-row-item pwa-install-row" data-testid="pwa-push-section">
        <span
          className={`settings-row-ic ${
            pushStatus === 'enabled' ? 'settings-row-ic--mint' : 'settings-row-ic--purple'
          }`}
          aria-hidden="true"
        >
          {pushStatus === 'denied' || pushStatus === 'disabled' ? (
            <BellOff size={16} />
          ) : (
            <Bell size={16} />
          )}
        </span>
        <span className="settings-row-copy">
          <b>Update Notifications</b>
          <small>{pushSubtitle}</small>
        </span>
        {showPushSwitch ? (
          <button
            type="button"
            role="switch"
            aria-label="Update notifications"
            aria-checked={pushSwitchOn}
            data-testid="pwa-push-toggle-btn"
            data-push-status={pushStatus}
            disabled={pwa.pushBusy}
            className={`ref-switch ${pushSwitchOn ? 'on' : ''}`}
            onClick={() =>
              void (pushSwitchOn ? pwa.disableUpdatePushAlerts() : pwa.enableUpdatePush())
            }
          >
            <span />
          </button>
        ) : (
          <button
            type="button"
            className={pushButtonClass}
            data-testid="pwa-push-toggle-btn"
            data-push-status={pushStatus}
            disabled={pushButtonDisabled}
            onClick={() => void pwa.enableUpdatePush()}
          >
            {pwa.pushBusy ? 'Enabling…' : pushButtonText}
          </button>
        )}
      </div>

      {pwa.hasDismissedUpdatePending && pwa.updateInfo && (
        <div className="settings-row-item pwa-install-row" data-testid="pwa-pending-update-row">
          <span className="settings-row-ic settings-row-ic--amber" aria-hidden="true">
            <RefreshCw size={16} />
          </span>
          <span className="settings-row-copy">
            <b>
              Update Ready{pwa.updateInfo.appVersion ? ` (v${pwa.updateInfo.appVersion})` : ''}
            </b>
            <small>Saved for later — tap to apply safely</small>
          </span>
          <button
            type="button"
            className="btn sm primary"
            data-testid="pwa-settings-update-now-btn"
            onClick={() => void pwa.applyUpdateNow()}
          >
            Update Now
          </button>
        </div>
      )}
    </div>
  );
});
