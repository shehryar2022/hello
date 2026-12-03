import { BOOSTERS, CLOUD_MAX_RANK, QUEUE_SUBSCRIPTIONS, SUBSCRIPTIONS } from '../src/game/constants.js';
import { applyBuyQueueSubscription, MAX_PLAYER_LEVEL } from '../src/game/economy.js';
import { COSMETIC_BUNDLES } from '../src/game/cosmetics.js';
import {
  applyBuyBooster,
  applyBuyCosmeticBundle,
  applyBuyCosmeticItem,
  applyBuyRank,
  applyBuyStickerWithDiamonds,
  applyBuySubscription,
  applyClaimAchievement,
  applyClaimDailyQuest,
  applyClaimDailySlot,
  applyClaimWeeklyMission,
  buyStickerCrate,
  calculateGdp,
  claimChallenge,
  claimMilestone,
  claimSubscriptionDaily,
  cleanSavePayload,
  cleanStickersMap,
  dayKeyFor,
  getActiveSubscription,
  getEquippedCosmetics,
  migrateState,
  playerLevel,
  rewardsDayKey,
  sanitizeCosmeticIdField,
  weekKeyFor,
} from '../src/game/rules.js';
import type { GameState } from '../src/game/types.js';
import {
  verifyBearerAuth,
  type VerifiedBearerAuth,
} from './firebaseAdmin.js';
import {
  getServerFirestoreAdapter,
  type DbAdapter,
  type DbTx,
} from './firestoreClient.js';
import {
  applyCorsHeaders,
  readJsonBody,
  sendEmpty,
  sendJson,
  type ApiRequest,
  type ApiResponse,
} from './httpHelpers.js';

export interface EconomyHandlerDeps {
  verifyAuth?: (authHeader: string | undefined) => Promise<VerifiedBearerAuth | null>;
  createDb?: (idToken: string) => DbAdapter;
  nowFn?: () => number;
  rng?: () => number;
}

type RewardKind =
  | 'daily_slot'
  | 'weekly_mission'
  | 'achievement'
  | 'milestone'
  | 'daily_quest'
  | 'challenge'
  | 'sub_daily';

type EconomyReceiptKind =
  | 'promote_rank'
  | 'cosmetic_item'
  | 'cosmetic_bundle'
  | 'reward_claim'
  | 'subscription'
  | 'queue_subscription'
  | 'booster'
  | 'sticker_crate'
  | 'sticker_unlock';

class EconomyError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(code: string, message: string, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

function sanitizeDocId(raw: unknown, maxLen = 96): string {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '');
  return cleaned.slice(0, maxLen);
}

function sanitizeSid(raw: unknown, fallback = 'srv'): string {
  const cleaned = sanitizeDocId(raw, 128);
  return cleaned || fallback;
}

function sanitizeOptionalTxId(raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const s = String(raw).trim();
  if (!/^[a-zA-Z0-9_-]{8,96}$/.test(s)) {
    throw new EconomyError('INVALID_TX_ID', 'Transaction ID format is invalid.', 400);
  }
  return s;
}

function capNum(v: unknown, max: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(max, Math.floor(n)));
}

function capBuddyCoins(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.max(0, Math.min(1_000_000, Math.round(n * 10) / 10));
}

async function prepareAuthorizedRequest(
  req: ApiRequest,
  res: ApiResponse,
  deps?: EconomyHandlerDeps,
): Promise<{ auth: VerifiedBearerAuth; body: Record<string, unknown>; db: DbAdapter } | null> {
  const corsAllowed = applyCorsHeaders(req, res);
  if (req.method === 'OPTIONS') {
    sendEmpty(res, corsAllowed ? 204 : 403);
    return null;
  }
  if (!corsAllowed) {
    sendJson(res, 403, { ok: false, code: 'ORIGIN_NOT_ALLOWED', error: 'Origin not allowed.' });
    return null;
  }
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed.' });
    return null;
  }

  const verifyAuth = deps?.verifyAuth || verifyBearerAuth;
  const auth = await verifyAuth(req.headers.authorization);
  if (!auth?.uid) {
    sendJson(res, 401, { ok: false, code: 'UNAUTHENTICATED', error: 'Authentication required.' });
    return null;
  }

  let body: Record<string, unknown>;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') {
      sendJson(res, 413, { ok: false, code: 'PAYLOAD_TOO_LARGE', error: 'Request body too large.' });
      return null;
    }
    sendJson(res, 400, { ok: false, code: 'INVALID_BODY', error: 'Invalid JSON payload.' });
    return null;
  }

  const createDb = deps?.createDb || getServerFirestoreAdapter;
  return { auth, body, db: createDb(auth.idToken) };
}

function handleEconomyFailure(res: ApiResponse, err: unknown, fallbackCode: string): void {
  if (err instanceof EconomyError) {
    sendJson(res, err.status, {
      ok: false,
      code: err.code,
      error: err.message,
    });
    return;
  }
  const msg = err instanceof Error ? err.message : fallbackCode;
  const code = (err as { code?: string })?.code || fallbackCode;
  if (/PERMISSION_DENIED|Missing or insufficient permissions/i.test(`${code} ${msg}`)) {
    sendJson(res, 403, { ok: false, code: 'FIRESTORE_PERMISSION_DENIED', error: msg });
    return;
  }
  sendJson(res, 500, { ok: false, code: 'ECONOMY_SERVER_ERROR', error: 'Failed to process economy action.' });
}

