import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Transaction,
} from 'firebase/firestore';
import {
  syncPlayerAvatarMeta,
  validateFirestoreAvatarDataUrl,
} from '../services/avatarService';
import {
  ACTIVE_WINDOW_MS,
  CLOUD_MAX_RANK,
  COUNTRIES,
  DAILY_GIFT_MAX,
  GX_PROJECT_TYPES,
  PROJECT_STAGES,
} from '../game/constants';
import { CURRENT_APP_VERSION } from '../game/changelog';
import { compareAppVersions } from '../game/versionCheck';
import type { AdMilestoneId, AdWeeklySubscriptionChoice } from '../game/ads';
import type {
  AiAdActiveSessionInfo,
  AiAdBrowserCheckProof,
  AiAdGlobalInventory,
  AiAdRestrictionInfo,
  AiAdSystemStatePayload,
  AiAdTheme,
  AiAdVideoMeta,
} from '../game/aiAds';
import type {
  AdaptiveMissionDef,
  AdaptiveQuestDef,
  EligibleSevenDaySubscriptionOption,
  EventAuditLogEntry,
  EventConfig,
  EventConsumableItemDef,
  EventCrateDef,
  EventCrateDropEntry,
  EventCrateId,
  EventCrateOpenHistoryEntry,
  EventEconomySimulationResult,
  EventLeaderboardRow,
  EventParticipantState,
  EventPointLedgerEntry,
  EventSubscriptionRewardClaim,
  EventSuspiciousEntry,
  EventWeekBounds,
  EventWeeklyWinnerRecord,
  LockedMissionRecord,
  PlayerProgressionAnalysis,
} from '../game/events';
import type { PermanentRewardClaimRecord } from '../game/rewardIdentity';
import { PRESENCE_QUERY_BUFFER_MS } from './presence';
import {
  calculateGdp,
  cleanSavePayload,
  cleanStickersMap,
  computeEconomySnapshot,
  computeNationalDevelopmentIndex,
  dayKeyFor,
  getActiveSubscription,
  getEquippedCosmetics,
  MAX_PLAYER_LEVEL,
  migrateState,
  playerLevel,
  sanitizeCosmeticIdField,
  sanitizeCountryCode,
  sanitizeStats,
  techCount,
  totalBuildings,
} from '../game/rules';
import type {
  BuddyStreakInfo,
  GameState,
  NotificationType,
  PlayerProfile,
  PlayerStats,
  ProjectType,
  QueueSubscriptionTierId,
  TradeOffer,
} from '../game/types';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  recordFirestoreError,
} from './config';
import { recordAppError } from './errorLog';
import {
  blockPlayerSpark,
  checkBuddyStreaksSpark,
  fetchOlderDmMessagesSpark,
  markDmThreadReadSpark,
  removeFriendSpark,
  reportPlayerSpark,
  sendDirectMessageSpark,
  sendFriendRequestSpark,
  subscribeActivePeerProfiles,
} from './socialSpark';
import { sharedAdsCoordinator } from './adsSync';

export { dayKeyFor };

export function pairIdFor(a: string, b: string): string {
  return a < b ? `${a}_${b}` : `${b}_${a}`;
}

export function timestampToMs(t: unknown): number {
  if (!t) return 0;
  const obj = t as { toMillis?: () => number; seconds?: number };
  if (typeof obj.toMillis === 'function') return obj.toMillis();
  if (typeof obj.seconds === 'number') return obj.seconds * 1000;
  return 0;
}

export function capValue(v: unknown, max: number): number {
  const raw = Number(v);
  const n = Number.isFinite(raw) ? Math.floor(raw) : 0;
  return Math.min(max, Math.max(0, n)) + 0;
}

export function capBuddyCoins(v: unknown): number {
  const raw = Number(v);
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  return Math.min(1_000_000, Math.round(raw * 10) / 10);
}

/**
 * Echoes an existing wallet.buddyCoins value without ever rounding IEEE-754 drift
 * upward above the stored value (which would fail Firestore Rules monotonicity).
 */
export function echoExistingBuddyCoins(v: unknown): number {
  const raw = Number(v);
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  const rounded = capBuddyCoins(raw);
  return rounded <= raw ? rounded : Math.min(1_000_000, raw);
}

function buildExtendedPublicMetrics(state: GameState) {
  const snap = computeEconomySnapshot(state, { ignoreTempBoosters: true });
  const stability = Math.max(0, Math.min(100, Math.round((snap.stabilityScore ?? 65) * 10) / 10));
  return {
    natDev: capValue(computeNationalDevelopmentIndex(state, stability), 1_000_000),
    pop: capValue(state.pop || 48, 1_000_000),
    techCount: capValue(techCount(state), 1000),
    megaCount: capValue((state.megaProjects || []).filter((p) => p.claimed).length, 1000),
    stability,
  };
}

function makeError(code: string, message: string): Error & { code: string } {
  return Object.assign(new Error(message), { code });
}

function requireUid(expectedUid?: string): string {
  const u = auth?.currentUser?.uid;
  if (!u) throw makeError('unauthenticated', 'Not signed in');
  if (expectedUid !== undefined && u !== expectedUid) {
    throw makeError('aborted', 'Active account changed');
  }
  return u;
}

function isPermissionDeniedError(err: unknown): boolean {
  const code = (err as { code?: string })?.code || '';
  const msg = err instanceof Error ? err.message : String(err || '');
  return (
    code === 'permission-denied' ||
    /permission-denied|Missing or insufficient permissions/i.test(`${code} ${msg}`)
  );
}

function reportAndRethrow(
  err: unknown,
  op: OperationType,
  path: string | null,
  skipPermLog = false,
): never {
  const code = (err as { code?: string })?.code || '';
  if (code !== 'aborted' && code !== 'already-exists' && code !== 'resource-exhausted') {
    if (!(skipPermLog && isPermissionDeniedError(err))) {
      const info = recordFirestoreError(err, op, path);
      console.error('Firestore Error: ', JSON.stringify(info));
    }
  }
  throw err;
}

async function runSessionTx<T>(
  sid: string,
  onKicked: () => void,
  fn: (tx: Transaction, uid: string) => Promise<T>,
  checkSession = true,
  opPath: string | null = null,
  suppressPermLog = false,
  expectedUid?: string,
): Promise<T> {
  const uid = requireUid(expectedUid);
  const exec = () =>
    runTransaction(db, async (tx) => {
      requireUid(uid);
      if (checkSession) {
        const sesSnap = await tx.get(doc(db, 'players', uid, 'private', 'session'));
        if (sesSnap.exists() && sesSnap.data()?.sid !== sid) {
          onKicked();
          throw makeError('aborted', 'Another session is active');
        }
      }
      return fn(tx, uid);
    });

  try {
    return await exec();
  } catch (err) {
    if (isPermissionDeniedError(err) && auth?.currentUser) {
      await auth.currentUser.getIdToken(true).catch(() => null);
      await new Promise((r) => setTimeout(r, 450));
      try {
        return await exec();
      } catch (retryErr) {
        reportAndRethrow(retryErr, OperationType.WRITE, opPath || `players/${uid}`, suppressPermLog);
      }
    }
    reportAndRethrow(err, OperationType.WRITE, opPath || `players/${uid}`, suppressPermLog);
  }
}

function writeNotifInTx(
  tx: Transaction,
  toUid: string,
  fromUid: string,
  type: NotificationType,
  text: string,
  tradeId: string | null,
) {
  const ref = doc(collection(db, 'players', toUid, 'notifications'));
  tx.set(ref, {
    type,
    text: text.slice(0, 200),
    tradeId: tradeId || null,
    read: false,
    from: fromUid,
    createdAt: serverTimestamp(),
  });
}

