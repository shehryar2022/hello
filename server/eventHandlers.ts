import crypto from 'node:crypto';
import {
  CLOUD_MAX_RANK,
  QUEUE_SUBSCRIPTIONS,
  SUBSCRIPTIONS,
} from '../src/game/constants.js';
import { COSMETIC_BY_ID } from '../src/game/cosmetics.js';
import {
  applyEventRewardGrantToState,
  compareEventLeaderboardRows,
  computeRewardGrantTotals,
  createDefaultWinterFestivalConfig,
  DEFAULT_WINTER_START_MS,
  evaluateEventMetric,
  getActiveEventWeekIndex,
  getEventWeekBounds,
  resolveEffectiveEventStatus,
  simulateEventEconomyImpact,
  WEEKLY_WINNER_BUDDY_COINS,
  WINTER_FESTIVAL_DURATION_DAYS,
  WINTER_FESTIVAL_DURATION_MS,
  WINTER_FESTIVAL_ID,
  type EventAuditLogEntry,
  type EventConfig,
  type EventEconomySimulationResult,
  type EventLeaderboardRow,
  type EventLifecycleStatus,
  type EventMilestoneDef,
  type EventMissionDef,
  type EventParticipantState,
  type EventPointLedgerEntry,
  type EventQuestDef,
  type EventRewardGrant,
  type EventSuspiciousEntry,
  type EventWeeklyWinnerRecord,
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
  isServiceAccountConfigured,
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

export const EVENT_RESTRICTION_DURATION_MS = 30 * 60 * 1000;
export const CLIENT_CLOCK_MAX_SKEW_MS = 180 * 1000;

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
  if (deps?.createDb) return true;
  if (deps?.isAdminConfigured) return Boolean(deps.isAdminConfigured());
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

  const createDb = deps?.createDb || getServerFirestoreAdapter;
  const nowMs = (deps?.nowFn || Date.now)();
  return {
    auth,
    body,
    db: createDb(auth.idToken),
    nowMs,
    canWriteServerDocs: hasServerAdminPrivileges(deps),
    env: getEnvMap(deps),
  };
}

function handleFailure(res: ApiResponse, err: unknown, fallbackCode: string): void {
  if (err instanceof EventServiceError) {
    sendJson(res, err.status, {
      ok: false,
      code: err.code,
      error: err.message,
      ...(err.extra || {}),
    });
    return;
  }
  const msg = err instanceof Error ? err.message : fallbackCode;
  const code = (err as { code?: string })?.code || fallbackCode;
  if (/PERMISSION_DENIED|Missing or insufficient permissions/i.test(`${code} ${msg}`)) {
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
    lastActiveAtMs: Math.floor(nowMs),
    updatedAtMs: Math.floor(nowMs),
  };
}

