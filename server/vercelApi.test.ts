import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { Readable } from 'node:stream';
import adsActionHandler from '../api/ads/[action]';
import economyActionHandler from '../api/economy/[action]';
import eventsActionHandler from '../api/events/[action]';
import avatarUpsertHandler from '../api/profile/avatar';
import avatarGetHandler from '../api/profile/avatar/[uid]';
import updatesActionHandler from '../api/updates/[action]';
import {
  getAdminConfigDiagnostic,
  isServiceAccountConfigured,
  loadFirebasePublicConfig,
  normalizePrivateKeyPem,
  parseServiceAccountFromEnvDetailed,
  resetFirebaseAdminCacheForTests,
} from './firebaseAdmin';
import { applyCorsHeaders, readJsonBody, type ApiRequest, type ApiResponse } from './httpHelpers';

interface MockResponseState {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

function createMockReqRes(options: {
  method: string;
  url: string;
  body?: unknown;
  query?: Record<string, string>;
  headers?: Record<string, string>;
}): { req: ApiRequest; res: ApiResponse; out: MockResponseState } {
  const out: MockResponseState = {
    statusCode: 200,
    headers: {},
    body: '',
  };

  const stream = Readable.from([]) as unknown as ApiRequest;
  stream.method = options.method;
  stream.url = options.url;
  stream.headers = { host: 'countryeconomysimulator.vercel.app', ...(options.headers || {}) };
  stream.query = options.query;
  stream.body = options.body;

  const res = {
    statusCode: 200,
    setHeader(name: string, value: string | number | readonly string[]) {
      out.headers[name.toLowerCase()] = Array.isArray(value) ? value.join(', ') : String(value);
      return this;
    },
    getHeader(name: string) {
      return out.headers[name.toLowerCase()];
    },
    status(code: number) {
      out.statusCode = code;
      res.statusCode = code;
      return res;
    },
    json(payload: unknown) {
      out.body = JSON.stringify(payload);
    },
    send(chunk: string | Buffer) {
      out.body = Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk || '');
    },
    end(chunk?: string | Buffer) {
      if (chunk !== undefined) {
        out.body = Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
      }
    },
  } as unknown as ApiResponse;

  return { req: stream, res, out };
}

function listFilesRecursive(dir: string): string[] {
  const out: string[] = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listFilesRecursive(full));
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

test('Vercel Hobby Serverless Function count is <= 12 and matches consolidated /api layout', () => {
  const apiRoot = path.resolve(process.cwd(), 'api');
  const actualRelFiles = listFilesRecursive(apiRoot)
    .map((f) => path.relative(process.cwd(), f).replace(/\\/g, '/'))
    .sort();

  const expectedFiles = [
    'api/ads/[action].ts',
    'api/economy/[action].ts',
    'api/events/[action].ts',
    'api/profile/avatar.ts',
    'api/profile/avatar/[uid].ts',
    'api/updates/[action].ts',
  ].sort();

  assert.equal(
    actualRelFiles.length <= 12,
    true,
    `Vercel Hobby plan allows max 12 Serverless Functions, found ${actualRelFiles.length}: ${actualRelFiles.join(', ')}`,
  );
  assert.deepEqual(actualRelFiles, expectedFiles);
});

test('POST /api/economy/* handles all 12 consolidated economy routes (OPTIONS, 401 unauthenticated, 405 wrong method)', async () => {
  const economyActions = [
    'promote-rank',
    'purchase-cosmetic',
    'purchase-bundle',
    'purchase-theme-trial',
    'claim-reward',
    'purchase-subscription',
    'purchase-queue-subscription',
    'purchase-booster',
    'purchase-sticker',
    'restriction-status',
    'sync-session-tick',
    'claim-offline',
  ];

  for (const action of economyActions) {
    const url = `/api/economy/${action}`;

    const preflight = createMockReqRes({
      method: 'OPTIONS',
      url,
      query: { action },
      headers: { origin: 'https://countryeconomysimulator.vercel.app' },
    });
    await economyActionHandler(preflight.req, preflight.res);
    assert.equal(preflight.out.statusCode, 204, `${url} OPTIONS should return 204`);
    assert.equal(
      preflight.out.headers['access-control-allow-origin'],
      'https://countryeconomysimulator.vercel.app',
    );

    const unauth = createMockReqRes({
      method: 'POST',
      url,
      body: { sid: 's1' },
    });
    await economyActionHandler(unauth.req, unauth.res);
    assert.equal(unauth.out.statusCode, 401, `${url} should return 401 without Bearer token`);
    assert.match(unauth.out.headers['content-type'] || '', /application\/json/);
    assert.equal(JSON.parse(unauth.out.body).ok, false);

    const wrongMethod = createMockReqRes({
      method: 'GET',
      url,
      query: { action },
    });
    await economyActionHandler(wrongMethod.req, wrongMethod.res);
    assert.equal(wrongMethod.out.statusCode, 405, `${url} should return 405 for GET`);
    assert.match(wrongMethod.out.headers['content-type'] || '', /application\/json/);
    assert.equal(JSON.parse(wrongMethod.out.body).ok, false);
  }
});

