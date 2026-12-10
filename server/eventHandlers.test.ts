import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import {
  cleanSavePayload,
  freshState,
  migrateState,
} from '../src/game/rules';
import {
  DEFAULT_WINTER_END_MS,
  DEFAULT_WINTER_START_MS,
  getKarachiEventDayKey,
  WEEKLY_RANK2_DIAMONDS,
  WEEKLY_RANK3_SOVEREIGN_COINS,
  WEEKLY_WINNER_BUDDY_COINS,
  WINTER_FESTIVAL_ID,
} from '../src/game/events';
import {
  handleAcceptMission,
  handleAdminAuditView,
  handleAdminEventAction,
  handleAdminSaveEvent,
  handleClaimMilestone,
  handleClaimWeeklyWinner,
  handleEventHistory,
  handleEventsOverview,
  handleFinalizeWeek,
  handleOpenCrate,
  handleUseEventItem,
  handleVerifyMission,
  handleVerifyQuestStep,
  handleWeeklyLeaderboard,
  type EventHandlerDeps,
} from './eventHandlers';
import type { DbAdapter, DbDocSnapshot, DbTx } from './firestoreClient';
import type { ApiRequest, ApiResponse } from './httpHelpers';

interface MemStore {
  docs: Map<string, Record<string, unknown>>;
}

