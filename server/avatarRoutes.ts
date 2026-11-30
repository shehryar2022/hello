import fs from 'node:fs';
import path from 'node:path';
import { verifyBearerAuth } from './firebaseAdmin';
import { getServerFirestoreAdapter } from './firestoreClient';
import { sendJson, type ApiRequest, type ApiResponse } from './httpHelpers';

const AVATAR_STORE_DIR = path.resolve(process.cwd(), '.avatar-store');
const MAX_DATA_URL_LEN = 110_000;
const UID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

function sanitizeUid(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return UID_PATTERN.test(trimmed) ? trimmed : null;
}

function resolveAvatarFilePath(uid: string): string | null {
  const safe = sanitizeUid(uid);
  if (!safe) return null;
  const target = path.resolve(AVATAR_STORE_DIR, `${safe}.json`);
  if (!target.startsWith(`${AVATAR_STORE_DIR}${path.sep}`)) return null;
  return target;
}

function isValidAvatarPayload(dataUrl: unknown): dataUrl is string {
  if (typeof dataUrl !== 'string') return false;
  const trimmed = dataUrl.trim();
  return (
    trimmed.length <= MAX_DATA_URL_LEN &&
    /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(trimmed)
  );
}

export async function handleGetAvatar(
  uidParam: string,
  req: ApiRequest,
  res: ApiResponse,
): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(res, 405, { ok: false, error: 'Method not allowed' });
    return;
  }
  const safeUid = sanitizeUid(uidParam);
  const filePath = safeUid ? resolveAvatarFilePath(safeUid) : null;
  if (!filePath || !safeUid) {
    sendJson(res, 400, { ok: false, error: 'Invalid player ID' });
    return;
  }
  try {
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(raw) as { dataUrl?: string; updatedAt?: number };
      if (isValidAvatarPayload(parsed?.dataUrl)) {
        sendJson(res, 200, {
          ok: true,
          dataUrl: parsed.dataUrl,
          updatedAt: Number(parsed.updatedAt) || 0,
        });
        return;
      }
    }

    // Fallback to Firestore players/{uid}.avatarUrl when disk cache does not contain it
    const auth = await verifyBearerAuth(req.headers?.authorization as string | undefined).catch(() => null);
    if (auth?.idToken) {
      const db = getServerFirestoreAdapter(auth.idToken);
      const snap = await db.getDoc(`players/${safeUid}`).catch(() => ({ exists: false as const }));
      const cloudAvatar =
        snap.exists && 'data' in snap && typeof snap.data?.avatarUrl === 'string'
          ? snap.data.avatarUrl.trim()
          : '';
      if (isValidAvatarPayload(cloudAvatar)) {
        sendJson(res, 200, {
          ok: true,
          dataUrl: cloudAvatar,
          updatedAt: Date.now(),
        });
        return;
      }
    }

    sendJson(res, 200, { ok: true, dataUrl: null, updatedAt: 0 });
  } catch {
    sendJson(res, 200, { ok: true, dataUrl: null, updatedAt: 0 });
  }
}

export async function handleUpsertAvatar(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method === 'DELETE') {
    const auth = await verifyBearerAuth(req.headers?.authorization as string | undefined);
    if (!auth) {
      sendJson(res, 401, { ok: false, error: 'Authentication required' });
      return;
    }
    const filePath = resolveAvatarFilePath(auth.uid);
    if (!filePath) {
      sendJson(res, 400, { ok: false, error: 'Invalid player ID' });
      return;
    }
    try {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch {
      // Ignore missing files
    }
    try {
      const db = getServerFirestoreAdapter(auth.idToken);
      await db.updateDoc(
        `players/${auth.uid}`,
        { avatarUrl: '', lastSeen: new Date() },
        { serverTimestampFields: ['lastSeen'] },
      );
    } catch {
      // Best-effort sync (e.g., if player profile hasn't been created yet)
    }
    sendJson(res, 200, { ok: true, removed: true });
    return;
  }

  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'Method not allowed' });
    return;
  }

  const auth = await verifyBearerAuth(req.headers?.authorization as string | undefined);
  if (!auth) {
    sendJson(res, 401, { ok: false, error: 'Authentication required' });
    return;
  }
  const filePath = resolveAvatarFilePath(auth.uid);
  if (!filePath) {
    sendJson(res, 400, { ok: false, error: 'Invalid player ID' });
    return;
  }

  const body = (req.body || {}) as { dataUrl?: unknown };
  if (!isValidAvatarPayload(body.dataUrl)) {
    sendJson(res, 400, { ok: false, error: 'Invalid or oversized avatar image' });
    return;
  }

  try {
    fs.mkdirSync(AVATAR_STORE_DIR, { recursive: true });
    const cleanDataUrl = body.dataUrl.trim();
    const record = {
      uid: auth.uid,
      dataUrl: cleanDataUrl,
      updatedAt: Date.now(),
    };
    fs.writeFileSync(filePath, JSON.stringify(record), 'utf8');
    try {
      const db = getServerFirestoreAdapter(auth.idToken);
      await db.updateDoc(
        `players/${auth.uid}`,
        { avatarUrl: cleanDataUrl, lastSeen: new Date(record.updatedAt) },
        { serverTimestampFields: ['lastSeen'] },
      );
    } catch {
      // Best-effort cloud sync
    }
    sendJson(res, 200, { ok: true, updatedAt: record.updatedAt });
  } catch {
    sendJson(res, 500, { ok: false, error: 'Failed to store profile photo' });
  }
}
