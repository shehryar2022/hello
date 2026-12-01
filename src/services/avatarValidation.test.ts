import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampCropTransform,
  computeAvatarStageSize,
  computeUploadProgressPct,
  emitAvatarChange,
  getCachedPlayerAvatar,
  invalidatePlayerAvatar,
  isAcceptableAvatarUrl,
  loadPlayerAvatar,
  MAX_AVATAR_DATA_URL_LENGTH,
  MAX_AVATAR_FILE_BYTES,
  normalizeUidKey,
  registerAvatarCloudBridge,
  savePlayerAvatar,
  validateAvatarDataUrl,
  validateAvatarFile,
} from './avatarService';
import {
  extractOwnedAvatarStoragePath,
  isStorageTransportFallbackError,
  isUserCancelledStorageError,
} from '../firebase/avatarStorage';

test('validateAvatarFile accepts valid JPEG, PNG, and WEBP under 5 MB', () => {
  assert.equal(validateAvatarFile({ type: 'image/jpeg', size: 120_000 }).ok, true);
  assert.equal(validateAvatarFile({ type: 'image/png', size: 250_000 }).ok, true);
  assert.equal(validateAvatarFile({ type: 'image/webp', size: 42_000 }).ok, true);
});

test('validateAvatarFile rejects invalid MIME types, empty files, and oversized uploads', () => {
  assert.equal(validateAvatarFile({ type: 'image/svg+xml', size: 1024 }).ok, false);
  assert.equal(validateAvatarFile({ type: 'application/pdf', size: 1024 }).ok, false);
  assert.equal(validateAvatarFile({ type: 'image/png', size: 0 }).ok, false);
  assert.equal(validateAvatarFile({ type: 'image/jpeg', size: MAX_AVATAR_FILE_BYTES + 1 }).ok, false);
});

test('validateAvatarDataUrl validates safe image data URLs and rejects scripts/oversize payloads', () => {
  const valid = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';
  assert.equal(validateAvatarDataUrl(valid).ok, true);
  assert.equal(validateAvatarDataUrl('data:image/svg+xml;base64,PHN2Zz4=').ok, false);
  assert.equal(validateAvatarDataUrl('https://evil.example/a.png').ok, false);
  assert.equal(
    validateAvatarDataUrl(`data:image/jpeg;base64,${'A'.repeat(MAX_AVATAR_DATA_URL_LENGTH + 10)}`).ok,
    false,
  );
});

test('clampCropTransform bounds zoom and pan offsets cleanly', () => {
  const clamped = clampCropTransform({ zoom: 9, offsetX: 5, offsetY: -5 });
  assert.equal(clamped.zoom, 3);
  assert.ok(clamped.offsetX <= 2);
  assert.ok(clamped.offsetY >= -2);
  assert.equal(clampCropTransform({ zoom: 0.2, offsetX: 0, offsetY: 0 }).zoom, 1);
});

test('computeAvatarStageSize scales responsively for narrow mobile and desktop viewports', () => {
  assert.equal(computeAvatarStageSize(1440, 900), 216);
  assert.equal(computeAvatarStageSize(390, 844), 216);
  assert.equal(computeAvatarStageSize(320, 568), 193);
  assert.equal(computeAvatarStageSize(640, 360), 156);
});

test('computeUploadProgressPct reports accurate 0-100% progress and null for invalid totals', () => {
  assert.equal(computeUploadProgressPct(0, 1000), 0);
  assert.equal(computeUploadProgressPct(450, 1000), 45);
  assert.equal(computeUploadProgressPct(1000, 1000), 100);
  assert.equal(computeUploadProgressPct(1200, 1000), 100);
  assert.equal(computeUploadProgressPct(10, 0), null);
});

test('normalizeUidKey blocks path traversal characters', () => {
  assert.equal(normalizeUidKey('../../etc/passwd'), 'offline');
  assert.equal(normalizeUidKey('user_123-abc'), 'user_123-abc');
});

test('isAcceptableAvatarUrl accepts tokenized Firebase Storage URLs up to 1024 chars and rejects invalid hosts/lengths', () => {
  const storageUrl =
    'https://firebasestorage.googleapis.com/v0/b/pakora-tab.firebasestorage.app/o/avatars%2Fuser123%2Fav_123.webp?alt=media&token=9a1b2c3d-4e5f-6789-0123-456789abcdef';
  assert.equal(isAcceptableAvatarUrl(storageUrl), true);
  assert.equal(isAcceptableAvatarUrl(`https://firebasestorage.googleapis.com/${'a'.repeat(1020)}`), false);
  assert.equal(isAcceptableAvatarUrl('javascript:alert(1)'), false);
});

test('extractOwnedAvatarStoragePath only returns paths owned by the active uid', () => {
  const ownUrl =
    'https://firebasestorage.googleapis.com/v0/b/pakora-tab.firebasestorage.app/o/avatars%2FuA%2Fav_1.webp?alt=media&token=abc';
  const peerUrl =
    'https://firebasestorage.googleapis.com/v0/b/pakora-tab.firebasestorage.app/o/avatars%2FuB%2Fav_1.webp?alt=media&token=abc';
  assert.equal(extractOwnedAvatarStoragePath(ownUrl, 'uA'), 'avatars/uA/av_1.webp');
  assert.equal(extractOwnedAvatarStoragePath(peerUrl, 'uA'), null);
});

