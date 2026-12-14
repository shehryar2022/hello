import test from 'node:test';
import assert from 'node:assert/strict';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  applyCollectTax,
  applyOfflineEarnings,
  calculateGdp,
  calculateIncome,
  cleanSavePayload,
  freshState,
  migrateState,
  selectWeeklyMissionIds,
  weekKeyFor,
} from '../src/game/rules';
import {
  ACHIEVEMENTS,
  BOOSTERS,
  OFFLINE_CAP_SEC,
  OFFLINE_RATE,
  QUEUE_SUBSCRIPTIONS,
  RANKS,
  STICKERS,
  SUBSCRIPTIONS,
  TECH_TREE,
  WEEKLY_MISSIONS,
} from '../src/game/constants';
import { COSMETIC_BUNDLES } from '../src/game/cosmetics';
import { DAILY_QUEST_POOL, rewardsDayKey } from '../src/game/rewards';
import {
  canonicalDocIdFromKey,
  getStandardRewardCanonicalKey,
} from '../src/game/rewardIdentity';
import { computeAuthoritativeCountryGdp } from './economyGdp';
import {
  ECONOMY_RESTRICTION_DURATION_MS,
  handleClaimOfflineEarnings,
  handleClaimReward,
  handleGetClaimHistory,
  handleGetEconomyRestrictionStatus,
  handlePromoteRank,
  handlePurchaseBooster,
  handlePurchaseBundle,
  handlePurchaseCosmetic,
  handlePurchaseQueueSubscription,
  handlePurchaseSticker,
  handlePurchaseSubscription,
  handlePurchaseThemeTrial,
  handleSyncSessionTick,
  type EconomyHandlerDeps,
} from './economyHandlers';
import type { DbAdapter, DbDocSnapshot, DbTx } from './firestoreClient';
import type { ApiRequest, ApiResponse } from './httpHelpers';

interface MockStore {
  docs: Map<string, Record<string, unknown>>;
  lastQuery?: { colPath: string; opts?: { orderByField?: string; direction?: string; limit?: number } };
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
      if (opts?.merge) {
        const prev = store.docs.get(docPath) || {};
        store.docs.set(docPath, { ...clone(prev), ...clone(data) });
      } else {
        store.docs.set(docPath, clone(data));
      }
    },
    async updateDoc(docPath, fields) {
      const prev = store.docs.get(docPath);
      if (!prev) throw Object.assign(new Error('NOT_FOUND'), { code: 'NOT_FOUND' });
      store.docs.set(docPath, { ...prev, ...clone(fields) });
    },
    async deleteDoc(docPath) {
      store.docs.delete(docPath);
    },
    async queryCollection(colPath, opts) {
      store.lastQuery = { colPath, opts };
      const prefix = `${colPath}/`;
      const rows = [...store.docs.entries()]
        .filter(([k]) => k.startsWith(prefix) && !k.slice(prefix.length).includes('/'))
        .map(([k, data]) => ({ id: k.slice(prefix.length), data: clone(data) }));
      if (colPath === 'players') {
        rows.sort((a, b) => Number(b.data.gdp || 0) - Number(a.data.gdp || 0));
      } else if (opts?.orderByField) {
        const dir = opts.direction === 'DESC' ? -1 : 1;
        rows.sort((a, b) => (Number(a.data[opts.orderByField] || 0) - Number(b.data[opts.orderByField] || 0)) * dir);
      }
      return rows.slice(0, opts?.limit ?? 200);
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
            if (opts?.merge) {
              const prev = store.docs.get(docPath) || {};
              store.docs.set(docPath, { ...clone(prev), ...clone(data) });
            } else {
              store.docs.set(docPath, clone(data));
            }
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

function seedPlayerStore(
  uid: string,
  opts?: { cash?: number; gems?: number; buddyCoins?: number; gdp?: number; buildings?: number; hap?: number; rank?: number },
): MockStore {
  const s = freshState();
  s.cash = opts?.cash ?? 5_000_000;
  s.gems = opts?.gems ?? 1_500;
  s.buddyCoins = opts?.buddyCoins ?? 50;
  s.rank = opts?.rank ?? 1;
  s.hap = opts?.hap ?? 80;
  s.b.farms = opts?.buildings ?? 25;
  s.tech = { ...(s.tech || {}) };
  for (const t of TECH_TREE.slice(0, 6)) {
    s.tech[t.id] = 1;
  }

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
    gdp: opts?.gdp ?? 2_000_000,
    cash: s.cash,
    gems: s.gems,
    level: 1,
    rank: s.rank,
    lastSeen: new Date().toISOString(),
    stats: { buildings: s.b.farms, completedTrades: 0, tradesSent: 0, tradesReceived: 0, cashTraded: 0, gemsTraded: 0 },
  });
  return { docs };
}

function makeMockReqRes(params: {
  method?: string;
  origin?: string;
  authHeader?: string;
  body?: unknown;
}): {
  req: ApiRequest;
  res: ApiResponse;
  result: () => { status: number; json: Record<string, unknown> | null };
} {
  let statusCode = 200;
  let bodyText = '';
  const headers: Record<string, string> = {};
  if (params.origin) headers.origin = params.origin;
  if (params.authHeader) headers.authorization = params.authHeader;

  const req = {
    method: params.method || 'POST',
    headers,
    body: params.body ?? {},
  } as unknown as ApiRequest & IncomingMessage;

  const res = {
    statusCode: 200,
    setHeader() {},
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(payload: unknown) {
      bodyText = JSON.stringify(payload);
    },
    send(txt: string | Buffer) {
      bodyText = String(txt);
    },
    end(txt?: string) {
      if (txt) bodyText = String(txt);
    },
  } as unknown as ApiResponse & ServerResponse;

  return {
    req,
    res,
    result: () => ({
      status: statusCode,
      json: bodyText ? (JSON.parse(bodyText) as Record<string, unknown>) : null,
    }),
  };
}

function makeDeps(uid: string, store: MockStore, nowMs = 1_780_000_000_000): EconomyHandlerDeps {
  return {
    verifyAuth: async (hdr) => (hdr === 'Bearer valid-token' ? { uid, idToken: 'valid-token' } : null),
    createDb: () => makeMockDb(store),
    nowFn: () => nowMs,
    rng: () => 0.25,
  };
}

test('economy routes reject unauthenticated and disallowed-origin requests', async () => {
  const store = seedPlayerStore('u1');
  const deps = makeDeps('u1', store);

  const unauth = makeMockReqRes({ body: { targetRank: 2 } });
  await handlePromoteRank(unauth.req, unauth.res, deps);
  assert.equal(unauth.result().status, 401);

  const badOrigin = makeMockReqRes({
    origin: 'https://evil-attacker.example',
    authHeader: 'Bearer valid-token',
    body: { targetRank: 2 },
  });
  await handlePromoteRank(badOrigin.req, badOrigin.res, deps);
  assert.equal(badOrigin.result().status, 403);
});

test('promoteRank atomically deducts cost, awards rank gems/coins, bumps rev, and supports idempotent replay', async () => {
  const uid = 'u_rank';
  const store = seedPlayerStore(uid, { cash: 500_000, gems: 10, buildings: 25, hap: 85 });
  const deps = makeDeps(uid, store);

  // Rank 2 check
  const req1 = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { targetRank: 2, txId: 'rank_tx_000001', sid: 's1' },
  });
  await handlePromoteRank(req1.req, req1.res, deps);
  const r1 = req1.result();
  assert.equal(r1.status, 200);
  assert.equal(r1.json?.ok, true);
  assert.equal(r1.json?.targetRank, 2);
  assert.equal(r1.json?.walletRev, 2);

  const rank2 = RANKS[2];
  assert.ok(rank2);
  const expectedCash = 500_000 - rank2.cost + (rank2.rewardCoins ?? 0);
  const expectedGems = 10 + (rank2.rewardGems ?? 0);
  assert.equal(r1.json?.nextCash, expectedCash);
  assert.equal(r1.json?.nextGems, expectedGems);

  // Exact same txId replays idempotently without re-applying delta
  const replay = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { targetRank: 2, txId: 'rank_tx_000001', sid: 's1' },
  });
  await handlePromoteRank(replay.req, replay.res, deps);
  assert.equal(replay.result().status, 200);
  assert.equal(replay.result().json?.idempotentReplay, true);
  assert.equal(replay.result().json?.walletRev, 2);

  // Promoting rank 2 again with a NEW txId is rejected
  const duplicate = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { targetRank: 2, txId: 'rank_tx_000002', sid: 's1' },
  });
  await handlePromoteRank(duplicate.req, duplicate.res, deps);
  assert.equal(duplicate.result().status, 400);
});

test('purchaseCosmetic and purchaseBundle verify Diamonds, create receipts, and block duplicate purchases', async () => {
  const uid = 'u_cos';
  const store = seedPlayerStore(uid, { cash: 5_000_000, gems: 2_000, rank: 10 });
  const deps = makeDeps(uid, store);

  const cosReq = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { itemId: 'frame_neon', txId: 'cos_tx_0001', sid: 's1' },
  });
  await handlePurchaseCosmetic(cosReq.req, cosReq.res, deps);
  const cRes = cosReq.result();
  assert.equal(cRes.status, 200);
  assert.equal(cRes.json?.ok, true);
  assert.ok(store.docs.has(`players/${uid}/cosmeticReceipts/frame_neon`));

  // New txId buying same item again is blocked
  const cosDup = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { itemId: 'frame_neon', txId: 'cos_tx_0002', sid: 's1' },
  });
  await handlePurchaseCosmetic(cosDup.req, cosDup.res, deps);
  assert.equal(cosDup.result().status, 400);

  // Bundle purchase with high cost fails when gems insufficient
  const brokeStore = seedPlayerStore(uid, { cash: 0, gems: 1, rank: 10 });
  const bundleFail = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { bundleId: COSMETIC_BUNDLES[0].id, txId: 'bnd_fail_01' },
  });
  await handlePurchaseBundle(bundleFail.req, bundleFail.res, makeDeps(uid, brokeStore));
  assert.equal(bundleFail.result().status, 400);
});

