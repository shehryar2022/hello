import test from 'node:test';
import assert from 'node:assert/strict';
import { detectPwaPlatform } from './pwaPlatform';
import {
  buildPushDeviceId,
  buildPushRegistrationSignature,
  buildSwUpdateNotificationCopy,
  isPushSupportedPlatform,
  parseUpdateLaunchIntentFromUrl,
  readUpdatePushPreference,
  sanitizePushBrowserId,
  stripUpdateQueryParamsFromUrl,
  writeUpdatePushPreference,
} from './pushNotificationLogic';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem(k: string) {
      return store.has(k) ? store.get(k)! : null;
    },
    setItem(k: string, v: string) {
      store.set(k, String(v));
    },
    removeItem(k: string) {
      store.delete(k);
    },
  };
}

test('isPushSupportedPlatform allows Android and Windows browsers and strictly blocks iOS/iPadOS/macOS/WebViews', () => {
  const android = detectPwaPlatform({
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
    platform: 'Linux armv81',
  });
  const windowsEdge = detectPwaPlatform({
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0',
    platform: 'Win32',
  });
  const iosSafari = detectPwaPlatform({
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
    platform: 'iPhone',
  });
  const macChrome = detectPwaPlatform({
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    platform: 'MacIntel',
  });
  const androidWebView = detectPwaPlatform({
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.0.0 Mobile Safari/537.36',
    platform: 'Linux armv81',
  });

  assert.equal(isPushSupportedPlatform(android), true);
  assert.equal(isPushSupportedPlatform(windowsEdge), true);
  assert.equal(isPushSupportedPlatform(iosSafari), false);
  assert.equal(isPushSupportedPlatform(macChrome), false);
  assert.equal(isPushSupportedPlatform(androidWebView), false);
});

test('deviceId, preference persistence, and registration deduplication signatures remain deterministic', () => {
  const storage = createMemoryStorage();
  assert.equal(readUpdatePushPreference(storage), 'unset');
  writeUpdatePushPreference('enabled', storage);
  assert.equal(readUpdatePushPreference(storage), 'enabled');
  writeUpdatePushPreference('disabled', storage);
  assert.equal(readUpdatePushPreference(storage), 'disabled');
  writeUpdatePushPreference('unset', storage);
  assert.equal(readUpdatePushPreference(storage), 'unset');

  const devId = buildPushDeviceId('user_abc123', 'salt9999aaaa');
  assert.equal(devId, 'dev_user_abc123_salt9999aaaa');
  assert.equal(sanitizePushBrowserId('edge'), 'edge');
  assert.equal(sanitizePushBrowserId('chrome'), 'chrome');

  const sig1 = buildPushRegistrationSignature({
    uid: 'u1',
    deviceId: devId,
    token: 'tok-1',
    platform: 'windows',
    browser: 'edge',
    installMode: 'standalone',
    enabled: true,
    appVersion: '2.6',
  });
  const sig2 = buildPushRegistrationSignature({
    uid: 'u1',
    deviceId: devId,
    token: 'tok-2',
    platform: 'windows',
    browser: 'edge',
    installMode: 'standalone',
    enabled: true,
    appVersion: '2.6',
  });
  assert.notEqual(sig1, sig2);
});

test('parseUpdateLaunchIntentFromUrl and stripUpdateQueryParamsFromUrl handle notification launch URLs cleanly', () => {
  const parsed = parseUpdateLaunchIntentFromUrl(
    'https://countryeconomysimulator.vercel.app/?cet_update=apply&release=1764200-abc&appVer=2.6&foo=bar',
  );
  assert.deepEqual(parsed, {
    action: 'apply',
    releaseId: '1764200-abc',
    appVersion: '2.6',
  });

  const stripped = stripUpdateQueryParamsFromUrl(
    'https://countryeconomysimulator.vercel.app/?cet_update=apply&release=1764200-abc&appVer=2.6&foo=bar#home',
  );
  assert.equal(stripped, '/?foo=bar#home');
});

test('buildSwUpdateNotificationCopy renders branded Country Economy Tycoon copy for Android and Windows', () => {
  const androidCopy = buildSwUpdateNotificationCopy({ platform: 'android', appVersion: '2.6' });
  const winCopy = buildSwUpdateNotificationCopy({ platform: 'windows', appVersion: '2.6' });
  assert.equal(androidCopy.title, 'Country Economy Tycoon');
  assert.match(androidCopy.body, /v2\.6/);
  assert.equal(winCopy.title, 'Country Economy Tycoon');
  assert.match(winCopy.body, /v2\.6/);
});
