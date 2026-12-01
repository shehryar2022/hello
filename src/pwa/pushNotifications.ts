import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  deleteToken,
  getMessaging,
  getToken,
  isSupported as isMessagingSupported,
  onMessage,
  type Messaging,
} from 'firebase/messaging';
import { db, firebaseApp, isFirebaseConfigured } from '../firebase/config';
import { CURRENT_APP_VERSION } from '../game/changelog';
import type { PwaPlatformInfo } from './pwaPlatform';
import {
  buildPushDeviceId,
  buildPushRegistrationSignature,
  getOrCreateLocalDeviceSalt,
  isPushSupportedPlatform,
  PUSH_META_CACHE,
  PUSH_META_URL,
  readStoredPushSignature,
  sanitizePushBrowserId,
  writeStoredPushSignature,
  writeUpdatePushPreference,
} from './pushNotificationLogic';

export type UpdatePushUiStatus =
  | 'unsupported'
  | 'unconfigured'
  | 'denied'
  | 'needs-auth'
  | 'prompt'
  | 'enabled'
  | 'disabled';

export interface SwPushMetaState {
  lastShownReleaseId?: string;
  dismissedReleaseId?: string;
  dismissedAppVersion?: string;
  pendingApplyReleaseId?: string;
  pendingApplyAppVersion?: string;
}

export interface ForegroundUpdatePushPayload {
  releaseId: string;
  appVersion: string;
}

function getPublicVapidKey(): string {
  try {
    return String(import.meta.env?.VITE_FIREBASE_VAPID_KEY || '').trim();
  } catch {
    return '';
  }
}

export function isPushNotificationApiAvailable(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  return (
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

export function getBrowserNotificationPermission(): NotificationPermission | 'unsupported' {
  if (!isPushNotificationApiAvailable()) return 'unsupported';
  try {
    return Notification.permission;
  } catch {
    return 'unsupported';
  }
}

export async function readSwPushMetaState(): Promise<SwPushMetaState> {
  try {
    if (typeof caches === 'undefined') return {};
    const cache = await caches.open(PUSH_META_CACHE);
    const res = await cache.match(PUSH_META_URL);
    if (!res) return {};
    const json = (await res.json()) as SwPushMetaState;
    return json && typeof json === 'object' ? json : {};
  } catch {
    return {};
  }
}

export async function clearSwPendingApplyState(): Promise<void> {
  try {
    if (typeof caches === 'undefined') return;
    const cache = await caches.open(PUSH_META_CACHE);
    const cur = await readSwPushMetaState();
    if (!cur.pendingApplyReleaseId && !cur.pendingApplyAppVersion) return;
    const next: SwPushMetaState = {
      ...cur,
      pendingApplyReleaseId: '',
      pendingApplyAppVersion: '',
    };
    await cache.put(
      PUSH_META_URL,
      new Response(JSON.stringify(next), {
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      }),
    );
  } catch {
    // ignore
  }
}

export async function recordSwDismissedRelease(
  releaseId: string,
  appVersion: string,
): Promise<void> {
  try {
    if (typeof caches === 'undefined') return;
    const cache = await caches.open(PUSH_META_CACHE);
    const cur = await readSwPushMetaState();
    const next: SwPushMetaState = {
      ...cur,
      dismissedReleaseId: releaseId,
      dismissedAppVersion: appVersion,
    };
    await cache.put(
      PUSH_META_URL,
      new Response(JSON.stringify(next), {
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      }),
    );
  } catch {
    // ignore
  }
}

async function resolveMessagingInstance(): Promise<Messaging | null> {
  if (!isFirebaseConfigured || !firebaseApp) return null;
  try {
    const supported = await isMessagingSupported();
    if (!supported) return null;
    return getMessaging(firebaseApp);
  } catch {
    return null;
  }
}

async function waitForActiveSwRegistration(timeoutMs = 6000): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !navigator.serviceWorker) return null;
  try {
    const reg = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), timeoutMs)),
    ]);
    return reg;
  } catch {
    return null;
  }
}

