import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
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
import { CLOUD_MAX_RANK } from '../src/game/constants.js';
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
  isFirebaseAdminCredentialError,
  isServiceAccountConfigured,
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
  getQueryParam,
  readJsonBody,
  sendEmpty,
  sendJson,
  type ApiRequest,
  type ApiResponse,
} from './httpHelpers.js';

export interface SsvVerificationResult {
  verified: boolean;
  sessionId?: string;
  uid?: string;
  eventId?: string;
  reason?: string;
}

export interface AdsHandlerDeps {
  verifyAuth?: (authHeader: string | undefined) => Promise<VerifiedBearerAuth | null>;
  createDb?: (idToken: string) => DbAdapter;
  isAdminConfigured?: () => boolean;
  nowFn?: () => number;
  env?: Record<string, string | undefined>;
  readStaticAdsTxt?: () => string | null;
  /**
   * Cryptographic server-side verification hook.
   * Remains undefined in production for GPT Web (which lacks cryptographic SSV signatures),
   * causing rewardable ad session creation and completion verification to fail closed.
   */
  ssvVerifier?: (params: {
    method: string;
    body: Record<string, unknown>;
    query: Record<string, string>;
  }) => Promise<SsvVerificationResult>;
}

const ADS_TXT_CERT_AUTHORITY_ID = 'f08c47fec0942fa0';

class AdsError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(code: string, message: string, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export interface ParsedPublisherInfo {
  adsenseClient: string;
  adsTxtPublisherId: string;
}

export function parseAdSensePublisherId(rawValue: unknown): ParsedPublisherInfo | null {
  const raw = String(rawValue ?? '').trim();
  if (!raw) return null;
  if (/^ca-pub-\d{10,20}$/.test(raw)) {
    return {
      adsenseClient: raw,
      adsTxtPublisherId: raw.slice(3),
    };
  }
  if (/^pub-\d{10,20}$/.test(raw)) {
    return {
      adsenseClient: `ca-${raw}`,
      adsTxtPublisherId: raw,
    };
  }
  return null;
}

export function parseGamAdUnitPath(rawValue: unknown): string | null {
  const raw = String(rawValue ?? '').trim();
  if (!raw) return null;
  if (/^\/\d{4,16}\/[A-Za-z0-9_./-]{1,120}$/.test(raw)) {
    return raw;
  }
  return null;
}

export interface AdsConfigStatusSnapshot {
  adsenseConfigured: boolean;
  adsTxtConfigured: boolean;
  gamConfigured: boolean;
  adminConfigured: boolean;
  rewardVerificationOperational: boolean;
  adsReadyToServe: boolean;
  verificationUnavailableReason: string;
  recommendedAlternative: string;
  freePlanOnly: true;
  dailyLimit: number;
  timezone: string;
  serverNowMs: number;
  karachiDayKey: string;
  nextResetAtMs: number;
  msUntilReset: number;
  contactEmailConfigured: boolean;
}

function readDefaultStaticAdsTxt(): string | null {
  const candidates = [
    path.resolve(process.cwd(), 'public/ads.txt'),
    path.resolve(process.cwd(), 'dist/ads.txt'),
  ];
  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath)) {
        return fs.readFileSync(filePath, 'utf8');
      }
    } catch {
      // Ignore read errors and fall through
    }
  }
  return null;
}

function getEffectiveAdsTxtLines(deps?: AdsHandlerDeps): string[] {
  const env = deps?.env || process.env;
  const rawStatic = deps?.readStaticAdsTxt ? deps.readStaticAdsTxt() : readDefaultStaticAdsTxt();
  const lines: string[] = [];
  const seenKeys = new Set<string>();

  const pushUniqueLine = (rawLine: string) => {
    const trimmed = rawLine.trim();
    if (!trimmed) return;
    if (trimmed.startsWith('#')) {
      lines.push(trimmed);
      return;
    }
    const parts = trimmed.split(',').map((p) => p.trim());
    const key =
      parts.length >= 3
        ? `${parts[0].toLowerCase()},${parts[1].toLowerCase()},${parts[2].toUpperCase()}`
        : trimmed.toLowerCase();
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    lines.push(parts.length >= 3 ? parts.join(', ') : trimmed);
  };

  if (rawStatic) {
    for (const rawLine of rawStatic.split(/\r?\n/)) {
      pushUniqueLine(rawLine);
    }
  }

  const pub = parseAdSensePublisherId(
    env.ADSENSE_PUBLISHER_ID || env.VITE_GOOGLE_ADSENSE_CLIENT,
  );
  if (pub) {
    pushUniqueLine(`google.com, ${pub.adsTxtPublisherId}, DIRECT, ${ADS_TXT_CERT_AUTHORITY_ID}`);
  }

  return lines;
}