export async function checkUsernameAvailability(
  username: string,
): Promise<{ available: boolean; reason?: string }> {
  const lower = username.trim().toLowerCase();
  if (!/^[a-z0-9_]{3,16}$/.test(lower)) {
    return { available: false, reason: 'Invalid username' };
  }
  const path = `usernames/${lower}`;
  try {
    const snap = await getDoc(doc(db, 'usernames', lower));
    return {
      available: !snap.exists(),
      reason: snap.exists() ? 'Already taken' : undefined,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function createPlayerProfile(
  usernameRaw: string,
  countryCodeRaw: string,
  state: GameState,
  sid: string,
  onKicked: () => void,
  expectedUid?: string,
  nowSrvMs?: number,
): Promise<{
  restoredSave?: Partial<GameState>;
  wallet?: { cash: number; gems: number; buddyCoins?: number; stk: Record<string, number> };
  walletRev: number;
}> {
  const username = usernameRaw.trim();
  const lower = username.toLowerCase();
  if (!/^[A-Za-z0-9_]{3,16}$/.test(username)) {
    throw makeError('invalid', 'Invalid username');
  }
  const cn = COUNTRIES.find((c) => c[0] === countryCodeRaw) || COUNTRIES[0];
  let out: {
    restoredSave?: Partial<GameState>;
    wallet?: { cash: number; gems: number; buddyCoins?: number; stk: Record<string, number> };
    walletRev: number;
  } = { walletRev: 1 };

  await runSessionTx(
    sid,
    onKicked,
    async (tx, uid) => {
      const uRef = doc(db, 'usernames', lower);
      const sRef = doc(db, 'saves', uid);
      const pRef = doc(db, 'players', uid);
      const wRef = doc(db, 'players', uid, 'private', 'wallet');
      const [uSnap, sSnap, pSnap, wSnap] = await Promise.all([
        tx.get(uRef),
        tx.get(sRef),
        tx.get(pRef),
        tx.get(wRef),
      ]);
      if (uSnap.exists() && uSnap.data()?.uid !== uid) {
        throw makeError('already-exists', 'Username already taken');
      }

      const effectiveNow = typeof nowSrvMs === 'number' && Number.isFinite(nowSrvMs) ? nowSrvMs : Date.now();
      const oldRaw = sSnap.exists() ? (sSnap.data()?.save as Partial<GameState> | undefined) : undefined;
      const baseState = oldRaw ? migrateState(oldRaw, effectiveNow) : state;
      const cleanedSave = cleanSavePayload(baseState, effectiveNow);
      const cash = capValue(cleanedSave.cash, 1e13);
      const gems = capValue(cleanedSave.gems, 1e9);
      const stk = cleanStickersMap(cleanedSave.stk);
      const gdpVal = Math.max(1, capValue(calculateGdp(baseState), 1e13));
      const levelVal = Math.max(1, Math.min(MAX_PLAYER_LEVEL, Math.floor(playerLevel(baseState))));
      const rankVal = Math.max(1, Math.min(CLOUD_MAX_RANK, Math.floor(Number(baseState.rank) || 1)));

      if (pSnap.exists()) {
        const wData = wSnap.exists() ? wSnap.data() : null;
        const existingRev =
          wData && Number.isFinite(Number(wData.rev))
            ? Math.max(0, Math.floor(Number(wData.rev)))
            : 0;
        const walletRev = wSnap.exists() ? Math.max(1, existingRev) : 1;
        if (!wSnap.exists()) {
          tx.set(wRef, {
            cash,
            gems,
            buddyCoins: 0,
            stk,
            rev: 1,
            sid,
            t: serverTimestamp(),
          });
        }
        if (!sSnap.exists()) {
          tx.set(sRef, { save: cleanedSave });
        }
        out = {
          restoredSave: oldRaw,
          wallet: wData
            ? {
                cash: capValue(wData.cash, 1e13),
                gems: capValue(wData.gems, 1e9),
                buddyCoins: capBuddyCoins(wData.buddyCoins),
                stk: cleanStickersMap(wData.stk),
              }
            : undefined,
          walletRev,
        };
        return;
      }

      if (!uSnap.exists()) {
        tx.set(uRef, { uid });
      }
      const activeSub = getActiveSubscription(baseState, effectiveNow);
      const eqCos = getEquippedCosmetics(baseState);
      const prevRev =
        wSnap.exists() && Number.isFinite(Number(wSnap.data()?.rev))
          ? Math.max(0, Math.floor(Number(wSnap.data()?.rev)))
          : 0;
      const nextRev = Math.min(1e9, prevRev + 1);

      tx.set(pRef, {
        username,
        usernameLower: lower,
        countryCode: cn[0],
        countryName: cn[1],
        gdp: gdpVal,
        cash,
        gems,
        level: levelVal,
        rank: rankVal,
        subTier: activeSub ? activeSub.def.id : '',
        subExp: activeSub ? Math.max(0, Math.min(1e13, Math.floor(activeSub.exp))) : 0,
        cosFrame: sanitizeCosmeticIdField(eqCos.frame),
        cosNameFx: sanitizeCosmeticIdField(eqCos.nameEffect),
        cosBadge: sanitizeCosmeticIdField(eqCos.badge),
        cosAnim: sanitizeCosmeticIdField(eqCos.anim),
        cosLbAnim: sanitizeCosmeticIdField(eqCos.lbAnim),
        eqStk: sanitizeCosmeticIdField(baseState.eqStk),
        ...buildExtendedPublicMetrics(baseState),
        lastSeen: serverTimestamp(),
        stats: sanitizeStats(undefined, { buildings: totalBuildings(baseState) }),
        createdAt: serverTimestamp(),
      });
      tx.set(wRef, {
        cash,
        gems,
        buddyCoins: wSnap.exists() ? capBuddyCoins(wSnap.data()?.buddyCoins) : 0,
        ...(typeof wSnap.data()?.lastBuddyClaimDay === 'string' &&
        /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(wSnap.data()?.lastBuddyClaimDay)
          ? { lastBuddyClaimDay: String(wSnap.data()?.lastBuddyClaimDay) }
          : {}),
        stk,
        rev: nextRev,
        sid,
        t: serverTimestamp(),
      });
      if (!oldRaw) {
        tx.set(sRef, { save: cleanedSave });
      }
      out = { restoredSave: oldRaw, walletRev: nextRev };
    },
    false,
    'players',
    false,
    expectedUid,
  );

  return out;
}

export async function syncSaveToCloud(params: {
  expectedUid?: string;
  state: GameState;
  pubStats: PlayerStats | undefined;
  completedTradesCount: number;
  rev: number;
  sid: string;
  nowSrvMs?: number;
  onKicked: () => void;
}): Promise<{
  accepted: boolean;
  wallet: { cash: number; gems: number; buddyCoins: number; stk: Record<string, number>; rev: number };
  serverSave?: Partial<GameState>;
}> {
  const { expectedUid, state, pubStats, completedTradesCount, rev, sid, nowSrvMs, onKicked } = params;
  const activeUid = requireUid(expectedUid);
  const effectiveNow = typeof nowSrvMs === 'number' && Number.isFinite(nowSrvMs) ? nowSrvMs : Date.now();
  const cleanedSave = cleanSavePayload(state, effectiveNow);
  const cash = capValue(cleanedSave.cash, 1e13);
  const gems = capValue(cleanedSave.gems, 1e9);
  const stk = cleanStickersMap(cleanedSave.stk);
  const gdpVal = Math.max(1, capValue(calculateGdp(state), 1e13));

  let result!: {
    accepted: boolean;
    wallet: { cash: number; gems: number; buddyCoins: number; stk: Record<string, number>; rev: number };
    serverSave?: Partial<GameState>;
  };

  try {
    await runSessionTx(
      sid,
      onKicked,
      async (tx, uid) => {
        const wRef = doc(db, 'players', uid, 'private', 'wallet');
        const pRef = doc(db, 'players', uid);
        const [wSnap, pSnap] = await Promise.all([tx.get(wRef), tx.get(pRef)]);
        if (!pSnap.exists()) {
          throw makeError('failed-precondition', 'Player profile not initialized');
        }
        const wData = wSnap.exists() ? wSnap.data() : null;
        const curRev =
          wData && Number.isFinite(Number(wData.rev)) ? Math.max(0, Math.floor(Number(wData.rev))) : 0;
        const accepted = !wData || curRev === rev;
        const lastBuddyClaimDay =
          typeof wData?.lastBuddyClaimDay === 'string' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(wData.lastBuddyClaimDay)
            ? wData.lastBuddyClaimDay
            : undefined;
        const authoritativeBuddyCoins =
          wData?.buddyCoins !== undefined ? echoExistingBuddyCoins(wData.buddyCoins) : 0;

        if (accepted) {
          const nextRev = (curRev >= 1e9 ? 1e9 : curRev + 1) + 0;
          const saveToCommit = { ...cleanedSave, buddyCoins: authoritativeBuddyCoins };
          tx.set(wRef, {
            cash,
            gems,
            buddyCoins: authoritativeBuddyCoins,
            ...(lastBuddyClaimDay ? { lastBuddyClaimDay } : {}),
            stk,
            rev: nextRev,
            sid,
            t: serverTimestamp(),
          });
          const existingStats = (pSnap.data()?.stats as Partial<PlayerStats> | undefined) ?? pubStats;
          const mergedStats = sanitizeStats(existingStats, {
            buildings: totalBuildings(state),
            completedTrades: Math.max(
              existingStats?.completedTrades || 0,
              pubStats?.completedTrades || 0,
              completedTradesCount,
            ),
          });
          const activeSub = getActiveSubscription(state, effectiveNow);
          const eqCos = getEquippedCosmetics(state);
          tx.update(pRef, {
            gdp: gdpVal,
            cash,
            gems,
            level: capValue(playerLevel(state), MAX_PLAYER_LEVEL) || 1,
            rank: capValue(state.rank, CLOUD_MAX_RANK),
            subTier: activeSub ? activeSub.def.id : '',
            subExp: activeSub ? capValue(activeSub.exp, 1e13) : 0,
            cosFrame: sanitizeCosmeticIdField(eqCos.frame),
            cosNameFx: sanitizeCosmeticIdField(eqCos.nameEffect),
            cosBadge: sanitizeCosmeticIdField(eqCos.badge),
            cosAnim: sanitizeCosmeticIdField(eqCos.anim),
            cosLbAnim: sanitizeCosmeticIdField(eqCos.lbAnim),
            eqStk: sanitizeCosmeticIdField(state.eqStk),
            ...buildExtendedPublicMetrics(state),
            lastSeen: serverTimestamp(),
            stats: mergedStats,
          });
          tx.set(doc(db, 'saves', uid), { save: saveToCommit });
          result = {
            accepted: true,
            wallet: { cash, gems, buddyCoins: authoritativeBuddyCoins, stk, rev: nextRev },
          };
        } else {
          if (wData.sid && wData.sid !== sid) {
            onKicked();
            throw makeError('aborted', 'Another session is active');
          }
          const sSnap = await tx.get(doc(db, 'saves', uid));
          const serverSave = sSnap.exists()
            ? (sSnap.data()?.save as Partial<GameState> | undefined)
            : undefined;
          result = {
            accepted: false,
            wallet: {
              cash: capValue(wData.cash, 1e13),
              gems: capValue(wData.gems, 1e9),
              buddyCoins: authoritativeBuddyCoins,
              stk: cleanStickersMap(wData.stk),
              rev: curRev,
            },
            serverSave,
          };
        }
      },
      true,
      'saves (wallet + player + save)',
      true,
      activeUid,
    );
    return result;
  } catch (err) {
    if (!isPermissionDeniedError(err)) {
      throw err;
    }

    // Pinpoint & atomic salvage fallback: verify player/session/wallet BEFORE committing
    // an atomic writeBatch across wallet + saves (plus players when rules allow) so
    // wallet.rev never advances if saves/{uid} fails and outdated tabs never overwrite cloud saves.
    const uid = requireUid(activeUid);
    let firstFatalErr: unknown = null;
    let nextRev = Math.max(1, rev + 1);

    const pRef = doc(db, 'players', uid);
    let existingStats: Partial<PlayerStats> | undefined = pubStats;
    try {
      const pSnap = await getDoc(pRef);
      if (!pSnap.exists()) {
        throw makeError('failed-precondition', 'Player profile not initialized');
      }
      existingStats = (pSnap.data()?.stats as Partial<PlayerStats> | undefined) ?? pubStats;
    } catch (preErr) {
      if ((preErr as { code?: string })?.code === 'failed-precondition') throw preErr;
      const info = recordFirestoreError(preErr, OperationType.GET, `players/${uid}`);
      console.error('Firestore Error: ', JSON.stringify(info));
      if (!firstFatalErr) firstFatalErr = preErr;
    }

    const sesRef = doc(db, 'players', uid, 'private', 'session');
    try {
      const sesSnap = await getDoc(sesRef);
      if (sesSnap.exists() && sesSnap.data()?.sid && sesSnap.data()?.sid !== sid) {
        onKicked();
        throw makeError('aborted', 'Another session is active');
      }
      if (!sesSnap.exists()) {
        await setDoc(sesRef, { sid, t: serverTimestamp() });
      }
    } catch (sesErr) {
      if ((sesErr as { code?: string })?.code === 'aborted') throw sesErr;
      const info = recordFirestoreError(sesErr, OperationType.WRITE, `players/${uid}/private/session`);
      console.error('Firestore Error: ', JSON.stringify(info));
      if (!firstFatalErr) firstFatalErr = sesErr;
    }

    const wRef = doc(db, 'players', uid, 'private', 'wallet');
    const sRef = doc(db, 'saves', uid);
    const wSnap = await getDoc(wRef);
    const wData = wSnap.exists() ? wSnap.data() : null;
    const curRev =
      wData && Number.isFinite(Number(wData.rev)) ? Math.max(0, Math.floor(Number(wData.rev))) : 0;
    const salvageLastBuddyClaimDay =
      typeof wData?.lastBuddyClaimDay === 'string' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(wData.lastBuddyClaimDay)
        ? wData.lastBuddyClaimDay
        : undefined;
    const salvageBuddyCoins =
      wData?.buddyCoins !== undefined ? echoExistingBuddyCoins(wData.buddyCoins) : 0;
    if (wData && curRev !== rev) {
      if (wData.sid && wData.sid !== sid) {
        onKicked();
        throw makeError('aborted', 'Another session is active');
      }
      const sSnapFallback = await getDoc(sRef).catch(() => null);
      const serverSaveFallback =
        sSnapFallback && sSnapFallback.exists()
          ? (sSnapFallback.data()?.save as Partial<GameState> | undefined)
          : undefined;
      return {
        accepted: false,
        wallet: {
          cash: capValue(wData.cash, 1e13),
          gems: capValue(wData.gems, 1e9),
          buddyCoins: salvageBuddyCoins,
          stk: cleanStickersMap(wData.stk),
          rev: curRev,
        },
        serverSave: serverSaveFallback,
      };
    }

    nextRev = Math.min(1e9, curRev + 1);
    const saveFallback = { ...cleanedSave, buddyCoins: salvageBuddyCoins };
    const walletPayload = {
      cash,
      gems,
      buddyCoins: salvageBuddyCoins,
      ...(salvageLastBuddyClaimDay ? { lastBuddyClaimDay: salvageLastBuddyClaimDay } : {}),
      stk,
      rev: nextRev,
      sid,
      t: serverTimestamp(),
    };
    const mergedStats = sanitizeStats(existingStats, {
      buildings: totalBuildings(state),
      completedTrades: Math.max(
        existingStats?.completedTrades || 0,
        pubStats?.completedTrades || 0,
        completedTradesCount,
      ),
    });
    const activeSub = getActiveSubscription(state, effectiveNow);
    const eqCos = getEquippedCosmetics(state);
    const playerPayload = {
      gdp: gdpVal,
      cash,
      gems,
      level: capValue(playerLevel(state), MAX_PLAYER_LEVEL) || 1,
      rank: capValue(state.rank, CLOUD_MAX_RANK),
      subTier: activeSub ? activeSub.def.id : '',
      subExp: activeSub ? capValue(activeSub.exp, 1e13) : 0,
      cosFrame: sanitizeCosmeticIdField(eqCos.frame),
      cosNameFx: sanitizeCosmeticIdField(eqCos.nameEffect),
      cosBadge: sanitizeCosmeticIdField(eqCos.badge),
      cosAnim: sanitizeCosmeticIdField(eqCos.anim),
      cosLbAnim: sanitizeCosmeticIdField(eqCos.lbAnim),
      eqStk: sanitizeCosmeticIdField(state.eqStk),
      ...buildExtendedPublicMetrics(state),
      lastSeen: serverTimestamp(),
      stats: mergedStats,
    };

    try {
      const fullBatch = writeBatch(db);
      fullBatch.set(wRef, walletPayload);
      fullBatch.set(sRef, { save: saveFallback });
      fullBatch.update(pRef, playerPayload);
      await fullBatch.commit();
      return {
        accepted: true,
        wallet: { cash, gems, buddyCoins: salvageBuddyCoins, stk, rev: nextRev },
      };
    } catch (batchErr) {
      if (!isPermissionDeniedError(batchErr)) {
        const info = recordFirestoreError(batchErr, OperationType.WRITE, `saves/${uid}`);
        console.error('Firestore Error: ', JSON.stringify(info));
        throw batchErr;
      }
      // Retry atomic 2-doc batch (wallet + save only) if leaderboard player profile update triggered rules error
      try {
        const coreBatch = writeBatch(db);
        coreBatch.set(wRef, walletPayload);
        coreBatch.set(sRef, { save: saveFallback });
        await coreBatch.commit();
        recordFirestoreError(batchErr, OperationType.UPDATE, `players/${uid}`);
        recordAppError({
          source: 'sync',
          message: 'Cloud save succeeded (leaderboard update hit a rules error — see details above).',
          path: `players/${uid}`,
        });
        return {
          accepted: true,
          wallet: { cash, gems, buddyCoins: salvageBuddyCoins, stk, rev: nextRev },
        };
      } catch (coreErr) {
        const info = recordFirestoreError(
          coreErr,
          OperationType.WRITE,
          `saves/${uid} (or players/${uid}/private/wallet)`,
        );
        console.error('Firestore Error: ', JSON.stringify(info));
        throw firstFatalErr || coreErr;
      }
    }
  }
}

export async function createGiftOffer(params: {
  toUid: string;
  offerCash: number;
  offerGems: number;
  offerStk: Record<string, number>;
  message: string;
  sid: string;
  serverOffsetMs?: number;
  onKicked: () => void;
}): Promise<{ remainingToday: number }> {
  const uid = requireUid();
  const serverOffsetMs = params.serverOffsetMs || 0;
  const oc = capValue(params.offerCash, 1e12);
  const og = capValue(params.offerGems, 1e9);
  const offerStk = cleanStickersMap(params.offerStk);
  const stkTotal = Object.values(offerStk).reduce((a, b) => a + b, 0);

  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(params.toUid)) {
    throw makeError('invalid', 'Invalid recipient');
  }
  if (params.toUid === uid) throw makeError('invalid', "You can't send to yourself");
  if (oc + og + stkTotal <= 0) throw makeError('invalid', 'Add something to send first');

  const key = `${uid}_${dayKeyFor(Date.now() + serverOffsetMs)}`;
  const trRef = doc(collection(db, 'trades'));
  let remainingToday = 0;

  await runSessionTx(params.sid, params.onKicked, async (tx, me) => {
    const wRef = doc(db, 'players', me, 'private', 'wallet');
    const dlRef = doc(db, 'dailyLimits', key);
    const toRef = doc(db, 'players', params.toUid);
    const meRef = doc(db, 'players', me);

    const [wSnap, dlSnap, toSnap, meSnap] = await Promise.all([
      tx.get(wRef),
      tx.get(dlRef),
      tx.get(toRef),
      tx.get(meRef),
    ]);

    const curCount = dlSnap.exists() ? Number(dlSnap.data()?.count || 0) : 0;
    const wd = wSnap.exists() ? wSnap.data() : null;
    if (!wd) throw makeError('failed-precondition', 'Wallet not found');
    if (curCount >= DAILY_GIFT_MAX) {
      throw makeError('resource-exhausted', 'Daily gift limit reached');
    }
    if (!toSnap.exists() || !meSnap.exists()) {
      throw makeError('not-found', 'Player not found');
    }

    const wCash = capValue(wd.cash, 1e13);
    const wGems = capValue(wd.gems, 1e9);
    const wStk = cleanStickersMap(wd.stk);

    if (wCash < oc || wGems < og) {
      throw makeError('failed-precondition', "You don't have enough balance");
    }
    for (const [k, v] of Object.entries(offerStk)) {
      if (v > (wStk[k] || 0)) {
        throw makeError('failed-precondition', "You don't own enough of that sticker");
      }
    }

    const nextStk = { ...wStk };
    for (const [k, v] of Object.entries(offerStk)) {
      nextStk[k] -= v;
      if (nextStk[k] <= 0) delete nextStk[k];
    }

    const meData = meSnap.data();
    const toData = toSnap.data();
    const fromName = String(meData.username || 'Player').trim().slice(0, 16) || 'Player';
    const toName = String(toData.username || 'Player').trim().slice(0, 16) || 'Player';
    const prevRev = Number.isFinite(Number(wd.rev)) ? Math.max(0, Math.floor(Number(wd.rev))) : 0;

    tx.set(wRef, {
      cash: wCash - oc,
      gems: wGems - og,
      buddyCoins: echoExistingBuddyCoins(wd.buddyCoins),
      ...(typeof wd.lastBuddyClaimDay === 'string' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(wd.lastBuddyClaimDay)
        ? { lastBuddyClaimDay: wd.lastBuddyClaimDay }
        : {}),
      stk: nextStk,
      rev: Math.min(1e9, prevRev + 1),
      sid: params.sid,
      t: serverTimestamp(),
      tradeId: trRef.id,
    });

    const newCash = wCash - oc;
    const newGems = wGems - og;
    const prevStats = sanitizeStats(meData.stats);
    tx.update(meRef, {
      gdp: Math.min(1e13, Math.max(1, capValue(meData.gdp, 1e13))),
      cash: newCash,
      gems: newGems,
      level: Math.max(1, Math.min(MAX_PLAYER_LEVEL, Math.floor(Number(meData.level) || 1))),
      rank: Math.max(1, Math.min(CLOUD_MAX_RANK, Math.floor(Number(meData.rank) || 1))),
      lastSeen: serverTimestamp(),
      stats: sanitizeStats(prevStats, {
        tradesSent: prevStats.tradesSent + 1,
        cashTraded: prevStats.cashTraded + oc,
        gemsTraded: prevStats.gemsTraded + og,
      }),
    });

    tx.set(trRef, {
      from: me,
      to: params.toUid,
      fromName,
      toName,
      fromCountry: sanitizeCountryCode(meData.countryCode),
      toCountry: sanitizeCountryCode(toData.countryCode),
      participants: [me, params.toUid],
      offerCash: oc,
      offerGems: og,
      offerStk,
      reqCash: 0,
      reqGems: 0,
      reqStk: {},
      message: params.message.trim().slice(0, 140),
      status: 'pending',
      refunded: false,
      createdAt: serverTimestamp(),
      expiresAt: Timestamp.fromMillis(Date.now() + serverOffsetMs + 120_000),
    });

    tx.set(dlRef, { count: curCount + 1, uid: me });
    writeNotifInTx(tx, params.toUid, me, 'new_offer', `${fromName} sent you a gift`, trRef.id);
    remainingToday = DAILY_GIFT_MAX - (curCount + 1);
  });

  return { remainingToday };
}

export async function acceptGiftOffer(
  tradeId: string,
  sid: string,
  onKicked: () => void,
  serverOffsetMs = 0,
): Promise<{ status: string }> {
  let status = 'accepted';
  let nearExpiryMs = Number.POSITIVE_INFINITY;
  try {
    await runSessionTx(sid, onKicked, async (tx, me) => {
      const tRef = doc(db, 'trades', tradeId);
      const tSnap = await tx.get(tRef);
      const t = tSnap.data();
      if (!t) throw makeError('not-found', 'Offer not found');
      if (t.to !== me) throw makeError('permission-denied', 'Not your offer');
      if (t.status !== 'pending') {
        status = t.status;
        return;
      }
      const expMs = timestampToMs(t.expiresAt);
      const nowSrv = Date.now() + serverOffsetMs;
      nearExpiryMs = expMs - nowSrv;
      if (expMs <= nowSrv + 1500) {
        status = 'expired';
        return;
      }

      const wRef = doc(db, 'players', me, 'private', 'wallet');
      const meRef = doc(db, 'players', me);
      const [wSnap, meSnap] = await Promise.all([tx.get(wRef), tx.get(meRef)]);
      const w = wSnap.data();
      if (!w) throw makeError('failed-precondition', 'Wallet missing');

      const mStk = cleanStickersMap(w.stk);
      for (const [k, v] of Object.entries((t.offerStk || {}) as Record<string, number>)) {
        mStk[k] = (mStk[k] || 0) + Math.max(0, Math.floor(Number(v) || 0));
      }

      const newCash = Math.min(1e13, capValue(w.cash, 1e13) + capValue(t.offerCash, 1e12));
      const newGems = Math.min(1e9, capValue(w.gems, 1e9) + capValue(t.offerGems, 1e9));

      const prevRev = Number.isFinite(Number(w.rev)) ? Math.max(0, Math.floor(Number(w.rev))) : 0;
      tx.set(wRef, {
        cash: newCash,
        gems: newGems,
        buddyCoins: echoExistingBuddyCoins(w.buddyCoins),
        ...(typeof w.lastBuddyClaimDay === 'string' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(w.lastBuddyClaimDay)
          ? { lastBuddyClaimDay: w.lastBuddyClaimDay }
          : {}),
        stk: mStk,
        rev: Math.min(1e9, prevRev + 1),
        sid,
        t: serverTimestamp(),
        tradeId,
      });

      if (meSnap.exists()) {
        const md = meSnap.data();
        const prevStats = sanitizeStats(md.stats);
        tx.update(meRef, {
          gdp: Math.min(1e13, Math.max(1, capValue(md.gdp, 1e13))),
          cash: newCash,
          gems: newGems,
          level: Math.max(1, Math.min(MAX_PLAYER_LEVEL, Math.floor(Number(md.level) || 1))),
          rank: Math.max(1, Math.min(CLOUD_MAX_RANK, Math.floor(Number(md.rank) || 1))),
          lastSeen: serverTimestamp(),
          stats: sanitizeStats(prevStats, {
            completedTrades: prevStats.completedTrades + 1,
            tradesReceived: prevStats.tradesReceived + 1,
            cashTraded: prevStats.cashTraded + capValue(t.offerCash, 1e12),
            gemsTraded: prevStats.gemsTraded + capValue(t.offerGems, 1e9),
          }),
        });
      }

      const receiverName = String(t.toName || 'Player').trim().slice(0, 16) || 'Player';
      tx.update(tRef, { status: 'accepted', resolvedAt: serverTimestamp() });
      writeNotifInTx(tx, t.from, me, 'accepted', `${receiverName} accepted your gift`, tradeId);
      status = 'accepted';
    });
  } catch (err) {
    if (isPermissionDeniedError(err) && nearExpiryMs < 8000) {
      return { status: 'expired' };
    }
    throw err;
  }
  return { status };
}

export async function rejectGiftOffer(
  tradeId: string,
  sid: string,
  onKicked: () => void,
  serverOffsetMs = 0,
): Promise<{ status: string }> {
  let status = 'rejected';
  await runSessionTx(sid, onKicked, async (tx, me) => {
    const tRef = doc(db, 'trades', tradeId);
    const t = (await tx.get(tRef)).data();
    if (!t) throw makeError('not-found', 'Offer not found');
    if (t.to !== me) throw makeError('permission-denied', 'Not your offer');
    if (t.status !== 'pending') {
      status = t.status;
      return;
    }
    if (timestampToMs(t.expiresAt) <= Date.now() + serverOffsetMs) {
      status = 'expired';
      return;
    }
    tx.update(tRef, { status: 'rejected', resolvedAt: serverTimestamp() });
    writeNotifInTx(tx, t.from, me, 'rejected', `${t.toName} declined your gift`, tradeId);
    status = 'rejected';
  });
  return { status };
}

export async function endSenderOffer(
  tradeId: string,
  want: 'cancelled' | 'expired',
  sid: string,
  onKicked: () => void,
  serverOffsetMs = 0,
): Promise<string> {
  let status: string = want;
  await runSessionTx(sid, onKicked, async (tx, me) => {
    const tRef = doc(db, 'trades', tradeId);
    const t = (await tx.get(tRef)).data();
    if (!t || t.from !== me) {
      status = 'gone';
      return;
    }
    if (t.status !== 'pending') {
      status = t.status;
      return;
    }
    if (want === 'expired' && timestampToMs(t.expiresAt) > Date.now() + serverOffsetMs) {
      status = 'pending';
      return;
    }
    const wRef = doc(db, 'players', me, 'private', 'wallet');
    const w = (await tx.get(wRef)).data();
    if (!w) return;
    const refundStk = cleanStickersMap(w.stk);
    for (const [k, v] of Object.entries((t.offerStk || {}) as Record<string, number>)) {
      refundStk[k] = (refundStk[k] || 0) + Math.max(0, Math.floor(Number(v) || 0));
    }
    const prevRev = Number.isFinite(Number(w.rev)) ? Math.max(0, Math.floor(Number(w.rev))) : 0;
    const senderName = String(t.fromName || 'Player').trim().slice(0, 16) || 'Player';
    tx.update(tRef, { status: want, resolvedAt: serverTimestamp(), refunded: true });
    tx.set(wRef, {
      cash: Math.min(1e13, capValue(w.cash, 1e13) + capValue(t.offerCash, 1e12)),
      gems: Math.min(1e9, capValue(w.gems, 1e9) + capValue(t.offerGems, 1e9)),
      buddyCoins: echoExistingBuddyCoins(w.buddyCoins),
      ...(typeof w.lastBuddyClaimDay === 'string' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(w.lastBuddyClaimDay)
        ? { lastBuddyClaimDay: w.lastBuddyClaimDay }
        : {}),
      stk: refundStk,
      rev: Math.min(1e9, prevRev + 1),
      sid,
      t: serverTimestamp(),
      tradeId,
    });
    writeNotifInTx(
      tx,
      t.to,
      me,
      want,
      `${senderName}${want === 'expired' ? "'s gift expired" : ' cancelled the gift'}`,
      tradeId,
    );
    status = want;
  });
  return status;
}

export async function reclaimUnrefundedOffer(
  tradeId: string,
  sid: string,
  onKicked: () => void,
): Promise<string> {
  let status = 'refunded';
  await runSessionTx(sid, onKicked, async (tx, me) => {
    const tRef = doc(db, 'trades', tradeId);
    const t = (await tx.get(tRef)).data();
    if (!t || t.from !== me) {
      status = 'gone';
      return;
    }
    if (t.refunded) {
      status = 'already';
      return;
    }
    if (t.status !== 'rejected' && t.status !== 'expired') {
      status = 'invalid';
      return;
    }
    const wRef = doc(db, 'players', me, 'private', 'wallet');
    const w = (await tx.get(wRef)).data();
    if (!w) return;
    const refundStk = cleanStickersMap(w.stk);
    for (const [k, v] of Object.entries((t.offerStk || {}) as Record<string, number>)) {
      refundStk[k] = (refundStk[k] || 0) + Math.max(0, Math.floor(Number(v) || 0));
    }
    const prevRev = Number.isFinite(Number(w.rev)) ? Math.max(0, Math.floor(Number(w.rev))) : 0;
    tx.update(tRef, { refunded: true });
    tx.set(wRef, {
      cash: Math.min(1e13, capValue(w.cash, 1e13) + capValue(t.offerCash, 1e12)),
      gems: Math.min(1e9, capValue(w.gems, 1e9) + capValue(t.offerGems, 1e9)),
      buddyCoins: echoExistingBuddyCoins(w.buddyCoins),
      ...(typeof w.lastBuddyClaimDay === 'string' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(w.lastBuddyClaimDay)
        ? { lastBuddyClaimDay: w.lastBuddyClaimDay }
        : {}),
      stk: refundStk,
      rev: Math.min(1e9, prevRev + 1),
      sid,
      t: serverTimestamp(),
      tradeId,
    });
  });
  return status;
}

const settleBackoffUntil = new Map<string, number>();

export async function settleExpiredTrades(
  trades: TradeOffer[],
  uid: string,
  sid: string,
  onKicked: () => void,
  serverOffsetMs = 0,
): Promise<void> {
  const now = Date.now() + serverOffsetMs;
  const localNow = Date.now();
  for (const t of trades) {
    if ((settleBackoffUntil.get(t.id) || 0) > localNow) continue;
    if (t.from === uid && t.status === 'pending' && t.expMs > 0 && t.expMs + 4500 <= now) {
      await endSenderOffer(t.id, 'expired', sid, onKicked, serverOffsetMs)
        .then(() => {
          settleBackoffUntil.delete(t.id);
        })
        .catch((err) => {
          settleBackoffUntil.set(t.id, Date.now() + 20_000);
          if ((err as { code?: string })?.code !== 'aborted') {
            recordFirestoreError(err, OperationType.UPDATE, `trades/${t.id}`);
          }
        });
    } else if (
      t.from === uid &&
      (t.status === 'rejected' || t.status === 'expired') &&
      !t.refunded
    ) {
      await reclaimUnrefundedOffer(t.id, sid, onKicked)
        .then(() => {
          settleBackoffUntil.delete(t.id);
        })
        .catch((err) => {
          settleBackoffUntil.set(t.id, Date.now() + 20_000);
          if ((err as { code?: string })?.code !== 'aborted') {
            recordFirestoreError(err, OperationType.UPDATE, `trades/${t.id}`);
          }
        });
    }
  }
}

export async function searchPlayersByUsername(
  queryStr: string,
  myUid: string,
): Promise<PlayerProfile[]> {
  const activeUid = requireUid(myUid);
  const q = queryStr.trim().toLowerCase();
  if (q.length < 2) return [];
  const snap = await getDocs(
    query(
      collection(db, 'players'),
      where('usernameLower', '>=', q),
      where('usernameLower', '<=', q + '\uf8ff'),
      limit(10),
    ),
  );
  return snap.docs
    .map((d) => {
      const p = { ...(d.data() as Omit<PlayerProfile, 'id'>), id: d.id };
      syncPlayerAvatarMeta(p.id, p.avatarUrl, p.avatarVer);
      return p;
    })
    .filter((p) => p.id !== activeUid);
}

export async function fetchPlayerProfile(uid: string): Promise<PlayerProfile | null> {
  const ref = doc(db, 'players', uid);
  const snap = await getDocFromServer(ref).catch(() => getDoc(ref));
  if (!snap.exists()) return null;
  const d = snap.data() as Omit<PlayerProfile, 'id'>;
  const profile: PlayerProfile = { ...d, id: snap.id, seen: timestampToMs(d.lastSeen) };
  syncPlayerAvatarMeta(profile.id, profile.avatarUrl, profile.avatarVer);
  return profile;
}

export async function getFirebaseAuthToken(): Promise<string | null> {
  if (!auth?.currentUser) return null;
  return auth.currentUser.getIdToken().catch(() => null);
}

export async function saveOwnFirestoreAvatar(
  uid: string,
  dataUrl: string,
  ver = Date.now(),
): Promise<{ ver: number; bytes: number; mimeType: 'image/webp' | 'image/jpeg' }> {
  const activeUid = requireUid(uid);
  const clean = dataUrl.trim();
  const check = validateFirestoreAvatarDataUrl(clean);
  if (!check.ok || !check.mimeType || !check.bytes) {
    throw makeError('avatar/invalid-format', check.reason || 'Invalid or oversized avatar payload.');
  }
  const safeVer = Number.isFinite(ver) && ver >= 1 ? Math.floor(ver) : Date.now();
  const avatarRef = doc(db, 'avatars', activeUid);
  const playerRef = doc(db, 'players', activeUid);

  const commit = async () => {
    const batch = writeBatch(db);
    batch.set(avatarRef, {
      uid: activeUid,
      dataUrl: clean,
      mimeType: check.mimeType,
      bytes: check.bytes,
      ver: safeVer,
      updatedAt: serverTimestamp(),
    });
    batch.update(playerRef, {
      avatarUrl: '',
      avatarVer: safeVer,
    });
    await batch.commit();
  };

  try {
    await commit();
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    const msg = err instanceof Error ? err.message : String(err || '');
    const needsTokenRetry =
      code === 'unauthenticated' ||
      isPermissionDeniedError(err) ||
      /unauthenticated|permission-denied/i.test(`${code} ${msg}`);
    if (needsTokenRetry && auth?.currentUser?.uid === activeUid) {
      await auth.currentUser.getIdToken(true).catch(() => null);
      await new Promise((r) => setTimeout(r, 350));
      requireUid(activeUid);
      await commit();
    } else {
      throw err;
    }
  }

  syncPlayerAvatarMeta(activeUid, '', safeVer);
  return { ver: safeVer, bytes: check.bytes, mimeType: check.mimeType };
}

export async function removeOwnFirestoreAvatar(uid: string): Promise<void> {
  const activeUid = requireUid(uid);
  const avatarRef = doc(db, 'avatars', activeUid);
  const playerRef = doc(db, 'players', activeUid);

  const commit = async () => {
    const batch = writeBatch(db);
    batch.delete(avatarRef);
    batch.update(playerRef, {
      avatarUrl: '',
      avatarVer: 0,
    });
    await batch.commit();
  };

  try {
    await commit();
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    const msg = err instanceof Error ? err.message : String(err || '');
    const needsTokenRetry =
      code === 'unauthenticated' ||
      isPermissionDeniedError(err) ||
      /unauthenticated|permission-denied/i.test(`${code} ${msg}`);
    if (needsTokenRetry && auth?.currentUser?.uid === activeUid) {
      await auth.currentUser.getIdToken(true).catch(() => null);
      await new Promise((r) => setTimeout(r, 350));
      requireUid(activeUid);
      await commit();
    } else {
      throw err;
    }
  }

  syncPlayerAvatarMeta(activeUid, '', 0);
}

export async function fetchPlayerAvatar(uid: string): Promise<{ url: string; ver: number } | null> {
  const cleanUid = String(uid || '').trim();
  if (!cleanUid || cleanUid === 'offline' || !db || !/^[A-Za-z0-9_-]{1,128}$/.test(cleanUid)) {
    return null;
  }

  try {
    const avatarSnap = await getDocFromServer(doc(db, 'avatars', cleanUid)).catch(() =>
      getDoc(doc(db, 'avatars', cleanUid)),
    );
    if (avatarSnap.exists()) {
      const avData = avatarSnap.data() as { dataUrl?: unknown; ver?: unknown };
      const rawData = typeof avData?.dataUrl === 'string' ? avData.dataUrl.trim() : '';
      const rawVer = typeof avData?.ver === 'number' && Number.isFinite(avData.ver) ? Math.floor(avData.ver) : 0;
      if (rawData) {
        syncPlayerAvatarMeta(cleanUid, '', rawVer);
        return { url: rawData, ver: rawVer };
      }
    }
  } catch {
    // Ignore read miss or legacy profile fallback
  }

  const ref = doc(db, 'players', cleanUid);
  const snap = await getDocFromServer(ref).catch(() => getDoc(ref));
  if (!snap.exists()) return null;
  const pData = snap.data() as { avatarUrl?: unknown; avatarVer?: unknown };
  const raw = typeof pData?.avatarUrl === 'string' ? pData.avatarUrl.trim() : '';
  const ver = typeof pData?.avatarVer === 'number' && Number.isFinite(pData.avatarVer) ? Math.floor(pData.avatarVer) : 0;
  syncPlayerAvatarMeta(cleanUid, raw, ver);
  return raw ? { url: raw, ver } : null;
}

export async function fetchPlayerAvatarUrl(uid: string): Promise<string | null> {
  const hit = await fetchPlayerAvatar(uid);
  return hit ? hit.url : null;
}

// Global chat removed in Update 2.1; direct messaging is private & friends-only via /api/social/send-dm.

export async function markNotificationsRead(uid: string, ids: string[]): Promise<void> {
  const activeUid = requireUid(uid);
  if (!ids.length) return;
  const batch = writeBatch(db);
  for (const id of ids) {
    batch.update(doc(db, 'players', activeUid, 'notifications', id), { read: true });
  }
  await batch.commit();
}

export async function sendHeartbeat(uid: string): Promise<void> {
  const activeUid = requireUid(uid);
  const ref = doc(db, 'players', activeUid);
  try {
    await updateDoc(ref, { lastSeen: serverTimestamp() });
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    const msg = err instanceof Error ? err.message : String(err || '');
    const needsTokenRetry =
      code === 'unauthenticated' ||
      isPermissionDeniedError(err) ||
      /unauthenticated|permission-denied/i.test(`${code} ${msg}`);
    if (needsTokenRetry && auth?.currentUser?.uid === activeUid) {
      await auth.currentUser.getIdToken(true).catch(() => null);
      await new Promise((r) => setTimeout(r, 350));
      requireUid(activeUid);
      await updateDoc(ref, { lastSeen: serverTimestamp() });
      return;
    }
    throw err;
  }
}

/**
 * Lightweight 1-write public metrics sync (`players/{uid}` only, 0 reads)
 * so cash/GDP/level/rank/sub changes propagate to other players' live leaderboards
 * within 1-3s without rewriting the full `saves/{uid}` document on every passive tick.
 */
export async function syncPublicProfileMetrics(params: {
  expectedUid: string;
  state: GameState;
  pubStats?: PlayerStats;
  nowSrvMs?: number;
}): Promise<void> {
  const activeUid = requireUid(params.expectedUid);
  const { state, pubStats, nowSrvMs = Date.now() } = params;
  const cash = capValue(state.cash, 1e13);
  const gems = capValue(state.gems, 1e9);
  const gdp = Math.max(1, capValue(calculateGdp(state), 1e13));
  const activeSub = getActiveSubscription(state, nowSrvMs);
  const eqCos = getEquippedCosmetics(state);
  const payload: Record<string, unknown> = {
    gdp,
    cash,
    gems,
    level: capValue(playerLevel(state), MAX_PLAYER_LEVEL) || 1,
    rank: capValue(state.rank, CLOUD_MAX_RANK),
    subTier: activeSub ? activeSub.def.id : '',
    subExp: activeSub ? capValue(activeSub.exp, 1e13) : 0,
    cosFrame: sanitizeCosmeticIdField(eqCos.frame),
    cosNameFx: sanitizeCosmeticIdField(eqCos.nameEffect),
    cosBadge: sanitizeCosmeticIdField(eqCos.badge),
    cosAnim: sanitizeCosmeticIdField(eqCos.anim),
    cosLbAnim: sanitizeCosmeticIdField(eqCos.lbAnim),
    eqStk: sanitizeCosmeticIdField(state.eqStk),
    ...buildExtendedPublicMetrics(state),
    lastSeen: serverTimestamp(),
  };
  const bTotal = totalBuildings(state);
  if (pubStats && pubStats.buildings !== bTotal) {
    payload.stats = sanitizeStats(pubStats, { buildings: bTotal });
  }
  await updateDoc(doc(db, 'players', activeUid), payload);
}

export async function createGovProject(
  uid: string,
  type: ProjectType,
  onId?: (id: string) => void,
): Promise<string> {
  const activeUid = requireUid(uid);
  const ref = doc(collection(db, 'players', activeUid, 'projects'));
  onId?.(ref.id);
  await setDoc(ref, {
    uid: activeUid,
    type,
    paid: 1,
    progressMs: 0,
    status: 'active',
    claimed: false,
    startedAt: serverTimestamp(),
    lastTickAt: serverTimestamp(),
  });
  return ref.id;
}

export async function payGovProjectStage(
  uid: string,
  projectId: string,
  expectedPaid: number,
): Promise<void> {
  const activeUid = requireUid(uid);
  const ref = doc(db, 'players', activeUid, 'projects', projectId);
  await runTransaction(db, async (tx) => {
    requireUid(activeUid);
    const snap = await tx.get(ref);
    const data = snap.data();
    if (!data || data.status !== 'active' || data.paid !== expectedPaid || expectedPaid >= PROJECT_STAGES) {
      throw new Error('Project state changed — please try again');
    }
    tx.update(ref, { paid: expectedPaid + 1 });
  });
}

export async function tickGovProject(
  uid: string,
  projectId: string,
  nextProgressMs: number,
): Promise<void> {
  const activeUid = requireUid(uid);
  const ref = doc(db, 'players', activeUid, 'projects', projectId);
  const clamped = Math.max(0, Math.min(3_600_000, Math.floor(nextProgressMs)));
  await runTransaction(db, async (tx) => {
    requireUid(activeUid);
    const snap = await tx.get(ref);
    const data = snap.data();
    if (!data || data.status !== 'active') return;
    const prev = Math.floor(Number(data.progressMs) || 0);
    if (clamped < prev) return;
    tx.update(ref, {
      progressMs: clamped,
      lastTickAt: serverTimestamp(),
    });
  });
}

export async function finishGovProject(
  uid: string,
  projectId: string,
  status: 'done' | 'failed',
  finalProgressMs?: number,
): Promise<void> {
  const activeUid = requireUid(uid);
  const ref = doc(db, 'players', activeUid, 'projects', projectId);
  await runTransaction(db, async (tx) => {
    requireUid(activeUid);
    const snap = await tx.get(ref);
    const data = snap.data();
    if (!data || data.status !== 'active') return;
    if (status === 'done' && Number(data.paid || 0) < PROJECT_STAGES) return;
    if (status === 'done' && typeof finalProgressMs === 'number') {
      const prev = Math.floor(Number(data.progressMs) || 0);
      const clamped = Math.max(prev, Math.min(3_600_000, Math.floor(finalProgressMs)));
      tx.update(ref, {
        progressMs: clamped,
        lastTickAt: serverTimestamp(),
        status: 'done',
        resolvedAt: serverTimestamp(),
      });
    } else {
      tx.update(ref, {
        status,
        resolvedAt: serverTimestamp(),
      });
    }
  });
}

export async function claimGovProject(
  uid: string,
  projectId: string,
): Promise<'done' | 'failed' | null> {
  const activeUid = requireUid(uid);
  const ref = doc(db, 'players', activeUid, 'projects', projectId);
  return runTransaction(db, async (tx) => {
    requireUid(activeUid);
    const snap = await tx.get(ref);
    const d = snap.data();
    if (!d || d.claimed || (d.status !== 'done' && d.status !== 'failed')) return null;
    tx.update(ref, { claimed: true });
    return d.status as 'done' | 'failed';
  });
}

export function normalizeProject(
  id: string,
  raw: Record<string, unknown>,
  fallbackNowMs = Date.now(),
  isPending = false,
) {
  const type = (raw.type as ProjectType) || 'school';
  const def = GX_PROJECT_TYPES[type] || GX_PROJECT_TYPES.school;
  const parsedSt = timestampToMs(raw.startedAt);
  const st = !isPending && parsedSt > 0 ? parsedSt : fallbackNowMs;
  return {
    id,
    uid: String(raw.uid || ''),
    type,
    t: def,
    paid: Math.max(1, Math.min(PROJECT_STAGES, Math.floor(Number(raw.paid) || 1))),
    progressMs: Math.max(0, Number(raw.progressMs) || 0),
    status: (raw.status as 'active' | 'done' | 'failed') || 'active',
    claimed: Boolean(raw.claimed),
    st,
    dl: st + def.dl * 60_000,
    rs: timestampToMs(raw.resolvedAt),
    pending: isPending,
  };
}

export function buildQueryHelpers() {
  return {
    playersActiveQuery: (serverOffsetMs = 0) =>
      query(
        collection(db, 'players'),
        where(
          'lastSeen',
          '>=',
          Timestamp.fromMillis(Date.now() + serverOffsetMs - (ACTIVE_WINDOW_MS + PRESENCE_QUERY_BUFFER_MS)),
        ),
        orderBy('lastSeen', 'desc'),
        limit(25),
      ),
    tradesQuery: (uid: string) =>
      query(collection(db, 'trades'), where('participants', 'array-contains', uid), limit(20)),
    notifsQuery: (uid: string) =>
      query(collection(db, 'players', uid, 'notifications'), orderBy('createdAt', 'desc'), limit(20)),
    projectsQuery: (uid: string) =>
      query(collection(db, 'players', uid, 'projects'), orderBy('startedAt', 'desc'), limit(15)),
    friendRequestsQuery: (uid: string) =>
      query(collection(db, 'friendRequests'), where('participants', 'array-contains', uid), limit(50)),
    friendshipsQuery: (uid: string) =>
      query(collection(db, 'friendships'), where('users', 'array-contains', uid), limit(60)),
    blockedQuery: (uid: string) =>
      query(collection(db, 'players', uid, 'blocked'), limit(60)),
    buddyStreaksQuery: (uid: string) =>
      query(collection(db, 'buddyStreaks'), where('users', 'array-contains', uid), limit(60)),
    dmThreadsQuery: (uid: string) =>
      query(collection(db, 'dmThreads'), where('users', 'array-contains', uid), limit(50)),
    dmQuery: (uidA: string, uidB: string) =>
      query(collection(db, 'dms', pairIdFor(uidA, uidB), 'messages'), orderBy('createdAt', 'desc'), limit(40)),
  };
}

export interface RequiredServerUpdateSignal {
  requiredAppVersion: string;
  source: 'api_426' | 'api_header';
  message?: string;
}

const requiredUpdateListeners = new Set<(sig: RequiredServerUpdateSignal) => void>();

export function subscribeRequiredServerUpdate(
  cb: (sig: RequiredServerUpdateSignal) => void,
): () => void {
  requiredUpdateListeners.add(cb);
  return () => {
    requiredUpdateListeners.delete(cb);
  };
}

function notifyServerVersionResponse(
  res: Response,
  data?: { code?: unknown; requiredAppVersion?: unknown; error?: unknown } | null,
): void {
  try {
    const headerVer = (
      res.headers?.get?.('x-cety-min-app-version') ||
      res.headers?.get?.('x-cety-server-app-version') ||
      ''
    ).trim();
    const bodyRequired =
      typeof data?.requiredAppVersion === 'string' ? data.requiredAppVersion.trim() : '';
    const candidate = bodyRequired || headerVer;
    const is426 = res.status === 426 || data?.code === 'UPDATE_REQUIRED';
    const isOlder =
      Boolean(candidate) && compareAppVersions(CURRENT_APP_VERSION, candidate) < 0;
    if (!is426 && !isOlder) return;
    const sig: RequiredServerUpdateSignal = {
      requiredAppVersion: candidate || CURRENT_APP_VERSION,
      source: is426 ? 'api_426' : 'api_header',
      message: typeof data?.error === 'string' ? data.error : undefined,
    };
    for (const listener of requiredUpdateListeners) {
      listener(sig);
    }
  } catch {
    // ignore observer failures
  }
}

async function getBearerAuthHeaders(extra?: Record<string, string>): Promise<Record<string, string> | null> {
  if (!auth?.currentUser) return null;
  const token = await auth.currentUser.getIdToken();
  return {
    Authorization: `Bearer ${token}`,
    'X-Cety-App-Version': CURRENT_APP_VERSION,
    ...extra,
  };
}

function createClientTxId(prefix: string): string {
  const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20) || 'tx';
  const rand = Math.random().toString(36).slice(2, 10);
  return `${safePrefix}_${Date.now()}_${rand}`;
}

export interface EconomyRestrictionInfo {
  restricted: boolean;
  reason: string;
  violationCode: string;
  restrictedAtMs: number;
  restrictedUntilMs: number;
  remainingMs: number;
  justExpired: boolean;
  violationCount: number;
}

export function classifyEconomyResponse<T extends Record<string, unknown>>(params: {
  status: number;
  ok: boolean;
  contentType: string;
  data: (T & { ok?: boolean; error?: string; code?: string; restriction?: EconomyRestrictionInfo }) | null;
  defaultError: string;
}):
  | ({ usedServer: true; rejected?: false } & T)
  | { usedServer: true; rejected: true; error: string; code?: string; restriction?: EconomyRestrictionInfo }
  | { usedServer: false; rejected?: false } {
  const isJson = params.contentType.toLowerCase().includes('application/json');
  const data = params.data;
  if (params.status === 404 && (!isJson || data?.code === 'API_NOT_FOUND')) {
    return { usedServer: false };
  }
  if (isJson && data !== null && (!params.ok || data.ok === false)) {
    return {
      usedServer: true,
      rejected: true,
      error: data.error || params.defaultError,
      code: data.code,
      restriction: data.restriction,
    };
  }
  if (!params.ok || !isJson || !data?.ok) {
    return { usedServer: false };
  }
  return {
    usedServer: true,
    ...data,
  };
}

async function postEconomyEndpoint<T extends Record<string, unknown>>(
  localPath: string,
  payload: Record<string, unknown>,
  defaultError: string,
): Promise<
  | ({ usedServer: true; rejected?: false } & T)
  | { usedServer: true; rejected: true; error: string; code?: string; restriction?: EconomyRestrictionInfo }
  | { usedServer: false; rejected?: false }
> {
  const headers = await getBearerAuthHeaders({ 'Content-Type': 'application/json' });
  if (!headers) {
    return { usedServer: false };
  }
  const txId =
    typeof payload.txId === 'string' && payload.txId
      ? payload.txId
      : createClientTxId(localPath.split('/').pop() || 'eco');
  try {
    const res = await fetch(localPath, {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...payload, txId }),
    });
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const isJson = contentType.includes('application/json');
    const data = isJson
      ? ((await res.json().catch(() => null)) as
          | (T & {
              ok?: boolean;
              error?: string;
              code?: string;
              requiredAppVersion?: string;
              restriction?: EconomyRestrictionInfo;
            })
          | null)
      : null;
    notifyServerVersionResponse(res, data);
    return classifyEconomyResponse({
      status: res.status,
      ok: res.ok,
      contentType,
      data,
      defaultError,
    });
  } catch {
    return { usedServer: false };
  }
}

