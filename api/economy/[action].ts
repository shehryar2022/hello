import {
  handleClaimOfflineEarnings,
  handleClaimReward,
  handleGetClaimHistory,
  handleGetEconomyRestrictionStatus,
  handlePromoteRank,
  handlePurchaseBooster,
  handlePurchaseBundle,
  handlePurchaseCosmetic,
  handlePurchaseQueueSubscription,
  handlePurchaseSticker,
  handlePurchaseSubscription,
  handlePurchaseThemeTrial,
  handleSyncSessionTick,
} from '../../server/economyHandlers.js';
import {
  handleBuddyCoinAdmin,
  handleClaimBuddyStreak,
  handleSyncBuddyCoins,
} from '../../server/buddyCoinService.js';
import {
  applyCorsHeaders,
  enforceMinimumClientVersion,
  getQueryParam,
  sendEmpty,
  sendJson,
  type ApiRequest,
  type ApiResponse,
} from '../../server/httpHelpers.js';

const ECONOMY_ACTION_HANDLERS: Record<
  string,
  (req: ApiRequest, res: ApiResponse) => Promise<void>
> = {
  'buddy-coin-admin': handleBuddyCoinAdmin,
  'claim-buddy-streak': handleClaimBuddyStreak,
  'claim-history': handleGetClaimHistory,
  'claim-offline': handleClaimOfflineEarnings,
  'claim-reward': handleClaimReward,
  'promote-rank': handlePromoteRank,
  'purchase-booster': handlePurchaseBooster,
  'purchase-bundle': handlePurchaseBundle,
  'purchase-cosmetic': handlePurchaseCosmetic,
  'purchase-queue-subscription': handlePurchaseQueueSubscription,
  'purchase-sticker': handlePurchaseSticker,
  'purchase-subscription': handlePurchaseSubscription,
  'purchase-theme-trial': handlePurchaseThemeTrial,
  'restriction-status': handleGetEconomyRestrictionStatus,
  'sync-buddy-coins': handleSyncBuddyCoins,
  'sync-session-tick': handleSyncSessionTick,
};

function extractActionFromRequest(req: ApiRequest): string {
  const fromQuery = getQueryParam(req, 'action').trim();
  if (fromQuery) return fromQuery;
  const pathname = (req.url || '').split('?')[0];
  const prefix = '/api/economy/';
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
  const routeHandler = Object.prototype.hasOwnProperty.call(ECONOMY_ACTION_HANDLERS, action)
    ? ECONOMY_ACTION_HANDLERS[action]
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
      error: 'Economy endpoint not found.',
    });
    return;
  }

  if (!enforceMinimumClientVersion(req, res)) {
    return;
  }

  try {
    await routeHandler(req, res);
  } catch (err) {
    console.error('[api/economy] Unhandled exception for action:', action, err);
    if (!res.headersSent && !res.writableEnded) {
      applyCorsHeaders(req, res);
      sendJson(res, 500, {
        ok: false,
        code: 'ECONOMY_UNHANDLED_ERROR',
        error: 'The economy service encountered an unexpected server error.',
      });
    }
  }
}
