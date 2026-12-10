import { extractErrorCode, extractErrorMessage } from './errorLog';

export type EssentialStepId =
  | 'version'
  | 'config'
  | 'auth'
  | 'session'
  | 'profile'
  | 'wallet'
  | 'save';

export type EssentialStepStatus = 'pending' | 'running' | 'completed' | 'failed';

export type LoadingScreenPhase =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'needs_onboarding'
  | 'error'
  | 'update_required';

export interface ClassifiedLoadingError {
  stepId: EssentialStepId;
  failedOperation: string;
  title: string;
  explanation: string;
  code: string;
  recommendedAction: string;
  retryable: boolean;
  autoRetryable: boolean;
  showReturnToLogin: boolean;
  isOffline: boolean;
  isUpdateError: boolean;
}

export interface EssentialStepState {
  id: EssentialStepId;
  label: string;
  status: EssentialStepStatus;
  retryCount: number;
  durationMs?: number;
  error?: ClassifiedLoadingError | null;
}

export interface PlayerLoadingState {
  phase: LoadingScreenPhase;
  uid: string | null;
  playerLabel?: string;
  steps: EssentialStepState[];
  completedCount: number;
  totalCount: number;
  progressPct: number;
  currentOperation: string;
  syncStatus: string;
  error: ClassifiedLoadingError | null;
  isOnline: boolean;
  autoRetryCount: number;
  maxAutoRetries: number;
  canRetry: boolean;
}

export interface EssentialStepMeta {
  id: EssentialStepId;
  label: string;
  runningLabel: string;
}

export const ESSENTIAL_LOADING_STEPS: readonly EssentialStepMeta[] = [
  {
    id: 'version',
    label: 'Game Version Verification',
    runningLabel: 'Verifying mandatory game version…',
  },
  {
    id: 'config',
    label: 'Essential Game Configuration',
    runningLabel: 'Validating essential game & Firebase configuration…',
  },
  {
    id: 'auth',
    label: 'Firebase Account Verification',
    runningLabel: 'Verifying Firebase authentication session…',
  },
  {
    id: 'session',
    label: 'Active Session & Server Clock',
    runningLabel: 'Establishing isolated player session lock…',
  },
  {
    id: 'profile',
    label: 'Player Account & Profile',
    runningLabel: 'Loading player profile & account status…',
  },
  {
    id: 'wallet',
    label: 'Cash, Diamonds & Wallet',
    runningLabel: 'Synchronizing Cash, Diamonds & Buddy Coins…',
  },
  {
    id: 'save',
    label: 'Save Data & Progression',
    runningLabel: 'Synchronizing buildings, inventory & progression…',
  },
];

export const DEFAULT_STEP_TIMEOUT_MS = 12_000;
export const MAX_AUTO_RETRIES = 2;

export function createInitialLoadingSteps(): EssentialStepState[] {
  return ESSENTIAL_LOADING_STEPS.map((meta) => ({
    id: meta.id,
    label: meta.label,
    status: 'pending',
    retryCount: 0,
    error: null,
  }));
}

export function createInitialPlayerLoadingState(
  isOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false,
): PlayerLoadingState {
  const steps = createInitialLoadingSteps();
  return {
    phase: 'loading',
    uid: null,
    steps,
    completedCount: 0,
    totalCount: steps.length,
    progressPct: 0,
    currentOperation: 'Preparing your session…',
    syncStatus: isOnline ? 'Connecting to game servers…' : 'Offline — waiting for network connection…',
    error: null,
    isOnline,
    autoRetryCount: 0,
    maxAutoRetries: MAX_AUTO_RETRIES,
    canRetry: false,
  };
}

export function computeGenuineProgressPct(steps: readonly EssentialStepState[]): {
  completedCount: number;
  totalCount: number;
  progressPct: number;
} {
  const totalCount = steps.length;
  const completedCount = steps.filter((s) => s.status === 'completed').length;
  if (totalCount === 0) {
    return { completedCount: 0, totalCount: 0, progressPct: 0 };
  }
  const progressPct =
    completedCount === totalCount
      ? 100
      : Math.min(99, Math.round((completedCount / totalCount) * 100));
  return { completedCount, totalCount, progressPct };
}