interface HydratedPlayerContext {
  state: GameState;
  walletCash: number;
  walletGems: number;
  walletBuddyCoins: number;
  walletRev: number;
  walletSid: string;
}

function hydrateAuthoritativeState(
  saveDoc: Record<string, unknown> | undefined,
  walletDoc: Record<string, unknown> | undefined,
  nowMs: number,
): HydratedPlayerContext {
  const rawSave = (saveDoc?.save && typeof saveDoc.save === 'object' ? saveDoc.save : {}) as Record<string, unknown>;
  const walletCash =
    walletDoc?.cash !== undefined ? capNum(walletDoc.cash, 1e13) : capNum(rawSave.cash, 1e13);
  const walletGems =
    walletDoc?.gems !== undefined ? capNum(walletDoc.gems, 1e9) : capNum(rawSave.gems, 1e9);
  const walletBuddyCoins =
    walletDoc?.buddyCoins !== undefined ? capBuddyCoins(walletDoc.buddyCoins) : capBuddyCoins(rawSave.buddyCoins);
  const walletStk =
    walletDoc?.stk && typeof walletDoc.stk === 'object'
      ? cleanStickersMap(walletDoc.stk as Record<string, number>)
      : cleanStickersMap(rawSave.stk as Record<string, number> | undefined);
  const walletRev = Math.max(1, Math.min(1e9, Math.floor(Number(walletDoc?.rev) || 1)));
  const walletSid = sanitizeSid(walletDoc?.sid, 'srv');

  const mergedSave: Record<string, unknown> = {
    ...rawSave,
    cash: walletCash,
    gems: walletGems,
    buddyCoins: walletBuddyCoins,
    stk: walletStk,
  };
  const state = migrateState(mergedSave as Partial<GameState>, nowMs);
  state.cash = walletCash;
  state.gems = walletGems;
  state.buddyCoins = walletBuddyCoins;
  state.stk = walletStk;

  return {
    state,
    walletCash,
    walletGems,
    walletBuddyCoins,
    walletRev,
    walletSid,
  };
}

function commitAuthoritativeMutation(params: {
  tx: DbTx;
  uid: string;
  ctx: HydratedPlayerContext;
  nextState: GameState;
  nowMs: number;
  sid: string;
  txId: string | null;
  receiptKind: EconomyReceiptKind;
  targetId: string;
  meta?: Record<string, unknown>;
}): {
  nextCash: number;
  nextGems: number;
  nextBuddyCoins: number;
  nextStk: Record<string, number>;
  walletRev: number;
  gdp: number;
} {
  const { tx, uid, ctx, nextState, nowMs, sid, txId, receiptKind, targetId, meta } = params;
  const cleanedSave = cleanSavePayload(nextState, nowMs);
  const nextCash = capNum(cleanedSave.cash, 1e13);
  const nextGems = capNum(cleanedSave.gems, 1e9);
  const nextBuddyCoins = capBuddyCoins(cleanedSave.buddyCoins);
  const nextStk = cleanStickersMap(cleanedSave.stk as Record<string, number> | undefined);
  const nextRev = Math.min(1e9, ctx.walletRev + 1);
  const gdp = Math.max(1, capNum(calculateGdp(nextState), 1e13));
  const level = Math.max(1, Math.min(MAX_PLAYER_LEVEL, Math.floor(playerLevel(nextState))));
  const rank = Math.max(0, Math.min(CLOUD_MAX_RANK, Math.floor(Number(nextState.rank) || 0)));
  const activeSub = getActiveSubscription(nextState, nowMs);
  const eqCos = getEquippedCosmetics(nextState);

  if (txId) {
    const mergedMeta = {
      ...(meta || {}),
      buddyCoinsDelta: Number((nextBuddyCoins - ctx.walletBuddyCoins).toFixed(1)),
      nextBuddyCoins,
    };
    tx.set(
      `players/${uid}/economyReceipts/${txId}`,
      {
        txId,
        uid,
        kind: receiptKind,
        targetId: targetId.slice(0, 96),
        cashDelta: nextCash - ctx.walletCash,
        gemsDelta: nextGems - ctx.walletGems,
        nextCash,
        nextGems,
        walletRev: nextRev,
        meta: mergedMeta,
        createdAt: new Date(nowMs),
      },
      { requireMissing: true, serverTimestampFields: ['createdAt'] },
    );
  }

  tx.update(`saves/${uid}`, { save: cleanedSave });
  tx.set(
    `players/${uid}/private/wallet`,
    {
      cash: nextCash,
      gems: nextGems,
      buddyCoins: nextBuddyCoins,
      stk: nextStk,
      rev: nextRev,
      sid,
      t: new Date(nowMs),
    },
    { serverTimestampFields: ['t'] },
  );
  tx.update(
    `players/${uid}`,
    {
      gdp,
      cash: nextCash,
      gems: nextGems,
      level,
      rank,
      subTier: activeSub ? activeSub.def.id : '',
      subExp: activeSub ? capNum(activeSub.exp, 1e13) : 0,
      cosFrame: sanitizeCosmeticIdField(eqCos.frame),
      cosNameFx: sanitizeCosmeticIdField(eqCos.nameEffect),
      cosBadge: sanitizeCosmeticIdField(eqCos.badge),
      cosAnim: sanitizeCosmeticIdField(eqCos.anim),
      cosLbAnim: sanitizeCosmeticIdField(eqCos.lbAnim),
      eqStk: sanitizeCosmeticIdField(nextState.eqStk),
      lastSeen: new Date(nowMs),
    },
    { serverTimestampFields: ['lastSeen'] },
  );

  return { nextCash, nextGems, nextBuddyCoins, nextStk, walletRev: nextRev, gdp };
}

