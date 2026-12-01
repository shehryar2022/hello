import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { AD_WEEKLY_DURATION_MS, DAILY_AD_LIMIT, getKarachiDayKey } from '../src/game/ads';
import { cleanSavePayload, freshState } from '../src/game/rules';
import {
  handleAdsStatus,
  handleAdsTxt,
  handleClaimAdMilestone,
  handleCreateAdSession,
  handleGetAdProgress,
  handleVerifyAdCallback,
  type AdsHandlerDeps,
} from './adsHandlers';
import type { DbAdapter, DbDocSnapshot, DbTx } from './firestoreClient';
import type { ApiRequest, ApiResponse } from './httpHelpers';

interface MockStore {
  docs: Map<string, Record<string, unknown>>;
}

function makeMockDb(store: MockStore): DbAdapter {
  const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
  const wrapSnap = (path: string): DbDocSnapshot => {
    const val = store.docs.get(path);
    return val ? { exists: true, data: clone(val) } : { exists: false };
  };

  return {
    async getDoc(docPath) {
      return wrapSnap(docPath);
    },
    async setDoc(docPath, data, opts) {
      if (opts?.requireMissing && store.docs.has(docPath)) {
        throw Object.assign(new Error('ALREADY_EXISTS'), { code: 'ALREADY_EXISTS' });
      }
      if (opts?.requireExists && !store.docs.has(docPath)) {
        throw Object.assign(new Error('NOT_FOUND'), { code: 'NOT_FOUND' });
      }
      store.docs.set(docPath, clone(data));
    },
    async updateDoc(docPath, fields) {
      const prev = store.docs.get(docPath);
      if (!prev) throw Object.assign(new Error('NOT_FOUND'), { code: 'NOT_FOUND' });
      store.docs.set(docPath, { ...prev, ...clone(fields) });
    },
    async deleteDoc(docPath) {
      store.docs.delete(docPath);
    },
    async queryCollection() {
      return [];
    },
    async deleteCollectionDocs() {},
    async runTransaction<T>(fn: (tx: DbTx) => Promise<T>): Promise<T> {
      const staged = new Map(store.docs);
      const pendingOps: Array<() => void> = [];
      const tx: DbTx = {
        async get(docPath) {
          const val = staged.get(docPath);
          return val ? { exists: true, data: clone(val) } : { exists: false };
        },
        set(docPath, data, opts) {
          pendingOps.push(() => {
            if (opts?.requireMissing && store.docs.has(docPath)) {
              throw Object.assign(new Error('ALREADY_EXISTS'), { code: 'ALREADY_EXISTS' });
            }
            if (opts?.requireExists && !store.docs.has(docPath)) {
              throw Object.assign(new Error('NOT_FOUND'), { code: 'NOT_FOUND' });
            }
            store.docs.set(docPath, clone(data));
          });
        },
        update(docPath, fields) {
          pendingOps.push(() => {
            const prev = store.docs.get(docPath);
            if (!prev) throw Object.assign(new Error('NOT_FOUND'), { code: 'NOT_FOUND' });
            store.docs.set(docPath, { ...prev, ...clone(fields) });
          });
        },
        delete(docPath) {
          pendingOps.push(() => {
            store.docs.delete(docPath);
          });
        },
      };
      const result = await fn(tx);
      for (const op of pendingOps) op();
      return result;
    },
  };
}

function seedPlayerStore(uid: string): MockStore {
  const s = freshState();
  s.buddyCoins = 2;
  s.gems = 15;
  const cleanedSave = cleanSavePayload(s);
  const docs = new Map<string, Record<string, unknown>>();
  docs.set(`saves/${uid}`, { save: cleanedSave });
  docs.set(`players/${uid}/private/wallet`, {
    cash: s.cash,
    gems: s.gems,
    buddyCoins: s.buddyCoins,
    stk: {},
    rev: 1,
    sid: 'test_sid',
    t: new Date().toISOString(),
  });
  docs.set(`players/${uid}`, {
    username: 'TestNation',
    usernameLower: 'testnation',
    countryCode: 'PK',
    countryName: 'Pakistan',
    gdp: 1000,
    cash: s.cash,
    gems: s.gems,
    level: 1,
    rank: 1,
    lastSeen: new Date().toISOString(),
  });
  return { docs };
}

