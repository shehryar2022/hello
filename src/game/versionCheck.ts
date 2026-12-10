declare const __APP_VERSION__: string;

export const VERSION_ENDPOINT = '/version.json';
export const VERSION_POLL_INTERVAL_MS = 45_000;
export const RELOAD_GUARD_KEY = 'cet_update_reload_guard';
export const PENDING_UPDATE_VERIFY_KEY = 'cet_pending_update_verify';
export const VERSION_BROADCAST_CHANNEL = 'cet_version_channel';
const RELOAD_GUARD_WINDOW_MS = 120_000;
const RELOAD_GUARD_MAX_ATTEMPTS = 2;

export interface VersionManifest {
  version: string;
  appVersion?: string;
  minAppVersion?: string;
  mandatory?: boolean;
  builtAt?: number;
  whatsNewTitle?: string;
  whatsNewSummary?: string;
  whatsNewHighlights?: string[];
}

export interface ReloadGuardRecord {
  fromVersion: string;
  targetVersion: string;
  ts: number;
  attempts: number;
}

export interface PendingUpdateVerifyRecord {
  fromBuildVersion: string;
  fromAppVersion: string;
  targetBuildVersion: string;
  targetAppVersion?: string;
  requestedAtMs: number;
}

export type VersionFetchErrorCode =
  | 'NETWORK_OFFLINE'
  | 'UPDATE_CHECK_TIMEOUT'
  | 'UPDATE_MANIFEST_HTTP_ERROR'
  | 'UPDATE_MANIFEST_INVALID'
  | 'UPDATE_NETWORK_ERROR';

export type VersionFetchResult =
  | {
      ok: true;
      manifest: VersionManifest;
      serverNowMs?: number;
    }
  | {
      ok: false;
      errorCode: VersionFetchErrorCode;
      httpStatus?: number;
      message: string;
      technicalDetails: string;
    };

type StorageReader = Pick<Storage, 'getItem'>;
type StorageWriter = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function getRunningAppVersion(): string {
  try {
    if (typeof __APP_VERSION__ === 'string' && __APP_VERSION__.trim()) {
      return __APP_VERSION__.trim();
    }
  } catch {
    // Fallback outside Vite runtime (e.g. direct Node unit tests)
  }
  return 'dev';
}

export function parseSemverParts(version: string | null | undefined): [number, number, number] | null {
  const clean = String(version || '').trim().replace(/^v/i, '');
  if (!clean) return null;
  const match = /^(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(clean);
  if (!match) return null;
  const major = Number(match[1]);
  const minor = Number(match[2] ?? '0');
  const patch = Number(match[3] ?? '0');
  if (!Number.isFinite(major) || !Number.isFinite(minor) || !Number.isFinite(patch)) return null;
  return [major, minor, patch];
}

export function compareAppVersions(a: string | null | undefined, b: string | null | undefined): number {
  const pa = parseSemverParts(a);
  const pb = parseSemverParts(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return pa[i] < pb[i] ? -1 : 1;
  }
  return 0;
}

export function parseVersionManifest(raw: unknown): VersionManifest | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.version !== 'string') return null;
  const version = obj.version.trim();
  if (!version || version.length > 128) return null;
  const rawAppVersion = typeof obj.appVersion === 'string' ? obj.appVersion.trim() : '';
  const appVersion = rawAppVersion && rawAppVersion.length <= 32 ? rawAppVersion : undefined;
  const rawMinAppVersion = typeof obj.minAppVersion === 'string' ? obj.minAppVersion.trim() : '';
  const minAppVersion =
    rawMinAppVersion && rawMinAppVersion.length <= 32 ? rawMinAppVersion : undefined;
  const mandatory = typeof obj.mandatory === 'boolean' ? obj.mandatory : undefined;
  const builtAt =
    typeof obj.builtAt === 'number' && Number.isFinite(obj.builtAt) && obj.builtAt > 0
      ? Math.floor(obj.builtAt)
      : undefined;
  const whatsNewTitle =
    typeof obj.whatsNewTitle === 'string' && obj.whatsNewTitle.trim()
      ? obj.whatsNewTitle.trim().slice(0, 160)
      : undefined;
  const whatsNewSummary =
    typeof obj.whatsNewSummary === 'string' && obj.whatsNewSummary.trim()
      ? obj.whatsNewSummary.trim().slice(0, 500)
      : undefined;
  const whatsNewHighlights = Array.isArray(obj.whatsNewHighlights)
    ? obj.whatsNewHighlights
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .map((item) => item.trim().slice(0, 200))
        .slice(0, 8)
    : undefined;
  return {
    version,
    ...(appVersion !== undefined ? { appVersion } : {}),
    ...(minAppVersion !== undefined ? { minAppVersion } : {}),
    ...(mandatory !== undefined ? { mandatory } : {}),
    ...(builtAt !== undefined ? { builtAt } : {}),
    ...(whatsNewTitle !== undefined ? { whatsNewTitle } : {}),
    ...(whatsNewSummary !== undefined ? { whatsNewSummary } : {}),
    ...(whatsNewHighlights && whatsNewHighlights.length > 0 ? { whatsNewHighlights } : {}),
  };
}

