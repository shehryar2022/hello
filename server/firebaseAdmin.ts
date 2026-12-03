import fs from 'node:fs';
import path from 'node:path';
import { cert, getApp, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';

export interface FirebasePublicConfig {
  projectId: string;
  apiKey: string;
}

export function loadFirebasePublicConfig(): FirebasePublicConfig {
  let fileProjectId = '';
  let fileApiKey = '';

  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
        projectId?: string;
        apiKey?: string;
      };
      if (parsed?.projectId) fileProjectId = String(parsed.projectId).trim();
      if (parsed?.apiKey) fileApiKey = String(parsed.apiKey).trim();
    }
  } catch {
    // Ignore file read errors in restricted serverless bundles
  }

  const projectId = (
    process.env.FIREBASE_PROJECT_ID ||
    process.env.VITE_FIREBASE_PROJECT_ID ||
    fileProjectId ||
    'pakora-tab'
  ).trim();

  const apiKey = (
    process.env.FIREBASE_WEB_API_KEY ||
    process.env.VITE_FIREBASE_API_KEY ||
    fileApiKey ||
    ''
  ).trim();

  return { projectId, apiKey };
}

function loadFallbackProjectId(): string {
  return loadFirebasePublicConfig().projectId;
}

function parseServiceAccountFromEnv(): {
  projectId: string;
  clientEmail: string;
  privateKey: string;
} | null {
  const rawJson = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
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
      const privateKey = (parsed.private_key || parsed.privateKey || '').replace(/\\n/g, '\n');
      if (projectId && clientEmail && privateKey) {
        return { projectId, clientEmail, privateKey };
      }
    } catch {
      // Fall through to split env vars
    }
  }

  const clientEmail = (process.env.FIREBASE_CLIENT_EMAIL || '').trim();
  const privateKey = (process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim();
  const projectId = loadFallbackProjectId();
  if (clientEmail && privateKey) {
    return { projectId, clientEmail, privateKey };
  }

  return null;
}

let cachedApp: App | null = null;
let hasExplicitServiceAccount = false;

export function getFirebaseAdminApp(): App {
  if (cachedApp) return cachedApp;
  if (getApps().length > 0) {
    cachedApp = getApp();
    hasExplicitServiceAccount = Boolean(parseServiceAccountFromEnv());
    return cachedApp;
  }

  const projectId = loadFallbackProjectId();
  const serviceAccount = parseServiceAccountFromEnv();
  if (serviceAccount) {
    try {
      cachedApp = initializeApp({
        credential: cert({
          projectId: serviceAccount.projectId,
          clientEmail: serviceAccount.clientEmail,
          privateKey: serviceAccount.privateKey,
        }),
        projectId: serviceAccount.projectId,
      });
      hasExplicitServiceAccount = true;
      return cachedApp;
    } catch (err) {
      console.warn('[firebaseAdmin] Invalid service account credential, falling back to projectId-only app:', err instanceof Error ? err.message : err);
    }
  }

  hasExplicitServiceAccount = false;
  cachedApp = initializeApp({ projectId });
  return cachedApp;
}

export function getAdminAuth(): Auth {
  return getAuth(getFirebaseAdminApp());
}

export function getAdminDb(): Firestore {
  return getFirestore(getFirebaseAdminApp());
}

export function isServiceAccountConfigured(): boolean {
  try {
    getFirebaseAdminApp();
    return hasExplicitServiceAccount;
  } catch {
    return false;
  }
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

  // Prefer Identity Toolkit lookup when Firebase Web API key is available (works with zero service account)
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
    const decoded = await getAdminAuth().verifyIdToken(token);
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
  return /Could not load the default credentials|default credentials|service account|invalid_grant|ENOTFOUND metadata|DECODER routines|private key|Failed to parse private key|invalid-credential|UNAUTHENTICATED|Getting metadata from plugin failed|Could not refresh access token/i.test(
    msg,
  );
}