test('claimReward enforces server clock period keys, gameplay challenges, and immutable claim ledger across reward types', async () => {
  const uid = 'u_rew';
  const nowMs = 1_780_000_000_000;

  // 0. Fresh player (< 15 buildings) cannot claim Day 1 for free
  const freshStore = seedPlayerStore(uid, { cash: 5_000_000, gems: 20, rank: 1, buildings: 2 });
  const blockedFreshDaily = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { kind: 'daily_slot', rewardId: 'day_1', txId: 'rew_daily_00' },
  });
  await handleClaimReward(blockedFreshDaily.req, blockedFreshDaily.res, makeDeps(uid, freshStore, nowMs));
  assert.equal(blockedFreshDaily.result().status, 400);

  const store = seedPlayerStore(uid, { cash: 5_000_000, gems: 20, rank: 5, buildings: 100 });
  const deps = makeDeps(uid, store, nowMs);

  // 1. Daily slot succeeds once when challenge met, blocks second attempt today even with different txId
  const d1 = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { kind: 'daily_slot', rewardId: 'day_1', txId: 'rew_daily_01' },
  });
  await handleClaimReward(d1.req, d1.res, deps);
  assert.equal(d1.result().status, 200);
  assert.ok(store.docs.has(`players/${uid}/rewardClaims/daily_${rewardsDayKey(nowMs)}`));

  const d2 = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { kind: 'daily_slot', rewardId: 'day_1', txId: 'rew_daily_02' },
  });
  await handleClaimReward(d2.req, d2.res, deps);
  assert.equal(d2.result().status, 400);

  // 2. Achievement claim
  const ach = ACHIEVEMENTS[0];
  const a1 = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { kind: 'achievement', rewardId: ach.id, txId: 'rew_ach_0001' },
  });
  await handleClaimReward(a1.req, a1.res, deps);
  assert.equal(a1.result().status, 200);

  const a2 = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { kind: 'achievement', rewardId: ach.id, txId: 'rew_ach_0002' },
  });
  await handleClaimReward(a2.req, a2.res, deps);
  assert.equal(a2.result().status, 400);

  // 3. Weekly mission check (find deterministic week where wk_build_60 is active)
  const wkIdx = WEEKLY_MISSIONS.findIndex((m) => m.id === 'wk_build_60');
  assert.ok(wkIdx >= 0);
  let wkNowMs = nowMs;
  for (let w = 0; w < 24; w += 1) {
    if (selectWeeklyMissionIds(weekKeyFor(wkNowMs)).includes(wkIdx)) break;
    wkNowMs += 7 * 86_400_000;
  }
  assert.ok(selectWeeklyMissionIds(weekKeyFor(wkNowMs)).includes(wkIdx));
  const w1 = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { kind: 'weekly_mission', rewardId: 'wk_build_60', periodKey: '1999-W01', txId: 'rew_wk_00001' },
  });
  await handleClaimReward(w1.req, w1.res, makeDeps(uid, store, wkNowMs));
  assert.equal(w1.result().status, 200);
  // Stored under authoritative server weekKey, NOT spoofed 1999-W01
  assert.ok(store.docs.has(`players/${uid}/rewardClaims/weekly_${weekKeyFor(wkNowMs)}_wk_build_60`));

  // 4. Daily quest unknown quest rejected
  assert.ok(DAILY_QUEST_POOL.length > 0);
  const dqBad = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { kind: 'daily_quest', rewardId: 'nonexistent_quest', txId: 'rew_dq_bad01' },
  });
  await handleClaimReward(dqBad.req, dqBad.res, deps);
  assert.equal(dqBad.result().status, 400);
});

test('subscription (Buddy Coins), queue pass (Diamonds), booster, and sticker routes deduct server wallet atomically', async () => {
  const uid = 'u_eco';
  const nowMs = 1_780_000_000_000;
  const store = seedPlayerStore(uid, { cash: 50_000_000, gems: 500, buddyCoins: 10, rank: 6, buildings: 50 });
  const deps = makeDeps(uid, store, nowMs);

  // Subscription uses Buddy Coins only (cash & gems stay untouched)
  const subReq = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { tierId: SUBSCRIPTIONS[0].id, txId: 'sub_tx_00001' },
  });
  await handlePurchaseSubscription(subReq.req, subReq.res, deps);
  assert.equal(subReq.result().status, 200);
  assert.equal(subReq.result().json?.tierId, SUBSCRIPTIONS[0].id);
  assert.equal(subReq.result().json?.nextBuddyCoins, 8);
  assert.equal(subReq.result().json?.nextCash, 50_000_000);
  assert.equal(subReq.result().json?.nextGems, 500);

  // Queue Pass uses Diamonds only (25/150/350)
  const qReq = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { tierId: QUEUE_SUBSCRIPTIONS[0].id, txId: 'qsub_tx_0001' },
  });
  await handlePurchaseQueueSubscription(qReq.req, qReq.res, deps);
  assert.equal(qReq.result().status, 200);
  assert.equal(qReq.result().json?.tierId, QUEUE_SUBSCRIPTIONS[0].id);
  assert.equal(qReq.result().json?.slotsBonus, 2);
  assert.equal(qReq.result().json?.nextGems, 475);
  assert.equal(qReq.result().json?.nextBuddyCoins, 8);

  // Reject re-buying same or lower queue pass tier while active
  const qDupReq = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { tierId: QUEUE_SUBSCRIPTIONS[0].id, txId: 'qsub_tx_0002' },
  });
  await handlePurchaseQueueSubscription(qDupReq.req, qDupReq.res, deps);
  assert.equal(qDupReq.result().status, 400);

  // Reject subscription purchase when buddyCoins = 0 even with huge cash/gems
  const zeroBuddyStore = seedPlayerStore('u_nobuddy', { cash: 999_999_999, gems: 9999, buddyCoins: 0 });
  const subFail = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { tierId: SUBSCRIPTIONS[0].id, txId: 'sub_fail_0001' },
  });
  await handlePurchaseSubscription(subFail.req, subFail.res, makeDeps('u_nobuddy', zeroBuddyStore, nowMs));
  assert.equal(subFail.result().status, 400);

  // Charter stipend claim immediately after subscribing
  const stipendReq = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { kind: 'sub_daily', rewardId: SUBSCRIPTIONS[0].id, txId: 'sub_stipend01' },
  });
  await handleClaimReward(stipendReq.req, stipendReq.res, deps);
  assert.equal(stipendReq.result().status, 200);

  // Booster
  const boostReq = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { boosterId: BOOSTERS[0].id, txId: 'bst_tx_00001' },
  });
  await handlePurchaseBooster(boostReq.req, boostReq.res, deps);
  assert.equal(boostReq.result().status, 200);

  // Sticker Crate (Gems) & Diamond Sticker Unlock
  const crateReq = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { mode: 'crate_gems', txId: 'crt_tx_00001' },
  });
  await handlePurchaseSticker(crateReq.req, crateReq.res, deps);
  assert.equal(crateReq.result().status, 200);
  assert.equal((crateReq.result().json?.grantedIds as string[]).length, 2);

  // Pick a sticker not yet granted for direct diamond unlock
  const walletAfterCrate = store.docs.get(`players/${uid}/private/wallet`) as { stk: Record<string, number> };
  const unownedSticker = STICKERS.find((st) => !(walletAfterCrate.stk?.[st.id] > 0))!;
  const unlockReq = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { mode: 'diamond_unlock', stickerId: unownedSticker.id, txId: 'stk_tx_00001' },
  });
  await handlePurchaseSticker(unlockReq.req, unlockReq.res, deps);
  assert.equal(unlockReq.result().status, 200);
  assert.deepEqual(unlockReq.result().json?.grantedIds, [unownedSticker.id]);
});

test('claimReward queries ordered players leaderboard for daily_quest and weekly_mission rank checks', async () => {
  const uid = 'u_lb_rank';
  const nowMs = 1_780_000_000_000;
  const store = seedPlayerStore(uid, { cash: 5_000_000, gems: 20, rank: 6, buildings: 100, gdp: 5_000_000 });
  store.docs.set('players/u_top', {
    username: 'TopNation',
    usernameLower: 'topnation',
    countryCode: 'US',
    countryName: 'United States',
    gdp: 10_000_000,
    cash: 1_000_000,
    gems: 10,
    level: 10,
    rank: 8,
    lastSeen: new Date().toISOString(),
    stats: { buildings: 150, completedTrades: 0, tradesSent: 0, tradesReceived: 0, cashTraded: 0, gemsTraded: 0 },
  });

  const qReq = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { kind: 'daily_quest', rewardId: 'dq_rank_5', txId: 'rew_dq_rank5_01' },
  });
  await handleClaimReward(qReq.req, qReq.res, makeDeps(uid, store, nowMs));
  assert.equal(qReq.result().status, 200);
  assert.deepEqual(store.lastQuery, {
    colPath: 'players',
    opts: { orderByField: 'gdp', direction: 'DESC', limit: 100 },
  });
});

