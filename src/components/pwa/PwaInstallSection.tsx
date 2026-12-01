import React, { memo } from 'react';
import { CheckCircle2, Download, ExternalLink, Info, X } from 'lucide-react';
import type { PwaControllerResult } from '../../pwa/usePwaController';

interface PwaInstallSectionProps {
  pwa: PwaControllerResult;
}

export const PwaInstallSection: React.FC<PwaInstallSectionProps> = memo(({ pwa }) => {
  // Strictly hide all PWA installation UI on unsupported platforms (iOS, macOS, etc.)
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
    </div>
  );
});