/**
 * Redacts tokens, passwords, credentials, API keys, and email addresses before displaying errors.
 */
export function sanitizeErrorMessage(raw: string): string {
  let clean = String(raw || '').trim();
  if (!clean) return 'An unexpected error occurred.';
  clean = clean
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9._-]{8,}(?:\.[A-Za-z0-9._-]*)?/g, '[REDACTED_TOKEN]')
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[REDACTED_KEY]')
    .replace(/(password|secret|token|credential|apiKey|privateKey)\s*[:=]\s*[^\s,;]+/gi, '$1=[REDACTED]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[REDACTED_EMAIL]');
  return clean.slice(0, 260);
}

function stepFailureHeading(stepId: EssentialStepId): {
  title: string;
  operation: string;
  defaultExplanation: string;
} {
  switch (stepId) {
    case 'version':
      return {
        title: 'Update Verification Failed',
        operation: 'Game Version Verification',
        defaultExplanation: 'Unable to verify that you are running the required latest game version.',
      };
    case 'config':
      return {
        title: 'Configuration Error',
        operation: 'Essential Game Configuration',
        defaultExplanation: 'Required game or Firebase configuration is missing or invalid.',
      };
    case 'auth':
      return {
        title: 'Authentication Failed',
        operation: 'Firebase Account Verification',
        defaultExplanation: 'Unable to verify your Firebase login session.',
      };
    case 'session':
      return {
        title: 'Session Sync Failed',
        operation: 'Active Session & Server Clock',
        defaultExplanation: 'Unable to synchronize your exclusive player session with the server.',
      };
    case 'profile':
      return {
        title: 'Profile Sync Failed',
        operation: 'Player Account & Profile',
        defaultExplanation: 'Unable to load your player profile from the server.',
      };
    case 'wallet':
      return {
        title: 'Wallet Sync Failed',
        operation: 'Cash, Diamonds & Wallet',
        defaultExplanation: 'Unable to synchronize your Cash, Diamonds, and Buddy Coins balance.',
      };
    case 'save':
      return {
        title: 'Save Sync Failed',
        operation: 'Save Data & Progression',
        defaultExplanation: 'Your game data and inventory could not be synchronized.',
      };
  }
}

export function makeLoadingStepError(
  code: string,
  message: string,
  extra?: { retryable?: boolean; showReturnToLogin?: boolean; isUpdateError?: boolean },
): Error & {
  code: string;
  retryable?: boolean;
  showReturnToLogin?: boolean;
  isUpdateError?: boolean;
} {
  return Object.assign(new Error(message), {
    code,
    ...(extra || {}),
  });
}