async function checkIdempotentReplay(
  tx: DbTx,
  uid: string,
  txId: string | null,
): Promise<Record<string, unknown> | null> {
  if (!txId) return null;
  const snap = await tx.get(`players/${uid}/economyReceipts/${txId}`);
  if (!snap.exists || !snap.data) return null;
  const d = snap.data;
  const meta = d.meta && typeof d.meta === 'object' ? (d.meta as Record<string, unknown>) : {};
  return {
    ok: true,
    idempotentReplay: true,
    ...meta,
    nextCash: Number(d.nextCash ?? 0),
    nextGems: Number(d.nextGems ?? 0),
    ...(meta.nextBuddyCoins !== undefined ? { nextBuddyCoins: capBuddyCoins(meta.nextBuddyCoins) } : {}),
    walletRev: Number(d.walletRev ?? 1),
  };
}

// ==================== 1. RANK PROMOTION ====================

export async function handlePromoteRank(
  req: ApiRequest,
  res: ApiResponse,
  deps?: EconomyHandlerDeps,
): Promise<void> {
  const prep = await prepareAuthorizedRequest(req, res, deps);
  if (!prep) return;
  const { auth, body, db } = prep;
  const nowMs = (deps?.nowFn || Date.now)();

  try {
    const targetRank = Math.floor(Number(body.targetRank));
    if (!Number.isFinite(targetRank) || targetRank < 2 || targetRank > CLOUD_MAX_RANK) {
      throw new EconomyError('INVALID_TARGET_RANK', 'Invalid target rank.', 400);
    }
    const txId = sanitizeOptionalTxId(body.txId);
    const sid = sanitizeSid(body.sid);

    const out = await db.runTransaction(async (tx) => {
      const replay = await checkIdempotentReplay(tx, auth.uid, txId);
      if (replay) return replay;

      const [saveSnap, walletSnap, playerSnap] = await Promise.all([
        tx.get(`saves/${auth.uid}`),
        tx.get(`players/${auth.uid}/private/wallet`),
        tx.get(`players/${auth.uid}`),
      ]);
      if (!saveSnap.exists || !walletSnap.exists || !playerSnap.exists) {
        throw new EconomyError('PLAYER_NOT_READY', 'Player save or wallet not initialized.', 409);
      }

      const ctx = hydrateAuthoritativeState(saveSnap.data, walletSnap.data, nowMs);
      const resRank = applyBuyRank(ctx.state, targetRank);
      if (!resRank.ok) {
        throw new EconomyError('RANK_PROMOTION_REJECTED', resRank.reason || 'Rank promotion rejected.', 400);
      }

      const committed = commitAuthoritativeMutation({
        tx,
        uid: auth.uid,
        ctx,
        nextState: resRank.state,
        nowMs,
        sid: sanitizeSid(body.sid, ctx.walletSid),
        txId,
        receiptKind: 'promote_rank',
        targetId: `rank_${targetRank}`,
        meta: {
          targetRank,
          coinsAdded: resRank.coinsAdded,
          gemsAdded: resRank.gemsAdded,
        },
      });

      return {
        ok: true,
        targetRank,
        coinsAdded: resRank.coinsAdded,
        gemsAdded: resRank.gemsAdded,
        ...committed,
      };
    });

    sendJson(res, 200, out);
  } catch (err) {
    handleEconomyFailure(res, err, 'RANK_PROMOTION_FAILED');
  }
}

// ==================== 2. SINGLE COSMETIC ITEM PURCHASE ====================

