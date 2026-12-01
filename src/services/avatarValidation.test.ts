import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampCropTransform,
  computeAvatarStageSize,
  computeUploadProgressPct,
  emitAvatarChange,
  type ExifOrientation,
  getCachedPlayerAvatar,
  getExifOrientationTransformMatrix,
  getNormalizedDimensions,
  invalidatePlayerAvatar,
  isAcceptableAvatarUrl,
  loadPlayerAvatar,
  MAX_AVATAR_DATA_URL_LENGTH,
  MAX_AVATAR_FILE_BYTES,
  neutralizeExifOrientationInBytes,
  normalizeUidKey,
  parseExifOrientationFromBytes,
  registerAvatarCloudBridge,
  savePlayerAvatar,
  validateAvatarDataUrl,
  validateAvatarFile,
} from './avatarService';
import {
  formatCloudinaryUploadError,
  getCloudinaryUploadEndpoint,
  isCloudinaryAvatarConfigured,
  isRetryableCloudinaryUploadError,
  isTerminalCloudinaryUploadError,
  isUserCancelledCloudinaryError,
  isValidHttpsAvatarUrl,
  uploadAvatarToCloudinary,
} from './cloudinaryAvatar';

test('validateAvatarFile accepts valid JPEG, PNG, WEBP, and mobile gallery fallbacks under 5 MB', () => {
  assert.equal(validateAvatarFile({ type: 'image/jpeg', size: 120_000 }).ok, true);
  assert.equal(validateAvatarFile({ type: 'image/jpg', size: 120_000 }).ok, true);
  assert.equal(validateAvatarFile({ type: 'image/png', size: 250_000 }).ok, true);
  assert.equal(validateAvatarFile({ type: 'image/webp', size: 42_000 }).ok, true);
  assert.equal(validateAvatarFile({ type: '', name: 'IMG_2026.JPG', size: 95_000 }).ok, true);
  assert.equal(validateAvatarFile({ type: 'application/octet-stream', name: 'photo.webp', size: 95_000 }).ok, true);
});

