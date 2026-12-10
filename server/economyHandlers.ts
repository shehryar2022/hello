import crypto from 'node:crypto';
import {
  BOOSTERS,
  CLOUD_MAX_RANK,
  OFFLINE_CAP_SEC,
  OFFLINE_RATE,
  QUEUE_SUBSCRIPTIONS,
  SUBSCRIPTIONS,
} from '../src/game/constants.js';
import { applyBuyQueueSubscription, MAX_PLAYER_LEVEL } from '../src/game/economy.js';
import { COSMETIC_BUNDLES, VALID_THEME_ID_SET } from '../src/game/cosmetics.js';
import { auditLegacyBalance, clampCurrency, safeFinite } from '../src/game/numberSafety.js';
import {
  applyBuyBooster,
  applyBuyCosmeticBundle,
  applyBuyCosmeticItem,
  applyStartThemeTrial,
  applyBuyRank,
  applyBuyStickerWithDiamonds,
  applyBuySubscription,
  applyClaimAchievement,
  applyClaimDailyQuest,
  applyClaimDailySlot,
  applyClaimWeeklyMission,
  applyOfflineEarnings,
  buyStickerCrate,
  calculateGdp,
  calculateIncome,
  claimChallenge,
  claimMilestone,
  claimSubscriptionDaily,
  cleanSavePayload,
  cleanStickersMap,
  dayKeyFor,
  getActiveSubscription,
  getEquippedCosmetics,
  isThemeOwned,
  migrateState,
  playerLevel,
  resolveExpiredThemeTrial,
  rewardsDayKey,
  sanitizeCosmeticIdField,
  sanitizeThemeTrialState,
  totalBuildings,
  weekKeyFor,
} from '../src/game/rules.js';
import {
  DEFAULT_WINTER_FESTIVAL_CONFIG,
  WINTER_FESTIVAL_ID,
  type EventConfig,
  type EventParticipantState,
  type EventPointLedgerEntry,
} from '../src/game/events.js';
import {
  buildStandardRewardMetadata,
  canonicalDocIdFromKey,
  collectHistoricalCanonicalClaims,
  getStandardRewardCanonicalKey,
  getStandardRewardLockKeys,
  type PermanentRewardClaimRecord,
} from '../src/game/rewardIdentity.js';
import type { GameState, GameThemeId, ThemeTrialDurationKey, ThemeTrialState } from '../src/game/types.js';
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
  type DbDocSnapshot,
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
import {
  evaluateBuddyCoinAnomalies,
  makeBuddyCoinTxId,
  readRecentBuddyCoinTxsSafe,
  recordBuddyCoinTxInTx,
  writeBuddyCoinFlagsSafe,
} from './buddyCoinService.js';

export interface EconomyHandlerDeps {
  verifyAuth?: (authHeader: string | undefined) => Promise<VerifiedBearerAuth | null>;
  createDb?: (idToken: string) => DbAdapter;
  isAdminConfigured?: () => boolean;
  nowFn?: () => number;
  rng?: () => number;
}

export const ECONOMY_RESTRICTION_DURATION_MS = 30 * 60 * 1000; // 30 minutes server-authoritative

export interface EconomyRestrictionStatus {
  restricted: boolean;
  reason: string;
  violationCode: string;
  restrictedAtMs: number;
  restrictedUntilMs: number;
  remainingMs: number;
  justExpired: boolean;
  violationCount: number;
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
  | 'theme_trial'
  | 'reward_claim'
  | 'subscription'
  | 'queue_subscription'
  | 'booster'
  | 'sticker_crate'
  | 'sticker_unlock'
  | 'offline_claim';

class EconomyError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly extra?: Record<string, unknown>;

