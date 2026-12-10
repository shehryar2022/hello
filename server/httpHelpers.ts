import type { IncomingMessage, ServerResponse } from 'node:http';
import { CURRENT_APP_VERSION } from '../src/game/changelog.js';
import { compareAppVersions } from '../src/game/versionCheck.js';

export interface ApiRequest extends IncomingMessage {
  body?: unknown;
  query?: Record<string, string | string[] | undefined>;
  method?: string;
}

export interface ApiResponse extends ServerResponse {
  status?: (code: number) => ApiResponse;
  json?: (payload: unknown) => void;
  send?: (body: string | Buffer) => void;
}

const STATIC_ALLOWED_ORIGINS = new Set([
  'https://pakora-tab.web.app',
  'https://pakora-tab.firebaseapp.com',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5173',
]);

function cleanEnvOriginToken(raw: string): string {
  let s = raw.replace(/^\uFEFF/, '').trim();
  while (
    s.length >= 2 &&
    ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'")))
  ) {
    s = s.slice(1, -1).trim();
  }
  return s.replace(/\/+$/, '');
}

export function isOriginAllowed(req: ApiRequest): { allowed: boolean; origin: string } {
  const rawOrigin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  if (!rawOrigin) {
    return { allowed: true, origin: '' };
  }
  const normalizedOrigin = rawOrigin.replace(/\/+$/, '').toLowerCase();

  if (STATIC_ALLOWED_ORIGINS.has(normalizedOrigin)) {
    return { allowed: true, origin: rawOrigin };
  }

  const extra = cleanEnvOriginToken(process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => cleanEnvOriginToken(s).toLowerCase())
    .filter(Boolean);
  if (extra.includes(normalizedOrigin)) {
    return { allowed: true, origin: rawOrigin };
  }

  // Allow configured deployment origin env vars (Vercel / Firebase / custom)
  for (const envOriginCandidate of [
    process.env.APP_PUBLIC_ORIGIN,
    process.env.VERCEL_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
    process.env.VERCEL_BRANCH_URL,
  ]) {
    const raw = cleanEnvOriginToken(String(envOriginCandidate || ''));
    if (!raw) continue;
    const normalized = (raw.startsWith('http://') || raw.startsWith('https://') ? raw : `https://${raw}`).toLowerCase();
    if (normalized === normalizedOrigin) {
      return { allowed: true, origin: rawOrigin };
    }
  }

  // Allow same-host origins, localhost dev ports, and Vercel/Cloud Run/AI Studio preview deployments
  try {
    const parsed = new URL(rawOrigin);
    const rawHostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '');
    const firstHost = rawHostHeader.split(',')[0]?.trim().toLowerCase() || '';
    const reqHost = firstHost.replace(/:\d+$/, '');
    if (reqHost && parsed.hostname.toLowerCase() === reqHost) {
      return { allowed: true, origin: rawOrigin };
    }
    const lowerHost = parsed.hostname.toLowerCase();
    if (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      (lowerHost === 'localhost' || lowerHost === '127.0.0.1' || lowerHost === '::1' || lowerHost === '[::1]')
    ) {
      return { allowed: true, origin: rawOrigin };
    }
    if (
      parsed.protocol === 'https:' &&
      (lowerHost.endsWith('.vercel.app') ||
        lowerHost.endsWith('.run.app') ||
        lowerHost.endsWith('.scf.usercontent.goog') ||
        lowerHost.endsWith('.googleusercontent.com'))
    ) {
      return { allowed: true, origin: rawOrigin };
    }
  } catch {
    return { allowed: false, origin: rawOrigin };
  }

  return { allowed: false, origin: rawOrigin };
}

export function applyCorsHeaders(req: ApiRequest, res: ApiResponse): boolean {
  const { allowed, origin } = isOriginAllowed(req);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, HEAD, OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, X-Cety-App-Version',
  );
  res.setHeader(
    'Access-Control-Expose-Headers',
    'X-Cety-Server-App-Version, X-Cety-Min-App-Version',
  );
  res.setHeader('X-Cety-Server-App-Version', CURRENT_APP_VERSION);
  res.setHeader('X-Cety-Min-App-Version', CURRENT_APP_VERSION);
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  if (allowed && origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  }
  return allowed;
}

export function enforceMinimumClientVersion(req: ApiRequest, res: ApiResponse): boolean {
  if (req.method === 'OPTIONS') {
    return true;
  }
  const rawHdr = req.headers?.['x-cety-app-version'];
  const clientVersion = Array.isArray(rawHdr)
    ? String(rawHdr[0] || '').trim()
    : typeof rawHdr === 'string'
      ? rawHdr.trim()
      : '';
  if (!clientVersion) {
    return true;
  }
  if (compareAppVersions(clientVersion, CURRENT_APP_VERSION) < 0) {
    applyCorsHeaders(req, res);
    sendJson(res, 426, {
      ok: false,
      code: 'UPDATE_REQUIRED',
      mandatory: true,
      requiredAppVersion: CURRENT_APP_VERSION,
      clientAppVersion: clientVersion,
      error: `Game update v${CURRENT_APP_VERSION} is required before continuing gameplay (running v${clientVersion}).`,
    });
    return false;
  }
  return true;
}

export function sendJson(res: ApiResponse, statusCode: number, payload: unknown): void {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  const statusFn = res.status;
  const jsonFn = res.json;
  if (typeof statusFn === 'function' && typeof jsonFn === 'function') {
    const chained = statusFn.call(res, statusCode);
    if (typeof chained?.json === 'function') {
      chained.json(payload);
      return;
    }
  }
  res.statusCode = statusCode;
  res.end(JSON.stringify(payload));
}

export function sendEmpty(res: ApiResponse, statusCode: number): void {
  const statusFn = res.status;
  const sendFn = res.send;
  if (typeof statusFn === 'function' && typeof sendFn === 'function') {
    const chained = statusFn.call(res, statusCode);
    if (typeof chained?.send === 'function') {
      chained.send('');
      return;
    }
  }
  res.statusCode = statusCode;
  res.end('');
}

export async function readJsonBody(req: ApiRequest): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body as Record<string, unknown>;
  }
  if (Buffer.isBuffer(req.body)) {
    const rawText = req.body.toString('utf8').trim();
    if (!rawText) return {};
    try {
      const parsed = JSON.parse(rawText);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  if (typeof req.body === 'string' && req.body.trim()) {
    try {
      const parsed = JSON.parse(req.body);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }

  const chunks: Buffer[] = [];
  let totalBytes = 0;
  const maxBytes = 256 * 1024;

  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > maxBytes) {
      throw new Error('PAYLOAD_TOO_LARGE');
    }
    chunks.push(buf);
  }

  if (chunks.length === 0) return {};
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function getQueryParam(req: ApiRequest, key: string): string {
  if (req.query && key in req.query) {
    const val = req.query[key];
    return Array.isArray(val) ? String(val[0] || '') : String(val || '');
  }
  const rawUrl = req.url || '';
  const qIdx = rawUrl.indexOf('?');
  if (qIdx === -1) return '';
  const params = new URLSearchParams(rawUrl.slice(qIdx + 1));
  return params.get(key) || '';
}