export async function promoteRankOnline(params: {
  targetRank: number;
  sid: string;
  txId?: string;
}): Promise<{
  usedServer: boolean;
  rejected?: boolean;
  error?: string;
  code?: string;
  restriction?: EconomyRestrictionInfo;
  nextCash?: number;
  nextGems?: number;
  coinsAdded?: number;
  gemsAdded?: number;
  walletRev?: number;
  gdp?: number;
}> {
  if (params.targetRank > CLOUD_MAX_RANK) {
    return { usedServer: false };
  }
  return postEconomyEndpoint<{
    nextCash?: number;
    nextGems?: number;
    coinsAdded?: number;
    gemsAdded?: number;
    walletRev?: number;
    gdp?: number;
  }>(
    '/api/economy/promote-rank',
    { targetRank: params.targetRank, sid: params.sid, txId: params.txId },
    'RANK_PROMOTION_REJECTED',
  );
}

export async function purchaseCosmeticOnline(params: {
  itemId: string;
  sid: string;
  txId?: string;
}): Promise<{
  usedServer: boolean;
  rejected?: boolean;
  error?: string;
  code?: string;
  restriction?: EconomyRestrictionInfo;
  nextCash?: number;
  nextGems?: number;
  walletRev?: number;
  nextCos?: string[];
  nextCosEq?: GameState['cosEq'];
  nextTheme?: GameState['theme'];
  nextThemeTrial?: GameState['themeTrial'];
  serverNowMs?: number;
}> {
  return postEconomyEndpoint<{
    nextCash?: number;
    nextGems?: number;
    walletRev?: number;
    nextCos?: string[];
    nextCosEq?: GameState['cosEq'];
    nextTheme?: GameState['theme'];
    nextThemeTrial?: GameState['themeTrial'];
    serverNowMs?: number;
  }>(
    '/api/economy/purchase-cosmetic',
    { itemId: params.itemId, sid: params.sid, txId: params.txId },
    'COSMETIC_PURCHASE_REJECTED',
  );
}