  constructor(code: string, message: string, status = 400, extra?: Record<string, unknown>) {
    super(message);
    this.code = code;
    this.status = status;
    this.extra = extra;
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
  opts?: { requireAdmin?: boolean },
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

  if (opts?.requireAdmin !== false && !hasServerAdminPrivileges(deps)) {
    const diag = getAdminConfigDiagnostic();
    sendJson(res, 503, {
      ok: false,
      code: 'ADMIN_NOT_CONFIGURED',
      error:
        diag.issue ||
        'Server Firebase Admin credentials are missing. Configure FIREBASE_PROJECT_ID=pakora-tab and FIREBASE_SERVICE_ACCOUNT_JSON (or FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY) in Vercel Environment Variables and redeploy.',
      adminConfigIssue: diag.issue,
    });
    return null;
  }

  const createDb = deps?.createDb || getServerFirestoreAdapter;
  return { auth, body, db: createDb(auth.idToken) };
}

function hasServerAdminPrivileges(deps?: EconomyHandlerDeps): boolean {
  if (deps?.isAdminConfigured) return Boolean(deps.isAdminConfigured());
  if (deps?.createDb) return true;
  try {
    return isServiceAccountConfigured();
  } catch {
    return false;
  }
}

function emptyEconomyRestriction(violationCount = 0, justExpired = false): EconomyRestrictionStatus {
  return {
    restricted: false,
    reason: '',
    violationCode: '',
    restrictedAtMs: 0,
    restrictedUntilMs: 0,
    remainingMs: 0,
    justExpired,
    violationCount,
  };
}

function parseEconomyRestrictionSnap(
  restrictionSnap: DbDocSnapshot,
  abuseSnap: DbDocSnapshot | undefined,
  nowMs: number,
): EconomyRestrictionStatus {
  const abuseData = abuseSnap?.exists && abuseSnap.data ? abuseSnap.data : {};
  const abuseCount = Math.max(0, capNum(abuseData.violationCount, 10_000));
  if (!restrictionSnap.exists || !restrictionSnap.data) {
    return emptyEconomyRestriction(abuseCount, false);
  }
  const d = restrictionSnap.data;
  const active = Boolean(d.active);
  const restrictedAtMs = capNum(d.restrictedAtMs, 1e14);
  const restrictedUntilMs = capNum(d.restrictedUntilMs, 1e14);
  const vCount = Math.max(abuseCount, capNum(d.violationCount, 10_000));
  if (active && restrictedUntilMs > nowMs) {
    return {
      restricted: true,
      reason: String(
        d.reason ||
          'A confirmed economy exploit bypass triggered a 30-minute temporary income and claim restriction.',
      ),
      violationCode: String(d.violationCode || 'ECONOMY_BYPASS'),
      restrictedAtMs,
      restrictedUntilMs,
      remainingMs: restrictedUntilMs - nowMs,
      justExpired: false,
      violationCount: vCount,
    };
  }
  const justExpired = active && restrictedUntilMs > 0 && nowMs >= restrictedUntilMs;
  return emptyEconomyRestriction(vCount, justExpired);
}

function extractClientAppVersion(req: ApiRequest): string {
  const raw = req.headers?.['x-cety-app-version'];
  const s = Array.isArray(raw) ? String(raw[0] || '') : typeof raw === 'string' ? raw : '';
  return s.trim().slice(0, 32);
}

export interface SecuritySyncDiagnostic {
  detectionId: string;
  serverTimestampMs: number;
  sessionId: string;
  previousSessionId: string;
  authoritativeStartMs: number;
  authoritativePrevTickMs: number;
  authoritativeEndMs: number;
  expectedElapsedSec: number;
  observedDeltaSec: number;
  syncStatus: 'confirmed_violation' | 'resynced_discrepancy' | 'session_handoff' | 'idempotent_replay';
  kind: string;
  requestId: string;
  tickSeq: number;
  appVersion: string;
  reason: string;
  confidence: 'high' | 'medium' | 'low';
}

const DISCREPANCY_CORROBORATION_WINDOW_MS = 15 * 60 * 1000;

function applyEconomyViolationRestrictionInTx(params: {
  tx: DbTx;
  uid: string;
  abuseSnap: DbDocSnapshot;
  nowMs: number;
  code: string;
  reason: string;
  evidence: Record<string, unknown>;
  canWriteServerDocs: boolean;
  diagnostic?: Partial<SecuritySyncDiagnostic>;
}): EconomyRestrictionStatus {
  const { tx, uid, abuseSnap, nowMs, code, reason, evidence, canWriteServerDocs, diagnostic } = params;
  const prevData = abuseSnap.exists && abuseSnap.data ? abuseSnap.data : {};
  const prevCount = capNum(prevData.violationCount, 10_000);
  const nextCount = prevCount + 1;
  const prevRecent = Array.isArray(prevData.recentViolations) ? prevData.recentViolations.slice(-14) : [];
  const prevDiscrepancies = Array.isArray(prevData.recentSyncDiscrepancies)
    ? prevData.recentSyncDiscrepancies.slice(-20)
    : [];
  const prevDiscrepancyCount = capNum(prevData.discrepancyCount, 100_000);
  const violationId = `viol_${Math.floor(nowMs)}_${crypto.randomBytes(4).toString('hex')}`;
  const restrictedUntilMs = Math.floor(nowMs) + ECONOMY_RESTRICTION_DURATION_MS;
  const cleanCode = sanitizeDocId(code, 48);
  const cleanReason = String(reason).slice(0, 180);

  const structuredDiagnostic: SecuritySyncDiagnostic = {
    detectionId: violationId,
    serverTimestampMs: Math.floor(nowMs),
    sessionId: String(diagnostic?.sessionId || ''),
    previousSessionId: String(diagnostic?.previousSessionId || ''),
    authoritativeStartMs: Math.floor(Number(diagnostic?.authoritativeStartMs) || 0),
    authoritativePrevTickMs: Math.floor(Number(diagnostic?.authoritativePrevTickMs) || 0),
    authoritativeEndMs: Math.floor(Number(diagnostic?.authoritativeEndMs) || nowMs),
    expectedElapsedSec: Number(diagnostic?.expectedElapsedSec) || 0,
    observedDeltaSec: Number(diagnostic?.observedDeltaSec) || 0,
    syncStatus: 'confirmed_violation',
    kind: cleanCode,
    requestId: String(diagnostic?.requestId || ''),
    tickSeq: Math.floor(Number(diagnostic?.tickSeq) || 0),
    appVersion: String(diagnostic?.appVersion || ''),
    reason: cleanReason,
    confidence: 'high',
  };

  const entry = {
    violationId,
    code: cleanCode,
    reason: cleanReason,
    createdAtMs: Math.floor(nowMs),
    restrictedUntilMs,
    confidence: 'high' as const,
    sessionId: structuredDiagnostic.sessionId,
    requestId: structuredDiagnostic.requestId,
  };

  if (canWriteServerDocs) {
    tx.set(`players/${uid}/economyViolations/${violationId}`, {
      ...entry,
      uid,
      evidence: {
        ...evidence,
        diagnostic: structuredDiagnostic,
      },
    });
    tx.set(`players/${uid}/private/economyAbuse`, {
      uid,
      violationCount: nextCount,
      recentViolations: [...prevRecent, entry],
      discrepancyCount: prevDiscrepancyCount,
      recentSyncDiscrepancies: prevDiscrepancies,
      ...(prevData.lastDiscrepancyAtMs ? { lastDiscrepancyAtMs: prevData.lastDiscrepancyAtMs } : {}),
      lastViolationAtMs: Math.floor(nowMs),
      updatedAtMs: Math.floor(nowMs),
    });
    tx.set(`players/${uid}/private/economyRestriction`, {
      uid,
      active: true,
      reason: entry.reason,
      violationCode: entry.code,
      restrictedAtMs: Math.floor(nowMs),
      restrictedUntilMs,
      violationCount: nextCount,
      updatedAtMs: Math.floor(nowMs),
    });
  }

  return {
    restricted: true,
    reason: entry.reason,
    violationCode: entry.code,
    restrictedAtMs: Math.floor(nowMs),
    restrictedUntilMs,
    remainingMs: ECONOMY_RESTRICTION_DURATION_MS,
    justExpired: false,
    violationCount: nextCount,
  };
}

function buildUpdatedAbuseDocWithDiscrepancy(params: {
  uid: string;
  abuseSnap: DbDocSnapshot;
  nowMs: number;
  diagnostic: Omit<SecuritySyncDiagnostic, 'detectionId' | 'serverTimestampMs'>;
}): Record<string, unknown> {
  const { uid, abuseSnap, nowMs, diagnostic } = params;
  const prevData = abuseSnap.exists && abuseSnap.data ? abuseSnap.data : {};
  const prevViolations = Array.isArray(prevData.recentViolations) ? prevData.recentViolations.slice(-14) : [];
  const prevDiscrepancies = Array.isArray(prevData.recentSyncDiscrepancies)
    ? prevData.recentSyncDiscrepancies.slice(-19)
    : [];
  const prevDiscrepancyCount = capNum(prevData.discrepancyCount, 100_000);
  const detectionId = `disc_${Math.floor(nowMs)}_${crypto.randomBytes(4).toString('hex')}`;

  const entry: SecuritySyncDiagnostic = {
    ...diagnostic,
    detectionId,
    serverTimestampMs: Math.floor(nowMs),
  };

  return {
    uid,
    violationCount: capNum(prevData.violationCount, 10_000),
    recentViolations: prevViolations,
    ...(prevData.lastViolationAtMs ? { lastViolationAtMs: prevData.lastViolationAtMs } : {}),
    discrepancyCount: prevDiscrepancyCount + 1,
    recentSyncDiscrepancies: [...prevDiscrepancies, entry],
    lastDiscrepancyAtMs: Math.floor(nowMs),
    updatedAtMs: Math.floor(nowMs),
  };
}

async function readEconomyRestrictionSafe(
  db: DbAdapter,
  uid: string,
  nowMs: number,
  canWriteServerDocs: boolean,
): Promise<EconomyRestrictionStatus> {
  const [rSnap, aSnap] = await Promise.all([
    db.getDoc(`players/${uid}/private/economyRestriction`).catch((err) => {
      if (isFirestorePermissionDenied(err)) return { exists: false } as DbDocSnapshot;
      throw err;
    }),
    canWriteServerDocs
      ? db.getDoc(`players/${uid}/private/economyAbuse`).catch((err) => {
          if (isFirestorePermissionDenied(err)) return { exists: false } as DbDocSnapshot;
          throw err;
        })
      : Promise.resolve({ exists: false } as DbDocSnapshot),
  ]);
  const status = parseEconomyRestrictionSnap(rSnap, aSnap, nowMs);
  if (status.justExpired && canWriteServerDocs) {
    await db
      .setDoc(`players/${uid}/private/economyRestriction`, {
        uid,
        active: false,
        reason: '',
        violationCode: '',
        restrictedAtMs: 0,
        restrictedUntilMs: 0,
        clearedAtMs: Math.floor(nowMs),
        violationCount: status.violationCount,
        updatedAtMs: Math.floor(nowMs),
      })
      .catch(() => null);
  }
  return status;
}

function handleEconomyFailure(
  res: ApiResponse,
  err: unknown,
  fallbackCode: string,
  deps?: EconomyHandlerDeps,
): void {
  if (err instanceof EconomyError) {
    sendJson(res, err.status, {
      ok: false,
      code: err.code,
      error: err.message,
      ...(err.extra || {}),
    });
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
    if (!hasServerAdminPrivileges(deps)) {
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
  sendJson(res, 500, { ok: false, code: 'ECONOMY_SERVER_ERROR', error: 'Failed to process economy action.' });
}

interface HydratedPlayerContext {
  state: GameState;
  walletCash: number;
  walletGems: number;
  walletBuddyCoins: number;
  lastBuddyClaimDay?: string;
  walletRev: number;
  walletSid: string;
}

function reconcileAuthoritativeThemeTrial(
  state: GameState,
  sessionDoc: Record<string, unknown> | undefined,
  nowMs: number,
): GameState {
  const isOwnedFn = (tid: GameThemeId): boolean => isThemeOwned(state, tid);
  const managed = Boolean(sessionDoc && sessionDoc.themeTrialManaged);
  if (managed) {
    const authTrial = sanitizeThemeTrialState(sessionDoc?.activeThemeTrial, isOwnedFn, nowMs);
    if (!authTrial) {
      return resolveExpiredThemeTrial(
        state.themeTrial ? { ...state, themeTrial: null } : state,
        nowMs,
      );
    }
    const paused =
      state.themeTrial && state.themeTrial.themeId === authTrial.themeId
        ? Boolean(state.themeTrial.paused)
        : Boolean(authTrial.paused);
    return {
      ...state,
      themeTrial: { ...authTrial, paused },
    };
  }
  return resolveExpiredThemeTrial(state, nowMs);
}

function hydrateAuthoritativeState(
  saveDoc: Record<string, unknown> | undefined,
  walletDoc: Record<string, unknown> | undefined,
  nowMs: number,
  sessionDoc?: Record<string, unknown> | undefined,
): HydratedPlayerContext {
  const rawSave = (saveDoc?.save && typeof saveDoc.save === 'object' ? saveDoc.save : {}) as Record<string, unknown>;
  const walletCash =
    walletDoc?.cash !== undefined ? capNum(walletDoc.cash, 1e13) : capNum(rawSave.cash, 1e13);
  const walletGems =
    walletDoc?.gems !== undefined ? capNum(walletDoc.gems, 1e9) : capNum(rawSave.gems, 1e9);
  const walletBuddyCoins =
    walletDoc?.buddyCoins !== undefined ? capBuddyCoins(walletDoc.buddyCoins) : capBuddyCoins(rawSave.buddyCoins);
  const lastBuddyClaimDay =
    typeof walletDoc?.lastBuddyClaimDay === 'string' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(walletDoc.lastBuddyClaimDay)
      ? walletDoc.lastBuddyClaimDay
      : undefined;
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
  let state = migrateState(mergedSave as Partial<GameState>, nowMs);
  state.cash = walletCash;
  state.gems = walletGems;
  state.buddyCoins = walletBuddyCoins;
  state.stk = walletStk;
  if (sessionDoc) {
    state = reconcileAuthoritativeThemeTrial(state, sessionDoc, nowMs);
  }

  return {
    state,
    walletCash,
    walletGems,
    walletBuddyCoins,
    ...(lastBuddyClaimDay ? { lastBuddyClaimDay } : {}),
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
      ...(ctx.lastBuddyClaimDay ? { lastBuddyClaimDay: ctx.lastBuddyClaimDay } : {}),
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
      buddyCoins: nextBuddyCoins,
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

  if (Math.abs(nextBuddyCoins - ctx.walletBuddyCoins) >= 0.05) {
    const bcTxId = txId ? `bc_${txId}` : makeBuddyCoinTxId(receiptKind, nowMs);
    const bcSource = receiptKind === 'subscription' ? 'subscription_purchase' : 'admin_sync';
    const bcLabel =
      receiptKind === 'subscription'
        ? `Subscription Purchase (${targetId})`
        : `Economy Adjustment (${receiptKind})`;
    recordBuddyCoinTxInTx({
      tx,
      uid,
      txId: bcTxId,
      source: bcSource,
      sourceLabel: bcLabel,
      targetId,
      previousBalance: ctx.walletBuddyCoins,
      updatedBalance: nextBuddyCoins,
      nowMs,
      meta: { receiptKind, ...(meta || {}) },
    });
  }

  return { nextCash, nextGems, nextBuddyCoins, nextStk, walletRev: nextRev, gdp };
}

async function checkIdempotentReplay(
  tx: DbTx,
  uid: string,
  txId: string | null,
  expectedKind: EconomyReceiptKind,
  expectedTargetId?: string,
): Promise<Record<string, unknown> | null> {
  if (!txId) return null;
  const snap = await tx.get(`players/${uid}/economyReceipts/${txId}`);
  if (!snap.exists || !snap.data) return null;
  const d = snap.data;
  if (d.kind !== expectedKind) {
    throw new EconomyError(
      'TX_ID_MISMATCH',
      'Transaction ID was already used for a different economy operation.',
      409,
    );
  }
  if (expectedTargetId !== undefined && String(d.targetId || '') !== expectedTargetId.slice(0, 96)) {
    throw new EconomyError(
      'TX_ID_MISMATCH',
      'Transaction ID does not match the requested operation target.',
      409,
    );
  }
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
      const replay = await checkIdempotentReplay(tx, auth.uid, txId, 'promote_rank', `rank_${targetRank}`);
      if (replay) return replay;

      const [saveSnap, walletSnap, playerSnap, restrictionSnap] = await Promise.all([
        tx.get(`saves/${auth.uid}`),
        tx.get(`players/${auth.uid}/private/wallet`),
        tx.get(`players/${auth.uid}`),
        tx.get(`players/${auth.uid}/private/economyRestriction`),
      ]);
      const restriction = parseEconomyRestrictionSnap(restrictionSnap, undefined, nowMs);
      if (restriction.restricted) {
        throw new EconomyError(
          'ECONOMY_RESTRICTED',
          restriction.reason,
          403,
          { restriction },
        );
      }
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
    handleEconomyFailure(res, err, 'RANK_PROMOTION_FAILED', deps);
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
      const replay = await checkIdempotentReplay(tx, auth.uid, txId, 'cosmetic_item', itemId);
      if (replay) return replay;

      const [saveSnap, walletSnap, playerSnap, receiptSnap, sessionSnap] = await Promise.all([
        tx.get(`saves/${auth.uid}`),
        tx.get(`players/${auth.uid}/private/wallet`),
        tx.get(`players/${auth.uid}`),
        tx.get(`players/${auth.uid}/cosmeticReceipts/${itemId}`),
        tx.get(`players/${auth.uid}/private/economySession`).catch(() => ({ exists: false } as DbDocSnapshot)),
      ]);
      if (!saveSnap.exists || !walletSnap.exists || !playerSnap.exists) {
        throw new EconomyError('PLAYER_NOT_READY', 'Player save or wallet not initialized.', 409);
      }
      if (receiptSnap.exists) {
        throw new EconomyError('ALREADY_OWNED', 'Cosmetic already owned.', 400);
      }

      const sessionData = sessionSnap.exists && sessionSnap.data ? sessionSnap.data : undefined;
      const ctx = hydrateAuthoritativeState(saveSnap.data, walletSnap.data, nowMs, sessionData);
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

      if (
        hasServerAdminPrivileges(deps) &&
        buyRes.item.category === 'theme' &&
        (ctx.state.themeTrial || sessionData?.activeThemeTrial)
      ) {
        tx.set(
          `players/${auth.uid}/private/economySession`,
          {
            ...(sessionData || {}),
            uid: auth.uid,
            activeThemeTrial: buyRes.state.themeTrial ?? null,
            themeTrialManaged: true,
            updatedAtMs: Math.floor(nowMs),
          },
          { merge: true },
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
        nextThemeTrial: buyRes.state.themeTrial ?? null,
        serverNowMs: Math.floor(nowMs),
        ...committed,
      };
    });

    sendJson(res, 200, out);
  } catch (err) {
    handleEconomyFailure(res, err, 'COSMETIC_PURCHASE_FAILED', deps);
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
      const replay = await checkIdempotentReplay(tx, auth.uid, txId, 'cosmetic_bundle', bundleId);
      if (replay) return replay;

      const bundleDef = COSMETIC_BUNDLES.find((b) => b.id === bundleId);
      const memberIds = bundleDef ? bundleDef.itemIds : [];
      const [saveSnap, walletSnap, playerSnap, sessionSnap, ...receiptSnaps] = await Promise.all([
        tx.get(`saves/${auth.uid}`),
        tx.get(`players/${auth.uid}/private/wallet`),
        tx.get(`players/${auth.uid}`),
        tx.get(`players/${auth.uid}/private/economySession`).catch(() => ({ exists: false } as DbDocSnapshot)),
        ...memberIds.map((id) => tx.get(`players/${auth.uid}/cosmeticReceipts/${id}`)),
      ]);
      if (!saveSnap.exists || !walletSnap.exists || !playerSnap.exists) {
        throw new EconomyError('PLAYER_NOT_READY', 'Player save or wallet not initialized.', 409);
      }

      const sessionData = sessionSnap.exists && sessionSnap.data ? sessionSnap.data : undefined;
      const ctx = hydrateAuthoritativeState(saveSnap.data, walletSnap.data, nowMs, sessionData);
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

      if (
        hasServerAdminPrivileges(deps) &&
        buyRes.state.themeTrial === null &&
        (ctx.state.themeTrial || sessionData?.activeThemeTrial)
      ) {
        tx.set(
          `players/${auth.uid}/private/economySession`,
          {
            ...(sessionData || {}),
            uid: auth.uid,
            activeThemeTrial: null,
            themeTrialManaged: true,
            updatedAtMs: Math.floor(nowMs),
          },
          { merge: true },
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
        nextThemeTrial: buyRes.state.themeTrial ?? null,
        serverNowMs: Math.floor(nowMs),
        ...committed,
      };
    });

    sendJson(res, 200, out);
  } catch (err) {
    handleEconomyFailure(res, err, 'BUNDLE_PURCHASE_FAILED', deps);
  }
}

// ==================== 3B. THEME TRIAL PURCHASE (2H / 3D) ====================

export async function handlePurchaseThemeTrial(
  req: ApiRequest,
  res: ApiResponse,
  deps?: EconomyHandlerDeps,
): Promise<void> {
  const prep = await prepareAuthorizedRequest(req, res, deps);
  if (!prep) return;
  const { auth, body, db } = prep;
  const nowMs = Math.floor((deps?.nowFn || Date.now)());
  const canWriteServerDocs = hasServerAdminPrivileges(deps);

  try {
    const rawThemeId = sanitizeDocId(body.themeId, 40) as GameThemeId;
    if (!rawThemeId || !VALID_THEME_ID_SET.has(rawThemeId)) {
      throw new EconomyError('INVALID_THEME_ID', 'Invalid theme ID.', 400);
    }
    const rawDur = String(body.durationKey ?? '').trim();
    if (rawDur !== '2h' && rawDur !== '3d') {
      throw new EconomyError('INVALID_TRIAL_DURATION', 'Trial duration must be 2h or 3d.', 400);
    }
    const durationKey = rawDur as ThemeTrialDurationKey;
    const txId = sanitizeOptionalTxId(body.txId);

    const out = await db.runTransaction(async (tx) => {
      const targetId = `trial_${durationKey}_${rawThemeId}`;
      const replay = await checkIdempotentReplay(tx, auth.uid, txId, 'theme_trial', targetId);
      if (replay) return replay;

      const [saveSnap, walletSnap, playerSnap, sessionSnap] = await Promise.all([
        tx.get(`saves/${auth.uid}`),
        tx.get(`players/${auth.uid}/private/wallet`),
        tx.get(`players/${auth.uid}`),
        tx.get(`players/${auth.uid}/private/economySession`).catch(() => ({ exists: false } as DbDocSnapshot)),
      ]);
      if (!saveSnap.exists || !walletSnap.exists || !playerSnap.exists) {
        throw new EconomyError('PLAYER_NOT_READY', 'Player save or wallet not initialized.', 409);
      }

      const sessionData = sessionSnap.exists && sessionSnap.data ? sessionSnap.data : undefined;
      const ctx = hydrateAuthoritativeState(saveSnap.data, walletSnap.data, nowMs, sessionData);
      const trialRes = applyStartThemeTrial(ctx.state, rawThemeId, durationKey, nowMs);
      if (!trialRes.ok || !trialRes.trial) {
        throw new EconomyError('THEME_TRIAL_REJECTED', trialRes.reason || 'Theme trial rejected.', 400);
      }

      if (canWriteServerDocs) {
        tx.set(
          `players/${auth.uid}/private/economySession`,
          {
            ...(sessionData || {}),
            uid: auth.uid,
            activeThemeTrial: trialRes.trial,
            themeTrialManaged: true,
            updatedAtMs: nowMs,
          },
          { merge: true },
        );
      }

      const committed = commitAuthoritativeMutation({
        tx,
        uid: auth.uid,
        ctx,
        nextState: trialRes.state,
        nowMs,
        sid: sanitizeSid(body.sid, ctx.walletSid),
        txId,
        receiptKind: 'theme_trial',
        targetId,
        meta: {
          themeId: rawThemeId,
          durationKey,
          diamondsPaid: trialRes.diamondsPaid,
          startedAtMs: trialRes.trial.startedAtMs,
          expiresAtMs: trialRes.trial.expiresAtMs,
          nextTheme: trialRes.state.theme,
          nextThemeTrial: trialRes.trial,
          serverNowMs: nowMs,
        },
      });

      return {
        ok: true,
        themeId: rawThemeId,
        durationKey,
        diamondsPaid: trialRes.diamondsPaid,
        nextTheme: trialRes.state.theme,
        nextThemeTrial: trialRes.trial,
        serverNowMs: nowMs,
        ...committed,
      };
    });

    sendJson(res, 200, out);
  } catch (err) {
    handleEconomyFailure(res, err, 'THEME_TRIAL_FAILED', deps);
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

    const rewardPeriodKey =
      kind === 'weekly_mission'
        ? activeWeek
        : kind === 'daily_slot'
          ? todayKey
          : kind === 'daily_quest' || kind === 'sub_daily'
            ? activeDay
            : 'once';
    const canonicalRewardKey = getStandardRewardCanonicalKey(kind, rewardId, rewardPeriodKey);
    const canonicalLockKeys = getStandardRewardLockKeys(kind, rewardId);
    const lockDocIds = canonicalLockKeys
      .map((key) => ({ key, docId: canonicalDocIdFromKey(key) }))
      .filter((entry) => entry.docId !== claimId);

    let precomputedRankPos = 999;
    if (kind === 'weekly_mission' || kind === 'daily_quest') {
      try {
        const playerPreSnap = await db.getDoc(`players/${auth.uid}`);
        const preGdp = Number(playerPreSnap.data?.gdp || 0);
        const topPlayers = await db.queryCollection('players', {
          orderByField: 'gdp',
          direction: 'DESC',
          limit: 100,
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
      const replay = await checkIdempotentReplay(tx, auth.uid, txId, 'reward_claim', claimId);
      if (replay) return replay;

      const [saveSnap, walletSnap, playerSnap, claimSnap, restrictionSnap, ...lockSnaps] = await Promise.all([
        tx.get(`saves/${auth.uid}`),
        tx.get(`players/${auth.uid}/private/wallet`),
        tx.get(`players/${auth.uid}`),
        tx.get(`players/${auth.uid}/rewardClaims/${claimId}`),
        tx.get(`players/${auth.uid}/private/economyRestriction`),
        ...lockDocIds.map((entry) => tx.get(`players/${auth.uid}/rewardClaims/${entry.docId}`)),
      ]);
      const restriction = parseEconomyRestrictionSnap(restrictionSnap, undefined, nowMs);
      if (restriction.restricted) {
        throw new EconomyError(
          'ECONOMY_RESTRICTED',
          restriction.reason,
          403,
          { restriction },
        );
      }
      if (!saveSnap.exists || !walletSnap.exists || !playerSnap.exists) {
        throw new EconomyError('PLAYER_NOT_READY', 'Player save or wallet not initialized.', 409);
      }
      if (claimSnap.exists || lockSnaps.some((snap) => snap.exists)) {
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
        if (ctx.state.achievements?.[rewardId]) {
          throw new EconomyError('ALREADY_CLAIMED', 'Achievement already permanently claimed.', 400);
        }
        const resAch = applyClaimAchievement(ctx.state, rewardId);
        if (!resAch.ok) {
          throw new EconomyError('REWARD_CLAIM_REJECTED', resAch.reason || 'Achievement claim rejected.', 400);
        }
        nextState = resAch.state;
        gemsAdded = resAch.gemsAdded;
        cashAdded = resAch.cashAdded;
      } else if (kind === 'milestone') {
        if (ctx.state.milestones?.[rewardId]) {
          throw new EconomyError('ALREADY_CLAIMED', 'Milestone already permanently claimed.', 400);
        }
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
        if (ctx.state.challenges?.[rewardId]) {
          throw new EconomyError('ALREADY_CLAIMED', 'Challenge already permanently claimed.', 400);
        }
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

      const periodKey = rewardPeriodKey;
      const effectiveTxId =
        txId || `rew_${Math.floor(nowMs)}_${crypto.randomBytes(4).toString('hex')}`;
      const metaDetails = buildStandardRewardMetadata({
        kind,
        rewardId: resolvedRewardId,
        cashAdded,
        gemsAdded,
        periodKey,
      });
      const summaryText = grantedStickerId
        ? `${metaDetails.rewardSummary} · Sticker ${grantedStickerId}`.slice(0, 180)
        : metaDetails.rewardSummary.slice(0, 180);

      const claimedAtMs = Math.floor(nowMs);
      const claimDocPayload: Record<string, unknown> = {
        uid: auth.uid,
        claimId,
        kind,
        rewardId: resolvedRewardId.slice(0, 96),
        periodKey,
        gemsAdded,
        cashAdded,
        buddyCoinsAdded: 0,
        canonicalRewardKey: metaDetails.canonicalRewardKey,
        canonicalLockKeys,
        txId: effectiveTxId,
        source: 'rewards',
        category: metaDetails.category,
        rewardType: metaDetails.rewardType,
        rewardQuantity: metaDetails.rewardQuantity,
        rewardSummary: summaryText,
        claimedAtMs,
        repeatable: metaDetails.repeatable,
        claimedAt: new Date(nowMs),
      };

      tx.set(
        `players/${auth.uid}/rewardClaims/${claimId}`,
        claimDocPayload,
        { requireMissing: true, serverTimestampFields: ['claimedAt'] },
      );

      if (!metaDetails.repeatable) {
        for (const entry of lockDocIds) {
          tx.set(
            `players/${auth.uid}/rewardClaims/${entry.docId}`,
            {
              uid: auth.uid,
              claimId: entry.docId,
              kind: 'canonical_lock',
              rewardId: resolvedRewardId.slice(0, 96),
              periodKey: 'once',
              gemsAdded: 0,
              cashAdded: 0,
              canonicalRewardKey: entry.key,
              canonicalLockKeys: [entry.key],
              txId: effectiveTxId,
              source: 'rewards',
              category: metaDetails.category,
              rewardSummary: summaryText,
              claimedAtMs,
              repeatable: false,
              claimedAt: new Date(nowMs),
            },
            { requireMissing: true, serverTimestampFields: ['claimedAt'] },
          );
        }
      }

      const claimRecord: PermanentRewardClaimRecord = {
        uid: auth.uid,
        claimId,
        kind,
        rewardId: resolvedRewardId,
        canonicalRewardKey: metaDetails.canonicalRewardKey,
        source: 'rewards',
        category: metaDetails.category,
        rewardType: metaDetails.rewardType,
        rewardQuantity: metaDetails.rewardQuantity,
        rewardSummary: summaryText,
        cashAdded,
        gemsAdded,
        buddyCoinsAdded: 0,
        periodKey,
        repeatable: metaDetails.repeatable,
        txId: effectiveTxId,
        claimedAtMs,
      };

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
          canonicalRewardKey: metaDetails.canonicalRewardKey,
          claimRecord,
          ...(grantedStickerId ? { grantedStickerId } : {}),
        },
      });

      return {
        ok: true,
        kind,
        rewardId: resolvedRewardId,
        gemsAdded,
        cashAdded,
        canonicalRewardKey: metaDetails.canonicalRewardKey,
        claimRecord,
        ...(grantedStickerId ? { grantedStickerId } : {}),
        ...committed,
      };
    });

    sendJson(res, 200, out);
  } catch (err) {
    handleEconomyFailure(res, err, 'REWARD_CLAIM_FAILED', deps);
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
    const canWriteServerDocs = hasServerAdminPrivileges(deps);
    const recentTxs = await readRecentBuddyCoinTxsSafe(db, auth.uid, 20);
    let auditUsername = '';
    let preWalletBc: number | null = null;
    let preSaveBc: number | null = null;
    let prePlayerBc: number | null = null;
    let postWalletBc = 0;

    const out = await db.runTransaction(async (tx) => {
      const replay = await checkIdempotentReplay(tx, auth.uid, txId, 'subscription', subDef.id);
      if (replay) return replay;

      const [saveSnap, walletSnap, playerSnap] = await Promise.all([
        tx.get(`saves/${auth.uid}`),
        tx.get(`players/${auth.uid}/private/wallet`),
        tx.get(`players/${auth.uid}`),
      ]);
      if (!saveSnap.exists || !walletSnap.exists || !playerSnap.exists) {
        throw new EconomyError('PLAYER_NOT_READY', 'Player save or wallet not initialized.', 409);
      }

      auditUsername = String(playerSnap.data?.username || '').slice(0, 24);
      const rawSaveObj =
        saveSnap.data?.save && typeof saveSnap.data.save === 'object'
          ? (saveSnap.data.save as Record<string, unknown>)
          : undefined;
      preWalletBc =
        walletSnap.data?.buddyCoins !== undefined ? capBuddyCoins(walletSnap.data.buddyCoins) : null;
      preSaveBc = rawSaveObj?.buddyCoins !== undefined ? capBuddyCoins(rawSaveObj.buddyCoins) : null;
      prePlayerBc =
        playerSnap.data?.buddyCoins !== undefined ? capBuddyCoins(playerSnap.data.buddyCoins) : null;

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
      postWalletBc = committed.nextBuddyCoins;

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

    if (preWalletBc !== null) {
      const findings = evaluateBuddyCoinAnomalies({
        uid: auth.uid,
        nowMs,
        walletBalance: preWalletBc,
        saveBalance: preSaveBc,
        playerBalance: prePlayerBc,
        newDelta: postWalletBc - preWalletBc,
        source: 'subscription_purchase',
        recentTxs,
      });
      await writeBuddyCoinFlagsSafe({
        db,
        uid: auth.uid,
        username: auditUsername,
        findings,
        nowMs,
        canWriteServerDocs,
      });
    }

    sendJson(res, 200, out);
  } catch (err) {
    handleEconomyFailure(res, err, 'SUBSCRIPTION_FAILED', deps);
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
      const replay = await checkIdempotentReplay(tx, auth.uid, txId, 'queue_subscription', qDef.id);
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
    handleEconomyFailure(res, err, 'QUEUE_SUBSCRIPTION_FAILED', deps);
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
      const replay = await checkIdempotentReplay(tx, auth.uid, txId, 'booster', boosterDef.id);
      if (replay) return replay;

      const [saveSnap, walletSnap, playerSnap, restrictionSnap] = await Promise.all([
        tx.get(`saves/${auth.uid}`),
        tx.get(`players/${auth.uid}/private/wallet`),
        tx.get(`players/${auth.uid}`),
        tx.get(`players/${auth.uid}/private/economyRestriction`),
      ]);
      const restriction = parseEconomyRestrictionSnap(restrictionSnap, undefined, nowMs);
      if (restriction.restricted) {
        throw new EconomyError(
          'ECONOMY_RESTRICTED',
          restriction.reason,
          403,
          { restriction },
        );
      }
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
    handleEconomyFailure(res, err, 'BOOSTER_FAILED', deps);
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

    const expectedKind: EconomyReceiptKind = mode === 'diamond_unlock' ? 'sticker_unlock' : 'sticker_crate';
    const expectedTarget = mode === 'diamond_unlock' ? stickerId : mode;

    const out = await db.runTransaction(async (tx) => {
      const replay = await checkIdempotentReplay(tx, auth.uid, txId, expectedKind, expectedTarget);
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
    handleEconomyFailure(res, err, 'STICKER_PURCHASE_FAILED', deps);
  }
}

// ==================== 8. ECONOMY RESTRICTION STATUS & NON-DESTRUCTIVE BALANCE AUDIT ====================

export async function handleGetEconomyRestrictionStatus(
  req: ApiRequest,
  res: ApiResponse,
  deps?: EconomyHandlerDeps,
): Promise<void> {
  const prep = await prepareAuthorizedRequest(req, res, deps, { requireAdmin: false });
  if (!prep) return;
  const { auth, db } = prep;
  const nowMs = Math.floor((deps?.nowFn || Date.now)());
  const canWriteServerDocs = hasServerAdminPrivileges(deps);

  try {
    const [restriction, saveSnap, walletSnap, sessionSnap] = await Promise.all([
      readEconomyRestrictionSafe(db, auth.uid, nowMs, canWriteServerDocs),
      db.getDoc(`saves/${auth.uid}`).catch(() => ({ exists: false } as DbDocSnapshot)),
      db.getDoc(`players/${auth.uid}/private/wallet`).catch(() => ({ exists: false } as DbDocSnapshot)),
      db.getDoc(`players/${auth.uid}/private/economySession`).catch(() => ({ exists: false } as DbDocSnapshot)),
    ]);

    const rawSave = (saveSnap.data?.save && typeof saveSnap.data.save === 'object'
      ? saveSnap.data.save
      : {}) as Record<string, unknown>;
    const walletData = walletSnap.exists && walletSnap.data ? walletSnap.data : undefined;
    const sessionData = sessionSnap.exists && sessionSnap.data ? sessionSnap.data : undefined;
    const ctx = hydrateAuthoritativeState(saveSnap.data, walletData, nowMs, sessionData);
    const balanceAudit = auditLegacyBalance({
      cash: walletData?.cash ?? rawSave.cash ?? ctx.walletCash,
      gems: walletData?.gems ?? rawSave.gems ?? ctx.walletGems,
      rank: ctx.state.rank,
      totalBuildings: totalBuildings(ctx.state),
      realGdp: calculateGdp(ctx.state),
    });
    const reconciledTrial: ThemeTrialState | null = ctx.state.themeTrial ?? null;
    const themeTrialManaged = Boolean(sessionData?.themeTrialManaged);

    sendJson(res, 200, {
      ok: true,
      serverNowMs: nowMs,
      restriction,
      balanceAudit,
      activeThemeTrial: reconciledTrial,
      themeTrialManaged,
    });
  } catch (err) {
    handleEconomyFailure(res, err, 'RESTRICTION_STATUS_FAILED', deps);
  }
}

// ==================== 9. AUTHORITATIVE SESSION TICK & ANTI-BACKGROUND-MINING GUARD ====================

interface RecentSessionTickTxRecord {
  txId: string;
  sid: string;
  documentHidden: boolean;
  rawDeltaSec: number;
  nowMs: number;
  activeSecToday: number;
  syncStatus: 'ok' | 'resynced';
}

export async function handleSyncSessionTick(
  req: ApiRequest,
  res: ApiResponse,
  deps?: EconomyHandlerDeps,
): Promise<void> {
  const prep = await prepareAuthorizedRequest(req, res, deps);
  if (!prep) return;
  const { auth, body, db } = prep;
  const nowMs = Math.floor((deps?.nowFn || Date.now)());
  const canWriteServerDocs = hasServerAdminPrivileges(deps);

  try {
    const sid = sanitizeSid(body.sid);
    const txId = sanitizeOptionalTxId(body.txId);
    const clientTickSeq = capNum(body.tickSeq, 1e9);
    const appVersion = extractClientAppVersion(req);
    const syncReason = typeof body.syncReason === 'string' ? sanitizeDocId(body.syncReason, 40) : '';
    const documentHidden = Boolean(body.documentHidden);
    const rawDeltaSec = Number(body.clientActiveDeltaSec ?? 0);
    const rawTaxPool = Number(body.clientTaxPool ?? 0);
    const rawClientNowMs = body.clientNowMs !== undefined ? Number(body.clientNowMs) : nowMs;
    const rawPriceIndex = body.clientPriceIndex !== undefined ? Number(body.clientPriceIndex) : 100;

    if (
      !Number.isFinite(rawDeltaSec) ||
      !Number.isFinite(rawTaxPool) ||
      !Number.isFinite(rawPriceIndex) ||
      rawPriceIndex < 0 ||
      rawTaxPool < -1 ||
      rawDeltaSec < -5
    ) {
      if (canWriteServerDocs) {
        const restricted = await db.runTransaction(async (tx) => {
          const abuseSnap = await tx.get(`players/${auth.uid}/private/economyAbuse`);
          return applyEconomyViolationRestrictionInTx({
            tx,
            uid: auth.uid,
            abuseSnap,
            nowMs,
            code: 'INVALID_SESSION_TELEMETRY',
            reason: 'Corrupted or negative production tick telemetry detected.',
            evidence: { rawDeltaSec, rawTaxPool, rawPriceIndex },
            canWriteServerDocs,
            diagnostic: {
              sessionId: sid,
              previousSessionId: '',
              authoritativeStartMs: 0,
              authoritativePrevTickMs: 0,
              authoritativeEndMs: nowMs,
              expectedElapsedSec: 0,
              observedDeltaSec: Number.isFinite(rawDeltaSec) ? rawDeltaSec : -1,
              requestId: txId || '',
              tickSeq: clientTickSeq,
              appVersion,
            },
          });
        });
        throw new EconomyError('ECONOMY_RESTRICTED', restricted.reason, 403, { restriction: restricted });
      }
      throw new EconomyError('INVALID_SESSION_TELEMETRY', 'Invalid session tick parameters.', 400);
    }

    const out = await db.runTransaction(async (tx) => {
      const [saveSnap, walletSnap, restrictionSnap, sessionSnap, abuseSnap] = await Promise.all([
        tx.get(`saves/${auth.uid}`),
        tx.get(`players/${auth.uid}/private/wallet`),
        tx.get(`players/${auth.uid}/private/economyRestriction`),
        canWriteServerDocs
          ? tx.get(`players/${auth.uid}/private/economySession`)
          : Promise.resolve({ exists: false } as DbDocSnapshot),
        canWriteServerDocs
          ? tx.get(`players/${auth.uid}/private/economyAbuse`)
          : Promise.resolve({ exists: false } as DbDocSnapshot),
      ]);

      const restriction = parseEconomyRestrictionSnap(restrictionSnap, abuseSnap, nowMs);
      if (restriction.restricted) {
        throw new EconomyError('ECONOMY_RESTRICTED', restriction.reason, 403, { restriction });
      }

      if (!saveSnap.exists || !walletSnap.exists) {
        throw new EconomyError('PLAYER_NOT_READY', 'Player save or wallet not initialized.', 409);
      }

      const sessionData = sessionSnap.exists && sessionSnap.data ? sessionSnap.data : {};
      const recentTxList = Array.isArray(sessionData.recentTickTxIds)
        ? (sessionData.recentTickTxIds as RecentSessionTickTxRecord[])
        : [];
      if (txId) {
        const matchedTx = recentTxList.find((entry) => entry && entry.txId === txId);
        if (matchedTx) {
          const sameParams =
            matchedTx.sid === sid &&
            Boolean(matchedTx.documentHidden) === documentHidden &&
            Math.abs(Number(matchedTx.rawDeltaSec || 0) - rawDeltaSec) <= 1;
          if (!sameParams) {
            throw new EconomyError(
              'TX_ID_MISMATCH',
              'Transaction ID was already used for different session tick parameters.',
              409,
            );
          }
          return {
            ok: true,
            serverNowMs: nowMs,
            allowed: true,
            syncStatus: 'idempotent_replay' as const,
            idempotentReplay: true,
            restriction: emptyEconomyRestriction(restriction.violationCount, restriction.justExpired),
            activeSecToday: capNum(matchedTx.activeSecToday ?? sessionData.activeSecToday, 86_400),
          };
        }
      }

      const prevSid = sessionSnap.exists && typeof sessionData.sid === 'string' ? sanitizeSid(sessionData.sid, '') : '';
      const sessionStartedAtMs =
        capNum(sessionData.sessionStartedAtMs, 1e14) || capNum(sessionData.lastActiveTickMs, 1e14);
      const prevTickMs = capNum(sessionData.lastActiveTickMs, 1e14);
      const prevTickSeq = capNum(sessionData.tickSeq, 1e9);
      const prevAppVersion = typeof sessionData.appVersion === 'string' ? sessionData.appVersion.slice(0, 32) : '';
      const lastOfflineClaimMs = capNum(sessionData.lastOfflineClaimMs, 1e14);
      const prevTaxPool = Math.max(0, safeFinite(sessionData.lastTaxPool, 0));
      const prevTickHidden = Boolean(sessionData.lastTickHidden);
      const serverElapsedSec = prevTickMs > 0 ? Math.max(0, (nowMs - prevTickMs) / 1000) : 60;
      const reportedTaxPool = clampCurrency(rawTaxPool, 1e13, 0);
      const taxPoolDelta = sessionSnap.exists ? Math.max(0, reportedTaxPool - prevTaxPool) : 0;

      const isSameSession = Boolean(prevSid && prevSid === sid);
      const isAppUpdateHandoff = Boolean(appVersion && prevAppVersion && appVersion !== prevAppVersion);
      const isSessionHandoff = Boolean(prevSid && prevSid !== sid);
      const hasRecentOfflineClaimOverlap =
        lastOfflineClaimMs > 0 && (lastOfflineClaimMs >= prevTickMs - 5_000 || nowMs - lastOfflineClaimMs <= 60_000);
      const isStaleTickSeq = Boolean(isSameSession && clientTickSeq > 0 && prevTickSeq > 0 && clientTickSeq <= prevTickSeq);

      // 1. Detect forward client clock manipulation (> 5 minutes ahead of server time)
      if (Number.isFinite(rawClientNowMs) && rawClientNowMs > nowMs + 300_000) {
        const triggered = applyEconomyViolationRestrictionInTx({
          tx,
          uid: auth.uid,
          abuseSnap,
          nowMs,
          code: 'CLIENT_CLOCK_TAMPERING',
          reason: 'Client clock appears significantly ahead of server-authoritative time.',
          evidence: { rawClientNowMs, nowMs },
          canWriteServerDocs,
          diagnostic: {
            sessionId: sid,
            previousSessionId: prevSid,
            authoritativeStartMs: sessionStartedAtMs,
            authoritativePrevTickMs: prevTickMs,
            authoritativeEndMs: nowMs,
            expectedElapsedSec: serverElapsedSec,
            observedDeltaSec: rawDeltaSec,
            requestId: txId || '',
            tickSeq: clientTickSeq,
            appVersion,
          },
        });
        return { rejectedRestriction: triggered };
      }

      // 2. Background mining exploit detection: hidden tab attempting to accumulate production.
      // Allow the initial visible -> hidden transition flush tick and <3s duplicate bounce flushes,
      // while blocking active deltas > 2s or sustained hidden tax growth.
      if (documentHidden && (rawDeltaSec > 2 || (prevTickHidden && serverElapsedSec >= 3 && taxPoolDelta > 100))) {
        const triggered = applyEconomyViolationRestrictionInTx({
          tx,
          uid: auth.uid,
          abuseSnap,
          nowMs,
          code: 'BACKGROUND_MINING_BYPASS',
          reason: 'Background tab attempted to accumulate mining production while inactive.',
          evidence: { documentHidden, prevTickHidden, rawDeltaSec, taxPoolDelta, serverElapsedSec },
          canWriteServerDocs,
          diagnostic: {
            sessionId: sid,
            previousSessionId: prevSid,
            authoritativeStartMs: sessionStartedAtMs,
            authoritativePrevTickMs: prevTickMs,
            authoritativeEndMs: nowMs,
            expectedElapsedSec: serverElapsedSec,
            observedDeltaSec: rawDeltaSec,
            requestId: txId || '',
            tickSeq: clientTickSeq,
            appVersion,
          },
        });
        return { rejectedRestriction: triggered };
      }

      let syncStatus: 'ok' | 'resynced' = 'ok';
      let discrepancyDiagnostic: Omit<SecuritySyncDiagnostic, 'detectionId' | 'serverTimestampMs'> | null = null;

      // 3. Stale out-of-order tickSeq inside the same session: preserve newer server state cleanly without penalizing.
      if (isStaleTickSeq) {
        syncStatus = 'resynced';
        discrepancyDiagnostic = {
          sessionId: sid,
          previousSessionId: prevSid,
          authoritativeStartMs: sessionStartedAtMs,
          authoritativePrevTickMs: prevTickMs,
          authoritativeEndMs: nowMs,
          expectedElapsedSec: serverElapsedSec,
          observedDeltaSec: rawDeltaSec,
          syncStatus: 'resynced_discrepancy',
          kind: 'stale_tick_seq',
          requestId: txId || '',
          tickSeq: clientTickSeq,
          appVersion,
          reason: `Stale out-of-order tickSeq ${clientTickSeq} arrived after ${prevTickSeq}; preserved authoritative session state.`,
          confidence: 'low',
        };
        if (canWriteServerDocs) {
          tx.set(
            `players/${auth.uid}/private/economyAbuse`,
            buildUpdatedAbuseDocWithDiscrepancy({
              uid: auth.uid,
              abuseSnap,
              nowMs,
              diagnostic: discrepancyDiagnostic,
            }),
          );
          if (txId) {
            const nextRecentTx = [
              ...recentTxList.slice(-7),
              {
                txId,
                sid,
                documentHidden,
                rawDeltaSec,
                nowMs,
                activeSecToday: capNum(sessionData.activeSecToday, 86_400),
                syncStatus: 'resynced' as const,
              },
            ];
            tx.set(
              `players/${auth.uid}/private/economySession`,
              {
                ...sessionData,
                recentTickTxIds: nextRecentTx,
                updatedAtMs: nowMs,
              },
              { merge: true },
            );
          }
        }
        return {
          ok: true,
          serverNowMs: nowMs,
          allowed: true,
          syncStatus,
          restriction: emptyEconomyRestriction(restriction.violationCount, restriction.justExpired),
          activeSecToday: capNum(sessionData.activeSecToday, 86_400),
        };
      }

      // 4. Production timer manipulation audit (distinguish real speed hacks vs handoff/offline-claim/sync jitter)
      if (prevTickMs > 0 && rawDeltaSec > Math.max(45, serverElapsedSec + 30)) {
        const isLegitimateTransition =
          (isSessionHandoff || isAppUpdateHandoff || hasRecentOfflineClaimOverlap) && rawDeltaSec <= 600;

        if (isLegitimateTransition) {
          syncStatus = 'resynced';
          const reasonTag = isAppUpdateHandoff
            ? 'app_update_session_handoff'
            : isSessionHandoff
              ? 'session_handoff_overlap'
              : 'post_offline_claim_overlap';
          discrepancyDiagnostic = {
            sessionId: sid,
            previousSessionId: prevSid,
            authoritativeStartMs: sessionStartedAtMs,
            authoritativePrevTickMs: prevTickMs,
            authoritativeEndMs: nowMs,
            expectedElapsedSec: serverElapsedSec,
            observedDeltaSec: rawDeltaSec,
            syncStatus: isSessionHandoff || isAppUpdateHandoff ? 'session_handoff' : 'resynced_discrepancy',
            kind: reasonTag,
            requestId: txId || '',
            tickSeq: clientTickSeq,
            appVersion,
            reason: `Clamped timer discrepancy (${rawDeltaSec}s vs ${serverElapsedSec.toFixed(1)}s server elapsed) during ${reasonTag}${syncReason ? ` (${syncReason})` : ''}.`,
            confidence: 'low',
          };
        } else {
          const abuseData = abuseSnap.exists && abuseSnap.data ? abuseSnap.data : {};
          const prevDiscrepancies = Array.isArray(abuseData.recentSyncDiscrepancies)
            ? (abuseData.recentSyncDiscrepancies as Array<Partial<SecuritySyncDiagnostic>>)
            : [];
          const recentTimerStrikes = prevDiscrepancies.filter(
            (d) =>
              d &&
              d.kind === 'timer_delta_mismatch' &&
              Number(d.serverTimestampMs || 0) >= nowMs - DISCREPANCY_CORROBORATION_WINDOW_MS,
          );
          const isExtremeSingleAnomaly =
            rawDeltaSec > Math.max(120, serverElapsedSec * 2 + 45) ||
            (serverElapsedSec >= 5 && rawDeltaSec > serverElapsedSec * 2.5 + 30);

          if (isExtremeSingleAnomaly || recentTimerStrikes.length >= 1) {
            const triggered = applyEconomyViolationRestrictionInTx({
              tx,
              uid: auth.uid,
              abuseSnap,
              nowMs,
              code: 'PRODUCTION_TIMER_MANIPULATION',
              reason:
                recentTimerStrikes.length >= 1 && !isExtremeSingleAnomaly
                  ? 'Repeated active production time exceeded server-authoritative elapsed wall clock time.'
                  : 'Active production time exceeded server-authoritative elapsed wall clock time.',
              evidence: {
                rawDeltaSec,
                serverElapsedSec,
                isExtremeSingleAnomaly,
                priorDiscrepancyCountInWindow: recentTimerStrikes.length,
                isSameSession,
              },
              canWriteServerDocs,
              diagnostic: {
                sessionId: sid,
                previousSessionId: prevSid,
                authoritativeStartMs: sessionStartedAtMs,
                authoritativePrevTickMs: prevTickMs,
                authoritativeEndMs: nowMs,
                expectedElapsedSec: serverElapsedSec,
                observedDeltaSec: rawDeltaSec,
                requestId: txId || '',
                tickSeq: clientTickSeq,
                appVersion,
              },
            });
            return { rejectedRestriction: triggered };
          }

          // First borderline discrepancy within unbroken session: safely clamp gain & resync without false ban.
          syncStatus = 'resynced';
          discrepancyDiagnostic = {
            sessionId: sid,
            previousSessionId: prevSid,
            authoritativeStartMs: sessionStartedAtMs,
            authoritativePrevTickMs: prevTickMs,
            authoritativeEndMs: nowMs,
            expectedElapsedSec: serverElapsedSec,
            observedDeltaSec: rawDeltaSec,
            syncStatus: 'resynced_discrepancy',
            kind: 'timer_delta_mismatch',
            requestId: txId || '',
            tickSeq: clientTickSeq,
            appVersion,
            reason: `Unconfirmed single active-delta mismatch (${rawDeltaSec}s vs ${serverElapsedSec.toFixed(1)}s server elapsed); clamped and resynced.`,
            confidence: 'medium',
          };
        }
      } else if (Number.isFinite(rawClientNowMs) && rawClientNowMs < nowMs - 300_000) {
        // Device clock noticeably behind server: keep server time authoritative and log for diagnostics without banning.
        syncStatus = 'resynced';
        discrepancyDiagnostic = {
          sessionId: sid,
          previousSessionId: prevSid,
          authoritativeStartMs: sessionStartedAtMs,
          authoritativePrevTickMs: prevTickMs,
          authoritativeEndMs: nowMs,
          expectedElapsedSec: serverElapsedSec,
          observedDeltaSec: rawDeltaSec,
          syncStatus: 'resynced_discrepancy',
          kind: 'client_clock_behind_server',
          requestId: txId || '',
          tickSeq: clientTickSeq,
          appVersion,
          reason: `Client clock lagged ${Math.round((nowMs - rawClientNowMs) / 1000)}s behind server clock; resynced client offset.`,
          confidence: 'low',
        };
      }

      // 5. Multi-tab / impossible multiplier tamper check on unsaved tax pool growth
      const ctx = hydrateAuthoritativeState(saveSnap.data, walletSnap.data, nowMs, sessionData);
      const nextActiveTrial = ctx.state.themeTrial ?? null;
      const nextThemeTrialManaged = Boolean(sessionData.themeTrialManaged || nextActiveTrial !== null);
      const inc = calculateIncome(ctx.state, { nowMs });
      const savedTaxPool = Math.max(0, safeFinite(ctx.state.taxPool, 0));
      const baselineTaxPool = Math.max(prevTaxPool, savedTaxPool);
      const unsavedTaxDelta = sessionSnap.exists ? Math.max(0, reportedTaxPool - baselineTaxPool) : 0;
      const decreeAndBoosterHeadroom = Math.max(10_000, Math.max(1, inc.gross) * 160);
      const timeWindowLimit = Math.max(1, inc.gross) * Math.max(25, serverElapsedSec + 15) * 4.0;
      const theoreticalMaxTaxGain = Math.max(50_000, timeWindowLimit + decreeAndBoosterHeadroom);
      if (sessionSnap.exists && unsavedTaxDelta > theoreticalMaxTaxGain) {
        const triggered = applyEconomyViolationRestrictionInTx({
          tx,
          uid: auth.uid,
          abuseSnap,
          nowMs,
          code: 'MULTIPLIER_OR_MULTI_TAB_EXPLOIT',
          reason: 'Tax pool growth exceeded the maximum server-authoritative production limit.',
          evidence: { taxPoolDelta, unsavedTaxDelta, theoreticalMaxTaxGain, serverElapsedSec },
          canWriteServerDocs,
          diagnostic: {
            sessionId: sid,
            previousSessionId: prevSid,
            authoritativeStartMs: sessionStartedAtMs,
            authoritativePrevTickMs: prevTickMs,
            authoritativeEndMs: nowMs,
            expectedElapsedSec: serverElapsedSec,
            observedDeltaSec: rawDeltaSec,
            requestId: txId || '',
            tickSeq: clientTickSeq,
            appVersion,
          },
        });
        return { rejectedRestriction: triggered };
      }

      const todayKey = dayKeyFor(nowMs);
      const sameDay = sessionData.dayKey === todayKey;
      const maxAllowedDelta =
        syncStatus === 'resynced'
          ? Math.min(25, Math.max(0, serverElapsedSec + 5))
          : Math.max(0, serverElapsedSec + 5);
      const clampedDeltaSec = Math.max(0, Math.min(maxAllowedDelta, rawDeltaSec));
      const nextActiveSecToday = Math.min(
        86_400,
        (sameDay ? capNum(sessionData.activeSecToday, 86_400) : 0) + Math.floor(clampedDeltaSec),
      );

      if (canWriteServerDocs) {
        if (restriction.justExpired) {
          tx.set(`players/${auth.uid}/private/economyRestriction`, {
            uid: auth.uid,
            active: false,
            reason: '',
            violationCode: '',
            restrictedAtMs: 0,
            restrictedUntilMs: 0,
            clearedAtMs: nowMs,
            violationCount: restriction.violationCount,
            updatedAtMs: nowMs,
          });
        }
        if (discrepancyDiagnostic) {
          tx.set(
            `players/${auth.uid}/private/economyAbuse`,
            buildUpdatedAbuseDocWithDiscrepancy({
              uid: auth.uid,
              abuseSnap,
              nowMs,
              diagnostic: discrepancyDiagnostic,
            }),
          );
        }
        const nextRecentTx = txId
          ? [
              ...recentTxList.slice(-7),
              {
                txId,
                sid,
                documentHidden,
                rawDeltaSec,
                nowMs,
                activeSecToday: nextActiveSecToday,
                syncStatus,
              },
            ]
          : recentTxList.slice(-8);

        tx.set(`players/${auth.uid}/private/economySession`, {
          uid: auth.uid,
          sid,
          previousSid: isSessionHandoff ? prevSid : (sessionData.previousSid || ''),
          sessionStartedAtMs: !sessionSnap.exists || isSessionHandoff ? nowMs : sessionStartedAtMs || nowMs,
          tickSeq: isSameSession ? Math.max(prevTickSeq, clientTickSeq) : clientTickSeq,
          dayKey: todayKey,
          activeSecToday: nextActiveSecToday,
          lastActiveTickMs: nowMs,
          lastTaxPool: reportedTaxPool,
          lastTickHidden: documentHidden,
          ...(nextThemeTrialManaged
            ? { activeThemeTrial: nextActiveTrial, themeTrialManaged: true }
            : {}),
          ...(lastOfflineClaimMs > 0 ? { lastOfflineClaimMs } : {}),
          ...(isSessionHandoff || isAppUpdateHandoff
            ? {
                lastTransitionAtMs: nowMs,
                lastTransitionReason: isAppUpdateHandoff ? 'app_update' : 'session_handoff',
              }
            : sessionData.lastTransitionAtMs
              ? {
                  lastTransitionAtMs: sessionData.lastTransitionAtMs,
                  lastTransitionReason: sessionData.lastTransitionReason || 'session_init',
                }
              : {}),
          ...(appVersion ? { appVersion } : prevAppVersion ? { appVersion: prevAppVersion } : {}),
          ...(nextRecentTx.length > 0 ? { recentTickTxIds: nextRecentTx } : {}),
          updatedAtMs: nowMs,
        });
      }

      return {
        ok: true,
        serverNowMs: nowMs,
        allowed: true,
        syncStatus,
        restriction: emptyEconomyRestriction(restriction.violationCount, restriction.justExpired),
        activeSecToday: nextActiveSecToday,
        activeThemeTrial: nextActiveTrial,
        themeTrialManaged: nextThemeTrialManaged,
      };
    });

    if ('rejectedRestriction' in out && out.rejectedRestriction) {
      throw new EconomyError(
        'ECONOMY_RESTRICTED',
        out.rejectedRestriction.reason,
        403,
        { restriction: out.rejectedRestriction },
      );
    }

    sendJson(res, 200, out);
  } catch (err) {
    handleEconomyFailure(res, err, 'SESSION_TICK_FAILED', deps);
  }
}

// ==================== 10. AUTHORITATIVE OFFLINE EARNINGS (20% RATE, 30 MIN CAP, SINGLE CLAIM) ====================

export async function handleClaimOfflineEarnings(
  req: ApiRequest,
  res: ApiResponse,
  deps?: EconomyHandlerDeps,
): Promise<void> {
  const prep = await prepareAuthorizedRequest(req, res, deps);
  if (!prep) return;
  const { auth, body, db } = prep;
  const nowMs = Math.floor((deps?.nowFn || Date.now)());
  const canWriteServerDocs = hasServerAdminPrivileges(deps);

  try {
    const reqSid = sanitizeSid(body.sid);
    const txId = sanitizeOptionalTxId(body.txId);
    const appVersion = extractClientAppVersion(req);
    const rawClientNowMs = body.clientNowMs !== undefined ? Number(body.clientNowMs) : nowMs;
    const suspiciousClientOverride =
      body.forcedAwaySec !== undefined || body.forcedRate !== undefined || body.creditedOverride !== undefined;

    const out = await db.runTransaction(async (tx) => {
      const replay = await checkIdempotentReplay(tx, auth.uid, txId, 'offline_claim');
      if (replay) return replay;

      const [saveSnap, walletSnap, playerSnap, restrictionSnap, sessionSnap, abuseSnap] = await Promise.all([
        tx.get(`saves/${auth.uid}`),
        tx.get(`players/${auth.uid}/private/wallet`),
        tx.get(`players/${auth.uid}`),
        tx.get(`players/${auth.uid}/private/economyRestriction`),
        canWriteServerDocs
          ? tx.get(`players/${auth.uid}/private/economySession`)
          : Promise.resolve({ exists: false } as DbDocSnapshot),
        canWriteServerDocs
          ? tx.get(`players/${auth.uid}/private/economyAbuse`)
          : Promise.resolve({ exists: false } as DbDocSnapshot),
      ]);

      const restriction = parseEconomyRestrictionSnap(restrictionSnap, abuseSnap, nowMs);
      if (restriction.restricted) {
        throw new EconomyError('ECONOMY_RESTRICTED', restriction.reason, 403, { restriction });
      }
      if (!saveSnap.exists || !walletSnap.exists || !playerSnap.exists) {
        throw new EconomyError('PLAYER_NOT_READY', 'Player save or wallet not initialized.', 409);
      }

      if (suspiciousClientOverride || (Number.isFinite(rawClientNowMs) && rawClientNowMs > nowMs + 300_000)) {
        const triggered = applyEconomyViolationRestrictionInTx({
          tx,
          uid: auth.uid,
          abuseSnap,
          nowMs,
          code: 'OFFLINE_LIMIT_BYPASS',
          reason: 'Tampered offline earning parameters or forged clock offset detected.',
          evidence: { rawClientNowMs, nowMs, suspiciousClientOverride },
          canWriteServerDocs,
          diagnostic: {
            sessionId: reqSid,
            previousSessionId: String(sessionSnap.data?.sid || ''),
            authoritativeStartMs: capNum(sessionSnap.data?.sessionStartedAtMs, 1e14),
            authoritativePrevTickMs: capNum(sessionSnap.data?.lastActiveTickMs, 1e14),
            authoritativeEndMs: nowMs,
            expectedElapsedSec: 0,
            observedDeltaSec: 0,
            requestId: txId || '',
            tickSeq: capNum(body.tickSeq, 1e9),
            appVersion,
          },
        });
        return { rejectedRestriction: triggered };
      }

      const sessionData = sessionSnap.exists && sessionSnap.data ? sessionSnap.data : {};
      const ctx = hydrateAuthoritativeState(saveSnap.data, walletSnap.data, nowMs, sessionData);
      // Use authoritative server session timestamps so returning or claiming twice cannot duplicate.
      // If the same long-lived session was actively ticking <60s ago, also anchor against lastActiveTickMs
      // so client-side saves/{uid}.t backdating cannot fabricate offline away time mid-session.
      const prevSid = typeof sessionData.sid === 'string' ? sanitizeSid(sessionData.sid, '') : '';
      const sessionStartedAtMs = capNum(sessionData.sessionStartedAtMs, 1e14);
      const serverSessionLastTick = capNum(sessionData.lastActiveTickMs, 1e14);
      const isMidSessionActiveTick =
        prevSid === reqSid &&
        sessionStartedAtMs > 0 &&
        nowMs - sessionStartedAtMs > 60_000 &&
        serverSessionLastTick > 0 &&
        nowMs - serverSessionLastTick <= 60_000;

      const saveTime = Math.floor(safeFinite(ctx.state.t, nowMs));
      const lastOffClaim = Math.floor(safeFinite(ctx.state.offClaimT, 0));
      const serverSessionOfflineClaim = capNum(sessionData.lastOfflineClaimMs, 1e14);
      const lastTickAnchor = Math.max(
        saveTime,
        lastOffClaim,
        serverSessionOfflineClaim,
        isMidSessionActiveTick ? serverSessionLastTick : 0,
      );
      if (isMidSessionActiveTick && saveTime < nowMs - 300_000 && canWriteServerDocs) {
        tx.set(
          `players/${auth.uid}/private/economyAbuse`,
          buildUpdatedAbuseDocWithDiscrepancy({
            uid: auth.uid,
            abuseSnap,
            nowMs,
            diagnostic: {
              sessionId: reqSid,
              previousSessionId: prevSid,
              authoritativeStartMs: sessionStartedAtMs,
              authoritativePrevTickMs: serverSessionLastTick,
              authoritativeEndMs: nowMs,
              expectedElapsedSec: Math.max(0, (nowMs - serverSessionLastTick) / 1000),
              observedDeltaSec: Math.max(0, (nowMs - saveTime) / 1000),
              syncStatus: 'resynced_discrepancy',
              kind: 'offline_anchor_mismatch',
              requestId: txId || '',
              tickSeq: capNum(body.tickSeq, 1e9),
              appVersion,
              reason: 'Blocked mid-session save timestamp backdate using authoritative lastActiveTickMs anchor.',
              confidence: 'medium',
            },
          }),
        );
      }
      ctx.state.t = Math.min(nowMs, lastTickAnchor || nowMs);

      const off = applyOfflineEarnings(ctx.state, nowMs, 0);
      if (off.credited <= 0) {
        if (canWriteServerDocs) {
          tx.set(
            `players/${auth.uid}/private/economySession`,
            {
              ...sessionData,
              uid: auth.uid,
              sid: prevSid || reqSid,
              sessionStartedAtMs: sessionStartedAtMs || nowMs,
              lastOfflineClaimMs: nowMs,
              ...(appVersion ? { appVersion } : {}),
              updatedAtMs: nowMs,
            },
            { merge: true },
          );
        }
        return {
          ok: true,
          serverNowMs: nowMs,
          credited: 0,
          awaySec: off.awaySec,
          wasCapped: false,
          equivalentOnlineEarnings: 0,
          offlineRate: OFFLINE_RATE,
          capSec: OFFLINE_CAP_SEC,
          nextCash: ctx.walletCash,
          nextGems: ctx.walletGems,
          nextBuddyCoins: ctx.walletBuddyCoins,
          walletRev: ctx.walletRev,
        };
      }

      off.state.offClaimT = nowMs;
      off.state.t = nowMs;

      if (canWriteServerDocs) {
        tx.set(
          `players/${auth.uid}/private/economySession`,
          {
            ...sessionData,
            uid: auth.uid,
            sid: prevSid || reqSid,
            sessionStartedAtMs: sessionStartedAtMs || nowMs,
            lastOfflineClaimMs: nowMs,
            lastActiveTickMs: nowMs,
            lastTransitionAtMs: nowMs,
            lastTransitionReason: 'offline_claim',
            ...(appVersion ? { appVersion } : {}),
            updatedAtMs: nowMs,
          },
          { merge: true },
        );
      }

      const committed = commitAuthoritativeMutation({
        tx,
        uid: auth.uid,
        ctx,
        nextState: off.state,
        nowMs,
        sid: sanitizeSid(body.sid, ctx.walletSid),
        txId,
        receiptKind: 'offline_claim',
        targetId: `offline_${Math.floor(nowMs / 1000)}`,
        meta: {
          credited: off.credited,
          awaySec: off.awaySec,
          wasCapped: off.wasCapped,
          equivalentOnlineEarnings: off.equivalentOnlineEarnings,
          offlineRate: OFFLINE_RATE,
          capSec: OFFLINE_CAP_SEC,
        },
      });

      return {
        ok: true,
        serverNowMs: nowMs,
        credited: off.credited,
        awaySec: off.awaySec,
        wasCapped: off.wasCapped,
        equivalentOnlineEarnings: off.equivalentOnlineEarnings,
        offlineRate: OFFLINE_RATE,
        capSec: OFFLINE_CAP_SEC,
        ...committed,
      };
    });

    const rejected =
      out && typeof out === 'object' && 'rejectedRestriction' in out
        ? (out as { rejectedRestriction?: EconomyRestrictionStatus }).rejectedRestriction
        : undefined;
    if (rejected) {
      throw new EconomyError(
        'ECONOMY_RESTRICTED',
        rejected.reason,
        403,
        { restriction: rejected },
      );
    }

    sendJson(res, 200, out);
  } catch (err) {
    handleEconomyFailure(res, err, 'OFFLINE_CLAIM_FAILED', deps);
  }
}

// ==================== 11. PERMANENT CLAIM HISTORY & LEGACY RECONCILIATION ====================

const KNOWN_AD_MILESTONE_IDS = [
  'diamonds_5',
  'diamonds_8',
  'buddy_15',
  'buddy_5',
  'weekly_sub_30',
  'weekly_sub_15',
] as const;

export async function loadPlayerPermanentClaimState(
  db: DbAdapter,
  uid: string,
  nowMs: number,
  opts?: {
    preloadedSaveData?: Record<string, unknown>;
    preloadedEvents?: EventConfig[];
    preloadedParticipantByEventId?: Record<string, EventParticipantState | null>;
  },
): Promise<{
  claims: PermanentRewardClaimRecord[];
  claimedCanonicalKeys: string[];
  missingSaveFlags: {
    achievements: string[];
    challenges: string[];
    milestones: string[];
  };
}> {
  const [saveSnap, rewardClaimDocs, adClaimQueryDocs, queriedEvents] = await Promise.all([
    opts?.preloadedSaveData !== undefined
      ? Promise.resolve({ exists: true, data: opts.preloadedSaveData } as DbDocSnapshot)
      : db.getDoc(`saves/${uid}`).catch(() => ({ exists: false } as DbDocSnapshot)),
    db
      .queryCollection(`players/${uid}/rewardClaims`, {
        orderByField: 'claimedAt',
        direction: 'DESC',
        limit: 50,
      })
      .catch(() => [] as Array<{ id: string; data: Record<string, unknown> }>),
    db
      .queryCollection(`players/${uid}/adClaims`, {
        orderByField: 'claimedAtMs',
        direction: 'DESC',
        limit: 15,
      })
      .catch(() => [] as Array<{ id: string; data: Record<string, unknown> }>),
    opts?.preloadedEvents !== undefined
      ? Promise.resolve([] as Array<{ id: string; data: Record<string, unknown> }>)
      : db
          .queryCollection('events', {
            orderByField: 'updatedAtMs',
            direction: 'DESC',
            limit: 10,
          })
          .catch(() => [] as Array<{ id: string; data: Record<string, unknown> }>),
  ]);

  let adClaimDocs = adClaimQueryDocs;
  if (adClaimDocs.length === 0) {
    const adSnaps = await Promise.all(
      KNOWN_AD_MILESTONE_IDS.map((mId) =>
        db
          .getDoc(`players/${uid}/adClaims/${mId}`)
          .then((snap) => ({ id: mId, snap }))
          .catch(() => ({ id: mId, snap: { exists: false } as DbDocSnapshot })),
      ),
    );
    adClaimDocs = adSnaps
      .filter((item) => item.snap.exists && item.snap.data)
      .map((item) => ({ id: item.id, data: item.snap.data! }));
  }

  const eventsList: EventConfig[] = opts?.preloadedEvents
    ? [...opts.preloadedEvents]
    : queriedEvents.map((row) => row.data as unknown as EventConfig);
  if (!eventsList.some((e) => e && e.id === WINTER_FESTIVAL_ID)) {
    eventsList.push(DEFAULT_WINTER_FESTIVAL_CONFIG);
  }
  const boundedEvents = eventsList.filter((e) => Boolean(e && e.id)).slice(0, 10);

  const participantAndLedger = await Promise.all(
    boundedEvents.map(async (ev) => {
      const preloadedP = opts?.preloadedParticipantByEventId?.[ev.id];
      const [pSnap, ledgerRows] = await Promise.all([
        preloadedP !== undefined
          ? Promise.resolve(
              preloadedP
                ? ({ exists: true, data: preloadedP as unknown as Record<string, unknown> } as DbDocSnapshot)
                : ({ exists: false } as DbDocSnapshot),
            )
          : db.getDoc(`events/${ev.id}/participants/${uid}`).catch(() => ({ exists: false } as DbDocSnapshot)),
        db
          .queryCollection(`events/${ev.id}/pointLedger`, {
            orderByField: 'createdAtMs',
            direction: 'DESC',
            limit: 40,
          })
          .catch(() => [] as Array<{ id: string; data: Record<string, unknown> }>),
      ]);
      const participant =
        pSnap.exists && pSnap.data ? (pSnap.data as unknown as EventParticipantState) : null;
      const ledger = ledgerRows
        .map((r) => r.data as unknown as EventPointLedgerEntry)
        .filter((entry) => entry && entry.uid === uid);
      return { eventId: ev.id, participant, ledger };
    }),
  );

  const rawSave =
    saveSnap.exists && saveSnap.data?.save && typeof saveSnap.data.save === 'object'
      ? (saveSnap.data.save as Record<string, unknown>)
      : null;
  const saveState = rawSave ? migrateState(rawSave as Partial<GameState>, nowMs) : null;

  return collectHistoricalCanonicalClaims({
    uid,
    saveState,
    rewardClaimDocs,
    adClaimDocs,
    events: boundedEvents,
    eventParticipants: participantAndLedger
      .filter((item): item is { eventId: string; participant: EventParticipantState; ledger: EventPointLedgerEntry[] } =>
        Boolean(item.participant),
      )
      .map((item) => ({ eventId: item.eventId, participant: item.participant })),
    eventLedgerEntries: participantAndLedger.flatMap((item) => item.ledger),
  });
}

export async function handleGetClaimHistory(
  req: ApiRequest,
  res: ApiResponse,
  deps?: EconomyHandlerDeps,
): Promise<void> {
  const corsAllowed = applyCorsHeaders(req, res);
  if (req.method === 'OPTIONS') {
    sendEmpty(res, corsAllowed ? 204 : 403);
    return;
  }
  if (!corsAllowed) {
    sendJson(res, 403, { ok: false, code: 'ORIGIN_NOT_ALLOWED', error: 'Origin not allowed.' });
    return;
  }
  if (req.method !== 'GET' && req.method !== 'POST') {
    sendJson(res, 405, { ok: false, code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed.' });
    return;
  }

  const verifyAuth = deps?.verifyAuth || verifyBearerAuth;
  const auth = await verifyAuth(req.headers.authorization);
  if (!auth?.uid) {
    sendJson(res, 401, { ok: false, code: 'UNAUTHENTICATED', error: 'Authentication required.' });
    return;
  }

  const createDb = deps?.createDb || getServerFirestoreAdapter;
  const db = createDb(auth.idToken);
  const nowMs = Math.floor((deps?.nowFn || Date.now)());

  try {
    const summary = await loadPlayerPermanentClaimState(db, auth.uid, nowMs);
    sendJson(res, 200, {
      ok: true,
      uid: auth.uid,
      serverNowMs: nowMs,
      claims: summary.claims,
      claimedCanonicalKeys: summary.claimedCanonicalKeys,
      missingSaveFlags: summary.missingSaveFlags,
    });
  } catch (err) {
    handleEconomyFailure(res, err, 'CLAIM_HISTORY_FAILED', deps);
  }
}

