/**
 * Client-side monotonic clock integrity & serialized economy session synchronization.
 *
 * Ensures legitimate operations (UI theme switches, PWA/game updates, page reloads,
 * service worker activation, background/foreground transitions, internet disconnects,
 * device sleep/wake, multi-tab handoffs) never race on `lastActiveTickMs` or send
 * unbounded stale active-time deltas, while protecting local timers against
 * mid-session OS clock manipulation until re-verified by the server.
 */

export const PERIODIC_SESSION_TICK_INTERVAL_MS = 25_000;
export const MAX_PENDING_ACTIVE_DELTA_SEC = 35;
export const SLEEP_RESUME_GAP_THRESHOLD_MS = 60_000;
export const CLOCK_FORWARD_JUMP_TOLERANCE_MS = 120_000;
export const CLOCK_BACKWARD_JUMP_TOLERANCE_MS = 15_000;

export type ClockIntegrityEvaluation =
  | { kind: 'normal'; wallDeltaMs: number; perfDeltaMs: number | null; isActiveClockJump: false }
  | { kind: 'sleep_or_resume_gap'; wallDeltaMs: number; perfDeltaMs: number | null; isActiveClockJump: false }
  | { kind: 'active_clock_jump'; wallDeltaMs: number; perfDeltaMs: number; jumpDeltaMs: number; isActiveClockJump: true };

export interface ClockAnchorSnapshot {
  lastWallMs: number;
  lastPerfMs: number | null;
  lastSafeServerMs: number;
  lastSafePerfMs: number | null;
  clockJumpFrozen: boolean;
}

export function createClockAnchorSnapshot(
  nowWallMs: number,
  nowPerfMs: number | null,
  serverOffsetMs: number,
): ClockAnchorSnapshot {
  return {
    lastWallMs: nowWallMs,
    lastPerfMs: nowPerfMs,
    lastSafeServerMs: nowWallMs + serverOffsetMs,
    lastSafePerfMs: nowPerfMs,
    clockJumpFrozen: false,
  };
}

export function evaluateLocalClockIntegrity(params: {
  nowWallMs: number;
  prevWallMs: number;
  nowPerfMs: number | null;
  prevPerfMs: number | null;
  wasHidden: boolean;
}): ClockIntegrityEvaluation {
  const { nowWallMs, prevWallMs, nowPerfMs, prevPerfMs, wasHidden } = params;
  const wallDeltaMs = prevWallMs > 0 ? nowWallMs - prevWallMs : 0;
  const perfDeltaMs =
    nowPerfMs !== null && prevPerfMs !== null && Number.isFinite(nowPerfMs) && Number.isFinite(prevPerfMs)
      ? nowPerfMs - prevPerfMs
      : null;

  if (prevWallMs > 0 && wallDeltaMs > SLEEP_RESUME_GAP_THRESHOLD_MS) {
    // When the interval keeps firing smoothly (< 10s monotonic elapsed) while the wall clock
    // suddenly jumped minutes/hours ahead while foregrounded, that indicates an active OS clock shift.
    if (
      !wasHidden &&
      perfDeltaMs !== null &&
      perfDeltaMs >= 0 &&
      perfDeltaMs <= 10_000 &&
      wallDeltaMs - perfDeltaMs > CLOCK_FORWARD_JUMP_TOLERANCE_MS
    ) {
      return {
        kind: 'active_clock_jump',
        wallDeltaMs,
        perfDeltaMs,
        jumpDeltaMs: wallDeltaMs - perfDeltaMs,
        isActiveClockJump: true,
      };
    }
    return { kind: 'sleep_or_resume_gap', wallDeltaMs, perfDeltaMs, isActiveClockJump: false };
  }

  if (
    !wasHidden &&
    prevWallMs > 0 &&
    perfDeltaMs !== null &&
    perfDeltaMs >= 0 &&
    perfDeltaMs <= 10_000 &&
    wallDeltaMs < -CLOCK_BACKWARD_JUMP_TOLERANCE_MS
  ) {
    return {
      kind: 'active_clock_jump',
      wallDeltaMs,
      perfDeltaMs,
      jumpDeltaMs: wallDeltaMs - perfDeltaMs,
      isActiveClockJump: true,
    };
  }

  return { kind: 'normal', wallDeltaMs, perfDeltaMs, isActiveClockJump: false };
}

