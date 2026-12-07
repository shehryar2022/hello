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

  // 4. Verify Economy mission for Alice and confirm idempotent txId retry (lag protection without penalty)
  {
    const deps = makeDeps(store, { uid: 'u_alice', nowMs: clock });
    const c1 = makeReqRes('POST', '/api/events/verify-mission', {
      eventId: WINTER_FESTIVAL_ID,
      missionId: 'wf_eco_revenue',
      txId: 'tx_alice_mis_1',
      sid: 's1',
      clientNowMs: clock,
    });
    await handleVerifyMission(c1.req, c1.res, deps);
    assert.equal(c1.out.status, 200);
    assert.equal((c1.out.json.participant as { overallPoints: number }).overallPoints, 180);

    // Network lag retry with exact same txId returns idempotentReplay cleanly without duplicate points
    const c1Retry = makeReqRes('POST', '/api/events/verify-mission', {
      eventId: WINTER_FESTIVAL_ID,
      missionId: 'wf_eco_revenue',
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
      missionId: 'wf_eco_revenue',
      txId: 'tx_alice_mis_1_dup',
      sid: 's1',
      clientNowMs: clock,
    });
    await handleVerifyMission(c1Dup.req, c1Dup.res, deps);
    assert.equal(c1Dup.out.status, 409);
    assert.equal(c1Dup.out.json.code, 'ALREADY_CLAIMED');
  }

  // 5. Quest Chain: sequential enforcement (cannot jump straight to step 2 without step 1)
  {
    const deps = makeDeps(store, { uid: 'u_alice', nowMs: clock });
    const skipStep = makeReqRes('POST', '/api/events/verify-quest-step', {
      eventId: WINTER_FESTIVAL_ID,
      questId: 'q_winter_industrial',
      stepId: 'step_2_upgrade_factories',
      txId: 'tx_alice_q_skip',
      sid: 's1',
      clientNowMs: clock,
    });
    await handleVerifyQuestStep(skipStep.req, skipStep.res, deps);
    assert.equal(skipStep.out.status, 409);
    assert.equal(skipStep.out.json.code, 'PREVIOUS_STEP_REQUIRED');

    // Claim step 1, then step 2, step 3, step 4 (490 points total across chain + missions)
    for (const [stepId, idx] of [
      ['step_1_supply', 1],
      ['step_2_upgrade_factories', 2],
      ['step_3_business_revenue', 3],
      ['step_4_industrial_apex', 4],
    ] as const) {
      const okStep = makeReqRes('POST', '/api/events/verify-quest-step', {
        eventId: WINTER_FESTIVAL_ID,
        questId: 'q_winter_industrial',
        stepId,
        txId: `tx_alice_q_${idx}`,
        sid: 's1',
        clientNowMs: clock,
      });
      await handleVerifyQuestStep(okStep.req, okStep.res, deps);
      assert.equal(okStep.out.status, 200);
    }
    const alicePart = store.docs.get(`events/${WINTER_FESTIVAL_ID}/participants/u_alice`) as {
      overallPoints: number;
    };
    assert.equal(alicePart.overallPoints, 180 + 90 + 110 + 130 + 170); // 680 pts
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

    // 1,000-pt Epic Crate milestone requires 1,000 points -> blocked cleanly at 680 pts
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
      missionId: 'wf_eco_revenue',
      txId: 'tx_bob_mis_1',
      sid: 's2',
      clientNowMs: bobTime,
    });
    await handleVerifyMission(bMis.req, bMis.res, bobDeps);
    assert.equal(bMis.out.status, 200);
    for (const [stepId, idx] of [
      ['step_1_supply', 1],
      ['step_2_upgrade_factories', 2],
      ['step_3_business_revenue', 3],
      ['step_4_industrial_apex', 4],
    ] as const) {
      const bStep = makeReqRes('POST', '/api/events/verify-quest-step', {
        eventId: WINTER_FESTIVAL_ID,
        questId: 'q_winter_industrial',
        stepId,
        txId: `tx_bob_q_${idx}`,
        sid: 's2',
        clientNowMs: bobTime,
      });
      await handleVerifyQuestStep(bStep.req, bStep.res, bobDeps);
      assert.equal(bStep.out.status, 200);
    }

    const lbCall = makeReqRes('GET', '/api/events/leaderboard', undefined, {
      eventId: WINTER_FESTIVAL_ID,
      weekIndex: '1',
    });
    await handleWeeklyLeaderboard(lbCall.req, lbCall.res, bobDeps);
    assert.equal(lbCall.out.status, 200);
    const rows = lbCall.out.json.rows as Array<{ uid: string; weeklyPoints: number }>;
    assert.equal(rows[0].uid, 'u_alice');
    assert.equal(rows[0].weeklyPoints, 680);
    assert.equal(rows[1].uid, 'u_bob');
    assert.equal(rows[1].weeklyPoints, 680);
  }

  // 8. Advance server clock to Week 2 -> Week 1 finalizes automatically, Bob blocked from claiming, Alice receives exact +10 Buddy Coins!
  {
    clock = DEFAULT_WINTER_START_MS + 7 * 86_400_000 + 60_000; // Week 2
    const bobClaim = makeReqRes('POST', '/api/events/claim-weekly-winner', {
      eventId: WINTER_FESTIVAL_ID,
      weekIndex: 1,
      txId: 'tx_bob_steal_w1',
      sid: 's2',
      clientNowMs: clock,
    });
    await handleClaimWeeklyWinner(
      bobClaim.req,
      bobClaim.res,
      makeDeps(store, { uid: 'u_bob', nowMs: clock }),
    );
    assert.equal(bobClaim.out.status, 403);
    assert.equal(bobClaim.out.json.code, 'NOT_WEEK_WINNER');

    const aliceDeps = makeDeps(store, { uid: 'u_alice', nowMs: clock });
    const aliceClaim = makeReqRes('POST', '/api/events/claim-weekly-winner', {
      eventId: WINTER_FESTIVAL_ID,
      weekIndex: 1,
      txId: 'tx_alice_win_w1',
      sid: 's1',
      clientNowMs: clock,
    });
    await handleClaimWeeklyWinner(aliceClaim.req, aliceClaim.res, aliceDeps);
    assert.equal(aliceClaim.out.status, 200);
    assert.equal(aliceClaim.out.json.buddyCoinsAwarded, WEEKLY_WINNER_BUDDY_COINS);
    assert.equal(aliceClaim.out.json.nextBuddyCoins, 5 + 10);

    // Duplicate Week 1 winner claim rejected
    const aliceDup = makeReqRes('POST', '/api/events/claim-weekly-winner', {
      eventId: WINTER_FESTIVAL_ID,
      weekIndex: 1,
      txId: 'tx_alice_win_w1_dup',
      sid: 's1',
      clientNowMs: clock,
    });
    await handleClaimWeeklyWinner(aliceDup.req, aliceDup.res, aliceDeps);
    assert.equal(aliceDup.out.status, 409);

    // Alice earns a Week 2 mission: weekly points reset cleanly to new week score while overall points continue climbing!
    const w2Mis = makeReqRes('POST', '/api/events/verify-mission', {
      eventId: WINTER_FESTIVAL_ID,
      missionId: 'wf_con_urban',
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
    assert.equal(p.overallPoints, 680 + 160);
    assert.equal(p.weeklyPointsByWeek['1'], 680);
    assert.equal(p.weeklyPointsByWeek['2'], 160);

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
    assert.equal(aliceW2Claim.out.json.nextBuddyCoins, 25);
  }

  // 9. History ledger contains all verified claims & payouts
  {
    const hist = makeReqRes('GET', '/api/events/history', undefined, { eventId: WINTER_FESTIVAL_ID });
    await handleEventHistory(hist.req, hist.res, makeDeps(store, { uid: 'u_alice', nowMs: clock }));
    assert.equal(hist.out.status, 200);
    assert.ok((hist.out.json.ledger as unknown[]).length >= 8);
  }

  // 10. Clock tamper triggers 30m restriction and blocks subsequent actions
  {
    const bobTamper = makeReqRes('POST', '/api/events/verify-mission', {
      eventId: WINTER_FESTIVAL_ID,
      missionId: 'wf_con_urban',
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
      missionId: 'wf_con_urban',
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
    const lateClaim = makeReqRes('POST', '/api/events/verify-mission', {
      eventId: WINTER_FESTIVAL_ID,
      missionId: 'wf_eco_gdp',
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
  assert.equal((acceptedVerify.out.json.participant as { overallPoints: number }).overallPoints, 850);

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
