import test from 'node:test';
import assert from 'node:assert/strict';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { getKarachiDayKey } from '../src/game/ads';
import {
  AI_AD_RESTRICTION_DURATION_MS,
  GLOBAL_AI_AD_DAILY_LIMIT,
  PLAYER_AI_AD_DAILY_LIMIT,
} from '../src/game/aiAds';
import { cleanSavePayload, freshState } from '../src/game/rules';
import { handleClaimAdMilestone } from './adsHandlers';
import {
  handleAiAdAdmin,
  handleAiAdAppeal,
  handleCompleteAiAdSession,
  handleEndAiAdSession,
  handleGetAiAdsState,
  handleReportAiAdProgress,
  handleReserveAiAdSlot,
  type AiAdsHandlerDeps,
} from './aiAdsHandlers';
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
    async queryCollection(colPath) {
      const prefix = `${colPath.replace(/\/+$/, '')}/`;
      const rows: Array<{ id: string; data: Record<string, unknown> }> = [];
      for (const [k, v] of store.docs.entries()) {
        if (!k.startsWith(prefix)) continue;
        const rest = k.slice(prefix.length);
        if (rest.includes('/')) continue;
        rows.push({ id: rest, data: clone(v) });
      }
      return rows;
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

function seedPlayer(store: MockStore, uid: string): void {
  const s = freshState();
  s.buddyCoins = 1;
  s.gems = 10;
  store.docs.set(`saves/${uid}`, { save: cleanSavePayload(s) });
  store.docs.set(`players/${uid}/private/wallet`, {
    cash: s.cash,
    gems: s.gems,
    buddyCoins: s.buddyCoins,
    stk: {},
    rev: 1,
    sid: 'sid_seed',
    t: new Date().toISOString(),
  });
  store.docs.set(`players/${uid}`, {
    username: uid.slice(0, 12),
    usernameLower: uid.slice(0, 12).toLowerCase(),
    countryCode: 'PK',
    countryName: 'Pakistan',
    gdp: 1000,
    cash: s.cash,
    gems: s.gems,
    level: 1,
    rank: 1,
    lastSeen: new Date().toISOString(),
  });
}

function seedValidatedVideo(store: MockStore, id = 'cety_promo_01', durationSec = 20): void {
  store.docs.set(`aiAdVideos/${id}`, {
    id,
    title: 'Modern Smart Cities in CETY',
    description: 'Original CETY promotional video showcasing skyscrapers and transit.',
    theme: 'smart_cities',
    videoUrl: `https://cdn.example.com/cety/${id}.mp4`,
    thumbnailUrl: `https://cdn.example.com/cety/${id}.webp`,
    durationSec,
    format: 'video/mp4',
    codec: 'H.264 / AAC',
    resolution: '1280x720',
    fileSizeBytes: 2_400_000,
    validationStatus: 'validated',
    validationErrors: [],
    serverCheckedAtMs: 1_700_000_000_000,
    playbackTestedAtMs: 1_700_000_010_000,
    published: true,
    createdAtMs: 1_700_000_000_000,
    updatedAtMs: 1_700_000_010_000,
  });
}

function makeReqRes(params: {
  method?: string;
  url?: string;
  authHeader?: string;
  body?: unknown;
}): {
  req: ApiRequest;
  res: ApiResponse;
  out: () => { status: number; json: Record<string, unknown> | null };
} {
  let statusCode = 200;
  let bodyText = '';
  const respHeaders: Record<string, string> = {};
  const headers: Record<string, string> = { host: 'countryeconomysimulator.vercel.app' };
  if (params.authHeader) headers.authorization = params.authHeader;

  const req = {
    method: params.method || 'GET',
    url: params.url || '/api/ads/ai-state',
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
    out: () => ({
      status: statusCode,
      json: bodyText ? (JSON.parse(bodyText) as Record<string, unknown>) : null,
    }),
  };
}

function authDeps(store: MockStore, getClock: () => number, extra?: Partial<AiAdsHandlerDeps>): AiAdsHandlerDeps {
  return {
    verifyAuth: async (hdr) => {
      if (!hdr || !hdr.startsWith('Bearer ')) return null;
      const tok = hdr.slice('Bearer '.length).trim();
      if (tok === 'admin_tok') {
        return { uid: 'admin_uid', idToken: tok, email: 'syedmuhammad2027@gmail.com', emailVerified: true };
      }
      if (tok === 'unverified_admin_email_tok') {
        return { uid: 'spoof_uid', idToken: tok, email: 'syedmuhammad2027@gmail.com', emailVerified: false };
      }
      return { uid: tok, idToken: tok, email: `${tok}@example.com`, emailVerified: true };
    },
    createDb: () => makeMockDb(store),
    isAdminConfigured: () => true,
    nowFn: getClock,
    env: {},
    ...extra,
  };
}

test('global 50/day shared inventory + personal 5/day cap + PKT midnight reset + 15-video milestone claims', async () => {
  const store: MockStore = { docs: new Map() };
  seedValidatedVideo(store, 'cety_promo_01', 15);
  let clockMs = Date.UTC(2026, 6, 10, 18, 0, 0); // 23:00 PKT on 2026-07-10
  const deps = authDeps(store, () => clockMs);

  const watchOne = async (uid: string) => {
    const r = makeReqRes({
      method: 'POST',
      authHeader: `Bearer ${uid}`,
      body: { videoId: 'cety_promo_01' },
    });
    await handleReserveAiAdSlot(r.req, r.res, deps);
    assert.equal(r.out().status, 200);
    const sid = String((r.out().json?.session as { sessionId: string }).sessionId);

    clockMs += 1000;
    const p1 = makeReqRes({
      method: 'POST',
      authHeader: `Bearer ${uid}`,
      body: { sessionId: sid, currentTimeSec: 1 },
    });
    await handleReportAiAdProgress(p1.req, p1.res, deps);
    assert.equal(p1.out().status, 200);

    clockMs += 13_000; // 14s watched (>= 12s minWatchSec for 15s video)
    const c = makeReqRes({
      method: 'POST',
      authHeader: `Bearer ${uid}`,
      body: { sessionId: sid, videoId: 'cety_promo_01', watchedSec: 14 },
    });
    await handleCompleteAiAdSession(c.req, c.res, deps);
    assert.equal(c.out().status, 200);
    assert.equal(c.out().json?.message, 'Advertisement completed successfully.');
  };

  // 10 players consume all 50 global slots (10 * 5 = 50)
  for (let p = 1; p <= 10; p += 1) {
    const uid = `player_${p}`;
    seedPlayer(store, uid);
    for (let i = 0; i < PLAYER_AI_AD_DAILY_LIMIT; i += 1) {
      await watchOne(uid);
    }
  }

  // player_1 already hit 5 personal cap -> 6th attempt rejected with 429
  const p6 = makeReqRes({
    method: 'POST',
    authHeader: 'Bearer player_1',
    body: { videoId: 'cety_promo_01' },
  });
  await handleReserveAiAdSlot(p6.req, p6.res, deps);
  assert.equal(p6.out().status, 429);
  assert.equal(p6.out().json?.code, 'PLAYER_DAILY_LIMIT_REACHED');

  // 51st global attempt by fresh player_11 is rejected with 429 GLOBAL_INVENTORY_EXHAUSTED
  seedPlayer(store, 'player_11');
  const g51 = makeReqRes({
    method: 'POST',
    authHeader: 'Bearer player_11',
    body: { videoId: 'cety_promo_01' },
  });
  await handleReserveAiAdSlot(g51.req, g51.res, deps);
  assert.equal(g51.out().status, 429);
  assert.equal(g51.out().json?.code, 'GLOBAL_INVENTORY_EXHAUSTED');
  assert.match(String(g51.out().json?.error), /midnight PKT/);

  // Claim 5-video milestone even while player_1 is at 5/5 for the day -> +50 Diamonds
  const claim5 = makeReqRes({
    method: 'POST',
    authHeader: 'Bearer player_1',
    body: { milestoneId: 'diamonds_5', txId: 'tx_ai_m5_001' },
  });
  await handleClaimAdMilestone(claim5.req, claim5.res, {
    verifyAuth: deps.verifyAuth,
    createDb: deps.createDb,
    isAdminConfigured: deps.isAdminConfigured,
    nowFn: deps.nowFn,
  });
  assert.equal(claim5.out().status, 200);
  assert.equal(claim5.out().json?.diamondsAdded, 50);

  // Advance clock past Day 1 midnight PKT -> Day 2 (2026-07-11)
  clockMs = Date.UTC(2026, 6, 10, 19, 0, 5);
  assert.equal(getKarachiDayKey(clockMs), '2026-07-11');

  const day2State = makeReqRes({ method: 'GET', authHeader: 'Bearer player_1' });
  await handleGetAiAdsState(day2State.req, day2State.res, deps);
  assert.equal(day2State.out().status, 200);
  const gInv = day2State.out().json?.globalInventory as { remainingSlots: number; completedCount: number };
  const pProg = day2State.out().json?.playerProgress as {
    todayCompletedAds: number;
    remainingToday: number;
    cumulativeCompletedAds: number;
  };
  assert.equal(gInv.completedCount, 0);
  assert.equal(gInv.remainingSlots, GLOBAL_AI_AD_DAILY_LIMIT);
  assert.equal(pProg.todayCompletedAds, 0);
  assert.equal(pProg.remainingToday, PLAYER_AI_AD_DAILY_LIMIT);
  assert.equal(pProg.cumulativeCompletedAds, 5);

  // Watch 5 on Day 2 (cumulative=10) + 5 on Day 3 (cumulative=15) -> claim 15-ad milestone (+5 Buddy Coins)!
  for (let i = 0; i < 5; i += 1) await watchOne('player_1');
  clockMs = Date.UTC(2026, 6, 11, 19, 0, 5); // 2026-07-12 PKT
  for (let i = 0; i < 5; i += 1) await watchOne('player_1');

  const claim15 = makeReqRes({
    method: 'POST',
    authHeader: 'Bearer player_1',
    body: { milestoneId: 'buddy_15', txId: 'tx_ai_m15_001' },
  });
  await handleClaimAdMilestone(claim15.req, claim15.res, {
    verifyAuth: deps.verifyAuth,
    createDb: deps.createDb,
    isAdminConfigured: deps.isAdminConfigured,
    nowFn: deps.nowFn,
  });
  assert.equal(claim15.out().status, 200);
  assert.equal(claim15.out().json?.buddyCoinsAdded, 5);

  // Watch 5/day on Days 4, 5, 6 (cumulative=30) -> claim 30-ad milestone (Ultimate Plan)!
  for (let dayOffset = 12; dayOffset <= 14; dayOffset += 1) {
    clockMs = Date.UTC(2026, 6, dayOffset, 19, 0, 5);
    for (let i = 0; i < 5; i += 1) await watchOne('player_1');
  }

  const claim30 = makeReqRes({
    method: 'POST',
    authHeader: 'Bearer player_1',
    body: { milestoneId: 'weekly_sub_30', choice: 'monthly', txId: 'tx_ai_m30_001' },
  });
  await handleClaimAdMilestone(claim30.req, claim30.res, {
    verifyAuth: deps.verifyAuth,
    createDb: deps.createDb,
    isAdminConfigured: deps.isAdminConfigured,
    nowFn: deps.nowFn,
  });
  assert.equal(claim30.out().status, 200);
  assert.equal((claim30.out().json?.nextSub as { tier: string }).tier, 'monthly');
});

test('multi-tab duplicate lock, expired reservation purge, and safe cancel/fail slot release without punishment', async () => {
  const store: MockStore = { docs: new Map() };
  seedValidatedVideo(store, 'cety_promo_02', 20);
  seedPlayer(store, 'player_tabs');
  let clockMs = Date.UTC(2026, 6, 11, 10, 0, 0);
  const deps = authDeps(store, () => clockMs);

  // Reserve slot 1
  const res1 = makeReqRes({
    method: 'POST',
    authHeader: 'Bearer player_tabs',
    body: { videoId: 'cety_promo_02' },
  });
  await handleReserveAiAdSlot(res1.req, res1.res, deps);
  assert.equal(res1.out().status, 200);
  const sid1 = String((res1.out().json?.session as { sessionId: string }).sessionId);

  // Second tab/device reservation by same UID rejected (409)
  const res2 = makeReqRes({
    method: 'POST',
    authHeader: 'Bearer player_tabs',
    body: { videoId: 'cety_promo_02' },
  });
  await handleReserveAiAdSlot(res2.req, res2.res, deps);
  assert.equal(res2.out().status, 409);
  assert.equal(res2.out().json?.code, 'ACTIVE_SESSION_EXISTS');

  // Cancelled playback releases global slot immediately, rewards nothing, adds 0 strikes
  const cancelCall = makeReqRes({
    method: 'POST',
    authHeader: 'Bearer player_tabs',
    body: { sessionId: sid1, outcome: 'cancelled', reason: 'user_closed' },
  });
  await handleEndAiAdSession(cancelCall.req, cancelCall.res, deps);
  assert.equal(cancelCall.out().status, 200);
  assert.equal(cancelCall.out().json?.releasedSlot, true);
  assert.equal((cancelCall.out().json?.globalInventory as { remainingSlots: number }).remainingSlots, 50);

  // Reserve again & let fail due to media error -> releases slot, adds 0 strikes
  const res3 = makeReqRes({
    method: 'POST',
    authHeader: 'Bearer player_tabs',
    body: { videoId: 'cety_promo_02' },
  });
  await handleReserveAiAdSlot(res3.req, res3.res, deps);
  assert.equal(res3.out().status, 200);
  const sid3 = String((res3.out().json?.session as { sessionId: string }).sessionId);

  const failCall = makeReqRes({
    method: 'POST',
    authHeader: 'Bearer player_tabs',
    body: { sessionId: sid3, outcome: 'failed', reason: 'media_decode_error' },
  });
  await handleEndAiAdSession(failCall.req, failCall.res, deps);
  assert.equal(failCall.out().status, 200);
  assert.equal(store.docs.has('players/player_tabs/private/aiAdRestriction'), false);
  assert.equal(store.docs.has('players/player_tabs/private/adProgress'), false);

  // Reserve again and expire past TTL -> cleaned automatically when fetching state
  const res4 = makeReqRes({
    method: 'POST',
    authHeader: 'Bearer player_tabs',
    body: { videoId: 'cety_promo_02' },
  });
  await handleReserveAiAdSlot(res4.req, res4.res, deps);
  assert.equal(res4.out().status, 200);
  const expMs = Number((res4.out().json?.session as { expiresAtMs: number }).expiresAtMs);
  clockMs = expMs + 5_000;

  const stAfterExp = makeReqRes({ method: 'GET', authHeader: 'Bearer player_tabs' });
  await handleGetAiAdsState(stAfterExp.req, stAfterExp.res, deps);
  assert.equal((stAfterExp.out().json?.globalInventory as { remainingSlots: number }).remainingSlots, 50);
  assert.equal((stAfterExp.out().json?.playerProgress as { activeSession: unknown }).activeSession, null);
});

test('repeated deliberate abuse triggers 30-min temporary restriction, logs appeals, and auto-unlocks on expiry', async () => {
  const store: MockStore = { docs: new Map() };
  seedValidatedVideo(store, 'cety_promo_03', 20);
  seedPlayer(store, 'player_abuser');
  let clockMs = Date.UTC(2026, 6, 11, 12, 0, 0);
  const deps = authDeps(store, () => clockMs);

  const res = makeReqRes({
    method: 'POST',
    authHeader: 'Bearer player_abuser',
    body: { videoId: 'cety_promo_03' },
  });
  await handleReserveAiAdSlot(res.req, res.res, deps);
  assert.equal(res.out().status, 200);
  const sid = String((res.out().json?.session as { sessionId: string }).sessionId);

  // Strike 1: instant completion (no playback start, 0ms elapsed)
  const strike1 = makeReqRes({
    method: 'POST',
    authHeader: 'Bearer player_abuser',
    body: { sessionId: sid, videoId: 'cety_promo_03', watchedSec: 20 },
  });
  await handleCompleteAiAdSession(strike1.req, strike1.res, deps);
  assert.equal(strike1.out().status, 400);
  assert.equal(strike1.out().json?.code, 'INSTANT_COMPLETION');

  // Strike 2: impossible playback progress jump (reported 19s after 0s elapsed)
  const strike2 = makeReqRes({
    method: 'POST',
    authHeader: 'Bearer player_abuser',
    body: { sessionId: sid, currentTimeSec: 19 },
  });
  await handleReportAiAdProgress(strike2.req, strike2.res, deps);
  assert.equal(strike2.out().status, 400);
  assert.equal(strike2.out().json?.code, 'IMPOSSIBLE_PLAYBACK_PROGRESS');

  // Strike 3: replay / tampering triggers 30-min restriction (403 ACCOUNT_RESTRICTED)
  const strike3 = makeReqRes({
    method: 'POST',
    authHeader: 'Bearer player_abuser',
    body: { sessionId: sid, videoId: 'cety_promo_03', watchedSec: 20 },
  });
  await handleCompleteAiAdSession(strike3.req, strike3.res, deps);
  assert.equal(strike3.out().status, 403);
  assert.equal(strike3.out().json?.code, 'ACCOUNT_RESTRICTED');
  const restriction = strike3.out().json?.restriction as { restricted: boolean; remainingMs: number };
  assert.equal(restriction.restricted, true);
  assert.equal(restriction.remainingMs, AI_AD_RESTRICTION_DURATION_MS);

  // Player save & balances remain untouched!
  assert.equal(store.docs.has('saves/player_abuser'), true);
  assert.equal(store.docs.get('players/player_abuser/private/wallet')?.gems, 10);

  // Appeal can be submitted while restricted
  const appeal = makeReqRes({
    method: 'POST',
    authHeader: 'Bearer player_abuser',
    body: { message: 'My network glitched, please review this restriction.' },
  });
  await handleAiAdAppeal(appeal.req, appeal.res, deps);
  assert.equal(appeal.out().status, 200);
  assert.equal(appeal.out().json?.unlocked, false);

  // Advance clock 30 minutes + 1s -> auto-unlocks cleanly!
  clockMs += AI_AD_RESTRICTION_DURATION_MS + 1000;
  const stateUnlocked = makeReqRes({ method: 'GET', authHeader: 'Bearer player_abuser' });
  await handleGetAiAdsState(stateUnlocked.req, stateUnlocked.res, deps);
  assert.equal(stateUnlocked.out().status, 200);
  assert.equal((stateUnlocked.out().json?.restriction as { restricted: boolean }).restricted, false);
});

test('admin authorization, SSRF guard, and strict 2-stage validation before video publishing', async () => {
  const store: MockStore = { docs: new Map() };
  const clockMs = Date.UTC(2026, 6, 11, 14, 0, 0);
  const deps = authDeps(store, () => clockMs, {
    fetchFn: async (input) => {
      const url = String(input);
      if (url.endsWith('.mp4')) {
        return new Response(null, {
          status: 200,
          headers: { 'content-type': 'video/mp4', 'content-length': '2048000' },
        });
      }
      if (url.endsWith('.webp')) {
        return new Response(null, {
          status: 200,
          headers: { 'content-type': 'image/webp', 'content-length': '45000' },
        });
      }
      return new Response(null, { status: 404 });
    },
  });

  // Regular player & unverified email spoof rejected with 403
  for (const badTok of ['player_a', 'unverified_admin_email_tok']) {
    const denied = makeReqRes({ method: 'GET', authHeader: `Bearer ${badTok}` });
    await handleAiAdAdmin(denied.req, denied.res, deps);
    assert.equal(denied.out().status, 403);
    assert.equal(denied.out().json?.code, 'ADMIN_FORBIDDEN');
  }

  // SSRF / localhost / non-HTTPS rejected on upsert
  const ssrfAttempt = makeReqRes({
    method: 'POST',
    authHeader: 'Bearer admin_tok',
    body: {
      action: 'upsert',
      video: {
        id: 'bad_local_vid',
        title: 'SSRF Test',
        description: 'Blocked',
        theme: 'smart_cities',
        videoUrl: 'https://127.0.0.1/internal.mp4',
        thumbnailUrl: 'https://cdn.example.com/thumb.webp',
        durationSec: 20,
      },
    },
  });
  await handleAiAdAdmin(ssrfAttempt.req, ssrfAttempt.res, deps);
  assert.equal(ssrfAttempt.out().status, 400);

  // Verified admin creates draft video -> initially validationStatus: 'untested', published: false
  const upsert = makeReqRes({
    method: 'POST',
    authHeader: 'Bearer admin_tok',
    body: {
      action: 'upsert',
      video: {
        id: 'cety_skyline_01',
        title: 'CETY Skyline Showcase',
        description: 'Original CETY skyline & airport promo.',
        theme: 'skyscrapers',
        videoUrl: 'https://cdn.example.com/cety/skyline.mp4',
        thumbnailUrl: 'https://cdn.example.com/cety/skyline.webp',
        durationSec: 22,
      },
    },
  });
  await handleAiAdAdmin(upsert.req, upsert.res, deps);
  assert.equal(upsert.out().status, 200);
  assert.equal((upsert.out().json?.video as { validationStatus: string }).validationStatus, 'untested');

  // Cannot publish untested video!
  const earlyPub = makeReqRes({
    method: 'POST',
    authHeader: 'Bearer admin_tok',
    body: { action: 'publish', videoId: 'cety_skyline_01' },
  });
  await handleAiAdAdmin(earlyPub.req, earlyPub.res, deps);
  assert.equal(earlyPub.out().status, 400);
  assert.equal(earlyPub.out().json?.code, 'VIDEO_VALIDATION_REQUIRED');

  // Stage 1 Server Check
  const stage1 = makeReqRes({
    method: 'POST',
    authHeader: 'Bearer admin_tok',
    body: { action: 'validate-server', videoId: 'cety_skyline_01' },
  });
  await handleAiAdAdmin(stage1.req, stage1.res, deps);
  assert.equal(stage1.out().status, 200);
  assert.equal(stage1.out().json?.passed, true);

  // Stage 2 Browser Playback Confirmation
  const stage2 = makeReqRes({
    method: 'POST',
    authHeader: 'Bearer admin_tok',
    body: {
      action: 'confirm-validation',
      videoId: 'cety_skyline_01',
      browserProof: {
        width: 1280,
        height: 720,
        durationSec: 22,
        playedSeconds: 0.65,
        canPlayType: 'probably',
        testedAtMs: clockMs,
      },
    },
  });
  await handleAiAdAdmin(stage2.req, stage2.res, deps);
  assert.equal(stage2.out().status, 200);
  assert.equal((stage2.out().json?.video as { validationStatus: string }).validationStatus, 'validated');

  // Now Publish succeeds & player state sees the published video
  const pub = makeReqRes({
    method: 'POST',
    authHeader: 'Bearer admin_tok',
    body: { action: 'publish', videoId: 'cety_skyline_01' },
  });
  await handleAiAdAdmin(pub.req, pub.res, deps);
  assert.equal(pub.out().status, 200);
  assert.equal((pub.out().json?.video as { published: boolean }).published, true);

  const playerState = makeReqRes({ method: 'GET', authHeader: 'Bearer player_viewer' });
  await handleGetAiAdsState(playerState.req, playerState.res, { ...deps, includeBuiltInCatalog: false });
  assert.equal(playerState.out().status, 200);
  const vids = playerState.out().json?.videos as Array<{ id: string }>;
  assert.equal(vids.length, 1);
  assert.equal(vids[0].id, 'cety_skyline_01');
});

test('403 fix: ordinary player loads all 6 real built-in CETY videos via filtered query without Firestore PERMISSION_DENIED', async () => {
  const store: MockStore = { docs: new Map() };
  seedPlayer(store, 'normal_player');
  let clockMs = Date.UTC(2026, 6, 12, 11, 0, 0);

  const strictRulesDb: DbAdapter = {
    ...makeMockDb(store),
    async queryCollection(colPath) {
      if (colPath === 'aiAdVideos') {
        throw Object.assign(new Error('PERMISSION_DENIED: unfiltered list blocked by firestore.rules'), {
          code: 'PERMISSION_DENIED',
        });
      }
      return [];
    },
    async queryPublishedAiVideos() {
      const rows: Array<{ id: string; data: Record<string, unknown> }> = [];
      for (const [k, v] of store.docs.entries()) {
        if (!k.startsWith('aiAdVideos/')) continue;
        if (v.published === true && v.validationStatus === 'validated') {
          rows.push({ id: k.slice('aiAdVideos/'.length), data: v });
        }
      }
      return rows;
    },
  };

  const strictRestDeps: AiAdsHandlerDeps = {
    ...authDeps(store, () => clockMs, {
      createDb: () => strictRulesDb,
      isAdminConfigured: () => false,
    }),
  };
  const adminSdkDeps: AiAdsHandlerDeps = {
    ...authDeps(store, () => clockMs),
  };

  // Ordinary authenticated player via proxy forwarded host + googleusercontent preview origin gets HTTP 200 (REST strict rules)
  const okReq = makeReqRes({
    method: 'GET',
    authHeader: 'Bearer normal_player',
  });
  okReq.req.headers.origin = 'https://aistudio-preview.googleusercontent.com';
  okReq.req.headers['x-forwarded-host'] = 'countryeconomysimulator.vercel.app, edge-proxy.internal';

  await handleGetAiAdsState(okReq.req, okReq.res, strictRestDeps);
  assert.equal(okReq.out().status, 200);
  const videos = okReq.out().json?.videos as Array<{
    id: string;
    videoUrl: string;
    thumbnailUrl: string;
    validationStatus: string;
    published: boolean;
  }>;
  assert.equal(videos.length, 6);
  const expectedIds = [
    'cety_smart_city',
    'cety_economic_growth',
    'cety_industrial_revolution',
    'cety_modern_transportation',
    'cety_mega_construction',
    'cety_gameplay_showcase',
  ];
  assert.deepEqual(
    videos.map((v) => v.id),
    expectedIds,
  );
  for (const v of videos) {
    assert.equal(v.validationStatus, 'validated');
    assert.equal(v.published, true);
    assert.match(v.videoUrl, /^\/promo-videos\/cety-.*\.mp4$/);
    assert.match(v.thumbnailUrl, /^\/promo-videos\/cety-.*\.webp$/);
  }

  // Untrusted origin is still blocked with 403 ORIGIN_NOT_ALLOWED
  const evilReq = makeReqRes({ method: 'GET', authHeader: 'Bearer normal_player' });
  evilReq.req.headers.origin = 'https://evil-attacker.example';
  await handleGetAiAdsState(evilReq.req, evilReq.res, strictRestDeps);
  assert.equal(evilReq.out().status, 403);
  assert.equal(evilReq.out().json?.code, 'ORIGIN_NOT_ALLOWED');

  // Ordinary player can reserve & complete a built-in video and see completedVideoIdsToday updated
  const resCall = makeReqRes({
    method: 'POST',
    authHeader: 'Bearer normal_player',
    body: { videoId: 'cety_smart_city' },
  });
  await handleReserveAiAdSlot(resCall.req, resCall.res, adminSdkDeps);
  assert.equal(resCall.out().status, 200);
  const sid = String((resCall.out().json?.session as { sessionId: string }).sessionId);

  clockMs += 1000;
  const progCall = makeReqRes({
    method: 'POST',
    authHeader: 'Bearer normal_player',
    body: { sessionId: sid, currentTimeSec: 1 },
  });
  await handleReportAiAdProgress(progCall.req, progCall.res, adminSdkDeps);
  assert.equal(progCall.out().status, 200);

  clockMs += 14_000;
  const compCall = makeReqRes({
    method: 'POST',
    authHeader: 'Bearer normal_player',
    body: { sessionId: sid, videoId: 'cety_smart_city', watchedSec: 15 },
  });
  await handleCompleteAiAdSession(compCall.req, compCall.res, adminSdkDeps);
  assert.equal(compCall.out().status, 200);
  const compProg = compCall.out().json?.playerProgress as { completedVideoIdsToday: string[] };
  assert.deepEqual(compProg.completedVideoIdsToday, ['cety_smart_city']);

  // Admin can unpublish a built-in video and ordinary players immediately stop seeing it
  const unpubCall = makeReqRes({
    method: 'POST',
    authHeader: 'Bearer admin_tok',
    body: { action: 'unpublish', videoId: 'cety_smart_city' },
  });
  await handleAiAdAdmin(unpubCall.req, unpubCall.res, adminSdkDeps);
  assert.equal(unpubCall.out().status, 200);

  const afterUnpub = makeReqRes({ method: 'GET', authHeader: 'Bearer normal_player' });
  await handleGetAiAdsState(afterUnpub.req, afterUnpub.res, adminSdkDeps);
  assert.equal(afterUnpub.out().status, 200);
  const afterVideos = afterUnpub.out().json?.videos as Array<{ id: string }>;
  assert.equal(afterVideos.length, 5);
  assert.equal(
    afterVideos.some((v) => v.id === 'cety_smart_city'),
    false,
  );
});

test('idempotent reconciliation of legacy adDaily + adProgress prevents double counting and degrades safely without 500 on query errors', async () => {
  const store: MockStore = { docs: new Map() };
  const uid = 'legacy_migrated_player';
  seedPlayer(store, uid);
  seedValidatedVideo(store, 'cety_smart_city', 16);
  let clockMs = Date.UTC(2026, 6, 15, 11, 0, 0);
  const dayKey = getKarachiDayKey(clockMs);

  // Legacy daily has 3, AI daily has 2 -> effective daily count is max(3, 2) = 3 (remaining 2 today)
  // Cumulative is 6 -> next completion updates cumulative cleanly from 6 -> 7
  store.docs.set(`players/${uid}/adDaily/${dayKey}`, { verifiedCount: 3 });
  store.docs.set(`players/${uid}/aiAdDaily/${dayKey}`, { completedCount: 2 });
  store.docs.set(`players/${uid}/private/adProgress`, {
    uid,
    cumulativeVerifiedAds: 6,
    aiCompletedAds: 2,
  });

  const deps = authDeps(store, () => clockMs);
  const st = makeReqRes({ method: 'GET', authHeader: `Bearer ${uid}` });
  await handleGetAiAdsState(st.req, st.res, deps);
  assert.equal(st.out().status, 200);
  const p = st.out().json?.playerProgress as {
    todayCompletedAds: number;
    remainingToday: number;
    cumulativeCompletedAds: number;
  };
  assert.equal(p.todayCompletedAds, 3);
  assert.equal(p.remainingToday, 2);
  assert.equal(p.cumulativeCompletedAds, 6);

  // Reserve & complete 2 more (daily reaches 4, then 5; cumulative reaches 7, then 8)
  for (let i = 0; i < 2; i += 1) {
    const r = makeReqRes({ method: 'POST', authHeader: `Bearer ${uid}`, body: { videoId: 'cety_smart_city' } });
    await handleReserveAiAdSlot(r.req, r.res, deps);
    assert.equal(r.out().status, 200);
    const sid = String((r.out().json?.session as { sessionId: string }).sessionId);
    clockMs += 1000;
    await handleReportAiAdProgress(
      makeReqRes({ method: 'POST', authHeader: `Bearer ${uid}`, body: { sessionId: sid, currentTimeSec: 1 } }).req,
      makeReqRes({}).res,
      deps,
    );
    clockMs += 14_000;
    const comp = makeReqRes({
      method: 'POST',
      authHeader: `Bearer ${uid}`,
      body: { sessionId: sid, videoId: 'cety_smart_city', watchedSec: 15 },
    });
    await handleCompleteAiAdSession(comp.req, comp.res, deps);
    assert.equal(comp.out().status, 200);
  }

  // Next attempt is blocked at 5/5 personal daily cap
  const overCap = makeReqRes({ method: 'POST', authHeader: `Bearer ${uid}`, body: { videoId: 'cety_smart_city' } });
  await handleReserveAiAdSlot(overCap.req, overCap.res, deps);
  assert.equal(overCap.out().status, 429);
  assert.equal(overCap.out().json?.code, 'PLAYER_DAILY_LIMIT_REACHED');

  // If Firestore throws unexpected query error on aiAdVideos, ai-state still returns 200 with built-in showcases (no 500!)
  const brokenQueryDb: DbAdapter = {
    ...makeMockDb(store),
    async queryCollection() {
      throw new Error('Unexpected Firestore RPC 503');
    },
  };
  const resilientState = makeReqRes({ method: 'GET', authHeader: `Bearer ${uid}` });
  await handleGetAiAdsState(resilientState.req, resilientState.res, {
    ...deps,
    createDb: () => brokenQueryDb,
  });
  assert.equal(resilientState.out().status, 200);
  assert.equal((resilientState.out().json?.videos as unknown[]).length, 6);
});

test('authenticated ai-state refuses to mask genuine player progress DB errors as fake 0/5 and returns clean empty catalog when no videos are published', async () => {
  const store: MockStore = { docs: new Map() };
  const clockMs = Date.UTC(2026, 6, 15, 11, 0, 0);
  const deps = authDeps(store, () => clockMs);

  // Genuine DB failure reading player progress must fail explicitly (never fabricate 0/5 progress)
  const flakyPlayerDb: DbAdapter = {
    ...makeMockDb(store),
    async getDoc(docPath) {
      if (docPath.includes('/private/adProgress') || docPath.includes('/aiAdDaily/')) {
        throw new Error('Firestore backend connection reset');
      }
      return { exists: false };
    },
  };
  const flakyCall = makeReqRes({ method: 'GET', authHeader: 'Bearer player_real' });
  await handleGetAiAdsState(flakyCall.req, flakyCall.res, {
    ...deps,
    createDb: () => flakyPlayerDb,
  });
  assert.equal(flakyCall.out().status, 503);
  assert.equal(flakyCall.out().json?.ok, false);

  // Empty catalog returns successful 200 response with videos: [] (never hangs or throws)
  const emptyCatalogCall = makeReqRes({ method: 'GET', authHeader: 'Bearer player_real' });
  await handleGetAiAdsState(emptyCatalogCall.req, emptyCatalogCall.res, {
    ...deps,
    includeBuiltInCatalog: false,
  });
  assert.equal(emptyCatalogCall.out().status, 200);
  assert.equal(emptyCatalogCall.out().json?.ok, true);
  assert.deepEqual(emptyCatalogCall.out().json?.videos, []);
});

test('handleAiAdAppeal rejects duplicate appeal submissions while current restriction is active', async () => {
  const store: MockStore = { docs: new Map() };
  const uid = 'player_appeal_dup';
  seedPlayer(store, uid);
  const nowMs = Date.UTC(2026, 6, 16, 12, 0, 0);
  store.docs.set(`players/${uid}/private/aiAdRestriction`, {
    uid,
    active: true,
    restrictedAtMs: nowMs - 10_000,
    restrictedUntilMs: nowMs + AI_AD_RESTRICTION_DURATION_MS,
    violationCode: 'SEEK_JUMP',
    reason: 'Abnormal seek detected.',
    strikeCount: 3,
  });

  const deps = authDeps(store, () => nowMs);
  const firstAppeal = makeReqRes({
    method: 'POST',
    authHeader: `Bearer ${uid}`,
    body: { message: 'Network stalled and caused playback skip, please review.' },
  });
  await handleAiAdAppeal(firstAppeal.req, firstAppeal.res, deps);
  assert.equal(firstAppeal.out().status, 200);
  assert.equal(firstAppeal.out().json?.ok, true);

  const dupAppeal = makeReqRes({
    method: 'POST',
    authHeader: `Bearer ${uid}`,
    body: { message: 'Trying to submit a second appeal for the exact same restriction.' },
  });
  await handleAiAdAppeal(dupAppeal.req, dupAppeal.res, deps);
  assert.equal(dupAppeal.out().status, 409);
  assert.equal(dupAppeal.out().json?.code, 'APPEAL_ALREADY_SUBMITTED');
});