test('unknown /api/economy/* action returns JSON 404 and handles OPTIONS cleanly', async () => {
  const pre = createMockReqRes({
    method: 'OPTIONS',
    url: '/api/economy/nonexistent-action',
    query: { action: 'nonexistent-action' },
    headers: { origin: 'https://countryeconomysimulator.vercel.app' },
  });
  await economyActionHandler(pre.req, pre.res);
  assert.equal(pre.out.statusCode, 204);

  const missing = createMockReqRes({
    method: 'POST',
    url: '/api/economy/nonexistent-action',
    body: {},
  });
  await economyActionHandler(missing.req, missing.res);
  assert.equal(missing.out.statusCode, 404);
  assert.match(missing.out.headers['content-type'] || '', /application\/json/);
  assert.equal(JSON.parse(missing.out.body).code, 'API_NOT_FOUND');

  // Guard against prototype lookup bypass (e.g. "constructor" / "toString")
  const protoCall = createMockReqRes({
    method: 'POST',
    url: '/api/economy/constructor',
    query: { action: 'constructor' },
    body: {},
  });
  await economyActionHandler(protoCall.req, protoCall.res);
  assert.equal(protoCall.out.statusCode, 404);
  assert.equal(JSON.parse(protoCall.out.body).code, 'API_NOT_FOUND');

  // Removed citizen-action route returns 404
  const removedCitizen = createMockReqRes({
    method: 'POST',
    url: '/api/economy/citizen-action',
    query: { action: 'citizen-action' },
    body: {},
  });
  await economyActionHandler(removedCitizen.req, removedCitizen.res);
  assert.equal(removedCitizen.out.statusCode, 404);
  assert.equal(JSON.parse(removedCitizen.out.body).code, 'API_NOT_FOUND');
});

test('/api/profile/avatar and /api/profile/avatar/[uid] handle GET/HEAD/OPTIONS/POST/DELETE cleanly', async () => {
  const pre = createMockReqRes({
    method: 'OPTIONS',
    url: '/api/profile/avatar/player_demo_1',
    headers: { origin: 'https://countryeconomysimulator.vercel.app' },
  });
  await avatarGetHandler(pre.req, pre.res);
  assert.equal(pre.out.statusCode, 204);

  const getCall = createMockReqRes({
    method: 'GET',
    url: '/api/profile/avatar/player_demo_1',
  });
  await avatarGetHandler(getCall.req, getCall.res);
  assert.equal(getCall.out.statusCode, 200);
  assert.match(getCall.out.headers['content-type'] || '', /application\/json/);
  assert.equal(JSON.parse(getCall.out.body).ok, true);

  const headCall = createMockReqRes({
    method: 'HEAD',
    url: '/api/profile/avatar/player_demo_1',
  });
  await avatarGetHandler(headCall.req, headCall.res);
  assert.equal(headCall.out.statusCode, 200);

  const postUnauth = createMockReqRes({
    method: 'POST',
    url: '/api/profile/avatar',
    body: { dataUrl: 'data:image/png;base64,AAAA' },
  });
  await avatarUpsertHandler(postUnauth.req, postUnauth.res);
  assert.equal(postUnauth.out.statusCode, 401);
  assert.match(postUnauth.out.headers['content-type'] || '', /application\/json/);

  const delUnauth = createMockReqRes({
    method: 'DELETE',
    url: '/api/profile/avatar',
  });
  await avatarUpsertHandler(delUnauth.req, delUnauth.res);
  assert.equal(delUnauth.out.statusCode, 401);
  assert.match(delUnauth.out.headers['content-type'] || '', /application\/json/);
});

test('readJsonBody parses Buffer, string, and object bodies consistently', async () => {
  const bufReq = createMockReqRes({
    method: 'POST',
    url: '/api/economy/promote-rank',
    body: Buffer.from(JSON.stringify({ targetRank: 2, sid: 's1' }), 'utf8'),
  }).req;
  assert.deepEqual(await readJsonBody(bufReq), { targetRank: 2, sid: 's1' });

  const strReq = createMockReqRes({
    method: 'POST',
    url: '/api/economy/promote-rank',
    body: JSON.stringify({ targetRank: 3, sid: 's2' }),
  }).req;
  assert.deepEqual(await readJsonBody(strReq), { targetRank: 3, sid: 's2' });
});

test('/api/updates/* handles status GET/OPTIONS, deploy-webhook auth/405, and unknown action 404', async () => {
  const pre = createMockReqRes({
    method: 'OPTIONS',
    url: '/api/updates/status',
    query: { action: 'status' },
    headers: { origin: 'https://countryeconomysimulator.vercel.app' },
  });
  await updatesActionHandler(pre.req, pre.res);
  assert.equal(pre.out.statusCode, 204);

  const statusCall = createMockReqRes({
    method: 'GET',
    url: '/api/updates/status',
    query: { action: 'status' },
  });
  await updatesActionHandler(statusCall.req, statusCall.res);
  assert.equal(statusCall.out.statusCode, 200);
  const statusJson = JSON.parse(statusCall.out.body) as {
    ok: boolean;
    freePlanOnly: boolean;
    supportedPlatforms: string[];
  };
  assert.equal(statusJson.ok, true);
  assert.equal(statusJson.freePlanOnly, true);
  assert.deepEqual(statusJson.supportedPlatforms, ['android', 'windows']);

  const wrongMethod = createMockReqRes({
    method: 'GET',
    url: '/api/updates/deploy-webhook',
    query: { action: 'deploy-webhook' },
  });
  await updatesActionHandler(wrongMethod.req, wrongMethod.res);
  assert.equal(wrongMethod.out.statusCode, 405);

  const missingAction = createMockReqRes({
    method: 'POST',
    url: '/api/updates/unknown-route',
    query: { action: 'unknown-route' },
  });
  await updatesActionHandler(missingAction.req, missingAction.res);
  assert.equal(missingAction.out.statusCode, 404);
  assert.equal(JSON.parse(missingAction.out.body).code, 'API_NOT_FOUND');
});