export function advanceClockAndResolveNow(params: {
  anchor: ClockAnchorSnapshot;
  nowWallMs: number;
  nowPerfMs: number | null;
  serverOffsetMs: number;
  wasHidden: boolean;
}): { nextAnchor: ClockAnchorSnapshot; protectedNowMs: number; evaluation: ClockIntegrityEvaluation } {
  const { anchor, nowWallMs, nowPerfMs, serverOffsetMs, wasHidden } = params;
  const evaluation = evaluateLocalClockIntegrity({
    nowWallMs,
    prevWallMs: anchor.lastWallMs,
    nowPerfMs,
    prevPerfMs: anchor.lastPerfMs,
    wasHidden,
  });

  if (evaluation.kind === 'active_clock_jump') {
    const perfElapsed =
      nowPerfMs !== null && anchor.lastSafePerfMs !== null && Number.isFinite(nowPerfMs - anchor.lastSafePerfMs)
        ? Math.max(0, nowPerfMs - anchor.lastSafePerfMs)
        : 1_000;
    const protectedNowMs = Math.floor(anchor.lastSafeServerMs + perfElapsed);
    return {
      evaluation,
      protectedNowMs,
      nextAnchor: {
        ...anchor,
        lastWallMs: nowWallMs,
        lastPerfMs: nowPerfMs,
        clockJumpFrozen: true,
      },
    };
  }

  if (anchor.clockJumpFrozen) {
    const perfElapsed =
      nowPerfMs !== null && anchor.lastSafePerfMs !== null && Number.isFinite(nowPerfMs - anchor.lastSafePerfMs)
        ? Math.max(0, nowPerfMs - anchor.lastSafePerfMs)
        : 1_000;
    const protectedNowMs = Math.floor(anchor.lastSafeServerMs + perfElapsed);
    return {
      evaluation,
      protectedNowMs,
      nextAnchor: {
        ...anchor,
        lastWallMs: nowWallMs,
        lastPerfMs: nowPerfMs,
      },
    };
  }

  const protectedNowMs = Math.floor(nowWallMs + serverOffsetMs);
  return {
    evaluation,
    protectedNowMs,
    nextAnchor: {
      lastWallMs: nowWallMs,
      lastPerfMs: nowPerfMs,
      lastSafeServerMs: protectedNowMs,
      lastSafePerfMs: nowPerfMs,
      clockJumpFrozen: false,
    },
  };
}

export function computeActiveTickDeltaSec(params: {
  isMiningPaused: boolean;
  wallDeltaMs: number;
  wasSleepGap: boolean;
  isActiveClockJump: boolean;
}): number {
  if (params.isMiningPaused || params.wasSleepGap || params.isActiveClockJump) {
    return 0;
  }
  if (params.wallDeltaMs <= 0) {
    return 1;
  }
  if (params.wallDeltaMs > 10_000) {
    // Background throttling / suspension gap: never retroactively fabricate active mining seconds
    return 0;
  }
  return Math.max(1, Math.min(2, Math.round(params.wallDeltaMs / 1000)));
}

export function boundPendingActiveDeltaSec(params: {
  currentAccSec: number;
  lastServerSyncWallMs: number;
  nowWallMs: number;
  maxWindowSec?: number;
}): number {
  const maxWin = params.maxWindowSec ?? MAX_PENDING_ACTIVE_DELTA_SEC;
  const elapsedSec =
    params.lastServerSyncWallMs > 0
      ? Math.max(0, Math.floor((params.nowWallMs - params.lastServerSyncWallMs) / 1000) + 1)
      : maxWin;
  return Math.max(0, Math.min(maxWin, Math.min(Math.floor(params.currentAccSec), elapsedSec)));
}

/**
 * Serializes `syncEconomySessionTickOnline` and `claimOfflineEarningsOnline` for a given
 * `(uid, authSeq, sid)` session so offline claims, visibility flushes, PWA reload flushes,
 * and periodic 25s ticks NEVER interleave out of order or race on `economySession.lastActiveTickMs`.
 */
export class SessionSyncCoordinator {
  private uid: string | null = null;
  private authSeq = 0;
  private epoch = 0;
  private tickSeq = 0;
  private activeDeltaSecAcc = 0;
  private lastServerSyncWallMs = 0;
  private lastVerifiedServerMs = 0;
  private busy = false;
  private tail: Promise<void> = Promise.resolve();