function normalizeParticipantState(
  raw: Record<string, unknown> | undefined,
  uid: string,
  eventId: string,
  nowMs: number,
): EventParticipantState {
  if (!raw) return emptyParticipantState(uid, eventId, nowMs);
  const mapNums = (m: unknown): Record<string, number> => {
    const out: Record<string, number> = {};
    if (!m || typeof m !== 'object' || Array.isArray(m)) return out;
    for (const [k, v] of Object.entries(m as Record<string, unknown>)) {
      const cleanK = sanitizeDocId(k, 80);
      if (!cleanK) continue;
      out[cleanK] = capNum(v, 1e14);
    }
    return out;
  };
  return {
    uid,
    eventId,
    overallPoints: capNum(raw.overallPoints, 20_000),
    weeklyPointsByWeek: mapNums(raw.weeklyPointsByWeek),
    weeklyReachedAtByWeek: mapNums(raw.weeklyReachedAtByWeek),
    overallReachedAtMs: capNum(raw.overallReachedAtMs, 1e14),
    claimedMissions: mapNums(raw.claimedMissions),
    claimedQuestSteps: mapNums(raw.claimedQuestSteps),
    claimedMilestones: mapNums(raw.claimedMilestones),
    claimedWeeklyWins: mapNums(raw.claimedWeeklyWins),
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
    if (rec.diamonds !== undefined && Number(rec.diamonds) > 0) out.diamonds = capNum(rec.diamonds, 200);
    if (rec.buddyCoins !== undefined && Number(rec.buddyCoins) > 0) {
      out.buddyCoins = capBuddyCoins(rec.buddyCoins);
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

  const missions: EventMissionDef[] = Array.isArray(raw.missions)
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
          points: Math.max(1, Math.min(1000, capNum(m.points, 1000))),
          ...(sanitizeGrant(m.reward) ? { reward: sanitizeGrant(m.reward) } : {}),
        }))
        .filter((m) => Boolean(m.id))
    : base.missions;

  const quests: EventQuestDef[] = Array.isArray(raw.quests)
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
                  points: Math.max(1, Math.min(1000, capNum(s.points, 1000))),
                  ...(sanitizeGrant(s.reward) ? { reward: sanitizeGrant(s.reward) } : {}),
                }))
            : [],
        }))
        .filter((q) => Boolean(q.id) && q.steps.length > 0)
    : base.quests;

  const milestones: EventMilestoneDef[] = Array.isArray(raw.milestones)
    ? raw.milestones
        .filter((ms): ms is Record<string, unknown> => Boolean(ms && typeof ms === 'object'))
        .slice(0, 12)
        .map((ms, idx) => ({
          id: sanitizeDocId(ms.id, 64) || `ms_${idx + 1}`,
          order: Math.max(1, capNum(ms.order, 20) || idx + 1),
          title: sanitizeText(ms.title, 80) || `Milestone ${idx + 1}`,
          description: sanitizeText(ms.description, 240) || 'Claim seasonal milestone.',
          pointsRequired: Math.max(1, capNum(ms.pointsRequired, 20_000)),
          ...(ms.isGrandReward ? { isGrandReward: true } : {}),
          visualAsset: ms.visualAsset === 'frozen_castle' ? 'frozen_castle' : 'chest',
          reward: sanitizeGrant(ms.reward) || { cash: 10_000 },
        }))
    : base.milestones;

  const rawBudget = (raw.economyBudget && typeof raw.economyBudget === 'object'
    ? raw.economyBudget
    : {}) as Record<string, unknown>;

  return {
    id,
    title: sanitizeText(raw.title, 100) || base.title,
    subtitle: sanitizeText(raw.subtitle, 160) || base.subtitle,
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
    rulesSummary: Array.isArray(raw.rulesSummary)
      ? raw.rulesSummary.map((r) => sanitizeText(r, 200)).filter(Boolean).slice(0, 12)
      : base.rulesSummary,
    missions: missions.length > 0 ? missions : base.missions,
    quests: quests.length > 0 ? quests : base.quests,
    milestones: milestones.length > 0 ? milestones : base.milestones,
    economyBudget: {
      maxCoinsPerPlayer: capNum(rawBudget.maxCoinsPerPlayer, 10_000_000) || base.economyBudget.maxCoinsPerPlayer,
      maxDiamondsPerPlayer:
        capNum(rawBudget.maxDiamondsPerPlayer, 500) || base.economyBudget.maxDiamondsPerPlayer,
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
  try {
    lbDocs = await db.queryCollection(`events/${eventId}/leaderboard`, {
      orderByField: 'overallPoints',
      direction: 'DESC',
      limit: 100,
    });
  } catch (err) {
    if (!isFirestorePermissionDenied(err)) throw err;
  }

  const profileByUid = new Map<string, Record<string, unknown>>();
  for (const doc of lbDocs) {
    profileByUid.set(doc.id, doc.data);
  }

  const rows: EventLeaderboardRow[] = [];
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
    if (pDocs.length > 0) {
      for (const pDoc of pDocs) {
        const uid = pDoc.id;
        const p = normalizeParticipantState(pDoc.data, uid, eventId, nowMs);
        const prof = profileByUid.get(uid) || {};
        const restrictedUntilMs = capNum(prof.restrictedUntilMs, 1e14);
        if (restrictedUntilMs > nowMs) continue;
        const weeklyPoints = capNum(p.weeklyPointsByWeek[String(weekIndex)], 20_000);
        const reachedWeeklyAtMs = capNum(p.weeklyReachedAtByWeek[String(weekIndex)], 1e14);
        rows.push({
          uid,
          username: sanitizeText(prof.username, 24) || 'Tycoon',
          countryCode: sanitizeText(prof.countryCode, 3) || 'US',
          countryName: sanitizeText(prof.countryName, 64) || 'United States',
          rank: Math.max(0, Math.min(CLOUD_MAX_RANK, capNum(prof.rank, CLOUD_MAX_RANK))),
          gdp: capNum(prof.gdp, 1e13),
          ...(typeof prof.cosFrame === 'string' && prof.cosFrame ? { cosFrame: prof.cosFrame } : {}),
          ...(typeof prof.cosNameFx === 'string' && prof.cosNameFx ? { cosNameFx: prof.cosNameFx } : {}),
          ...(typeof prof.cosBadge === 'string' && prof.cosBadge ? { cosBadge: prof.cosBadge } : {}),
          ...(typeof prof.cosLbAnim === 'string' && prof.cosLbAnim ? { cosLbAnim: prof.cosLbAnim } : {}),
          overallPoints: p.overallPoints,
          weeklyPoints,
          reachedWeeklyAtMs,
          reachedOverallAtMs: p.overallReachedAtMs,
          weekIndex,
          ...(restrictedUntilMs > 0 ? { restrictedUntilMs } : {}),
          updatedAtMs: p.updatedAtMs,
        });
      }
      rows.sort(compareEventLeaderboardRows);
      return rows;
    }
  }

  for (const doc of lbDocs) {
    const d = doc.data;
    const restrictedUntilMs = capNum(d.restrictedUntilMs, 1e14);
    if (restrictedUntilMs > nowMs) continue;
    const docWeek = capNum(d.weekIndex, 4) || 1;
    const weeklyPoints = docWeek === weekIndex ? capNum(d.weeklyPoints, 20_000) : 0;
    const reachedWeeklyAtMs = docWeek === weekIndex ? capNum(d.reachedWeeklyAtMs, 1e14) : 0;
    rows.push({
      uid: doc.id,
      username: sanitizeText(d.username, 24) || 'Tycoon',
      countryCode: sanitizeText(d.countryCode, 3) || 'US',
      countryName: sanitizeText(d.countryName, 64) || 'United States',
      rank: Math.max(0, Math.min(CLOUD_MAX_RANK, capNum(d.rank, CLOUD_MAX_RANK))),
      gdp: capNum(d.gdp, 1e13),
      ...(typeof d.cosFrame === 'string' && d.cosFrame ? { cosFrame: d.cosFrame } : {}),
      ...(typeof d.cosNameFx === 'string' && d.cosNameFx ? { cosNameFx: d.cosNameFx } : {}),
      ...(typeof d.cosBadge === 'string' && d.cosBadge ? { cosBadge: d.cosBadge } : {}),
      ...(typeof d.cosLbAnim === 'string' && d.cosLbAnim ? { cosLbAnim: d.cosLbAnim } : {}),
      overallPoints: capNum(d.overallPoints, 20_000),
      weeklyPoints,
      reachedWeeklyAtMs,
      reachedOverallAtMs: capNum(d.reachedOverallAtMs, 1e14),
      weekIndex,
      ...(restrictedUntilMs > 0 ? { restrictedUntilMs } : {}),
      updatedAtMs: capNum(d.updatedAtMs, 1e14),
    });
  }
  rows.sort(compareEventLeaderboardRows);
  return rows;
}

