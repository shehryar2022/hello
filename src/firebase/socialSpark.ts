import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  startAfter,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  emptyBuddyStreak,
  evaluateBuddyStreakOnDm,
  karachiDayKey,
  pairIdFor,
} from '../game/buddyStreak';
import type { BuddyStreakInfo, DmMessageExtended, PlayerProfile } from '../game/types';
import { isAcceptableAvatarUrl } from '../services/avatarService';
import { auth, db, formatFirebaseError } from './config';

export type SparkSocialActionResult<T extends Record<string, unknown> = Record<string, unknown>> =
  | ({ usedServer: true; rejected?: false } & T)
  | { usedServer: true; rejected: true; error: string };

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

function isValidId(id: unknown): id is string {
  return typeof id === 'string' && VALID_ID_RE.test(id);
}

function clampCountryCode(raw: unknown): string {
  const s = String(raw || 'PK').trim().toUpperCase().replace(/[^A-Z]/g, '');
  return s.length >= 2 && s.length <= 3 ? s : 'PK';
}

function clampDisplayName(raw: unknown, fallback = 'Player'): string {
  const clean = String(raw || '').trim().slice(0, 16);
  return clean || fallback;
}

function exactRuleSenderName(raw: unknown): string {
  if (typeof raw === 'string' && /^[A-Za-z0-9_]{3,16}$/.test(raw)) {
    return raw;
  }
  return clampDisplayName(raw);
}

function sanitizeAvatarForRule(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || !trimmed.startsWith('https://') || trimmed.length > 1024) return '';
  return isAcceptableAvatarUrl(trimmed) ? trimmed : '';
}

function clampBuddyCoins(val: unknown): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(1_000_000, Math.round(n * 10) / 10);
}