test('loadPlayerAvatar clears cached value and returns null immediately when knownAvatarUrl is explicit empty string', async () => {
  invalidatePlayerAvatar('peerX', true);
  const first = await loadPlayerAvatar(
    'peerX',
    'https://firebasestorage.googleapis.com/v0/b/pakora-tab.firebasestorage.app/o/avatars%2FpeerX%2Fav.webp?alt=media&token=1',
  );
  assert.ok(first && first.includes('peerX'));
  const removed = await loadPlayerAvatar('peerX', '');
  assert.equal(removed, null);
});

test('non-authoritative hint props never overwrite or clear live cached avatars', async () => {
  const liveUrl =
    'https://firebasestorage.googleapis.com/v0/b/pakora-tab.firebasestorage.app/o/avatars%2FpeerLive%2Fnew.webp?alt=media&token=2';
  const staleUrl =
    'https://firebasestorage.googleapis.com/v0/b/pakora-tab.firebasestorage.app/o/avatars%2FpeerLive%2Fold.webp?alt=media&token=1';

  emitAvatarChange('peerLive', liveUrl);
  assert.equal(await loadPlayerAvatar('peerLive', staleUrl, { authoritative: false }), liveUrl);
  assert.equal(await loadPlayerAvatar('peerLive', '', { authoritative: false }), liveUrl);
  assert.equal(getCachedPlayerAvatar('peerLive'), liveUrl);

  invalidatePlayerAvatar('peerLive', true);
  assert.equal(await loadPlayerAvatar('peerLive', staleUrl, { authoritative: false }), null);
  assert.equal(getCachedPlayerAvatar('peerLive'), null);
});

test('savePlayerAvatar caches tokenized Firebase Storage URLs without hitting /api/profile/avatar and rejects unsafe payloads', async () => {
  const storageUrl =
    'https://firebasestorage.googleapis.com/v0/b/pakora-tab.firebasestorage.app/o/avatars%2FuserZ%2Fav_99.webp?alt=media&token=123';
  const origFetch = globalThis.fetch;
  let fetchCalled = false;
  globalThis.fetch = (async () => {
    fetchCalled = true;
    throw new Error('Unexpected fetch call for Firebase Storage URL');
  }) as unknown as typeof fetch;

  try {
    const res = await savePlayerAvatar('userZ', `  ${storageUrl}  `, 'fake-token');
    assert.equal(res.ok, true);
    assert.equal(res.syncedCloud, true);
    assert.equal(fetchCalled, false);
    assert.equal(await loadPlayerAvatar('userZ'), storageUrl);

    for (const bad of [
      'javascript:alert(1)',
      'http://insecure.example/a.png',
      'data:image/svg+xml;base64,PHN2Zz4=',
    ]) {
      const rejected = await savePlayerAvatar('userZ', bad, 'fake-token');
      assert.equal(rejected.ok, false);
    }
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Storage cancel & transport fallback classification behave safely for 8% stall recovery', () => {
  assert.equal(isUserCancelledStorageError({ code: 'storage/canceled' }), true);
  assert.equal(isUserCancelledStorageError({ code: 'storage/retry-limit-exceeded' }, true), true);
  assert.equal(isUserCancelledStorageError({ code: 'storage/stall-timeout' }, false), false);

  assert.equal(isStorageTransportFallbackError({ code: 'storage/canceled' }), false);
  assert.equal(isStorageTransportFallbackError({ code: 'storage/stall-timeout', fallbackRecommended: true }), true);
  assert.equal(isStorageTransportFallbackError({ code: 'storage/unauthorized' }), true);
  assert.equal(isStorageTransportFallbackError(new Error('Unsupported avatar image format.')), false);
  assert.equal(isStorageTransportFallbackError(new Error('Authentication session mismatch while uploading profile photo.')), false);
});

test('loadPlayerAvatar upgrades non-live hint cache entries from cloud bridge', async () => {
  const uidKey = 'peerHintUpgrade_1';
  const staleHint =
    'https://firebasestorage.googleapis.com/v0/b/pakora-tab.firebasestorage.app/o/avatars%2FpeerHintUpgrade_1%2Fold.webp?alt=media&token=1';
  const freshCloud =
    'https://firebasestorage.googleapis.com/v0/b/pakora-tab.firebasestorage.app/o/avatars%2FpeerHintUpgrade_1%2Ffresh.webp?alt=media&token=9';

  // Seed a non-authoritative hint into a cold cache slot
  const seeded = await loadPlayerAvatar(uidKey, staleHint, { authoritative: false });
  assert.equal(seeded, staleHint);

  let bridgeCalls = 0;
  registerAvatarCloudBridge({
    fetchCloudAvatarUrl: async (targetUid) => {
      if (targetUid === uidKey) {
        bridgeCalls += 1;
        return freshCloud;
      }
      return null;
    },
  });

  // Subsequent background/authoritative load without args must NOT short-circuit on 'hint'
  const loaded = await loadPlayerAvatar(uidKey);
  assert.equal(loaded, freshCloud);
  assert.equal(bridgeCalls, 1);
  assert.equal(getCachedPlayerAvatar(uidKey), freshCloud);

  // Subsequent call now hits fresh 'live' cache without extra cloud read
  const cachedHit = await loadPlayerAvatar(uidKey);
  assert.equal(cachedHit, freshCloud);
  assert.equal(bridgeCalls, 1);

  registerAvatarCloudBridge({ fetchCloudAvatarUrl: undefined });
});