export async function purchaseBundleOnline(params: {
  bundleId: string;
  sid: string;
  txId?: string;
}): Promise<{
  usedServer: boolean;
  rejected?: boolean;
  error?: string;
  code?: string;
  restriction?: EconomyRestrictionInfo;
  unlockedIds?: string[];
  nextCash?: number;
  nextGems?: number;
  walletRev?: number;
  nextCos?: string[];
  nextCosEq?: GameState['cosEq'];
  nextTheme?: GameState['theme'];
  nextThemeTrial?: GameState['themeTrial'];
  serverNowMs?: number;
}> {
  return postEconomyEndpoint<{
    unlockedIds?: string[];
    nextCash?: number;
    nextGems?: number;
    walletRev?: number;
    nextCos?: string[];
    nextCosEq?: GameState['cosEq'];
    nextTheme?: GameState['theme'];
    nextThemeTrial?: GameState['themeTrial'];
    serverNowMs?: number;
  }>(
    '/api/economy/purchase-bundle',
    { bundleId: params.bundleId, sid: params.sid, txId: params.txId },
    'BUNDLE_PURCHASE_REJECTED',
  );
}

export async function purchaseThemeTrialOnline(params: {
  themeId: GameState['theme'];
  durationKey: '2h' | '3d';
  sid: string;
  txId?: string;
}): Promise<{
  usedServer: boolean;
  rejected?: boolean;
  error?: string;
  code?: string;
  restriction?: EconomyRestrictionInfo;
  nextCash?: number;
  nextGems?: number;
  walletRev?: number;
  nextTheme?: GameState['theme'];
  nextThemeTrial?: GameState['themeTrial'];
  serverNowMs?: number;
}> {
  return postEconomyEndpoint<{
    nextCash?: number;
    nextGems?: number;
    walletRev?: number;
    nextTheme?: GameState['theme'];
    nextThemeTrial?: GameState['themeTrial'];
    serverNowMs?: number;
  }>(
    '/api/economy/purchase-theme-trial',
    { themeId: params.themeId, durationKey: params.durationKey, sid: params.sid, txId: params.txId },
    'THEME_TRIAL_REJECTED',
  );
}

