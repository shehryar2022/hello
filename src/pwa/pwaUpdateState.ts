export const PWA_UPDATE_DISMISSED_VER_KEY = 'cet_pwa_update_dismissed_ver';
export const PWA_LAST_ACTIVE_VER_KEY = 'cet_pwa_last_active_ver';
export const PWA_PENDING_WHATSNEW_VER_KEY = 'cet_pwa_pending_whatsnew_ver';

type StorageReader = Pick<Storage, 'getItem'>;
type StorageWriter = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function defaultStorage(): StorageWriter | null {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    // ignore
  }
  return null;
}

export function readDismissedUpdateVersion(
  storage: StorageReader | null = defaultStorage(),
): string {
  try {
    return (storage?.getItem(PWA_UPDATE_DISMISSED_VER_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function writeDismissedUpdateVersion(
  version: string,
  storage: StorageWriter | null = defaultStorage(),
): void {
  try {
    if (!storage) return;
    const clean = version.trim();
    if (!clean) {
      storage.removeItem(PWA_UPDATE_DISMISSED_VER_KEY);
    } else {
      storage.setItem(PWA_UPDATE_DISMISSED_VER_KEY, clean);
    }
  } catch {
    // ignore
  }
}

export function shouldShowUpdateBannerForVersion(
  availableVersion: string | null | undefined,
  storage: StorageReader | null = defaultStorage(),
): boolean {
  const clean = String(availableVersion || '').trim();
  if (!clean) return false;
  return readDismissedUpdateVersion(storage) !== clean;
}

export interface CriticalUpdateGateInput {
  criticalOpsCount: number;
  isCloudSyncBusy: boolean;
  isUploadingAvatar: boolean;
}

/**
 * Prevents reloading or activating a waiting Service Worker while sensitive game saves,
 * purchases, reward claims, onboarding, or avatar uploads are in progress.
 */
export function canActivatePwaUpdateNow(input: CriticalUpdateGateInput): boolean {
  return (
    input.criticalOpsCount <= 0 &&
    !input.isCloudSyncBusy &&
    !input.isUploadingAvatar
  );
}

/**
 * Records that the user activated an updated app version so What's New opens
 * automatically once on next boot (localStorage only, zero Firestore writes).
 */
export function markUpdateActivationPendingWhatsNew(
  targetReleaseVersion: string,
  storage: StorageWriter | null = defaultStorage(),
): void {
  try {
    if (!storage) return;
    const clean = targetReleaseVersion.trim();
    if (clean) {
      storage.setItem(PWA_PENDING_WHATSNEW_VER_KEY, clean);
    }
  } catch {
    // ignore
  }
}

/**
 * Checks localStorage-only release transition markers to decide whether What's New
 * should auto-open once after activating a new version.
 */
export function consumeAutoOpenWhatsNewVersion(
  currentChangelogVersion: string,
  storage: StorageWriter | null = defaultStorage(),
): boolean {
  if (!storage) return false;
  try {
    const clean = currentChangelogVersion.trim();
    if (!clean) return false;
    const pending = (storage.getItem(PWA_PENDING_WHATSNEW_VER_KEY) || '').trim();
    const lastActive = (storage.getItem(PWA_LAST_ACTIVE_VER_KEY) || '').trim();

    if (pending === clean) {
      storage.removeItem(PWA_PENDING_WHATSNEW_VER_KEY);
      storage.setItem(PWA_LAST_ACTIVE_VER_KEY, clean);
      return true;
    }

    if (lastActive && lastActive !== clean) {
      storage.setItem(PWA_LAST_ACTIVE_VER_KEY, clean);
      return true;
    }

    if (!lastActive) {
      storage.setItem(PWA_LAST_ACTIVE_VER_KEY, clean);
      return false;
    }

    return false;
  } catch {
    return false;
  }
}
