import crypto from 'node:crypto';
import {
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

export const DEFAULT_BUDDY_COIN_ADMIN_EMAILS = [
  'syedmuhammad2027@gmail.com',
  'itxmuhammad2022@gmail.com',
  'geobrand2027@gmail.com',
];

export type BuddyCoinTxSource =
  | 'buddy_streak'
  | 'ad_milestone'
  | 'ad_reconcile'
  | 'event_weekly_winner'
  | 'subscription_purchase'
  | 'admin_sync';

export type BuddyCoinFlagCode =
  | 'SUSPICIOUS_BALANCE_INCREASE'
  | 'DUPLICATE_REWARD_ATTEMPT'
  | 'UNAUTHORIZED_CLIENT_CHANGE'
  | 'IMPOSSIBLE_EARNING_PATTERN';

export type BuddyCoinFlagStatus =
  | 'flagged_for_review'
  | 'reviewed_cleared'
  | 'reviewed_monitoring'
  | 'resolved';

export type BuddyCoinFlagSeverity = 'low' | 'medium' | 'high';

export interface BuddyCoinTxRecord {
  txId: string;
  uid: string;
  direction: 'earn' | 'spend';
  amount: number;
  signedDelta: number;
  source: BuddyCoinTxSource;
  sourceLabel: string;
  targetId: string;
  previousBalance: number;
  updatedBalance: number;
  createdAtMs: number;
  meta?: Record<string, unknown>;
}

export interface BuddyCoinFlagRecord {
  flagId: string;
  uid: string;
  username?: string;
  code: BuddyCoinFlagCode;
  severity: BuddyCoinFlagSeverity;
  status: BuddyCoinFlagStatus;
  reason: string;
  evidence: Record<string, unknown>;
  createdAtMs: number;
  updatedAtMs: number;
  reviewedByUid?: string;
  reviewedByEmail?: string;
  adminNote?: string;
}

export interface BuddyCoinHandlerDeps {
  verifyAuth?: (authHeader: string | undefined) => Promise<VerifiedBearerAuth | null>;
  createDb?: (idToken: string) => DbAdapter;
  isAdminConfigured?: () => boolean;
  nowFn?: () => number;
  env?: Record<string, string | undefined>;
}

class BuddyCoinServiceError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(code: string, message: string, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export function capBuddyCoins(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.max(0, Math.min(1_000_000, Math.round(n * 10) / 10));
}

function sanitizeDocId(raw: unknown, maxLen = 96): string {
  return String(raw ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, maxLen);
}

function sanitizeText(raw: unknown, maxLen = 180): string {
  return String(raw ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function sanitizeMetaMap(meta: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!meta || typeof meta !== 'object') return undefined;
  const out: Record<string, unknown> = {};
  let count = 0;
  for (const [k, v] of Object.entries(meta)) {
    if (count >= 12) break;
    const cleanKey = sanitizeDocId(k, 40);
    if (!cleanKey) continue;
    if (typeof v === 'number' && Number.isFinite(v)) {
      out[cleanKey] = v;
      count += 1;
    } else if (typeof v === 'boolean') {
      out[cleanKey] = v;
      count += 1;
    } else if (typeof v === 'string') {
      out[cleanKey] = sanitizeText(v, 96);
      count += 1;
    }
  }
  return count > 0 ? out : undefined;
}

export function makeBuddyCoinTxId(prefix: string, nowMs: number): string {
  const cleanPrefix = sanitizeDocId(prefix, 24) || 'bc';
  const suffix = crypto.randomBytes(4).toString('hex');
  return sanitizeDocId(`bc_${cleanPrefix}_${Math.floor(nowMs)}_${suffix}`, 96);
}

/**
 * Non-destructive Buddy Coins resolution:
 * - Authoritative source is `wallet.buddyCoins` once initialized.
 * - Preserves legacy balances from `save.buddyCoins` or `player.buddyCoins` ONLY when
 *   `wallet.buddyCoins` has not been set yet (missing field).
 * - Never resets or deletes an existing balance.
 */
export function resolveAuthoritativeBuddyCoins(params: {
  walletDoc?: Record<string, unknown>;
  saveDoc?: Record<string, unknown>;
  playerDoc?: Record<string, unknown>;
}): {
  authoritativeBalance: number;
  hasWalletBuddyCoins: boolean;
  walletBalance: number | null;
  saveBalance: number | null;
  playerBalance: number | null;
} {
  const w = params.walletDoc;
  const rawSave =
    params.saveDoc?.save && typeof params.saveDoc.save === 'object'
      ? (params.saveDoc.save as Record<string, unknown>)
      : undefined;
  const p = params.playerDoc;

  const hasWalletBuddyCoins = Boolean(w && 'buddyCoins' in w && w.buddyCoins !== undefined && w.buddyCoins !== null);
  const walletBalance = hasWalletBuddyCoins ? capBuddyCoins(w?.buddyCoins) : null;
  const hasSaveBuddyCoins = Boolean(rawSave && 'buddyCoins' in rawSave && rawSave.buddyCoins !== undefined && rawSave.buddyCoins !== null);
  const saveBalance = hasSaveBuddyCoins ? capBuddyCoins(rawSave?.buddyCoins) : null;
  const hasPlayerBuddyCoins = Boolean(p && 'buddyCoins' in p && p.buddyCoins !== undefined && p.buddyCoins !== null);
  const playerBalance = hasPlayerBuddyCoins ? capBuddyCoins(p?.buddyCoins) : null;

  const authoritativeBalance =
    walletBalance !== null
      ? walletBalance
      : saveBalance !== null
        ? saveBalance
        : playerBalance !== null
          ? playerBalance
          : 0;

  return {
    authoritativeBalance,
    hasWalletBuddyCoins,
    walletBalance,
    saveBalance,
    playerBalance,
  };
}

export function recordBuddyCoinTxInTx(params: {
  tx: DbTx;
  uid: string;
  txId: string;
  source: BuddyCoinTxSource;
  sourceLabel: string;
  targetId: string;
  previousBalance: number;
  updatedBalance: number;
  nowMs: number;
  meta?: Record<string, unknown>;
}): BuddyCoinTxRecord | null {
  const prev = capBuddyCoins(params.previousBalance);
  const next = capBuddyCoins(params.updatedBalance);
  const signedDelta = Math.round((next - prev) * 10) / 10;
  if (Math.abs(signedDelta) < 0.05) {
    return null;
  }

  const direction: 'earn' | 'spend' = signedDelta >= 0 ? 'earn' : 'spend';
  const amount = Math.round(Math.abs(signedDelta) * 10) / 10;
  const cleanTxId = sanitizeDocId(params.txId, 96) || makeBuddyCoinTxId(params.source, params.nowMs);
  const cleanMeta = sanitizeMetaMap(params.meta);

  const record: BuddyCoinTxRecord = {
    txId: cleanTxId,
    uid: sanitizeDocId(params.uid, 128),
    direction,
    amount,
    signedDelta,
    source: params.source,
    sourceLabel: sanitizeText(params.sourceLabel, 120) || params.source,
    targetId: sanitizeText(params.targetId, 96) || cleanTxId,
    previousBalance: prev,
    updatedBalance: next,
    createdAtMs: Math.floor(params.nowMs),
    ...(cleanMeta ? { meta: cleanMeta } : {}),
  };

  params.tx.set(
    `players/${record.uid}/buddyCoinTxs/${record.txId}`,
    {
      ...record,
      createdAt: new Date(params.nowMs),
    },
    { requireMissing: true, serverTimestampFields: ['createdAt'] },
  );

  return record;
}

export interface BuddyCoinAnomalyFinding {
  code: BuddyCoinFlagCode;
  severity: BuddyCoinFlagSeverity;
  reason: string;
  evidence: Record<string, unknown>;
}

/**
 * Evidence-based anomaly detection for Buddy Coins.
 * Strictly produces findings for admin review (`status: 'flagged_for_review'`).
 * Never confirms cheating automatically and never mutates or resets player balances.
 */
export function evaluateBuddyCoinAnomalies(params: {
  uid: string;
  nowMs: number;
  walletBalance: number | null;
  saveBalance: number | null;
  playerBalance: number | null;
  newDelta?: number;
  source?: BuddyCoinTxSource;
  duplicateAttempt?: { source: BuddyCoinTxSource; targetId: string; reason: string };
  recentTxs?: Array<{
    txId?: string;
    direction?: string;
    amount?: number;
    signedDelta?: number;
    source?: string;
    createdAtMs?: number;
  }>;
}): BuddyCoinAnomalyFinding[] {
  const findings: BuddyCoinAnomalyFinding[] = [];
  const { walletBalance, saveBalance, playerBalance, nowMs, newDelta, source, duplicateAttempt, recentTxs } = params;

  if (duplicateAttempt) {
    findings.push({
      code: 'DUPLICATE_REWARD_ATTEMPT',
      severity: 'medium',
      reason: sanitizeText(duplicateAttempt.reason, 220),
      evidence: {
        source: duplicateAttempt.source,
        targetId: sanitizeText(duplicateAttempt.targetId, 96),
        detectedAtMs: Math.floor(nowMs),
      },
    });
  }

  // Detect unexplained divergence between client-accessible save or player doc and authoritative wallet
  if (walletBalance !== null && saveBalance !== null && Math.abs(saveBalance - walletBalance) >= 0.5) {
    const isIncrease = saveBalance > walletBalance;
    findings.push({
      code: isIncrease ? 'UNAUTHORIZED_CLIENT_CHANGE' : 'SUSPICIOUS_BALANCE_INCREASE',
      severity: saveBalance - walletBalance >= 10 ? 'high' : 'medium',
      reason: isIncrease
        ? `Save document buddyCoins (${saveBalance}) exceeded authoritative wallet (${walletBalance}).`
        : `Save document buddyCoins (${saveBalance}) diverged from authoritative wallet (${walletBalance}).`,
      evidence: {
        walletBalance,
        saveBalance,
        delta: Math.round((saveBalance - walletBalance) * 10) / 10,
      },
    });
  }

  if (walletBalance !== null && playerBalance !== null && Math.abs(playerBalance - walletBalance) >= 0.5) {
    if (playerBalance > walletBalance) {
      findings.push({
        code: 'UNAUTHORIZED_CLIENT_CHANGE',
        severity: playerBalance - walletBalance >= 10 ? 'high' : 'medium',
        reason: `Public profile buddyCoins (${playerBalance}) exceeded authoritative wallet (${walletBalance}).`,
        evidence: {
          walletBalance,
          playerBalance,
          delta: Math.round((playerBalance - walletBalance) * 10) / 10,
        },
      });
    }
  }

  // Flag suspiciously large single increase above legitimate single-event maximum (10 BC weekly winner)
  if (typeof newDelta === 'number' && newDelta > 10.1) {
    findings.push({
      code: 'SUSPICIOUS_BALANCE_INCREASE',
      severity: 'high',
      reason: `Single transaction attempted Buddy Coins increase of +${newDelta} (exceeds max single reward).`,
      evidence: {
        newDelta,
        source: source || 'unknown',
      },
    });
  }

  // Analyze recent 24-hour earning velocity for impossible earning patterns
  if (Array.isArray(recentTxs) && recentTxs.length > 0) {
    const cutoff24h = nowMs - 86_400_000;
    let earned24h = typeof newDelta === 'number' && newDelta > 0 ? newDelta : 0;
    let streakEarns24h = source === 'buddy_streak' && (newDelta || 0) > 0 ? 1 : 0;
    let adEarns24h = source === 'ad_milestone' && (newDelta || 0) > 0 ? 1 : 0;

    for (const t of recentTxs) {
      const ts = Number(t.createdAtMs || 0);
      if (ts < cutoff24h) continue;
      if (t.direction === 'earn' || Number(t.signedDelta || 0) > 0) {
        earned24h += Math.abs(Number(t.amount ?? t.signedDelta ?? 0));
        if (t.source === 'buddy_streak') streakEarns24h += 1;
        if (t.source === 'ad_milestone') adEarns24h += 1;
      }
    }

    // Legitimate max in 24h: +1 buddy_streak + 5 ad_milestone (+10 weekly winner once/week = 16 BC/day)
    if (streakEarns24h > 2 || adEarns24h > 2 || earned24h > 20) {
      findings.push({
        code: 'IMPOSSIBLE_EARNING_PATTERN',
        severity: earned24h > 25 || streakEarns24h > 3 ? 'high' : 'medium',
        reason: `Unusual 24h Buddy Coins earning pattern detected (+${Math.round(earned24h * 10) / 10} BC across 24h; streak claims=${streakEarns24h}, ad claims=${adEarns24h}).`,
        evidence: {
          earned24h: Math.round(earned24h * 10) / 10,
          streakEarns24h,
          adEarns24h,
          windowMs: 86_400_000,
        },
      });
    }
  }

  return findings;
}

export async function writeBuddyCoinFlagsSafe(params: {
  db: DbAdapter;
  uid: string;
  username?: string;
  findings: BuddyCoinAnomalyFinding[];
  nowMs: number;
  canWriteServerDocs: boolean;
}): Promise<void> {
  if (!params.canWriteServerDocs || params.findings.length === 0) return;
  const uid = sanitizeDocId(params.uid, 128);
  if (!uid) return;
  const dayKey = karachiDayKey(params.nowMs);
  const username = sanitizeText(params.username, 24);

  for (const f of params.findings) {
    const flagId = sanitizeDocId(`bcf_${uid}_${f.code}_${dayKey}`, 96);
    try {
      const existingSnap = await params.db.getDoc(`buddyCoinFlags/${flagId}`);
      const prev = existingSnap.exists && existingSnap.data ? existingSnap.data : null;
      const existingStatus = String(prev?.status || '') as BuddyCoinFlagStatus;
      // Preserve admin resolution unless a fresh anomaly recurs on a cleared flag
      const nextStatus: BuddyCoinFlagStatus =
        existingStatus === 'reviewed_monitoring' || existingStatus === 'flagged_for_review'
          ? existingStatus
          : 'flagged_for_review';

      const docPayload: Record<string, unknown> = {
        flagId,
        uid,
        ...(username ? { username } : prev?.username ? { username: prev.username } : {}),
        code: f.code,
        severity: f.severity,
        status: nextStatus,
        reason: f.reason,
        evidence: f.evidence,
        createdAtMs: typeof prev?.createdAtMs === 'number' ? prev.createdAtMs : Math.floor(params.nowMs),
        updatedAtMs: Math.floor(params.nowMs),
        ...(prev?.reviewedByUid ? { reviewedByUid: prev.reviewedByUid } : {}),
        ...(prev?.reviewedByEmail ? { reviewedByEmail: prev.reviewedByEmail } : {}),
        ...(prev?.adminNote ? { adminNote: prev.adminNote } : {}),
      };
      await params.db.setDoc(`buddyCoinFlags/${flagId}`, docPayload);
    } catch {
      // Never let audit logging break gameplay actions
    }
  }
}

export async function readRecentBuddyCoinTxsSafe(
  db: DbAdapter,
  uid: string,
  limitCount = 25,
): Promise<BuddyCoinTxRecord[]> {
  try {
    const rows = await db.queryCollection(`players/${sanitizeDocId(uid, 128)}/buddyCoinTxs`, {
      orderByField: 'createdAtMs',
      direction: 'DESC',
      limit: Math.max(1, Math.min(50, Math.floor(limitCount))),
    });
    return rows.map((r) => ({
      txId: String(r.data.txId || r.id),
      uid: String(r.data.uid || uid),
      direction: r.data.direction === 'spend' ? 'spend' : 'earn',
      amount: capBuddyCoins(r.data.amount),
      signedDelta: Number(r.data.signedDelta || 0),
      source: (String(r.data.source || 'admin_sync') as BuddyCoinTxSource),
      sourceLabel: String(r.data.sourceLabel || r.data.source || 'Buddy Coins'),
      targetId: String(r.data.targetId || ''),
      previousBalance: capBuddyCoins(r.data.previousBalance),
      updatedBalance: capBuddyCoins(r.data.updatedBalance),
      createdAtMs: Math.max(0, Math.floor(Number(r.data.createdAtMs) || 0)),
      ...(r.data.meta && typeof r.data.meta === 'object'
        ? { meta: r.data.meta as Record<string, unknown> }
        : {}),
    }));
  } catch {
    return [];
  }
}

export function buildBuddyCoinAdminEmailSet(env: Record<string, string | undefined>): Set<string> {
  const out = new Set<string>(DEFAULT_BUDDY_COIN_ADMIN_EMAILS);
  for (const key of ['BUDDY_COIN_ADMIN_EMAILS', 'EVENT_ADMIN_EMAILS', 'AI_ADS_ADMIN_EMAILS']) {
    const raw = String(env[key] || '').trim();
    if (!raw) continue;
    for (const part of raw.split(',')) {
      const clean = part.trim().toLowerCase();
      if (clean) out.add(clean);
    }
  }
  return out;
}

export function buildBuddyCoinAdminUidSet(env: Record<string, string | undefined>): Set<string> {
  const out = new Set<string>();
  for (const key of ['BUDDY_COIN_ADMIN_UIDS', 'EVENT_ADMIN_UIDS', 'AI_ADS_ADMIN_UIDS']) {
    const raw = String(env[key] || '').trim();
    if (!raw) continue;
    for (const part of raw.split(',')) {
      const clean = part.trim();
      if (clean) out.add(clean);
    }
  }
  return out;
}

export async function isBuddyCoinAdminUser(
  auth: VerifiedBearerAuth,
  db: DbAdapter,
  env: Record<string, string | undefined>,
  canWriteServerDocs: boolean,
): Promise<boolean> {
  if (buildBuddyCoinAdminUidSet(env).has(auth.uid)) return true;
  if (auth.email && buildBuddyCoinAdminEmailSet(env).has(auth.email.toLowerCase())) {
    return true;
  }
  if (!canWriteServerDocs) return false;
  try {
    const snap = await db.getDoc(`admins/${auth.uid}`);
    return Boolean(snap.exists && snap.data?.enabled === true);
  } catch {
    return false;
  }
}

function hasServerAdminPrivileges(deps?: BuddyCoinHandlerDeps): boolean {
  if (deps?.isAdminConfigured) return Boolean(deps.isAdminConfigured());
  if (deps?.createDb) return true;
  try {
    return isServiceAccountConfigured();
  } catch {
    return false;
  }
}

async function prepareRequest(
  req: ApiRequest,
  res: ApiResponse,
  allowedMethods: readonly string[],
  deps?: BuddyCoinHandlerDeps,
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
  if (!allowedMethods.includes(String(req.method || '').toUpperCase())) {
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
  if (req.method === 'POST') {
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

  if (!hasServerAdminPrivileges(deps)) {
    const diag = getAdminConfigDiagnostic();
    sendJson(res, 503, {
      ok: false,
      code: 'ADMIN_NOT_CONFIGURED',
      error:
        diag.issue ||
        'Server Firebase Admin credentials are missing. Configure FIREBASE_PROJECT_ID=pakora-tab and FIREBASE_SERVICE_ACCOUNT_JSON in Vercel Environment Variables.',
      adminConfigIssue: diag.issue,
    });
    return null;
  }

  const createDb = deps?.createDb || getServerFirestoreAdapter;
  return { auth, body, db: createDb(auth.idToken) };
}

function handleFailure(
  res: ApiResponse,
  err: unknown,
  fallbackCode: string,
  deps?: BuddyCoinHandlerDeps,
): void {
  if (err instanceof BuddyCoinServiceError) {
    sendJson(res, err.status, { ok: false, code: err.code, error: err.message });
    return;
  }
  if (isFirestoreAuthTokenError(err)) {
    sendJson(res, 401, { ok: false, code: 'UNAUTHENTICATED', error: 'Authentication expired.' });
    return;
  }
  if (isFirebaseAdminCredentialError(err)) {
    recordAdminCredentialFailure(err);
    const diag = getAdminConfigDiagnostic();
    sendJson(res, 503, {
      ok: false,
      code: 'ADMIN_NOT_CONFIGURED',
      error: diag.issue || 'Firebase Admin SDK credentials invalid on server.',
      adminConfigIssue: diag.issue,
    });
    return;
  }
  if (isFirestorePermissionDenied(err)) {
    if (!hasServerAdminPrivileges(deps)) {
      const diag = getAdminConfigDiagnostic();
      sendJson(res, 503, {
        ok: false,
        code: 'ADMIN_NOT_CONFIGURED',
        error: diag.issue || 'Firebase Admin SDK is not configured.',
        adminConfigIssue: diag.issue,
      });
      return;
    }
    sendJson(res, 403, { ok: false, code: 'FIRESTORE_PERMISSION_DENIED', error: 'Access denied.' });
    return;
  }
  sendJson(res, 500, {
    ok: false,
    code: fallbackCode,
    error: err instanceof Error ? err.message : 'Buddy Coins service failed.',
  });
}

// ==================== 1. SERVER-AUTHORITATIVE BUDDY STREAK +1 BC CLAIM ====================

export async function handleClaimBuddyStreak(
  req: ApiRequest,
  res: ApiResponse,
  deps?: BuddyCoinHandlerDeps,
): Promise<void> {
  const prep = await prepareRequest(req, res, ['POST'], deps);
  if (!prep) return;
  const { auth, body, db } = prep;
  const nowMs = (deps?.nowFn || Date.now)();
  const canWriteServerDocs = hasServerAdminPrivileges(deps);

  try {
    const todayKey = karachiDayKey(nowMs);
    const candidatePairIds = new Set<string>();
    const rawPairId = sanitizeDocId(body.pairId, 260);
    if (rawPairId && rawPairId.includes('_')) {
      candidatePairIds.add(rawPairId);
    }

    const friendUidsRaw = Array.isArray(body.friendUids) ? body.friendUids : [];
    for (const f of friendUidsRaw.slice(0, 60)) {
      const fUid = sanitizeDocId(f, 128);
      if (fUid && fUid !== auth.uid) {
        candidatePairIds.add(pairIdFor(auth.uid, fUid));
      }
    }

    if (candidatePairIds.size === 0 && db.queryArrayContains) {
      const rows = await db.queryArrayContains('buddyStreaks', 'users', auth.uid, 60).catch(() => []);
      for (const r of rows) {
        if (r.id) candidatePairIds.add(r.id);
      }
    }

    const recentTxs = await readRecentBuddyCoinTxsSafe(db, auth.uid, 25);
    const explicitClaim = Boolean(body.explicitClaim);
    const txId = sanitizeDocId(body.txId, 96) || makeBuddyCoinTxId('streak', nowMs);

    let auditUsername = '';
    let duplicateInfo: { source: BuddyCoinTxSource; targetId: string; reason: string } | undefined;
    let deltaForAudit = 0;
    let preWalletBalanceSnapshot: number | null = null;
    let saveBalanceSnapshot: number | null = null;
    let playerBalanceSnapshot: number | null = null;

    const out = await db.runTransaction(async (tx) => {
      const [claimSnap, walletSnap, saveSnap, playerSnap] = await Promise.all([
        tx.get(`players/${auth.uid}/buddyCoinClaims/${todayKey}`),
        tx.get(`players/${auth.uid}/private/wallet`),
        tx.get(`saves/${auth.uid}`),
        tx.get(`players/${auth.uid}`),
      ]);

      const resolved = resolveAuthoritativeBuddyCoins({
        walletDoc: walletSnap.data,
        saveDoc: saveSnap.data,
        playerDoc: playerSnap.data,
      });
      auditUsername = sanitizeText(playerSnap.data?.username, 24);
      preWalletBalanceSnapshot = resolved.walletBalance;
      saveBalanceSnapshot = resolved.saveBalance;
      playerBalanceSnapshot = resolved.playerBalance;

      let buddyCoins = resolved.authoritativeBalance;
      let walletRev =
        walletSnap.exists && Number.isFinite(Number(walletSnap.data?.rev))
          ? Math.max(1, Math.floor(Number(walletSnap.data?.rev)))
          : undefined;

      // Keep public profile synced non-destructively if missing/stale
      if (playerSnap.exists && resolved.playerBalance !== buddyCoins) {
        tx.update(`players/${auth.uid}`, { buddyCoins });
      }

      if (claimSnap.exists) {
        if (explicitClaim) {
          duplicateInfo = {
            source: 'buddy_streak',
            targetId: todayKey,
            reason: `Repeated explicit buddy streak claim attempted for ${todayKey}.`,
          };
        }
        return {
          ok: true,
          todayKey,
          buddyCoins,
          awardedToday: false,
          alreadyClaimedToday: true,
          ...(walletRev !== undefined ? { walletRev } : {}),
        };
      }

      const pairList = Array.from(candidatePairIds).slice(0, 50);
      if (pairList.length === 0 || !walletSnap.exists) {
        return {
          ok: true,
          todayKey,
          buddyCoins,
          awardedToday: false,
          alreadyClaimedToday: false,
          ...(walletRev !== undefined ? { walletRev } : {}),
        };
      }

      const [streakSnaps, friendSnaps] = await Promise.all([
        Promise.all(pairList.map((pid) => tx.get(`buddyStreaks/${pid}`))),
        Promise.all(pairList.map((pid) => tx.get(`friendships/${pid}`))),
      ]);

      let eligiblePairId = '';
      for (let i = 0; i < pairList.length; i += 1) {
        const pid = pairList[i];
        const fSnap = friendSnaps[i];
        const sSnap = streakSnaps[i];
        if (!fSnap.exists || !sSnap.exists || !sSnap.data) continue;
        const streak = sSnap.data as unknown as BuddyStreakInfo;
        const users: string[] = Array.isArray(streak.users) ? streak.users.map((u) => String(u)) : [];
        if (!users.includes(auth.uid)) continue;
        const sentToday = streak.sentTodayByUser && typeof streak.sentTodayByUser === 'object'
          ? Boolean((streak.sentTodayByUser as Record<string, unknown>)[auth.uid])
          : false;
        if (
          streak.lastCompletedDay === todayKey &&
          streak.dayActivityDay === todayKey &&
          sentToday
        ) {
          eligiblePairId = pid;
          break;
        }
      }

      if (!eligiblePairId) {
        return {
          ok: true,
          todayKey,
          buddyCoins,
          awardedToday: false,
          alreadyClaimedToday: false,
          ...(walletRev !== undefined ? { walletRev } : {}),
        };
      }

      const prevBalance = buddyCoins;
      const nextBalance = Math.min(1_000_000, Math.round((prevBalance + 1) * 10) / 10);
      const nextRev = Math.min(1e9, (walletRev ?? 1) + 1);
      deltaForAudit = 1;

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
          buddyCoins: nextBalance,
          lastBuddyClaimDay: todayKey,
          rev: nextRev,
          t: new Date(nowMs),
        },
        { serverTimestampFields: ['t'] },
      );

      if (saveSnap.exists) {
        tx.update(`saves/${auth.uid}`, { 'save.buddyCoins': nextBalance });
      }
      if (playerSnap.exists) {
        tx.update(`players/${auth.uid}`, { buddyCoins: nextBalance });
      }

      recordBuddyCoinTxInTx({
        tx,
        uid: auth.uid,
        txId: `streak_${todayKey}_${auth.uid.slice(0, 12)}`,
        source: 'buddy_streak',
        sourceLabel: `Mutual Buddy Streak (${todayKey})`,
        targetId: eligiblePairId,
        previousBalance: prevBalance,
        updatedBalance: nextBalance,
        nowMs,
        meta: { dayKey: todayKey, pairId: eligiblePairId, clientTxId: txId },
      });

      return {
        ok: true,
        todayKey,
        buddyCoins: nextBalance,
        nextBuddyCoins: nextBalance,
        awardedToday: true,
        alreadyClaimedToday: true,
        eligiblePairId,
        walletRev: nextRev,
      };
    });

    const findings = evaluateBuddyCoinAnomalies({
      uid: auth.uid,
      nowMs,
      walletBalance: preWalletBalanceSnapshot,
      saveBalance: saveBalanceSnapshot,
      playerBalance: playerBalanceSnapshot,
      newDelta: deltaForAudit,
      source: 'buddy_streak',
      duplicateAttempt: duplicateInfo,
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

    sendJson(res, 200, out);
  } catch (err) {
    handleFailure(res, err, 'CLAIM_BUDDY_STREAK_FAILED', deps);
  }
}

// ==================== 2. NON-DESTRUCTIVE BUDDY COINS SYNC & AUDIT ====================

export async function handleSyncBuddyCoins(
  req: ApiRequest,
  res: ApiResponse,
  deps?: BuddyCoinHandlerDeps,
): Promise<void> {
  const prep = await prepareRequest(req, res, ['POST'], deps);
  if (!prep) return;
  const { auth, db } = prep;
  const nowMs = (deps?.nowFn || Date.now)();
  const env = deps?.env || process.env;
  const canWriteServerDocs = hasServerAdminPrivileges(deps);

  try {
    const [recentTxs, isAdmin] = await Promise.all([
      readRecentBuddyCoinTxsSafe(db, auth.uid, 25),
      isBuddyCoinAdminUser(auth, db, env, canWriteServerDocs),
    ]);

    let username = '';
    let resolvedAudit: ReturnType<typeof resolveAuthoritativeBuddyCoins> | null = null;

    const out = await db.runTransaction(async (tx) => {
      const [walletSnap, saveSnap, playerSnap] = await Promise.all([
        tx.get(`players/${auth.uid}/private/wallet`),
        tx.get(`saves/${auth.uid}`),
        tx.get(`players/${auth.uid}`),
      ]);

      const resolved = resolveAuthoritativeBuddyCoins({
        walletDoc: walletSnap.data,
        saveDoc: saveSnap.data,
        playerDoc: playerSnap.data,
      });
      resolvedAudit = resolved;
      username = sanitizeText(playerSnap.data?.username, 24);

      const authBalance = resolved.authoritativeBalance;
      const walletRev =
        walletSnap.exists && Number.isFinite(Number(walletSnap.data?.rev))
          ? Math.max(1, Math.floor(Number(walletSnap.data?.rev)))
          : 1;

      let reconciled = false;

      if (walletSnap.exists && !resolved.hasWalletBuddyCoins) {
        // Legacy wallet missing buddyCoins field: non-destructively hydrate from save/player
        tx.update(`players/${auth.uid}/private/wallet`, { buddyCoins: authBalance });
        reconciled = true;
      }
      if (playerSnap.exists && resolved.playerBalance !== authBalance) {
        tx.update(`players/${auth.uid}`, { buddyCoins: authBalance });
        reconciled = true;
      }
      if (saveSnap.exists && resolved.saveBalance !== authBalance) {
        // Align save copy to authoritative wallet without ever resetting wallet
        tx.update(`saves/${auth.uid}`, { 'save.buddyCoins': authBalance });
        reconciled = true;
      }

      return {
        ok: true,
        buddyCoins: authBalance,
        walletRev,
        reconciled,
        isAdmin,
      };
    });

    if (resolvedAudit) {
      const auditSnapshot = resolvedAudit as ReturnType<typeof resolveAuthoritativeBuddyCoins>;
      const findings = evaluateBuddyCoinAnomalies({
        uid: auth.uid,
        nowMs,
        walletBalance: auditSnapshot.walletBalance,
        saveBalance: auditSnapshot.saveBalance,
        playerBalance: auditSnapshot.playerBalance,
        recentTxs,
      });
      await writeBuddyCoinFlagsSafe({
        db,
        uid: auth.uid,
        username,
        findings,
        nowMs,
        canWriteServerDocs,
      });
    }

    sendJson(res, 200, out);
  } catch (err) {
    handleFailure(res, err, 'SYNC_BUDDY_COINS_FAILED', deps);
  }
}

// ==================== 3. ADMIN BUDDY COINS & ANTI-CHEAT INSPECTOR ====================

export async function handleBuddyCoinAdmin(
  req: ApiRequest,
  res: ApiResponse,
  deps?: BuddyCoinHandlerDeps,
): Promise<void> {
  const prep = await prepareRequest(req, res, ['GET', 'POST'], deps);
  if (!prep) return;
  const { auth, body, db } = prep;
  const nowMs = (deps?.nowFn || Date.now)();
  const env = deps?.env || process.env;
  const canWriteServerDocs = hasServerAdminPrivileges(deps);

  try {
    const adminAllowed = await isBuddyCoinAdminUser(auth, db, env, canWriteServerDocs);
    if (!adminAllowed) {
      throw new BuddyCoinServiceError(
        'ADMIN_REQUIRED',
        'Administrator privileges are required to inspect Buddy Coins audit data.',
        403,
      );
    }

    if (req.method === 'POST') {
      const flagId = sanitizeDocId(body.flagId, 96);
      const nextStatusRaw = String(body.status || '').trim();
      const allowedStatuses: BuddyCoinFlagStatus[] = [
        'flagged_for_review',
        'reviewed_cleared',
        'reviewed_monitoring',
        'resolved',
      ];
      if (!flagId || !allowedStatuses.includes(nextStatusRaw as BuddyCoinFlagStatus)) {
        throw new BuddyCoinServiceError('INVALID_FLAG_UPDATE', 'Invalid flag ID or review status.', 400);
      }
      const nextStatus = nextStatusRaw as BuddyCoinFlagStatus;
      const adminNote = sanitizeText(body.adminNote, 240);

      const snap = await db.getDoc(`buddyCoinFlags/${flagId}`);
      if (!snap.exists || !snap.data) {
        throw new BuddyCoinServiceError('FLAG_NOT_FOUND', 'Audit flag not found.', 404);
      }

      const updated: Record<string, unknown> = {
        ...snap.data,
        status: nextStatus,
        reviewedByUid: auth.uid,
        ...(auth.email ? { reviewedByEmail: auth.email } : {}),
        ...(adminNote ? { adminNote } : {}),
        updatedAtMs: Math.floor(nowMs),
      };
      await db.setDoc(`buddyCoinFlags/${flagId}`, updated);

      sendJson(res, 200, {
        ok: true,
        flag: updated,
      });
      return;
    }

    // GET: list recent flagged events + optional player lookup (UID or username)
    const lookupRaw = sanitizeText(getQueryParam(req, 'lookup'), 128);
    const flagRows = await db
      .queryCollection('buddyCoinFlags', {
        orderByField: 'updatedAtMs',
        direction: 'DESC',
        limit: 50,
      })
      .catch(() => []);
    const flags = flagRows.map((r) => ({ ...r.data, flagId: String(r.data.flagId || r.id) }));

    let playerInspection: Record<string, unknown> | null = null;
    if (lookupRaw) {
      let targetUid = '';
      if (/^[a-zA-Z0-9_-]{3,128}$/.test(lookupRaw)) {
        const directPlayer = await db.getDoc(`players/${lookupRaw}`).catch(() => ({ exists: false } as DbDocSnapshot));
        if (directPlayer.exists) {
          targetUid = lookupRaw;
        }
      }
      if (!targetUid) {
        const lower = lookupRaw.toLowerCase().replace(/[^a-z0-9_]/g, '');
        if (lower.length >= 3 && lower.length <= 16) {
          const unameSnap = await db.getDoc(`usernames/${lower}`).catch(() => ({ exists: false } as DbDocSnapshot));
          if (unameSnap.exists && typeof unameSnap.data?.uid === 'string') {
            targetUid = sanitizeDocId(unameSnap.data.uid, 128);
          }
        }
      }

      if (targetUid) {
        const [playerSnap, walletSnap, saveSnap, transactions] = await Promise.all([
          db.getDoc(`players/${targetUid}`),
          db.getDoc(`players/${targetUid}/private/wallet`),
          db.getDoc(`saves/${targetUid}`),
          readRecentBuddyCoinTxsSafe(db, targetUid, 50),
        ]);
        const resolved = resolveAuthoritativeBuddyCoins({
          walletDoc: walletSnap.data,
          saveDoc: saveSnap.data,
          playerDoc: playerSnap.data,
        });
        const playerFlags = flags.filter((f) => String((f as Record<string, unknown>).uid || '') === targetUid);
        playerInspection = {
          uid: targetUid,
          found: playerSnap.exists || walletSnap.exists,
          username: sanitizeText(playerSnap.data?.username, 24) || 'Unknown',
          countryName: sanitizeText(playerSnap.data?.countryName, 64) || '',
          authoritativeBuddyCoins: resolved.authoritativeBalance,
          walletBuddyCoins: resolved.walletBalance,
          publicProfileBuddyCoins: resolved.playerBalance,
          saveBuddyCoins: resolved.saveBalance,
          inSync:
            (resolved.playerBalance === null || resolved.playerBalance === resolved.authoritativeBalance) &&
            (resolved.saveBalance === null || resolved.saveBalance === resolved.authoritativeBalance),
          transactions,
          flags: playerFlags,
        };
      } else {
        playerInspection = {
          uid: lookupRaw,
          found: false,
          transactions: [],
          flags: [],
        };
      }
    }

    sendJson(res, 200, {
      ok: true,
      serverNowMs: Math.floor(nowMs),
      flags,
      playerInspection,
    });
  } catch (err) {
    handleFailure(res, err, 'BUDDY_COIN_ADMIN_FAILED', deps);
  }
}
