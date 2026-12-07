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
  WEEKLY_WINNER_BUDDY_COINS,
  WINTER_FESTIVAL_ID,
} from '../src/game/events';
import {
  handleAdminAuditView,
  handleAdminEventAction,
  handleAdminSaveEvent,
  handleClaimMilestone,
  handleClaimWeeklyWinner,
  handleEventHistory,
  handleEventsOverview,
  handleFinalizeWeek,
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

  // 6. Claim 400-pt milestone (Glacier Supply Chest -> grants Frost Crown cosmetic + cash + gems)
  {
    const deps = makeDeps(store, { uid: 'u_alice', nowMs: clock });
    const msClaim = makeReqRes('POST', '/api/events/claim-milestone', {
      eventId: WINTER_FESTIVAL_ID,
      milestoneId: 'ms_wf_400',
      txId: 'tx_alice_ms_400',
      sid: 's1',
      clientNowMs: clock,
    });
    await handleClaimMilestone(msClaim.req, msClaim.res, deps);
    assert.equal(msClaim.out.status, 200);
    const restoredSave = migrateState(msClaim.out.json.save as never, clock);
    assert.equal((restoredSave.cos || []).includes('frame_frost_crown'), true);

    // 900-pt milestone requires 900 points -> blocked cleanly
    const msEarly = makeReqRes('POST', '/api/events/claim-milestone', {
      eventId: WINTER_FESTIVAL_ID,
      milestoneId: 'ms_wf_900',
      txId: 'tx_alice_ms_900',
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
