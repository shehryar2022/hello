import {
  handleOwnerCoAdminAccess,
  handleOwnerCoAdminAccounts,
} from '../../server/ownerAdminHandlers.js';
import {
  applyCorsHeaders,
  enforceMinimumClientVersion,
  getQueryParam,
  sendEmpty,
  sendJson,
  type ApiRequest,
  type ApiResponse,
} from '../../server/httpHelpers.js';

const ACTION_HANDLERS: Record<string, (req: ApiRequest, res: ApiResponse) => Promise<void>> = {
  access: handleOwnerCoAdminAccess,
  accounts: handleOwnerCoAdminAccounts,
};

function extractAction(req: ApiRequest): string {
  const fromQuery = getQueryParam(req, 'action').trim();
  if (fromQuery) return fromQuery;
  const pathname = (req.url || '').split('?')[0];
  const prefix = '/api/owner-admin/';
  const index = pathname.indexOf(prefix);
  if (index < 0) return '';
  const raw = pathname.slice(index + prefix.length).split('/')[0] || '';
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    return raw.trim();
  }
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  const action = extractAction(req);
  const routeHandler = Object.prototype.hasOwnProperty.call(ACTION_HANDLERS, action)
    ? ACTION_HANDLERS[action]
    : undefined;

  if (!routeHandler) {
    const corsAllowed = applyCorsHeaders(req, res);
    if (req.method === 'OPTIONS') {
      sendEmpty(res, corsAllowed ? 204 : 403);
      return;
    }
    if (!corsAllowed) {
      sendJson(res, 403, { ok: false, code: 'ORIGIN_NOT_ALLOWED', error: 'Origin not allowed.' });
      return;
    }
    sendJson(res, 404, { ok: false, code: 'OWNER_ADMIN_NOT_FOUND', error: 'Owner admin endpoint not found.' });
    return;
  }

  if (!enforceMinimumClientVersion(req, res)) return;

  try {
    await routeHandler(req, res);
  } catch (err) {
    console.error('[api/owner-admin] Unhandled error:', action, err);
    if (!res.headersSent && !res.writableEnded) {
      applyCorsHeaders(req, res);
      sendJson(res, 500, {
        ok: false,
        code: 'OWNER_ADMIN_UNHANDLED_ERROR',
        error: 'The private player-management service encountered an unexpected error.',
      });
    }
  }
}
