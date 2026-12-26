import {
  handleEmpireAction,
  handleEmpireAdminEconomy,
  handleEmpireLeaderboard,
  handleEmpireQuotes,
  handleEmpireState,
} from '../../server/empireHandlers.js';
import {
  applyCorsHeaders,
  getQueryParam,
  sendEmpty,
  sendJson,
  type ApiRequest,
  type ApiResponse,
} from '../../server/httpHelpers.js';

const ACTION_HANDLERS: Record<string, (req: ApiRequest, res: ApiResponse) => Promise<void>> = {
  quotes: handleEmpireQuotes,
  state: handleEmpireState,
  action: handleEmpireAction,
  leaderboard: handleEmpireLeaderboard,
  'admin-economy': handleEmpireAdminEconomy,
};

function extractAction(req: ApiRequest): string {
  const fromQuery = getQueryParam(req, 'action').trim();
  if (fromQuery) return fromQuery;
  const pathname = (req.url || '').split('?')[0];
  const prefix = '/api/empire/';
  const index = pathname.indexOf(prefix);
  if (index < 0) return '';
  return (pathname.slice(index + prefix.length).split('/')[0] || '').trim();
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
    sendJson(res, 404, { ok: false, code: 'EMPIRE_NOT_FOUND', error: 'Empire endpoint not found.' });
    return;
  }

  try {
    await routeHandler(req, res);
  } catch (err) {
    console.error('[api/empire] unhandled error:', action, err);
    if (!res.headersSent && !res.writableEnded) {
      applyCorsHeaders(req, res);
      sendJson(res, 500, { ok: false, error: 'Empire service encountered an unexpected error.' });
    }
  }
}
