import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceClockAndResolveNow,
  boundPendingActiveDeltaSec,
  computeActiveTickDeltaSec,
  createClockAnchorSnapshot,
  SessionSyncCoordinator,
} from './sessionSync';
import { applySelectTheme, freshState, tickConstructionQueue, applyStartBuildingConstruction } from './rules';
import { applyCollectTax } from './rules';
import type { GameThemeId } from './types';

test('SessionSyncCoordinator serializes ticks and offline claims strictly in order and isolates sessions', async () => {
  const coord = new SessionSyncCoordinator();
  const baseMs = 1_785_000_000_000;
  coord.resetForSession('u_1', 1, baseMs);

  const order: string[] = [];
  let releaseFirst!: () => void;
  const firstGate = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });

  const p1 = coord.enqueueSerialized('u_1', 1, async () => {
    order.push('offline_claim:start');
    await firstGate;
    order.push('offline_claim:end');
    return 'claimed';
  });
  const p2 = coord.enqueueSerialized('u_1', 1, async () => {
    order.push('session_tick:start');
    order.push('session_tick:end');
    return 'ticked';
  });

  await Promise.resolve();
  assert.deepEqual(order, ['offline_claim:start']);
  releaseFirst();
  assert.equal(await p1, 'claimed');
  assert.equal(await p2, 'ticked');
  assert.deepEqual(order, [
    'offline_claim:start',
    'offline_claim:end',
    'session_tick:start',
    'session_tick:end',
  ]);

  // Account switch or session reset cleanly drops stale work from old uid/authSeq
  coord.resetForSession('u_2', 2, baseMs + 5_000);
  const stale = await coord.enqueueSerialized('u_1', 1, async () => 'stale');
  assert.equal(stale, null);
});

test('SessionSyncCoordinator bounds accumulated active seconds offline and across transient failures', () => {
  const coord = new SessionSyncCoordinator();
  const t0 = 1_785_000_000_000;
  coord.resetForSession('u_off', 1, t0);

  // Even after 120 loop ticks while offline, accumulated active seconds never exceed 25s offline cap
  for (let i = 1; i <= 120; i += 1) {
    coord.accumulateActiveSeconds(1, t0 + i * 1_000, false);
  }
  assert.ok(coord.getState().activeDeltaSecAcc <= 25);

  // Transitioning (reconnect, visibility bounce, PWA update) resets delta & invalidates stale ticks
  const prevEpoch = coord.getState().epoch;
  coord.resetPendingDeltaOnTransition(t0 + 121_000, true);
  assert.equal(coord.getState().activeDeltaSecAcc, 0);
  assert.ok(coord.getState().epoch > prevEpoch);

  // Transient network failure restores <= 25s only if epoch is unchanged
  const onlineTime = t0 + 147_000;
  for (let i = 1; i <= 25; i += 1) {
    coord.accumulateActiveSeconds(1, t0 + 121_000 + i * 1_000, true);
  }
  assert.equal(coord.isDueForPeriodicTick(onlineTime), true);
  const reserved = coord.takeDeltaForPeriodicTick(onlineTime);
  assert.equal(reserved.deltaSec, 25);
  assert.equal(reserved.tickSeq, 1);
  coord.restoreDeltaAfterTransientFailure(reserved.deltaSec, reserved.epoch, onlineTime + 1_000);
  assert.equal(coord.getState().activeDeltaSecAcc, 25);

  // If a sleep claim/reload bumped epoch in the meantime, old failure restore does nothing
  coord.resetPendingDeltaOnTransition(onlineTime + 2_000, true);
  coord.restoreDeltaAfterTransientFailure(reserved.deltaSec, reserved.epoch, onlineTime + 2_000);
  assert.equal(coord.getState().activeDeltaSecAcc, 0);
});