test('economy preservation: 20% offline earnings (30m cap), locked subscription prices/durations, tax pool clearing, and client/server GDP parity', () => {
  assert.equal(OFFLINE_RATE, 0.2);
  assert.equal(OFFLINE_CAP_SEC, 1_800);

  assert.deepEqual(
    SUBSCRIPTIONS.map((s) => ({ id: s.id, currency: s.currency, cost: s.cost, durMs: s.durMs })),
    [
      { id: 'daily', currency: 'buddyCoins', cost: 2, durMs: 7_200_000 },
      { id: 'weekly', currency: 'buddyCoins', cost: 5, durMs: 259_200_000 },
      { id: 'monthly', currency: 'buddyCoins', cost: 12, durMs: 604_800_000 },
    ],
  );
  assert.deepEqual(
    QUEUE_SUBSCRIPTIONS.map((q) => ({ id: q.id, currency: q.currency, cost: q.cost, durMs: q.durMs })),
    [
      { id: 'q_2h', currency: 'diamonds', cost: 25, durMs: 7_200_000 },
      { id: 'q_3d', currency: 'diamonds', cost: 150, durMs: 259_200_000 },
      { id: 'q_7d', currency: 'diamonds', cost: 350, durMs: 604_800_000 },
    ],
  );

  const nowMs = 1_780_000_000_000;
  const base = freshState();
  base.b.farms = 10;
  base.hap = 75;
  base.cash = 1_000;
  base.taxPool = 500;
  base.t = nowMs - 8 * 3_600_000; // 8h away -> capped to 30m (1,800s)

  const netPerSec = Math.max(0, calculateIncome(base, { tradeTier: 0, nowMs, ignoreTempBoosters: true }).net);
  const off = applyOfflineEarnings(base, nowMs, 0);
  assert.equal(off.wasCapped, true);
  assert.equal(off.awaySec, 1_800);
  assert.equal(off.equivalentOnlineEarnings, Math.floor(netPerSec * 1_800));
  assert.equal(off.credited, Math.floor(off.equivalentOnlineEarnings * 0.2));

  const taxRes = applyCollectTax(off.state, 0, nowMs, () => 0.99);
  assert.equal(taxRes.ok, true);
  assert.equal(taxRes.state.taxPool, 0);
  assert.equal(taxRes.state.taxColT, Math.floor(nowMs));

  const clientGdp = Math.round(calculateGdp(taxRes.state));
  const serverGdp = computeAuthoritativeCountryGdp({
    saveData: cleanSavePayload(taxRes.state, nowMs) as Record<string, unknown>,
    walletData: { cash: taxRes.state.cash, gems: taxRes.state.gems, buddyCoins: taxRes.state.buddyCoins },
    playerData: null,
    nowMs,
  });
  assert.equal(serverGdp, Math.max(1_000, clientGdp));
});

test('purchaseBundle writes per-item cosmeticReceipts for newly unlocked items and skips already-owned receipts', async () => {
  const uid = 'u_bundle_rcpt';
  const bundle = COSMETIC_BUNDLES[0];
  assert.ok(bundle && bundle.itemIds.length >= 2);
  const preOwnedId = bundle.itemIds[0];

  const store = seedPlayerStore(uid, { cash: 500_000_000, gems: 10_000 });
  const saveDoc = store.docs.get(`saves/${uid}`) as { save: Record<string, unknown> };
  saveDoc.save.cos = [preOwnedId];
  store.docs.set(`players/${uid}/cosmeticReceipts/${preOwnedId}`, {
    uid,
    itemId: preOwnedId,
    diamondsPaid: 10,
    coinsPaid: 0,
    purchasedAt: new Date(1_770_000_000_000),
  });

  const req = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { bundleId: bundle.id, txId: 'bundle_rcpt_tx_01' },
  });
  await handlePurchaseBundle(req.req, req.res, makeDeps(uid, store));
  const res = req.result();
  assert.equal(res.status, 200);
  assert.equal(res.json?.ok, true);
  for (const itemId of bundle.itemIds) {
    assert.ok(
      store.docs.has(`players/${uid}/cosmeticReceipts/${itemId}`),
      `Expected cosmeticReceipt for bundle item ${itemId}`,
    );
  }
  assert.equal(
    (store.docs.get(`players/${uid}/cosmeticReceipts/${preOwnedId}`) as Record<string, unknown>).diamondsPaid,
    10,
  );
});

test('syncSessionTick allows legitimate visible activity, detects background mining & clock tamper, and auto-expires 30m restriction', async () => {
  const uid = 'u_anticheat';
  let nowMs = 1_780_000_000_000;
  const store = seedPlayerStore(uid, { cash: 500_000, buildings: 15, hap: 75 });
  const deps = (): EconomyHandlerDeps => makeDeps(uid, store, nowMs);

  // 1. Status check shows clean account + balanceAudit
  const st1 = makeMockReqRes({ authHeader: 'Bearer valid-token', body: {} });
  await handleGetEconomyRestrictionStatus(st1.req, st1.res, deps());
  assert.equal(st1.result().status, 200);
  assert.equal((st1.result().json?.restriction as { restricted: boolean }).restricted, false);
  assert.equal((st1.result().json?.balanceAudit as { preservedWithoutReset: boolean }).preservedWithoutReset, true);

  // 2. Normal visible tab tick succeeds with zero false positives (even with 35s lag variance)
  const tick1 = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { sid: 's1', documentHidden: false, clientActiveDeltaSec: 25, clientTaxPool: 120, clientNowMs: nowMs },
  });
  await handleSyncSessionTick(tick1.req, tick1.res, deps());
  assert.equal(tick1.result().status, 200);
  assert.equal(tick1.result().json?.allowed, true);

  nowMs += 30_000;
  const tick2 = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { sid: 's1', documentHidden: false, clientActiveDeltaSec: 28, clientTaxPool: 380, clientNowMs: nowMs + 500 },
  });
  await handleSyncSessionTick(tick2.req, tick2.res, deps());
  assert.equal(tick2.result().status, 200);

  // 3. Background hidden tab attempting to mine active seconds triggers 30m restriction + violation audit log
  nowMs += 30_000;
  const cheatTick = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { sid: 's1', documentHidden: true, clientActiveDeltaSec: 25, clientTaxPool: 1_500, clientNowMs: nowMs },
  });
  await handleSyncSessionTick(cheatTick.req, cheatTick.res, deps());
  assert.equal(cheatTick.result().status, 403);
  assert.equal(cheatTick.result().json?.code, 'ECONOMY_RESTRICTED');
  const restr = cheatTick.result().json?.restriction as { restricted: boolean; remainingMs: number; violationCode: string };
  assert.equal(restr.restricted, true);
  assert.equal(restr.remainingMs, ECONOMY_RESTRICTION_DURATION_MS);
  assert.equal(restr.violationCode, 'BACKGROUND_MINING_BYPASS');
  assert.ok([...store.docs.keys()].some((k) => k.startsWith(`players/${uid}/economyViolations/`)));

  // 4. While restricted: reward claims & offline claims are blocked, yet status/account viewing remains accessible
  const claimBlocked = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { kind: 'daily_slot', rewardId: 'day_1', txId: 'blocked_claim_01' },
  });
  await handleClaimReward(claimBlocked.req, claimBlocked.res, deps());
  assert.equal(claimBlocked.result().status, 403);
  assert.equal(claimBlocked.result().json?.code, 'ECONOMY_RESTRICTED');

  const statusStillWorks = makeMockReqRes({ authHeader: 'Bearer valid-token', body: {} });
  await handleGetEconomyRestrictionStatus(statusStillWorks.req, statusStillWorks.res, deps());
  assert.equal(statusStillWorks.result().status, 200);
  assert.equal((statusStillWorks.result().json?.restriction as { restricted: boolean }).restricted, true);

  // 5. After 30 minutes elapse, restriction automatically lifts
  nowMs += ECONOMY_RESTRICTION_DURATION_MS + 1_000;
  const statusCleared = makeMockReqRes({ authHeader: 'Bearer valid-token', body: {} });
  await handleGetEconomyRestrictionStatus(statusCleared.req, statusCleared.res, deps());
  assert.equal(statusCleared.result().status, 200);
  const clearedRestr = statusCleared.result().json?.restriction as { restricted: boolean; justExpired: boolean };
  assert.equal(clearedRestr.restricted, false);
  assert.equal(clearedRestr.justExpired, true);
});

