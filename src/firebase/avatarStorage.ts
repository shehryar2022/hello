import {
  deleteObject,
  getDownloadURL,
  ref,
  uploadBytesResumable,
} from 'firebase/storage';
import { computeUploadProgressPct } from '../services/avatarService';
import { auth, FIREBASE_CONFIG, storage } from './config';

export const MAX_STORAGE_AVATAR_BYTES = 2 * 1024 * 1024;
export const DEFAULT_UPLOAD_STALL_TIMEOUT_MS = 12_000;
export const DEFAULT_UPLOAD_TOTAL_TIMEOUT_MS = 25_000;
export const DEFAULT_DOWNLOAD_URL_TIMEOUT_MS = 10_000;

export function isUserCancelledStorageError(err: unknown, signalAborted = false): boolean {
  if (signalAborted) return true;
  if (!err || typeof err !== 'object') return false;
  const obj = err as { code?: unknown; cancelled?: unknown };
  return obj.cancelled === true || obj.code === 'storage/canceled';
}

export function isStorageTransportFallbackError(err: unknown, signalAborted = false): boolean {
  if (isUserCancelledStorageError(err, signalAborted)) return false;
  const obj = err && typeof err === 'object' ? (err as { code?: unknown; fallbackRecommended?: unknown }) : null;
  if (obj?.fallbackRecommended === true) return true;
  const code = typeof obj?.code === 'string' ? obj.code.toLowerCase() : '';
  const msg = err instanceof Error ? err.message : String(err || '');
  const combined = `${code} ${msg}`;
  if (/invalid avatar|unsupported avatar|empty|exceeds the 2 mb|authentication session mismatch/i.test(combined)) {
    return false;
  }
  return true;
}

export function extractOwnedAvatarStoragePath(url: string | null | undefined, uid: string): string | null {
  if (!url || !uid) return null;
  const trimmed = url.trim();
  const prefix = `avatars/${uid}/`;

  if (trimmed.startsWith('gs://')) {
    const slashIdx = trimmed.indexOf('/', 5);
    if (slashIdx <= 5) return null;
    const path = trimmed.slice(slashIdx + 1);
    return path.startsWith(prefix) ? path : null;
  }

  try {
    const parsed = new URL(trimmed);
    const marker = '/o/';
    const idx = parsed.pathname.indexOf(marker);
    if (idx >= 0) {
      const encodedPath = parsed.pathname.slice(idx + marker.length);
      const decoded = decodeURIComponent(encodedPath);
      return decoded.startsWith(prefix) ? decoded : null;
    }
  } catch {
    return null;
  }
  return null;
}

export async function deleteOwnedStorageAvatarByUrl(
  uid: string,
  avatarUrl: string | null | undefined,
): Promise<void> {
  if (!storage || !uid || !avatarUrl) return;
  if (auth?.currentUser?.uid !== uid) return;
  const objectPath = extractOwnedAvatarStoragePath(avatarUrl, uid);
  if (!objectPath) return;
  try {
    await deleteObject(ref(storage, objectPath));
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'storage/object-not-found') return;
  }
}

