export const ALLOWED_AVATAR_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const MAX_AVATAR_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_AVATAR_DATA_URL_LENGTH = 110_000;
export const AVATAR_OUTPUT_SIZE = 192;

export interface AvatarCropTransform {
  zoom: number;
  offsetX: number; // -1 .. 1 normalized pan offset
  offsetY: number; // -1 .. 1 normalized pan offset
}

export function normalizeUidKey(uid: string | null | undefined): string {
  const clean = String(uid || 'offline').trim();
  return /^[A-Za-z0-9_-]{1,128}$/.test(clean) ? clean : 'offline';
}

export function validateAvatarFile(file: { type?: string; size?: number; name?: string } | null | undefined): {
  ok: boolean;
  reason?: string;
} {
  if (!file) return { ok: false, reason: 'Please choose an image file.' };
  const type = String(file.type || '').toLowerCase();
  const isAllowed = (ALLOWED_AVATAR_MIME_TYPES as readonly string[]).includes(type);
  if (!isAllowed) {
    return { ok: false, reason: 'Unsupported file format. Please upload a JPG, PNG, or WEBP image.' };
  }
  const size = Number(file.size || 0);
  if (!Number.isFinite(size) || size <= 0) {
    return { ok: false, reason: 'Selected image file is empty.' };
  }
  if (size > MAX_AVATAR_FILE_BYTES) {
    return { ok: false, reason: 'Image exceeds 5 MB limit. Please pick a smaller photo.' };
  }
  return { ok: true };
}

export function validateAvatarDataUrl(dataUrl: unknown): { ok: boolean; reason?: string } {
  if (typeof dataUrl !== 'string') {
    return { ok: false, reason: 'Invalid image payload.' };
  }
  const trimmed = dataUrl.trim();
  if (!/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    return { ok: false, reason: 'Profile photo must be a valid encoded JPG, PNG, or WEBP image.' };
  }
  if (trimmed.length > MAX_AVATAR_DATA_URL_LENGTH) {
    return { ok: false, reason: 'Cropped photo is too large. Please zoom cleanly and try again.' };
  }
  return { ok: true };
}

export function clampCropTransform(crop: AvatarCropTransform): AvatarCropTransform {
  const zoom = Number.isFinite(crop.zoom) ? Math.min(3, Math.max(1, crop.zoom)) : 1;
  const maxOffset = Math.max(0.15, (zoom - 1) * 0.65 + 0.35);
  const offsetX = Number.isFinite(crop.offsetX) ? Math.min(maxOffset, Math.max(-maxOffset, crop.offsetX)) : 0;
  const offsetY = Number.isFinite(crop.offsetY) ? Math.min(maxOffset, Math.max(-maxOffset, crop.offsetY)) : 0;
  return { zoom, offsetX, offsetY };
}

export function computeAvatarStageSize(viewportWidth: number, viewportHeight: number): number {
  const safeW = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 1024;
  const safeH = Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 768;
  const byWidth = Math.floor(safeW - 96);
  const byHeight = Math.floor(safeH * 0.34);
  return Math.max(156, Math.min(216, byWidth, byHeight));
}

export function computeUploadProgressPct(bytesTransferred: number, totalBytes: number): number | null {
  if (!Number.isFinite(totalBytes) || totalBytes <= 0) return null;
  if (!Number.isFinite(bytesTransferred) || bytesTransferred < 0) return 0;
  return Math.min(100, Math.max(0, Math.round((bytesTransferred / totalBytes) * 100)));
}