function timestampToMsLocal(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'number') return Number.isFinite(ts) ? ts : 0;
  if (typeof (ts as { toMillis?: () => number }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  const sec = Number((ts as { seconds?: number }).seconds);
  return Number.isFinite(sec) ? sec * 1000 : 0;
}

function isPermDeniedErr(err: unknown): boolean {
  const code = String((err as { code?: string })?.code || '');
  const msg = err instanceof Error ? err.message : String(err || '');
  return /permission-denied|Missing or insufficient permissions/i.test(`${code} ${msg}`);
}

export async function sendFriendRequestSpark(params: {
  action: 'send' | 'accept' | 'reject' | 'cancel';
  targetUid?: string;
  requestId?: string;
  serverOffsetMs?: number;
}): Promise<
  SparkSocialActionResult<{
    status?: string;
    pairId?: string;
    autoAccepted?: boolean;
  }>
> {
  const me = auth?.currentUser?.uid;
  if (!me || !db) {
    return { usedServer: true, rejected: true, error: 'Please sign in first.' };
  }

  const nowMs = Date.now() + (params.serverOffsetMs || 0);

  try {
    if (params.action === 'send') {
      const targetUid = String(params.targetUid || '').trim();
      if (!isValidId(targetUid) || targetUid === me) {
        return { usedServer: true, rejected: true, error: 'Invalid target player.' };
      }

      const pairId = pairIdFor(me, targetUid);
      const users = [me, targetUid].sort();
      const deterministicReqId = `${me}_${targetUid}`;
      const reverseReqId = `${targetUid}_${me}`;

      const [
        meSnap,
        toSnap,
        friendshipSnap,
        blockedByMeSnap,
        reverseSnap,
        ownReqSnap,
        incomingListSnap,
        existingStreakSnap,
      ] = await Promise.all([
        getDoc(doc(db, 'players', me)),
        getDoc(doc(db, 'players', targetUid)),
        getDoc(doc(db, 'friendships', pairId)),
        getDoc(doc(db, 'players', me, 'blocked', targetUid)),
        getDoc(doc(db, 'friendRequests', reverseReqId)).catch(() => null),
        getDoc(doc(db, 'friendRequests', deterministicReqId)).catch(() => null),
        getDocs(
          query(
            collection(db, 'friendRequests'),
            where('participants', 'array-contains', me),
            limit(50),
          ),
        ).catch(() => null),
        getDoc(doc(db, 'buddyStreaks', pairId)).catch(() => null),
      ]);

      if (!meSnap.exists() || !toSnap.exists()) {
        return { usedServer: true, rejected: true, error: 'Player profile not found.' };
      }
      if (blockedByMeSnap.exists()) {
        return { usedServer: true, rejected: true, error: 'Unblock this player before sending a friend request.' };
      }
      if (friendshipSnap.exists()) {
        return { usedServer: true, status: 'already_friends', pairId };
      }

      const meData = meSnap.data();
      const toData = toSnap.data();
      const meName = exactRuleSenderName(meData.username);
      const toName = clampDisplayName(toData.username);
      const meCc = clampCountryCode(meData.countryCode);
      const toCc = clampCountryCode(toData.countryCode);
      const meAv = sanitizeAvatarForRule(meData.avatarUrl);
      const toAv = sanitizeAvatarForRule(toData.avatarUrl);

      // Detect any pending reverse request from targetUid -> me (deterministic or legacy auto-ID)
      let pendingReverseRef =
        reverseSnap && reverseSnap.exists() && reverseSnap.data()?.status === 'pending'
          ? reverseSnap.ref
          : null;
      if (!pendingReverseRef && incomingListSnap) {
        const hit = incomingListSnap.docs.find((d) => {
          const x = d.data();
          return x.fromUid === targetUid && x.toUid === me && x.status === 'pending';
        });
        if (hit) pendingReverseRef = hit.ref;
      }

      if (pendingReverseRef) {
        const batch = writeBatch(db);
        batch.update(pendingReverseRef, {
          status: 'accepted',
          updatedMs: nowMs,
        });
        batch.set(doc(db, 'friendships', pairId), {
          pairId,
          users,
          profiles: {
            [me]: { username: meName, countryCode: meCc, avatarUrl: meAv },
            [targetUid]: { username: toName, countryCode: toCc, avatarUrl: toAv },
          },
          createdMs: nowMs,
          createdAt: serverTimestamp(),
        });
        if (!existingStreakSnap || !existingStreakSnap.exists()) {
          batch.set(doc(db, 'buddyStreaks', pairId), {
            pairId,
            users,
            streakCount: 0,
            lastCompletedDay: '',
            dayActivityDay: karachiDayKey(nowMs),
            sentTodayByUser: {},
            updatedMs: nowMs,
          });
        }
        batch.set(doc(collection(db, 'players', targetUid, 'notifications')), {
          type: 'friend_accepted',
          text: `${meName} accepted your friend request!`,
          read: false,
          from: me,
          fromName: meName,
          fromCc: meCc,
          ...(meAv ? { fromAvatarUrl: meAv } : {}),
          linkTab: 'rivals',
          linkSubTab: 'friends',
          linkUid: me,
          createdAt: serverTimestamp(),
        });
        await batch.commit();
        return { usedServer: true, status: 'accepted', pairId, autoAccepted: true };
      }

      if (ownReqSnap && ownReqSnap.exists() && ownReqSnap.data()?.status === 'pending') {
        return { usedServer: true, status: 'pending', pairId };
      }
      if (incomingListSnap) {
        const alreadyOut = incomingListSnap.docs.find((d) => {
          const x = d.data();
          return x.fromUid === me && x.toUid === targetUid && x.status === 'pending';
        });
        if (alreadyOut) {
          return { usedServer: true, status: 'pending', pairId };
        }
      }

      const batch = writeBatch(db);
      const reqRef = doc(db, 'friendRequests', deterministicReqId);
      if (ownReqSnap && ownReqSnap.exists()) {
        batch.update(reqRef, {
          fromUid: me,
          toUid: targetUid,
          fromName: meName,
          fromCc: meCc,
          fromAvatarUrl: meAv,
          toName,
          toCc,
          toAvatarUrl: toAv,
          status: 'pending',
          updatedMs: nowMs,
        });
      } else {
        batch.set(reqRef, {
          fromUid: me,
          toUid: targetUid,
          fromName: meName,
          fromCc: meCc,
          fromAvatarUrl: meAv,
          toName,
          toCc,
          toAvatarUrl: toAv,
          participants: [me, targetUid],
          status: 'pending',
          createdMs: nowMs,
          updatedMs: nowMs,
        });
      }
      batch.set(doc(collection(db, 'players', targetUid, 'notifications')), {
        type: 'friend_request',
        text: `${meName} sent you a friend request.`,
        read: false,
        from: me,
        fromName: meName,
        fromCc: meCc,
        ...(meAv ? { fromAvatarUrl: meAv } : {}),
        linkTab: 'rivals',
        linkSubTab: 'friends',
        linkUid: me,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      return { usedServer: true, status: 'pending', pairId };
    }

    // accept / reject / cancel
    const reqId = String(params.requestId || '').trim();
    if (!isValidId(reqId)) {
      return { usedServer: true, rejected: true, error: 'Friend request ID is missing.' };
    }
    const reqRef = doc(db, 'friendRequests', reqId);
    const reqSnap = await getDoc(reqRef);
    if (!reqSnap.exists()) {
      return { usedServer: true, rejected: true, error: 'Friend request was not found.' };
    }
    const reqData = reqSnap.data();
    const fromUid = String(reqData.fromUid || '');
    const toUid = String(reqData.toUid || '');

    if (reqData.status !== 'pending') {
      return { usedServer: true, status: String(reqData.status || 'resolved') };
    }

    if (params.action === 'cancel') {
      if (fromUid !== me) {
        return { usedServer: true, rejected: true, error: 'Only the sender can cancel this request.' };
      }
      await updateDoc(reqRef, { status: 'cancelled', updatedMs: nowMs });
      return { usedServer: true, status: 'cancelled' };
    }

    if (toUid !== me) {
      return { usedServer: true, rejected: true, error: 'Only the recipient can respond to this request.' };
    }

    if (params.action === 'reject') {
      await updateDoc(reqRef, { status: 'rejected', updatedMs: nowMs });
      return { usedServer: true, status: 'rejected' };
    }

    // Accept request atomically with friendship + buddyStreak + notification
    const [meSnap, fromSnap, blockedSnap] = await Promise.all([
      getDoc(doc(db, 'players', me)),
      getDoc(doc(db, 'players', fromUid)),
      getDoc(doc(db, 'players', me, 'blocked', fromUid)),
    ]);
    if (blockedSnap.exists()) {
      return { usedServer: true, rejected: true, error: 'Unblock this player before accepting.' };
    }
    if (!meSnap.exists() || !fromSnap.exists()) {
      return { usedServer: true, rejected: true, error: 'Player profile not found.' };
    }

    const meData = meSnap.data();
    const fromData = fromSnap.data();
    const meName = exactRuleSenderName(meData.username);
    const fromName = clampDisplayName(fromData.username);
    const meCc = clampCountryCode(meData.countryCode);
    const fromCc = clampCountryCode(fromData.countryCode);
    const meAv = sanitizeAvatarForRule(meData.avatarUrl);
    const fromAv = sanitizeAvatarForRule(fromData.avatarUrl);
    const pairId = pairIdFor(me, fromUid);
    const users = [me, fromUid].sort();
    const streakRef = doc(db, 'buddyStreaks', pairId);
    const existingStreak = await getDoc(streakRef).catch(() => null);

    const batch = writeBatch(db);
    batch.update(reqRef, { status: 'accepted', updatedMs: nowMs });
    batch.set(doc(db, 'friendships', pairId), {
      pairId,
      users,
      profiles: {
        [me]: { username: meName, countryCode: meCc, avatarUrl: meAv },
        [fromUid]: { username: fromName, countryCode: fromCc, avatarUrl: fromAv },
      },
      createdMs: nowMs,
      createdAt: serverTimestamp(),
    });
    if (!existingStreak || !existingStreak.exists()) {
      batch.set(streakRef, {
        pairId,
        users,
        streakCount: 0,
        lastCompletedDay: '',
        dayActivityDay: karachiDayKey(nowMs),
        sentTodayByUser: {},
        updatedMs: nowMs,
      });
    }
    batch.set(doc(collection(db, 'players', fromUid, 'notifications')), {
      type: 'friend_accepted',
      text: `${meName} accepted your friend request!`,
      read: false,
      from: me,
      fromName: meName,
      fromCc: meCc,
      ...(meAv ? { fromAvatarUrl: meAv } : {}),
      linkTab: 'rivals',
      linkSubTab: 'friends',
      linkUid: me,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return { usedServer: true, status: 'accepted', pairId };
  } catch (err) {
    if (isPermDeniedErr(err)) {
      return {
        usedServer: true,
        rejected: true,
        error: 'Action blocked by privacy or block settings.',
      };
    }
    return { usedServer: true, rejected: true, error: formatFirebaseError(err) };
  }
}

export async function removeFriendSpark(
  targetUid: string,
): Promise<SparkSocialActionResult<{ removed?: boolean; pairId?: string }>> {
  const me = auth?.currentUser?.uid;
  if (!me || !db) {
    return { usedServer: true, rejected: true, error: 'Please sign in first.' };
  }
  const cleanTarget = String(targetUid || '').trim();
  if (!isValidId(cleanTarget) || cleanTarget === me) {
    return { usedServer: true, rejected: true, error: 'Invalid player ID.' };
  }
  const pairId = pairIdFor(me, cleanTarget);
  try {
    await deleteDoc(doc(db, 'friendships', pairId));
    return { usedServer: true, removed: true, pairId };
  } catch (err) {
    return { usedServer: true, rejected: true, error: formatFirebaseError(err) };
  }
}

export async function blockPlayerSpark(
  targetUid: string,
  action: 'block' | 'unblock' = 'block',
  serverOffsetMs = 0,
): Promise<SparkSocialActionResult<{ action?: string; targetUid?: string }>> {
  const me = auth?.currentUser?.uid;
  if (!me || !db) {
    return { usedServer: true, rejected: true, error: 'Please sign in first.' };
  }
  const cleanTarget = String(targetUid || '').trim();
  if (!isValidId(cleanTarget) || cleanTarget === me) {
    return { usedServer: true, rejected: true, error: 'Invalid player ID.' };
  }

  const blockRef = doc(db, 'players', me, 'blocked', cleanTarget);
  const nowMs = Date.now() + serverOffsetMs;
  try {
    if (action === 'unblock') {
      await deleteDoc(blockRef);
      return { usedServer: true, action: 'unblock', targetUid: cleanTarget };
    }

    const pairId = pairIdFor(me, cleanTarget);
    const frRef = doc(db, 'friendships', pairId);
    const outReqRef = doc(db, 'friendRequests', `${me}_${cleanTarget}`);
    const inReqRef = doc(db, 'friendRequests', `${cleanTarget}_${me}`);
    const [frSnap, outReqSnap, inReqSnap] = await Promise.all([
      getDoc(frRef).catch(() => null),
      getDoc(outReqRef).catch(() => null),
      getDoc(inReqRef).catch(() => null),
    ]);
    const batch = writeBatch(db);
    batch.set(blockRef, {
      uid: me,
      targetUid: cleanTarget,
      createdMs: nowMs,
      createdAt: serverTimestamp(),
    });
    if (frSnap && frSnap.exists()) {
      batch.delete(frRef);
    }
    if (outReqSnap && outReqSnap.exists() && outReqSnap.data()?.status === 'pending') {
      batch.update(outReqRef, { status: 'cancelled', updatedMs: nowMs });
    }
    if (inReqSnap && inReqSnap.exists() && inReqSnap.data()?.status === 'pending') {
      batch.update(inReqRef, { status: 'rejected', updatedMs: nowMs });
    }
    await batch.commit();
    return { usedServer: true, action: 'block', targetUid: cleanTarget };
  } catch (err) {
    return { usedServer: true, rejected: true, error: formatFirebaseError(err) };
  }
}

export async function reportPlayerSpark(params: {
  targetUid: string;
  reason: string;
  details?: string;
  serverOffsetMs?: number;
}): Promise<SparkSocialActionResult<{ reportId?: string }>> {
  const me = auth?.currentUser?.uid;
  if (!me || !db) {
    return { usedServer: true, rejected: true, error: 'Please sign in first.' };
  }
  const cleanTarget = String(params.targetUid || '').trim();
  if (!isValidId(cleanTarget) || cleanTarget === me) {
    return { usedServer: true, rejected: true, error: 'Invalid target player.' };
  }
  const reason = String(params.reason || '').trim().slice(0, 48);
  if (!reason) {
    return { usedServer: true, rejected: true, error: 'Please select a report reason.' };
  }
  const details = String(params.details || '').trim().slice(0, 280);
  const nowMs = Date.now() + (params.serverOffsetMs || 0);
  const reportRef = doc(collection(db, 'playerReports'));
  try {
    await setDoc(reportRef, {
      reportId: reportRef.id,
      reporterUid: me,
      targetUid: cleanTarget,
      reason,
      ...(details ? { details } : {}),
      createdMs: nowMs,
      createdAt: serverTimestamp(),
    });
    return { usedServer: true, reportId: reportRef.id };
  } catch (err) {
    return { usedServer: true, rejected: true, error: formatFirebaseError(err) };
  }
}

export async function sendDirectMessageSpark(params: {
  toUid: string;
  text: string;
  clientMsgId?: string;
  serverOffsetMs?: number;
}): Promise<
  SparkSocialActionResult<{
    id?: string;
    pairId?: string;
    ms?: number;
    deduped?: boolean;
    streak?: BuddyStreakInfo;
    streakMaintainedNow?: boolean;
    buddyCoinAwardedToSender?: boolean;
    nextBuddyCoins?: number;
    walletRev?: number;
  }>
> {
  const me = auth?.currentUser?.uid;
  if (!me || !db) {
    return { usedServer: true, rejected: true, error: 'Please sign in first.' };
  }
  const toUid = String(params.toUid || '').trim();
  if (!isValidId(toUid) || toUid === me) {
    return { usedServer: true, rejected: true, error: 'Invalid DM recipient.' };
  }
  const cleanText = String(params.text || '').trim().slice(0, 300);
  if (!cleanText || !/\S/.test(cleanText)) {
    return { usedServer: true, rejected: true, error: 'Message cannot be empty.' };
  }
  const clientMsgId = isValidId(params.clientMsgId)
    ? params.clientMsgId
    : `m_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const nowMs = Date.now() + (params.serverOffsetMs || 0);
  const todayKey = karachiDayKey(nowMs);
  const pairId = pairIdFor(me, toUid);
  const usersSorted = [me, toUid].sort() as [string, string];

  const meRef = doc(db, 'players', me);
  const toRef = doc(db, 'players', toUid);
  const frRef = doc(db, 'friendships', pairId);
  const blockedRef = doc(db, 'players', me, 'blocked', toUid);
  const streakRef = doc(db, 'buddyStreaks', pairId);
  const threadRef = doc(db, 'dmThreads', pairId);
  const walletRef = doc(db, 'players', me, 'private', 'wallet');
  const claimRef = doc(db, 'players', me, 'buddyCoinClaims', todayKey);
  const msgRef = doc(db, 'dms', pairId, 'messages', clientMsgId);

  let outResult: {
    id: string;
    pairId: string;
    ms: number;
    deduped?: boolean;
    streak?: BuddyStreakInfo;
    streakMaintainedNow: boolean;
    buddyCoinAwardedToSender: boolean;
    nextBuddyCoins?: number;
    walletRev?: number;
  } | null = null;

  try {
    await runTransaction(db, async (tx) => {
      const [
        dupSnap,
        meSnap,
        toSnap,
        frSnap,
        blockedSnap,
        streakSnap,
        threadSnap,
        walletSnap,
        claimSnap,
      ] = await Promise.all([
        tx.get(msgRef),
        tx.get(meRef),
        tx.get(toRef),
        tx.get(frRef),
        tx.get(blockedRef),
        tx.get(streakRef),
        tx.get(threadRef),
        tx.get(walletRef),
        tx.get(claimRef),
      ]);

      if (dupSnap.exists()) {
        const wd = walletSnap.exists() ? walletSnap.data() : null;
        outResult = {
          id: clientMsgId,
          pairId,
          ms: Number(dupSnap.data()?.ms) || nowMs,
          deduped: true,
          streakMaintainedNow: false,
          buddyCoinAwardedToSender: false,
          ...(wd ? { nextBuddyCoins: clampBuddyCoins(wd.buddyCoins) } : {}),
          ...(wd && Number.isFinite(Number(wd.rev)) ? { walletRev: Math.max(1, Math.floor(Number(wd.rev))) } : {}),
        };
        return;
      }

      if (!meSnap.exists() || !toSnap.exists()) {
        throw new Error('NOT_FOUND:Player profile not found.');
      }
      if (blockedSnap.exists()) {
        throw new Error('BLOCKED:Unblock this player to send messages.');
      }
      if (!frSnap.exists()) {
        throw new Error('NOT_FRIENDS:Private direct messages are friends-only.');
      }

      const meData = meSnap.data();
      const meName = exactRuleSenderName(meData.username);
      const meCc = clampCountryCode(meData.countryCode);
      const meAv = sanitizeAvatarForRule(meData.avatarUrl);

      const curStreak: BuddyStreakInfo = streakSnap.exists()
        ? {
            pairId,
            users: usersSorted,
            streakCount: Math.max(0, Math.floor(Number(streakSnap.data()?.streakCount) || 0)),
            lastCompletedDay: String(streakSnap.data()?.lastCompletedDay || ''),
            dayActivityDay: String(streakSnap.data()?.dayActivityDay || ''),
            sentTodayByUser: (streakSnap.data()?.sentTodayByUser || {}) as Record<string, boolean>,
            updatedMs: Number(streakSnap.data()?.updatedMs) || 0,
          }
        : emptyBuddyStreak(me, toUid, nowMs);

      const evalRes = evaluateBuddyStreakOnDm({
        streak: curStreak,
        senderUid: me,
        recipientUid: toUid,
        sentAtMs: nowMs,
        senderAlreadyClaimedBuddyCoinToday: claimSnap.exists(),
      });
      const nextStreak = evalRes.nextStreak;
      const streakCompletedToday = evalRes.completedToday;

      const prevUnread = threadSnap.exists()
        ? Math.max(0, Math.floor(Number(threadSnap.data()?.unreadBy?.[toUid]) || 0))
        : 0;

      // 1. Write DM message (rules also enforce reciprocal block guard here!)
      tx.set(msgRef, {
        from: me,
        fromName: meName,
        fromCc: meCc,
        fromAvatarUrl: meAv,
        to: toUid,
        text: cleanText,
        clientMsgId,
        readBy: { [me]: true },
        status: 'sent',
        ms: nowMs,
        createdAt: serverTimestamp(),
      });

      // 2. Update thread summary & unread counters
      tx.set(threadRef, {
        pairId,
        users: usersSorted,
        lastMessage: cleanText.slice(0, 140),
        lastSenderUid: me,
        lastSenderName: meName,
        lastMs: nowMs,
        unreadBy: {
          [me]: 0,
          [toUid]: Math.min(999, prevUnread + 1),
        },
        updatedAt: serverTimestamp(),
      });

      // 3. Update buddy streak cleanly
      tx.set(streakRef, {
        pairId,
        users: usersSorted,
        streakCount: nextStreak.streakCount,
        lastCompletedDay: nextStreak.lastCompletedDay,
        dayActivityDay: nextStreak.dayActivityDay,
        sentTodayByUser: nextStreak.sentTodayByUser,
        updatedMs: nowMs,
      });

      // 4. Atomic +1 Buddy Coin reward if mutual streak completed today & sender hasn't claimed todayKey
      let buddyCoinAwardedToSender = false;
      let nextBuddyCoins = walletSnap.exists() ? clampBuddyCoins(walletSnap.data()?.buddyCoins) : undefined;
      let nextWalletRev =
        walletSnap.exists() && Number.isFinite(Number(walletSnap.data()?.rev))
          ? Math.max(1, Math.floor(Number(walletSnap.data()?.rev)))
          : undefined;
      if (streakCompletedToday && !claimSnap.exists() && walletSnap.exists()) {
        const wd = walletSnap.data();
        const prevBc = clampBuddyCoins(wd.buddyCoins);
        const nextBc = Math.min(1_000_000, Math.round((prevBc + 1) * 10) / 10);
        const prevRev = nextWalletRev ?? 1;
        const revAfter = Math.min(1e9, prevRev + 1);
        tx.set(claimRef, {
          uid: me,
          dayKey: todayKey,
          pairId,
          amount: 1,
          claimedAt: serverTimestamp(),
        });
        tx.set(walletRef, {
          cash: Number(wd.cash) || 0,
          gems: Number(wd.gems) || 0,
          buddyCoins: nextBc,
          lastBuddyClaimDay: todayKey,
          stk: wd.stk && typeof wd.stk === 'object' ? wd.stk : {},
          rev: revAfter,
          sid: typeof wd.sid === 'string' && wd.sid ? wd.sid : 'dm',
          t: serverTimestamp(),
        });
        buddyCoinAwardedToSender = true;
        nextBuddyCoins = nextBc;
        nextWalletRev = revAfter;
      }

      // 5. Recipient DM notification (for top-center NEW MESSAGE! popup + inbox)
      tx.set(doc(collection(db, 'players', toUid, 'notifications')), {
        type: 'dm',
        text: cleanText.slice(0, 180),
        read: false,
        from: me,
        fromName: meName,
        fromCc: meCc,
        ...(meAv ? { fromAvatarUrl: meAv } : {}),
        linkTab: 'rivals',
        linkSubTab: 'dm',
        linkUid: me,
        createdAt: serverTimestamp(),
      });

      if (evalRes.streakMaintainedNow) {
        tx.set(doc(collection(db, 'players', toUid, 'notifications')), {
          type: 'streak_maintained',
          text: `${meName} completed your ${nextStreak.streakCount}-day Buddy Streak!`,
          read: false,
          from: me,
          fromName: meName,
          fromCc: meCc,
          ...(meAv ? { fromAvatarUrl: meAv } : {}),
          linkTab: 'rivals',
          linkSubTab: 'friends',
          linkUid: me,
          createdAt: serverTimestamp(),
        });
      }

      outResult = {
        id: clientMsgId,
        pairId,
        ms: nowMs,
        streak: nextStreak,
        streakMaintainedNow: evalRes.streakMaintainedNow,
        buddyCoinAwardedToSender,
        nextBuddyCoins,
        walletRev: nextWalletRev,
      };
    });

    return {
      usedServer: true,
      ...(outResult || { id: clientMsgId, pairId, ms: nowMs }),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.startsWith('NOT_FOUND:') || msg.startsWith('BLOCKED:') || msg.startsWith('NOT_FRIENDS:')) {
      return { usedServer: true, rejected: true, error: msg.split(':').slice(1).join(':') };
    }
    if (isPermDeniedErr(err)) {
      return {
        usedServer: true,
        rejected: true,
        error: 'Unable to deliver message (friends-only or blocked).',
      };
    }
    return { usedServer: true, rejected: true, error: formatFirebaseError(err) };
  }
}

export async function markDmThreadReadSpark(
  targetUid: string,
  loadedUnreadMsgs: Array<{ id: string; from: string; readBy?: Record<string, boolean>; status?: string }> = [],
): Promise<SparkSocialActionResult<{ pairId?: string }>> {
  const me = auth?.currentUser?.uid;
  if (!me || !db) {
    return { usedServer: true, rejected: true, error: 'Please sign in first.' };
  }
  const cleanTarget = String(targetUid || '').trim();
  if (!isValidId(cleanTarget) || cleanTarget === me) {
    return { usedServer: true, rejected: true, error: 'Invalid player ID.' };
  }
  const pairId = pairIdFor(me, cleanTarget);
  const threadRef = doc(db, 'dmThreads', pairId);

  try {
    const threadSnap = await getDoc(threadRef).catch(() => null);
    const batch = writeBatch(db);
    let hasWrites = false;

    if (threadSnap && threadSnap.exists()) {
      const td = threadSnap.data();
      const prevUnread = Math.max(0, Math.floor(Number(td.unreadBy?.[me]) || 0));
      if (prevUnread > 0) {
        const nextUnreadBy = {
          ...(td.unreadBy && typeof td.unreadBy === 'object' ? td.unreadBy : {}),
          [me]: 0,
        };
        batch.update(threadRef, { unreadBy: nextUnreadBy });
        hasWrites = true;
      }
    }

    // Mark up to 15 unread peer messages as read so sender sees live read receipts
    const peerUnread = loadedUnreadMsgs
      .filter((m) => m.from && m.from !== me && !m.readBy?.[me] && m.status !== 'read')
      .slice(-15);
    for (const m of peerUnread) {
      batch.update(doc(db, 'dms', pairId, 'messages', m.id), {
        readBy: { ...(m.readBy || {}), [me]: true },
        status: 'read',
      });
      hasWrites = true;
    }

    if (hasWrites) {
      await batch.commit();
    }
    return { usedServer: true, pairId };
  } catch (err) {
    return { usedServer: true, rejected: true, error: formatFirebaseError(err) };
  }
}

export async function checkBuddyStreaksSpark(params: {
  friendUids?: string[];
  sid?: string;
  serverOffsetMs?: number;
} = {}): Promise<
  SparkSocialActionResult<{
    todayKey?: string;
    buddyCoins?: number;
    walletRev?: number;
    awardedToday?: boolean;
    alreadyClaimedToday?: boolean;
    eligiblePairId?: string;
  }>
> {
  const me = auth?.currentUser?.uid;
  if (!me || !db) {
    return { usedServer: true, rejected: true, error: 'Please sign in first.' };
  }

  const nowMs = Date.now() + (params.serverOffsetMs || 0);
  const todayKey = karachiDayKey(nowMs);
  const claimRef = doc(db, 'players', me, 'buddyCoinClaims', todayKey);
  const walletRef = doc(db, 'players', me, 'private', 'wallet');

  try {
    const claimSnap = await getDoc(claimRef);
    if (claimSnap.exists()) {
      const wSnap = await getDoc(walletRef);
      const wRev =
        wSnap.exists() && Number.isFinite(Number(wSnap.data()?.rev))
          ? Math.max(1, Math.floor(Number(wSnap.data()?.rev)))
          : undefined;
      return {
        usedServer: true,
        todayKey,
        alreadyClaimedToday: true,
        awardedToday: false,
        buddyCoins: wSnap.exists() ? clampBuddyCoins(wSnap.data()?.buddyCoins) : undefined,
        ...(wRev !== undefined ? { walletRev: wRev } : {}),
      };
    }

    const streaksSnap = await getDocs(
      query(collection(db, 'buddyStreaks'), where('users', 'array-contains', me), limit(60)),
    );
    const eligibleDocs = streaksSnap.docs.filter((d) => {
      const data = d.data();
      return String(data.lastCompletedDay || '') === todayKey && Array.isArray(data.users) && data.users.includes(me);
    });
    if (eligibleDocs.length === 0) {
      return { usedServer: true, todayKey, awardedToday: false, alreadyClaimedToday: false };
    }

    let finalBuddyCoins: number | undefined;
    let finalWalletRev: number | undefined;
    let awardedNow = false;
    let alreadyClaimed = false;
    let chosenPairId = '';

    for (const candidate of eligibleDocs) {
      const pairId = String(candidate.data()?.pairId || candidate.id);
      if (!isValidId(pairId)) continue;
      const friendSnapPre = await getDoc(doc(db, 'friendships', pairId)).catch(() => null);
      if (!friendSnapPre || !friendSnapPre.exists()) continue;

      chosenPairId = pairId;
      await runTransaction(db, async (tx) => {
        const [cSnap, wSnap, sSnap, fSnap] = await Promise.all([
          tx.get(claimRef),
          tx.get(walletRef),
          tx.get(doc(db, 'buddyStreaks', pairId)),
          tx.get(doc(db, 'friendships', pairId)),
        ]);
        if (cSnap.exists()) {
          alreadyClaimed = true;
          if (wSnap.exists()) {
            finalBuddyCoins = clampBuddyCoins(wSnap.data()?.buddyCoins);
            if (Number.isFinite(Number(wSnap.data()?.rev))) {
              finalWalletRev = Math.max(1, Math.floor(Number(wSnap.data()?.rev)));
            }
          }
          return;
        }
        if (!wSnap.exists() || !sSnap.exists() || !fSnap.exists()) return;
        const sData = sSnap.data();
        if (String(sData?.lastCompletedDay || '') !== todayKey) return;
        if (String(sData?.dayActivityDay || '') !== todayKey) return;
        if (sData?.sentTodayByUser?.[me] !== true) return;

        const wd = wSnap.data();
        const prevBc = clampBuddyCoins(wd.buddyCoins);
        const nextBc = Math.min(1_000_000, Math.round((prevBc + 1) * 10) / 10);
        const prevRev = Number.isFinite(Number(wd.rev)) ? Math.max(1, Math.floor(Number(wd.rev))) : 1;
        const nextRev = Math.min(1e9, prevRev + 1);

        tx.set(claimRef, {
          uid: me,
          dayKey: todayKey,
          pairId,
          amount: 1,
          claimedAt: serverTimestamp(),
        });
        tx.set(walletRef, {
          cash: Number(wd.cash) || 0,
          gems: Number(wd.gems) || 0,
          buddyCoins: nextBc,
          lastBuddyClaimDay: todayKey,
          stk: wd.stk && typeof wd.stk === 'object' ? wd.stk : {},
          rev: nextRev,
          sid: typeof wd.sid === 'string' && wd.sid ? wd.sid : params.sid || 'streak',
          t: serverTimestamp(),
        });
        finalBuddyCoins = nextBc;
        finalWalletRev = nextRev;
        awardedNow = true;
        alreadyClaimed = true;
      });
      if (awardedNow || alreadyClaimed) break;
    }

    return {
      usedServer: true,
      todayKey,
      awardedToday: awardedNow,
      alreadyClaimedToday: alreadyClaimed,
      ...(chosenPairId ? { eligiblePairId: chosenPairId } : {}),
      ...(finalBuddyCoins !== undefined ? { buddyCoins: finalBuddyCoins } : {}),
      ...(finalWalletRev !== undefined ? { walletRev: finalWalletRev } : {}),
    };
  } catch (err) {
    return { usedServer: true, rejected: true, error: formatFirebaseError(err) };
  }
}

export async function fetchOlderDmMessagesSpark(params: {
  uidA: string;
  uidB: string;
  cursorCreatedAt: Timestamp | number;
  peerFallbackName?: string;
  peerFallbackCc?: string;
  ownName?: string;
  ownCc?: string;
  pageSize?: number;
}): Promise<{ messages: DmMessageExtended[]; hasMore: boolean; nextCursor: Timestamp | number | null }> {
  const { uidA, uidB, cursorCreatedAt, pageSize = 30 } = params;
  if (!db || !isValidId(uidA) || !isValidId(uidB)) {
    return { messages: [], hasMore: false, nextCursor: null };
  }
  const cursorTs =
    cursorCreatedAt instanceof Timestamp ? cursorCreatedAt : Timestamp.fromMillis(cursorCreatedAt);
  const q = query(
    collection(db, 'dms', pairIdFor(uidA, uidB), 'messages'),
    orderBy('createdAt', 'desc'),
    startAfter(cursorTs),
    limit(pageSize),
  );
  const snap = await getDocs(q);
  const msgs: DmMessageExtended[] = snap.docs
    .map((d) => {
      const x = d.data();
      const senderUid = String(x.from || '');
      const isMe = senderUid === uidA;
      return {
        id: d.id,
        from: senderUid,
        fromName: isMe ? params.ownName || 'You' : String(x.fromName || params.peerFallbackName || 'Player'),
        fromCc: isMe ? params.ownCc || '' : String(x.fromCc || params.peerFallbackCc || ''),
        fromAvatarUrl: typeof x.fromAvatarUrl === 'string' && x.fromAvatarUrl ? x.fromAvatarUrl : undefined,
        to: String(x.to || (isMe ? uidB : uidA)),
        text: String(x.text || ''),
        readBy: (x.readBy && typeof x.readBy === 'object' ? x.readBy : undefined) as Record<string, boolean> | undefined,
        status: (x.status as DmMessageExtended['status']) || undefined,
        ms: Number(x.ms) || timestampToMsLocal(x.createdAt),
      };
    })
    .reverse();

  const oldestDoc = snap.docs[snap.docs.length - 1];
  const rawCursor = oldestDoc
    ? (oldestDoc.data().createdAt as Timestamp | undefined) || Number(oldestDoc.data().ms) || null
    : null;

  return {
    messages: msgs,
    hasMore: snap.docs.length >= pageSize,
    nextCursor: rawCursor instanceof Timestamp || typeof rawCursor === 'number' ? rawCursor : null,
  };
}

export function subscribeActivePeerProfiles(
  peerUids: string[],
  onProfilesUpdate: (map: Record<string, PlayerProfile>) => void,
  onError?: (uid: string, err: unknown) => void,
): () => void {
  if (!db || peerUids.length === 0) return () => undefined;
  const unsubs: Array<() => void> = [];
  const current: Record<string, PlayerProfile> = {};

  for (const peerUid of peerUids) {
    if (!isValidId(peerUid)) continue;
    unsubs.push(
      onSnapshot(
        doc(db, 'players', peerUid),
        (snap) => {
          if (!snap.exists()) return;
          const data = snap.data({ serverTimestamps: 'estimate' }) as Omit<PlayerProfile, 'id'>;
          current[peerUid] = {
            ...data,
            id: snap.id,
            seen: timestampToMsLocal(data.lastSeen),
          };
          onProfilesUpdate({ ...current });
        },
        (err) => onError?.(peerUid, err),
      ),
    );
  }

  return () => {
    unsubs.forEach((u) => u());
  };
}
