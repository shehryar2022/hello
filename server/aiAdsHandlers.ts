import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import {
  getKarachiDayKey,
  getNextKarachiMidnightMs,
} from '../src/game/ads.js';
import {
  AI_AD_MAX_DURATION_SEC,
  AI_AD_MIN_DURATION_SEC,
  AI_AD_RESTRICTION_DURATION_MS,
  AI_AD_STRIKE_THRESHOLD,
  AI_AD_STRIKE_WINDOW_MS,
  GLOBAL_AI_AD_DAILY_LIMIT,
  PLAYER_AI_AD_DAILY_LIMIT,
  computeMinWatchSeconds,
  computeReservationTtlMs,
  isValidAiAdTheme,
  isValidAiAdVideoId,
  isValidThumbnailAssetUrl,
  isValidVideoAssetUrl,
  isVideoReadyForPublishing,
  validatePlaybackProgressAdvance,
  type AiAdActiveSessionInfo,
  type AiAdBrowserCheckProof,
  type AiAdGlobalInventory,
  type AiAdRestrictionInfo,
  type AiAdSystemStatePayload,
  type AiAdVideoMeta,
} from '../src/game/aiAds.js';
import { getVerifiedBuiltInPromoVideos } from './cetyPromoCatalog.js';
import {
  getAdminConfigDiagnostic,
  isFirebaseAdminCredentialError,
  isFirestoreAuthTokenError,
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
  readJsonBody,
  sendEmpty,
  sendJson,
  type ApiRequest,
  type ApiResponse,
} from './httpHelpers.js';

const DEFAULT_ADMIN_EMAILS = [
  'syedmuhammad2027@gmail.com',
  'itxmuhammad2022@gmail.com',
];

const MAX_VIDEO_FILE_BYTES = 250 * 1024 * 1024;
const MIN_VIDEO_FILE_BYTES = 1024;
const MIN_THUMBNAIL_BYTES = 100;

export interface AiAdsHandlerDeps {
  verifyAuth?: (authHeader: string | undefined) => Promise<VerifiedBearerAuth | null>;
  createDb?: (idToken: string) => DbAdapter;
  isAdminConfigured?: () => boolean;
  nowFn?: () => number;
  env?: Record<string, string | undefined>;
  fetchFn?: typeof fetch;
  publicDir?: string;
  includeBuiltInCatalog?: boolean;
}

interface ReservationRecord {
  uid: string;
  videoId: string;
  reservedAtMs: number;
  expiresAtMs: number;
}

interface TxRejection {
  __rejected: true;
  status: number;
  code: string;
  error: string;
  extra?: Record<string, unknown>;
}

function isTxRejection(val: unknown): val is TxRejection {
  return Boolean(val && typeof val === 'object' && (val as { __rejected?: boolean }).__rejected === true);
}

function sanitizeDocId(raw: unknown, maxLen = 96): string {
  return String(raw ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, maxLen);
}

function capInt(raw: unknown, max = 1_000_000_000): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(max, Math.floor(n)));
}

function capFloat(raw: unknown, max = 10_000): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(max, Math.round(n * 100) / 100));
}

function sanitizeText(raw: unknown, maxLen: number): string {
  return String(raw ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function normalizeReservationsMap(
  raw: unknown,
  nowMs: number,
): Record<string, ReservationRecord> {
  const out: Record<string, ReservationRecord> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [sid, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!sid || !val || typeof val !== 'object') continue;
    const rec = val as Record<string, unknown>;
    const uid = sanitizeDocId(rec.uid, 128);
    const videoId = sanitizeDocId(rec.videoId, 64);
    const reservedAtMs = capInt(rec.reservedAtMs, 1e14);
    const expiresAtMs = capInt(rec.expiresAtMs, 1e14);
    if (!uid || !videoId || expiresAtMs <= nowMs) continue;
    out[sid] = { uid, videoId, reservedAtMs, expiresAtMs };
  }
  return out;
}

function buildGlobalInventory(
  dayKey: string,
  globalSnap: DbDocSnapshot,
  nowMs: number,
): {
  inventory: AiAdGlobalInventory;
  completedCount: number;
  reservations: Record<string, ReservationRecord>;
} {
  const data = globalSnap.exists && globalSnap.data ? globalSnap.data : {};
  const completedCount = Math.min(
    GLOBAL_AI_AD_DAILY_LIMIT,
    capInt(data.completedCount, GLOBAL_AI_AD_DAILY_LIMIT),
  );
  const reservations = normalizeReservationsMap(data.reservations, nowMs);
  const activeReservedCount = Object.keys(reservations).length;
  const remainingSlots = Math.max(0, GLOBAL_AI_AD_DAILY_LIMIT - completedCount - activeReservedCount);

  return {
    inventory: {
      dayKey,
      totalSlots: GLOBAL_AI_AD_DAILY_LIMIT,
      completedCount,
      activeReservedCount,
      remainingSlots,
      exhausted: remainingSlots <= 0,
    },
    completedCount,
    reservations,
  };
}

function parseRestrictionSnapshot(
  snap: DbDocSnapshot,
  abuseSnap: DbDocSnapshot | undefined,
  nowMs: number,
): AiAdRestrictionInfo {
  const abuseData = abuseSnap?.exists && abuseSnap.data ? abuseSnap.data : {};
  const rawStrikes = Array.isArray(abuseData.strikes) ? abuseData.strikes : [];
  const activeStrikes = rawStrikes.filter(
    (s) => s && typeof s === 'object' && nowMs - Number((s as { ts?: number }).ts || 0) <= AI_AD_STRIKE_WINDOW_MS,
  ).length;

  if (!snap.exists || !snap.data) {
    return {
      restricted: false,
      reason: '',
      restrictedAtMs: 0,
      restrictedUntilMs: 0,
      remainingMs: 0,
      strikeCount: activeStrikes,
    };
  }
  const d = snap.data;
  const active = Boolean(d.active);
  const restrictedUntilMs = capInt(d.restrictedUntilMs, 1e14);
  const restrictedAtMs = capInt(d.restrictedAtMs, 1e14);
  const remainingMs = active && restrictedUntilMs > nowMs ? restrictedUntilMs - nowMs : 0;
  const stillRestricted = remainingMs > 0;

  return {
    restricted: stillRestricted,
    reason: stillRestricted ? String(d.reason || 'Repeated invalid or automated ad verification attempts detected.') : '',
    restrictedAtMs: stillRestricted ? restrictedAtMs : 0,
    restrictedUntilMs: stillRestricted ? restrictedUntilMs : 0,
    remainingMs,
    strikeCount: stillRestricted ? capInt(d.strikeCount, 999) : activeStrikes,
    ...(typeof d.appealSubmittedAtMs === 'number' && d.appealSubmittedAtMs > 0
      ? { appealSubmittedAtMs: d.appealSubmittedAtMs }
      : {}),
    ...(typeof d.appealMessage === 'string' && d.appealMessage
      ? { appealMessage: d.appealMessage }
      : {}),
  };
}

function recordAbuseStrikeInTx(params: {
  tx: DbTx;
  uid: string;
  abuseSnap: DbDocSnapshot;
  restrictionSnap: DbDocSnapshot;
  code: string;
  detail: string;
  nowMs: number;
}): { restriction: AiAdRestrictionInfo; triggeredRestriction: boolean } {
  const { tx, uid, abuseSnap, restrictionSnap, code, detail, nowMs } = params;
  const prevData = abuseSnap.exists && abuseSnap.data ? abuseSnap.data : {};
  const prevStrikes = Array.isArray(prevData.strikes) ? prevData.strikes : [];
  const recentStrikes = prevStrikes
    .filter((entry): entry is { ts: number; code: string; detail: string } => {
      if (!entry || typeof entry !== 'object') return false;
      const ts = Number((entry as { ts?: number }).ts || 0);
      return Number.isFinite(ts) && ts > 0 && nowMs - ts <= AI_AD_STRIKE_WINDOW_MS;
    })
    .slice(-9);

  const nextStrikes = [
    ...recentStrikes,
    { ts: nowMs, code: sanitizeDocId(code, 48), detail: sanitizeText(detail, 140) },
  ];

  tx.set(`players/${uid}/private/aiAdAbuse`, {
    uid,
    strikes: nextStrikes,
    lastStrikeAtMs: nowMs,
    updatedAtMs: nowMs,
  });

  if (nextStrikes.length >= AI_AD_STRIKE_THRESHOLD) {
    const restrictedUntilMs = nowMs + AI_AD_RESTRICTION_DURATION_MS;
    const reason =
      'Multiple deliberate ad verification tampering or automated completion attempts were detected.';
    const prevAppealAt = restrictionSnap.data?.appealSubmittedAtMs;
    const prevAppealMsg = restrictionSnap.data?.appealMessage;
    tx.set(`players/${uid}/private/aiAdRestriction`, {
      uid,
      active: true,
      reason,
      triggerCode: sanitizeDocId(code, 48),
      restrictedAtMs: nowMs,
      restrictedUntilMs,
      strikeCount: nextStrikes.length,
      ...(typeof prevAppealAt === 'number' && prevAppealAt >= nowMs - AI_AD_RESTRICTION_DURATION_MS
        ? { appealSubmittedAtMs: prevAppealAt, appealMessage: String(prevAppealMsg || '') }
        : {}),
      updatedAtMs: nowMs,
    });
    return {
      triggeredRestriction: true,
      restriction: {
        restricted: true,
        reason,
        restrictedAtMs: nowMs,
        restrictedUntilMs,
        remainingMs: AI_AD_RESTRICTION_DURATION_MS,
        strikeCount: nextStrikes.length,
      },
    };
  }

  return {
    triggeredRestriction: false,
    restriction: {
      restricted: false,
      reason: '',
      restrictedAtMs: 0,
      restrictedUntilMs: 0,
      remainingMs: 0,
      strikeCount: nextStrikes.length,
    },
  };
}

function clearExpiredRestrictionIfNeeded(
  tx: DbTx,
  uid: string,
  restrictionSnap: DbDocSnapshot,
  nowMs: number,
): void {
  if (!restrictionSnap.exists || !restrictionSnap.data) return;
  const active = Boolean(restrictionSnap.data.active);
  const untilMs = capInt(restrictionSnap.data.restrictedUntilMs, 1e14);
  if (active && untilMs > 0 && nowMs >= untilMs) {
    tx.set(`players/${uid}/private/aiAdRestriction`, {
      uid,
      active: false,
      reason: '',
      restrictedAtMs: 0,
      restrictedUntilMs: 0,
      strikeCount: 0,
      clearedAtMs: nowMs,
      updatedAtMs: nowMs,
    });
  }
}

function hydrateVideoDoc(id: string, raw: Record<string, unknown>): AiAdVideoMeta | null {
  if (!isValidAiAdVideoId(id)) return null;
  const theme = isValidAiAdTheme(raw.theme) ? raw.theme : 'smart_cities';
  const validationStatusRaw = String(raw.validationStatus || 'untested');
  const validationStatus =
    validationStatusRaw === 'server_checked' ||
    validationStatusRaw === 'validated' ||
    validationStatusRaw === 'failed'
      ? validationStatusRaw
      : 'untested';

  return {
    id,
    title: sanitizeText(raw.title || 'Untitled Video', 90),
    description: sanitizeText(raw.description || '', 280),
    theme,
    videoUrl: sanitizeText(raw.videoUrl || '', 1024),
    thumbnailUrl: sanitizeText(raw.thumbnailUrl || '', 1024),
    durationSec: capInt(raw.durationSec, AI_AD_MAX_DURATION_SEC),
    format: sanitizeText(raw.format || 'video/mp4', 48),
    codec: sanitizeText(raw.codec || 'H.264 / AAC', 64),
    resolution: sanitizeText(raw.resolution || '', 32),
    fileSizeBytes: capInt(raw.fileSizeBytes, 1e10),
    validationStatus,
    validationErrors: Array.isArray(raw.validationErrors)
      ? raw.validationErrors.map((e) => sanitizeText(e, 180)).filter(Boolean).slice(0, 12)
      : [],
    serverCheckedAtMs: capInt(raw.serverCheckedAtMs, 1e14),
    playbackTestedAtMs: capInt(raw.playbackTestedAtMs, 1e14),
    published: Boolean(raw.published),
    createdAtMs: capInt(raw.createdAtMs, 1e14),
    updatedAtMs: capInt(raw.updatedAtMs, 1e14),
  };
}

function buildAdminEmailSet(env: Record<string, string | undefined>): Set<string> {
  const out = new Set<string>(DEFAULT_ADMIN_EMAILS);
  const raw = String(env.AI_ADS_ADMIN_EMAILS || '').trim();
  if (raw) {
    for (const part of raw.split(',')) {
      const clean = part.trim().toLowerCase();
      if (clean) out.add(clean);
    }
  }
  return out;
}

function buildAdminUidSet(env: Record<string, string | undefined>): Set<string> {
  const out = new Set<string>();
  const raw = String(env.AI_ADS_ADMIN_UIDS || '').trim();
  if (raw) {
    for (const part of raw.split(',')) {
      const clean = part.trim();
      if (clean) out.add(clean);
    }
  }
  return out;
}

async function isVerifiedAdmin(
  auth: VerifiedBearerAuth | null,
  db: DbAdapter | null,
  env: Record<string, string | undefined>,
  adminConfigured: boolean,
): Promise<boolean> {
  if (!auth?.uid) return false;
  const uidSet = buildAdminUidSet(env);
  if (uidSet.has(auth.uid)) return true;

  const email = String(auth.email || '').trim().toLowerCase();
  const emailVerified = auth.emailVerified === true;
  if (email && emailVerified && buildAdminEmailSet(env).has(email)) {
    return true;
  }

  if (adminConfigured && db) {
    try {
      const adminDoc = await db.getDoc(`admins/${auth.uid}`);
      if (adminDoc.exists && adminDoc.data?.enabled === true) {
        return true;
      }
    } catch {
      // Ignore permission or lookup error
    }
  }
  return false;
}

function isPrivateIpAddress(ip: string): boolean {
  if (!ip) return true;
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map((p) => Number(p));
    if (parts.length !== 4) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const norm = ip.toLowerCase();
    if (norm === '::' || norm === '::1') return true;
    if (norm.startsWith('fc') || norm.startsWith('fd') || norm.startsWith('fe80')) return true;
    if (norm.startsWith('::ffff:')) {
      return isPrivateIpAddress(norm.slice('::ffff:'.length));
    }
    return false;
  }
  return true;
}