export function renderCroppedAvatarDataUrl(
  img: CanvasImageSource & { width: number; height: number },
  rawCrop: AvatarCropTransform,
  size = AVATAR_OUTPUT_SIZE,
): string {
  const crop = clampCropTransform(rawCrop);
  const drawAtSize = (targetSize: number): HTMLCanvasElement => {
    const canvas = document.createElement('canvas');
    canvas.width = targetSize;
    canvas.height = targetSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');

    ctx.clearRect(0, 0, targetSize, targetSize);
    ctx.save();
    ctx.beginPath();
    ctx.arc(targetSize / 2, targetSize / 2, targetSize / 2, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();

    const iw = Math.max(1, img.width || 1);
    const ih = Math.max(1, img.height || 1);
    const baseScale = Math.max(targetSize / iw, targetSize / ih);
    const drawW = iw * baseScale * crop.zoom;
    const drawH = ih * baseScale * crop.zoom;
    const dx = (targetSize - drawW) / 2 + crop.offsetX * (targetSize * 0.48);
    const dy = (targetSize - drawH) / 2 + crop.offsetY * (targetSize * 0.48);

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, dx, dy, drawW, drawH);
    ctx.restore();
    return canvas;
  };

  const primary = drawAtSize(size);
  for (const [mime, q] of [
    ['image/webp', 0.86],
    ['image/jpeg', 0.84],
    ['image/jpeg', 0.7],
    ['image/jpeg', 0.54],
  ] as const) {
    const encoded = primary.toDataURL(mime, q);
    if (encoded.startsWith(`data:${mime}`) && encoded.length <= MAX_AVATAR_DATA_URL_LENGTH) {
      return encoded;
    }
  }

  const compact = drawAtSize(Math.min(128, size));
  const compactWebp = compact.toDataURL('image/webp', 0.72);
  if (compactWebp.startsWith('data:image/webp') && compactWebp.length <= MAX_AVATAR_DATA_URL_LENGTH) {
    return compactWebp;
  }
  return compact.toDataURL('image/jpeg', 0.62);
}

export async function renderCroppedAvatarBlob(
  img: CanvasImageSource & { width: number; height: number },
  rawCrop: AvatarCropTransform,
  size = 256,
): Promise<{ blob: Blob; dataUrl: string; contentType: string; ext: 'webp' | 'jpeg' }> {
  const dataUrl = renderCroppedAvatarDataUrl(img, rawCrop, Math.min(AVATAR_OUTPUT_SIZE, size));
  const crop = clampCropTransform(rawCrop);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();

  const iw = Math.max(1, img.width || 1);
  const ih = Math.max(1, img.height || 1);
  const baseScale = Math.max(size / iw, size / ih);
  const drawW = iw * baseScale * crop.zoom;
  const drawH = ih * baseScale * crop.zoom;
  const dx = (size - drawW) / 2 + crop.offsetX * (size * 0.48);
  const dy = (size - drawH) / 2 + crop.offsetY * (size * 0.48);

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, dx, dy, drawW, drawH);
  ctx.restore();

  const tryToBlob = (type: 'image/webp' | 'image/jpeg', quality: number) =>
    new Promise<Blob | null>((resolve) => {
      canvas.toBlob((b) => resolve(b), type, quality);
    });

  const webpBlob = await tryToBlob('image/webp', 0.9);
  if (webpBlob && webpBlob.type === 'image/webp' && webpBlob.size > 0) {
    return { blob: webpBlob, dataUrl, contentType: 'image/webp', ext: 'webp' };
  }
  const jpgBlob = await tryToBlob('image/jpeg', 0.88);
  if (jpgBlob && jpgBlob.size > 0) {
    return { blob: jpgBlob, dataUrl, contentType: 'image/jpeg', ext: 'jpeg' };
  }

  // Deterministic fallback decoding dataUrl if canvas.toBlob is unavailable
  const b64 = dataUrl.split(',')[1] || '';
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  const fallbackMime = dataUrl.startsWith('data:image/webp') ? 'image/webp' : 'image/jpeg';
  return {
    blob: new Blob([bytes], { type: fallbackMime }),
    dataUrl,
    contentType: fallbackMime,
    ext: fallbackMime === 'image/webp' ? 'webp' : 'jpeg',
  };
}

// ==================== PERSISTENCE (IndexedDB + Server API + Memory Cache) ====================

const DB_NAME = 'cet_media_store';
const STORE_NAME = 'avatars';
const AVATAR_EVENT = 'cet-avatar-updated';

const NULL_CACHE_TTL_MS = 15_000;
const REMOTE_CACHE_TTL_MS = 60_000;

type AvatarCacheSource = 'live' | 'hint';

interface CacheEntry {
  value: string | null;
  cachedAt: number;
  source?: AvatarCacheSource;
}

export interface LoadAvatarOptions {
  authoritative?: boolean;
}

interface AvatarCloudBridge {
  getAuthToken?: () => Promise<string | null>;
  fetchCloudAvatarUrl?: (uid: string) => Promise<string | null>;
}

const memoryCache = new Map<string, CacheEntry>();
const inflightLoads = new Map<string, Promise<string | null>>();
let avatarCloudBridge: AvatarCloudBridge = {};

export function registerAvatarCloudBridge(bridge: AvatarCloudBridge): void {
  avatarCloudBridge = { ...avatarCloudBridge, ...bridge };
}

