import {
  AD_MILESTONES,
  AD_TIMEZONE,
  DAILY_AD_LIMIT,
  applyAdMilestoneReward,
  getKarachiDayKey,
  getNextKarachiMidnightMs,
  isValidAdMilestoneId,
  isValidAdWeeklyChoice,
  type AdMilestoneId,
} from '../src/game/ads.js';
import { GLOBAL_AI_AD_DAILY_LIMIT } from '../src/game/aiAds.js';
import { CLOUD_MAX_RANK } from '../src/game/constants.js';
import { MAX_PLAYER_LEVEL } from '../src/game/economy.js';
import {
  canonicalDocIdFromKey,
  getStandardRewardCanonicalKey,
  normalizeAdMilestoneCanonicalId,
} from '../src/game/rewardIdentity.js';
import {
  calculateGdp,
  cleanSavePayload,
  cleanStickersMap,
  getActiveSubscription,
  getEquippedCosmetics,
  migrateState,
  playerLevel,
  sanitizeCosmeticIdField,
} from '../src/game/rules.js';
import type { GameState } from '../src/game/types.js';
import {
  getAdminConfigDiagnostic,
  isFirebaseAdminCredentialError,
  isFirestoreAuthTokenError,
  isServiceAccountConfigured,
  loadFirebasePublicConfig,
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

export interface AdsHandlerDeps {
  verifyAuth?: (authHeader: string | undefined) => Promise<VerifiedBearerAuth | null>;
  createDb?: (idToken: string) => DbAdapter;
  isAdminConfigured?: () => boolean;
  nowFn?: () => number;
  env?: Record<string, string | undefined>;
}

class AdsError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(code: string, message: string, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export interface AdsConfigStatusSnapshot {
  adminConfigured: boolean;
  adminConfigIssue: string | null;
  authApiKeyConfigured: boolean;
  aiPromoOperational: boolean;
  freePlanOnly: true;
  dailyLimit: number;
  globalDailyLimit: number;
  timezone: string;
  serverNowMs: number;
  karachiDayKey: string;
  nextResetAtMs: number;
  msUntilReset: number;
  contactEmailConfigured: boolean;
}

export function getAdsConfigStatus(deps?: AdsHandlerDeps, nowMsOverride?: number): AdsConfigStatusSnapshot {
  const env = deps?.env || process.env;
  const nowMs = Math.floor(nowMsOverride ?? (deps?.nowFn || Date.now)());
  const karachiDayKey = getKarachiDayKey(nowMs);
  const nextResetAtMs = getNextKarachiMidnightMs(nowMs);
  const msUntilReset = Math.max(0, nextResetAtMs - nowMs);

  const contactEmail = String(
    env.ADS_CONTACT_EMAIL || env.VITE_ADS_CONTACT_EMAIL || 'itxmuhammad2022@gmail.com',
  ).trim();

  let adminConfigured = false;
  let adminConfigIssue: string | null = null;
  try {
    if (deps?.isAdminConfigured) {
      adminConfigured = Boolean(deps.isAdminConfigured());
      if (!adminConfigured) {
        adminConfigIssue = getAdminConfigDiagnostic().issue;
      }
    } else {
      const diag = getAdminConfigDiagnostic();
      adminConfigured = diag.configured;
      adminConfigIssue = diag.issue;
    }
  } catch {
    adminConfigured = false;
  }

  let authApiKeyConfigured = false;
  try {
    authApiKeyConfigured = Boolean(loadFirebasePublicConfig().apiKey);
  } catch {
    authApiKeyConfigured = false;
  }

  return {
    adminConfigured,
    adminConfigIssue,
    authApiKeyConfigured,
    aiPromoOperational: true,
    freePlanOnly: true,
    dailyLimit: DAILY_AD_LIMIT,
    globalDailyLimit: GLOBAL_AI_AD_DAILY_LIMIT,
    timezone: AD_TIMEZONE,
    serverNowMs: nowMs,
    karachiDayKey,
    nextResetAtMs,
    msUntilReset,
    contactEmailConfigured: Boolean(contactEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)),
  };
}

function sanitizeDocId(raw: unknown, maxLen = 96): string {
  return String(raw ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, maxLen);
}

function sanitizeSid(raw: unknown, fallback = 'srv'): string {
  return sanitizeDocId(raw, 128) || fallback;
}

function sanitizeOptionalTxId(raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const s = String(raw).trim();
  if (!/^[a-zA-Z0-9_-]{8,96}$/.test(s)) {
    throw new AdsError('INVALID_TX_ID', 'Transaction ID format is invalid.', 400);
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

function handleAdsFailure(
  res: ApiResponse,
  err: unknown,
  fallbackCode: string,
  deps?: AdsHandlerDeps,
): void {
  if (err instanceof AdsError) {
    sendJson(res, err.status, {
      ok: false,
      code: err.code,
      error: err.message,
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
  if (isFirestorePermissionDenied(err)) {
    const adminConfigured = deps?.isAdminConfigured
      ? Boolean(deps.isAdminConfigured())
      : isServiceAccountConfigured();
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
    sendJson(res, 403, {
      ok: false,
      code: 'FIRESTORE_PERMISSION_DENIED',
      error: 'Firestore security rules blocked access to ads progress. Deploy the latest firestore.rules to Firebase project pakora-tab.',
    });
    return;
  }
  if (isFirebaseAdminCredentialError(err)) {
    recordAdminCredentialFailure(err);
    const diag = getAdminConfigDiagnostic();
    sendJson(res, 503, {
      ok: false,
      code: 'ADMIN_NOT_CONFIGURED',
      error: 'Firebase Admin SDK service account is not configured on the server.',
      adminConfigIssue: diag.issue,
    });
    return;
  }
  console.error('[ads]', fallbackCode, err);
  sendJson(res, 503, {
    ok: false,
    code: fallbackCode,
    error: 'Unable to verify ads progress from Firestore right now. Please try again shortly.',
  });
}

async function readDocStrict(
  db: DbAdapter,
  docPath: string,
): Promise<{ snap: DbDocSnapshot; fatalError: unknown }> {
  try {
    const snap = await db.getDoc(docPath);
    return { snap, fatalError: null };
  } catch (err) {
    return { snap: { exists: false }, fatalError: err };
  }
}

// ==================== PUBLIC: /api/ads/status ====================

export async function handleAdsStatus(
  req: ApiRequest,
  res: ApiResponse,
  deps?: AdsHandlerDeps,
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
  if (req.method !== 'GET') {
    sendJson(res, 405, { ok: false, code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed.' });
    return;
  }

  try {
    const status = getAdsConfigStatus(deps);
    sendJson(res, 200, {
      ok: true,
      ...status,
    });
  } catch (err) {
    handleAdsFailure(res, err, 'ADS_STATUS_FAILED', deps);
  }
}

// ==================== AUTHED: /api/ads/progress ====================

const LEGACY_EQUIVALENT_CLAIM_DOC_MAP: Record<AdMilestoneId, string> = {
  diamonds_5: 'diamonds_8',
  buddy_15: 'buddy_5',
  weekly_sub_30: 'weekly_sub_15',
};

export async function handleGetAdProgress(
  req: ApiRequest,
  res: ApiResponse,
  deps?: AdsHandlerDeps,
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
  if (req.method !== 'GET') {
    sendJson(res, 405, { ok: false, code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed.' });
    return;
  }

  let auth: VerifiedBearerAuth | null = null;
  try {
    const verifyAuth = deps?.verifyAuth || verifyBearerAuth;
    auth = await verifyAuth(req.headers.authorization);
  } catch (err) {
    console.warn('[ads] Auth lookup failed in progress:', err instanceof Error ? err.message : err);
    auth = null;
  }

  if (!auth?.uid) {
    sendJson(res, 401, { ok: false, code: 'UNAUTHENTICATED', error: 'Authentication required.' });
    return;
  }

  try {
    const nowMs = Math.floor((deps?.nowFn || Date.now)());
    const status = getAdsConfigStatus(deps, nowMs);
    const createDb = deps?.createDb || getServerFirestoreAdapter;
    const db = createDb(auth.idToken);

    const [progressRes, aiDailyRes, legacyDailyRes, ...claimResults] = await Promise.all([
      readDocStrict(db, `players/${auth.uid}/private/adProgress`),
      readDocStrict(db, `players/${auth.uid}/aiAdDaily/${status.karachiDayKey}`),
      readDocStrict(db, `players/${auth.uid}/adDaily/${status.karachiDayKey}`),
      ...AD_MILESTONES.map((m) => readDocStrict(db, `players/${auth.uid}/adClaims/${m.id}`)),
      ...AD_MILESTONES.map((m) =>
        readDocStrict(db, `players/${auth.uid}/adClaims/${LEGACY_EQUIVALENT_CLAIM_DOC_MAP[m.id]}`),
      ),
    ]);

    const firstFatal =
      progressRes.fatalError ||
      aiDailyRes.fatalError ||
      legacyDailyRes.fatalError ||
      claimResults.find((r) => r.fatalError)?.fatalError;

    // Never convert genuine database, permission, credential, or network errors into fake 0 progress.
    if (firstFatal) {
      handleAdsFailure(res, firstFatal, 'AD_PROGRESS_READ_FAILED', deps);
      return;
    }

    const progressSnap = progressRes.snap;
    const aiDailySnap = aiDailyRes.snap;
    const legacyDailySnap = legacyDailyRes.snap;

    const aiToday = aiDailySnap.exists
      ? Math.min(DAILY_AD_LIMIT, capNum(aiDailySnap.data?.completedCount, DAILY_AD_LIMIT))
      : 0;
    const legacyToday = legacyDailySnap.exists
      ? Math.min(DAILY_AD_LIMIT, capNum(legacyDailySnap.data?.verifiedCount, DAILY_AD_LIMIT))
      : 0;
    // Idempotent unified daily count (prevents double-counting across legacy + AI daily records)
    const todayVerifiedAds = Math.min(DAILY_AD_LIMIT, Math.max(aiToday, legacyToday));
    const remainingToday = Math.max(0, DAILY_AD_LIMIT - todayVerifiedAds);

    const rawCum = progressSnap.exists
      ? capNum(progressSnap.data?.cumulativeVerifiedAds, 1_000_000_000)
      : 0;
    const rawAiCum = progressSnap.exists
      ? capNum(progressSnap.data?.aiCompletedAds, 1_000_000_000)
      : 0;
    const cumulativeVerifiedAds = Math.max(rawCum, rawAiCum, todayVerifiedAds);

    const claims: Record<
      AdMilestoneId,
      { claimed: boolean; choice?: string | null; claimedAt?: unknown }
    > = {
      diamonds_5: { claimed: false },
      buddy_15: { claimed: false },
      weekly_sub_30: { claimed: false },
    };

    AD_MILESTONES.forEach((m, idx) => {
      const currentSnap = claimResults[idx]?.snap;
      const legacySnap = claimResults[AD_MILESTONES.length + idx]?.snap;
      const effectiveSnap = currentSnap?.exists && currentSnap.data ? currentSnap : legacySnap;
      if (effectiveSnap?.exists && effectiveSnap.data) {
        claims[m.id] = {
          claimed: true,
          choice: typeof effectiveSnap.data.choice === 'string' ? effectiveSnap.data.choice : null,
          claimedAt: effectiveSnap.data.claimedAt || null,
        };
      }
    });

    sendJson(res, 200, {
      ok: true,
      uid: auth.uid,
      cumulativeVerifiedAds,
      todayVerifiedAds,
      dailyLimit: DAILY_AD_LIMIT,
      remainingToday,
      karachiDayKey: status.karachiDayKey,
      serverNowMs: status.serverNowMs,
      nextResetAtMs: status.nextResetAtMs,
      msUntilReset: status.msUntilReset,
      claims,
      status,
    });
  } catch (err) {
    handleAdsFailure(res, err, 'AD_PROGRESS_READ_FAILED', deps);
  }
}

// ==================== AUTHED: /api/ads/claim-milestone ====================

async function checkAdClaimIdempotentReplay(
  tx: DbTx,
  uid: string,
  txId: string | null,
  expectedMilestoneId: string,
): Promise<Record<string, unknown> | null> {
  if (!txId) return null;
  const snap = await tx.get(`players/${uid}/economyReceipts/${txId}`);
  if (!snap.exists || !snap.data) return null;
  const d = snap.data;
  if (d.kind !== 'ad_milestone' || String(d.targetId || '') !== expectedMilestoneId) {
    throw new AdsError(
      'TX_ID_MISMATCH',
      'Transaction ID was already used for a different operation.',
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

export async function handleClaimAdMilestone(
  req: ApiRequest,
  res: ApiResponse,
  deps?: AdsHandlerDeps,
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
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed.' });
    return;
  }

  let auth: VerifiedBearerAuth | null = null;
  try {
    const verifyAuth = deps?.verifyAuth || verifyBearerAuth;
    auth = await verifyAuth(req.headers.authorization);
  } catch {
    auth = null;
  }

  if (!auth?.uid) {
    sendJson(res, 401, { ok: false, code: 'UNAUTHENTICATED', error: 'Authentication required.' });
    return;
  }

  const nowMs = Math.floor((deps?.nowFn || Date.now)());
  const status = getAdsConfigStatus(deps, nowMs);

  if (!status.adminConfigured) {
    sendJson(res, 503, {
      ok: false,
      code: 'ADMIN_NOT_CONFIGURED',
      error: 'Firebase Admin SDK service account is not configured on the server.',
      adminConfigIssue: status.adminConfigIssue,
    });
    return;
  }

  let body: Record<string, unknown>;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') {
      sendJson(res, 413, { ok: false, code: 'PAYLOAD_TOO_LARGE', error: 'Request body too large.' });
      return;
    }
    sendJson(res, 400, { ok: false, code: 'INVALID_BODY', error: 'Invalid JSON payload.' });
    return;
  }

  const createDb = deps?.createDb || getServerFirestoreAdapter;
  const db = createDb(auth.idToken);

  try {
    const milestoneIdRaw = String(body.milestoneId ?? '').trim();
    if (!isValidAdMilestoneId(milestoneIdRaw)) {
      throw new AdsError('INVALID_AD_MILESTONE', 'Unknown milestone ID.', 400);
    }
    const choiceRaw = body.choice;
    if (milestoneIdRaw === 'weekly_sub_30' && !isValidAdWeeklyChoice(choiceRaw)) {
      throw new AdsError(
        'INVALID_WEEKLY_SUB_CHOICE',
        'Choose either Ultimate Plan (monthly) or Weekly Mega Queue (q_7d).',
        400,
      );
    }

    const txId = sanitizeOptionalTxId(body.txId);
    const sid = sanitizeSid(body.sid);
    const legacyDocId = LEGACY_EQUIVALENT_CLAIM_DOC_MAP[milestoneIdRaw];

    const out = await db.runTransaction(async (tx) => {
      const replay = await checkAdClaimIdempotentReplay(tx, auth.uid, txId, milestoneIdRaw);
      if (replay) return replay;

      const adCanonicalKey = getStandardRewardCanonicalKey('ad_milestone', milestoneIdRaw);
      const adCanonicalDocId = canonicalDocIdFromKey(adCanonicalKey);

      const [saveSnap, walletSnap, playerSnap, progressSnap, claimSnap, legacyClaimSnap, canonLockSnap, restrictionSnap] =
        await Promise.all([
          tx.get(`saves/${auth.uid}`),
          tx.get(`players/${auth.uid}/private/wallet`),
          tx.get(`players/${auth.uid}`),
          tx.get(`players/${auth.uid}/private/adProgress`),
          tx.get(`players/${auth.uid}/adClaims/${milestoneIdRaw}`),
          tx.get(`players/${auth.uid}/adClaims/${legacyDocId}`),
          tx.get(`players/${auth.uid}/rewardClaims/${adCanonicalDocId}`),
          tx.get(`players/${auth.uid}/private/aiAdRestriction`),
        ]);

      if (
        restrictionSnap.exists &&
        restrictionSnap.data?.active === true &&
        Number(restrictionSnap.data?.restrictedUntilMs || 0) > nowMs
      ) {
        throw new AdsError(
          'ACCOUNT_RESTRICTED',
          'Temporary Access Restriction is active on your account.',
          403,
        );
      }

      if (!saveSnap.exists || !walletSnap.exists || !playerSnap.exists) {
        throw new AdsError('PLAYER_NOT_READY', 'Player save or wallet not initialized.', 409);
      }

      const rawCum = progressSnap.exists
        ? capNum(progressSnap.data?.cumulativeVerifiedAds, 1_000_000_000)
        : 0;
      const rawAiCum = progressSnap.exists
        ? capNum(progressSnap.data?.aiCompletedAds, 1_000_000_000)
        : 0;
      const cumulativeVerifiedAds = Math.max(rawCum, rawAiCum);

      if (claimSnap.exists || legacyClaimSnap.exists || canonLockSnap.exists) {
        throw new AdsError('AD_MILESTONE_ALREADY_CLAIMED', 'This milestone has already been claimed.', 409);
      }

      const rawSave = (saveSnap.data?.save && typeof saveSnap.data.save === 'object'
        ? saveSnap.data.save
        : {}) as Record<string, unknown>;
      const walletDoc = walletSnap.data || {};
      const walletCash =
        walletDoc.cash !== undefined ? capNum(walletDoc.cash, 1e13) : capNum(rawSave.cash, 1e13);
      const walletGems =
        walletDoc.gems !== undefined ? capNum(walletDoc.gems, 1e9) : capNum(rawSave.gems, 1e9);
      const walletBuddyCoins =
        walletDoc.buddyCoins !== undefined
          ? capBuddyCoins(walletDoc.buddyCoins)
          : capBuddyCoins(rawSave.buddyCoins);
      const walletStk =
        walletDoc.stk && typeof walletDoc.stk === 'object'
          ? cleanStickersMap(walletDoc.stk as Record<string, number>)
          : cleanStickersMap(rawSave.stk as Record<string, number> | undefined);
      const lastBuddyClaimDay =
        typeof walletDoc.lastBuddyClaimDay === 'string' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(walletDoc.lastBuddyClaimDay)
          ? walletDoc.lastBuddyClaimDay
          : undefined;
      const walletRev = Math.max(1, Math.min(1e9, Math.floor(Number(walletDoc.rev) || 1)));

      const state = migrateState(
        {
          ...rawSave,
          cash: walletCash,
          gems: walletGems,
          buddyCoins: walletBuddyCoins,
          stk: walletStk,
        } as Partial<GameState>,
        nowMs,
      );
      state.cash = walletCash;
      state.gems = walletGems;
      state.buddyCoins = walletBuddyCoins;
      state.stk = walletStk;

      const rewardRes = applyAdMilestoneReward({
        state,
        milestoneId: milestoneIdRaw,
        cumulativeVerifiedAds,
        alreadyClaimed: false,
        choice: choiceRaw,
        nowMs,
      });

      if (!rewardRes.ok) {
        throw new AdsError('AD_MILESTONE_INELIGIBLE', rewardRes.reason || 'Not eligible for this milestone.', 400);
      }

      const nextState = rewardRes.state;
      const cleanedSave = cleanSavePayload(nextState, nowMs);
      const nextCash = capNum(cleanedSave.cash, 1e13);
      const nextGems = capNum(cleanedSave.gems, 1e9);
      const nextBuddyCoins = capBuddyCoins(cleanedSave.buddyCoins);
      const nextStk = cleanStickersMap(cleanedSave.stk as Record<string, number> | undefined);
      const nextRev = Math.min(1e9, walletRev + 1);
      const gdp = Math.max(1, capNum(calculateGdp(nextState), 1e13));
      const level = Math.max(1, Math.min(MAX_PLAYER_LEVEL, Math.floor(playerLevel(nextState))));
      const rank = Math.max(0, Math.min(CLOUD_MAX_RANK, Math.floor(Number(nextState.rank) || 0)));
      const activeSub = getActiveSubscription(nextState, nowMs);
      const eqCos = getEquippedCosmetics(nextState);

      const adDef = AD_MILESTONES.find((m) => m.id === milestoneIdRaw);
      const effectiveTxId = txId || `ad_${milestoneIdRaw}_${Math.floor(nowMs)}`;
      tx.set(
        `players/${auth.uid}/adClaims/${milestoneIdRaw}`,
        {
          uid: auth.uid,
          milestoneId: milestoneIdRaw,
          requiredAds: adDef?.requiredAds || 0,
          cumulativeAtClaim: cumulativeVerifiedAds,
          choice: rewardRes.subscriptionGranted?.choice || null,
          buddyCoinsAdded: rewardRes.buddyCoinsAdded,
          diamondsAdded: rewardRes.diamondsAdded,
          subscriptionExp: rewardRes.subscriptionGranted?.exp || null,
          claimedAtMs: Math.floor(nowMs),
          txId: effectiveTxId,
          claimedAt: new Date(nowMs),
        },
        { requireMissing: true, serverTimestampFields: ['claimedAt'] },
      );

      tx.set(
        `players/${auth.uid}/rewardClaims/${adCanonicalDocId}`,
        {
          uid: auth.uid,
          claimId: adCanonicalDocId,
          kind: 'ad_milestone',
          rewardId: normalizeAdMilestoneCanonicalId(milestoneIdRaw),
          periodKey: 'once',
          gemsAdded: rewardRes.diamondsAdded,
          cashAdded: 0,
          buddyCoinsAdded: rewardRes.buddyCoinsAdded,
          canonicalRewardKey: adCanonicalKey,
          canonicalLockKeys: [adCanonicalKey],
          txId: effectiveTxId,
          source: 'ads',
          category: 'ad_milestone',
          rewardType: rewardRes.subscriptionGranted
            ? '7-Day Subscription'
            : rewardRes.buddyCoinsAdded > 0
              ? 'Buddy Coins'
              : 'Diamonds',
          rewardQuantity:
            rewardRes.buddyCoinsAdded > 0
              ? rewardRes.buddyCoinsAdded
              : rewardRes.diamondsAdded > 0
                ? rewardRes.diamondsAdded
                : 1,
          rewardSummary: `${adDef?.title || milestoneIdRaw} (${adDef?.rewardSummary || milestoneIdRaw})`.slice(0, 180),
          ...(rewardRes.subscriptionGranted ? { subscriptionGranted: rewardRes.subscriptionGranted.choice } : {}),
          claimedAtMs: Math.floor(nowMs),
          repeatable: false,
          claimedAt: new Date(nowMs),
        },
        { requireMissing: true, serverTimestampFields: ['claimedAt'] },
      );

      if (txId) {
        tx.set(
          `players/${auth.uid}/economyReceipts/${txId}`,
          {
            txId,
            uid: auth.uid,
            kind: 'ad_milestone',
            targetId: milestoneIdRaw,
            cashDelta: nextCash - walletCash,
            gemsDelta: nextGems - walletGems,
            nextCash,
            nextGems,
            walletRev: nextRev,
            meta: {
              milestoneId: milestoneIdRaw,
              choice: rewardRes.subscriptionGranted?.choice || null,
              buddyCoinsDelta: Number((nextBuddyCoins - walletBuddyCoins).toFixed(1)),
              nextBuddyCoins,
              buddyCoinsAdded: rewardRes.buddyCoinsAdded,
              diamondsAdded: rewardRes.diamondsAdded,
              nextSub: nextState.sub || null,
              nextQueueSub: nextState.queueSub || null,
            },
            createdAt: new Date(nowMs),
          },
          { requireMissing: true, serverTimestampFields: ['createdAt'] },
        );
      }

      tx.update(`saves/${auth.uid}`, { save: cleanedSave });
      tx.set(
        `players/${auth.uid}/private/wallet`,
        {
          cash: nextCash,
          gems: nextGems,
          buddyCoins: nextBuddyCoins,
          ...(lastBuddyClaimDay ? { lastBuddyClaimDay } : {}),
          stk: nextStk,
          rev: nextRev,
          sid: sanitizeSid(body.sid, sanitizeSid(walletDoc.sid, sid)),
          t: new Date(nowMs),
        },
        { serverTimestampFields: ['t'] },
      );
      tx.update(
        `players/${auth.uid}`,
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

      if (Math.abs(nextBuddyCoins - walletBuddyCoins) >= 0.05) {
        recordBuddyCoinTxInTx({
          tx,
          uid: auth.uid,
          txId: txId ? `bc_${txId}` : `ad_${milestoneIdRaw}_${Math.floor(nowMs)}`,
          source: 'ad_milestone',
          sourceLabel: `Ad Milestone (${milestoneIdRaw})`,
          targetId: milestoneIdRaw,
          previousBalance: walletBuddyCoins,
          updatedBalance: nextBuddyCoins,
          nowMs,
          meta: {
            milestoneId: milestoneIdRaw,
            cumulativeVerifiedAds,
            buddyCoinsAdded: rewardRes.buddyCoinsAdded,
          },
        });
      }

      return {
        ok: true,
        milestoneId: milestoneIdRaw,
        buddyCoinsAdded: rewardRes.buddyCoinsAdded,
        diamondsAdded: rewardRes.diamondsAdded,
        subscriptionGranted: rewardRes.subscriptionGranted || null,
        nextCash,
        nextGems,
        nextBuddyCoins,
        nextSub: nextState.sub,
        nextQueueSub: nextState.queueSub,
        walletRev: nextRev,
        gdp,
        _auditDelta: nextBuddyCoins - walletBuddyCoins,
        _auditUsername: String(playerSnap.data?.username || ''),
        _auditSaveBc: rawSave.buddyCoins !== undefined ? capBuddyCoins(rawSave.buddyCoins) : null,
        _auditPlayerBc: playerSnap.data?.buddyCoins !== undefined ? capBuddyCoins(playerSnap.data.buddyCoins) : null,
      };
    });

    if ((out as Record<string, unknown>)._auditDelta && Number((out as Record<string, unknown>)._auditDelta) > 0) {
      const recentTxs = await readRecentBuddyCoinTxsSafe(db, auth.uid, 20);
      const findings = evaluateBuddyCoinAnomalies({
        uid: auth.uid,
        nowMs,
        walletBalance: Number((out as Record<string, unknown>).nextBuddyCoins ?? 0),
        saveBalance: ((out as Record<string, unknown>)._auditSaveBc as number | null) ?? null,
        playerBalance: ((out as Record<string, unknown>)._auditPlayerBc as number | null) ?? null,
        newDelta: Number((out as Record<string, unknown>)._auditDelta),
        source: 'ad_milestone',
        recentTxs: recentTxs.filter((t) => t.targetId !== milestoneIdRaw),
      });
      await writeBuddyCoinFlagsSafe({
        db,
        uid: auth.uid,
        username: String((out as Record<string, unknown>)._auditUsername || ''),
        findings,
        nowMs,
        canWriteServerDocs: status.adminConfigured,
      });
    }

    const cleanOut = { ...out } as Record<string, unknown>;
    delete cleanOut._auditDelta;
    delete cleanOut._auditUsername;
    delete cleanOut._auditSaveBc;
    delete cleanOut._auditPlayerBc;

    sendJson(res, 200, cleanOut);
  } catch (err) {
    if (err instanceof AdsError && err.code === 'AD_MILESTONE_ALREADY_CLAIMED') {
      const findings = evaluateBuddyCoinAnomalies({
        uid: auth.uid,
        nowMs,
        walletBalance: null,
        saveBalance: null,
        playerBalance: null,
        duplicateAttempt: {
          source: 'ad_milestone',
          targetId: String(body.milestoneId || 'milestone'),
          reason: `Repeated claim attempt on already-claimed ad milestone '${String(body.milestoneId || '')}'.`,
        },
      });
      await writeBuddyCoinFlagsSafe({
        db,
        uid: auth.uid,
        findings,
        nowMs,
        canWriteServerDocs: status.adminConfigured,
      });
    }
    handleAdsFailure(res, err, 'AD_MILESTONE_CLAIM_FAILED', deps);
  }
}

// ==================== AUTHED: /api/ads/reconcile ====================

export async function handleReconcileAdRewards(
  req: ApiRequest,
  res: ApiResponse,
  deps?: AdsHandlerDeps,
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
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed.' });
    return;
  }

  let auth: VerifiedBearerAuth | null = null;
  try {
    const verifyAuth = deps?.verifyAuth || verifyBearerAuth;
    auth = await verifyAuth(req.headers.authorization);
  } catch {
    auth = null;
  }

  if (!auth?.uid) {
    sendJson(res, 401, { ok: false, code: 'UNAUTHENTICATED', error: 'Authentication required.' });
    return;
  }

  const nowMs = Math.floor((deps?.nowFn || Date.now)());
  const status = getAdsConfigStatus(deps, nowMs);

  if (!status.adminConfigured) {
    sendJson(res, 503, {
      ok: false,
      code: 'ADMIN_NOT_CONFIGURED',
      error: 'Firebase Admin SDK service account is not configured on the server.',
      adminConfigIssue: status.adminConfigIssue,
    });
    return;
  }

  let body: Record<string, unknown> = {};
  try {
    body = await readJsonBody(req);
  } catch (err) {
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') {
      sendJson(res, 413, { ok: false, code: 'PAYLOAD_TOO_LARGE', error: 'Request body too large.' });
      return;
    }
    sendJson(res, 400, { ok: false, code: 'INVALID_BODY', error: 'Invalid JSON payload.' });
    return;
  }

  try {
    const claimMissing = body.claimMissing !== false;
    const txId = sanitizeOptionalTxId(body.txId);
    const sid = sanitizeSid(body.sid);
    const createDb = deps?.createDb || getServerFirestoreAdapter;
    const db = createDb(auth.idToken);

    // Gather verified ad completion logs safely before running atomic write transaction.
    const [completionRows, aiDailyRows, legacyDailyRows] = await Promise.all([
      db
        .queryCollection(`players/${auth.uid}/aiAdCompletions`, {
          orderByField: 'completedAtMs',
          direction: 'DESC',
          limit: 500,
        })
        .catch(() => []),
      db
        .queryCollection(`players/${auth.uid}/aiAdDaily`, {
          orderByField: 'dayKey',
          direction: 'DESC',
          limit: 30,
        })
        .catch(() => []),
      db
        .queryCollection(`players/${auth.uid}/adDaily`, {
          orderByField: 'dayKey',
          direction: 'DESC',
          limit: 30,
        })
        .catch(() => []),
    ]);

    const verifiedCompletionCount = completionRows.length;
    const dailyByKey = new Map<string, number>();
    for (const row of aiDailyRows) {
      const dk = String(row.data.dayKey || row.id || '');
      const cnt = Math.min(DAILY_AD_LIMIT, capNum(row.data.completedCount, DAILY_AD_LIMIT));
      if (dk) dailyByKey.set(dk, Math.max(dailyByKey.get(dk) || 0, cnt));
    }
    for (const row of legacyDailyRows) {
      const dk = String(row.data.dayKey || row.id || '');
      const cnt = Math.min(DAILY_AD_LIMIT, capNum(row.data.verifiedCount, DAILY_AD_LIMIT));
      if (dk) dailyByKey.set(dk, Math.max(dailyByKey.get(dk) || 0, cnt));
    }
    let recentDailySum = 0;
    for (const cnt of dailyByKey.values()) {
      recentDailySum += cnt;
    }

    const out = await db.runTransaction(async (tx) => {
      if (txId) {
        const replaySnap = await tx.get(`players/${auth.uid}/economyReceipts/${txId}`);
        if (replaySnap.exists && replaySnap.data) {
          const d = replaySnap.data;
          if (d.kind !== 'ad_reconcile') {
            throw new AdsError('TX_ID_MISMATCH', 'Transaction ID was already used for a different operation.', 409);
          }
          const meta = d.meta && typeof d.meta === 'object' ? (d.meta as Record<string, unknown>) : {};
          return {
            ok: true,
            idempotentReplay: true,
            ...meta,
            nextCash: Number(d.nextCash ?? 0),
            nextGems: Number(d.nextGems ?? 0),
            walletRev: Number(d.walletRev ?? 1),
          };
        }
      }

      const [
        saveSnap,
        walletSnap,
        playerSnap,
        progressSnap,
        aiTodaySnap,
        legacyTodaySnap,
        restrictionSnap,
        ...claimSnaps
      ] = await Promise.all([
        tx.get(`saves/${auth.uid}`),
        tx.get(`players/${auth.uid}/private/wallet`),
        tx.get(`players/${auth.uid}`),
        tx.get(`players/${auth.uid}/private/adProgress`),
        tx.get(`players/${auth.uid}/aiAdDaily/${status.karachiDayKey}`),
        tx.get(`players/${auth.uid}/adDaily/${status.karachiDayKey}`),
        tx.get(`players/${auth.uid}/private/aiAdRestriction`),
        ...AD_MILESTONES.map((m) => tx.get(`players/${auth.uid}/adClaims/${m.id}`)),
        ...AD_MILESTONES.map((m) =>
          tx.get(`players/${auth.uid}/adClaims/${LEGACY_EQUIVALENT_CLAIM_DOC_MAP[m.id]}`),
        ),
      ]);

      if (
        restrictionSnap.exists &&
        restrictionSnap.data?.active === true &&
        Number(restrictionSnap.data?.restrictedUntilMs || 0) > nowMs
      ) {
        throw new AdsError(
          'ACCOUNT_RESTRICTED',
          'Temporary Access Restriction is active on your account.',
          403,
        );
      }

      const aiToday = aiTodaySnap.exists
        ? Math.min(DAILY_AD_LIMIT, capNum(aiTodaySnap.data?.completedCount, DAILY_AD_LIMIT))
        : 0;
      const legacyToday = legacyTodaySnap.exists
        ? Math.min(DAILY_AD_LIMIT, capNum(legacyTodaySnap.data?.verifiedCount, DAILY_AD_LIMIT))
        : 0;
      const todayVerifiedAds = Math.min(DAILY_AD_LIMIT, Math.max(aiToday, legacyToday));
      const remainingToday = Math.max(0, DAILY_AD_LIMIT - todayVerifiedAds);

      const rawCum = progressSnap.exists
        ? capNum(progressSnap.data?.cumulativeVerifiedAds, 1_000_000_000)
        : 0;
      const rawAiCum = progressSnap.exists
        ? capNum(progressSnap.data?.aiCompletedAds, 1_000_000_000)
        : 0;

      const reconciledCumulative = Math.max(
        rawCum,
        rawAiCum,
        verifiedCompletionCount,
        recentDailySum,
        todayVerifiedAds,
      );
      const syncedAdCountDelta = Math.max(0, reconciledCumulative - rawCum);

      if (syncedAdCountDelta > 0 || !progressSnap.exists) {
        tx.set(
          `players/${auth.uid}/private/adProgress`,
          {
            uid: auth.uid,
            cumulativeVerifiedAds: reconciledCumulative,
            aiCompletedAds: Math.max(rawAiCum, verifiedCompletionCount, recentDailySum, todayVerifiedAds),
            lastVerifiedDay: String(progressSnap.data?.lastVerifiedDay || status.karachiDayKey),
            lastVerifiedAtMs: capNum(progressSnap.data?.lastVerifiedAtMs, 1e14) || nowMs,
            reconciledAtMs: nowMs,
            updatedAtMs: nowMs,
            updatedAt: new Date(nowMs),
          },
          { merge: true, serverTimestampFields: ['updatedAt'] },
        );
      }

      const claims: Record<
        AdMilestoneId,
        { claimed: boolean; choice?: string | null; claimedAt?: unknown }
      > = {
        diamonds_5: { claimed: false },
        buddy_15: { claimed: false },
        weekly_sub_30: { claimed: false },
      };

      AD_MILESTONES.forEach((m, idx) => {
        const currentSnap = claimSnaps[idx];
        const legacySnap = claimSnaps[AD_MILESTONES.length + idx];
        const effectiveSnap = currentSnap?.exists && currentSnap.data ? currentSnap : legacySnap;
        if (effectiveSnap?.exists && effectiveSnap.data) {
          claims[m.id] = {
            claimed: true,
            choice: typeof effectiveSnap.data.choice === 'string' ? effectiveSnap.data.choice : null,
            claimedAt: effectiveSnap.data.claimedAt || null,
          };
        }
      });

      const grantedMilestones: AdMilestoneId[] = [];
      let totalDiamondsAdded = 0;
      let totalBuddyCoinsAdded = 0;

      let nextCash = 0;
      let nextGems = 0;
      let nextBuddyCoins = 0;
      let walletRev = 1;

      if (saveSnap.exists && walletSnap.exists && playerSnap.exists) {
        const rawSave = (saveSnap.data?.save && typeof saveSnap.data.save === 'object'
          ? saveSnap.data.save
          : {}) as Record<string, unknown>;
        const walletDoc = walletSnap.data || {};
        const walletCash =
          walletDoc.cash !== undefined ? capNum(walletDoc.cash, 1e13) : capNum(rawSave.cash, 1e13);
        const walletGems =
          walletDoc.gems !== undefined ? capNum(walletDoc.gems, 1e9) : capNum(rawSave.gems, 1e9);
        const walletBuddyCoins =
          walletDoc.buddyCoins !== undefined
            ? capBuddyCoins(walletDoc.buddyCoins)
            : capBuddyCoins(rawSave.buddyCoins);
        const walletStk =
          walletDoc.stk && typeof walletDoc.stk === 'object'
            ? cleanStickersMap(walletDoc.stk as Record<string, number>)
            : cleanStickersMap(rawSave.stk as Record<string, number> | undefined);
        const lastBuddyClaimDay =
          typeof walletDoc.lastBuddyClaimDay === 'string' &&
          /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(walletDoc.lastBuddyClaimDay)
            ? walletDoc.lastBuddyClaimDay
            : undefined;
        walletRev = Math.max(1, Math.min(1e9, Math.floor(Number(walletDoc.rev) || 1)));

        let workingState = migrateState(
          {
            ...rawSave,
            cash: walletCash,
            gems: walletGems,
            buddyCoins: walletBuddyCoins,
            stk: walletStk,
          } as Partial<GameState>,
          nowMs,
        );
        workingState.cash = walletCash;
        workingState.gems = walletGems;
        workingState.buddyCoins = walletBuddyCoins;
        workingState.stk = walletStk;

        if (claimMissing) {
          for (const autoId of ['diamonds_5', 'buddy_15'] as const) {
            const def = AD_MILESTONES.find((m) => m.id === autoId);
            if (!def || claims[autoId].claimed || reconciledCumulative < def.requiredAds) {
              continue;
            }
            const rewardRes = applyAdMilestoneReward({
              state: workingState,
              milestoneId: autoId,
              cumulativeVerifiedAds: reconciledCumulative,
              alreadyClaimed: false,
              nowMs,
            });
            if (rewardRes.ok) {
              workingState = rewardRes.state;
              grantedMilestones.push(autoId);
              totalDiamondsAdded += rewardRes.diamondsAdded;
              totalBuddyCoinsAdded += rewardRes.buddyCoinsAdded;
              claims[autoId] = { claimed: true, choice: null, claimedAt: nowMs };
              tx.set(
                `players/${auth.uid}/adClaims/${autoId}`,
                {
                  uid: auth.uid,
                  milestoneId: autoId,
                  requiredAds: def.requiredAds,
                  cumulativeAtClaim: reconciledCumulative,
                  choice: null,
                  buddyCoinsAdded: rewardRes.buddyCoinsAdded,
                  diamondsAdded: rewardRes.diamondsAdded,
                  reconciled: true,
                  claimedAt: new Date(nowMs),
                },
                { requireMissing: true, serverTimestampFields: ['claimedAt'] },
              );
            }
          }
        }

        const cleanedSave = cleanSavePayload(workingState, nowMs);
        nextCash = capNum(cleanedSave.cash, 1e13);
        nextGems = capNum(cleanedSave.gems, 1e9);
        nextBuddyCoins = capBuddyCoins(cleanedSave.buddyCoins);
        const nextStk = cleanStickersMap(cleanedSave.stk as Record<string, number> | undefined);

        if (grantedMilestones.length > 0) {
          const nextRev = Math.min(1e9, walletRev + 1);
          walletRev = nextRev;
          const gdp = Math.max(1, capNum(calculateGdp(workingState), 1e13));
          const level = Math.max(1, Math.min(MAX_PLAYER_LEVEL, Math.floor(playerLevel(workingState))));
          const rank = Math.max(0, Math.min(CLOUD_MAX_RANK, Math.floor(Number(workingState.rank) || 0)));
          const activeSub = getActiveSubscription(workingState, nowMs);
          const eqCos = getEquippedCosmetics(workingState);

          tx.update(`saves/${auth.uid}`, { save: cleanedSave });
          tx.set(
            `players/${auth.uid}/private/wallet`,
            {
              cash: nextCash,
              gems: nextGems,
              buddyCoins: nextBuddyCoins,
              ...(lastBuddyClaimDay ? { lastBuddyClaimDay } : {}),
              stk: nextStk,
              rev: nextRev,
              sid: sanitizeSid(body.sid, sanitizeSid(walletDoc.sid, sid)),
              t: new Date(nowMs),
            },
            { serverTimestampFields: ['t'] },
          );
          tx.update(
            `players/${auth.uid}`,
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
              eqStk: sanitizeCosmeticIdField(workingState.eqStk),
              lastSeen: new Date(nowMs),
            },
            { serverTimestampFields: ['lastSeen'] },
          );

          if (Math.abs(nextBuddyCoins - walletBuddyCoins) >= 0.05) {
            recordBuddyCoinTxInTx({
              tx,
              uid: auth.uid,
              txId: txId ? `bc_${txId}` : makeBuddyCoinTxId('ad_reconcile', nowMs),
              source: 'ad_reconcile',
              sourceLabel: `Ad Milestone Reconcile (${grantedMilestones.join(', ')})`,
              targetId: grantedMilestones.join(',').slice(0, 96),
              previousBalance: walletBuddyCoins,
              updatedBalance: nextBuddyCoins,
              nowMs,
              meta: { grantedMilestones: grantedMilestones.join(','), buddyCoinsAdded: totalBuddyCoinsAdded },
            });
          }
        }
      }

      const pendingSubscriptionChoice =
        !claims.weekly_sub_30.claimed && reconciledCumulative >= 30;

      const resultPayload = {
        ok: true,
        uid: auth.uid,
        cumulativeVerifiedAds: reconciledCumulative,
        todayVerifiedAds,
        dailyLimit: DAILY_AD_LIMIT,
        remainingToday,
        syncedAdCountDelta,
        grantedMilestones,
        diamondsAdded: totalDiamondsAdded,
        buddyCoinsAdded: Number(totalBuddyCoinsAdded.toFixed(1)),
        pendingSubscriptionChoice,
        claims,
        nextCash,
        nextGems,
        nextBuddyCoins,
        walletRev,
        karachiDayKey: status.karachiDayKey,
        serverNowMs: status.serverNowMs,
        nextResetAtMs: status.nextResetAtMs,
        msUntilReset: status.msUntilReset,
      };

      if (txId && grantedMilestones.length > 0) {
        tx.set(
          `players/${auth.uid}/economyReceipts/${txId}`,
          {
            txId,
            uid: auth.uid,
            kind: 'ad_reconcile',
            targetId: grantedMilestones.join(','),
            cashDelta: 0,
            gemsDelta: totalDiamondsAdded,
            nextCash,
            nextGems,
            walletRev,
            meta: resultPayload,
            createdAt: new Date(nowMs),
          },
          { requireMissing: true, serverTimestampFields: ['createdAt'] },
        );
      }

      return resultPayload;
    });

    sendJson(res, 200, out);
  } catch (err) {
    handleAdsFailure(res, err, 'AD_RECONCILE_FAILED', deps);
  }
}
