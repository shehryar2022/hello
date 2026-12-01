import {
  deleteObject,
  getDownloadURL,
  ref,
  uploadBytesResumable,
} from 'firebase/storage';
import { computeUploadProgressPct } from '../services/avatarService';
import { auth, FIREBASE_CONFIG, storage } from './config';

export const MAX_STORAGE_AVATAR_BYTES = 2 * 1024 * 1024;
export const DEFAULT_UPLOAD_STALL_TIMEOUT_MS = 10_000;
export const DEFAULT_UPLOAD_TOTAL_TIMEOUT_MS = 22_000;
export const DEFAULT_DOWNLOAD_URL_TIMEOUT_MS = 10_000;
export const DEFAULT_UPLOAD_MAX_RETRIES = 2;
export const DEFAULT_UPLOAD_RETRY_DELAY_MS = 800;

export function isUserCancelledStorageError(err: unknown, signalAborted = false): boolean {
  if (signalAborted) return true;
  if (!err || typeof err !== 'object') return false;
  const obj = err as { code?: unknown; cancelled?: unknown };
  return obj.cancelled === true || obj.code === 'storage/canceled';
}

export function isTerminalStorageUploadError(err: unknown, signalAborted = false): boolean {
  if (isUserCancelledStorageError(err, signalAborted)) return true;
  const obj = err && typeof err === 'object' ? (err as { code?: unknown }) : null;
  const code = typeof obj?.code === 'string' ? obj.code.toLowerCase() : '';
  const msg = err instanceof Error ? err.message : String(err || '');
  const combined = `${code} ${msg}`;
  if (
    /storage\/(unconfigured|bucket-not-found|project-not-found|unauthorized|unauthenticated|quota-exceeded|invalid-url)/i.test(
      combined,
    )
  ) {
    return true;
  }
  if (/bucket does not exist|invalid avatar|unsupported avatar|empty|exceeds the 2 mb|authentication session mismatch/i.test(combined)) {
    return true;
  }
  return false;
}

export function isRetryableStorageUploadError(err: unknown, signalAborted = false): boolean {
  if (isTerminalStorageUploadError(err, signalAborted)) return false;
  const obj = err && typeof err === 'object' ? (err as { code?: unknown }) : null;
  const code = typeof obj?.code === 'string' ? obj.code.toLowerCase() : '';
  const msg = err instanceof Error ? err.message : String(err || '');
  const combined = `${code} ${msg}`;
  return /storage\/(retry-limit-exceeded|upload-timeout|stall-timeout|url-timeout|unknown)|network|timeout|offline|aborted|unavailable/i.test(
    combined,
  );
}

/**
 * Signed-in uploads must never silently fall back to base64 or demo storage.
 */
export function isStorageTransportFallbackError(): boolean {
  return false;
}

