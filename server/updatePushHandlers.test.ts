import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import type { ApiRequest, ApiResponse } from './httpHelpers';
import {
  assessDeploymentWebhookPayload,
  handleDeployWebhook,
  processProductionUpdateWebhook,
  resetUpdateWebhookRateLimiterForTests,
  resolveAllowlistedPublicOrigin,
  verifyUpdateWebhookAuth,
} from './updatePushHandlers';

interface MockResState {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

function createMockReqRes(options: {
  method: string;
  url: string;
  body?: unknown;
  headers?: Record<string, string>;
}): { req: ApiRequest; res: ApiResponse; out: MockResState } {
  const out: MockResState = { statusCode: 200, headers: {}, body: '' };
  const req = Readable.from([]) as unknown as ApiRequest;
  req.method = options.method;
  req.url = options.url;
  req.body = options.body;
  req.headers = { host: 'countryeconomysimulator.vercel.app', ...(options.headers || {}) };

  const res = {
    statusCode: 200,
    setHeader(name: string, val: string | number | readonly string[]) {
      out.headers[name.toLowerCase()] = Array.isArray(val) ? val.join(', ') : String(val);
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
  return { req, res, out };
}

function createFakeFirestore(initialDocs: {
  appMeta?: Record<string, Record<string, unknown>>;
  pushDevices?: Record<string, Record<string, unknown>>;
}) {
  const appMeta = new Map<string, Record<string, unknown>>(Object.entries(initialDocs.appMeta || {}));
  const pushDevices = new Map<string, Record<string, unknown>>(
    Object.entries(initialDocs.pushDevices || {}),
  );
  const deletedDeviceIds: string[] = [];

  const db = {
    collection(name: string) {
      if (name === 'appMeta') {
        return {
          doc(id: string) {
            return {
              __collection: 'appMeta',
              id,
            };
          },
        };
      }
      if (name === 'pushDevices') {
        return {
          doc(id: string) {
            return {
              __collection: 'pushDevices',
              id,
              async delete() {
                pushDevices.delete(id);
                deletedDeviceIds.push(id);
              },
            };
          },
          where(field: string, _op: string, val: unknown) {
            return {
              limit(n: number) {
                return {
                  async get() {
                    const docs: Array<{ id: string; data: () => Record<string, unknown> }> = [];
                    for (const [id, data] of pushDevices.entries()) {
                      if (data[field] === val) {
                        docs.push({ id, data: () => ({ ...data }) });
                      }
                      if (docs.length >= n) break;
                    }
                    return { docs };
                  },
                };
              },
            };
          },
        };
      }
      throw new Error(`Unexpected collection ${name}`);
    },
    async runTransaction<T>(fn: (tx: {
      get: (ref: { __collection: string; id: string }) => Promise<{ exists: boolean; data: () => Record<string, unknown> | undefined }>;
      set: (ref: { __collection: string; id: string }, data: Record<string, unknown>) => void;
    }) => Promise<T>): Promise<T> {
      const tx = {
        async get(ref: { __collection: string; id: string }) {
          const existing = ref.__collection === 'appMeta' ? appMeta.get(ref.id) : undefined;
          return {
            exists: Boolean(existing),
            data: () => (existing ? { ...existing } : undefined),
          };
        },
        set(ref: { __collection: string; id: string }, data: Record<string, unknown>) {
          if (ref.__collection === 'appMeta') {
            appMeta.set(ref.id, { ...(appMeta.get(ref.id) || {}), ...data });
          }
        },
      };
      return fn(tx);
    },
  };

  return {
    db: db as unknown as NonNullable<Parameters<typeof processProductionUpdateWebhook>[1]>['db'],
    appMeta,
    pushDevices,
    deletedDeviceIds,
  };
}

test('verifyUpdateWebhookAuth fails closed (503/401) and accepts Bearer secret, GitHub HMAC, and Vercel HMAC', () => {
  const { req: reqNoCfg } = createMockReqRes({
    method: 'POST',
    url: '/api/updates/deploy-webhook',
    headers: { authorization: 'Bearer test-secret' },
  });
  assert.equal(verifyUpdateWebhookAuth(reqNoCfg, '{}', {}).status, 503);

  const env = {
    UPDATE_WEBHOOK_SECRET: 'super-secret-token-123',
    GITHUB_WEBHOOK_SECRET: 'gh-hmac-secret',
    VERCEL_WEBHOOK_SECRET: 'vercel-hmac-secret',
  };

  const { req: reqBad } = createMockReqRes({
    method: 'POST',
    url: '/api/updates/deploy-webhook',
    headers: { authorization: 'Bearer wrong-token' },
  });
  assert.equal(verifyUpdateWebhookAuth(reqBad, '{}', env).status, 401);

  const { req: reqBearer } = createMockReqRes({
    method: 'POST',
    url: '/api/updates/deploy-webhook',
    headers: { authorization: 'Bearer super-secret-token-123' },
  });
  assert.equal(verifyUpdateWebhookAuth(reqBearer, '{}', env).ok, true);

  const rawBody = JSON.stringify({ environment: 'production', state: 'success' });
  const ghSig = `sha256=${crypto.createHmac('sha256', 'gh-hmac-secret').update(rawBody, 'utf8').digest('hex')}`;
  const { req: reqGh } = createMockReqRes({
    method: 'POST',
    url: '/api/updates/deploy-webhook',
    headers: { 'x-hub-signature-256': ghSig },
  });
  assert.equal(verifyUpdateWebhookAuth(reqGh, rawBody, env).ok, true);

  const vercelSig = crypto.createHmac('sha1', 'vercel-hmac-secret').update(rawBody, 'utf8').digest('hex');
  const { req: reqVercel } = createMockReqRes({
    method: 'POST',
    url: '/api/updates/deploy-webhook',
    headers: { 'x-vercel-signature': vercelSig },
  });
  assert.equal(verifyUpdateWebhookAuth(reqVercel, rawBody, env).ok, true);
});

test('resolveAllowlistedPublicOrigin blocks SSRF/private hosts and assessDeploymentWebhookPayload skips preview & failed deploys', () => {
  assert.equal(
    resolveAllowlistedPublicOrigin({ APP_PUBLIC_ORIGIN: 'http://169.254.169.254/latest' }),
    'https://countryeconomysimulator.vercel.app',
  );
  assert.equal(
    resolveAllowlistedPublicOrigin({ APP_PUBLIC_ORIGIN: 'https://10.0.0.5' }),
    'https://countryeconomysimulator.vercel.app',
  );
  assert.equal(
    resolveAllowlistedPublicOrigin({ APP_PUBLIC_ORIGIN: 'https://countryeconomysimulator.vercel.app/subpath' }),
    'https://countryeconomysimulator.vercel.app',
  );

  assert.deepEqual(
    assessDeploymentWebhookPayload({
      deployment_status: { state: 'success', environment: 'Preview' },
    }).shouldNotify,
    false,
  );
  assert.deepEqual(
    assessDeploymentWebhookPayload({
      deployment_status: { state: 'failure', environment: 'Production' },
    }).shouldNotify,
    false,
  );
  assert.deepEqual(
    assessDeploymentWebhookPayload({
      type: 'deployment.error',
      payload: { target: 'production' },
    }).shouldNotify,
    false,
  );
  assert.deepEqual(
    assessDeploymentWebhookPayload({
      deployment_status: { state: 'success', environment: 'Production' },
    }).shouldNotify,
    true,
  );
});

test('processProductionUpdateWebhook reads live /version.json, notifies Android & Windows only, deduplicates releases, and cleans dead tokens', async () => {
  let versionCallCount = 0;
  const mockFetch: typeof fetch = async (input) => {
    versionCallCount += 1;
    assert.match(String(input), /^https:\/\/countryeconomysimulator\.vercel\.app\/version\.json\?t=\d+$/);
    return new Response(
      JSON.stringify({
        version: '1764200000000-rel26',
        appVersion: '2.6',
        builtAt: 1764200000000,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  };

  const fake = createFakeFirestore({
    pushDevices: {
      dev_u1_win: {
        uid: 'u1',
        deviceId: 'dev_u1_win',
        platform: 'windows',
        enabled: true,
        token: 'win_token_valid_0123456789012345',
      },
      dev_u1_and: {
        uid: 'u1',
        deviceId: 'dev_u1_and',
        platform: 'android',
        enabled: true,
        token: 'and_token_dead_0123456789012345',
      },
      dev_u2_ios_bad: {
        uid: 'u2',
        deviceId: 'dev_u2_ios_bad',
        platform: 'ios',
        enabled: true,
        token: 'ios_token_should_never_receive_0123',
      },
      dev_u3_paused: {
        uid: 'u3',
        deviceId: 'dev_u3_paused',
        platform: 'android',
        enabled: false,
        token: 'paused_token_should_never_receive_01',
      },
    },
  });

  const sentPayloads: Array<{ tokens: string[]; data: Record<string, string> }> = [];
  const fakeMessaging = {
    async sendEachForMulticast(msg: { tokens: string[]; data?: Record<string, string> }) {
      sentPayloads.push({ tokens: msg.tokens, data: msg.data || {} });
      return {
        successCount: 1,
        failureCount: 1,
        responses: [
          { success: true },
          {
            success: false,
            error: { code: 'messaging/registration-token-not-registered', message: 'NotRegistered' },
          },
        ],
      };
    },
  } as unknown as NonNullable<Parameters<typeof processProductionUpdateWebhook>[1]>['messaging'];

  // 1. First production deploy dispatches strictly to Android + Windows enabled tokens
  const first = await processProductionUpdateWebhook(
    { deployment_status: { state: 'success', environment: 'Production' } },
    {
      env: { APP_PUBLIC_ORIGIN: 'https://countryeconomysimulator.vercel.app' },
      fetchImpl: mockFetch,
      db: fake.db,
      messaging: fakeMessaging,
      nowMs: () => 1_764_200_100_000,
    },
  );
  assert.equal(first.statusCode, 200);
  assert.equal(first.body.notified, 1);
  assert.equal(first.body.failed, 1);
  assert.equal(first.body.cleanedTokens, 1);
  assert.equal(versionCallCount, 1);
  assert.deepEqual(sentPayloads[0].tokens, [
    'win_token_valid_0123456789012345',
    'and_token_dead_0123456789012345',
  ]);
  assert.equal(sentPayloads[0].data.appVersion, '2.6');
  assert.equal(sentPayloads[0].data.releaseId, '1764200000000-rel26');
  assert.match(sentPayloads[0].data.url, /^\?cet_update=apply|^\/\?cet_update=apply/);
  assert.deepEqual(fake.deletedDeviceIds, ['dev_u1_and']);

  // 2. Duplicate production webhook for same releaseId is skipped cleanly with 0 FCM sends
  const dup = await processProductionUpdateWebhook(
    { deployment_status: { state: 'success', environment: 'Production' } },
    {
      env: { APP_PUBLIC_ORIGIN: 'https://countryeconomysimulator.vercel.app' },
      fetchImpl: mockFetch,
      db: fake.db,
      messaging: fakeMessaging,
      nowMs: () => 1_764_200_250_000,
    },
  );
  assert.equal(dup.statusCode, 200);
  assert.equal(dup.body.skipped, true);
  assert.equal(dup.body.reason, 'duplicate_release_id');
  assert.equal(sentPayloads.length, 1);

  // 3. Minor internal rebuild with same user-facing appVersion (2.6) is skipped cleanly
  const minorRebuildFetch: typeof fetch = async () =>
    new Response(
      JSON.stringify({
        version: '1764200999000-minor-rebuild',
        appVersion: '2.6',
        builtAt: 1764200999000,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  const minor = await processProductionUpdateWebhook(
    { environment: 'production', state: 'success' },
    {
      env: { APP_PUBLIC_ORIGIN: 'https://countryeconomysimulator.vercel.app' },
      fetchImpl: minorRebuildFetch,
      db: fake.db,
      messaging: fakeMessaging,
      nowMs: () => 1_764_200_999_000,
    },
  );
  assert.equal(minor.statusCode, 200);
  assert.equal(minor.body.skipped, true);
  assert.equal(minor.body.reason, 'duplicate_app_version');
  assert.equal(sentPayloads.length, 1);
});

test('handleDeployWebhook enforces POST method and webhook secret before processing', async () => {
  resetUpdateWebhookRateLimiterForTests();
  const { req, res, out } = createMockReqRes({
    method: 'POST',
    url: '/api/updates/deploy-webhook',
    body: { environment: 'preview', state: 'success' },
    headers: { authorization: 'Bearer test-webhook-secret' },
  });
  await handleDeployWebhook(req, res, {
    env: { UPDATE_WEBHOOK_SECRET: 'test-webhook-secret' },
  });
  assert.equal(out.statusCode, 200);
  assert.equal(JSON.parse(out.body).skipped, true);
  assert.equal(JSON.parse(out.body).reason, 'non_production_environment');
});