export async function claimRewardOnline(params: {
  kind:
    | 'daily_slot'
    | 'weekly_mission'
    | 'achievement'
    | 'milestone'
    | 'daily_quest'
    | 'challenge'
    | 'sub_daily';
  rewardId: string;
  periodKey?: string;
  sid: string;
  txId?: string;
}): Promise<{
  usedServer: boolean;
  rejected?: boolean;
  error?: string;
  code?: string;
  restriction?: EconomyRestrictionInfo;
  gemsAdded?: number;
  cashAdded?: number;
  grantedStickerId?: string;
  nextCash?: number;
  nextGems?: number;
  nextStk?: Record<string, number>;
  walletRev?: number;
  canonicalRewardKey?: string;
  claimRecord?: PermanentRewardClaimRecord;
}> {
  return postEconomyEndpoint<{
    gemsAdded?: number;
    cashAdded?: number;
    grantedStickerId?: string;
    nextCash?: number;
    nextGems?: number;
    nextStk?: Record<string, number>;
    walletRev?: number;
    canonicalRewardKey?: string;
    claimRecord?: PermanentRewardClaimRecord;
  }>('/api/economy/claim-reward', params, 'REWARD_CLAIM_REJECTED');
}

export async function fetchRewardClaimHistoryOnline(): Promise<{
  usedServer: boolean;
  ok: boolean;
  error?: string;
  code?: string;
  claims?: PermanentRewardClaimRecord[];
  claimedCanonicalKeys?: string[];
  missingSaveFlags?: {
    achievements: string[];
    challenges: string[];
    milestones: string[];
  };
}> {
  const headers = await getBearerAuthHeaders();
  if (!headers) {
    return { usedServer: false, ok: false };
  }
  try {
    const res = await fetch('/api/economy/claim-history', {
      method: 'GET',
      headers,
      cache: 'no-store',
    });
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const isJson = contentType.includes('application/json');
    const data = isJson
      ? ((await res.json().catch(() => null)) as {
          ok?: boolean;
          error?: string;
          code?: string;
          claims?: PermanentRewardClaimRecord[];
          claimedCanonicalKeys?: string[];
          missingSaveFlags?: {
            achievements: string[];
            challenges: string[];
            milestones: string[];
          };
        } | null)
      : null;
    if (!isJson || !data) {
      return { usedServer: false, ok: false };
    }
    if (!res.ok || !data.ok) {
      return {
        usedServer: true,
        ok: false,
        code: data.code || `HTTP_${res.status}`,
        error: data.error || 'Failed to load permanent reward history.',
      };
    }
    return {
      usedServer: true,
      ok: true,
      claims: Array.isArray(data.claims) ? data.claims : [],
      claimedCanonicalKeys: Array.isArray(data.claimedCanonicalKeys) ? data.claimedCanonicalKeys : [],
      missingSaveFlags: data.missingSaveFlags,
    };
  } catch {
    return { usedServer: false, ok: false };
  }
}

export async function purchaseSubscriptionOnline(params: {
  tierId: 'daily' | 'weekly' | 'monthly';
  sid: string;
  txId?: string;
}): Promise<{
  usedServer: boolean;
  rejected?: boolean;
  error?: string;
  code?: string;
  restriction?: EconomyRestrictionInfo;
  paidCost?: number;
  startAt?: number;
  exp?: number;
  nextSub?: GameState['sub'];
  nextCash?: number;
  nextGems?: number;
  nextBuddyCoins?: number;
  walletRev?: number;
}> {
  return postEconomyEndpoint<{
    paidCost?: number;
    startAt?: number;
    exp?: number;
    nextSub?: GameState['sub'];
    nextCash?: number;
    nextGems?: number;
    nextBuddyCoins?: number;
    walletRev?: number;
  }>(
    '/api/economy/purchase-subscription',
    { tierId: params.tierId, sid: params.sid, txId: params.txId },
    'SUBSCRIPTION_REJECTED',
  );
}

export async function purchaseQueueSubscriptionOnline(params: {
  tierId: QueueSubscriptionTierId;
  sid: string;
  txId?: string;
}): Promise<{
  usedServer: boolean;
  rejected?: boolean;
  error?: string;
  code?: string;
  restriction?: EconomyRestrictionInfo;
  tierId?: QueueSubscriptionTierId;
  paidDiamonds?: number;
  slotsBonus?: number;
  startAt?: number;
  exp?: number;
  nextQueueSub?: GameState['queueSub'];
  nextCash?: number;
  nextGems?: number;
  nextBuddyCoins?: number;
  walletRev?: number;
}> {
  return postEconomyEndpoint<{
    tierId?: QueueSubscriptionTierId;
    paidDiamonds?: number;
    slotsBonus?: number;
    startAt?: number;
    exp?: number;
    nextQueueSub?: GameState['queueSub'];
    nextCash?: number;
    nextGems?: number;
    nextBuddyCoins?: number;
    walletRev?: number;
  }>(
    '/api/economy/purchase-queue-subscription',
    { tierId: params.tierId, sid: params.sid, txId: params.txId },
    'QUEUE_SUBSCRIPTION_REJECTED',
  );
}

export async function purchaseBoosterOnline(params: {
  boosterId: string;
  sid: string;
  txId?: string;
}): Promise<{
  usedServer: boolean;
  rejected?: boolean;
  error?: string;
  code?: string;
  restriction?: EconomyRestrictionInfo;
  nextActiveFx?: GameState['activeFx'];
  nextBoosterCd?: GameState['boosterCd'];
  nextCash?: number;
  nextGems?: number;
  walletRev?: number;
}> {
  return postEconomyEndpoint<{
    nextActiveFx?: GameState['activeFx'];
    nextBoosterCd?: GameState['boosterCd'];
    nextCash?: number;
    nextGems?: number;
    walletRev?: number;
  }>(
    '/api/economy/purchase-booster',
    { boosterId: params.boosterId, sid: params.sid, txId: params.txId },
    'BOOSTER_REJECTED',
  );
}

export async function purchaseStickerOnline(params: {
  mode: 'crate_cash' | 'crate_gems' | 'diamond_unlock';
  stickerId?: string;
  sid: string;
  txId?: string;
}): Promise<{
  usedServer: boolean;
  rejected?: boolean;
  error?: string;
  code?: string;
  restriction?: EconomyRestrictionInfo;
  grantedIds?: string[];
  crateCd?: number;
  nextCash?: number;
  nextGems?: number;
  nextStk?: Record<string, number>;
  walletRev?: number;
}> {
  return postEconomyEndpoint<{
    grantedIds?: string[];
    crateCd?: number;
    nextCash?: number;
    nextGems?: number;
    nextStk?: Record<string, number>;
    walletRev?: number;
  }>(
    '/api/economy/purchase-sticker',
    { mode: params.mode, stickerId: params.stickerId, sid: params.sid, txId: params.txId },
    'STICKER_PURCHASE_REJECTED',
  );
}

export async function fetchEconomyRestrictionStatusOnline(): Promise<{
  usedServer: boolean;
  rejected?: boolean;
  error?: string;
  code?: string;
  serverNowMs?: number;
  restriction?: EconomyRestrictionInfo;
  activeThemeTrial?: GameState['themeTrial'];
  themeTrialManaged?: boolean;
  balanceAudit?: {
    status: 'healthy' | 'high_legitimate' | 'legacy_extreme' | 'corrupt_nan';
    preservedWithoutReset: boolean;
    notes: string[];
  };
}> {
  return postEconomyEndpoint<{
    serverNowMs?: number;
    restriction?: EconomyRestrictionInfo;
    activeThemeTrial?: GameState['themeTrial'];
    themeTrialManaged?: boolean;
    balanceAudit?: {
      status: 'healthy' | 'high_legitimate' | 'legacy_extreme' | 'corrupt_nan';
      preservedWithoutReset: boolean;
      notes: string[];
    };
  }>('/api/economy/restriction-status', {}, 'RESTRICTION_STATUS_FAILED');
}

export async function syncEconomySessionTickOnline(params: {
  sid: string;
  documentHidden: boolean;
  clientActiveDeltaSec: number;
  clientTaxPool: number;
  clientNowMs?: number;
  tickSeq?: number;
  syncReason?: string;
  txId?: string;
}): Promise<{
  usedServer: boolean;
  rejected?: boolean;
  error?: string;
  code?: string;
  serverNowMs?: number;
  allowed?: boolean;
  syncStatus?: 'ok' | 'resynced' | 'idempotent_replay';
  idempotentReplay?: boolean;
  restriction?: EconomyRestrictionInfo;
  activeSecToday?: number;
  activeThemeTrial?: GameState['themeTrial'];
  themeTrialManaged?: boolean;
}> {
  return postEconomyEndpoint<{
    serverNowMs?: number;
    allowed?: boolean;
    syncStatus?: 'ok' | 'resynced' | 'idempotent_replay';
    idempotentReplay?: boolean;
    restriction?: EconomyRestrictionInfo;
    activeSecToday?: number;
    activeThemeTrial?: GameState['themeTrial'];
    themeTrialManaged?: boolean;
  }>(
    '/api/economy/sync-session-tick',
    params,
    'SESSION_TICK_REJECTED',
  );
}