export async function handlePurchaseCosmetic(
  req: ApiRequest,
  res: ApiResponse,
  deps?: EconomyHandlerDeps,
): Promise<void> {
  const prep = await prepareAuthorizedRequest(req, res, deps);
  if (!prep) return;
  const { auth, body, db } = prep;
  const nowMs = (deps?.nowFn || Date.now)();

  try {
    const itemId = sanitizeDocId(body.itemId, 64);
    if (!itemId) {
      throw new EconomyError('INVALID_ITEM_ID', 'Invalid cosmetic item ID.', 400);
    }
    const txId = sanitizeOptionalTxId(body.txId);

    const out = await db.runTransaction(async (tx) => {
      const replay = await checkIdempotentReplay(tx, auth.uid, txId);
      if (replay) return replay;

      const [saveSnap, walletSnap, playerSnap, receiptSnap] = await Promise.all([
        tx.get(`saves/${auth.uid}`),
        tx.get(`players/${auth.uid}/private/wallet`),
        tx.get(`players/${auth.uid}`),
        tx.get(`players/${auth.uid}/cosmeticReceipts/${itemId}`),
      ]);
      if (!saveSnap.exists || !walletSnap.exists || !playerSnap.exists) {
        throw new EconomyError('PLAYER_NOT_READY', 'Player save or wallet not initialized.', 409);
      }
      if (receiptSnap.exists) {
        throw new EconomyError('ALREADY_OWNED', 'Cosmetic already owned.', 400);
      }

      const ctx = hydrateAuthoritativeState(saveSnap.data, walletSnap.data, nowMs);
      const buyRes = applyBuyCosmeticItem(ctx.state, itemId, true, nowMs);
      if (!buyRes.ok || !buyRes.item) {
        throw new EconomyError('COSMETIC_PURCHASE_REJECTED', buyRes.reason || 'Cosmetic purchase rejected.', 400);
      }

      const diamondsPaid = Math.max(0, Math.floor(Number(buyRes.item.diamondsCost) || 0));
      const coinsPaid = Math.max(0, Math.floor(Number(buyRes.item.coinsCost) || 0));

      tx.set(
        `players/${auth.uid}/cosmeticReceipts/${itemId}`,
        {
          uid: auth.uid,
          itemId,
          diamondsPaid,
          coinsPaid,
          purchasedAt: new Date(nowMs),
        },
        { requireMissing: true, serverTimestampFields: ['purchasedAt'] },
      );

      const committed = commitAuthoritativeMutation({
        tx,
        uid: auth.uid,
        ctx,
        nextState: buyRes.state,
        nowMs,
        sid: sanitizeSid(body.sid, ctx.walletSid),
        txId,
        receiptKind: 'cosmetic_item',
        targetId: itemId,
        meta: { itemId, diamondsPaid, coinsPaid },
      });

      return {
        ok: true,
        itemId,
        diamondsPaid,
        coinsPaid,
        nextCos: buyRes.state.cos || [],
        nextCosEq: buyRes.state.cosEq || {},
        nextTheme: buyRes.state.theme,
        ...committed,
      };
    });

    sendJson(res, 200, out);
  } catch (err) {
    handleEconomyFailure(res, err, 'COSMETIC_PURCHASE_FAILED');
  }
}

// ==================== 3. COSMETIC BUNDLE PURCHASE ====================

export async function handlePurchaseBundle(
  req: ApiRequest,
  res: ApiResponse,
  deps?: EconomyHandlerDeps,
): Promise<void> {
  const prep = await prepareAuthorizedRequest(req, res, deps);
  if (!prep) return;
  const { auth, body, db } = prep;
  const nowMs = (deps?.nowFn || Date.now)();

  try {
    const bundleId = sanitizeDocId(body.bundleId, 64);
    if (!bundleId) {
      throw new EconomyError('INVALID_BUNDLE_ID', 'Invalid cosmetic bundle ID.', 400);
    }
    const txId = sanitizeOptionalTxId(body.txId);

    const out = await db.runTransaction(async (tx) => {
      const replay = await checkIdempotentReplay(tx, auth.uid, txId);
      if (replay) return replay;

      const bundleDef = COSMETIC_BUNDLES.find((b) => b.id === bundleId);
      const memberIds = bundleDef ? bundleDef.itemIds : [];
      const [saveSnap, walletSnap, playerSnap, ...receiptSnaps] = await Promise.all([
        tx.get(`saves/${auth.uid}`),
        tx.get(`players/${auth.uid}/private/wallet`),
        tx.get(`players/${auth.uid}`),
        ...memberIds.map((id) => tx.get(`players/${auth.uid}/cosmeticReceipts/${id}`)),
      ]);
      if (!saveSnap.exists || !walletSnap.exists || !playerSnap.exists) {
        throw new EconomyError('PLAYER_NOT_READY', 'Player save or wallet not initialized.', 409);
      }

      const ctx = hydrateAuthoritativeState(saveSnap.data, walletSnap.data, nowMs);
      const buyRes = applyBuyCosmeticBundle(ctx.state, bundleId, true, nowMs);
      if (!buyRes.ok || !buyRes.bundle) {
        throw new EconomyError('BUNDLE_PURCHASE_REJECTED', buyRes.reason || 'Bundle purchase rejected.', 400);
      }

      const receiptMap = new Map<string, boolean>();
      memberIds.forEach((id, idx) => {
        receiptMap.set(id, Boolean(receiptSnaps[idx]?.exists));
      });
      for (const unlockedId of buyRes.unlockedIds) {
        if (receiptMap.get(unlockedId)) continue;
        tx.set(
          `players/${auth.uid}/cosmeticReceipts/${unlockedId}`,
          {
            uid: auth.uid,
            itemId: unlockedId,
            diamondsPaid: 0,
            coinsPaid: 0,
            purchasedAt: new Date(nowMs),
          },
          { requireMissing: true, serverTimestampFields: ['purchasedAt'] },
        );
      }

      const committed = commitAuthoritativeMutation({
        tx,
        uid: auth.uid,
        ctx,
        nextState: buyRes.state,
        nowMs,
        sid: sanitizeSid(body.sid, ctx.walletSid),
        txId,
        receiptKind: 'cosmetic_bundle',
        targetId: bundleId,
        meta: { bundleId, unlockedCount: buyRes.unlockedIds.length },
      });

      return {
        ok: true,
        bundleId,
        unlockedIds: buyRes.unlockedIds,
        nextCos: buyRes.state.cos || [],
        nextCosEq: buyRes.state.cosEq || {},
        nextTheme: buyRes.state.theme,
        ...committed,
      };
    });

    sendJson(res, 200, out);
  } catch (err) {
    handleEconomyFailure(res, err, 'BUNDLE_PURCHASE_FAILED');
  }
}

