import test from 'node:test';
import assert from 'node:assert/strict';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { karachiDayKey } from '../src/game/buddyStreak';
import { cleanSavePayload, freshState } from '../src/game/rules';
import {
  evaluateBuddyCoinAnomalies,
  handleBuddyCoinAdmin,
  handleClaimBuddyStreak,
  handleSyncBuddyCoins,
  recordBuddyCoinTxInTx,
  resolveAuthoritativeBuddyCoins,
  type BuddyCoinHandlerDeps,
} from './buddyCoinService';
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
      const merged = clone(prev);
      for (const [k, v] of Object.entries(clone(fields))) {
        if (k.includes('.')) {
          const parts = k.split('.');
          let cur = merged;
          for (let i = 0; i < parts.length - 1; i += 1) {
            if (!cur[parts[i]] || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
            cur = cur[parts[i]] as Record<string, unknown>;
          }
          cur[parts[parts.length - 1]] = v;
        } else {
          merged[k] = v;
        }
      }
      store.docs.set(docPath, merged);
    },
    async deleteDoc(docPath) {
      store.docs.delete(docPath);
    },
    async queryCollection(colPath, opts) {
      const prefix = `${colPath.replace(/\/+$/, '')}/`;
      const rows: Array<{ id: string; data: Record<string, unknown> }> = [];
      for (const [k, v] of store.docs.entries()) {
        if (!k.startsWith(prefix)) continue;
        const rest = k.slice(prefix.length);
        if (rest.includes('/')) continue;
        rows.push({ id: rest, data: clone(v) });
      }
      if (opts?.orderByField) {
        const dir = opts.direction === 'ASC' ? 1 : -1;
        rows.sort(
          (a, b) =>
            (Number(a.data[opts.orderByField] || 0) - Number(b.data[opts.orderByField] || 0)) *
            dir,
        );
      }
      return typeof opts?.limit === 'number' ? rows.slice(0, opts.limit) : rows;
    },
    async queryArrayContains(colPath, field, value, limit = 100) {
      const prefix = `${colPath.replace(/\/+$/, '')}/`;
      const rows: Array<{ id: string; data: Record<string, unknown> }> = [];
      for (const [k, v] of store.docs.entries()) {
        if (!k.startsWith(prefix)) continue;
        const rest = k.slice(prefix.length);
        if (rest.includes('/')) continue;
        const arr = v[field];
        if (Array.isArray(arr) && arr.includes(value)) {
          rows.push({ id: rest, data: clone(v) });
        }
      }
      return rows.slice(0, limit);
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
            const merged = clone(prev);
            for (const [k, v] of Object.entries(clone(fields))) {
              if (k.includes('.')) {
                const parts = k.split('.');
                let cur = merged;
                for (let i = 0; i < parts.length - 1; i += 1) {
                  if (!cur[parts[i]] || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
                  cur = cur[parts[i]] as Record<string, unknown>;
                }
                cur[parts[parts.length - 1]] = v;
              } else {
                merged[k] = v;
              }
            }
            store.docs.set(docPath, merged);
          });
        },
        delete(docPath) {
          pendingOps.push(() => {
            store.docs.delete(docPath);
          });
        },
      };
      const res = await fn(tx);
      for (const op of pendingOps) op();
      return res;
    },
  };
}