export function isNewerVersionDeployed(
  runningVersion: string,
  remoteManifest: VersionManifest | null,
): boolean {
  if (!runningVersion || !remoteManifest?.version) return false;
  return remoteManifest.version !== runningVersion;
}

export function isVersionOutdated(params: {
  runningBuildVersion: string;
  runningAppVersion: string;
  remoteManifest: VersionManifest | null;
}): boolean {
  const { runningBuildVersion, runningAppVersion, remoteManifest } = params;
  if (!remoteManifest) return false;
  if (
    runningBuildVersion &&
    runningBuildVersion !== 'dev' &&
    remoteManifest.version &&
    remoteManifest.version !== runningBuildVersion
  ) {
    return true;
  }
  const requiredAppVer = remoteManifest.minAppVersion || remoteManifest.appVersion;
  if (requiredAppVer && runningAppVersion && compareAppVersions(runningAppVersion, requiredAppVer) < 0) {
    return true;
  }
  return false;
}

function parseHttpDateHeader(res: Response): number | undefined {
  try {
    const raw = res.headers?.get?.('date');
    if (!raw) return undefined;
    const ms = Date.parse(raw);
    return Number.isFinite(ms) && ms > 0 ? ms : undefined;
  } catch {
    return undefined;
  }
}

export async function fetchLatestVersionDetailed(
  fetchImpl: typeof fetch = globalThis.fetch,
  endpoint = VERSION_ENDPOINT,
  timeoutMs = 8_000,
): Promise<VersionFetchResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      errorCode: 'NETWORK_OFFLINE',
      message: 'Device is offline and could not reach the version server.',
      technicalDetails: 'navigator.onLine === false',
    };
  }
  if (typeof fetchImpl !== 'function') {
    return {
      ok: false,
      errorCode: 'UPDATE_NETWORK_ERROR',
      message: 'Fetch API is unavailable in this environment.',
      technicalDetails: 'typeof fetchImpl !== function',
    };
  }
  const sep = endpoint.includes('?') ? '&' : '?';
  const url = `${endpoint}${sep}t=${Date.now()}`;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timedOut = false;
  const timer =
    controller && typeof setTimeout === 'function'
      ? setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs)
      : null;

  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      cache: 'no-store',
      headers: {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        Pragma: 'no-cache',
      },
      signal: controller?.signal,
    });
    if (!res.ok) {
      return {
        ok: false,
        errorCode: 'UPDATE_MANIFEST_HTTP_ERROR',
        httpStatus: res.status,
        message: `Version manifest request failed with HTTP ${res.status}.`,
        technicalDetails: `GET ${endpoint} returned status ${res.status}`,
      };
    }
    const ctype = res.headers?.get?.('content-type') || '';
    if (ctype && !/json/i.test(ctype)) {
      return {
        ok: false,
        errorCode: 'UPDATE_MANIFEST_INVALID',
        httpStatus: res.status,
        message: 'Version manifest endpoint returned non-JSON content.',
        technicalDetails: `Unexpected Content-Type: ${ctype}`,
      };
    }
    const json: unknown = await res.json();
    const manifest = parseVersionManifest(json);
    if (!manifest) {
      return {
        ok: false,
        errorCode: 'UPDATE_MANIFEST_INVALID',
        httpStatus: res.status,
        message: 'Version manifest payload is missing required version metadata.',
        technicalDetails: 'parseVersionManifest returned null',
      };
    }
    const serverNowMs = parseHttpDateHeader(res) ?? manifest.builtAt;
    return {
      ok: true,
      manifest,
      ...(serverNowMs !== undefined ? { serverNowMs } : {}),
    };
  } catch (err) {
    if (timedOut || (err instanceof Error && err.name === 'AbortError')) {
      return {
        ok: false,
        errorCode: 'UPDATE_CHECK_TIMEOUT',
        message: 'Version check timed out while contacting the game server.',
        technicalDetails: err instanceof Error ? err.message : 'Request timed out',
      };
    }
    return {
      ok: false,
      errorCode: 'UPDATE_NETWORK_ERROR',
      message: 'Unable to contact the version server.',
      technicalDetails: err instanceof Error ? err.message : String(err || 'Network error'),
    };
  } finally {
    if (timer !== null && typeof clearTimeout === 'function') {
      clearTimeout(timer);
    }
  }
}

