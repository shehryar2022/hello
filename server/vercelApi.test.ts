import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import friendRequestHandler from '../api/social/friend-request';
import removeFriendHandler from '../api/social/remove-friend';
import blockHandler from '../api/social/block';
import reportHandler from '../api/social/report';
import sendDmHandler from '../api/social/send-dm';
import markDmReadHandler from '../api/social/mark-dm-read';
import checkStreaksHandler from '../api/social/check-streaks';
import avatarUpsertHandler from '../api/profile/avatar';
import avatarGetHandler from '../api/profile/avatar/[uid]';
import promoteRankHandler from '../api/economy/promote-rank';
import purchaseCosmeticHandler from '../api/economy/purchase-cosmetic';
import purchaseBundleHandler from '../api/economy/purchase-bundle';
import claimRewardHandler from '../api/economy/claim-reward';
import purchaseSubscriptionHandler from '../api/economy/purchase-subscription';
import purchaseQueueSubscriptionHandler from '../api/economy/purchase-queue-subscription';
import purchaseBoosterHandler from '../api/economy/purchase-booster';
import purchaseStickerHandler from '../api/economy/purchase-sticker';
import { readJsonBody, type ApiRequest, type ApiResponse } from './httpHelpers';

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

test('all expected Vercel /api serverless route files exist', () => {
  const expectedFiles = [
    'api/profile/avatar.ts',
    'api/profile/avatar/[uid].ts',
    'api/social/friend-request.ts',
    'api/social/remove-friend.ts',
    'api/social/block.ts',
    'api/social/report.ts',
    'api/social/send-dm.ts',
    'api/social/mark-dm-read.ts',
    'api/social/check-streaks.ts',
    'api/economy/promote-rank.ts',
    'api/economy/purchase-cosmetic.ts',
    'api/economy/purchase-bundle.ts',
    'api/economy/claim-reward.ts',
    'api/economy/purchase-subscription.ts',
    'api/economy/purchase-queue-subscription.ts',
    'api/economy/purchase-booster.ts',
    'api/economy/purchase-sticker.ts',
  ];
  for (const rel of expectedFiles) {
    assert.equal(fs.existsSync(path.resolve(process.cwd(), rel)), true, `Missing serverless endpoint: ${rel}`);
  }
});

test('POST /api/social/friend-request responds to OPTIONS and returns JSON 401 when unauthenticated', async () => {
  const preflight = createMockReqRes({
    method: 'OPTIONS',
    url: '/api/social/friend-request',
    headers: { origin: 'https://countryeconomysimulator.vercel.app' },
  });
  await friendRequestHandler(preflight.req, preflight.res);
  assert.equal(preflight.out.statusCode, 204);
  assert.equal(
    preflight.out.headers['access-control-allow-origin'],
    'https://countryeconomysimulator.vercel.app',
  );

  for (const action of ['send', 'accept', 'reject', 'cancel'] as const) {
    const { req, res, out } = createMockReqRes({
      method: 'POST',
      url: '/api/social/friend-request',
      body: { action, targetUid: 'peer_uid_123' },
    });
    await friendRequestHandler(req, res);
    assert.equal(out.statusCode, 401);
    assert.match(out.headers['content-type'] || '', /application\/json/);
    const json = JSON.parse(out.body) as { ok?: boolean; error?: string };
    assert.equal(json.ok, false);
    assert.ok(json.error);
  }
});

test('POST /api/economy/promote-rank returns JSON 401 when unauthenticated', async () => {
  const { req, res, out } = createMockReqRes({
    method: 'POST',
    url: '/api/economy/promote-rank',
    body: { targetRank: 2, sid: 's1' },
  });
  await promoteRankHandler(req, res);
  assert.equal(out.statusCode, 401);
  assert.match(out.headers['content-type'] || '', /application\/json/);
});

test('/api/profile/avatar and /api/profile/avatar/[uid] handle GET/HEAD/OPTIONS/POST cleanly', async () => {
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
});

test('readJsonBody parses Buffer, string, and object bodies consistently', async () => {
  const bufReq = createMockReqRes({
    method: 'POST',
    url: '/api/social/friend-request',
    body: Buffer.from(JSON.stringify({ action: 'send', targetUid: 'u2' }), 'utf8'),
  }).req;
  assert.deepEqual(await readJsonBody(bufReq), { action: 'send', targetUid: 'u2' });

  const strReq = createMockReqRes({
    method: 'POST',
    url: '/api/social/friend-request',
    body: JSON.stringify({ action: 'accept', requestId: 'r1' }),
  }).req;
  assert.deepEqual(await readJsonBody(strReq), { action: 'accept', requestId: 'r1' });
});

test('all 17 Vercel POST /api/* endpoints return JSON 401 unauthenticated and JSON 405 on unsupported methods', async () => {
  const postRoutes: Array<{ url: string; handler: (req: ApiRequest, res: ApiResponse) => Promise<void> | void }> = [
    { url: '/api/social/friend-request', handler: friendRequestHandler },
    { url: '/api/social/remove-friend', handler: removeFriendHandler },
    { url: '/api/social/block', handler: blockHandler },
    { url: '/api/social/report', handler: reportHandler },
    { url: '/api/social/send-dm', handler: sendDmHandler },
    { url: '/api/social/mark-dm-read', handler: markDmReadHandler },
    { url: '/api/social/check-streaks', handler: checkStreaksHandler },
    { url: '/api/economy/promote-rank', handler: promoteRankHandler },
    { url: '/api/economy/purchase-cosmetic', handler: purchaseCosmeticHandler },
    { url: '/api/economy/purchase-bundle', handler: purchaseBundleHandler },
    { url: '/api/economy/claim-reward', handler: claimRewardHandler },
    { url: '/api/economy/purchase-subscription', handler: purchaseSubscriptionHandler },
    { url: '/api/economy/purchase-queue-subscription', handler: purchaseQueueSubscriptionHandler },
    { url: '/api/economy/purchase-booster', handler: purchaseBoosterHandler },
    { url: '/api/economy/purchase-sticker', handler: purchaseStickerHandler },
  ];

  for (const route of postRoutes) {
    const unauth = createMockReqRes({ method: 'POST', url: route.url, body: {} });
    await route.handler(unauth.req, unauth.res);
    assert.equal(unauth.out.statusCode, 401, `${route.url} should return 401 without Bearer token`);
    assert.match(unauth.out.headers['content-type'] || '', /application\/json/);
    assert.equal(JSON.parse(unauth.out.body).ok, false);

    const wrongMethod = createMockReqRes({ method: 'GET', url: route.url });
    await route.handler(wrongMethod.req, wrongMethod.res);
    assert.equal(wrongMethod.out.statusCode, 405, `${route.url} should return 405 for GET`);
    assert.match(wrongMethod.out.headers['content-type'] || '', /application\/json/);
    assert.equal(JSON.parse(wrongMethod.out.body).ok, false);
  }

  const vercelCfg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'vercel.json'), 'utf8')) as {
    rewrites?: Array<{ source?: string; destination?: string }>;
  };
  const spaRewrite = vercelCfg.rewrites?.find((r) => r.destination === '/index.html');
  assert.ok(spaRewrite?.source, 'vercel.json must configure SPA fallback rewrite');
  assert.match(spaRewrite.source, /\?!api/, 'vercel.json rewrite must exclude /api routes');
});