async function autoFinalizeCompletedWeeks(
  db: DbAdapter,
  event: EventConfig,
  nowMs: number,
  canWriteServerDocs: boolean,
): Promise<EventWeeklyWinnerRecord[]> {
  const weeks = getEventWeekBounds(event);
  const winners: EventWeeklyWinnerRecord[] = [];
  if (!event.published || event.status === 'draft') {
    return winners;
  }

  for (const w of weeks) {
    const docPath = `events/${event.id}/weeklyWinners/week_${w.weekIndex}`;
    const snap = await db.getDoc(docPath).catch(() => ({ exists: false } as DbDocSnapshot));
    if (snap.exists && snap.data) {
      winners.push(snap.data as unknown as EventWeeklyWinnerRecord);
      continue;
    }

    if (w.endAtMs <= nowMs && canWriteServerDocs) {
      const standings = await loadLeaderboardRowsForWeek(
        db,
        event.id,
        w.weekIndex,
        w.endAtMs,
        true,
      );
      const eligible = standings.filter((r) => r.weeklyPoints > 0);
      if (eligible.length > 0) {
        const top = eligible[0];
        const runner = eligible[1];
        const tieBreakApplied = Boolean(
          runner && runner.weeklyPoints === top.weeklyPoints,
        );
        const rec: EventWeeklyWinnerRecord = {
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
        };
        await db.setDoc(docPath, rec as unknown as Record<string, unknown>).catch(() => null);
        winners.push(rec);
      }
    }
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
  const weeklyPoints = capNum(participant.weeklyPointsByWeek[weekKey], 20_000);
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

    const [pSnap, rSnap, weeklyWinners] = await Promise.all([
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
    ]);

    const participant = selectedEvent
      ? normalizeParticipantState(pSnap.data, auth.uid, selectedEvent.id, nowMs)
      : null;
    const activeWeekIndex = selectedEvent
      ? getActiveEventWeekIndex(selectedEvent, nowMs)
      : 1;
    const weekBounds = selectedEvent ? getEventWeekBounds(selectedEvent) : [];
    const restriction = parseRestrictionSnap(rSnap, undefined, nowMs);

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
      activeWeekIndex,
      weekBounds,
      weeklyWinners,
      restriction,
    });
  } catch (err) {
    handleFailure(res, err, 'EVENTS_OVERVIEW_ERROR');
  }
}

