import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';
import {
  buildCacheBustedUrl,
  clearAppCachesBeforeReload,
  clearUpdateReloadGuardIfMatched,
  compareAppVersions,
  evaluateUpdateReloadGuard,
  fetchLatestVersionDetailed,
  getRunningAppVersion,
  isVersionOutdated,
  recordPendingUpdateVerification,
  recordUpdateReloadAttempt,
  verifyRunningVersionAfterUpdate,
  VERSION_BROADCAST_CHANNEL,
  VERSION_POLL_INTERVAL_MS,
  type VersionManifest,
} from '../game/versionCheck';
import { CURRENT_APP_VERSION, getLatestChangelogEntry } from '../game/changelog';
import { subscribeRequiredServerUpdate } from '../firebase/api';
import {
  buildPwaInstallInstructions,
  detectPwaPlatform,
  isRunningAsInstalledPwa,
  readPwaGuideDismissed,
  resolvePwaInstallUiState,
  writePwaGuideDismissed,
  type PwaInstallInstructions,
  type PwaInstallUiState,
  type PwaPlatformInfo,
} from './pwaPlatform';
import {
  canActivatePwaUpdateNow,
  markUpdateActivationPendingWhatsNew,
  writeDismissedUpdateVersion,
} from './pwaUpdateState';
import {
  parseUpdateLaunchIntentFromUrl,
  readUpdatePushPreference,
  stripUpdateQueryParamsFromUrl,
} from './pushNotificationLogic';
import {
  clearSwPendingApplyState,
  disableUpdatePush,
  getBrowserNotificationPermission,
  readSwPushMetaState,
  requestAndEnableUpdatePush,
  resolveUpdatePushUiStatus,
  subscribeForegroundPushMessages,
  syncPushDeviceRegistration,
  type UpdatePushUiStatus,
} from './pushNotifications';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms?: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

interface RelatedApplication {
  platform?: string;
  url?: string;
  id?: string;
}

export interface PwaUpdateInfo {
  releaseId: string;
  appVersion?: string;
  fromServiceWorker: boolean;
  loopDetected: boolean;
  whatsNewTitle?: string;
  whatsNewSummary?: string;
  whatsNewHighlights?: string[];
}

export interface PwaUpdateError {
  code: string;
  title: string;
  message: string;
  action: string;
}

export type PwaUpdatePhase = 'idle' | 'waiting' | 'updating';

export interface PwaControllerResult {
  platformInfo: PwaPlatformInfo;
  installUiState: PwaInstallUiState;
  installInstructions: PwaInstallInstructions | null;
  guideExpanded: boolean;
  guideDismissed: boolean;
  isOnline: boolean;
  isStandalone: boolean;
  mandatoryUpdateRequired: boolean;
  initialVersionCheckDone: boolean;
  versionVerified: boolean;
  updateBannerVisible: boolean;
  hasDismissedUpdatePending: boolean;
  updateInfo: PwaUpdateInfo | null;
  updatePhase: PwaUpdatePhase;
  updateStatusText: string;
  updateError: PwaUpdateError | null;
  hasCriticalOpsActive: boolean;
  pushUiStatus: UpdatePushUiStatus;
  pushBusy: boolean;
  triggerInstall: () => Promise<'prompted' | 'guide' | 'open-app' | 'unavailable'>;
  toggleGuideExpanded: (next?: boolean) => void;
  dismissGuide: () => void;
  applyUpdateNow: () => Promise<void>;
  dismissUpdateForLater: () => void;
  reopenDismissedUpdate: () => void;
  verifyVersionNow: (force?: boolean) => Promise<{
    verified: boolean;
    outdated: boolean;
    errorCode?: string;
    message?: string;
  }>;
  enableUpdatePush: () => Promise<void>;
  disableUpdatePushAlerts: () => Promise<void>;
  beginCriticalOp: () => () => void;
}

interface UsePwaControllerParams {
  uid?: string | null;
  isCloudSyncBusy: boolean;
  isUploadingAvatar: boolean;
  flushBeforeReload?: () => Promise<void>;
  onInstallOutcomeMessage?: (msg: string) => void;
  onOpenWhatsNewFromNotification?: () => void;
}

interface ServerUpdateStatusMeta {
  appVersion?: string;
  minRequiredAppVersion?: string;
  mandatoryUpdate?: boolean;
  whatsNew?: {
    version?: string;
    title?: string;
    summary?: string;
    highlights?: string[];
  };
}

const SW_UPDATE_POLL_MS = 3 * 60 * 1000;