test('/api/ads/* handles status, auth checks, AI promo state, and rejects removed Google Ads routes with 404', async () => {
  const pre = createMockReqRes({
    method: 'OPTIONS',
    url: '/api/ads/status',
    query: { action: 'status' },
    headers: { origin: 'https://countryeconomysimulator.vercel.app' },
  });
  await adsActionHandler(pre.req, pre.res);
  assert.equal(pre.out.statusCode, 204);

  const statusCall = createMockReqRes({
    method: 'GET',
    url: '/api/ads/status',
    query: { action: 'status' },
  });
  await adsActionHandler(statusCall.req, statusCall.res);
  assert.equal(statusCall.out.statusCode, 200);
  const statusJson = JSON.parse(statusCall.out.body) as {
    ok: boolean;
    freePlanOnly: boolean;
    dailyLimit: number;
    globalDailyLimit: number;
    aiPromoOperational: boolean;
  };
  assert.equal(statusJson.ok, true);
  assert.equal(statusJson.freePlanOnly, true);
  assert.equal(statusJson.dailyLimit, 5);
  assert.equal(statusJson.globalDailyLimit, 50);
  assert.equal(statusJson.aiPromoOperational, true);

  const unauthProg = createMockReqRes({
    method: 'GET',
    url: '/api/ads/progress',
    query: { action: 'progress' },
  });
  await adsActionHandler(unauthProg.req, unauthProg.res);
  assert.equal(unauthProg.out.statusCode, 401);

  const unauthClaim = createMockReqRes({
    method: 'POST',
    url: '/api/ads/claim-milestone',
    query: { action: 'claim-milestone' },
    body: { milestoneId: 'diamonds_5' },
  });
  await adsActionHandler(unauthClaim.req, unauthClaim.res);
  assert.equal(unauthClaim.out.statusCode, 401);

  for (const removedGoogleRoute of ['ads-txt', 'create-session', 'verify', 'ssv-callback', 'unknown-route']) {
    const gone = createMockReqRes({
      method: removedGoogleRoute === 'ads-txt' ? 'GET' : 'POST',
      url: `/api/ads/${removedGoogleRoute}`,
      query: { action: removedGoogleRoute },
    });
    await adsActionHandler(gone.req, gone.res);
    assert.equal(gone.out.statusCode, 404, `/api/ads/${removedGoogleRoute} should return 404`);
    assert.equal(JSON.parse(gone.out.body).code, 'API_NOT_FOUND');
  }

  // AI Promotional Video Ads consolidated actions (inside existing api/ads/[action].ts function)
  const aiStateCall = createMockReqRes({
    method: 'GET',
    url: '/api/ads/ai-state',
    query: { action: 'ai-state' },
  });
  await adsActionHandler(aiStateCall.req, aiStateCall.res);
  assert.equal(aiStateCall.out.statusCode, 200);
  const aiStateJson = JSON.parse(aiStateCall.out.body) as {
    ok: boolean;
    globalInventory: { totalSlots: number };
    videos: unknown[];
  };
  assert.equal(aiStateJson.ok, true);
  assert.equal(aiStateJson.globalInventory.totalSlots, 50);
  assert.equal(Array.isArray(aiStateJson.videos), true);
  assert.equal(aiStateJson.videos.length, 6);

  for (const postAction of [
    'reconcile',
    'ai-reserve',
    'ai-progress',
    'ai-complete',
    'ai-session-end',
    'ai-appeal',
    'ai-admin',
  ]) {
    const unauthPost = createMockReqRes({
      method: 'POST',
      url: `/api/ads/${postAction}`,
      query: { action: postAction },
      body: {},
    });
    await adsActionHandler(unauthPost.req, unauthPost.res);
    assert.equal(unauthPost.out.statusCode, 401, `/api/ads/${postAction} should require auth`);
  }
});

test('vercel.json excludes /api routes, /promo-videos/, /robots.txt, and /sw-push.js from SPA fallback rewrite without ads.txt', () => {
  const vercelCfg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'vercel.json'), 'utf8')) as {
    rewrites?: Array<{ source?: string; destination?: string }>;
    headers?: Array<{ source?: string; headers?: Array<{ key?: string; value?: string }> }>;
  };
  const adsTxtExists = fs.existsSync(path.resolve(process.cwd(), 'public/ads.txt'));
  assert.equal(adsTxtExists, false, 'public/ads.txt must be removed alongside AdSense');
  const robotsTxtExists = fs.existsSync(path.resolve(process.cwd(), 'public/robots.txt'));
  assert.equal(robotsTxtExists, true, 'public/robots.txt must exist for crawler directives');
  const spaRewrite = vercelCfg.rewrites?.find((r) => r.destination === '/index.html');
  assert.ok(spaRewrite?.source, 'vercel.json must configure SPA fallback rewrite');
  assert.match(spaRewrite.source, /\?!api/, 'vercel.json rewrite must exclude /api routes');
  assert.match(spaRewrite.source, /promo-videos\//, 'vercel.json rewrite must exclude /promo-videos/');
  assert.doesNotMatch(spaRewrite.source, /ads\\\.txt/, 'vercel.json must no longer reference ads.txt');
  assert.match(spaRewrite.source, /robots\\\.txt/, 'vercel.json rewrite must exclude /robots.txt');
  assert.match(spaRewrite.source, /sw-push\\\.js/, 'vercel.json rewrite must exclude /sw-push.js');
  const promoHeaderRule = vercelCfg.headers?.find((h) => h.source === '/promo-videos/(.*)');
  assert.ok(promoHeaderRule, 'vercel.json must set Accept-Ranges header for /promo-videos/(.*)');
});