export function classifyLoadingError(
  err: unknown,
  stepId: EssentialStepId,
  isOnline: boolean,
): ClassifiedLoadingError {
  const rawCode = extractErrorCode(err).trim();
  const rawMsg = extractErrorMessage(err);
  const safeMsg = sanitizeErrorMessage(rawMsg);
  const combined = `${rawCode} ${rawMsg}`.toLowerCase();
  const base = stepFailureHeading(stepId);
  const explicitObj =
    err && typeof err === 'object'
      ? (err as {
          retryable?: boolean;
          showReturnToLogin?: boolean;
          isUpdateError?: boolean;
        })
      : undefined;

  if (
    rawCode === 'UPDATE_REQUIRED' ||
    rawCode.startsWith('UPDATE_') ||
    rawCode === 'SW_REGISTRATION_ERROR' ||
    explicitObj?.isUpdateError
  ) {
    return {
      stepId,
      failedOperation: base.operation,
      title: rawCode === 'UPDATE_REQUIRED' ? 'Mandatory Update Required' : 'Update Failed',
      explanation: safeMsg || 'The latest game version could not be verified or installed.',
      code: rawCode || 'UPDATE_FAILED',
      recommendedAction:
        'Use Update Now to clear cached files and install the latest version, or tap Retry to re-check.',
      retryable: true,
      autoRetryable: false,
      showReturnToLogin: false,
      isOffline: false,
      isUpdateError: true,
    };
  }

  if (
    !isOnline ||
    rawCode === 'NETWORK_OFFLINE' ||
    /client is offline|failed to fetch|networkerror|network request failed|err_internet_disconnected|network_offline/i.test(
      combined,
    )
  ) {
    return {
      stepId,
      failedOperation: base.operation,
      title: 'Connection Lost',
      explanation: 'Check your internet connection. Unable to synchronize your account while offline.',
      code: rawCode || 'NETWORK_OFFLINE',
      recommendedAction:
        'Reconnect to Wi-Fi or mobile data. This step will retry safely without restarting completed steps.',
      retryable: true,
      autoRetryable: true,
      showReturnToLogin: stepId === 'auth',
      isOffline: true,
      isUpdateError: false,
    };
  }

  if (
    rawCode === 'STEP_TIMEOUT' ||
    rawCode === 'UPDATE_CHECK_TIMEOUT' ||
    rawCode === 'deadline-exceeded' ||
    /timed out|timeout|aborted by timeout/i.test(combined)
  ) {
    return {
      stepId,
      failedOperation: base.operation,
      title: 'Request Timed Out',
      explanation: `${base.operation} took too long to respond from the game server.`,
      code: rawCode || 'REQUEST_TIMEOUT',
      recommendedAction: 'Tap Retry to re-run only the timed-out operation.',
      retryable: true,
      autoRetryable: true,
      showReturnToLogin: false,
      isOffline: false,
      isUpdateError: stepId === 'version',
    };
  }

  if (
    rawCode === 'permission-denied' ||
    /permission-denied|missing or insufficient permissions/i.test(combined)
  ) {
    return {
      stepId,
      failedOperation: base.operation,
      title: 'Permission Denied',
      explanation: 'Firebase rejected this operation for the current session or account.',
      code: 'PERMISSION_DENIED',
      recommendedAction:
        'Tap Retry to refresh your authentication token, or Return to Login to sign in again.',
      retryable: true,
      autoRetryable: false,
      showReturnToLogin: true,
      isOffline: false,
      isUpdateError: false,
    };
  }

  if (
    rawCode.startsWith('auth/') ||
    rawCode === 'unauthenticated' ||
    rawCode === 'AUTH_VERIFICATION_FAILED' ||
    /unauthenticated|id-token-expired|user-token-expired|user-disabled|invalid-user-token/i.test(
      combined,
    )
  ) {
    return {
      stepId,
      failedOperation: base.operation,
      title: 'Authentication Failed',
      explanation:
        safeMsg && safeMsg !== 'An unexpected error occurred.'
          ? safeMsg
          : 'Your Firebase authentication session expired or could not be verified.',
      code: rawCode ? rawCode.toUpperCase() : 'AUTH_SESSION_INVALID',
      recommendedAction: 'Return to Login and sign in again to restore access to your account.',
      retryable: true,
      autoRetryable: false,
      showReturnToLogin: true,
      isOffline: false,
      isUpdateError: false,
    };
  }

  if (rawCode === 'CONFIG_INVALID' || stepId === 'config') {
    return {
      stepId,
      failedOperation: base.operation,
      title: 'Configuration Error',
      explanation: safeMsg || base.defaultExplanation,
      code: rawCode || 'CONFIG_INVALID',
      recommendedAction: 'Reload the app to restore configuration, or tap Retry.',
      retryable: explicitObj?.retryable ?? true,
      autoRetryable: false,
      showReturnToLogin: false,
      isOffline: false,
      isUpdateError: false,
    };
  }

  if (rawCode === 'unavailable' || rawCode === 'resource-exhausted' || rawCode === 'internal') {
    return {
      stepId,
      failedOperation: base.operation,
      title: base.title,
      explanation:
        rawCode === 'resource-exhausted'
          ? 'Server quota or rate limit was temporarily reached while loading your account.'
          : 'Game server is temporarily unavailable while running this step.',
      code: rawCode.toUpperCase(),
      recommendedAction: 'Wait a moment and tap Retry to resume from this exact step.',
      retryable: true,
      autoRetryable: rawCode === 'unavailable',
      showReturnToLogin: false,
      isOffline: false,
      isUpdateError: false,
    };
  }

  return {
    stepId,
    failedOperation: base.operation,
    title: base.title,
    explanation: safeMsg || base.defaultExplanation,
    code: rawCode ? rawCode.toUpperCase() : `${stepId.toUpperCase()}_SYNC_FAILED`,
    recommendedAction:
      'Tap Retry to re-attempt this failed step, or Return to Login if the issue persists.',
    retryable: explicitObj?.retryable ?? true,
    autoRetryable: false,
    showReturnToLogin: explicitObj?.showReturnToLogin ?? stepId !== 'version',
    isOffline: false,
    isUpdateError: stepId === 'version',
  };
}