export async function claimOfflineEarningsOnline(params: {
  sid: string;
  txId?: string;
  clientNowMs?: number;
}): Promise<{
  usedServer: boolean;
  rejected?: boolean;
  error?: string;
  code?: string;
  restriction?: EconomyRestrictionInfo;
  serverNowMs?: number;
  credited?: number;
  awaySec?: number;
  wasCapped?: boolean;
  equivalentOnlineEarnings?: number;
  offlineRate?: number;
  capSec?: number;
  nextCash?: number;
  nextGems?: number;
  nextBuddyCoins?: number;
  walletRev?: number;
}> {
  return postEconomyEndpoint<{
    serverNowMs?: number;
    credited?: number;
    awaySec?: number;
    wasCapped?: boolean;
    equivalentOnlineEarnings?: number;
    offlineRate?: number;
    capSec?: number;
    nextCash?: number;
    nextGems?: number;
    nextBuddyCoins?: number;
    walletRev?: number;
  }>(
    '/api/economy/claim-offline',
    params,
    'OFFLINE_CLAIM_REJECTED',
  );
}

export { fetchOlderDmMessagesSpark, subscribeActivePeerProfiles };

export async function sendFriendRequestActionOnline(params: {
  action: 'send' | 'accept' | 'reject' | 'cancel';
  targetUid?: string;
  requestId?: string;
  serverOffsetMs?: number;
}) {
  return sendFriendRequestSpark(params);
}

export async function removeFriendOnline(targetUid: string) {
  return removeFriendSpark(targetUid);
}

export async function blockPlayerOnline(
  targetUid: string,
  action: 'block' | 'unblock' = 'block',
  serverOffsetMs = 0,
) {
  return blockPlayerSpark(targetUid, action, serverOffsetMs);
}

export async function reportPlayerOnline(params: {
  targetUid: string;
  reason: string;
  details?: string;
  serverOffsetMs?: number;
}) {
  return reportPlayerSpark(params);
}

export async function claimBuddyStreakOnline(params: {
  pairId?: string;
  friendUids?: string[];
  explicitClaim?: boolean;
  txId?: string;
} = {}): Promise<{
  ok: boolean;
  code?: string;
  error?: string;
  todayKey?: string;
  buddyCoins?: number;
  nextBuddyCoins?: number;
  awardedToday?: boolean;
  alreadyClaimedToday?: boolean;
  eligiblePairId?: string;
  walletRev?: number;
}> {
  const headers = await getBearerAuthHeaders({ 'Content-Type': 'application/json' });
  if (!headers) return { ok: false, code: 'UNAUTHENTICATED', error: 'Sign in required.' };
  try {
    const res = await fetch('/api/economy/claim-buddy-streak', {
      method: 'POST',
      headers,
      body: JSON.stringify(params),
    });
    const isJson = (res.headers.get('content-type') || '').toLowerCase().includes('application/json');
    const data = isJson ? ((await res.json().catch(() => null)) as Record<string, unknown> | null) : null;
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        code: typeof data?.code === 'string' ? data.code : `HTTP_${res.status}`,
        error: typeof data?.error === 'string' ? data.error : 'Unable to verify Buddy Streak reward.',
      };
    }
    return data as {
      ok: boolean;
      todayKey?: string;
      buddyCoins?: number;
      nextBuddyCoins?: number;
      awardedToday?: boolean;
      alreadyClaimedToday?: boolean;
      eligiblePairId?: string;
      walletRev?: number;
    };
  } catch {
    return { ok: false, code: 'NETWORK_ERROR', error: 'Network error verifying Buddy Streak reward.' };
  }
}

export async function syncBuddyCoinsOnline(): Promise<{
  ok: boolean;
  buddyCoins?: number;
  walletRev?: number;
  reconciled?: boolean;
  isAdmin?: boolean;
}> {
  const headers = await getBearerAuthHeaders({ 'Content-Type': 'application/json' });
  if (!headers) return { ok: false };
  try {
    const res = await fetch('/api/economy/sync-buddy-coins', {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    });
    const isJson = (res.headers.get('content-type') || '').toLowerCase().includes('application/json');
    const data = isJson ? ((await res.json().catch(() => null)) as Record<string, unknown> | null) : null;
    if (!res.ok || !data?.ok) return { ok: false };
    return data as {
      ok: boolean;
      buddyCoins?: number;
      walletRev?: number;
      reconciled?: boolean;
      isAdmin?: boolean;
    };
  } catch {
    return { ok: false };
  }
}

export type BuddyCoinFlagStatus =
  | 'flagged_for_review'
  | 'reviewed_cleared'
  | 'reviewed_monitoring'
  | 'resolved';

export interface BuddyCoinFlagEntry {
  flagId: string;
  uid: string;
  username?: string;
  code: string;
  severity: 'low' | 'medium' | 'high';
  status: BuddyCoinFlagStatus;
  reason: string;
  evidence?: Record<string, unknown>;
  createdAtMs: number;
  updatedAtMs: number;
  reviewedByUid?: string;
  reviewedByEmail?: string;
  adminNote?: string;
}

export interface BuddyCoinTxEntry {
  txId: string;
  uid: string;
  direction: 'earn' | 'spend';
  amount: number;
  signedDelta: number;
  source: string;
  sourceLabel: string;
  targetId: string;
  previousBalance: number;
  updatedBalance: number;
  createdAtMs: number;
  meta?: Record<string, unknown>;
}

export interface BuddyCoinAdminInspection {
  uid: string;
  found: boolean;
  username?: string;
  countryName?: string;
  authoritativeBuddyCoins?: number;
  walletBuddyCoins?: number | null;
  publicProfileBuddyCoins?: number | null;
  saveBuddyCoins?: number | null;
  inSync?: boolean;
  transactions: BuddyCoinTxEntry[];
  flags: BuddyCoinFlagEntry[];
}

export interface BuddyCoinAdminResponse {
  ok: boolean;
  code?: string;
  error?: string;
  serverNowMs?: number;
  flags?: BuddyCoinFlagEntry[];
  playerInspection?: BuddyCoinAdminInspection | null;
}

export async function fetchBuddyCoinAdminOnline(lookup?: string): Promise<BuddyCoinAdminResponse> {
  const headers = await getBearerAuthHeaders();
  if (!headers) return { ok: false, code: 'UNAUTHENTICATED', error: 'Sign in required.' };
  try {
    const qs = lookup?.trim() ? `?lookup=${encodeURIComponent(lookup.trim())}` : '';
    const res = await fetch(`/api/economy/buddy-coin-admin${qs}`, {
      method: 'GET',
      headers,
      cache: 'no-store',
    });
    const isJson = (res.headers.get('content-type') || '').toLowerCase().includes('application/json');
    const data = isJson ? ((await res.json().catch(() => null)) as BuddyCoinAdminResponse | null) : null;
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        code: data?.code || `HTTP_${res.status}`,
        error: data?.error || `Inspector unavailable (${res.status}).`,
      };
    }
    return data;
  } catch {
    return { ok: false, code: 'NETWORK_ERROR', error: 'Network error loading Buddy Coins inspector.' };
  }
}

export async function reviewBuddyCoinFlagOnline(params: {
  flagId: string;
  status: BuddyCoinFlagStatus;
  adminNote?: string;
}): Promise<{ ok: boolean; error?: string; flag?: BuddyCoinFlagEntry }> {
  const headers = await getBearerAuthHeaders({ 'Content-Type': 'application/json' });
  if (!headers) return { ok: false, error: 'Sign in required.' };
  try {
    const res = await fetch('/api/economy/buddy-coin-admin', {
      method: 'POST',
      headers,
      body: JSON.stringify(params),
    });
    const isJson = (res.headers.get('content-type') || '').toLowerCase().includes('application/json');
    const data = isJson
      ? ((await res.json().catch(() => null)) as { ok?: boolean; error?: string; flag?: BuddyCoinFlagEntry } | null)
      : null;
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.error || `Failed to update flag (${res.status}).` };
    }
    return { ok: true, flag: data.flag };
  } catch {
    return { ok: false, error: 'Network error updating review status.' };
  }
}

export async function sendDirectMessageOnline(params: {
  toUid: string;
  text: string;
  clientMsgId?: string;
  serverOffsetMs?: number;
}) {
  const res = await sendDirectMessageSpark(params);
  if (!res.rejected && res.streakCompletedToday && res.pairId) {
    const claim = await claimBuddyStreakOnline({
      pairId: res.pairId,
      explicitClaim: false,
    });
    if (claim.ok) {
      return {
        ...res,
        buddyCoinAwardedToSender: Boolean(claim.awardedToday),
        nextBuddyCoins:
          typeof claim.buddyCoins === 'number' ? claim.buddyCoins : res.nextBuddyCoins,
        walletRev: typeof claim.walletRev === 'number' ? claim.walletRev : res.walletRev,
      };
    }
  }
  return res;
}

export async function markDmThreadReadOnline(
  targetUid: string,
  loadedUnreadMsgs: Array<{ id: string; from: string; readBy?: Record<string, boolean>; status?: string }> = [],
) {
  return markDmThreadReadSpark(targetUid, loadedUnreadMsgs);
}

export async function checkBuddyStreaksOnline(
  friendUids: string[] = [],
  options: { sid?: string; serverOffsetMs?: number } = {},
) {
  const serverRes = await claimBuddyStreakOnline({
    friendUids,
    explicitClaim: false,
  });
  if (serverRes.ok) {
    return {
      usedServer: true as const,
      todayKey: serverRes.todayKey,
      buddyCoins: serverRes.buddyCoins,
      walletRev: serverRes.walletRev,
      awardedToday: serverRes.awardedToday,
      alreadyClaimedToday: serverRes.alreadyClaimedToday,
      eligiblePairId: serverRes.eligiblePairId,
    };
  }
  return checkBuddyStreaksSpark({
    friendUids,
    sid: options.sid,
    serverOffsetMs: options.serverOffsetMs,
  });
}

// ==================== CETY REWARDED AI PROMO ADS & MILESTONES API ====================

export interface AdsStatusPayload {
  ok: boolean;
  adminConfigured: boolean;
  adminConfigIssue?: string | null;
  authApiKeyConfigured?: boolean;
  aiPromoOperational: boolean;
  freePlanOnly: boolean;
  dailyLimit: number;
  globalDailyLimit: number;
  timezone: string;
  serverNowMs: number;
  karachiDayKey: string;
  nextResetAtMs: number;
  msUntilReset: number;
  contactEmailConfigured: boolean;
}

export interface AdsProgressPayload {
  ok: boolean;
  uid: string;
  cumulativeVerifiedAds: number;
  todayVerifiedAds: number;
  dailyLimit: number;
  remainingToday: number;
  karachiDayKey: string;
  serverNowMs: number;
  nextResetAtMs: number;
  msUntilReset: number;
  claims: Record<
    AdMilestoneId,
    { claimed: boolean; choice?: string | null; claimedAt?: unknown }
  >;
  status?: AdsStatusPayload;
}

function isAbortErr(err: unknown, signal?: AbortSignal): boolean {
  return Boolean(
    signal?.aborted ||
      (err && typeof err === 'object' && 'name' in err && (err as { name?: string }).name === 'AbortError'),
  );
}

export function resetAdsSyncCache(keyPrefix?: string): void {
  sharedAdsCoordinator.clear(keyPrefix);
}

export async function fetchAdsStatusOnline(options?: {
  signal?: AbortSignal;
  force?: boolean;
}): Promise<AdsStatusPayload | null> {
  const res = await sharedAdsCoordinator.run<AdsStatusPayload>({
    key: 'ads-status',
    force: options?.force,
    signal: options?.signal,
    successTtlMs: 5_000,
    errorCooldownMs: 15_000,
    maxTransientRetries: 1,
    execute: async (attemptSignal) => {
      try {
        const resp = await fetch('/api/ads/status', {
          method: 'GET',
          headers: { 'X-Cety-App-Version': CURRENT_APP_VERSION },
          cache: 'no-store',
          signal: attemptSignal,
        });
        const contentType = (resp.headers.get('content-type') || '').toLowerCase();
        const isJson = contentType.includes('application/json');
        const data = isJson ? ((await resp.json().catch(() => null)) as AdsStatusPayload | null) : null;
        notifyServerVersionResponse(resp, data as unknown as { code?: unknown; requiredAppVersion?: unknown; error?: unknown } | null);
        if (!resp.ok || !data?.ok) {
          return {
            ok: false,
            status: resp.status,
            code: `HTTP_${resp.status}`,
            error: `Status unavailable (${resp.status}).`,
          };
        }
        return { ok: true, status: resp.status, data };
      } catch (err) {
        if (isAbortErr(err, attemptSignal)) {
          return { ok: false, aborted: true };
        }
        return { ok: false, code: 'NETWORK_ERROR', error: 'Network error fetching ads status.' };
      }
    },
  });
  return res.ok && res.data ? res.data : null;
}

export async function fetchAdsProgressOnline(options?: {
  signal?: AbortSignal;
  force?: boolean;
}): Promise<{
  ok: boolean;
  aborted?: boolean;
  status?: number;
  code?: string;
  data?: AdsProgressPayload;
  error?: string;
}> {
  if (options?.signal?.aborted) {
    return { ok: false, aborted: true };
  }
  const currentUid = auth?.currentUser?.uid;
  if (!currentUid) {
    return { ok: false, status: 401, code: 'UNAUTHENTICATED', error: 'Authentication required to fetch ads progress.' };
  }

  return sharedAdsCoordinator.run<AdsProgressPayload>({
    key: `ads-progress:${currentUid}`,
    force: options?.force,
    signal: options?.signal,
    successTtlMs: 2_000,
    errorCooldownMs: 12_000,
    maxTransientRetries: 2,
    execute: async (attemptSignal) => {
      const headers = await getBearerAuthHeaders();
      if (!headers) {
        return {
          ok: false,
          status: 401,
          code: 'UNAUTHENTICATED',
          error: 'Authentication required to fetch ads progress.',
        };
      }
      try {
        const res = await fetch('/api/ads/progress', {
          method: 'GET',
          headers,
          cache: 'no-store',
          signal: attemptSignal,
        });
        const contentType = (res.headers.get('content-type') || '').toLowerCase();
        const isJson = contentType.includes('application/json');
        const json = isJson
          ? ((await res.json().catch(() => null)) as (AdsProgressPayload & { code?: string; error?: string; requiredAppVersion?: string }) | null)
          : null;
        notifyServerVersionResponse(res, json);
        if (!res.ok || !json?.ok) {
          return {
            ok: false,
            status: res.status,
            code: json?.code || `HTTP_${res.status}`,
            error:
              json?.error ||
              (res.status === 401
                ? 'Your authentication session expired or was rejected. Please sign in again.'
                : res.status === 403
                  ? 'Access to ads progress was denied (HTTP 403).'
                  : res.status >= 500
                    ? `Unable to load ads progress (HTTP ${res.status}). The ads progress service is temporarily unavailable.`
                    : `Unable to load ads progress (${res.status}).`),
          };
        }
        return { ok: true, status: res.status, data: json };
      } catch (err) {
        if (isAbortErr(err, attemptSignal)) {
          return { ok: false, aborted: true };
        }
        return {
          ok: false,
          code: 'NETWORK_ERROR',
          error: 'Network error while loading ads progress. Please check your connection and try again.',
        };
      }
    },
  });
}