test('claimOfflineEarnings enforces 20% / 30m cap, single claim per session, and restricts client parameter spoofing', async () => {
  const uid = 'u_offline_srv';
  const nowMs = 1_780_500_000_000;
  const store = seedPlayerStore(uid, { cash: 10_000, buildings: 12, hap: 80 });
  // Set save timestamp 8 hours in the past
  const saveDoc = store.docs.get(`saves/${uid}`) as { save: Record<string, unknown> };
  saveDoc.save.t = nowMs - 8 * 3_600_000;
  saveDoc.save.offClaimT = 0;

  const deps = makeDeps(uid, store, nowMs);
  const c1 = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { txId: 'offline_claim_01', sid: 's1', clientNowMs: nowMs },
  });
  await handleClaimOfflineEarnings(c1.req, c1.res, deps);
  const r1 = c1.result();
  assert.equal(r1.status, 200);
  assert.equal(r1.json?.wasCapped, true);
  assert.equal(r1.json?.awaySec, 1_800);
  assert.equal(r1.json?.offlineRate, 0.2);
  assert.equal(r1.json?.capSec, 1_800);
  assert.equal(r1.json?.credited, Math.floor(Number(r1.json?.equivalentOnlineEarnings) * 0.2));
  assert.ok(Number(r1.json?.credited) > 0);

  // Immediate second claim with a new txId yields 0 (single claim per eligible session)
  const c2 = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { txId: 'offline_claim_02', sid: 's1', clientNowMs: nowMs + 5_000 },
  });
  await handleClaimOfflineEarnings(c2.req, c2.res, makeDeps(uid, store, nowMs + 5_000));
  assert.equal(c2.result().status, 200);
  assert.equal(c2.result().json?.credited, 0);

  // Tampered client parameters trigger 30m anti-cheat restriction
  const cheatOff = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { txId: 'offline_cheat_01', forcedAwaySec: 28_800, forcedRate: 1.0 },
  });
  await handleClaimOfflineEarnings(cheatOff.req, cheatOff.res, makeDeps(uid, store, nowMs + 10_000));
  assert.equal(cheatOff.result().status, 403);
  assert.equal(cheatOff.result().json?.code, 'ECONOMY_RESTRICTED');
});

test('economy mutations preserve lastBuddyClaimDay, reject cross-endpoint txId reuse, and block restricted boosters', async () => {
  const uid = 'u_audit_hardening';
  const nowMs = 1_781_500_000_000;
  const store = seedPlayerStore(uid, { cash: 5_000_000, gems: 500, rank: 1, buildings: 10, hap: 80 });
  const wallet = store.docs.get(`players/${uid}/private/wallet`) as Record<string, unknown>;
  wallet.lastBuddyClaimDay = '2026-06-15';

  // 1. Rank promotion preserves lastBuddyClaimDay on wallet overwrite
  const promo = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { targetRank: 2, txId: 'shared_audit_tx_01' },
  });
  await handlePromoteRank(promo.req, promo.res, makeDeps(uid, store, nowMs));
  assert.equal(promo.result().status, 200);
  assert.equal(store.docs.get(`players/${uid}/private/wallet`)?.lastBuddyClaimDay, '2026-06-15');

  // 2. Reusing same txId across a different endpoint or target rejects with 409 TX_ID_MISMATCH
  const crossReuse = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { boosterId: BOOSTERS[0].id, txId: 'shared_audit_tx_01' },
  });
  await handlePurchaseBooster(crossReuse.req, crossReuse.res, makeDeps(uid, store, nowMs));
  assert.equal(crossReuse.result().status, 409);
  assert.equal(crossReuse.result().json?.code, 'TX_ID_MISMATCH');

  // 3. Active economy restriction blocks handlePurchaseBooster with 403 ECONOMY_RESTRICTED
  store.docs.set(`players/${uid}/private/economyRestriction`, {
    uid,
    active: true,
    restrictedAtMs: nowMs - 1_000,
    restrictedUntilMs: nowMs + ECONOMY_RESTRICTION_DURATION_MS,
    violationCode: 'CLOCK_TAMPER',
    reason: 'Restricted during safeguard check.',
  });
  const blockedBoost = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { boosterId: BOOSTERS[0].id, txId: 'boost_blocked_tx_01' },
  });
  await handlePurchaseBooster(blockedBoost.req, blockedBoost.res, makeDeps(uid, store, nowMs));
  assert.equal(blockedBoost.result().status, 403);
  assert.equal(blockedBoost.result().json?.code, 'ECONOMY_RESTRICTED');
});

test('403 fix: affected economy routes return 503 ADMIN_NOT_CONFIGURED (not 403) when Admin SDK is missing, while blocking unauthenticated 401 and bad origins 403', async () => {
  const uid = 'u_no_admin_env';
  const nowMs = 1_782_000_000_000;
  const store = seedPlayerStore(uid, { cash: 5_000_000, gems: 500, buildings: 30, hap: 80 });
  const permDeniedDb: DbAdapter = {
    ...makeMockDb(store),
    async getDoc() {
      throw Object.assign(new Error('PERMISSION_DENIED: Missing or insufficient permissions.'), {
        code: 'PERMISSION_DENIED',
        httpStatus: 403,
      });
    },
    async runTransaction() {
      throw Object.assign(new Error('PERMISSION_DENIED: Missing or insufficient permissions.'), {
        code: 'PERMISSION_DENIED',
        httpStatus: 403,
      });
    },
  };
  const noAdminDeps: EconomyHandlerDeps = {
    verifyAuth: async (hdr) => (hdr === 'Bearer valid-token' ? { uid, idToken: 'valid-token' } : null),
    createDb: () => permDeniedDb,
    isAdminConfigured: () => false,
    nowFn: () => nowMs,
  };

  const affectedCalls: Array<{
    name: string;
    run: (req: ApiRequest, res: ApiResponse, d: EconomyHandlerDeps) => Promise<void>;
    body: Record<string, unknown>;
  }> = [
    {
      name: 'sync-session-tick',
      run: handleSyncSessionTick,
      body: { sid: 's1', documentHidden: false, clientActiveDeltaSec: 15, clientTaxPool: 120, clientNowMs: nowMs },
    },
    {
      name: 'claim-reward',
      run: handleClaimReward,
      body: { kind: 'daily_slot', rewardId: 'day_1', txId: 'no_admin_claim_01' },
    },
    {
      name: 'claim-offline',
      run: handleClaimOfflineEarnings,
      body: { txId: 'no_admin_offline_01', sid: 's1', clientNowMs: nowMs },
    },
    {
      name: 'purchase-sticker',
      run: handlePurchaseSticker,
      body: { mode: 'crate_gems', txId: 'no_admin_sticker_01' },
    },
    {
      name: 'purchase-queue-subscription',
      run: handlePurchaseQueueSubscription,
      body: { tierId: QUEUE_SUBSCRIPTIONS[0].id, txId: 'no_admin_qsub_01' },
    },
  ];

  for (const entry of affectedCalls) {
    // 1. Unauthenticated must still fail with 401
    const unauth = makeMockReqRes({ body: entry.body });
    await entry.run(unauth.req, unauth.res, noAdminDeps);
    assert.equal(unauth.result().status, 401, `${entry.name} unauthenticated must be 401`);

    // 2. Disallowed origin must still fail with 403 ORIGIN_NOT_ALLOWED
    const badOrigin = makeMockReqRes({
      origin: 'https://evil-attacker.example',
      authHeader: 'Bearer valid-token',
      body: entry.body,
    });
    await entry.run(badOrigin.req, badOrigin.res, noAdminDeps);
    assert.equal(badOrigin.result().status, 403, `${entry.name} disallowed origin must be 403`);
    assert.equal(badOrigin.result().json?.code, 'ORIGIN_NOT_ALLOWED');

    // 3. Authenticated with missing Admin SDK must return 503 ADMIN_NOT_CONFIGURED (never 403)
    const noAdmin = makeMockReqRes({
      authHeader: 'Bearer valid-token',
      body: entry.body,
    });
    await entry.run(noAdmin.req, noAdmin.res, noAdminDeps);
    assert.equal(noAdmin.result().status, 503, `${entry.name} without Admin SDK must be 503`);
    assert.equal(noAdmin.result().json?.code, 'ADMIN_NOT_CONFIGURED');
    assert.ok(typeof noAdmin.result().json?.adminConfigIssue === 'string');
  }

  // Read-only restriction-status degrades cleanly to 200 without throwing 403
  const st = makeMockReqRes({ authHeader: 'Bearer valid-token', body: {} });
  await handleGetEconomyRestrictionStatus(st.req, st.res, noAdminDeps);
  assert.equal(st.result().status, 200);
});

test('403 fix: syncSessionTick allows visible-to-hidden tab-switch tax flush without false BACKGROUND_MINING_BYPASS while still blocking real hidden mining', async () => {
  const uid = 'u_tab_switch';
  let nowMs = 1_782_500_000_000;
  const store = seedPlayerStore(uid, { cash: 500_000, buildings: 30, hap: 85 });
  const deps = (): EconomyHandlerDeps => makeDeps(uid, store, nowMs);

  // 1. Visible active tick establishes session baseline
  const t1 = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { sid: 's1', documentHidden: false, clientActiveDeltaSec: 20, clientTaxPool: 100, clientNowMs: nowMs },
  });
  await handleSyncSessionTick(t1.req, t1.res, deps());
  assert.equal(t1.result().status, 200);
  assert.equal(store.docs.get(`players/${uid}/private/economySession`)?.lastTickHidden, false);

  // 2. User switches tabs 10s later: client flushes documentHidden:true, clientActiveDeltaSec:0,
  //    carrying taxPool (+800 coins > 100) legitimately accrued during those visible 10 seconds
  nowMs += 10_000;
  const tabHideFlush = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { sid: 's1', documentHidden: true, clientActiveDeltaSec: 0, clientTaxPool: 900, clientNowMs: nowMs },
  });
  await handleSyncSessionTick(tabHideFlush.req, tabHideFlush.res, deps());
  assert.equal(tabHideFlush.result().status, 200);
  assert.equal(tabHideFlush.result().json?.allowed, true);
  assert.equal(store.docs.get(`players/${uid}/private/economySession`)?.lastTickHidden, true);

  // 3. Consecutive hidden tick where taxPool STILL grows > 100 (actual background mining) MUST still block with 403!
  nowMs += 15_000;
  const hiddenMining = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { sid: 's1', documentHidden: true, clientActiveDeltaSec: 0, clientTaxPool: 1_500, clientNowMs: nowMs },
  });
  await handleSyncSessionTick(hiddenMining.req, hiddenMining.res, deps());
  assert.equal(hiddenMining.result().status, 403);
  assert.equal(hiddenMining.result().json?.code, 'ECONOMY_RESTRICTED');
  assert.equal(
    (hiddenMining.result().json?.restriction as { violationCode: string }).violationCode,
    'BACKGROUND_MINING_BYPASS',
  );
});

