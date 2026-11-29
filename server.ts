import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { handleAiChat, handleAiStatus, handleAiUpgrade } from './server/aiHandlers';
import type { ApiRequest, ApiResponse } from './server/httpHelpers';

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const IS_PROD = process.env.NODE_ENV === 'production';

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));

  app.all('/api/chat', (req, res) => {
    void handleAiChat(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/ai/status', (req, res) => {
    void handleAiStatus(req as unknown as ApiRequest, res as unknown as ApiResponse);
  });

  app.all('/api/ai/upgrade', (req, res) => {
    void handleAiUpgrade(req as unknown as ApiRequest, res as unknown as ApiResponse);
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
    app.get('*', (req, res) => {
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