export async function withStepTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  operationName: string,
  signal?: AbortSignal,
): Promise<T> {
  if (signal?.aborted) {
    throw makeLoadingStepError('SESSION_ABORTED', 'Loading cancelled because account or session changed.', {
      retryable: false,
    });
  }
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(
        makeLoadingStepError('SESSION_ABORTED', 'Loading cancelled because account or session changed.', {
          retryable: false,
        }),
      );
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(
        makeLoadingStepError(
          'STEP_TIMEOUT',
          `${operationName} timed out after ${Math.round(timeoutMs / 1000)}s.`,
        ),
      );
    }, timeoutMs);

    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };

    signal?.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (val) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(val);
      },
      (err) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      },
    );
  });
}

export interface PlayerLoadCheckpoint<TResult = Record<string, unknown>> {
  uid: string;
  seq: number;
  completedData: Partial<Record<EssentialStepId, unknown>>;
  steps: EssentialStepState[];
  autoRetryCount: number;
  aborted: boolean;
  finalResult?: TResult;
}

export function createPlayerLoadCheckpoint<TResult = Record<string, unknown>>(
  uid: string,
  seq: number,
): PlayerLoadCheckpoint<TResult> {
  return {
    uid,
    seq,
    completedData: {},
    steps: createInitialLoadingSteps(),
    autoRetryCount: 0,
    aborted: false,
  };
}

export type StepOutcome =
  | { kind: 'continue'; data?: unknown }
  | { kind: 'onboarding'; data?: unknown }
  | { kind: 'update_required'; error?: ClassifiedLoadingError };

export type StepHandler = (ctx: {
  uid: string;
  seq: number;
  signal: AbortSignal;
  completedData: Partial<Record<EssentialStepId, unknown>>;
}) => Promise<StepOutcome | void>;

export interface RunIndependentLoadParams {
  uid: string;
  seq: number;
  playerLabel?: string;
  checkpoint: PlayerLoadCheckpoint;
  handlers: Record<EssentialStepId, StepHandler>;
  isStillValid: () => boolean;
  isOnline: () => boolean;
  signal: AbortSignal;
  stepTimeoutMs?: number;
  onProgress: (snapshot: PlayerLoadingState) => void;
}

export interface RunIndependentLoadOutcome {
  status: 'ready' | 'needs_onboarding' | 'error' | 'update_required' | 'aborted';
  state: PlayerLoadingState;
}

/**
 * Executes ONLY the given player's 7 essential startup steps independently of any other player.
 * Preserves previously completed step outputs in `checkpoint` so retries only execute failed/remaining steps.
 */