test('Live HTTP server test: authenticated 200 OK and unauthenticated 401 across all 5 affected economy endpoints', async () => {
  const http = await import('node:http');
  const uid = 'u_http_ok';
  const nowMs = 1_783_000_000_000;
  const store = seedPlayerStore(uid, { cash: 5_000_000, gems: 1_500, buddyCoins: 50, buildings: 100, hap: 85, rank: 6 });
  const saveDoc = store.docs.get(`saves/${uid}`) as { save: Record<string, unknown> };
  saveDoc.save.t = nowMs - 3_600_000;
  saveDoc.save.offClaimT = 0;

  const deps: EconomyHandlerDeps = {
    verifyAuth: async (hdr) => (hdr === 'Bearer http-valid-tok' ? { uid, idToken: 'http-valid-tok' } : null),
    createDb: () => makeMockDb(store),
    isAdminConfigured: () => true,
    nowFn: () => nowMs,
    rng: () => 0.25,
  };

  const server = http.createServer(async (nodeReq, nodeRes) => {
    const chunks: Buffer[] = [];
    for await (const c of nodeReq) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
    const raw = Buffer.concat(chunks).toString('utf8');
    const req = Object.assign(nodeReq, {
      body: raw ? JSON.parse(raw) : {},
      query: {},
    }) as unknown as ApiRequest;
    const res = Object.assign(nodeRes, {
      status(code: number) {
        nodeRes.statusCode = code;
        return res;
      },
      json(payload: unknown) {
        if (!nodeRes.getHeader('content-type')) nodeRes.setHeader('Content-Type', 'application/json');
        nodeRes.end(JSON.stringify(payload));
      },
      send(txt: string | Buffer) {
        nodeRes.end(txt);
      },
    }) as unknown as ApiResponse;

    const url = (nodeReq.url || '').split('?')[0];
    if (url === '/api/economy/sync-session-tick') return handleSyncSessionTick(req, res, deps);
    if (url === '/api/economy/claim-reward') return handleClaimReward(req, res, deps);
    if (url === '/api/economy/claim-offline') return handleClaimOfflineEarnings(req, res, deps);
    if (url === '/api/economy/purchase-sticker') return handlePurchaseSticker(req, res, deps);
    if (url === '/api/economy/purchase-queue-subscription') return handlePurchaseQueueSubscription(req, res, deps);
    nodeRes.statusCode = 404;
    nodeRes.end();
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const cases: Array<{ path: string; body: Record<string, unknown> }> = [
      {
        path: '/api/economy/sync-session-tick',
        body: { sid: 's_http', documentHidden: false, clientActiveDeltaSec: 15, clientTaxPool: 120, clientNowMs: nowMs },
      },
      {
        path: '/api/economy/claim-reward',
        body: { kind: 'daily_slot', rewardId: 'day_1', txId: 'http_rew_01', sid: 's_http' },
      },
      {
        path: '/api/economy/claim-offline',
        body: { txId: 'http_off_01', sid: 's_http', clientNowMs: nowMs },
      },
      {
        path: '/api/economy/purchase-sticker',
        body: { mode: 'crate_gems', txId: 'http_stk_01', sid: 's_http' },
      },
      {
        path: '/api/economy/purchase-queue-subscription',
        body: { tierId: QUEUE_SUBSCRIPTIONS[0].id, txId: 'http_qsub_01', sid: 's_http' },
      },
    ];

    for (const c of cases) {
      const rUnauth = await fetch(`${baseUrl}${c.path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'https://countryeconomysimulator.vercel.app' },
        body: JSON.stringify(c.body),
      });
      assert.equal(rUnauth.status, 401, `${c.path} unauthenticated must be 401`);

      const rOk = await fetch(`${baseUrl}${c.path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://countryeconomysimulator.vercel.app',
          Authorization: 'Bearer http-valid-tok',
        },
        body: JSON.stringify(c.body),
      });
      assert.equal(rOk.status, 200, `${c.path} authenticated must return 200`);
      const json = (await rOk.json()) as { ok?: boolean };
      assert.equal(json.ok, true);
    }
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('syncSessionTick avoids false-positive 403 on unsaved upgrades/decrees and rapid visibility bounces while blocking real multiplier cheats', async () => {
  const uid = 'u_no_false_403';
  let nowMs = 1_784_000_000_000;
  const store = seedPlayerStore(uid, { cash: 5_000_000, buildings: 10, hap: 80 });
  const deps = (): EconomyHandlerDeps => makeDeps(uid, store, nowMs);

  // 1. Initial visible baseline tick
  const t1 = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { sid: 's_nf', documentHidden: false, clientActiveDeltaSec: 15, clientTaxPool: 1_000, clientNowMs: nowMs },
  });
  await handleSyncSessionTick(t1.req, t1.res, deps());
  assert.equal(t1.result().status, 200);

  // 2. Legitimate Cabinet Decree / local building upgrades before 15s cloud sync raises taxPool by +25,000 -> must NOT false ban!
  nowMs += 20_000;
  const tDecree = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { sid: 's_nf', documentHidden: false, clientActiveDeltaSec: 20, clientTaxPool: 26_000, clientNowMs: nowMs },
  });
  await handleSyncSessionTick(tDecree.req, tDecree.res, deps());
  assert.equal(tDecree.result().status, 200);

  // 3. Hidden flush followed by a rapid <2s duplicate hidden bounce must NOT false-trigger BACKGROUND_MINING_BYPASS
  nowMs += 5_000;
  const hide1 = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { sid: 's_nf', documentHidden: true, clientActiveDeltaSec: 0, clientTaxPool: 26_400, clientNowMs: nowMs },
  });
  await handleSyncSessionTick(hide1.req, hide1.res, deps());
  assert.equal(hide1.result().status, 200);

  nowMs += 1_000;
  const hideBounce = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { sid: 's_nf', documentHidden: true, clientActiveDeltaSec: 0, clientTaxPool: 26_650, clientNowMs: nowMs },
  });
  await handleSyncSessionTick(hideBounce.req, hideBounce.res, deps());
  assert.equal(hideBounce.result().status, 200);

  // 4. Impossible memory-tampered taxPool jump (+50,000,000 in 25s on small account) STILL blocks with 403 ECONOMY_RESTRICTED
  nowMs += 25_000;
  const cheatMult = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { sid: 's_nf', documentHidden: false, clientActiveDeltaSec: 25, clientTaxPool: 50_026_650, clientNowMs: nowMs },
  });
  await handleSyncSessionTick(cheatMult.req, cheatMult.res, deps());
  assert.equal(cheatMult.result().status, 403);
  assert.equal(cheatMult.result().json?.code, 'ECONOMY_RESTRICTED');
  assert.equal(
    (cheatMult.result().json?.restriction as { violationCode: string }).violationCode,
    'MULTIPLIER_OR_MULTI_TAB_EXPLOIT',
  );
});