function makeReqRes(params: {
  method?: string;
  url?: string;
  authHeader?: string;
  body?: unknown;
}): {
  req: ApiRequest;
  res: ApiResponse;
  out: () => { status: number; bodyText: string; json: Record<string, unknown> | null; headers: Record<string, string> };
} {
  let statusCode = 200;
  let bodyText = '';
  const respHeaders: Record<string, string> = {};
  const headers: Record<string, string> = { host: 'countryeconomysimulator.vercel.app' };
  if (params.authHeader) headers.authorization = params.authHeader;

  const req = {
    method: params.method || 'GET',
    url: params.url || '/api/ads/status',
    headers,
    body: params.body,
  } as unknown as ApiRequest & IncomingMessage;

  const res = {
    statusCode: 200,
    setHeader(k: string, v: string | number | readonly string[]) {
      respHeaders[k.toLowerCase()] = Array.isArray(v) ? v.join(', ') : String(v);
      return this;
    },
    getHeader(k: string) {
      return respHeaders[k.toLowerCase()];
    },
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(payload: unknown) {
      bodyText = JSON.stringify(payload);
    },
    send(chunk: string | Buffer) {
      bodyText = Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk || '');
    },
    end(chunk?: string | Buffer) {
      if (chunk !== undefined) {
        bodyText = Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
      }
    },
  } as unknown as ApiResponse & ServerResponse;

  return {
    req,
    res,
    out: () => {
      let json: Record<string, unknown> | null = null;
      try {
        json = bodyText ? (JSON.parse(bodyText) as Record<string, unknown>) : null;
      } catch {
        json = null;
      }
      return { status: statusCode, bodyText, json, headers: respHeaders };
    },
  };
}

test('ads.txt returns 404 when unconfigured, preserves static entries, and never duplicates publisher ID', async () => {
  const unconfigured = makeReqRes({ method: 'GET', url: '/ads.txt' });
  await handleAdsTxt(unconfigured.req, unconfigured.res, {
    env: {},
    readStaticAdsTxt: () => null,
  });
  assert.equal(unconfigured.out().status, 404);
  assert.doesNotMatch(unconfigured.out().bodyText, /pub-\d{10,}/);

  const configured = makeReqRes({ method: 'GET', url: '/ads.txt' });
  await handleAdsTxt(configured.req, configured.res, {
    env: { VITE_GOOGLE_ADSENSE_CLIENT: 'ca-pub-1701797351086956' },
    readStaticAdsTxt: () => 'google.com, pub-1701797351086956, DIRECT, f08c47fec0942fa0\n',
  });
  assert.equal(configured.out().status, 200);
  assert.equal(
    configured.out().bodyText,
    'google.com, pub-1701797351086956, DIRECT, f08c47fec0942fa0\n',
  );
});

test('global index.html and public/ads.txt include all three AdSense methods once without duplication', async () => {
  const indexHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
  const scriptTag =
    '<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-1701797351086956" crossorigin="anonymous"></script>';
  const metaTag = '<meta name="google-adsense-account" content="ca-pub-1701797351086956">';

  assert.equal(indexHtml.split(scriptTag).length - 1, 1);
  assert.equal(indexHtml.split(metaTag).length - 1, 1);

  const adsTxt = fs.readFileSync(path.resolve(process.cwd(), 'public/ads.txt'), 'utf8');
  assert.equal(
    adsTxt.trim(),
    'google.com, pub-1701797351086956, DIRECT, f08c47fec0942fa0',
  );

  const liveHandlerRes = makeReqRes({ method: 'GET', url: '/ads.txt' });
  await handleAdsTxt(liveHandlerRes.req, liveHandlerRes.res);
  assert.equal(liveHandlerRes.out().status, 200);
  assert.equal(
    liveHandlerRes.out().bodyText,
    'google.com, pub-1701797351086956, DIRECT, f08c47fec0942fa0\n',
  );
});

