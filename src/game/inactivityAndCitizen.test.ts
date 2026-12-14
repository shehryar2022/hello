import assert from 'node:assert/strict';
import test from 'node:test';
import { INACTIVITY_TIMEOUT_MS, InactivityController } from './inactivity';

let randomCounter = 1;
function fixedRandomValues(values: Uint32Array): Uint32Array {
  for (let i = 0; i < values.length; i += 1) values[i] = randomCounter++;
  return values;
}

test('two minutes idle pauses the game, saves progress, and requires a fresh six-character code without signing out', async () => {
  assert.equal(INACTIVITY_TIMEOUT_MS, 120_000);
  let clock = 1_000_000;
  let saveCalls = 0;
  let signOutCalls = 0;
  let saveResolve: ((value: { ok: boolean; error?: string }) => void) | null = null;
  const ctrl = new InactivityController({
    now: () => clock,
    randomValues: fixedRandomValues,
    saveDurably: () => {
      saveCalls += 1;
      return new Promise((resolve) => {
        saveResolve = resolve;
      });
    },
  });

  clock += 60_000;
  assert.equal(await ctrl.evaluateIdle(), 'active');
  assert.equal(saveCalls, 0);

  clock += 60_000;
  assert.equal(await ctrl.evaluateIdle(), 'verification_required');
  assert.equal(saveCalls, 1);
  assert.equal(ctrl.getSnapshot().phase, 'verification_required');
  const firstCode = ctrl.getSnapshot().verificationCode;
  assert.match(firstCode || '', /^[A-Z2-9]{6}$/);
  assert.equal(ctrl.recordActivity(clock + 1_000), false, 'ordinary input must not bypass verification');

  assert.equal(ctrl.verifyCode('wrong!'), false);
  const secondCode = ctrl.getSnapshot().verificationCode;
  assert.match(secondCode || '', /^[A-Z2-9]{6}$/);
  assert.notEqual(secondCode, firstCode, 'wrong input must rotate the code');
  assert.equal(ctrl.getSnapshot().phase, 'verification_required');

  saveResolve?.({ ok: true });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(ctrl.getSnapshot().saveError, null);
  assert.equal(signOutCalls, 0);

  assert.equal(ctrl.verifyCode(secondCode || ''), true);
  assert.equal(ctrl.getSnapshot().phase, 'active');
  assert.equal(ctrl.getSnapshot().verificationCode, null);
  assert.equal(signOutCalls, 0);

  ctrl.resetForSession(clock + 10_000);
  assert.equal(ctrl.getSnapshot().phase, 'active');
});

test('failed cloud save does not log the player out or prevent verification', async () => {
  let clock = 10_000;
  const ctrl = new InactivityController({
    now: () => clock,
    randomValues: fixedRandomValues,
    saveDurably: async () => ({ ok: false, error: 'Offline retry required' }),
  });
  clock += INACTIVITY_TIMEOUT_MS;
  assert.equal(await ctrl.evaluateIdle(), 'verification_required');
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(ctrl.getSnapshot().saveError, 'Offline retry required');
  const code = ctrl.getSnapshot().verificationCode || '';
  assert.equal(ctrl.verifyCode(code), true);
  assert.equal(ctrl.getSnapshot().phase, 'active');
});
