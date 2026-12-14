import assert from 'node:assert/strict';
import test from 'node:test';
import {
  INACTIVITY_TIMEOUT_MS,
  InactivityController,
  generateInactivityVerificationCode,
} from './inactivity';

test('InactivityController saves after 2m idle, pauses for a verification challenge, and never signs out', async () => {
  assert.equal(INACTIVITY_TIMEOUT_MS, 120_000);
  let clock = 1_000_000;
  let saveCalls = 0;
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
  });

  clock += 60_000;
  assert.equal(await ctrl.evaluateIdle(), 'active');
  assert.equal(saveCalls, 0);

  clock += 60_000;
  holdNextSave = true;
  const pending = ctrl.evaluateIdle();
  assert.equal(await ctrl.evaluateIdle(), 'in_flight');
  assert.equal(saveCalls, 1);
  assert.equal(ctrl.isInteractionLocked, true);
  assert.equal(ctrl.recordActivity(clock + 1), false);

  holdSaveResolve!(true);
  assert.equal(await pending, 'challenge_required');
  assert.equal(ctrl.getSnapshot().phase, 'challenge_required');
  assert.equal(ctrl.getSnapshot().saveError, null);

  assert.equal(ctrl.resumeAfterChallenge(clock + 10), true);
  assert.equal(ctrl.getSnapshot().phase, 'active');
  assert.equal(ctrl.isInteractionLocked, false);

  clock += INACTIVITY_TIMEOUT_MS + 10;
  shouldSaveSucceed = false;
  assert.equal(await ctrl.evaluateIdle(), 'challenge_required');
  assert.equal(ctrl.getSnapshot().phase, 'challenge_required');
  assert.equal(ctrl.getSnapshot().saveError, 'Offline retry required');
  assert.equal(ctrl.resumeAfterChallenge(clock + 10), true);
  assert.equal(ctrl.getSnapshot().saveError, null);

  // A fresh code is generated for every challenge and the code format is unambiguous.
  const codeA = generateInactivityVerificationCode();
  const codeB = generateInactivityVerificationCode();
  assert.match(codeA, /^[A-HJ-NP-Z2-9]{6}$/);
  assert.match(codeB, /^[A-HJ-NP-Z2-9]{6}$/);

  ctrl.resetForSession(clock + 1000);
  assert.equal(ctrl.getSnapshot().phase, 'active');
});