export async function fetchLatestVersion(
  fetchImpl: typeof fetch = globalThis.fetch,
  endpoint = VERSION_ENDPOINT,
  timeoutMs = 8_000,
): Promise<VersionManifest | null> {
  const result = await fetchLatestVersionDetailed(fetchImpl, endpoint, timeoutMs);
  return result.ok ? result.manifest : null;
}

function getDefaultSessionStorage(): StorageWriter | null {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage;
    }
  } catch {
    // ignore
  }
  return null;
}

function readReloadGuard(storage: StorageReader | null): ReloadGuardRecord | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(RELOAD_GUARD_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ReloadGuardRecord>;
    if (
      typeof parsed.fromVersion === 'string' &&
      typeof parsed.targetVersion === 'string' &&
      typeof parsed.ts === 'number' &&
      Number.isFinite(parsed.ts) &&
      typeof parsed.attempts === 'number' &&
      Number.isFinite(parsed.attempts)
    ) {
      return {
        fromVersion: parsed.fromVersion,
        targetVersion: parsed.targetVersion,
        ts: parsed.ts,
        attempts: parsed.attempts,
      };
    }
  } catch {
    // ignore malformed entry
  }
  return null;
}

/**
 * Checks whether reloading for `targetVersion` is safe or if repeated recent reloads
 * still loaded the stale bundle (indicating CDN/browser caching).
 */
export function evaluateUpdateReloadGuard(
  runningVersion: string,
  targetVersion: string,
  nowMs = Date.now(),
  storage: StorageReader | null = getDefaultSessionStorage(),
): { allowAutoReload: boolean; loopDetected: boolean; attempts: number } {
  const prev = readReloadGuard(storage);
  if (
    prev &&
    prev.fromVersion === runningVersion &&
    prev.targetVersion === targetVersion &&
    nowMs - prev.ts >= 0 &&
    nowMs - prev.ts < RELOAD_GUARD_WINDOW_MS &&
    prev.attempts >= RELOAD_GUARD_MAX_ATTEMPTS
  ) {
    return { allowAutoReload: false, loopDetected: true, attempts: prev.attempts };
  }
  return {
    allowAutoReload: true,
    loopDetected: false,
    attempts: prev && prev.targetVersion === targetVersion ? prev.attempts : 0,
  };
}

export function recordUpdateReloadAttempt(
  runningVersion: string,
  targetVersion: string,
  nowMs = Date.now(),
  storage: StorageWriter | null = getDefaultSessionStorage(),
): void {
  if (!storage) return;
  try {
    const prev = readReloadGuard(storage);
    const sameCycle =
      prev &&
      prev.fromVersion === runningVersion &&
      prev.targetVersion === targetVersion &&
      nowMs - prev.ts >= 0 &&
      nowMs - prev.ts < RELOAD_GUARD_WINDOW_MS;
    const next: ReloadGuardRecord = {
      fromVersion: runningVersion,
      targetVersion,
      ts: nowMs,
      attempts: sameCycle ? prev.attempts + 1 : 1,
    };
    storage.setItem(RELOAD_GUARD_KEY, JSON.stringify(next));
  } catch {
    // ignore storage failures
  }
}

export function clearUpdateReloadGuardIfMatched(
  runningVersion: string,
  storage: StorageWriter | null = getDefaultSessionStorage(),
): void {
  if (!storage) return;
  try {
    const prev = readReloadGuard(storage);
    if (prev && prev.fromVersion !== runningVersion) {
      storage.removeItem(RELOAD_GUARD_KEY);
    }
  } catch {
    // ignore
  }
}

export function recordPendingUpdateVerification(
  record: PendingUpdateVerifyRecord,
  storage: StorageWriter | null = getDefaultSessionStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(PENDING_UPDATE_VERIFY_KEY, JSON.stringify(record));
  } catch {
    // ignore
  }
}