function invokeHandler(
  handler: (req: ApiRequest, res: ApiResponse, deps?: BuddyCoinHandlerDeps) => Promise<void>,
  opts: {
    method: 'GET' | 'POST';
    url?: string;
    body?: Record<string, unknown>;
    uid?: string | null;
    email?: string | null;
    store: MockStore;
    nowMs?: number;
  },
): Promise<{ status: number; json: Record<string, unknown> }> {
  return new Promise((resolve) => {
    const req = {
      method: opts.method,
      url: opts.url || '/api/economy/test',
      headers: {
        authorization: opts.uid ? 'Bearer mock_tok' : undefined,
        origin: 'http://localhost:3000',
      },
      body: opts.method === 'POST' ? (opts.body ?? {}) : opts.body,
      async *[Symbol.asyncIterator]() {},
    } as unknown as ApiRequest & IncomingMessage;

    const resObj = {
      statusCode: 200,
      headersSent: false,
      writableEnded: false,
      setHeader() {},
      status(code: number) {
        resObj.statusCode = code;
        return resObj;
      },
      end(chunk?: string) {
        resObj.headersSent = true;
        resObj.writableEnded = true;
        const parsed = chunk ? (JSON.parse(String(chunk)) as Record<string, unknown>) : {};
        resolve({ status: resObj.statusCode, json: parsed });
      },
    };
    const res = resObj as unknown as ApiResponse & ServerResponse;

    const deps: BuddyCoinHandlerDeps = {
      verifyAuth: async () =>
        opts.uid ? { uid: opts.uid, idToken: 'mock_tok', email: opts.email ?? 'player@example.com' } : null,
      createDb: () => makeMockDb(opts.store),
      isAdminConfigured: () => true,
      nowFn: () => opts.nowMs ?? 1_796_600_000_000,
      env: {},
    };

    void handler(req, res, deps);
  });
}

function seedAccount(store: MockStore, uid: string, buddyCoins: number, omitProfileBc = false): void {
  const s = freshState();
  s.buddyCoins = buddyCoins;
  const cleaned = cleanSavePayload(s, 1_796_600_000_000);
  store.docs.set(`saves/${uid}`, { save: cleaned });
  store.docs.set(`players/${uid}/private/wallet`, {
    cash: s.cash,
    gems: s.gems,
    buddyCoins,
    stk: {},
    rev: 4,
    sid: 's1',
  });
  const profile: Record<string, unknown> = {
    username: `User_${uid}`,
    usernameLower: `user_${uid}`.toLowerCase(),
    countryCode: 'PK',
    countryName: 'Pakistan',
    gdp: 5000,
    cash: s.cash,
    gems: s.gems,
    level: 2,
    rank: 1,
    stats: { buildings: 1, completedTrades: 0, tradesSent: 0, tradesReceived: 0, cashTraded: 0, gemsTraded: 0 },
  };
  if (!omitProfileBc) {
    profile.buddyCoins = buddyCoins;
  }
  store.docs.set(`players/${uid}`, profile);
  store.docs.set(`usernames/${String(profile.usernameLower)}`, { uid });
}

test('resolveAuthoritativeBuddyCoins preserves existing wallet and legacy save balances without reset', () => {
  const fromWallet = resolveAuthoritativeBuddyCoins({
    walletDoc: { buddyCoins: 17.5 },
    saveDoc: { save: { buddyCoins: 99 } },
    playerDoc: { buddyCoins: 42 },
  });
  assert.equal(fromWallet.authoritativeBalance, 17.5);
  assert.equal(fromWallet.hasWalletBuddyCoins, true);

  const legacySave = resolveAuthoritativeBuddyCoins({
    walletDoc: { cash: 1000, gems: 5 },
    saveDoc: { save: { buddyCoins: 12 } },
    playerDoc: {},
  });
  assert.equal(legacySave.authoritativeBalance, 12);
  assert.equal(legacySave.hasWalletBuddyCoins, false);
});