async function assertSafeRemoteUrl(rawUrl: string, skipDns: boolean): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:') {
    throw new Error('Only HTTPS URLs are permitted.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Embedded URL credentials are not allowed.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new Error('Private or local hostnames are blocked.');
  }
  if (net.isIP(host) && isPrivateIpAddress(host)) {
    throw new Error('Private IP addresses are blocked.');
  }
  if (!skipDns && !net.isIP(host)) {
    const resolved = await dns.lookup(host, { all: true }).catch(() => []);
    if (resolved.length === 0) {
      throw new Error(`Unable to resolve host ${host}.`);
    }
    for (const rec of resolved) {
      if (isPrivateIpAddress(rec.address)) {
        throw new Error(`Host ${host} resolved to a blocked private IP address.`);
      }
    }
  }
  return parsed;
}

function resolveLocalStaticCandidate(relUrl: string, deps?: AiAdsHandlerDeps): string | null {
  const cleanRel = relUrl.split('?')[0].replace(/^\/+/, '');
  if (!cleanRel || cleanRel.includes('..')) return null;
  const moduleRoot = typeof __dirname === 'string' ? path.resolve(__dirname, '..') : null;
  const rawBases = [
    ...(deps?.publicDir ? [deps.publicDir] : []),
    path.resolve(process.cwd(), 'public'),
    path.resolve(process.cwd(), 'dist'),
    ...(moduleRoot ? [path.resolve(moduleRoot, 'public'), path.resolve(moduleRoot, 'dist')] : []),
  ];
  const bases = Array.from(new Set(rawBases.map((b) => path.resolve(b))));
  for (const resolvedBase of bases) {
    const full = path.resolve(resolvedBase, cleanRel);
    if (!full.startsWith(resolvedBase + path.sep)) continue;
    try {
      const stat = fs.statSync(full);
      if (stat.isFile()) return full;
    } catch {
      // Try next candidate base
    }
  }
  return null;
}

function inferMimeFromUrl(rawUrl: string): string {
  const clean = rawUrl.split('?')[0].toLowerCase();
  if (clean.endsWith('.mp4')) return 'video/mp4';
  if (clean.endsWith('.webm')) return 'video/webm';
  if (clean.endsWith('.png')) return 'image/png';
  if (clean.endsWith('.webp')) return 'image/webp';
  if (clean.endsWith('.jpg') || clean.endsWith('.jpeg')) return 'image/jpeg';
  return '';
}

async function fetchUrlMetadataSafe(
  rawUrl: string,
  expectedKind: 'video' | 'image',
  deps?: AiAdsHandlerDeps,
): Promise<{ ok: boolean; errors: string[]; bytes: number; mimeType: string }> {
  const errors: string[] = [];
  const fetchFn = deps?.fetchFn || fetch;
  const skipDns = Boolean(deps?.fetchFn);

  if (rawUrl.startsWith('/')) {
    const localFile = resolveLocalStaticCandidate(rawUrl, deps);
    if (localFile) {
      const stat = fs.statSync(localFile);
      const minBytes = expectedKind === 'video' ? MIN_VIDEO_FILE_BYTES : MIN_THUMBNAIL_BYTES;
      const mimeType = inferMimeFromUrl(rawUrl);
      if (stat.size < minBytes) {
        errors.push(`${expectedKind} file is empty or too small (${stat.size} bytes).`);
      }
      if (expectedKind === 'video' && stat.size > MAX_VIDEO_FILE_BYTES) {
        errors.push(`Video exceeds 250 MB maximum (${stat.size} bytes).`);
      }
      if (!mimeType) {
        errors.push(`Unsupported ${expectedKind} extension.`);
      }
      return { ok: errors.length === 0, errors, bytes: stat.size, mimeType };
    }

    const env = deps?.env || process.env;
    const origin = String(env.APP_PUBLIC_ORIGIN || '').trim() ||
      (env.VERCEL_URL ? `https://${env.VERCEL_URL.trim()}` : '');
    if (!origin) {
      errors.push(
        `Local ${expectedKind} asset "${rawUrl}" was not found under public/ or dist/.`,
      );
      return { ok: false, errors, bytes: 0, mimeType: '' };
    }
    rawUrl = `${origin.replace(/\/+$/, '')}${rawUrl}`;
  }

  let targetUrl: URL;
  try {
    targetUrl = await assertSafeRemoteUrl(rawUrl, skipDns);
  } catch (err) {
    errors.push(err instanceof Error ? err.message : `Invalid ${expectedKind} URL.`);
    return { ok: false, errors, bytes: 0, mimeType: '' };
  }

  let currentUrl = targetUrl.toString();
  let resp: Response | null = null;
  for (let hop = 0; hop <= 2; hop++) {
    let candidate = await fetchFn(currentUrl, {
      method: 'HEAD',
      redirect: 'manual',
    }).catch(() => null);

    if (candidate && candidate.status >= 300 && candidate.status < 400) {
      const loc = candidate.headers.get('location');
      if (!loc) {
        errors.push(`Redirect missing Location header for ${expectedKind} URL.`);
        return { ok: false, errors, bytes: 0, mimeType: '' };
      }
      try {
        const nextUrl = await assertSafeRemoteUrl(new URL(loc, currentUrl).toString(), skipDns);
        currentUrl = nextUrl.toString();
        continue;
      } catch (err) {
        errors.push(err instanceof Error ? err.message : 'Blocked redirect destination.');
        return { ok: false, errors, bytes: 0, mimeType: '' };
      }
    }

    if (!candidate || candidate.status === 405 || candidate.status === 501) {
      candidate = await fetchFn(currentUrl, {
        method: 'GET',
        headers: { Range: 'bytes=0-1023' },
        redirect: 'manual',
      }).catch(() => null);
    }
    resp = candidate;
    break;
  }

  if (!resp) {
    errors.push(`Unable to reach ${expectedKind} URL.`);
    return { ok: false, errors, bytes: 0, mimeType: '' };
  }

  if (resp.status !== 200 && resp.status !== 206) {
    errors.push(`${expectedKind} URL returned HTTP ${resp.status}.`);
    return { ok: false, errors, bytes: 0, mimeType: '' };
  }

  const contentTypeRaw = (resp.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (expectedKind === 'video') {
    if (!contentTypeRaw.startsWith('video/')) {
      errors.push(`Video Content-Type must be video/* (received "${contentTypeRaw || 'none'}").`);
    }
  } else if (!contentTypeRaw.startsWith('image/')) {
    errors.push(`Thumbnail Content-Type must be image/* (received "${contentTypeRaw || 'none'}").`);
  }

  let totalBytes = 0;
  const contentRange = resp.headers.get('content-range') || '';
  const rangeMatch = contentRange.match(/bytes\s+\d+-\d+\/(\d+)/i);
  if (rangeMatch) {
    totalBytes = Number(rangeMatch[1]) || 0;
  } else {
    totalBytes = Number(resp.headers.get('content-length') || '0') || 0;
  }

  const minBytes = expectedKind === 'video' ? MIN_VIDEO_FILE_BYTES : MIN_THUMBNAIL_BYTES;
  if (totalBytes < minBytes) {
    errors.push(`${expectedKind} file size is missing or too small (${totalBytes} bytes).`);
  }
  if (expectedKind === 'video' && totalBytes > MAX_VIDEO_FILE_BYTES) {
    errors.push(`Video exceeds 250 MB maximum (${totalBytes} bytes).`);
  }

  return {
    ok: errors.length === 0,
    errors,
    bytes: totalBytes,
    mimeType: contentTypeRaw || inferMimeFromUrl(rawUrl),
  };
}

function handleAiAdsFailure(
  res: ApiResponse,
  err: unknown,
  fallbackCode: string,
  deps?: AiAdsHandlerDeps,
): void {
  const msg = err instanceof Error ? err.message : fallbackCode;
  const code = (err as { code?: string })?.code || fallbackCode;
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
      error: 'Firestore security rules blocked access. Deploy the latest firestore.rules to pakora-tab.',
    });
    return;
  }
  if (isFirebaseAdminCredentialError(err)) {
    const diag = getAdminConfigDiagnostic();
    sendJson(res, 503, {
      ok: false,
      code: 'ADMIN_NOT_CONFIGURED',
      error: 'Firebase Admin SDK credentials are missing or invalid on the server.',
      adminConfigIssue: diag.issue,
    });
    return;
  }
  console.error('[ai-ads]', fallbackCode, msg, err);
  sendJson(res, 503, {
    ok: false,
    code: String(code),
    error: 'Unable to reach Firestore right now. Please try again shortly.',
  });
}