test('firebaseAdmin normalizes quoted/escaped PEM keys and reports clear diagnostics without throwing', () => {
  const doubleEscaped = '"-----BEGIN PRIVATE KEY-----\\\\nABC\\\\nDEF\\\\n-----END PRIVATE KEY-----\\\\n"';
  const normalized = normalizePrivateKeyPem(doubleEscaped);
  assert.equal(
    normalized,
    '-----BEGIN PRIVATE KEY-----\nABC\nDEF\n-----END PRIVATE KEY-----',
  );

  const prevJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const prevEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const prevKey = process.env.FIREBASE_PRIVATE_KEY;
  const prevGac = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  try {
    delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    delete process.env.FIREBASE_CLIENT_EMAIL;
    delete process.env.FIREBASE_PRIVATE_KEY;
    delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
    assert.equal(
      isServiceAccountConfigured(),
      false,
      'isServiceAccountConfigured must be false when no explicit service account credentials exist',
    );

    process.env.FIREBASE_CLIENT_EMAIL = '"firebase-adminsdk-test@pakora-tab.iam.gserviceaccount.com"';
    process.env.FIREBASE_PRIVATE_KEY = '"-----BEGIN PRIVATE KEY-----\\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASCBK\\n-----END PRIVATE KEY-----\\n"';
    const parsedSplit = parseServiceAccountFromEnvDetailed();
    assert.equal(parsedSplit.issue, null);
    assert.equal(parsedSplit.account?.clientEmail, 'firebase-adminsdk-test@pakora-tab.iam.gserviceaccount.com');
    assert.ok(parsedSplit.account?.privateKey.includes('\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASCBK\n'));

    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = '{not-valid-json';
    process.env.FIREBASE_CLIENT_EMAIL = 'bad-email-no-at';
    process.env.FIREBASE_PRIVATE_KEY = '';
    const parsedBad = parseServiceAccountFromEnvDetailed();
    assert.equal(parsedBad.account, null);
    assert.ok(parsedBad.issue && parsedBad.issue.length > 0);
  } finally {
    if (prevJson === undefined) delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    else process.env.FIREBASE_SERVICE_ACCOUNT_JSON = prevJson;
    if (prevEmail === undefined) delete process.env.FIREBASE_CLIENT_EMAIL;
    else process.env.FIREBASE_CLIENT_EMAIL = prevEmail;
    if (prevKey === undefined) delete process.env.FIREBASE_PRIVATE_KEY;
    else process.env.FIREBASE_PRIVATE_KEY = prevKey;
    if (prevGac === undefined) delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
    else process.env.GOOGLE_APPLICATION_CREDENTIALS = prevGac;
  }
});

