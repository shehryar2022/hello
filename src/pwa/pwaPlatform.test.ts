import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPwaInstallInstructions,
  detectPwaPlatform,
  readPwaGuideDismissed,
  resolvePwaInstallUiState,
  writePwaGuideDismissed,
} from './pwaPlatform';
import {
  canActivatePwaUpdateNow,
  consumeAutoOpenWhatsNewVersion,
  markUpdateActivationPendingWhatsNew,
  PWA_LAST_ACTIVE_VER_KEY,
  readDismissedUpdateVersion,
  shouldShowUpdateBannerForVersion,
  writeDismissedUpdateVersion,
} from './pwaUpdateState';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem(k: string) {
      return map.has(k) ? map.get(k)! : null;
    },
    setItem(k: string, v: string) {
      map.set(k, String(v));
    },
    removeItem(k: string) {
      map.delete(k);
    },
  };
}

test('detectPwaPlatform supports Android and Windows and strictly excludes iOS and macOS', () => {
  const androidChrome = detectPwaPlatform({
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
    platform: 'Linux armv81',
    maxTouchPoints: 5,
  });
  assert.equal(androidChrome.supported, true);
  assert.equal(androidChrome.platform, 'android');
  assert.equal(androidChrome.browser, 'chrome');

  const winEdge = detectPwaPlatform({
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0',
    platform: 'Win32',
    maxTouchPoints: 0,
  });
  assert.equal(winEdge.supported, true);
  assert.equal(winEdge.platform, 'windows');
  assert.equal(winEdge.browser, 'edge');

  // Strict iOS / iPadOS / macOS exclusions
  const iphone = detectPwaPlatform({
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
    platform: 'iPhone',
    maxTouchPoints: 5,
  });
  assert.equal(iphone.supported, false);
  assert.equal(iphone.platform, 'unsupported');
  assert.equal(buildPwaInstallInstructions(iphone), null);

  const ipadDesktopMode = detectPwaPlatform({
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
    platform: 'MacIntel',
    maxTouchPoints: 5,
  });
  assert.equal(ipadDesktopMode.supported, false);
  assert.equal(ipadDesktopMode.platform, 'unsupported');

  const macChrome = detectPwaPlatform({
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    platform: 'MacIntel',
    maxTouchPoints: 0,
  });
  assert.equal(macChrome.supported, false);
  assert.equal(macChrome.platform, 'unsupported');

  const linuxDesktop = detectPwaPlatform({
    userAgent:
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    platform: 'Linux x86_64',
    maxTouchPoints: 0,
  });
  assert.equal(linuxDesktop.supported, false);
  assert.equal(linuxDesktop.platform, 'unsupported');
});

test('resolvePwaInstallUiState covers install, installing, already-installed, open-app, and unavailable accurately', () => {
  const androidChrome = detectPwaPlatform({
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
    platform: 'Linux armv81',
  });
  const winFirefox = detectPwaPlatform({
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:128.0) Gecko/20100101 Firefox/128.0',
    platform: 'Win32',
  });
  const ios = detectPwaPlatform({
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15',
    platform: 'iPhone',
  });

  assert.equal(
    resolvePwaInstallUiState({
      platformInfo: androidChrome,
      isRunningStandalone: false,
      hasDeferredPrompt: true,
      isInstalling: false,
      appInstalledInSession: false,
      relatedAppInstalled: false,
    }),
    'install',
  );

  assert.equal(
    resolvePwaInstallUiState({
      platformInfo: androidChrome,
      isRunningStandalone: false,
      hasDeferredPrompt: true,
      isInstalling: true,
      appInstalledInSession: false,
      relatedAppInstalled: false,
    }),
    'installing',
  );

  assert.equal(
    resolvePwaInstallUiState({
      platformInfo: androidChrome,
      isRunningStandalone: true,
      hasDeferredPrompt: false,
      isInstalling: false,
      appInstalledInSession: false,
      relatedAppInstalled: true,
    }),
    'already-installed',
  );

  assert.equal(
    resolvePwaInstallUiState({
      platformInfo: androidChrome,
      isRunningStandalone: false,
      hasDeferredPrompt: false,
      isInstalling: false,
      appInstalledInSession: false,
      relatedAppInstalled: true,
    }),
    'open-app',
  );

  assert.equal(
    resolvePwaInstallUiState({
      platformInfo: winFirefox,
      isRunningStandalone: false,
      hasDeferredPrompt: false,
      isInstalling: false,
      appInstalledInSession: false,
      relatedAppInstalled: false,
    }),
    'unavailable',
  );

  assert.equal(
    resolvePwaInstallUiState({
      platformInfo: ios,
      isRunningStandalone: true,
      hasDeferredPrompt: false,
      isInstalling: false,
      appInstalledInSession: false,
      relatedAppInstalled: false,
    }),
    'unavailable',
  );
});