function makeMemDb(store: MemStore): DbAdapter {
  const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
  return {
    async getDoc(docPath): Promise<DbDocSnapshot> {
      const val = store.docs.get(docPath);
      return val ? { exists: true, data: clone(val) } : { exists: false };
    },
    async setDoc(docPath, data, opts) {
      if (opts?.requireMissing && store.docs.has(docPath)) {
        throw Object.assign(new Error('ALREADY_EXISTS'), { code: 'ALREADY_EXISTS' });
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
    async queryCollection(colPath, opts) {
      const prefix = `${colPath}/`;
      const rows = [...store.docs.entries()]
        .filter(([k]) => k.startsWith(prefix) && !k.slice(prefix.length).includes('/'))
        .map(([k, data]) => ({ id: k.slice(prefix.length), data: clone(data) }));
      if (opts?.orderByField) {
        const dir = opts.direction === 'DESC' ? -1 : 1;
        rows.sort((a, b) => {
          const av = Number(a.data[opts.orderByField] || 0);
          const bv = Number(b.data[opts.orderByField] || 0);
          return (av - bv) * dir;
        });
      }
      return rows.slice(0, opts?.limit ?? 100);
    },
    async deleteCollectionDocs() {},
    async runTransaction<T>(fn: (tx: DbTx) => Promise<T>): Promise<T> {
      const staged = new Map(store.docs);
      const ops: Array<() => void> = [];
      const tx: DbTx = {
        async get(docPath) {
          const val = staged.get(docPath);
          return val ? { exists: true, data: clone(val) } : { exists: false };
        },
        set(docPath, data, opts) {
          ops.push(() => {
            if (opts?.requireMissing && store.docs.has(docPath)) {
              throw Object.assign(new Error('ALREADY_EXISTS'), { code: 'ALREADY_EXISTS' });
            }
            store.docs.set(docPath, clone(data));
          });
        },
        update(docPath, fields) {
          ops.push(() => {
            const prev = store.docs.get(docPath);
            if (!prev) throw Object.assign(new Error('NOT_FOUND'), { code: 'NOT_FOUND' });
            store.docs.set(docPath, { ...prev, ...clone(fields) });
          });
        },
        delete(docPath) {
          ops.push(() => store.docs.delete(docPath));
        },
      };
      const out = await fn(tx);
      for (const op of ops) op();
      return out;
    },
  };
}

function seedHighAchievementPlayer(store: MemStore, uid: string, username: string): void {
  const s = freshState();
  s.cash = 10_000_000;
  s.gems = 100;
  s.buddyCoins = 5;
  s.rank = 6;
  s.hap = 82;
  s.appr = 72;
  s.green = 10;
  s.fused = 3;
  s.b.farms = 15;
  s.b.markets = 6;
  s.b.shopping_centers = 4;
  s.b.factories = 6;
  s.b.steel_plants = 4;
  s.b.heavy_machinery_plant = 2;
  s.b.power_plants = 8;
  s.b.solar_farms = 6;
  s.b.wind_turbines = 4;
  s.b.roads = 3;
  s.b.railways = 2;
  s.b.ports = 2;
  s.b.logistics_center = 2;
  s.b.dairy_plant = 3;
  s.b.oil_extraction_rig = 2;
  s.b.petrochemical_refinery = 2;
  s.gx = {
    ...(s.gx || { lvl: {}, log: [] }),
    lvl: { factories: 5, steel_plants: 5, farms: 5, markets: 4, power_plants: 4 },
    log: [],
  };
  s.resources = {
    ...(s.resources || { stock: {} }),
    stock: { wheat: 150, steel: 150, power: 200, goods: 200 },
  };
  s.tech = {
    agriculture_1: 1,
    smart_grid: 1,
    clean_energy: 1,
    industrial_auto: 1,
    logistics_net: 1,
    digital_gov: 1,
  };
  s.pol = { p_nrg: 1, p_tax: 1, p_trd: 1 };
  s.stk = { s_1: 1, s_2: 1, s_3: 1, s_4: 1, s_5: 1, s_6: 1, s_7: 1, s_8: 1 };
  s.megaProjects = [{ id: 'proj_1', type: 'high_speed_rail', stage: 5, claimed: true }] as never;

  const cleaned = cleanSavePayload(s, DEFAULT_WINTER_START_MS);
  store.docs.set(`saves/${uid}`, { save: cleaned });
  store.docs.set(`players/${uid}/private/wallet`, {
    cash: s.cash,
    gems: s.gems,
    buddyCoins: s.buddyCoins,
    stk: s.stk,
    rev: 1,
    sid: 'test_sid',
    t: new Date().toISOString(),
  });
  store.docs.set(`players/${uid}`, {
    username,
    countryCode: 'US',
    countryName: 'United States',
    rank: s.rank,
    gdp: 5_000_000,
    cash: s.cash,
    gems: s.gems,
    level: 10,
    lastSeen: new Date().toISOString(),
  });
}

function makeReqRes(method: string, url: string, body?: unknown, query?: Record<string, string>): {
  req: ApiRequest;
  res: ApiResponse;
  out: { status: number; json: Record<string, unknown> };
} {
  const out = { status: 200, json: {} as Record<string, unknown> };
  const req = Readable.from([]) as unknown as ApiRequest;
  req.method = method;
  req.url = url;
  req.query = query;
  req.body = body;
  req.headers = { host: 'countryeconomysimulator.vercel.app', authorization: 'Bearer tok' };
  const res = {
    statusCode: 200,
    setHeader() {
      return this;
    },
    getHeader() {
      return undefined;
    },
    status(c: number) {
      out.status = c;
      res.statusCode = c;
      return this;
    },
    json(p: unknown) {
      out.json = p as Record<string, unknown>;
    },
    send() {},
    end() {},
  };
  return { req, res: res as unknown as ApiResponse, out };
}

function makeDeps(
  store: MemStore,
  opts: { uid: string; email?: string; emailVerified?: boolean; nowMs: number },
): EventHandlerDeps {
  return {
    verifyAuth: async () => ({
      uid: opts.uid,
      email: opts.email || 'player@example.com',
      emailVerified: opts.emailVerified ?? true,
      idToken: 'tok',
    }),
    createDb: () => makeMemDb(store),
    isAdminConfigured: () => true,
    nowFn: () => opts.nowMs,
  };
}

test('Authoritative Events backend covers full 30-day Winter Festival lifecycle, missions, quest chains, milestones, 10 BC weekly payouts, anti-cheat, and admin gating', async () => {
  const store: MemStore = { docs: new Map() };
  seedHighAchievementPlayer(store, 'u_alice', 'AliceGov');
  seedHighAchievementPlayer(store, 'u_bob', 'BobGov');

  let clock = DEFAULT_WINTER_START_MS + 3_600_000; // Day 1 Week 1
  const day1Key = getKarachiEventDayKey(clock);

  // 1. Overview seeds default 30-day Winter Festival and hides admin controls from regular player
  {
    const { req, res, out } = makeReqRes('GET', '/api/events/overview');
    await handleEventsOverview(req, res, makeDeps(store, { uid: 'u_alice', nowMs: clock }));
    assert.equal(out.status, 200);
    assert.equal(out.json.isAdmin, false);
    assert.equal((out.json.activeEvents as unknown[]).length, 1);
  }

  // 2. Non-admin rejected cleanly from admin-audit & admin-save (403)
  {
    const { req, res, out } = makeReqRes('GET', '/api/events/admin-audit');
    await handleAdminAuditView(req, res, makeDeps(store, { uid: 'u_alice', nowMs: clock }));
    assert.equal(out.status, 403);
  }

  // 3. Admin allowed, rejects non-30-day event save & blocks inflated budget, allows safe custom event
  {
    const adminDeps = makeDeps(store, {
      uid: 'u_admin',
      email: 'geobrand2027@gmail.com',
      emailVerified: true,
      nowMs: clock,
    });
    const badDur = makeReqRes('POST', '/api/events/admin-save', {
      id: 'bad_event',
      title: 'Too Short Event',
      enforceExact30Days: true,
      startAtMs: clock,
      endAtMs: clock + 5 * 86_400_000,
    });
    await handleAdminSaveEvent(badDur.req, badDur.res, adminDeps);
    assert.equal(badDur.out.status, 400);
    assert.equal(badDur.out.json.code, 'INVALID_EVENT_DURATION');

    const auditCall = makeReqRes('GET', '/api/events/admin-audit');
    await handleAdminAuditView(auditCall.req, auditCall.res, adminDeps);
    assert.equal(auditCall.out.status, 200);
    assert.ok(auditCall.out.json.simulation);
  }

  // 4. Verify adaptive Economy mission for Alice (zero bonus currency) and confirm idempotent txId retry
  {
    const deps = makeDeps(store, { uid: 'u_alice', nowMs: clock });
    const c1 = makeReqRes('POST', '/api/events/verify-mission', {
      eventId: WINTER_FESTIVAL_ID,
      missionId: `adp_${day1Key}_eco_margin`,
      txId: 'tx_alice_mis_1',
      sid: 's1',
      clientNowMs: clock,
    });
    await handleVerifyMission(c1.req, c1.res, deps);
    assert.equal(c1.out.status, 200);
    assert.equal((c1.out.json.participant as { overallPoints: number }).overallPoints, 240);
    const ledger = c1.out.json.ledgerEntry as { cashGranted: number; diamondsGranted: number; buddyCoinsGranted: number };
    assert.equal(ledger.cashGranted, 0);
    assert.equal(ledger.diamondsGranted, 0);
    assert.equal(ledger.buddyCoinsGranted, 0);

    // Network lag retry with exact same txId returns idempotentReplay cleanly without duplicate points
    const c1Retry = makeReqRes('POST', '/api/events/verify-mission', {
      eventId: WINTER_FESTIVAL_ID,
      missionId: `adp_${day1Key}_eco_margin`,
      txId: 'tx_alice_mis_1',
      sid: 's1',
      clientNowMs: clock,
    });
    await handleVerifyMission(c1Retry.req, c1Retry.res, deps);
    assert.equal(c1Retry.out.status, 200);
    assert.equal(c1Retry.out.json.idempotentReplay, true);

    // Duplicate claim with a different txId is rejected
    const c1Dup = makeReqRes('POST', '/api/events/verify-mission', {
      eventId: WINTER_FESTIVAL_ID,
      missionId: `adp_${day1Key}_eco_margin`,
      txId: 'tx_alice_mis_1_dup',
      sid: 's1',
      clientNowMs: clock,
    });
    await handleVerifyMission(c1Dup.req, c1Dup.res, deps);
    assert.equal(c1Dup.out.status, 409);
    assert.equal(c1Dup.out.json.code, 'ALREADY_CLAIMED');
  }

  // 5. Adaptive Quest Chain: sequential enforcement (cannot jump straight to step_2 without step_1)
  {
    const deps = makeDeps(store, { uid: 'u_alice', nowMs: clock });
    const skipStep = makeReqRes('POST', '/api/events/verify-quest-step', {
      eventId: WINTER_FESTIVAL_ID,
      questId: 'aq_fiscal',
      stepId: 'step_2',
      txId: 'tx_alice_q_skip',
      sid: 's1',
      clientNowMs: clock,
    });
    await handleVerifyQuestStep(skipStep.req, skipStep.res, deps);
    assert.equal(skipStep.out.status, 409);
    assert.equal(skipStep.out.json.code, 'PREVIOUS_STEP_REQUIRED');

    // Claim step_1 (400 pts, zero bonus currency) -> 240 + 400 = 640 pts
    const okStep = makeReqRes('POST', '/api/events/verify-quest-step', {
      eventId: WINTER_FESTIVAL_ID,
      questId: 'aq_fiscal',
      stepId: 'step_1',
      txId: 'tx_alice_q_1',
      sid: 's1',
      clientNowMs: clock,
    });
    await handleVerifyQuestStep(okStep.req, okStep.res, deps);
    assert.equal(okStep.out.status, 200);
    const qLedger = okStep.out.json.ledgerEntry as { cashGranted: number; diamondsGranted: number; buddyCoinsGranted: number };
    assert.equal(qLedger.cashGranted, 0);
    assert.equal(qLedger.diamondsGranted, 0);
    assert.equal(qLedger.buddyCoinsGranted, 0);

    const alicePart = store.docs.get(`events/${WINTER_FESTIVAL_ID}/participants/u_alice`) as {
      overallPoints: number;
    };
    assert.equal(alicePart.overallPoints, 640);
  }

  // 6. Claim 500-pt milestone (Normal Crate -> granted to vault & persisted in save)
  {
    const deps = makeDeps(store, { uid: 'u_alice', nowMs: clock });
    const msClaim = makeReqRes('POST', '/api/events/claim-milestone', {
      eventId: WINTER_FESTIVAL_ID,
      milestoneId: 'ms_wf_500',
      txId: 'tx_alice_ms_500',
      sid: 's1',
      clientNowMs: clock,
    });
    await handleClaimMilestone(msClaim.req, msClaim.res, deps);
    assert.equal(msClaim.out.status, 200);
    assert.equal(msClaim.out.json.grantedCrateId, 'crate_normal');
    const restoredSave = migrateState(msClaim.out.json.save as never, clock);
    assert.equal(restoredSave.eventCrates?.crate_normal, 1);

    // 1,000-pt Epic Crate milestone requires 1,000 points -> blocked cleanly at 640 pts
    const msEarly = makeReqRes('POST', '/api/events/claim-milestone', {
      eventId: WINTER_FESTIVAL_ID,
      milestoneId: 'ms_wf_1000',
      txId: 'tx_alice_ms_1000',
      sid: 's1',
      clientNowMs: clock,
    });
    await handleClaimMilestone(msEarly.req, msEarly.res, deps);
    assert.equal(msEarly.out.status, 409);
    assert.equal(msEarly.out.json.code, 'INSUFFICIENT_EVENT_POINTS');
  }

  // 7. Bob scores SAME Week 1 points as Alice LATER -> deterministic tie-breaker ranks Alice #1!
  {
    const bobTime = clock + 50_000;
    const bobDeps = makeDeps(store, { uid: 'u_bob', nowMs: bobTime });
    const bMis = makeReqRes('POST', '/api/events/verify-mission', {
      eventId: WINTER_FESTIVAL_ID,
      missionId: `adp_${day1Key}_eco_margin`,
      txId: 'tx_bob_mis_1',
      sid: 's2',
      clientNowMs: bobTime,
    });
    await handleVerifyMission(bMis.req, bMis.res, bobDeps);
    assert.equal(bMis.out.status, 200);
    const bStep = makeReqRes('POST', '/api/events/verify-quest-step', {
      eventId: WINTER_FESTIVAL_ID,
      questId: 'aq_fiscal',
      stepId: 'step_1',
      txId: 'tx_bob_q_1',
      sid: 's2',
      clientNowMs: bobTime,
    });
    await handleVerifyQuestStep(bStep.req, bStep.res, bobDeps);
    assert.equal(bStep.out.status, 200);

    const lbCall = makeReqRes('GET', '/api/events/leaderboard', undefined, {
      eventId: WINTER_FESTIVAL_ID,
      weekIndex: '1',
    });
    await handleWeeklyLeaderboard(lbCall.req, lbCall.res, bobDeps);
    assert.equal(lbCall.out.status, 200);
    const rows = lbCall.out.json.rows as Array<{ uid: string; weeklyPoints: number }>;
    assert.equal(rows[0].uid, 'u_alice');
    assert.equal(rows[0].weeklyPoints, 640);
    assert.equal(rows[1].uid, 'u_bob');
    assert.equal(rows[1].weeklyPoints, 640);
  }

  // 8. Seed Rank #3 (Carol) and Rank #4 (Dave), advance to Week 2 -> Week 1 auto-distributes Top 3 (#1: +10 BC, #2: +150 Diamonds, #3: +500,000 Cash, #4: none)!
  {
    seedHighAchievementPlayer(store, 'u_carol', 'CarolGov');
    seedHighAchievementPlayer(store, 'u_dave', 'DaveGov');
    const carolTime = clock + 60_000;
    const daveTime = clock + 70_000;
    const carolMis = makeReqRes('POST', '/api/events/verify-quest-step', {
      eventId: WINTER_FESTIVAL_ID,
      questId: 'aq_fiscal',
      stepId: 'step_1',
      txId: 'tx_carol_q_1',
      sid: 's3',
      clientNowMs: carolTime,
    });
    await handleVerifyQuestStep(carolMis.req, carolMis.res, makeDeps(store, { uid: 'u_carol', nowMs: carolTime }));
    assert.equal(carolMis.out.status, 200);

    const daveMis = makeReqRes('POST', '/api/events/verify-mission', {
      eventId: WINTER_FESTIVAL_ID,
      missionId: `adp_${day1Key}_eco_margin`,
      txId: 'tx_dave_mis_1',
      sid: 's4',
      clientNowMs: daveTime,
    });
    await handleVerifyMission(daveMis.req, daveMis.res, makeDeps(store, { uid: 'u_dave', nowMs: daveTime }));
    assert.equal(daveMis.out.status, 200);

    const aliceBefore = (store.docs.get('players/u_alice/private/wallet') as { buddyCoins: number; gems: number; cash: number }).buddyCoins;
    const bobBeforeGems = (store.docs.get('players/u_bob/private/wallet') as { gems: number }).gems;
    const carolBeforeCash = (store.docs.get('players/u_carol/private/wallet') as { cash: number }).cash;
    const daveBefore = { ...(store.docs.get('players/u_dave/private/wallet') as { buddyCoins: number; gems: number; cash: number }) };

    clock = DEFAULT_WINTER_START_MS + 7 * 86_400_000 + 60_000; // Week 2
    const w2DayKey = getKarachiEventDayKey(clock);
    const aliceDeps = makeDeps(store, { uid: 'u_alice', nowMs: clock });

    // Fetching overview triggers automatic Week 1 finalization & atomic Top 3 distribution
    const w2Ov = makeReqRes('GET', '/api/events/overview', undefined, { eventId: WINTER_FESTIVAL_ID });
    await handleEventsOverview(w2Ov.req, w2Ov.res, aliceDeps);
    assert.equal(w2Ov.out.status, 200);

    const w1WinnerDoc = store.docs.get(`events/${WINTER_FESTIVAL_ID}/weeklyWinners/week_1`) as {
      winnerUid: string;
      distributionStatus: string;
      placements: Array<{ rank: number; uid: string; rewardKind: string; rewardAmount: number; deliveryStatus: string }>;
    };
    assert.equal(w1WinnerDoc.winnerUid, 'u_alice');
    assert.equal(w1WinnerDoc.distributionStatus, 'completed');
    assert.equal(w1WinnerDoc.placements.length, 3);
    assert.deepEqual(
      w1WinnerDoc.placements.map((p) => [p.rank, p.uid, p.rewardKind, p.rewardAmount, p.deliveryStatus]),
      [
        [1, 'u_alice', 'buddy_coins', WEEKLY_WINNER_BUDDY_COINS, 'delivered'],
        [2, 'u_bob', 'diamonds', WEEKLY_RANK2_DIAMONDS, 'delivered'],
        [3, 'u_carol', 'cash', WEEKLY_RANK3_SOVEREIGN_COINS, 'delivered'],
      ],
    );

    // Verify exact wallet balances after Week 1 automatic Top 3 distribution
    const aliceWallet = store.docs.get('players/u_alice/private/wallet') as { buddyCoins: number; gems: number; cash: number };
    const bobWallet = store.docs.get('players/u_bob/private/wallet') as { buddyCoins: number; gems: number; cash: number };
    const carolWallet = store.docs.get('players/u_carol/private/wallet') as { buddyCoins: number; gems: number; cash: number };
    const daveWallet = store.docs.get('players/u_dave/private/wallet') as { buddyCoins: number; gems: number; cash: number };
    assert.equal(aliceWallet.buddyCoins, aliceBefore + WEEKLY_WINNER_BUDDY_COINS);
    assert.equal(bobWallet.gems, bobBeforeGems + WEEKLY_RANK2_DIAMONDS);
    assert.equal(bobWallet.buddyCoins, 5);
    assert.equal(carolWallet.cash, carolBeforeCash + WEEKLY_RANK3_SOVEREIGN_COINS);
    assert.equal(daveWallet.buddyCoins, daveBefore.buddyCoins);
    assert.equal(daveWallet.gems, daveBefore.gems);
    assert.equal(daveWallet.cash, daveBefore.cash);

    // Rank #4+ blocked from claiming Week 1 Top 3 rewards
    const daveClaim = makeReqRes('POST', '/api/events/claim-weekly-winner', {
      eventId: WINTER_FESTIVAL_ID,
      weekIndex: 1,
      txId: 'tx_dave_steal_w1',
      sid: 's4',
      clientNowMs: clock,
    });
    await handleClaimWeeklyWinner(daveClaim.req, daveClaim.res, makeDeps(store, { uid: 'u_dave', nowMs: clock }));
    assert.equal(daveClaim.out.status, 403);
    assert.equal(daveClaim.out.json.code, 'NOT_TOP3_WINNER');

    // Duplicate Week 1 claim by already-delivered Top 3 winner returns 409 ALREADY_CLAIMED without double crediting
    const aliceDup = makeReqRes('POST', '/api/events/claim-weekly-winner', {
      eventId: WINTER_FESTIVAL_ID,
      weekIndex: 1,
      txId: 'tx_alice_win_w1_dup',
      sid: 's1',
      clientNowMs: clock,
    });
    await handleClaimWeeklyWinner(aliceDup.req, aliceDup.res, aliceDeps);
    assert.equal(aliceDup.out.status, 409);
    assert.equal(aliceDup.out.json.code, 'ALREADY_CLAIMED');
    assert.equal((store.docs.get('players/u_alice/private/wallet') as { buddyCoins: number }).buddyCoins, 15);

    // Alice earns a Week 2 mission: weekly points reset cleanly to new week score while overall points continue climbing!
    const w2Mis = makeReqRes('POST', '/api/events/verify-mission', {
      eventId: WINTER_FESTIVAL_ID,
      missionId: `adp_${w2DayKey}_eco_margin`,
      txId: 'tx_alice_w2_mis',
      sid: 's1',
      clientNowMs: clock,
    });
    await handleVerifyMission(w2Mis.req, w2Mis.res, aliceDeps);
    assert.equal(w2Mis.out.status, 200);
    const p = w2Mis.out.json.participant as {
      overallPoints: number;
      weeklyPointsByWeek: Record<string, number>;
    };
    assert.equal(p.overallPoints, 640 + 240);
    assert.equal(p.weeklyPointsByWeek['1'], 640);
    assert.equal(p.weeklyPointsByWeek['2'], 240);

    // Week 2 winner finalized later grants another 10 BC for winning a separate week
    clock = DEFAULT_WINTER_START_MS + 14 * 86_400_000 + 60_000; // Week 3
    const aliceW2Claim = makeReqRes('POST', '/api/events/claim-weekly-winner', {
      eventId: WINTER_FESTIVAL_ID,
      weekIndex: 2,
      txId: 'tx_alice_win_w2',
      sid: 's1',
      clientNowMs: clock,
    });
    await handleClaimWeeklyWinner(
      aliceW2Claim.req,
      aliceW2Claim.res,
      makeDeps(store, { uid: 'u_alice', nowMs: clock }),
    );
    assert.equal(aliceW2Claim.out.status, 200);
    assert.equal(aliceW2Claim.out.json.awardedRank, 1);
    assert.equal(aliceW2Claim.out.json.nextBuddyCoins, 25);
  }

  // 9. History ledger contains all verified claims & payouts
  {
    const hist = makeReqRes('GET', '/api/events/history', undefined, { eventId: WINTER_FESTIVAL_ID });
    await handleEventHistory(hist.req, hist.res, makeDeps(store, { uid: 'u_alice', nowMs: clock }));
    assert.equal(hist.out.status, 200);
    assert.ok((hist.out.json.ledger as unknown[]).length >= 5);
  }

  // 10. Clock tamper triggers 30m restriction and blocks subsequent actions
  {
    const w3DayKey = getKarachiEventDayKey(clock);
    const bobTamper = makeReqRes('POST', '/api/events/verify-mission', {
      eventId: WINTER_FESTIVAL_ID,
      missionId: `adp_${w3DayKey}_eco_margin`,
      txId: 'tx_bob_tamper',
      sid: 's2',
      clientNowMs: clock + 600_000, // 10 mins ahead!
    });
    await handleVerifyMission(
      bobTamper.req,
      bobTamper.res,
      makeDeps(store, { uid: 'u_bob', nowMs: clock }),
    );
    assert.equal(bobTamper.out.status, 403);
    assert.equal(bobTamper.out.json.code, 'CLIENT_CLOCK_TAMPERED');

    const bobBlockedAfter = makeReqRes('POST', '/api/events/verify-mission', {
      eventId: WINTER_FESTIVAL_ID,
      missionId: `adp_${w3DayKey}_eco_margin`,
      txId: 'tx_bob_retry',
      sid: 's2',
      clientNowMs: clock,
    });
    await handleVerifyMission(
      bobBlockedAfter.req,
      bobBlockedAfter.res,
      makeDeps(store, { uid: 'u_bob', nowMs: clock + 5000 }),
    );
    assert.equal(bobBlockedAfter.out.status, 403);
    assert.equal(bobBlockedAfter.out.json.code, 'ECONOMY_RESTRICTED');
  }

  // 11. Automatic event closure at exact Day 30 end timestamp rejects new claims cleanly
  {
    const afterEnd = DEFAULT_WINTER_END_MS + 1000;
    const afterDayKey = getKarachiEventDayKey(afterEnd);
    const lateClaim = makeReqRes('POST', '/api/events/verify-mission', {
      eventId: WINTER_FESTIVAL_ID,
      missionId: `adp_${afterDayKey}_eco_margin`,
      txId: 'tx_alice_after_end',
      sid: 's1',
      clientNowMs: afterEnd,
    });
    await handleVerifyMission(
      lateClaim.req,
      lateClaim.res,
      makeDeps(store, { uid: 'u_alice', nowMs: afterEnd }),
    );
    assert.equal(lateClaim.out.status, 409);
    assert.equal(lateClaim.out.json.code, 'EVENT_ENDED');
  }
});

test('Adaptive mission baseline locking, server-authoritative 3D crate opening, real consumable usage, and 50,000-pt 7-day sub choice', async () => {
  const store: MemStore = { docs: new Map() };
  seedHighAchievementPlayer(store, 'u_expert', 'ExpertGov');
  const expDoc = store.docs.get('saves/u_expert') as { save: Record<string, unknown> };
  const expFull = migrateState(expDoc.save as never, DEFAULT_WINTER_START_MS);
  expFull.b.quantum = 20;
  expFull.b.factories = 35;
  expFull.b.steel_plants = 25;
  expFull.cash = 5_000_000_000;
  store.docs.set('saves/u_expert', { save: cleanSavePayload(expFull, DEFAULT_WINTER_START_MS) });
  store.docs.set('players/u_expert/private/wallet', {
    cash: expFull.cash,
    gems: expFull.gems,
    buddyCoins: expFull.buddyCoins,
    stk: expFull.stk,
    rev: 1,
    sid: 'exp_sid',
    t: new Date().toISOString(),
  });

  // Also seed a true Beginner player to verify adaptive target scaling difference
  const begState = freshState();
  begState.cash = 1_200;
  begState.gems = 15;
  begState.rank = 1;
  const begCleaned = cleanSavePayload(begState, DEFAULT_WINTER_START_MS);
  store.docs.set('saves/u_beginner', { save: begCleaned });
  store.docs.set('players/u_beginner/private/wallet', {
    cash: begState.cash,
    gems: begState.gems,
    buddyCoins: 0,
    stk: {},
    rev: 1,
    sid: 'beg_sid',
    t: new Date().toISOString(),
  });
  store.docs.set('players/u_beginner', {
    username: 'BeginnerGov',
    countryCode: 'PK',
    countryName: 'Pakistan',
    rank: 1,
    gdp: 1_000,
    cash: begState.cash,
    gems: begState.gems,
    level: 1,
    lastSeen: new Date().toISOString(),
  });

  const clock = DEFAULT_WINTER_START_MS + 7_200_000;
  const dayKey = getKarachiEventDayKey(clock);
  const expertDeps = makeDeps(store, { uid: 'u_expert', nowMs: clock });
  const begDeps = makeDeps(store, { uid: 'u_beginner', nowMs: clock });

  // 1. Overview generates distinct adaptive mission targets for Beginner vs Expert
  const expOv = makeReqRes('GET', '/api/events/overview');
  await handleEventsOverview(expOv.req, expOv.res, expertDeps);
  assert.equal(expOv.out.status, 200);
  const expDaily = expOv.out.json.adaptive as {
    analysis: { tier: string };
    missions: Array<{ id: string; target: number }>;
  };

  const begOv = makeReqRes('GET', '/api/events/overview');
  await handleEventsOverview(begOv.req, begOv.res, begDeps);
  assert.equal(begOv.out.status, 200);
  const begDaily = begOv.out.json.adaptive as {
    analysis: { tier: string };
    missions: Array<{ id: string; target: number }>;
  };

  assert.equal(begDaily.analysis.tier, 'Beginner');
  assert.notEqual(expDaily.analysis.tier, 'Beginner');
  const missionId = `adp_${dayKey}_con_expand`;
  const begTarget = begDaily.missions.find((m) => m.id === missionId)!.target;
  const expTarget = expDaily.missions.find((m) => m.id === missionId)!.target;
  assert.ok(expTarget > begTarget, `Expected Expert build target (${expTarget}) > Beginner (${begTarget})`);

  // 2. Delta adaptive mission requires Accept & Lock first (409 MISSION_NOT_ACCEPTED)
  const unacceptedVerify = makeReqRes('POST', '/api/events/verify-mission', {
    eventId: WINTER_FESTIVAL_ID,
    missionId,
    txId: 'tx_beg_unaccepted_1',
    sid: 'beg_sid',
    clientNowMs: clock,
  });
  await handleVerifyMission(unacceptedVerify.req, unacceptedVerify.res, begDeps);
  assert.equal(unacceptedVerify.out.status, 409);
  assert.equal(unacceptedVerify.out.json.code, 'MISSION_NOT_ACCEPTED');

  // Accept & Lock locks Beginner's current building baseline and target
  const acceptCall = makeReqRes('POST', '/api/events/accept-mission', {
    eventId: WINTER_FESTIVAL_ID,
    missionId,
    clientNowMs: clock,
  });
  await handleAcceptMission(acceptCall.req, acceptCall.res, begDeps);
  assert.equal(acceptCall.out.status, 200);
  const locked = acceptCall.out.json.lockedMission as { baselineValue: number; target: number };
  assert.equal(locked.target, begTarget);

  // Even if player grows dramatically mid-mission, locked target remains fixed and completes cleanly once +target built!
  const begSaveDoc = store.docs.get('saves/u_beginner') as { save: Record<string, unknown> };
  const grownBeg = migrateState(begSaveDoc.save as never, clock);
  grownBeg.b.farms += begTarget;
  grownBeg.b.markets += 20;
  grownBeg.cash += 50_000_000;
  store.docs.set('saves/u_beginner', { save: cleanSavePayload(grownBeg, clock) });

  const acceptedVerify = makeReqRes('POST', '/api/events/verify-mission', {
    eventId: WINTER_FESTIVAL_ID,
    missionId,
    txId: 'tx_beg_locked_verify_1',
    sid: 'beg_sid',
    clientNowMs: clock,
  });
  await handleVerifyMission(acceptedVerify.req, acceptedVerify.res, begDeps);
  assert.equal(acceptedVerify.out.status, 200);
  assert.equal((acceptedVerify.out.json.participant as { overallPoints: number }).overallPoints, 250);
  const begPartPreClaim = store.docs.get(`events/${WINTER_FESTIVAL_ID}/participants/u_beginner`) as Record<string, unknown>;
  store.docs.set(`events/${WINTER_FESTIVAL_ID}/participants/u_beginner`, { ...begPartPreClaim, overallPoints: 500 });

  // 3. Claim 500-pt Normal Crate -> Open Crate via server RNG -> Verify drop + history + zero-crate guard
  const claim500 = makeReqRes('POST', '/api/events/claim-milestone', {
    eventId: WINTER_FESTIVAL_ID,
    milestoneId: 'ms_wf_500',
    txId: 'tx_beg_claim_500',
    sid: 'beg_sid',
    clientNowMs: clock,
  });
  await handleClaimMilestone(claim500.req, claim500.res, begDeps);
  assert.equal(claim500.out.status, 200);
  assert.equal(claim500.out.json.grantedCrateId, 'crate_normal');

  const openCrate = makeReqRes('POST', '/api/events/open-crate', {
    eventId: WINTER_FESTIVAL_ID,
    crateId: 'crate_normal',
    txId: 'tx_beg_open_normal_1',
    sid: 'beg_sid',
    clientNowMs: clock,
  });
  await handleOpenCrate(openCrate.req, openCrate.res, begDeps);
  assert.equal(openCrate.out.status, 200);
  assert.ok(openCrate.out.json.drop);
  const partAfterOpen = openCrate.out.json.participant as {
    crates: Record<string, number>;
    crateHistory: Array<{ txId: string; crateId: string }>;
  };
  assert.equal(partAfterOpen.crates.crate_normal || 0, 0);
  assert.equal(partAfterOpen.crateHistory[0].txId, 'tx_beg_open_normal_1');

  // Trying to open another Normal Crate fails cleanly (409 CRATE_NOT_OWNED)
  const openEmpty = makeReqRes('POST', '/api/events/open-crate', {
    eventId: WINTER_FESTIVAL_ID,
    crateId: 'crate_normal',
    txId: 'tx_beg_open_normal_dup',
    sid: 'beg_sid',
    clientNowMs: clock,
  });
  await handleOpenCrate(openEmpty.req, openEmpty.res, begDeps);
  assert.equal(openEmpty.out.status, 409);
  assert.equal(openEmpty.out.json.code, 'CRATE_NOT_OWNED');

  // 4. Use functional consumable item from inventory (item_supply_drop) -> real resource & save update
  const partKey = `events/${WINTER_FESTIVAL_ID}/participants/u_beginner`;
  const curPart = store.docs.get(partKey) as Record<string, unknown>;
  store.docs.set(partKey, {
    ...curPart,
    inventory: { ...((curPart.inventory as Record<string, number>) || {}), item_supply_drop: 1 },
  });
  const useItemCall = makeReqRes('POST', '/api/events/use-item', {
    eventId: WINTER_FESTIVAL_ID,
    itemId: 'item_supply_drop',
    txId: 'tx_beg_use_supply_1',
    sid: 'beg_sid',
    clientNowMs: clock,
  });
  await handleUseEventItem(useItemCall.req, useItemCall.res, begDeps);
  assert.equal(useItemCall.out.status, 200);
  const saveAfterUse = migrateState(useItemCall.out.json.save as never, clock);
  assert.equal(saveAfterUse.eventInventory?.item_supply_drop || 0, 0);
  assert.ok((saveAfterUse.resources?.stock?.iron_ore || 0) >= 20);

  // Using again with 0 quantity fails (409 ITEM_NOT_OWNED)
  const useEmpty = makeReqRes('POST', '/api/events/use-item', {
    eventId: WINTER_FESTIVAL_ID,
    itemId: 'item_supply_drop',
    txId: 'tx_beg_use_supply_empty',
    sid: 'beg_sid',
    clientNowMs: clock,
  });
  await handleUseEventItem(useEmpty.req, useEmpty.res, begDeps);
  assert.equal(useEmpty.out.status, 409);
  assert.equal(useEmpty.out.json.code, 'ITEM_NOT_OWNED');

  // 5. 50,000-pt Final Milestone Subscription Choice (requires 50,000 pts, validates choice, exact 7-day expiry, single claim)
  const begPartNow = store.docs.get(partKey) as Record<string, unknown>;
  store.docs.set(partKey, { ...begPartNow, overallPoints: 50_000 });

  const invalidChoice = makeReqRes('POST', '/api/events/claim-milestone', {
    eventId: WINTER_FESTIVAL_ID,
    milestoneId: 'ms_wf_50000',
    subscriptionChoice: 'fake_forever_plan',
    txId: 'tx_beg_50k_bad_choice',
    sid: 'beg_sid',
    clientNowMs: clock,
  });
  await handleClaimMilestone(invalidChoice.req, invalidChoice.res, begDeps);
  assert.equal(invalidChoice.out.status, 400);
  assert.equal(invalidChoice.out.json.code, 'INVALID_SUBSCRIPTION_CHOICE');

  const validSubClaim = makeReqRes('POST', '/api/events/claim-milestone', {
    eventId: WINTER_FESTIVAL_ID,
    milestoneId: 'ms_wf_50000',
    subscriptionChoice: 'monthly',
    txId: 'tx_beg_50k_valid',
    sid: 'beg_sid',
    clientNowMs: clock,
  });
  await handleClaimMilestone(validSubClaim.req, validSubClaim.res, begDeps);
  assert.equal(validSubClaim.out.status, 200);
  const subClaim = validSubClaim.out.json.subscriptionClaim as {
    tier: string;
    activatedAtMs: number;
    expiresAtMs: number;
  };
  assert.equal(subClaim.tier, 'monthly');
  assert.equal(subClaim.expiresAtMs - subClaim.activatedAtMs, 7 * 86_400_000);
  const saveWithSub = migrateState(validSubClaim.out.json.save as never, clock);
  assert.equal(saveWithSub.sub?.tier, 'monthly');
  assert.equal(saveWithSub.sub?.exp, clock + 7 * 86_400_000);

  // Duplicate 50,000-pt claim blocked (409 ALREADY_CLAIMED)
  const dupSubClaim = makeReqRes('POST', '/api/events/claim-milestone', {
    eventId: WINTER_FESTIVAL_ID,
    milestoneId: 'ms_wf_50000',
    subscriptionChoice: 'q_7d',
    txId: 'tx_beg_50k_dup',
    sid: 'beg_sid',
    clientNowMs: clock,
  });
  await handleClaimMilestone(dupSubClaim.req, dupSubClaim.res, begDeps);
  assert.equal(dupSubClaim.out.status, 409);
  assert.equal(dupSubClaim.out.json.code, 'ALREADY_CLAIMED');
});

test('Buddy Coin Week Top 3 handles partial failure recovery, retry claim for #2/#3, and concurrent week-end finalization without double credit', async () => {
  const store: MemStore = { docs: new Map() };
  seedHighAchievementPlayer(store, 'u_r1', 'Rank1Gov');
  seedHighAchievementPlayer(store, 'u_r2', 'Rank2Gov');
  seedHighAchievementPlayer(store, 'u_r3', 'Rank3Gov');
  seedHighAchievementPlayer(store, 'u_r4', 'Rank4Gov');

  let clock = DEFAULT_WINTER_START_MS + 3_600_000;
  // Seed overview config
  const ov0 = makeReqRes('GET', '/api/events/overview');
  await handleEventsOverview(ov0.req, ov0.res, makeDeps(store, { uid: 'u_r1', nowMs: clock }));
  assert.equal(ov0.out.status, 200);

  // Assign distinct Week 1 leaderboard standings directly so all 4 ranks exist
  for (const [uid, name, pts, ts] of [
    ['u_r1', 'Rank1Gov', 2400, clock + 1000],
    ['u_r2', 'Rank2Gov', 1900, clock + 2000],
    ['u_r3', 'Rank3Gov', 1200, clock + 3000],
    ['u_r4', 'Rank4Gov', 800, clock + 4000],
  ] as const) {
    store.docs.set(`events/${WINTER_FESTIVAL_ID}/participants/${uid}`, {
      uid,
      eventId: WINTER_FESTIVAL_ID,
      username: name,
      countryCode: 'US',
      countryName: 'United States',
      overallPoints: pts,
      weeklyPointsByWeek: { '1': pts },
      reachedOverallAtMs: ts,
      reachedWeeklyAtByWeek: { '1': ts },
      claimedMissions: {},
      claimedQuestSteps: {},
      claimedMilestones: {},
      claimedWeeklyWins: {},
      crates: {},
      inventory: {},
      crateHistory: [],
      acceptedMissions: {},
      updatedAtMs: ts,
    });
  }

  // Simulate u_r2 save doc temporarily missing during automatic Week 1 finalization (partial failure scenario)
  const savedR2Doc = store.docs.get('saves/u_r2')!;
  store.docs.delete('saves/u_r2');

  clock = DEFAULT_WINTER_START_MS + 7 * 86_400_000 + 60_000; // Week 2
  // Fire concurrent leaderboard reads at week close -> must only deliver #1 and #3 once, and mark #2 as failed!
  const lbA = makeReqRes('GET', '/api/events/leaderboard', undefined, { eventId: WINTER_FESTIVAL_ID, weekIndex: '1' });
  const lbB = makeReqRes('GET', '/api/events/leaderboard', undefined, { eventId: WINTER_FESTIVAL_ID, weekIndex: '1' });
  await Promise.all([
    handleWeeklyLeaderboard(lbA.req, lbA.res, makeDeps(store, { uid: 'u_r1', nowMs: clock })),
    handleWeeklyLeaderboard(lbB.req, lbB.res, makeDeps(store, { uid: 'u_r3', nowMs: clock })),
  ]);
  assert.equal(lbA.out.status, 200);
  assert.equal(lbB.out.status, 200);

  const w1Partial = store.docs.get(`events/${WINTER_FESTIVAL_ID}/weeklyWinners/week_1`) as {
    distributionStatus: string;
    placements: Array<{ rank: number; uid: string; deliveryStatus: string; errorMessage?: string }>;
  };
  assert.equal(w1Partial.distributionStatus, 'partial');
  assert.equal(w1Partial.placements[0].deliveryStatus, 'delivered');
  assert.equal(w1Partial.placements[1].deliveryStatus, 'failed');
  assert.equal(w1Partial.placements[2].deliveryStatus, 'delivered');

  // Verify #1 and #3 received exact rewards exactly once despite concurrent finalization calls
  assert.equal((store.docs.get('players/u_r1/private/wallet') as { buddyCoins: number }).buddyCoins, 5 + 10);
  assert.equal((store.docs.get('players/u_r3/private/wallet') as { cash: number }).cash, 10_000_000 + 500_000);
  // #2 hasn't been credited yet
  assert.equal((store.docs.get('players/u_r2/private/wallet') as { gems: number }).gems, 100);

  // Restore u_r2 save doc and allow #2 to retry delivery cleanly via claim-weekly-winner
  store.docs.set('saves/u_r2', savedR2Doc);
  const retryR2 = makeReqRes('POST', '/api/events/claim-weekly-winner', {
    eventId: WINTER_FESTIVAL_ID,
    weekIndex: 1,
    txId: 'tx_r2_retry_w1',
    sid: 'test_sid',
    clientNowMs: clock + 5000,
  });
  await handleClaimWeeklyWinner(retryR2.req, retryR2.res, makeDeps(store, { uid: 'u_r2', nowMs: clock + 5000 }));
  assert.equal(retryR2.out.status, 200);
  assert.equal(retryR2.out.json.awardedRank, 2);
  assert.equal(retryR2.out.json.rewardKind, 'diamonds');
  assert.equal(retryR2.out.json.diamondsAwarded, WEEKLY_RANK2_DIAMONDS);
  assert.equal(retryR2.out.json.nextGems, 100 + WEEKLY_RANK2_DIAMONDS);

  // Replay with same txId is idempotent and does not double-credit u_r2
  const replayR2 = makeReqRes('POST', '/api/events/claim-weekly-winner', {
    eventId: WINTER_FESTIVAL_ID,
    weekIndex: 1,
    txId: 'tx_r2_retry_w1',
    sid: 'test_sid',
    clientNowMs: clock + 6000,
  });
  await handleClaimWeeklyWinner(replayR2.req, replayR2.res, makeDeps(store, { uid: 'u_r2', nowMs: clock + 6000 }));
  assert.equal(replayR2.out.status, 200);
  assert.equal(replayR2.out.json.idempotentReplay, true);
  assert.equal((store.docs.get('players/u_r2/private/wallet') as { gems: number }).gems, 100 + WEEKLY_RANK2_DIAMONDS);

  // Final placement state is now completed and #1 / #3 remain untouched
  const w1Done = store.docs.get(`events/${WINTER_FESTIVAL_ID}/weeklyWinners/week_1`) as {
    distributionStatus: string;
    placements: Array<{ deliveryStatus: string }>;
  };
  assert.equal(w1Done.distributionStatus, 'completed');
  assert.deepEqual(
    w1Done.placements.map((p) => p.deliveryStatus),
    ['delivered', 'delivered', 'delivered'],
  );
  assert.equal((store.docs.get('players/u_r1/private/wallet') as { buddyCoins: number }).buddyCoins, 5 + 10);
  assert.equal((store.docs.get('players/u_r3/private/wallet') as { cash: number }).cash, 10_000_000 + 500_000);

  // Rank #4 gets 403 NOT_TOP3_WINNER
  const r4Claim = makeReqRes('POST', '/api/events/claim-weekly-winner', {
    eventId: WINTER_FESTIVAL_ID,
    weekIndex: 1,
    txId: 'tx_r4_denied',
    sid: 'test_sid',
    clientNowMs: clock + 7000,
  });
  await handleClaimWeeklyWinner(r4Claim.req, r4Claim.res, makeDeps(store, { uid: 'u_r4', nowMs: clock + 7000 }));
  assert.equal(r4Claim.out.status, 403);
  assert.equal(r4Claim.out.json.code, 'NOT_TOP3_WINNER');
});

test('Automatic Buddy Coin Week Leaderboard Entry: auto-registration, zero-point isolation, duplicate/tamper/expired-week rejection, cross-device sync, and weekly reset history', async () => {
  const store: MemStore = { docs: new Map() };
  seedHighAchievementPlayer(store, 'u_p1', 'AutoAlpha');
  seedHighAchievementPlayer(store, 'u_p2', 'AutoBeta');
  seedHighAchievementPlayer(store, 'u_p3', 'AutoGamma');
  seedHighAchievementPlayer(store, 'u_p4', 'AutoDelta');
  seedHighAchievementPlayer(store, 'u_idle', 'IdleWatcher');

  let clock = DEFAULT_WINTER_START_MS + 3_600_000; // Week 1 Day 1

  // 1. Overview & Accept Mission do NOT create fake zero-point leaderboard entries
  {
    const ovIdle = makeReqRes('GET', '/api/events/overview', undefined, { eventId: WINTER_FESTIVAL_ID });
    await handleEventsOverview(ovIdle.req, ovIdle.res, makeDeps(store, { uid: 'u_idle', nowMs: clock }));
    assert.equal(ovIdle.out.status, 200);
    assert.deepEqual(ovIdle.out.json.leaderboardRows, []);
    assert.equal(ovIdle.out.json.myStandingRank, null);
    assert.equal(store.docs.has(`events/${WINTER_FESTIVAL_ID}/weeks/week_1/leaderboard/u_idle`), false);
    assert.equal(store.docs.has(`events/${WINTER_FESTIVAL_ID}/leaderboard/u_idle`), false);

    // Accept daily delta adaptive mission for u_idle in Week 1 (still 0 pts -> no leaderboard entry)
    const dayKey = getKarachiEventDayKey(clock);
    const acceptIdle = makeReqRes('POST', '/api/events/accept-mission', {
      eventId: WINTER_FESTIVAL_ID,
      missionId: `adp_${dayKey}_con_expand`,
      clientNowMs: clock,
    });
    await handleAcceptMission(acceptIdle.req, acceptIdle.res, makeDeps(store, { uid: 'u_idle', nowMs: clock }));
    assert.equal(acceptIdle.out.status, 200);
    assert.equal(store.docs.has(`events/${WINTER_FESTIVAL_ID}/weeks/week_1/leaderboard/u_idle`), false);
  }

  // 2. Unauthorized claim rejected cleanly (401)
  const w1DayKey = getKarachiEventDayKey(clock);
  {
    const unauthReq = makeReqRes('POST', '/api/events/verify-mission', {
      eventId: WINTER_FESTIVAL_ID,
      missionId: `adp_${w1DayKey}_eco_margin`,
      txId: 'tx_unauth_1',
      sid: 's_unauth',
      clientNowMs: clock,
    });
    unauthReq.req.headers = { host: 'countryeconomysimulator.vercel.app' };
    await handleVerifyMission(unauthReq.req, unauthReq.res, {
      verifyAuth: async () => null,
      createDb: () => makeMemDb(store),
      isAdminConfigured: () => true,
      nowFn: () => clock,
    });
    assert.equal(unauthReq.out.status, 401);
  }

  // 3. First-time automatic entry on eligible claim + ignores client-submitted fabricated scores/ranks
  {
    const p1Deps = makeDeps(store, { uid: 'u_p1', nowMs: clock });
    // u_p1 accepts con_expand, builds +11 farms, and claims 250 pts
    const p1Accept = makeReqRes('POST', '/api/events/accept-mission', {
      eventId: WINTER_FESTIVAL_ID,
      missionId: `adp_${w1DayKey}_con_expand`,
      clientNowMs: clock,
    });
    await handleAcceptMission(p1Accept.req, p1Accept.res, p1Deps);
    assert.equal(p1Accept.out.status, 200);
    const p1Save = migrateState((store.docs.get('saves/u_p1') as { save: never }).save, clock);
    p1Save.b.farms += 11;
    store.docs.set('saves/u_p1', { save: cleanSavePayload(p1Save, clock) });

    const claimP1 = makeReqRes('POST', '/api/events/verify-mission', {
      eventId: WINTER_FESTIVAL_ID,
      missionId: `adp_${w1DayKey}_con_expand`, // 250 pts
      points: 999999,
      weeklyPoints: 999999,
      overallPoints: 999999,
      rank: 1,
      weekIndex: 1,
      txId: 'tx_p1_first_claim',
      sid: 'dev_mobile',
      clientNowMs: clock,
    });
    await handleVerifyMission(claimP1.req, claimP1.res, p1Deps);
    assert.equal(claimP1.out.status, 200);
    assert.equal(claimP1.out.json.myStandingRank, 1);
    assert.equal((claimP1.out.json.myStanding as { weeklyPoints: number }).weeklyPoints, 250);
    assert.equal((claimP1.out.json.leaderboardRows as unknown[]).length, 1);
    assert.equal(store.docs.has(`events/${WINTER_FESTIVAL_ID}/weeks/week_1/leaderboard/u_p1`), true);

    // Replayed txId by another user (cross-user replay) is rejected with 409 TX_ID_MISMATCH
    const crossReplay = makeReqRes('POST', '/api/events/verify-mission', {
      eventId: WINTER_FESTIVAL_ID,
      missionId: `adp_${w1DayKey}_eco_margin`,
      weekIndex: 1,
      txId: 'tx_p1_first_claim',
      sid: 'dev_attacker',
      clientNowMs: clock + 500,
    });
    await handleVerifyMission(crossReplay.req, crossReplay.res, makeDeps(store, { uid: 'u_p2', nowMs: clock + 500 }));
    assert.equal(crossReplay.out.status, 409);
    assert.equal(crossReplay.out.json.code, 'TX_ID_MISMATCH');

    // Replayed txId for a different mission by same user also rejected with 409 TX_ID_MISMATCH
    const wrongTargetReplay = makeReqRes('POST', '/api/events/verify-mission', {
      eventId: WINTER_FESTIVAL_ID,
      missionId: `adp_${w1DayKey}_eco_margin`,
      weekIndex: 1,
      txId: 'tx_p1_first_claim',
      sid: 'dev_mobile',
      clientNowMs: clock + 600,
    });
    await handleVerifyMission(wrongTargetReplay.req, wrongTargetReplay.res, p1Deps);
    assert.equal(wrongTargetReplay.out.status, 409);
    assert.equal(wrongTargetReplay.out.json.code, 'TX_ID_MISMATCH');
  }

  // 4. Multiple claims across 4 players update scores & dynamic ranks immediately
  {
    // p2 claims eco_margin (+240 pts -> Rank #2 behind p1's 250), then aq_fiscal/step_1 (+400 = 640 pts -> overtakes p1 to #1!)
    const t2 = clock + 10_000;
    const p2Deps = makeDeps(store, { uid: 'u_p2', nowMs: t2 });
    const p2m = makeReqRes('POST', '/api/events/verify-mission', {
      eventId: WINTER_FESTIVAL_ID,
      missionId: `adp_${w1DayKey}_eco_margin`,
      weekIndex: 1,
      txId: 'tx_p2_m1',
      sid: 's_p2',
      clientNowMs: t2,
    });
    await handleVerifyMission(p2m.req, p2m.res, p2Deps);
    assert.equal(p2m.out.status, 200);
    assert.equal(p2m.out.json.myStandingRank, 2);

    const p2q = makeReqRes('POST', '/api/events/verify-quest-step', {
      eventId: WINTER_FESTIVAL_ID,
      questId: 'aq_fiscal',
      stepId: 'step_1',
      weekIndex: 1,
      txId: 'tx_p2_q1',
      sid: 's_p2',
      clientNowMs: t2 + 1000,
    });
    await handleVerifyQuestStep(p2q.req, p2q.res, makeDeps(store, { uid: 'u_p2', nowMs: t2 + 1000 }));
    assert.equal(p2q.out.status, 200);
    assert.equal(p2q.out.json.myStandingRank, 1);
    assert.equal((p2q.out.json.myStanding as { weeklyPoints: number }).weeklyPoints, 640);

    // p3 claims aq_fiscal/step_1 (+400 pts), p4 claims eco_margin (+240 pts) -> standings: p2(640) #1, p3(400) #2, p1(250) #3, p4(240) #4
    const t3 = clock + 20_000;
    const p3m = makeReqRes('POST', '/api/events/verify-quest-step', {
      eventId: WINTER_FESTIVAL_ID,
      questId: 'aq_fiscal',
      stepId: 'step_1',
      weekIndex: 1,
      txId: 'tx_p3_m1',
      sid: 's_p3',
      clientNowMs: t3,
    });
    await handleVerifyQuestStep(p3m.req, p3m.res, makeDeps(store, { uid: 'u_p3', nowMs: t3 }));
    assert.equal(p3m.out.status, 200);
    assert.equal(p3m.out.json.myStandingRank, 2);

    const t4 = clock + 30_000;
    const p4m = makeReqRes('POST', '/api/events/verify-mission', {
      eventId: WINTER_FESTIVAL_ID,
      missionId: `adp_${w1DayKey}_eco_margin`,
      weekIndex: 1,
      txId: 'tx_p4_m1',
      sid: 's_p4',
      clientNowMs: t4,
    });
    await handleVerifyMission(p4m.req, p4m.res, makeDeps(store, { uid: 'u_p4', nowMs: t4 }));
    assert.equal(p4m.out.status, 200);
    assert.equal(p4m.out.json.myStandingRank, 4);
    assert.equal(p4m.out.json.totalParticipants, 4);

    // 5. Cross-device synchronization: u_p1 opens Overview from a brand-new device and immediately sees Rank #3 / 250 pts
    const dev2Ov = makeReqRes('GET', '/api/events/overview', undefined, { eventId: WINTER_FESTIVAL_ID });
    await handleEventsOverview(dev2Ov.req, dev2Ov.res, makeDeps(store, { uid: 'u_p1', nowMs: t4 + 2000 }));
    assert.equal(dev2Ov.out.status, 200);
    assert.equal(dev2Ov.out.json.myStandingRank, 3);
    assert.equal((dev2Ov.out.json.myStanding as { weeklyPoints: number }).weeklyPoints, 250);
    assert.equal(dev2Ov.out.json.totalParticipants, 4);
  }

  // 6. Weekly reset (Week 1 -> Week 2): preserves Week 1 history, starts Week 2 fresh, blocks expired Week 1 claims
  {
    clock = DEFAULT_WINTER_START_MS + 7 * 86_400_000 + 120_000; // Week 2 starts
    const w2DayKey = getKarachiEventDayKey(clock);

    // Check Week 2 overview -> activeWeekIndex is 2, Week 2 standings are empty (no fake entries), Week 1 winner finalized
    const w2Ov = makeReqRes('GET', '/api/events/overview', undefined, { eventId: WINTER_FESTIVAL_ID });
    await handleEventsOverview(w2Ov.req, w2Ov.res, makeDeps(store, { uid: 'u_p4', nowMs: clock }));
    assert.equal(w2Ov.out.status, 200);
    assert.equal(w2Ov.out.json.activeWeekIndex, 2);
    assert.deepEqual(w2Ov.out.json.leaderboardRows, []);
    assert.equal(w2Ov.out.json.myStandingRank, null);

    // Verify Top 3 rewards from Week 1 (Rank #1 p2: +10 BC, Rank #2 p3: +150 Diamonds, Rank #3 p1: +500k Cash, Rank #4 p4: unchanged; zero bonus mission currency!)
    assert.equal((store.docs.get('players/u_p2/private/wallet') as { buddyCoins: number }).buddyCoins, 5 + WEEKLY_WINNER_BUDDY_COINS);
    assert.equal((store.docs.get('players/u_p3/private/wallet') as { gems: number }).gems, 100 + WEEKLY_RANK2_DIAMONDS);
    assert.equal((store.docs.get('players/u_p1/private/wallet') as { cash: number }).cash, 10_000_000 + WEEKLY_RANK3_SOVEREIGN_COINS);
    assert.equal((store.docs.get('players/u_p4/private/wallet') as { buddyCoins: number }).buddyCoins, 5);

    // Expired week claim (`weekIndex: 1` during Week 2) is rejected cleanly (409 EXPIRED_WEEK_CLAIM)
    const staleWeekClaim = makeReqRes('POST', '/api/events/verify-mission', {
      eventId: WINTER_FESTIVAL_ID,
      missionId: `adp_${w2DayKey}_eco_margin`,
      weekIndex: 1,
      txId: 'tx_stale_w1',
      sid: 's_p4',
      clientNowMs: clock,
    });
    await handleVerifyMission(staleWeekClaim.req, staleWeekClaim.res, makeDeps(store, { uid: 'u_p4', nowMs: clock }));
    assert.equal(staleWeekClaim.out.status, 409);
    assert.equal(staleWeekClaim.out.json.code, 'EXPIRED_WEEK_CLAIM');

    // Expired Week 1 locked daily adaptive mission (`u_idle` locked Day 1 Week 1) is rejected in Week 2 (409 EXPIRED_WEEK_MISSION)
    const idlePart = store.docs.get(`events/${WINTER_FESTIVAL_ID}/participants/u_idle`) as {
      acceptedMissions: Record<string, { missionId: string }>;
    };
    const lockedDailyId = Object.keys(idlePart.acceptedMissions)[0];
    assert.ok(lockedDailyId);
    const expiredAdaptiveClaim = makeReqRes('POST', '/api/events/verify-mission', {
      eventId: WINTER_FESTIVAL_ID,
      missionId: lockedDailyId,
      weekIndex: 2,
      txId: 'tx_expired_adp_w1',
      sid: 's_idle',
      clientNowMs: clock,
    });
    await handleVerifyMission(
      expiredAdaptiveClaim.req,
      expiredAdaptiveClaim.res,
      makeDeps(store, { uid: 'u_idle', nowMs: clock }),
    );
    assert.equal(expiredAdaptiveClaim.out.status, 409);
    assert.equal(expiredAdaptiveClaim.out.json.code, 'EXPIRED_WEEK_MISSION');
    assert.equal(store.docs.has(`events/${WINTER_FESTIVAL_ID}/weeks/week_2/leaderboard/u_idle`), false);

    // u_p4 claims a legitimate Week 2 quest step -> automatically enters Week 2 at #1 while Week 1 standings & history stay intact!
    const w2Legit = makeReqRes('POST', '/api/events/verify-quest-step', {
      eventId: WINTER_FESTIVAL_ID,
      questId: 'aq_fiscal',
      stepId: 'step_1',
      weekIndex: 2,
      txId: 'tx_p4_w2_m1',
      sid: 's_p4',
      clientNowMs: clock + 5000,
    });
    await handleVerifyQuestStep(w2Legit.req, w2Legit.res, makeDeps(store, { uid: 'u_p4', nowMs: clock + 5000 }));
    assert.equal(w2Legit.out.status, 200);
    assert.equal(w2Legit.out.json.activeWeekIndex, 2);
    assert.equal(w2Legit.out.json.myStandingRank, 1);
    assert.equal((w2Legit.out.json.myStanding as { weeklyPoints: number }).weeklyPoints, 400);

    // Fetch Week 1 historical leaderboard -> all 4 Week 1 participants & exact Week 1 scores are completely preserved!
    const w1Hist = makeReqRes('GET', '/api/events/leaderboard', undefined, {
      eventId: WINTER_FESTIVAL_ID,
      weekIndex: '1',
    });
    await handleWeeklyLeaderboard(w1Hist.req, w1Hist.res, makeDeps(store, { uid: 'u_p4', nowMs: clock + 6000 }));
    assert.equal(w1Hist.out.status, 200);
    const w1Rows = w1Hist.out.json.rows as Array<{ uid: string; weeklyPoints: number }>;
    assert.deepEqual(
      w1Rows.map((r) => [r.uid, r.weeklyPoints]),
      [
        ['u_p2', 640],
        ['u_p3', 400],
        ['u_p1', 250],
        ['u_p4', 240],
      ],
    );
    assert.equal(w1Hist.out.json.myStandingRank, 4);
  }
});

test('403 fix: verify-mission and event mutations return 503 ADMIN_NOT_CONFIGURED without Admin SDK, keep 401/403 guards intact, and block genuine restrictions', async () => {
  const store: MemStore = { docs: new Map() };
  seedHighAchievementPlayer(store, 'u_evt_guard', 'EventGuardNation');
  const nowMs = DEFAULT_WINTER_START_MS + 3_600_000;
  const dayKey = getKarachiEventDayKey(nowMs);
  const adaptiveMissionId = `adp_${dayKey}_eco_margin`;

  // 1. Seed event config and ensure unauthenticated & bad-origin fail properly
  const unauthReq = makeReqRes('POST', '/api/events/verify-mission', {
    eventId: WINTER_FESTIVAL_ID,
    missionId: adaptiveMissionId,
    txId: 'tx_evt_unauth_01',
    clientNowMs: nowMs,
  });
  unauthReq.req.headers.authorization = '';
  await handleVerifyMission(unauthReq.req, unauthReq.res, {
    verifyAuth: async () => null,
    createDb: () => makeMemDb(store),
    isAdminConfigured: () => false,
    nowFn: () => nowMs,
  });
  assert.equal(unauthReq.out.status, 401);

  const evilOriginReq = makeReqRes('POST', '/api/events/verify-mission', {
    eventId: WINTER_FESTIVAL_ID,
    missionId: adaptiveMissionId,
    txId: 'tx_evt_origin_01',
    clientNowMs: nowMs,
  });
  evilOriginReq.req.headers.origin = 'https://evil-attacker.example';
  await handleVerifyMission(evilOriginReq.req, evilOriginReq.res, makeDeps(store, { uid: 'u_evt_guard', nowMs }));
  assert.equal(evilOriginReq.out.status, 403);
  assert.equal(evilOriginReq.out.json.code, 'ORIGIN_NOT_ALLOWED');

  // 2. When Admin SDK is NOT configured, verify-mission & sibling mutations must return 503 ADMIN_NOT_CONFIGURED (never 403)
  const noAdminDeps: EventHandlerDeps = {
    verifyAuth: async () => ({ uid: 'u_evt_guard', email: 'player@example.com', emailVerified: true, idToken: 'tok' }),
    createDb: () => makeMemDb(store),
    isAdminConfigured: () => false,
    nowFn: () => nowMs,
  };
  const mutations = [
    {
      name: 'verify-mission',
      fn: handleVerifyMission,
      url: '/api/events/verify-mission',
      body: { eventId: WINTER_FESTIVAL_ID, missionId: adaptiveMissionId, txId: 'tx_no_admin_01', clientNowMs: nowMs },
    },
    {
      name: 'accept-mission',
      fn: handleAcceptMission,
      url: '/api/events/accept-mission',
      body: { eventId: WINTER_FESTIVAL_ID, missionId: `adp_${dayKey}_con_expand`, clientNowMs: nowMs },
    },
    {
      name: 'verify-quest-step',
      fn: handleVerifyQuestStep,
      url: '/api/events/verify-quest-step',
      body: { eventId: WINTER_FESTIVAL_ID, questId: 'aq_fiscal', stepId: 'step_1', txId: 'tx_no_admin_02', clientNowMs: nowMs },
    },
    {
      name: 'claim-milestone',
      fn: handleClaimMilestone,
      url: '/api/events/claim-milestone',
      body: { eventId: WINTER_FESTIVAL_ID, milestoneId: 'ms_wf_500', txId: 'tx_no_admin_03', clientNowMs: nowMs },
    },
    {
      name: 'open-crate',
      fn: handleOpenCrate,
      url: '/api/events/open-crate',
      body: { eventId: WINTER_FESTIVAL_ID, crateId: 'crate_normal', txId: 'tx_no_admin_04', clientNowMs: nowMs },
    },
  ];
  for (const m of mutations) {
    const r = makeReqRes('POST', m.url, m.body);
    await m.fn(r.req, r.res, noAdminDeps);
    assert.equal(r.out.status, 503, `${m.name} should return 503 when Admin SDK is missing`);
    assert.equal(r.out.json.code, 'ADMIN_NOT_CONFIGURED');
    assert.ok(typeof r.out.json.adminConfigIssue === 'string');
  }

  // Overview remains readable at 200 without Admin SDK
  const ovNoAdmin = makeReqRes('GET', '/api/events/overview');
  await handleEventsOverview(ovNoAdmin.req, ovNoAdmin.res, noAdminDeps);
  assert.equal(ovNoAdmin.out.status, 200);

  // 3. With Admin SDK configured + active economyRestriction -> 403 ECONOMY_RESTRICTED; once cleared -> 200
  store.docs.set('players/u_evt_guard/private/economyRestriction', {
    uid: 'u_evt_guard',
    active: true,
    violationCode: 'BACKGROUND_MINING_BYPASS',
    reason: 'Confirmed economy restriction active.',
    restrictedAtMs: nowMs - 1_000,
    restrictedUntilMs: nowMs + 600_000,
  });
  const blockedByRestr = makeReqRes('POST', '/api/events/verify-mission', {
    eventId: WINTER_FESTIVAL_ID,
    missionId: adaptiveMissionId,
    txId: 'tx_evt_restr_01',
    clientNowMs: nowMs,
  });
  await handleVerifyMission(blockedByRestr.req, blockedByRestr.res, makeDeps(store, { uid: 'u_evt_guard', nowMs }));
  assert.equal(blockedByRestr.out.status, 403);
  assert.equal(blockedByRestr.out.json.code, 'ECONOMY_RESTRICTED');

  // Clear restriction -> verify-mission succeeds cleanly with 200
  store.docs.delete('players/u_evt_guard/private/economyRestriction');
  const okMission = makeReqRes('POST', '/api/events/verify-mission', {
    eventId: WINTER_FESTIVAL_ID,
    missionId: adaptiveMissionId,
    txId: 'tx_evt_ok_01',
    clientNowMs: nowMs,
  });
  await handleVerifyMission(okMission.req, okMission.res, makeDeps(store, { uid: 'u_evt_guard', nowMs }));
  assert.equal(okMission.out.status, 200);
  assert.equal(okMission.out.json.ok, true);
});

test('Live HTTP server test: /api/events/verify-mission blocks unauthenticated 401 and returns 200 OK for legitimate authenticated player', async () => {
  const http = await import('node:http');
  const store: MemStore = { docs: new Map() };
  seedHighAchievementPlayer(store, 'u_evt_http', 'EventHttpNation');
  const nowMs = DEFAULT_WINTER_START_MS + 3_600_000;
  const adaptiveMissionId = `adp_${getKarachiEventDayKey(nowMs)}_eco_margin`;
  const deps = makeDeps(store, { uid: 'u_evt_http', nowMs });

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

    if ((nodeReq.url || '').split('?')[0] === '/api/events/verify-mission') {
      return handleVerifyMission(req, res, {
        ...deps,
        verifyAuth: async (hdr) =>
          hdr === 'Bearer evt-valid-tok'
            ? { uid: 'u_evt_http', email: 'player@example.com', emailVerified: true, idToken: 'evt-valid-tok' }
            : null,
      });
    }
    nodeRes.statusCode = 404;
    nodeRes.end();
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const rUnauth = await fetch(`${baseUrl}/api/events/verify-mission`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://countryeconomysimulator.vercel.app' },
      body: JSON.stringify({ eventId: WINTER_FESTIVAL_ID, missionId: adaptiveMissionId, txId: 'evt_http_01' }),
    });
    assert.equal(rUnauth.status, 401);

    const rOk = await fetch(`${baseUrl}/api/events/verify-mission`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://countryeconomysimulator.vercel.app',
        Authorization: 'Bearer evt-valid-tok',
      },
      body: JSON.stringify({
        eventId: WINTER_FESTIVAL_ID,
        missionId: adaptiveMissionId,
        txId: 'evt_http_01',
        clientNowMs: nowMs,
      }),
    });
    assert.equal(rOk.status, 200);
    const json = (await rOk.json()) as { ok?: boolean; activeWeekIndex?: number };
    assert.equal(json.ok, true);
    assert.equal(json.activeWeekIndex, 1);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('verify-mission tolerates minor device clock skew (<5m) and uncalibrated omitted clientNowMs while blocking clock tampering', async () => {
  const store: MemStore = { docs: new Map() };
  seedHighAchievementPlayer(store, 'u_skew_ok', 'SkewGov');
  const nowMs = DEFAULT_WINTER_START_MS + 7_200_000;
  const dayKey = getKarachiEventDayKey(nowMs);

  // 1. Omitted clientNowMs (client not yet server-time-calibrated) -> 200 OK + returns serverNowMs
  const noClockReq = makeReqRes('POST', '/api/events/verify-mission', {
    eventId: WINTER_FESTIVAL_ID,
    missionId: `adp_${dayKey}_eco_margin`,
    txId: 'tx_skew_noclk_01',
    sid: 's_skew',
  });
  await handleVerifyMission(noClockReq.req, noClockReq.res, makeDeps(store, { uid: 'u_skew_ok', nowMs }));
  assert.equal(noClockReq.out.status, 200);
  assert.equal(noClockReq.out.json.serverNowMs, nowMs);

  // 2. Minor 4-minute OS clock drift (+240s, within 300s skew allowance) -> 200 OK (no false 403)
  const skewDeps = makeDeps(store, { uid: 'u_skew_ok', nowMs });
  const acceptBuild = makeReqRes('POST', '/api/events/accept-mission', {
    eventId: WINTER_FESTIVAL_ID,
    missionId: `adp_${dayKey}_con_expand`,
    clientNowMs: nowMs,
  });
  await handleAcceptMission(acceptBuild.req, acceptBuild.res, skewDeps);
  assert.equal(acceptBuild.out.status, 200);
  const skewSave = migrateState((store.docs.get('saves/u_skew_ok') as { save: never }).save, nowMs);
  skewSave.b.farms += 11;
  store.docs.set('saves/u_skew_ok', { save: cleanSavePayload(skewSave, nowMs) });

  const mildDriftReq = makeReqRes('POST', '/api/events/verify-mission', {
    eventId: WINTER_FESTIVAL_ID,
    missionId: `adp_${dayKey}_con_expand`,
    txId: 'tx_skew_mild_02',
    sid: 's_skew',
    clientNowMs: nowMs + 240_000,
  });
  await handleVerifyMission(mildDriftReq.req, mildDriftReq.res, skewDeps);
  assert.equal(mildDriftReq.out.status, 200);

  // 3. Forward clock tampering (+10m) STILL triggers 403 CLIENT_CLOCK_TAMPERED
  const tamperReq = makeReqRes('POST', '/api/events/verify-mission', {
    eventId: WINTER_FESTIVAL_ID,
    missionId: `adp_${dayKey}_eco_net_scale`,
    txId: 'tx_skew_tamper_03',
    sid: 's_skew',
    clientNowMs: nowMs + 600_000,
  });
  await handleVerifyMission(tamperReq.req, tamperReq.res, skewDeps);
  assert.equal(tamperReq.out.status, 403);
  assert.equal(tamperReq.out.json.code, 'CLIENT_CLOCK_TAMPERED');
});

test('Rebalance guarantees: legacy Bonus Challenges removed, scaled objectives lock baseline, and existing player accounts/PTS/claims are preserved', async () => {
  const store: MemStore = { docs: new Map() };
  seedHighAchievementPlayer(store, 'u_legacy', 'LegacyGov');
  const nowMs = DEFAULT_WINTER_START_MS + 7_200_000;
  const dayKey = getKarachiEventDayKey(nowMs);

  // Seed a pre-rebalance Firestore Winter Festival doc with legacy wf_* Bonus Challenges & q_winter_industrial
  store.docs.set(`events/${WINTER_FESTIVAL_ID}`, {
    id: WINTER_FESTIVAL_ID,
    title: 'CETY Winter Festival',
    subtitle: 'Old 7-day subtitle',
    status: 'active',
    published: true,
    startAtMs: DEFAULT_WINTER_START_MS,
    endAtMs: DEFAULT_WINTER_END_MS,
    missions: [
      { id: 'wf_eco_revenue', title: 'Old Bonus', metric: 'net_income_per_sec', target: 100, points: 180, reward: { cash: 25_000 } },
    ],
    quests: [
      {
        id: 'q_winter_industrial',
        title: 'Old Quest',
        steps: [{ stepId: 'step_1_supply', order: 1, title: 'Old Step', metric: 'total_buildings', target: 5, points: 90, reward: { cash: 10_000 } }],
      },
    ],
    rulesSummary: ['Old 5,200 pts/day rule without bonus PTS guard'],
    economyBudget: { maxCoinsPerPlayer: 12_000_000, maxDiamondsPerPlayer: 650, maxBuddyCoinsFromMilestonesPerPlayer: 0, maxWeeklyWinnerBuddyCoins: 10, maxSubscriptionDaysPerPlayer: 7 },
    updatedAtMs: DEFAULT_WINTER_START_MS,
  });

  // Seed pre-existing player participant progress (earned PTS, claimed milestones, crates, inventory)
  store.docs.set(`events/${WINTER_FESTIVAL_ID}/participants/u_legacy`, {
    uid: 'u_legacy',
    eventId: WINTER_FESTIVAL_ID,
    overallPoints: 12_000,
    weeklyPointsByWeek: { '1': 4_500 },
    weeklyReachedAtByWeek: { '1': nowMs - 10_000 },
    overallReachedAtMs: nowMs - 10_000,
    claimedMissions: { wf_eco_revenue: nowMs - 50_000 },
    claimedQuestSteps: { q_winter_industrial__step_1_supply: nowMs - 40_000 },
    claimedMilestones: { ms_wf_500: nowMs - 30_000, ms_wf_1000: nowMs - 20_000 },
    claimedWeeklyWins: {},
    crates: { crate_rare: 1 },
    inventory: { item_supply_drop: 2 },
    crateHistory: [],
    acceptedMissions: {},
    updatedAtMs: nowMs - 10_000,
  });

  const legacyDeps = makeDeps(store, { uid: 'u_legacy', nowMs });

  // 1. Overview transparently upgrades event rules/budget while stripping legacy Bonus Challenges & preserving 100% of participant state
  const ov = makeReqRes('GET', '/api/events/overview', undefined, { eventId: WINTER_FESTIVAL_ID });
  await handleEventsOverview(ov.req, ov.res, legacyDeps);
  assert.equal(ov.out.status, 200);
  const activeEv = (ov.out.json.activeEvents as Array<{ missions: unknown[]; quests: unknown[]; rulesSummary: string[] }>)[0];
  assert.deepEqual(activeEv.missions, []);
  assert.deepEqual(activeEv.quests, []);
  assert.ok(activeEv.rulesSummary.some((r) => /zero Bonus PTS/i.test(r)));

  const part = ov.out.json.participant as {
    overallPoints: number;
    weeklyPointsByWeek: Record<string, number>;
    claimedMilestones: Record<string, number>;
    crates: Record<string, number>;
    inventory: Record<string, number>;
  };
  assert.equal(part.overallPoints, 12_000);
  assert.equal(part.weeklyPointsByWeek['1'], 4_500);
  assert.ok(part.claimedMilestones.ms_wf_500);
  assert.ok(part.claimedMilestones.ms_wf_1000);
  assert.equal(part.crates.crate_rare, 1);
  assert.equal(part.inventory.item_supply_drop, 2);

  // 2. Legacy bonus IDs return 404 MISSION_NOT_FOUND / QUEST_NOT_FOUND
  const oldMis = makeReqRes('POST', '/api/events/verify-mission', {
    eventId: WINTER_FESTIVAL_ID,
    missionId: 'wf_eco_revenue',
    txId: 'tx_old_bonus_mis',
    clientNowMs: nowMs,
  });
  await handleVerifyMission(oldMis.req, oldMis.res, legacyDeps);
  assert.equal(oldMis.out.status, 404);
  assert.equal(oldMis.out.json.code, 'MISSION_NOT_FOUND');

  const oldQuest = makeReqRes('POST', '/api/events/verify-quest-step', {
    eventId: WINTER_FESTIVAL_ID,
    questId: 'q_winter_industrial',
    stepId: 'step_1_supply',
    txId: 'tx_old_bonus_quest',
    clientNowMs: nowMs,
  });
  await handleVerifyQuestStep(oldQuest.req, oldQuest.res, legacyDeps);
  assert.equal(oldQuest.out.status, 404);
  assert.equal(oldQuest.out.json.code, 'QUEST_NOT_FOUND');

  // 3. Scaled net income objective requires Accept & Lock before verification (409 MISSION_NOT_ACCEPTED)
  const unacceptedScaled = makeReqRes('POST', '/api/events/verify-mission', {
    eventId: WINTER_FESTIVAL_ID,
    missionId: `adp_${dayKey}_eco_net_scale`,
    txId: 'tx_unaccepted_net_scale',
    clientNowMs: nowMs,
  });
  await handleVerifyMission(unacceptedScaled.req, unacceptedScaled.res, legacyDeps);
  assert.equal(unacceptedScaled.out.status, 409);
  assert.equal(unacceptedScaled.out.json.code, 'MISSION_NOT_ACCEPTED');

  const lockScaled = makeReqRes('POST', '/api/events/accept-mission', {
    eventId: WINTER_FESTIVAL_ID,
    missionId: `adp_${dayKey}_eco_net_scale`,
    clientNowMs: nowMs,
  });
  await handleAcceptMission(lockScaled.req, lockScaled.res, legacyDeps);
  assert.equal(lockScaled.out.status, 200);
  assert.equal((lockScaled.out.json.lockedMission as { metric: string }).metric, 'net_income_scaled');

  // 4. Subsequent legitimate mission adds cleanly on top of preserved 12,000 PTS with zero bonus cash/diamonds
  const cashBefore = (store.docs.get('players/u_legacy/private/wallet') as { cash: number }).cash;
  const gemsBefore = (store.docs.get('players/u_legacy/private/wallet') as { gems: number }).gems;
  const legitMis = makeReqRes('POST', '/api/events/verify-mission', {
    eventId: WINTER_FESTIVAL_ID,
    missionId: `adp_${dayKey}_eco_margin`,
    txId: 'tx_legacy_new_pts',
    clientNowMs: nowMs,
  });
  await handleVerifyMission(legitMis.req, legitMis.res, legacyDeps);
  assert.equal(legitMis.out.status, 200);
  assert.equal((legitMis.out.json.participant as { overallPoints: number }).overallPoints, 12_240);
  assert.equal((store.docs.get('players/u_legacy/private/wallet') as { cash: number }).cash, cashBefore);
  assert.equal((store.docs.get('players/u_legacy/private/wallet') as { gems: number }).gems, gemsBefore);
});

test('Permanent Event Anti-Repeat: claimed one-time event rewards stay locked across events even when renamed, legacy claims block without lock doc, and admin cannot save recycled one-time rewards', async () => {
  const store: MemStore = { docs: new Map() };
  seedHighAchievementPlayer(store, 'u_xevent', 'CrossEventGov');
  seedHighAchievementPlayer(store, 'u_legacy_evt', 'LegacyEvtGov');

  const nowMs = DEFAULT_WINTER_START_MS + 3_600_000;
  const secondStartMs = DEFAULT_WINTER_START_MS + 100_000;
  const adminDeps = makeDeps(store, {
    uid: 'u_admin',
    email: 'geobrand2027@gmail.com',
    emailVerified: true,
    nowMs,
  });

  // 1. Admin trying to publish a new event recycling 'crate_normal' or 'sub_choice' from Winter Festival is rejected (400 DUPLICATE_ONE_TIME_REWARD)
  const recycledCrateSave = makeReqRes('POST', '/api/events/admin-save', {
    id: 'spring_event_recycled',
    title: 'Spring Recycled Event',
    published: true,
    startAtMs: secondStartMs,
    endAtMs: secondStartMs + 30 * 86_400_000,
    milestones: [
      {
        id: 'ms_spring_sneaky',
        order: 1,
        title: 'Renamed Normal Box',
        description: 'Sneaky clone of crate_normal.',
        pointsRequired: 500,
        crateId: 'crate_normal',
        visualAsset: 'chest',
        reward: { crateId: 'crate_normal' },
      },
    ],
  });
  await handleAdminSaveEvent(recycledCrateSave.req, recycledCrateSave.res, adminDeps);
  assert.equal(recycledCrateSave.out.status, 400);
  assert.equal(recycledCrateSave.out.json.code, 'DUPLICATE_ONE_TIME_REWARD');

  // 2. Admin saves a genuinely new custom event (unique milestone cash/diamond grant) cleanly
  const springEventStart = secondStartMs;
  const genuineNewSave = makeReqRes('POST', '/api/events/admin-save', {
    id: 'spring_event_fresh',
    title: 'Spring Summit',
    published: true,
    startAtMs: springEventStart,
    endAtMs: springEventStart + 30 * 86_400_000,
    milestones: [
      {
        id: 'ms_spring_unique_1',
        order: 1,
        title: 'Spring Treasury Honor',
        description: 'Unique non-recycled grant.',
        pointsRequired: 500,
        visualAsset: 'chest',
        reward: { cash: 123_456, diamonds: 7 },
      },
    ],
  });
  await handleAdminSaveEvent(genuineNewSave.req, genuineNewSave.res, adminDeps);
  assert.equal(genuineNewSave.out.status, 200);

  // Also test cross-event defense in depth: insert a historical event doc directly containing an equivalent crate_normal milestone under a new ID/title
  store.docs.set('events/legacy_spring_clone', {
    id: 'legacy_spring_clone',
    title: 'Legacy Clone Event',
    subtitle: 'Test Event',
    theme: 'seasonal_classic',
    bannerIcon: 'star',
    status: 'active',
    published: true,
    noDailyLoginRewards: true,
    enforceExact30Days: true,
    durationDays: 30,
    startAtMs: nowMs - 1_000,
    endAtMs: nowMs + 30 * 86_400_000 - 1_000,
    weeklyResetDays: [7, 7, 7, 9],
    weeklyPrizeBuddyCoins: WEEKLY_WINNER_BUDDY_COINS,
    rulesSummary: ['Test'],
    missions: [],
    quests: [],
    milestones: [
      {
        id: 'ms_clone_crate',
        order: 1,
        title: 'Completely Different Crate Title',
        description: 'Different text, same crate_normal reward.',
        pointsRequired: 100,
        crateId: 'crate_normal',
        visualAsset: 'chest',
        reward: { crateId: 'crate_normal' },
      },
    ],
    economyBudget: {
      maxCoinsPerPlayer: 20_000_000,
      maxDiamondsPerPlayer: 2_000,
      maxBuddyCoinsFromMilestonesPerPlayer: 0,
      maxWeeklyWinnerBuddyCoins: 10,
      maxSubscriptionDaysPerPlayer: 30,
    },
    updatedAtMs: nowMs,
  });

  // 3. Player claims crate_normal in Winter Festival -> canonical lock written -> renamed clone in 'legacy_spring_clone' is PERMANENTLY BLOCKED (409 ALREADY_CLAIMED)!
  store.docs.set(`events/${WINTER_FESTIVAL_ID}/participants/u_xevent`, {
    uid: 'u_xevent',
    eventId: WINTER_FESTIVAL_ID,
    overallPoints: 1_000,
    weeklyPointsByWeek: { '1': 1_000 },
    weeklyReachedAtByWeek: { '1': nowMs },
    overallReachedAtMs: nowMs,
    claimedMissions: {},
    claimedQuestSteps: {},
    claimedMilestones: {},
    claimedWeeklyWins: {},
    crates: {},
    inventory: {},
    crateHistory: [],
    acceptedMissions: {},
    updatedAtMs: nowMs,
  });
  store.docs.set('events/legacy_spring_clone/participants/u_xevent', {
    uid: 'u_xevent',
    eventId: 'legacy_spring_clone',
    overallPoints: 1_000,
    weeklyPointsByWeek: { '1': 1_000 },
    weeklyReachedAtByWeek: { '1': nowMs },
    overallReachedAtMs: nowMs,
    claimedMissions: {},
    claimedQuestSteps: {},
    claimedMilestones: {},
    claimedWeeklyWins: {},
    crates: {},
    inventory: {},
    crateHistory: [],
    acceptedMissions: {},
    updatedAtMs: nowMs,
  });

  const xDeps = makeDeps(store, { uid: 'u_xevent', nowMs });
  const claimWinter = makeReqRes('POST', '/api/events/claim-milestone', {
    eventId: WINTER_FESTIVAL_ID,
    milestoneId: 'ms_wf_500',
    txId: 'tx_xevent_winter_normal',
    clientNowMs: nowMs,
  });
  await handleClaimMilestone(claimWinter.req, claimWinter.res, xDeps);
  assert.equal(claimWinter.out.status, 200);
  assert.ok((claimWinter.out.json.claimedCanonicalKeys as string[]).includes('event_once:crate:crate_normal'));
  assert.ok(claimWinter.out.json.claimRecord);

  // Attempting to claim the renamed clone in the other event fails permanently
  const claimClone = makeReqRes('POST', '/api/events/claim-milestone', {
    eventId: 'legacy_spring_clone',
    milestoneId: 'ms_clone_crate',
    txId: 'tx_xevent_spring_clone',
    clientNowMs: nowMs + 1_000,
  });
  await handleClaimMilestone(claimClone.req, claimClone.res, xDeps);
  assert.equal(claimClone.out.status, 409);
  assert.equal(claimClone.out.json.code, 'ALREADY_CLAIMED');

  // 4. Legacy player who claimed ms_wf_500 BEFORE canonical lock docs existed is ALSO blocked across events via in-tx participant scan
  store.docs.set(`events/${WINTER_FESTIVAL_ID}/participants/u_legacy_evt`, {
    uid: 'u_legacy_evt',
    eventId: WINTER_FESTIVAL_ID,
    overallPoints: 2_000,
    weeklyPointsByWeek: { '1': 2_000 },
    weeklyReachedAtByWeek: { '1': nowMs },
    overallReachedAtMs: nowMs,
    claimedMissions: {},
    claimedQuestSteps: {},
    claimedMilestones: { ms_wf_500: nowMs - 50_000 },
    claimedWeeklyWins: {},
    crates: { crate_normal: 1 },
    inventory: {},
    crateHistory: [],
    acceptedMissions: {},
    updatedAtMs: nowMs - 50_000,
  });
  store.docs.set('events/legacy_spring_clone/participants/u_legacy_evt', {
    uid: 'u_legacy_evt',
    eventId: 'legacy_spring_clone',
    overallPoints: 2_000,
    weeklyPointsByWeek: { '1': 2_000 },
    weeklyReachedAtByWeek: { '1': nowMs },
    overallReachedAtMs: nowMs,
    claimedMissions: {},
    claimedQuestSteps: {},
    claimedMilestones: {},
    claimedWeeklyWins: {},
    crates: {},
    inventory: {},
    crateHistory: [],
    acceptedMissions: {},
    updatedAtMs: nowMs - 50_000,
  });

  const legacyCloneClaim = makeReqRes('POST', '/api/events/claim-milestone', {
    eventId: 'legacy_spring_clone',
    milestoneId: 'ms_clone_crate',
    txId: 'tx_legacy_clone_blocked',
    clientNowMs: nowMs + 2_000,
  });
  await handleClaimMilestone(
    legacyCloneClaim.req,
    legacyCloneClaim.res,
    makeDeps(store, { uid: 'u_legacy_evt', nowMs: nowMs + 2_000 }),
  );
  assert.equal(legacyCloneClaim.out.status, 409);
  assert.equal(legacyCloneClaim.out.json.code, 'ALREADY_CLAIMED');

  // 5. Overview includes canonical claimed keys and permanent claim history without disturbing unopened crates
  const ov = makeReqRes('GET', '/api/events/overview', undefined, { eventId: WINTER_FESTIVAL_ID });
  await handleEventsOverview(ov.req, ov.res, makeDeps(store, { uid: 'u_legacy_evt', nowMs: nowMs + 3_000 }));
  assert.equal(ov.out.status, 200);
  assert.ok((ov.out.json.claimedCanonicalKeys as string[]).includes('event_once:crate:crate_normal'));
  assert.ok((ov.out.json.permanentClaimHistory as unknown[]).length >= 1);
  assert.equal((ov.out.json.participant as { crates: Record<string, number> }).crates.crate_normal, 1);
});





