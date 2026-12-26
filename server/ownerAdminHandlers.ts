import {
  getAdminAuth,
  getAdminDb,
  isServiceAccountConfigured,
  verifyBearerAuth,
  type VerifiedBearerAuth,
} from './firebaseAdmin.js';
import {
  applyCorsHeaders,
  getQueryParam,
  sendEmpty,
  sendJson,
  type ApiRequest,
  type ApiResponse,
} from './httpHelpers.js';

export interface OwnerCoAdminDeps {
  verifyAuth?: (authHeader: string | undefined) => Promise<VerifiedBearerAuth | null>;
  env?: Record<string, string | undefined>;
  listUsers?: (pageToken: string | undefined) => Promise<{
    users: Array<{
      uid: string;
      email?: string;
      emailVerified?: boolean;
      displayName?: string;
      disabled?: boolean;
      metadata?: { creationTime?: string; lastSignInTime?: string };
      providerData?: Array<{ providerId?: string }>;
    }>;
    pageToken?: string;
  }>;
  loadProfiles?: (uids: string[]) => Promise<Record<string, Record<string, unknown> | null>>;
}

const OWNER_ACCOUNTS_PAGE_SIZE = 100;

function configuredOwnerEmail(env: Record<string, string | undefined>): string {
  return String(env.OWNER_COADMIN_EMAIL || '').trim().toLowerCase();
}

function isOwnerCoAdmin(
  auth: VerifiedBearerAuth | null,
  env: Record<string, string | undefined>,
): boolean {
  const expectedEmail = configuredOwnerEmail(env);
  const actualEmail = String(auth?.email || '').trim().toLowerCase();
  return Boolean(
    auth?.uid &&
      auth.emailVerified === true &&
      expectedEmail &&
      actualEmail === expectedEmail,
  );
}

function authHeader(req: ApiRequest): string | undefined {
  const value = req.headers.authorization;
  return Array.isArray(value) ? value[0] : value;
}

async function resolveAuth(
  req: ApiRequest,
  deps: OwnerCoAdminDeps,
): Promise<VerifiedBearerAuth | null> {
  return (deps.verifyAuth || verifyBearerAuth)(authHeader(req));
}

async function listUsers(
  pageToken: string | undefined,
  deps: OwnerCoAdminDeps,
): Promise<{
  users: Array<{
    uid: string;
    email?: string;
    emailVerified?: boolean;
    displayName?: string;
    disabled?: boolean;
    metadata?: { creationTime?: string; lastSignInTime?: string };
    providerData?: Array<{ providerId?: string }>;
  }>;
  pageToken?: string;
}> {
  if (deps.listUsers) return deps.listUsers(pageToken);
  const adminAuth = await getAdminAuth();
  return adminAuth.listUsers(OWNER_ACCOUNTS_PAGE_SIZE, pageToken);
}

async function loadProfiles(
  uids: string[],
  deps: OwnerCoAdminDeps,
): Promise<Record<string, Record<string, unknown> | null>> {
  if (deps.loadProfiles) return deps.loadProfiles(uids);
  const db = await getAdminDb();
  const snapshots = await Promise.all(uids.map((uid) => db.collection('players').doc(uid).get()));
  const out: Record<string, Record<string, unknown> | null> = {};
  snapshots.forEach((snapshot, index) => {
    out[uids[index]] = snapshot.exists ? ((snapshot.data() || {}) as Record<string, unknown>) : null;
  });
  return out;
}

function safeNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export async function handleOwnerCoAdminAccess(
  req: ApiRequest,
  res: ApiResponse,
  deps: OwnerCoAdminDeps = {},
): Promise<void> {
  const corsAllowed = applyCorsHeaders(req, res);
  if (req.method === 'OPTIONS') {
    sendEmpty(res, corsAllowed ? 204 : 403);
    return;
  }
  if (!corsAllowed) {
    sendJson(res, 403, { ok: false, authorized: false, code: 'ORIGIN_NOT_ALLOWED' });
    return;
  }
  if (req.method !== 'GET') {
    sendJson(res, 405, { ok: false, authorized: false, code: 'METHOD_NOT_ALLOWED' });
    return;
  }

  const env = deps.env || process.env;
  if (!configuredOwnerEmail(env)) {
    sendJson(res, 200, { ok: true, authorized: false, code: 'OWNER_COADMIN_NOT_CONFIGURED' });
    return;
  }

  const auth = await resolveAuth(req, deps);
  sendJson(res, 200, {
    ok: true,
    authorized: isOwnerCoAdmin(auth, env),
  });
}

export async function handleOwnerCoAdminAccounts(
  req: ApiRequest,
  res: ApiResponse,
  deps: OwnerCoAdminDeps = {},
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

  const env = deps.env || process.env;
  if (!configuredOwnerEmail(env)) {
    sendJson(res, 503, {
      ok: false,
      code: 'OWNER_COADMIN_NOT_CONFIGURED',
      error: 'The private Co-Admin role has not been configured on the production server yet.',
    });
    return;
  }

  const auth = await resolveAuth(req, deps);
  if (!auth) {
    sendJson(res, 401, { ok: false, code: 'UNAUTHENTICATED', error: 'Please sign in again.' });
    return;
  }
  if (!isOwnerCoAdmin(auth, env)) {
    sendJson(res, 403, { ok: false, code: 'OWNER_ONLY', error: 'This private panel is restricted to its designated, verified owner account.' });
    return;
  }

  if (!deps.listUsers && !isServiceAccountConfigured()) {
    sendJson(res, 503, {
      ok: false,
      code: 'ADMIN_SDK_NOT_CONFIGURED',
      error: 'Firebase Admin SDK credentials are not configured on the server. Add the existing Firebase Admin service-account environment variables in Vercel.',
    });
    return;
  }

  const requestedPageToken = getQueryParam(req, 'pageToken').trim();
  const pageToken = requestedPageToken && requestedPageToken.length <= 4096 ? requestedPageToken : undefined;

  try {
    const page = await listUsers(pageToken, deps);
    const uids = page.users.map((u) => u.uid).filter(Boolean);
    const profiles = await loadProfiles(uids, deps);

    // Return only account metadata and an allowlist of non-secret public game-profile fields.
    // Firebase does not expose passwords or password hashes through this endpoint.
    const accounts = page.users.map((u) => {
      const profile = profiles[u.uid] || null;
      const providerIds = Array.from(
        new Set((u.providerData || []).map((p) => String(p.providerId || '').trim()).filter(Boolean)),
      );
      return {
        uid: u.uid,
        email: u.email || '',
        emailVerified: Boolean(u.emailVerified),
        displayName: u.displayName || '',
        disabled: Boolean(u.disabled),
        providerIds,
        createdAt: u.metadata?.creationTime || null,
        lastSignIn: u.metadata?.lastSignInTime || null,
        username: typeof profile?.username === 'string' ? profile.username : '',
        countryCode: typeof profile?.countryCode === 'string' ? profile.countryCode : '',
        countryName: typeof profile?.countryName === 'string' ? profile.countryName : '',
        level: safeNumber(profile?.level),
        rank: safeNumber(profile?.rank),
        gdp: safeNumber(profile?.gdp),
        cash: safeNumber(profile?.cash),
        gems: safeNumber(profile?.gems),
      };
    });

    sendJson(res, 200, {
      ok: true,
      accounts,
      nextPageToken: page.pageToken || null,
      pageSize: OWNER_ACCOUNTS_PAGE_SIZE,
    });
  } catch (err) {
    console.error('[owner-admin] Unable to list player accounts:', err);
    sendJson(res, 503, {
      ok: false,
      code: 'OWNER_ADMIN_UNAVAILABLE',
      error: 'Unable to load player accounts right now. Check the Firebase Admin credentials configured for the production server.',
    });
  }
}