test('evaluateBuddyCoinAnomalies detects suspicious increases, duplicates, client changes, and impossible velocity without auto-ban/reset', () => {
  const now = 1_796_600_000_000;
  const findings = evaluateBuddyCoinAnomalies({
    uid: 'u1',
    nowMs: now,
    walletBalance: 10,
    saveBalance: 50,
    playerBalance: 45,
    newDelta: 15,
    source: 'buddy_streak',
    duplicateAttempt: { source: 'ad_milestone', targetId: 'buddy_15', reason: 'Duplicate ad milestone claim' },
    recentTxs: [
      { txId: 't1', direction: 'earn', amount: 1, source: 'buddy_streak', createdAtMs: now - 10_000 },
      { txId: 't2', direction: 'earn', amount: 1, source: 'buddy_streak', createdAtMs: now - 20_000 },
      { txId: 't3', direction: 'earn', amount: 10, source: 'event_weekly_winner', createdAtMs: now - 30_000 },
    ],
  });
  const codes = new Set(findings.map((f) => f.code));
  assert.ok(codes.has('DUPLICATE_REWARD_ATTEMPT'));
  assert.ok(codes.has('UNAUTHORIZED_CLIENT_CHANGE'));
  assert.ok(codes.has('SUSPICIOUS_BALANCE_INCREASE'));
  assert.ok(codes.has('IMPOSSIBLE_EARNING_PATTERN'));
});

test('handleClaimBuddyStreak awards +1 BC atomically across wallet, save, player, and buddyCoinTxs, and flags duplicate explicit claims', async () => {
  const now = 1_796_600_000_000;
  const today = karachiDayKey(now);
  const store: MockStore = { docs: new Map() };
  seedAccount(store, 'alice', 6, true);
  store.docs.set('friendships/alice_bob', { pairId: 'alice_bob', users: ['alice', 'bob'] });
  store.docs.set('buddyStreaks/alice_bob', {
    pairId: 'alice_bob',
    users: ['alice', 'bob'],
    streakCount: 4,
    lastCompletedDay: today,
    dayActivityDay: today,
    sentTodayByUser: { alice: true, bob: true },
    updatedMs: now,
  });

  const first = await invokeHandler(handleClaimBuddyStreak, {
    method: 'POST',
    uid: 'alice',
    store,
    nowMs: now,
    body: { pairId: 'alice_bob', explicitClaim: true },
  });
  assert.equal(first.status, 200);
  assert.equal(first.json.awardedToday, true);
  assert.equal(first.json.buddyCoins, 7);
  assert.equal(store.docs.get('players/alice')?.buddyCoins, 7);
  assert.equal(store.docs.get('players/alice/private/wallet')?.buddyCoins, 7);

  const txKeys = [...store.docs.keys()].filter((k) => k.startsWith('players/alice/buddyCoinTxs/'));
  assert.equal(txKeys.length, 1);
  const txDoc = store.docs.get(txKeys[0])!;
  assert.equal(txDoc.uid, 'alice');
  assert.equal(txDoc.amount, 1);
  assert.equal(txDoc.direction, 'earn');
  assert.equal(txDoc.source, 'buddy_streak');
  assert.equal(txDoc.previousBalance, 6);
  assert.equal(txDoc.updatedBalance, 7);
  assert.equal(txDoc.createdAtMs, now);
  assert.ok(txDoc.txId);

  // Repeated explicit attempt creates flag for admin review WITHOUT resetting balance
  const dup = await invokeHandler(handleClaimBuddyStreak, {
    method: 'POST',
    uid: 'alice',
    store,
    nowMs: now + 5000,
    body: { pairId: 'alice_bob', explicitClaim: true },
  });
  assert.equal(dup.status, 200);
  assert.equal(dup.json.awardedToday, false);
  assert.equal(dup.json.alreadyClaimedToday, true);
  assert.equal(dup.json.buddyCoins, 7);
  assert.equal(store.docs.get('players/alice')?.buddyCoins, 7);

  const flagKeys = [...store.docs.keys()].filter((k) => k.startsWith('buddyCoinFlags/'));
  assert.equal(flagKeys.length, 1);
  const flag = store.docs.get(flagKeys[0])!;
  assert.equal(flag.code, 'DUPLICATE_REWARD_ATTEMPT');
  assert.equal(flag.status, 'flagged_for_review');
});

