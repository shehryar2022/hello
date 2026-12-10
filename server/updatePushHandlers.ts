import crypto from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import type { Messaging, MulticastMessage } from 'firebase-admin/messaging';
import { CURRENT_APP_VERSION, getLatestChangelogEntry } from '../src/game/changelog.js';
import { parseVersionManifest, type VersionManifest } from '../src/game/versionCheck.js';
import {
  getAdminDb,
  getFirebaseAdminApp,
  isFirebaseAdminCredentialError,
  isServiceAccountConfigured,
} from './firebaseAdmin.js';
import {
  applyCorsHeaders,
  readJsonBody,
  sendEmpty,
  sendJson,
  type ApiRequest,
  type ApiResponse,
} from './httpHelpers.js';

const DEFAULT_PUBLIC_ORIGIN = 'https://countryeconomysimulator.vercel.app';
const RELEASE_META_COLLECTION = 'appMeta';
const RELEASE_META_DOC = 'productionRelease';
const PUSH_DEVICES_COLLECTION = 'pushDevices';
const MAX_PUSH_DEVICES_PER_SEND = 500;
const NOTIFY_COOLDOWN_MS = 60_000;
const WEBHOOK_RATE_WINDOW_MS = 60_000;
const WEBHOOK_RATE_MAX_REQUESTS = 20;

const webhookRequestTimestamps: number[] = [];

export interface DeploymentEventAssessment {
  shouldNotify: boolean;
  source: 'github_deployment_status' | 'vercel_webhook' | 'ci_webhook' | 'unknown';
  reason: string;
  environment: string;
  state: string;
}

export interface UpdatePushDependencies {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  db?: Firestore;
  messaging?: Pick<Messaging, 'sendEachForMulticast'>;
  nowMs?: () => number;
}

function getHeader(req: ApiRequest, name: string): string {
  const raw = req.headers?.[name.toLowerCase()];
  if (Array.isArray(raw)) return String(raw[0] || '').trim();
  return typeof raw === 'string' ? raw.trim() : '';
}