export function readPendingUpdateVerification(
  storage: StorageReader | null = getDefaultSessionStorage(),
): PendingUpdateVerifyRecord | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(PENDING_UPDATE_VERIFY_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingUpdateVerifyRecord>;
    if (
      typeof parsed.fromBuildVersion === 'string' &&
      typeof parsed.fromAppVersion === 'string' &&
      typeof parsed.targetBuildVersion === 'string' &&
      typeof parsed.requestedAtMs === 'number' &&
      Number.isFinite(parsed.requestedAtMs)
    ) {
      return {
        fromBuildVersion: parsed.fromBuildVersion,
        fromAppVersion: parsed.fromAppVersion,
        targetBuildVersion: parsed.targetBuildVersion,
        ...(typeof parsed.targetAppVersion === 'string'
          ? { targetAppVersion: parsed.targetAppVersion }
          : {}),
        requestedAtMs: parsed.requestedAtMs,
      };
    }
  } catch {
    // ignore
  }
  return null;
}

export function clearPendingUpdateVerification(
  storage: StorageWriter | null = getDefaultSessionStorage(),
): void {
  if (!storage) return;
  try {
    storage.removeItem(PENDING_UPDATE_VERIFY_KEY);
  } catch {
    // ignore
  }
}

export function verifyRunningVersionAfterUpdate(params: {
  runningBuildVersion: string;
  runningAppVersion: string;
  remoteManifest: VersionManifest | null;
  storage?: StorageWriter | null;
}): { verified: boolean; pendingUpdateWasPresent: boolean; reason?: string } {
  const storage = params.storage === undefined ? getDefaultSessionStorage() : params.storage;
  const pending = readPendingUpdateVerification(storage);
  if (!pending) {
    const outdated = isVersionOutdated({
      runningBuildVersion: params.runningBuildVersion,
      runningAppVersion: params.runningAppVersion,
      remoteManifest: params.remoteManifest,
    });
    return {
      verified: !outdated,
      pendingUpdateWasPresent: false,
      ...(outdated ? { reason: 'RUNNING_VERSION_OUTDATED' } : {}),
    };
  }

  const stillOnOldBuild =
    params.runningBuildVersion !== 'dev' &&
    pending.targetBuildVersion !== params.runningBuildVersion &&
    (pending.fromBuildVersion === params.runningBuildVersion ||
      (params.remoteManifest?.version && params.remoteManifest.version !== params.runningBuildVersion));

  const stillOnOldAppVer =
    pending.targetAppVersion &&
    compareAppVersions(params.runningAppVersion, pending.targetAppVersion) < 0;

  if (stillOnOldBuild || stillOnOldAppVer) {
    return {
      verified: false,
      pendingUpdateWasPresent: true,
      reason: 'POST_UPDATE_STILL_OUTDATED',
    };
  }

  if (
    params.remoteManifest &&
    isVersionOutdated({
      runningBuildVersion: params.runningBuildVersion,
      runningAppVersion: params.runningAppVersion,
      remoteManifest: params.remoteManifest,
    })
  ) {
    return {
      verified: false,
      pendingUpdateWasPresent: true,
      reason: 'NEWER_VERSION_AVAILABLE_DURING_VERIFY',
    };
  }

  clearPendingUpdateVerification(storage);
  return {
    verified: true,
    pendingUpdateWasPresent: true,
  };
}

/**
 * Unregisters stale service workers and clears Cache Storage without touching
 * Firebase Auth persistence (`localStorage` / `IndexedDB`).
 */
export async function clearAppCachesBeforeReload(): Promise<void> {
  try {
    if (typeof navigator !== 'undefined' && navigator.serviceWorker?.getRegistrations) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((reg) => reg.unregister().catch(() => false)));
    }
  } catch {
    // ignore
  }
  try {
    if (typeof window !== 'undefined' && 'caches' in window && window.caches?.keys) {
      const keys = await window.caches.keys();
      await Promise.all(keys.map((k) => window.caches.delete(k).catch(() => false)));
    }
  } catch {
    // ignore
  }
}

export function buildCacheBustedUrl(href: string, targetVersion: string): string {
  try {
    const u = new URL(href);
    u.searchParams.set('_v', targetVersion);
    return u.toString();
  } catch {
    return href;
  }
}
