import { handleGetAvatar } from '../../../server/avatarRoutes.js';
import {
  applyCorsHeaders,
  getQueryParam,
  sendJson,
  type ApiRequest,
  type ApiResponse,
} from '../../../server/httpHelpers.js';

function extractUidFromRequest(req: ApiRequest): string {
  const fromQuery = getQueryParam(req, 'uid').trim();
  if (fromQuery) return fromQuery;
  const pathname = (req.url || '').split('?')[0];
  const prefix = '/api/profile/avatar/';
  const idx = pathname.indexOf(prefix);
  if (idx === -1) return '';
  const tail = pathname.slice(idx + prefix.length).split('/')[0] || '';
  try {
    return decodeURIComponent(tail).trim();
  } catch {
    return tail.trim();
  }
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  const uid = extractUidFromRequest(req);
  try {
    await handleGetAvatar(uid, req, res);
  } catch (err) {
    console.error('[api/profile/avatar/uid] Unhandled exception:', err);
    if (!res.headersSent && !res.writableEnded) {
      applyCorsHeaders(req, res);
      sendJson(res, 500, {
        ok: false,
        code: 'AVATAR_UNHANDLED_ERROR',
        error: 'Avatar service encountered an unexpected server error.',
      });
    }
  }
}