  resetForSession(uid: string | null, authSeq: number, nowWallMs: number): void {
    this.uid = uid;
    this.authSeq = authSeq;
    this.epoch += 1;
    this.tickSeq = 0;
    this.activeDeltaSecAcc = 0;
    this.lastServerSyncWallMs = uid ? nowWallMs : 0;
    this.lastVerifiedServerMs = 0;
    this.busy = false;
  }

  getState() {
    return {
      uid: this.uid,
      authSeq: this.authSeq,
      epoch: this.epoch,
      tickSeq: this.tickSeq,
      activeDeltaSecAcc: this.activeDeltaSecAcc,
      lastServerSyncWallMs: this.lastServerSyncWallMs,
      lastVerifiedServerMs: this.lastVerifiedServerMs,
      busy: this.busy,
    };
  }

  isBusy(): boolean {
    return this.busy;
  }

  accumulateActiveSeconds(deltaSec: number, nowWallMs: number, isOnline: boolean): number {
    if (!Number.isFinite(deltaSec) || deltaSec <= 0) {
      return this.activeDeltaSecAcc;
    }
    if (this.lastServerSyncWallMs <= 0) {
      this.lastServerSyncWallMs = nowWallMs;
    }
    const maxCap = isOnline ? MAX_PENDING_ACTIVE_DELTA_SEC : 25;
    this.activeDeltaSecAcc = boundPendingActiveDeltaSec({
      currentAccSec: this.activeDeltaSecAcc + Math.floor(deltaSec),
      lastServerSyncWallMs: this.lastServerSyncWallMs,
      nowWallMs,
      maxWindowSec: maxCap,
    });
    return this.activeDeltaSecAcc;
  }

  resetPendingDeltaOnTransition(nowWallMs: number, invalidateInFlightTicks = false): void {
    this.activeDeltaSecAcc = 0;
    this.lastServerSyncWallMs = nowWallMs;
    if (invalidateInFlightTicks) {
      this.epoch += 1;
    }
  }

  noteServerTimeVerified(serverNowMs: number, nowWallMs: number): void {
    if (serverNowMs > 0 && Number.isFinite(serverNowMs)) {
      this.lastVerifiedServerMs = Math.floor(serverNowMs);
      if (this.lastServerSyncWallMs <= 0) {
        this.lastServerSyncWallMs = nowWallMs;
      }
    }
  }

  isDueForPeriodicTick(nowWallMs: number): boolean {
    if (this.busy) return false;
    if (this.lastServerSyncWallMs <= 0) return false;
    return nowWallMs - this.lastServerSyncWallMs >= PERIODIC_SESSION_TICK_INTERVAL_MS;
  }

  nextTickSeq(): number {
    this.tickSeq += 1;
    return this.tickSeq;
  }

  takeDeltaForPeriodicTick(nowWallMs: number): { deltaSec: number; tickSeq: number; epoch: number } {
    const deltaSec = boundPendingActiveDeltaSec({
      currentAccSec: this.activeDeltaSecAcc,
      lastServerSyncWallMs: this.lastServerSyncWallMs,
      nowWallMs,
    });
    this.activeDeltaSecAcc = 0;
    this.lastServerSyncWallMs = nowWallMs;
    this.tickSeq += 1;
    return {
      deltaSec,
      tickSeq: this.tickSeq,
      epoch: this.epoch,
    };
  }

  restoreDeltaAfterTransientFailure(failedDeltaSec: number, failedEpoch: number, nowWallMs: number): void {
    if (failedEpoch !== this.epoch) return;
    // Restore at most 25s so intermittent offline blips never queue an oversized >45s spike.
    this.activeDeltaSecAcc = Math.min(25, Math.max(0, Math.floor(failedDeltaSec)));
    this.lastServerSyncWallMs = Math.min(this.lastServerSyncWallMs || nowWallMs, nowWallMs);
  }

  enqueueSerialized<T>(
    expectedUid: string,
    expectedAuthSeq: number,
    task: (capturedEpoch: number) => Promise<T>,
  ): Promise<T | null> {
    if (!expectedUid || this.uid !== expectedUid || this.authSeq !== expectedAuthSeq) {
      return Promise.resolve(null);
    }
    const capturedEpoch = this.epoch;
    const run = this.tail.then(async () => {
      if (this.uid !== expectedUid || this.authSeq !== expectedAuthSeq || this.epoch !== capturedEpoch) {
        return null;
      }
      this.busy = true;
      try {
        return await task(capturedEpoch);
      } finally {
        this.busy = false;
      }
    });
    this.tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }
}
