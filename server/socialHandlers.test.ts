import test from 'node:test';
import assert from 'node:assert/strict';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { cleanSavePayload, freshState } from '../src/game/rules';
import { karachiDayKey, pairIdFor } from '../src/game/buddyStreak';
import {
  handleBlockPlayer,
  handleCheckStreaks,
  handleFriendRequest,
  handleMarkDmRead,
  handleRemoveFriend,
  handleReportPlayer,
  handleSendDm,
  type SocialHandlerDeps,
} from './socialHandlers';
import type { DbAdapter, DbDocSnapshot, DbQueryRow, DbTx } from './firestoreClient';
import type { ApiRequest, ApiResponse } from './httpHelpers';

interface MockStore {
  docs: Map<string, Record<string, unknown>>;
}

function setDotted(target: Record<string, unknown>, dottedKey: string, val: unknown): void {
  const parts = dottedKey.split('.');
  let cursor = target;
  for (let i = 0; i < parts.length - 1; i++) {
    const seg = parts[i];
    if (!cursor[seg] || typeof cursor[seg] !== 'object' || Array.isArray(cursor[seg])) {
      cursor[seg] = {};
    }
    cursor = cursor[seg] as Record<string, unknown>;
  }
  cursor[parts[parts.length - 1]] = val;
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
      const next = clone(prev);
      for (const [k, v] of Object.entries(fields)) {
        setDotted(next, k, clone(v));
      }
      store.docs.set(docPath, next);
    },
    async deleteDoc(docPath) {
      store.docs.delete(docPath);
    },
    async queryCollection() {
      return [];
    },
    async queryArrayContains(colPath, field, value, limit = 100): Promise<DbQueryRow[]> {
      const prefix = `${colPath}/`;
      const out: DbQueryRow[] = [];
      for (const [path, data] of store.docs.entries()) {
        if (!path.startsWith(prefix)) continue;
        const rest = path.slice(prefix.length);
        if (rest.includes('/')) continue;
        const arr = data[field];
        if (Array.isArray(arr) && arr.includes(value)) {
          out.push({ id: rest, data: clone(data) });
          if (out.length >= limit) break;
        }
      }
      return out;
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
            const next = clone(prev);
            for (const [k, v] of Object.entries(fields)) {
              setDotted(next, k, clone(v));
            }
            store.docs.set(docPath, next);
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

function seedUsers(store: MockStore, uids: string[], initialBuddyCoins = 0): void {
  for (const uid of uids) {
    const s = freshState();
    s.buddyCoins = initialBuddyCoins;
    store.docs.set(`players/${uid}`, {
      uid,
      username: `User_${uid}`,
      countryCode: 'PK',
      avatarUrl: '',
    });
    store.docs.set(`saves/${uid}`, { save: cleanSavePayload(s) });
    store.docs.set(`players/${uid}/private/wallet`, {
      cash: s.cash,
      gems: s.gems,
      buddyCoins: initialBuddyCoins,
      rev: 1,
    });
  }
}

async function invokeSocialHandler(
  handler: (req: ApiRequest, res: ApiResponse, deps?: SocialHandlerDeps) => Promise<void>,
  store: MockStore,
  uid: string,
  body: Record<string, unknown>,
  nowMs: number,
): Promise<{ status: number; json: Record<string, unknown> }> {
  const req = {
    method: 'POST',
    headers: {
      authorization: `Bearer tok_${uid}`,
      origin: 'http://localhost:3000',
    },
    body,
  } as unknown as IncomingMessage & { body: Record<string, unknown> };

  let statusCode = 200;
  let payload = '';
  const res = {
    statusCode: 200,
    setHeader() {
      return res;
    },
    end(chunk?: string) {
      payload = chunk || '';
      statusCode = res.statusCode;
      return res;
    },
  } as unknown as ServerResponse;

  await handler(req, res, {
    verifyAuth: async () => ({ uid, idToken: `tok_${uid}` }),
    createDb: () => makeMockDb(store),
    nowFn: () => nowMs,
    adminMode: true,
  });

  return { status: statusCode, json: payload ? JSON.parse(payload) : {} };
}

test('friend request send, accept, remove, and mutual auto-accept workflow', async () => {
  const store: MockStore = { docs: new Map() };
  seedUsers(store, ['alice', 'bob', 'carol']);
  const nowMs = Date.UTC(2026, 4, 10, 10, 0, 0);

  // Alice sends friend request to Bob
  const r1 = await invokeSocialHandler(
    handleFriendRequest,
    store,
    'alice',
    { action: 'send', targetUid: 'bob' },
    nowMs,
  );
  assert.equal(r1.status, 200);
  assert.equal(r1.json.status, 'pending');
  const pairAB = pairIdFor('alice', 'bob');
  assert.equal(store.docs.get(`friendRequests/${pairAB}`)?.status, 'pending');

  // Bob cannot cancel Alice's request (403)
  const badCancel = await invokeSocialHandler(
    handleFriendRequest,
    store,
    'bob',
    { action: 'cancel', targetUid: 'alice' },
    nowMs + 1000,
  );
  assert.equal(badCancel.status, 403);

  // Bob accepts
  const r2 = await invokeSocialHandler(
    handleFriendRequest,
    store,
    'bob',
    { action: 'accept', targetUid: 'alice' },
    nowMs + 2000,
  );
  assert.equal(r2.status, 200);
  assert.equal(r2.json.status, 'accepted');
  assert.ok(store.docs.has(`friendships/${pairAB}`));
  assert.ok(store.docs.has(`buddyStreaks/${pairAB}`));

  // Mutual request auto-accept: Carol sends to Alice, then Alice sends to Carol
  await invokeSocialHandler(
    handleFriendRequest,
    store,
    'carol',
    { action: 'send', targetUid: 'alice' },
    nowMs + 3000,
  );
  const autoAcc = await invokeSocialHandler(
    handleFriendRequest,
    store,
    'alice',
    { action: 'send', targetUid: 'carol' },
    nowMs + 4000,
  );
  assert.equal(autoAcc.status, 200);
  assert.equal(autoAcc.json.status, 'accepted');
  assert.equal(autoAcc.json.autoAccepted, true);
  assert.ok(store.docs.has(`friendships/${pairIdFor('alice', 'carol')}`));

  // Alice removes Bob
  const rem = await invokeSocialHandler(
    handleRemoveFriend,
    store,
    'alice',
    { targetUid: 'bob' },
    nowMs + 5000,
  );
  assert.equal(rem.status, 200);
  assert.equal(store.docs.has(`friendships/${pairAB}`), false);
});

test('DM requires friendship, blocks prevent requests/DMs, and mutual DM grants +1 Buddy Coin max once per Karachi day', async () => {
  const store: MockStore = { docs: new Map() };
  seedUsers(store, ['alice', 'bob', 'carol'], 0);
  const nowMs = Date.UTC(2026, 4, 10, 10, 0, 0); // 15:00 PKT on 2026-05-10
  const todayKey = karachiDayKey(nowMs);

  // 1. DM between non-friends is rejected (403 NOT_FRIENDS)
  const nonFriendDm = await invokeSocialHandler(
    handleSendDm,
    store,
    'alice',
    { toUid: 'bob', text: 'Hey there!' },
    nowMs,
  );
  assert.equal(nonFriendDm.status, 403);
  assert.equal(nonFriendDm.json.code, 'NOT_FRIENDS');

  // Become friends (Alice <-> Bob AND Alice <-> Carol)
  await invokeSocialHandler(handleFriendRequest, store, 'alice', { action: 'send', targetUid: 'bob' }, nowMs);
  await invokeSocialHandler(handleFriendRequest, store, 'bob', { action: 'accept', targetUid: 'alice' }, nowMs + 10);
  await invokeSocialHandler(handleFriendRequest, store, 'alice', { action: 'send', targetUid: 'carol' }, nowMs + 20);
  await invokeSocialHandler(handleFriendRequest, store, 'carol', { action: 'accept', targetUid: 'alice' }, nowMs + 30);

  // 2. Alice -> Bob DM (first half of day)
  const dm1 = await invokeSocialHandler(
    handleSendDm,
    store,
    'alice',
    { toUid: 'bob', text: 'Hi Bob!', clientMsgId: 'msg_ab_1' },
    nowMs + 1000,
  );
  assert.equal(dm1.status, 200);
  assert.equal(dm1.json.streakMaintainedNow, false);
  assert.equal(dm1.json.buddyCoinAwardedToSender, false);

  // Mark DM read clears recipient unread count
  const pairAB = pairIdFor('alice', 'bob');
  assert.equal((store.docs.get(`dmThreads/${pairAB}`)?.unreadBy as Record<string, number>)?.bob, 1);
  await invokeSocialHandler(handleMarkDmRead, store, 'bob', { targetUid: 'alice' }, nowMs + 1500);
  assert.equal((store.docs.get(`dmThreads/${pairAB}`)?.unreadBy as Record<string, number>)?.bob, 0);

  // 3. Bob -> Alice reply completes mutual Buddy Streak & awards +1 Buddy Coin to BOTH (adminMode: true)
  const dm2 = await invokeSocialHandler(
    handleSendDm,
    store,
    'bob',
    { toUid: 'alice', text: 'Hi Alice!', clientMsgId: 'msg_ba_1' },
    nowMs + 2000,
  );
  assert.equal(dm2.status, 200);
  assert.equal(dm2.json.streakMaintainedNow, true);
  assert.equal(dm2.json.buddyCoinAwardedToSender, true);
  assert.equal(store.docs.get('players/bob/private/wallet')?.buddyCoins, 1);
  assert.equal(store.docs.get('players/alice/private/wallet')?.buddyCoins, 1);
  assert.equal((store.docs.get('saves/alice')?.save as Record<string, unknown>)?.buddyCoins, 1);
  assert.ok(store.docs.has(`players/alice/buddyCoinClaims/${todayKey}`));
  assert.ok(store.docs.has(`players/bob/buddyCoinClaims/${todayKey}`));

  // 4. Alice also exchanges mutual DMs with Carol the same day -> Alice still capped at +1 Buddy Coin/day!
  await invokeSocialHandler(
    handleSendDm,
    store,
    'alice',
    { toUid: 'carol', text: 'Hi Carol!', clientMsgId: 'msg_ac_1' },
    nowMs + 3000,
  );
  const dmCarol = await invokeSocialHandler(
    handleSendDm,
    store,
    'carol',
    { toUid: 'alice', text: 'Hey Alice!', clientMsgId: 'msg_ca_1' },
    nowMs + 4000,
  );
  assert.equal(dmCarol.status, 200);
  assert.equal(dmCarol.json.streakMaintainedNow, true);
  assert.equal(dmCarol.json.buddyCoinAwardedToSender, true); // Carol gets her 1 today
  assert.equal(store.docs.get('players/carol/private/wallet')?.buddyCoins, 1);
  assert.equal(store.docs.get('players/alice/private/wallet')?.buddyCoins, 1); // Alice remains capped at 1!

  // 5. handleCheckStreaks returns summaries & confirms alreadyClaimedToday
  const check = await invokeSocialHandler(
    handleCheckStreaks,
    store,
    'alice',
    { friendUids: ['bob', 'carol'] },
    nowMs + 5000,
  );
  assert.equal(check.status, 200);
  assert.equal(check.json.alreadyClaimedToday, true);
  assert.equal(check.json.buddyCoins, 1);
  assert.equal((check.json.streaks as Array<unknown>).length, 2);

  // 6. Blocking Bob removes friendship & rejects further DMs/friend requests, plus report works
  const rep = await invokeSocialHandler(
    handleReportPlayer,
    store,
    'alice',
    { targetUid: 'bob', reason: 'spam', details: 'Test report' },
    nowMs + 6000,
  );
  assert.equal(rep.status, 200);
  assert.ok(typeof rep.json.reportId === 'string');

  const blk = await invokeSocialHandler(
    handleBlockPlayer,
    store,
    'alice',
    { action: 'block', targetUid: 'bob' },
    nowMs + 7000,
  );
  assert.equal(blk.status, 200);
  assert.equal(store.docs.has(`friendships/${pairAB}`), false);
  assert.ok(store.docs.has('players/alice/blocked/bob'));

  const blockedReq = await invokeSocialHandler(
    handleFriendRequest,
    store,
    'bob',
    { action: 'send', targetUid: 'alice' },
    nowMs + 8000,
  );
  assert.equal(blockedReq.status, 403);
  assert.equal(blockedReq.json.code, 'USER_BLOCKED');
});
