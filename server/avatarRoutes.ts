import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isServiceAccountConfigured, verifyBearerAuth } from './firebaseAdmin.js';
import { getServerFirestoreAdapter } from './firestoreClient.js';
import {
  applyCorsHeaders,
  readJsonBody,
  sendEmpty,
  sendJson,
  type ApiRequest,
  type ApiResponse,
} from './httpHelpers.js';

const IS_SERVERLESS = Boolean(
  process.env.VERCEL ||
    process.env.VERCEL_ENV ||
    process.env.AWS_LAMBDA_FUNCTION_NAME ||
    process.env.FUNCTION_TARGET,
);
const AVATAR_STORE_DIR = IS_SERVERLESS
  ? path.join(os.tmpdir(), 'cet-avatar-store')
  : path.resolve(process.cwd(), '.avatar-store');
const MAX_DATA_URL_LEN = 115_000;
const UID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

interface AvatarCacheRecord {
  uid: string;
  dataUrl: string;
  updatedAt: number;
}

const memAvatarStore = new Map<string, AvatarCacheRecord>();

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

const MAX_FIRESTORE_AVATAR_DATA_URL_LEN = 100_000;
const MAX_FIRESTORE_AVATAR_BYTES = 102_400;

function isValidAvatarPayload(dataUrl: unknown): dataUrl is string {
  if (typeof dataUrl !== 'string') return false;
  const trimmed = dataUrl.trim();
  return (
    trimmed.length > 0 &&
    trimmed.length <= MAX_DATA_URL_LEN &&
    /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(trimmed)
  );
}

function getDataUrlByteLength(dataUrl: string): number {
  const comma = dataUrl.indexOf(',');
  if (comma < 0) return 0;
  const b64 = dataUrl.slice(comma + 1).trim();
  if (!b64) return 0;
  let padding = 0;
  if (b64.endsWith('==')) padding = 2;
  else if (b64.endsWith('=')) padding = 1;
  return Math.max(0, Math.floor((b64.length * 3) / 4) - padding);
}

function getFirestoreAvatarMimeType(dataUrl: string): 'image/webp' | 'image/jpeg' | null {
  const m = /^data:(image\/(?:webp|jpeg));base64,/i.exec(dataUrl.trim());
  return m ? (m[1].toLowerCase() as 'image/webp' | 'image/jpeg') : null;
}

function writeDiskCacheSafe(filePath: string, record: AvatarCacheRecord): void {
  try {
    fs.mkdirSync(AVATAR_STORE_DIR, { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(record), 'utf8');
  } catch {
    // Ignore read-only/ephemeral FS issues cleanly; memory + Firestore remain authoritative
  }
}

function removeDiskCacheSafe(filePath: string): void {
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {
    // Ignore FS issues
  }
}

function readDiskCacheSafe(filePath: string): AvatarCacheRecord | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<AvatarCacheRecord>;
    if (isValidAvatarPayload(parsed?.dataUrl)) {
      return {
        uid: String(parsed.uid || ''),
        dataUrl: parsed.dataUrl.trim(),
        updatedAt: Number(parsed.updatedAt) || 0,
      };
    }
  } catch {
    // Ignore corrupt cache entries
  }
  return null;
}

