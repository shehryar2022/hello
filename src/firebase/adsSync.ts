export interface CoordinatedFetchResult<T> {
  ok: boolean;
  aborted?: boolean;
  status?: number;
  code?: string;
  data?: T;
  error?: string;
}

export interface CoordinatedRequestOptions {
  key: string;
  force?: boolean;
  signal?: AbortSignal;
  successTtlMs?: number;
  errorCooldownMs?: number;
  maxTransientRetries?: number;
  retryBaseDelayMs?: number;
  retryMaxDelayMs?: number;
  nowFn?: () => number;
  sleepFn?: (ms: number, signal?: AbortSignal) => Promise<void>;
  execute: (attemptSignal?: AbortSignal) => Promise<CoordinatedFetchResult<unknown>>;
}

interface CacheEntry {
  atMs: number;
  result: CoordinatedFetchResult<unknown>;
}

const DEFAULT_SUCCESS_TTL_MS = 2_000;
const DEFAULT_ERROR_COOLDOWN_MS = 12_000;
const DEFAULT_MAX_TRANSIENT_RETRIES = 2;
const DEFAULT_RETRY_BASE_MS = 800;
const DEFAULT_RETRY_MAX_MS = 4_000;

export function isNonRetryableAdsStatus(status?: number, code?: string): boolean {
  if (typeof status === 'number') {
    if (status === 400 || status === 401 || status === 403 || status === 404 || status === 405 || status === 409) {
      return true;
    }
  }
  if (
    code === 'UNAUTHENTICATED' ||
    code === 'ORIGIN_NOT_ALLOWED' ||
    code === 'FIRESTORE_PERMISSION_DENIED' ||
    code === 'ADMIN_FORBIDDEN' ||
    code === 'ACCOUNT_RESTRICTED' ||
    code === 'ADMIN_NOT_CONFIGURED' ||
    code === 'METHOD_NOT_ALLOWED' ||
    code === 'API_NOT_FOUND'
  ) {
    return true;
  }
  return false;
}

