import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { handleGetAvatar, handleUpsertAvatar } from './server/avatarRoutes.js';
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
} from './server/economyHandlers.js';
import {
  handleBuddyCoinAdmin,
  handleClaimBuddyStreak,
  handleSyncBuddyCoins,
} from './server/buddyCoinService.js';
import {
  handleBlockPlayer,
  handleCheckStreaks,
  handleFriendRequest,
  handleMarkDmRead,
  handleRemoveFriend,
  handleReportPlayer,
  handleSendDm,
} from './server/socialHandlers.js';
import {
  handleAdsStatus,
  handleClaimAdMilestone,
  handleGetAdProgress,
  handleReconcileAdRewards,
} from './server/adsHandlers.js';
import {
  handleAiAdAdmin,
  handleAiAdAppeal,
  handleCompleteAiAdSession,
  handleEndAiAdSession,
  handleGetAiAdsState,
  handleReportAiAdProgress,
  handleReserveAiAdSlot,
} from './server/aiAdsHandlers.js';
import {
  handleDeployWebhook,
  handleUpdatePushStatus,
} from './server/updatePushHandlers.js';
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
} from './server/eventHandlers.js';
import {
  handleOwnerCoAdminAccess,
  handleOwnerCoAdminAccounts,
} from './server/ownerAdminHandlers.js';
import {
  handleEmpireAction,
  handleEmpireAdminEconomy,
  handleEmpireLeaderboard,
  handleEmpireQuotes,
  handleEmpireState,
} from './server/empireHandlers.js';
import { enforceMinimumClientVersion, type ApiRequest, type ApiResponse } from './server/httpHelpers.js';

const PORT = 3000;
const HOST = '0.0.0.0';
const IS_PROD = process.env.NODE_ENV === 'production';

