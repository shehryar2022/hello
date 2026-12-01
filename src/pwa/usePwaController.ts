import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';
import {
  buildCacheBustedUrl,
  clearAppCachesBeforeReload,
  clearUpdateReloadGuardIfMatched,
  evaluateUpdateReloadGuard,
  fetchLatestVersion,
  getRunningAppVersion,
  isNewerVersionDeployed,
  recordUpdateReloadAttempt,
  VERSION_BROADCAST_CHANNEL,
  VERSION_POLL_INTERVAL_MS,
} from '../game/versionCheck';
import { CURRENT_APP_VERSION } from '../game/changelog';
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
  shouldShowUpdateBannerForVersion,
  writeDismissedUpdateVersion,
} from './pwaUpdateState';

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
  fromServiceWorker: boolean;
  loopDetected: boolean;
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
  updateBannerVisible: boolean;
  updateInfo: PwaUpdateInfo | null;
  updatePhase: PwaUpdatePhase;
  hasCriticalOpsActive: boolean;
  triggerInstall: () => Promise<'prompted' | 'guide' | 'open-app' | 'unavailable'>;
  toggleGuideExpanded: (next?: boolean) => void;
  dismissGuide: () => void;
  applyUpdateNow: () => Promise<void>;
  dismissUpdateForLater: () => void;
  beginCriticalOp: () => () => void;
}

interface UsePwaControllerParams {
  isCloudSyncBusy: boolean;
  isUploadingAvatar: boolean;
  flushBeforeReload?: () => Promise<void>;
  onInstallOutcomeMessage?: (msg: string) => void;
}

const SW_UPDATE_POLL_MS = 5 * 60 * 1000;

export function usePwaController({
  isCloudSyncBusy,
  isUploadingAvatar,
  flushBeforeReload,
  onInstallOutcomeMessage,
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

  const [dismissedTick, setDismissedTick] = useState(0);
  const [criticalOpsCount, setCriticalOpsCount] = useState(0);
  const criticalOpsCountRef = useRef(0);
  const isCloudSyncBusyRef = useRef(isCloudSyncBusy);
  isCloudSyncBusyRef.current = isCloudSyncBusy;
  const isUploadingAvatarRef = useRef(isUploadingAvatar);
  isUploadingAvatarRef.current = isUploadingAvatar;
  const flushBeforeReloadRef = useRef(flushBeforeReload);
  flushBeforeReloadRef.current = flushBeforeReload;

  const updateSwFnRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);
  const lastVersionCheckAtRef = useRef<number>(0);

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
      onInstallOutcomeMessage?.('Country Economy Tycoon installed on your device!');
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, [onInstallOutcomeMessage, platformInfo.supported]);

  // Track online / offline connection cleanly without false cloud errors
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

  // Service Worker registration + unified /version.json non-blocking update detection
  useEffect(() => {
    const runningVersion = getRunningAppVersion();
    clearUpdateReloadGuardIfMatched(runningVersion);

    let channel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        channel = new BroadcastChannel(VERSION_BROADCAST_CHANNEL);
        channel.onmessage = (ev: MessageEvent) => {
          const msg = ev?.data as { type?: string; version?: string; sw?: boolean } | undefined;
          if (msg?.type === 'new-version' && msg.version && msg.version !== runningVersion) {
            const guard = evaluateUpdateReloadGuard(runningVersion, msg.version);
            setUpdateInfo((prev) =>
              prev?.releaseId === msg.version
                ? prev
                : {
                    releaseId: msg.version!,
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

    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        const swTag = `sw-${CURRENT_APP_VERSION}-${runningVersion}`;
        void fetchLatestVersion()
          .then((manifest) => {
            const releaseId =
              manifest?.version && manifest.version !== runningVersion
                ? manifest.version
                : swTag;
            const guard = evaluateUpdateReloadGuard(runningVersion, releaseId);
            setUpdateInfo({
              releaseId,
              fromServiceWorker: true,
              loopDetected: guard.loopDetected,
            });
            try {
              channel?.postMessage({ type: 'new-version', version: releaseId, sw: true });
            } catch {
              // ignore
            }
          })
          .catch(() => {
            setUpdateInfo({
              releaseId: swTag,
              fromServiceWorker: true,
              loopDetected: false,
            });
          });
      },
      onRegisteredSW(_swUrl, registration) {
        if (!registration) return;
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

    const checkDeployedVersion = async (force = false) => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      const now = Date.now();
      if (!force && now - lastVersionCheckAtRef.current < 5_000) return;
      lastVersionCheckAtRef.current = now;

      const manifest = await fetchLatestVersion();
      if (!isNewerVersionDeployed(runningVersion, manifest) || !manifest) return;
      const guard = evaluateUpdateReloadGuard(runningVersion, manifest.version);
      setUpdateInfo((prev) =>
        prev?.releaseId === manifest.version
          ? prev
          : {
              releaseId: manifest.version,
              fromServiceWorker: Boolean(prev?.fromServiceWorker),
              loopDetected: guard.loopDetected,
            },
      );
      try {
        channel?.postMessage({ type: 'new-version', version: manifest.version, sw: false });
      } catch {
        // ignore
      }
    };

    void checkDeployedVersion(true);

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
      channel?.close();
    };
  }, []);

  const performSafeActivation = useCallback(async () => {
    const info = updateInfoRef.current;
    if (!info || updatePhaseRef.current === 'updating') return;
    updatePhaseRef.current = 'updating';
    setUpdatePhase('updating');

    const runningVersion = getRunningAppVersion();
    try {
      if (flushBeforeReloadRef.current) {
        await Promise.race([
          flushBeforeReloadRef.current().catch(() => undefined),
          new Promise<void>((resolve) => window.setTimeout(resolve, 4000)),
        ]);
      }

      markUpdateActivationPendingWhatsNew(CURRENT_APP_VERSION);
      recordUpdateReloadAttempt(runningVersion, info.releaseId);

      if (info.fromServiceWorker && updateSwFnRef.current) {
        await updateSwFnRef.current(true);
        // Fallback reload in case controllerchange doesn't reload automatically
        window.setTimeout(() => {
          window.location.reload();
        }, 1200);
        return;
      }

      await clearAppCachesBeforeReload();
      const nextUrl = buildCacheBustedUrl(window.location.href, info.releaseId);
      if (nextUrl !== window.location.href) {
        window.location.replace(nextUrl);
      } else {
        window.location.reload();
      }
    } catch {
      window.location.reload();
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
      return;
    }
    await performSafeActivation();
  }, [performSafeActivation]);

  const dismissUpdateForLater = useCallback(() => {
    const info = updateInfoRef.current;
    if (!info) return;
    writeDismissedUpdateVersion(info.releaseId);
    setUpdatePhase('idle');
    setDismissedTick((t) => t + 1);
  }, []);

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
        onInstallOutcomeMessage?.('Installing Country Economy Tycoon…');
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
  }, [installUiState, onInstallOutcomeMessage, platformInfo.supported]);

  const updateBannerVisible = useMemo(() => {
    void dismissedTick;
    if (!updateInfo) return false;
    if (updatePhase === 'waiting' || updatePhase === 'updating') return true;
    return shouldShowUpdateBannerForVersion(updateInfo.releaseId);
  }, [dismissedTick, updateInfo, updatePhase]);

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
    updateBannerVisible,
    updateInfo,
    updatePhase,
    hasCriticalOpsActive,
    triggerInstall,
    toggleGuideExpanded,
    dismissGuide,
    applyUpdateNow,
    dismissUpdateForLater,
    beginCriticalOp,
  };
}