// ==================== 2. VERIFY & CLAIM MISSION ====================

export async function handleVerifyMission(
  req: ApiRequest,
  res: ApiResponse,
  deps?: EventHandlerDeps,
): Promise<void> {
  const prep = await prepareRequest(req, res, deps, ['POST']);
  if (!prep) return;
  const { auth, body, db, nowMs, canWriteServerDocs, env } = prep;

  try {
    const eventId = sanitizeDocId(body.eventId, 64) || WINTER_FESTIVAL_ID;
    const missionId = sanitizeDocId(body.missionId, 64);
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

    const mission = event.missions.find((m) => m.id === missionId);
    if (!mission) {
      throw new EventServiceError('MISSION_NOT_FOUND', 'Mission does not belong to this event.', 404);
    }

    const weekIndex = getActiveEventWeekIndex(event, nowMs);
    const weekKey = String(weekIndex);
    const targetKey = `mission:${event.id}:${mission.id}`;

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
      if (participant.claimedMissions[mission.id]) {
        throw new EventServiceError('ALREADY_CLAIMED', 'Mission already verified and claimed.', 409);
      }

      const evalRes = evaluateEventMetric(hydrated.state, mission.metric, nowMs);
      if (evalRes.current < mission.target) {
        throw new EventServiceError(
          'OBJECTIVE_INCOMPLETE',
          `Objective not yet met (${evalRes.displayValue} vs target ${mission.target}).`,
          409,
          { current: evalRes.current, target: mission.target },
        );
      }

      const grant: EventRewardGrant = mission.reward || {};
      const grantTotals = computeRewardGrantTotals(grant);
      if (grantTotals.buddyCoins > 0) {
        throw new EventServiceError('INVALID_MISSION_BUDDY_REWARD', 'Missions cannot mint weekly Buddy Coins.', 400);
      }

      const applied = applyEventRewardGrantToState(
        hydrated.state,
        grant,
        nowMs,
        `${mission.title} (+${mission.points} pts)`,
      );

      const nextOverall = participant.overallPoints + mission.points;
      const prevWeekPts = participant.weeklyPointsByWeek[weekKey] || 0;
      const nextWeekPts = prevWeekPts + mission.points;
      const nextParticipant: EventParticipantState = {
        ...participant,
        overallPoints: nextOverall,
        weeklyPointsByWeek: { ...participant.weeklyPointsByWeek, [weekKey]: nextWeekPts },
        weeklyReachedAtByWeek: { ...participant.weeklyReachedAtByWeek, [weekKey]: Math.floor(nowMs) },
        overallReachedAtMs: Math.floor(nowMs),
        claimedMissions: { ...participant.claimedMissions, [mission.id]: Math.floor(nowMs) },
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
        sourceId: mission.id,
        title: mission.title.slice(0, 120),
        overallPointsDelta: mission.points,
        weeklyPointsDelta: mission.points,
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
          missionId: mission.id,
          points: mission.points,
          overallPoints: nextOverall,
          weeklyPoints: nextWeekPts,
          weekIndex,
        },
      });

      tx.set(`events/${event.id}/participants/${auth.uid}`, nextParticipant as unknown as Record<string, unknown>);
      tx.set(`events/${event.id}/leaderboard/${auth.uid}`, lbRow as unknown as Record<string, unknown>);
      tx.set(`events/${event.id}/pointLedger/${txId}`, ledgerEntry as unknown as Record<string, unknown>, {
        requireMissing: true,
      });

      return {
        ok: true,
        serverNowMs: Math.floor(nowMs),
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
    handleFailure(res, err, 'VERIFY_MISSION_ERROR');
  }
}