export async function uploadAvatarBlobToFirebaseStorage(params: {
  uid: string;
  blob: Blob;
  contentType: string;
  ext: 'webp' | 'jpeg' | 'png';
  onProgress?: (pct: number) => void;
  signal?: AbortSignal;
  stallTimeoutMs?: number;
  totalTimeoutMs?: number;
  downloadUrlTimeoutMs?: number;
}): Promise<{ downloadUrl: string; objectPath: string }> {
  const {
    uid,
    blob,
    contentType,
    ext,
    onProgress,
    signal,
    stallTimeoutMs = DEFAULT_UPLOAD_STALL_TIMEOUT_MS,
    totalTimeoutMs = DEFAULT_UPLOAD_TOTAL_TIMEOUT_MS,
    downloadUrlTimeoutMs = DEFAULT_DOWNLOAD_URL_TIMEOUT_MS,
  } = params;
  if (signal?.aborted) {
    throw Object.assign(new Error('Upload cancelled.'), { code: 'storage/canceled', cancelled: true });
  }
  if (!storage || !FIREBASE_CONFIG.storageBucket) {
    throw Object.assign(new Error('Firebase Storage is not configured.'), {
      code: 'storage/unconfigured',
      fallbackRecommended: true,
    });
  }
  if (!auth?.currentUser || auth.currentUser.uid !== uid) {
    throw new Error('Authentication session mismatch while uploading profile photo.');
  }
  if (!blob || blob.size <= 0) {
    throw new Error('Processed profile photo is empty.');
  }
  if (blob.size > MAX_STORAGE_AVATAR_BYTES) {
    throw new Error('Cropped profile photo exceeds the 2 MB Storage upload limit.');
  }
  if (!/^image\/(webp|jpeg|png)$/i.test(contentType)) {
    throw new Error('Unsupported avatar image format.');
  }

  // Ensure auth token is available before starting resumable Storage upload
  await auth.currentUser.getIdToken().catch(() => null);
  if (signal?.aborted) {
    throw Object.assign(new Error('Upload cancelled.'), { code: 'storage/canceled', cancelled: true });
  }

  const objectPath = `avatars/${uid}/avatar_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.${ext}`;
  const storageRef = ref(storage, objectPath);
  const task = uploadBytesResumable(storageRef, blob, {
    contentType,
    cacheControl: 'public,max-age=31536000,immutable',
  });

  const handleAbort = () => {
    try {
      task.cancel();
    } catch {
      // Ignore cancel errors if task already settled
    }
  };
  signal?.addEventListener('abort', handleAbort, { once: true });

  let watchdogTimer: ReturnType<typeof setInterval> | null = null;
  let urlTimer: ReturnType<typeof setTimeout> | null = null;

  try {
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const startedAt = Date.now();
      let lastBytes = -1;
      let lastAdvanceAt = startedAt;

      const finish = (err?: unknown) => {
        if (settled) return;
        settled = true;
        if (watchdogTimer) {
          clearInterval(watchdogTimer);
          watchdogTimer = null;
        }
        if (err) reject(err);
        else resolve();
      };

      watchdogTimer = setInterval(() => {
        if (settled) return;
        const now = Date.now();
        if (signal?.aborted) {
          try {
            task.cancel();
          } catch {
            // Ignore cancel errors
          }
          finish(Object.assign(new Error('Upload cancelled.'), { code: 'storage/canceled', cancelled: true }));
          return;
        }
        if (now - startedAt >= totalTimeoutMs) {
          try {
            task.cancel();
          } catch {
            // Ignore cancel errors
          }
          finish(
            Object.assign(new Error('Cloud upload timed out.'), {
              code: 'storage/upload-timeout',
              fallbackRecommended: true,
            }),
          );
          return;
        }
        if (now - lastAdvanceAt >= stallTimeoutMs) {
          try {
            task.cancel();
          } catch {
            // Ignore cancel errors
          }
          finish(
            Object.assign(new Error('Cloud upload stalled without progress.'), {
              code: 'storage/stall-timeout',
              fallbackRecommended: true,
            }),
          );
        }
      }, 1000);

      task.on(
        'state_changed',
        (snap) => {
          const bytes = Number(snap.bytesTransferred || 0);
          if (bytes > lastBytes) {
            lastBytes = bytes;
            lastAdvanceAt = Date.now();
          }
          const pct = computeUploadProgressPct(snap.bytesTransferred, snap.totalBytes);
          if (pct !== null) {
            onProgress?.(pct);
          }
        },
        (err) => finish(err),
        () => finish(),
      );
    });

    if (signal?.aborted) {
      await deleteObject(storageRef).catch(() => {});
      throw Object.assign(new Error('Upload cancelled.'), { code: 'storage/canceled', cancelled: true });
    }

    const downloadUrl = await Promise.race([
      getDownloadURL(storageRef),
      new Promise<string>((_, reject) => {
        urlTimer = setTimeout(() => {
          reject(
            Object.assign(new Error('Timed out retrieving uploaded photo URL.'), {
              code: 'storage/url-timeout',
              fallbackRecommended: true,
            }),
          );
        }, downloadUrlTimeoutMs);
      }),
    ]);

    return { downloadUrl, objectPath };
  } catch (err) {
    if (!isUserCancelledStorageError(err, Boolean(signal?.aborted))) {
      await deleteObject(storageRef).catch(() => {});
    }
    throw err;
  } finally {
    if (watchdogTimer) clearInterval(watchdogTimer);
    if (urlTimer) clearTimeout(urlTimer);
    signal?.removeEventListener('abort', handleAbort);
  }
}