function computeResetClock(deps?: AiAdsHandlerDeps): {
  nowMs: number;
  dayKey: string;
  nextResetAtMs: number;
  msUntilReset: number;
} {
  const nowMs = Math.floor((deps?.nowFn || Date.now)());
  const dayKey = getKarachiDayKey(nowMs);
  const nextResetAtMs = getNextKarachiMidnightMs(nowMs);
  const msUntilReset = Math.max(0, nextResetAtMs - nowMs);
  return { nowMs, dayKey, nextResetAtMs, msUntilReset };
}

function emptyRestriction(strikeCount = 0): AiAdRestrictionInfo {
  return {
    restricted: false,
    reason: '',
    restrictedAtMs: 0,
    restrictedUntilMs: 0,
    remainingMs: 0,
    strikeCount,
  };
}

async function listAllVideos(db: DbAdapter): Promise<AiAdVideoMeta[]> {
  try {
    const rows = await db.queryCollection('aiAdVideos', {
      orderByField: 'createdAtMs',
      direction: 'DESC',
      limit: 50,
    });
    return rows
      .map((r) => hydrateVideoDoc(r.id, r.data))
      .filter((v): v is AiAdVideoMeta => Boolean(v));
  } catch (err) {
    if (isFirestorePermissionDenied(err)) {
      return [];
    }
    throw err;
  }
}

async function listPublishedVideos(db: DbAdapter): Promise<AiAdVideoMeta[]> {
  try {
    const rows = db.queryPublishedAiVideos
      ? await db.queryPublishedAiVideos(50)
      : await db.queryCollection('aiAdVideos', {
          orderByField: 'createdAtMs',
          direction: 'DESC',
          limit: 50,
        });
    return rows
      .map((r) => hydrateVideoDoc(r.id, r.data))
      .filter((v): v is AiAdVideoMeta => Boolean(v));
  } catch (err) {
    if (isFirestorePermissionDenied(err)) {
      return [];
    }
    const msg = err instanceof Error ? err.message : String(err || '');
    if (/FAILED_PRECONDITION|requires an index/i.test(msg)) {
      return [];
    }
    throw err;
  }
}

async function listVideosSafeForState(db: DbAdapter, adminConfigured: boolean): Promise<AiAdVideoMeta[]> {
  try {
    return adminConfigured ? await listAllVideos(db) : await listPublishedVideos(db);
  } catch (err) {
    console.warn('[ai-ads] Video catalog query fell back to built-in CETY showcases:', err instanceof Error ? err.message : err);
    return [];
  }
}

function mergeBuiltInAndFirestoreVideos(
  firestoreVideos: AiAdVideoMeta[],
  deps: AiAdsHandlerDeps | undefined,
  onlyPublished: boolean,
): AiAdVideoMeta[] {
  const byId = new Map<string, AiAdVideoMeta>();
  for (const v of firestoreVideos) {
    byId.set(v.id, v);
  }

  const ordered: AiAdVideoMeta[] = [];
  const seen = new Set<string>();

  if (deps?.includeBuiltInCatalog !== false) {
    const builtIn = getVerifiedBuiltInPromoVideos({ publicDir: deps?.publicDir });
    for (const item of builtIn) {
      const override = byId.get(item.id);
      ordered.push(override || item);
      seen.add(item.id);
    }
  }

  for (const v of firestoreVideos) {
    if (!seen.has(v.id)) {
      ordered.push(v);
      seen.add(v.id);
    }
  }

  return onlyPublished
    ? ordered.filter((v) => v.published && isVideoReadyForPublishing(v))
    : ordered;
}

function findBuiltInVideo(videoId: string, deps?: AiAdsHandlerDeps): AiAdVideoMeta | null {
  if (deps?.includeBuiltInCatalog === false) return null;
  const builtIn = getVerifiedBuiltInPromoVideos({ publicDir: deps?.publicDir });
  return builtIn.find((v) => v.id === videoId) || null;
}

function sanitizeCompletedVideoIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    const id = String(entry || '').trim();
    if (!isValidAiAdVideoId(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    if (out.length >= 50) break;
  }
  return out;
}

// ==================== GET /api/ads/ai-state ====================

export async function handleGetAiAdsState(
  req: ApiRequest,
  res: ApiResponse,
  deps?: AiAdsHandlerDeps,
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

  const env = deps?.env || process.env;
  let adminConfigured = false;
  try {
    adminConfigured = deps?.isAdminConfigured
      ? Boolean(deps.isAdminConfigured())
      : isServiceAccountConfigured();
  } catch {
    adminConfigured = false;
  }
  const rawAuthHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
  const verifyAuth = deps?.verifyAuth || verifyBearerAuth;
  let auth: VerifiedBearerAuth | null = null;
  if (rawAuthHeader) {
    try {
      auth = await verifyAuth(rawAuthHeader);
    } catch {
      auth = null;
    }
    if (!auth?.uid) {
      sendJson(res, 401, { ok: false, code: 'UNAUTHENTICATED', error: 'Authentication token is invalid or expired.' });
      return;
    }
  }

  try {
    const { nowMs, dayKey, nextResetAtMs, msUntilReset } = computeResetClock(deps);
    const createDb = deps?.createDb || getServerFirestoreAdapter;

    if (!auth?.uid && !adminConfigured) {
      const payload: AiAdSystemStatePayload = {
        ok: true,
        adminConfigured: false,
        isAdmin: false,
        karachiDayKey: dayKey,
        serverNowMs: nowMs,
        nextResetAtMs,
        msUntilReset,
        globalInventory: {
          dayKey,
          totalSlots: GLOBAL_AI_AD_DAILY_LIMIT,
          completedCount: 0,
          activeReservedCount: 0,
          remainingSlots: GLOBAL_AI_AD_DAILY_LIMIT,
          exhausted: false,
        },
        playerProgress: {
          authenticated: false,
          uid: '',
          todayCompletedAds: 0,
          dailyLimit: PLAYER_AI_AD_DAILY_LIMIT,
          remainingToday: PLAYER_AI_AD_DAILY_LIMIT,
          cumulativeCompletedAds: 0,
          completedVideoIdsToday: [],
          activeSession: null,
        },
        restriction: emptyRestriction(0),
        videos: mergeBuiltInAndFirestoreVideos([], deps, true),
      };
      sendJson(res, 200, payload);
      return;
    }

    const db = createDb(auth?.idToken || '');
    const isAdmin = await isVerifiedAdmin(auth, db, env, adminConfigured);
    const [globalSnap, firestoreVideos] = await Promise.all([
      db.getDoc(`aiAdGlobalDaily/${dayKey}`).catch(() => ({ exists: false } as DbDocSnapshot)),
      listVideosSafeForState(db, adminConfigured),
    ]);

    const { inventory } = buildGlobalInventory(dayKey, globalSnap, nowMs);
    const publishedVideos = mergeBuiltInAndFirestoreVideos(firestoreVideos, deps, true);

    if (!auth?.uid) {
      const payload: AiAdSystemStatePayload = {
        ok: true,
        adminConfigured,
        isAdmin: false,
        karachiDayKey: dayKey,
        serverNowMs: nowMs,
        nextResetAtMs,
        msUntilReset,
        globalInventory: inventory,
        playerProgress: {
          authenticated: false,
          uid: '',
          todayCompletedAds: 0,
          dailyLimit: PLAYER_AI_AD_DAILY_LIMIT,
          remainingToday: PLAYER_AI_AD_DAILY_LIMIT,
          cumulativeCompletedAds: 0,
          completedVideoIdsToday: [],
          activeSession: null,
        },
        restriction: emptyRestriction(0),
        videos: publishedVideos,
      };
      sendJson(res, 200, payload);
      return;
    }

    const [playerDailySnap, legacyDailySnap, progressSnap, restrictionSnap, abuseSnap] = await Promise.all([
      db.getDoc(`players/${auth.uid}/aiAdDaily/${dayKey}`),
      db.getDoc(`players/${auth.uid}/adDaily/${dayKey}`),
      db.getDoc(`players/${auth.uid}/private/adProgress`),
      db.getDoc(`players/${auth.uid}/private/aiAdRestriction`),
      adminConfigured
        ? db.getDoc(`players/${auth.uid}/private/aiAdAbuse`).catch(() => ({ exists: false } as DbDocSnapshot))
        : Promise.resolve({ exists: false } as DbDocSnapshot),
    ]);

    if (
      adminConfigured &&
      restrictionSnap.exists &&
      restrictionSnap.data?.active === true &&
      capInt(restrictionSnap.data?.restrictedUntilMs, 1e14) <= nowMs
    ) {
      await db
        .setDoc(`players/${auth.uid}/private/aiAdRestriction`, {
          uid: auth.uid,
          active: false,
          reason: '',
          restrictedAtMs: 0,
          restrictedUntilMs: 0,
          strikeCount: 0,
          clearedAtMs: nowMs,
          updatedAtMs: nowMs,
        })
        .catch(() => null);
    }

    const restriction = parseRestrictionSnapshot(restrictionSnap, abuseSnap, nowMs);
    const aiToday = playerDailySnap.exists
      ? Math.min(PLAYER_AI_AD_DAILY_LIMIT, capInt(playerDailySnap.data?.completedCount, PLAYER_AI_AD_DAILY_LIMIT))
      : 0;
    const legacyToday = legacyDailySnap.exists
      ? Math.min(PLAYER_AI_AD_DAILY_LIMIT, capInt(legacyDailySnap.data?.verifiedCount, PLAYER_AI_AD_DAILY_LIMIT))
      : 0;
    const todayCompletedAds = Math.min(PLAYER_AI_AD_DAILY_LIMIT, Math.max(aiToday, legacyToday));
    const completedVideoIdsToday = playerDailySnap.exists
      ? sanitizeCompletedVideoIds(playerDailySnap.data?.completedVideoIds)
      : [];
    const rawCum = progressSnap.exists
      ? capInt(progressSnap.data?.cumulativeVerifiedAds, 1_000_000_000)
      : 0;
    const rawAiCum = progressSnap.exists
      ? capInt(progressSnap.data?.aiCompletedAds, 1_000_000_000)
      : 0;
    const cumulativeCompletedAds = Math.max(rawCum, rawAiCum, todayCompletedAds);

    let activeSession: AiAdActiveSessionInfo | null = null;
    const activeSid = sanitizeDocId(playerDailySnap.data?.activeSessionId, 96);
    if (activeSid) {
      const sSnap = await db
        .getDoc(`players/${auth.uid}/aiAdSessions/${activeSid}`)
        .catch(() => ({ exists: false } as DbDocSnapshot));
      if (sSnap.exists && sSnap.data) {
        const sStatus = String(sSnap.data.status || '');
        const expMs = capInt(sSnap.data.expiresAtMs, 1e14);
        if ((sStatus === 'reserved' || sStatus === 'playing') && expMs > nowMs) {
          activeSession = {
            sessionId: activeSid,
            videoId: sanitizeDocId(sSnap.data.videoId, 64),
            status: sStatus,
            reservedAtMs: capInt(sSnap.data.reservedAtMs, 1e14),
            playingStartedAtMs: capInt(sSnap.data.playingStartedAtMs, 1e14),
            expiresAtMs: expMs,
            maxReportedSec: capFloat(sSnap.data.maxReportedSec, 1000),
            requiredWatchSec: capInt(sSnap.data.minWatchSec, AI_AD_MAX_DURATION_SEC),
          };
        }
      }
    }

    const payload: AiAdSystemStatePayload = {
      ok: true,
      adminConfigured,
      isAdmin,
      karachiDayKey: dayKey,
      serverNowMs: nowMs,
      nextResetAtMs,
      msUntilReset,
      globalInventory: inventory,
      playerProgress: {
        authenticated: true,
        uid: auth.uid,
        todayCompletedAds,
        dailyLimit: PLAYER_AI_AD_DAILY_LIMIT,
        remainingToday: Math.max(0, PLAYER_AI_AD_DAILY_LIMIT - todayCompletedAds),
        cumulativeCompletedAds,
        completedVideoIdsToday,
        activeSession,
      },
      restriction,
      videos: publishedVideos,
    };
    sendJson(res, 200, payload);
  } catch (err) {
    handleAiAdsFailure(res, err, 'AI_ADS_STATE_FAILED', deps);
  }
}