// ==================== 3. VERIFY & CLAIM QUEST STEP ====================

export async function handleVerifyQuestStep(
  req: ApiRequest,
  res: ApiResponse,
  deps?: EventHandlerDeps,
): Promise<void> {
  const prep = await prepareRequest(req, res, deps, ['POST']);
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

    const quest = event.quests.find((q) => q.id === questId);
    if (!quest) throw new EventServiceError('QUEST_NOT_FOUND', 'Quest not found.', 404);
    const sortedSteps = [...quest.steps].sort((a, b) => a.order - b.order);
    const stepIdx = sortedSteps.findIndex((s) => s.stepId === stepId);
    if (stepIdx === -1) throw new EventServiceError('QUEST_STEP_NOT_FOUND', 'Quest step not found.', 404);
    const step = sortedSteps[stepIdx];

    const weekIndex = getActiveEventWeekIndex(event, nowMs);
    const weekKey = String(weekIndex);
    const claimKey = `${quest.id}__${step.stepId}`;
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

      if (stepIdx > 0) {
        const prevStep = sortedSteps[stepIdx - 1];
        const prevKey = `${quest.id}__${prevStep.stepId}`;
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

      const grant: EventRewardGrant = step.reward || {};
      const applied = applyEventRewardGrantToState(
        hydrated.state,
        grant,
        nowMs,
        `${quest.title}: ${step.title}`,
      );

      const nextOverall = participant.overallPoints + step.points;
      const nextWeekPts = (participant.weeklyPointsByWeek[weekKey] || 0) + step.points;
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
        title: `${quest.title} — ${step.title}`.slice(0, 120),
        overallPointsDelta: step.points,
        weeklyPointsDelta: step.points,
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
          questId: quest.id,
          stepId: step.stepId,
          points: step.points,
          overallPoints: nextOverall,
          weeklyPoints: nextWeekPts,
          weekIndex,
        },
      });

      tx.set(`events/${event.id}/participants/${auth.uid}`, nextParticipant as unknown as Record<string, unknown>);
      tx.set(`events/${event.id}/leaderboard/${auth.uid}`, lbRow as unknown as Record<string, unknown>);
      tx.set(`events/${event.id}/pointLedger/${txId}`, ledgerEntry as unknown as Record<string, unknown>, {
        requireMissing: true,
      });

      return {
        ok: true,
        serverNowMs: Math.floor(nowMs),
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
    handleFailure(res, err, 'VERIFY_QUEST_STEP_ERROR');
  }
}

