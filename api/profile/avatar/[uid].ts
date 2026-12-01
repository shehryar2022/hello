import { handleGetAvatar } from '../../../server/avatarRoutes.js';
import { getQueryParam, type ApiRequest, type ApiResponse } from '../../../server/httpHelpers.js';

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
  await handleGetAvatar(uid, req, res);
}
