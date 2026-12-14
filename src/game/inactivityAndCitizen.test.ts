import assert from 'node:assert/strict';
import test from 'node:test';
import {
  INACTIVITY_TIMEOUT_MS,
  InactivityController,
} from './inactivity';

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