// ==================== 4. CLAIM PROGRESSION MILESTONE ====================

export async function handleClaimMilestone(
  req: ApiRequest,
  res: ApiResponse,
  deps?: EventHandlerDeps,
): Promise<void> {
  const prep = await prepareRequest(req, res, deps, ['POST']);
  if (!prep) return;
  const { auth, body, db, nowMs, canWriteServerDocs, env } = prep;

  try {
    const eventId = sanitizeDocId(body.eventId, 64) || WINTER_FESTIVAL_ID;
    const milestoneId = sanitizeDocId(body.milestoneId, 64);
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

    const weekIndex = getActiveEventWeekIndex(event, nowMs);
    const targetKey = `milestone:${event.id}:${milestone.id}`;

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
      if (participant.claimedMilestones[milestone.id]) {
        throw new EventServiceError('ALREADY_CLAIMED', 'Milestone already claimed.', 409);
      }
      if (participant.overallPoints < milestone.pointsRequired) {
        throw new EventServiceError(
          'INSUFFICIENT_EVENT_POINTS',
          `Requires ${milestone.pointsRequired} Event Points (current: ${participant.overallPoints}).`,
          409,
        );
      }

      const applied = applyEventRewardGrantToState(
        hydrated.state,
        milestone.reward,
        nowMs,
        milestone.title,
      );

      const nextParticipant: EventParticipantState = {
        ...participant,
        claimedMilestones: { ...participant.claimedMilestones, [milestone.id]: Math.floor(nowMs) },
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
        sourceType: 'milestone',
        sourceId: milestone.id,
        title: milestone.title.slice(0, 120),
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
          sourceType: 'milestone',
          milestoneId: milestone.id,
          overallPoints: participant.overallPoints,
          cosmeticsGranted: applied.cosmeticsGranted,
          subscriptionGranted: applied.subscriptionGranted,
          achievementGranted: applied.achievementGranted,
        },
      });

      tx.set(`events/${event.id}/participants/${auth.uid}`, nextParticipant as unknown as Record<string, unknown>);
      tx.set(`events/${event.id}/leaderboard/${auth.uid}`, lbRow as unknown as Record<string, unknown>);
      tx.set(`events/${event.id}/pointLedger/${txId}`, ledgerEntry as unknown as Record<string, unknown>, {
        requireMissing: true,
      });

      return {
        ok: true,
        serverNowMs: Math.floor(nowMs),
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
    handleFailure(res, err, 'CLAIM_MILESTONE_ERROR');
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
    const rows = await loadLeaderboardRowsForWeek(
      db,
      event.id,
      weekIndex,
      nowMs,
      canWriteServerDocs || isAdmin,
    );

    const myIndex = rows.findIndex((r) => r.uid === auth.uid);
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
      rows: rows.slice(0, 50),
      totalParticipants: rows.length,
      myStandingRank: myIndex >= 0 ? myIndex + 1 : null,
      myStanding: myIndex >= 0 ? rows[myIndex] : null,
      weeklyWinners,
    });
  } catch (err) {
    handleFailure(res, err, 'WEEKLY_LEADERBOARD_ERROR');
  }
}

