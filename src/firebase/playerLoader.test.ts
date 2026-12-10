import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyLoadingError,
  computeGenuineProgressPct,
  createInitialLoadingSteps,
  createPlayerLoadCheckpoint,
  ESSENTIAL_LOADING_STEPS,
  makeLoadingStepError,
  runIndependentPlayerLoad,
  sanitizeErrorMessage,
  type EssentialStepId,
  type PlayerLoadingState,
  type StepHandler,
} from './playerLoader';

function buildPassThroughHandlers(
  overrides: Partial<Record<EssentialStepId, StepHandler>> = {},
): Record<EssentialStepId, StepHandler> {
  return {
    version: async () => ({ kind: 'continue', data: { ok: true } }),
    config: async () => ({ kind: 'continue', data: { ok: true } }),
    auth: async () => ({ kind: 'continue', data: { ok: true } }),
    session: async () => ({ kind: 'continue', data: { ok: true } }),
    profile: async () => ({ kind: 'continue', data: { ok: true } }),
    wallet: async () => ({ kind: 'continue', data: { ok: true } }),
    save: async () => ({ kind: 'continue', data: { ok: true } }),
    ...overrides,
  };
}

test('Player A completes essential loading immediately even while Player B stalls indefinitely and Player C fails offline', async () => {
  const cpA = createPlayerLoadCheckpoint('player_A', 1);
  const cpB = createPlayerLoadCheckpoint('player_B', 1);
  const cpC = createPlayerLoadCheckpoint('player_C', 1);

  const abortA = new AbortController();
  const abortB = new AbortController();
  const abortC = new AbortController();

  const progressA: PlayerLoadingState[] = [];
  let playerBResolved = false;

  const pA = runIndependentPlayerLoad({
    uid: 'player_A',
    seq: 1,
    checkpoint: cpA,
    signal: abortA.signal,
    isStillValid: () => true,
    isOnline: () => true,
    onProgress: (snap) => progressA.push(snap),
    handlers: buildPassThroughHandlers(),
  });

  // Player B hangs forever on session step until aborted at end of test
  const pB = runIndependentPlayerLoad({
    uid: 'player_B',
    seq: 1,
    checkpoint: cpB,
    signal: abortB.signal,
    stepTimeoutMs: 10_000,
    isStillValid: () => true,
    isOnline: () => true,
    onProgress: () => undefined,
    handlers: buildPassThroughHandlers({
      session: () =>
        new Promise(() => {
          // Never resolves
        }),
    }),
  }).finally(() => {
    playerBResolved = true;
  });

  // Player C fails immediately offline
  const pC = runIndependentPlayerLoad({
    uid: 'player_C',
    seq: 1,
    checkpoint: cpC,
    signal: abortC.signal,
    isStillValid: () => true,
    isOnline: () => false,
    onProgress: () => undefined,
    handlers: buildPassThroughHandlers({
      version: async () => {
        throw makeLoadingStepError('NETWORK_OFFLINE', 'Client offline');
      },
    }),
  });

  const [resA, resC] = await Promise.all([pA, pC]);

  assert.equal(resA.status, 'ready');
  assert.equal(resA.state.progressPct, 100);
  assert.equal(resA.state.completedCount, ESSENTIAL_LOADING_STEPS.length);
  assert.equal(playerBResolved, false, 'Player A finished without waiting for slow Player B');

  assert.equal(resC.status, 'error');
  assert.equal(resC.state.error?.code, 'NETWORK_OFFLINE');
  assert.ok(progressA.length >= ESSENTIAL_LOADING_STEPS.length);

  // Genuine progress increments step-by-step and stays below 100 until final step finishes
  const pctValues = progressA.map((s) => s.progressPct);
  assert.equal(pctValues[0], 0);
  assert.equal(pctValues[pctValues.length - 1], 100);
  for (let i = 1; i < pctValues.length; i += 1) {
    assert.ok(pctValues[i] >= pctValues[i - 1], 'Progress must be strictly non-decreasing');
  }

  abortB.abort();
  await pB;
});