// ==================== 4. UNIFIED REWARD CLAIMS ====================

const ALLOWED_REWARD_KINDS = new Set<RewardKind>([
  'daily_slot',
  'weekly_mission',
  'achievement',
  'milestone',
  'daily_quest',
  'challenge',
  'sub_daily',
]);

export async function handleClaimReward(
  req: ApiRequest,
  res: ApiResponse,
  deps?: EconomyHandlerDeps,
): Promise<void> {
  const prep = await prepareAuthorizedRequest(req, res, deps);
  if (!prep) return;
  const { auth, body, db } = prep;
  const nowMs = (deps?.nowFn || Date.now)();
  const rng = deps?.rng || Math.random;

  try {
    const kind = String(body.kind ?? '').trim() as RewardKind;
    if (!ALLOWED_REWARD_KINDS.has(kind)) {
      throw new EconomyError('INVALID_REWARD_KIND', 'Invalid reward claim kind.', 400);
    }
    const rewardId = sanitizeDocId(body.rewardId, 64);
    if (!rewardId && kind !== 'daily_slot' && kind !== 'sub_daily') {
      throw new EconomyError('INVALID_REWARD_ID', 'Invalid reward ID.', 400);
    }
    const txId = sanitizeOptionalTxId(body.txId);

    // Derive authoritative server-clock period keys (never trust client periodKey for gating)
    const todayKey = rewardsDayKey(nowMs);
    const activeWeek = weekKeyFor(nowMs);
    const activeDay = dayKeyFor(nowMs);
    const claimId =
      kind === 'daily_slot'
        ? `daily_${todayKey}`
        : kind === 'weekly_mission'
          ? `weekly_${activeWeek}_${rewardId}`
          : kind === 'daily_quest'
            ? `daily_quest_${activeDay}_${rewardId}`
            : kind === 'sub_daily'
              ? `sub_daily_${activeDay}`
              : `${kind}_${rewardId}`;

    let precomputedRankPos = 999;
    if (kind === 'weekly_mission' || kind === 'daily_quest') {
      try {
        const playerPreSnap = await db.getDoc(`players/${auth.uid}`);
        const preGdp = Number(playerPreSnap.data?.gdp || 0);
        const topPlayers = await db.queryCollection('players', {
          orderByField: 'gdp',
          direction: 'DESC',
          limit: 200,
        });
        if (topPlayers.length > 0) {
          const idx = topPlayers.findIndex((row) => row.id === auth.uid);
          if (idx >= 0) {
            precomputedRankPos = idx + 1;
          } else {
            const ahead = topPlayers.filter((row) => Number(row.data?.gdp || 0) > preGdp).length;
            precomputedRankPos = Math.max(1, ahead + 1);
          }
        }
      } catch {
        precomputedRankPos = 999;
      }
    }

    const out = await db.runTransaction(async (tx) => {
      const replay = await checkIdempotentReplay(tx, auth.uid, txId);
      if (replay) return replay;

      const [saveSnap, walletSnap, playerSnap, claimSnap] = await Promise.all([
        tx.get(`saves/${auth.uid}`),
        tx.get(`players/${auth.uid}/private/wallet`),
        tx.get(`players/${auth.uid}`),
        tx.get(`players/${auth.uid}/rewardClaims/${claimId}`),
      ]);
      if (!saveSnap.exists || !walletSnap.exists || !playerSnap.exists) {
        throw new EconomyError('PLAYER_NOT_READY', 'Player save or wallet not initialized.', 409);
      }
      if (claimSnap.exists) {
        throw new EconomyError('ALREADY_CLAIMED', 'Reward already claimed.', 400);
      }

      const ctx = hydrateAuthoritativeState(saveSnap.data, walletSnap.data, nowMs);
      let nextState: GameState;
      let gemsAdded = 0;
      let cashAdded = 0;
      let grantedStickerId: string | undefined;
      let resolvedRewardId = rewardId;

      if (kind === 'daily_slot') {
        const resDaily = applyClaimDailySlot(ctx.state, nowMs, rng);
        if (!resDaily.ok || !resDaily.slot) {
          throw new EconomyError('REWARD_CLAIM_REJECTED', resDaily.reason || 'Daily reward unavailable.', 400);
        }
        nextState = resDaily.state;
        gemsAdded = resDaily.diamondsAdded;
        cashAdded = resDaily.coinsAdded;
        grantedStickerId = resDaily.sticker?.id;
        resolvedRewardId = `day_${resDaily.slot.day}`;
      } else if (kind === 'weekly_mission') {
        const resWeekly = applyClaimWeeklyMission(ctx.state, rewardId, activeWeek, precomputedRankPos);
        if (!resWeekly.ok) {
          throw new EconomyError('REWARD_CLAIM_REJECTED', resWeekly.reason || 'Weekly mission claim rejected.', 400);
        }
        nextState = resWeekly.state;
        gemsAdded = resWeekly.gemsAdded;
      } else if (kind === 'achievement') {
        const resAch = applyClaimAchievement(ctx.state, rewardId);
        if (!resAch.ok) {
          throw new EconomyError('REWARD_CLAIM_REJECTED', resAch.reason || 'Achievement claim rejected.', 400);
        }
        nextState = resAch.state;
        gemsAdded = resAch.gemsAdded;
        cashAdded = resAch.cashAdded;
      } else if (kind === 'milestone') {
        const resMs = claimMilestone(ctx.state, rewardId);
        if (!resMs.ok) {
          throw new EconomyError('REWARD_CLAIM_REJECTED', resMs.reason || 'Milestone claim rejected.', 400);
        }
        nextState = resMs.state;
        gemsAdded = resMs.gemsAdded;
      } else if (kind === 'daily_quest') {
        const resDq = applyClaimDailyQuest(ctx.state, rewardId, activeDay, precomputedRankPos);
        if (!resDq.ok) {
          throw new EconomyError('REWARD_CLAIM_REJECTED', resDq.reason || 'Daily quest claim rejected.', 400);
        }
        nextState = resDq.state;
        gemsAdded = resDq.diamondsAdded;
        cashAdded = resDq.coinsAdded;
      } else if (kind === 'challenge') {
        const resCh = claimChallenge(ctx.state, rewardId);
        if (!resCh.ok) {
          throw new EconomyError('REWARD_CLAIM_REJECTED', resCh.reason || 'Challenge claim rejected.', 400);
        }
        nextState = resCh.state;
        gemsAdded = resCh.gemsAdded;
        cashAdded = resCh.coinsAdded;
      } else {
        const resSub = claimSubscriptionDaily(ctx.state, activeDay, nowMs);
        if (!resSub.ok) {
          throw new EconomyError('REWARD_CLAIM_REJECTED', resSub.reason || 'Charter stipend unavailable.', 400);
        }
        nextState = resSub.state;
        gemsAdded = resSub.gemsAdded;
        cashAdded = resSub.cashAdded;
        resolvedRewardId = rewardId || nextState.sub?.tier || 'sub_daily';
      }

      const periodKey =
        kind === 'weekly_mission'
          ? activeWeek
          : kind === 'daily_slot'
            ? todayKey
            : kind === 'daily_quest' || kind === 'sub_daily'
              ? activeDay
              : 'once';

      tx.set(
        `players/${auth.uid}/rewardClaims/${claimId}`,
        {
          uid: auth.uid,
          claimId,
          kind,
          rewardId: resolvedRewardId.slice(0, 64),
          periodKey,
          gemsAdded,
          cashAdded,
          claimedAt: new Date(nowMs),
        },
        { requireMissing: true, serverTimestampFields: ['claimedAt'] },
      );

      const committed = commitAuthoritativeMutation({
        tx,
        uid: auth.uid,
        ctx,
        nextState,
        nowMs,
        sid: sanitizeSid(body.sid, ctx.walletSid),
        txId,
        receiptKind: 'reward_claim',
        targetId: claimId,
        meta: {
          kind,
          rewardId: resolvedRewardId,
          gemsAdded,
          cashAdded,
          ...(grantedStickerId ? { grantedStickerId } : {}),
        },
      });

      return {
        ok: true,
        kind,
        rewardId: resolvedRewardId,
        gemsAdded,
        cashAdded,
        ...(grantedStickerId ? { grantedStickerId } : {}),
        ...committed,
      };
    });

    sendJson(res, 200, out);
  } catch (err) {
    handleEconomyFailure(res, err, 'REWARD_CLAIM_FAILED');
  }
}