test('handleSyncBuddyCoins reconciles public profile non-destructively and flags tampered client save', async () => {
  const now = 1_796_600_000_000;
  const store: MockStore = { docs: new Map() };
  seedAccount(store, 'bob', 14, true);
  // Simulate unauthorized client tamper in save doc
  const save = store.docs.get('saves/bob')!.save as Record<string, unknown>;
  save.buddyCoins = 999;

  const res = await invokeHandler(handleSyncBuddyCoins, {
    method: 'POST',
    uid: 'bob',
    email: 'bob@example.com',
    store,
    nowMs: now,
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.buddyCoins, 14);
  assert.equal(res.json.reconciled, true);
  assert.equal(res.json.isAdmin, false);
  assert.equal(store.docs.get('players/bob')?.buddyCoins, 14);
  assert.equal((store.docs.get('saves/bob')?.save as Record<string, unknown>).buddyCoins, 14);

  const flagKeys = [...store.docs.keys()].filter((k) => k.startsWith('buddyCoinFlags/'));
  assert.equal(flagKeys.length, 1);
  assert.equal(store.docs.get(flagKeys[0])?.code, 'UNAUTHORIZED_CLIENT_CHANGE');
  assert.equal(store.docs.get(flagKeys[0])?.status, 'flagged_for_review');
});

test('handleBuddyCoinAdmin denies non-admins and lets admins inspect player history & review flags without altering balance', async () => {
  const now = 1_796_600_000_000;
  const store: MockStore = { docs: new Map() };
  seedAccount(store, 'charlie', 22.5);
  await makeMockDb(store).runTransaction(async (tx) => {
    recordBuddyCoinTxInTx({
      tx,
      uid: 'charlie',
      txId: 'tx_charlie_1',
      source: 'ad_milestone',
      sourceLabel: 'Ad Milestone (15/day)',
      targetId: 'buddy_15',
      previousBalance: 17.5,
      updatedBalance: 22.5,
      nowMs: now - 1000,
    });
  });
  store.docs.set('buddyCoinFlags/bcf_charlie_1', {
    flagId: 'bcf_charlie_1',
    uid: 'charlie',
    username: 'User_charlie',
    code: 'SUSPICIOUS_BALANCE_INCREASE',
    severity: 'medium',
    status: 'flagged_for_review',
    reason: 'Check balance jump',
    evidence: {},
    createdAtMs: now - 500,
    updatedAtMs: now - 500,
  });

  const denied = await invokeHandler(handleBuddyCoinAdmin, {
    method: 'GET',
    url: '/api/economy/buddy-coin-admin?lookup=charlie',
    uid: 'charlie',
    email: 'charlie@example.com',
    store,
    nowMs: now,
  });
  assert.equal(denied.status, 403);

  const inspectByUsername = await invokeHandler(handleBuddyCoinAdmin, {
    method: 'GET',
    url: '/api/economy/buddy-coin-admin?lookup=user_charlie',
    uid: 'admin_1',
    email: 'syedmuhammad2027@gmail.com',
    store,
    nowMs: now,
  });
  assert.equal(inspectByUsername.status, 200);
  const insp = inspectByUsername.json.playerInspection as Record<string, unknown>;
  assert.equal(insp.uid, 'charlie');
  assert.equal(insp.authoritativeBuddyCoins, 22.5);
  assert.equal((insp.transactions as unknown[]).length, 1);

  const reviewed = await invokeHandler(handleBuddyCoinAdmin, {
    method: 'POST',
    uid: 'admin_1',
    email: 'syedmuhammad2027@gmail.com',
    store,
    nowMs: now + 1000,
    body: {
      flagId: 'bcf_charlie_1',
      status: 'reviewed_cleared',
      adminNote: 'Verified ad milestone credit.',
    },
  });
  assert.equal(reviewed.status, 200);
  assert.equal((reviewed.json.flag as Record<string, unknown>).status, 'reviewed_cleared');
  // Balance preserved
  assert.equal(store.docs.get('players/charlie/private/wallet')?.buddyCoins, 22.5);
});