test('install guide dismissal persists without Apple instructions', () => {
  const storage = createMemoryStorage();
  assert.equal(readPwaGuideDismissed(storage), false);
  writePwaGuideDismissed(true, storage);
  assert.equal(readPwaGuideDismissed(storage), true);
  writePwaGuideDismissed(false, storage);
  assert.equal(readPwaGuideDismissed(storage), false);

  const androidInstructions = buildPwaInstallInstructions(
    detectPwaPlatform({
      userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/126.0.0.0 Mobile Safari/537.36',
      platform: 'Linux',
    }),
  );
  assert.ok(androidInstructions && androidInstructions.steps.length >= 2);
  const joined = `${androidInstructions.title} ${androidInstructions.steps.join(' ')}`.toLowerCase();
  assert.equal(joined.includes('iphone') || joined.includes('ipad') || joined.includes('safari') || joined.includes('ios'), false);
});

test('update dismissal, critical-op gating, and local-only What\'s New transition tracking behave safely', () => {
  const storage = createMemoryStorage();

  assert.equal(shouldShowUpdateBannerForVersion('sw-v2', storage), true);
  writeDismissedUpdateVersion('sw-v2', storage);
  assert.equal(readDismissedUpdateVersion(storage), 'sw-v2');
  assert.equal(shouldShowUpdateBannerForVersion('sw-v2', storage), false);
  // New distinct release re-triggers banner
  assert.equal(shouldShowUpdateBannerForVersion('sw-v3', storage), true);

  assert.equal(
    canActivatePwaUpdateNow({ criticalOpsCount: 0, isCloudSyncBusy: false, isUploadingAvatar: false }),
    true,
  );
  assert.equal(
    canActivatePwaUpdateNow({ criticalOpsCount: 1, isCloudSyncBusy: false, isUploadingAvatar: false }),
    false,
  );
  assert.equal(
    canActivatePwaUpdateNow({ criticalOpsCount: 0, isCloudSyncBusy: true, isUploadingAvatar: false }),
    false,
  );
  assert.equal(
    canActivatePwaUpdateNow({ criticalOpsCount: 0, isCloudSyncBusy: false, isUploadingAvatar: true }),
    false,
  );

  // First boot records active version cleanly without auto-popping What's New
  assert.equal(consumeAutoOpenWhatsNewVersion('2.5', storage), false);
  assert.equal(storage.getItem(PWA_LAST_ACTIVE_VER_KEY), '2.5');

  // Simulated upgrade from 2.4 -> 2.5 triggers What's New once and only once
  storage.setItem(PWA_LAST_ACTIVE_VER_KEY, '2.4');
  assert.equal(consumeAutoOpenWhatsNewVersion('2.5', storage), true);
  assert.equal(consumeAutoOpenWhatsNewVersion('2.5', storage), false);

  // Explicit post-update activation marker also opens What's New once cleanly
  markUpdateActivationPendingWhatsNew('2.5', storage);
  assert.equal(consumeAutoOpenWhatsNewVersion('2.5', storage), true);
  assert.equal(consumeAutoOpenWhatsNewVersion('2.5', storage), false);
});