export async function handleGetAvatar(
  uidParam: string,
  req: ApiRequest,
  res: ApiResponse,
): Promise<void> {
  const corsAllowed = applyCorsHeaders(req, res);
  if (req.method === 'OPTIONS') {
    sendEmpty(res, corsAllowed ? 204 : 403);
    return;
  }
  if (!corsAllowed) {
    sendJson(res, 403, { ok: false, code: 'ORIGIN_NOT_ALLOWED', error: 'Origin not allowed' });
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(res, 405, { ok: false, error: 'Method not allowed' });
    return;
  }

  const safeUid = sanitizeUid(uidParam);
  const filePath = safeUid ? resolveAvatarFilePath(safeUid) : null;
  if (!filePath || !safeUid) {
    if (req.method === 'HEAD') {
      sendEmpty(res, 400);
      return;
    }
    sendJson(res, 400, { ok: false, error: 'Invalid player ID' });
    return;
  }

  if (req.method === 'HEAD') {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    sendEmpty(res, 200);
    return;
  }

  try {
    // 1. Prefer authoritative Firestore avatars/{uid} and players/{uid} when auth or Admin SDK is available
    const auth = await verifyBearerAuth(req.headers?.authorization as string | undefined).catch(() => null);
    if (auth?.idToken || isServiceAccountConfigured()) {
      const db = getServerFirestoreAdapter(auth?.idToken || '');
      const [avatarSnap, playerSnap] = await Promise.all([
        db.getDoc(`avatars/${safeUid}`).catch(() => null),
        db.getDoc(`players/${safeUid}`).catch(() => null),
      ]);

      const avatarDocData = avatarSnap && avatarSnap.exists && 'data' in avatarSnap ? avatarSnap.data : undefined;
      const rawAvatarDocUrl = typeof avatarDocData?.dataUrl === 'string' ? avatarDocData.dataUrl.trim() : '';
      if (isValidAvatarPayload(rawAvatarDocUrl)) {
        const ver = Number(avatarDocData?.ver) > 0 ? Math.floor(Number(avatarDocData?.ver)) : Date.now();
        const rec: AvatarCacheRecord = { uid: safeUid, dataUrl: rawAvatarDocUrl, updatedAt: ver };
        memAvatarStore.set(safeUid, rec);
        writeDiskCacheSafe(filePath, rec);
        sendJson(res, 200, { ok: true, dataUrl: rawAvatarDocUrl, updatedAt: ver });
        return;
      }

      if (playerSnap && playerSnap.exists && 'data' in playerSnap && playerSnap.data) {
        const rawAvatar = typeof playerSnap.data.avatarUrl === 'string' ? playerSnap.data.avatarUrl.trim() : '';
        if (isValidAvatarPayload(rawAvatar) || /^https:\/\/[^\s"'<>]+$/.test(rawAvatar)) {
          const updatedAt = Date.now();
          if (isValidAvatarPayload(rawAvatar)) {
            const rec: AvatarCacheRecord = { uid: safeUid, dataUrl: rawAvatar, updatedAt };
            memAvatarStore.set(safeUid, rec);
            writeDiskCacheSafe(filePath, rec);
          }
          sendJson(res, 200, { ok: true, dataUrl: rawAvatar, updatedAt });
          return;
        }
        // Authoritative Firestore confirms neither avatars/{uid} nor players/{uid}.avatarUrl has an image
        memAvatarStore.delete(safeUid);
        removeDiskCacheSafe(filePath);
        sendJson(res, 200, { ok: true, dataUrl: null, updatedAt: 0 });
        return;
      }
    }

    // 2. Fallback to fast local memory / tmp cache (offline / local dev / unauthenticated preview)
    const memHit = memAvatarStore.get(safeUid);
    if (memHit && isValidAvatarPayload(memHit.dataUrl)) {
      sendJson(res, 200, {
        ok: true,
        dataUrl: memHit.dataUrl,
        updatedAt: memHit.updatedAt,
      });
      return;
    }

    const diskHit = readDiskCacheSafe(filePath);
    if (diskHit) {
      memAvatarStore.set(safeUid, diskHit);
      sendJson(res, 200, {
        ok: true,
        dataUrl: diskHit.dataUrl,
        updatedAt: diskHit.updatedAt,
      });
      return;
    }

    sendJson(res, 200, { ok: true, dataUrl: null, updatedAt: 0 });
  } catch {
    sendJson(res, 200, { ok: true, dataUrl: null, updatedAt: 0 });
  }
}

export async function handleUpsertAvatar(req: ApiRequest, res: ApiResponse): Promise<void> {
  const corsAllowed = applyCorsHeaders(req, res);
  if (req.method === 'OPTIONS') {
    sendEmpty(res, corsAllowed ? 204 : 403);
    return;
  }
  if (!corsAllowed) {
    sendJson(res, 403, { ok: false, code: 'ORIGIN_NOT_ALLOWED', error: 'Origin not allowed' });
    return;
  }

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
    memAvatarStore.delete(auth.uid);
    removeDiskCacheSafe(filePath);
    let syncedCloud = false;
    try {
      const db = getServerFirestoreAdapter(auth.idToken);
      await db.runTransaction(async (tx) => {
        tx.delete(`avatars/${auth.uid}`);
        tx.update(`players/${auth.uid}`, { avatarUrl: '', avatarVer: 0 });
      });
      syncedCloud = true;
    } catch {
      // Best-effort sync (e.g., if player profile hasn't been created yet)
    }
    sendJson(res, 200, { ok: true, removed: true, syncedCloud });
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

  let body: Record<string, unknown>;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') {
      sendJson(res, 413, { ok: false, error: 'Avatar payload too large' });
      return;
    }
    sendJson(res, 400, { ok: false, error: 'Invalid JSON payload' });
    return;
  }

  if (!isValidAvatarPayload(body.dataUrl)) {
    sendJson(res, 400, { ok: false, error: 'Invalid or oversized avatar image' });
    return;
  }

  const cleanDataUrl = body.dataUrl.trim();
  const updatedAt = Date.now();
  const record: AvatarCacheRecord = {
    uid: auth.uid,
    dataUrl: cleanDataUrl,
    updatedAt,
  };
  memAvatarStore.set(auth.uid, record);
  writeDiskCacheSafe(filePath, record);

  let syncedCloud = false;
  const mimeType = getFirestoreAvatarMimeType(cleanDataUrl);
  const bytes = getDataUrlByteLength(cleanDataUrl);
  if (
    mimeType &&
    cleanDataUrl.length <= MAX_FIRESTORE_AVATAR_DATA_URL_LEN &&
    bytes >= 1 &&
    bytes <= MAX_FIRESTORE_AVATAR_BYTES
  ) {
    try {
      const db = getServerFirestoreAdapter(auth.idToken);
      await db.runTransaction(async (tx) => {
        tx.set(
          `avatars/${auth.uid}`,
          {
            uid: auth.uid,
            dataUrl: cleanDataUrl,
            mimeType,
            bytes,
            ver: updatedAt,
            updatedAt: new Date(updatedAt),
          },
          { serverTimestampFields: ['updatedAt'] },
        );
        tx.update(
          `players/${auth.uid}`,
          { avatarUrl: '', avatarVer: updatedAt, lastSeen: new Date(updatedAt) },
          { serverTimestampFields: ['lastSeen'] },
        );
      });
      syncedCloud = true;
    } catch {
      syncedCloud = false;
    }
  }

  sendJson(res, 200, { ok: true, updatedAt, syncedCloud });
}
