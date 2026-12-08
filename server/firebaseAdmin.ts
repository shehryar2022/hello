import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { App } from 'firebase-admin/app';
import type { Auth } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';

export interface FirebasePublicConfig {
  projectId: string;
  apiKey: string;
}

export const REQUIRED_ADMIN_ENV_VARS = [
  'FIREBASE_SERVICE_ACCOUNT_JSON',
  'FIREBASE_CLIENT_EMAIL',
  'FIREBASE_PRIVATE_KEY',
  'FIREBASE_PROJECT_ID',
] as const;

function readAppletConfigFile(): { projectId?: string; apiKey?: string } | null {
  const dirnameFallback = typeof __dirname === 'string' ? path.resolve(__dirname, '..') : '';
  const candidates = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    ...(dirnameFallback ? [path.resolve(dirnameFallback, 'firebase-applet-config.json')] : []),
  ];
  const seen = new Set<string>();
  for (const cfgPath of candidates) {
    if (seen.has(cfgPath)) continue;
    seen.add(cfgPath);
    try {
      if (fs.existsSync(cfgPath)) {
        return JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
          projectId?: string;
          apiKey?: string;
        };
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}

export function loadFirebasePublicConfig(): FirebasePublicConfig {
  const fileCfg = readAppletConfigFile();
  const fileProjectId = fileCfg?.projectId ? String(fileCfg.projectId).trim() : '';
  const fileApiKey = fileCfg?.apiKey ? String(fileCfg.apiKey).trim() : '';

  const projectId = (
    stripOuterQuotes(process.env.FIREBASE_PROJECT_ID || '') ||
    stripOuterQuotes(process.env.VITE_FIREBASE_PROJECT_ID || '') ||
    fileProjectId ||
    'pakora-tab'
  ).trim();

  const apiKey = (
    stripOuterQuotes(process.env.FIREBASE_WEB_API_KEY || '') ||
    stripOuterQuotes(process.env.FIREBASE_API_KEY || '') ||
    stripOuterQuotes(process.env.VITE_FIREBASE_API_KEY || '') ||
    fileApiKey ||
    ''
  ).trim();

  return { projectId, apiKey };
}

function loadFallbackProjectId(): string {
  return loadFirebasePublicConfig().projectId;
}

function stripOuterQuotes(raw: string): string {
  let s = raw.replace(/^\uFEFF/, '').trim();
  while (
    s.length >= 2 &&
    ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'")))
  ) {
    s = s.slice(1, -1).replace(/^\uFEFF/, '').trim();
  }
  return s;
}

export function normalizePrivateKeyPem(rawKey: string): string {
  let key = stripOuterQuotes(rawKey);
  if (!key) return '';
  // Handle CRLF, double-escaped \\r\\n / \\n, and single-escaped \r\n / \n from Vercel UI / .env pastes
  key = key
    .replace(/\\\\r\\\\n/g, '\n')
    .replace(/\\r\\n/g, '\n')
    .replace(/\r\n/g, '\n')
    .replace(/\\\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();

  // Support base64-encoded PEM strings pasted into FIREBASE_PRIVATE_KEY
  if (!key.includes('BEGIN') && !key.includes('PRIVATE KEY') && /^[A-Za-z0-9+/=_\n-]+$/.test(key)) {
    try {
      const decoded = Buffer.from(key, 'base64').toString('utf8').replace(/\\n/g, '\n').trim();
      if (decoded.includes('BEGIN') && decoded.includes('PRIVATE KEY')) {
        key = decoded;
      }
    } catch {
      // Keep original key string
    }
  }

  // Reformat single-line space-separated PEM headers/body/footer (common in Vercel dashboard pastes)
  const singleLineMatch = key.match(
    /^(-----BEGIN [A-Z0-9 ]+-----)\s+([\s\S]+?)\s+(-----END [A-Z0-9 ]+-----)$/,
  );
  if (singleLineMatch && !singleLineMatch[2].includes('\n')) {
    const compactBody = singleLineMatch[2].replace(/\s+/g, '');
    const wrappedBody = compactBody.match(/.{1,64}/g)?.join('\n') || compactBody;
    key = `${singleLineMatch[1]}\n${wrappedBody}\n${singleLineMatch[3]}`;
  }

  return key;
}

function repairJsonStringLiteralNewlines(input: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (escaped) {
      out += ch;
      escaped = false;
      continue;
    }
    if (ch === '\\' && inString) {
      out += ch;
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      out += ch;
      continue;
    }
    if (inString && (ch === '\n' || ch === '\r')) {
      if (ch === '\r' && input[i + 1] === '\n') {
        i += 1;
      }
      out += '\\n';
      continue;
    }
    out += ch;
  }
  return out;
}

export interface ParsedServiceAccountResult {
  account: {
    projectId: string;
    clientEmail: string;
    privateKey: string;
  } | null;
  issue: string | null;
}

function parseServiceAccountJsonString(
  rawValue: string,
  envVarName: string,
): { account: ParsedServiceAccountResult['account']; issue: string | null } {
  const trimmed = rawValue.replace(/^\uFEFF/, '').trim();
  const stripped = stripOuterQuotes(rawValue);
  if (!trimmed || !stripped) return { account: null, issue: null };
  try {
    let parsedUnknown: unknown;
    try {
      parsedUnknown = JSON.parse(trimmed);
    } catch {
      const candidate = stripped.startsWith('{')
        ? stripped
        : Buffer.from(stripped, 'base64').toString('utf8').replace(/^\uFEFF/, '').trim();
      try {
        parsedUnknown = JSON.parse(candidate);
      } catch {
        parsedUnknown = JSON.parse(repairJsonStringLiteralNewlines(candidate));
      }
    }
    if (typeof parsedUnknown === 'string') {
      const innerRaw = parsedUnknown;
      try {
        parsedUnknown = JSON.parse(innerRaw);
      } catch {
        parsedUnknown = JSON.parse(repairJsonStringLiteralNewlines(innerRaw));
      }
    }
    if (!parsedUnknown || typeof parsedUnknown !== 'object' || Array.isArray(parsedUnknown)) {
      return {
        account: null,
        issue: `${envVarName} must be a Firebase service account JSON object.`,
      };
    }
    const parsed = parsedUnknown as {
      project_id?: string;
      projectId?: string;
      client_email?: string;
      clientEmail?: string;
      private_key?: string;
      privateKey?: string;
    };
    const explicitEnvProjectId = stripOuterQuotes(process.env.FIREBASE_PROJECT_ID || '');
    const jsonProjectId = String(parsed.project_id || parsed.projectId || '').trim();
    if (explicitEnvProjectId && jsonProjectId && explicitEnvProjectId !== jsonProjectId) {
      return {
        account: null,
        issue: `${envVarName} project_id (${jsonProjectId}) does not match FIREBASE_PROJECT_ID (${explicitEnvProjectId}).`,
      };
    }
    const projectId = (jsonProjectId || loadFallbackProjectId()).trim();
    const clientEmail = (parsed.client_email || parsed.clientEmail || '').trim();
    const privateKey = normalizePrivateKeyPem(parsed.private_key || parsed.privateKey || '');
    if (
      projectId &&
      clientEmail.includes('@') &&
      privateKey.includes('BEGIN') &&
      privateKey.includes('PRIVATE KEY')
    ) {
      return { account: { projectId, clientEmail, privateKey }, issue: null };
    }
    return {
      account: null,
      issue: `${envVarName} is missing client_email or a valid PEM private_key.`,
    };
  } catch {
    return {
      account: null,
      issue: `${envVarName} is not valid JSON or base64-encoded JSON.`,
    };
  }
}

export function parseServiceAccountFromEnvDetailed(): ParsedServiceAccountResult {
  let issue: string | null = null;

  for (const jsonEnvName of ['FIREBASE_SERVICE_ACCOUNT_JSON', 'FIREBASE_SERVICE_ACCOUNT'] as const) {
    const val = process.env[jsonEnvName];
    if (val && val.trim()) {
      const parsed = parseServiceAccountJsonString(val, jsonEnvName);
      if (parsed.account) {
        return { account: parsed.account, issue: null };
      }
      if (parsed.issue && !issue) issue = parsed.issue;
    }
  }

  // Some deployments paste JSON directly into GOOGLE_APPLICATION_CREDENTIALS instead of a file path
  const rawGac = stripOuterQuotes(process.env.GOOGLE_APPLICATION_CREDENTIALS || '');
  if (rawGac && (rawGac.startsWith('{') || rawGac.startsWith('eyJ'))) {
    const parsedGac = parseServiceAccountJsonString(rawGac, 'GOOGLE_APPLICATION_CREDENTIALS');
    if (parsedGac.account) {
      return { account: parsedGac.account, issue: null };
    }
    if (parsedGac.issue && !issue) issue = parsedGac.issue;
  }

  const rawClientEmail = stripOuterQuotes(process.env.FIREBASE_CLIENT_EMAIL || '');
  const rawPrivateKey = normalizePrivateKeyPem(process.env.FIREBASE_PRIVATE_KEY || '');
  const projectId = loadFallbackProjectId();
  if (rawClientEmail || rawPrivateKey) {
    if (!rawClientEmail || !rawClientEmail.includes('@')) {
      return {
        account: null,
        issue: issue || 'FIREBASE_CLIENT_EMAIL is missing or invalid.',
      };
    }
    if (!rawPrivateKey.includes('BEGIN') || !rawPrivateKey.includes('PRIVATE KEY')) {
      return {
        account: null,
        issue: issue || 'FIREBASE_PRIVATE_KEY is missing a valid PEM private key header.',
      };
    }
    return {
      account: { projectId, clientEmail: rawClientEmail, privateKey: rawPrivateKey },
      issue: null,
    };
  }

  if (rawGac && !rawGac.startsWith('{') && !rawGac.startsWith('eyJ') && !hasAdcCredentialsFile(rawGac)) {
    issue = issue || 'GOOGLE_APPLICATION_CREDENTIALS points to a file path that does not exist on the server.';
  }

  return { account: null, issue };
}

let cachedApp: App | null = null;
let pendingAppInit: Promise<App> | null = null;
let hasExplicitCertCredential = false;
let lastAdminConfigIssue: string | null = null;
let failedCertFingerprint: string | null = null;

function fingerprintAccount(account: { projectId: string; clientEmail: string; privateKey: string }): string {
  return crypto
    .createHash('sha256')
    .update(`${account.projectId}\0${account.clientEmail}\0${account.privateKey}`)
    .digest('hex');
}

function hasAdcCredentialsFile(rawPath?: string): boolean {
  const gac = rawPath !== undefined ? rawPath : stripOuterQuotes(process.env.GOOGLE_APPLICATION_CREDENTIALS || '');
  if (!gac || gac.startsWith('{') || gac.startsWith('eyJ')) return false;
  try {
    return fs.existsSync(gac);
  } catch {
    return false;
  }
}

export function resetFirebaseAdminCacheForTests(): void {
  cachedApp = null;
  pendingAppInit = null;
  hasExplicitCertCredential = false;
  lastAdminConfigIssue = null;
  failedCertFingerprint = null;
}

export function recordAdminCredentialFailure(err: unknown): void {
  hasExplicitCertCredential = false;
  const parsed = parseServiceAccountFromEnvDetailed();
  if (parsed.account) {
    failedCertFingerprint = fingerprintAccount(parsed.account);
  }
  const msg = err instanceof Error && err.message ? err.message.slice(0, 220) : '';
  lastAdminConfigIssue =
    msg
      ? `Firebase Admin credentials failed runtime validation (${msg}). Verify FIREBASE_PROJECT_ID=pakora-tab and FIREBASE_SERVICE_ACCOUNT_JSON (or FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY) in Vercel.`
      : 'Firebase Admin credentials failed runtime validation. Verify FIREBASE_PROJECT_ID=pakora-tab and FIREBASE_SERVICE_ACCOUNT_JSON (or FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY) in Vercel.';
}

export async function getFirebaseAdminApp(): Promise<App> {
  const parsedQuick = parseServiceAccountFromEnvDetailed();
  const desiredProjectId = parsedQuick.account?.projectId || loadFallbackProjectId();
  const hasUsableParsedCred =
    Boolean(parsedQuick.account) &&
    failedCertFingerprint !== fingerprintAccount(parsedQuick.account!);

  if (cachedApp) {
    const cachedMatchesProject = !cachedApp.options?.projectId || cachedApp.options.projectId === desiredProjectId;
    if (cachedMatchesProject && (hasExplicitCertCredential || !hasUsableParsedCred)) {
      return cachedApp;
    }
    cachedApp = null;
  }
  if (pendingAppInit) return pendingAppInit;

  pendingAppInit = (async (): Promise<App> => {
    const { cert, deleteApp, getApp, getApps, initializeApp } = await import('firebase-admin/app');
    const parsed = parseServiceAccountFromEnvDetailed();
    const fallbackProjectId = loadFallbackProjectId();
    const targetProjectId = parsed.account?.projectId || fallbackProjectId;
    const certPreviouslyFailed =
      Boolean(parsed.account) && failedCertFingerprint === fingerprintAccount(parsed.account!);
    const parsedCertValid = Boolean(parsed.account) && !certPreviouslyFailed;

    if (getApps().length > 0) {
      const existing = getApp();
      const credName = existing.options?.credential?.constructor?.name || '';
      const existingHasCert =
        Boolean(existing.options?.credential) && credName !== 'ApplicationDefaultCredential';
      const existingProjectId = existing.options?.projectId || '';
      const projectMismatch = Boolean(targetProjectId && existingProjectId !== targetProjectId);

      // Never let a credential-less or wrong-project default app poison a container when real credentials exist
      if ((!existingHasCert && parsedCertValid) || projectMismatch) {
        await deleteApp(existing).catch(() => null);
      } else {
        cachedApp = existing;
        hasExplicitCertCredential = existingHasCert || hasAdcCredentialsFile();
        if (!hasExplicitCertCredential) {
          lastAdminConfigIssue = parsed.issue || lastAdminConfigIssue;
        }
        return cachedApp;
      }
    }

    lastAdminConfigIssue = parsed.issue;
    if (parsed.account && !certPreviouslyFailed) {
      const fp = fingerprintAccount(parsed.account);
      try {
        cachedApp = initializeApp({
          credential: cert({
            projectId: parsed.account.projectId,
            clientEmail: parsed.account.clientEmail,
            privateKey: parsed.account.privateKey,
          }),
          projectId: parsed.account.projectId,
        });
        hasExplicitCertCredential = true;
        failedCertFingerprint = null;
        lastAdminConfigIssue = null;
        return cachedApp;
      } catch (err) {
        hasExplicitCertCredential = false;
        failedCertFingerprint = fp;
        lastAdminConfigIssue =
          err instanceof Error && err.message
            ? `Firebase Admin credential failed validation: ${err.message}`
            : 'Firebase Admin credential failed validation.';
        console.warn(
          '[firebaseAdmin] Invalid service account credential, falling back to projectId-only app:',
          err instanceof Error ? err.message : err,
        );
      }
    }

    hasExplicitCertCredential = hasAdcCredentialsFile();
    cachedApp = initializeApp({ projectId: fallbackProjectId });
    return cachedApp;
  })();

  try {
    return await pendingAppInit;
  } finally {
    pendingAppInit = null;
  }
}

export async function getAdminAuth(): Promise<Auth> {
  const [{ getAuth }, app] = await Promise.all([
    import('firebase-admin/auth'),
    getFirebaseAdminApp(),
  ]);
  return getAuth(app);
}

export async function getAdminDb(): Promise<Firestore> {
  const [{ getFirestore }, app] = await Promise.all([
    import('firebase-admin/firestore'),
    getFirebaseAdminApp(),
  ]);
  return getFirestore(app);
}

export function isServiceAccountConfigured(): boolean {
  try {
    if (hasExplicitCertCredential) return true;
    const parsed = parseServiceAccountFromEnvDetailed();
    if (parsed.account) {
      const fp = fingerprintAccount(parsed.account);
      if (failedCertFingerprint && failedCertFingerprint === fp) {
        return false;
      }
      failedCertFingerprint = null;
      lastAdminConfigIssue = null;
      return true;
    }
    lastAdminConfigIssue = parsed.issue;
    if (hasAdcCredentialsFile()) {
      lastAdminConfigIssue = null;
      return true;
    }
    if (cachedApp) {
      const credName = cachedApp.options?.credential?.constructor?.name || '';
      return Boolean(cachedApp.options?.credential) && credName !== 'ApplicationDefaultCredential';
    }
    return false;
  } catch {
    return false;
  }
}

export function getAdminConfigDiagnostic(): { configured: boolean; issue: string | null } {
  const configured = isServiceAccountConfigured();
  if (configured) {
    return { configured: true, issue: null };
  }
  const issue =
    lastAdminConfigIssue ||
    'Missing server environment variables: set FIREBASE_SERVICE_ACCOUNT_JSON (or FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY) and FIREBASE_PROJECT_ID=pakora-tab in Vercel Settings -> Environment Variables and redeploy.';
  return {
    configured: false,
    issue,
  };
}

export interface VerifiedBearerAuth {
  uid: string;
  idToken: string;
  email?: string;
  emailVerified?: boolean;
}

async function verifyViaIdentityToolkit(
  token: string,
  apiKey: string,
): Promise<{ auth: VerifiedBearerAuth | null; rejected: boolean }> {
  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: token }),
      },
    );
    if (resp.ok) {
      const data = (await resp.json()) as {
        users?: Array<{
          localId?: string;
          disabled?: boolean;
          email?: string;
          emailVerified?: boolean;
        }>;
      };
      const user = data.users?.[0];
      if (user?.localId && !user.disabled) {
        return {
          auth: {
            uid: user.localId,
            idToken: token,
            email: typeof user.email === 'string' ? user.email.trim().toLowerCase() : undefined,
            emailVerified: Boolean(user.emailVerified),
          },
          rejected: false,
        };
      }
      return { auth: null, rejected: true };
    }
    if (resp.status === 400) {
      const errPayload = (await resp.json().catch(() => null)) as { error?: { message?: string } } | null;
      const errCode = String(errPayload?.error?.message || '');
      if (/INVALID_ID_TOKEN|TOKEN_EXPIRED|USER_NOT_FOUND|USER_DISABLED/i.test(errCode)) {
        return { auth: null, rejected: true };
      }
    }
  } catch {
    // Transient network error
  }
  return { auth: null, rejected: false };
}

