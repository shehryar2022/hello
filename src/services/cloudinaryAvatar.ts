import { computeUploadProgressPct, MAX_AVATAR_FILE_BYTES } from './avatarService';

const ALLOWED_BLOB_TYPES = new Set(['image/webp', 'image/jpeg', 'image/jpg', 'image/png']);
const CLOUDINARY_STALL_TIMEOUT_MS = 12_000;
const CLOUDINARY_TOTAL_TIMEOUT_MS = 25_000;
const CLOUDINARY_DEFAULT_RETRY_DELAY_MS = 800;

function readPublicEnv(envValue: unknown): string {
  const clean = typeof envValue === 'string' ? envValue.trim() : '';
  if (!clean || clean === 'undefined' || clean === 'null' || clean.startsWith('YOUR_')) {
    return '';
  }
  return clean;
}

export const CLOUDINARY_AVATAR_CONFIG = {
  cloudName: readPublicEnv(import.meta.env?.VITE_CLOUDINARY_CLOUD_NAME),
  uploadPreset: readPublicEnv(import.meta.env?.VITE_CLOUDINARY_UPLOAD_PRESET),
};

export interface CloudinaryConfigOverride {
  cloudName?: string;
  uploadPreset?: string;
}

export function resolveCloudinaryAvatarConfig(override?: CloudinaryConfigOverride): {
  cloudName: string;
  uploadPreset: string;
} {
  return {
    cloudName: readPublicEnv(override?.cloudName) || CLOUDINARY_AVATAR_CONFIG.cloudName,
    uploadPreset: readPublicEnv(override?.uploadPreset) || CLOUDINARY_AVATAR_CONFIG.uploadPreset,
  };
}

export function isCloudinaryAvatarConfigured(override?: CloudinaryConfigOverride): boolean {
  const cfg = resolveCloudinaryAvatarConfig(override);
  return /^[a-z0-9_-]{1,64}$/i.test(cfg.cloudName) && cfg.uploadPreset.length > 0 && cfg.uploadPreset.length <= 128;
}

export function getCloudinaryUploadEndpoint(cloudName: string): string {
  return `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName.trim())}/image/upload`;
}

export function isValidHttpsAvatarUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  return (
    trimmed.length > 0 &&
    trimmed.length <= 1024 &&
    /^https:\/\/[^\s"'<>]+$/.test(trimmed)
  );
}

export interface CloudinaryUploadError extends Error {
  code: string;
  status?: number;
}

function makeCloudinaryError(code: string, message: string, status?: number): CloudinaryUploadError {
  const err = new Error(message) as CloudinaryUploadError;
  err.name = 'CloudinaryUploadError';
  err.code = code;
  if (typeof status === 'number') {
    err.status = status;
  }
  return err;
}

function extractCloudinaryCode(err: unknown): string {
  return String((err as { code?: unknown })?.code || '').trim().toLowerCase();
}

export function isUserCancelledCloudinaryError(err: unknown, signalAborted = false): boolean {
  if (signalAborted) return true;
  const code = extractCloudinaryCode(err);
  if (code === 'cloudinary/canceled') return true;
  const name = String((err as { name?: unknown })?.name || '');
  return name === 'AbortError';
}

export function isTerminalCloudinaryUploadError(err: unknown): boolean {
  const code = extractCloudinaryCode(err);
  if (
    code === 'cloudinary/canceled' ||
    code === 'cloudinary/unconfigured' ||
    code === 'cloudinary/invalid-file' ||
    code === 'cloudinary/bad-request' ||
    code === 'cloudinary/invalid-response'
  ) {
    return true;
  }
  const status = Number((err as { status?: unknown })?.status || 0);
  if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
    return true;
  }
  const msg = err instanceof Error ? err.message : String(err || '');
  return /unsupported.*format|exceeds.*limit|upload preset|not configured|empty|valid https/i.test(msg);
}