// ==================== 5. SUBSCRIPTION PURCHASE ====================

export async function handlePurchaseSubscription(
  req: ApiRequest,
  res: ApiResponse,
  deps?: EconomyHandlerDeps,
): Promise<void> {
  const prep = await prepareAuthorizedRequest(req, res, deps);
  if (!prep) return;
  const { auth, body, db } = prep;
  const nowMs = (deps?.nowFn || Date.now)();

  try {
    const tierId = sanitizeDocId(body.tierId, 32);
    const subDef = SUBSCRIPTIONS.find((x) => x.id === tierId);
    if (!subDef) {
      throw new EconomyError('INVALID_SUB_TIER', 'Unknown subscription tier.', 400);
    }
    const txId = sanitizeOptionalTxId(body.txId);

    const out = await db.runTransaction(async (tx) => {
      const replay = await checkIdempotentReplay(tx, auth.uid, txId);
      if (replay) return replay;

      const [saveSnap, walletSnap, playerSnap] = await Promise.all([
        tx.get(`saves/${auth.uid}`),
        tx.get(`players/${auth.uid}/private/wallet`),
        tx.get(`players/${auth.uid}`),
      ]);
      if (!saveSnap.exists || !walletSnap.exists || !playerSnap.exists) {
        throw new EconomyError('PLAYER_NOT_READY', 'Player save or wallet not initialized.', 409);
      }

      const ctx = hydrateAuthoritativeState(saveSnap.data, walletSnap.data, nowMs);
      const subRes = applyBuySubscription(ctx.state, subDef, nowMs);
      if (!subRes.ok) {
        throw new EconomyError('SUBSCRIPTION_REJECTED', subRes.reason || 'Subscription purchase rejected.', 400);
      }

      const committed = commitAuthoritativeMutation({
        tx,
        uid: auth.uid,
        ctx,
        nextState: subRes.state,
        nowMs,
        sid: sanitizeSid(body.sid, ctx.walletSid),
        txId,
        receiptKind: 'subscription',
        targetId: subDef.id,
        meta: {
          tierId: subDef.id,
          paidCost: subRes.paidCost || 0,
          exp: subRes.exp || 0,
        },
      });

      return {
        ok: true,
        tierId: subDef.id,
        paidCost: subRes.paidCost || 0,
        startAt: subRes.startAt || nowMs,
        exp: subRes.exp || 0,
        nextSub: subRes.state.sub,
        ...committed,
      };
    });

    sendJson(res, 200, out);
  } catch (err) {
    handleEconomyFailure(res, err, 'SUBSCRIPTION_FAILED');
  }
}