// ==================== POST /api/ads/ai-reserve ====================

export async function handleReserveAiAdSlot(
  req: ApiRequest,
  res: ApiResponse,
  deps?: AiAdsHandlerDeps,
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

  let adminConfigured = false;
  try {
    adminConfigured = deps?.isAdminConfigured
      ? Boolean(deps.isAdminConfigured())
      : isServiceAccountConfigured();
  } catch {
    adminConfigured = false;
  }
  if (!adminConfigured) {
    const diag = deps?.isAdminConfigured ? null : getAdminConfigDiagnostic().issue;
    sendJson(res, 503, {
      ok: false,
      code: 'ADMIN_NOT_CONFIGURED',
      error: 'Firebase Admin SDK service account is not configured on the server; global ad slots cannot be reserved.',
      ...(diag ? { adminConfigIssue: diag } : {}),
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

  const videoId = String(body.videoId ?? '').trim();
  if (!isValidAiAdVideoId(videoId)) {
    sendJson(res, 400, { ok: false, code: 'INVALID_VIDEO_ID', error: 'Valid video ID is required.' });
    return;
  }

  const { nowMs, dayKey, nextResetAtMs, msUntilReset } = computeResetClock(deps);
  const createDb = deps?.createDb || getServerFirestoreAdapter;

  try {
    const db = createDb(auth.idToken);
    const out = await db.runTransaction(async (tx) => {
      const [restrictionSnap, abuseSnap, videoSnap, globalSnap, playerDailySnap, legacyDailySnap] = await Promise.all([
        tx.get(`players/${auth.uid}/private/aiAdRestriction`),
        tx.get(`players/${auth.uid}/private/aiAdAbuse`),
        tx.get(`aiAdVideos/${videoId}`),
        tx.get(`aiAdGlobalDaily/${dayKey}`),
        tx.get(`players/${auth.uid}/aiAdDaily/${dayKey}`),
        tx.get(`players/${auth.uid}/adDaily/${dayKey}`),
      ]);

      const restriction = parseRestrictionSnapshot(restrictionSnap, abuseSnap, nowMs);
      if (restriction.restricted) {
        return {
          __rejected: true,
          status: 403,
          code: 'ACCOUNT_RESTRICTED',
          error: 'Temporary Access Restriction active due to repeated invalid verification attempts.',
          extra: { restriction },
        } as TxRejection;
      }

      clearExpiredRestrictionIfNeeded(tx, auth.uid, restrictionSnap, nowMs);

      const existingActiveSid = sanitizeDocId(playerDailySnap.data?.activeSessionId, 96);
      const existingSessionSnap = existingActiveSid
        ? await tx.get(`players/${auth.uid}/aiAdSessions/${existingActiveSid}`)
        : null;

      const hydratedVideo = videoSnap.exists && videoSnap.data
        ? hydrateVideoDoc(videoId, videoSnap.data)
        : findBuiltInVideo(videoId, deps);
      if (!hydratedVideo || !hydratedVideo.published || !isVideoReadyForPublishing(hydratedVideo)) {
        return {
          __rejected: true,
          status: 404,
          code: 'VIDEO_NOT_AVAILABLE',
          error: 'Selected promotional video is not currently available.',
        } as TxRejection;
      }

      const { completedCount, reservations } = buildGlobalInventory(dayKey, globalSnap, nowMs);

      // Check existing non-expired reservation/session for this UID (multi-tab / multi-device protection)
      const uidHasGlobalRes = Object.entries(reservations).find(([, r]) => r.uid === auth.uid);
      if (uidHasGlobalRes) {
        const [activeSid, activeRec] = uidHasGlobalRes;
        return {
          __rejected: true,
          status: 409,
          code: 'ACTIVE_SESSION_EXISTS',
          error: 'An active advertisement playback session is already open on your account.',
          extra: {
            activeSession: {
              sessionId: activeSid,
              videoId: activeRec.videoId,
              expiresAtMs: activeRec.expiresAtMs,
            },
          },
        } as TxRejection;
      }

      if (
        existingSessionSnap?.exists &&
        existingSessionSnap.data &&
        (existingSessionSnap.data.status === 'reserved' || existingSessionSnap.data.status === 'playing') &&
        capInt(existingSessionSnap.data.expiresAtMs, 1e14) > nowMs
      ) {
        return {
          __rejected: true,
          status: 409,
          code: 'ACTIVE_SESSION_EXISTS',
          error: 'An active advertisement playback session is already open on your account.',
          extra: {
            activeSession: {
              sessionId: existingActiveSid,
              videoId: existingSessionSnap.data.videoId,
              expiresAtMs: existingSessionSnap.data.expiresAtMs,
            },
          },
        } as TxRejection;
      }

      const aiPlayerCompleted = playerDailySnap.exists
        ? capInt(playerDailySnap.data?.completedCount, PLAYER_AI_AD_DAILY_LIMIT)
        : 0;
      const legacyPlayerCompleted = legacyDailySnap.exists
        ? capInt(legacyDailySnap.data?.verifiedCount, PLAYER_AI_AD_DAILY_LIMIT)
        : 0;
      const playerCompleted = Math.min(
        PLAYER_AI_AD_DAILY_LIMIT,
        Math.max(aiPlayerCompleted, legacyPlayerCompleted),
      );
      if (playerCompleted >= PLAYER_AI_AD_DAILY_LIMIT) {
        return {
          __rejected: true,
          status: 429,
          code: 'PLAYER_DAILY_LIMIT_REACHED',
          error: `Your Daily Limit: ${PLAYER_AI_AD_DAILY_LIMIT}/${PLAYER_AI_AD_DAILY_LIMIT}. Resets at midnight PKT.`,
          extra: {
            karachiDayKey: dayKey,
            nextResetAtMs,
            msUntilReset,
          },
        } as TxRejection;
      }

      const activeReservedCount = Object.keys(reservations).length;
      if (completedCount + activeReservedCount >= GLOBAL_AI_AD_DAILY_LIMIT) {
        return {
          __rejected: true,
          status: 429,
          code: 'GLOBAL_INVENTORY_EXHAUSTED',
          error: "Today's global AI advertisement inventory is exhausted. New slots will be available at midnight PKT.",
          extra: {
            karachiDayKey: dayKey,
            nextResetAtMs,
            msUntilReset,
          },
        } as TxRejection;
      }

      const sessionId = `aiad_${crypto.randomBytes(12).toString('hex')}`;
      const ttlMs = computeReservationTtlMs(hydratedVideo.durationSec);
      const expiresAtMs = nowMs + ttlMs;
      const minWatchSec = computeMinWatchSeconds(hydratedVideo.durationSec);

      const nextReservations: Record<string, ReservationRecord> = {
        ...reservations,
        [sessionId]: {
          uid: auth.uid,
          videoId,
          reservedAtMs: nowMs,
          expiresAtMs,
        },
      };

      tx.set(`aiAdGlobalDaily/${dayKey}`, {
        dayKey,
        totalSlots: GLOBAL_AI_AD_DAILY_LIMIT,
        completedCount,
        reservations: nextReservations,
        updatedAtMs: nowMs,
      });

      const existingCompletedVideoIds = sanitizeCompletedVideoIds(playerDailySnap.data?.completedVideoIds);
      tx.set(`players/${auth.uid}/aiAdDaily/${dayKey}`, {
        uid: auth.uid,
        dayKey,
        completedCount: playerCompleted,
        completedVideoIds: existingCompletedVideoIds,
        activeSessionId: sessionId,
        activeVideoId: videoId,
        activeExpiresAtMs: expiresAtMs,
        updatedAtMs: nowMs,
      });

      tx.set(
        `players/${auth.uid}/aiAdSessions/${sessionId}`,
        {
          sessionId,
          uid: auth.uid,
          videoId,
          dayKey,
          status: 'reserved',
          reservedAtMs: nowMs,
          playingStartedAtMs: 0,
          expiresAtMs,
          durationSec: hydratedVideo.durationSec,
          minWatchSec,
          maxReportedSec: 0,
          lastProgressAtMs: nowMs,
          updatedAtMs: nowMs,
        },
        { requireMissing: true },
      );

      const nextReservedCount = Object.keys(nextReservations).length;
      const nextRemaining = Math.max(0, GLOBAL_AI_AD_DAILY_LIMIT - completedCount - nextReservedCount);

      return {
        ok: true,
        session: {
          sessionId,
          videoId,
          status: 'reserved' as const,
          reservedAtMs: nowMs,
          playingStartedAtMs: 0,
          expiresAtMs,
          maxReportedSec: 0,
          requiredWatchSec: minWatchSec,
        },
        globalInventory: {
          dayKey,
          totalSlots: GLOBAL_AI_AD_DAILY_LIMIT,
          completedCount,
          activeReservedCount: nextReservedCount,
          remainingSlots: nextRemaining,
          exhausted: nextRemaining <= 0,
        },
        playerProgress: {
          todayCompletedAds: playerCompleted,
          dailyLimit: PLAYER_AI_AD_DAILY_LIMIT,
          remainingToday: Math.max(0, PLAYER_AI_AD_DAILY_LIMIT - playerCompleted),
        },
      };
    });

    if (isTxRejection(out)) {
      sendJson(res, out.status, {
        ok: false,
        code: out.code,
        error: out.error,
        ...(out.extra || {}),
      });
      return;
    }

    sendJson(res, 200, out);
  } catch (err) {
    handleAiAdsFailure(res, err, 'AI_AD_RESERVE_FAILED', deps);
  }
}

// ==================== POST /api/ads/ai-progress ====================

export async function handleReportAiAdProgress(
  req: ApiRequest,
  res: ApiResponse,
  deps?: AiAdsHandlerDeps,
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

  let adminConfigured = false;
  try {
    adminConfigured = deps?.isAdminConfigured
      ? Boolean(deps.isAdminConfigured())
      : isServiceAccountConfigured();
  } catch {
    adminConfigured = false;
  }
  if (!adminConfigured) {
    const diag = deps?.isAdminConfigured ? null : getAdminConfigDiagnostic().issue;
    sendJson(res, 503, {
      ok: false,
      code: 'ADMIN_NOT_CONFIGURED',
      error: 'Firebase Admin SDK service account is not configured on the server.',
      ...(diag ? { adminConfigIssue: diag } : {}),
    });
    return;
  }

  let body: Record<string, unknown>;
  try {
    body = await readJsonBody(req);
  } catch {
    sendJson(res, 400, { ok: false, code: 'INVALID_BODY', error: 'Invalid JSON payload.' });
    return;
  }

  const sessionId = sanitizeDocId(body.sessionId, 96);
  const currentTimeSec = Number(body.currentTimeSec);
  if (!sessionId) {
    sendJson(res, 400, { ok: false, code: 'INVALID_SESSION_ID', error: 'Valid sessionId is required.' });
    return;
  }

  const { nowMs } = computeResetClock(deps);
  const createDb = deps?.createDb || getServerFirestoreAdapter;

  try {
    const db = createDb(auth.idToken);
    const out = await db.runTransaction(async (tx) => {
      const [restrictionSnap, abuseSnap, sessionSnap] = await Promise.all([
        tx.get(`players/${auth.uid}/private/aiAdRestriction`),
        tx.get(`players/${auth.uid}/private/aiAdAbuse`),
        tx.get(`players/${auth.uid}/aiAdSessions/${sessionId}`),
      ]);

      const restriction = parseRestrictionSnapshot(restrictionSnap, abuseSnap, nowMs);
      if (restriction.restricted) {
        return {
          __rejected: true,
          status: 403,
          code: 'ACCOUNT_RESTRICTED',
          error: 'Temporary Access Restriction active.',
          extra: { restriction },
        } as TxRejection;
      }

      if (!sessionSnap.exists || !sessionSnap.data) {
        return {
          __rejected: true,
          status: 404,
          code: 'SESSION_NOT_FOUND',
          error: 'Ad playback session does not exist.',
        } as TxRejection;
      }

      const session = sessionSnap.data;
      const sessionDayKey = String(session.dayKey || getKarachiDayKey(nowMs));
      const [globalSnap, playerDailySnap] = await Promise.all([
        tx.get(`aiAdGlobalDaily/${sessionDayKey}`),
        tx.get(`players/${auth.uid}/aiAdDaily/${sessionDayKey}`),
      ]);

      if (session.uid !== auth.uid) {
        const strike = recordAbuseStrikeInTx({
          tx,
          uid: auth.uid,
          abuseSnap,
          restrictionSnap,
          code: 'SESSION_TAMPERING',
          detail: 'Attempted to update another player ad session.',
          nowMs,
        });
        return {
          __rejected: true,
          status: 403,
          code: strike.triggeredRestriction ? 'ACCOUNT_RESTRICTED' : 'SESSION_UID_MISMATCH',
          error: 'Session ownership mismatch.',
          extra: { restriction: strike.restriction },
        } as TxRejection;
      }

      const status = String(session.status || '');
      if (status !== 'reserved' && status !== 'playing') {
        return {
          __rejected: true,
          status: 409,
          code: 'SESSION_NOT_ACTIVE',
          error: `Session is already ${status || 'inactive'}.`,
        } as TxRejection;
      }

      const expiresAtMs = capInt(session.expiresAtMs, 1e14);
      if (expiresAtMs > 0 && nowMs > expiresAtMs) {
        const { completedCount, reservations } = buildGlobalInventory(sessionDayKey, globalSnap, nowMs);
        delete reservations[sessionId];
        tx.set(`aiAdGlobalDaily/${sessionDayKey}`, {
          dayKey: sessionDayKey,
          totalSlots: GLOBAL_AI_AD_DAILY_LIMIT,
          completedCount,
          reservations,
          updatedAtMs: nowMs,
        });
        if (playerDailySnap.exists && playerDailySnap.data?.activeSessionId === sessionId) {
          tx.update(`players/${auth.uid}/aiAdDaily/${sessionDayKey}`, {
            activeSessionId: null,
            activeVideoId: null,
            activeExpiresAtMs: 0,
            updatedAtMs: nowMs,
          });
        }
        tx.update(`players/${auth.uid}/aiAdSessions/${sessionId}`, {
          status: 'expired',
          endedAtMs: nowMs,
          endReason: 'reservation_expired',
          updatedAtMs: nowMs,
        });
        return {
          __rejected: true,
          status: 410,
          code: 'SESSION_EXPIRED',
          error: 'Ad reservation expired before completion.',
        } as TxRejection;
      }

      const prevPlayingStartedAtMs = capInt(session.playingStartedAtMs, 1e14);
      const effectivePlayingStartMs = prevPlayingStartedAtMs > 0 ? prevPlayingStartedAtMs : nowMs;
      const durationSec = Math.max(AI_AD_MIN_DURATION_SEC, capInt(session.durationSec, AI_AD_MAX_DURATION_SEC));
      const prevMaxSec = capFloat(session.maxReportedSec, durationSec);

      const check = validatePlaybackProgressAdvance({
        reportedSec: currentTimeSec,
        prevMaxSec,
        durationSec,
        playingStartedAtMs: effectivePlayingStartMs,
        nowMs,
      });

      if (!check.valid) {
        const strike = recordAbuseStrikeInTx({
          tx,
          uid: auth.uid,
          abuseSnap,
          restrictionSnap,
          code: 'IMPOSSIBLE_PLAYBACK_PROGRESS',
          detail: check.reason || 'Impossible playback progress.',
          nowMs,
        });
        return {
          __rejected: true,
          status: strike.triggeredRestriction ? 403 : 400,
          code: strike.triggeredRestriction ? 'ACCOUNT_RESTRICTED' : 'IMPOSSIBLE_PLAYBACK_PROGRESS',
          error: check.reason || 'Playback progress validation failed.',
          extra: { restriction: strike.restriction },
        } as TxRejection;
      }

      tx.update(`players/${auth.uid}/aiAdSessions/${sessionId}`, {
        status: 'playing',
        playingStartedAtMs: effectivePlayingStartMs,
        maxReportedSec: check.clampedSec,
        lastProgressAtMs: nowMs,
        updatedAtMs: nowMs,
      });

      return {
        ok: true,
        sessionId,
        status: 'playing' as const,
        playingStartedAtMs: effectivePlayingStartMs,
        maxReportedSec: check.clampedSec,
        requiredWatchSec: capInt(session.minWatchSec, durationSec),
      };
    });

    if (isTxRejection(out)) {
      sendJson(res, out.status, {
        ok: false,
        code: out.code,
        error: out.error,
        ...(out.extra || {}),
      });
      return;
    }

    sendJson(res, 200, out);
  } catch (err) {
    handleAiAdsFailure(res, err, 'AI_AD_PROGRESS_FAILED', deps);
  }
}

// ==================== POST /api/ads/ai-complete ====================

export async function handleCompleteAiAdSession(
  req: ApiRequest,
  res: ApiResponse,
  deps?: AiAdsHandlerDeps,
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

  let adminConfigured = false;
  try {
    adminConfigured = deps?.isAdminConfigured
      ? Boolean(deps.isAdminConfigured())
      : isServiceAccountConfigured();
  } catch {
    adminConfigured = false;
  }
  if (!adminConfigured) {
    const diag = deps?.isAdminConfigured ? null : getAdminConfigDiagnostic().issue;
    sendJson(res, 503, {
      ok: false,
      code: 'ADMIN_NOT_CONFIGURED',
      error: 'Firebase Admin SDK service account is not configured on the server.',
      ...(diag ? { adminConfigIssue: diag } : {}),
    });
    return;
  }

  let body: Record<string, unknown>;
  try {
    body = await readJsonBody(req);
  } catch {
    sendJson(res, 400, { ok: false, code: 'INVALID_BODY', error: 'Invalid JSON payload.' });
    return;
  }

  const sessionId = sanitizeDocId(body.sessionId, 96);
  const videoIdArg = body.videoId !== undefined ? String(body.videoId).trim() : '';
  const watchedSecRaw = Number(body.watchedSec);

  if (!sessionId) {
    sendJson(res, 400, { ok: false, code: 'INVALID_SESSION_ID', error: 'Valid sessionId is required.' });
    return;
  }

  const { nowMs, dayKey: currentDayKey, nextResetAtMs, msUntilReset } = computeResetClock(deps);
  const createDb = deps?.createDb || getServerFirestoreAdapter;

  try {
    const db = createDb(auth.idToken);
    const out = await db.runTransaction(async (tx) => {
      const [
        restrictionSnap,
        abuseSnap,
        sessionSnap,
        completionSnap,
        currentGlobalSnap,
        currentPlayerDailySnap,
        currentLegacyDailySnap,
        progressSnap,
      ] = await Promise.all([
        tx.get(`players/${auth.uid}/private/aiAdRestriction`),
        tx.get(`players/${auth.uid}/private/aiAdAbuse`),
        tx.get(`players/${auth.uid}/aiAdSessions/${sessionId}`),
        tx.get(`players/${auth.uid}/aiAdCompletions/${sessionId}`),
        tx.get(`aiAdGlobalDaily/${currentDayKey}`),
        tx.get(`players/${auth.uid}/aiAdDaily/${currentDayKey}`),
        tx.get(`players/${auth.uid}/adDaily/${currentDayKey}`),
        tx.get(`players/${auth.uid}/private/adProgress`),
      ]);

      const restriction = parseRestrictionSnapshot(restrictionSnap, abuseSnap, nowMs);
      if (restriction.restricted) {
        return {
          __rejected: true,
          status: 403,
          code: 'ACCOUNT_RESTRICTED',
          error: 'Temporary Access Restriction active.',
          extra: { restriction },
        } as TxRejection;
      }

      clearExpiredRestrictionIfNeeded(tx, auth.uid, restrictionSnap, nowMs);

      if (!sessionSnap.exists || !sessionSnap.data) {
        const strike = recordAbuseStrikeInTx({
          tx,
          uid: auth.uid,
          abuseSnap,
          restrictionSnap,
          code: 'SESSION_TAMPERING',
          detail: 'Completion submitted for nonexistent session ID.',
          nowMs,
        });
        return {
          __rejected: true,
          status: strike.triggeredRestriction ? 403 : 404,
          code: strike.triggeredRestriction ? 'ACCOUNT_RESTRICTED' : 'SESSION_NOT_FOUND',
          error: 'Ad playback session does not exist.',
          extra: { restriction: strike.restriction },
        } as TxRejection;
      }

      const session = sessionSnap.data;
      const sessionDayKey = String(session.dayKey || currentDayKey);
      const isCrossMidnight = sessionDayKey !== currentDayKey;

      const [sessionGlobalSnap, sessionPlayerDailySnap] = isCrossMidnight
        ? await Promise.all([
            tx.get(`aiAdGlobalDaily/${sessionDayKey}`),
            tx.get(`players/${auth.uid}/aiAdDaily/${sessionDayKey}`),
          ])
        : [currentGlobalSnap, currentPlayerDailySnap];

      if (session.uid !== auth.uid || (videoIdArg && videoIdArg !== session.videoId)) {
        const strike = recordAbuseStrikeInTx({
          tx,
          uid: auth.uid,
          abuseSnap,
          restrictionSnap,
          code: 'SESSION_TAMPERING',
          detail: 'Session UID or videoId mismatch on completion.',
          nowMs,
        });
        return {
          __rejected: true,
          status: 403,
          code: strike.triggeredRestriction ? 'ACCOUNT_RESTRICTED' : 'SESSION_TAMPERING',
          error: 'Session validation failed.',
          extra: { restriction: strike.restriction },
        } as TxRejection;
      }

      if (completionSnap.exists || session.status === 'completed') {
        const strike = recordAbuseStrikeInTx({
          tx,
          uid: auth.uid,
          abuseSnap,
          restrictionSnap,
          code: 'DUPLICATE_COMPLETION_REPLAY',
          detail: 'Duplicate completion request for already completed ad session.',
          nowMs,
        });
        return {
          __rejected: true,
          status: strike.triggeredRestriction ? 403 : 409,
          code: strike.triggeredRestriction ? 'ACCOUNT_RESTRICTED' : 'SESSION_ALREADY_COMPLETED',
          error: 'This advertisement session has already been completed.',
          extra: { restriction: strike.restriction },
        } as TxRejection;
      }

      if (session.status === 'cancelled' || session.status === 'failed') {
        return {
          __rejected: true,
          status: 409,
          code: 'SESSION_ALREADY_ENDED',
          error: 'Incomplete or failed playback sessions cannot be completed.',
        } as TxRejection;
      }

      const expiresAtMs = capInt(session.expiresAtMs, 1e14);
      if (session.status === 'expired' || (expiresAtMs > 0 && nowMs > expiresAtMs)) {
        const { completedCount, reservations } = buildGlobalInventory(sessionDayKey, sessionGlobalSnap, nowMs);
        delete reservations[sessionId];
        tx.set(`aiAdGlobalDaily/${sessionDayKey}`, {
          dayKey: sessionDayKey,
          totalSlots: GLOBAL_AI_AD_DAILY_LIMIT,
          completedCount,
          reservations,
          updatedAtMs: nowMs,
        });
        if (sessionPlayerDailySnap.exists && sessionPlayerDailySnap.data?.activeSessionId === sessionId) {
          tx.update(`players/${auth.uid}/aiAdDaily/${sessionDayKey}`, {
            activeSessionId: null,
            activeVideoId: null,
            activeExpiresAtMs: 0,
            updatedAtMs: nowMs,
          });
        }
        tx.update(`players/${auth.uid}/aiAdSessions/${sessionId}`, {
          status: 'expired',
          endedAtMs: nowMs,
          endReason: 'reservation_expired',
          updatedAtMs: nowMs,
        });
        return {
          __rejected: true,
          status: 410,
          code: 'SESSION_EXPIRED',
          error: 'Your ad reservation expired before playback completed.',
        } as TxRejection;
      }

      const durationSec = Math.max(AI_AD_MIN_DURATION_SEC, capInt(session.durationSec, AI_AD_MAX_DURATION_SEC));
      const minWatchSec = Math.max(
        AI_AD_MIN_DURATION_SEC,
        capInt(session.minWatchSec, durationSec) || computeMinWatchSeconds(durationSec),
      );
      const playingStartedAtMs = capInt(session.playingStartedAtMs, 1e14);
      const reservedAtMs = capInt(session.reservedAtMs, 1e14);
      const anchorMs = playingStartedAtMs > 0 ? playingStartedAtMs : reservedAtMs;
      const wallElapsedSec = anchorMs > 0 ? Math.max(0, (nowMs - anchorMs) / 1000) : 0;
      const reportedWatchedSec = Number.isFinite(watchedSecRaw) ? Math.max(0, Math.min(durationSec + 2, watchedSecRaw)) : 0;
      const prevMaxSec = capFloat(session.maxReportedSec, durationSec);

      const noPlaybackStart = playingStartedAtMs <= 0 && reportedWatchedSec > 0;
      const instantCompletion = wallElapsedSec + 1.5 < minWatchSec && (playingStartedAtMs <= 0 || wallElapsedSec < Math.max(2, minWatchSec * 0.5));
      const impossibleDuration = reportedWatchedSec > wallElapsedSec + 5;
      const insufficientWatched = reportedWatchedSec + 0.5 < minWatchSec;
      const insufficientProgress = Math.max(prevMaxSec, reportedWatchedSec) + 0.5 < minWatchSec;

      if (noPlaybackStart || instantCompletion || impossibleDuration || insufficientWatched || insufficientProgress) {
        const strikeCode =
          noPlaybackStart || instantCompletion
            ? 'INSTANT_COMPLETION'
            : impossibleDuration
              ? 'IMPOSSIBLE_PLAYBACK_PROGRESS'
              : 'INSUFFICIENT_WATCH_DURATION';
        const strikeDetail =
          noPlaybackStart || instantCompletion
            ? 'Submitted ad completion faster than minimum real playback time.'
            : impossibleDuration
              ? 'Submitted watched seconds exceeded elapsed real wall-clock time.'
              : `Watched ${reportedWatchedSec.toFixed(1)}s out of required ${minWatchSec}s.`;

        const strike = recordAbuseStrikeInTx({
          tx,
          uid: auth.uid,
          abuseSnap,
          restrictionSnap,
          code: strikeCode,
          detail: strikeDetail,
          nowMs,
        });

        return {
          __rejected: true,
          status: strike.triggeredRestriction ? 403 : 400,
          code: strike.triggeredRestriction ? 'ACCOUNT_RESTRICTED' : strikeCode,
          error: strikeDetail,
          extra: { restriction: strike.restriction },
        } as TxRejection;
      }

      const currentAiPlayerCompleted = currentPlayerDailySnap.exists
        ? capInt(currentPlayerDailySnap.data?.completedCount, PLAYER_AI_AD_DAILY_LIMIT)
        : 0;
      const currentLegacyPlayerCompleted = currentLegacyDailySnap.exists
        ? capInt(currentLegacyDailySnap.data?.verifiedCount, PLAYER_AI_AD_DAILY_LIMIT)
        : 0;
      const currentPlayerCompleted = Math.min(
        PLAYER_AI_AD_DAILY_LIMIT,
        Math.max(currentAiPlayerCompleted, currentLegacyPlayerCompleted),
      );
      if (currentPlayerCompleted >= PLAYER_AI_AD_DAILY_LIMIT) {
        return {
          __rejected: true,
          status: 429,
          code: 'PLAYER_DAILY_LIMIT_REACHED',
          error: `Your Daily Limit: ${PLAYER_AI_AD_DAILY_LIMIT}/${PLAYER_AI_AD_DAILY_LIMIT}. Resets at midnight PKT.`,
        } as TxRejection;
      }

      const { completedCount: currentGlobalCompleted, reservations: currentReservations } = buildGlobalInventory(
        currentDayKey,
        currentGlobalSnap,
        nowMs,
      );
      if (currentGlobalCompleted >= GLOBAL_AI_AD_DAILY_LIMIT) {
        return {
          __rejected: true,
          status: 429,
          code: 'GLOBAL_INVENTORY_EXHAUSTED',
          error: "Today's global AI advertisement inventory is exhausted. New slots will be available at midnight PKT.",
        } as TxRejection;
      }

      // Release reservation from originating day (if cross-midnight) and current day
      if (isCrossMidnight) {
        const prevGlobal = buildGlobalInventory(sessionDayKey, sessionGlobalSnap, nowMs);
        delete prevGlobal.reservations[sessionId];
        tx.set(`aiAdGlobalDaily/${sessionDayKey}`, {
          dayKey: sessionDayKey,
          totalSlots: GLOBAL_AI_AD_DAILY_LIMIT,
          completedCount: prevGlobal.completedCount,
          reservations: prevGlobal.reservations,
          updatedAtMs: nowMs,
        });
        if (sessionPlayerDailySnap.exists && sessionPlayerDailySnap.data?.activeSessionId === sessionId) {
          tx.update(`players/${auth.uid}/aiAdDaily/${sessionDayKey}`, {
            activeSessionId: null,
            activeVideoId: null,
            activeExpiresAtMs: 0,
            updatedAtMs: nowMs,
          });
        }
      }

      delete currentReservations[sessionId];
      const nextGlobalCompleted = Math.min(GLOBAL_AI_AD_DAILY_LIMIT, currentGlobalCompleted + 1);
      const nextPlayerCompleted = Math.min(PLAYER_AI_AD_DAILY_LIMIT, currentPlayerCompleted + 1);

      const prevCumulative = progressSnap.exists
        ? capInt(progressSnap.data?.cumulativeVerifiedAds, 1_000_000_000)
        : 0;
      const prevAiCumulative = progressSnap.exists
        ? capInt(progressSnap.data?.aiCompletedAds, 1_000_000_000)
        : 0;
      const baseCumulative = Math.max(prevCumulative, prevAiCumulative, currentPlayerCompleted);
      const nextCumulative = baseCumulative + 1;
      const nextAiCumulative = baseCumulative + 1;

      tx.set(`aiAdGlobalDaily/${currentDayKey}`, {
        dayKey: currentDayKey,
        totalSlots: GLOBAL_AI_AD_DAILY_LIMIT,
        completedCount: nextGlobalCompleted,
        reservations: currentReservations,
        updatedAtMs: nowMs,
      });

      const completedVideoId = String(session.videoId || '').trim();
      const prevCompletedVideoIds = sanitizeCompletedVideoIds(currentPlayerDailySnap.data?.completedVideoIds);
      const nextCompletedVideoIds =
        completedVideoId && !prevCompletedVideoIds.includes(completedVideoId)
          ? [...prevCompletedVideoIds, completedVideoId].slice(0, 50)
          : prevCompletedVideoIds;

      tx.set(`players/${auth.uid}/aiAdDaily/${currentDayKey}`, {
        uid: auth.uid,
        dayKey: currentDayKey,
        completedCount: nextPlayerCompleted,
        completedVideoIds: nextCompletedVideoIds,
        activeSessionId: null,
        activeVideoId: null,
        activeExpiresAtMs: 0,
        updatedAtMs: nowMs,
      });

      tx.set(
        `players/${auth.uid}/private/adProgress`,
        {
          uid: auth.uid,
          cumulativeVerifiedAds: nextCumulative,
          aiCompletedAds: nextAiCumulative,
          lastAiCompletedDay: currentDayKey,
          lastVerifiedDay: currentDayKey,
          lastVerifiedAtMs: nowMs,
          updatedAtMs: nowMs,
          updatedAt: new Date(nowMs),
        },
        { serverTimestampFields: ['updatedAt'] },
      );

      tx.update(`players/${auth.uid}/aiAdSessions/${sessionId}`, {
        status: 'completed',
        watchedSec: capFloat(reportedWatchedSec, durationSec + 2),
        maxReportedSec: Math.max(prevMaxSec, capFloat(reportedWatchedSec, durationSec)),
        completedAtMs: nowMs,
        updatedAtMs: nowMs,
      });

      tx.set(
        `players/${auth.uid}/aiAdCompletions/${sessionId}`,
        {
          sessionId,
          uid: auth.uid,
          videoId: completedVideoId,
          dayKey: currentDayKey,
          watchedSec: capFloat(reportedWatchedSec, durationSec + 2),
          completedAtMs: nowMs,
          completedAt: new Date(nowMs),
        },
        { requireMissing: true, serverTimestampFields: ['completedAt'] },
      );

      const remainingReserved = Object.keys(currentReservations).length;
      const remainingGlobalSlots = Math.max(
        0,
        GLOBAL_AI_AD_DAILY_LIMIT - nextGlobalCompleted - remainingReserved,
      );

      return {
        ok: true,
        message: 'Advertisement completed successfully.',
        sessionId,
        videoId: completedVideoId,
        karachiDayKey: currentDayKey,
        nextResetAtMs,
        msUntilReset,
        globalInventory: {
          dayKey: currentDayKey,
          totalSlots: GLOBAL_AI_AD_DAILY_LIMIT,
          completedCount: nextGlobalCompleted,
          activeReservedCount: remainingReserved,
          remainingSlots: remainingGlobalSlots,
          exhausted: remainingGlobalSlots <= 0,
        },
        playerProgress: {
          todayCompletedAds: nextPlayerCompleted,
          dailyLimit: PLAYER_AI_AD_DAILY_LIMIT,
          remainingToday: Math.max(0, PLAYER_AI_AD_DAILY_LIMIT - nextPlayerCompleted),
          cumulativeCompletedAds: nextCumulative,
          completedVideoIdsToday: nextCompletedVideoIds,
        },
      };
    });

    if (isTxRejection(out)) {
      sendJson(res, out.status, {
        ok: false,
        code: out.code,
        error: out.error,
        ...(out.extra || {}),
      });
      return;
    }

    sendJson(res, 200, out);
  } catch (err) {
    handleAiAdsFailure(res, err, 'AI_AD_COMPLETE_FAILED', deps);
  }
}

// ==================== POST /api/ads/ai-session-end ====================

export async function handleEndAiAdSession(
  req: ApiRequest,
  res: ApiResponse,
  deps?: AiAdsHandlerDeps,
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

  let adminConfigured = false;
  try {
    adminConfigured = deps?.isAdminConfigured
      ? Boolean(deps.isAdminConfigured())
      : isServiceAccountConfigured();
  } catch {
    adminConfigured = false;
  }
  if (!adminConfigured) {
    const diag = deps?.isAdminConfigured ? null : getAdminConfigDiagnostic().issue;
    sendJson(res, 503, {
      ok: false,
      code: 'ADMIN_NOT_CONFIGURED',
      error: 'Firebase Admin SDK service account is not configured on the server.',
      ...(diag ? { adminConfigIssue: diag } : {}),
    });
    return;
  }

  let body: Record<string, unknown>;
  try {
    body = await readJsonBody(req);
  } catch {
    sendJson(res, 400, { ok: false, code: 'INVALID_BODY', error: 'Invalid JSON payload.' });
    return;
  }

  const sessionId = sanitizeDocId(body.sessionId, 96);
  const outcomeRaw = String(body.outcome || 'cancelled');
  const outcome: 'cancelled' | 'failed' = outcomeRaw === 'failed' ? 'failed' : 'cancelled';
  const reason = sanitizeText(body.reason || (outcome === 'failed' ? 'playback_failed' : 'user_cancelled'), 140);

  if (!sessionId) {
    sendJson(res, 400, { ok: false, code: 'INVALID_SESSION_ID', error: 'Valid sessionId is required.' });
    return;
  }

  const { nowMs } = computeResetClock(deps);
  const createDb = deps?.createDb || getServerFirestoreAdapter;

  try {
    const db = createDb(auth.idToken);
    const out = await db.runTransaction(async (tx) => {
      const sessionSnap = await tx.get(`players/${auth.uid}/aiAdSessions/${sessionId}`);
      if (!sessionSnap.exists || !sessionSnap.data) {
        return {
          __rejected: true,
          status: 404,
          code: 'SESSION_NOT_FOUND',
          error: 'Ad session not found.',
        } as TxRejection;
      }

      const session = sessionSnap.data;
      if (session.uid !== auth.uid) {
        return {
          __rejected: true,
          status: 403,
          code: 'SESSION_UID_MISMATCH',
          error: 'Session ownership mismatch.',
        } as TxRejection;
      }

      const sessionDayKey = String(session.dayKey || getKarachiDayKey(nowMs));
      const [globalSnap, playerDailySnap] = await Promise.all([
        tx.get(`aiAdGlobalDaily/${sessionDayKey}`),
        tx.get(`players/${auth.uid}/aiAdDaily/${sessionDayKey}`),
      ]);

      const { completedCount, reservations } = buildGlobalInventory(sessionDayKey, globalSnap, nowMs);
      const hadReservation = Object.prototype.hasOwnProperty.call(reservations, sessionId);
      if (hadReservation) {
        delete reservations[sessionId];
        tx.set(`aiAdGlobalDaily/${sessionDayKey}`, {
          dayKey: sessionDayKey,
          totalSlots: GLOBAL_AI_AD_DAILY_LIMIT,
          completedCount,
          reservations,
          updatedAtMs: nowMs,
        });
      }

      if (playerDailySnap.exists && playerDailySnap.data?.activeSessionId === sessionId) {
        tx.update(`players/${auth.uid}/aiAdDaily/${sessionDayKey}`, {
          activeSessionId: null,
          activeVideoId: null,
          activeExpiresAtMs: 0,
          updatedAtMs: nowMs,
        });
      }

      const curStatus = String(session.status || '');
      if (curStatus === 'reserved' || curStatus === 'playing') {
        tx.update(`players/${auth.uid}/aiAdSessions/${sessionId}`, {
          status: outcome,
          endedAtMs: nowMs,
          endReason: reason,
          updatedAtMs: nowMs,
        });
      }

      const remainingReserved = Object.keys(reservations).length;
      const remainingSlots = Math.max(0, GLOBAL_AI_AD_DAILY_LIMIT - completedCount - remainingReserved);

      return {
        ok: true,
        sessionId,
        outcome: curStatus === 'completed' ? 'completed' : outcome,
        releasedSlot: hadReservation,
        globalInventory: {
          dayKey: sessionDayKey,
          totalSlots: GLOBAL_AI_AD_DAILY_LIMIT,
          completedCount,
          activeReservedCount: remainingReserved,
          remainingSlots,
          exhausted: remainingSlots <= 0,
        },
      };
    });

    if (isTxRejection(out)) {
      sendJson(res, out.status, { ok: false, code: out.code, error: out.error });
      return;
    }

    sendJson(res, 200, out);
  } catch (err) {
    handleAiAdsFailure(res, err, 'AI_AD_END_FAILED', deps);
  }
}

// ==================== POST /api/ads/ai-appeal ====================

export async function handleAiAdAppeal(
  req: ApiRequest,
  res: ApiResponse,
  deps?: AiAdsHandlerDeps,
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

  let adminConfigured = false;
  try {
    adminConfigured = deps?.isAdminConfigured
      ? Boolean(deps.isAdminConfigured())
      : isServiceAccountConfigured();
  } catch {
    adminConfigured = false;
  }
  if (!adminConfigured) {
    const diag = deps?.isAdminConfigured ? null : getAdminConfigDiagnostic().issue;
    sendJson(res, 503, {
      ok: false,
      code: 'ADMIN_NOT_CONFIGURED',
      error: 'Firebase Admin SDK service account is not configured on the server.',
      ...(diag ? { adminConfigIssue: diag } : {}),
    });
    return;
  }

  let body: Record<string, unknown>;
  try {
    body = await readJsonBody(req);
  } catch {
    sendJson(res, 400, { ok: false, code: 'INVALID_BODY', error: 'Invalid JSON payload.' });
    return;
  }

  const message = sanitizeText(body.message, 280);
  if (message.length < 5) {
    sendJson(res, 400, {
      ok: false,
      code: 'APPEAL_MESSAGE_TOO_SHORT',
      error: 'Please provide at least 5 characters explaining your restriction appeal.',
    });
    return;
  }

  const { nowMs } = computeResetClock(deps);
  const createDb = deps?.createDb || getServerFirestoreAdapter;

  try {
    const db = createDb(auth.idToken);
    const out = await db.runTransaction(async (tx) => {
      const [restrictionSnap, abuseSnap] = await Promise.all([
        tx.get(`players/${auth.uid}/private/aiAdRestriction`),
        tx.get(`players/${auth.uid}/private/aiAdAbuse`),
      ]);

      const restriction = parseRestrictionSnapshot(restrictionSnap, abuseSnap, nowMs);
      if (!restriction.restricted) {
        clearExpiredRestrictionIfNeeded(tx, auth.uid, restrictionSnap, nowMs);
        return {
          ok: true,
          unlocked: true,
          message: 'Your restriction period has expired and access is restored.',
          restriction,
        };
      }

      const existingAppealAt = Number(restrictionSnap.data?.appealSubmittedAtMs || 0);
      if (existingAppealAt > 0 && existingAppealAt >= restriction.restrictedAtMs) {
        return {
          __rejected: true,
          status: 409,
          code: 'APPEAL_ALREADY_SUBMITTED',
          error:
            'You have already submitted an appeal for this restriction period. Access restores automatically when the timer expires.',
          extra: { restriction },
        } satisfies TxRejection;
      }

      const appealId = `apl_${nowMs}_${crypto.randomBytes(4).toString('hex')}`;
      tx.set(
        `players/${auth.uid}/aiAdAppeals/${appealId}`,
        {
          appealId,
          uid: auth.uid,
          message,
          restrictedUntilMs: restriction.restrictedUntilMs,
          createdAtMs: nowMs,
          createdAt: new Date(nowMs),
          status: 'pending',
        },
        { requireMissing: true, serverTimestampFields: ['createdAt'] },
      );

      tx.update(`players/${auth.uid}/private/aiAdRestriction`, {
        appealSubmittedAtMs: nowMs,
        appealMessage: message,
        appealStatus: 'pending',
        updatedAtMs: nowMs,
      });

      return {
        ok: true,
        unlocked: false,
        appealId,
        message: 'Your appeal has been logged for review. Normal access automatically unlocks when the timer expires.',
        restriction: {
          ...restriction,
          appealSubmittedAtMs: nowMs,
          appealMessage: message,
        },
      };
    });

    if (isTxRejection(out)) {
      sendJson(res, out.status, {
        ok: false,
        code: out.code,
        error: out.error,
        ...(out.extra || {}),
      });
      return;
    }

    sendJson(res, 200, out);
  } catch (err) {
    handleAiAdsFailure(res, err, 'AI_AD_APPEAL_FAILED', deps);
  }
}

// ==================== GET/POST /api/ads/ai-admin ====================

export async function handleAiAdAdmin(
  req: ApiRequest,
  res: ApiResponse,
  deps?: AiAdsHandlerDeps,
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

  const env = deps?.env || process.env;
  let adminConfigured = false;
  try {
    adminConfigured = deps?.isAdminConfigured
      ? Boolean(deps.isAdminConfigured())
      : isServiceAccountConfigured();
  } catch {
    adminConfigured = false;
  }

  try {
    const createDb = deps?.createDb || getServerFirestoreAdapter;
    const db = createDb(auth.idToken);

    const authorizedAdmin = await isVerifiedAdmin(auth, db, env, adminConfigured);
    if (!authorizedAdmin) {
      sendJson(res, 403, { ok: false, code: 'ADMIN_FORBIDDEN', error: 'Admin privileges required.' });
      return;
    }

    if (!adminConfigured) {
      const diag = deps?.isAdminConfigured ? null : getAdminConfigDiagnostic().issue;
      sendJson(res, 503, {
        ok: false,
        code: 'ADMIN_NOT_CONFIGURED',
        error: 'Firebase Admin SDK service account is not configured on the server.',
        ...(diag ? { adminConfigIssue: diag } : {}),
      });
      return;
    }

    const { nowMs, dayKey, nextResetAtMs, msUntilReset } = computeResetClock(deps);

    if (req.method === 'GET') {
      const [firestoreVideos, globalSnap] = await Promise.all([
        listAllVideos(db),
        db.getDoc(`aiAdGlobalDaily/${dayKey}`),
      ]);
      const videos = mergeBuiltInAndFirestoreVideos(firestoreVideos, deps, false);
      const { inventory } = buildGlobalInventory(dayKey, globalSnap, nowMs);
      sendJson(res, 200, {
        ok: true,
        karachiDayKey: dayKey,
        serverNowMs: nowMs,
        nextResetAtMs,
        msUntilReset,
        globalInventory: inventory,
        videos,
      });
      return;
    }

    let body: Record<string, unknown>;
    try {
      body = await readJsonBody(req);
    } catch {
      sendJson(res, 400, { ok: false, code: 'INVALID_BODY', error: 'Invalid JSON payload.' });
      return;
    }

    const action = String(body.action || 'list').trim();
    if (action === 'list') {
      const [firestoreVideos, globalSnap] = await Promise.all([
        listAllVideos(db),
        db.getDoc(`aiAdGlobalDaily/${dayKey}`),
      ]);
      const videos = mergeBuiltInAndFirestoreVideos(firestoreVideos, deps, false);
      const { inventory } = buildGlobalInventory(dayKey, globalSnap, nowMs);
      sendJson(res, 200, { ok: true, globalInventory: inventory, videos });
      return;
    }

    if (action === 'upsert') {
      const rawVideo = (body.video && typeof body.video === 'object'
        ? body.video
        : body) as Record<string, unknown>;
      const id = String(rawVideo.id || '').trim().toLowerCase();
      if (!isValidAiAdVideoId(id)) {
        sendJson(res, 400, {
          ok: false,
          code: 'INVALID_VIDEO_ID',
          error: 'Video ID must be 3-64 lowercase letters, numbers, underscores, or hyphens.',
        });
        return;
      }

      const title = sanitizeText(rawVideo.title, 90);
      const description = sanitizeText(rawVideo.description, 280);
      const theme = rawVideo.theme;
      const videoUrl = sanitizeText(rawVideo.videoUrl, 1024);
      const thumbnailUrl = sanitizeText(rawVideo.thumbnailUrl, 1024);
      const durationSec = Math.round(Number(rawVideo.durationSec) || 0);
      const format = sanitizeText(rawVideo.format || inferMimeFromUrl(videoUrl) || 'video/mp4', 48);
      const codec = sanitizeText(rawVideo.codec || 'H.264 / AAC', 64);
      const resolution = sanitizeText(rawVideo.resolution || '', 32);
      const fileSizeBytes = capInt(rawVideo.fileSizeBytes, 1e10);

      if (title.length < 3) {
        sendJson(res, 400, { ok: false, code: 'INVALID_TITLE', error: 'Title must be at least 3 characters.' });
        return;
      }
      if (!isValidAiAdTheme(theme)) {
        sendJson(res, 400, { ok: false, code: 'INVALID_THEME', error: 'Invalid promotional video theme.' });
        return;
      }
      if (!isValidVideoAssetUrl(videoUrl)) {
        sendJson(res, 400, {
          ok: false,
          code: 'INVALID_VIDEO_URL',
          error: 'Video URL must be a valid HTTPS URL or /promo-videos/*.mp4|.webm local asset path.',
        });
        return;
      }
      if (!isValidThumbnailAssetUrl(thumbnailUrl)) {
        sendJson(res, 400, {
          ok: false,
          code: 'INVALID_THUMBNAIL_URL',
          error: 'Thumbnail URL must be a valid HTTPS image URL or /promo-videos|/assets/*.png|jpg|jpeg|webp asset.',
        });
        return;
      }
      if (durationSec < AI_AD_MIN_DURATION_SEC || durationSec > AI_AD_MAX_DURATION_SEC) {
        sendJson(res, 400, {
          ok: false,
          code: 'INVALID_DURATION',
          error: `Video duration must be between ${AI_AD_MIN_DURATION_SEC} and ${AI_AD_MAX_DURATION_SEC} seconds.`,
        });
        return;
      }

      const prevSnap = await db.getDoc(`aiAdVideos/${id}`);
      const prev = prevSnap.exists && prevSnap.data ? hydrateVideoDoc(id, prevSnap.data) : null;
      const mediaUnchanged = Boolean(
        prev &&
          prev.videoUrl === videoUrl &&
          prev.thumbnailUrl === thumbnailUrl &&
          prev.durationSec === durationSec,
      );

      const nextDoc: AiAdVideoMeta = {
        id,
        title,
        description,
        theme,
        videoUrl,
        thumbnailUrl,
        durationSec,
        format,
        codec,
        resolution: resolution || prev?.resolution || '',
        fileSizeBytes: fileSizeBytes || prev?.fileSizeBytes || 0,
        validationStatus: mediaUnchanged && prev ? prev.validationStatus : 'untested',
        validationErrors: mediaUnchanged && prev ? prev.validationErrors : [],
        serverCheckedAtMs: mediaUnchanged && prev ? prev.serverCheckedAtMs : 0,
        playbackTestedAtMs: mediaUnchanged && prev ? prev.playbackTestedAtMs : 0,
        published: mediaUnchanged && prev ? prev.published && isVideoReadyForPublishing(prev) : false,
        createdAtMs: prev?.createdAtMs || nowMs,
        updatedAtMs: nowMs,
      };

      await db.setDoc(`aiAdVideos/${id}`, nextDoc as unknown as Record<string, unknown>);
      sendJson(res, 200, { ok: true, video: nextDoc });
      return;
    }

    if (action === 'validate-server') {
      const videoId = String(body.videoId || '').trim();
      if (!isValidAiAdVideoId(videoId)) {
        sendJson(res, 400, { ok: false, code: 'INVALID_VIDEO_ID', error: 'Valid videoId is required.' });
        return;
      }
      const snap = await db.getDoc(`aiAdVideos/${videoId}`);
      const video = (snap.exists && snap.data ? hydrateVideoDoc(videoId, snap.data) : null) || findBuiltInVideo(videoId, deps);
      if (!video) {
        sendJson(res, 404, { ok: false, code: 'VIDEO_NOT_FOUND', error: 'Video entry not found.' });
        return;
      }

      const [videoCheck, thumbCheck] = await Promise.all([
        fetchUrlMetadataSafe(video.videoUrl, 'video', deps),
        fetchUrlMetadataSafe(video.thumbnailUrl, 'image', deps),
      ]);

      const combinedErrors = [...videoCheck.errors, ...thumbCheck.errors];
      const nextStatus = combinedErrors.length === 0 ? 'server_checked' : 'failed';
      const updated: AiAdVideoMeta = {
        ...video,
        validationStatus: nextStatus,
        validationErrors: combinedErrors,
        serverCheckedAtMs: combinedErrors.length === 0 ? nowMs : 0,
        playbackTestedAtMs: 0,
        published: false,
        fileSizeBytes: videoCheck.bytes > 0 ? videoCheck.bytes : video.fileSizeBytes,
        format: videoCheck.mimeType || video.format,
        updatedAtMs: nowMs,
      };

      await db.setDoc(`aiAdVideos/${videoId}`, updated as unknown as Record<string, unknown>);
      sendJson(res, 200, { ok: true, passed: combinedErrors.length === 0, video: updated });
      return;
    }

    if (action === 'confirm-validation') {
      const videoId = String(body.videoId || '').trim();
      const proof = (body.browserProof || {}) as Partial<AiAdBrowserCheckProof>;
      if (!isValidAiAdVideoId(videoId)) {
        sendJson(res, 400, { ok: false, code: 'INVALID_VIDEO_ID', error: 'Valid videoId is required.' });
        return;
      }
      const snap = await db.getDoc(`aiAdVideos/${videoId}`);
      const video = (snap.exists && snap.data ? hydrateVideoDoc(videoId, snap.data) : null) || findBuiltInVideo(videoId, deps);
      if (!video) {
        sendJson(res, 404, { ok: false, code: 'VIDEO_NOT_FOUND', error: 'Video entry not found.' });
        return;
      }
      if (!video.serverCheckedAtMs || video.validationErrors.length > 0) {
        sendJson(res, 400, {
          ok: false,
          code: 'SERVER_VALIDATION_REQUIRED',
          error: 'Run and pass Stage 1 server asset validation before confirming browser playback.',
        });
        return;
      }

      const width = Number(proof.width);
      const height = Number(proof.height);
      const decodedDur = Number(proof.durationSec);
      const playedSec = Number(proof.playedSeconds);
      const proofErrors: string[] = [];

      if (!Number.isFinite(width) || !Number.isFinite(height) || width < 64 || height < 64) {
        proofErrors.push('Decoded video dimensions are invalid (minimum 64x64).');
      }
      if (!Number.isFinite(decodedDur) || decodedDur < AI_AD_MIN_DURATION_SEC || decodedDur > AI_AD_MAX_DURATION_SEC) {
        proofErrors.push(`Decoded video duration must be between ${AI_AD_MIN_DURATION_SEC}s and ${AI_AD_MAX_DURATION_SEC}s.`);
      }
      if (!Number.isFinite(playedSec) || playedSec < 0.25) {
        proofErrors.push('Browser video element did not verify actual frame playback advance (>= 0.25s).');
      }

      if (proofErrors.length > 0) {
        const failed: AiAdVideoMeta = {
          ...video,
          validationStatus: 'failed',
          validationErrors: proofErrors,
          playbackTestedAtMs: 0,
          published: false,
          updatedAtMs: nowMs,
        };
        await db.setDoc(`aiAdVideos/${videoId}`, failed as unknown as Record<string, unknown>);
        sendJson(res, 400, {
          ok: false,
          code: 'BROWSER_PLAYBACK_FAILED',
          error: proofErrors[0],
          video: failed,
        });
        return;
      }

      const validated: AiAdVideoMeta = {
        ...video,
        durationSec: Math.round(decodedDur),
        resolution: `${Math.round(width)}x${Math.round(height)}`,
        validationStatus: 'validated',
        validationErrors: [],
        playbackTestedAtMs: nowMs,
        updatedAtMs: nowMs,
      };
      await db.setDoc(`aiAdVideos/${videoId}`, validated as unknown as Record<string, unknown>);
      sendJson(res, 200, { ok: true, video: validated });
      return;
    }

    if (action === 'publish' || action === 'unpublish') {
      const videoId = String(body.videoId || '').trim();
      if (!isValidAiAdVideoId(videoId)) {
        sendJson(res, 400, { ok: false, code: 'INVALID_VIDEO_ID', error: 'Valid videoId is required.' });
        return;
      }
      const snap = await db.getDoc(`aiAdVideos/${videoId}`);
      const video = (snap.exists && snap.data ? hydrateVideoDoc(videoId, snap.data) : null) || findBuiltInVideo(videoId, deps);
      if (!video) {
        sendJson(res, 404, { ok: false, code: 'VIDEO_NOT_FOUND', error: 'Video entry not found.' });
        return;
      }

      if (action === 'publish' && !isVideoReadyForPublishing(video)) {
        sendJson(res, 400, {
          ok: false,
          code: 'VIDEO_VALIDATION_REQUIRED',
          error:
            'Video cannot be published until it passes both Stage 1 Server Validation and Stage 2 Browser Playback Test.',
        });
        return;
      }

      const updated: AiAdVideoMeta = {
        ...video,
        published: action === 'publish',
        updatedAtMs: nowMs,
      };
      await db.setDoc(`aiAdVideos/${videoId}`, updated as unknown as Record<string, unknown>);
      sendJson(res, 200, { ok: true, video: updated });
      return;
    }

    if (action === 'delete') {
      const videoId = String(body.videoId || '').trim();
      if (!isValidAiAdVideoId(videoId)) {
        sendJson(res, 400, { ok: false, code: 'INVALID_VIDEO_ID', error: 'Valid videoId is required.' });
        return;
      }
      await db.deleteDoc(`aiAdVideos/${videoId}`);
      sendJson(res, 200, { ok: true, deletedId: videoId });
      return;
    }

    sendJson(res, 400, { ok: false, code: 'UNKNOWN_ADMIN_ACTION', error: `Unsupported admin action "${action}".` });
  } catch (err) {
    handleAiAdsFailure(res, err, 'AI_AD_ADMIN_ACTION_FAILED', deps);
  }
}