export function isRetryableCloudinaryUploadError(err: unknown): boolean {
  if (isUserCancelledCloudinaryError(err, false)) return false;
  if (isTerminalCloudinaryUploadError(err)) return false;
  const code = extractCloudinaryCode(err);
  if (
    code === 'cloudinary/network-error' ||
    code === 'cloudinary/stall-timeout' ||
    code === 'cloudinary/upload-timeout' ||
    code === 'cloudinary/rate-limited' ||
    code === 'cloudinary/server-error'
  ) {
    return true;
  }
  const status = Number((err as { status?: unknown })?.status || 0);
  if (status === 408 || status === 429 || (status >= 500 && status < 600)) {
    return true;
  }
  return false;
}

export function formatCloudinaryUploadError(err: unknown): string {
  const code = extractCloudinaryCode(err);
  const raw = err instanceof Error ? err.message : String(err || '');
  if (code === 'cloudinary/canceled') {
    return 'Photo upload cancelled.';
  }
  if (code === 'cloudinary/unconfigured') {
    return 'Cloudinary photo upload is not configured yet (set VITE_CLOUDINARY_CLOUD_NAME and VITE_CLOUDINARY_UPLOAD_PRESET).';
  }
  if (code === 'cloudinary/stall-timeout' || code === 'cloudinary/upload-timeout') {
    return 'Photo upload timed out — check your internet connection and tap Retry Upload.';
  }
  if (code === 'cloudinary/network-error') {
    return 'Network error while uploading photo — check your connection and tap Retry Upload.';
  }
  if (code === 'cloudinary/rate-limited') {
    return 'Upload service is busy right now — please wait a moment and try again.';
  }
  if (code === 'cloudinary/server-error') {
    return 'Image upload server is temporarily unavailable — tap Retry Upload.';
  }
  if (raw) {
    return raw;
  }
  return 'Could not upload profile photo. Please try again.';
}

export interface UploadAvatarCloudinaryAttemptParams {
  cloudName: string;
  uploadPreset: string;
  blob: Blob;
  contentType: string;
  ext: 'webp' | 'jpeg';
  onProgress?: (pct: number) => void;
  signal?: AbortSignal;
  stallTimeoutMs?: number;
  totalTimeoutMs?: number;
}

export interface UploadAvatarCloudinaryResult {
  secureUrl: string;
  publicId?: string;
}

export interface UploadAvatarToCloudinaryParams {
  blob: Blob;
  contentType: string;
  ext: 'webp' | 'jpeg';
  cloudName?: string;
  uploadPreset?: string;
  onProgress?: (pct: number) => void;
  onAttempt?: (attempt: number, maxAttempts: number) => void;
  signal?: AbortSignal;
  maxRetries?: number;
  retryDelayMs?: number;
  stallTimeoutMs?: number;
  totalTimeoutMs?: number;
  uploadAttemptFn?: (
    params: UploadAvatarCloudinaryAttemptParams,
  ) => Promise<UploadAvatarCloudinaryResult>;
}

function parseCloudinaryErrorMessage(responseText: string): string {
  if (!responseText) return '';
  try {
    const parsed = JSON.parse(responseText) as { error?: { message?: string }; message?: string };
    return String(parsed?.error?.message || parsed?.message || '').trim();
  } catch {
    return '';
  }
}

