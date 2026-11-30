import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { handleGetAvatar, handleUpsertAvatar } from './server/avatarRoutes';
import {
  handleClaimReward,
  handlePromoteRank,
  handlePurchaseBooster,
  handlePurchaseBundle,
  handlePurchaseCosmetic,
  handlePurchaseQueueSubscription,
  handlePurchaseSticker,
  handlePurchaseSubscription,
} from './server/economyHandlers';
import {
  handleBlockPlayer,
  handleCheckStreaks,
  handleFriendRequest,
  handleMarkDmRead,
  handleRemoveFriend,
  handleReportPlayer,
  handleSendDm,
} from './server/socialHandlers';
import type { ApiRequest, ApiResponse } from './server/httpHelpers';

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const IS_PROD = process.env.NODE_ENV === 'production';

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));

  app.get('/api/profile/avatar/:uid', (req, res) => {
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

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { index: false }));
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        next();
        return;
      }
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`Server listening on http://${HOST}:${PORT}`);
  });
}

void startServer();
