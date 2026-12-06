import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyCitizenAction,
  canPerformCitizenAction,
  CITIZEN_COOLDOWN_MS,
  CITIZEN_DAY_LIMIT,
  CITIZEN_HALF_LIFE_MS,
  CITIZEN_WINDOW_LIMIT,
  computeCitizenEconomyModifiers,
  generateCitizenComments,
  getCitizenMilestoneOptions,
} from './citizenEconomy';
import {
  INACTIVITY_TIMEOUT_MS,
  InactivityController,
} from './inactivity';
import { computeEconomySnapshot, freshState } from './rules';

test('InactivityController ignores background polls, requires 2m idle, waits for durable save confirmation, and protects failed sessions', async () => {
  assert.equal(INACTIVITY_TIMEOUT_MS, 120_000);
  let clock = 1_000_000;
  let saveCalls = 0;
  let signOutCalls = 0;
  let shouldSaveSucceed = true;
  let holdNextSave = false;
  let holdSaveResolve: ((ok: boolean) => void) | null = null;

  const ctrl = new InactivityController({
    now: () => clock,
    saveDurably: () => {
      saveCalls += 1;
      if (holdNextSave) {
        holdNextSave = false;
        return new Promise((resolve) => {
          holdSaveResolve = (ok: boolean) => {
            holdSaveResolve = null;
            resolve({ ok, error: ok ? undefined : 'Network timeout' });
          };
        });
      }
      return Promise.resolve({
        ok: shouldSaveSucceed,
        error: shouldSaveSucceed ? undefined : 'Offline retry required',
      });
    },
    signOutAndReset: () => {
      signOutCalls += 1;
    },
  });

  // Periodic evaluateIdle polls before 2 minutes must NOT count as genuine activity
  clock += 60_000;
  assert.equal(await ctrl.evaluateIdle(), 'active');
  assert.equal(saveCalls, 0);
  assert.equal(signOutCalls, 0);

  // Crossing 120s idle triggers durable save, waits for confirmation, then signs out
  clock += 60_000;
  holdNextSave = true;
  const p1 = ctrl.evaluateIdle();
  // Concurrent evaluateIdle poll returns in_flight without triggering duplicate save
  assert.equal(await ctrl.evaluateIdle(), 'in_flight');
  assert.equal(saveCalls, 1);
  assert.equal(signOutCalls, 0);

  // Durable save fails -> session stays signed in (signOutCalls still 0) and enters save_failed
  holdSaveResolve!(false);
  assert.equal(await p1, 'save_failed');
  assert.equal(ctrl.getSnapshot().phase, 'save_failed');
  assert.equal(signOutCalls, 0);

  // Genuine user click resets error & clock
  ctrl.recordActivity(clock);
  assert.equal(ctrl.getSnapshot().phase, 'active');

  // After another full 2m idle with working network, save succeeds BEFORE signOutAndReset fires
  clock += INACTIVITY_TIMEOUT_MS;
  shouldSaveSucceed = true;
  assert.equal(await ctrl.evaluateIdle(), 'signed_out');
  assert.equal(saveCalls, 2);
  assert.equal(signOutCalls, 1);

  // Account switch resets controller cleanly
  ctrl.resetForSession(clock + 1000);
  assert.equal(ctrl.getSnapshot().phase, 'active');
});

test('Citizen Social Economy decays with 20m half-life, enforces cooldown/caps/dedupe, and stays bounded 0.90x-1.14x', () => {
  const now = 1_782_000_000_000;
  let state = freshState();
  state.b.farms = 6;
  state.b.solar_plants = 2;
  state.hap = 78;
  state.appr = 72;

  const snap = computeEconomySnapshot(state, { nowMs: now });
  const comments = generateCitizenComments(state, snap, now);
  const milestones = getCitizenMilestoneOptions(state, snap, now);
  assert.ok(comments.length >= 3);
  assert.ok(milestones.some((m) => m.eligible));

  // First endorsement succeeds with weight 1 and bounded cash tip
  const r1 = applyCitizenAction(state, 'endorse_comment', comments[0].id, now, {
    baseNetPerSec: snap.net,
    buildingCount: 8,
  });
  assert.equal(r1.ok, true);
  assert.equal(r1.appliedWeight, 1);
  state = r1.state;

  // Cooldown (12s) and duplicate target checks work
  assert.equal(canPerformCitizenAction(state, 'endorse_comment', comments[1].id, now + 5_000).ok, false);
  assert.equal(canPerformCitizenAction(state, 'endorse_comment', comments[0].id, now + CITIZEN_COOLDOWN_MS + 100).ok, false);

  // Diminishing returns across consecutive window actions & window cap (5 per 10m)
  let t = now;
  for (let i = 1; i < CITIZEN_WINDOW_LIMIT; i += 1) {
    t += CITIZEN_COOLDOWN_MS + 1000;
    const act = applyCitizenAction(state, 'endorse_comment', `c_${i}`, t, { baseNetPerSec: 50, buildingCount: 8 });
    assert.equal(act.ok, true);
    assert.ok(act.appliedWeight < 1);
    state = act.state;
  }
  const overWindow = canPerformCitizenAction(state, 'share_milestone', 'ms_infra_growth', t + CITIZEN_COOLDOWN_MS + 1000);
  assert.equal(overWindow.ok, false);
  assert.match(overWindow.reason || '', /10 minutes/i);

  // 20-minute half-life decay gently reduces stored sentiment bonuses
  const modNow = computeCitizenEconomyModifiers(state, t);
  const modHalf = computeCitizenEconomyModifiers(state, t + CITIZEN_HALF_LIFE_MS);
  assert.ok(modHalf.decayedConfidence < modNow.decayedConfidence);
  assert.ok(modNow.productivityMod >= 0.9 && modNow.productivityMod <= 1.14);
  assert.ok(modHalf.productivityMod >= 0.9 && modHalf.productivityMod <= 1.14);

  // Empty city (0 buildings) cannot farm citizen cash tips; daily cap stops at 20
  const emptyRes = applyCitizenAction(freshState(), 'endorse_comment', 'cit_clean_air', now, {
    baseNetPerSec: 100,
    buildingCount: 0,
  });
  assert.equal(emptyRes.ok, true);
  assert.equal(emptyRes.coinTip, 0);

  const dailyCapped = {
    ...state,
    citizen: {
      ...state.citizen!,
      sharesToday: CITIZEN_DAY_LIMIT,
      recentActionMs: [],
      lastActionMs: now - CITIZEN_COOLDOWN_MS - 1000,
    },
  };
  assert.equal(canPerformCitizenAction(dailyCapped, 'share_milestone', 'ms_civic_morale', t).ok, false);
});