test('partial retry resumes ONLY from the failed step without duplicating completed Firebase reads/writes', async () => {
  const counts: Record<EssentialStepId, number> = {
    version: 0,
    config: 0,
    auth: 0,
    session: 0,
    profile: 0,
    wallet: 0,
    save: 0,
  };

  let failWalletOnce = true;
  const cp = createPlayerLoadCheckpoint('player_retry', 2);
  const snapshots: PlayerLoadingState[] = [];

  const handlers = buildPassThroughHandlers({
    version: async () => {
      counts.version += 1;
      return { kind: 'continue', data: { v: 'ok' } };
    },
    config: async () => {
      counts.config += 1;
      return { kind: 'continue', data: { c: 'ok' } };
    },
    auth: async () => {
      counts.auth += 1;
      return { kind: 'continue', data: { a: 'ok' } };
    },
    session: async () => {
      counts.session += 1;
      return { kind: 'continue', data: { s: 'ok' } };
    },
    profile: async () => {
      counts.profile += 1;
      return { kind: 'continue', data: { p: 'ok' } };
    },
    wallet: async () => {
      counts.wallet += 1;
      if (failWalletOnce) {
        failWalletOnce = false;
        throw Object.assign(new Error('7 PERMISSION_DENIED: Missing permissions'), {
          code: 'permission-denied',
        });
      }
      return { kind: 'continue', data: { cash: 500 } };
    },
    save: async () => {
      counts.save += 1;
      return { kind: 'continue', data: { ok: true } };
    },
  });

  const firstAttempt = await runIndependentPlayerLoad({
    uid: 'player_retry',
    seq: 2,
    checkpoint: cp,
    signal: new AbortController().signal,
    isStillValid: () => true,
    isOnline: () => true,
    onProgress: (snap) => snapshots.push(snap),
    handlers,
  });

  assert.equal(firstAttempt.status, 'error');
  assert.equal(firstAttempt.state.error?.code, 'PERMISSION_DENIED');
  assert.equal(firstAttempt.state.error?.stepId, 'wallet');
  assert.equal(firstAttempt.state.error?.showReturnToLogin, true);
  assert.equal(firstAttempt.state.completedCount, 5);
  assert.ok(firstAttempt.state.progressPct > 0 && firstAttempt.state.progressPct < 100);

  // Retry using same checkpoint — previously completed steps 1..5 MUST NOT execute again
  const retryAttempt = await runIndependentPlayerLoad({
    uid: 'player_retry',
    seq: 2,
    checkpoint: cp,
    signal: new AbortController().signal,
    isStillValid: () => true,
    isOnline: () => true,
    onProgress: (snap) => snapshots.push(snap),
    handlers,
  });

  assert.equal(retryAttempt.status, 'ready');
  assert.equal(retryAttempt.state.progressPct, 100);
  assert.equal(counts.version, 1);
  assert.equal(counts.config, 1);
  assert.equal(counts.auth, 1);
  assert.equal(counts.session, 1);
  assert.equal(counts.profile, 1, 'Completed steps before wallet must NOT re-run');
  assert.equal(counts.wallet, 2, 'Only failed wallet step retried once');
  assert.equal(counts.save, 1);
});

test('error classification, timeout handling, and credential redaction work safely across all failure types', async () => {
  const sanitized = sanitizeErrorMessage(
    'Failed Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.abcdef123456.sig AIzaSyDummyKey123456789012345 user@example.com password=supersecret',
  );
  assert.doesNotMatch(sanitized, /eyJhbGci/);
  assert.doesNotMatch(sanitized, /AIzaSy/);
  assert.doesNotMatch(sanitized, /user@example\.com/);
  assert.doesNotMatch(sanitized, /supersecret/);
  assert.match(sanitized, /\[REDACTED/);

  const authErr = classifyLoadingError(
    Object.assign(new Error('Token expired'), { code: 'auth/id-token-expired' }),
    'auth',
    true,
  );
  assert.equal(authErr.title, 'Authentication Failed');
  assert.equal(authErr.showReturnToLogin, true);
  assert.equal(authErr.code, 'AUTH/ID-TOKEN-EXPIRED');

  const cfgErr = classifyLoadingError(
    makeLoadingStepError('CONFIG_INVALID', 'Missing projectId'),
    'config',
    true,
  );
  assert.equal(cfgErr.title, 'Configuration Error');
  assert.equal(cfgErr.code, 'CONFIG_INVALID');

  const updErr = classifyLoadingError(
    makeLoadingStepError('SW_REGISTRATION_ERROR', 'Service worker script corrupt', {
      isUpdateError: true,
    }),
    'version',
    true,
  );
  assert.equal(updErr.title, 'Update Failed');
  assert.equal(updErr.isUpdateError, true);

  // Step timeout triggers STEP_TIMEOUT with accurate failed operation
  const cp = createPlayerLoadCheckpoint('timeout_player', 1);
  const timeoutRes = await runIndependentPlayerLoad({
    uid: 'timeout_player',
    seq: 1,
    checkpoint: cp,
    signal: new AbortController().signal,
    stepTimeoutMs: 40,
    isStillValid: () => true,
    isOnline: () => true,
    onProgress: () => undefined,
    handlers: buildPassThroughHandlers({
      save: () => new Promise(() => undefined),
    }),
  });
  assert.equal(timeoutRes.status, 'error');
  assert.equal(timeoutRes.state.error?.code, 'STEP_TIMEOUT');
  assert.equal(timeoutRes.state.error?.title, 'Request Timed Out');
  assert.equal(timeoutRes.state.error?.stepId, 'save');
});

test('account switch aborts previous player loading cleanly without emitting stale updates', async () => {
  const cp = createPlayerLoadCheckpoint('old_player', 1);
  const abortCtrl = new AbortController();
  let activeUid = 'old_player';
  const postAbortUpdates: PlayerLoadingState[] = [];

  const loadPromise = runIndependentPlayerLoad({
    uid: 'old_player',
    seq: 1,
    checkpoint: cp,
    signal: abortCtrl.signal,
    isStillValid: () => activeUid === 'old_player',
    isOnline: () => true,
    onProgress: (snap) => {
      if (activeUid !== 'old_player') postAbortUpdates.push(snap);
    },
    handlers: buildPassThroughHandlers({
      profile: async () => {
        activeUid = 'new_player';
        abortCtrl.abort();
        return { kind: 'continue', data: { ok: true } };
      },
    }),
  });

  const outcome = await loadPromise;
  assert.equal(outcome.status, 'aborted');
  assert.equal(postAbortUpdates.length, 0);

  const steps = createInitialLoadingSteps();
  steps[0].status = 'completed';
  steps[1].status = 'completed';
  const progress = computeGenuineProgressPct(steps);
  assert.equal(progress.completedCount, 2);
  assert.equal(progress.progressPct, Math.round((2 / ESSENTIAL_LOADING_STEPS.length) * 100));
});