test('ads status, session creation, and verify callback strictly fail closed without cryptographic SSV verifier', async () => {
  const uid = 'player_fail_closed';
  const store = seedPlayerStore(uid);
  const deps: AdsHandlerDeps = {
    verifyAuth: async () => ({ uid, idToken: 'tok' }),
    createDb: () => makeMockDb(store),
    isAdminConfigured: () => true,
    env: {},
  };

  const statusCall = makeReqRes({ method: 'GET', url: '/api/ads/status' });
  await handleAdsStatus(statusCall.req, statusCall.res, deps);
  assert.equal(statusCall.out().status, 200);
  assert.equal(statusCall.out().json?.rewardVerificationOperational, false);
  assert.equal(statusCall.out().json?.adsReadyToServe, false);
  assert.equal(statusCall.out().json?.dailyLimit, 15);
  assert.equal(statusCall.out().json?.timezone, 'Asia/Karachi');

  const createCall = makeReqRes({
    method: 'POST',
    url: '/api/ads/create-session',
    authHeader: 'Bearer tok',
    body: {},
  });
  await handleCreateAdSession(createCall.req, createCall.res, deps);
  assert.equal(createCall.out().status, 503);
  assert.equal(createCall.out().json?.code, 'VERIFICATION_UNAVAILABLE');

  // Client-spoofed rewardedSlotGranted call cannot increment ad counts
  const spoofVerify = makeReqRes({
    method: 'POST',
    url: '/api/ads/verify',
    authHeader: 'Bearer tok',
    body: { event: 'rewardedSlotGranted', uid },
  });
  await handleVerifyAdCallback(spoofVerify.req, spoofVerify.res, deps);
  assert.equal(spoofVerify.out().status, 503);
  assert.equal(spoofVerify.out().json?.code, 'VERIFICATION_UNAVAILABLE');
  assert.equal(store.docs.has(`players/${uid}/private/adProgress`), false);
});

test('server-verified ad tracking enforces 15/day Asia/Karachi cap, resets at PKT midnight, and persists cumulative progress', async () => {
  const uid = 'player_daily_cap';
  const store = seedPlayerStore(uid);
  let clockMs = Date.UTC(2026, 5, 15, 18, 0, 0); // 23:00 PKT on 2026-06-15

  const mkDeps = (): AdsHandlerDeps => ({
    verifyAuth: async () => ({ uid, idToken: 'tok' }),
    createDb: () => makeMockDb(store),
    isAdminConfigured: () => true,
    nowFn: () => clockMs,
    env: {},
    ssvVerifier: async ({ body }) => ({
      verified: true,
      uid,
      sessionId: String(body.sessionId || ''),
      eventId: String(body.eventId || ''),
    }),
  });

  // Watch 15 verified ads on Day 1
  for (let i = 1; i <= DAILY_AD_LIMIT; i += 1) {
    const c = makeReqRes({ method: 'POST', authHeader: 'Bearer tok', body: {} });
    await handleCreateAdSession(c.req, c.res, mkDeps());
    assert.equal(c.out().status, 200);
    const sessionId = String(c.out().json?.sessionId);

    const v = makeReqRes({
      method: 'POST',
      body: { sessionId, eventId: `evt_day1_${i}` },
    });
    await handleVerifyAdCallback(v.req, v.res, mkDeps());
    assert.equal(v.out().status, 200);
    assert.equal(v.out().json?.todayVerifiedAds, i);
    assert.equal(v.out().json?.cumulativeVerifiedAds, i);
  }

  // 16th attempt on Day 1 is blocked with 429
  const c16 = makeReqRes({ method: 'POST', authHeader: 'Bearer tok', body: {} });
  await handleCreateAdSession(c16.req, c16.res, mkDeps());
  assert.equal(c16.out().status, 429);
  assert.equal(c16.out().json?.code, 'DAILY_AD_LIMIT_REACHED');

  // Advance clock past 00:00 Asia/Karachi (19:00:01 UTC -> 2026-06-16 PKT)
  clockMs = Date.UTC(2026, 5, 15, 19, 0, 1);
  assert.equal(getKarachiDayKey(clockMs), '2026-06-16');

  // Day 2 progress starts at 0 today while cumulative remains 15
  const progDay2 = makeReqRes({ method: 'GET', authHeader: 'Bearer tok' });
  await handleGetAdProgress(progDay2.req, progDay2.res, mkDeps());
  assert.equal(progDay2.out().status, 200);
  assert.equal(progDay2.out().json?.todayVerifiedAds, 0);
  assert.equal(progDay2.out().json?.remainingToday, 15);
  assert.equal(progDay2.out().json?.cumulativeVerifiedAds, 15);
});

