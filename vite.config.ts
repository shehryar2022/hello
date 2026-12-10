import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

function readAppReleaseVersion(): string {
  try {
    const changelogPath = path.resolve(import.meta.dirname, 'src/game/changelog.ts');
    const src = fs.readFileSync(changelogPath, 'utf8');
    const match = src.match(/export const CURRENT_APP_VERSION\s*=\s*['"]([^'"]+)['"]/);
    if (match?.[1]) return match[1].trim();
  } catch {
    // Fallback below
  }
  return '2.6';
}

const BUILD_VERSION = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
const APP_VERSION = readAppReleaseVersion();
const BUILT_AT = Date.now();

function versionManifestPlugin(version: string, appVersion: string, builtAt: number): Plugin {
  const payload = JSON.stringify({
    version,
    appVersion,
    minAppVersion: appVersion,
    mandatory: true,
    builtAt,
  });

  const serveVersionJson = (
    req: { url?: string },
    res: {
      statusCode: number;
      setHeader: (name: string, value: string) => void;
      end: (body: string) => void;
    },
    next: () => void,
  ) => {
    const cleanUrl = (req.url || '').split('?')[0];
    if (cleanUrl === '/version.json') {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.end(payload);
      return;
    }
    next();
  };

  return {
    name: 'version-manifest',
    configureServer(server) {
      server.middlewares.use(serveVersionJson);
    },
    configurePreviewServer(server) {
      server.middlewares.use(serveVersionJson);
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: payload,
      });
    },
  };
}

export default defineConfig(() => {
  return {
    define: {
      __APP_VERSION__: JSON.stringify(BUILD_VERSION),
    },
    plugins: [
      react(),
      tailwindcss(),
      versionManifestPlugin(BUILD_VERSION, APP_VERSION, BUILT_AT),
      VitePWA({
        registerType: 'prompt',
        injectRegister: false,
        manifestFilename: 'manifest.webmanifest',
        includeAssets: [
          'icon.svg',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
          'sw-push.js',
        ],
        manifest: {
          id: '/',
          name: 'Country Economy Tycoon',
          short_name: 'EconTycoon',
          description:
            "Build your nation's economy, manage policies and government projects, collect stickers, and compete on the live GDP leaderboard.",
          start_url: '/',
          scope: '/',
          display: 'standalone',
          display_override: ['window-controls-overlay', 'standalone'],
          orientation: 'any',
          theme_color: '#f2f5fc',
          background_color: '#f2f5fc',
          categories: ['games', 'simulation', 'strategy'],
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          importScripts: ['/sw-push.js'],
          globPatterns: ['**/*.{js,css,html,ico,png,svg,jpg,jpeg,webp,woff2}'],
          globIgnores: [
            '**/version.json',
            '**/assets/aistudio/**',
            '**/promo-videos/*.mp4',
            '**/promo-videos/*.webm',
            '**/sw-push.js',
            '**/robots.txt',
          ],
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [
            /^\/api\//,
            /^\/__\/auth\//,
            /^\/promo-videos\//,
            /^\/robots\.txt$/,
            /^\/version\.json$/,
            /^\/sw\.js$/,
            /^\/sw-push\.js$/,
            /^\/manifest\.webmanifest$/,
          ],
          skipWaiting: false,
          clientsClaim: true,
          cleanupOutdatedCaches: true,
          maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'cet-google-fonts-css',
                expiration: {
                  maxEntries: 12,
                  maxAgeSeconds: 60 * 60 * 24 * 14,
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'cet-google-fonts-files',
                cacheableResponse: { statuses: [0, 200] },
                expiration: {
                  maxEntries: 24,
                  maxAgeSeconds: 60 * 60 * 24 * 90,
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'classic',
          navigateFallback: 'index.html',
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(import.meta.dirname, 'dist', 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
        },
      },
    ],
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
