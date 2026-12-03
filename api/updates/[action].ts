import {
  applyCorsHeaders,
  getQueryParam,
  sendEmpty,
  sendJson,
  type ApiRequest,
  type ApiResponse,
} from '../../server/httpHelpers.js';
import {
  handleDeployWebhook,
  handleUpdatePushStatus,
} from '../../server/updatePushHandlers.js';

const UPDATE_ACTION_HANDLERS: Record<
  string,
  (req: ApiRequest, res: ApiResponse) => Promise<void>
> = {
  'deploy-webhook': handleDeployWebhook,
  status: handleUpdatePushStatus,
};

function extractActionFromRequest(req: ApiRequest): string {
  const fromQuery = getQueryParam(req, 'action').trim();
  if (fromQuery) return fromQuery;
  const pathname = (req.url || '').split('?')[0];
  const prefix = '/api/updates/';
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
  const action = extractActionFromRequest(req);
  const routeHandler = Object.prototype.hasOwnProperty.call(UPDATE_ACTION_HANDLERS, action)
    ? UPDATE_ACTION_HANDLERS[action]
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
    sendJson(res, 404, {
      ok: false,
      code: 'API_NOT_FOUND',
      error: 'Updates endpoint not found.',
    });
    return;
  }

  try {
    await routeHandler(req, res);
  } catch (err) {
    console.error('[api/updates] Unhandled exception for action:', action, err);
    if (!res.headersSent && !res.writableEnded) {
      applyCorsHeaders(req, res);
      sendJson(res, 500, {
        ok: false,
        code: 'UPDATES_UNHANDLED_ERROR',
        error: 'The updates service encountered an unexpected server error.',
      });
    }
  }
}