// ==================== 5B. CONSTRUCTION QUEUE SUBSCRIPTION PURCHASE (DIAMONDS ONLY) ====================

export async function handlePurchaseQueueSubscription(
  req: ApiRequest,
  res: ApiResponse,
  deps?: EconomyHandlerDeps,
): Promise<void> {
  const prep = await prepareAuthorizedRequest(req, res, deps);
  if (!prep) return;
  const { auth, body, db } = prep;
  const nowMs = (deps?.nowFn || Date.now)();

  try {
    const tierId = sanitizeDocId(body.tierId, 32);
    const qDef = QUEUE_SUBSCRIPTIONS.find((x) => x.id === tierId);
    if (!qDef) {
      throw new EconomyError('INVALID_QUEUE_SUB_TIER', 'Unknown construction queue pass tier.', 400);
    }
    const txId = sanitizeOptionalTxId(body.txId);

    const out = await db.runTransaction(async (tx) => {
      const replay = await checkIdempotentReplay(tx, auth.uid, txId);
      if (replay) return replay;

      const [saveSnap, walletSnap, playerSnap] = await Promise.all([
        tx.get(`saves/${auth.uid}`),
        tx.get(`players/${auth.uid}/private/wallet`),
        tx.get(`players/${auth.uid}`),
      ]);
      if (!saveSnap.exists || !walletSnap.exists || !playerSnap.exists) {
        throw new EconomyError('PLAYER_NOT_READY', 'Player save or wallet not initialized.', 409);
      }

      const ctx = hydrateAuthoritativeState(saveSnap.data, walletSnap.data, nowMs);
      const qRes = applyBuyQueueSubscription(ctx.state, qDef, nowMs);
      if (!qRes.ok) {
        throw new EconomyError('QUEUE_SUBSCRIPTION_REJECTED', qRes.reason || 'Queue pass purchase rejected.', 400);
      }

      const committed = commitAuthoritativeMutation({
        tx,
        uid: auth.uid,
        ctx,
        nextState: qRes.state,
        nowMs,
        sid: sanitizeSid(body.sid, ctx.walletSid),
        txId,
        receiptKind: 'queue_subscription',
        targetId: qDef.id,
        meta: {
          tierId: qDef.id,
          paidDiamonds: qRes.paidDiamonds || qDef.cost,
          slotsBonus: qDef.slotsBonus,
          exp: qRes.exp || 0,
        },
      });

      return {
        ok: true,
        tierId: qDef.id,
        paidDiamonds: qRes.paidDiamonds || qDef.cost,
        slotsBonus: qDef.slotsBonus,
        startAt: qRes.startAt || nowMs,
        exp: qRes.exp || 0,
        nextQueueSub: qRes.state.queueSub,
        ...committed,
      };
    });

    sendJson(res, 200, out);
  } catch (err) {
    handleEconomyFailure(res, err, 'QUEUE_SUBSCRIPTION_FAILED');
  }
}

// ==================== 6. BOOSTER PURCHASE ====================