test('Permanent Anti-Repeat: one-time rewards create lock docs & persistent claim history, resist missing save flags, while daily/weekly cycles rotate cleanly', async () => {
  const uid = 'u_perm_lock';
  let nowMs = 1_785_000_000_000;
  const store = seedPlayerStore(uid, { cash: 10_000_000, gems: 250, buddyCoins: 15, rank: 8, buildings: 100, hap: 90 });

  // Seed a legacy pre-patch save flag for ACHIEVEMENTS[1] (simulates historical player prior to rewardClaims rollout)
  const achLegacy = ACHIEVEMENTS[1];
  const achNew = ACHIEVEMENTS[0];
  const saveWrapper = store.docs.get(`saves/${uid}`) as { save: Record<string, unknown> };
  saveWrapper.save.achievements = { [achLegacy.id]: 1 };
  const prevGx = (saveWrapper.save.gx as Record<string, unknown>) || {};
  saveWrapper.save.gx = { ...prevGx, lvl: { ...((prevGx.lvl as Record<string, number>) || {}), farms: 10 } };

  // 1. Claim achNew -> records canonical lock doc, txId, category, and metadata
  const c1 = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { kind: 'achievement', rewardId: achNew.id, txId: 'tx_perm_ach_01' },
  });
  await handleClaimReward(c1.req, c1.res, makeDeps(uid, store, nowMs));
  assert.equal(c1.result().status, 200);
  const canonAchKey = getStandardRewardCanonicalKey('achievement', achNew.id);
  const lockDocId = canonicalDocIdFromKey(canonAchKey);
  assert.equal(c1.result().json?.canonicalRewardKey, canonAchKey);
  assert.ok(store.docs.has(`players/${uid}/rewardClaims/achievement_${achNew.id}`));
  assert.ok(store.docs.has(`players/${uid}/rewardClaims/${lockDocId}`));
  const claimRec = c1.result().json?.claimRecord as { txId: string; repeatable: boolean; category: string };
  assert.equal(claimRec.txId, 'tx_perm_ach_01');
  assert.equal(claimRec.repeatable, false);
  assert.equal(claimRec.category, 'achievement');

  // Even if legacy receipt & save flag are somehow wiped, canonical lock doc STILL permanently blocks re-claim!
  store.docs.delete(`players/${uid}/rewardClaims/achievement_${achNew.id}`);
  const reloadedSave = store.docs.get(`saves/${uid}`) as { save: Record<string, unknown> };
  const unpackedSave = migrateState(reloadedSave.save as never, nowMs);
  if (unpackedSave.achievements) delete unpackedSave.achievements[achNew.id];
  reloadedSave.save = cleanSavePayload(unpackedSave, nowMs) as unknown as Record<string, unknown>;

  const replayBlocked = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { kind: 'achievement', rewardId: achNew.id, txId: 'tx_perm_ach_replay_02' },
  });
  await handleClaimReward(replayBlocked.req, replayBlocked.res, makeDeps(uid, store, nowMs));
  assert.equal(replayBlocked.result().status, 400);
  assert.equal(replayBlocked.result().json?.code, 'ALREADY_CLAIMED');

  // 2. Claim a repeatable Daily Vault on Day 1, blocked again same Day 1, succeeds cleanly on Day 2 (next cycle)
  const day1Claim = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { kind: 'daily_slot', rewardId: 'day_1', txId: 'tx_cycle_day1' },
  });
  await handleClaimReward(day1Claim.req, day1Claim.res, makeDeps(uid, store, nowMs));
  assert.equal(day1Claim.result().status, 200);

  const day1Dup = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { kind: 'daily_slot', rewardId: 'day_1', txId: 'tx_cycle_day1_dup' },
  });
  await handleClaimReward(day1Dup.req, day1Dup.res, makeDeps(uid, store, nowMs + 60_000));
  assert.equal(day1Dup.result().status, 400);
  assert.equal(day1Dup.result().json?.code, 'ALREADY_CLAIMED');

  nowMs += 86_400_000;
  const day2Claim = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { kind: 'daily_slot', rewardId: 'day_2', txId: 'tx_cycle_day2' },
  });
  await handleClaimReward(day2Claim.req, day2Claim.res, makeDeps(uid, store, nowMs));
  assert.equal(day2Claim.result().status, 200);

  // 3. GET /api/economy/claim-history reconciles both lock docs & legacy save flags cleanly with zero reset to balances
  const cashBeforeHist = (store.docs.get(`players/${uid}/private/wallet`) as { cash: number }).cash;
  const gemsBeforeHist = (store.docs.get(`players/${uid}/private/wallet`) as { gems: number }).gems;
  const histReq = makeMockReqRes({
    method: 'GET',
    authHeader: 'Bearer valid-token',
  });
  await handleGetClaimHistory(histReq.req, histReq.res, makeDeps(uid, store, nowMs));
  assert.equal(histReq.result().status, 200);
  const canonKeys = histReq.result().json?.claimedCanonicalKeys as string[];
  const missingFlags = histReq.result().json?.missingSaveFlags as { achievements: string[] };
  assert.ok(canonKeys.includes(canonAchKey));
  assert.ok(canonKeys.includes(getStandardRewardCanonicalKey('achievement', achLegacy.id)));
  assert.ok(missingFlags.achievements.includes(achNew.id));
  assert.equal((store.docs.get(`players/${uid}/private/wallet`) as { cash: number }).cash, cashBeforeHist);
  assert.equal((store.docs.get(`players/${uid}/private/wallet`) as { gems: number }).gems, gemsBeforeHist);
});

test('handlePurchaseThemeTrial deducts Diamonds atomically and activates/blocks duplicate 2h and 3d trials', async () => {
  const uid = 'u_theme_trial';
  const nowMs = 1_786_000_000_000;
  const store = seedPlayerStore(uid, { cash: 500_000, gems: 300, rank: 2 });

  const badReq = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { themeId: 'midnight_galaxy', durationKey: '2h', txId: 'tx_trial_bad' },
  });
  await handlePurchaseThemeTrial(badReq.req, badReq.res, makeDeps(uid, store, nowMs));
  assert.equal(badReq.result().status, 400);

  const okReq = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { themeId: 'claymorphism', durationKey: '2h', txId: 'tx_trial_clay_2h' },
  });
  await handlePurchaseThemeTrial(okReq.req, okReq.res, makeDeps(uid, store, nowMs));
  assert.equal(okReq.result().status, 200);
  const resJson = okReq.result().json!;
  assert.equal(resJson.ok, true);
  assert.ok((resJson.nextGems as number) < 300);
  assert.equal((resJson.nextThemeTrial as { themeId: string; durationKey: string }).themeId, 'claymorphism');
  assert.equal((resJson.nextThemeTrial as { themeId: string; durationKey: string }).durationKey, '2h');

  const dupReq = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { themeId: 'claymorphism', durationKey: '2h', txId: 'tx_trial_clay_2h_dup' },
  });
  await handlePurchaseThemeTrial(dupReq.req, dupReq.res, makeDeps(uid, store, nowMs + 1000));
  assert.equal(dupReq.result().status, 400);
});

test('PRODUCTION_TIMER_MANIPULATION false-positive prevention: app updates, SW reloads, 6-theme switches, offline reconnects, wake-from-sleep, and txId retries never restrict legitimate players', async () => {
  const uid = 'u_legit_resilience';
  let nowMs = 1_786_500_000_000;
  const store = seedPlayerStore(uid, { cash: 5_000_000, gems: 1_000, rank: 4, buildings: 30, hap: 85 });
  const depsWithVersion = (appVersion: string): EconomyHandlerDeps => ({
    ...makeDeps(uid, store, nowMs),
  });
  const withVersionHeader = (
    p: { authHeader?: string; body?: unknown },
    appVersion: string,
  ) => {
    const mock = makeMockReqRes(p);
    mock.req.headers['x-cety-app-version'] = appVersion;
    return mock;
  };

  // 1. Initial active session tick on v2.19.0
  const t1 = withVersionHeader(
    {
      authHeader: 'Bearer valid-token',
      body: {
        sid: 'sid_tab_1',
        tickSeq: 1,
        txId: 'tick_legit_0001',
        documentHidden: false,
        clientActiveDeltaSec: 25,
        clientTaxPool: 150,
        clientNowMs: nowMs,
      },
    },
    '2.19.0',
  );
  await handleSyncSessionTick(t1.req, t1.res, depsWithVersion('2.19.0'));
  assert.equal(t1.result().status, 200);
  assert.equal(t1.result().json?.allowed, true);
  assert.equal(t1.result().json?.activeSecToday, 25);

  // 2. Network retry of the exact same txId immediately afterwards -> idempotent 200 (zero double counting, zero false ban)
  nowMs += 200;
  const t1Retry = withVersionHeader(
    {
      authHeader: 'Bearer valid-token',
      body: {
        sid: 'sid_tab_1',
        tickSeq: 1,
        txId: 'tick_legit_0001',
        documentHidden: false,
        clientActiveDeltaSec: 25,
        clientTaxPool: 150,
        clientNowMs: nowMs,
      },
    },
    '2.19.0',
  );
  await handleSyncSessionTick(t1Retry.req, t1Retry.res, depsWithVersion('2.19.0'));
  assert.equal(t1Retry.result().status, 200);
  assert.equal(t1Retry.result().json?.idempotentReplay, true);
  assert.equal(t1Retry.result().json?.syncStatus, 'idempotent_replay');
  assert.equal(t1Retry.result().json?.activeSecToday, 25);

  // 3. Frequent game update / SW activation / page reload (sid changes + appVersion upgrades -> 2.19.1) even with 50s buffered delta after short gap
  nowMs += 2_000;
  const tUpdateReload = withVersionHeader(
    {
      authHeader: 'Bearer valid-token',
      body: {
        sid: 'sid_tab_2',
        tickSeq: 1,
        txId: 'tick_legit_0002',
        documentHidden: false,
        clientActiveDeltaSec: 50,
        clientTaxPool: 300,
        clientNowMs: nowMs,
        syncReason: 'app_update_reload',
      },
    },
    '2.19.1',
  );
  await handleSyncSessionTick(tUpdateReload.req, tUpdateReload.res, depsWithVersion('2.19.1'));
  assert.equal(tUpdateReload.result().status, 200);
  assert.equal(tUpdateReload.result().json?.allowed, true);
  assert.equal(tUpdateReload.result().json?.syncStatus, 'resynced');
  assert.equal((tUpdateReload.result().json?.restriction as { restricted: boolean }).restricted, false);

  // 4. Switching between all 6 UI themes + periodic sync ticks across active play
  for (let i = 0; i < 6; i += 1) {
    nowMs += 25_000;
    const tTheme = withVersionHeader(
      {
        authHeader: 'Bearer valid-token',
        body: {
          sid: 'sid_tab_2',
          tickSeq: i + 2,
          txId: `tick_theme_000${i}`,
          documentHidden: false,
          clientActiveDeltaSec: 25,
          clientTaxPool: 400 + (i + 1) * 120,
          clientNowMs: nowMs,
        },
      },
      '2.19.1',
    );
    await handleSyncSessionTick(tTheme.req, tTheme.res, depsWithVersion('2.19.1'));
    assert.equal(tTheme.result().status, 200);
    assert.equal(tTheme.result().json?.allowed, true);
  }

  // 5. Wake-from-sleep race: save.t was 15m old -> handleClaimOfflineEarnings bumps lastActiveTickMs,
  //    then overlapping buffered tick arrives 500ms later -> resynced cleanly without false ban!
  const saveDoc = store.docs.get(`saves/${uid}`) as { save: Record<string, unknown> };
  nowMs += 900_000;
  saveDoc.save.t = nowMs - 900_000;
  const offWake = withVersionHeader(
    {
      authHeader: 'Bearer valid-token',
      body: { sid: 'sid_tab_2', txId: 'offline_wake_01', clientNowMs: nowMs },
    },
    '2.19.1',
  );
  await handleClaimOfflineEarnings(offWake.req, offWake.res, depsWithVersion('2.19.1'));
  assert.equal(offWake.result().status, 200);

  nowMs += 500;
  const postWakeOverlap = withVersionHeader(
    {
      authHeader: 'Bearer valid-token',
      body: {
        sid: 'sid_tab_2',
        tickSeq: 8,
        txId: 'tick_wake_overlap',
        documentHidden: false,
        clientActiveDeltaSec: 52,
        clientTaxPool: 1_200,
        clientNowMs: nowMs,
      },
    },
    '2.19.1',
  );
  await handleSyncSessionTick(postWakeOverlap.req, postWakeOverlap.res, depsWithVersion('2.19.1'));
  assert.equal(postWakeOverlap.result().status, 200);
  assert.equal(postWakeOverlap.result().json?.syncStatus, 'resynced');
  assert.equal(store.docs.has(`players/${uid}/private/economyRestriction`), false);

  // 6. Stale out-of-order tickSeq arriving late on same session -> resynced cleanly
  nowMs += 1_000;
  const staleTick = withVersionHeader(
    {
      authHeader: 'Bearer valid-token',
      body: {
        sid: 'sid_tab_2',
        tickSeq: 5,
        txId: 'tick_stale_seq_05',
        documentHidden: false,
        clientActiveDeltaSec: 25,
        clientTaxPool: 1_200,
        clientNowMs: nowMs,
      },
    },
    '2.19.1',
  );
  await handleSyncSessionTick(staleTick.req, staleTick.res, depsWithVersion('2.19.1'));
  assert.equal(staleTick.result().status, 200);
  assert.equal(staleTick.result().json?.syncStatus, 'resynced');

  // 7. Backward client device clock lag (>5m behind server) -> resynced cleanly with authoritative serverNowMs
  nowMs += 25_000;
  const behindClock = withVersionHeader(
    {
      authHeader: 'Bearer valid-token',
      body: {
        sid: 'sid_tab_2',
        tickSeq: 9,
        txId: 'tick_clock_behind',
        documentHidden: false,
        clientActiveDeltaSec: 25,
        clientTaxPool: 1_300,
        clientNowMs: nowMs - 900_000,
      },
    },
    '2.19.1',
  );
  await handleSyncSessionTick(behindClock.req, behindClock.res, depsWithVersion('2.19.1'));
  assert.equal(behindClock.result().status, 200);
  assert.equal(behindClock.result().json?.serverNowMs, nowMs);
  assert.equal(behindClock.result().json?.syncStatus, 'resynced');

  // Structured diagnostics were recorded in private/economyAbuse with 0 false bans
  const abuseDoc = store.docs.get(`players/${uid}/private/economyAbuse`) as {
    violationCount: number;
    discrepancyCount: number;
    recentSyncDiscrepancies: Array<Record<string, unknown>>;
  };
  assert.equal(abuseDoc.violationCount, 0);
  assert.ok(abuseDoc.discrepancyCount >= 4);
  assert.ok(abuseDoc.recentSyncDiscrepancies.every((d) => d.detectionId && d.serverTimestampMs && d.sessionId));
});

