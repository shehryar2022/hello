import crypto from 'node:crypto';
import {
  emptyBuddyStreak,
  evaluateBuddyStreakOnDm,
  getEffectiveBuddyStreakCount,
  isBuddyStreakAtRisk,
  karachiDayKey,
  pairIdFor,
} from '../src/game/buddyStreak.js';
import type { BuddyStreakInfo } from '../src/game/types.js';
import {
  getAdminConfigDiagnostic,
  isFirebaseAdminCredentialError,
  isFirestoreAuthTokenError,
  isServiceAccountConfigured,
  recordAdminCredentialFailure,
  verifyBearerAuth,
  type VerifiedBearerAuth,
} from './firebaseAdmin.js';
import {
  getServerFirestoreAdapter,
  isFirestorePermissionDenied,
  type DbAdapter,
} from './firestoreClient.js';
import {
  applyCorsHeaders,
  readJsonBody,
  sendEmpty,
  sendJson,
  type ApiRequest,
  type ApiResponse,
} from './httpHelpers.js';
import { recordBuddyCoinTxInTx } from './buddyCoinService.js';

export interface SocialHandlerDeps {
  verifyAuth?: (authHeader: string | undefined) => Promise<VerifiedBearerAuth | null>;
  createDb?: (idToken: string) => DbAdapter;
  nowFn?: () => number;
  adminMode?: boolean;
}