// ==================== 6. FINALIZE WEEK & CLAIM WEEKLY WINNER (FIXED 10 BUDDY COINS) ====================

export async function handleFinalizeWeek(
  req: ApiRequest,
  res: ApiResponse,
  deps?: EventHandlerDeps,
): Promise<void> {
  const prep = await prepareRequest(req, res, deps, ['POST']);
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
    if (existing.exists && existing.data) {
      sendJson(res, 200, { ok: true, alreadyFinalized: true, winner: existing.data });
      return;
    }

    const standings = await loadLeaderboardRowsForWeek(db, event.id, weekIndex, nowMs, true);
    const eligible = standings.filter((r) => r.weeklyPoints > 0);
    if (eligible.length === 0) {
      throw new EventServiceError('NO_ELIGIBLE_PARTICIPANTS', `No eligible scorers found for ${bound.label}.`, 409);
    }

    const top = eligible[0];
    const runner = eligible[1];
    const winner: EventWeeklyWinnerRecord = {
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
    };
    await db.setDoc(docPath, winner as unknown as Record<string, unknown>);
    await writeAuditLog(
      db,
      event.id,
      auth.uid,
      auth.email,
      'finalize_week',
      `Finalized ${bound.label}: winner ${winner.winnerUsername} (${winner.winningPoints} pts, 10 Buddy Coins).`,
      nowMs,
    );

    sendJson(res, 200, { ok: true, winner });
  } catch (err) {
    handleFailure(res, err, 'FINALIZE_WEEK_ERROR');
  }
}

