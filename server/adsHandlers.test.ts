import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { AD_WEEKLY_DURATION_MS, DAILY_AD_LIMIT, getKarachiDayKey } from '../src/game/ads';
import { cleanSavePayload, freshState } from '../src/game/rules';
import {
  handleAdsStatus,
  handleClaimAdMilestone,
  handleGetAdProgress,
  type AdsHandlerDeps,
} from './adsHandlers';
import type { DbAdapter, DbDocSnapshot, DbTx } from './firestoreClient';
import type { ApiRequest, ApiResponse } from './httpHelpers';

interface MockStore {
  docs: Map<string, Record<string, unknown>>;
}

function makeMockDb(store: MockStore): DbAdapter {
  const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
  const wrapSnap = (docPath: string): DbDocSnapshot => {
    const val = store.docs.get(docPath);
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

test('Google AdSense, GAM, GPT Web, and ads.txt artifacts are completely removed from entry & config files', () => {
  const indexHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
  assert.doesNotMatch(indexHtml, /adsbygoogle\.js/i);
  assert.doesNotMatch(indexHtml, /google-adsense-account/i);
  assert.doesNotMatch(indexHtml, /ca-pub-\d+/i);

  assert.equal(fs.existsSync(path.resolve(process.cwd(), 'public/ads.txt')), false);
  assert.equal(fs.existsSync(path.resolve(process.cwd(), 'src/ads/adsenseLoader.ts')), false);
  assert.equal(fs.existsSync(path.resolve(process.cwd(), 'src/ads/gptRewardedClient.ts')), false);

  const mainTsx = fs.readFileSync(path.resolve(process.cwd(), 'src/main.tsx'), 'utf8');
  assert.doesNotMatch(mainTsx, /adsense|ensureAdSenseInitialized/i);
});

test('ads status reports CETY AI promo configuration with 5/day limit and 50/day global pool', async () => {
  const call = makeReqRes({ method: 'GET', url: '/api/ads/status' });
  await handleAdsStatus(call.req, call.res, {
    isAdminConfigured: () => true,
    env: {},
  });
  const res = call.out();
  assert.equal(res.status, 200);
  assert.equal(res.json?.ok, true);
  assert.equal(res.json?.aiPromoOperational, true);
  assert.equal(res.json?.dailyLimit, 5);
  assert.equal(res.json?.globalDailyLimit, 50);
  assert.equal(res.json?.timezone, 'Asia/Karachi');
  assert.equal(res.json?.freePlanOnly, true);
  assert.equal(res.json?.adsenseConfigured, undefined);
  assert.equal(res.json?.gamConfigured, undefined);
});

test('handleGetAdProgress reconciles legacy adDaily + aiAdDaily idempotently, resets daily at PKT midnight, and never throws 500 on transient reads', async () => {
  const uid = 'player_reconcile';
  const store = seedPlayerStore(uid);
  let clockMs = Date.UTC(2026, 5, 15, 18, 30, 0); // 23:30 PKT on 2026-06-15
  const day1 = getKarachiDayKey(clockMs);

  // Simulate player having 3 legacy completions and 4 AI promo completions + 7 cumulative
  store.docs.set(`players/${uid}/adDaily/${day1}`, { verifiedCount: 3 });
  store.docs.set(`players/${uid}/aiAdDaily/${day1}`, { completedCount: 4 });
  store.docs.set(`players/${uid}/private/adProgress`, {
    uid,
    cumulativeVerifiedAds: 7,
    aiCompletedAds: 4,
  });

  const deps: AdsHandlerDeps = {
    verifyAuth: async () => ({ uid, idToken: 'tok' }),
    createDb: () => makeMockDb(store),
    isAdminConfigured: () => true,
    nowFn: () => clockMs,
  };

  const prog1 = makeReqRes({ method: 'GET', authHeader: 'Bearer tok' });
  await handleGetAdProgress(prog1.req, prog1.res, deps);
  assert.equal(prog1.out().status, 200);
  assert.equal(prog1.out().json?.todayVerifiedAds, 4); // max(3, 4), NOT 3+4
  assert.equal(prog1.out().json?.dailyLimit, DAILY_AD_LIMIT);
  assert.equal(prog1.out().json?.remainingToday, 1);
  assert.equal(prog1.out().json?.cumulativeVerifiedAds, 7);

  // Advance past PKT midnight -> today resets to 0/5 while cumulative stays 7
  clockMs = Date.UTC(2026, 5, 15, 19, 0, 5); // 2026-06-16 00:00:05 PKT
  const prog2 = makeReqRes({ method: 'GET', authHeader: 'Bearer tok' });
  await handleGetAdProgress(prog2.req, prog2.res, deps);
  assert.equal(prog2.out().status, 200);
  assert.equal(prog2.out().json?.karachiDayKey, '2026-06-16');
  assert.equal(prog2.out().json?.todayVerifiedAds, 0);
  assert.equal(prog2.out().json?.remainingToday, 5);
  assert.equal(prog2.out().json?.cumulativeVerifiedAds, 7);

  // Missing optional progress docs return HTTP 200 safely with zero progress (not 500)
  const missingUid = 'player_brand_new';
  const progMissing = makeReqRes({ method: 'GET', authHeader: 'Bearer tok' });
  await handleGetAdProgress(progMissing.req, progMissing.res, {
    ...deps,
    verifyAuth: async () => ({ uid: missingUid, idToken: 'tok' }),
  });
  assert.equal(progMissing.out().status, 200);
  assert.equal(progMissing.out().json?.ok, true);
  assert.equal(progMissing.out().json?.todayVerifiedAds, 0);
  assert.equal(progMissing.out().json?.cumulativeVerifiedAds, 0);

  // Genuine DB / network failure must NOT return fake 0/5 HTTP 200 progress
  const flakyDb: DbAdapter = {
    ...makeMockDb(store),
    async getDoc() {
      throw new Error('Transient network reset');
    },
  };
  const progFlaky = makeReqRes({ method: 'GET', authHeader: 'Bearer tok' });
  await handleGetAdProgress(progFlaky.req, progFlaky.res, {
    ...deps,
    createDb: () => flakyDb,
  });
  assert.equal(progFlaky.out().status, 503);
  assert.equal(progFlaky.out().json?.ok, false);

  // Expired / rejected Firestore token must map to 401 UNAUTHENTICATED
  const unauthDb: DbAdapter = {
    ...makeMockDb(store),
    async getDoc() {
      throw Object.assign(new Error('UNAUTHENTICATED: Request had invalid authentication credentials.'), {
        code: 16,
        httpStatus: 401,
      });
    },
  };
  const progUnauth = makeReqRes({ method: 'GET', authHeader: 'Bearer tok' });
  await handleGetAdProgress(progUnauth.req, progUnauth.res, {
    ...deps,
    createDb: () => unauthDb,
  });
  assert.equal(progUnauth.out().status, 401);
  assert.equal(progUnauth.out().json?.ok, false);

  // Missing Authorization header must return 401 UNAUTHENTICATED
  const progMissingHdr = makeReqRes({ method: 'GET' });
  await handleGetAdProgress(progMissingHdr.req, progMissingHdr.res, {
    ...deps,
    verifyAuth: async () => null,
  });
  assert.equal(progMissingHdr.out().status, 401);
  assert.equal(progMissingHdr.out().json?.code, 'UNAUTHENTICATED');

  // Firestore permission denied must map cleanly to 403 FIRESTORE_PERMISSION_DENIED
  const permDeniedDb: DbAdapter = {
    ...makeMockDb(store),
    async getDoc() {
      throw Object.assign(new Error('PERMISSION_DENIED: Missing or insufficient permissions.'), {
        code: 'PERMISSION_DENIED',
        httpStatus: 403,
      });
    },
  };
  const progDenied = makeReqRes({ method: 'GET', authHeader: 'Bearer tok' });
  await handleGetAdProgress(progDenied.req, progDenied.res, {
    ...deps,
    createDb: () => permDeniedDb,
  });
  assert.equal(progDenied.out().status, 403);
  assert.equal(progDenied.out().json?.code, 'FIRESTORE_PERMISSION_DENIED');
  assert.equal(progDenied.out().json?.ok, false);
});

test('milestone claiming works at 5/5 daily cap, grants atomic rewards once, and supports idempotent txId replay', async () => {
  const uid = 'player_milestones';
  const store = seedPlayerStore(uid);
  const nowMs = Date.UTC(2026, 5, 15, 12, 0, 0);
  const dayKey = getKarachiDayKey(nowMs);

  // Player reached daily limit 5/5 today and has 15 cumulative completions
  store.docs.set(`players/${uid}/aiAdDaily/${dayKey}`, { completedCount: DAILY_AD_LIMIT });
  store.docs.set(`players/${uid}/private/adProgress`, {
    uid,
    cumulativeVerifiedAds: 15,
    aiCompletedAds: 15,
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

  // Claim 5-video milestone -> +5 Buddy Coins (even though daily count is 5/5!)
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

  // Claim 8-video milestone -> +50 Diamonds
  const claim8 = makeReqRes({
    method: 'POST',
    authHeader: 'Bearer tok',
    body: { milestoneId: 'diamonds_8', txId: 'tx_ad_gems_01' },
  });
  await handleClaimAdMilestone(claim8.req, claim8.res, deps);
  assert.equal(claim8.out().status, 200);
  assert.equal(claim8.out().json?.diamondsAdded, 50);
  assert.equal(claim8.out().json?.nextGems, 65);

  // Claim 15-video milestone -> Weekly Mega Queue (q_7d) for 0 cost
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

  // Reusing txId from one milestone against a different milestoneId fails with 409 TX_ID_MISMATCH
  const mismatchCall = makeReqRes({
    method: 'POST',
    authHeader: 'Bearer tok',
    body: { milestoneId: 'buddy_5', txId: 'tx_ad_sub_01' },
  });
  await handleClaimAdMilestone(mismatchCall.req, mismatchCall.res, deps);
  assert.equal(mismatchCall.out().status, 409);
  assert.equal(mismatchCall.out().json?.code, 'TX_ID_MISMATCH');

  // lastBuddyClaimDay on wallet is preserved across ad milestone wallet writes
  const uidKeep = 'player_keep_buddy_day';
  const storeKeep = seedPlayerStore(uidKeep);
  const keepWallet = storeKeep.docs.get(`players/${uidKeep}/private/wallet`) as Record<string, unknown>;
  keepWallet.lastBuddyClaimDay = dayKey;
  storeKeep.docs.set(`players/${uidKeep}/aiAdDaily/${dayKey}`, { completedCount: DAILY_AD_LIMIT });
  storeKeep.docs.set(`players/${uidKeep}/private/adProgress`, {
    uid: uidKeep,
    cumulativeVerifiedAds: 5,
    aiCompletedAds: 5,
  });
  const keepClaim = makeReqRes({
    method: 'POST',
    authHeader: 'Bearer tok',
    body: { milestoneId: 'buddy_5', txId: 'tx_ad_keep_01' },
  });
  await handleClaimAdMilestone(keepClaim.req, keepClaim.res, {
    ...deps,
    verifyAuth: async () => ({ uid: uidKeep, idToken: 'tok' }),
    createDb: () => makeMockDb(storeKeep),
  });
  assert.equal(keepClaim.out().status, 200);
  assert.equal(storeKeep.docs.get(`players/${uidKeep}/private/wallet`)?.lastBuddyClaimDay, dayKey);
});