export async function runIndependentPlayerLoad(
  params: RunIndependentLoadParams,
): Promise<RunIndependentLoadOutcome> {
  const {
    uid,
    seq,
    playerLabel,
    checkpoint,
    handlers,
    isStillValid,
    isOnline,
    signal,
    stepTimeoutMs = DEFAULT_STEP_TIMEOUT_MS,
    onProgress,
  } = params;

  const emit = (
    phase: LoadingScreenPhase,
    currentOperation: string,
    syncStatus: string,
    error: ClassifiedLoadingError | null = null,
  ): PlayerLoadingState => {
    const progress = computeGenuineProgressPct(checkpoint.steps);
    const snap: PlayerLoadingState = {
      phase,
      uid,
      playerLabel,
      steps: checkpoint.steps.map((s) => ({ ...s })),
      completedCount: progress.completedCount,
      totalCount: progress.totalCount,
      progressPct: progress.progressPct,
      currentOperation,
      syncStatus,
      error,
      isOnline: isOnline(),
      autoRetryCount: checkpoint.autoRetryCount,
      maxAutoRetries: MAX_AUTO_RETRIES,
      canRetry: Boolean(error?.retryable),
    };
    if (isStillValid() && !signal.aborted && !checkpoint.aborted) {
      onProgress(snap);
    }
    return snap;
  };

  for (let i = 0; i < ESSENTIAL_LOADING_STEPS.length; i += 1) {
    if (!isStillValid() || signal.aborted || checkpoint.aborted) {
      return {
        status: 'aborted',
        state: emit('idle', 'Session changed', 'Cancelled stale loading session'),
      };
    }

    const meta = ESSENTIAL_LOADING_STEPS[i];
    const stepState = checkpoint.steps[i];

    // Preserve previously synchronized steps on partial retry
    if (stepState.status === 'completed' && meta.id in checkpoint.completedData) {
      continue;
    }

    stepState.status = 'running';
    stepState.error = null;
    emit('loading', meta.runningLabel, `Step ${i + 1} of ${ESSENTIAL_LOADING_STEPS.length} — ${meta.label}`);

    const startedAt = Date.now();
    try {
      const handler = handlers[meta.id];
      const rawOutcome = await withStepTimeout(
        handler({
          uid,
          seq,
          signal,
          completedData: checkpoint.completedData,
        }),
        stepTimeoutMs,
        meta.label,
        signal,
      );

      if (!isStillValid() || signal.aborted || checkpoint.aborted) {
        return {
          status: 'aborted',
          state: emit('idle', 'Session changed', 'Cancelled stale loading session'),
        };
      }

      const outcome: StepOutcome = rawOutcome || { kind: 'continue' };
      if (outcome.kind === 'update_required') {
        const errInfo =
          outcome.error ||
          classifyLoadingError(
            makeLoadingStepError(
              'UPDATE_REQUIRED',
              'A mandatory game update is required before playing.',
              { isUpdateError: true },
            ),
            meta.id,
            isOnline(),
          );
        stepState.status = 'failed';
        stepState.error = errInfo;
        const snap = emit(
          'update_required',
          'Mandatory update required',
          'Blocked until updated to latest version',
          errInfo,
        );
        return { status: 'update_required', state: snap };
      }

      stepState.status = 'completed';
      stepState.durationMs = Math.max(1, Date.now() - startedAt);
      stepState.error = null;
      checkpoint.completedData[meta.id] = outcome.data ?? true;

      if (outcome.kind === 'onboarding') {
        // Brand-new account verified cleanly — mark remaining profile-dependent steps skipped/ready for onboarding
        const snap = emit(
          'needs_onboarding',
          'New player account verified',
          'Ready for nation setup',
          null,
        );
        return { status: 'needs_onboarding', state: snap };
      }

      emit(
        'loading',
        i === ESSENTIAL_LOADING_STEPS.length - 1 ? 'Entering game…' : meta.label,
        `Completed ${meta.label}`,
      );
    } catch (err) {
      if (
        !isStillValid() ||
        signal.aborted ||
        checkpoint.aborted ||
        extractErrorCode(err) === 'SESSION_ABORTED'
      ) {
        return {
          status: 'aborted',
          state: emit('idle', 'Session changed', 'Cancelled stale loading session'),
        };
      }

      const classified = classifyLoadingError(err, meta.id, isOnline());
      stepState.status = 'failed';
      stepState.retryCount += 1;
      stepState.error = classified;

      const phase: LoadingScreenPhase = classified.isUpdateError ? 'update_required' : 'error';
      const snap = emit(
        phase,
        `${classified.failedOperation} failed`,
        classified.isOffline
          ? 'Waiting for network connectivity…'
          : `Stopped at ${classified.failedOperation}`,
        classified,
      );
      return {
        status: classified.isUpdateError ? 'update_required' : 'error',
        state: snap,
      };
    }
  }

  const readySnap = emit(
    'ready',
    'All essential systems synchronized',
    'Ready — entering game',
    null,
  );
  return { status: 'ready', state: readySnap };
}