test('Anti-cheat enforcement: catches real timer speed-hacks, repeated clock anomalies, txId parameter spoofing, and save timestamp backdating with full diagnostics', async () => {
  // PoC 1: Extreme single-tick speed hack (claiming 150s active play in 10s elapsed wall clock) -> immediate 30m ban
  {
    const uid = 'u_poc_extreme_speed';
    let nowMs = 1_787_000_000_000;
    const store = seedPlayerStore(uid, { cash: 500_000, buildings: 20, hap: 80 });
    const deps = () => makeDeps(uid, store, nowMs);

    const t0 = makeMockReqRes({
      authHeader: 'Bearer valid-token',
      body: { sid: 's_cheat', tickSeq: 1, txId: 'cheat_seed_01', documentHidden: false, clientActiveDeltaSec: 25, clientTaxPool: 100, clientNowMs: nowMs },
    });
    await handleSyncSessionTick(t0.req, t0.res, deps());
    assert.equal(t0.result().status, 200);

    nowMs += 10_000;
    const speedHack = makeMockReqRes({
      authHeader: 'Bearer valid-token',
      body: { sid: 's_cheat', tickSeq: 2, txId: 'cheat_speed_02', documentHidden: false, clientActiveDeltaSec: 150, clientTaxPool: 1_500, clientNowMs: nowMs },
    });
    await handleSyncSessionTick(speedHack.req, speedHack.res, deps());
    assert.equal(speedHack.result().status, 403);
    assert.equal(speedHack.result().json?.code, 'ECONOMY_RESTRICTED');
    assert.equal(
      (speedHack.result().json?.restriction as { violationCode: string }).violationCode,
      'PRODUCTION_TIMER_MANIPULATION',
    );
    const violKey = [...store.docs.keys()].find((k) => k.startsWith(`players/${uid}/economyViolations/`))!;
    assert.ok(violKey);
    const violDoc = store.docs.get(violKey) as { evidence: { diagnostic: Record<string, unknown> } };
    assert.equal(violDoc.evidence.diagnostic.syncStatus, 'confirmed_violation');
    assert.equal(violDoc.evidence.diagnostic.confidence, 'high');
    assert.equal(violDoc.evidence.diagnostic.sessionId, 's_cheat');
    assert.equal(violDoc.evidence.diagnostic.requestId, 'cheat_speed_02');
  }

  // PoC 2: Subtle sustained 2.5x speed hack (65s every 25s): strike 1 safely clamps + logs discrepancy, strike 2 confirms PRODUCTION_TIMER_MANIPULATION
  {
    const uid = 'u_poc_sustained_speed';
    let nowMs = 1_787_100_000_000;
    const store = seedPlayerStore(uid, { cash: 500_000, buildings: 20, hap: 80 });
    const deps = () => makeDeps(uid, store, nowMs);

    const t0 = makeMockReqRes({
      authHeader: 'Bearer valid-token',
      body: { sid: 's_sus', tickSeq: 1, txId: 'sus_tx_0001', documentHidden: false, clientActiveDeltaSec: 25, clientTaxPool: 100, clientNowMs: nowMs },
    });
    await handleSyncSessionTick(t0.req, t0.res, deps());
    assert.equal(t0.result().status, 200);

    // Strike 1: 65s over 25s -> clamped cleanly to <= 25s, resynced, no ban yet
    nowMs += 25_000;
    const strike1 = makeMockReqRes({
      authHeader: 'Bearer valid-token',
      body: { sid: 's_sus', tickSeq: 2, txId: 'sus_tx_0002', documentHidden: false, clientActiveDeltaSec: 65, clientTaxPool: 400, clientNowMs: nowMs },
    });
    await handleSyncSessionTick(strike1.req, strike1.res, deps());
    assert.equal(strike1.result().status, 200);
    assert.equal(strike1.result().json?.syncStatus, 'resynced');
    assert.ok(Number(strike1.result().json?.activeSecToday) <= 50);

    // Strike 2: repeats impossible 65s over another 25s -> CONFIRMED ban!
    nowMs += 25_000;
    const strike2 = makeMockReqRes({
      authHeader: 'Bearer valid-token',
      body: { sid: 's_sus', tickSeq: 3, txId: 'sus_tx_0003', documentHidden: false, clientActiveDeltaSec: 65, clientTaxPool: 700, clientNowMs: nowMs },
    });
    await handleSyncSessionTick(strike2.req, strike2.res, deps());
    assert.equal(strike2.result().status, 403);
    assert.equal(
      (strike2.result().json?.restriction as { violationCode: string }).violationCode,
      'PRODUCTION_TIMER_MANIPULATION',
    );
  }

  // PoC 3: txId reuse with mutated telemetry (replay tampering) rejects with 409 TX_ID_MISMATCH
  {
    const uid = 'u_poc_tx_tamper';
    let nowMs = 1_787_200_000_000;
    const store = seedPlayerStore(uid, { cash: 500_000, buildings: 20, hap: 80 });
    const deps = () => makeDeps(uid, store, nowMs);

    const t0 = makeMockReqRes({
      authHeader: 'Bearer valid-token',
      body: { sid: 's_tx', tickSeq: 1, txId: 'shared_tick_tx_99', documentHidden: false, clientActiveDeltaSec: 15, clientTaxPool: 80, clientNowMs: nowMs },
    });
    await handleSyncSessionTick(t0.req, t0.res, deps());
    assert.equal(t0.result().status, 200);

    nowMs += 5_000;
    const spoofedReplay = makeMockReqRes({
      authHeader: 'Bearer valid-token',
      body: { sid: 's_tx', tickSeq: 2, txId: 'shared_tick_tx_99', documentHidden: false, clientActiveDeltaSec: 25, clientTaxPool: 80, clientNowMs: nowMs },
    });
    await handleSyncSessionTick(spoofedReplay.req, spoofedReplay.res, deps());
    assert.equal(spoofedReplay.result().status, 409);
    assert.equal(spoofedReplay.result().json?.code, 'TX_ID_MISMATCH');
  }

  // PoC 4: Active-session saves/{uid}.t backdating attempt to farm offline earnings yields 0 credited coins
  {
    const uid = 'u_poc_save_backdate';
    let nowMs = 1_787_300_000_000;
    const store = seedPlayerStore(uid, { cash: 100_000, buildings: 25, hap: 85 });
    const deps = () => makeDeps(uid, store, nowMs);

    const t0 = makeMockReqRes({
      authHeader: 'Bearer valid-token',
      body: { sid: 's_active', tickSeq: 1, txId: 'active_01', documentHidden: false, clientActiveDeltaSec: 25, clientTaxPool: 100, clientNowMs: nowMs },
    });
    await handleSyncSessionTick(t0.req, t0.res, deps());
    assert.equal(t0.result().status, 200);

    nowMs += 90_000;
    const t1 = makeMockReqRes({
      authHeader: 'Bearer valid-token',
      body: { sid: 's_active', tickSeq: 2, txId: 'active_02', documentHidden: false, clientActiveDeltaSec: 25, clientTaxPool: 250, clientNowMs: nowMs },
    });
    await handleSyncSessionTick(t1.req, t1.res, deps());
    assert.equal(t1.result().status, 200);

    // Hacker mutates saves/{uid}.t to 8h ago right after active tick and calls claimOfflineEarnings
    const saveDoc = store.docs.get(`saves/${uid}`) as { save: Record<string, unknown> };
    saveDoc.save.t = nowMs - 8 * 3_600_000;
    saveDoc.save.offClaimT = 0;

    nowMs += 10_000;
    const claimAttempt = makeMockReqRes({
      authHeader: 'Bearer valid-token',
      body: { sid: 's_active', txId: 'claim_backdate_01', clientNowMs: nowMs },
    });
    await handleClaimOfflineEarnings(claimAttempt.req, claimAttempt.res, deps());
    assert.equal(claimAttempt.result().status, 200);
    assert.equal(claimAttempt.result().json?.credited, 0);
  }
});