async function startServer(): Promise<void> {
  const app = express();
  const httpServer = http.createServer(app);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));

  app.use(['/api/economy', '/api/events', '/api/ads', '/api/social', '/api/owner-admin'], (req, res, next) => {
    if (!enforceMinimumClientVersion(req as unknown as ApiRequest, res as unknown as ApiResponse)) {
      return;
    }
    next();
  });

  app.all('/api/profile/avatar/:uid', (req, res) => {
    void handleGetAvatar(
      String(req.params?.uid || ''),
      req as unknown as ApiRequest,
      res as unknown as ApiResponse,
    );
  });

  app.all('/api/profile/avatar', (req, res) => {
    void handleUpsertAvatar(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/economy/promote-rank', (req, res) => {
    void handlePromoteRank(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/economy/purchase-cosmetic', (req, res) => {
    void handlePurchaseCosmetic(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/economy/purchase-bundle', (req, res) => {
    void handlePurchaseBundle(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/economy/claim-reward', (req, res) => {
    void handleClaimReward(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/economy/claim-history', (req, res) => {
    void handleGetClaimHistory(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/economy/purchase-subscription', (req, res) => {
    void handlePurchaseSubscription(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/economy/purchase-queue-subscription', (req, res) => {
    void handlePurchaseQueueSubscription(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/economy/purchase-booster', (req, res) => {
    void handlePurchaseBooster(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/economy/purchase-sticker', (req, res) => {
    void handlePurchaseSticker(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/economy/purchase-theme-trial', (req, res) => {
    void handlePurchaseThemeTrial(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/economy/restriction-status', (req, res) => {
    void handleGetEconomyRestrictionStatus(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/economy/sync-session-tick', (req, res) => {
    void handleSyncSessionTick(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/economy/claim-offline', (req, res) => {
    void handleClaimOfflineEarnings(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/economy/claim-buddy-streak', (req, res) => {
    void handleClaimBuddyStreak(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/economy/sync-buddy-coins', (req, res) => {
    void handleSyncBuddyCoins(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/economy/buddy-coin-admin', (req, res) => {
    void handleBuddyCoinAdmin(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/social/friend-request', (req, res) => {
    void handleFriendRequest(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/social/remove-friend', (req, res) => {
    void handleRemoveFriend(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/social/block', (req, res) => {
    void handleBlockPlayer(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/social/report', (req, res) => {
    void handleReportPlayer(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/social/send-dm', (req, res) => {
    void handleSendDm(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/social/mark-dm-read', (req, res) => {
    void handleMarkDmRead(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/social/check-streaks', (req, res) => {
    void handleCheckStreaks(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/updates/deploy-webhook', (req, res) => {
    void handleDeployWebhook(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/updates/status', (req, res) => {
    void handleUpdatePushStatus(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/ads/status', (req, res) => {
    void handleAdsStatus(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/ads/progress', (req, res) => {
    void handleGetAdProgress(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/ads/claim-milestone', (req, res) => {
    void handleClaimAdMilestone(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/ads/reconcile', (req, res) => {
    void handleReconcileAdRewards(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/ads/ai-state', (req, res) => {
    void handleGetAiAdsState(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/ads/ai-reserve', (req, res) => {
    void handleReserveAiAdSlot(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/ads/ai-progress', (req, res) => {
    void handleReportAiAdProgress(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/ads/ai-complete', (req, res) => {
    void handleCompleteAiAdSession(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/ads/ai-session-end', (req, res) => {
    void handleEndAiAdSession(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/ads/ai-appeal', (req, res) => {
    void handleAiAdAppeal(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/ads/ai-admin', (req, res) => {
    void handleAiAdAdmin(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/events/overview', (req, res) => {
    void handleEventsOverview(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/events/accept-mission', (req, res) => {
    void handleAcceptMission(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/events/verify-mission', (req, res) => {
    void handleVerifyMission(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/events/verify-quest-step', (req, res) => {
    void handleVerifyQuestStep(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/events/claim-milestone', (req, res) => {
    void handleClaimMilestone(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/events/open-crate', (req, res) => {
    void handleOpenCrate(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/events/use-item', (req, res) => {
    void handleUseEventItem(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/events/leaderboard', (req, res) => {
    void handleWeeklyLeaderboard(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/events/finalize-week', (req, res) => {
    void handleFinalizeWeek(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/events/claim-weekly-winner', (req, res) => {
    void handleClaimWeeklyWinner(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/events/history', (req, res) => {
    void handleEventHistory(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/events/admin-save', (req, res) => {
    void handleAdminSaveEvent(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/events/admin-action', (req, res) => {
    void handleAdminEventAction(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/events/admin-audit', (req, res) => {
    void handleAdminAuditView(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/owner-admin/access', (req, res) => {
    void handleOwnerCoAdminAccess(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/owner-admin/accounts', (req, res) => {
    void handleOwnerCoAdminAccounts(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/empire/quotes', (req, res) => {
    void handleEmpireQuotes(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/empire/state', (req, res) => {
    void handleEmpireState(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/empire/action', (req, res) => {
    void handleEmpireAction(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/empire/leaderboard', (req, res) => {
    void handleEmpireLeaderboard(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/empire/admin-economy', (req, res) => {
    void handleEmpireAdminEconomy(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  // Never let unknown /api/* routes fall through to SPA index.html
  app.use('/api', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    res.status(404).json({
      ok: false,
      code: 'API_NOT_FOUND',
      error: 'API endpoint not found.',
    });
  });

  const promoDir = IS_PROD
    ? path.resolve(process.cwd(), 'dist', 'promo-videos')
    : path.resolve(process.cwd(), 'public', 'promo-videos');
  const promoFallbackDir = path.resolve(process.cwd(), 'public', 'promo-videos');
  const setPromoHeaders = (res: express.Response, filePath: string) => {
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (filePath.endsWith('.mp4')) {
      res.setHeader('Content-Type', 'video/mp4');
    } else if (filePath.endsWith('.webp')) {
      res.setHeader('Content-Type', 'image/webp');
    }
  };
  app.use('/promo-videos', express.static(promoDir, { acceptRanges: true, index: false, setHeaders: setPromoHeaders }));
  if (promoFallbackDir !== promoDir) {
    app.use('/promo-videos', express.static(promoFallbackDir, { acceptRanges: true, index: false, setHeaders: setPromoHeaders }));
  }

  if (!IS_PROD) {
    const disableHmr = Boolean(
      process.env.DISABLE_HMR === 'true' || process.env.APPLET_ID || process.env.K_SERVICE,
    );
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        hmr: disableHmr ? false : { server: httpServer },
        ...(disableHmr ? { watch: null } : {}),
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distDir, {
        index: false,
        setHeaders(res, filePath) {
          if (filePath.endsWith(`${path.sep}version.json`) || filePath.endsWith(`${path.sep}index.html`)) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
          } else if (filePath.endsWith(`${path.sep}sw.js`)) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
            res.setHeader('Service-Worker-Allowed', '/');
            res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          } else if (filePath.endsWith(`${path.sep}sw-push.js`)) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
            res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          } else if (filePath.endsWith(`${path.sep}manifest.webmanifest`)) {
            res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      }),
    );
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        next();
        return;
      }
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  httpServer.listen(PORT, HOST, () => {
    console.log(`Server listening on http://${HOST}:${PORT}`);
  });
}

void startServer();
