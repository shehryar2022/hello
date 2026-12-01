import type { PwaPlatformInfo } from './pwaPlatform';

export const PUSH_PREF_KEY = 'cet_update_push_pref_v1';
export const PUSH_DEVICE_ID_KEY = 'cet_push_device_id_v1';
export const PUSH_REG_SIG_KEY = 'cet_push_reg_sig_v1';
export const PUSH_META_CACHE = 'cet-push-meta-v1';
export const PUSH_META_URL = '/__cet_push_state__.json';

export type UpdatePushPreference = 'enabled' | 'disabled' | 'unset';

export interface UpdateLaunchIntent {
  action: 'apply' | null;
  releaseId: string;
  appVersion: string;
}

export interface PushDeviceDocPayload {
  uid: string;
  deviceId: string;
  token: string;
  platform: 'android' | 'windows';
  browser: string;
  installMode: 'standalone' | 'browser';
  enabled: boolean;
  appVersion: string;
}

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

export function isPushSupportedPlatform(platformInfo: PwaPlatformInfo): boolean {
  if (!platformInfo.supported || platformInfo.isEmbeddedWebView) {
    return false;
  }
  return platformInfo.platform === 'android' || platformInfo.platform === 'windows';
}

export function sanitizePushBrowserId(browser: PwaPlatformInfo['browser']): string {
  switch (browser) {
    case 'chrome':
    case 'edge':
    case 'samsung':
    case 'opera':
    case 'firefox':
      return browser;
    default:
      return 'other';
  }
}

export function readUpdatePushPreference(
  storage: StorageReader | null = defaultStorage(),
): UpdatePushPreference {
  try {
    const raw = (storage?.getItem(PUSH_PREF_KEY) || '').trim();
    if (raw === 'enabled' || raw === 'disabled') return raw;
  } catch {
    // ignore
  }
  return 'unset';
}

export function writeUpdatePushPreference(
  pref: UpdatePushPreference,
  storage: StorageWriter | null = defaultStorage(),
): void {
  try {
    if (!storage) return;
    if (pref === 'unset') {
      storage.removeItem(PUSH_PREF_KEY);
    } else {
      storage.setItem(PUSH_PREF_KEY, pref);
    }
  } catch {
    // ignore
  }
}

export function buildPushDeviceId(uid: string, deviceSalt: string): string {
  const cleanUid = uid.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 48);
  const cleanSalt = deviceSalt.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 48);
  if (!cleanUid || !cleanSalt) return '';
  return `dev_${cleanUid}_${cleanSalt}`.slice(0, 128);
}

export function getOrCreateLocalDeviceSalt(
  storage: StorageWriter | null = defaultStorage(),
): string {
  try {
    const existing = (storage?.getItem(PUSH_DEVICE_ID_KEY) || '').trim();
    if (/^[A-Za-z0-9_-]{8,48}$/.test(existing)) {
      return existing;
    }
    const rand =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().replace(/-/g, '').slice(0, 24)
        : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
    const clean = rand.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32);
    storage?.setItem(PUSH_DEVICE_ID_KEY, clean);
    return clean;
  } catch {
    return `${Date.now().toString(36)}fallback`;
  }
}

export function buildPushRegistrationSignature(input: {
  uid: string;
  deviceId: string;
  token: string;
  platform: string;
  browser: string;
  installMode: string;
  enabled: boolean;
  appVersion: string;
}): string {
  return [
    input.uid,
    input.deviceId,
    input.token,
    input.platform,
    input.browser,
    input.installMode,
    input.enabled ? '1' : '0',
    input.appVersion,
  ].join('|');
}

export function readStoredPushSignature(
  storage: StorageReader | null = defaultStorage(),
): string {
  try {
    return (storage?.getItem(PUSH_REG_SIG_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function writeStoredPushSignature(
  sig: string,
  storage: StorageWriter | null = defaultStorage(),
): void {
  try {
    if (!storage) return;
    if (!sig) {
      storage.removeItem(PUSH_REG_SIG_KEY);
    } else {
      storage.setItem(PUSH_REG_SIG_KEY, sig);
    }
  } catch {
    // ignore
  }
}

export function parseUpdateLaunchIntentFromUrl(href: string): UpdateLaunchIntent {
  try {
    const parsed = new URL(href, 'https://countryeconomysimulator.vercel.app');
    const actionRaw = (parsed.searchParams.get('cet_update') || '').trim();
    const releaseId = (parsed.searchParams.get('release') || '').trim().slice(0, 128);
    const appVersion = (parsed.searchParams.get('appVer') || '').trim().slice(0, 32);
    return {
      action: actionRaw === 'apply' ? 'apply' : null,
      releaseId,
      appVersion,
    };
  } catch {
    return { action: null, releaseId: '', appVersion: '' };
  }
}

export function stripUpdateQueryParamsFromUrl(href: string): string {
  try {
    const parsed = new URL(href);
    parsed.searchParams.delete('cet_update');
    parsed.searchParams.delete('release');
    parsed.searchParams.delete('appVer');
    return parsed.pathname + parsed.search + parsed.hash;
  } catch {
    return href;
  }
}

export function buildSwUpdateNotificationCopy(params: {
  platform: 'android' | 'windows' | 'default';
  appVersion: string;
}): { title: string; body: string } {
  const cleanVer = params.appVersion.trim();
  const verText = cleanVer ? `v${cleanVer} ` : '';
  if (params.platform === 'android') {
    return {
      title: 'Country Economy Tycoon',
      body: `🎉 New Update Available! ${verText}has arrived. Open the app to install the latest update.`,
    };
  }
  if (params.platform === 'windows') {
    return {
      title: 'Country Economy Tycoon',
      body: `New Update Available! ${verText}is ready. Click to apply the latest version.`,
    };
  }
  return {
    title: 'Country Economy Tycoon',
    body: `🎉 New Update Available! ${verText}has arrived! Update your game to enjoy the latest features, improvements and bug fixes.`,
  };
}