export async function handlePurchaseBooster(
  req: ApiRequest,
  res: ApiResponse,
  deps?: EconomyHandlerDeps,
): Promise<void> {
  const prep = await prepareAuthorizedRequest(req, res, deps);
  if (!prep) return;
  const { auth, body, db } = prep;
  const nowMs = (deps?.nowFn || Date.now)();

  try {
    const boosterId = sanitizeDocId(body.boosterId, 64);
    const boosterDef = BOOSTERS.find((x) => x.id === boosterId);
    if (!boosterDef) {
      throw new EconomyError('INVALID_BOOSTER', 'Unknown booster.', 400);
    }
    const txId = sanitizeOptionalTxId(body.txId);

    const out = await db.runTransaction(async (tx) => {
      const replay = await checkIdempotentReplay(tx, auth.uid, txId);
      if (replay) return replay;

      const [saveSnap, walletSnap, playerSnap] = await Promise.all([
        tx.get(`saves/${auth.uid}`),
        tx.get(`players/${auth.uid}/private/wallet`),
        tx.get(`players/${auth.uid}`),
      ]);
      if (!saveSnap.exists || !walletSnap.exists || !playerSnap.exists) {
        throw new EconomyError('PLAYER_NOT_READY', 'Player save or wallet not initialized.', 409);
      }

      const ctx = hydrateAuthoritativeState(saveSnap.data, walletSnap.data, nowMs);
      const bRes = applyBuyBooster(ctx.state, boosterDef, nowMs);
      if (!bRes.ok) {
        throw new EconomyError('BOOSTER_REJECTED', bRes.reason || 'Booster activation rejected.', 400);
      }

      const committed = commitAuthoritativeMutation({
        tx,
        uid: auth.uid,
        ctx,
        nextState: bRes.state,
        nowMs,
        sid: sanitizeSid(body.sid, ctx.walletSid),
        txId,
        receiptKind: 'booster',
        targetId: boosterDef.id,
        meta: { boosterId: boosterDef.id },
      });

      return {
        ok: true,
        boosterId: boosterDef.id,
        nextActiveFx: bRes.state.activeFx,
        nextBoosterCd: bRes.state.boosterCd,
        ...committed,
      };
    });

    sendJson(res, 200, out);
  } catch (err) {
    handleEconomyFailure(res, err, 'BOOSTER_FAILED');
  }
}

// ==================== 7. STICKER CRATE & DIAMOND UNLOCK ====================

export async function handlePurchaseSticker(
  req: ApiRequest,
  res: ApiResponse,
  deps?: EconomyHandlerDeps,
): Promise<void> {
  const prep = await prepareAuthorizedRequest(req, res, deps);
  if (!prep) return;
  const { auth, body, db } = prep;
  const nowMs = (deps?.nowFn || Date.now)();
  const rng = deps?.rng || Math.random;

  try {
    const mode = String(body.mode ?? '').trim();
    if (mode !== 'crate_cash' && mode !== 'crate_gems' && mode !== 'diamond_unlock') {
      throw new EconomyError('INVALID_STICKER_MODE', 'Invalid sticker purchase mode.', 400);
    }
    const stickerId = sanitizeDocId(body.stickerId, 64);
    if (mode === 'diamond_unlock' && !stickerId) {
      throw new EconomyError('INVALID_STICKER_ID', 'Invalid sticker ID.', 400);
    }
    const txId = sanitizeOptionalTxId(body.txId);

    const out = await db.runTransaction(async (tx) => {
      const replay = await checkIdempotentReplay(tx, auth.uid, txId);
      if (replay) return replay;

      const [saveSnap, walletSnap, playerSnap] = await Promise.all([
        tx.get(`saves/${auth.uid}`),
        tx.get(`players/${auth.uid}/private/wallet`),
        tx.get(`players/${auth.uid}`),
      ]);
      if (!saveSnap.exists || !walletSnap.exists || !playerSnap.exists) {
        throw new EconomyError('PLAYER_NOT_READY', 'Player save or wallet not initialized.', 409);
      }

      const ctx = hydrateAuthoritativeState(saveSnap.data, walletSnap.data, nowMs);
      let nextState: GameState;
      let grantedIds: string[] = [];
      let receiptKind: EconomyReceiptKind;
      let targetId: string;

      if (mode === 'diamond_unlock') {
        const uRes = applyBuyStickerWithDiamonds(ctx.state, stickerId);
        if (!uRes.ok || !uRes.sticker) {
          throw new EconomyError('STICKER_UNLOCK_REJECTED', uRes.reason || 'Sticker unlock rejected.', 400);
        }
        nextState = uRes.state;
        grantedIds = [uRes.sticker.id];
        receiptKind = 'sticker_unlock';
        targetId = stickerId;
      } else {
        const crateKind = mode === 'crate_gems' ? 'gems' : 'cash';
        const cRes = buyStickerCrate(ctx.state, crateKind, nowMs, rng);
        if (!cRes.ok || cRes.granted.length === 0) {
          throw new EconomyError('STICKER_CRATE_REJECTED', cRes.reason || 'Sticker crate purchase rejected.', 400);
        }
        nextState = cRes.state;
        grantedIds = cRes.granted.map((g) => g.id);
        receiptKind = 'sticker_crate';
        targetId = mode;
      }

      const committed = commitAuthoritativeMutation({
        tx,
        uid: auth.uid,
        ctx,
        nextState,
        nowMs,
        sid: sanitizeSid(body.sid, ctx.walletSid),
        txId,
        receiptKind,
        targetId,
        meta: {
          mode,
          grantedPrimary: grantedIds[0] || '',
          grantedCount: grantedIds.length,
        },
      });

      return {
        ok: true,
        mode,
        grantedIds,
        crateCd: nextState.crateCd || 0,
        ...committed,
      };
    });

    sendJson(res, 200, out);
  } catch (err) {
    handleEconomyFailure(res, err, 'STICKER_PURCHASE_FAILED');
  }
}
