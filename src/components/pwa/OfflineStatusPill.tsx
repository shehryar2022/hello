import React, { memo } from 'react';
import { WifiOff } from 'lucide-react';

interface OfflineStatusPillProps {
  isOnline: boolean;
}

export const OfflineStatusPill: React.FC<OfflineStatusPillProps> = memo(({ isOnline }) => {
  if (isOnline) return null;

  return (
    <div
      className="pwa-offline-banner"
      role="status"
      aria-live="polite"
      data-testid="pwa-offline-banner"
    >
      <WifiOff size={15} />
      <span>
        You are offline — multiplayer, shop purchases, rewards claims, and cloud saves require an internet connection.
      </span>
    </div>
  );
});
