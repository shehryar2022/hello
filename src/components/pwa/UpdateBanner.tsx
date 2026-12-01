import React, { memo } from 'react';
import { RefreshCw } from 'lucide-react';
import { CURRENT_APP_VERSION, getLatestChangelogEntry } from '../../game/changelog';
import type { PwaUpdatePhase } from '../../pwa/usePwaController';

interface UpdateBannerProps {
  visible: boolean;
  updatePhase: PwaUpdatePhase;
  hasCriticalOpsActive: boolean;
  onUpdateNow: () => void;
  onLater: () => void;
}

export const UpdateBanner: React.FC<UpdateBannerProps> = memo(({
  visible,
  updatePhase,
  hasCriticalOpsActive,
  onUpdateNow,
  onLater,
}) => {
  if (!visible) return null;

  const latest = getLatestChangelogEntry();
  const isWaiting = updatePhase === 'waiting';
  const isUpdating = updatePhase === 'updating';

  let updateBtnText = 'Update Now';
  if (isWaiting) {
    updateBtnText = 'Finishing save…';
  } else if (isUpdating) {
    updateBtnText = 'Updating…';
  }

  return (
    <div
      className="pwa-update-banner"
      role="region"
      aria-label="App Update Available"
      data-testid="pwa-update-banner"
    >
      <div className="pwa-update-icon" aria-hidden="true">
        <RefreshCw size={18} className={isUpdating || isWaiting ? 'pwa-spin' : ''} />
      </div>
      <div className="pwa-update-copy">
        <div className="pwa-update-head">
          <b>New update available</b>
          <span className="pwa-update-ver">v{CURRENT_APP_VERSION}</span>
        </div>
        <p>
          {isWaiting || (hasCriticalOpsActive && isUpdating)
            ? 'Finishing your active save or purchase before applying the update…'
            : latest.summary}
        </p>
      </div>
      <div className="pwa-update-actions">
        <button
          type="button"
          className="btn sm primary"
          data-testid="pwa-update-now-btn"
          disabled={isWaiting || isUpdating}
          onClick={onUpdateNow}
        >
          {updateBtnText}
        </button>
        <button
          type="button"
          className="btn sm ghost"
          data-testid="pwa-update-later-btn"
          disabled={isUpdating}
          onClick={onLater}
        >
          Later
        </button>
      </div>
    </div>
  );
});