export async function handleClaimWeeklyWinner(
  req: ApiRequest,
  res: ApiResponse,
  deps?: EventHandlerDeps,
): Promise<void> {
  const prep = await prepareRequest(req, res, deps, ['POST']);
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

    await autoFinalizeCompletedWeeks(db, event, nowMs, canWriteServerDocs || isAdmin);
    const targetKey = `weekly_win:${event.id}:week_${weekIndex}`;

    const result = await db.runTransaction(async (tx) => {
      const replay = await checkIdempotentReplay(tx, auth.uid, event.id, txId, targetKey);
      if (replay) return replay;

      const [winnerSnap, saveSnap, walletSnap, playerSnap, pSnap] = await Promise.all([
        tx.get(`events/${event.id}/weeklyWinners/week_${weekIndex}`),
        tx.get(`saves/${auth.uid}`),
        tx.get(`players/${auth.uid}/private/wallet`),
        tx.get(`players/${auth.uid}`),
        tx.get(`events/${event.id}/participants/${auth.uid}`),
      ]);
      if (!winnerSnap.exists || !winnerSnap.data) {
        throw new EventServiceError('WEEK_NOT_FINALIZED', `Week ${weekIndex} has not been finalized yet.`, 409);
      }
      const winner = winnerSnap.data as unknown as EventWeeklyWinnerRecord;
      if (winner.winnerUid !== auth.uid) {
        throw new EventServiceError('NOT_WEEK_WINNER', 'Only the verified #1 weekly winner may claim this prize.', 403);
      }
      if (!saveSnap.exists || !walletSnap.exists || !playerSnap.exists) {
        throw new EventServiceError('PLAYER_NOT_READY', 'Player save or wallet not initialized.', 409);
      }
      const participant = normalizeParticipantState(pSnap.data, auth.uid, event.id, nowMs);
      if (winner.claimedAtMs || participant.claimedWeeklyWins[String(weekIndex)]) {
        throw new EventServiceError('ALREADY_CLAIMED', `Week ${weekIndex} winner reward was already claimed.`, 409);
      }

      const hydrated = hydrateState(saveSnap.data, walletSnap.data, nowMs);
      // Fixed exact 10 Buddy Coins regardless of participant count
      const applied = applyEventRewardGrantToState(
        hydrated.state,
        {
          buddyCoins: WEEKLY_WINNER_BUDDY_COINS,
          cosmeticIds: ['badge_winter_champion'],
          achievementId: 'ach_winter_champion',
        },
        nowMs,
        `${winner.weekLabel} #1 Winner (10 Buddy Coins)`,
      );

      const nextParticipant: EventParticipantState = {
        ...participant,
        claimedWeeklyWins: { ...participant.claimedWeeklyWins, [String(weekIndex)]: Math.floor(nowMs) },
        lastActiveAtMs: Math.floor(nowMs),
        updatedAtMs: Math.floor(nowMs),
      };

      const ledgerEntry: EventPointLedgerEntry = {
        txId,
        eventId: event.id,
        uid: auth.uid,
        sourceType: 'weekly_winner',
        sourceId: `week_${weekIndex}`,
        title: `${winner.weekLabel} Weekly Champion`.slice(0, 120),
        overallPointsDelta: 0,
        weeklyPointsDelta: 0,
        weekIndex,
        cashGranted: 0,
        diamondsGranted: 0,
        buddyCoinsGranted: WEEKLY_WINNER_BUDDY_COINS,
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
          sourceType: 'weekly_winner',
          weekIndex,
          buddyCoinsGranted: WEEKLY_WINNER_BUDDY_COINS,
        },
      });

      tx.update(`events/${event.id}/weeklyWinners/week_${weekIndex}`, {
        claimedAtMs: Math.floor(nowMs),
        claimTxId: txId,
      });
      tx.set(`events/${event.id}/participants/${auth.uid}`, nextParticipant as unknown as Record<string, unknown>);
      tx.set(`events/${event.id}/pointLedger/${txId}`, ledgerEntry as unknown as Record<string, unknown>, {
        requireMissing: true,
      });

      return {
        ok: true,
        serverNowMs: Math.floor(nowMs),
        buddyCoinsAwarded: WEEKLY_WINNER_BUDDY_COINS,
        winner: { ...winner, claimedAtMs: Math.floor(nowMs), claimTxId: txId },
        participant: nextParticipant,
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
    handleFailure(res, err, 'CLAIM_WEEKLY_WINNER_ERROR');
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
    handleFailure(res, err, 'EVENT_HISTORY_ERROR');
  }
}

// ==================== 8. ADMIN MANAGEMENT, SIMULATION & AUDIT ====================

export async function handleAdminSaveEvent(
  req: ApiRequest,
  res: ApiResponse,
  deps?: EventHandlerDeps,
): Promise<void> {
  const prep = await prepareRequest(req, res, deps, ['POST']);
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
    handleFailure(res, err, 'ADMIN_SAVE_EVENT_ERROR');
  }
}

export async function handleAdminEventAction(
  req: ApiRequest,
  res: ApiResponse,
  deps?: EventHandlerDeps,
): Promise<void> {
  const prep = await prepareRequest(req, res, deps, ['POST']);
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
      await db
        .updateDoc(`events/${event.id}/leaderboard/${targetUid}`, {
          restrictedUntilMs: restriction.restrictedUntilMs,
          updatedAtMs: Math.floor(nowMs),
        })
        .catch(() => null);
      await writeAuditLog(db, event.id, auth.uid, auth.email, 'disqualify_player', `Restricted player ${targetUid} (30m).`, nowMs);
      sendJson(res, 200, { ok: true, targetUid, restriction });
      return;
    }

    throw new EventServiceError('UNKNOWN_ADMIN_ACTION', `Unsupported admin action '${action}'.`, 400);
  } catch (err) {
    handleFailure(res, err, 'ADMIN_EVENT_ACTION_ERROR');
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
    handleFailure(res, err, 'ADMIN_AUDIT_VIEW_ERROR');
  }
}
