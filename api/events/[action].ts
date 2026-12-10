import {
  handleAcceptMission,
  handleAdminAuditView,
  handleAdminEventAction,
  handleAdminSaveEvent,
  handleClaimMilestone,
  handleClaimWeeklyWinner,
  handleEventHistory,
  handleEventsOverview,
  handleFinalizeWeek,
  handleOpenCrate,
  handleUseEventItem,
  handleVerifyMission,
  handleVerifyQuestStep,
  handleWeeklyLeaderboard,
} from '../../server/eventHandlers.js';
import {
  applyCorsHeaders,
  enforceMinimumClientVersion,
  getQueryParam,
  sendEmpty,
  sendJson,
  type ApiRequest,
  type ApiResponse,
} from '../../server/httpHelpers.js';

const EVENT_ACTION_HANDLERS: Record<
  string,
  (req: ApiRequest, res: ApiResponse) => Promise<void>
> = {
  overview: handleEventsOverview,
  'accept-mission': handleAcceptMission,
  'verify-mission': handleVerifyMission,
  'verify-quest-step': handleVerifyQuestStep,
  'claim-milestone': handleClaimMilestone,
  'open-crate': handleOpenCrate,
  'use-item': handleUseEventItem,
  leaderboard: handleWeeklyLeaderboard,
  'finalize-week': handleFinalizeWeek,
  'claim-weekly-winner': handleClaimWeeklyWinner,
  history: handleEventHistory,
  'admin-save': handleAdminSaveEvent,
  'admin-action': handleAdminEventAction,
  'admin-audit': handleAdminAuditView,
};

function extractActionFromRequest(req: ApiRequest): string {
  const fromQuery = getQueryParam(req, 'action').trim();
  if (fromQuery) return fromQuery;
  const pathname = (req.url || '').split('?')[0];
  const prefix = '/api/events/';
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
  const routeHandler = Object.prototype.hasOwnProperty.call(EVENT_ACTION_HANDLERS, action)
    ? EVENT_ACTION_HANDLERS[action]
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
      error: 'Events endpoint not found.',
    });
    return;
  }

  if (!enforceMinimumClientVersion(req, res)) {
    return;
  }

  try {
    await routeHandler(req, res);
  } catch (err) {
    console.error('[api/events] Unhandled exception for action:', action, err);
    if (!res.headersSent && !res.writableEnded) {
      applyCorsHeaders(req, res);
      sendJson(res, 500, {
        ok: false,
        code: 'EVENTS_UNHANDLED_ERROR',
        error: 'The events service encountered an unexpected server error.',
      });
    }
  }
}