test('Vercel /api and /server modules avoid import.meta, top-level firebase-admin runtime imports, and ESM-only jwks-rsa', () => {
  const apiFiles = listFilesRecursive(path.resolve(process.cwd(), 'api')).filter((f) =>
    f.endsWith('.ts'),
  );
  const serverFiles = listFilesRecursive(path.resolve(process.cwd(), 'server')).filter(
    (f) => f.endsWith('.ts') && !f.endsWith('.test.ts'),
  );

  for (const filePath of [...apiFiles, ...serverFiles]) {
    const content = fs.readFileSync(filePath, 'utf8');
    const rel = path.relative(process.cwd(), filePath).replace(/\\/g, '/');
    assert.doesNotMatch(
      content,
      /\bimport\.meta\b/,
      `${rel} must not use import.meta so Vercel CJS/NodeNext serverless bundles stay portable`,
    );

    const lines = content.split('\n');
    for (const line of lines) {
      const trimmed = line.trim();
      if (
        trimmed.startsWith('import ') &&
        !trimmed.startsWith('import type ') &&
        /from\s+['"]firebase-admin(?:\/[^'"]+)?['"]/.test(trimmed)
      ) {
        assert.fail(
          `${rel} has a top-level runtime import of firebase-admin ("${trimmed}"). Use import type + dynamic await import() instead.`,
        );
      }
    }
  }

  const adminPkg = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), 'node_modules/firebase-admin/package.json'), 'utf8'),
  ) as { version?: string; dependencies?: Record<string, string> };
  const jwksPkg = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), 'node_modules/jwks-rsa/package.json'), 'utf8'),
  ) as { version?: string };
  const jwksMajor = Number(String(jwksPkg.version || '0').split('.')[0]);
  assert.equal(
    jwksMajor > 0 && jwksMajor < 4,
    true,
    `firebase-admin@${adminPkg.version} pulled jwks-rsa@${jwksPkg.version}; require jwks-rsa <4 to avoid ERR_REQUIRE_ESM in Vercel serverless`,
  );

  const vercelCfg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'vercel.json'), 'utf8')) as {
    functions?: Record<string, { includeFiles?: string }>;
  };
  assert.match(vercelCfg.functions?.['api/**/*.ts']?.includeFiles || '', /firebase-applet-config\.json/);
  assert.match(vercelCfg.functions?.['api/ads/*.ts']?.includeFiles || '', /promo-videos/);

  const actualApiRelFiles = listFilesRecursive(path.resolve(process.cwd(), 'api'))
    .map((f) => path.relative(process.cwd(), f).replace(/\\/g, '/'))
    .sort();
  const functionPatterns = Object.keys(vercelCfg.functions || {});
  assert.ok(functionPatterns.length > 0, 'vercel.json functions must define at least one pattern');

  // Mirror @vercel/fs-detectors getFunction(): Object.keys(functions).find(key => key === file || matchesGlob(file, key))
  const usedPatterns = new Set<string>();
  const resolvedByFile = new Map<string, string>();
  for (const file of actualApiRelFiles) {
    const firstMatch = functionPatterns.find(
      (pattern) => pattern === file || path.matchesGlob(file, pattern),
    );
    assert.ok(firstMatch, `${file} must match a pattern in vercel.json functions`);
    usedPatterns.add(firstMatch);
    resolvedByFile.set(file, firstMatch);
  }

  const unusedPatterns = functionPatterns.filter((p) => !usedPatterns.has(p));
  assert.deepEqual(
    unusedPatterns,
    [],
    `vercel.json functions patterns must not be shadowed or unused: ${unusedPatterns.join(', ')}`,
  );
  assert.equal(resolvedByFile.get('api/ads/[action].ts'), 'api/ads/*.ts');
  assert.equal(resolvedByFile.get('api/economy/[action].ts'), 'api/**/*.ts');
  assert.equal(resolvedByFile.get('api/events/[action].ts'), 'api/**/*.ts');
  assert.equal(resolvedByFile.get('api/profile/avatar.ts'), 'api/**/*.ts');
  assert.equal(resolvedByFile.get('api/profile/avatar/[uid].ts'), 'api/**/*.ts');
  assert.equal(resolvedByFile.get('api/updates/[action].ts'), 'api/**/*.ts');
});

test('/api/events/* enforces CORS preflight, 401 authentication, method guards, and 404 for unknown routes', async () => {
  const routes: Array<{ action: string; method: 'GET' | 'POST'; wrongMethod: 'GET' | 'POST' }> = [
    { action: 'overview', method: 'GET', wrongMethod: 'GET' },
    { action: 'accept-mission', method: 'POST', wrongMethod: 'GET' },
    { action: 'verify-mission', method: 'POST', wrongMethod: 'GET' },
    { action: 'verify-quest-step', method: 'POST', wrongMethod: 'GET' },
    { action: 'claim-milestone', method: 'POST', wrongMethod: 'GET' },
    { action: 'open-crate', method: 'POST', wrongMethod: 'GET' },
    { action: 'use-item', method: 'POST', wrongMethod: 'GET' },
    { action: 'leaderboard', method: 'GET', wrongMethod: 'GET' },
    { action: 'claim-weekly-winner', method: 'POST', wrongMethod: 'GET' },
    { action: 'history', method: 'GET', wrongMethod: 'GET' },
    { action: 'admin-save', method: 'POST', wrongMethod: 'GET' },
    { action: 'admin-action', method: 'POST', wrongMethod: 'GET' },
    { action: 'admin-audit', method: 'GET', wrongMethod: 'GET' },
  ];

  for (const r of routes) {
    const pre = createMockReqRes({
      method: 'OPTIONS',
      url: `/api/events/${r.action}`,
      query: { action: r.action },
      headers: { origin: 'https://countryeconomysimulator.vercel.app' },
    });
    await eventsActionHandler(pre.req, pre.res);
    assert.equal(pre.out.statusCode, 204);

    const unauth = createMockReqRes({
      method: r.method,
      url: `/api/events/${r.action}`,
      query: { action: r.action },
      body: {},
    });
    await eventsActionHandler(unauth.req, unauth.res);
    assert.equal(unauth.out.statusCode, 401, `/api/events/${r.action} should require Bearer auth`);

    if (r.method === 'POST') {
      const wrong = createMockReqRes({
        method: r.wrongMethod,
        url: `/api/events/${r.action}`,
        query: { action: r.action },
      });
      await eventsActionHandler(wrong.req, wrong.res);
      assert.equal(wrong.out.statusCode, 405, `/api/events/${r.action} should reject GET`);
    }
  }

  const missing = createMockReqRes({
    method: 'POST',
    url: '/api/events/unknown-action',
    query: { action: 'unknown-action' },
    body: {},
  });
  await eventsActionHandler(missing.req, missing.res);
  assert.equal(missing.out.statusCode, 404);
  assert.equal(JSON.parse(missing.out.body).code, 'API_NOT_FOUND');
});

