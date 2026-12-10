import crypto from 'node:crypto';
import {
  CLOUD_MAX_RANK,
  QUEUE_SUBSCRIPTIONS,
  SUBSCRIPTIONS,
} from '../src/game/constants.js';
import { COSMETIC_BY_ID } from '../src/game/cosmetics.js';
import {
  analyzePlayerProgression,
  applyCrateDropToState,
  applyEventRewardGrantToState,
  applyUseEventInventoryItem,
  buildAdaptiveQuestChains,
  buildDailyAdaptiveMissions,
  captureAdaptiveBaseline,
  compareEventLeaderboardRows,
  computeRewardGrantTotals,
  createDefaultWinterFestivalConfig,
  DEFAULT_WINTER_START_MS,
  evaluateAdaptiveMetric,
  evaluateEventMetric,
  EVENT_CRATE_IDS,
  EVENT_CRATES,
  EVENT_CRATES_BY_ID,
  EVENT_CONSUMABLE_ITEMS,
  EVENT_ITEMS_BY_ID,
  getActiveEventWeekIndex,
  getEligibleSevenDaySubscriptionOptions,
  getEventWeekBounds,
  getKarachiEventDayKey,
  getWeeklyTop3RewardForRank,
  LOCKABLE_ADAPTIVE_METRICS,
  MAX_EVENT_MILESTONE_POINTS,
  pickWeightedCrateDrop,
  resolveEffectiveEventStatus,
  simulateEventEconomyImpact,
  WEEKLY_RANK2_DIAMONDS,
  WEEKLY_RANK3_SOVEREIGN_COINS,
  WEEKLY_WINNER_BUDDY_COINS,
  WINTER_FESTIVAL_DURATION_DAYS,
  WINTER_FESTIVAL_DURATION_MS,
  WINTER_FESTIVAL_ID,
  type AdaptiveDifficultyTier,
  type EventAuditLogEntry,
  type EventConfig,
  type EventCrateId,
  type EventCrateOpenHistoryEntry,
  type EventEconomySimulationResult,
  type EventLeaderboardRow,
  type EventLifecycleStatus,
  type EventMilestoneDef,
  type EventMissionDef,
  type EventParticipantState,
  type EventPointLedgerEntry,
  type EventQuestDef,
  type EventRewardGrant,
  type EventSubscriptionRewardClaim,
  type EventSuspiciousEntry,
  type EventWeeklyWinnerRecord,
  type LockedMissionRecord,
  type WeeklyTop3DeliveryStatus,
  type WeeklyTop3Placement,
} from '../src/game/events.js';
import { MAX_PLAYER_LEVEL } from '../src/game/economy.js';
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
  getQueryParam,
  readJsonBody,
  sendEmpty,
  sendJson,
  type ApiRequest,
  type ApiResponse,
} from './httpHelpers.js';
import { makeBuddyCoinTxId, recordBuddyCoinTxInTx } from './buddyCoinService.js';
import { loadPlayerPermanentClaimState } from './economyHandlers.js';
import {
  canonicalDocIdFromKey,
  collectHistoricalCanonicalClaims,
  getEventMilestoneCanonicalKeys,
  isEventMilestonePermanentlyClaimed,
  type PermanentRewardClaimRecord,
} from '../src/game/rewardIdentity.js';

export const EVENT_RESTRICTION_DURATION_MS = 30 * 60 * 1000;
export const CLIENT_CLOCK_MAX_SKEW_MS = 300 * 1000;

const DEFAULT_EVENT_ADMIN_EMAILS = [
  'syedmuhammad2027@gmail.com',
  'itxmuhammad2022@gmail.com',
  'geobrand2027@gmail.com',
];

export interface EventHandlerDeps {
  verifyAuth?: (authHeader: string | undefined) => Promise<VerifiedBearerAuth | null>;
  createDb?: (idToken: string) => DbAdapter;
  isAdminConfigured?: () => boolean;
  nowFn?: () => number;
  env?: Record<string, string | undefined>;
}

export interface EventRestrictionStatus {
  restricted: boolean;
  reason: string;
  violationCode: string;
  restrictedAtMs: number;
  restrictedUntilMs: number;
  remainingMs: number;
  violationCount: number;
}

class EventServiceError extends Error {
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
  return String(raw ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, maxLen);
}

function sanitizeOptionalTxId(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (!/^[a-zA-Z0-9_-]{8,96}$/.test(s)) {
    throw new EventServiceError('INVALID_TX_ID', 'Transaction ID format is invalid.', 400);
  }
  return s;
}