class SocialError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(code: string, message: string, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const UID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const dmBurstMap = new Map<string, number[]>();

function sanitizeUid(raw: unknown): string {
  const s = String(raw ?? '').trim();
  return UID_RE.test(s) ? s : '';
}

function sanitizeDocId(raw: unknown, maxLen = 96): string {
  return String(raw ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, maxLen);
}

function sanitizeText(raw: unknown, maxLen: number): string {
  return String(raw ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function capBuddyCoins(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.max(0, Math.min(1_000_000, Math.round(n * 10) / 10));
}

function checkDmBurstRateLimit(uid: string, nowMs: number): void {
  const windowMs = 10_000;
  const maxPerWindow = 10;
  if (dmBurstMap.size > 1_000) {
    for (const [k, timestamps] of dmBurstMap.entries()) {
      const recent = timestamps.filter((ts) => nowMs - ts < windowMs);
      if (recent.length === 0) dmBurstMap.delete(k);
      else dmBurstMap.set(k, recent);
    }
    if (dmBurstMap.size > 2_000) dmBurstMap.clear();
  }
  const prev = (dmBurstMap.get(uid) || []).filter((ts) => nowMs - ts < windowMs);
  if (prev.length >= maxPerWindow) {
    throw new SocialError('RATE_LIMITED', 'Sending messages too quickly. Please wait a few seconds.', 429);
  }
  prev.push(nowMs);
  dmBurstMap.set(uid, prev);
}

async function prepareSocialRequest(
  req: ApiRequest,
  res: ApiResponse,
  deps?: SocialHandlerDeps,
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

function handleSocialFailure(
  res: ApiResponse,
  err: unknown,
  fallbackCode: string,
  deps?: SocialHandlerDeps,
): void {
  if (err instanceof SocialError) {
    sendJson(res, err.status, { ok: false, code: err.code, error: err.message });
    return;
  }
  if (isFirestoreAuthTokenError(err)) {
    sendJson(res, 401, {
      ok: false,
      code: 'UNAUTHENTICATED',
      error: 'Your authentication session expired or was rejected. Please refresh or sign in again.',
    });
    return;
  }
  if (isFirebaseAdminCredentialError(err)) {
    recordAdminCredentialFailure(err);
    const diag = getAdminConfigDiagnostic();
    sendJson(res, 503, {
      ok: false,
      code: 'ADMIN_NOT_CONFIGURED',
      error: diag.issue || 'Firebase Admin SDK credentials are missing or invalid on the server.',
      adminConfigIssue: diag.issue,
    });
    return;
  }
  const msg = err instanceof Error ? err.message : fallbackCode;
  if (isFirestorePermissionDenied(err)) {
    const adminConfigured = deps?.adminMode !== undefined ? Boolean(deps.adminMode) : isServiceAccountConfigured();
    if (!adminConfigured) {
      const diag = getAdminConfigDiagnostic();
      sendJson(res, 503, {
        ok: false,
        code: 'ADMIN_NOT_CONFIGURED',
        error: diag.issue || 'Firebase Admin SDK service account is not configured on the server.',
        adminConfigIssue: diag.issue,
      });
      return;
    }
    sendJson(res, 403, { ok: false, code: 'FIRESTORE_PERMISSION_DENIED', error: msg });
    return;
  }
  sendJson(res, 500, { ok: false, code: fallbackCode, error: 'Failed to process social request.' });
}

function profileSummary(uid: string, data: Record<string, unknown> | undefined) {
  return {
    uid,
    username: String(data?.username || 'Player').slice(0, 16),
    countryCode: String(data?.countryCode || 'US').slice(0, 3),
    avatarUrl: typeof data?.avatarUrl === 'string' ? data.avatarUrl : '',
  };
}

// ==================== 1. FRIEND REQUESTS (send / accept / reject / cancel) ====================

export async function handleFriendRequest(
  req: ApiRequest,
  res: ApiResponse,
  deps?: SocialHandlerDeps,
): Promise<void> {
  const prep = await prepareSocialRequest(req, res, deps);
  if (!prep) return;
  const { auth, body, db } = prep;
  const nowMs = (deps?.nowFn || Date.now)();

  try {
    const action = String(body.action ?? '').trim();
    if (!['send', 'accept', 'reject', 'cancel'].includes(action)) {
      throw new SocialError('INVALID_ACTION', 'Invalid friend request action.', 400);
    }

    const targetUid = sanitizeUid(body.targetUid);
    const reqIdInput = sanitizeDocId(body.requestId, 260);

    const out = await db.runTransaction(async (tx) => {
      if (action === 'send') {
        if (!targetUid || targetUid === auth.uid) {
          throw new SocialError('INVALID_TARGET', 'Cannot send friend request to yourself.', 400);
        }
        const pairId = pairIdFor(auth.uid, targetUid);
        const [
          meSnap,
          targetSnap,
          friendshipSnap,
          reqSnap,
          blockedByMeSnap,
          blockedByTargetSnap,
          streakSnap,
        ] = await Promise.all([
          tx.get(`players/${auth.uid}`),
          tx.get(`players/${targetUid}`),
          tx.get(`friendships/${pairId}`),
          tx.get(`friendRequests/${pairId}`),
          tx.get(`players/${auth.uid}/blocked/${targetUid}`),
          tx.get(`players/${targetUid}/blocked/${auth.uid}`),
          tx.get(`buddyStreaks/${pairId}`),
        ]);

        if (!meSnap.exists || !targetSnap.exists) {
          throw new SocialError('PLAYER_NOT_FOUND', 'Player profile not found.', 404);
        }
        if (blockedByMeSnap.exists || blockedByTargetSnap.exists) {
          throw new SocialError('USER_BLOCKED', 'Friend request cannot be sent because a block is active.', 403);
        }
        if (friendshipSnap.exists) {
          return { ok: true, status: 'already_friends', pairId };
        }

        const me = profileSummary(auth.uid, meSnap.data);
        const target = profileSummary(targetUid, targetSnap.data);
        const existingReq = reqSnap.exists ? reqSnap.data : null;

        // If target already sent us a pending request, auto-accept both ways cleanly
        if (existingReq && existingReq.status === 'pending' && existingReq.fromUid === targetUid) {
          const users = [auth.uid, targetUid].sort() as [string, string];
          tx.set(`friendRequests/${pairId}`, {
            fromUid: targetUid,
            toUid: auth.uid,
            fromName: target.username,
            fromCc: target.countryCode,
            fromAvatarUrl: target.avatarUrl,
            toName: me.username,
            toCc: me.countryCode,
            toAvatarUrl: me.avatarUrl,
            participants: users,
            status: 'accepted',
            createdMs: Number(existingReq.createdMs) || nowMs,
            updatedMs: nowMs,
          });
          tx.set(`friendships/${pairId}`, {
            pairId,
            users,
            profiles: {
              [me.uid]: { username: me.username, countryCode: me.countryCode, avatarUrl: me.avatarUrl },
              [target.uid]: { username: target.username, countryCode: target.countryCode, avatarUrl: target.avatarUrl },
            },
            createdMs: nowMs,
            createdAt: new Date(nowMs),
          }, { serverTimestampFields: ['createdAt'] });
          if (!streakSnap.exists) {
            tx.set(`buddyStreaks/${pairId}`, emptyBuddyStreak(users[0], users[1], nowMs) as unknown as Record<string, unknown>);
          }
          tx.set(
            `players/${targetUid}/notifications/fa_${pairId}_${nowMs}`,
            {
              type: 'friend_accepted',
              text: `${me.username} accepted your friend request!`,
              read: false,
              from: auth.uid,
              fromName: me.username,
              fromCc: me.countryCode,
              fromAvatarUrl: me.avatarUrl,
              linkTab: 'rivals',
              linkSubTab: 'friends',
              linkUid: auth.uid,
              createdAt: new Date(nowMs),
            },
            { serverTimestampFields: ['createdAt'] },
          );
          return { ok: true, status: 'accepted', pairId, autoAccepted: true };
        }

        if (existingReq && existingReq.status === 'pending' && existingReq.fromUid === auth.uid) {
          return { ok: true, status: 'pending', pairId, alreadyPending: true };
        }

        const users = [auth.uid, targetUid].sort() as [string, string];
        tx.set(`friendRequests/${pairId}`, {
          fromUid: auth.uid,
          toUid: targetUid,
          fromName: me.username,
          fromCc: me.countryCode,
          fromAvatarUrl: me.avatarUrl,
          toName: target.username,
          toCc: target.countryCode,
          toAvatarUrl: target.avatarUrl,
          participants: users,
          status: 'pending',
          createdMs: nowMs,
          updatedMs: nowMs,
        });
        tx.set(
          `players/${targetUid}/notifications/fr_${pairId}_${nowMs}`,
          {
            type: 'friend_request',
            text: `${me.username} sent you a friend request`,
            read: false,
            from: auth.uid,
            fromName: me.username,
            fromCc: me.countryCode,
            fromAvatarUrl: me.avatarUrl,
            linkTab: 'rivals',
            linkSubTab: 'friends',
            linkUid: auth.uid,
            createdAt: new Date(nowMs),
          },
          { serverTimestampFields: ['createdAt'] },
        );
        return { ok: true, status: 'pending', pairId };
      }

      const resolvedReqId = reqIdInput || (targetUid ? pairIdFor(auth.uid, targetUid) : '');
      if (!resolvedReqId) {
        throw new SocialError('INVALID_REQUEST_ID', 'Missing friend request identifier.', 400);
      }

      const reqSnap = await tx.get(`friendRequests/${resolvedReqId}`);
      if (!reqSnap.exists || !reqSnap.data) {
        throw new SocialError('REQUEST_NOT_FOUND', 'Friend request no longer exists.', 404);
      }
      const reqData = reqSnap.data;
      if (reqData.status !== 'pending') {
        throw new SocialError('REQUEST_NOT_PENDING', 'Friend request has already been handled.', 409);
      }

      const fromUid = String(reqData.fromUid || '');
      const toUid = String(reqData.toUid || '');
      const pairId = pairIdFor(fromUid, toUid);

      if (action === 'cancel') {
        if (fromUid !== auth.uid) {
          throw new SocialError('FORBIDDEN', 'Only the sender can cancel a pending request.', 403);
        }
        tx.update(`friendRequests/${resolvedReqId}`, {
          status: 'cancelled',
          updatedMs: nowMs,
        });
        return { ok: true, status: 'cancelled', pairId };
      }

      if (toUid !== auth.uid) {
        throw new SocialError('FORBIDDEN', 'Only the recipient can respond to this friend request.', 403);
      }

      if (action === 'reject') {
        tx.update(`friendRequests/${resolvedReqId}`, {
          status: 'rejected',
          updatedMs: nowMs,
        });
        return { ok: true, status: 'rejected', pairId };
      }

      // action === 'accept'
      const [meSnap, senderSnap, blockedByMeSnap, blockedBySenderSnap, streakSnap] = await Promise.all([
        tx.get(`players/${auth.uid}`),
        tx.get(`players/${fromUid}`),
        tx.get(`players/${auth.uid}/blocked/${fromUid}`),
        tx.get(`players/${fromUid}/blocked/${auth.uid}`),
        tx.get(`buddyStreaks/${pairId}`),
      ]);
      if (blockedByMeSnap.exists || blockedBySenderSnap.exists) {
        throw new SocialError('USER_BLOCKED', 'Cannot accept request while a block is active.', 403);
      }

      const me = profileSummary(auth.uid, meSnap.data);
      const sender = profileSummary(fromUid, senderSnap.data);
      const users = [auth.uid, fromUid].sort() as [string, string];

      tx.update(`friendRequests/${resolvedReqId}`, {
        status: 'accepted',
        updatedMs: nowMs,
      });
      tx.set(
        `friendships/${pairId}`,
        {
          pairId,
          users,
          profiles: {
            [me.uid]: { username: me.username, countryCode: me.countryCode, avatarUrl: me.avatarUrl },
            [sender.uid]: { username: sender.username, countryCode: sender.countryCode, avatarUrl: sender.avatarUrl },
          },
          createdMs: nowMs,
          createdAt: new Date(nowMs),
        },
        { serverTimestampFields: ['createdAt'] },
      );
      if (!streakSnap.exists) {
        tx.set(
          `buddyStreaks/${pairId}`,
          emptyBuddyStreak(users[0], users[1], nowMs) as unknown as Record<string, unknown>,
        );
      }
      tx.set(
        `players/${fromUid}/notifications/fa_${pairId}_${nowMs}`,
        {
          type: 'friend_accepted',
          text: `${me.username} accepted your friend request!`,
          read: false,
          from: auth.uid,
          fromName: me.username,
          fromCc: me.countryCode,
          fromAvatarUrl: me.avatarUrl,
          linkTab: 'rivals',
          linkSubTab: 'friends',
          linkUid: auth.uid,
          createdAt: new Date(nowMs),
        },
        { serverTimestampFields: ['createdAt'] },
      );

      return { ok: true, status: 'accepted', pairId };
    });

    sendJson(res, 200, out);
  } catch (err) {
    handleSocialFailure(res, err, 'FRIEND_REQUEST_FAILED', deps);
  }
}

// ==================== 2. REMOVE FRIEND ====================

export async function handleRemoveFriend(
  req: ApiRequest,
  res: ApiResponse,
  deps?: SocialHandlerDeps,
): Promise<void> {
  const prep = await prepareSocialRequest(req, res, deps);
  if (!prep) return;
  const { auth, body, db } = prep;
  const nowMs = (deps?.nowFn || Date.now)();

  try {
    const targetUid = sanitizeUid(body.targetUid);
    if (!targetUid || targetUid === auth.uid) {
      throw new SocialError('INVALID_TARGET', 'Invalid friend UID.', 400);
    }
    const pairId = pairIdFor(auth.uid, targetUid);

    await db.runTransaction(async (tx) => {
      const [friendSnap, reqSnap] = await Promise.all([
        tx.get(`friendships/${pairId}`),
        tx.get(`friendRequests/${pairId}`),
      ]);
      if (friendSnap.exists) {
        tx.delete(`friendships/${pairId}`);
      }
      if (reqSnap.exists && reqSnap.data?.status === 'pending') {
        tx.update(`friendRequests/${pairId}`, { status: 'cancelled', updatedMs: nowMs });
      }
    });

    sendJson(res, 200, { ok: true, removed: true, pairId });
  } catch (err) {
    handleSocialFailure(res, err, 'REMOVE_FRIEND_FAILED', deps);
  }
}

// ==================== 3. BLOCK / UNBLOCK PLAYER ====================

export async function handleBlockPlayer(
  req: ApiRequest,
  res: ApiResponse,
  deps?: SocialHandlerDeps,
): Promise<void> {
  const prep = await prepareSocialRequest(req, res, deps);
  if (!prep) return;
  const { auth, body, db } = prep;
  const nowMs = (deps?.nowFn || Date.now)();

  try {
    const action = body.action === 'unblock' ? 'unblock' : 'block';
    const targetUid = sanitizeUid(body.targetUid);
    if (!targetUid || targetUid === auth.uid) {
      throw new SocialError('INVALID_TARGET', 'Invalid player UID.', 400);
    }
    const pairId = pairIdFor(auth.uid, targetUid);

    await db.runTransaction(async (tx) => {
      if (action === 'unblock') {
        tx.delete(`players/${auth.uid}/blocked/${targetUid}`);
        return;
      }

      const [friendSnap, reqSnap] = await Promise.all([
        tx.get(`friendships/${pairId}`),
        tx.get(`friendRequests/${pairId}`),
      ]);
      tx.set(
        `players/${auth.uid}/blocked/${targetUid}`,
        {
          uid: auth.uid,
          targetUid,
          createdMs: nowMs,
          createdAt: new Date(nowMs),
        },
        { serverTimestampFields: ['createdAt'] },
      );
      if (friendSnap.exists) {
        tx.delete(`friendships/${pairId}`);
      }
      if (reqSnap.exists && reqSnap.data?.status === 'pending') {
        tx.update(`friendRequests/${pairId}`, { status: 'cancelled', updatedMs: nowMs });
      }
    });

    sendJson(res, 200, { ok: true, action, targetUid });
  } catch (err) {
    handleSocialFailure(res, err, 'BLOCK_ACTION_FAILED', deps);
  }
}

// ==================== 4. REPORT PLAYER ====================

export async function handleReportPlayer(
  req: ApiRequest,
  res: ApiResponse,
  deps?: SocialHandlerDeps,
): Promise<void> {
  const prep = await prepareSocialRequest(req, res, deps);
  if (!prep) return;
  const { auth, body, db } = prep;
  const nowMs = (deps?.nowFn || Date.now)();

  try {
    const targetUid = sanitizeUid(body.targetUid);
    if (!targetUid || targetUid === auth.uid) {
      throw new SocialError('INVALID_TARGET', 'Invalid target player.', 400);
    }
    const reason = sanitizeText(body.reason, 48) || 'abuse';
    const details = sanitizeText(body.details, 280);
    const reportId = sanitizeDocId(`rep_${auth.uid.slice(0, 20)}_${nowMs}`, 96);

    await db.setDoc(
      `playerReports/${reportId}`,
      {
        reportId,
        reporterUid: auth.uid,
        targetUid,
        reason,
        details,
        createdMs: nowMs,
        createdAt: new Date(nowMs),
      },
      { requireMissing: true, serverTimestampFields: ['createdAt'] },
    );

    sendJson(res, 200, { ok: true, reportId });
  } catch (err) {
    handleSocialFailure(res, err, 'REPORT_FAILED', deps);
  }
}

// ==================== 5. SEND PRIVATE DM + MUTUAL BUDDY STREAK & +1 BUDDY COIN/DAY ====================

export async function handleSendDm(
  req: ApiRequest,
  res: ApiResponse,
  deps?: SocialHandlerDeps,
): Promise<void> {
  const prep = await prepareSocialRequest(req, res, deps);
  if (!prep) return;
  const { auth, body, db } = prep;
  const nowMs = (deps?.nowFn || Date.now)();

  try {
    const toUid = sanitizeUid(body.toUid);
    if (!toUid || toUid === auth.uid) {
      throw new SocialError('INVALID_RECIPIENT', 'Invalid DM recipient.', 400);
    }
    const text = sanitizeText(body.text, 300);
    if (!text) {
      throw new SocialError('EMPTY_MESSAGE', 'Message text cannot be empty.', 400);
    }

    const clientMsgId = sanitizeDocId(body.clientMsgId, 80);
    const msgId = clientMsgId || sanitizeDocId(`m_${nowMs}_${crypto.randomBytes(4).toString('hex')}`, 96);
    const pairId = pairIdFor(auth.uid, toUid);
    const todayKey = karachiDayKey(nowMs);
    const adminMode = deps?.adminMode ?? isServiceAccountConfigured();

    checkDmBurstRateLimit(auth.uid, nowMs);

    const out = await db.runTransaction(async (tx) => {
      const [
        dupSnap,
        meSnap,
        toSnap,
        friendSnap,
        blockedByMeSnap,
        blockedByToSnap,
        streakSnap,
        threadSnap,
        senderClaimSnap,
        recipientClaimSnap,
        senderSaveSnap,
        senderWalletSnap,
      ] = await Promise.all([
        clientMsgId ? tx.get(`dms/${pairId}/messages/${msgId}`) : Promise.resolve({ exists: false }),
        tx.get(`players/${auth.uid}`),
        tx.get(`players/${toUid}`),
        tx.get(`friendships/${pairId}`),
        tx.get(`players/${auth.uid}/blocked/${toUid}`),
        tx.get(`players/${toUid}/blocked/${auth.uid}`),
        tx.get(`buddyStreaks/${pairId}`),
        tx.get(`dmThreads/${pairId}`),
        tx.get(`players/${auth.uid}/buddyCoinClaims/${todayKey}`),
        tx.get(`players/${toUid}/buddyCoinClaims/${todayKey}`),
        tx.get(`saves/${auth.uid}`),
        tx.get(`players/${auth.uid}/private/wallet`),
      ]);

      if (dupSnap.exists) {
        const walletBc = senderWalletSnap.exists ? capBuddyCoins(senderWalletSnap.data?.buddyCoins ?? 0) : undefined;
        const walletRev =
          senderWalletSnap.exists && Number.isFinite(Number(senderWalletSnap.data?.rev))
            ? Math.max(1, Math.floor(Number(senderWalletSnap.data?.rev)))
            : undefined;
        return {
          ok: true,
          deduped: true,
          id: msgId,
          pairId,
          streakMaintainedNow: false,
          buddyCoinAwardedToSender: false,
          ...(walletBc !== undefined ? { nextBuddyCoins: walletBc } : {}),
          ...(walletRev !== undefined ? { walletRev } : {}),
        };
      }

      if (!meSnap.exists || !toSnap.exists) {
        throw new SocialError('PLAYER_NOT_FOUND', 'Player profile not found.', 404);
      }
      if (!friendSnap.exists) {
        throw new SocialError('NOT_FRIENDS', 'You can only send direct messages to accepted friends.', 403);
      }
      if (blockedByMeSnap.exists || blockedByToSnap.exists) {
        throw new SocialError('USER_BLOCKED', 'Messages are disabled because one of you has blocked the other.', 403);
      }

      let recipientSaveSnap = { exists: false } as { exists: boolean; data?: Record<string, unknown> };
      let recipientWalletSnap = { exists: false } as { exists: boolean; data?: Record<string, unknown> };
      if (adminMode) {
        [recipientSaveSnap, recipientWalletSnap] = await Promise.all([
          tx.get(`saves/${toUid}`),
          tx.get(`players/${toUid}/private/wallet`),
        ]);
      }

      const me = profileSummary(auth.uid, meSnap.data);
      const existingStreak = streakSnap.exists && streakSnap.data
        ? (streakSnap.data as unknown as BuddyStreakInfo)
        : null;

      const evalRes = evaluateBuddyStreakOnDm({
        streak: existingStreak,
        senderUid: auth.uid,
        recipientUid: toUid,
        sentAtMs: nowMs,
        senderAlreadyClaimedBuddyCoinToday: senderClaimSnap.exists,
        recipientAlreadyClaimedBuddyCoinToday: recipientClaimSnap.exists,
      });

      const msgPayload = {
        from: auth.uid,
        fromName: me.username,
        fromCc: me.countryCode,
        fromAvatarUrl: me.avatarUrl,
        to: toUid,
        text,
        ...(clientMsgId ? { clientMsgId } : {}),
        readBy: { [auth.uid]: true },
        status: 'delivered',
        ms: nowMs,
        createdAt: new Date(nowMs),
      };

      tx.set(`dms/${pairId}/messages/${msgId}`, msgPayload, {
        requireMissing: true,
        serverTimestampFields: ['createdAt'],
      });

      const prevUnread = (threadSnap.data?.unreadBy && typeof threadSnap.data.unreadBy === 'object'
        ? (threadSnap.data.unreadBy as Record<string, unknown>)
        : {}) as Record<string, unknown>;
      const toPrevUnread = Math.max(0, Math.floor(Number(prevUnread[toUid]) || 0));
      const users = [auth.uid, toUid].sort() as [string, string];

      tx.set(
        `dmThreads/${pairId}`,
        {
          pairId,
          users,
          lastMessage: text.slice(0, 120),
          lastSenderUid: auth.uid,
          lastSenderName: me.username,
          lastMs: nowMs,
          unreadBy: {
            [auth.uid]: 0,
            [toUid]: Math.min(999, toPrevUnread + 1),
          },
          updatedAt: new Date(nowMs),
        },
        { serverTimestampFields: ['updatedAt'] },
      );

      tx.set(`buddyStreaks/${pairId}`, evalRes.nextStreak as unknown as Record<string, unknown>);

      // Recipient DM notification
      tx.set(
        `players/${toUid}/notifications/dm_${msgId}`,
        {
          type: 'dm',
          text: `${me.username}: ${text}`.slice(0, 200),
          read: false,
          from: auth.uid,
          fromName: me.username,
          fromCc: me.countryCode,
          fromAvatarUrl: me.avatarUrl,
          linkTab: 'rivals',
          linkSubTab: 'dm',
          linkUid: auth.uid,
          createdAt: new Date(nowMs),
        },
        { serverTimestampFields: ['createdAt'] },
      );

      // Award +1 Buddy Coin to sender if mutual streak completed today & sender hasn't claimed today
      let buddyCoinAwardedToSender = false;
      let nextSenderBuddyCoins = senderWalletSnap.exists
        ? capBuddyCoins(senderWalletSnap.data?.buddyCoins ?? 0)
        : 0;
      let nextSenderWalletRev =
        senderWalletSnap.exists && Number.isFinite(Number(senderWalletSnap.data?.rev))
          ? Math.max(1, Math.floor(Number(senderWalletSnap.data?.rev)))
          : undefined;

      if (evalRes.senderEligibleForCoin && senderWalletSnap.exists) {
        const prevSenderCoins = nextSenderBuddyCoins;
        nextSenderBuddyCoins = Math.min(1_000_000, Number((nextSenderBuddyCoins + 1).toFixed(1)));
        const prevRev = nextSenderWalletRev ?? 1;
        const nextRev = Math.min(1e9, prevRev + 1);
        tx.set(
          `players/${auth.uid}/buddyCoinClaims/${todayKey}`,
          {
            uid: auth.uid,
            dayKey: todayKey,
            pairId,
            amount: 1,
            claimedAt: new Date(nowMs),
          },
          { requireMissing: true, serverTimestampFields: ['claimedAt'] },
        );
        tx.update(
          `players/${auth.uid}/private/wallet`,
          {
            buddyCoins: nextSenderBuddyCoins,
            lastBuddyClaimDay: todayKey,
            rev: nextRev,
            t: new Date(nowMs),
          },
          { serverTimestampFields: ['t'] },
        );
        if (senderSaveSnap.exists) {
          tx.update(`saves/${auth.uid}`, { 'save.buddyCoins': nextSenderBuddyCoins });
        }
        tx.update(`players/${auth.uid}`, { buddyCoins: nextSenderBuddyCoins });
        recordBuddyCoinTxInTx({
          tx,
          uid: auth.uid,
          txId: `streak_${todayKey}_${auth.uid.slice(0, 12)}`,
          source: 'buddy_streak',
          sourceLabel: `Mutual Buddy Streak (${todayKey})`,
          targetId: pairId,
          previousBalance: prevSenderCoins,
          updatedBalance: nextSenderBuddyCoins,
          nowMs,
          meta: { dayKey: todayKey, pairId },
        });
        nextSenderWalletRev = nextRev;
        buddyCoinAwardedToSender = true;
      }

      // If mutual streak was completed right now, notify recipient of streak maintenance
      if (evalRes.streakMaintainedNow) {
        tx.set(
          `players/${toUid}/notifications/st_${pairId}_${todayKey}`,
          {
            type: evalRes.recipientEligibleForCoin ? 'buddy_coin_reward' : 'streak_maintained',
            text: evalRes.recipientEligibleForCoin
              ? `🔥 ${evalRes.nextStreak.streakCount}-day Buddy Streak with ${me.username}! +1 Buddy Coin ready!`
              : `🔥 ${evalRes.nextStreak.streakCount}-day Buddy Streak maintained with ${me.username}!`,
            read: false,
            from: auth.uid,
            fromName: me.username,
            fromCc: me.countryCode,
            fromAvatarUrl: me.avatarUrl,
            linkTab: 'rivals',
            linkSubTab: 'friends',
            linkUid: auth.uid,
            createdAt: new Date(nowMs),
          },
          { serverTimestampFields: ['createdAt'] },
        );

        // In Admin SDK mode, also immediately credit recipient if eligible today
        if (adminMode && evalRes.recipientEligibleForCoin && recipientWalletSnap.exists) {
          const prevRecCoins = capBuddyCoins(recipientWalletSnap.data?.buddyCoins ?? 0);
          const nextRecCoins = Math.min(1_000_000, Number((prevRecCoins + 1).toFixed(1)));
          const recRev = Math.max(1, Math.floor(Number(recipientWalletSnap.data?.rev) || 1));
          tx.set(
            `players/${toUid}/buddyCoinClaims/${todayKey}`,
            {
              uid: toUid,
              dayKey: todayKey,
              pairId,
              amount: 1,
              claimedAt: new Date(nowMs),
            },
            { requireMissing: true, serverTimestampFields: ['claimedAt'] },
          );
          tx.update(
            `players/${toUid}/private/wallet`,
            {
              buddyCoins: nextRecCoins,
              lastBuddyClaimDay: todayKey,
              rev: Math.min(1e9, recRev + 1),
              t: new Date(nowMs),
            },
            { serverTimestampFields: ['t'] },
          );
          if (recipientSaveSnap.exists) {
            tx.update(`saves/${toUid}`, { 'save.buddyCoins': nextRecCoins });
          }
          tx.update(`players/${toUid}`, { buddyCoins: nextRecCoins });
          recordBuddyCoinTxInTx({
            tx,
            uid: toUid,
            txId: `streak_${todayKey}_${toUid.slice(0, 12)}`,
            source: 'buddy_streak',
            sourceLabel: `Mutual Buddy Streak (${todayKey})`,
            targetId: pairId,
            previousBalance: prevRecCoins,
            updatedBalance: nextRecCoins,
            nowMs,
            meta: { dayKey: todayKey, pairId },
          });
        }
      }

      return {
        ok: true,
        id: msgId,
        pairId,
        ms: nowMs,
        streak: evalRes.nextStreak,
        streakMaintainedNow: evalRes.streakMaintainedNow,
        buddyCoinAwardedToSender,
        nextBuddyCoins: nextSenderBuddyCoins,
        ...(nextSenderWalletRev !== undefined ? { walletRev: nextSenderWalletRev } : {}),
      };
    });

    sendJson(res, 200, out);
  } catch (err) {
    handleSocialFailure(res, err, 'SEND_DM_FAILED', deps);
  }
}

// ==================== 6. MARK DM THREAD READ ====================

export async function handleMarkDmRead(
  req: ApiRequest,
  res: ApiResponse,
  deps?: SocialHandlerDeps,
): Promise<void> {
  const prep = await prepareSocialRequest(req, res, deps);
  if (!prep) return;
  const { auth, body, db } = prep;

  try {
    const targetUid = sanitizeUid(body.targetUid);
    if (!targetUid || targetUid === auth.uid) {
      throw new SocialError('INVALID_TARGET', 'Invalid conversation peer.', 400);
    }
    const pairId = pairIdFor(auth.uid, targetUid);
    const snap = await db.getDoc(`dmThreads/${pairId}`);
    if (snap.exists && snap.data) {
      const users = Array.isArray(snap.data.users) ? snap.data.users : [];
      if (!users.includes(auth.uid)) {
        throw new SocialError('FORBIDDEN', 'Only thread participants can mark messages as read.', 403);
      }
      await db.updateDoc(`dmThreads/${pairId}`, { [`unreadBy.${auth.uid}`]: 0 });
    }
    sendJson(res, 200, { ok: true, pairId });
  } catch (err) {
    handleSocialFailure(res, err, 'MARK_DM_READ_FAILED', deps);
  }
}

// ==================== 7. SETTLE EARNED DAILY BUDDY COIN & CHECK STREAK STATUS ====================

export async function handleCheckStreaks(
  req: ApiRequest,
  res: ApiResponse,
  deps?: SocialHandlerDeps,
): Promise<void> {
  const prep = await prepareSocialRequest(req, res, deps);
  if (!prep) return;
  const { auth, body, db } = prep;
  const nowMs = (deps?.nowFn || Date.now)();

  try {
    const todayKey = karachiDayKey(nowMs);
    const friendUidsRaw = Array.isArray(body.friendUids) ? body.friendUids : [];
    const candidatePairIds = new Set<string>();

    for (const rawUid of friendUidsRaw.slice(0, 60)) {
      const fUid = sanitizeUid(rawUid);
      if (fUid && fUid !== auth.uid) {
        candidatePairIds.add(pairIdFor(auth.uid, fUid));
      }
    }

    if (candidatePairIds.size === 0 && db.queryArrayContains) {
      const rows = await db
        .queryArrayContains('buddyStreaks', 'users', auth.uid, 80)
        .catch(() => []);
      for (const r of rows) {
        if (r.id) candidatePairIds.add(r.id);
      }
    }

    const out = await db.runTransaction(async (tx) => {
      const [claimSnap, walletSnap, saveSnap, playerSnap] = await Promise.all([
        tx.get(`players/${auth.uid}/buddyCoinClaims/${todayKey}`),
        tx.get(`players/${auth.uid}/private/wallet`),
        tx.get(`saves/${auth.uid}`),
        tx.get(`players/${auth.uid}`),
      ]);

      const pairList = Array.from(candidatePairIds).slice(0, 50);
      const streakSnaps = await Promise.all(pairList.map((pid) => tx.get(`buddyStreaks/${pid}`)));
      const friendSnaps = await Promise.all(pairList.map((pid) => tx.get(`friendships/${pid}`)));

      let eligiblePairId = '';
      let streakAtRiskCount = 0;
      const summaries: Array<{
        pairId: string;
        streakCount: number;
        completedToday: boolean;
        atRisk: boolean;
      }> = [];

      for (let i = 0; i < pairList.length; i++) {
        const pid = pairList[i];
        const fSnap = friendSnaps[i];
        const sSnap = streakSnaps[i];
        if (!fSnap.exists || !sSnap.exists || !sSnap.data) continue;
        const streak = sSnap.data as unknown as BuddyStreakInfo;
        const users: string[] = Array.isArray(streak.users) ? streak.users : [];
        if (!users.includes(auth.uid)) continue;

        const completedToday = streak.lastCompletedDay === todayKey;
        const atRisk = isBuddyStreakAtRisk(streak, nowMs);
        if (atRisk) streakAtRiskCount += 1;
        if (completedToday && !eligiblePairId) {
          eligiblePairId = pid;
        }
        summaries.push({
          pairId: pid,
          streakCount: getEffectiveBuddyStreakCount(streak, nowMs),
          completedToday,
          atRisk,
        });
      }

      let buddyCoins = walletSnap.exists ? capBuddyCoins(walletSnap.data?.buddyCoins ?? 0) : 0;
      let walletRev =
        walletSnap.exists && Number.isFinite(Number(walletSnap.data?.rev))
          ? Math.max(1, Math.floor(Number(walletSnap.data?.rev)))
          : undefined;
      let awardedToday = false;

      if (eligiblePairId && !claimSnap.exists && walletSnap.exists) {
        const prevBc = buddyCoins;
        buddyCoins = Math.min(1_000_000, Number((buddyCoins + 1).toFixed(1)));
        const prevRev = walletRev ?? 1;
        const nextRev = Math.min(1e9, prevRev + 1);
        tx.set(
          `players/${auth.uid}/buddyCoinClaims/${todayKey}`,
          {
            uid: auth.uid,
            dayKey: todayKey,
            pairId: eligiblePairId,
            amount: 1,
            claimedAt: new Date(nowMs),
          },
          { requireMissing: true, serverTimestampFields: ['claimedAt'] },
        );
        tx.update(
          `players/${auth.uid}/private/wallet`,
          {
            buddyCoins,
            lastBuddyClaimDay: todayKey,
            rev: nextRev,
            t: new Date(nowMs),
          },
          { serverTimestampFields: ['t'] },
        );
        if (saveSnap.exists) {
          tx.update(`saves/${auth.uid}`, { 'save.buddyCoins': buddyCoins });
        }
        if (playerSnap.exists) {
          tx.update(`players/${auth.uid}`, { buddyCoins });
        }
        recordBuddyCoinTxInTx({
          tx,
          uid: auth.uid,
          txId: `streak_${todayKey}_${auth.uid.slice(0, 12)}`,
          source: 'buddy_streak',
          sourceLabel: `Mutual Buddy Streak (${todayKey})`,
          targetId: eligiblePairId,
          previousBalance: prevBc,
          updatedBalance: buddyCoins,
          nowMs,
          meta: { dayKey: todayKey, pairId: eligiblePairId },
        });
        walletRev = nextRev;
        awardedToday = true;
      }

      return {
        ok: true,
        todayKey,
        buddyCoins,
        awardedToday,
        alreadyClaimedToday: claimSnap.exists || awardedToday,
        eligiblePairId,
        streakAtRiskCount,
        streaks: summaries,
        ...(walletRev !== undefined ? { walletRev } : {}),
      };
    });

    sendJson(res, 200, out);
  } catch (err) {
    handleSocialFailure(res, err, 'CHECK_STREAKS_FAILED', deps);
  }
}