test('firebaseAdmin handles double-encoded JSON, base64 JSON, pakora-tab project_id mismatch checks, and ALLOWED_ORIGINS normalization', () => {
  const { privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  const syntheticSa = {
    type: 'service_account',
    project_id: 'pakora-tab',
    client_email: 'firebase-adminsdk-synthetic@pakora-tab.iam.gserviceaccount.com',
    private_key: privateKey,
  };

  const prevVars = {
    FIREBASE_PROJECT_ID: process.env.FIREBASE_PROJECT_ID,
    FIREBASE_SERVICE_ACCOUNT_JSON: process.env.FIREBASE_SERVICE_ACCOUNT_JSON,
    FIREBASE_CLIENT_EMAIL: process.env.FIREBASE_CLIENT_EMAIL,
    FIREBASE_PRIVATE_KEY: process.env.FIREBASE_PRIVATE_KEY,
    ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS,
  };

  try {
    resetFirebaseAdminCacheForTests();
    process.env.FIREBASE_PROJECT_ID = '"pakora-tab"';
    delete process.env.FIREBASE_CLIENT_EMAIL;
    delete process.env.FIREBASE_PRIVATE_KEY;

    // 1. Double-JSON-encoded FIREBASE_SERVICE_ACCOUNT_JSON
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify(JSON.stringify(syntheticSa));
    assert.equal(loadFirebasePublicConfig().projectId, 'pakora-tab');
    assert.equal(isServiceAccountConfigured(), true);
    assert.equal(getAdminConfigDiagnostic().configured, true);

    // 2. Base64-encoded FIREBASE_SERVICE_ACCOUNT_JSON
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = Buffer.from(JSON.stringify(syntheticSa), 'utf8').toString('base64');
    const b64Parsed = parseServiceAccountFromEnvDetailed();
    assert.equal(b64Parsed.issue, null);
    assert.equal(b64Parsed.account?.projectId, 'pakora-tab');

    // 3. Mismatch between FIREBASE_PROJECT_ID and service account project_id yields explicit diagnostic
    process.env.FIREBASE_PROJECT_ID = 'pakora-tab';
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({ ...syntheticSa, project_id: 'wrong-project' });
    const mismatchParsed = parseServiceAccountFromEnvDetailed();
    assert.equal(mismatchParsed.account, null);
    assert.match(mismatchParsed.issue || '', /does not match FIREBASE_PROJECT_ID/i);

    // 4. CORS origin normalization allows trailing slashes and custom ALLOWED_ORIGINS casing, blocks evil origins
    process.env.ALLOWED_ORIGINS = 'https://Custom-Preview.Vercel.App/';
    const okCors = createMockReqRes({
      method: 'POST',
      url: '/api/economy/claim-reward',
      headers: { origin: 'https://custom-preview.vercel.app' },
    });
    assert.equal(applyCorsHeaders(okCors.req, okCors.res), true);
    assert.equal(okCors.out.headers['access-control-allow-origin'], 'https://custom-preview.vercel.app');

    const badCors = createMockReqRes({
      method: 'POST',
      url: '/api/economy/claim-reward',
      headers: { origin: 'https://malicious.example' },
    });
    assert.equal(applyCorsHeaders(badCors.req, badCors.res), false);
  } finally {
    resetFirebaseAdminCacheForTests();
    for (const [k, v] of Object.entries(prevVars)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test('Live HTTP server test across all 6 affected Vercel endpoints (unauthenticated 401, disallowed origin 403, authenticated missing-admin 503)', async () => {
  const affectedEndpoints = [
    '/api/events/verify-mission',
    '/api/economy/sync-session-tick',
    '/api/economy/claim-reward',
    '/api/economy/claim-offline',
    '/api/economy/purchase-sticker',
    '/api/economy/purchase-queue-subscription',
  ];

  const prevVars = {
    FIREBASE_PROJECT_ID: process.env.FIREBASE_PROJECT_ID,
    FIREBASE_SERVICE_ACCOUNT_JSON: process.env.FIREBASE_SERVICE_ACCOUNT_JSON,
    FIREBASE_CLIENT_EMAIL: process.env.FIREBASE_CLIENT_EMAIL,
    FIREBASE_PRIVATE_KEY: process.env.FIREBASE_PRIVATE_KEY,
    GOOGLE_APPLICATION_CREDENTIALS: process.env.GOOGLE_APPLICATION_CREDENTIALS,
    FIREBASE_WEB_API_KEY: process.env.FIREBASE_WEB_API_KEY,
  };
  const origFetch = globalThis.fetch;

  const server = http.createServer(async (nodeReq, nodeRes) => {
    const req = nodeReq as unknown as ApiRequest;
    const chunks: Buffer[] = [];
    for await (const chunk of nodeReq) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const raw = Buffer.concat(chunks).toString('utf8');
    req.body = raw ? JSON.parse(raw) : {};
    req.query = {};

    const res = Object.assign(nodeRes, {
      status(code: number) {
        nodeRes.statusCode = code;
        return res;
      },
      json(payload: unknown) {
        if (!nodeRes.getHeader('content-type')) {
          nodeRes.setHeader('Content-Type', 'application/json; charset=utf-8');
        }
        nodeRes.end(JSON.stringify(payload));
      },
      send(chunk: string | Buffer) {
        nodeRes.end(chunk);
      },
    }) as unknown as ApiResponse;

    const urlPath = (nodeReq.url || '').split('?')[0];
    if (urlPath.startsWith('/api/events/')) {
      await eventsActionHandler(req, res);
      return;
    }
    if (urlPath.startsWith('/api/economy/')) {
      await economyActionHandler(req, res);
      return;
    }
    nodeRes.statusCode = 404;
    nodeRes.end();
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    resetFirebaseAdminCacheForTests();
    process.env.FIREBASE_PROJECT_ID = 'pakora-tab';
    process.env.FIREBASE_WEB_API_KEY = 'synthetic-public-web-key';
    delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    delete process.env.FIREBASE_CLIENT_EMAIL;
    delete process.env.FIREBASE_PRIVATE_KEY;
    delete process.env.GOOGLE_APPLICATION_CREDENTIALS;

    // Intercept only Identity Toolkit token verification so HTTP server runs real Vercel router end-to-end
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.startsWith('https://identitytoolkit.googleapis.com/v1/accounts:lookup')) {
        const parsed = JSON.parse(String(init?.body || '{}')) as { idToken?: string };
        if (parsed.idToken === 'valid-player-id-token') {
          return new Response(
            JSON.stringify({
              users: [{ localId: 'player_http_test', email: 'player@example.com', emailVerified: true }],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(JSON.stringify({ error: { message: 'INVALID_ID_TOKEN' } }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return origFetch(input, init);
    }) as typeof fetch;

    for (const endpoint of affectedEndpoints) {
      // 1. Unauthenticated request -> 401 UNAUTHENTICATED
      const rUnauth = await origFetch(`${baseUrl}${endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://countryeconomysimulator.vercel.app',
        },
        body: JSON.stringify({ sid: 'http_test' }),
      });
      assert.equal(rUnauth.status, 401, `${endpoint} without token must return 401`);
      const jUnauth = (await rUnauth.json()) as { code?: string };
      assert.equal(jUnauth.code, 'UNAUTHENTICATED');

      // 2. Disallowed Origin -> 403 ORIGIN_NOT_ALLOWED
      const rEvilOrigin = await origFetch(`${baseUrl}${endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://evil-site.example',
          Authorization: 'Bearer valid-player-id-token',
        },
        body: JSON.stringify({ sid: 'http_test' }),
      });
      assert.equal(rEvilOrigin.status, 403, `${endpoint} evil origin must return 403`);
      const jEvil = (await rEvilOrigin.json()) as { code?: string };
      assert.equal(jEvil.code, 'ORIGIN_NOT_ALLOWED');

      // 3. Authenticated request with missing Admin SDK credentials -> 503 ADMIN_NOT_CONFIGURED (never 403)
      const rAuthedMissingAdmin = await origFetch(`${baseUrl}${endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://countryeconomysimulator.vercel.app',
          Authorization: 'Bearer valid-player-id-token',
        },
        body: JSON.stringify({
          sid: 'http_test',
          missionId: 'wf_eco_revenue',
          kind: 'daily_slot',
          rewardId: 'day_1',
          mode: 'crate_gems',
          tierId: 'q_2h',
          txId: 'http_tx_123456',
        }),
      });
      assert.equal(
        rAuthedMissingAdmin.status,
        503,
        `${endpoint} authenticated without Admin SDK env vars must return 503 (got ${rAuthedMissingAdmin.status})`,
      );
      const jNoAdmin = (await rAuthedMissingAdmin.json()) as { code?: string; adminConfigIssue?: string };
      assert.equal(jNoAdmin.code, 'ADMIN_NOT_CONFIGURED');
      assert.match(jNoAdmin.adminConfigIssue || '', /pakora-tab/);
    }
  } finally {
    globalThis.fetch = origFetch;
    resetFirebaseAdminCacheForTests();
    for (const [k, v] of Object.entries(prevVars)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('firebaseAdmin replaces stale credential-less default app, repairs BOM/literal-newline JSON & space-separated PEM, and normalizes quoted origins', async () => {
  const { getApps, deleteApp, initializeApp } = await import('firebase-admin/app');
  const { getFirebaseAdminApp, verifyBearerAuth, recordAdminCredentialFailure } = await import('./firebaseAdmin');

  const { privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  const syntheticSa = {
    type: 'service_account',
    project_id: 'pakora-tab',
    client_email: 'firebase-adminsdk-upgrade@pakora-tab.iam.gserviceaccount.com',
    private_key: privateKey,
  };

  const prevVars = {
    FIREBASE_PROJECT_ID: process.env.FIREBASE_PROJECT_ID,
    FIREBASE_SERVICE_ACCOUNT_JSON: process.env.FIREBASE_SERVICE_ACCOUNT_JSON,
    FIREBASE_CLIENT_EMAIL: process.env.FIREBASE_CLIENT_EMAIL,
    FIREBASE_PRIVATE_KEY: process.env.FIREBASE_PRIVATE_KEY,
    FIREBASE_WEB_API_KEY: process.env.FIREBASE_WEB_API_KEY,
    ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS,
    APP_PUBLIC_ORIGIN: process.env.APP_PUBLIC_ORIGIN,
  };
  const origFetch = globalThis.fetch;

  try {
    for (const app of getApps()) {
      await deleteApp(app).catch(() => null);
    }
    resetFirebaseAdminCacheForTests();

    // 1. Seed a stale credential-less default app (as left behind when env vars were initially absent)
    initializeApp({ projectId: 'wrong-stale-project' });
    process.env.FIREBASE_PROJECT_ID = 'pakora-tab';
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify(syntheticSa);

    const upgradedApp = await getFirebaseAdminApp();
    assert.equal(upgradedApp.options.projectId, 'pakora-tab');
    assert.ok(upgradedApp.options.credential, 'Upgraded Firebase Admin app must carry cert() credential');
    assert.equal(isServiceAccountConfigured(), true);

    // 2. BOM + literal unescaped newlines inside JSON private_key string value
    const rawMultilineJson = `\uFEFF{"type":"service_account","project_id":"pakora-tab","client_email":"firebase-adminsdk-raw@pakora-tab.iam.gserviceaccount.com","private_key":"${privateKey}"}`;
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = rawMultilineJson;
    const rawParsed = parseServiceAccountFromEnvDetailed();
    assert.equal(rawParsed.issue, null);
    assert.equal(rawParsed.account?.clientEmail, 'firebase-adminsdk-raw@pakora-tab.iam.gserviceaccount.com');

    // 3. Space-separated single-line PEM in FIREBASE_PRIVATE_KEY
    delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    process.env.FIREBASE_CLIENT_EMAIL = 'firebase-adminsdk-pem@pakora-tab.iam.gserviceaccount.com';
    process.env.FIREBASE_PRIVATE_KEY = privateKey.replace(/\r?\n/g, ' ').trim();
    const spacePemParsed = parseServiceAccountFromEnvDetailed();
    assert.equal(spacePemParsed.issue, null);
    assert.ok(spacePemParsed.account?.privateKey.includes('\n'));

    // 4. Quoted ALLOWED_ORIGINS / APP_PUBLIC_ORIGIN still allow valid origin & block attacker origin
    process.env.ALLOWED_ORIGINS = '"https://my-custom-cety.vercel.app/"';
    process.env.APP_PUBLIC_ORIGIN = "'https://cety-live.example.com/'";
    const quotedOk = createMockReqRes({
      method: 'POST',
      url: '/api/economy/purchase-sticker',
      headers: { origin: 'https://my-custom-cety.vercel.app' },
    });
    assert.equal(applyCorsHeaders(quotedOk.req, quotedOk.res), true);

    const pubOk = createMockReqRes({
      method: 'POST',
      url: '/api/economy/purchase-queue-subscription',
      headers: { origin: 'https://cety-live.example.com' },
    });
    assert.equal(applyCorsHeaders(pubOk.req, pubOk.res), true);

    // 5. Runtime credential failure flips isServiceAccountConfigured() -> false & verifyBearerAuth still validates via Identity Toolkit
    recordAdminCredentialFailure(new Error('error:1E08010C:DECODER routines::unsupported'));
    assert.equal(isServiceAccountConfigured(), false);
    assert.match(getAdminConfigDiagnostic().issue || '', /pakora-tab/);

    process.env.FIREBASE_WEB_API_KEY = 'synthetic-public-web-key';
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({ users: [{ localId: 'u_fallback_auth', email: 'test@example.com', emailVerified: true }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )) as typeof fetch;
    const verified = await verifyBearerAuth('Bearer valid-user-jwt');
    assert.equal(verified?.uid, 'u_fallback_auth');
  } finally {
    globalThis.fetch = origFetch;
    for (const app of getApps()) {
      await deleteApp(app).catch(() => null);
    }
    resetFirebaseAdminCacheForTests();
    for (const [k, v] of Object.entries(prevVars)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});





test('Mandatory update API guard rejects outdated X-Cety-App-Version with HTTP 426 and exposes server version headers', async () => {
  const outdatedEco = createMockReqRes({
    method: 'POST',
    url: '/api/economy/claim-offline',
    headers: {
      origin: 'https://countryeconomysimulator.vercel.app',
      'x-cety-app-version': '2.15.2',
    },
    body: { sid: 's1' },
  });
  await economyActionHandler(outdatedEco.req, outdatedEco.res);
  assert.equal(outdatedEco.out.statusCode, 426);
  const ecoPayload = JSON.parse(outdatedEco.out.body) as {
    ok: boolean;
    code: string;
    mandatory: boolean;
    requiredAppVersion: string;
  };
  assert.equal(ecoPayload.ok, false);
  assert.equal(ecoPayload.code, 'UPDATE_REQUIRED');
  assert.equal(ecoPayload.mandatory, true);
  assert.ok(ecoPayload.requiredAppVersion);
  assert.ok(outdatedEco.out.headers['x-cety-server-app-version']);
  assert.ok(outdatedEco.out.headers['x-cety-min-app-version']);

  const outdatedEvents = createMockReqRes({
    method: 'GET',
    url: '/api/events/overview',
    query: { action: 'overview' },
    headers: {
      'x-cety-app-version': '2.14.0',
    },
  });
  await eventsActionHandler(outdatedEvents.req, outdatedEvents.res);
  assert.equal(outdatedEvents.out.statusCode, 426);
  assert.equal(JSON.parse(outdatedEvents.out.body).code, 'UPDATE_REQUIRED');

  const statusCall = createMockReqRes({
    method: 'GET',
    url: '/api/updates/status',
    query: { action: 'status' },
  });
  await updatesActionHandler(statusCall.req, statusCall.res);
  assert.equal(statusCall.out.statusCode, 200);
  const statusJson = JSON.parse(statusCall.out.body) as {
    ok: boolean;
    appVersion?: string;
    minRequiredAppVersion?: string;
    mandatoryUpdate?: boolean;
    whatsNew?: { version?: string; title?: string; highlights?: string[] };
  };
  assert.equal(statusJson.ok, true);
  assert.equal(statusJson.mandatoryUpdate, true);
  assert.ok(statusJson.appVersion);
  assert.ok(statusJson.minRequiredAppVersion);
  assert.ok(statusJson.whatsNew?.title);
});