function sanitizeText(raw: unknown, maxLen: number): string {
  return String(raw ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .trim()
    .slice(0, maxLen);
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

function hasServerAdminPrivileges(deps?: EventHandlerDeps): boolean {
  if (deps?.isAdminConfigured) return Boolean(deps.isAdminConfigured());
  if (deps?.createDb) return true;
  try {
    return isServiceAccountConfigured();
  } catch {
    return false;
  }
}

function getEnvMap(deps?: EventHandlerDeps): Record<string, string | undefined> {
  return deps?.env || process.env;
}

function buildAdminEmailSet(env: Record<string, string | undefined>): Set<string> {
  const out = new Set<string>(DEFAULT_EVENT_ADMIN_EMAILS);
  for (const key of ['EVENT_ADMIN_EMAILS', 'AI_ADS_ADMIN_EMAILS']) {
    const raw = String(env[key] || '').trim();
    if (!raw) continue;
    for (const part of raw.split(',')) {
      const clean = part.trim().toLowerCase();
      if (clean) out.add(clean);
    }
  }
  return out;
}

function buildAdminUidSet(env: Record<string, string | undefined>): Set<string> {
  const out = new Set<string>();
  for (const key of ['EVENT_ADMIN_UIDS', 'AI_ADS_ADMIN_UIDS']) {
    const raw = String(env[key] || '').trim();
    if (!raw) continue;
    for (const part of raw.split(',')) {
      const clean = part.trim();
      if (clean) out.add(clean);
    }
  }
  return out;
}

async function isEventAdminUser(
  auth: VerifiedBearerAuth,
  db: DbAdapter,
  env: Record<string, string | undefined>,
  canWriteServerDocs: boolean,
): Promise<boolean> {
  if (!auth.uid) return false;
  if (buildAdminUidSet(env).has(auth.uid)) return true;

  const email = String(auth.email || '').trim().toLowerCase();
  if (email && auth.emailVerified === true && buildAdminEmailSet(env).has(email)) {
    return true;
  }

  if (canWriteServerDocs) {
    try {
      const snap = await db.getDoc(`admins/${auth.uid}`);
      if (snap.exists && snap.data?.enabled === true) {
        return true;
      }
    } catch {
      // Ignore admin lookup failure
    }
  }
  return false;
}

async function prepareRequest(
  req: ApiRequest,
  res: ApiResponse,
  deps: EventHandlerDeps | undefined,
  allowedMethods: Array<'GET' | 'POST'>,
  opts?: { requireAdmin?: boolean },
): Promise<{
  auth: VerifiedBearerAuth;
  body: Record<string, unknown>;
  db: DbAdapter;
  nowMs: number;
  canWriteServerDocs: boolean;
  env: Record<string, string | undefined>;
} | null> {
  const corsAllowed = applyCorsHeaders(req, res);
  if (req.method === 'OPTIONS') {
    sendEmpty(res, corsAllowed ? 204 : 403);
    return null;
  }
  if (!corsAllowed) {
    sendJson(res, 403, { ok: false, code: 'ORIGIN_NOT_ALLOWED', error: 'Origin not allowed.' });
    return null;
  }
  const method = String(req.method || 'GET').toUpperCase() as 'GET' | 'POST';
  if (!allowedMethods.includes(method)) {
    sendJson(res, 405, { ok: false, code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed.' });
    return null;
  }

  const verifyAuth = deps?.verifyAuth || verifyBearerAuth;
  const auth = await verifyAuth(req.headers.authorization);
  if (!auth?.uid) {
    sendJson(res, 401, { ok: false, code: 'UNAUTHENTICATED', error: 'Authentication required.' });
    return null;
  }

  let body: Record<string, unknown> = {};
  if (method === 'POST') {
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
  }

  const canWriteServerDocs = hasServerAdminPrivileges(deps);
  if (opts?.requireAdmin && !canWriteServerDocs) {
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
  const nowMs = (deps?.nowFn || Date.now)();
  return {
    auth,
    body,
    db: createDb(auth.idToken),
    nowMs,
    canWriteServerDocs,
    env: getEnvMap(deps),
  };
}

function handleFailure(
  res: ApiResponse,
  err: unknown,
  fallbackCode: string,
  deps?: EventHandlerDeps,
): void {
  if (err instanceof EventServiceError) {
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
  sendJson(res, 500, {
    ok: false,
    code: 'EVENTS_SERVER_ERROR',
    error: 'Failed to process event operation.',
  });
}

function parseRestrictionSnap(
  restrictionSnap: DbDocSnapshot,
  abuseSnap: DbDocSnapshot | undefined,
  nowMs: number,
): EventRestrictionStatus {
  const abuseData = abuseSnap?.exists && abuseSnap.data ? abuseSnap.data : {};
  const abuseCount = capNum(abuseData.violationCount, 10_000);
  if (!restrictionSnap.exists || !restrictionSnap.data) {
    return {
      restricted: false,
      reason: '',
      violationCode: '',
      restrictedAtMs: 0,
      restrictedUntilMs: 0,
      remainingMs: 0,
      violationCount: abuseCount,
    };
  }
  const d = restrictionSnap.data;
  const active = Boolean(d.active);
  const restrictedAtMs = capNum(d.restrictedAtMs, 1e14);
  const restrictedUntilMs = capNum(d.restrictedUntilMs, 1e14);
  const violationCount = Math.max(abuseCount, capNum(d.violationCount, 10_000));
  if (active && restrictedUntilMs > nowMs) {
    return {
      restricted: true,
      reason: String(
        d.reason ||
          'A confirmed economy or event security exploit triggered a 30-minute temporary restriction.',
      ),
      violationCode: String(d.violationCode || 'EVENT_SECURITY_VIOLATION'),
      restrictedAtMs,
      restrictedUntilMs,
      remainingMs: restrictedUntilMs - nowMs,
      violationCount,
    };
  }
  return {
    restricted: false,
    reason: '',
    violationCode: '',
    restrictedAtMs: 0,
    restrictedUntilMs: 0,
    remainingMs: 0,
    violationCount,
  };
}

async function applyEventExploitRestriction(params: {
  db: DbAdapter;
  uid: string;
  eventId: string;
  nowMs: number;
  code: string;
  reason: string;
  severity?: 'low' | 'medium' | 'high';
  detail: string;
  canWriteServerDocs: boolean;
}): Promise<EventRestrictionStatus> {
  const {
    db,
    uid,
    eventId,
    nowMs,
    code,
    reason,
    severity = 'high',
    detail,
    canWriteServerDocs,
  } = params;
  const suspiciousId = `susp_${Math.floor(nowMs)}_${crypto.randomBytes(4).toString('hex')}`;
  const violationId = `viol_${Math.floor(nowMs)}_${crypto.randomBytes(4).toString('hex')}`;
  const restrictedUntilMs = Math.floor(nowMs) + EVENT_RESTRICTION_DURATION_MS;

  const suspiciousDoc: EventSuspiciousEntry = {
    id: suspiciousId,
    eventId,
    uid,
    code: sanitizeDocId(code, 48),
    reason: sanitizeText(reason, 180),
    detail: sanitizeText(detail, 180),
    severity,
    createdAtMs: Math.floor(nowMs),
    resolved: false,
  };

  await db
    .setDoc(
      `events/${eventId}/suspicious/${suspiciousId}`,
      suspiciousDoc as unknown as Record<string, unknown>,
    )
    .catch(() => null);

  let nextCount = 1;
  if (canWriteServerDocs) {
    const abuseSnap = await db.getDoc(`players/${uid}/private/economyAbuse`).catch(() => ({
      exists: false,
    } as DbDocSnapshot));
    const prevData = abuseSnap.exists && abuseSnap.data ? abuseSnap.data : {};
    const prevCount = capNum(prevData.violationCount, 10_000);
    nextCount = prevCount + 1;
    const prevRecent = Array.isArray(prevData.recentViolations)
      ? prevData.recentViolations.slice(-14)
      : [];
    const entry = {
      violationId,
      code: sanitizeDocId(code, 48),
      reason: sanitizeText(reason, 180),
      createdAtMs: Math.floor(nowMs),
      restrictedUntilMs,
    };
    await Promise.all([
      db.setDoc(`players/${uid}/economyViolations/${violationId}`, {
        ...entry,
        uid,
        evidence: { eventId, detail: sanitizeText(detail, 180) },
      }),
      db.setDoc(`players/${uid}/private/economyAbuse`, {
        uid,
        violationCount: nextCount,
        recentViolations: [...prevRecent, entry],
        lastViolationAtMs: Math.floor(nowMs),
        updatedAtMs: Math.floor(nowMs),
      }),
      db.setDoc(`players/${uid}/private/economyRestriction`, {
        uid,
        active: true,
        reason: entry.reason,
        violationCode: entry.code,
        restrictedAtMs: Math.floor(nowMs),
        restrictedUntilMs,
        violationCount: nextCount,
        updatedAtMs: Math.floor(nowMs),
      }),
    ]).catch(() => null);
  }

  return {
    restricted: true,
    reason,
    violationCode: sanitizeDocId(code, 48),
    restrictedAtMs: Math.floor(nowMs),
    restrictedUntilMs,
    remainingMs: EVENT_RESTRICTION_DURATION_MS,
    violationCount: nextCount,
  };
}

function hydrateState(
  saveDoc: Record<string, unknown> | undefined,
  walletDoc: Record<string, unknown> | undefined,
  nowMs: number,
): {
  state: GameState;
  walletCash: number;
  walletGems: number;
  walletBuddyCoins: number;
  lastBuddyClaimDay?: string;
  walletRev: number;
  walletSid: string;
} {
  const rawSave = (
    saveDoc?.save && typeof saveDoc.save === 'object' ? saveDoc.save : {}
  ) as Record<string, unknown>;
  const walletCash =
    walletDoc?.cash !== undefined ? capNum(walletDoc.cash, 1e13) : capNum(rawSave.cash, 1e13);
  const walletGems =
    walletDoc?.gems !== undefined ? capNum(walletDoc.gems, 1e9) : capNum(rawSave.gems, 1e9);
  const walletBuddyCoins =
    walletDoc?.buddyCoins !== undefined
      ? capBuddyCoins(walletDoc.buddyCoins)
      : capBuddyCoins(rawSave.buddyCoins);
  const lastBuddyClaimDay =
    typeof walletDoc?.lastBuddyClaimDay === 'string' &&
    /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(walletDoc.lastBuddyClaimDay)
      ? walletDoc.lastBuddyClaimDay
      : undefined;
  const walletStk =
    walletDoc?.stk && typeof walletDoc.stk === 'object'
      ? cleanStickersMap(walletDoc.stk as Record<string, number>)
      : cleanStickersMap(rawSave.stk as Record<string, number> | undefined);
  const walletRev = Math.max(1, Math.min(1e9, Math.floor(Number(walletDoc?.rev) || 1)));
  const walletSid = sanitizeDocId(walletDoc?.sid, 128) || 'srv';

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
    ...(lastBuddyClaimDay ? { lastBuddyClaimDay } : {}),
    walletRev,
    walletSid,
  };
}

function emptyParticipantState(uid: string, eventId: string, nowMs: number): EventParticipantState {
  return {
    uid,
    eventId,
    overallPoints: 0,
    weeklyPointsByWeek: {},
    weeklyReachedAtByWeek: {},
    overallReachedAtMs: 0,
    claimedMissions: {},
    claimedQuestSteps: {},
    claimedMilestones: {},
    claimedWeeklyWins: {},
    crates: {},
    inventory: {},
    crateHistory: [],
    acceptedMissions: {},
    lastActiveAtMs: Math.floor(nowMs),
    updatedAtMs: Math.floor(nowMs),
  };
}

const VALID_ADAPTIVE_TIERS = new Set<AdaptiveDifficultyTier>([
  'Beginner',
  'Intermediate',
  'Advanced',
  'Expert',
  'Elite',
  'Trillion-tier',
]);

function sanitizeAcceptedMissionsMap(raw: unknown): Record<string, LockedMissionRecord> {
  const out: Record<string, LockedMissionRecord> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>).slice(0, 64)) {
    const cleanKey = sanitizeDocId(k, 80);
    if (!cleanKey || !v || typeof v !== 'object') continue;
    const rec = v as Record<string, unknown>;
    const tier = VALID_ADAPTIVE_TIERS.has(rec.tier as AdaptiveDifficultyTier)
      ? (rec.tier as AdaptiveDifficultyTier)
      : 'Beginner';
    out[cleanKey] = {
      missionId: sanitizeDocId(rec.missionId, 80) || cleanKey,
      dayKey: sanitizeText(rec.dayKey, 16) || '',
      tier,
      metric: sanitizeDocId(rec.metric, 48) as LockedMissionRecord['metric'],
      target: Math.max(1, Number(rec.target) || 1),
      baselineValue: Math.max(0, Math.floor(Number(rec.baselineValue) || 0)),
      points: Math.max(1, Math.min(1000, capNum(rec.points, 1000))),
      title: sanitizeText(rec.title, 90) || 'Mission',
      objectiveLabel: sanitizeText(rec.objectiveLabel, 110) || 'Objective',
      lockedAtMs: capNum(rec.lockedAtMs, 1e14),
    };
  }
  return out;
}

function sanitizeCrateHistory(raw: unknown): EventCrateOpenHistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: EventCrateOpenHistoryEntry[] = [];
  for (const item of raw.slice(0, 40)) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const crateId = rec.crateId as EventCrateId;
    if (!EVENT_CRATES_BY_ID.has(crateId)) continue;
    const itemsGranted: Record<string, number> = {};
    if (rec.itemsGranted && typeof rec.itemsGranted === 'object') {
      for (const [ik, iv] of Object.entries(rec.itemsGranted as Record<string, unknown>)) {
        if (EVENT_ITEMS_BY_ID.has(ik) && Number(iv) > 0) {
          itemsGranted[ik] = capNum(iv, 999);
        }
      }
    }
    out.push({
      txId: sanitizeDocId(rec.txId, 96) || 'crate',
      crateId,
      crateName: sanitizeText(rec.crateName, 64) || 'Crate',
      dropId: sanitizeDocId(rec.dropId, 64) || 'drop',
      dropLabel: sanitizeText(rec.dropLabel, 140) || 'Reward',
      cashGranted: capNum(rec.cashGranted, 1e12),
      diamondsGranted: capNum(rec.diamondsGranted, 10_000),
      itemsGranted,
      stickersGranted: Array.isArray(rec.stickersGranted)
        ? rec.stickersGranted.map((s) => sanitizeDocId(s, 32)).filter(Boolean).slice(0, 12)
        : [],
      cosmeticsGranted: Array.isArray(rec.cosmeticsGranted)
        ? rec.cosmeticsGranted.map((c) => sanitizeCosmeticIdField(String(c || ''))).filter(Boolean).slice(0, 12)
        : [],
      openedAtMs: capNum(rec.openedAtMs, 1e14),
    });
  }
  return out;
}

function normalizeParticipantState(
  raw: Record<string, unknown> | undefined,
  uid: string,
  eventId: string,
  nowMs: number,
): EventParticipantState {
  if (!raw) return emptyParticipantState(uid, eventId, nowMs);
  const mapNums = (m: unknown, cap = 1e14): Record<string, number> => {
    const out: Record<string, number> = {};
    if (!m || typeof m !== 'object' || Array.isArray(m)) return out;
    for (const [k, v] of Object.entries(m as Record<string, unknown>)) {
      const cleanK = sanitizeDocId(k, 80);
      if (!cleanK) continue;
      out[cleanK] = capNum(v, cap);
    }
    return out;
  };
  const cleanCrates: Record<string, number> = {};
  if (raw.crates && typeof raw.crates === 'object' && !Array.isArray(raw.crates)) {
    for (const [k, v] of Object.entries(raw.crates as Record<string, unknown>)) {
      if (EVENT_CRATES_BY_ID.has(k as EventCrateId)) {
        const qty = capNum(v, 99);
        if (qty > 0) cleanCrates[k] = qty;
      }
    }
  }
  const cleanInventory: Record<string, number> = {};
  if (raw.inventory && typeof raw.inventory === 'object' && !Array.isArray(raw.inventory)) {
    for (const [k, v] of Object.entries(raw.inventory as Record<string, unknown>)) {
      if (EVENT_ITEMS_BY_ID.has(k)) {
        const qty = capNum(v, 999);
        if (qty > 0) cleanInventory[k] = qty;
      }
    }
  }
  let subscriptionRewardClaim: EventSubscriptionRewardClaim | undefined;
  if (raw.subscriptionRewardClaim && typeof raw.subscriptionRewardClaim === 'object') {
    const sc = raw.subscriptionRewardClaim as Record<string, unknown>;
    const tier = String(sc.tier || '');
    const subKind = sc.subKind === 'queue' ? 'queue' : 'account';
    if (tier === 'monthly' || tier === 'q_7d') {
      subscriptionRewardClaim = {
        tier,
        subKind,
        title: sanitizeText(sc.title, 64) || (tier === 'monthly' ? 'Ultimate Plan' : 'Weekly Mega Queue'),
        activatedAtMs: capNum(sc.activatedAtMs, 1e14),
        expiresAtMs: capNum(sc.expiresAtMs, 1e14),
      };
    }
  }

  return {
    uid,
    eventId,
    overallPoints: capNum(raw.overallPoints, 200_000),
    weeklyPointsByWeek: mapNums(raw.weeklyPointsByWeek, 200_000),
    weeklyReachedAtByWeek: mapNums(raw.weeklyReachedAtByWeek),
    overallReachedAtMs: capNum(raw.overallReachedAtMs, 1e14),
    claimedMissions: mapNums(raw.claimedMissions),
    claimedQuestSteps: mapNums(raw.claimedQuestSteps),
    claimedMilestones: mapNums(raw.claimedMilestones),
    claimedWeeklyWins: mapNums(raw.claimedWeeklyWins),
    crates: cleanCrates,
    inventory: cleanInventory,
    crateHistory: sanitizeCrateHistory(raw.crateHistory),
    acceptedMissions: sanitizeAcceptedMissionsMap(raw.acceptedMissions),
    ...(VALID_ADAPTIVE_TIERS.has(raw.adaptiveTier as AdaptiveDifficultyTier)
      ? { adaptiveTier: raw.adaptiveTier as AdaptiveDifficultyTier }
      : {}),
    ...(subscriptionRewardClaim ? { subscriptionRewardClaim } : {}),
    lastActiveAtMs: capNum(raw.lastActiveAtMs, 1e14) || Math.floor(nowMs),
    updatedAtMs: capNum(raw.updatedAtMs, 1e14) || Math.floor(nowMs),
  };
}

function normalizeEventConfig(
  raw: Record<string, unknown> | undefined,
  fallbackId = WINTER_FESTIVAL_ID,
): EventConfig {
  const base = createDefaultWinterFestivalConfig(DEFAULT_WINTER_START_MS);
  if (!raw) return base;
  const id = sanitizeDocId(raw.id, 64) || fallbackId;
  const startAtMs = capNum(raw.startAtMs, 1e13) || base.startAtMs;
  const enforceExact30Days =
    raw.enforceExact30Days === undefined ? id === WINTER_FESTIVAL_ID : Boolean(raw.enforceExact30Days);
  const rawEnd = capNum(raw.endAtMs, 1e13) || startAtMs + WINTER_FESTIVAL_DURATION_MS;
  const endAtMs = enforceExact30Days ? startAtMs + WINTER_FESTIVAL_DURATION_MS : Math.max(startAtMs + 86_400_000, rawEnd);
  const durationDays = Math.max(1, Math.min(90, Math.round((endAtMs - startAtMs) / 86_400_000)));
  const validStatus: EventLifecycleStatus = (
    ['draft', 'scheduled', 'active', 'paused', 'completed'].includes(String(raw.status))
      ? String(raw.status)
      : base.status
  ) as EventLifecycleStatus;

  const sanitizeGrant = (g: unknown): EventRewardGrant | undefined => {
    if (!g || typeof g !== 'object') return undefined;
    const rec = g as Record<string, unknown>;
    const out: EventRewardGrant = {};
    if (rec.cash !== undefined && Number(rec.cash) > 0) out.cash = capNum(rec.cash, 5_000_000);
    if (rec.diamonds !== undefined && Number(rec.diamonds) > 0) out.diamonds = capNum(rec.diamonds, 500);
    if (rec.buddyCoins !== undefined && Number(rec.buddyCoins) > 0) {
      out.buddyCoins = capBuddyCoins(rec.buddyCoins);
    }
    if (typeof rec.crateId === 'string' && EVENT_CRATES_BY_ID.has(rec.crateId as EventCrateId)) {
      out.crateId = rec.crateId as EventCrateId;
    }
    if (rec.requiresSubscriptionChoice) {
      out.requiresSubscriptionChoice = true;
    }
    if (typeof rec.subscriptionTier === 'string' && SUBSCRIPTIONS.some((s) => s.id === rec.subscriptionTier)) {
      out.subscriptionTier = rec.subscriptionTier as EventRewardGrant['subscriptionTier'];
    }
    if (
      typeof rec.queueSubscriptionTier === 'string' &&
      QUEUE_SUBSCRIPTIONS.some((q) => q.id === rec.queueSubscriptionTier)
    ) {
      out.queueSubscriptionTier = rec.queueSubscriptionTier as EventRewardGrant['queueSubscriptionTier'];
    }
    if (Array.isArray(rec.cosmeticIds)) {
      const cos = rec.cosmeticIds
        .map((c) => sanitizeCosmeticIdField(String(c || '')))
        .filter((c) => Boolean(c && COSMETIC_BY_ID.has(c)));
      if (cos.length > 0) out.cosmeticIds = cos;
    }
    if (typeof rec.achievementId === 'string' && rec.achievementId.trim()) {
      out.achievementId = sanitizeDocId(rec.achievementId, 48);
    }
    return Object.keys(out).length > 0 ? out : undefined;
  };

  const missions: EventMissionDef[] =
    id === WINTER_FESTIVAL_ID
      ? []
      : Array.isArray(raw.missions)
        ? raw.missions
            .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
            .slice(0, 30)
            .map((m) => ({
              id: sanitizeDocId(m.id, 64),
              category: (['economy', 'construction', 'production', 'progression', 'special_winter'].includes(
                String(m.category),
              )
                ? String(m.category)
                : 'economy') as EventMissionDef['category'],
              title: sanitizeText(m.title, 80) || 'Mission',
              description: sanitizeText(m.description, 220) || 'Complete verified objective.',
              difficulty: (['Medium', 'Hard', 'Expert'].includes(String(m.difficulty))
                ? String(m.difficulty)
                : 'Medium') as EventMissionDef['difficulty'],
              objectiveLabel: sanitizeText(m.objectiveLabel, 90) || 'Target',
              metric: String(m.metric || 'net_income_per_sec') as EventMissionDef['metric'],
              target: Math.max(1, Number(m.target) || 1),
              points: Math.max(1, Math.min(2000, capNum(m.points, 2000))),
            }))
            .filter((m) => Boolean(m.id))
        : base.missions;

  const quests: EventQuestDef[] =
    id === WINTER_FESTIVAL_ID
      ? []
      : Array.isArray(raw.quests)
        ? raw.quests
            .filter((q): q is Record<string, unknown> => Boolean(q && typeof q === 'object'))
            .slice(0, 12)
            .map((q) => ({
              id: sanitizeDocId(q.id, 64),
              title: sanitizeText(q.title, 80) || 'Quest',
              category: (['economy', 'construction', 'production', 'progression', 'special_winter'].includes(
                String(q.category),
              )
                ? String(q.category)
                : 'progression') as EventQuestDef['category'],
              description: sanitizeText(q.description, 220) || 'Complete quest chain.',
              difficulty: (['Medium', 'Hard', 'Expert'].includes(String(q.difficulty))
                ? String(q.difficulty)
                : 'Hard') as EventQuestDef['difficulty'],
              steps: Array.isArray(q.steps)
                ? q.steps
                    .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
                    .slice(0, 10)
                    .map((s, idx) => ({
                      stepId: sanitizeDocId(s.stepId, 64) || `step_${idx + 1}`,
                      order: Math.max(1, capNum(s.order, 10) || idx + 1),
                      title: sanitizeText(s.title, 80) || `Step ${idx + 1}`,
                      description: sanitizeText(s.description, 220) || 'Complete step.',
                      objectiveLabel: sanitizeText(s.objectiveLabel, 90) || 'Target',
                      metric: String(s.metric || 'total_buildings') as EventMissionDef['metric'],
                      target: Math.max(1, Number(s.target) || 1),
                      points: Math.max(1, Math.min(2000, capNum(s.points, 2000))),
                    }))
                : [],
            }))
            .filter((q) => Boolean(q.id) && q.steps.length > 0)
        : base.quests;

  const rawMilestones: EventMilestoneDef[] = Array.isArray(raw.milestones)
    ? raw.milestones
        .filter((ms): ms is Record<string, unknown> => Boolean(ms && typeof ms === 'object'))
        .slice(0, 16)
        .map((ms, idx) => {
          const crateId =
            typeof ms.crateId === 'string' && EVENT_CRATES_BY_ID.has(ms.crateId as EventCrateId)
              ? (ms.crateId as EventCrateId)
              : undefined;
          const visualAsset: EventMilestoneDef['visualAsset'] =
            ms.visualAsset === 'frozen_castle'
              ? 'frozen_castle'
              : ms.visualAsset === 'crate_3d'
                ? 'crate_3d'
                : ms.visualAsset === 'subscription_crown'
                  ? 'subscription_crown'
                  : 'chest';
          return {
            id: sanitizeDocId(ms.id, 64) || `ms_${idx + 1}`,
            order: Math.max(1, capNum(ms.order, 20) || idx + 1),
            title: sanitizeText(ms.title, 80) || `Milestone ${idx + 1}`,
            description: sanitizeText(ms.description, 240) || 'Claim seasonal milestone.',
            pointsRequired: Math.max(1, capNum(ms.pointsRequired, 200_000)),
            ...(ms.isGrandReward ? { isGrandReward: true } : {}),
            ...(ms.requiresSubscriptionChoice ? { requiresSubscriptionChoice: true } : {}),
            ...(crateId ? { crateId } : {}),
            visualAsset,
            reward: sanitizeGrant(ms.reward) || { cash: 10_000 },
          };
        })
    : base.milestones;

  const rawRules = Array.isArray(raw.rulesSummary)
    ? raw.rulesSummary.map((r) => sanitizeText(r, 240)).filter(Boolean).slice(0, 12)
    : [];

  // Seamless upgrade of pre-rebalance Winter Festival Firestore config without touching any player progress/claims
  const isLegacyWinterDoc =
    id === WINTER_FESTIVAL_ID &&
    (!rawMilestones.some((m) => m.pointsRequired === MAX_EVENT_MILESTONE_POINTS) ||
      (Array.isArray(raw.missions) && raw.missions.length > 0) ||
      (Array.isArray(raw.quests) && raw.quests.length > 0) ||
      !rawRules.some((r) => /zero Bonus PTS/i.test(r)));
  const milestones = isLegacyWinterDoc ? base.milestones : rawMilestones;

  const rawBudget = (raw.economyBudget && typeof raw.economyBudget === 'object'
    ? raw.economyBudget
    : {}) as Record<string, unknown>;

  return {
    id,
    title: sanitizeText(raw.title, 100) || base.title,
    subtitle: isLegacyWinterDoc ? base.subtitle : sanitizeText(raw.subtitle, 160) || base.subtitle,
    theme: raw.theme === 'seasonal_classic' ? 'seasonal_classic' : 'winter_festival',
    bannerIcon: sanitizeText(raw.bannerIcon, 16) || 'snowman',
    status: validStatus,
    published: Boolean(raw.published),
    noDailyLoginRewards: true,
    enforceExact30Days,
    durationDays,
    startAtMs,
    endAtMs,
    weeklyResetDays: [7, 7, 7, 9],
    weeklyPrizeBuddyCoins: WEEKLY_WINNER_BUDDY_COINS,
    rulesSummary:
      isLegacyWinterDoc || rawRules.length === 0
        ? base.rulesSummary
        : rawRules,
    missions,
    quests,
    milestones: milestones.length > 0 ? milestones : base.milestones,
    economyBudget: isLegacyWinterDoc
      ? base.economyBudget
      : {
          maxCoinsPerPlayer: capNum(rawBudget.maxCoinsPerPlayer, 20_000_000) || base.economyBudget.maxCoinsPerPlayer,
          maxDiamondsPerPlayer:
            capNum(rawBudget.maxDiamondsPerPlayer, 2_000) || base.economyBudget.maxDiamondsPerPlayer,
          maxBuddyCoinsFromMilestonesPerPlayer: capBuddyCoins(
            rawBudget.maxBuddyCoinsFromMilestonesPerPlayer ?? 0,
          ),
          maxWeeklyWinnerBuddyCoins: WEEKLY_WINNER_BUDDY_COINS,
          maxSubscriptionDaysPerPlayer:
            capNum(rawBudget.maxSubscriptionDaysPerPlayer, 30) || base.economyBudget.maxSubscriptionDaysPerPlayer,
        },
    updatedAtMs: capNum(raw.updatedAtMs, 1e13) || base.updatedAtMs,
    ...(typeof raw.updatedByUid === 'string' && raw.updatedByUid
      ? { updatedByUid: sanitizeDocId(raw.updatedByUid, 128) }
      : {}),
    ...(typeof raw.publishedAtMs === 'number' && raw.publishedAtMs > 0
      ? { publishedAtMs: capNum(raw.publishedAtMs, 1e13) }
      : {}),
  };
}

async function loadAllEvents(
  db: DbAdapter,
  nowMs: number,
  includeUnpublished: boolean,
  canWriteServerDocs: boolean,
): Promise<EventConfig[]> {
  let winterSnap = await db.getDoc(`events/${WINTER_FESTIVAL_ID}`).catch((err) => {
    if (isFirestorePermissionDenied(err)) return { exists: false } as DbDocSnapshot;
    throw err;
  });

  if (!winterSnap.exists && canWriteServerDocs) {
    const defWinter = createDefaultWinterFestivalConfig(DEFAULT_WINTER_START_MS, nowMs);
    await db
      .setDoc(`events/${WINTER_FESTIVAL_ID}`, defWinter as unknown as Record<string, unknown>)
      .catch(() => null);
    winterSnap = {
      exists: true,
      data: defWinter as unknown as Record<string, unknown>,
    };
  }

  let rows: Array<{ id: string; data: Record<string, unknown> }> = [];
  try {
    rows = await db.queryCollection('events', {
      orderByField: 'updatedAtMs',
      direction: 'DESC',
      limit: 30,
    });
  } catch (err) {
    if (!isFirestorePermissionDenied(err)) {
      throw err;
    }
  }

  const byId = new Map<string, EventConfig>();
  if (winterSnap.exists && winterSnap.data) {
    byId.set(WINTER_FESTIVAL_ID, normalizeEventConfig(winterSnap.data, WINTER_FESTIVAL_ID));
  } else {
    byId.set(
      WINTER_FESTIVAL_ID,
      createDefaultWinterFestivalConfig(DEFAULT_WINTER_START_MS, nowMs),
    );
  }

  for (const row of rows) {
    const cfg = normalizeEventConfig(row.data, row.id);
    if (!includeUnpublished && (!cfg.published || cfg.status === 'draft')) continue;
    byId.set(cfg.id, cfg);
  }

  const out: EventConfig[] = [];
  for (const cfg of byId.values()) {
    const effective = resolveEffectiveEventStatus(cfg, nowMs);
    if (effective === 'completed' && cfg.status !== 'completed' && canWriteServerDocs) {
      const closed: EventConfig = { ...cfg, status: 'completed', updatedAtMs: Math.floor(nowMs) };
      await db
        .setDoc(`events/${cfg.id}`, closed as unknown as Record<string, unknown>)
        .catch(() => null);
      await writeAuditLog(db, cfg.id, 'system', 'system@cety', 'auto_closed', `Automatically closed '${cfg.title}' at end time.`, nowMs);
      out.push(closed);
    } else {
      out.push({ ...cfg, status: effective });
    }
  }

  out.sort((a, b) => {
    if (a.id === WINTER_FESTIVAL_ID) return -1;
    if (b.id === WINTER_FESTIVAL_ID) return 1;
    return b.startAtMs - a.startAtMs;
  });
  return out;
}

async function writeAuditLog(
  db: DbAdapter,
  eventId: string,
  actorUid: string,
  actorEmail: string | undefined,
  action: string,
  summary: string,
  nowMs: number,
  simulationStatus?: EventEconomySimulationResult['status'],
): Promise<void> {
  const id = `aud_${Math.floor(nowMs)}_${crypto.randomBytes(4).toString('hex')}`;
  const entry: EventAuditLogEntry = {
    id,
    eventId,
    actorUid: sanitizeDocId(actorUid, 128) || 'system',
    ...(actorEmail ? { actorEmail: sanitizeText(actorEmail, 96) } : {}),
    action: sanitizeText(action, 48) || 'update',
    summary: sanitizeText(summary, 280) || 'Event updated',
    ...(simulationStatus ? { simulationStatus } : {}),
    createdAtMs: Math.floor(nowMs),
  };
  await db
    .setDoc(`events/${eventId}/auditLog/${id}`, entry as unknown as Record<string, unknown>)
    .catch(() => null);
}

async function loadLeaderboardRowsForWeek(
  db: DbAdapter,
  eventId: string,
  weekIndex: 1 | 2 | 3 | 4,
  nowMs: number,
  canReadParticipants: boolean,
): Promise<EventLeaderboardRow[]> {
  let lbDocs: Array<{ id: string; data: Record<string, unknown> }> = [];
  let weekLbDocs: Array<{ id: string; data: Record<string, unknown> }> = [];
  try {
    [weekLbDocs, lbDocs] = await Promise.all([
      db
        .queryCollection(`events/${eventId}/weeks/week_${weekIndex}/leaderboard`, {
          orderByField: 'weeklyPoints',
          direction: 'DESC',
          limit: 100,
        })
        .catch((err) => {
          if (isFirestorePermissionDenied(err)) return [];
          throw err;
        }),
      db
        .queryCollection(`events/${eventId}/leaderboard`, {
          orderByField: 'overallPoints',
          direction: 'DESC',
          limit: 100,
        })
        .catch((err) => {
          if (isFirestorePermissionDenied(err)) return [];
          throw err;
        }),
    ]);
  } catch (err) {
    if (!isFirestorePermissionDenied(err)) throw err;
  }

  const profileByUid = new Map<string, Record<string, unknown>>();
  for (const doc of lbDocs) {
    profileByUid.set(doc.id, doc.data);
  }

  const isRestrictedUid = (uid: string, docData?: Record<string, unknown>): boolean => {
    const docRestrict = docData ? capNum(docData.restrictedUntilMs, 1e14) : 0;
    const profRestrict = capNum(profileByUid.get(uid)?.restrictedUntilMs, 1e14);
    return Math.max(docRestrict, profRestrict) > nowMs;
  };

  const toNormalizedRow = (
    uid: string,
    d: Record<string, unknown>,
    weeklyPointsOverride?: number,
    reachedWeeklyAtOverride?: number,
  ): EventLeaderboardRow => {
    const prof = profileByUid.get(uid) || {};
    const restrictedUntilMs = Math.max(
      capNum(d.restrictedUntilMs, 1e14),
      capNum(prof.restrictedUntilMs, 1e14),
    );
    const cf = sanitizeCosmeticIdField(
      typeof d.cosFrame === 'string' && d.cosFrame ? d.cosFrame : typeof prof.cosFrame === 'string' ? prof.cosFrame : undefined,
    );
    const cn = sanitizeCosmeticIdField(
      typeof d.cosNameFx === 'string' && d.cosNameFx ? d.cosNameFx : typeof prof.cosNameFx === 'string' ? prof.cosNameFx : undefined,
    );
    const cb = sanitizeCosmeticIdField(
      typeof d.cosBadge === 'string' && d.cosBadge ? d.cosBadge : typeof prof.cosBadge === 'string' ? prof.cosBadge : undefined,
    );
    const cl = sanitizeCosmeticIdField(
      typeof d.cosLbAnim === 'string' && d.cosLbAnim ? d.cosLbAnim : typeof prof.cosLbAnim === 'string' ? prof.cosLbAnim : undefined,
    );
    return {
      uid,
      username: sanitizeText(d.username ?? prof.username, 24) || 'Tycoon',
      countryCode: sanitizeText(d.countryCode ?? prof.countryCode, 3) || 'US',
      countryName: sanitizeText(d.countryName ?? prof.countryName, 64) || 'United States',
      rank: Math.max(0, Math.min(CLOUD_MAX_RANK, capNum(d.rank ?? prof.rank, CLOUD_MAX_RANK))),
      gdp: capNum(d.gdp ?? prof.gdp, 1e13),
      ...(cf ? { cosFrame: cf } : {}),
      ...(cn ? { cosNameFx: cn } : {}),
      ...(cb ? { cosBadge: cb } : {}),
      ...(cl ? { cosLbAnim: cl } : {}),
      overallPoints: capNum(d.overallPoints, 200_000),
      weeklyPoints: weeklyPointsOverride ?? capNum(d.weeklyPoints, 200_000),
      reachedWeeklyAtMs: reachedWeeklyAtOverride ?? capNum(d.reachedWeeklyAtMs, 1e14),
      reachedOverallAtMs: capNum(d.reachedOverallAtMs, 1e14),
      weekIndex,
      ...(restrictedUntilMs > 0 ? { restrictedUntilMs } : {}),
      updatedAtMs: capNum(d.updatedAtMs, 1e14),
    };
  };

  const rowMap = new Map<string, EventLeaderboardRow>();

  for (const doc of weekLbDocs) {
    const d = doc.data;
    if (isRestrictedUid(doc.id, d)) continue;
    const weeklyPoints = capNum(d.weeklyPoints, 200_000);
    if (weeklyPoints <= 0) continue;
    rowMap.set(doc.id, toNormalizedRow(doc.id, d, weeklyPoints));
  }

  for (const doc of lbDocs) {
    if (rowMap.has(doc.id)) continue;
    const d = doc.data;
    if (isRestrictedUid(doc.id, d)) continue;
    const docWeek = capNum(d.weekIndex, 4) || 1;
    const weeklyPoints = docWeek === weekIndex ? capNum(d.weeklyPoints, 200_000) : 0;
    if (weeklyPoints <= 0) continue;
    rowMap.set(doc.id, toNormalizedRow(doc.id, d, weeklyPoints));
  }

  if (canReadParticipants) {
    let pDocs: Array<{ id: string; data: Record<string, unknown> }> = [];
    try {
      pDocs = await db.queryCollection(`events/${eventId}/participants`, {
        orderByField: 'overallPoints',
        direction: 'DESC',
        limit: 100,
      });
    } catch {
      pDocs = [];
    }
    for (const pDoc of pDocs) {
      const uid = pDoc.id;
      const p = normalizeParticipantState(pDoc.data, uid, eventId, nowMs);
      if (isRestrictedUid(uid)) continue;
      const weeklyPoints = capNum(p.weeklyPointsByWeek[String(weekIndex)], 200_000);
      if (weeklyPoints <= 0) continue;
      const reachedWeeklyAtMs = capNum(p.weeklyReachedAtByWeek[String(weekIndex)], 1e14);
      const existing = rowMap.get(uid);
      if (existing && existing.weeklyPoints >= weeklyPoints) continue;
      const prof = profileByUid.get(uid) || {};
      rowMap.set(
        uid,
        toNormalizedRow(
          uid,
          {
            ...prof,
            username: prof.username ?? pDoc.data.username,
            countryCode: prof.countryCode ?? pDoc.data.countryCode,
            countryName: prof.countryName ?? pDoc.data.countryName,
            overallPoints: p.overallPoints,
            reachedOverallAtMs: p.overallReachedAtMs,
            updatedAtMs: p.updatedAtMs,
          },
          weeklyPoints,
          reachedWeeklyAtMs,
        ),
      );
    }
  }

  const rows = Array.from(rowMap.values()).filter(
    (r) => r.weeklyPoints > 0 && !(r.restrictedUntilMs && r.restrictedUntilMs > nowMs),
  );
  rows.sort(compareEventLeaderboardRows);
  return rows;
}

async function summarizeWeekStandings(params: {
  db: DbAdapter;
  eventId: string;
  weekIndex: 1 | 2 | 3 | 4;
  uid: string;
  nowMs: number;
  canReadParticipants: boolean;
}): Promise<{
  rows: EventLeaderboardRow[];
  totalParticipants: number;
  myStandingRank: number | null;
  myStanding: EventLeaderboardRow | null;
}> {
  const { db, eventId, weekIndex, uid, nowMs, canReadParticipants } = params;
  const rows = await loadLeaderboardRowsForWeek(db, eventId, weekIndex, nowMs, canReadParticipants);
  const myIdx = uid ? rows.findIndex((r) => r.uid === uid) : -1;
  if (myIdx >= 0) {
    return {
      rows: rows.slice(0, 50),
      totalParticipants: rows.length,
      myStandingRank: myIdx + 1,
      myStanding: rows[myIdx],
    };
  }

  let myStanding: EventLeaderboardRow | null = null;
  if (uid) {
    const [weekDoc, lbDoc] = await Promise.all([
      db
        .getDoc(`events/${eventId}/weeks/week_${weekIndex}/leaderboard/${uid}`)
        .catch(() => ({ exists: false } as DbDocSnapshot)),
      db
        .getDoc(`events/${eventId}/leaderboard/${uid}`)
        .catch(() => ({ exists: false } as DbDocSnapshot)),
    ]);
    const restricted =
      Math.max(
        capNum(weekDoc.data?.restrictedUntilMs, 1e14),
        capNum(lbDoc.data?.restrictedUntilMs, 1e14),
      ) > nowMs;
    if (!restricted && weekDoc.exists && weekDoc.data) {
      const pts = capNum(weekDoc.data.weeklyPoints, 200_000);
      if (pts > 0) {
        myStanding = {
          uid,
          username: sanitizeText(weekDoc.data.username, 24) || 'Tycoon',
          countryCode: sanitizeText(weekDoc.data.countryCode, 3) || 'US',
          countryName: sanitizeText(weekDoc.data.countryName, 64) || 'United States',
          rank: Math.max(0, Math.min(CLOUD_MAX_RANK, capNum(weekDoc.data.rank, CLOUD_MAX_RANK))),
          gdp: capNum(weekDoc.data.gdp, 1e13),
          overallPoints: capNum(weekDoc.data.overallPoints, 200_000),
          weeklyPoints: pts,
          reachedWeeklyAtMs: capNum(weekDoc.data.reachedWeeklyAtMs, 1e14),
          reachedOverallAtMs: capNum(weekDoc.data.reachedOverallAtMs, 1e14),
          weekIndex,
          updatedAtMs: capNum(weekDoc.data.updatedAtMs, 1e14),
        };
      }
    }
  }

  const myStandingRank = myStanding ? rows.length + 1 : null;
  return {
    rows: rows.slice(0, 50),
    totalParticipants: myStandingRank ? Math.max(rows.length, myStandingRank) : rows.length,
    myStandingRank,
    myStanding,
  };
}

function computeDistributionStatus(
  placements: WeeklyTop3Placement[],
): 'completed' | 'partial' | 'pending' {
  if (placements.length === 0) return 'completed';
  const deliveredCount = placements.filter((p) => p.deliveryStatus === 'delivered').length;
  if (deliveredCount >= placements.length) return 'completed';
  if (deliveredCount > 0) return 'partial';
  return 'pending';
}

function deterministicWeeklyTop3ReceiptId(
  eventId: string,
  weekIndex: number,
  rank: 1 | 2 | 3,
): string {
  const safeEvent = sanitizeDocId(eventId, 48) || 'ev';
  return sanitizeDocId(`wk_top3_${safeEvent}_w${weekIndex}_r${rank}`, 96);
}

function buildWeeklyTop3Grant(rank: 1 | 2 | 3): EventRewardGrant {
  if (rank === 1) {
    return {
      buddyCoins: WEEKLY_WINNER_BUDDY_COINS,
      cosmeticIds: ['badge_winter_champion'],
      achievementId: 'ach_winter_champion',
    };
  }
  if (rank === 2) {
    return { diamonds: WEEKLY_RANK2_DIAMONDS };
  }
  return { cash: WEEKLY_RANK3_SOVEREIGN_COINS };
}

function buildTop3PlacementsFromStandings(
  eligible: EventLeaderboardRow[],
): WeeklyTop3Placement[] {
  const sorted = [...eligible]
    .filter((r) => r.weeklyPoints > 0)
    .sort(compareEventLeaderboardRows)
    .slice(0, 3);
  return sorted.map((row, idx) => {
    const rank = (idx + 1) as 1 | 2 | 3;
    const spec = getWeeklyTop3RewardForRank(rank)!;
    const cf = sanitizeCosmeticIdField(row.cosFrame);
    const cn = sanitizeCosmeticIdField(row.cosNameFx);
    const cb = sanitizeCosmeticIdField(row.cosBadge);
    return {
      rank,
      uid: row.uid,
      username: sanitizeText(row.username, 24) || 'Tycoon',
      countryCode: sanitizeText(row.countryCode, 3) || 'US',
      countryName: sanitizeText(row.countryName, 64) || 'United States',
      ...(cf ? { cosFrame: cf } : {}),
      ...(cn ? { cosNameFx: cn } : {}),
      ...(cb ? { cosBadge: cb } : {}),
      weeklyPoints: capNum(row.weeklyPoints, 200_000),
      reachedAtMs: capNum(row.reachedWeeklyAtMs, 1e14),
      rewardKind: spec.rewardKind,
      rewardAmount: spec.amount,
      rewardLabel: spec.label,
      deliveryStatus: 'pending',
    };
  });
}

function normalizeWeeklyWinnerRecord(
  raw: Record<string, unknown>,
  fallbackEventId: string,
): EventWeeklyWinnerRecord {
  const weekIndexRaw = Number(raw.weekIndex);
  const weekIndex = (weekIndexRaw >= 1 && weekIndexRaw <= 4 ? Math.floor(weekIndexRaw) : 1) as
    | 1
    | 2
    | 3
    | 4;
  const eventId = sanitizeDocId(raw.eventId, 64) || fallbackEventId;
  const claimedAtMs =
    typeof raw.claimedAtMs === 'number' && raw.claimedAtMs > 0
      ? capNum(raw.claimedAtMs, 1e14)
      : undefined;
  const claimTxId =
    typeof raw.claimTxId === 'string' && raw.claimTxId
      ? sanitizeDocId(raw.claimTxId, 96)
      : undefined;

  let placements: WeeklyTop3Placement[] = [];
  if (Array.isArray(raw.placements) && raw.placements.length > 0) {
    const seenRanks = new Set<number>();
    for (const item of raw.placements.slice(0, 3)) {
      if (!item || typeof item !== 'object') continue;
      const p = item as Record<string, unknown>;
      const rankNum = Math.floor(Number(p.rank));
      if (rankNum !== 1 && rankNum !== 2 && rankNum !== 3) continue;
      if (seenRanks.has(rankNum)) continue;
      const rank = rankNum as 1 | 2 | 3;
      const uid = sanitizeDocId(p.uid, 128);
      if (!uid) continue;
      seenRanks.add(rank);
      const spec = getWeeklyTop3RewardForRank(rank)!;
      const rawStatus = String(p.deliveryStatus || 'pending');
      let deliveryStatus: WeeklyTop3DeliveryStatus =
        rawStatus === 'delivered' || rawStatus === 'failed' ? rawStatus : 'pending';
      let distributedAtMs =
        typeof p.distributedAtMs === 'number' && p.distributedAtMs > 0
          ? capNum(p.distributedAtMs, 1e14)
          : undefined;
      let txId =
        typeof p.txId === 'string' && p.txId ? sanitizeDocId(p.txId, 96) : undefined;
      if (rank === 1 && claimedAtMs && deliveryStatus !== 'delivered') {
        deliveryStatus = 'delivered';
        distributedAtMs = distributedAtMs || claimedAtMs;
        txId = txId || claimTxId;
      }
      const cf = sanitizeCosmeticIdField(typeof p.cosFrame === 'string' ? p.cosFrame : undefined);
      const cn = sanitizeCosmeticIdField(typeof p.cosNameFx === 'string' ? p.cosNameFx : undefined);
      const cb = sanitizeCosmeticIdField(typeof p.cosBadge === 'string' ? p.cosBadge : undefined);
      placements.push({
        rank,
        uid,
        username: sanitizeText(p.username, 24) || 'Tycoon',
        countryCode: sanitizeText(p.countryCode, 3) || 'US',
        countryName: sanitizeText(p.countryName, 64) || 'United States',
        ...(cf ? { cosFrame: cf } : {}),
        ...(cn ? { cosNameFx: cn } : {}),
        ...(cb ? { cosBadge: cb } : {}),
        weeklyPoints: capNum(p.weeklyPoints, 200_000),
        reachedAtMs: capNum(p.reachedAtMs, 1e14),
        rewardKind: spec.rewardKind,
        rewardAmount: spec.amount,
        rewardLabel: spec.label,
        deliveryStatus,
        ...(txId ? { txId } : {}),
        ...(distributedAtMs ? { distributedAtMs } : {}),
        ...(typeof p.lastAttemptAtMs === 'number' && p.lastAttemptAtMs > 0
          ? { lastAttemptAtMs: capNum(p.lastAttemptAtMs, 1e14) }
          : {}),
        ...(typeof p.errorMsg === 'string' && p.errorMsg
          ? { errorMsg: sanitizeText(p.errorMsg, 140) }
          : {}),
      });
    }
    placements.sort((a, b) => a.rank - b.rank);
  }

  if (placements.length === 0 && sanitizeDocId(raw.winnerUid, 128)) {
    const spec1 = getWeeklyTop3RewardForRank(1)!;
    placements = [
      {
        rank: 1,
        uid: sanitizeDocId(raw.winnerUid, 128),
        username: sanitizeText(raw.winnerUsername, 24) || 'Tycoon',
        countryCode: sanitizeText(raw.winnerCountryCode, 3) || 'US',
        countryName: sanitizeText(raw.winnerCountryName, 64) || 'United States',
        weeklyPoints: capNum(raw.winningPoints, 200_000),
        reachedAtMs: capNum(raw.reachedAtMs, 1e14),
        rewardKind: spec1.rewardKind,
        rewardAmount: spec1.amount,
        rewardLabel: spec1.label,
        deliveryStatus: claimedAtMs ? 'delivered' : 'pending',
        ...(claimTxId ? { txId: claimTxId } : {}),
        ...(claimedAtMs ? { distributedAtMs: claimedAtMs } : {}),
      },
    ];
  }

  const top = placements[0];
  const distributionStatus = computeDistributionStatus(placements);
  return {
    eventId,
    weekIndex,
    weekLabel: sanitizeText(raw.weekLabel, 32) || `Week ${weekIndex}`,
    winnerUid: sanitizeDocId(raw.winnerUid, 128) || top?.uid || '',
    winnerUsername: sanitizeText(raw.winnerUsername, 24) || top?.username || 'Tycoon',
    winnerCountryCode: sanitizeText(raw.winnerCountryCode, 3) || top?.countryCode || 'US',
    winnerCountryName: sanitizeText(raw.winnerCountryName, 64) || top?.countryName || 'United States',
    winningPoints: capNum(raw.winningPoints, 200_000),
    reachedAtMs: capNum(raw.reachedAtMs, 1e14),
    prizeBuddyCoins: WEEKLY_WINNER_BUDDY_COINS,
    finalizedAtMs: capNum(raw.finalizedAtMs, 1e14),
    ...(claimedAtMs ? { claimedAtMs } : {}),
    ...(claimTxId ? { claimTxId } : {}),
    tieBreakApplied: Boolean(raw.tieBreakApplied),
    ...(typeof raw.runnerUpUid === 'string' && raw.runnerUpUid
      ? { runnerUpUid: sanitizeDocId(raw.runnerUpUid, 128) }
      : {}),
    ...(typeof raw.runnerUpPoints === 'number'
      ? { runnerUpPoints: capNum(raw.runnerUpPoints, 200_000) }
      : {}),
    placements,
    distributionStatus,
    ...(typeof raw.lastDistributionAtMs === 'number' && raw.lastDistributionAtMs > 0
      ? { lastDistributionAtMs: capNum(raw.lastDistributionAtMs, 1e14) }
      : {}),
  };
}

async function distributeWeeklyTop3Placement(params: {
  db: DbAdapter;
  event: EventConfig;
  weekIndex: 1 | 2 | 3 | 4;
  uid: string;
  nowMs: number;
  sid: string;
  txIdOverride?: string;
}): Promise<{
  ok: true;
  idempotentReplay?: boolean;
  alreadyDelivered?: boolean;
  awardedRank: 1 | 2 | 3;
  rewardKind: WeeklyTop3Placement['rewardKind'];
  rewardAmount: number;
  rewardLabel: string;
  buddyCoinsAwarded: number;
  diamondsAwarded: number;
  cashAwarded: number;
  winner: EventWeeklyWinnerRecord;
  placement: WeeklyTop3Placement;
  participant: EventParticipantState;
  ledgerEntry?: EventPointLedgerEntry;
  save?: Record<string, unknown>;
  nextCash?: number;
  nextGems?: number;
  nextBuddyCoins?: number;
  walletRev?: number;
}> {
  const { db, event, weekIndex, uid, nowMs, sid, txIdOverride } = params;
  const docPath = `events/${event.id}/weeklyWinners/week_${weekIndex}`;

  return db.runTransaction(async (tx) => {
    const winnerSnap = await tx.get(docPath);
    if (!winnerSnap.exists || !winnerSnap.data) {
      throw new EventServiceError(
        'WEEK_NOT_FINALIZED',
        `Week ${weekIndex} has not been finalized yet.`,
        409,
      );
    }

    const winner = normalizeWeeklyWinnerRecord(winnerSnap.data, event.id);
    const placements = [...(winner.placements || [])];
    const pIdx = placements.findIndex((p) => p.uid === uid);
    if (pIdx === -1) {
      throw new EventServiceError(
        'NOT_TOP3_WINNER',
        'Only verified Top 3 weekly players (Rank #1–#3) receive Buddy Coin Week rewards.',
        403,
      );
    }

    const placement = placements[pIdx];
    const detTxId = deterministicWeeklyTop3ReceiptId(event.id, weekIndex, placement.rank);
    const claimKey = `week_${weekIndex}_r${placement.rank}`;

    const [detReceiptSnap, detLedgerSnap, saveSnap, walletSnap, playerSnap, pSnap] =
      await Promise.all([
        tx.get(`players/${uid}/economyReceipts/${detTxId}`),
        tx.get(`events/${event.id}/pointLedger/${detTxId}`),
        tx.get(`saves/${uid}`),
        tx.get(`players/${uid}/private/wallet`),
        tx.get(`players/${uid}`),
        tx.get(`events/${event.id}/participants/${uid}`),
      ]);

    const participant = normalizeParticipantState(pSnap.data, uid, event.id, nowMs);
    const receiptClientTxId =
      typeof (detReceiptSnap.data?.meta as Record<string, unknown> | undefined)?.clientTxId ===
      'string'
        ? String((detReceiptSnap.data?.meta as Record<string, unknown>).clientTxId)
        : '';

    const alreadyRecorded =
      placement.deliveryStatus === 'delivered' ||
      detReceiptSnap.exists ||
      detLedgerSnap.exists ||
      Boolean(participant.claimedWeeklyWins[claimKey]) ||
      (placement.rank === 1 &&
        Boolean(winner.claimedAtMs || participant.claimedWeeklyWins[String(weekIndex)]));

    if (alreadyRecorded) {
      if (txIdOverride && (placement.txId === txIdOverride || receiptClientTxId === txIdOverride)) {
        const rd = detReceiptSnap.data || {};
        const meta = (rd.meta && typeof rd.meta === 'object' ? rd.meta : {}) as Record<
          string,
          unknown
        >;
        return {
          ok: true as const,
          idempotentReplay: true,
          alreadyDelivered: true,
          awardedRank: placement.rank,
          rewardKind: placement.rewardKind,
          rewardAmount: placement.rewardAmount,
          rewardLabel: placement.rewardLabel,
          buddyCoinsAwarded: placement.rank === 1 ? WEEKLY_WINNER_BUDDY_COINS : 0,
          diamondsAwarded: placement.rank === 2 ? WEEKLY_RANK2_DIAMONDS : 0,
          cashAwarded: placement.rank === 3 ? WEEKLY_RANK3_SOVEREIGN_COINS : 0,
          winner,
          placement,
          participant,
          ...(rd.nextCash !== undefined ? { nextCash: Number(rd.nextCash) } : {}),
          ...(rd.nextGems !== undefined ? { nextGems: Number(rd.nextGems) } : {}),
          ...(meta.nextBuddyCoins !== undefined
            ? { nextBuddyCoins: capBuddyCoins(meta.nextBuddyCoins) }
            : {}),
          ...(rd.walletRev !== undefined ? { walletRev: Number(rd.walletRev) } : {}),
        };
      }

      let syncedWinner = winner;
      if (placement.deliveryStatus !== 'delivered') {
        const syncedPlacement: WeeklyTop3Placement = {
          ...placement,
          deliveryStatus: 'delivered',
          txId: placement.txId || detTxId,
          distributedAtMs: placement.distributedAtMs || winner.claimedAtMs || Math.floor(nowMs),
          lastAttemptAtMs: Math.floor(nowMs),
        };
        delete syncedPlacement.errorMsg;
        placements[pIdx] = syncedPlacement;
        syncedWinner = {
          ...winner,
          ...(placement.rank === 1 && !winner.claimedAtMs
            ? {
                claimedAtMs: syncedPlacement.distributedAtMs,
                claimTxId: syncedPlacement.txId,
              }
            : {}),
          placements,
          distributionStatus: computeDistributionStatus(placements),
          lastDistributionAtMs: Math.floor(nowMs),
        };
        tx.set(docPath, syncedWinner as unknown as Record<string, unknown>);
      }

      return {
        ok: true as const,
        alreadyDelivered: true,
        awardedRank: placement.rank,
        rewardKind: placement.rewardKind,
        rewardAmount: placement.rewardAmount,
        rewardLabel: placement.rewardLabel,
        buddyCoinsAwarded: 0,
        diamondsAwarded: 0,
        cashAwarded: 0,
        winner: syncedWinner,
        placement: placements[pIdx],
        participant,
      };
    }

    if (!saveSnap.exists || !walletSnap.exists || !playerSnap.exists) {
      throw new EventServiceError(
        'PLAYER_NOT_READY',
        'Player save or wallet not initialized.',
        409,
      );
    }

    const hydrated = hydrateState(saveSnap.data, walletSnap.data, nowMs);
    const grant = buildWeeklyTop3Grant(placement.rank);
    const rankTitle =
      placement.rank === 1
        ? `${winner.weekLabel} #1 Winner (10 Buddy Coins)`
        : placement.rank === 2
          ? `${winner.weekLabel} #2 Runner-Up (150 Diamonds)`
          : `${winner.weekLabel} #3 Podium (500,000 Sovereign Coins)`;
    const applied = applyEventRewardGrantToState(hydrated.state, grant, nowMs, rankTitle);

    const nextClaimedWins: Record<string, number> = {
      ...participant.claimedWeeklyWins,
      [claimKey]: Math.floor(nowMs),
      ...(placement.rank === 1 ? { [String(weekIndex)]: Math.floor(nowMs) } : {}),
    };
    const nextParticipant: EventParticipantState = {
      ...participant,
      claimedWeeklyWins: nextClaimedWins,
      lastActiveAtMs: Math.floor(nowMs),
      updatedAtMs: Math.floor(nowMs),
    };

    const ledgerEntry: EventPointLedgerEntry = {
      txId: detTxId,
      eventId: event.id,
      uid,
      sourceType: 'weekly_winner',
      sourceId: `week_${weekIndex}_rank_${placement.rank}`,
      title: `${winner.weekLabel} Rank #${placement.rank} (${placement.rewardLabel})`.slice(0, 120),
      overallPointsDelta: 0,
      weeklyPointsDelta: 0,
      weekIndex,
      cashGranted: applied.cashGranted,
      diamondsGranted: applied.diamondsGranted,
      buddyCoinsGranted: applied.buddyCoinsGranted,
      ...(applied.cosmeticsGranted.length > 0 ? { cosmeticsGranted: applied.cosmeticsGranted } : {}),
      ...(applied.achievementGranted ? { achievementGranted: applied.achievementGranted } : {}),
      createdAtMs: Math.floor(nowMs),
    };

    const committed = commitWalletAndSaveInTx({
      tx,
      uid,
      hydrated,
      nextState: applied.state,
      nowMs,
      sid,
      txId: detTxId,
      targetId: `weekly_win:${event.id}:week_${weekIndex}:rank_${placement.rank}`,
      meta: {
        sourceType: 'weekly_winner',
        weekIndex,
        rank: placement.rank,
        rewardKind: placement.rewardKind,
        rewardAmount: placement.rewardAmount,
        buddyCoinsGranted: applied.buddyCoinsGranted,
        diamondsGranted: applied.diamondsGranted,
        cashGranted: applied.cashGranted,
        ...(txIdOverride ? { clientTxId: txIdOverride } : {}),
      },
    });

    const deliveredPlacement: WeeklyTop3Placement = {
      ...placement,
      deliveryStatus: 'delivered',
      txId: txIdOverride || detTxId,
      distributedAtMs: Math.floor(nowMs),
      lastAttemptAtMs: Math.floor(nowMs),
    };
    delete deliveredPlacement.errorMsg;
    placements[pIdx] = deliveredPlacement;

    const updatedWinner: EventWeeklyWinnerRecord = {
      ...winner,
      ...(placement.rank === 1
        ? {
            claimedAtMs: Math.floor(nowMs),
            claimTxId: txIdOverride || detTxId,
          }
        : {}),
      placements,
      distributionStatus: computeDistributionStatus(placements),
      lastDistributionAtMs: Math.floor(nowMs),
    };

    tx.set(docPath, updatedWinner as unknown as Record<string, unknown>);
    tx.set(`events/${event.id}/participants/${uid}`, nextParticipant as unknown as Record<string, unknown>);
    tx.set(`events/${event.id}/pointLedger/${detTxId}`, ledgerEntry as unknown as Record<string, unknown>, {
      requireMissing: true,
    });

    return {
      ok: true as const,
      awardedRank: placement.rank,
      rewardKind: placement.rewardKind,
      rewardAmount: placement.rewardAmount,
      rewardLabel: placement.rewardLabel,
      buddyCoinsAwarded: applied.buddyCoinsGranted,
      diamondsAwarded: applied.diamondsGranted,
      cashAwarded: applied.cashGranted,
      winner: updatedWinner,
      placement: deliveredPlacement,
      participant: nextParticipant,
      ledgerEntry,
      save: committed.cleanedSave,
      nextCash: committed.nextCash,
      nextGems: committed.nextGems,
      nextBuddyCoins: committed.nextBuddyCoins,
      walletRev: committed.walletRev,
    };
  });
}

async function markWeeklyPlacementFailed(params: {
  db: DbAdapter;
  eventId: string;
  weekIndex: 1 | 2 | 3 | 4;
  rank: 1 | 2 | 3;
  nowMs: number;
  errorMsg: string;
}): Promise<EventWeeklyWinnerRecord | null> {
  const { db, eventId, weekIndex, rank, nowMs, errorMsg } = params;
  const docPath = `events/${eventId}/weeklyWinners/week_${weekIndex}`;
  return db
    .runTransaction(async (tx) => {
      const snap = await tx.get(docPath);
      if (!snap.exists || !snap.data) return null;
      const winner = normalizeWeeklyWinnerRecord(snap.data, eventId);
      const placements = [...(winner.placements || [])];
      const idx = placements.findIndex((p) => p.rank === rank);
      if (idx === -1 || placements[idx].deliveryStatus === 'delivered') {
        return winner;
      }
      placements[idx] = {
        ...placements[idx],
        deliveryStatus: 'failed',
        lastAttemptAtMs: Math.floor(nowMs),
        errorMsg: sanitizeText(errorMsg, 140) || 'Pending player retry.',
      };
      const updated: EventWeeklyWinnerRecord = {
        ...winner,
        placements,
        distributionStatus: computeDistributionStatus(placements),
        lastDistributionAtMs: Math.floor(nowMs),
      };
      tx.set(docPath, updated as unknown as Record<string, unknown>);
      return updated;
    })
    .catch(() => null);
}

async function autoFinalizeCompletedWeeks(
  db: DbAdapter,
  event: EventConfig,
  nowMs: number,
  canWriteServerDocs: boolean,
  options?: { skipDistribution?: boolean },
): Promise<EventWeeklyWinnerRecord[]> {
  const weeks = getEventWeekBounds(event);
  const winners: EventWeeklyWinnerRecord[] = [];
  if (!event.published || event.status === 'draft') {
    return winners;
  }

  for (const w of weeks) {
    const docPath = `events/${event.id}/weeklyWinners/week_${w.weekIndex}`;
    let snap = await db.getDoc(docPath).catch(() => ({ exists: false } as DbDocSnapshot));
    let currentRec: EventWeeklyWinnerRecord | null =
      snap.exists && snap.data ? normalizeWeeklyWinnerRecord(snap.data, event.id) : null;

    const needsTop3Backfill = Boolean(
      currentRec &&
        canWriteServerDocs &&
        (!Array.isArray(snap.data?.placements) || snap.data.placements.length === 0),
    );

    if ((!currentRec && w.endAtMs <= nowMs && canWriteServerDocs) || needsTop3Backfill) {
      const standings = await loadLeaderboardRowsForWeek(
        db,
        event.id,
        w.weekIndex,
        w.endAtMs,
        true,
      );
      const eligible = standings.filter((r) => r.weeklyPoints > 0);
      if (eligible.length > 0) {
        const freshPlacements = buildTop3PlacementsFromStandings(eligible);
        const top = eligible[0];
        const runner = eligible[1];
        const tieBreakApplied = Boolean(runner && runner.weeklyPoints === top.weeklyPoints);

        currentRec = await db
          .runTransaction(async (tx) => {
            const txSnap = await tx.get(docPath);
            if (txSnap.exists && txSnap.data) {
              const existing = normalizeWeeklyWinnerRecord(txSnap.data, event.id);
              if (Array.isArray(txSnap.data.placements) && txSnap.data.placements.length > 0) {
                return existing;
              }
              // Backfill missing Top 2/3 onto legacy doc without touching Rank #1's delivery status
              const existingRank1 = existing.placements?.find((p) => p.rank === 1);
              const mergedPlacements = freshPlacements.map((fp) =>
                fp.rank === 1 && existingRank1 ? existingRank1 : fp,
              );
              const backfilled: EventWeeklyWinnerRecord = {
                ...existing,
                placements: mergedPlacements,
                distributionStatus: computeDistributionStatus(mergedPlacements),
              };
              tx.set(docPath, backfilled as unknown as Record<string, unknown>);
              return backfilled;
            }
            const created: EventWeeklyWinnerRecord = {
              eventId: event.id,
              weekIndex: w.weekIndex,
              weekLabel: `${w.label} (${w.dayRangeLabel})`.slice(0, 32),
              winnerUid: top.uid,
              winnerUsername: top.username,
              winnerCountryCode: top.countryCode,
              winnerCountryName: top.countryName,
              winningPoints: top.weeklyPoints,
              reachedAtMs: top.reachedWeeklyAtMs,
              prizeBuddyCoins: WEEKLY_WINNER_BUDDY_COINS,
              finalizedAtMs: Math.floor(nowMs),
              tieBreakApplied,
              ...(runner ? { runnerUpUid: runner.uid, runnerUpPoints: runner.weeklyPoints } : {}),
              placements: freshPlacements,
              distributionStatus: 'pending',
            };
            tx.set(docPath, created as unknown as Record<string, unknown>, { requireMissing: true });
            return created;
          })
          .catch(async () => {
            snap = await db.getDoc(docPath).catch(() => ({ exists: false } as DbDocSnapshot));
            return snap.exists && snap.data
              ? normalizeWeeklyWinnerRecord(snap.data, event.id)
              : null;
          });
      }
    }

    if (!currentRec) continue;

    if (
      canWriteServerDocs &&
      !options?.skipDistribution &&
      currentRec.distributionStatus !== 'completed' &&
      currentRec.placements &&
      currentRec.placements.length > 0
    ) {
      for (const p of currentRec.placements) {
        if (p.deliveryStatus === 'delivered') continue;
        // Brief cooldown on automatic retries after a failure so passive overview polling stays light
        if (
          p.deliveryStatus === 'failed' &&
          p.lastAttemptAtMs &&
          Math.abs(nowMs - p.lastAttemptAtMs) < 60_000
        ) {
          continue;
        }
        try {
          const distributed = await distributeWeeklyTop3Placement({
            db,
            event,
            weekIndex: w.weekIndex,
            uid: p.uid,
            nowMs,
            sid: 'srv_auto',
          });
          currentRec = distributed.winner;
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Reward distribution failed.';
          const updatedFailed = await markWeeklyPlacementFailed({
            db,
            eventId: event.id,
            weekIndex: w.weekIndex,
            rank: p.rank,
            nowMs,
            errorMsg: msg,
          });
          if (updatedFailed) {
            currentRec = updatedFailed;
          }
        }
      }
    }

    winners.push(currentRec);
  }
  return winners;
}

function buildLeaderboardRow(params: {
  uid: string;
  playerData: Record<string, unknown> | undefined;
  state: GameState;
  participant: EventParticipantState;
  weekIndex: 1 | 2 | 3 | 4;
  nowMs: number;
}): EventLeaderboardRow {
  const { uid, playerData, state, participant, weekIndex, nowMs } = params;
  const eq = getEquippedCosmetics(state);
  const gdp = Math.max(1, capNum(calculateGdp(state), 1e13));
  const rank = Math.max(0, Math.min(CLOUD_MAX_RANK, Math.floor(Number(state.rank) || 0)));
  const weekKey = String(weekIndex);
  const weeklyPoints = capNum(participant.weeklyPointsByWeek[weekKey], 200_000);
  const reachedWeeklyAtMs = capNum(participant.weeklyReachedAtByWeek[weekKey], 1e14);

  const row: EventLeaderboardRow = {
    uid,
    username: sanitizeText(playerData?.username || state.country?.[1], 24) || 'Tycoon',
    countryCode: sanitizeText(playerData?.countryCode || state.country?.[0], 3) || 'US',
    countryName: sanitizeText(playerData?.countryName || state.country?.[1], 64) || 'Nation',
    rank,
    gdp,
    overallPoints: participant.overallPoints,
    weeklyPoints,
    reachedWeeklyAtMs,
    reachedOverallAtMs: participant.overallReachedAtMs,
    weekIndex,
    updatedAtMs: Math.floor(nowMs),
  };
  const cf = sanitizeCosmeticIdField(eq.frame);
  const cn = sanitizeCosmeticIdField(eq.nameEffect);
  const cb = sanitizeCosmeticIdField(eq.badge);
  const cl = sanitizeCosmeticIdField(eq.lbAnim);
  if (cf) row.cosFrame = cf;
  if (cn) row.cosNameFx = cn;
  if (cb) row.cosBadge = cb;
  if (cl) row.cosLbAnim = cl;
  return row;
}

function commitWalletAndSaveInTx(params: {
  tx: DbTx;
  uid: string;
  hydrated: ReturnType<typeof hydrateState>;
  nextState: GameState;
  nowMs: number;
  sid: string;
  txId: string;
  targetId: string;
  meta: Record<string, unknown>;
}): {
  nextCash: number;
  nextGems: number;
  nextBuddyCoins: number;
  walletRev: number;
  cleanedSave: Record<string, unknown>;
} {
  const { tx, uid, hydrated, nextState, nowMs, sid, txId, targetId, meta } = params;
  const cleanedSave = cleanSavePayload(nextState, nowMs) as unknown as Record<string, unknown>;
  const nextCash = capNum(cleanedSave.cash, 1e13);
  const nextGems = capNum(cleanedSave.gems, 1e9);
  const nextBuddyCoins = capBuddyCoins(cleanedSave.buddyCoins);
  const nextStk = cleanStickersMap(cleanedSave.stk as Record<string, number> | undefined);
  const nextRev = Math.min(1e9, hydrated.walletRev + 1);
  const gdp = Math.max(1, capNum(calculateGdp(nextState), 1e13));
  const level = Math.max(1, Math.min(MAX_PLAYER_LEVEL, Math.floor(playerLevel(nextState))));
  const rank = Math.max(0, Math.min(CLOUD_MAX_RANK, Math.floor(Number(nextState.rank) || 0)));
  const activeSub = getActiveSubscription(nextState, nowMs);
  const eqCos = getEquippedCosmetics(nextState);

  tx.set(
    `players/${uid}/economyReceipts/${txId}`,
    {
      txId,
      uid,
      kind: 'event_reward',
      targetId: targetId.slice(0, 96),
      cashDelta: nextCash - hydrated.walletCash,
      gemsDelta: nextGems - hydrated.walletGems,
      nextCash,
      nextGems,
      walletRev: nextRev,
      meta: {
        ...meta,
        buddyCoinsDelta: Number((nextBuddyCoins - hydrated.walletBuddyCoins).toFixed(1)),
        nextBuddyCoins,
      },
      createdAt: new Date(nowMs),
    },
    { requireMissing: true, serverTimestampFields: ['createdAt'] },
  );

  tx.update(`saves/${uid}`, { save: cleanedSave });
  tx.set(
    `players/${uid}/private/wallet`,
    {
      cash: nextCash,
      gems: nextGems,
      buddyCoins: nextBuddyCoins,
      ...(hydrated.lastBuddyClaimDay ? { lastBuddyClaimDay: hydrated.lastBuddyClaimDay } : {}),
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

  if (Math.abs(nextBuddyCoins - hydrated.walletBuddyCoins) >= 0.05) {
    recordBuddyCoinTxInTx({
      tx,
      uid,
      txId: txId ? `bc_${txId}` : makeBuddyCoinTxId('event_win', nowMs),
      source: 'event_weekly_winner',
      sourceLabel: `Winter Event Weekly Top #${String(meta.rank ?? 1)} (Week ${String(meta.weekIndex ?? 1)})`,
      targetId,
      previousBalance: hydrated.walletBuddyCoins,
      updatedBalance: nextBuddyCoins,
      nowMs,
      meta,
    });
  }

  return { nextCash, nextGems, nextBuddyCoins, walletRev: nextRev, cleanedSave };
}

async function checkIdempotentReplay(
  tx: DbTx,
  uid: string,
  eventId: string,
  txId: string,
  expectedTargetId: string,
): Promise<Record<string, unknown> | null> {
  const [receiptSnap, ledgerSnap] = await Promise.all([
    tx.get(`players/${uid}/economyReceipts/${txId}`),
    tx.get(`events/${eventId}/pointLedger/${txId}`),
  ]);
  if (!receiptSnap.exists && !ledgerSnap.exists) return null;
  if (receiptSnap.exists && receiptSnap.data) {
    const d = receiptSnap.data;
    if (d.kind !== 'event_reward' || String(d.targetId || '') !== expectedTargetId.slice(0, 96)) {
      throw new EventServiceError(
        'TX_ID_MISMATCH',
        'Transaction ID was already used for another operation.',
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
      ...(meta.nextBuddyCoins !== undefined
        ? { nextBuddyCoins: capBuddyCoins(meta.nextBuddyCoins) }
        : {}),
      walletRev: Number(d.walletRev ?? 1),
    };
  }
  const ld = ledgerSnap.data || {};
  const ledgerUid = String(ld.uid || '');
  const ledgerTargetId =
    ld.sourceType === 'mission'
      ? `mission:${eventId}:${String(ld.sourceId || '')}`
      : ld.sourceType === 'quest_step'
        ? `quest:${eventId}:${String(ld.sourceId || '')}`
        : ld.sourceType === 'milestone' || ld.sourceType === 'sub_choice'
          ? `milestone:${eventId}:${String(ld.sourceId || '')}`
          : '';
  if (
    ledgerUid !== uid ||
    (ledgerTargetId && ledgerTargetId.slice(0, 96) !== expectedTargetId.slice(0, 96))
  ) {
    throw new EventServiceError(
      'TX_ID_MISMATCH',
      'Transaction ID was already used for another operation or player.',
      409,
    );
  }
  return {
    ok: true,
    idempotentReplay: true,
    ledgerEntry: ld,
  };
}

async function guardClockAndRestriction(params: {
  db: DbAdapter;
  uid: string;
  eventId: string;
  body: Record<string, unknown>;
  nowMs: number;
  canWriteServerDocs: boolean;
}): Promise<void> {
  const { db, uid, eventId, body, nowMs, canWriteServerDocs } = params;
  const rawClientNow = body.clientNowMs;
  if (rawClientNow !== undefined) {
    const clientNow = Number(rawClientNow);
    if (!Number.isFinite(clientNow) || Math.abs(clientNow - nowMs) > CLIENT_CLOCK_MAX_SKEW_MS) {
      const restriction = await applyEventExploitRestriction({
        db,
        uid,
        eventId,
        nowMs,
        code: 'CLIENT_CLOCK_TAMPER',
        reason: 'Detected client clock manipulation during event verification (30m restriction).',
        severity: 'high',
        detail: `clientNowMs=${rawClientNow} serverNowMs=${nowMs}`,
        canWriteServerDocs,
      });
      throw new EventServiceError(
        'CLIENT_CLOCK_TAMPERED',
        restriction.reason,
        403,
        { restriction, serverNowMs: nowMs },
      );
    }
  }

  const [rSnap, aSnap] = await Promise.all([
    db.getDoc(`players/${uid}/private/economyRestriction`).catch((err) => {
      if (isFirestorePermissionDenied(err)) return { exists: false } as DbDocSnapshot;
      throw err;
    }),
    canWriteServerDocs
      ? db.getDoc(`players/${uid}/private/economyAbuse`).catch(() => ({
          exists: false,
        } as DbDocSnapshot))
      : Promise.resolve({ exists: false } as DbDocSnapshot),
  ]);
  const restriction = parseRestrictionSnap(rSnap, aSnap, nowMs);
  if (restriction.restricted) {
    throw new EventServiceError('ECONOMY_RESTRICTED', restriction.reason, 403, {
      restriction,
      serverNowMs: nowMs,
    });
  }
}

// ==================== 1. OVERVIEW ====================

function pruneOldAcceptedMissions(
  accepted: Record<string, LockedMissionRecord>,
  currentDayKey: string,
): Record<string, LockedMissionRecord> {
  const entries = Object.entries(accepted || {});
  if (entries.length <= 44) return accepted;
  const kept = entries
    .filter(([, rec]) => !rec.dayKey || rec.dayKey >= currentDayKey || rec.missionId.startsWith('aq_'))
    .slice(-44);
  return Object.fromEntries(kept);
}

export async function handleEventsOverview(
  req: ApiRequest,
  res: ApiResponse,
  deps?: EventHandlerDeps,
): Promise<void> {
  const prep = await prepareRequest(req, res, deps, ['GET', 'POST']);
  if (!prep) return;
  const { auth, body, db, nowMs, canWriteServerDocs, env } = prep;

  try {
    const isAdmin = await isEventAdminUser(auth, db, env, canWriteServerDocs);
    const allEvents = await loadAllEvents(db, nowMs, isAdmin, canWriteServerDocs);
    const requestedId = sanitizeDocId(body.eventId || getQueryParam(req, 'eventId'), 64);

    const activeEvents = allEvents.filter((e) => e.status === 'active' || e.status === 'paused');
    const upcomingEvents = allEvents.filter((e) => e.status === 'scheduled');
    const completedEvents = allEvents.filter((e) => e.status === 'completed');
    const draftEvents = isAdmin ? allEvents.filter((e) => e.status === 'draft') : [];

    const selectedEvent =
      (requestedId ? allEvents.find((e) => e.id === requestedId) : undefined) ||
      activeEvents[0] ||
      upcomingEvents[0] ||
      completedEvents[0] ||
      allEvents[0];

    const [pSnap, rSnap, weeklyWinners, saveSnap, walletSnap] = await Promise.all([
      selectedEvent
        ? db.getDoc(`events/${selectedEvent.id}/participants/${auth.uid}`).catch((err) => {
            if (isFirestorePermissionDenied(err)) return { exists: false } as DbDocSnapshot;
            throw err;
          })
        : Promise.resolve({ exists: false } as DbDocSnapshot),
      db.getDoc(`players/${auth.uid}/private/economyRestriction`).catch((err) => {
        if (isFirestorePermissionDenied(err)) return { exists: false } as DbDocSnapshot;
        throw err;
      }),
      selectedEvent
        ? autoFinalizeCompletedWeeks(db, selectedEvent, nowMs, canWriteServerDocs || isAdmin)
        : Promise.resolve([]),
      db.getDoc(`saves/${auth.uid}`).catch(() => ({ exists: false } as DbDocSnapshot)),
      db.getDoc(`players/${auth.uid}/private/wallet`).catch(() => ({ exists: false } as DbDocSnapshot)),
    ]);

    const participant = selectedEvent
      ? normalizeParticipantState(pSnap.data, auth.uid, selectedEvent.id, nowMs)
      : null;
    const activeWeekIndex = selectedEvent
      ? getActiveEventWeekIndex(selectedEvent, nowMs)
      : 1;
    const weekBounds = selectedEvent ? getEventWeekBounds(selectedEvent) : [];
    const restriction = parseRestrictionSnap(rSnap, undefined, nowMs);

    const standingsSummary = selectedEvent
      ? await summarizeWeekStandings({
          db,
          eventId: selectedEvent.id,
          weekIndex: activeWeekIndex,
          uid: auth.uid,
          nowMs,
          canReadParticipants: canWriteServerDocs || isAdmin,
        }).catch(() => ({
          rows: [] as EventLeaderboardRow[],
          totalParticipants: 0,
          myStandingRank: null,
          myStanding: null,
        }))
      : {
          rows: [] as EventLeaderboardRow[],
          totalParticipants: 0,
          myStandingRank: null,
          myStanding: null,
        };

    const hydrated = hydrateState(saveSnap.data, walletSnap.data, nowMs);
    const dayKey = getKarachiEventDayKey(nowMs);
    const dailyAdaptive = buildDailyAdaptiveMissions({
      state: hydrated.state,
      nowMs,
      dayKey,
      lockedMissions: participant?.acceptedMissions || {},
      claimedMissionsCount: Object.keys(participant?.claimedMissions || {}).length,
      claimedQuestStepsCount: Object.keys(participant?.claimedQuestSteps || {}).length,
    });
    const adaptiveQuests = buildAdaptiveQuestChains(
      hydrated.state,
      nowMs,
      participant?.acceptedMissions || {},
    );

    const permanentClaims = await loadPlayerPermanentClaimState(db, auth.uid, nowMs, {
      ...(saveSnap.exists && saveSnap.data ? { preloadedSaveData: saveSnap.data } : {}),
      preloadedEvents: allEvents,
      ...(selectedEvent && participant ? { preloadedParticipantByEventId: { [selectedEvent.id]: participant } } : {}),
    }).catch(() => ({
      claims: [] as PermanentRewardClaimRecord[],
      claimedCanonicalKeys: [] as string[],
      missingSaveFlags: { achievements: [], challenges: [], milestones: [] },
    }));

    sendJson(res, 200, {
      ok: true,
      serverNowMs: Math.floor(nowMs),
      isAdmin,
      activeEvents,
      upcomingEvents,
      completedEvents,
      ...(isAdmin ? { draftEvents } : {}),
      selectedEventId: selectedEvent?.id || null,
      participant,
      claimedCanonicalKeys: permanentClaims.claimedCanonicalKeys,
      permanentClaimHistory: permanentClaims.claims,
      activeWeekIndex,
      weekBounds,
      weeklyWinners,
      leaderboardRows: standingsSummary.rows,
      totalParticipants: standingsSummary.totalParticipants,
      myStandingRank: standingsSummary.myStandingRank,
      myStanding: standingsSummary.myStanding,
      restriction,
      adaptive: {
        analysis: dailyAdaptive.analysis,
        dayKey: dailyAdaptive.dayKey,
        missions: dailyAdaptive.missions,
        quests: adaptiveQuests,
      },
      crateCatalog: EVENT_CRATES,
      itemCatalog: EVENT_CONSUMABLE_ITEMS,
      eligibleSubscriptions: getEligibleSevenDaySubscriptionOptions(),
    });
  } catch (err) {
    handleFailure(res, err, 'EVENTS_OVERVIEW_ERROR', deps);
  }
}

// ==================== 1B. ACCEPT & LOCK ADAPTIVE MISSION/QUEST BASELINE ====================

export async function handleAcceptMission(
  req: ApiRequest,
  res: ApiResponse,
  deps?: EventHandlerDeps,
): Promise<void> {
  const prep = await prepareRequest(req, res, deps, ['POST'], { requireAdmin: true });
  if (!prep) return;
  const { auth, body, db, nowMs, canWriteServerDocs, env } = prep;

  try {
    const eventId = sanitizeDocId(body.eventId, 64) || WINTER_FESTIVAL_ID;
    const missionId = sanitizeDocId(body.missionId, 80);
    const questId = sanitizeDocId(body.questId, 64);
    const stepId = sanitizeDocId(body.stepId, 64);
    if (!missionId && !(questId && stepId)) {
      throw new EventServiceError('INVALID_MISSION_ID', 'Mission ID or Quest Step ID is required.', 400);
    }

    await guardClockAndRestriction({ db, uid: auth.uid, eventId, body, nowMs, canWriteServerDocs });

    const isAdmin = await isEventAdminUser(auth, db, env, canWriteServerDocs);
    const allEvents = await loadAllEvents(db, nowMs, isAdmin, canWriteServerDocs);
    const event = allEvents.find((e) => e.id === eventId);
    if (!event) throw new EventServiceError('EVENT_NOT_FOUND', 'Event not found.', 404);
    const effective = resolveEffectiveEventStatus(event, nowMs);
    if (effective !== 'active') {
      throw new EventServiceError('EVENT_NOT_ACTIVE', 'Missions can only be locked while the event is active.', 409);
    }

    const dayKey = getKarachiEventDayKey(nowMs);
    const lockKey = questId && stepId ? `${questId}__${stepId}` : missionId;

    const result = await db.runTransaction(async (tx) => {
      const [saveSnap, walletSnap, pSnap] = await Promise.all([
        tx.get(`saves/${auth.uid}`),
        tx.get(`players/${auth.uid}/private/wallet`),
        tx.get(`events/${event.id}/participants/${auth.uid}`),
      ]);
      if (!saveSnap.exists || !walletSnap.exists) {
        throw new EventServiceError('PLAYER_NOT_READY', 'Player save or wallet not initialized.', 409);
      }
      const hydrated = hydrateState(saveSnap.data, walletSnap.data, nowMs);
      const participant = normalizeParticipantState(pSnap.data, auth.uid, event.id, nowMs);
      const existing = participant.acceptedMissions?.[lockKey];
      if (existing) {
        return {
          ok: true,
          alreadyLocked: true,
          serverNowMs: Math.floor(nowMs),
          lockedMission: existing,
          participant,
        };
      }

      const base = captureAdaptiveBaseline(hydrated.state, nowMs);
      let locked: LockedMissionRecord | null = null;

      if (questId && stepId) {
        const quests = buildAdaptiveQuestChains(hydrated.state, nowMs, participant.acceptedMissions);
        const q = quests.find((item) => item.id === questId);
        const st = q?.steps.find((item) => item.stepId === stepId);
        if (!q || !st) {
          throw new EventServiceError('QUEST_STEP_NOT_FOUND', 'Adaptive quest step not found.', 404);
        }
        const baselineVal =
          st.metric === 'buildings_delta'
            ? base.buildings
            : st.metric === 'upgrades_delta'
              ? base.upgrades
              : st.metric === 'resource_stock_delta'
                ? base.resourceStock
                : 0;
        locked = {
          missionId: lockKey,
          dayKey,
          tier: q.difficulty,
          metric: st.metric,
          target: st.target,
          baselineValue: baselineVal,
          points: st.points,
          title: `${q.title}: ${st.title}`.slice(0, 90),
          objectiveLabel: st.objectiveLabel.slice(0, 110),
          lockedAtMs: Math.floor(nowMs),
        };
      } else {
        const daily = buildDailyAdaptiveMissions({
          state: hydrated.state,
          nowMs,
          dayKey,
          lockedMissions: participant.acceptedMissions,
          claimedMissionsCount: Object.keys(participant.claimedMissions).length,
          claimedQuestStepsCount: Object.keys(participant.claimedQuestSteps).length,
        });
        const adp = daily.missions.find((m) => m.id === missionId);
        if (!adp) {
          throw new EventServiceError('MISSION_NOT_FOUND', 'Adaptive mission not found for today.', 404);
        }
        locked = {
          missionId: adp.id,
          dayKey: adp.dayKey,
          tier: adp.tier,
          metric: adp.metric,
          target: adp.target,
          baselineValue: adp.baselineSnapshot ?? 0,
          points: adp.points,
          title: adp.title.slice(0, 90),
          objectiveLabel: adp.objectiveLabel.slice(0, 110),
          lockedAtMs: Math.floor(nowMs),
        };
      }

      const analysis = analyzePlayerProgression(hydrated.state, { nowMs });
      const nextAccepted = pruneOldAcceptedMissions(
        { ...(participant.acceptedMissions || {}), [lockKey]: locked },
        dayKey,
      );
      const nextParticipant: EventParticipantState = {
        ...participant,
        acceptedMissions: nextAccepted,
        adaptiveTier: analysis.tier,
        lastActiveAtMs: Math.floor(nowMs),
        updatedAtMs: Math.floor(nowMs),
      };

      tx.set(`events/${event.id}/participants/${auth.uid}`, nextParticipant as unknown as Record<string, unknown>);
      return {
        ok: true,
        alreadyLocked: false,
        serverNowMs: Math.floor(nowMs),
        lockedMission: locked,
        participant: nextParticipant,
      };
    });

    sendJson(res, 200, result);
  } catch (err) {
    handleFailure(res, err, 'ACCEPT_MISSION_ERROR', deps);
  }
}

// ==================== 2. VERIFY & CLAIM MISSION ====================

export async function handleVerifyMission(
  req: ApiRequest,
  res: ApiResponse,
  deps?: EventHandlerDeps,
): Promise<void> {
  const prep = await prepareRequest(req, res, deps, ['POST'], { requireAdmin: true });
  if (!prep) return;
  const { auth, body, db, nowMs, canWriteServerDocs, env } = prep;

  try {
    const eventId = sanitizeDocId(body.eventId, 64) || WINTER_FESTIVAL_ID;
    const missionId = sanitizeDocId(body.missionId, 80);
    if (!missionId) {
      throw new EventServiceError('INVALID_MISSION_ID', 'Mission ID is required.', 400);
    }
    const txId = sanitizeOptionalTxId(body.txId);
    const sid = sanitizeDocId(body.sid, 128) || 'srv';

    await guardClockAndRestriction({ db, uid: auth.uid, eventId, body, nowMs, canWriteServerDocs });

    const isAdmin = await isEventAdminUser(auth, db, env, canWriteServerDocs);
    const allEvents = await loadAllEvents(db, nowMs, isAdmin, canWriteServerDocs);
    const event = allEvents.find((e) => e.id === eventId);
    if (!event) {
      throw new EventServiceError('EVENT_NOT_FOUND', 'Event not found.', 404);
    }
    const effective = resolveEffectiveEventStatus(event, nowMs);
    if (effective !== 'active') {
      throw new EventServiceError(
        effective === 'completed' ? 'EVENT_ENDED' : 'EVENT_NOT_ACTIVE',
        effective === 'completed'
          ? 'This event has ended and no longer accepts new mission verifications.'
          : 'This event is currently paused or not yet active.',
        409,
        { status: effective, serverNowMs: nowMs },
      );
    }

    const staticMission = event.missions.find((m) => m.id === missionId);
    const isAdaptiveMission = missionId.startsWith('adp_');
    if (!staticMission && !isAdaptiveMission) {
      throw new EventServiceError('MISSION_NOT_FOUND', 'Mission does not belong to this event.', 404);
    }

    const weekIndex = getActiveEventWeekIndex(event, nowMs);
    if (body.weekIndex !== undefined) {
      const requestedWeek = Number(body.weekIndex);
      if (!Number.isFinite(requestedWeek) || Math.floor(requestedWeek) !== weekIndex) {
        throw new EventServiceError(
          'EXPIRED_WEEK_CLAIM',
          `Competition week mismatch: active round is Week ${weekIndex}. Syncing latest standings.`,
          409,
          { activeWeekIndex: weekIndex, serverNowMs: nowMs },
        );
      }
    }

    const weekKey = String(weekIndex);
    const activeWeekBound = getEventWeekBounds(event).find((w) => w.weekIndex === weekIndex);
    const targetKey = `mission:${event.id}:${missionId}`;
    const currentDayKey = getKarachiEventDayKey(nowMs);

    const result = await db.runTransaction(async (tx) => {
      const replay = await checkIdempotentReplay(tx, auth.uid, event.id, txId, targetKey);
      if (replay) return replay;

      const [saveSnap, walletSnap, playerSnap, pSnap] = await Promise.all([
        tx.get(`saves/${auth.uid}`),
        tx.get(`players/${auth.uid}/private/wallet`),
        tx.get(`players/${auth.uid}`),
        tx.get(`events/${event.id}/participants/${auth.uid}`),
      ]);
      if (!saveSnap.exists || !walletSnap.exists || !playerSnap.exists) {
        throw new EventServiceError('PLAYER_NOT_READY', 'Player save or wallet not initialized.', 409);
      }

      const hydrated = hydrateState(saveSnap.data, walletSnap.data, nowMs);
      const participant = normalizeParticipantState(pSnap.data, auth.uid, event.id, nowMs);
      if (participant.claimedMissions[missionId]) {
        throw new EventServiceError('ALREADY_CLAIMED', 'Mission already verified and claimed.', 409);
      }

      let missionPoints = 0;
      let missionTitle = '';
      let grant: EventRewardGrant = {};
      let detectedTier: AdaptiveDifficultyTier | undefined;

      if (staticMission) {
        const evalRes = evaluateEventMetric(hydrated.state, staticMission.metric, nowMs);
        if (evalRes.current < staticMission.target) {
          throw new EventServiceError(
            'OBJECTIVE_INCOMPLETE',
            `Objective not yet met (${evalRes.displayValue} vs target ${staticMission.target}).`,
            409,
            { current: evalRes.current, target: staticMission.target },
          );
        }
        missionPoints = staticMission.points;
        missionTitle = staticMission.title;
        grant = {};
      } else {
        const locked = participant.acceptedMissions?.[missionId];
        if (
          locked &&
          locked.lockedAtMs > 0 &&
          activeWeekBound &&
          locked.lockedAtMs < activeWeekBound.startAtMs
        ) {
          throw new EventServiceError(
            'EXPIRED_WEEK_MISSION',
            `This daily mission was locked in a prior week and cannot count toward Week ${weekIndex}.`,
            409,
            { activeWeekIndex: weekIndex, serverNowMs: nowMs },
          );
        }
        const adpDaily = buildDailyAdaptiveMissions({
          state: hydrated.state,
          nowMs,
          dayKey: locked?.dayKey || currentDayKey,
          lockedMissions: participant.acceptedMissions,
          claimedMissionsCount: Object.keys(participant.claimedMissions).length,
          claimedQuestStepsCount: Object.keys(participant.claimedQuestSteps).length,
        });
        const adpMission = adpDaily.missions.find((m) => m.id === missionId);
        if (!adpMission && !locked) {
          throw new EventServiceError('MISSION_NOT_FOUND', 'Adaptive mission does not match the active day.', 404);
        }
        const metric = locked?.metric || adpMission!.metric;
        const target = locked?.target || adpMission!.target;
        const title = locked?.title || adpMission!.title;
        const tier = locked?.tier || adpDaily.analysis.tier;
        detectedTier = tier;
        const needsLock = LOCKABLE_ADAPTIVE_METRICS.has(metric);

        if (needsLock && !locked) {
          throw new EventServiceError(
            'MISSION_NOT_ACCEPTED',
            'Accept and lock this adaptive mission first to record your starting baseline.',
            409,
          );
        }

        const tierOrderMap: Record<AdaptiveDifficultyTier, 1 | 2 | 3 | 4 | 5 | 6> = {
          Beginner: 1,
          Intermediate: 2,
          Advanced: 3,
          Expert: 4,
          Elite: 5,
          'Trillion-tier': 6,
        };
        const evalRes = evaluateAdaptiveMetric({
          state: hydrated.state,
          metric,
          tierOrder: tierOrderMap[tier] || adpDaily.analysis.tierOrder,
          baselineValue: locked?.baselineValue ?? 0,
          nowMs,
        });
        if (evalRes.current < target) {
          throw new EventServiceError(
            'OBJECTIVE_INCOMPLETE',
            `Objective not yet met (${evalRes.displayValue} vs target ${target}).`,
            409,
            { current: evalRes.current, target },
          );
        }
        missionPoints = adpMission
          ? Math.min(locked?.points ?? adpMission.points, adpMission.points)
          : Math.min(locked!.points, 300);
        missionTitle = title;
        grant = {};
      }

      if (!Number.isFinite(missionPoints) || missionPoints <= 0) {
        throw new EventServiceError('INVALID_POINTS', 'Mission must award positive verified points.', 400);
      }

      const grantTotals = computeRewardGrantTotals(grant);
      if (grantTotals.buddyCoins > 0) {
        throw new EventServiceError('INVALID_MISSION_BUDDY_REWARD', 'Missions cannot mint weekly Buddy Coins.', 400);
      }

      const applied = applyEventRewardGrantToState(
        hydrated.state,
        grant,
        nowMs,
        `${missionTitle} (+${missionPoints} pts)`,
      );

      const nextOverall = participant.overallPoints + missionPoints;
      const prevWeekPts = participant.weeklyPointsByWeek[weekKey] || 0;
      const nextWeekPts = prevWeekPts + missionPoints;
      const nextParticipant: EventParticipantState = {
        ...participant,
        overallPoints: nextOverall,
        weeklyPointsByWeek: { ...participant.weeklyPointsByWeek, [weekKey]: nextWeekPts },
        weeklyReachedAtByWeek: { ...participant.weeklyReachedAtByWeek, [weekKey]: Math.floor(nowMs) },
        overallReachedAtMs: Math.floor(nowMs),
        claimedMissions: { ...participant.claimedMissions, [missionId]: Math.floor(nowMs) },
        ...(detectedTier ? { adaptiveTier: detectedTier } : {}),
        lastActiveAtMs: Math.floor(nowMs),
        updatedAtMs: Math.floor(nowMs),
      };

      const lbRow = buildLeaderboardRow({
        uid: auth.uid,
        playerData: playerSnap.data,
        state: applied.state,
        participant: nextParticipant,
        weekIndex,
        nowMs,
      });

      const ledgerEntry: EventPointLedgerEntry = {
        txId,
        eventId: event.id,
        uid: auth.uid,
        sourceType: 'mission',
        sourceId: missionId,
        title: missionTitle.slice(0, 120),
        overallPointsDelta: missionPoints,
        weeklyPointsDelta: missionPoints,
        weekIndex,
        cashGranted: applied.cashGranted,
        diamondsGranted: applied.diamondsGranted,
        buddyCoinsGranted: applied.buddyCoinsGranted,
        ...(applied.subscriptionGranted ? { subscriptionGranted: applied.subscriptionGranted } : {}),
        ...(applied.cosmeticsGranted.length > 0 ? { cosmeticsGranted: applied.cosmeticsGranted } : {}),
        ...(applied.achievementGranted ? { achievementGranted: applied.achievementGranted } : {}),
        createdAtMs: Math.floor(nowMs),
      };

      const committed = commitWalletAndSaveInTx({
        tx,
        uid: auth.uid,
        hydrated,
        nextState: applied.state,
        nowMs,
        sid,
        txId,
        targetId: targetKey,
        meta: {
          sourceType: 'mission',
          missionId,
          points: missionPoints,
          overallPoints: nextOverall,
          weeklyPoints: nextWeekPts,
          weekIndex,
        },
      });

      tx.set(`events/${event.id}/participants/${auth.uid}`, nextParticipant as unknown as Record<string, unknown>);
      tx.set(`events/${event.id}/leaderboard/${auth.uid}`, lbRow as unknown as Record<string, unknown>);
      if (lbRow.weeklyPoints > 0) {
        tx.set(
          `events/${event.id}/weeks/week_${weekIndex}/leaderboard/${auth.uid}`,
          lbRow as unknown as Record<string, unknown>,
        );
      }
      tx.set(`events/${event.id}/pointLedger/${txId}`, ledgerEntry as unknown as Record<string, unknown>, {
        requireMissing: true,
      });

      return {
        ok: true,
        serverNowMs: Math.floor(nowMs),
        activeWeekIndex: weekIndex,
        weekIndex,
        participant: nextParticipant,
        leaderboardRow: lbRow,
        ledgerEntry,
        save: committed.cleanedSave,
        nextCash: committed.nextCash,
        nextGems: committed.nextGems,
        nextBuddyCoins: committed.nextBuddyCoins,
        walletRev: committed.walletRev,
      };
    });

    const summary = await summarizeWeekStandings({
      db,
      eventId: event.id,
      weekIndex,
      uid: auth.uid,
      nowMs,
      canReadParticipants: canWriteServerDocs || isAdmin,
    }).catch(() => null);

    sendJson(res, 200, {
      ...result,
      activeWeekIndex: weekIndex,
      weekIndex,
      ...(summary
        ? {
            leaderboardRows: summary.rows,
            totalParticipants: summary.totalParticipants,
            myStandingRank: summary.myStandingRank,
            myStanding: summary.myStanding,
          }
        : {}),
    });
  } catch (err) {
    handleFailure(res, err, 'VERIFY_MISSION_ERROR', deps);
  }
}

// ==================== 3. VERIFY & CLAIM QUEST STEP ====================

export async function handleVerifyQuestStep(
  req: ApiRequest,
  res: ApiResponse,
  deps?: EventHandlerDeps,
): Promise<void> {
  const prep = await prepareRequest(req, res, deps, ['POST'], { requireAdmin: true });
  if (!prep) return;
  const { auth, body, db, nowMs, canWriteServerDocs, env } = prep;

  try {
    const eventId = sanitizeDocId(body.eventId, 64) || WINTER_FESTIVAL_ID;
    const questId = sanitizeDocId(body.questId, 64);
    const stepId = sanitizeDocId(body.stepId, 64);
    if (!questId || !stepId) {
      throw new EventServiceError('INVALID_QUEST_STEP', 'Quest ID and Step ID are required.', 400);
    }
    const txId = sanitizeOptionalTxId(body.txId);
    const sid = sanitizeDocId(body.sid, 128) || 'srv';

    await guardClockAndRestriction({ db, uid: auth.uid, eventId, body, nowMs, canWriteServerDocs });

    const isAdmin = await isEventAdminUser(auth, db, env, canWriteServerDocs);
    const allEvents = await loadAllEvents(db, nowMs, isAdmin, canWriteServerDocs);
    const event = allEvents.find((e) => e.id === eventId);
    if (!event) throw new EventServiceError('EVENT_NOT_FOUND', 'Event not found.', 404);
    const effective = resolveEffectiveEventStatus(event, nowMs);
    if (effective !== 'active') {
      throw new EventServiceError(
        effective === 'completed' ? 'EVENT_ENDED' : 'EVENT_NOT_ACTIVE',
        'Quest steps can only be completed while the event is active.',
        409,
        { status: effective, serverNowMs: nowMs },
      );
    }

    const staticQuest = event.quests.find((q) => q.id === questId);
    const isAdaptiveQuest = questId.startsWith('aq_');
    if (!staticQuest && !isAdaptiveQuest) {
      throw new EventServiceError('QUEST_NOT_FOUND', 'Quest not found.', 404);
    }

    const weekIndex = getActiveEventWeekIndex(event, nowMs);
    if (body.weekIndex !== undefined) {
      const requestedWeek = Number(body.weekIndex);
      if (!Number.isFinite(requestedWeek) || Math.floor(requestedWeek) !== weekIndex) {
        throw new EventServiceError(
          'EXPIRED_WEEK_CLAIM',
          `Competition week mismatch: active round is Week ${weekIndex}. Syncing latest standings.`,
          409,
          { activeWeekIndex: weekIndex, serverNowMs: nowMs },
        );
      }
    }
    const weekKey = String(weekIndex);
    const claimKey = `${questId}__${stepId}`;
    const targetKey = `quest:${event.id}:${claimKey}`;

    const result = await db.runTransaction(async (tx) => {
      const replay = await checkIdempotentReplay(tx, auth.uid, event.id, txId, targetKey);
      if (replay) return replay;

      const [saveSnap, walletSnap, playerSnap, pSnap] = await Promise.all([
        tx.get(`saves/${auth.uid}`),
        tx.get(`players/${auth.uid}/private/wallet`),
        tx.get(`players/${auth.uid}`),
        tx.get(`events/${event.id}/participants/${auth.uid}`),
      ]);
      if (!saveSnap.exists || !walletSnap.exists || !playerSnap.exists) {
        throw new EventServiceError('PLAYER_NOT_READY', 'Player save or wallet not initialized.', 409);
      }

      const hydrated = hydrateState(saveSnap.data, walletSnap.data, nowMs);
      const participant = normalizeParticipantState(pSnap.data, auth.uid, event.id, nowMs);
      if (participant.claimedQuestSteps[claimKey]) {
        throw new EventServiceError('ALREADY_CLAIMED', 'Quest step already completed and claimed.', 409);
      }

      let stepPoints = 0;
      let ledgerTitle = '';
      let grant: EventRewardGrant = {};

      if (staticQuest) {
        const sortedSteps = [...staticQuest.steps].sort((a, b) => a.order - b.order);
        const stepIdx = sortedSteps.findIndex((s) => s.stepId === stepId);
        if (stepIdx === -1) throw new EventServiceError('QUEST_STEP_NOT_FOUND', 'Quest step not found.', 404);
        const step = sortedSteps[stepIdx];
        if (stepIdx > 0) {
          const prevStep = sortedSteps[stepIdx - 1];
          const prevKey = `${staticQuest.id}__${prevStep.stepId}`;
          if (!participant.claimedQuestSteps[prevKey]) {
            throw new EventServiceError(
              'PREVIOUS_STEP_REQUIRED',
              `Complete "${prevStep.title}" first before advancing to this step.`,
              409,
            );
          }
        }
        const evalRes = evaluateEventMetric(hydrated.state, step.metric, nowMs);
        if (evalRes.current < step.target) {
          throw new EventServiceError(
            'OBJECTIVE_INCOMPLETE',
            `Quest step objective not met (${evalRes.displayValue} vs target ${step.target}).`,
            409,
            { current: evalRes.current, target: step.target },
          );
        }
        stepPoints = step.points;
        ledgerTitle = `${staticQuest.title} — ${step.title}`;
        grant = {};
      } else {
        const adpQuests = buildAdaptiveQuestChains(hydrated.state, nowMs, participant.acceptedMissions);
        const adpQuest = adpQuests.find((q) => q.id === questId);
        if (!adpQuest) throw new EventServiceError('QUEST_NOT_FOUND', 'Adaptive quest not found.', 404);
        const sortedSteps = [...adpQuest.steps].sort((a, b) => a.order - b.order);
        const stepIdx = sortedSteps.findIndex((s) => s.stepId === stepId);
        if (stepIdx === -1) throw new EventServiceError('QUEST_STEP_NOT_FOUND', 'Adaptive quest step not found.', 404);
        const step = sortedSteps[stepIdx];
        if (stepIdx > 0) {
          const prevStep = sortedSteps[stepIdx - 1];
          const prevKey = `${adpQuest.id}__${prevStep.stepId}`;
          if (!participant.claimedQuestSteps[prevKey]) {
            throw new EventServiceError(
              'PREVIOUS_STEP_REQUIRED',
              `Complete "${prevStep.title}" first before advancing to this step.`,
              409,
            );
          }
        }
        const locked = participant.acceptedMissions?.[claimKey];
        const metric = locked?.metric || step.metric;
        const target = locked?.target || step.target;
        const needsLock = LOCKABLE_ADAPTIVE_METRICS.has(metric);
        if (needsLock && !locked) {
          throw new EventServiceError(
            'MISSION_NOT_ACCEPTED',
            'Start & lock this quest step first so your starting baseline is recorded.',
            409,
          );
        }
        const analysis = analyzePlayerProgression(hydrated.state, { nowMs });
        const tierOrderMap: Record<AdaptiveDifficultyTier, 1 | 2 | 3 | 4 | 5 | 6> = {
          Beginner: 1,
          Intermediate: 2,
          Advanced: 3,
          Expert: 4,
          Elite: 5,
          'Trillion-tier': 6,
        };
        const effectiveTier = locked?.tier || adpQuest.difficulty;
        const evalRes = evaluateAdaptiveMetric({
          state: hydrated.state,
          metric,
          tierOrder: tierOrderMap[effectiveTier] || analysis.tierOrder,
          baselineValue: locked?.baselineValue ?? 0,
          nowMs,
        });
        if (evalRes.current < target) {
          throw new EventServiceError(
            'OBJECTIVE_INCOMPLETE',
            `Quest step objective not met (${evalRes.displayValue} vs target ${target}).`,
            409,
            { current: evalRes.current, target },
          );
        }
        stepPoints = locked ? Math.min(locked.points, step.points) : step.points;
        ledgerTitle = `${adpQuest.title} — ${step.title}`;
        grant = {};
      }

      if (!Number.isFinite(stepPoints) || stepPoints <= 0) {
        throw new EventServiceError('INVALID_POINTS', 'Quest step must award positive verified points.', 400);
      }

      const applied = applyEventRewardGrantToState(
        hydrated.state,
        grant,
        nowMs,
        ledgerTitle,
      );

      const nextOverall = participant.overallPoints + stepPoints;
      const nextWeekPts = (participant.weeklyPointsByWeek[weekKey] || 0) + stepPoints;
      const nextParticipant: EventParticipantState = {
        ...participant,
        overallPoints: nextOverall,
        weeklyPointsByWeek: { ...participant.weeklyPointsByWeek, [weekKey]: nextWeekPts },
        weeklyReachedAtByWeek: { ...participant.weeklyReachedAtByWeek, [weekKey]: Math.floor(nowMs) },
        overallReachedAtMs: Math.floor(nowMs),
        claimedQuestSteps: { ...participant.claimedQuestSteps, [claimKey]: Math.floor(nowMs) },
        lastActiveAtMs: Math.floor(nowMs),
        updatedAtMs: Math.floor(nowMs),
      };

      const lbRow = buildLeaderboardRow({
        uid: auth.uid,
        playerData: playerSnap.data,
        state: applied.state,
        participant: nextParticipant,
        weekIndex,
        nowMs,
      });

      const ledgerEntry: EventPointLedgerEntry = {
        txId,
        eventId: event.id,
        uid: auth.uid,
        sourceType: 'quest_step',
        sourceId: claimKey,
        title: ledgerTitle.slice(0, 120),
        overallPointsDelta: stepPoints,
        weeklyPointsDelta: stepPoints,
        weekIndex,
        cashGranted: applied.cashGranted,
        diamondsGranted: applied.diamondsGranted,
        buddyCoinsGranted: applied.buddyCoinsGranted,
        ...(applied.subscriptionGranted ? { subscriptionGranted: applied.subscriptionGranted } : {}),
        ...(applied.cosmeticsGranted.length > 0 ? { cosmeticsGranted: applied.cosmeticsGranted } : {}),
        ...(applied.achievementGranted ? { achievementGranted: applied.achievementGranted } : {}),
        createdAtMs: Math.floor(nowMs),
      };

      const committed = commitWalletAndSaveInTx({
        tx,
        uid: auth.uid,
        hydrated,
        nextState: applied.state,
        nowMs,
        sid,
        txId,
        targetId: targetKey,
        meta: {
          sourceType: 'quest_step',
          questId,
          stepId,
          points: stepPoints,
          overallPoints: nextOverall,
          weeklyPoints: nextWeekPts,
          weekIndex,
        },
      });

      tx.set(`events/${event.id}/participants/${auth.uid}`, nextParticipant as unknown as Record<string, unknown>);
      tx.set(`events/${event.id}/leaderboard/${auth.uid}`, lbRow as unknown as Record<string, unknown>);
      if (lbRow.weeklyPoints > 0) {
        tx.set(
          `events/${event.id}/weeks/week_${weekIndex}/leaderboard/${auth.uid}`,
          lbRow as unknown as Record<string, unknown>,
        );
      }
      tx.set(`events/${event.id}/pointLedger/${txId}`, ledgerEntry as unknown as Record<string, unknown>, {
        requireMissing: true,
      });

      return {
        ok: true,
        serverNowMs: Math.floor(nowMs),
        activeWeekIndex: weekIndex,
        weekIndex,
        participant: nextParticipant,
        leaderboardRow: lbRow,
        ledgerEntry,
        save: committed.cleanedSave,
        nextCash: committed.nextCash,
        nextGems: committed.nextGems,
        nextBuddyCoins: committed.nextBuddyCoins,
        walletRev: committed.walletRev,
      };
    });

    const summary = await summarizeWeekStandings({
      db,
      eventId: event.id,
      weekIndex,
      uid: auth.uid,
      nowMs,
      canReadParticipants: canWriteServerDocs || isAdmin,
    }).catch(() => null);

    sendJson(res, 200, {
      ...result,
      activeWeekIndex: weekIndex,
      weekIndex,
      ...(summary
        ? {
            leaderboardRows: summary.rows,
            totalParticipants: summary.totalParticipants,
            myStandingRank: summary.myStandingRank,
            myStanding: summary.myStanding,
          }
        : {}),
    });
  } catch (err) {
    handleFailure(res, err, 'VERIFY_QUEST_STEP_ERROR', deps);
  }
}

// ==================== 4. CLAIM PROGRESSION MILESTONE (CRATES + 50K 7-DAY SUB CHOICE) ====================

export async function handleClaimMilestone(
  req: ApiRequest,
  res: ApiResponse,
  deps?: EventHandlerDeps,
): Promise<void> {
  const prep = await prepareRequest(req, res, deps, ['POST'], { requireAdmin: true });
  if (!prep) return;
  const { auth, body, db, nowMs, canWriteServerDocs, env } = prep;

  try {
    const eventId = sanitizeDocId(body.eventId, 64) || WINTER_FESTIVAL_ID;
    const milestoneId = sanitizeDocId(body.milestoneId, 64);
    const subscriptionChoice = sanitizeDocId(body.subscriptionChoice, 32);
    if (!milestoneId) {
      throw new EventServiceError('INVALID_MILESTONE_ID', 'Milestone ID is required.', 400);
    }
    const txId = sanitizeOptionalTxId(body.txId);
    const sid = sanitizeDocId(body.sid, 128) || 'srv';

    await guardClockAndRestriction({ db, uid: auth.uid, eventId, body, nowMs, canWriteServerDocs });

    const isAdmin = await isEventAdminUser(auth, db, env, canWriteServerDocs);
    const allEvents = await loadAllEvents(db, nowMs, isAdmin, canWriteServerDocs);
    const event = allEvents.find((e) => e.id === eventId);
    if (!event) throw new EventServiceError('EVENT_NOT_FOUND', 'Event not found.', 404);
    const effective = resolveEffectiveEventStatus(event, nowMs);
    if (effective !== 'active') {
      throw new EventServiceError(
        effective === 'completed' ? 'EVENT_ENDED' : 'EVENT_NOT_ACTIVE',
        'Milestones can only be claimed while the event is active.',
        409,
        { status: effective, serverNowMs: nowMs },
      );
    }

    const milestone = event.milestones.find((m) => m.id === milestoneId);
    if (!milestone) {
      throw new EventServiceError('MILESTONE_NOT_FOUND', 'Milestone not found.', 404);
    }

    const isSubChoiceMilestone = Boolean(
      milestone.requiresSubscriptionChoice || milestone.reward?.requiresSubscriptionChoice,
    );
    const eligibleSubs = getEligibleSevenDaySubscriptionOptions();
    const chosenSubOpt = isSubChoiceMilestone
      ? eligibleSubs.find((opt) => opt.tier === subscriptionChoice)
      : undefined;
    if (isSubChoiceMilestone && !chosenSubOpt) {
      throw new EventServiceError(
        'INVALID_SUBSCRIPTION_CHOICE',
        'Select one eligible 7-day subscription: Ultimate Plan (monthly) or Weekly Mega Queue (q_7d).',
        400,
      );
    }

    const weekIndex = getActiveEventWeekIndex(event, nowMs);
    const targetKey = `milestone:${event.id}:${milestone.id}`;
    const milestoneKeys = getEventMilestoneCanonicalKeys(milestone);
    const lockDocs = milestoneKeys.lockKeys.map((k) => ({
      key: k,
      docId: canonicalDocIdFromKey(k),
    }));
    const otherEvents = allEvents.filter((e) => e.id !== event.id).slice(0, 10);
    const grantedAchId = milestone.reward?.achievementId
      ? sanitizeDocId(milestone.reward.achievementId, 48)
      : '';
    const achLockDocId =
      grantedAchId && !lockDocs.some((d) => d.key === `std:achievement:${grantedAchId}`)
        ? canonicalDocIdFromKey(`std:achievement:${grantedAchId}`)
        : null;

    const result = await db.runTransaction(async (tx) => {
      const replay = await checkIdempotentReplay(tx, auth.uid, event.id, txId, targetKey);
      if (replay) return replay;

      const [
        saveSnap,
        walletSnap,
        playerSnap,
        pSnap,
        achLockSnap,
        ...restSnaps
      ] = await Promise.all([
        tx.get(`saves/${auth.uid}`),
        tx.get(`players/${auth.uid}/private/wallet`),
        tx.get(`players/${auth.uid}`),
        tx.get(`events/${event.id}/participants/${auth.uid}`),
        achLockDocId
          ? tx.get(`players/${auth.uid}/rewardClaims/${achLockDocId}`)
          : Promise.resolve({ exists: false } as DbDocSnapshot),
        ...lockDocs.map((d) => tx.get(`players/${auth.uid}/rewardClaims/${d.docId}`)),
        ...otherEvents.map((ev) => tx.get(`events/${ev.id}/participants/${auth.uid}`)),
      ]);
      const lockSnaps = restSnaps.slice(0, lockDocs.length);
      const otherParticipantSnaps = restSnaps.slice(lockDocs.length);

      if (!saveSnap.exists || !walletSnap.exists || !playerSnap.exists) {
        throw new EventServiceError('PLAYER_NOT_READY', 'Player save or wallet not initialized.', 409);
      }

      const hydrated = hydrateState(saveSnap.data, walletSnap.data, nowMs);
      const participant = normalizeParticipantState(pSnap.data, auth.uid, event.id, nowMs);
      if (participant.claimedMilestones[milestone.id]) {
        throw new EventServiceError('ALREADY_CLAIMED', 'Milestone already claimed.', 409);
      }
      if (isSubChoiceMilestone && participant.subscriptionRewardClaim) {
        throw new EventServiceError('ALREADY_CLAIMED', 'The 50,000-point 7-day subscription reward has already been claimed.', 409);
      }
      if (lockSnaps.some((s) => s.exists)) {
        throw new EventServiceError(
          'ALREADY_CLAIMED',
          'This one-time reward has already been permanently claimed.',
          409,
        );
      }
      for (const lockEntry of lockDocs) {
        if (lockEntry.key.startsWith('std:achievement:')) {
          const checkAchId = lockEntry.key.slice('std:achievement:'.length);
          if (hydrated.state.achievements?.[checkAchId]) {
            throw new EventServiceError(
              'ALREADY_CLAIMED',
              'This achievement reward has already been permanently claimed.',
              409,
            );
          }
        }
      }
      const otherParticipantsList: Array<{ eventId: string; participant: EventParticipantState }> = [];
      for (let i = 0; i < otherParticipantSnaps.length; i += 1) {
        const snap = otherParticipantSnaps[i];
        if (!snap?.exists || !snap.data) continue;
        const otherEv = otherEvents[i];
        otherParticipantsList.push({
          eventId: otherEv.id,
          participant: normalizeParticipantState(snap.data, auth.uid, otherEv.id, nowMs),
        });
      }
      if (otherParticipantsList.length > 0) {
        const historicalOther = collectHistoricalCanonicalClaims({
          uid: auth.uid,
          events: otherEvents,
          eventParticipants: otherParticipantsList,
        });
        for (const op of otherParticipantsList) {
          if (
            isEventMilestonePermanentlyClaimed(
              milestone,
              historicalOther.claimedCanonicalKeys,
              op.participant,
            )
          ) {
            throw new EventServiceError(
              'ALREADY_CLAIMED',
              'This one-time event reward was already claimed in an earlier event and cannot be claimed again.',
              409,
            );
          }
        }
      }

      if (participant.overallPoints < milestone.pointsRequired) {
        throw new EventServiceError(
          'INSUFFICIENT_EVENT_POINTS',
          `Requires ${milestone.pointsRequired.toLocaleString('en-US')} Event Points (current: ${participant.overallPoints.toLocaleString('en-US')}).`,
          409,
        );
      }

      let effectiveGrant: EventRewardGrant = milestone.reward || {};
      let subscriptionClaimRecord: EventSubscriptionRewardClaim | undefined = participant.subscriptionRewardClaim;

      if (isSubChoiceMilestone && chosenSubOpt) {
        effectiveGrant = {
          ...(chosenSubOpt.subKind === 'account'
            ? { subscriptionTier: chosenSubOpt.tier as EventRewardGrant['subscriptionTier'] }
            : { queueSubscriptionTier: chosenSubOpt.tier as EventRewardGrant['queueSubscriptionTier'] }),
          ...(milestone.reward.achievementId ? { achievementId: milestone.reward.achievementId } : {}),
        };
        const activatedAtMs = Math.floor(nowMs);
        subscriptionClaimRecord = {
          tier: chosenSubOpt.tier,
          subKind: chosenSubOpt.subKind,
          title: chosenSubOpt.title,
          activatedAtMs,
          expiresAtMs: activatedAtMs + chosenSubOpt.durMs,
        };
      }

      const applied = applyEventRewardGrantToState(
        hydrated.state,
        effectiveGrant,
        nowMs,
        chosenSubOpt ? `${milestone.title}: ${chosenSubOpt.title} (7 Days)` : milestone.title,
      );

      const grantedCrateId = milestone.crateId || milestone.reward?.crateId;
      const nextCrates = { ...(participant.crates || {}) };
      if (grantedCrateId && EVENT_CRATES_BY_ID.has(grantedCrateId)) {
        nextCrates[grantedCrateId] = Math.min(99, (nextCrates[grantedCrateId] || 0) + 1);
      }

      const nextParticipant: EventParticipantState = {
        ...participant,
        claimedMilestones: { ...participant.claimedMilestones, [milestone.id]: Math.floor(nowMs) },
        crates: nextCrates,
        ...(subscriptionClaimRecord ? { subscriptionRewardClaim: subscriptionClaimRecord } : {}),
        lastActiveAtMs: Math.floor(nowMs),
        updatedAtMs: Math.floor(nowMs),
      };

      const lbRow = buildLeaderboardRow({
        uid: auth.uid,
        playerData: playerSnap.data,
        state: applied.state,
        participant: nextParticipant,
        weekIndex,
        nowMs,
      });

      const claimTitle = (chosenSubOpt ? `${milestone.title}: ${chosenSubOpt.title}` : milestone.title).slice(0, 120);
      const ledgerEntry: EventPointLedgerEntry = {
        txId,
        eventId: event.id,
        uid: auth.uid,
        sourceType: isSubChoiceMilestone ? 'sub_choice' : 'milestone',
        sourceId: milestone.id,
        title: claimTitle,
        overallPointsDelta: 0,
        weeklyPointsDelta: 0,
        weekIndex,
        cashGranted: applied.cashGranted,
        diamondsGranted: applied.diamondsGranted,
        buddyCoinsGranted: applied.buddyCoinsGranted,
        ...(applied.subscriptionGranted ? { subscriptionGranted: applied.subscriptionGranted } : {}),
        ...(applied.cosmeticsGranted.length > 0 ? { cosmeticsGranted: applied.cosmeticsGranted } : {}),
        ...(applied.achievementGranted ? { achievementGranted: applied.achievementGranted } : {}),
        createdAtMs: Math.floor(nowMs),
      };

      const rewardCategory = isSubChoiceMilestone ? 'event_subscription' : 'event_milestone';
      const rewardType = isSubChoiceMilestone
        ? '7-Day Subscription'
        : grantedCrateId
          ? '3D Event Crate'
          : applied.buddyCoinsGranted > 0
            ? 'Buddy Coins'
            : applied.diamondsGranted > 0
              ? 'Diamonds'
              : applied.cashGranted > 0
                ? 'Coins'
                : 'Event Milestone';
      const rewardQuantity =
        isSubChoiceMilestone || grantedCrateId
          ? 1
          : applied.buddyCoinsGranted || applied.diamondsGranted || applied.cashGranted || 1;
      const primaryLock = lockDocs[0];
      const claimRecord: PermanentRewardClaimRecord = {
        uid: auth.uid,
        claimId: primaryLock.docId,
        kind: isSubChoiceMilestone ? 'event_sub_choice' : 'event_milestone',
        rewardId: milestone.id,
        canonicalRewardKey: milestoneKeys.primaryCanonicalKey,
        source: 'events',
        eventId: event.id,
        category: rewardCategory,
        rewardType,
        rewardQuantity,
        rewardSummary: claimTitle,
        cashAdded: applied.cashGranted,
        gemsAdded: applied.diamondsGranted,
        buddyCoinsAdded: applied.buddyCoinsGranted,
        ...(applied.cosmeticsGranted.length > 0 ? { cosmeticsGranted: applied.cosmeticsGranted } : {}),
        ...(grantedCrateId ? { crateGranted: grantedCrateId } : {}),
        ...(applied.subscriptionGranted ? { subscriptionGranted: applied.subscriptionGranted } : {}),
        repeatable: false,
        txId,
        claimedAtMs: Math.floor(nowMs),
      };

      const committed = commitWalletAndSaveInTx({
        tx,
        uid: auth.uid,
        hydrated,
        nextState: applied.state,
        nowMs,
        sid,
        txId,
        targetId: targetKey,
        meta: {
          sourceType: isSubChoiceMilestone ? 'sub_choice' : 'milestone',
          milestoneId: milestone.id,
          canonicalRewardKey: milestoneKeys.primaryCanonicalKey,
          claimedCanonicalKeys: milestoneKeys.lockKeys,
          claimRecord,
          ...(grantedCrateId ? { crateGranted: grantedCrateId } : {}),
          ...(chosenSubOpt ? { subscriptionChoice: chosenSubOpt.tier } : {}),
          overallPoints: participant.overallPoints,
          cosmeticsGranted: applied.cosmeticsGranted,
          subscriptionGranted: applied.subscriptionGranted,
        },
      });

      tx.set(`events/${event.id}/participants/${auth.uid}`, nextParticipant as unknown as Record<string, unknown>);
      tx.set(`events/${event.id}/pointLedger/${txId}`, ledgerEntry as unknown as Record<string, unknown>, {
        requireMissing: true,
      });

      tx.set(
        `players/${auth.uid}/rewardClaims/${primaryLock.docId}`,
        {
          uid: auth.uid,
          claimId: primaryLock.docId,
          kind: isSubChoiceMilestone ? 'event_sub_choice' : 'event_milestone',
          rewardId: milestone.id.slice(0, 96),
          periodKey: 'once',
          gemsAdded: applied.diamondsGranted,
          cashAdded: applied.cashGranted,
          buddyCoinsAdded: applied.buddyCoinsGranted,
          canonicalRewardKey: milestoneKeys.primaryCanonicalKey,
          canonicalLockKeys: milestoneKeys.lockKeys,
          txId,
          source: 'events',
          eventId: event.id,
          category: rewardCategory,
          rewardType,
          rewardQuantity,
          rewardSummary: claimTitle.slice(0, 180),
          ...(applied.cosmeticsGranted.length > 0 ? { cosmeticsGranted: applied.cosmeticsGranted } : {}),
          ...(grantedCrateId ? { crateGranted: grantedCrateId } : {}),
          ...(applied.subscriptionGranted ? { subscriptionGranted: applied.subscriptionGranted } : {}),
          claimedAtMs: Math.floor(nowMs),
          repeatable: false,
          claimedAt: new Date(nowMs),
        },
        { requireMissing: true, serverTimestampFields: ['claimedAt'] },
      );

      for (const extraLock of lockDocs.slice(1)) {
        tx.set(
          `players/${auth.uid}/rewardClaims/${extraLock.docId}`,
          {
            uid: auth.uid,
            claimId: extraLock.docId,
            kind: 'canonical_lock',
            rewardId: milestone.id.slice(0, 96),
            periodKey: 'once',
            gemsAdded: 0,
            cashAdded: 0,
            canonicalRewardKey: extraLock.key,
            canonicalLockKeys: [extraLock.key],
            txId,
            source: 'events',
            eventId: event.id,
            category: rewardCategory,
            rewardSummary: claimTitle.slice(0, 180),
            claimedAtMs: Math.floor(nowMs),
            repeatable: false,
            claimedAt: new Date(nowMs),
          },
          { requireMissing: true, serverTimestampFields: ['claimedAt'] },
        );
      }

      if (achLockDocId && !achLockSnap.exists) {
        tx.set(
          `players/${auth.uid}/rewardClaims/${achLockDocId}`,
          {
            uid: auth.uid,
            claimId: achLockDocId,
            kind: 'canonical_lock',
            rewardId: grantedAchId.slice(0, 96),
            periodKey: 'once',
            gemsAdded: 0,
            cashAdded: 0,
            canonicalRewardKey: `std:achievement:${grantedAchId}`,
            canonicalLockKeys: [`std:achievement:${grantedAchId}`],
            txId,
            source: 'events',
            eventId: event.id,
            category: 'achievement',
            rewardSummary: claimTitle.slice(0, 180),
            claimedAtMs: Math.floor(nowMs),
            repeatable: false,
            claimedAt: new Date(nowMs),
          },
          { requireMissing: true, serverTimestampFields: ['claimedAt'] },
        );
      }

      return {
        ok: true,
        serverNowMs: Math.floor(nowMs),
        grantedCrateId: grantedCrateId || null,
        subscriptionClaim: subscriptionClaimRecord || null,
        claimedCanonicalKeys: milestoneKeys.lockKeys,
        claimRecord,
        participant: nextParticipant,
        leaderboardRow: lbRow,
        ledgerEntry,
        save: committed.cleanedSave,
        nextCash: committed.nextCash,
        nextGems: committed.nextGems,
        nextBuddyCoins: committed.nextBuddyCoins,
        walletRev: committed.walletRev,
      };
    });

    sendJson(res, 200, result);
  } catch (err) {
    handleFailure(res, err, 'CLAIM_MILESTONE_ERROR', deps);
  }
}

// ==================== 4B. SERVER-AUTHORITATIVE 3D CRATE OPENING ====================

export async function handleOpenCrate(
  req: ApiRequest,
  res: ApiResponse,
  deps?: EventHandlerDeps,
): Promise<void> {
  const prep = await prepareRequest(req, res, deps, ['POST'], { requireAdmin: true });
  if (!prep) return;
  const { auth, body, db, nowMs, canWriteServerDocs, env } = prep;

  try {
    const eventId = sanitizeDocId(body.eventId, 64) || WINTER_FESTIVAL_ID;
    const crateId = sanitizeDocId(body.crateId, 48) as EventCrateId;
    if (!EVENT_CRATE_IDS.includes(crateId)) {
      throw new EventServiceError('INVALID_CRATE_ID', 'Unknown event crate tier.', 400);
    }
    const crateDef = EVENT_CRATES_BY_ID.get(crateId)!;
    const txId = sanitizeOptionalTxId(body.txId);
    const sid = sanitizeDocId(body.sid, 128) || 'srv';

    await guardClockAndRestriction({ db, uid: auth.uid, eventId, body, nowMs, canWriteServerDocs });

    const isAdmin = await isEventAdminUser(auth, db, env, canWriteServerDocs);
    const allEvents = await loadAllEvents(db, nowMs, isAdmin, canWriteServerDocs);
    const event = allEvents.find((e) => e.id === eventId);
    if (!event) throw new EventServiceError('EVENT_NOT_FOUND', 'Event not found.', 404);

    const weekIndex = getActiveEventWeekIndex(event, nowMs);
    const targetKey = `crate_open:${event.id}:${crateId}`;

    const result = await db.runTransaction(async (tx) => {
      const replay = await checkIdempotentReplay(tx, auth.uid, event.id, txId, targetKey);
      if (replay) return replay;

      const [saveSnap, walletSnap, playerSnap, pSnap] = await Promise.all([
        tx.get(`saves/${auth.uid}`),
        tx.get(`players/${auth.uid}/private/wallet`),
        tx.get(`players/${auth.uid}`),
        tx.get(`events/${event.id}/participants/${auth.uid}`),
      ]);
      if (!saveSnap.exists || !walletSnap.exists || !playerSnap.exists) {
        throw new EventServiceError('PLAYER_NOT_READY', 'Player save or wallet not initialized.', 409);
      }

      const hydrated = hydrateState(saveSnap.data, walletSnap.data, nowMs);
      const participant = normalizeParticipantState(pSnap.data, auth.uid, event.id, nowMs);
      const ownedCrates = Math.max(0, Math.floor(Number(participant.crates?.[crateId]) || 0));
      if (ownedCrates <= 0) {
        throw new EventServiceError('CRATE_NOT_OWNED', `You do not have an unopened ${crateDef.name}.`, 409);
      }

      const rollBps = crypto.randomInt(0, 10_000);
      const seedUnit = crypto.randomInt(0, 10_000);
      const drop = pickWeightedCrateDrop(crateDef, rollBps);

      // Sync inventory & crates cleanly from participant before applying drop
      const syncedState: GameState = {
        ...hydrated.state,
        eventInventory: { ...(hydrated.state.eventInventory || {}), ...(participant.inventory || {}) },
        eventCrates: { ...(hydrated.state.eventCrates || {}), ...(participant.crates || {}) },
      };

      const applied = applyCrateDropToState(syncedState, crateDef, drop, nowMs, seedUnit);
      const nextParticipantCrates = { ...(participant.crates || {}) };
      if (ownedCrates <= 1) {
        delete nextParticipantCrates[crateId];
      } else {
        nextParticipantCrates[crateId] = ownedCrates - 1;
      }
      const nextSaveCrates = { ...(applied.state.eventCrates || {}) };
      if (ownedCrates <= 1) {
        delete nextSaveCrates[crateId];
      } else {
        nextSaveCrates[crateId] = ownedCrates - 1;
      }
      const finalState: GameState = {
        ...applied.state,
        eventCrates: nextSaveCrates,
      };

      const historyEntry: EventCrateOpenHistoryEntry = {
        txId,
        crateId,
        crateName: crateDef.name,
        dropId: drop.dropId,
        dropLabel: drop.label.slice(0, 140),
        cashGranted: applied.cashGranted,
        diamondsGranted: applied.diamondsGranted,
        itemsGranted: applied.itemsGranted,
        stickersGranted: applied.stickersGranted,
        cosmeticsGranted: applied.cosmeticsGranted,
        openedAtMs: Math.floor(nowMs),
      };

      const nextParticipant: EventParticipantState = {
        ...participant,
        crates: nextParticipantCrates,
        inventory: { ...(finalState.eventInventory || {}) },
        crateHistory: [historyEntry, ...(participant.crateHistory || [])].slice(0, 40),
        lastActiveAtMs: Math.floor(nowMs),
        updatedAtMs: Math.floor(nowMs),
      };

      const lbRow = buildLeaderboardRow({
        uid: auth.uid,
        playerData: playerSnap.data,
        state: finalState,
        participant: nextParticipant,
        weekIndex,
        nowMs,
      });

      const ledgerEntry: EventPointLedgerEntry = {
        txId,
        eventId: event.id,
        uid: auth.uid,
        sourceType: 'crate_open',
        sourceId: `${crateId}:${drop.dropId}`,
        title: `${crateDef.name} → ${drop.label}`.slice(0, 120),
        overallPointsDelta: 0,
        weeklyPointsDelta: 0,
        weekIndex,
        cashGranted: applied.cashGranted,
        diamondsGranted: applied.diamondsGranted,
        buddyCoinsGranted: 0,
        ...(applied.cosmeticsGranted.length > 0 ? { cosmeticsGranted: applied.cosmeticsGranted } : {}),
        createdAtMs: Math.floor(nowMs),
      };

      const crateSummary = `${crateDef.name} → ${drop.label}`.slice(0, 180);
      const crateClaimRecord: PermanentRewardClaimRecord = {
        uid: auth.uid,
        claimId: txId,
        kind: 'event_crate',
        rewardId: `${crateId}:${drop.dropId}`,
        canonicalRewardKey: `cycle:event_crate:${txId}`,
        source: 'events',
        eventId: event.id,
        category: 'event_crate',
        rewardType: applied.cosmeticsGranted.length > 0 ? 'Cosmetic & Crate Drop' : 'Crate Drop',
        rewardQuantity: applied.diamondsGranted || applied.cashGranted || 1,
        rewardSummary: crateSummary,
        cashAdded: applied.cashGranted,
        gemsAdded: applied.diamondsGranted,
        buddyCoinsAdded: 0,
        ...(applied.cosmeticsGranted.length > 0 ? { cosmeticsGranted: applied.cosmeticsGranted } : {}),
        crateGranted: crateId,
        repeatable: true,
        txId,
        claimedAtMs: Math.floor(nowMs),
      };

      const committed = commitWalletAndSaveInTx({
        tx,
        uid: auth.uid,
        hydrated,
        nextState: finalState,
        nowMs,
        sid,
        txId,
        targetId: targetKey,
        meta: {
          sourceType: 'crate_open',
          crateId,
          dropId: drop.dropId,
          rollBps,
          cashGranted: applied.cashGranted,
          diamondsGranted: applied.diamondsGranted,
          claimRecord: crateClaimRecord,
        },
      });

      tx.set(`events/${event.id}/participants/${auth.uid}`, nextParticipant as unknown as Record<string, unknown>);
      tx.set(`events/${event.id}/pointLedger/${txId}`, ledgerEntry as unknown as Record<string, unknown>, {
        requireMissing: true,
      });
      tx.set(
        `players/${auth.uid}/rewardClaims/${txId}`,
        {
          uid: auth.uid,
          claimId: txId,
          kind: 'event_crate',
          rewardId: `${crateId}_${drop.dropId}`.slice(0, 96),
          periodKey: event.id.slice(0, 48),
          gemsAdded: applied.diamondsGranted,
          cashAdded: applied.cashGranted,
          buddyCoinsAdded: 0,
          canonicalRewardKey: `cycle:event_crate:${txId}`,
          txId,
          source: 'events',
          eventId: event.id,
          category: 'event_crate',
          rewardType: crateClaimRecord.rewardType,
          rewardQuantity: crateClaimRecord.rewardQuantity,
          rewardSummary: crateSummary,
          ...(applied.cosmeticsGranted.length > 0 ? { cosmeticsGranted: applied.cosmeticsGranted } : {}),
          crateGranted: crateId,
          claimedAtMs: Math.floor(nowMs),
          repeatable: true,
          claimedAt: new Date(nowMs),
        },
        { requireMissing: true, serverTimestampFields: ['claimedAt'] },
      );

      return {
        ok: true,
        serverNowMs: Math.floor(nowMs),
        crate: crateDef,
        drop,
        rollBps,
        applied: {
          cashGranted: applied.cashGranted,
          diamondsGranted: applied.diamondsGranted,
          itemsGranted: applied.itemsGranted,
          stickersGranted: applied.stickersGranted,
          cosmeticsGranted: applied.cosmeticsGranted,
        },
        historyEntry,
        claimRecord: crateClaimRecord,
        participant: nextParticipant,
        leaderboardRow: lbRow,
        ledgerEntry,
        save: committed.cleanedSave,
        nextCash: committed.nextCash,
        nextGems: committed.nextGems,
        nextBuddyCoins: committed.nextBuddyCoins,
        walletRev: committed.walletRev,
      };
    });

    sendJson(res, 200, result);
  } catch (err) {
    handleFailure(res, err, 'OPEN_CRATE_ERROR', deps);
  }
}

// ==================== 4C. USE PERSISTENT EVENT INVENTORY ITEM ====================

export async function handleUseEventItem(
  req: ApiRequest,
  res: ApiResponse,
  deps?: EventHandlerDeps,
): Promise<void> {
  const prep = await prepareRequest(req, res, deps, ['POST'], { requireAdmin: true });
  if (!prep) return;
  const { auth, body, db, nowMs, canWriteServerDocs, env } = prep;

  try {
    const eventId = sanitizeDocId(body.eventId, 64) || WINTER_FESTIVAL_ID;
    const itemId = sanitizeDocId(body.itemId, 64);
    if (!itemId || !EVENT_ITEMS_BY_ID.has(itemId)) {
      throw new EventServiceError('INVALID_ITEM_ID', 'Unknown inventory item.', 400);
    }
    const txId = sanitizeOptionalTxId(body.txId);
    const sid = sanitizeDocId(body.sid, 128) || 'srv';

    await guardClockAndRestriction({ db, uid: auth.uid, eventId, body, nowMs, canWriteServerDocs });

    const isAdmin = await isEventAdminUser(auth, db, env, canWriteServerDocs);
    const allEvents = await loadAllEvents(db, nowMs, isAdmin, canWriteServerDocs);
    const event = allEvents.find((e) => e.id === eventId);
    if (!event) throw new EventServiceError('EVENT_NOT_FOUND', 'Event not found.', 404);

    const weekIndex = getActiveEventWeekIndex(event, nowMs);
    const targetKey = `use_item:${event.id}:${itemId}`;

    const result = await db.runTransaction(async (tx) => {
      const replay = await checkIdempotentReplay(tx, auth.uid, event.id, txId, targetKey);
      if (replay) return replay;

      const [saveSnap, walletSnap, playerSnap, pSnap] = await Promise.all([
        tx.get(`saves/${auth.uid}`),
        tx.get(`players/${auth.uid}/private/wallet`),
        tx.get(`players/${auth.uid}`),
        tx.get(`events/${event.id}/participants/${auth.uid}`),
      ]);
      if (!saveSnap.exists || !walletSnap.exists || !playerSnap.exists) {
        throw new EventServiceError('PLAYER_NOT_READY', 'Player save or wallet not initialized.', 409);
      }

      const hydrated = hydrateState(saveSnap.data, walletSnap.data, nowMs);
      const participant = normalizeParticipantState(pSnap.data, auth.uid, event.id, nowMs);
      const authQty = Math.max(
        0,
        Math.floor(Number(participant.inventory?.[itemId] ?? hydrated.state.eventInventory?.[itemId] ?? 0)),
      );
      if (authQty <= 0) {
        throw new EventServiceError('ITEM_NOT_OWNED', 'You do not own any units of this item.', 409);
      }

      const syncedState: GameState = {
        ...hydrated.state,
        eventInventory: {
          ...(hydrated.state.eventInventory || {}),
          ...(participant.inventory || {}),
          [itemId]: authQty,
        },
      };

      const used = applyUseEventInventoryItem(syncedState, itemId, nowMs);
      if (!used.ok) {
        throw new EventServiceError('ITEM_USAGE_CONDITION_NOT_MET', used.reason || 'Cannot use this item right now.', 409);
      }

      const nextParticipant: EventParticipantState = {
        ...participant,
        inventory: { ...(used.state.eventInventory || {}) },
        lastActiveAtMs: Math.floor(nowMs),
        updatedAtMs: Math.floor(nowMs),
      };

      const lbRow = buildLeaderboardRow({
        uid: auth.uid,
        playerData: playerSnap.data,
        state: used.state,
        participant: nextParticipant,
        weekIndex,
        nowMs,
      });

      const committed = commitWalletAndSaveInTx({
        tx,
        uid: auth.uid,
        hydrated,
        nextState: used.state,
        nowMs,
        sid,
        txId,
        targetId: targetKey,
        meta: {
          sourceType: 'use_item',
          itemId,
          effectSummary: String(used.effectSummary || '').slice(0, 120),
        },
      });

      tx.set(`events/${event.id}/participants/${auth.uid}`, nextParticipant as unknown as Record<string, unknown>);

      return {
        ok: true,
        serverNowMs: Math.floor(nowMs),
        itemId,
        effectSummary: used.effectSummary,
        participant: nextParticipant,
        leaderboardRow: lbRow,
        save: committed.cleanedSave,
        nextCash: committed.nextCash,
        nextGems: committed.nextGems,
        nextBuddyCoins: committed.nextBuddyCoins,
        walletRev: committed.walletRev,
      };
    });

    sendJson(res, 200, result);
  } catch (err) {
    handleFailure(res, err, 'USE_EVENT_ITEM_ERROR', deps);
  }
}

// ==================== 5. WEEKLY LEADERBOARD ====================

export async function handleWeeklyLeaderboard(
  req: ApiRequest,
  res: ApiResponse,
  deps?: EventHandlerDeps,
): Promise<void> {
  const prep = await prepareRequest(req, res, deps, ['GET', 'POST']);
  if (!prep) return;
  const { auth, body, db, nowMs, canWriteServerDocs, env } = prep;

  try {
    const eventId =
      sanitizeDocId(body.eventId || getQueryParam(req, 'eventId'), 64) || WINTER_FESTIVAL_ID;
    const isAdmin = await isEventAdminUser(auth, db, env, canWriteServerDocs);
    const allEvents = await loadAllEvents(db, nowMs, isAdmin, canWriteServerDocs);
    const event = allEvents.find((e) => e.id === eventId);
    if (!event) throw new EventServiceError('EVENT_NOT_FOUND', 'Event not found.', 404);

    const activeWeekIndex = getActiveEventWeekIndex(event, nowMs);
    const rawWeek = Number(body.weekIndex || getQueryParam(req, 'weekIndex') || activeWeekIndex);
    const weekIndex = (rawWeek >= 1 && rawWeek <= 4 ? Math.floor(rawWeek) : activeWeekIndex) as
      | 1
      | 2
      | 3
      | 4;

    const weeklyWinners = await autoFinalizeCompletedWeeks(
      db,
      event,
      nowMs,
      canWriteServerDocs || isAdmin,
    );
    const summary = await summarizeWeekStandings({
      db,
      eventId: event.id,
      weekIndex,
      uid: auth.uid,
      nowMs,
      canReadParticipants: canWriteServerDocs || isAdmin,
    });

    const weekBounds = getEventWeekBounds(event);
    const currentWeekBound = weekBounds.find((b) => b.weekIndex === weekIndex) || weekBounds[0];

    sendJson(res, 200, {
      ok: true,
      serverNowMs: Math.floor(nowMs),
      eventId: event.id,
      weekIndex,
      activeWeekIndex,
      weekBound: currentWeekBound,
      prizeBuddyCoins: WEEKLY_WINNER_BUDDY_COINS,
      rows: summary.rows,
      totalParticipants: summary.totalParticipants,
      myStandingRank: summary.myStandingRank,
      myStanding: summary.myStanding,
      weeklyWinners,
    });
  } catch (err) {
    handleFailure(res, err, 'WEEKLY_LEADERBOARD_ERROR', deps);
  }
}

// ==================== 6. FINALIZE WEEK & CLAIM WEEKLY WINNER (FIXED 10 BUDDY COINS) ====================

export async function handleFinalizeWeek(
  req: ApiRequest,
  res: ApiResponse,
  deps?: EventHandlerDeps,
): Promise<void> {
  const prep = await prepareRequest(req, res, deps, ['POST'], { requireAdmin: true });
  if (!prep) return;
  const { auth, body, db, nowMs, canWriteServerDocs, env } = prep;

  try {
    const eventId = sanitizeDocId(body.eventId, 64) || WINTER_FESTIVAL_ID;
    const isAdmin = await isEventAdminUser(auth, db, env, canWriteServerDocs);
    if (!isAdmin && !canWriteServerDocs) {
      throw new EventServiceError('FORBIDDEN', 'Only event administrators can manually finalize weeks.', 403);
    }
    const allEvents = await loadAllEvents(db, nowMs, true, canWriteServerDocs);
    const event = allEvents.find((e) => e.id === eventId);
    if (!event) throw new EventServiceError('EVENT_NOT_FOUND', 'Event not found.', 404);

    const rawWeek = Number(body.weekIndex);
    const weekIndex = (rawWeek >= 1 && rawWeek <= 4 ? Math.floor(rawWeek) : getActiveEventWeekIndex(event, nowMs)) as
      | 1
      | 2
      | 3
      | 4;
    const bound = getEventWeekBounds(event).find((w) => w.weekIndex === weekIndex)!;
    if (nowMs < bound.endAtMs && body.forceFinalize !== true) {
      throw new EventServiceError('WEEK_NOT_ENDED', `${bound.label} has not ended yet.`, 409, {
        weekEndAtMs: bound.endAtMs,
        serverNowMs: nowMs,
      });
    }

    const docPath = `events/${event.id}/weeklyWinners/week_${weekIndex}`;
    const existing = await db.getDoc(docPath);
    let alreadyFinalized = false;
    let winner: EventWeeklyWinnerRecord;

    if (existing.exists && existing.data) {
      alreadyFinalized = true;
      winner = normalizeWeeklyWinnerRecord(existing.data, event.id);
    } else {
      const standings = await loadLeaderboardRowsForWeek(db, event.id, weekIndex, nowMs, true);
      const eligible = standings.filter((r) => r.weeklyPoints > 0);
      if (eligible.length === 0) {
        throw new EventServiceError('NO_ELIGIBLE_PARTICIPANTS', `No eligible scorers found for ${bound.label}.`, 409);
      }

      const placements = buildTop3PlacementsFromStandings(eligible);
      const top = eligible[0];
      const runner = eligible[1];
      winner = {
        eventId: event.id,
        weekIndex,
        weekLabel: `${bound.label} (${bound.dayRangeLabel})`.slice(0, 32),
        winnerUid: top.uid,
        winnerUsername: top.username,
        winnerCountryCode: top.countryCode,
        winnerCountryName: top.countryName,
        winningPoints: top.weeklyPoints,
        reachedAtMs: top.reachedWeeklyAtMs,
        prizeBuddyCoins: WEEKLY_WINNER_BUDDY_COINS,
        finalizedAtMs: Math.floor(nowMs),
        tieBreakApplied: Boolean(runner && runner.weeklyPoints === top.weeklyPoints),
        ...(runner ? { runnerUpUid: runner.uid, runnerUpPoints: runner.weeklyPoints } : {}),
        placements,
        distributionStatus: 'pending',
      };
      await db.setDoc(docPath, winner as unknown as Record<string, unknown>);
      await writeAuditLog(
        db,
        event.id,
        auth.uid,
        auth.email,
        'finalize_week',
        `Finalized ${bound.label}: Top 3 locked (#1 ${winner.winnerUsername}, ${winner.winningPoints} pts).`,
        nowMs,
      );
    }

    if (canWriteServerDocs && winner.distributionStatus !== 'completed' && winner.placements?.length) {
      for (const p of winner.placements) {
        if (p.deliveryStatus === 'delivered') continue;
        try {
          const distributed = await distributeWeeklyTop3Placement({
            db,
            event,
            weekIndex,
            uid: p.uid,
            nowMs,
            sid: 'srv_finalize',
          });
          winner = distributed.winner;
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Distribution failed.';
          const updatedFailed = await markWeeklyPlacementFailed({
            db,
            eventId: event.id,
            weekIndex,
            rank: p.rank,
            nowMs,
            errorMsg: msg,
          });
          if (updatedFailed) winner = updatedFailed;
        }
      }
    }

    sendJson(res, 200, { ok: true, ...(alreadyFinalized ? { alreadyFinalized: true } : {}), winner });
  } catch (err) {
    handleFailure(res, err, 'FINALIZE_WEEK_ERROR', deps);
  }
}

export async function handleClaimWeeklyWinner(
  req: ApiRequest,
  res: ApiResponse,
  deps?: EventHandlerDeps,
): Promise<void> {
  const prep = await prepareRequest(req, res, deps, ['POST'], { requireAdmin: true });
  if (!prep) return;
  const { auth, body, db, nowMs, canWriteServerDocs, env } = prep;

  try {
    const eventId = sanitizeDocId(body.eventId, 64) || WINTER_FESTIVAL_ID;
    const rawWeek = Number(body.weekIndex);
    if (!Number.isFinite(rawWeek) || rawWeek < 1 || rawWeek > 4) {
      throw new EventServiceError('INVALID_WEEK_INDEX', 'Week index (1..4) is required.', 400);
    }
    const weekIndex = Math.floor(rawWeek) as 1 | 2 | 3 | 4;
    const txId = sanitizeOptionalTxId(body.txId);
    const sid = sanitizeDocId(body.sid, 128) || 'srv';

    await guardClockAndRestriction({ db, uid: auth.uid, eventId, body, nowMs, canWriteServerDocs });

    const isAdmin = await isEventAdminUser(auth, db, env, canWriteServerDocs);
    const allEvents = await loadAllEvents(db, nowMs, isAdmin, canWriteServerDocs);
    const event = allEvents.find((e) => e.id === eventId);
    if (!event) throw new EventServiceError('EVENT_NOT_FOUND', 'Event not found.', 404);

    await autoFinalizeCompletedWeeks(db, event, nowMs, canWriteServerDocs || isAdmin, {
      skipDistribution: true,
    });

    const distributed = await distributeWeeklyTop3Placement({
      db,
      event,
      weekIndex,
      uid: auth.uid,
      nowMs,
      sid,
      txIdOverride: txId,
    });

    if (distributed.alreadyDelivered && !distributed.idempotentReplay) {
      throw new EventServiceError(
        'ALREADY_CLAIMED',
        `Week ${weekIndex} Rank #${distributed.awardedRank} reward was already delivered.`,
        409,
      );
    }

    sendJson(res, 200, distributed);
  } catch (err) {
    handleFailure(res, err, 'CLAIM_WEEKLY_WINNER_ERROR', deps);
  }
}

// ==================== 7. PLAYER REWARD & LEDGER HISTORY ====================

export async function handleEventHistory(
  req: ApiRequest,
  res: ApiResponse,
  deps?: EventHandlerDeps,
): Promise<void> {
  const prep = await prepareRequest(req, res, deps, ['GET', 'POST']);
  if (!prep) return;
  const { auth, body, db, nowMs, canWriteServerDocs, env } = prep;

  try {
    const eventId =
      sanitizeDocId(body.eventId || getQueryParam(req, 'eventId'), 64) || WINTER_FESTIVAL_ID;
    const isAdmin = await isEventAdminUser(auth, db, env, canWriteServerDocs);
    const allEvents = await loadAllEvents(db, nowMs, isAdmin, canWriteServerDocs);
    const event = allEvents.find((e) => e.id === eventId);
    if (!event) throw new EventServiceError('EVENT_NOT_FOUND', 'Event not found.', 404);

    let ledgerRows: Array<{ id: string; data: Record<string, unknown> }> = [];
    try {
      ledgerRows = await db.queryCollection(`events/${event.id}/pointLedger`, {
        orderByField: 'createdAtMs',
        direction: 'DESC',
        limit: 100,
      });
    } catch (err) {
      if (!isFirestorePermissionDenied(err)) throw err;
    }

    const ledger = ledgerRows
      .map((r) => r.data as unknown as EventPointLedgerEntry)
      .filter((entry) => entry.uid === auth.uid);

    const weeklyWinners = await autoFinalizeCompletedWeeks(
      db,
      event,
      nowMs,
      canWriteServerDocs || isAdmin,
    );

    sendJson(res, 200, {
      ok: true,
      serverNowMs: Math.floor(nowMs),
      eventId: event.id,
      ledger,
      weeklyWinners,
    });
  } catch (err) {
    handleFailure(res, err, 'EVENT_HISTORY_ERROR', deps);
  }
}

// ==================== 8. ADMIN MANAGEMENT, SIMULATION & AUDIT ====================

export async function handleAdminSaveEvent(
  req: ApiRequest,
  res: ApiResponse,
  deps?: EventHandlerDeps,
): Promise<void> {
  const prep = await prepareRequest(req, res, deps, ['POST'], { requireAdmin: true });
  if (!prep) return;
  const { auth, body, db, nowMs, canWriteServerDocs, env } = prep;

  try {
    const isAdmin = await isEventAdminUser(auth, db, env, canWriteServerDocs);
    if (!isAdmin) {
      throw new EventServiceError('FORBIDDEN', 'Event management is restricted to administrators.', 403);
    }

    const rawConfig = (body.event && typeof body.event === 'object' ? body.event : body) as Record<
      string,
      unknown
    >;
    const normalized = normalizeEventConfig(
      {
        ...rawConfig,
        noDailyLoginRewards: true,
        weeklyPrizeBuddyCoins: WEEKLY_WINNER_BUDDY_COINS,
        updatedAtMs: Math.floor(nowMs),
        updatedByUid: auth.uid,
      },
      sanitizeDocId(rawConfig.id, 64) || `event_${Math.floor(nowMs)}`,
    );

    // Explicit exact 30-day enforcement check on raw inputs before normalizing override
    if (rawConfig.enforceExact30Days !== false) {
      const rawDur = Math.floor(Number(rawConfig.endAtMs || 0)) - Math.floor(Number(rawConfig.startAtMs || 0));
      if (rawDur !== WINTER_FESTIVAL_DURATION_MS) {
        throw new EventServiceError(
          'INVALID_EVENT_DURATION',
          `Events with 30-day lock enabled must span exactly ${WINTER_FESTIVAL_DURATION_DAYS} days.`,
          400,
        );
      }
    }

    const simulation = simulateEventEconomyImpact(normalized);
    if (simulation.status === 'blocked') {
      throw new EventServiceError(
        'SIMULATION_BLOCKED',
        simulation.errors[0] || 'Economy safety simulation blocked this event configuration.',
        400,
        { simulation },
      );
    }

    const existingEvents = await loadAllEvents(db, nowMs, true, canWriteServerDocs);
    const seenInternalKeys = new Set<string>();
    const otherCanonicalOwners = new Map<string, string>();
    for (const ev of existingEvents) {
      if (ev.id === normalized.id) continue;
      for (const ms of ev.milestones || []) {
        const keys = getEventMilestoneCanonicalKeys(ms);
        otherCanonicalOwners.set(keys.primaryCanonicalKey, ev.title || ev.id);
      }
    }
    for (const ms of normalized.milestones || []) {
      const keys = getEventMilestoneCanonicalKeys(ms);
      if (seenInternalKeys.has(keys.primaryCanonicalKey)) {
        throw new EventServiceError(
          'DUPLICATE_ONE_TIME_REWARD',
          `Milestone "${ms.title}" duplicates a one-time reward within this event (${keys.primaryCanonicalKey}).`,
          400,
        );
      }
      seenInternalKeys.add(keys.primaryCanonicalKey);
      const conflictEventTitle = otherCanonicalOwners.get(keys.primaryCanonicalKey);
      if (conflictEventTitle) {
        throw new EventServiceError(
          'DUPLICATE_ONE_TIME_REWARD',
          `Milestone "${ms.title}" recycles a one-time reward already configured in "${conflictEventTitle}". Introduce new reward content instead.`,
          400,
        );
      }
    }

    const nextConfig: EventConfig = {
      ...normalized,
      status: normalized.published
        ? resolveEffectiveEventStatus(normalized, nowMs)
        : 'draft',
      updatedAtMs: Math.floor(nowMs),
      updatedByUid: auth.uid,
      ...(normalized.published && !normalized.publishedAtMs ? { publishedAtMs: Math.floor(nowMs) } : {}),
    };

    await db.setDoc(`events/${nextConfig.id}`, nextConfig as unknown as Record<string, unknown>);
    await writeAuditLog(
      db,
      nextConfig.id,
      auth.uid,
      auth.email,
      'save_event',
      `Saved event '${nextConfig.title}' (status=${nextConfig.status}, inflation=${simulation.estimatedInflationPct}%).`,
      nowMs,
      simulation.status,
    );

    sendJson(res, 200, {
      ok: true,
      event: nextConfig,
      simulation,
      serverNowMs: Math.floor(nowMs),
    });
  } catch (err) {
    handleFailure(res, err, 'ADMIN_SAVE_EVENT_ERROR', deps);
  }
}

export async function handleAdminEventAction(
  req: ApiRequest,
  res: ApiResponse,
  deps?: EventHandlerDeps,
): Promise<void> {
  const prep = await prepareRequest(req, res, deps, ['POST'], { requireAdmin: true });
  if (!prep) return;
  const { auth, body, db, nowMs, canWriteServerDocs, env } = prep;

  try {
    const isAdmin = await isEventAdminUser(auth, db, env, canWriteServerDocs);
    if (!isAdmin) {
      throw new EventServiceError('FORBIDDEN', 'Admin privileges required.', 403);
    }

    const eventId = sanitizeDocId(body.eventId, 64) || WINTER_FESTIVAL_ID;
    const action = sanitizeDocId(body.action, 40);
    const snap = await db.getDoc(`events/${eventId}`);
    const event = snap.exists && snap.data
      ? normalizeEventConfig(snap.data, eventId)
      : eventId === WINTER_FESTIVAL_ID
      ? createDefaultWinterFestivalConfig(DEFAULT_WINTER_START_MS, nowMs)
      : null;

    if (!event) throw new EventServiceError('EVENT_NOT_FOUND', 'Event not found.', 404);

    if (action === 'simulate') {
      const simulation = simulateEventEconomyImpact(event);
      sendJson(res, 200, { ok: true, simulation, serverNowMs: Math.floor(nowMs) });
      return;
    }

    if (action === 'publish' || action === 'resume') {
      const simulation = simulateEventEconomyImpact(event);
      if (simulation.status === 'blocked') {
        throw new EventServiceError('SIMULATION_BLOCKED', simulation.errors[0] || 'Unsafe config blocked.', 400, {
          simulation,
        });
      }
      const next: EventConfig = {
        ...event,
        published: true,
        status: resolveEffectiveEventStatus({ ...event, published: true, status: 'active' }, nowMs),
        publishedAtMs: event.publishedAtMs || Math.floor(nowMs),
        updatedAtMs: Math.floor(nowMs),
        updatedByUid: auth.uid,
      };
      await db.setDoc(`events/${event.id}`, next as unknown as Record<string, unknown>);
      await writeAuditLog(db, event.id, auth.uid, auth.email, action, `${action} event '${event.title}'.`, nowMs, simulation.status);
      sendJson(res, 200, { ok: true, event: next, simulation, serverNowMs: Math.floor(nowMs) });
      return;
    }

    if (action === 'pause') {
      const next: EventConfig = {
        ...event,
        status: 'paused',
        updatedAtMs: Math.floor(nowMs),
        updatedByUid: auth.uid,
      };
      await db.setDoc(`events/${event.id}`, next as unknown as Record<string, unknown>);
      await writeAuditLog(db, event.id, auth.uid, auth.email, 'pause', `Paused event '${event.title}'.`, nowMs);
      sendJson(res, 200, { ok: true, event: next, serverNowMs: Math.floor(nowMs) });
      return;
    }

    if (action === 'close') {
      const next: EventConfig = {
        ...event,
        status: 'completed',
        updatedAtMs: Math.floor(nowMs),
        updatedByUid: auth.uid,
      };
      await db.setDoc(`events/${event.id}`, next as unknown as Record<string, unknown>);
      await writeAuditLog(db, event.id, auth.uid, auth.email, 'close', `Manually closed event '${event.title}'.`, nowMs);
      sendJson(res, 200, { ok: true, event: next, serverNowMs: Math.floor(nowMs) });
      return;
    }

    if (action === 'resolve_suspicious') {
      const entryId = sanitizeDocId(body.entryId, 96);
      if (!entryId) throw new EventServiceError('INVALID_ENTRY_ID', 'Suspicious entry ID required.', 400);
      await db.updateDoc(`events/${event.id}/suspicious/${entryId}`, { resolved: true });
      await writeAuditLog(db, event.id, auth.uid, auth.email, 'resolve_suspicious', `Resolved flagged entry ${entryId}.`, nowMs);
      sendJson(res, 200, { ok: true, entryId });
      return;
    }

    if (action === 'disqualify_player') {
      const targetUid = sanitizeDocId(body.targetUid, 128);
      if (!targetUid) throw new EventServiceError('INVALID_TARGET_UID', 'Target UID required.', 400);
      const restriction = await applyEventExploitRestriction({
        db,
        uid: targetUid,
        eventId: event.id,
        nowMs,
        code: 'ADMIN_EVENT_DISQUALIFICATION',
        reason: sanitizeText(body.reason, 160) || 'Temporarily restricted from event competition by administrator review.',
        severity: 'high',
        detail: `Admin ${auth.uid} restricted ${targetUid}`,
        canWriteServerDocs,
      });
      const activeWeek = getActiveEventWeekIndex(event, nowMs);
      await Promise.all([
        db
          .updateDoc(`events/${event.id}/leaderboard/${targetUid}`, {
            restrictedUntilMs: restriction.restrictedUntilMs,
            updatedAtMs: Math.floor(nowMs),
          })
          .catch(() => null),
        db
          .updateDoc(`events/${event.id}/weeks/week_${activeWeek}/leaderboard/${targetUid}`, {
            restrictedUntilMs: restriction.restrictedUntilMs,
            updatedAtMs: Math.floor(nowMs),
          })
          .catch(() => null),
      ]);
      await writeAuditLog(db, event.id, auth.uid, auth.email, 'disqualify_player', `Restricted player ${targetUid} (30m).`, nowMs);
      sendJson(res, 200, { ok: true, targetUid, restriction });
      return;
    }

    throw new EventServiceError('UNKNOWN_ADMIN_ACTION', `Unsupported admin action '${action}'.`, 400);
  } catch (err) {
    handleFailure(res, err, 'ADMIN_EVENT_ACTION_ERROR', deps);
  }
}

export async function handleAdminAuditView(
  req: ApiRequest,
  res: ApiResponse,
  deps?: EventHandlerDeps,
): Promise<void> {
  const prep = await prepareRequest(req, res, deps, ['GET', 'POST']);
  if (!prep) return;
  const { auth, body, db, nowMs, canWriteServerDocs, env } = prep;

  try {
    const isAdmin = await isEventAdminUser(auth, db, env, canWriteServerDocs);
    if (!isAdmin) {
      throw new EventServiceError('FORBIDDEN', 'Admin privileges required.', 403);
    }

    const eventId =
      sanitizeDocId(body.eventId || getQueryParam(req, 'eventId'), 64) || WINTER_FESTIVAL_ID;
    const allEvents = await loadAllEvents(db, nowMs, true, canWriteServerDocs);
    const selected = allEvents.find((e) => e.id === eventId) || allEvents[0];

    const [auditRows, suspiciousRows, ledgerRows] = await Promise.all([
      selected
        ? db
            .queryCollection(`events/${selected.id}/auditLog`, {
              orderByField: 'createdAtMs',
              direction: 'DESC',
              limit: 40,
            })
            .catch(() => [])
        : Promise.resolve([]),
      selected
        ? db
            .queryCollection(`events/${selected.id}/suspicious`, {
              orderByField: 'createdAtMs',
              direction: 'DESC',
              limit: 40,
            })
            .catch(() => [])
        : Promise.resolve([]),
      selected
        ? db
            .queryCollection(`events/${selected.id}/pointLedger`, {
              orderByField: 'createdAtMs',
              direction: 'DESC',
              limit: 40,
            })
            .catch(() => [])
        : Promise.resolve([]),
    ]);

    sendJson(res, 200, {
      ok: true,
      serverNowMs: Math.floor(nowMs),
      events: allEvents,
      simulation: selected ? simulateEventEconomyImpact(selected) : null,
      auditLog: auditRows.map((r) => r.data),
      suspicious: suspiciousRows.map((r) => r.data),
      recentLedger: ledgerRows.map((r) => r.data),
    });
  } catch (err) {
    handleFailure(res, err, 'ADMIN_AUDIT_VIEW_ERROR', deps);
  }
}