test('validateAvatarFile rejects invalid MIME types, empty files, and oversized uploads', () => {
  assert.equal(validateAvatarFile({ type: 'image/svg+xml', size: 1024 }).ok, false);
  assert.equal(validateAvatarFile({ type: 'application/pdf', size: 1024 }).ok, false);
  assert.equal(validateAvatarFile({ type: '', name: 'notes.txt', size: 1024 }).ok, false);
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

test('isAcceptableAvatarUrl accepts Cloudinary HTTPS URLs up to 1024 chars and rejects invalid hosts/lengths', () => {
  const cloudinaryUrl =
    'https://res.cloudinary.com/demo-cloud/image/upload/v1733000000/cet_avatars/user123_av.webp';
  assert.equal(isAcceptableAvatarUrl(cloudinaryUrl), true);
  assert.equal(isValidHttpsAvatarUrl(cloudinaryUrl), true);
  assert.equal(isAcceptableAvatarUrl(`https://res.cloudinary.com/${'a'.repeat(1020)}`), false);
  assert.equal(isAcceptableAvatarUrl('javascript:alert(1)'), false);
  assert.equal(isValidHttpsAvatarUrl('http://res.cloudinary.com/demo/a.webp'), false);
});

test('Cloudinary configuration and endpoint construction use public cloudName and unsigned uploadPreset without secrets', () => {
  assert.equal(isCloudinaryAvatarConfigured({ cloudName: 'pakora-avatars', uploadPreset: 'cet_unsigned' }), true);
  assert.equal(isCloudinaryAvatarConfigured({ cloudName: '', uploadPreset: 'cet_unsigned' }), false);
  assert.equal(isCloudinaryAvatarConfigured({ cloudName: 'pakora-avatars', uploadPreset: '' }), false);
  assert.equal(
    getCloudinaryUploadEndpoint('pakora-avatars'),
    'https://api.cloudinary.com/v1_1/pakora-avatars/image/upload',
  );
});

test('loadPlayerAvatar clears cached value and returns null immediately when knownAvatarUrl is explicit empty string', async () => {
  invalidatePlayerAvatar('peerX', true);
  const first = await loadPlayerAvatar(
    'peerX',
    'https://res.cloudinary.com/demo-cloud/image/upload/v1733000001/peerX.webp',
  );
  assert.ok(first && first.includes('peerX'));
  const removed = await loadPlayerAvatar('peerX', '');
  assert.equal(removed, null);
});

test('non-authoritative hint props never overwrite or clear live cached avatars', async () => {
  const liveUrl =
    'https://res.cloudinary.com/demo-cloud/image/upload/v1733000002/peerLive_new.webp';
  const staleUrl =
    'https://res.cloudinary.com/demo-cloud/image/upload/v1733000001/peerLive_old.webp';

  emitAvatarChange('peerLive', liveUrl);
  assert.equal(await loadPlayerAvatar('peerLive', staleUrl, { authoritative: false }), liveUrl);
  assert.equal(await loadPlayerAvatar('peerLive', '', { authoritative: false }), liveUrl);
  assert.equal(getCachedPlayerAvatar('peerLive'), liveUrl);

  invalidatePlayerAvatar('peerLive', true);
  assert.equal(await loadPlayerAvatar('peerLive', staleUrl, { authoritative: false }), null);
  assert.equal(getCachedPlayerAvatar('peerLive'), null);
});

test('savePlayerAvatar caches Cloudinary HTTPS URLs without hitting /api/profile/avatar and rejects unsafe payloads', async () => {
  const cloudinaryUrl =
    'https://res.cloudinary.com/demo-cloud/image/upload/v1733000099/userZ.webp';
  const origFetch = globalThis.fetch;
  let fetchCalled = false;
  globalThis.fetch = (async () => {
    fetchCalled = true;
    throw new Error('Unexpected fetch call for Cloudinary URL');
  }) as unknown as typeof fetch;

  try {
    const res = await savePlayerAvatar('userZ', `  ${cloudinaryUrl}  `, 'fake-token');
    assert.equal(res.ok, true);
    assert.equal(res.syncedCloud, true);
    assert.equal(fetchCalled, false);
    assert.equal(await loadPlayerAvatar('userZ'), cloudinaryUrl);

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

test('Cloudinary cancel, retryable, and terminal error classification provide readable errors', () => {
  assert.equal(isUserCancelledCloudinaryError({ code: 'cloudinary/canceled' }), true);
  assert.equal(isUserCancelledCloudinaryError({ code: 'cloudinary/network-error' }, true), true);
  assert.equal(isUserCancelledCloudinaryError({ code: 'cloudinary/stall-timeout' }, false), false);

  assert.equal(isRetryableCloudinaryUploadError({ code: 'cloudinary/stall-timeout' }), true);
  assert.equal(isRetryableCloudinaryUploadError({ code: 'cloudinary/upload-timeout' }), true);
  assert.equal(isRetryableCloudinaryUploadError({ code: 'cloudinary/network-error' }), true);
  assert.equal(isRetryableCloudinaryUploadError({ code: 'cloudinary/rate-limited', status: 429 }), true);
  assert.equal(isRetryableCloudinaryUploadError({ code: 'cloudinary/server-error', status: 503 }), true);

  assert.equal(isRetryableCloudinaryUploadError({ code: 'cloudinary/unconfigured' }), false);
  assert.equal(isRetryableCloudinaryUploadError({ code: 'cloudinary/bad-request', status: 400 }), false);
  assert.equal(isTerminalCloudinaryUploadError({ code: 'cloudinary/unconfigured' }), true);
  assert.equal(isTerminalCloudinaryUploadError({ code: 'cloudinary/bad-request', status: 400 }), true);
  assert.equal(isTerminalCloudinaryUploadError({ code: 'cloudinary/invalid-file' }), true);
  assert.match(formatCloudinaryUploadError({ code: 'cloudinary/unconfigured' }), /VITE_CLOUDINARY_CLOUD_NAME/);
  assert.match(formatCloudinaryUploadError({ code: 'cloudinary/stall-timeout' }), /timed out/i);
});

test('uploadAvatarToCloudinary retries transient failures, fails fast on terminal errors, and preserves existing cached avatar on failure', async () => {
  const existingAvatar = 'https://res.cloudinary.com/demo-cloud/image/upload/v1733000001/existing.webp';
  emitAvatarChange('userUpload1', existingAvatar);

  const blob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/webp' });
  let transientCalls = 0;
  const attempts: number[] = [];
  const progressValues: number[] = [];

  const res = await uploadAvatarToCloudinary({
    cloudName: 'demo-cloud',
    uploadPreset: 'cet_avatars_unsigned',
    blob,
    contentType: 'image/webp',
    ext: 'webp',
    maxRetries: 2,
    retryDelayMs: 1,
    onAttempt: (a) => attempts.push(a),
    onProgress: (p) => progressValues.push(p),
    uploadAttemptFn: async ({ onProgress }) => {
      transientCalls += 1;
      onProgress?.(0);
      if (transientCalls < 3) {
        throw Object.assign(new Error('Network glitch'), { code: 'cloudinary/network-error' });
      }
      onProgress?.(50);
      onProgress?.(100);
      return {
        secureUrl: 'https://res.cloudinary.com/demo-cloud/image/upload/v1733000100/userUpload1.webp',
        publicId: 'cet_avatars/userUpload1',
      };
    },
  });
  assert.equal(transientCalls, 3);
  assert.deepEqual(attempts, [1, 2, 3]);
  assert.ok(progressValues.includes(50) && progressValues.includes(100));
  assert.match(res.secureUrl, /^https:\/\/res\.cloudinary\.com\//);

  // Terminal error (invalid upload preset / bad request) fails fast and leaves previous avatar intact
  let terminalCalls = 0;
  await assert.rejects(
    () =>
      uploadAvatarToCloudinary({
        cloudName: 'demo-cloud',
        uploadPreset: 'bad_preset',
        blob,
        contentType: 'image/webp',
        ext: 'webp',
        maxRetries: 2,
        retryDelayMs: 1,
        uploadAttemptFn: async () => {
          terminalCalls += 1;
          throw Object.assign(new Error('Upload preset not found'), {
            code: 'cloudinary/bad-request',
            status: 400,
          });
        },
      }),
    /Upload preset not found/,
  );
  assert.equal(terminalCalls, 1);
  assert.equal(getCachedPlayerAvatar('userUpload1'), existingAvatar);
});

test('runSingleCloudinaryXhrAttempt sends FormData to Cloudinary API with progress and rejects without touching Firebase Storage', async () => {
  const origXhr = globalThis.XMLHttpRequest;
  const requests: Array<{ method: string; url: string; fields: Array<[string, unknown]> }> = [];

  class MockXMLHttpRequest {
    status = 0;
    responseText = '';
    upload: { onprogress: ((ev: ProgressEvent) => void) | null } = { onprogress: null };
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    onabort: (() => void) | null = null;
    private currentReq: { method: string; url: string; fields: Array<[string, unknown]> } = {
      method: '',
      url: '',
      fields: [],
    };

    open(method: string, url: string) {
      this.currentReq = { method, url, fields: [] };
      requests.push(this.currentReq);
    }

    abort() {
      this.onabort?.();
    }

    send(body: FormData) {
      for (const [k, v] of body.entries()) {
        this.currentReq.fields.push([k, v]);
      }
      queueMicrotask(() => {
        this.upload.onprogress?.({ lengthComputable: true, loaded: 50, total: 100 } as ProgressEvent);
        if (this.currentReq.fields.some(([k, v]) => k === 'upload_preset' && v === 'bad_preset')) {
          this.status = 400;
          this.responseText = JSON.stringify({ error: { message: 'Upload preset must be whitelisted for unsigned uploads' } });
        } else {
          this.status = 200;
          this.responseText = JSON.stringify({
            secure_url: 'https://res.cloudinary.com/demo-cloud/image/upload/v1733000555/xhr_test.webp',
            public_id: 'cet_avatars/xhr_test',
          });
        }
        this.onload?.();
      });
    }
  }

  globalThis.XMLHttpRequest = MockXMLHttpRequest as unknown as typeof XMLHttpRequest;
  try {
    const progress: number[] = [];
    const blob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/webp' });
    const ok = await uploadAvatarToCloudinary({
      cloudName: 'demo-cloud',
      uploadPreset: 'cet_unsigned',
      blob,
      contentType: 'image/webp',
      ext: 'webp',
      onProgress: (p) => progress.push(p),
    });
    assert.equal(ok.secureUrl, 'https://res.cloudinary.com/demo-cloud/image/upload/v1733000555/xhr_test.webp');
    assert.deepEqual(progress, [0, 50, 100]);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].method, 'POST');
    assert.equal(requests[0].url, 'https://api.cloudinary.com/v1_1/demo-cloud/image/upload');
    assert.equal(requests[0].url.includes('firebasestorage'), false);
    assert.equal(requests[0].fields.some(([k]) => k === 'file'), true);
    assert.equal(requests[0].fields.some(([k, v]) => k === 'upload_preset' && v === 'cet_unsigned'), true);

    await assert.rejects(
      () =>
        uploadAvatarToCloudinary({
          cloudName: 'demo-cloud',
          uploadPreset: 'bad_preset',
          blob,
          contentType: 'image/webp',
          ext: 'webp',
        }),
      /Upload preset must be whitelisted for unsigned uploads/,
    );
  } finally {
    globalThis.XMLHttpRequest = origXhr;
  }
});

test('authoritative loadPlayerAvatar updates replace older live avatars and forceRefresh re-queries cloud without random query params', async () => {
  const urlV1 =
    'https://res.cloudinary.com/demo-cloud/image/upload/v1733000010/peerSync_v1.webp';
  const urlV2 =
    'https://res.cloudinary.com/demo-cloud/image/upload/v1733000020/peerSync_v2.webp';
  const urlV3 =
    'https://res.cloudinary.com/demo-cloud/image/upload/v1733000030/peerSync_v3.webp';

  assert.equal(await loadPlayerAvatar('peerSync', urlV1, { authoritative: true }), urlV1);
  assert.equal(getCachedPlayerAvatar('peerSync'), urlV1);

  assert.equal(await loadPlayerAvatar('peerSync', urlV2, { authoritative: true }), urlV2);
  assert.equal(getCachedPlayerAvatar('peerSync'), urlV2);

  let forceCalls = 0;
  registerAvatarCloudBridge({
    fetchCloudAvatarUrl: async (targetUid) => {
      if (targetUid === 'peerSync') {
        forceCalls += 1;
        return urlV3;
      }
      return null;
    },
  });
  try {
    const refreshed = await loadPlayerAvatar('peerSync', undefined, { forceRefresh: true });
    assert.equal(refreshed, urlV3);
    assert.equal(forceCalls, 1);
    assert.equal(refreshed?.includes('?'), false);
  } finally {
    registerAvatarCloudBridge({ fetchCloudAvatarUrl: undefined });
  }

  assert.equal(await loadPlayerAvatar('peerSync', '', { authoritative: true }), null);
  assert.equal(getCachedPlayerAvatar('peerSync'), null);
});

test('loadPlayerAvatar upgrades non-live hint cache entries from cloud bridge', async () => {
  const uidKey = 'peerHintUpgrade_1';
  const staleHint =
    'https://res.cloudinary.com/demo-cloud/image/upload/v1733000001/peerHintUpgrade_1_old.webp';
  const freshCloud =
    'https://res.cloudinary.com/demo-cloud/image/upload/v1733000009/peerHintUpgrade_1_fresh.webp';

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

  const loaded = await loadPlayerAvatar(uidKey);
  assert.equal(loaded, freshCloud);
  assert.equal(bridgeCalls, 1);
  assert.equal(getCachedPlayerAvatar(uidKey), freshCloud);

  const cachedHit = await loadPlayerAvatar(uidKey);
  assert.equal(cachedHit, freshCloud);
  assert.equal(bridgeCalls, 1);

  registerAvatarCloudBridge({ fetchCloudAvatarUrl: undefined });
});

function buildTiffHeaderWithOrientation(orientation: ExifOrientation, littleEndian: boolean): Uint8Array {
  // 8-byte TIFF header + 2-byte IFD count (1) + 12-byte IFD entry + 4-byte next IFD (0) = 26 bytes
  const buf = new Uint8Array(26);
  const view = new DataView(buf.buffer);
  buf[0] = littleEndian ? 0x49 : 0x4d;
  buf[1] = littleEndian ? 0x49 : 0x4d;
  view.setUint16(2, 0x002a, littleEndian);
  view.setUint32(4, 8, littleEndian);
  view.setUint16(8, 1, littleEndian);
  view.setUint16(10, 0x0112, littleEndian); // Orientation tag
  view.setUint16(12, 3, littleEndian); // SHORT
  view.setUint32(14, 1, littleEndian); // count = 1
  view.setUint16(18, orientation, littleEndian);
  view.setUint32(22, 0, littleEndian);
  return buf;
}

function buildJpegWithExif(orientation: ExifOrientation, littleEndian = true): Uint8Array {
  const tiff = buildTiffHeaderWithOrientation(orientation, littleEndian);
  const segLen = 2 + 6 + tiff.length;
  const out = new Uint8Array(2 + 2 + segLen + 2);
  out[0] = 0xff;
  out[1] = 0xd8; // SOI
  out[2] = 0xff;
  out[3] = 0xe1; // APP1
  out[4] = (segLen >> 8) & 0xff;
  out[5] = segLen & 0xff;
  out.set([0x45, 0x78, 0x69, 0x66, 0x00, 0x00], 6); // "Exif\0\0"
  out.set(tiff, 12);
  out[out.length - 2] = 0xff;
  out[out.length - 1] = 0xd9; // EOI
  return out;
}

function buildWebpWithExif(orientation: ExifOrientation, includeExifPrefix = false): Uint8Array {
  const tiff = buildTiffHeaderWithOrientation(orientation, true);
  const payload = includeExifPrefix
    ? new Uint8Array([0x45, 0x78, 0x69, 0x66, 0x00, 0x00, ...tiff])
    : tiff;
  const paddedLen = payload.length + (payload.length & 1);
  const out = new Uint8Array(12 + 8 + paddedLen);
  const view = new DataView(out.buffer);
  out.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
  view.setUint32(4, out.length - 8, true);
  out.set([0x57, 0x45, 0x42, 0x50], 8); // WEBP
  out.set([0x45, 0x58, 0x49, 0x46], 12); // EXIF
  view.setUint32(16, payload.length, true);
  out.set(payload, 20);
  return out;
}

function buildPngWithExif(orientation: ExifOrientation): Uint8Array {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const makeChunk = (type: string, data: Uint8Array): Uint8Array => {
    const chunk = new Uint8Array(12 + data.length);
    const view = new DataView(chunk.buffer);
    view.setUint32(0, data.length, false);
    for (let i = 0; i < 4; i += 1) chunk[4 + i] = type.charCodeAt(i);
    chunk.set(data, 8);
    // dummy 4-byte CRC
    return chunk;
  };
  const ihdr = makeChunk('IHDR', new Uint8Array(13));
  const exif = makeChunk('eXIf', buildTiffHeaderWithOrientation(orientation, false));
  const iend = makeChunk('IEND', new Uint8Array(0));
  return new Uint8Array([...sig, ...ihdr, ...exif, ...iend]);
}

test('parseExifOrientationFromBytes reads orientations 1..8 from JPEG (II & MM), WEBP, and PNG', () => {
  const orientations: ExifOrientation[] = [1, 2, 3, 4, 5, 6, 7, 8];
  for (const o of orientations) {
    assert.equal(parseExifOrientationFromBytes(buildJpegWithExif(o, true)), o);
    assert.equal(parseExifOrientationFromBytes(buildJpegWithExif(o, false)), o);
    assert.equal(parseExifOrientationFromBytes(buildWebpWithExif(o, false)), o);
    assert.equal(parseExifOrientationFromBytes(buildWebpWithExif(o, true)), o);
    assert.equal(parseExifOrientationFromBytes(buildPngWithExif(o)), o);
  }
  assert.equal(parseExifOrientationFromBytes(new Uint8Array([0xff, 0xd8, 0xff, 0xd9])), 1);
  assert.equal(parseExifOrientationFromBytes(new Uint8Array([])), 1);
});

test('neutralizeExifOrientationInBytes resets orientation to 1 across JPEG, WEBP, and PNG', () => {
  for (const o of [3, 6, 8] as const) {
    const jpgRes = neutralizeExifOrientationInBytes(buildJpegWithExif(o, true));
    assert.equal(jpgRes.orientation, o);
    assert.equal(jpgRes.neutralized, true);
    assert.equal(parseExifOrientationFromBytes(jpgRes.cleanBytes), 1);

    const jpgMmRes = neutralizeExifOrientationInBytes(buildJpegWithExif(o, false));
    assert.equal(jpgMmRes.orientation, o);
    assert.equal(jpgMmRes.neutralized, true);
    assert.equal(parseExifOrientationFromBytes(jpgMmRes.cleanBytes), 1);

    const webpRes = neutralizeExifOrientationInBytes(buildWebpWithExif(o, true));
    assert.equal(webpRes.orientation, o);
    assert.equal(webpRes.neutralized, true);
    assert.equal(parseExifOrientationFromBytes(webpRes.cleanBytes), 1);

    const pngRes = neutralizeExifOrientationInBytes(buildPngWithExif(o));
    assert.equal(pngRes.orientation, o);
    assert.equal(pngRes.neutralized, true);
    assert.equal(parseExifOrientationFromBytes(pngRes.cleanBytes), 1);
  }

  const uprightJpg = neutralizeExifOrientationInBytes(buildJpegWithExif(1, true));
  assert.equal(uprightJpg.orientation, 1);
  assert.equal(uprightJpg.neutralized, false);
});

test('getNormalizedDimensions swaps dimensions for orientations 5..8 without stretching', () => {
  assert.deepEqual(getNormalizedDimensions(800, 400, 1), { width: 800, height: 400, scale: 1 });
  assert.deepEqual(getNormalizedDimensions(800, 400, 3), { width: 800, height: 400, scale: 1 });
  assert.deepEqual(getNormalizedDimensions(800, 400, 6), { width: 400, height: 800, scale: 1 });
  assert.deepEqual(getNormalizedDimensions(800, 400, 8), { width: 400, height: 800, scale: 1 });

  const scaled = getNormalizedDimensions(3200, 1600, 6, 1600);
  assert.deepEqual(scaled, { width: 800, height: 1600, scale: 0.5 });
});

test('getExifOrientationTransformMatrix maps corner pixels upright for orientations 1, 3, 6, and 8', () => {
  const apply = (m: [number, number, number, number, number, number], x: number, y: number) => ({
    x: m[0] * x + m[2] * y + m[4],
    y: m[1] * x + m[3] * y + m[5],
  });

  // 80w x 40h sensor image: top-left (0,0) in oriented space depends on EXIF
  // Orientation 1: identity -> (0,0) stays (0,0), (80,40) stays (80,40)
  const m1 = getExifOrientationTransformMatrix(1, 80, 40, 1);
  assert.deepEqual(apply(m1, 0, 0), { x: 0, y: 0 });
  assert.deepEqual(apply(m1, 80, 40), { x: 80, y: 40 });

  // Orientation 3: 180 deg -> (80,40) moves to (0,0), (0,0) moves to (80,40)
  const m3 = getExifOrientationTransformMatrix(3, 80, 40, 1);
  assert.deepEqual(apply(m3, 80, 40), { x: 0, y: 0 });
  assert.deepEqual(apply(m3, 0, 0), { x: 80, y: 40 });

  // Orientation 6: 90 deg CW into 40w x 80h -> raw (0,40) moves to (0,0), raw (80,0) moves to (40,80)
  const m6 = getExifOrientationTransformMatrix(6, 80, 40, 1);
  assert.deepEqual(apply(m6, 0, 40), { x: 0, y: 0 });
  assert.deepEqual(apply(m6, 0, 0), { x: 40, y: 0 });
  assert.deepEqual(apply(m6, 80, 0), { x: 40, y: 80 });

  // Orientation 8: 90 deg CCW into 40w x 80h -> raw (80,0) moves to (0,0), raw (0,40) moves to (40,80)
  const m8 = getExifOrientationTransformMatrix(8, 80, 40, 1);
  assert.deepEqual(apply(m8, 80, 0), { x: 0, y: 0 });
  assert.deepEqual(apply(m8, 0, 0), { x: 0, y: 80 });
  assert.deepEqual(apply(m8, 0, 40), { x: 40, y: 80 });
});

test('clampCropTransform enforces 0-degree rotation invariant', () => {
  const normalized = clampCropTransform({ zoom: 1.25, offsetX: 0.1, offsetY: -0.1, rotation: 90 });
  assert.equal(normalized.rotation, 0);
  assert.equal(clampCropTransform({ zoom: 1.05, offsetX: 0, offsetY: 0 }).rotation, 0);
});