function isExplicitFirebaseIdTokenRejection(err: unknown): boolean {
  const code = String((err as { code?: string } | null)?.code || '');
  return (
    code === 'auth/id-token-expired' ||
    code === 'auth/id-token-revoked' ||
    code === 'auth/user-disabled' ||
    code === 'auth/user-not-found' ||
    code === 'auth/argument-error' ||
    code === 'auth/invalid-id-token'
  );
}

export async function verifyBearerAuth(authHeader: string | undefined): Promise<VerifiedBearerAuth | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  // Prefer Identity Toolkit lookup when Admin SDK service account is not configured
  const { apiKey } = loadFirebasePublicConfig();
  if (!isServiceAccountConfigured() && apiKey) {
    const idRes = await verifyViaIdentityToolkit(token, apiKey);
    if (idRes.auth) return idRes.auth;
    if (idRes.rejected) return null;
  }

  try {
    const adminAuth = await getAdminAuth();
    const decoded = await adminAuth.verifyIdToken(token);
    return decoded.uid
      ? {
          uid: decoded.uid,
          idToken: token,
          email: typeof decoded.email === 'string' ? decoded.email.trim().toLowerCase() : undefined,
          emailVerified: Boolean(decoded.email_verified),
        }
      : null;
  } catch (err) {
    if (isExplicitFirebaseIdTokenRejection(err)) {
      return null;
    }
    if (isFirebaseAdminCredentialError(err)) {
      recordAdminCredentialFailure(err);
    }
    // If Admin SDK init/cert failed on a valid user token, still verify via Identity Toolkit so
    // downstream handlers return 503 ADMIN_NOT_CONFIGURED instead of false 401 UNAUTHENTICATED.
    if (apiKey) {
      const fallbackRes = await verifyViaIdentityToolkit(token, apiKey);
      if (fallbackRes.auth) return fallbackRes.auth;
    }
    return null;
  }
}

export async function verifyBearerUid(authHeader: string | undefined): Promise<string | null> {
  const res = await verifyBearerAuth(authHeader);
  return res ? res.uid : null;
}

export function isFirebaseAdminCredentialError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return /Could not load the default credentials|default credentials|service account|invalid_grant|ENOTFOUND metadata|DECODER routines|PEM routines|private key|Failed to parse private key|invalid-credential|Getting metadata from plugin failed|Could not refresh access token/i.test(
    msg,
  );
}

export function isFirestoreAuthTokenError(err: unknown): boolean {
  const typed = err as { code?: string | number; httpStatus?: number } | null;
  const code = typed?.code;
  const msg = err instanceof Error ? err.message : String(err || '');
  return (
    typed?.httpStatus === 401 ||
    code === 16 ||
    code === '16' ||
    code === 'UNAUTHENTICATED' ||
    code === 'HTTP_401' ||
    /\bUNAUTHENTICATED\b|Request had invalid authentication credentials/i.test(msg)
  );
}