function timingSafeEqualsText(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function isUpdateWebhookConfigured(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return Boolean(
    (env.UPDATE_WEBHOOK_SECRET || '').trim() ||
      (env.GITHUB_WEBHOOK_SECRET || '').trim() ||
      (env.VERCEL_WEBHOOK_SECRET || '').trim(),
  );
}

export function verifyUpdateWebhookAuth(
  req: ApiRequest,
  rawBodyText: string,
  env: Record<string, string | undefined> = process.env,
): { ok: boolean; status: number; code: string; error: string } {
  const sharedSecret = (env.UPDATE_WEBHOOK_SECRET || '').trim();
  const githubSecret = (env.GITHUB_WEBHOOK_SECRET || '').trim();
  const vercelSecret = (env.VERCEL_WEBHOOK_SECRET || '').trim();

  if (!sharedSecret && !githubSecret && !vercelSecret) {
    return {
      ok: false,
      status: 503,
      code: 'WEBHOOK_SECRET_NOT_CONFIGURED',
      error: 'Server update webhook secret is not configured.',
    };
  }

  // 1. Direct shared Bearer / X-Webhook-Secret (used by free GitHub Actions CI workflow)
  if (sharedSecret) {
    const authHdr = getHeader(req, 'authorization');
    const bearer = authHdr.startsWith('Bearer ') ? authHdr.slice(7).trim() : '';
    const hdrSecret = getHeader(req, 'x-webhook-secret') || getHeader(req, 'x-update-webhook-secret');
    const candidate = bearer || hdrSecret;
    if (candidate && timingSafeEqualsText(candidate, sharedSecret)) {
      return { ok: true, status: 200, code: 'OK', error: '' };
    }
  }

  // 2. GitHub webhook HMAC-SHA256 (x-hub-signature-256: sha256=...)
  if (githubSecret) {
    const ghSig = getHeader(req, 'x-hub-signature-256');
    if (ghSig.startsWith('sha256=') && rawBodyText) {
      const digest = `sha256=${crypto
        .createHmac('sha256', githubSecret)
        .update(rawBodyText, 'utf8')
        .digest('hex')}`;
      if (timingSafeEqualsText(ghSig, digest)) {
        return { ok: true, status: 200, code: 'OK', error: '' };
      }
    }
  }

  // 3. Vercel webhook HMAC-SHA1 (x-vercel-signature)
  if (vercelSecret) {
    const vercelSig = getHeader(req, 'x-vercel-signature');
    if (vercelSig && rawBodyText) {
      const digest = crypto
        .createHmac('sha1', vercelSecret)
        .update(rawBodyText, 'utf8')
        .digest('hex');
      if (timingSafeEqualsText(vercelSig, digest)) {
        return { ok: true, status: 200, code: 'OK', error: '' };
      }
    }
  }

  return {
    ok: false,
    status: 401,
    code: 'UNAUTHORIZED_WEBHOOK',
    error: 'Invalid or missing webhook authorization.',
  };
}

function isPrivateOrBlockedHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase();
  if (!h) return true;
  if (h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]') return true;
  if (h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (/^10\./.test(h) || /^192\.168\./.test(h) || /^169\.254\./.test(h) || /^127\./.test(h)) {
    return true;
  }
  const match172 = /^172\.(\d{1,3})\./.exec(h);
  if (match172) {
    const second = Number(match172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

export function resolveAllowlistedPublicOrigin(
  env: Record<string, string | undefined> = process.env,
): string {
  const configured = (env.APP_PUBLIC_ORIGIN || DEFAULT_PUBLIC_ORIGIN).trim();
  const allowLocalTestOrigin = env.ALLOW_LOCAL_ORIGIN === '1';
  try {
    const parsed = new URL(configured);
    if (allowLocalTestOrigin && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')) {
      return `${parsed.protocol}//${parsed.host}`;
    }
    if (parsed.protocol !== 'https:' || isPrivateOrBlockedHost(parsed.hostname)) {
      return DEFAULT_PUBLIC_ORIGIN;
    }
    return `https://${parsed.host}`;
  } catch {
    return DEFAULT_PUBLIC_ORIGIN;
  }
}

export function assessDeploymentWebhookPayload(
  payload: Record<string, unknown>,
): DeploymentEventAssessment {
  // 1. GitHub deployment_status event
  const ghStatus = payload.deployment_status as Record<string, unknown> | undefined;
  const ghDeployment = payload.deployment as Record<string, unknown> | undefined;
  if (ghStatus && typeof ghStatus === 'object') {
    const state = String(ghStatus.state || '').trim().toLowerCase();
    const env = String(ghStatus.environment || ghDeployment?.environment || '')
      .trim()
      .toLowerCase();
    if (env !== 'production') {
      return {
        shouldNotify: false,
        source: 'github_deployment_status',
        reason: 'non_production_environment',
        environment: env || 'unknown',
        state: state || 'unknown',
      };
    }
    if (state !== 'success') {
      return {
        shouldNotify: false,
        source: 'github_deployment_status',
        reason: 'deployment_not_successful',
        environment: env,
        state: state || 'unknown',
      };
    }
    return {
      shouldNotify: true,
      source: 'github_deployment_status',
      reason: 'production_success',
      environment: 'production',
      state: 'success',
    };
  }

  // 2. Vercel deployment webhook format
  const eventType = String(payload.type || '').trim().toLowerCase();
  const vercelInner = payload.payload as Record<string, unknown> | undefined;
  if (eventType.startsWith('deployment.') || vercelInner?.deployment) {
    const innerDep = (vercelInner?.deployment || {}) as Record<string, unknown>;
    const target = String(
      vercelInner?.target || innerDep.target || payload.target || '',
    )
      .trim()
      .toLowerCase();
    if (target !== 'production') {
      return {
        shouldNotify: false,
        source: 'vercel_webhook',
        reason: 'non_production_environment',
        environment: target || 'preview',
        state: eventType || 'unknown',
      };
    }
    if (eventType !== 'deployment.succeeded' && eventType !== 'deployment.ready') {
      return {
        shouldNotify: false,
        source: 'vercel_webhook',
        reason: 'deployment_not_successful',
        environment: target,
        state: eventType || 'unknown',
      };
    }
    return {
      shouldNotify: true,
      source: 'vercel_webhook',
      reason: 'production_success',
      environment: 'production',
      state: 'success',
    };
  }

  // 3. Consolidated CI / GitHub Actions JSON payload
  const env = String(payload.environment || payload.target || '').trim().toLowerCase();
  const state = String(payload.state || payload.status || '').trim().toLowerCase();
  if (!env && !state) {
    return {
      shouldNotify: false,
      source: 'unknown',
      reason: 'unrecognized_payload',
      environment: 'unknown',
      state: 'unknown',
    };
  }
  if (env !== 'production') {
    return {
      shouldNotify: false,
      source: 'ci_webhook',
      reason: 'non_production_environment',
      environment: env || 'unknown',
      state: state || 'unknown',
    };
  }
  if (state !== 'success' && state !== 'ready' && state !== 'succeeded') {
    return {
      shouldNotify: false,
      source: 'ci_webhook',
      reason: 'deployment_not_successful',
      environment: env,
      state: state || 'unknown',
    };
  }
  return {
    shouldNotify: true,
    source: 'ci_webhook',
    reason: 'production_success',
    environment: 'production',
    state: 'success',
  };
}

export async function fetchLiveProductionVersion(
  origin: string,
  fetchImpl: typeof fetch = fetch,
  nowMs = Date.now(),
): Promise<VersionManifest | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetchImpl(`${origin}/version.json?t=${nowMs}`, {
      method: 'GET',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'Cache-Control': 'no-cache',
      },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const ct = res.headers.get('content-type') || '';
    if (ct && !ct.toLowerCase().includes('json')) return null;
    const raw = await res.json();
    return parseVersionManifest(raw);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function isTokenPermanentError(code: string, message: string): boolean {
  const norm = `${code} ${message}`.toLowerCase();
  return (
    norm.includes('registration-token-not-registered') ||
    norm.includes('invalid-registration-token') ||
    norm.includes('unregistered') ||
    norm.includes('invalid-argument')
  );
}

function checkRateLimit(nowMs: number): boolean {
  while (webhookRequestTimestamps.length > 0 && nowMs - webhookRequestTimestamps[0] > WEBHOOK_RATE_WINDOW_MS) {
    webhookRequestTimestamps.shift();
  }
  if (webhookRequestTimestamps.length >= WEBHOOK_RATE_MAX_REQUESTS) {
    return false;
  }
  webhookRequestTimestamps.push(nowMs);
  return true;
}

export function resetUpdateWebhookRateLimiterForTests(): void {
  webhookRequestTimestamps.length = 0;
}

export async function processProductionUpdateWebhook(
  payload: Record<string, unknown>,
  deps: UpdatePushDependencies = {},
): Promise<{
  statusCode: number;
  body: Record<string, unknown>;
}> {
  const env = deps.env ?? process.env;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const nowMs = (deps.nowMs ?? Date.now)();

  const assessment = assessDeploymentWebhookPayload(payload);
  if (!assessment.shouldNotify) {
    return {
      statusCode: 200,
      body: {
        ok: true,
        skipped: true,
        reason: assessment.reason,
        environment: assessment.environment,
        state: assessment.state,
      },
    };
  }

  const publicOrigin = resolveAllowlistedPublicOrigin(env);
  const manifest = await fetchLiveProductionVersion(publicOrigin, fetchImpl, nowMs);
  if (!manifest) {
    return {
      statusCode: 502,
      body: {
        ok: false,
        code: 'VERSION_MANIFEST_UNAVAILABLE',
        error: 'Live production /version.json could not be verified.',
      },
    };
  }

  const db = deps.db ?? (await getAdminDb());
  const messaging =
    deps.messaging ??
    (await import('firebase-admin/messaging')).getMessaging(await getFirebaseAdminApp());
  const releaseDocRef = db.collection(RELEASE_META_COLLECTION).doc(RELEASE_META_DOC);

  const claimOutcome = await db.runTransaction(async (tx) => {
    const snap = await tx.get(releaseDocRef);
    const prev = snap.exists ? (snap.data() as Record<string, unknown>) : {};
    const prevReleaseId = String(prev.lastNotifiedReleaseId || '').trim();
    const prevAppVersion = String(prev.lastNotifiedAppVersion || '').trim();
    const prevAtMs = Number(prev.lastNotifiedAtMs || 0);

    if (prevReleaseId && prevReleaseId === manifest.version) {
      return { claimed: false as const, reason: 'duplicate_release_id' };
    }
    if (manifest.appVersion && prevAppVersion && prevAppVersion === manifest.appVersion) {
      return { claimed: false as const, reason: 'duplicate_app_version' };
    }
    if (prevAtMs > 0 && nowMs - prevAtMs < NOTIFY_COOLDOWN_MS) {
      return { claimed: false as const, reason: 'cooldown_active' };
    }

    tx.set(
      releaseDocRef,
      {
        lastNotifiedReleaseId: manifest.version,
        lastNotifiedAppVersion: manifest.appVersion || '',
        lastNotifiedBuiltAt: manifest.builtAt || 0,
        lastNotifiedAtMs: nowMs,
        source: assessment.source,
        environment: 'production',
        origin: publicOrigin,
      },
      { merge: true },
    );
    return { claimed: true as const, reason: 'claimed' };
  });

  if (!claimOutcome.claimed) {
    return {
      statusCode: 200,
      body: {
        ok: true,
        skipped: true,
        reason: claimOutcome.reason,
        releaseId: manifest.version,
        appVersion: manifest.appVersion || '',
      },
    };
  }

  const devicesSnap = await db
    .collection(PUSH_DEVICES_COLLECTION)
    .where('enabled', '==', true)
    .limit(MAX_PUSH_DEVICES_PER_SEND)
    .get();

  const tokenToDocIds = new Map<string, string[]>();
  const targetTokens: string[] = [];

  for (const docSnap of devicesSnap.docs) {
    const d = docSnap.data() as Record<string, unknown>;
    const platform = String(d.platform || '').trim().toLowerCase();
    if (platform !== 'android' && platform !== 'windows') continue;
    if (d.enabled !== true) continue;
    const token = String(d.token || '').trim();
    if (token.length < 20) continue;

    const existingList = tokenToDocIds.get(token);
    if (existingList) {
      existingList.push(docSnap.id);
    } else {
      tokenToDocIds.set(token, [docSnap.id]);
      targetTokens.push(token);
    }
  }

  if (targetTokens.length === 0) {
    return {
      statusCode: 200,
      body: {
        ok: true,
        notified: 0,
        failed: 0,
        cleanedTokens: 0,
        releaseId: manifest.version,
        appVersion: manifest.appVersion || '',
      },
    };
  }

  const versionTag = manifest.appVersion ? `v${manifest.appVersion}` : manifest.version;
  const appUrl = `/?cet_update=apply&release=${encodeURIComponent(manifest.version)}&appVer=${encodeURIComponent(manifest.appVersion || '')}`;

  const message: MulticastMessage = {
    tokens: targetTokens,
    // Strictly data-only payload so unified /sw.js (/sw-push.js) controls brand title,
    // platform copy, Update Now / Later buttons, and duplicate prevention.
    data: {
      kind: 'app_update',
      releaseId: manifest.version,
      appVersion: manifest.appVersion || '',
      title: 'Country Economy Tycoon',
      body: `🎉 New Update ${versionTag} is ready! Tap Update Now to install the latest features and fixes.`,
      url: appUrl,
      publishedAtMs: String(nowMs),
    },
    android: {
      priority: 'high',
      ttl: 86_400_000,
    },
    webpush: {
      headers: {
        Urgency: 'high',
        TTL: '86400',
      },
    },
  };

  const batchResponse = await messaging.sendEachForMulticast(message);
  const invalidDocIds: string[] = [];

  batchResponse.responses.forEach((resp, idx) => {
    if (resp.success) return;
    const errCode = resp.error?.code || '';
    const errMsg = resp.error?.message || '';
    if (isTokenPermanentError(errCode, errMsg)) {
      const token = targetTokens[idx];
      const docIds = tokenToDocIds.get(token) || [];
      invalidDocIds.push(...docIds);
    }
  });

  if (invalidDocIds.length > 0) {
    await Promise.allSettled(
      invalidDocIds.map((docId) => db.collection(PUSH_DEVICES_COLLECTION).doc(docId).delete()),
    );
  }

  return {
    statusCode: 200,
    body: {
      ok: true,
      notified: batchResponse.successCount,
      failed: batchResponse.failureCount,
      cleanedTokens: invalidDocIds.length,
      releaseId: manifest.version,
      appVersion: manifest.appVersion || '',
    },
  };
}

export async function handleDeployWebhook(
  req: ApiRequest,
  res: ApiResponse,
  deps: UpdatePushDependencies = {},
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

  let bodyObj: Record<string, unknown> = {};
  try {
    bodyObj = await readJsonBody(req);
  } catch (err) {
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') {
      sendJson(res, 413, { ok: false, code: 'PAYLOAD_TOO_LARGE', error: 'Webhook body too large.' });
      return;
    }
  }

  const rawBodyText =
    typeof req.body === 'string'
      ? req.body
      : Buffer.isBuffer(req.body)
        ? req.body.toString('utf8')
        : JSON.stringify(bodyObj);

  const authCheck = verifyUpdateWebhookAuth(req, rawBodyText, deps.env ?? process.env);
  if (!authCheck.ok) {
    sendJson(res, authCheck.status, {
      ok: false,
      code: authCheck.code,
      error: authCheck.error,
    });
    return;
  }

  const nowMs = (deps.nowMs ?? Date.now)();
  if (!checkRateLimit(nowMs)) {
    sendJson(res, 429, {
      ok: false,
      code: 'RATE_LIMITED',
      error: 'Too many webhook invocations.',
    });
    return;
  }

  try {
    const result = await processProductionUpdateWebhook(bodyObj, deps);
    sendJson(res, result.statusCode, result.body);
  } catch (err) {
    if (isFirebaseAdminCredentialError(err)) {
      sendJson(res, 503, {
        ok: false,
        code: 'ADMIN_NOT_CONFIGURED',
        error: 'Firebase Admin credentials are required on the server to send FCM updates.',
      });
      return;
    }
    sendJson(res, 500, {
      ok: false,
      code: 'PUSH_DISPATCH_FAILED',
      error: err instanceof Error ? err.message : 'Unable to process production update notification.',
    });
  }
}

export async function handleUpdatePushStatus(
  req: ApiRequest,
  res: ApiResponse,
  deps: UpdatePushDependencies = {},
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
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(res, 405, { ok: false, code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed.' });
    return;
  }
  if (req.method === 'HEAD') {
    sendEmpty(res, 200);
    return;
  }

  const env = deps.env ?? process.env;
  const nowMs = (deps.nowMs ?? Date.now)();
  const latestChangelog = getLatestChangelogEntry();
  const highlights = latestChangelog.sections
    .flatMap((sec) => sec.items.map((item) => item.title))
    .slice(0, 6);
  sendJson(res, 200, {
    ok: true,
    freePlanOnly: true,
    supportedPlatforms: ['android', 'windows'],
    excludedPlatforms: ['ios', 'ipados', 'macos'],
    webhookConfigured: isUpdateWebhookConfigured(env),
    fcmConfigured: isServiceAccountConfigured(),
    publicOrigin: resolveAllowlistedPublicOrigin(env),
    appVersion: CURRENT_APP_VERSION,
    minRequiredAppVersion: CURRENT_APP_VERSION,
    mandatoryUpdate: true,
    serverNowMs: nowMs,
    whatsNew: {
      version: latestChangelog.version,
      title: latestChangelog.title,
      summary: latestChangelog.summary,
      releaseDate: latestChangelog.releaseDate,
      highlights,
    },
  });
}