test('milestone claiming verifies eligibility, requires Admin SDK, grants atomic rewards once, and supports idempotent txId replay', async () => {
  const uid = 'player_milestones';
  const store = seedPlayerStore(uid);
  const nowMs = Date.UTC(2026, 5, 15, 12, 0, 0);

  // Cumulative 10 ads Day 1 + 5 ads Day 2 = 15 verified ads
  store.docs.set(`players/${uid}/private/adProgress`, {
    uid,
    cumulativeVerifiedAds: 15,
  });

  const depsNoAdmin: AdsHandlerDeps = {
    verifyAuth: async () => ({ uid, idToken: 'tok' }),
    createDb: () => makeMockDb(store),
    isAdminConfigured: () => false,
    nowFn: () => nowMs,
  };
  const blockedNoAdmin = makeReqRes({
    method: 'POST',
    authHeader: 'Bearer tok',
    body: { milestoneId: 'buddy_5', txId: 'tx_ad_111111' },
  });
  await handleClaimAdMilestone(blockedNoAdmin.req, blockedNoAdmin.res, depsNoAdmin);
  assert.equal(blockedNoAdmin.out().status, 503);
  assert.equal(blockedNoAdmin.out().json?.code, 'ADMIN_NOT_CONFIGURED');

  const deps: AdsHandlerDeps = {
    verifyAuth: async () => ({ uid, idToken: 'tok' }),
    createDb: () => makeMockDb(store),
    isAdminConfigured: () => true,
    nowFn: () => nowMs,
  };

  // Claim 5-ad milestone -> +5 Buddy Coins
  const claim5 = makeReqRes({
    method: 'POST',
    authHeader: 'Bearer tok',
    body: { milestoneId: 'buddy_5', txId: 'tx_ad_buddy_01' },
  });
  await handleClaimAdMilestone(claim5.req, claim5.res, deps);
  assert.equal(claim5.out().status, 200);
  assert.equal(claim5.out().json?.buddyCoinsAdded, 5);
  assert.equal(claim5.out().json?.nextBuddyCoins, 7);

  // Re-claiming buddy_5 with a different txId is rejected
  const dup5 = makeReqRes({
    method: 'POST',
    authHeader: 'Bearer tok',
    body: { milestoneId: 'buddy_5', txId: 'tx_ad_buddy_02' },
  });
  await handleClaimAdMilestone(dup5.req, dup5.res, deps);
  assert.equal(dup5.out().status, 409);
  assert.equal(dup5.out().json?.code, 'AD_MILESTONE_ALREADY_CLAIMED');

  // Claim 8-ad milestone -> +50 Diamonds
  const claim8 = makeReqRes({
    method: 'POST',
    authHeader: 'Bearer tok',
    body: { milestoneId: 'diamonds_8', txId: 'tx_ad_gems_01' },
  });
  await handleClaimAdMilestone(claim8.req, claim8.res, deps);
  assert.equal(claim8.out().status, 200);
  assert.equal(claim8.out().json?.diamondsAdded, 50);
  assert.equal(claim8.out().json?.nextGems, 65);

  // Claim 15-ad milestone -> Weekly Mega Queue (q_7d) for 0 cost
  const claim15 = makeReqRes({
    method: 'POST',
    authHeader: 'Bearer tok',
    body: { milestoneId: 'weekly_sub_15', choice: 'q_7d', txId: 'tx_ad_sub_01' },
  });
  await handleClaimAdMilestone(claim15.req, claim15.res, deps);
  assert.equal(claim15.out().status, 200);
  assert.equal(claim15.out().json?.nextGems, 65);
  assert.equal(claim15.out().json?.nextBuddyCoins, 7);
  const queueSub = claim15.out().json?.nextQueueSub as { tier: string; exp: number; slotsBonus: number };
  assert.equal(queueSub.tier, 'q_7d');
  assert.equal(queueSub.slotsBonus, 15);
  assert.equal(queueSub.exp, nowMs + AD_WEEKLY_DURATION_MS);

  // Cannot claim the other subscription after claiming weekly_sub_15
  const claimOtherSub = makeReqRes({
    method: 'POST',
    authHeader: 'Bearer tok',
    body: { milestoneId: 'weekly_sub_15', choice: 'monthly', txId: 'tx_ad_sub_02' },
  });
  await handleClaimAdMilestone(claimOtherSub.req, claimOtherSub.res, deps);
  assert.equal(claimOtherSub.out().status, 409);

  // Idempotent replay with original txId succeeds safely without re-granting
  const replay15 = makeReqRes({
    method: 'POST',
    authHeader: 'Bearer tok',
    body: { milestoneId: 'weekly_sub_15', choice: 'q_7d', txId: 'tx_ad_sub_01' },
  });
  await handleClaimAdMilestone(replay15.req, replay15.res, deps);
  assert.equal(replay15.out().status, 200);
  assert.equal(replay15.out().json?.idempotentReplay, true);
});