export function isTransientAdsFailure(status?: number, code?: string): boolean {
  if (isNonRetryableAdsStatus(status, code)) return false;
  if (code === 'NETWORK_ERROR') return true;
  if (typeof status === 'number' && (status === 429 || status >= 500)) return true;
  return false;
}

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      if (signal && onAbort) {
        signal.removeEventListener('abort', onAbort);
      }
      resolve();
    }, ms);
    const onAbort = signal
      ? () => {
          clearTimeout(timer);
          resolve();
        }
      : null;
    if (signal && onAbort) {
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

export class AdsRequestCoordinator {
  private readonly inFlight = new Map<string, Promise<CoordinatedFetchResult<unknown>>>();
  private readonly lastSuccess = new Map<string, CacheEntry>();
  private readonly lastFailure = new Map<string, CacheEntry>();

  public clear(keyPrefix?: string): void {
    if (!keyPrefix) {
      this.inFlight.clear();
      this.lastSuccess.clear();
      this.lastFailure.clear();
      return;
    }
    for (const k of Array.from(this.inFlight.keys())) {
      if (k.startsWith(keyPrefix)) this.inFlight.delete(k);
    }
    for (const k of Array.from(this.lastSuccess.keys())) {
      if (k.startsWith(keyPrefix)) this.lastSuccess.delete(k);
    }
    for (const k of Array.from(this.lastFailure.keys())) {
      if (k.startsWith(keyPrefix)) this.lastFailure.delete(k);
    }
  }

  public async run<T>(options: CoordinatedRequestOptions): Promise<CoordinatedFetchResult<T>> {
    const {
      key,
      force = false,
      signal,
      successTtlMs = DEFAULT_SUCCESS_TTL_MS,
      errorCooldownMs = DEFAULT_ERROR_COOLDOWN_MS,
      maxTransientRetries = DEFAULT_MAX_TRANSIENT_RETRIES,
      retryBaseDelayMs = DEFAULT_RETRY_BASE_MS,
      retryMaxDelayMs = DEFAULT_RETRY_MAX_MS,
      nowFn = Date.now,
      sleepFn = defaultSleep,
      execute,
    } = options;

    if (signal?.aborted) {
      return { ok: false, aborted: true };
    }

    const nowMs = nowFn();

    if (!force) {
      const cachedOk = this.lastSuccess.get(key);
      if (cachedOk && nowMs - cachedOk.atMs < successTtlMs) {
        return cachedOk.result as CoordinatedFetchResult<T>;
      }

      const cachedErr = this.lastFailure.get(key);
      if (cachedErr && nowMs - cachedErr.atMs < errorCooldownMs) {
        return cachedErr.result as CoordinatedFetchResult<T>;
      }
    }

    // Deduplicate concurrent identical requests so StrictMode / multi-caller / rapid double-clicks
    // share one network flight instead of bursting Vercel invocations.
    const existingFlight = this.inFlight.get(key);
    if (existingFlight) {
      const res = await this.awaitWithCallerAbort(existingFlight, signal);
      return res as CoordinatedFetchResult<T>;
    }

    const flightPromise = (async (): Promise<CoordinatedFetchResult<unknown>> => {
      let attempt = 0;
      let latestResult: CoordinatedFetchResult<unknown> = {
        ok: false,
        code: 'UNKNOWN_ERROR',
        error: 'Request failed.',
      };

      while (attempt <= maxTransientRetries) {
        latestResult = await execute(undefined);

        if (latestResult.aborted) {
          return latestResult;
        }

        if (latestResult.ok) {
          this.lastSuccess.set(key, { atMs: nowFn(), result: latestResult });
          this.lastFailure.delete(key);
          return latestResult;
        }

        if (!isTransientAdsFailure(latestResult.status, latestResult.code) || attempt >= maxTransientRetries) {
          this.lastFailure.set(key, { atMs: nowFn(), result: latestResult });
          return latestResult;
        }

        const delayMs = Math.min(retryMaxDelayMs, retryBaseDelayMs * Math.pow(2, attempt));
        attempt += 1;
        await sleepFn(delayMs, undefined);
      }

      this.lastFailure.set(key, { atMs: nowFn(), result: latestResult });
      return latestResult;
    })();

    this.inFlight.set(key, flightPromise);
    try {
      const res = await this.awaitWithCallerAbort(flightPromise, signal);
      return res as CoordinatedFetchResult<T>;
    } finally {
      if (this.inFlight.get(key) === flightPromise) {
        this.inFlight.delete(key);
      }
    }
  }

  private async awaitWithCallerAbort(
    promise: Promise<CoordinatedFetchResult<unknown>>,
    signal?: AbortSignal,
  ): Promise<CoordinatedFetchResult<unknown>> {
    if (!signal) return promise;
    if (signal.aborted) return { ok: false, aborted: true };

    return new Promise<CoordinatedFetchResult<unknown>>((resolve) => {
      const onAbort = () => resolve({ ok: false, aborted: true });
      signal.addEventListener('abort', onAbort, { once: true });
      promise
        .then((res) => {
          signal.removeEventListener('abort', onAbort);
          resolve(signal.aborted ? { ok: false, aborted: true } : res);
        })
        .catch(() => {
          signal.removeEventListener('abort', onAbort);
          resolve({ ok: false, code: 'NETWORK_ERROR', error: 'Unexpected request error.' });
        });
    });
  }
}

export const sharedAdsCoordinator = new AdsRequestCoordinator();

export interface RestrictionUnlockSchedulerState {
  checkedForUntilMs: number | null;
  inFlight: boolean;
  attempts: number;
}

export function shouldAutoCheckRestrictionUnlock(params: {
  expired: boolean;
  restrictedUntilMs: number;
  state: RestrictionUnlockSchedulerState;
  maxAutoAttempts?: number;
}): boolean {
  const { expired, restrictedUntilMs, state, maxAutoAttempts = 1 } = params;
  if (!expired || restrictedUntilMs <= 0) return false;
  if (state.inFlight) return false;
  if (state.checkedForUntilMs === restrictedUntilMs && state.attempts >= maxAutoAttempts) {
    return false;
  }
  return true;
}