export function getCachedPlayerAvatar(uid: string | null | undefined): string | null {
  const key = normalizeUidKey(uid);
  const cached = memoryCache.get(key);
  return cached?.value ?? null;
}

export function getCachedPlayerAvatarSource(uid: string | null | undefined): AvatarCacheSource | null {
  const key = normalizeUidKey(uid);
  return memoryCache.get(key)?.source ?? null;
}

export function invalidatePlayerAvatar(uid: string | null | undefined, clearDisk = true): void {
  const key = normalizeUidKey(uid);
  memoryCache.set(key, { value: null, cachedAt: Date.now(), source: 'live' });
  if (clearDisk) {
    void idbSetAvatar(key, null);
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(AVATAR_EVENT, { detail: { uid: key, dataUrl: null } }));
  }
}

export function isAcceptableAvatarUrl(val: unknown): val is string {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('data:image/')) {
    return validateAvatarDataUrl(trimmed).ok;
  }
  return trimmed.length <= 1024 && /^(\/api\/profile\/avatar\/[A-Za-z0-9_.-]+|https:\/\/[^\s"'<>]+)$/.test(trimmed);
}

function openAvatarDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB error'));
  });
}

async function idbGetAvatar(uidKey: string): Promise<string | null> {
  try {
    const db = await openAvatarDb();
    return await new Promise<string | null>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(uidKey);
      req.onsuccess = () => resolve(typeof req.result === 'string' ? req.result : null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function idbSetAvatar(uidKey: string, dataUrl: string | null): Promise<void> {
  try {
    const db = await openAvatarDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      if (dataUrl === null) {
        store.delete(uidKey);
      } else {
        store.put(dataUrl, uidKey);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore storage restriction in incognito/sandbox
  }
}

export function emitAvatarChange(uidKey: string, dataUrl: string | null): void {
  const key = normalizeUidKey(uidKey);
  memoryCache.set(key, { value: dataUrl, cachedAt: Date.now(), source: 'live' });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(AVATAR_EVENT, { detail: { uid: key, dataUrl } }));
  }
}

export function subscribeAvatarUpdates(
  uid: string | null | undefined,
  listener: (dataUrl: string | null) => void,
): () => void {
  const key = normalizeUidKey(uid);
  if (typeof window === 'undefined') return () => undefined;
  const handler = (ev: Event) => {
    const custom = ev as CustomEvent<{ uid: string; dataUrl: string | null }>;
    if (custom.detail?.uid === key) {
      listener(custom.detail.dataUrl);
    }
  };
  window.addEventListener(AVATAR_EVENT, handler);
  return () => window.removeEventListener(AVATAR_EVENT, handler);
}

export async function loadPlayerAvatar(
  uid: string | null | undefined,
  knownAvatarUrl?: string | null,
  options?: LoadAvatarOptions,
): Promise<string | null> {
  const key = normalizeUidKey(uid);
  const authoritative = options?.authoritative !== false;
  const existingEntry = memoryCache.get(key);

  if (knownAvatarUrl === '') {
    if (!authoritative && existingEntry?.source === 'live') {
      return existingEntry.value ?? null;
    }
    const prev = existingEntry?.value ?? null;
    memoryCache.set(key, {
      value: null,
      cachedAt: Date.now(),
      source: authoritative ? 'live' : 'hint',
    });
    if (authoritative && key !== 'offline') {
      void idbSetAvatar(key, null);
    }
    if (authoritative && prev !== null && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(AVATAR_EVENT, { detail: { uid: key, dataUrl: null } }));
    }
    return null;
  }
  if (isAcceptableAvatarUrl(knownAvatarUrl)) {
    const clean = knownAvatarUrl.trim();
    if (!authoritative && existingEntry?.source === 'live') {
      return existingEntry.value ?? null;
    }
    const prev = existingEntry?.value ?? null;
    memoryCache.set(key, {
      value: clean,
      cachedAt: Date.now(),
      source: authoritative ? 'live' : 'hint',
    });
    if (authoritative && prev !== clean && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(AVATAR_EVENT, { detail: { uid: key, dataUrl: clean } }));
    }
    return clean;
  }

  const cached = memoryCache.get(key);
  if (cached && (key === 'offline' || cached.source === 'live')) {
    if (cached.value !== null) {
      if (key === 'offline' || Date.now() - cached.cachedAt < REMOTE_CACHE_TTL_MS) {
        return cached.value;
      }
    } else if (Date.now() - cached.cachedAt < NULL_CACHE_TTL_MS) {
      return null;
    }
  }

  const existing = inflightLoads.get(key);
  if (existing) return existing;

  const task = (async () => {
    const setLiveAndNotify = (nextVal: string | null) => {
      const prevVal = memoryCache.get(key)?.value ?? null;
      memoryCache.set(key, { value: nextVal, cachedAt: Date.now(), source: 'live' });
      if (nextVal !== prevVal && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(AVATAR_EVENT, { detail: { uid: key, dataUrl: nextVal } }));
      }
      return nextVal;
    };

    if (key === 'offline') {
      const local = await idbGetAvatar(key);
      if (local && isAcceptableAvatarUrl(local)) {
        return setLiveAndNotify(local.trim());
      }
      return setLiveAndNotify(null);
    }

    // Prefer direct authoritative Firestore profile when configured so removed/replaced photos sync immediately
    if (avatarCloudBridge.fetchCloudAvatarUrl) {
      try {
        const cloudUrl = await avatarCloudBridge.fetchCloudAvatarUrl(key);
        if (cloudUrl && isAcceptableAvatarUrl(cloudUrl)) {
          const cleanUrl = cloudUrl.trim();
          void idbSetAvatar(key, cleanUrl);
          return setLiveAndNotify(cleanUrl);
        }
        void idbSetAvatar(key, null);
        return setLiveAndNotify(null);
      } catch {
        // Fallback cleanly to API / local cache when network read fails
      }
    }

    if (typeof fetch === 'function') {
      try {
        const token = await avatarCloudBridge.getAuthToken?.().catch(() => null);
        const resp = await fetch(`/api/profile/avatar/${encodeURIComponent(key)}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        });
        if (resp.ok && (resp.headers.get('content-type') || '').toLowerCase().includes('application/json')) {
          const payload = (await resp.json()) as { ok?: boolean; dataUrl?: string | null };
          if (payload?.dataUrl && isAcceptableAvatarUrl(payload.dataUrl)) {
            return setLiveAndNotify(payload.dataUrl.trim());
          }
          return setLiveAndNotify(null);
        }
      } catch {
        // Fallback to local cache when API is unavailable
      }
    }

    const local = await idbGetAvatar(key);
    if (local && isAcceptableAvatarUrl(local)) {
      return setLiveAndNotify(local.trim());
    }

    const hintVal = cached?.source === 'hint' ? cached.value : null;
    memoryCache.set(key, { value: hintVal, cachedAt: Date.now(), source: cached?.source });
    return hintVal;
  })().finally(() => {
    inflightLoads.delete(key);
  });

  inflightLoads.set(key, task);
  return task;
}

export async function savePlayerAvatar(
  uid: string | null | undefined,
  dataUrl: string,
  idToken?: string | null,
): Promise<{ ok: boolean; reason?: string; syncedCloud?: boolean }> {
  const clean = typeof dataUrl === 'string' ? dataUrl.trim() : '';
  if (!isAcceptableAvatarUrl(clean)) {
    return { ok: false, reason: 'Unsupported avatar URL or image format.' };
  }
  const isDataUrl = clean.startsWith('data:image/');
  if (isDataUrl) {
    const check = validateAvatarDataUrl(clean);
    if (!check.ok) return { ok: false, reason: check.reason };
  }

  const key = normalizeUidKey(uid);
  await idbSetAvatar(key, clean);
  emitAvatarChange(key, clean);

  let syncedCloud = !isDataUrl && key !== 'offline';
  if (isDataUrl && key !== 'offline' && idToken && typeof fetch === 'function') {
    try {
      const resp = await fetch('/api/profile/avatar', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ dataUrl: clean }),
      });
      syncedCloud = resp.ok;
    } catch {
      syncedCloud = false;
    }
  }
  return { ok: true, syncedCloud };
}

export async function removePlayerAvatar(
  uid: string | null | undefined,
  idToken?: string | null,
): Promise<void> {
  const key = normalizeUidKey(uid);
  await idbSetAvatar(key, null);
  emitAvatarChange(key, null);

  if (key !== 'offline' && idToken && typeof fetch === 'function') {
    try {
      await fetch('/api/profile/avatar', {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${idToken}`,
        },
      });
    } catch {
      // Ignore network errors on delete
    }
  }
}