export async function claimAdMilestoneOnline(params: {
  milestoneId: AdMilestoneId;
  choice?: AdWeeklySubscriptionChoice;
  sid: string;
  txId?: string;
}): Promise<{
  ok: boolean;
  error?: string;
  milestoneId?: AdMilestoneId;
  buddyCoinsAdded?: number;
  diamondsAdded?: number;
  subscriptionGranted?: {
    choice: AdWeeklySubscriptionChoice;
    label: string;
    startAt: number;
    exp: number;
    extended: boolean;
  } | null;
  nextCash?: number;
  nextGems?: number;
  nextBuddyCoins?: number;
  nextSub?: GameState['sub'];
  nextQueueSub?: GameState['queueSub'];
  walletRev?: number;
}> {
  const headers = await getBearerAuthHeaders({ 'Content-Type': 'application/json' });
  if (!headers) {
    return { ok: false, error: 'Sign in with your cloud account to claim ad milestones.' };
  }
  const txId = params.txId || createClientTxId('adms');
  try {
    const res = await fetch('/api/ads/claim-milestone', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        milestoneId: params.milestoneId,
        ...(params.choice ? { choice: params.choice } : {}),
        sid: params.sid,
        txId,
      }),
    });
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const isJson = contentType.includes('application/json');
    const json = isJson
      ? ((await res.json().catch(() => null)) as Record<string, unknown> | null)
      : null;
    if (!res.ok || !json?.ok) {
      return {
        ok: false,
        error: String(json?.error || `Ad milestone claim rejected (${res.status}).`),
      };
    }
    sharedAdsCoordinator.clear('ads-progress:');
    return {
      ok: true,
      milestoneId: json.milestoneId as AdMilestoneId,
      buddyCoinsAdded: typeof json.buddyCoinsAdded === 'number' ? json.buddyCoinsAdded : 0,
      diamondsAdded: typeof json.diamondsAdded === 'number' ? json.diamondsAdded : 0,
      subscriptionGranted:
        (json.subscriptionGranted as {
          choice: AdWeeklySubscriptionChoice;
          label: string;
          startAt: number;
          exp: number;
          extended: boolean;
        } | null) || null,
      nextCash: typeof json.nextCash === 'number' ? json.nextCash : undefined,
      nextGems: typeof json.nextGems === 'number' ? json.nextGems : undefined,
      nextBuddyCoins: typeof json.nextBuddyCoins === 'number' ? json.nextBuddyCoins : undefined,
      nextSub: (json.nextSub as GameState['sub']) || undefined,
      nextQueueSub: (json.nextQueueSub as GameState['queueSub']) || undefined,
      walletRev: typeof json.walletRev === 'number' ? json.walletRev : undefined,
    };
  } catch {
    return { ok: false, error: 'Network error while claiming ad milestone.' };
  }
}

export interface AdsReconcilePayload {
  ok: boolean;
  code?: string;
  error?: string;
  cumulativeVerifiedAds?: number;
  todayVerifiedAds?: number;
  dailyLimit?: number;
  remainingToday?: number;
  syncedAdCountDelta?: number;
  grantedMilestones?: AdMilestoneId[];
  diamondsAdded?: number;
  buddyCoinsAdded?: number;
  pendingSubscriptionChoice?: boolean;
  claims?: AdsProgressPayload['claims'];
  nextCash?: number;
  nextGems?: number;
  nextBuddyCoins?: number;
  walletRev?: number;
  serverNowMs?: number;
}

export async function reconcileAdRewardsOnline(params: {
  sid: string;
  claimMissing?: boolean;
  txId?: string;
}): Promise<AdsReconcilePayload> {
  const headers = await getBearerAuthHeaders({ 'Content-Type': 'application/json' });
  if (!headers) {
    return {
      ok: false,
      code: 'UNAUTHENTICATED',
      error: 'Sign in with your cloud account to reconcile ad progress.',
    };
  }
  const txId = params.txId || createClientTxId('adrec');
  try {
    const res = await fetch('/api/ads/reconcile', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        sid: params.sid,
        claimMissing: params.claimMissing !== false,
        txId,
      }),
    });
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const isJson = contentType.includes('application/json');
    const json = isJson
      ? ((await res.json().catch(() => null)) as AdsReconcilePayload | null)
      : null;
    if (!res.ok || !json?.ok) {
      return {
        ok: false,
        code: json?.code || `HTTP_${res.status}`,
        error: String(json?.error || `Ad reconciliation failed (${res.status}).`),
      };
    }
    sharedAdsCoordinator.clear('ads-progress:');
    sharedAdsCoordinator.clear('ai-state:');
    return json;
  } catch {
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      error: 'Network error while reconciling ad rewards.',
    };
  }
}

// ==================== CETY AI PROMOTIONAL VIDEO ADS API ====================

export async function fetchAiAdsStateOnline(options?: {
  signal?: AbortSignal;
  force?: boolean;
}): Promise<{
  ok: boolean;
  aborted?: boolean;
  status?: number;
  code?: string;
  data?: AiAdSystemStatePayload;
  error?: string;
}> {
  if (options?.signal?.aborted) {
    return { ok: false, aborted: true };
  }
  const currentUid = auth?.currentUser?.uid || 'anon';
  return sharedAdsCoordinator.run<AiAdSystemStatePayload>({
    key: `ai-state:${currentUid}`,
    force: options?.force,
    signal: options?.signal,
    successTtlMs: 2_000,
    errorCooldownMs: 12_000,
    maxTransientRetries: 2,
    execute: async (attemptSignal) => {
      const headers = (await getBearerAuthHeaders()) || {
        'X-Cety-App-Version': CURRENT_APP_VERSION,
      };
      try {
        const res = await fetch('/api/ads/ai-state', {
          method: 'GET',
          headers,
          cache: 'no-store',
          signal: attemptSignal,
        });
        const isJson = (res.headers.get('content-type') || '').toLowerCase().includes('application/json');
        const json = isJson
          ? ((await res.json().catch(() => null)) as (AiAdSystemStatePayload & { code?: string; error?: string; requiredAppVersion?: string }) | null)
          : null;
        notifyServerVersionResponse(res, json);
        if (!res.ok || !json?.ok) {
          return {
            ok: false,
            status: res.status,
            code: json?.code || `HTTP_${res.status}`,
            error:
              json?.error ||
              (res.status === 401
                ? 'Your authentication session expired or was rejected. Please sign in again.'
                : res.status === 403
                  ? 'Access to promotional video state was denied (HTTP 403).'
                  : `Unable to load CETY AI promotional videos (HTTP ${res.status}).`),
          };
        }
        return { ok: true, status: res.status, data: json };
      } catch (err) {
        if (isAbortErr(err, attemptSignal)) {
          return { ok: false, aborted: true };
        }
        return { ok: false, code: 'NETWORK_ERROR', error: 'Network error while loading CETY AI promotional videos.' };
      }
    },
  });
}

export async function reserveAiAdSlotOnline(videoId: string): Promise<{
  ok: boolean;
  code?: string;
  error?: string;
  session?: AiAdActiveSessionInfo;
  globalInventory?: AiAdGlobalInventory;
  restriction?: AiAdRestrictionInfo;
}> {
  const headers = await getBearerAuthHeaders({ 'Content-Type': 'application/json' });
  if (!headers) {
    return { ok: false, code: 'UNAUTHENTICATED', error: 'Sign in with your cloud account to watch AI promotional videos.' };
  }
  try {
    const res = await fetch('/api/ads/ai-reserve', {
      method: 'POST',
      headers,
      body: JSON.stringify({ videoId }),
    });
    const isJson = (res.headers.get('content-type') || '').toLowerCase().includes('application/json');
    const json = isJson ? ((await res.json().catch(() => null)) as Record<string, unknown> | null) : null;
    if (!res.ok || !json?.ok) {
      return {
        ok: false,
        code: typeof json?.code === 'string' ? json.code : `HTTP_${res.status}`,
        error: String(json?.error || `Unable to reserve advertisement slot (${res.status}).`),
        restriction: (json?.restriction as AiAdRestrictionInfo | undefined) || undefined,
      };
    }
    sharedAdsCoordinator.clear('ai-state:');
    return {
      ok: true,
      session: json.session as AiAdActiveSessionInfo,
      globalInventory: json.globalInventory as AiAdGlobalInventory,
    };
  } catch {
    return { ok: false, code: 'NETWORK_ERROR', error: 'Network error while reserving global advertisement slot.' };
  }
}

export async function reportAiAdProgressOnline(sessionId: string, currentTimeSec: number): Promise<{
  ok: boolean;
  code?: string;
  error?: string;
  maxReportedSec?: number;
  restriction?: AiAdRestrictionInfo;
}> {
  const headers = await getBearerAuthHeaders({ 'Content-Type': 'application/json' });
  if (!headers) {
    return { ok: false, code: 'UNAUTHENTICATED', error: 'Authentication required.' };
  }
  try {
    const res = await fetch('/api/ads/ai-progress', {
      method: 'POST',
      headers,
      body: JSON.stringify({ sessionId, currentTimeSec }),
    });
    const isJson = (res.headers.get('content-type') || '').toLowerCase().includes('application/json');
    const json = isJson ? ((await res.json().catch(() => null)) as Record<string, unknown> | null) : null;
    if (!res.ok || !json?.ok) {
      return {
        ok: false,
        code: typeof json?.code === 'string' ? json.code : `HTTP_${res.status}`,
        error: String(json?.error || `Progress check rejected (${res.status}).`),
        restriction: (json?.restriction as AiAdRestrictionInfo | undefined) || undefined,
      };
    }
    return {
      ok: true,
      maxReportedSec: typeof json.maxReportedSec === 'number' ? json.maxReportedSec : undefined,
    };
  } catch {
    return { ok: false, code: 'NETWORK_ERROR', error: 'Network error reporting playback progress.' };
  }
}

export async function completeAiAdSessionOnline(
  sessionId: string,
  videoId: string,
  watchedSec: number,
): Promise<{
  ok: boolean;
  code?: string;
  message?: string;
  error?: string;
  globalInventory?: AiAdGlobalInventory;
  restriction?: AiAdRestrictionInfo;
}> {
  const headers = await getBearerAuthHeaders({ 'Content-Type': 'application/json' });
  if (!headers) {
    return { ok: false, code: 'UNAUTHENTICATED', error: 'Authentication required.' };
  }
  try {
    const res = await fetch('/api/ads/ai-complete', {
      method: 'POST',
      headers,
      body: JSON.stringify({ sessionId, videoId, watchedSec }),
    });
    const isJson = (res.headers.get('content-type') || '').toLowerCase().includes('application/json');
    const json = isJson ? ((await res.json().catch(() => null)) as Record<string, unknown> | null) : null;
    if (!res.ok || !json?.ok) {
      return {
        ok: false,
        code: typeof json?.code === 'string' ? json.code : `HTTP_${res.status}`,
        error: String(json?.error || `Completion verification rejected (${res.status}).`),
        restriction: (json?.restriction as AiAdRestrictionInfo | undefined) || undefined,
      };
    }
    sharedAdsCoordinator.clear('ai-state:');
    sharedAdsCoordinator.clear('ads-progress:');
    return {
      ok: true,
      message: String(json.message || 'Advertisement completed successfully.'),
      globalInventory: json.globalInventory as AiAdGlobalInventory,
    };
  } catch {
    return { ok: false, code: 'NETWORK_ERROR', error: 'Network error while verifying ad completion.' };
  }
}

export async function endAiAdSessionOnline(
  sessionId: string,
  outcome: 'cancelled' | 'failed',
  reason?: string,
): Promise<{ ok: boolean; error?: string }> {
  const headers = await getBearerAuthHeaders({ 'Content-Type': 'application/json' });
  if (!headers) return { ok: false, error: 'Authentication required.' };
  try {
    const res = await fetch('/api/ads/ai-session-end', {
      method: 'POST',
      headers,
      body: JSON.stringify({ sessionId, outcome, ...(reason ? { reason } : {}) }),
    });
    const isJson = (res.headers.get('content-type') || '').toLowerCase().includes('application/json');
    const json = isJson ? ((await res.json().catch(() => null)) as Record<string, unknown> | null) : null;
    if (res.ok && json?.ok) {
      sharedAdsCoordinator.clear('ai-state:');
      return { ok: true };
    }
    return { ok: false, error: String(json?.error || `Failed to release ad slot (${res.status}).`) };
  } catch {
    return { ok: false, error: 'Network error while releasing advertisement slot.' };
  }
}

export async function submitAiAdAppealOnline(message: string): Promise<{
  ok: boolean;
  unlocked?: boolean;
  message?: string;
  error?: string;
  restriction?: AiAdRestrictionInfo;
}> {
  const headers = await getBearerAuthHeaders({ 'Content-Type': 'application/json' });
  if (!headers) {
    return { ok: false, error: 'Authentication required.' };
  }
  try {
    const res = await fetch('/api/ads/ai-appeal', {
      method: 'POST',
      headers,
      body: JSON.stringify({ message }),
    });
    const isJson = (res.headers.get('content-type') || '').toLowerCase().includes('application/json');
    const json = isJson ? ((await res.json().catch(() => null)) as Record<string, unknown> | null) : null;
    if (!res.ok || !json?.ok) {
      return { ok: false, error: String(json?.error || `Unable to submit appeal (${res.status}).`) };
    }
    sharedAdsCoordinator.clear('ai-state:');
    return {
      ok: true,
      unlocked: Boolean(json.unlocked),
      message: typeof json.message === 'string' ? json.message : undefined,
      restriction: (json.restriction as AiAdRestrictionInfo | undefined) || undefined,
    };
  } catch {
    return { ok: false, error: 'Network error while submitting restriction appeal.' };
  }
}

export async function fetchAiAdAdminListOnline(): Promise<{
  ok: boolean;
  videos?: AiAdVideoMeta[];
  globalInventory?: AiAdGlobalInventory;
  error?: string;
}> {
  const headers = await getBearerAuthHeaders();
  if (!headers) return { ok: false, error: 'Authentication required.' };
  try {
    const res = await fetch('/api/ads/ai-admin', {
      method: 'GET',
      headers,
      cache: 'no-store',
    });
    const isJson = (res.headers.get('content-type') || '').toLowerCase().includes('application/json');
    const json = isJson ? ((await res.json().catch(() => null)) as Record<string, unknown> | null) : null;
    if (!res.ok || !json?.ok) {
      return { ok: false, error: String(json?.error || `Admin list unavailable (${res.status}).`) };
    }
    return {
      ok: true,
      videos: (json.videos as AiAdVideoMeta[]) || [],
      globalInventory: json.globalInventory as AiAdGlobalInventory,
    };
  } catch {
    return { ok: false, error: 'Network error loading admin video catalog.' };
  }
}

