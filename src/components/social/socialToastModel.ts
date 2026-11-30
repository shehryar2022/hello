import type {
  NotificationType,
  PlayersSubTab,
  SocialToastNotification,
  TabId,
} from '../../game/types';

export const DM_TOAST_DURATION_MS = 5000;
export const SOCIAL_TOAST_DURATION_MS = 7000;

export function shouldSuppressIncomingDmToast(params: {
  type: NotificationType;
  fromUid: string;
  activeTab: TabId;
  playersSubTab: PlayersSubTab;
  activeDmRecipientUid?: string | null;
}): boolean {
  if (params.type !== 'dm') return false;
  return (
    params.activeTab === 'rivals' &&
    params.playersSubTab === 'dm' &&
    Boolean(params.fromUid) &&
    params.activeDmRecipientUid === params.fromUid
  );
}

/**
 * Merges newly arrived social toast notifications into the active toast list:
 * - Prevents duplicate notification IDs.
 * - Groups consecutive incoming DM popups from the same sender into a single
 *   up-to-date top-center popup with an incremented unread counter (`count`).
 * - Preserves separate DM popups (max 2) and non-DM social toasts (max 3) cleanly.
 */
export function mergeSocialToastNotifications(
  existing: SocialToastNotification[],
  incoming: SocialToastNotification[],
): SocialToastNotification[] {
  let dmQueue = existing.filter((t) => t.type === 'dm');
  let otherQueue = existing.filter((t) => t.type !== 'dm');

  for (const item of incoming) {
    if (item.type === 'dm') {
      const idx = dmQueue.findIndex(
        (cur) => cur.id === item.id || (Boolean(item.fromUid) && cur.fromUid === item.fromUid),
      );
      if (idx >= 0) {
        const prev = dmQueue[idx];
        const nextCount =
          prev.id === item.id ? Math.max(1, prev.count || 1) : (prev.count || 1) + (item.count || 1);
        const merged: SocialToastNotification = {
          ...prev,
          ...item,
          count: nextCount,
        };
        dmQueue = [merged, ...dmQueue.filter((_, i) => i !== idx)];
      } else {
        dmQueue = [{ ...item, count: Math.max(1, item.count || 1) }, ...dmQueue];
      }
    } else {
      if (otherQueue.some((cur) => cur.id === item.id)) continue;
      otherQueue = [item, ...otherQueue];
    }
  }

  return [...dmQueue.slice(0, 2), ...otherQueue.slice(0, 3)];
}

export function getSocialToastDurationMs(type: NotificationType): number {
  return type === 'dm' ? DM_TOAST_DURATION_MS : SOCIAL_TOAST_DURATION_MS;
}