function hasValidAdsTxtPublisherRecord(lines: string[]): boolean {
  return lines.some((line) => /^google\.com,\s*pub-\d{10,20},\s*(DIRECT|RESELLER)/i.test(line));
}

export function getAdsConfigStatus(deps?: AdsHandlerDeps, nowMsOverride?: number): AdsConfigStatusSnapshot {
  const env = deps?.env || process.env;
  const nowMs = Math.floor(nowMsOverride ?? (deps?.nowFn || Date.now)());
  const karachiDayKey = getKarachiDayKey(nowMs);
  const nextResetAtMs = getNextKarachiMidnightMs(nowMs);
  const msUntilReset = Math.max(0, nextResetAtMs - nowMs);

  const pub = parseAdSensePublisherId(
    env.ADSENSE_PUBLISHER_ID || env.VITE_GOOGLE_ADSENSE_CLIENT,
  );
  const adsTxtLines = getEffectiveAdsTxtLines(deps);
  const hasAdsTxtRecord = hasValidAdsTxtPublisherRecord(adsTxtLines);
  const gamPath = parseGamAdUnitPath(env.VITE_GAM_AD_UNIT_PATH || env.GAM_AD_UNIT_PATH);
  const contactEmail = String(
    env.ADS_CONTACT_EMAIL || env.VITE_ADS_CONTACT_EMAIL || 'itxmuhammad2022@gmail.com',
  ).trim();
  const adminConfigured = deps?.isAdminConfigured
    ? deps.isAdminConfigured()
    : isServiceAccountConfigured();
  const rewardVerificationOperational = Boolean(deps?.ssvVerifier);

  return {
    adsenseConfigured: Boolean(pub || hasAdsTxtRecord),
    adsTxtConfigured: Boolean(pub || hasAdsTxtRecord),
    gamConfigured: Boolean(gamPath),
    adminConfigured,
    rewardVerificationOperational,
    adsReadyToServe: Boolean((pub || hasAdsTxtRecord) && gamPath && rewardVerificationOperational),
    verificationUnavailableReason:
      'Google Publisher Tag (GPT) Web emits only client-side RewardedSlotGrantedEvent callbacks and does not provide cryptographic Server-Side Verification (SSV) signatures. To prevent client spoofing, server reward verification and ad credit issuance remain disabled (fail-closed) until a server-verifiable ad verification integration is active.',
    recommendedAlternative:
      'Minimum viable alternative: integrate Google Mobile Ads SDK SSV with ECDSA key verification inside a native Android wrapper (TWA/Play Store), or use a web rewarded-ad network that signs server-to-server (S2S) completion webhooks.',
    freePlanOnly: true,
    dailyLimit: DAILY_AD_LIMIT,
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

function sendPlainText(
  res: ApiResponse,
  statusCode: number,
  text: string,
  cacheControl = 'public, max-age=300',
  headOnly = false,
): void {
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', cacheControl);
  const statusFn = res.status;
  const sendFn = res.send;
  if (typeof statusFn === 'function' && typeof sendFn === 'function') {
    const chained = statusFn.call(res, statusCode);
    if (typeof chained?.send === 'function') {
      chained.send(headOnly ? '' : text);
      return;
    }
  }
  res.statusCode = statusCode;
  res.end(headOnly ? '' : text);
}

function handleAdsFailure(res: ApiResponse, err: unknown, fallbackCode: string): void {
  if (err instanceof AdsError) {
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
    sendJson(res, 403, {
      ok: false,
      code: 'FIRESTORE_PERMISSION_DENIED',
      error: 'Firestore security rules blocked access to ads progress. Deploy the latest firestore.rules to Firebase project pakora-tab.',
    });
    return;
  }
  if (isFirebaseAdminCredentialError(err)) {
    sendJson(res, 503, {
      ok: false,
      code: 'ADMIN_NOT_CONFIGURED',
      error: 'Firebase Admin SDK credentials are missing or invalid on the server.',
    });
    return;
  }
  console.error('[ads]', fallbackCode, err);
  sendJson(res, 500, { ok: false, code: 'ADS_SERVER_ERROR', error: 'Failed to process ads request.' });
}

// ==================== PUBLIC: /ads.txt & /api/ads/ads-txt ====================

export async function handleAdsTxt(
  req: ApiRequest,
  res: ApiResponse,
  deps?: AdsHandlerDeps,
): Promise<void> {
  const method = String(req.method || 'GET').toUpperCase();
  if (method === 'OPTIONS') {
    const corsAllowed = applyCorsHeaders(req, res);
    sendEmpty(res, corsAllowed ? 204 : 403);
    return;
  }
  if (method !== 'GET' && method !== 'HEAD') {
    sendPlainText(res, 405, 'Method not allowed\n', 'no-store');
    return;
  }

  const lines = getEffectiveAdsTxtLines(deps);
  if (lines.length === 0) {
    sendPlainText(
      res,
      404,
      '# ads.txt is not active yet: AdSense Publisher ID (ADSENSE_PUBLISHER_ID / VITE_GOOGLE_ADSENSE_CLIENT) has not been configured.\n',
      'no-store, no-cache, must-revalidate, max-age=0',
      method === 'HEAD',
    );
    return;
  }

  sendPlainText(res, 200, `${lines.join('\n')}\n`, 'public, max-age=300', method === 'HEAD');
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

  const status = getAdsConfigStatus(deps);
  sendJson(res, 200, {
    ok: true,
    ...status,
  });
}

// ==================== AUTHED: /api/ads/progress ====================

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

  const verifyAuth = deps?.verifyAuth || verifyBearerAuth;
  const auth = await verifyAuth(req.headers.authorization);
  if (!auth?.uid) {
    sendJson(res, 401, { ok: false, code: 'UNAUTHENTICATED', error: 'Authentication required.' });
    return;
  }

  const nowMs = Math.floor((deps?.nowFn || Date.now)());
  const status = getAdsConfigStatus(deps, nowMs);
  const createDb = deps?.createDb || getServerFirestoreAdapter;
  const db = createDb(auth.idToken);

  try {
    const [progressSnap, dailySnap, ...claimSnaps] = await Promise.all([
      db.getDoc(`players/${auth.uid}/private/adProgress`),
      db.getDoc(`players/${auth.uid}/adDaily/${status.karachiDayKey}`),
      ...AD_MILESTONES.map((m) => db.getDoc(`players/${auth.uid}/adClaims/${m.id}`)),
    ]);

    const cumulativeVerifiedAds = progressSnap.exists
      ? capNum(progressSnap.data?.cumulativeVerifiedAds, 1_000_000_000)
      : 0;
    const todayVerifiedAds = dailySnap.exists
      ? Math.min(DAILY_AD_LIMIT, capNum(dailySnap.data?.verifiedCount, DAILY_AD_LIMIT))
      : 0;
    const remainingToday = Math.max(0, DAILY_AD_LIMIT - todayVerifiedAds);

    const claims: Record<
      AdMilestoneId,
      { claimed: boolean; choice?: string | null; claimedAt?: unknown }
    > = {
      buddy_5: { claimed: false },
      diamonds_8: { claimed: false },
      weekly_sub_15: { claimed: false },
    };

    AD_MILESTONES.forEach((m, idx) => {
      const snap = claimSnaps[idx];
      if (snap?.exists && snap.data) {
        claims[m.id] = {
          claimed: true,
          choice: typeof snap.data.choice === 'string' ? snap.data.choice : null,
          claimedAt: snap.data.claimedAt || null,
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
    handleAdsFailure(res, err, 'AD_PROGRESS_READ_FAILED');
  }
}

// ==================== AUTHED: /api/ads/create-session (FAIL-CLOSED) ====================

export async function handleCreateAdSession(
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

  const verifyAuth = deps?.verifyAuth || verifyBearerAuth;
  const auth = await verifyAuth(req.headers.authorization);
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
      error: 'Firebase Admin SDK service account is not configured on the server; authoritative ad sessions cannot be created.',
    });
    return;
  }

  try {
    await readJsonBody(req);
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
    const dailySnap = await db.getDoc(`players/${auth.uid}/adDaily/${status.karachiDayKey}`);
    const todayVerifiedAds = dailySnap.exists
      ? Math.min(DAILY_AD_LIMIT, capNum(dailySnap.data?.verifiedCount, DAILY_AD_LIMIT))
      : 0;

    if (todayVerifiedAds >= DAILY_AD_LIMIT) {
      sendJson(res, 429, {
        ok: false,
        code: 'DAILY_AD_LIMIT_REACHED',
        error: `Daily rewarded advertisement limit (${DAILY_AD_LIMIT}/${DAILY_AD_LIMIT}) reached. Resets at 00:00 Asia/Karachi.`,
        karachiDayKey: status.karachiDayKey,
        nextResetAtMs: status.nextResetAtMs,
        msUntilReset: status.msUntilReset,
      });
      return;
    }

    // Strict fail-closed verification gate: do not create rewardable sessions when SSV is unavailable.
    if (!deps?.ssvVerifier) {
      sendJson(res, 503, {
        ok: false,
        code: 'VERIFICATION_UNAVAILABLE',
        error: status.verificationUnavailableReason,
        recommendedAlternative: status.recommendedAlternative,
      });
      return;
    }

    const sessionId = `ads_${crypto.randomBytes(12).toString('hex')}`;
    const expiresAtMs = nowMs + 5 * 60_000;
    await db.setDoc(
      `players/${auth.uid}/adSessions/${sessionId}`,
      {
        sessionId,
        uid: auth.uid,
        dayKey: status.karachiDayKey,
        status: 'pending',
        createdAtMs: nowMs,
        expiresAtMs,
        createdAt: new Date(nowMs),
      },
      { requireMissing: true, serverTimestampFields: ['createdAt'] },
    );

    sendJson(res, 200, {
      ok: true,
      sessionId,
      dayKey: status.karachiDayKey,
      expiresAtMs,
      todayVerifiedAds,
      dailyLimit: DAILY_AD_LIMIT,
    });
  } catch (err) {
    handleAdsFailure(res, err, 'AD_SESSION_CREATE_FAILED');
  }
}

// ==================== VERIFICATION / SSV CALLBACK (FAIL-CLOSED) ====================

export async function handleVerifyAdCallback(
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
  if (req.method !== 'POST' && req.method !== 'GET') {
    sendJson(res, 405, { ok: false, code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed.' });
    return;
  }

  const nowMs = Math.floor((deps?.nowFn || Date.now)());
  const status = getAdsConfigStatus(deps, nowMs);

  let body: Record<string, unknown> = {};
  if (req.method === 'POST') {
    try {
      body = await readJsonBody(req);
    } catch {
      sendJson(res, 400, { ok: false, code: 'INVALID_BODY', error: 'Invalid JSON payload.' });
      return;
    }
  }

  // Always fail closed if no real cryptographic SSV verifier is configured.
  if (!deps?.ssvVerifier) {
    sendJson(res, 503, {
      ok: false,
      code: 'VERIFICATION_UNAVAILABLE',
      error: status.verificationUnavailableReason,
      recommendedAlternative: status.recommendedAlternative,
    });
    return;
  }

  if (!status.adminConfigured) {
    sendJson(res, 503, {
      ok: false,
      code: 'ADMIN_NOT_CONFIGURED',
      error: 'Firebase Admin SDK service account is not configured.',
    });
    return;
  }

  const queryObj: Record<string, string> = {};
  for (const key of ['sessionId', 'uid', 'transaction_id', 'signature', 'key_id', 'custom_data']) {
    const val = getQueryParam(req, key);
    if (val) queryObj[key] = val;
  }

  try {
    const ssv = await deps.ssvVerifier({
      method: req.method || 'GET',
      body,
      query: queryObj,
    });
    if (!ssv.verified || !ssv.uid || !ssv.sessionId || !ssv.eventId) {
      sendJson(res, 403, {
        ok: false,
        code: 'SSV_SIGNATURE_INVALID',
        error: ssv.reason || 'Cryptographic SSV verification failed.',
      });
      return;
    }

    const uid = sanitizeDocId(ssv.uid, 128);
    const sessionId = sanitizeDocId(ssv.sessionId, 96);
    const eventId = sanitizeDocId(ssv.eventId, 128);
    if (!uid || !sessionId || !eventId) {
      throw new AdsError('INVALID_SSV_PARAMS', 'Invalid verified callback identifiers.', 400);
    }

    const createDb = deps.createDb || getServerFirestoreAdapter;
    const db = createDb('');

    const out = await db.runTransaction(async (tx) => {
      const [eventSnap, sessionSnap, progressSnap, dailySnap] = await Promise.all([
        tx.get(`players/${uid}/adEvents/${eventId}`),
        tx.get(`players/${uid}/adSessions/${sessionId}`),
        tx.get(`players/${uid}/private/adProgress`),
        tx.get(`players/${uid}/adDaily/${status.karachiDayKey}`),
      ]);

      if (eventSnap.exists) {
        return {
          ok: true,
          duplicateEvent: true,
          cumulativeVerifiedAds: progressSnap.exists
            ? capNum(progressSnap.data?.cumulativeVerifiedAds, 1_000_000_000)
            : 0,
          todayVerifiedAds: dailySnap.exists
            ? Math.min(DAILY_AD_LIMIT, capNum(dailySnap.data?.verifiedCount, DAILY_AD_LIMIT))
            : 0,
        };
      }

      if (!sessionSnap.exists || !sessionSnap.data) {
        throw new AdsError('AD_SESSION_NOT_FOUND', 'Ad session does not exist.', 404);
      }
      if (sessionSnap.data.uid !== uid) {
        throw new AdsError('AD_SESSION_UID_MISMATCH', 'Session ownership mismatch.', 403);
      }
      if (sessionSnap.data.status !== 'pending') {
        throw new AdsError('AD_SESSION_ALREADY_CONSUMED', 'Ad session already completed or expired.', 409);
      }
      const expiresAtMs = Number(sessionSnap.data.expiresAtMs || 0);
      if (expiresAtMs > 0 && nowMs > expiresAtMs) {
        throw new AdsError('AD_SESSION_EXPIRED', 'Ad session expired before verification.', 410);
      }

      const prevToday = dailySnap.exists
        ? capNum(dailySnap.data?.verifiedCount, DAILY_AD_LIMIT)
        : 0;
      if (prevToday >= DAILY_AD_LIMIT) {
        throw new AdsError(
          'DAILY_AD_LIMIT_REACHED',
          `Daily rewarded advertisement limit (${DAILY_AD_LIMIT}/${DAILY_AD_LIMIT}) reached.`,
          429,
        );
      }

      const prevCumulative = progressSnap.exists
        ? capNum(progressSnap.data?.cumulativeVerifiedAds, 1_000_000_000)
        : 0;
      const nextCumulative = prevCumulative + 1;
      const nextToday = prevToday + 1;

      tx.set(
        `players/${uid}/adEvents/${eventId}`,
        {
          eventId,
          uid,
          sessionId,
          dayKey: status.karachiDayKey,
          verifiedAtMs: nowMs,
          verifiedAt: new Date(nowMs),
        },
        { requireMissing: true, serverTimestampFields: ['verifiedAt'] },
      );

      tx.update(`players/${uid}/adSessions/${sessionId}`, {
        status: 'verified',
        verifiedEventId: eventId,
        verifiedAtMs: nowMs,
      });

      tx.set(
        `players/${uid}/adDaily/${status.karachiDayKey}`,
        {
          uid,
          dayKey: status.karachiDayKey,
          verifiedCount: nextToday,
          updatedAtMs: nowMs,
          updatedAt: new Date(nowMs),
        },
        { serverTimestampFields: ['updatedAt'] },
      );

      tx.set(
        `players/${uid}/private/adProgress`,
        {
          uid,
          cumulativeVerifiedAds: nextCumulative,
          lastVerifiedDay: status.karachiDayKey,
          lastVerifiedAtMs: nowMs,
          updatedAt: new Date(nowMs),
        },
        { serverTimestampFields: ['updatedAt'] },
      );

      return {
        ok: true,
        cumulativeVerifiedAds: nextCumulative,
        todayVerifiedAds: nextToday,
        remainingToday: Math.max(0, DAILY_AD_LIMIT - nextToday),
      };
    });

    sendJson(res, 200, out);
  } catch (err) {
    handleAdsFailure(res, err, 'AD_VERIFICATION_FAILED');
  }
}

// ==================== AUTHED: /api/ads/claim-milestone ====================

async function checkAdClaimIdempotentReplay(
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

  const verifyAuth = deps?.verifyAuth || verifyBearerAuth;
  const auth = await verifyAuth(req.headers.authorization);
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

  try {
    const milestoneIdRaw = String(body.milestoneId ?? '').trim();
    if (!isValidAdMilestoneId(milestoneIdRaw)) {
      throw new AdsError('INVALID_AD_MILESTONE', 'Unknown ad milestone ID.', 400);
    }
    const choiceRaw = body.choice;
    if (milestoneIdRaw === 'weekly_sub_15' && !isValidAdWeeklyChoice(choiceRaw)) {
      throw new AdsError(
        'INVALID_WEEKLY_SUB_CHOICE',
        'Choose either Ultimate Plan (monthly) or Weekly Mega Queue (q_7d).',
        400,
      );
    }

    const txId = sanitizeOptionalTxId(body.txId);
    const sid = sanitizeSid(body.sid);
    const createDb = deps?.createDb || getServerFirestoreAdapter;
    const db = createDb(auth.idToken);

    const out = await db.runTransaction(async (tx) => {
      const replay = await checkAdClaimIdempotentReplay(tx, auth.uid, txId);
      if (replay) return replay;

      const [saveSnap, walletSnap, playerSnap, progressSnap, claimSnap, restrictionSnap] = await Promise.all([
        tx.get(`saves/${auth.uid}`),
        tx.get(`players/${auth.uid}/private/wallet`),
        tx.get(`players/${auth.uid}`),
        tx.get(`players/${auth.uid}/private/adProgress`),
        tx.get(`players/${auth.uid}/adClaims/${milestoneIdRaw}`),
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

      const cumulativeVerifiedAds = progressSnap.exists
        ? capNum(progressSnap.data?.cumulativeVerifiedAds, 1_000_000_000)
        : 0;

      if (claimSnap.exists) {
        throw new AdsError('AD_MILESTONE_ALREADY_CLAIMED', 'This ad milestone has already been claimed.', 409);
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

      tx.set(
        `players/${auth.uid}/adClaims/${milestoneIdRaw}`,
        {
          uid: auth.uid,
          milestoneId: milestoneIdRaw,
          requiredAds: AD_MILESTONES.find((m) => m.id === milestoneIdRaw)?.requiredAds || 0,
          cumulativeAtClaim: cumulativeVerifiedAds,
          choice: rewardRes.subscriptionGranted?.choice || null,
          buddyCoinsAdded: rewardRes.buddyCoinsAdded,
          diamondsAdded: rewardRes.diamondsAdded,
          subscriptionExp: rewardRes.subscriptionGranted?.exp || null,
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
      };
    });

    sendJson(res, 200, out);
  } catch (err) {
    handleAdsFailure(res, err, 'AD_MILESTONE_CLAIM_FAILED');
  }
}
