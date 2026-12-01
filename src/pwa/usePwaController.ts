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
import {
  parseUpdateLaunchIntentFromUrl,
  readUpdatePushPreference,
  stripUpdateQueryParamsFromUrl,
} from './pushNotificationLogic';
import {
  clearSwPendingApplyState,
  disableUpdatePush,
  getBrowserNotificationPermission,
  recordSwDismissedRelease,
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
  hasDismissedUpdatePending: boolean;
  updateInfo: PwaUpdateInfo | null;
  updatePhase: PwaUpdatePhase;
  hasCriticalOpsActive: boolean;
  pushUiStatus: UpdatePushUiStatus;
  pushBusy: boolean;
  triggerInstall: () => Promise<'prompted' | 'guide' | 'open-app' | 'unavailable'>;
  toggleGuideExpanded: (next?: boolean) => void;
  dismissGuide: () => void;
  applyUpdateNow: () => Promise<void>;
  dismissUpdateForLater: () => void;
  reopenDismissedUpdate: () => void;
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

const SW_UPDATE_POLL_MS = 5 * 60 * 1000;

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

  const [dismissedTick, setDismissedTick] = useState(0);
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

      markUpdateActivationPendingWhatsNew(info.appVersion || CURRENT_APP_VERSION);
      recordUpdateReloadAttempt(runningVersion, info.releaseId);

      if (info.fromServiceWorker && updateSwFnRef.current) {
        await updateSwFnRef.current(true);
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
    void recordSwDismissedRelease(info.releaseId, info.appVersion || CURRENT_APP_VERSION);
    setUpdatePhase('idle');
    setDismissedTick((t) => t + 1);
  }, []);

  const reopenDismissedUpdate = useCallback(() => {
    writeDismissedUpdateVersion('');
    setDismissedTick((t) => t + 1);
  }, []);

  // Service Worker registration + unified /version.json + Push Update Actions
  useEffect(() => {
    const runningVersion = getRunningAppVersion();
    clearUpdateReloadGuardIfMatched(runningVersion);

    let channel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        channel = new BroadcastChannel(VERSION_BROADCAST_CHANNEL);
        channel.onmessage = (ev: MessageEvent) => {
          const msg = ev?.data as
            | { type?: string; version?: string; appVersion?: string; sw?: boolean }
            | undefined;
          if (msg?.type === 'new-version' && msg.version && msg.version !== runningVersion) {
            const guard = evaluateUpdateReloadGuard(runningVersion, msg.version);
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

    const checkDeployedVersion = async (force = false): Promise<PwaUpdateInfo | null> => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
      const now = Date.now();
      if (!force && now - lastVersionCheckAtRef.current < 5_000) return updateInfoRef.current;
      lastVersionCheckAtRef.current = now;

      const manifest = await fetchLatestVersion();
      if (!isNewerVersionDeployed(runningVersion, manifest) || !manifest) return null;
      const guard = evaluateUpdateReloadGuard(runningVersion, manifest.version);
      const nextInfo: PwaUpdateInfo = {
        releaseId: manifest.version,
        appVersion: manifest.appVersion,
        fromServiceWorker: Boolean(updateInfoRef.current?.fromServiceWorker),
        loopDetected: guard.loopDetected,
      };
      setUpdateInfo((prev) =>
        prev?.releaseId === manifest.version && prev?.appVersion === manifest.appVersion
          ? prev
          : {
              ...nextInfo,
              fromServiceWorker: Boolean(prev?.fromServiceWorker),
            },
      );
      try {
        channel?.postMessage({
          type: 'new-version',
          version: manifest.version,
          appVersion: manifest.appVersion,
          sw: false,
        });
      } catch {
        // ignore
      }
      return nextInfo;
    };

    const triggerUpdateFromNotification = async (releaseIdHint: string, appVersionHint: string) => {
      try {
        await swRegRef.current?.update().catch(() => undefined);
      } catch {
        // ignore
      }
      const detected = await checkDeployedVersion(true);
      const effectiveInfo = detected || updateInfoRef.current;
      if (effectiveInfo) {
        writeDismissedUpdateVersion('');
        setDismissedTick((t) => t + 1);
        await applyUpdateNow();
        return;
      }

      // If the browser already booted directly into the new version, open What's New once cleanly
      if (
        (releaseIdHint && releaseIdHint === runningVersion) ||
        (appVersionHint && appVersionHint === CURRENT_APP_VERSION)
      ) {
        onOpenWhatsNewRef.current?.();
        return;
      }

      if (releaseIdHint && releaseIdHint !== runningVersion) {
        pendingNotifApplyRef.current = { releaseId: releaseIdHint, appVersion: appVersionHint };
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
        void fetchLatestVersion()
          .then((manifest) => {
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
            };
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
            setUpdateInfo({
              releaseId: swTag,
              fromServiceWorker: true,
              loopDetected: false,
            });
          });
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
        if (rel) {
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
          writeDismissedUpdateVersion(rel);
          setDismissedTick((t) => t + 1);
        }
      }
    };
    if (typeof navigator !== 'undefined' && navigator.serviceWorker) {
      navigator.serviceWorker.addEventListener('message', handleSwMessage);
    }

    // Handle launch intent from OS notification tap (?cet_update=apply or SW meta cache)
    const urlIntent =
      typeof window !== 'undefined'
        ? parseUpdateLaunchIntentFromUrl(window.location.href)
        : { action: null, releaseId: '', appVersion: '' };
    if (urlIntent.action === 'apply' && typeof window !== 'undefined') {
      const cleanedPath = stripUpdateQueryParamsFromUrl(window.location.href);
      window.history.replaceState(null, '', cleanedPath);
    }

    void readSwPushMetaState().then(async (meta) => {
      if (meta.dismissedReleaseId && !urlIntent.action && !meta.pendingApplyReleaseId) {
        writeDismissedUpdateVersion(meta.dismissedReleaseId);
        setDismissedTick((t) => t + 1);
      }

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
      channel?.close();
    };
  }, [applyUpdateNow]);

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
        'Update push alerts paused — in-app update banner remains active.',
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

  const updateBannerVisible = useMemo(() => {
    void dismissedTick;
    if (!updateInfo) return false;
    if (updatePhase === 'waiting' || updatePhase === 'updating') return true;
    return shouldShowUpdateBannerForVersion(updateInfo.releaseId);
  }, [dismissedTick, updateInfo, updatePhase]);

  const hasDismissedUpdatePending = useMemo(() => {
    void dismissedTick;
    if (!updateInfo) return false;
    return !shouldShowUpdateBannerForVersion(updateInfo.releaseId) && updatePhase === 'idle';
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
    hasDismissedUpdatePending,
    updateInfo,
    updatePhase,
    hasCriticalOpsActive,
    pushUiStatus,
    pushBusy,
    triggerInstall,
    toggleGuideExpanded,
    dismissGuide,
    applyUpdateNow,
    dismissUpdateForLater,
    reopenDismissedUpdate,
    enableUpdatePush,
    disableUpdatePushAlerts,
    beginCriticalOp,
  };
}