async function fetchServerUpdateStatusMeta(
  timeoutMs = 5_000,
): Promise<ServerUpdateStatusMeta | null> {
  if (typeof fetch !== 'function') return null;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer =
    controller && typeof setTimeout === 'function'
      ? setTimeout(() => controller.abort(), timeoutMs)
      : null;
  try {
    const res = await fetch(`/api/updates/status?t=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      headers: {
        'X-Cety-App-Version': CURRENT_APP_VERSION,
        'Cache-Control': 'no-cache',
      },
      signal: controller?.signal,
    });
    if (!res.ok) return null;
    const ct = (res.headers?.get?.('content-type') || '').toLowerCase();
    if (!ct.includes('json')) return null;
    const data = (await res.json().catch(() => null)) as (ServerUpdateStatusMeta & { ok?: boolean }) | null;
    if (!data?.ok) return null;
    return data;
  } catch {
    return null;
  } finally {
    if (timer !== null && typeof clearTimeout === 'function') {
      clearTimeout(timer);
    }
  }
}

export function usePwaController({
  uid,
  isCloudSyncBusy,
  isUploadingAvatar,
  flushBeforeReload,
  onInstallOutcomeMessage,
  onOpenWhatsNewFromNotification,
}: UsePwaControllerParams): PwaControllerResult {
  const platformInfo = useMemo(() => detectPwaPlatform(), []);
  const [isRunningStandalone, setIsRunningStandalone] = useState<boolean>(() =>
    isRunningAsInstalledPwa(),
  );
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const deferredPromptRef = useRef<BeforeInstallPromptEvent | null>(null);
  deferredPromptRef.current = deferredPrompt;

  const [isInstalling, setIsInstalling] = useState(false);
  const [appInstalledInSession, setAppInstalledInSession] = useState(false);
  const [relatedAppInstalled, setRelatedAppInstalled] = useState(false);
  const [guideExpanded, setGuideExpanded] = useState(false);
  const [guideDismissed, setGuideDismissed] = useState<boolean>(() => readPwaGuideDismissed());
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine !== false,
  );

  const [updateInfo, setUpdateInfo] = useState<PwaUpdateInfo | null>(null);
  const updateInfoRef = useRef<PwaUpdateInfo | null>(null);
  updateInfoRef.current = updateInfo;

  const [updatePhase, setUpdatePhase] = useState<PwaUpdatePhase>('idle');
  const updatePhaseRef = useRef<PwaUpdatePhase>('idle');
  updatePhaseRef.current = updatePhase;

  const [updateStatusText, setUpdateStatusText] = useState<string>('');
  const [updateError, setUpdateError] = useState<PwaUpdateError | null>(null);
  const [initialVersionCheckDone, setInitialVersionCheckDone] = useState<boolean>(false);
  const [versionVerified, setVersionVerified] = useState<boolean>(false);

  const [criticalOpsCount, setCriticalOpsCount] = useState(0);
  const criticalOpsCountRef = useRef(0);
  const isCloudSyncBusyRef = useRef(isCloudSyncBusy);
  isCloudSyncBusyRef.current = isCloudSyncBusy;
  const isUploadingAvatarRef = useRef(isUploadingAvatar);
  isUploadingAvatarRef.current = isUploadingAvatar;
  const flushBeforeReloadRef = useRef(flushBeforeReload);
  flushBeforeReloadRef.current = flushBeforeReload;
  const onInstallOutcomeMessageRef = useRef(onInstallOutcomeMessage);
  onInstallOutcomeMessageRef.current = onInstallOutcomeMessage;
  const onOpenWhatsNewRef = useRef(onOpenWhatsNewFromNotification);
  onOpenWhatsNewRef.current = onOpenWhatsNewFromNotification;

  const updateSwFnRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);
  const swRegRef = useRef<ServiceWorkerRegistration | null>(null);
  const lastVersionCheckAtRef = useRef<number>(0);
  const pendingNotifApplyRef = useRef<{ releaseId: string; appVersion: string } | null>(null);
  const channelRef = useRef<BroadcastChannel | null>(null);

  const [pushBusy, setPushBusy] = useState(false);
  const [pushStateTick, setPushStateTick] = useState(0);

  const beginCriticalOp = useCallback(() => {
    let released = false;
    criticalOpsCountRef.current += 1;
    setCriticalOpsCount(criticalOpsCountRef.current);
    return () => {
      if (released) return;
      released = true;
      criticalOpsCountRef.current = Math.max(0, criticalOpsCountRef.current - 1);
      setCriticalOpsCount(criticalOpsCountRef.current);
    };
  }, []);

  // Track standalone display-mode dynamically (Android/Windows resize & window transitions)
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const queries = [
      window.matchMedia('(display-mode: standalone)'),
      window.matchMedia('(display-mode: window-controls-overlay)'),
      window.matchMedia('(display-mode: fullscreen)'),
    ];
    const refresh = () => setIsRunningStandalone(isRunningAsInstalledPwa());
    refresh();
    for (const mq of queries) {
      if (typeof mq.addEventListener === 'function') {
        mq.addEventListener('change', refresh);
      }
    }
    return () => {
      for (const mq of queries) {
        if (typeof mq.removeEventListener === 'function') {
          mq.removeEventListener('change', refresh);
        }
      }
    };
  }, []);

  // Check getInstalledRelatedApps on Android/Windows Chromium browsers
  useEffect(() => {
    if (!platformInfo.supported || typeof navigator === 'undefined') return;
    const navWithRelated = navigator as Navigator & {
      getInstalledRelatedApps?: () => Promise<RelatedApplication[]>;
    };
    if (typeof navWithRelated.getInstalledRelatedApps !== 'function') return;
    let mounted = true;
    void navWithRelated
      .getInstalledRelatedApps()
      .then((apps) => {
        if (mounted && Array.isArray(apps) && apps.length > 0) {
          setRelatedAppInstalled(true);
        }
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
    };
  }, [platformInfo.supported]);

  // Capture beforeinstallprompt and appinstalled ONLY on supported Android/Windows platforms
  useEffect(() => {
    if (typeof window === 'undefined' || !platformInfo.supported) return;

    const handleBeforeInstallPrompt = (ev: Event) => {
      ev.preventDefault();
      setDeferredPrompt(ev as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setDeferredPrompt(null);
      setIsInstalling(false);
      setAppInstalledInSession(true);
      setGuideExpanded(false);
      onInstallOutcomeMessageRef.current?.('Country Economy Tycoon installed on your device!');
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, [platformInfo.supported]);

  // Track online / offline connection cleanly
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  const checkDeployedVersion = useCallback(
    async (force = false): Promise<{
      ok: boolean;
      outdated: boolean;
      manifest: VersionManifest | null;
      errorCode?: string;
      errorMessage?: string;
    }> => {
      const runningVersion = getRunningAppVersion();
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setInitialVersionCheckDone(true);
        return {
          ok: false,
          outdated: Boolean(updateInfoRef.current),
          manifest: null,
          errorCode: 'NETWORK_OFFLINE',
          errorMessage: 'Connection lost — unable to verify the latest game version.',
        };
      }
      const now = Date.now();
      if (!force && now - lastVersionCheckAtRef.current < 4_000) {
        return {
          ok: true,
          outdated: Boolean(updateInfoRef.current),
          manifest: null,
        };
      }
      lastVersionCheckAtRef.current = now;

      const fetchRes = await fetchLatestVersionDetailed();
      if (!fetchRes.ok) {
        setInitialVersionCheckDone(true);
        // If we already know an update is required, surface exact check error so user can retry
        if (updateInfoRef.current) {
          setUpdateError({
            code: fetchRes.errorCode,
            title: 'Update Check Failed',
            message: fetchRes.message,
            action: 'Check your internet connection and tap Retry.',
          });
        }
        return {
          ok: false,
          outdated: Boolean(updateInfoRef.current),
          manifest: null,
          errorCode: fetchRes.errorCode,
          errorMessage: fetchRes.message,
        };
      }

      const manifest = fetchRes.manifest;
      let outdated = isVersionOutdated({
        runningBuildVersion: runningVersion,
        runningAppVersion: CURRENT_APP_VERSION,
        remoteManifest: manifest,
      });

      const verifyRes = verifyRunningVersionAfterUpdate({
        runningBuildVersion: runningVersion,
        runningAppVersion: CURRENT_APP_VERSION,
        remoteManifest: manifest,
      });

      let serverMeta: ServerUpdateStatusMeta | null = null;
      if (outdated || force || !verifyRes.verified) {
        serverMeta = await fetchServerUpdateStatusMeta();
        if (
          serverMeta?.minRequiredAppVersion &&
          compareAppVersions(CURRENT_APP_VERSION, serverMeta.minRequiredAppVersion) < 0
        ) {
          outdated = true;
        }
      }

      if (outdated || (verifyRes.pendingUpdateWasPresent && !verifyRes.verified)) {
        const targetReleaseId = manifest.version || `ver-${serverMeta?.appVersion || CURRENT_APP_VERSION}`;
        const guard = evaluateUpdateReloadGuard(runningVersion, targetReleaseId);
        const latestLocal = getLatestChangelogEntry();
        const remoteAppVer =
          serverMeta?.minRequiredAppVersion ||
          serverMeta?.appVersion ||
          manifest.minAppVersion ||
          manifest.appVersion;

        const nextInfo: PwaUpdateInfo = {
          releaseId: targetReleaseId,
          appVersion: remoteAppVer,
          fromServiceWorker: Boolean(updateInfoRef.current?.fromServiceWorker),
          loopDetected: guard.loopDetected,
          whatsNewTitle: serverMeta?.whatsNew?.title || manifest.whatsNewTitle || latestLocal.title,
          whatsNewSummary:
            serverMeta?.whatsNew?.summary || manifest.whatsNewSummary || latestLocal.summary,
          whatsNewHighlights:
            serverMeta?.whatsNew?.highlights ||
            manifest.whatsNewHighlights ||
            latestLocal.sections.flatMap((s) => s.items.map((i) => i.title)).slice(0, 5),
        };
        setUpdateInfo((prev) =>
          prev?.releaseId === nextInfo.releaseId &&
          prev?.appVersion === nextInfo.appVersion &&
          prev?.loopDetected === nextInfo.loopDetected &&
          prev?.whatsNewSummary === nextInfo.whatsNewSummary
            ? prev
            : {
                ...nextInfo,
                fromServiceWorker: Boolean(prev?.fromServiceWorker),
              },
        );
        setVersionVerified(false);
        if (verifyRes.pendingUpdateWasPresent && !verifyRes.verified) {
          setUpdateError({
            code: verifyRes.reason || 'UPDATE_VERIFICATION_FAILED',
            title: 'Update Verification Failed',
            message:
              'The app reloaded, but cached files still served an outdated version instead of the latest release.',
            action: 'Tap Update Now to clear cached files and install the latest build.',
          });
        } else if (!guard.loopDetected) {
          setUpdateError(null);
        }
        try {
          channelRef.current?.postMessage({
            type: 'new-version',
            version: targetReleaseId,
            appVersion: remoteAppVer,
            sw: false,
          });
        } catch {
          // ignore
        }
        setInitialVersionCheckDone(true);
        return { ok: true, outdated: true, manifest };
      }

      // Verified up-to-date!
      clearUpdateReloadGuardIfMatched(runningVersion);
      setUpdateInfo(null);
      setUpdateError(null);
      setUpdateStatusText('');
      setVersionVerified(true);
      setInitialVersionCheckDone(true);
      return { ok: true, outdated: false, manifest };
    },
    [],
  );

  const verifyVersionNow = useCallback(
    async (force = true): Promise<{
      verified: boolean;
      outdated: boolean;
      errorCode?: string;
      message?: string;
    }> => {
      const res = await checkDeployedVersion(force);
      const outdated = Boolean(res.outdated || updateInfoRef.current);
      if (outdated) {
        return {
          verified: false,
          outdated: true,
          errorCode: 'UPDATE_REQUIRED',
          message:
            updateInfoRef.current?.whatsNewSummary ||
            'A mandatory game update is required before entering the game.',
        };
      }
      if (!res.ok) {
        return {
          verified: false,
          outdated: false,
          errorCode: res.errorCode || 'UPDATE_CHECK_FAILED',
          message: res.errorMessage || 'Unable to verify server game version.',
        };
      }
      return { verified: true, outdated: false };
    },
    [checkDeployedVersion],
  );

  const performSafeActivation = useCallback(async () => {
    const info = updateInfoRef.current;
    if (!info || updatePhaseRef.current === 'updating') return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setUpdateError({
        code: 'NETWORK_OFFLINE',
        title: 'Cannot Install Update Offline',
        message: 'Your internet connection is offline. Updates require network access to download new assets.',
        action: 'Reconnect to Wi-Fi or mobile data and tap Update Now.',
      });
      return;
    }

    updatePhaseRef.current = 'updating';
    setUpdatePhase('updating');
    setUpdateError(null);

    const runningVersion = getRunningAppVersion();
    try {
      if (flushBeforeReloadRef.current) {
        setUpdateStatusText('Safely saving your player progress…');
        await Promise.race([
          flushBeforeReloadRef.current().catch(() => undefined),
          new Promise<void>((resolve) => window.setTimeout(resolve, 4000)),
        ]);
      }

      setUpdateStatusText('Checking latest server release…');
      const latestCheck = await fetchLatestVersionDetailed();
      if (!latestCheck.ok) {
        updatePhaseRef.current = 'idle';
        setUpdatePhase('idle');
        setUpdateStatusText('');
        setUpdateError({
          code: latestCheck.errorCode,
          title: 'Update Download Check Failed',
          message: latestCheck.message,
          action: 'Check your connection and tap Update Now to retry.',
        });
        return;
      }

      const targetReleaseId = latestCheck.manifest.version || info.releaseId;
      const targetAppVersion = latestCheck.manifest.appVersion || info.appVersion || CURRENT_APP_VERSION;

      setUpdateStatusText('Clearing cached app bundles and installing update…');
      markUpdateActivationPendingWhatsNew(targetAppVersion);
      recordPendingUpdateVerification({
        fromBuildVersion: runningVersion,
        fromAppVersion: CURRENT_APP_VERSION,
        targetBuildVersion: targetReleaseId,
        targetAppVersion,
        requestedAtMs: Date.now(),
      });
      recordUpdateReloadAttempt(runningVersion, targetReleaseId);

      // Force service worker registration check and cache clearing so stale bundles are never reused
      if (swRegRef.current) {
        await swRegRef.current.update().catch(() => undefined);
      }

      if (info.fromServiceWorker && updateSwFnRef.current) {
        setUpdateStatusText('Activating updated service worker…');
        try {
          await Promise.race([
            updateSwFnRef.current(true),
            new Promise<never>((_resolve, reject) =>
              window.setTimeout(() => reject(new Error('SW_ACTIVATION_TIMEOUT')), 6000),
            ),
          ]);
          window.setTimeout(() => {
            const fallbackUrl = buildCacheBustedUrl(window.location.href, targetReleaseId);
            window.location.replace(fallbackUrl);
          }, 1200);
          return;
        } catch {
          // Fall through to full cache purge + cache-busted reload
        }
      }

      await clearAppCachesBeforeReload();
      setUpdateStatusText('Reloading into verified version…');
      const nextUrl = buildCacheBustedUrl(window.location.href, targetReleaseId);
      if (nextUrl !== window.location.href) {
        window.location.replace(nextUrl);
      } else {
        window.location.reload();
      }
    } catch (err) {
      updatePhaseRef.current = 'idle';
      setUpdatePhase('idle');
      setUpdateStatusText('');
      setUpdateError({
        code: 'UPDATE_INSTALL_FAILED',
        title: 'Update Failed',
        message:
          err instanceof Error && err.message
            ? `Unable to install the latest version (${err.message}).`
            : 'Unable to complete update installation.',
        action: 'Tap Update Now to retry clearing old caches and reloading.',
      });
    }
  }, []);

  // Automatically resume waiting update activation once critical saves/purchases/uploads finish
  useEffect(() => {
    if (updatePhase !== 'waiting') return;
    if (
      canActivatePwaUpdateNow({
        criticalOpsCount,
        isCloudSyncBusy,
        isUploadingAvatar,
      })
    ) {
      void performSafeActivation();
    }
  }, [criticalOpsCount, isCloudSyncBusy, isUploadingAvatar, performSafeActivation, updatePhase]);

  const applyUpdateNow = useCallback(async () => {
    if (!updateInfoRef.current) {
      await checkDeployedVersion(true);
    }
    if (!updateInfoRef.current) return;
    if (updatePhaseRef.current === 'updating') return;

    if (
      !canActivatePwaUpdateNow({
        criticalOpsCount: criticalOpsCountRef.current,
        isCloudSyncBusy: isCloudSyncBusyRef.current,
        isUploadingAvatar: isUploadingAvatarRef.current,
      })
    ) {
      updatePhaseRef.current = 'waiting';
      setUpdatePhase('waiting');
      setUpdateStatusText('Waiting for active cloud save or upload to finish safely…');
      return;
    }
    await performSafeActivation();
  }, [checkDeployedVersion, performSafeActivation]);

  // Mandatory updates cannot be skipped or dismissed; preserved only as API-compatible no-op
  const dismissUpdateForLater = useCallback(() => {
    // Intentionally blocked: mandatory game updates cannot be dismissed or skipped.
  }, []);

  const reopenDismissedUpdate = useCallback(() => {
    writeDismissedUpdateVersion('');
  }, []);

  // Subscribe to mid-session API 426 / server-version mismatch signals
  useEffect(() => {
    return subscribeRequiredServerUpdate((sig) => {
      const runningVersion = getRunningAppVersion();
      const latestLocal = getLatestChangelogEntry();
      setVersionVerified(false);
      setUpdateInfo((prev) => ({
        releaseId: prev?.releaseId || `server-v${sig.requiredAppVersion}`,
        appVersion: sig.requiredAppVersion,
        fromServiceWorker: Boolean(prev?.fromServiceWorker),
        loopDetected: prev?.loopDetected || false,
        whatsNewTitle: prev?.whatsNewTitle || latestLocal.title,
        whatsNewSummary:
          sig.message || prev?.whatsNewSummary || latestLocal.summary,
        whatsNewHighlights:
          prev?.whatsNewHighlights ||
          latestLocal.sections.flatMap((s) => s.items.map((i) => i.title)).slice(0, 5),
      }));
      if (sig.source === 'api_426') {
        setUpdateError({
          code: 'SERVER_VERSION_REQUIRED',
          title: 'Mandatory Update Required',
          message:
            sig.message ||
            `Server requires version v${sig.requiredAppVersion} before accepting further gameplay actions (running v${CURRENT_APP_VERSION}).`,
          action: 'Tap Update Now to install the required game version.',
        });
      }
      clearUpdateReloadGuardIfMatched(runningVersion);
      void checkDeployedVersion(true);
    });
  }, [checkDeployedVersion]);

  // Re-verify version immediately on login / account switch
  useEffect(() => {
    if (!uid) return;
    void checkDeployedVersion(true);
  }, [checkDeployedVersion, uid]);

  // Service Worker registration + unified /version.json + Push Update Actions
  useEffect(() => {
    const runningVersion = getRunningAppVersion();
    clearUpdateReloadGuardIfMatched(runningVersion);

    let channel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        channel = new BroadcastChannel(VERSION_BROADCAST_CHANNEL);
        channelRef.current = channel;
        channel.onmessage = (ev: MessageEvent) => {
          const msg = ev?.data as
            | { type?: string; version?: string; appVersion?: string; sw?: boolean }
            | undefined;
          if (msg?.type === 'new-version' && msg.version && msg.version !== runningVersion) {
            const guard = evaluateUpdateReloadGuard(runningVersion, msg.version);
            setVersionVerified(false);
            setUpdateInfo((prev) =>
              prev?.releaseId === msg.version
                ? prev
                : {
                    releaseId: msg.version!,
                    appVersion: msg.appVersion || prev?.appVersion,
                    fromServiceWorker: Boolean(msg.sw),
                    loopDetected: guard.loopDetected,
                  },
            );
          }
        };
      }
    } catch {
      // BroadcastChannel unavailable
    }

    let swInterval: number | null = null;
    let swOnlineHandler: (() => void) | null = null;

    const triggerUpdateFromNotification = async (releaseIdHint: string, appVersionHint: string) => {
      try {
        await swRegRef.current?.update().catch(() => undefined);
      } catch {
        // ignore
      }
      const detected = await checkDeployedVersion(true);
      if (detected.outdated || updateInfoRef.current) {
        writeDismissedUpdateVersion('');
        await applyUpdateNow();
        return;
      }

      if (
        (releaseIdHint && releaseIdHint === runningVersion) ||
        (appVersionHint && appVersionHint === CURRENT_APP_VERSION)
      ) {
        onOpenWhatsNewRef.current?.();
        return;
      }

      if (releaseIdHint && releaseIdHint !== runningVersion) {
        pendingNotifApplyRef.current = { releaseId: releaseIdHint, appVersion: appVersionHint };
        setVersionVerified(false);
        setUpdateInfo({
          releaseId: releaseIdHint,
          appVersion: appVersionHint || undefined,
          fromServiceWorker: false,
          loopDetected: false,
        });
      }
    };

    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        const swTag = `sw-${CURRENT_APP_VERSION}-${runningVersion}`;
        void fetchLatestVersionDetailed()
          .then((res) => {
            const manifest = res.ok ? res.manifest : null;
            const releaseId =
              manifest?.version && manifest.version !== runningVersion
                ? manifest.version
                : swTag;
            const guard = evaluateUpdateReloadGuard(runningVersion, releaseId);
            const info: PwaUpdateInfo = {
              releaseId,
              appVersion: manifest?.appVersion,
              fromServiceWorker: true,
              loopDetected: guard.loopDetected,
              whatsNewTitle: manifest?.whatsNewTitle,
              whatsNewSummary: manifest?.whatsNewSummary,
              whatsNewHighlights: manifest?.whatsNewHighlights,
            };
            setVersionVerified(false);
            setUpdateInfo(info);
            try {
              channel?.postMessage({
                type: 'new-version',
                version: releaseId,
                appVersion: manifest?.appVersion,
                sw: true,
              });
            } catch {
              // ignore
            }
            if (pendingNotifApplyRef.current) {
              pendingNotifApplyRef.current = null;
              writeDismissedUpdateVersion('');
              void applyUpdateNow();
            }
          })
          .catch(() => {
            setVersionVerified(false);
            setUpdateInfo({
              releaseId: swTag,
              fromServiceWorker: true,
              loopDetected: false,
            });
          });
      },
      onRegisterError(error) {
        const msg = error instanceof Error ? error.message : String(error || 'Service worker registration failed');
        if (updateInfoRef.current) {
          setUpdateError({
            code: 'SW_REGISTRATION_ERROR',
            title: 'Service Worker Update Issue',
            message: `Background updater hit an error: ${msg}`,
            action: 'Tap Update Now to clear cached workers and reload fresh assets.',
          });
        }
      },
      onRegisteredSW(_swUrl, registration) {
        if (!registration) return;
        swRegRef.current = registration;
        const triggerSwCheck = () => {
          if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
          void registration.update().catch(() => undefined);
        };
        swInterval = window.setInterval(() => {
          if (!document.hidden) triggerSwCheck();
        }, SW_UPDATE_POLL_MS);
        swOnlineHandler = triggerSwCheck;
        window.addEventListener('online', triggerSwCheck);
      },
    });
    updateSwFnRef.current = updateSW;

    // Handle notification action messages from sw-push.js when app is already open
    const handleSwMessage = (event: MessageEvent) => {
      const data = event?.data as
        | { type?: string; releaseId?: string; appVersion?: string }
        | undefined;
      if (!data?.type) return;
      if (data.type === 'CET_PUSH_UPDATE_NOW') {
        void triggerUpdateFromNotification(data.releaseId || '', data.appVersion || '');
      } else if (data.type === 'CET_PUSH_UPDATE_LATER') {
        const rel = String(data.releaseId || '').trim();
        if (rel && rel !== runningVersion) {
          setVersionVerified(false);
          setUpdateInfo((prev) =>
            prev?.releaseId === rel
              ? prev
              : {
                  releaseId: rel,
                  appVersion: data.appVersion || prev?.appVersion,
                  fromServiceWorker: Boolean(prev?.fromServiceWorker),
                  loopDetected: false,
                },
          );
        }
      }
    };
    if (typeof navigator !== 'undefined' && navigator.serviceWorker) {
      navigator.serviceWorker.addEventListener('message', handleSwMessage);
    }

    const urlIntent =
      typeof window !== 'undefined'
        ? parseUpdateLaunchIntentFromUrl(window.location.href)
        : { action: null, releaseId: '', appVersion: '' };
    if (urlIntent.action === 'apply' && typeof window !== 'undefined') {
      const cleanedPath = stripUpdateQueryParamsFromUrl(window.location.href);
      window.history.replaceState(null, '', cleanedPath);
    }

    void readSwPushMetaState().then(async (meta) => {
      writeDismissedUpdateVersion('');
      const applyRelease = urlIntent.releaseId || meta.pendingApplyReleaseId || '';
      const applyAppVer = urlIntent.appVersion || meta.pendingApplyAppVersion || '';
      const shouldApply = urlIntent.action === 'apply' || Boolean(meta.pendingApplyReleaseId);

      if (meta.pendingApplyReleaseId) {
        await clearSwPendingApplyState();
      }
      if (shouldApply) {
        await triggerUpdateFromNotification(applyRelease, applyAppVer);
      } else {
        await checkDeployedVersion(true);
      }
    });

    // Listen to foreground FCM messages when app is focused
    const unsubForegroundPush = subscribeForegroundPushMessages((payload) => {
      if (payload.releaseId && payload.releaseId !== runningVersion) {
        setVersionVerified(false);
        setUpdateInfo((prev) =>
          prev?.releaseId === payload.releaseId
            ? prev
            : {
                releaseId: payload.releaseId,
                appVersion: payload.appVersion || prev?.appVersion,
                fromServiceWorker: Boolean(prev?.fromServiceWorker),
                loopDetected: false,
              },
        );
      }
      void checkDeployedVersion(true);
      void swRegRef.current?.update().catch(() => undefined);
    });

    const pollIv = window.setInterval(() => {
      if (!document.hidden) void checkDeployedVersion(false);
    }, VERSION_POLL_INTERVAL_MS);

    const onVis = () => {
      if (document.visibilityState === 'visible') {
        void checkDeployedVersion(false);
      }
    };
    const onFocus = () => void checkDeployedVersion(false);
    const onOnline = () => void checkDeployedVersion(true);

    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onOnline);

    return () => {
      if (swInterval !== null) window.clearInterval(swInterval);
      if (swOnlineHandler) window.removeEventListener('online', swOnlineHandler);
      window.clearInterval(pollIv);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onOnline);
      if (typeof navigator !== 'undefined' && navigator.serviceWorker) {
        navigator.serviceWorker.removeEventListener('message', handleSwMessage);
      }
      unsubForegroundPush();
      channelRef.current = null;
      channel?.close();
    };
  }, [applyUpdateNow, checkDeployedVersion]);

  // Keep FCM device registration synchronized silently when signed in & opted in (0 writes if unchanged)
  useEffect(() => {
    if (!uid || uid.startsWith('offline') || !platformInfo.supported) return;
    if (
      readUpdatePushPreference() === 'enabled' &&
      getBrowserNotificationPermission() === 'granted'
    ) {
      void syncPushDeviceRegistration({
        uid,
        platformInfo,
        isStandalone: isRunningStandalone,
        enabled: true,
      }).then(() => setPushStateTick((t) => t + 1));
    }
  }, [isRunningStandalone, platformInfo, uid]);

  const enableUpdatePush = useCallback(async () => {
    if (pushBusy) return;
    setPushBusy(true);
    try {
      const res = await requestAndEnableUpdatePush({
        uid,
        platformInfo,
        isStandalone: isRunningStandalone,
      });
      onInstallOutcomeMessageRef.current?.(res.message);
      setPushStateTick((t) => t + 1);
    } finally {
      setPushBusy(false);
    }
  }, [isRunningStandalone, platformInfo, pushBusy, uid]);

  const disableUpdatePushAlerts = useCallback(async () => {
    if (pushBusy) return;
    setPushBusy(true);
    try {
      await disableUpdatePush({
        uid,
        platformInfo,
        isStandalone: isRunningStandalone,
      });
      onInstallOutcomeMessageRef.current?.(
        'Update push alerts paused — mandatory in-app updates remain active.',
      );
      setPushStateTick((t) => t + 1);
    } finally {
      setPushBusy(false);
    }
  }, [isRunningStandalone, platformInfo, pushBusy, uid]);

  const pushUiStatus = useMemo(() => {
    void pushStateTick;
    return resolveUpdatePushUiStatus({
      platformInfo,
      uid,
      permission: getBrowserNotificationPermission(),
      preference: readUpdatePushPreference(),
    });
  }, [platformInfo, pushStateTick, uid]);

  const installUiState = useMemo(
    () =>
      resolvePwaInstallUiState({
        platformInfo,
        isRunningStandalone,
        hasDeferredPrompt: Boolean(deferredPrompt),
        isInstalling,
        appInstalledInSession,
        relatedAppInstalled,
      }),
    [
      appInstalledInSession,
      deferredPrompt,
      isInstalling,
      isRunningStandalone,
      platformInfo,
      relatedAppInstalled,
    ],
  );

  const installInstructions = useMemo(
    () => buildPwaInstallInstructions(platformInfo),
    [platformInfo],
  );

  const toggleGuideExpanded = useCallback((next?: boolean) => {
    setGuideExpanded((prev) => {
      const target = typeof next === 'boolean' ? next : !prev;
      if (target) {
        writePwaGuideDismissed(false);
        setGuideDismissed(false);
      }
      return target;
    });
  }, []);

  const dismissGuide = useCallback(() => {
    setGuideExpanded(false);
    setGuideDismissed(true);
    writePwaGuideDismissed(true);
  }, []);

  const triggerInstall = useCallback(async (): Promise<
    'prompted' | 'guide' | 'open-app' | 'unavailable'
  > => {
    if (!platformInfo.supported) return 'unavailable';
    if (installUiState === 'already-installed') return 'open-app';
    if (installUiState === 'open-app') {
      setGuideExpanded(true);
      return 'open-app';
    }
    if (installUiState === 'unavailable') {
      setGuideExpanded(true);
      return 'unavailable';
    }

    const promptEvent = deferredPromptRef.current;
    if (!promptEvent) {
      writePwaGuideDismissed(false);
      setGuideDismissed(false);
      setGuideExpanded(true);
      return 'guide';
    }

    setIsInstalling(true);
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      setDeferredPrompt(null);
      if (choice.outcome === 'accepted') {
        setAppInstalledInSession(true);
        setGuideExpanded(false);
        onInstallOutcomeMessageRef.current?.('Installing Country Economy Tycoon…');
        window.setTimeout(() => {
          setIsInstalling(false);
        }, 8000);
        return 'prompted';
      }
      setIsInstalling(false);
      writePwaGuideDismissed(false);
      setGuideDismissed(false);
      setGuideExpanded(true);
      return 'guide';
    } catch {
      setIsInstalling(false);
      setGuideExpanded(true);
      return 'guide';
    }
  }, [installUiState, platformInfo.supported]);

  const mandatoryUpdateRequired = useMemo(() => {
    return Boolean(updateInfo) || updatePhase === 'waiting' || updatePhase === 'updating';
  }, [updateInfo, updatePhase]);

  const updateBannerVisible = mandatoryUpdateRequired;
  const hasDismissedUpdatePending = false;

  const hasCriticalOpsActive = !canActivatePwaUpdateNow({
    criticalOpsCount,
    isCloudSyncBusy,
    isUploadingAvatar,
  });

  return {
    platformInfo,
    installUiState,
    installInstructions,
    guideExpanded,
    guideDismissed,
    isOnline,
    isStandalone: isRunningStandalone,
    mandatoryUpdateRequired,
    initialVersionCheckDone,
    versionVerified,
    updateBannerVisible,
    hasDismissedUpdatePending,
    updateInfo,
    updatePhase,
    updateStatusText,
    updateError,
    hasCriticalOpsActive,
    pushUiStatus,
    pushBusy,
    triggerInstall,
    toggleGuideExpanded,
    dismissGuide,
    applyUpdateNow,
    dismissUpdateForLater,
    reopenDismissedUpdate,
    verifyVersionNow,
    enableUpdatePush,
    disableUpdatePushAlerts,
    beginCriticalOp,
  };
}
