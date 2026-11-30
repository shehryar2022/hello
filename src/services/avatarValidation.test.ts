import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampCropTransform,
  MAX_AVATAR_DATA_URL_LENGTH,
  MAX_AVATAR_FILE_BYTES,
  normalizeUidKey,
  validateAvatarDataUrl,
  validateAvatarFile,
} from './avatarService';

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

test('normalizeUidKey blocks path traversal characters', () => {
  assert.equal(normalizeUidKey('../../etc/passwd'), 'offline');
  assert.equal(normalizeUidKey('user_123-abc'), 'user_123-abc');
});
