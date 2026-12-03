import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AdsRequestCoordinator,
  isNonRetryableAdsStatus,
  isTransientAdsFailure,
  shouldAutoCheckRestrictionUnlock,
  type RestrictionUnlockSchedulerState,
} from './adsSync';

test('AdsRequestCoordinator deduplicates concurrent identical fetches into 1 network flight', async () => {
  const coord = new AdsRequestCoordinator();
  let calls = 0;

  const p1 = coord.run({
    key: 'ads-progress:u1',
    execute: async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 15));
      return { ok: true, status: 200, data: { todayVerifiedAds: 2 } };
    },
  });

  const p2 = coord.run({
    key: 'ads-progress:u1',
    execute: async () => {
      calls += 1;
      return { ok: true, status: 200, data: { todayVerifiedAds: 2 } };
    },
  });

  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(calls, 1);
  assert.equal(r1.ok, true);
  assert.equal(r2.ok, true);
  assert.deepEqual(r1.data, { todayVerifiedAds: 2 });
  assert.deepEqual(r2.data, { todayVerifiedAds: 2 });
});

test('AdsRequestCoordinator caller abort does not break concurrent joined caller', async () => {
  const coord = new AdsRequestCoordinator();
  let calls = 0;
  const ac1 = new AbortController();
  const ac2 = new AbortController();

  const p1 = coord.run({
    key: 'ai-state:u1',
    signal: ac1.signal,
    execute: async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 20));
      return { ok: true, status: 200, data: { videos: ['a'] } };
    },
  });

  const p2 = coord.run({
    key: 'ai-state:u1',
    signal: ac2.signal,
    execute: async () => {
      calls += 1;
      return { ok: true, status: 200, data: { videos: ['a'] } };
    },
  });

  // Simulates React StrictMode first-mount cleanup aborting before network finishes
  ac1.abort();

  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(calls, 1);
  assert.equal(r1.aborted, true);
  assert.equal(r2.ok, true);
  assert.deepEqual(r2.data, { videos: ['a'] });
});

test('AdsRequestCoordinator never auto-retries HTTP 401 or 403 and enforces passive error cooldown', async () => {
  const coord = new AdsRequestCoordinator();
  let now = 10_000;
  let calls401 = 0;
  let calls403 = 0;

  assert.equal(isNonRetryableAdsStatus(401, 'UNAUTHENTICATED'), true);
  assert.equal(isNonRetryableAdsStatus(403, 'FIRESTORE_PERMISSION_DENIED'), true);
  assert.equal(isTransientAdsFailure(401, 'UNAUTHENTICATED'), false);
  assert.equal(isTransientAdsFailure(403, 'FIRESTORE_PERMISSION_DENIED'), false);
  assert.equal(isTransientAdsFailure(503, 'ADMIN_NOT_CONFIGURED'), false);
  assert.equal(isTransientAdsFailure(500, 'HTTP_500'), true);
  assert.equal(isTransientAdsFailure(undefined, 'NETWORK_ERROR'), true);

  const res401 = await coord.run({
    key: 'ads-progress:u1',
    nowFn: () => now,
    errorCooldownMs: 12_000,
    maxTransientRetries: 2,
    sleepFn: async () => {},
    execute: async () => {
      calls401 += 1;
      return { ok: false, status: 401, code: 'UNAUTHENTICATED', error: 'Unauthorized' };
    },
  });
  assert.equal(calls401, 1);
  assert.equal(res401.ok, false);
  assert.equal(res401.status, 401);

  const res403First = await coord.run({
    key: 'ai-state:u1',
    nowFn: () => now,
    errorCooldownMs: 12_000,
    maxTransientRetries: 2,
    sleepFn: async () => {},
    execute: async () => {
      calls403 += 1;
      return { ok: false, status: 403, code: 'FIRESTORE_PERMISSION_DENIED', error: 'Forbidden' };
    },
  });
  assert.equal(calls403, 1);
  assert.equal(res403First.status, 403);

  // Passive re-mount within cooldown returns cached error without hitting network
  now += 3_000;
  const res403Cooldown = await coord.run({
    key: 'ai-state:u1',
    nowFn: () => now,
    errorCooldownMs: 12_000,
    maxTransientRetries: 2,
    sleepFn: async () => {},
    execute: async () => {
      calls403 += 1;
      return { ok: false, status: 403, code: 'FIRESTORE_PERMISSION_DENIED', error: 'Forbidden' };
    },
  });
  assert.equal(calls403, 1);
  assert.equal(res403Cooldown.status, 403);

  // Explicit user retry (force: true) bypasses passive cooldown cleanly
  const res403Forced = await coord.run({
    key: 'ai-state:u1',
    force: true,
    nowFn: () => now,
    errorCooldownMs: 12_000,
    maxTransientRetries: 2,
    sleepFn: async () => {},
    execute: async () => {
      calls403 += 1;
      return { ok: true, status: 200, data: { videos: [] } };
    },
  });
  assert.equal(calls403, 2);
  assert.equal(res403Forced.ok, true);
});

test('AdsRequestCoordinator applies capped exponential backoff ONLY on transient 5xx / network failures', async () => {
  const coord = new AdsRequestCoordinator();
  const delays: number[] = [];
  let calls = 0;

  const res = await coord.run({
    key: 'ads-progress:u2',
    maxTransientRetries: 2,
    retryBaseDelayMs: 500,
    retryMaxDelayMs: 2_000,
    sleepFn: async (ms) => {
      delays.push(ms);
    },
    execute: async () => {
      calls += 1;
      if (calls < 3) {
        return { ok: false, status: 500, code: 'HTTP_500', error: 'Server error' };
      }
      return { ok: true, status: 200, data: { todayVerifiedAds: 4 } };
    },
  });

  assert.equal(calls, 3);
  assert.deepEqual(delays, [500, 1_000]);
  assert.equal(res.ok, true);
  assert.deepEqual(res.data, { todayVerifiedAds: 4 });
});

test('shouldAutoCheckRestrictionUnlock allows at most 1 auto-unlock check per restriction window', () => {
  const initial: RestrictionUnlockSchedulerState = {
    checkedForUntilMs: null,
    inFlight: false,
    attempts: 0,
  };

  assert.equal(
    shouldAutoCheckRestrictionUnlock({ expired: false, restrictedUntilMs: 5000, state: initial }),
    false,
  );
  assert.equal(
    shouldAutoCheckRestrictionUnlock({ expired: true, restrictedUntilMs: 5000, state: initial }),
    true,
  );

  // Subsequent 1s ticks after attempt completes must NOT re-trigger auto-unlock check
  const afterAttempt: RestrictionUnlockSchedulerState = {
    checkedForUntilMs: 5000,
    inFlight: false,
    attempts: 1,
  };
  assert.equal(
    shouldAutoCheckRestrictionUnlock({ expired: true, restrictedUntilMs: 5000, state: afterAttempt }),
    false,
  );

  // A new restriction window resets allowance to 1 check
  assert.equal(
    shouldAutoCheckRestrictionUnlock({ expired: true, restrictedUntilMs: 9000, state: afterAttempt }),
    true,
  );
});