function runSingleCloudinaryXhrAttempt(
  params: UploadAvatarCloudinaryAttemptParams,
): Promise<UploadAvatarCloudinaryResult> {
  const {
    cloudName,
    uploadPreset,
    blob,
    ext,
    onProgress,
    signal,
    stallTimeoutMs = CLOUDINARY_STALL_TIMEOUT_MS,
    totalTimeoutMs = CLOUDINARY_TOTAL_TIMEOUT_MS,
  } = params;

  if (typeof XMLHttpRequest === 'undefined') {
    return Promise.reject(
      makeCloudinaryError('cloudinary/unconfigured', 'Browser upload transport is unavailable.'),
    );
  }

  if (signal?.aborted) {
    return Promise.reject(makeCloudinaryError('cloudinary/canceled', 'Photo upload cancelled.'));
  }

  return new Promise<UploadAvatarCloudinaryResult>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const endpoint = getCloudinaryUploadEndpoint(cloudName);
    const formData = new FormData();
    formData.append('file', blob, `avatar.${ext}`);
    formData.append('upload_preset', uploadPreset);

    let settled = false;
    let stallTimer: ReturnType<typeof setTimeout> | null = null;
    let totalTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (stallTimer !== null) {
        clearTimeout(stallTimer);
        stallTimer = null;
      }
      if (totalTimer !== null) {
        clearTimeout(totalTimer);
        totalTimer = null;
      }
      if (signal) {
        signal.removeEventListener('abort', handleAbort);
      }
    };

    const fail = (err: CloudinaryUploadError) => {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        xhr.abort();
      } catch {
        // Ignore abort cleanup error
      }
      reject(err);
    };

    const resetStallTimer = () => {
      if (stallTimer !== null) {
        clearTimeout(stallTimer);
      }
      stallTimer = setTimeout(() => {
        fail(
          makeCloudinaryError(
            'cloudinary/stall-timeout',
            'Photo upload stalled — check your internet connection and tap Retry Upload.',
          ),
        );
      }, stallTimeoutMs);
    };

    const handleAbort = () => {
      fail(makeCloudinaryError('cloudinary/canceled', 'Photo upload cancelled.'));
    };

    if (signal) {
      signal.addEventListener('abort', handleAbort, { once: true });
    }

    totalTimer = setTimeout(() => {
      fail(
        makeCloudinaryError(
          'cloudinary/upload-timeout',
          'Photo upload timed out — check your internet connection and tap Retry Upload.',
        ),
      );
    }, totalTimeoutMs);

    onProgress?.(0);
    resetStallTimer();

    xhr.open('POST', endpoint, true);

    xhr.upload.onprogress = (ev) => {
      if (settled) return;
      resetStallTimer();
      if (ev.lengthComputable && ev.total > 0) {
        const pct = computeUploadProgressPct(ev.loaded, ev.total);
        if (pct !== null) {
          onProgress?.(Math.min(99, pct));
        }
      }
    };

    xhr.onerror = () => {
      fail(
        makeCloudinaryError(
          'cloudinary/network-error',
          'Network error while uploading photo — check your connection and try again.',
        ),
      );
    };

    xhr.onabort = () => {
      if (!settled) {
        fail(makeCloudinaryError('cloudinary/canceled', 'Photo upload cancelled.'));
      }
    };

    xhr.onload = () => {
      if (settled) return;
      if (xhr.status >= 200 && xhr.status < 300) {
        let parsed: { secure_url?: unknown; public_id?: unknown } | null = null;
        try {
          parsed = JSON.parse(xhr.responseText || '{}') as {
            secure_url?: unknown;
            public_id?: unknown;
          };
        } catch {
          fail(
            makeCloudinaryError(
              'cloudinary/invalid-response',
              'Image upload returned an unreadable response.',
            ),
          );
          return;
        }
        const secureUrl =
          typeof parsed?.secure_url === 'string' ? parsed.secure_url.trim() : '';
        if (!isValidHttpsAvatarUrl(secureUrl)) {
          fail(
            makeCloudinaryError(
              'cloudinary/invalid-response',
              'Cloudinary did not return a valid HTTPS profile image URL.',
            ),
          );
          return;
        }
        settled = true;
        cleanup();
        onProgress?.(100);
        resolve({
          secureUrl,
          publicId: typeof parsed?.public_id === 'string' ? parsed.public_id : undefined,
        });
        return;
      }

      const apiMsg = parseCloudinaryErrorMessage(xhr.responseText || '');
      if (xhr.status === 429) {
        fail(
          makeCloudinaryError(
            'cloudinary/rate-limited',
            apiMsg || 'Upload rate limit reached — please wait a moment and try again.',
            429,
          ),
        );
        return;
      }
      if (xhr.status >= 500) {
        fail(
          makeCloudinaryError(
            'cloudinary/server-error',
            apiMsg || 'Image upload service returned a temporary server error.',
            xhr.status,
          ),
        );
        return;
      }
      fail(
        makeCloudinaryError(
          'cloudinary/bad-request',
          apiMsg || `Photo upload rejected (HTTP ${xhr.status}). Check Cloudinary unsigned upload preset settings.`,
          xhr.status,
        ),
      );
    };

    xhr.send(formData);
  });
}

function waitWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(makeCloudinaryError('cloudinary/canceled', 'Photo upload cancelled.'));
      return;
    }
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(makeCloudinaryError('cloudinary/canceled', 'Photo upload cancelled.'));
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
  });
}

export async function uploadAvatarToCloudinary(
  params: UploadAvatarToCloudinaryParams,
): Promise<UploadAvatarCloudinaryResult> {
  const {
    blob,
    contentType,
    ext,
    onProgress,
    onAttempt,
    signal,
    maxRetries = 2,
    retryDelayMs = CLOUDINARY_DEFAULT_RETRY_DELAY_MS,
    stallTimeoutMs = CLOUDINARY_STALL_TIMEOUT_MS,
    totalTimeoutMs = CLOUDINARY_TOTAL_TIMEOUT_MS,
    uploadAttemptFn = runSingleCloudinaryXhrAttempt,
  } = params;

  const cfg = resolveCloudinaryAvatarConfig({
    cloudName: params.cloudName,
    uploadPreset: params.uploadPreset,
  });

  if (!isCloudinaryAvatarConfigured(cfg)) {
    throw makeCloudinaryError(
      'cloudinary/unconfigured',
      'Cloudinary photo upload is not configured yet (set VITE_CLOUDINARY_CLOUD_NAME and VITE_CLOUDINARY_UPLOAD_PRESET).',
    );
  }

  const normalizedType = String(contentType || blob?.type || '').toLowerCase();
  if (!ALLOWED_BLOB_TYPES.has(normalizedType)) {
    throw makeCloudinaryError(
      'cloudinary/invalid-file',
      'Unsupported file format. Please upload a JPG, PNG, or WEBP image.',
    );
  }
  if (!blob || blob.size <= 0) {
    throw makeCloudinaryError('cloudinary/invalid-file', 'Selected image file is empty.');
  }
  if (blob.size > MAX_AVATAR_FILE_BYTES) {
    throw makeCloudinaryError(
      'cloudinary/invalid-file',
      'Image exceeds 5 MB limit. Please pick a smaller photo.',
    );
  }
  if (signal?.aborted) {
    throw makeCloudinaryError('cloudinary/canceled', 'Photo upload cancelled.');
  }

  const maxAttempts = Math.max(1, maxRetries + 1);
  let lastErr: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    onAttempt?.(attempt, maxAttempts);
    try {
      const res = await uploadAttemptFn({
        cloudName: cfg.cloudName,
        uploadPreset: cfg.uploadPreset,
        blob,
        contentType: normalizedType === 'image/jpg' ? 'image/jpeg' : normalizedType,
        ext,
        onProgress,
        signal,
        stallTimeoutMs,
        totalTimeoutMs,
      });
      if (!isValidHttpsAvatarUrl(res.secureUrl)) {
        throw makeCloudinaryError(
          'cloudinary/invalid-response',
          'Cloudinary did not return a valid HTTPS profile image URL.',
        );
      }
      return {
        secureUrl: res.secureUrl.trim(),
        publicId: res.publicId,
      };
    } catch (err) {
      lastErr = err;
      if (
        isUserCancelledCloudinaryError(err, Boolean(signal?.aborted)) ||
        isTerminalCloudinaryUploadError(err) ||
        !isRetryableCloudinaryUploadError(err) ||
        attempt >= maxAttempts
      ) {
        throw err;
      }
      await waitWithAbort(retryDelayMs * attempt, signal);
    }
  }

  throw lastErr instanceof Error
    ? lastErr
    : makeCloudinaryError('cloudinary/network-error', 'Could not upload profile photo.');
}