export function normalizeStorageBucketName(rawBucket: string | null | undefined): string {
  const cleaned = String(rawBucket || '').trim();
  if (!cleaned) return '';
  return cleaned.replace(/^gs:\/\//i, '').replace(/\/+$/, '');
}

export async function probeStorageBucketExists(
  bucketName: string,
  signal?: AbortSignal,
): Promise<boolean | null> {
  const cleanBucket = normalizeStorageBucketName(bucketName);
  if (!cleanBucket || typeof fetch !== 'function') return null;

  const probeCtrl = new AbortController();
  const timeout = setTimeout(() => probeCtrl.abort(), 3500);
  const onOuterAbort = () => probeCtrl.abort();
  signal?.addEventListener('abort', onOuterAbort, { once: true });

  try {
    const resp = await fetch(
      `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(cleanBucket)}/o?maxResults=1`,
      {
        method: 'GET',
        signal: probeCtrl.signal,
      },
    );
    if (resp.status === 404) {
      return false;
    }
    return true;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', onOuterAbort);
  }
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

function waitWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(Object.assign(new Error('Upload cancelled.'), { code: 'storage/canceled', cancelled: true }));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(Object.assign(new Error('Upload cancelled.'), { code: 'storage/canceled', cancelled: true }));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function runSingleAvatarUploadAttempt(params: {
  uid: string;
  blob: Blob;
  contentType: string;
  ext: 'webp' | 'jpeg' | 'png';
  bucketName: string;
  onProgress?: (pct: number) => void;
  signal?: AbortSignal;
  stallTimeoutMs: number;
  totalTimeoutMs: number;
  downloadUrlTimeoutMs: number;
}): Promise<{ downloadUrl: string; objectPath: string }> {
  const {
    uid,
    blob,
    contentType,
    ext,
    bucketName,
    onProgress,
    signal,
    stallTimeoutMs,
    totalTimeoutMs,
    downloadUrlTimeoutMs,
  } = params;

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
  let bucketProbeStarted = false;

  try {
    onProgress?.(0);

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const startedAt = Date.now();
      let lastBytes = 0;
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
        // Fail fast if bytes remain at 0 and the configured bucket returns 404 Not Found
        if (!bucketProbeStarted && lastBytes === 0 && now - startedAt >= 1200) {
          bucketProbeStarted = true;
          void probeStorageBucketExists(bucketName, signal).then((exists) => {
            if (exists === false && !settled) {
              try {
                task.cancel();
              } catch {
                // Ignore cancel errors
              }
              finish(
                Object.assign(
                  new Error(`Firebase Storage bucket (${bucketName}) was not found (404).`),
                  { code: 'storage/bucket-not-found' },
                ),
              );
            }
          });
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
            }),
          );
        }
      }, 500);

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
            }),
          );
        }, downloadUrlTimeoutMs);
      }),
    ]);

    if (typeof downloadUrl !== 'string' || !/^https:\/\/[^\s"<>]+$/.test(downloadUrl.trim()) || downloadUrl.trim().length > 1024) {
      throw Object.assign(new Error('Uploaded photo returned an invalid Storage download URL.'), {
        code: 'storage/invalid-url',
      });
    }

    onProgress?.(100);
    return { downloadUrl: downloadUrl.trim(), objectPath };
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

export async function uploadAvatarBlobToFirebaseStorage(params: {
  uid: string;
  blob: Blob;
  contentType: string;
  ext: 'webp' | 'jpeg' | 'png';
  onProgress?: (pct: number) => void;
  onAttempt?: (attempt: number, maxAttempts: number) => void;
  signal?: AbortSignal;
  stallTimeoutMs?: number;
  totalTimeoutMs?: number;
  downloadUrlTimeoutMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
  uploadAttemptFn?: typeof runSingleAvatarUploadAttempt;
}): Promise<{ downloadUrl: string; objectPath: string }> {
  const {
    uid,
    blob,
    contentType,
    ext,
    onProgress,
    onAttempt,
    signal,
    stallTimeoutMs = DEFAULT_UPLOAD_STALL_TIMEOUT_MS,
    totalTimeoutMs = DEFAULT_UPLOAD_TOTAL_TIMEOUT_MS,
    downloadUrlTimeoutMs = DEFAULT_DOWNLOAD_URL_TIMEOUT_MS,
    maxRetries = DEFAULT_UPLOAD_MAX_RETRIES,
    retryDelayMs = DEFAULT_UPLOAD_RETRY_DELAY_MS,
    uploadAttemptFn,
  } = params;

  if (signal?.aborted) {
    throw Object.assign(new Error('Upload cancelled.'), { code: 'storage/canceled', cancelled: true });
  }
  const bucketName = normalizeStorageBucketName(FIREBASE_CONFIG.storageBucket);
  if ((!uploadAttemptFn && !storage) || !bucketName) {
    throw Object.assign(new Error('Firebase Storage is not configured.'), {
      code: 'storage/unconfigured',
    });
  }
  if (!uploadAttemptFn && (!auth?.currentUser || auth.currentUser.uid !== uid)) {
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

  if (!uploadAttemptFn && auth?.currentUser) {
    await auth.currentUser.getIdToken(true).catch(() => auth.currentUser?.getIdToken().catch(() => null));
  }
  if (signal?.aborted) {
    throw Object.assign(new Error('Upload cancelled.'), { code: 'storage/canceled', cancelled: true });
  }

  const maxAttempts = Math.max(1, Math.floor(maxRetries) + 1);
  const executeAttempt = uploadAttemptFn || runSingleAvatarUploadAttempt;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    onAttempt?.(attempt, maxAttempts);
    try {
      return await executeAttempt({
        uid,
        blob,
        contentType,
        ext,
        bucketName,
        onProgress,
        signal,
        stallTimeoutMs,
        totalTimeoutMs,
        downloadUrlTimeoutMs,
      });
    } catch (err) {
      lastError = err;
      if (attempt >= maxAttempts || !isRetryableStorageUploadError(err, Boolean(signal?.aborted))) {
        throw err;
      }
      const backoffMs = retryDelayMs * Math.pow(2, attempt - 1);
      await waitWithAbort(backoffMs, signal);
    }
  }

  throw lastError || new Error('Failed to upload profile photo.');
}