test('advanceClockAndResolveNow allows legitimate sleep resume while freezing mid-session forward clock shifts', () => {
  const t0 = 1_785_000_000_000;
  let anchor = createClockAnchorSnapshot(t0, 1_000, 0);

  // 1. Legitimate 10-minute device sleep / background resume -> recognized as sleep_or_resume_gap (not active clock jump)
  const sleepStep = advanceClockAndResolveNow({
    anchor,
    nowWallMs: t0 + 600_000,
    nowPerfMs: 2_000,
    serverOffsetMs: 0,
    wasHidden: true,
  });
  assert.equal(sleepStep.evaluation.kind, 'sleep_or_resume_gap');
  assert.equal(sleepStep.evaluation.isActiveClockJump, false);
  assert.equal(sleepStep.protectedNowMs, t0 + 600_000);
  assert.equal(
    computeActiveTickDeltaSec({
      isMiningPaused: false,
      wallDeltaMs: sleepStep.evaluation.wallDeltaMs,
      wasSleepGap: true,
      isActiveClockJump: false,
    }),
    0,
  );

  // 2. Active-tab forward OS clock jump (+1 hour in 1s of monotonic perf time) is frozen on client queues
  anchor = createClockAnchorSnapshot(t0, 1_000, 0);
  const cheatStep = advanceClockAndResolveNow({
    anchor,
    nowWallMs: t0 + 3_600_000,
    nowPerfMs: 2_000,
    serverOffsetMs: 0,
    wasHidden: false,
  });
  assert.equal(cheatStep.evaluation.kind, 'active_clock_jump');
  assert.equal(cheatStep.evaluation.isActiveClockJump, true);
  assert.equal(cheatStep.nextAnchor.clockJumpFrozen, true);
  // Queue clock stays anchored near t0 + 1s instead of jumping +1h!
  assert.equal(cheatStep.protectedNowMs, t0 + 1_000);

  // Verify a 12-second building construction queue does NOT prematurely finish under a frozen OS clock jump
  const gs = freshState();
  gs.cash = 1_000_000;
  gs.b.farms = 5;
  const started = applyStartBuildingConstruction(gs, 'greenhouses', 1, t0);
  assert.equal(started.ok, true);
  assert.equal(started.instant, false);
  const tickedUnderCheat = tickConstructionQueue(started.state, cheatStep.protectedNowMs);
  assert.equal(tickedUnderCheat.completed.length, 0);
});

test('boundPendingActiveDeltaSec caps elapsed wall window cleanly', () => {
  const t0 = 1_785_000_000_000;
  assert.equal(
    boundPendingActiveDeltaSec({
      currentAccSec: 95,
      lastServerSyncWallMs: t0,
      nowWallMs: t0 + 12_000,
    }),
    13,
  );
  assert.equal(
    boundPendingActiveDeltaSec({
      currentAccSec: 95,
      lastServerSyncWallMs: t0,
      nowWallMs: t0 + 120_000,
    }),
    35,
  );
});

test('Switching across all six flagship UI themes never alters production, tax, or offline timestamps', () => {
  const nowMs = 1_785_000_000_000;
  const sixFlagshipThemes: GameThemeId[] = [
    'liquid_glass',
    'claymorphism',
    'futuristic_neon',
    'fintech_pro',
    'aurora_glass',
    'neumorphism',
  ];

  let s = freshState();
  s.cash = 5_000_000;
  s.taxPool = 12_500;
  s.t = nowMs - 12_000;
  s.offClaimT = nowMs - 600_000;
  s.taxColT = nowMs - 180_000;
  s.cos = sixFlagshipThemes.map((id) => `theme_${id}`);

  for (let i = 0; i < 12; i += 1) {
    const themeId = sixFlagshipThemes[i % sixFlagshipThemes.length];
    const res = applySelectTheme(s, themeId, nowMs + i * 500);
    assert.equal(res.ok, true);
    s = res.state;
  }

  assert.equal(s.t, nowMs - 12_000);
  assert.equal(s.offClaimT, nowMs - 600_000);
  assert.equal(s.taxColT, nowMs - 180_000);
  assert.equal(s.taxPool, 12_500);
  assert.equal(s.theme, 'neumorphism');

  // Tax collection still behaves identically after rapid theme switching
  const collected = applyCollectTax(s, 0, nowMs + 6_000, () => 0.99);
  assert.equal(collected.ok, true);
  assert.equal(collected.state.taxPool, 0);
});