export function resolveUpdatePushUiStatus(params: {
  platformInfo: PwaPlatformInfo;
  uid: string | null | undefined;
  permission: NotificationPermission | 'unsupported';
  preference: 'enabled' | 'disabled' | 'unset';
}): UpdatePushUiStatus {
  if (!isPushSupportedPlatform(params.platformInfo) || !isPushNotificationApiAvailable()) {
    return 'unsupported';
  }
  if (!getPublicVapidKey() || !isFirebaseConfigured) {
    return 'unconfigured';
  }
  if (params.permission === 'denied') {
    return 'denied';
  }
  if (!params.uid || params.uid.startsWith('offline')) {
    return 'needs-auth';
  }
  if (params.preference === 'disabled') {
    return 'disabled';
  }
  if (params.permission === 'granted' && params.preference === 'enabled') {
    return 'enabled';
  }
  return 'prompt';
}

export async function syncPushDeviceRegistration(params: {
  uid: string;
  platformInfo: PwaPlatformInfo;
  isStandalone: boolean;
  enabled: boolean;
}): Promise<{ ok: boolean; status: 'synced' | 'unchanged' | 'removed' | 'unavailable'; error?: string }> {
  if (!params.uid || params.uid.startsWith('offline') || !db) {
    return { ok: false, status: 'unavailable' };
  }
  if (!isPushSupportedPlatform(params.platformInfo) || !isPushNotificationApiAvailable()) {
    return { ok: false, status: 'unavailable' };
  }

  const salt = getOrCreateLocalDeviceSalt();
  const deviceId = buildPushDeviceId(params.uid, salt);
  if (!deviceId) {
    return { ok: false, status: 'unavailable' };
  }

  const vapidKey = getPublicVapidKey();
  if (!vapidKey) {
    return { ok: false, status: 'unavailable' };
  }

  const deviceRef = doc(db, 'pushDevices', deviceId);

  if (!params.enabled || getBrowserNotificationPermission() !== 'granted') {
    const prevSig = readStoredPushSignature();
    if (!prevSig) {
      return { ok: true, status: 'unchanged' };
    }
    try {
      const messaging = await resolveMessagingInstance();
      if (messaging) {
        await deleteToken(messaging).catch(() => false);
      }
      await deleteDoc(deviceRef).catch(() => undefined);
      writeStoredPushSignature('');
      return { ok: true, status: 'removed' };
    } catch (err) {
      return {
        ok: false,
        status: 'unavailable',
        error: err instanceof Error ? err.message : 'Unable to remove device registration.',
      };
    }
  }

  const [messaging, swReg] = await Promise.all([
    resolveMessagingInstance(),
    waitForActiveSwRegistration(),
  ]);
  if (!messaging || !swReg) {
    return { ok: false, status: 'unavailable', error: 'Service worker push is not ready yet.' };
  }

  let token = '';
  try {
    token = await getToken(messaging, {
      vapidKey,
      serviceWorkerRegistration: swReg,
    });
  } catch (err) {
    return {
      ok: false,
      status: 'unavailable',
      error: err instanceof Error ? err.message : 'Unable to register device push token.',
    };
  }

  if (!token || token.length < 20) {
    return { ok: false, status: 'unavailable' };
  }

  const platform = params.platformInfo.platform as 'android' | 'windows';
  const browser = sanitizePushBrowserId(params.platformInfo.browser);
  const installMode: 'standalone' | 'browser' = params.isStandalone ? 'standalone' : 'browser';
  const nextSig = buildPushRegistrationSignature({
    uid: params.uid,
    deviceId,
    token,
    platform,
    browser,
    installMode,
    enabled: true,
    appVersion: CURRENT_APP_VERSION,
  });

  if (readStoredPushSignature() === nextSig) {
    return { ok: true, status: 'unchanged' };
  }

  try {
    const existing = await getDoc(deviceRef);
    if (existing.exists()) {
      await updateDoc(deviceRef, {
        token,
        platform,
        browser,
        installMode,
        enabled: true,
        appVersion: CURRENT_APP_VERSION,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(deviceRef, {
        uid: params.uid,
        deviceId,
        token,
        platform,
        browser,
        installMode,
        enabled: true,
        appVersion: CURRENT_APP_VERSION,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    writeStoredPushSignature(nextSig);
    return { ok: true, status: 'synced' };
  } catch (err) {
    return {
      ok: false,
      status: 'unavailable',
      error: err instanceof Error ? err.message : 'Could not save device notification settings.',
    };
  }
}

export async function requestAndEnableUpdatePush(params: {
  uid: string | null | undefined;
  platformInfo: PwaPlatformInfo;
  isStandalone: boolean;
}): Promise<{
  ok: boolean;
  permission: NotificationPermission | 'unsupported';
  message: string;
}> {
  if (!isPushSupportedPlatform(params.platformInfo) || !isPushNotificationApiAvailable()) {
    return {
      ok: false,
      permission: 'unsupported',
      message: 'System update notifications are only supported on Android and Windows browsers.',
    };
  }
  if (!getPublicVapidKey() || !isFirebaseConfigured) {
    return {
      ok: false,
      permission: getBrowserNotificationPermission(),
      message: 'Web push key is not configured yet — the in-app Update Banner will notify you instead.',
    };
  }
  if (!params.uid || params.uid.startsWith('offline')) {
    return {
      ok: false,
      permission: getBrowserNotificationPermission(),
      message: 'Please sign in first to register this device for update alerts.',
    };
  }

  let perm = getBrowserNotificationPermission();
  if (perm === 'default') {
    try {
      perm = await Notification.requestPermission();
    } catch {
      perm = 'denied';
    }
  }

  if (perm !== 'granted') {
    writeUpdatePushPreference('disabled');
    return {
      ok: false,
      permission: perm,
      message:
        perm === 'denied'
          ? 'Browser notifications are blocked — the in-app Update Banner will still show new updates.'
          : 'Notification permission was dismissed.',
    };
  }

  writeUpdatePushPreference('enabled');
  const syncRes = await syncPushDeviceRegistration({
    uid: params.uid,
    platformInfo: params.platformInfo,
    isStandalone: params.isStandalone,
    enabled: true,
  });
  if (!syncRes.ok) {
    return {
      ok: false,
      permission: perm,
      message: syncRes.error || 'Could not register this device for update notifications.',
    };
  }

  return {
    ok: true,
    permission: perm,
    message: 'Update notifications enabled on this device!',
  };
}

export async function disableUpdatePush(params: {
  uid: string | null | undefined;
  platformInfo: PwaPlatformInfo;
  isStandalone: boolean;
}): Promise<void> {
  writeUpdatePushPreference('disabled');
  if (params.uid && !params.uid.startsWith('offline')) {
    await syncPushDeviceRegistration({
      uid: params.uid,
      platformInfo: params.platformInfo,
      isStandalone: params.isStandalone,
      enabled: false,
    });
  } else {
    writeStoredPushSignature('');
  }
}

export function subscribeForegroundPushMessages(
  onUpdateMessage: (payload: ForegroundUpdatePushPayload) => void,
): () => void {
  let cancelled = false;
  let unsubscribeFn: (() => void) | null = null;

  void resolveMessagingInstance().then((messaging) => {
    if (cancelled || !messaging) return;
    unsubscribeFn = onMessage(messaging, (payload) => {
      const data = payload?.data;
      if (!data || data.kind !== 'app_update') return;
      const releaseId = String(data.releaseId || data.version || '').trim();
      const appVersion = String(data.appVersion || '').trim();
      if (releaseId) {
        onUpdateMessage({ releaseId, appVersion });
      }
    });
  });

  return () => {
    cancelled = true;
    unsubscribeFn?.();
  };
}