export async function postAiAdAdminActionOnline(payload: {
  action: 'upsert' | 'validate-server' | 'confirm-validation' | 'publish' | 'unpublish' | 'delete';
  videoId?: string;
  video?: {
    id: string;
    title: string;
    description: string;
    theme: AiAdTheme;
    videoUrl: string;
    thumbnailUrl: string;
    durationSec: number;
    codec?: string;
  };
  browserProof?: AiAdBrowserCheckProof;
}): Promise<{ ok: boolean; video?: AiAdVideoMeta; error?: string }> {
  const headers = await getBearerAuthHeaders({ 'Content-Type': 'application/json' });
  if (!headers) return { ok: false, error: 'Authentication required.' };
  try {
    const res = await fetch('/api/ads/ai-admin', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    const isJson = (res.headers.get('content-type') || '').toLowerCase().includes('application/json');
    const json = isJson ? ((await res.json().catch(() => null)) as Record<string, unknown> | null) : null;
    if (!res.ok || !json?.ok) {
      return {
        ok: false,
        video: (json?.video as AiAdVideoMeta | undefined) || undefined,
        error: String(json?.error || `Admin action rejected (${res.status}).`),
      };
    }
    sharedAdsCoordinator.clear('ai-state:');
    return {
      ok: true,
      video: (json.video as AiAdVideoMeta | undefined) || undefined,
    };
  } catch {
    return { ok: false, error: 'Network error performing admin video action.' };
  }
}

// ==================== SEASONAL EVENTS SYSTEM API ====================

export interface EventsOverviewResponse {
  ok: boolean;
  code?: string;
  error?: string;
  serverNowMs?: number;
  isAdmin?: boolean;
  activeEvents?: EventConfig[];
  upcomingEvents?: EventConfig[];
  completedEvents?: EventConfig[];
  draftEvents?: EventConfig[];
  selectedEventId?: string | null;
  participant?: EventParticipantState | null;
  activeWeekIndex?: 1 | 2 | 3 | 4;
  weekBounds?: EventWeekBounds[];
  weeklyWinners?: EventWeeklyWinnerRecord[];
  leaderboardRows?: EventLeaderboardRow[];
  totalParticipants?: number;
  myStandingRank?: number | null;
  myStanding?: EventLeaderboardRow | null;
  restriction?: EconomyRestrictionInfo;
  adaptive?: {
    analysis: PlayerProgressionAnalysis;
    dayKey: string;
    missions: AdaptiveMissionDef[];
    quests: AdaptiveQuestDef[];
  };
  crateCatalog?: readonly EventCrateDef[];
  itemCatalog?: readonly EventConsumableItemDef[];
  eligibleSubscriptions?: EligibleSevenDaySubscriptionOption[];
  claimedCanonicalKeys?: string[];
  permanentClaimHistory?: PermanentRewardClaimRecord[];
}

export interface EventMutationResponse {
  ok: boolean;
  idempotentReplay?: boolean;
  code?: string;
  error?: string;
  serverNowMs?: number;
  activeWeekIndex?: 1 | 2 | 3 | 4;
  weekIndex?: 1 | 2 | 3 | 4;
  participant?: EventParticipantState;
  leaderboardRow?: EventLeaderboardRow;
  leaderboardRows?: EventLeaderboardRow[];
  totalParticipants?: number;
  myStandingRank?: number | null;
  myStanding?: EventLeaderboardRow | null;
  ledgerEntry?: EventPointLedgerEntry;
  winner?: EventWeeklyWinnerRecord;
  awardedRank?: 1 | 2 | 3;
  rewardKind?: 'buddy_coins' | 'diamonds' | 'cash';
  rewardAmount?: number;
  rewardLabel?: string;
  buddyCoinsAwarded?: number;
  diamondsAwarded?: number;
  cashAwarded?: number;
  grantedCrateId?: EventCrateId | null;
  subscriptionClaim?: EventSubscriptionRewardClaim | null;
  lockedMission?: LockedMissionRecord;
  alreadyLocked?: boolean;
  crate?: EventCrateDef;
  drop?: EventCrateDropEntry;
  rollBps?: number;
  applied?: {
    cashGranted: number;
    diamondsGranted: number;
    itemsGranted: Record<string, number>;
    stickersGranted: string[];
    cosmeticsGranted: string[];
  };
  historyEntry?: EventCrateOpenHistoryEntry;
  itemId?: string;
  effectSummary?: string;
  save?: Partial<GameState>;
  nextCash?: number;
  nextGems?: number;
  nextBuddyCoins?: number;
  walletRev?: number;
  restriction?: EconomyRestrictionInfo;
  claimedCanonicalKeys?: string[];
  claimRecord?: PermanentRewardClaimRecord;
}

export interface EventLeaderboardResponse {
  ok: boolean;
  code?: string;
  error?: string;
  serverNowMs?: number;
  eventId?: string;
  weekIndex?: 1 | 2 | 3 | 4;
  activeWeekIndex?: 1 | 2 | 3 | 4;
  weekBound?: EventWeekBounds;
  prizeBuddyCoins?: number;
  rows?: EventLeaderboardRow[];
  totalParticipants?: number;
  myStandingRank?: number | null;
  myStanding?: EventLeaderboardRow | null;
  weeklyWinners?: EventWeeklyWinnerRecord[];
}

export interface EventHistoryResponse {
  ok: boolean;
  code?: string;
  error?: string;
  serverNowMs?: number;
  eventId?: string;
  ledger?: EventPointLedgerEntry[];
  weeklyWinners?: EventWeeklyWinnerRecord[];
}

export interface EventAdminAuditResponse {
  ok: boolean;
  code?: string;
  error?: string;
  serverNowMs?: number;
  events?: EventConfig[];
  simulation?: EventEconomySimulationResult | null;
  auditLog?: EventAuditLogEntry[];
  suspicious?: EventSuspiciousEntry[];
  recentLedger?: EventPointLedgerEntry[];
}

async function callEventsApi<T extends { ok: boolean; code?: string; error?: string }>(
  action: string,
  method: 'GET' | 'POST',
  payload?: Record<string, unknown>,
  query?: string,
): Promise<T> {
  const headers = await getBearerAuthHeaders(
    method === 'POST' ? { 'Content-Type': 'application/json' } : undefined,
  );
  if (!headers) {
    return {
      ok: false,
      code: 'UNAUTHENTICATED',
      error: 'Sign in with your cloud account to participate in live seasonal events.',
    } as T;
  }
  try {
    const url = `/api/events/${encodeURIComponent(action)}${query ? `?${query}` : ''}`;
    const res = await fetch(url, {
      method,
      headers,
      ...(method === 'POST' ? { body: JSON.stringify(payload || {}) } : { cache: 'no-store' }),
    });
    const isJson = (res.headers.get('content-type') || '').toLowerCase().includes('application/json');
    const json = isJson ? ((await res.json().catch(() => null)) as T | null) : null;
    notifyServerVersionResponse(
      res,
      json as unknown as { code?: unknown; requiredAppVersion?: unknown; error?: unknown } | null,
    );
    if (!res.ok || !json?.ok) {
      return {
        ...(json || {}),
        ok: false,
        code: json?.code || `HTTP_${res.status}`,
        error: json?.error || `Event request failed (${res.status}).`,
      } as T;
    }
    return json;
  } catch {
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      error: 'Network error connecting to the CETY Events service.',
    } as T;
  }
}

export function fetchEventsOverviewOnline(eventId?: string): Promise<EventsOverviewResponse> {
  const q = eventId ? `eventId=${encodeURIComponent(eventId)}` : undefined;
  return callEventsApi<EventsOverviewResponse>('overview', 'GET', undefined, q);
}

export function acceptEventMissionOnline(payload: {
  eventId: string;
  missionId?: string;
  questId?: string;
  stepId?: string;
  clientNowMs?: number;
}): Promise<EventMutationResponse> {
  return callEventsApi<EventMutationResponse>('accept-mission', 'POST', payload);
}

export function verifyEventMissionOnline(payload: {
  eventId: string;
  missionId: string;
  weekIndex?: 1 | 2 | 3 | 4;
  txId: string;
  sid: string;
  clientNowMs?: number;
}): Promise<EventMutationResponse> {
  return callEventsApi<EventMutationResponse>('verify-mission', 'POST', payload);
}

export function verifyEventQuestStepOnline(payload: {
  eventId: string;
  questId: string;
  stepId: string;
  weekIndex?: 1 | 2 | 3 | 4;
  txId: string;
  sid: string;
  clientNowMs?: number;
}): Promise<EventMutationResponse> {
  return callEventsApi<EventMutationResponse>('verify-quest-step', 'POST', payload);
}

export function claimEventMilestoneOnline(payload: {
  eventId: string;
  milestoneId: string;
  subscriptionChoice?: string;
  txId: string;
  sid: string;
  clientNowMs?: number;
}): Promise<EventMutationResponse> {
  return callEventsApi<EventMutationResponse>('claim-milestone', 'POST', payload);
}

export function openEventCrateOnline(payload: {
  eventId: string;
  crateId: EventCrateId;
  txId: string;
  sid: string;
  clientNowMs?: number;
}): Promise<EventMutationResponse> {
  return callEventsApi<EventMutationResponse>('open-crate', 'POST', payload);
}

export function useEventItemOnline(payload: {
  eventId: string;
  itemId: string;
  txId: string;
  sid: string;
  clientNowMs?: number;
}): Promise<EventMutationResponse> {
  return callEventsApi<EventMutationResponse>('use-item', 'POST', payload);
}

export function fetchEventLeaderboardOnline(
  eventId: string,
  weekIndex?: 1 | 2 | 3 | 4,
): Promise<EventLeaderboardResponse> {
  const q = `eventId=${encodeURIComponent(eventId)}${weekIndex ? `&weekIndex=${weekIndex}` : ''}`;
  return callEventsApi<EventLeaderboardResponse>('leaderboard', 'GET', undefined, q);
}

export function claimEventWeeklyWinnerOnline(payload: {
  eventId: string;
  weekIndex: 1 | 2 | 3 | 4;
  txId: string;
  sid: string;
  clientNowMs?: number;
}): Promise<EventMutationResponse> {
  return callEventsApi<EventMutationResponse>('claim-weekly-winner', 'POST', payload);
}

export function fetchEventHistoryOnline(eventId: string): Promise<EventHistoryResponse> {
  return callEventsApi<EventHistoryResponse>(
    'history',
    'GET',
    undefined,
    `eventId=${encodeURIComponent(eventId)}`,
  );
}

export function fetchEventAdminAuditOnline(eventId?: string): Promise<EventAdminAuditResponse> {
  return callEventsApi<EventAdminAuditResponse>(
    'admin-audit',
    'GET',
    undefined,
    eventId ? `eventId=${encodeURIComponent(eventId)}` : undefined,
  );
}

export function saveEventAdminOnline(event: EventConfig): Promise<{
  ok: boolean;
  code?: string;
  error?: string;
  event?: EventConfig;
  simulation?: EventEconomySimulationResult;
  serverNowMs?: number;
}> {
  return callEventsApi('admin-save', 'POST', { event });
}

export function runEventAdminActionOnline(payload: {
  eventId: string;
  action:
    | 'publish'
    | 'pause'
    | 'resume'
    | 'close'
    | 'simulate'
    | 'finalize_week'
    | 'disqualify_player'
    | 'resolve_suspicious';
  weekIndex?: number;
  forceFinalize?: boolean;
  entryId?: string;
  targetUid?: string;
  reason?: string;
}): Promise<{
  ok: boolean;
  code?: string;
  error?: string;
  event?: EventConfig;
  simulation?: EventEconomySimulationResult;
  winner?: EventWeeklyWinnerRecord;
  serverNowMs?: number;
}> {
  return callEventsApi('admin-action', 'POST', payload);
}
// ===== PRIVATE OWNER CO-ADMIN API CLIENT =====
// Add this block to the END of the existing src/firebase/api.ts file.

async function getOwnerCoAdminBearerHeaders(): Promise<Record<string, string> | null> {
  const user = auth?.currentUser;
  if (!user) return null;
  const token = await user.getIdToken();
  return {
    Authorization: `Bearer ${token}`,
    'X-Cety-App-Version': CURRENT_APP_VERSION,
  };
}

export interface OwnerCoAdminAccount {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName: string;
  disabled: boolean;
  providerIds: string[];
  createdAt: string | null;
  lastSignIn: string | null;
  username: string;
  countryCode: string;
  countryName: string;
  level: number | null;
  rank: number | null;
  gdp: number | null;
  cash: number | null;
  gems: number | null;
}

interface OwnerCoAdminApiResult {
  ok: boolean;
  authorized?: boolean;
  code?: string;
  error?: string;
  accounts?: OwnerCoAdminAccount[];
  nextPageToken?: string | null;
}

async function readOwnerCoAdminResponse(res: Response): Promise<OwnerCoAdminApiResult> {
  const isJson = (res.headers.get('content-type') || '').toLowerCase().includes('application/json');
  const data = isJson
    ? ((await res.json().catch(() => null)) as OwnerCoAdminApiResult | null)
    : null;

  if (!res.ok || !data?.ok) {
    return {
      ok: false,
      authorized: false,
      code: data?.code || `HTTP_${res.status}`,
      error: data?.error || 'The private player-management service is unavailable.',
    };
  }
  return data;
}

export async function fetchOwnerCoAdminAccessOnline(): Promise<{
  ok: boolean;
  authorized: boolean;
  code?: string;
  error?: string;
}> {
  const headers = await getOwnerCoAdminBearerHeaders();
  if (!headers) return { ok: false, authorized: false, code: 'SIGNED_OUT' };

  try {
    const res = await fetch('/api/owner-admin/access', { method: 'GET', headers });
    const data = await readOwnerCoAdminResponse(res);
    return {
      ok: data.ok,
      authorized: Boolean(data.authorized),
      code: data.code,
      error: data.error,
    };
  } catch {
    return { ok: false, authorized: false, code: 'NETWORK_ERROR' };
  }
}

export async function fetchOwnerCoAdminAccountsOnline(pageToken?: string): Promise<{
  ok: boolean;
  accounts: OwnerCoAdminAccount[];
  nextPageToken?: string | null;
  error?: string;
}> {
  const headers = await getOwnerCoAdminBearerHeaders();
  if (!headers) return { ok: false, accounts: [], error: 'Please sign in again.' };

  const queryString = pageToken ? `?pageToken=${encodeURIComponent(pageToken)}` : '';
  try {
    const res = await fetch(`/api/owner-admin/accounts${queryString}`, { method: 'GET', headers });
    const data = await readOwnerCoAdminResponse(res);
    return {
      ok: data.ok,
      accounts: Array.isArray(data.accounts) ? data.accounts : [],
      nextPageToken: data.nextPageToken,
      error: data.error,
    };
  } catch {
    return { ok: false, accounts: [], error: 'Network error loading player accounts.' };
  }
}

