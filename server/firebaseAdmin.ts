import fs from 'node:fs';
import path from 'node:path';
import type { App } from 'firebase-admin/app';
import type { Auth } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';

export interface FirebasePublicConfig {
  projectId: string;
  apiKey: string;
}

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
    process.env.FIREBASE_PROJECT_ID ||
    process.env.VITE_FIREBASE_PROJECT_ID ||
    fileProjectId ||
    'pakora-tab'
  ).trim();

  const apiKey = (
    process.env.FIREBASE_WEB_API_KEY ||
    process.env.FIREBASE_API_KEY ||
    process.env.VITE_FIREBASE_API_KEY ||
    fileApiKey ||
    ''
  ).trim();

  return { projectId, apiKey };
}

function loadFallbackProjectId(): string {
  return loadFirebasePublicConfig().projectId;
}

function stripOuterQuotes(raw: string): string {
  const s = raw.trim();
  if (
    (s.startsWith('"') && s.endsWith('"') && s.length >= 2) ||
    (s.startsWith("'") && s.endsWith("'") && s.length >= 2)
  ) {
    return s.slice(1, -1).trim();
  }
  return s;
}

export function normalizePrivateKeyPem(rawKey: string): string {
  let key = stripOuterQuotes(rawKey);
  // Handle double-escaped \\\\n or single-escaped \\n from Vercel / .env UI pastes
  key = key.replace(/\\\\n/g, '\n').replace(/\\n/g, '\n').trim();
  return key;
}

export interface ParsedServiceAccountResult {
  account: {
    projectId: string;
    clientEmail: string;
    privateKey: string;
  } | null;
  issue: string | null;
}

export function parseServiceAccountFromEnvDetailed(): ParsedServiceAccountResult {
  const rawJson = stripOuterQuotes(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '');
  let issue: string | null = null;

  if (rawJson) {
    try {
      const decoded = rawJson.startsWith('{')
        ? rawJson
        : Buffer.from(rawJson, 'base64').toString('utf8');
      const parsed = JSON.parse(decoded) as {
        project_id?: string;
        projectId?: string;
        client_email?: string;
        clientEmail?: string;
        private_key?: string;
        privateKey?: string;
      };
      const projectId = (parsed.project_id || parsed.projectId || loadFallbackProjectId()).trim();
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
      issue = 'FIREBASE_SERVICE_ACCOUNT_JSON is missing client_email or a valid PEM private_key.';
    } catch {
      issue = 'FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON or base64-encoded JSON.';
    }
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

  return { account: null, issue };
}

let cachedApp: App | null = null;
let hasExplicitCertCredential = false;
let lastAdminConfigIssue: string | null = null;

function hasAdcCredentialsEnv(): boolean {
  const gac = stripOuterQuotes(process.env.GOOGLE_APPLICATION_CREDENTIALS || '');
  if (!gac) return false;
  try {
    return fs.existsSync(gac);
  } catch {
    return false;
  }
}

export async function getFirebaseAdminApp(): Promise<App> {
  if (cachedApp) return cachedApp;
  const { cert, getApp, getApps, initializeApp } = await import('firebase-admin/app');
  const parsed = parseServiceAccountFromEnvDetailed();
  if (getApps().length > 0) {
    cachedApp = getApp();
    const credName = cachedApp.options?.credential?.constructor?.name || '';
    hasExplicitCertCredential =
      Boolean(parsed.account) ||
      hasAdcCredentialsEnv() ||
      (Boolean(cachedApp.options?.credential) && credName !== 'ApplicationDefaultCredential');
    if (!hasExplicitCertCredential) {
      lastAdminConfigIssue = parsed.issue;
    }
    return cachedApp;
  }

  const projectId = loadFallbackProjectId();
  lastAdminConfigIssue = parsed.issue;
  if (parsed.account) {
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
      lastAdminConfigIssue = null;
      return cachedApp;
    } catch (err) {
      hasExplicitCertCredential = false;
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

  hasExplicitCertCredential = hasAdcCredentialsEnv();
  cachedApp = initializeApp({ projectId });
  return cachedApp;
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
    lastAdminConfigIssue = parsed.issue;
    if (parsed.account || hasAdcCredentialsEnv()) {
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
  return {
    configured,
    issue: configured ? null : lastAdminConfigIssue,
  };
}

export interface VerifiedBearerAuth {
  uid: string;
  idToken: string;
  email?: string;
  emailVerified?: boolean;
}

export async function verifyBearerAuth(authHeader: string | undefined): Promise<VerifiedBearerAuth | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  // Prefer Identity Toolkit lookup when Admin SDK service account is not configured
  const { apiKey } = loadFirebasePublicConfig();
  if (!isServiceAccountConfigured() && apiKey) {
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
            uid: user.localId,
            idToken: token,
            email: typeof user.email === 'string' ? user.email.trim().toLowerCase() : undefined,
            emailVerified: Boolean(user.emailVerified),
          };
        }
        return null;
      }
    } catch {
      // Fallback to Admin SDK public cert verification below
    }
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
  } catch {
    return null;
  }
}

export async function verifyBearerUid(authHeader: string | undefined): Promise<string | null> {
  const res = await verifyBearerAuth(authHeader);
  return res ? res.uid : null;
}

export function isFirebaseAdminCredentialError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return /Could not load the default credentials|default credentials|service account|invalid_grant|ENOTFOUND metadata|DECODER routines|private key|Failed to parse private key|invalid-credential|Getting metadata from plugin failed|Could not refresh access token/i.test(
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
