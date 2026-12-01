/* Country Economy Tycoon — Push Update Service Worker Handler (Android & Windows Only) */
(function () {
  var META_CACHE = 'cet-push-meta-v1';
  var META_URL = '/__cet_push_state__.json';

  function detectSwPlatform() {
    try {
      var ua = (self.navigator && self.navigator.userAgent ? self.navigator.userAgent : '').toLowerCase();
      if (/iphone|ipad|ipod|macintosh|mac os x|darwin/.test(ua)) return 'unsupported';
      if (/android/.test(ua)) return 'android';
      if (/windows|win32|win64|wow64/.test(ua)) return 'windows';
    } catch (_) {
      // ignore
    }
    return 'default';
  }

  async function readPushMeta() {
    try {
      if (!self.caches) return {};
      var cache = await self.caches.open(META_CACHE);
      var res = await cache.match(META_URL);
      if (!res) return {};
      var parsed = await res.json();
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  async function writePushMeta(patch) {
    try {
      if (!self.caches) return;
      var cur = await readPushMeta();
      var next = Object.assign({}, cur, patch);
      var cache = await self.caches.open(META_CACHE);
      await cache.put(
        META_URL,
        new Response(JSON.stringify(next), {
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
        }),
      );
    } catch (_) {
      // ignore cache errors
    }
  }

  function buildNotificationCopy(payload, platform) {
    var appVersion = String(payload.appVersion || payload.version || '').trim();
    var verText = appVersion ? 'v' + appVersion + ' ' : '';
    var title = String(payload.title || 'Country Economy Tycoon');
    var body = '';
    if (platform === 'android') {
      body =
        '🎉 New Update Available! ' +
        verText +
        'has arrived. Open the app to install the latest update.';
    } else if (platform === 'windows') {
      body =
        'New Update Available! ' +
        verText +
        'is ready. Click to apply the latest version.';
    } else {
      body =
        '🎉 New Update Available! ' +
        verText +
        'has arrived! Update your game to enjoy the latest features, improvements and bug fixes.';
    }
    return { title: title, body: body, appVersion: appVersion };
  }

  self.addEventListener('push', function (event) {
    if (!event || !event.data) return;
    event.waitUntil(
      (async function () {
        var raw = {};
        try {
          raw = event.data.json();
        } catch (_) {
          try {
            raw = JSON.parse(event.data.text());
          } catch (_) {
            return;
          }
        }
        var data = raw && raw.data && typeof raw.data === 'object' ? raw.data : raw;
        if (!data || data.kind !== 'app_update') return;

        var platform = detectSwPlatform();
        if (platform === 'unsupported') return;

        var releaseId = String(data.releaseId || data.version || '').trim();
        if (!releaseId) return;

        var meta = await readPushMeta();
        if (meta.lastShownReleaseId === releaseId || meta.dismissedReleaseId === releaseId) {
          return;
        }

        var copy = buildNotificationCopy(data, platform);
        var targetUrl =
          typeof data.url === 'string' && data.url.startsWith('/')
            ? data.url
            : '/?cet_update=apply&release=' +
              encodeURIComponent(releaseId) +
              '&appVer=' +
              encodeURIComponent(copy.appVersion || releaseId);

        var options = {
          body: copy.body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag: 'cet-app-update-' + releaseId,
          renotify: false,
          data: {
            kind: 'app_update',
            releaseId: releaseId,
            appVersion: copy.appVersion || releaseId,
            url: targetUrl,
          },
          actions: [
            { action: 'update-now', title: 'Update Now' },
            { action: 'later', title: 'Later' },
          ],
        };

        try {
          await self.registration.showNotification(copy.title, options);
        } catch (_) {
          delete options.actions;
          await self.registration.showNotification(copy.title, options);
        }

        await writePushMeta({
          lastShownReleaseId: releaseId,
          lastShownAppVersion: copy.appVersion || releaseId,
          lastShownAt: Date.now(),
        });
      })(),
    );
  });

  self.addEventListener('notificationclick', function (event) {
    var notification = event && event.notification;
    if (!notification) return;
    var notifData = notification.data || {};
    if (notifData.kind !== 'app_update') return;

    notification.close();

    var releaseId = String(notifData.releaseId || '').trim();
    var appVersion = String(notifData.appVersion || '').trim();
    var targetUrl =
      typeof notifData.url === 'string' && notifData.url.startsWith('/')
        ? notifData.url
        : '/?cet_update=apply&release=' +
          encodeURIComponent(releaseId) +
          '&appVer=' +
          encodeURIComponent(appVersion);

    event.waitUntil(
      (async function () {
        var action = event.action || '';
        var allClients = await self.clients.matchAll({
          type: 'window',
          includeUncontrolled: true,
        });

        if (action === 'later') {
          await writePushMeta({
            dismissedReleaseId: releaseId,
            dismissedAppVersion: appVersion,
            dismissedAt: Date.now(),
          });
          for (var i = 0; i < allClients.length; i++) {
            try {
              allClients[i].postMessage({
                type: 'CET_PUSH_UPDATE_LATER',
                releaseId: releaseId,
                appVersion: appVersion,
              });
            } catch (_) {
              // ignore client postMessage error
            }
          }
          return;
        }

        var origin = self.location ? self.location.origin : '';
        var matchingClient = null;
        for (var j = 0; j < allClients.length; j++) {
          var c = allClients[j];
          if (!origin || (c.url && c.url.indexOf(origin) === 0)) {
            matchingClient = c;
            break;
          }
        }

        if (matchingClient) {
          try {
            if (typeof matchingClient.focus === 'function') {
              await matchingClient.focus();
            }
            matchingClient.postMessage({
              type: 'CET_PUSH_UPDATE_NOW',
              releaseId: releaseId,
              appVersion: appVersion,
            });
            return;
          } catch (_) {
            // Fall through to openWindow
          }
        }

        await writePushMeta({
          pendingApplyReleaseId: releaseId,
          pendingApplyAppVersion: appVersion,
          pendingApplyAt: Date.now(),
        });

        if (self.clients && typeof self.clients.openWindow === 'function') {
          await self.clients.openWindow(targetUrl);
        }
      })(),
    );
  });
})();