test('Premium Theme Trial server audit: authoritative 2h/3d real-time ledger, anti-tamper override, idempotency, overlap block, and permanent upgrade', async () => {
  const uid = 'u_theme_trial_audit';
  let nowMs = 1_791_000_000_000;
  const store = seedPlayerStore(uid, { gems: 1_200, cash: 5_000_000 });
  const deps = () => makeDeps(uid, store, nowMs);

  // 1. Activate 2h Liquid Glass trial -> server sets exact 2h expiration and records server-only ledger
  const buy2h = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { sid: 's_trial_1', themeId: 'liquid_glass', durationKey: '2h', txId: 'trial_tx_01' },
  });
  await handlePurchaseThemeTrial(buy2h.req, buy2h.res, deps());
  assert.equal(buy2h.result().status, 200);
  assert.equal(buy2h.result().json?.serverNowMs, nowMs);
  const trial2h = buy2h.result().json?.nextThemeTrial as {
    themeId: string;
    durationKey: string;
    startedAtMs: number;
    expiresAtMs: number;
  };
  assert.equal(trial2h.themeId, 'liquid_glass');
  assert.equal(trial2h.durationKey, '2h');
  assert.equal(trial2h.startedAtMs, nowMs);
  assert.equal(trial2h.expiresAtMs, nowMs + 2 * 60 * 60 * 1000);
  const gemsAfter2h = Number(buy2h.result().json?.nextGems);
  assert.ok(gemsAfter2h < 1_200);

  const sesAfterBuy = store.docs.get(`players/${uid}/private/economySession`) as {
    themeTrialManaged: boolean;
    activeThemeTrial: { themeId: string; expiresAtMs: number } | null;
  };
  assert.equal(sesAfterBuy.themeTrialManaged, true);
  assert.equal(sesAfterBuy.activeThemeTrial?.themeId, 'liquid_glass');
  assert.equal(sesAfterBuy.activeThemeTrial?.expiresAtMs, nowMs + 2 * 60 * 60 * 1000);

  // 2. Idempotent txId replay returns identical state without double-charging Diamonds
  const replay2h = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { sid: 's_trial_1', themeId: 'liquid_glass', durationKey: '2h', txId: 'trial_tx_01' },
  });
  await handlePurchaseThemeTrial(replay2h.req, replay2h.res, deps());
  assert.equal(replay2h.result().status, 200);
  assert.equal(replay2h.result().json?.idempotentReplay, true);
  assert.equal(replay2h.result().json?.nextGems, gemsAfter2h);

  // 3. Cannot activate duplicate 2h/3d or another theme's trial while active
  const dupAttempt = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { sid: 's_trial_1', themeId: 'aurora_glass', durationKey: '3d', txId: 'trial_tx_dup' },
  });
  await handlePurchaseThemeTrial(dupAttempt.req, dupAttempt.res, deps());
  assert.equal(dupAttempt.result().status, 400);

  // 4. Client save tampering (clearing save.themeTrial OR extending expiresAtMs by 1 year) cannot fool server!
  const saveDoc = store.docs.get(`saves/${uid}`) as { save: Record<string, unknown> };
  saveDoc.save.themeTrial = {
    themeId: 'liquid_glass',
    durationKey: '2h',
    startedAtMs: nowMs,
    expiresAtMs: nowMs + 365 * 24 * 60 * 60 * 1000,
    prevThemeId: 'midnight_galaxy',
    paused: false,
  };
  const syncSpoofedClock = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: {
      sid: 's_trial_1',
      tickSeq: 1,
      txId: 'tick_trial_check_1',
      documentHidden: false,
      clientActiveDeltaSec: 10,
      clientTaxPool: 100,
      clientNowMs: nowMs - 86_400_000, // spoofed backward device clock
    },
  });
  nowMs += 10_000;
  await handleSyncSessionTick(syncSpoofedClock.req, syncSpoofedClock.res, deps());
  assert.equal(syncSpoofedClock.result().status, 200);
  assert.equal(syncSpoofedClock.result().json?.themeTrialManaged, true);
  assert.equal(
    (syncSpoofedClock.result().json?.activeThemeTrial as { expiresAtMs: number }).expiresAtMs,
    trial2h.expiresAtMs,
  );

  // Periodic sync preserves activeThemeTrial inside economySession instead of wiping it
  const sesAfterTick = store.docs.get(`players/${uid}/private/economySession`) as {
    activeThemeTrial?: { themeId: string; expiresAtMs: number } | null;
    themeTrialManaged?: boolean;
  };
  assert.equal(sesAfterTick.themeTrialManaged, true);
  assert.equal(sesAfterTick.activeThemeTrial?.expiresAtMs, trial2h.expiresAtMs);

  // 5. Even if hacker deletes save.themeTrial manually, server still blocks duplicate trial using economySession!
  saveDoc.save.themeTrial = null;
  const dupAfterWipe = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { sid: 's_trial_1', themeId: 'claymorphism', durationKey: '2h', txId: 'trial_tx_wipe_bypass' },
  });
  await handlePurchaseThemeTrial(dupAfterWipe.req, dupAfterWipe.res, deps());
  assert.equal(dupAfterWipe.result().status, 400);

  // 6. After 2 real hours elapse, status & sync ticks clear expired trial even if saves/{uid} has extended expiry
  nowMs = trial2h.expiresAtMs + 500;
  saveDoc.save.themeTrial = {
    themeId: 'liquid_glass',
    durationKey: '2h',
    startedAtMs: trial2h.startedAtMs,
    expiresAtMs: nowMs + 999_999_999,
    prevThemeId: 'midnight_galaxy',
    paused: false,
  };
  const statusAfterExpiry = makeMockReqRes({ authHeader: 'Bearer valid-token', body: {} });
  await handleGetEconomyRestrictionStatus(statusAfterExpiry.req, statusAfterExpiry.res, deps());
  assert.equal(statusAfterExpiry.result().status, 200);
  assert.equal(statusAfterExpiry.result().json?.themeTrialManaged, true);
  assert.equal(statusAfterExpiry.result().json?.activeThemeTrial, null);

  // 7. After expiry, player can legitimately start a 3-day (72h) trial on another theme and later buy it permanently
  const buy3d = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { sid: 's_trial_1', themeId: 'liquid_glass', durationKey: '3d', txId: 'trial_tx_3d_02' },
  });
  await handlePurchaseThemeTrial(buy3d.req, buy3d.res, deps());
  assert.equal(buy3d.result().status, 200);
  const trial3d = buy3d.result().json?.nextThemeTrial as {
    themeId: string;
    durationKey: string;
    startedAtMs: number;
    expiresAtMs: number;
  };
  assert.equal(trial3d.durationKey, '3d');
  assert.equal(trial3d.expiresAtMs - trial3d.startedAtMs, 72 * 60 * 60 * 1000);

  // Permanent purchase supersedes active trial cleanly on both save and economySession
  nowMs += 60_000;
  const buyPerm = makeMockReqRes({
    authHeader: 'Bearer valid-token',
    body: { sid: 's_trial_1', itemId: 'theme_liquid_glass', txId: 'buy_perm_liquid_glass' },
  });
  await handlePurchaseCosmetic(buyPerm.req, buyPerm.res, deps());
  assert.equal(buyPerm.result().status, 200);
  assert.equal(buyPerm.result().json?.nextTheme, 'liquid_glass');
  assert.equal(buyPerm.result().json?.nextThemeTrial, null);

  const sesAfterPerm = store.docs.get(`players/${uid}/private/economySession`) as {
    themeTrialManaged: boolean;
    activeThemeTrial: unknown;
  };
  assert.equal(sesAfterPerm.themeTrialManaged, true);
  assert.equal(sesAfterPerm.activeThemeTrial, null);
});






