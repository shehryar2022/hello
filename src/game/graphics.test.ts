import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_GRAPHICS_SETTINGS, graphicsStorageKeyForUid, normalizeGraphicsSettings } from './graphics';

test('interface settings normalize legacy renderer settings without retaining them', () => {
  const normalized = normalizeGraphicsSettings({
    renderScale: 1.5,
    fpsTarget: 120,
    shadowQuality: 'ultra',
    uiAnimationQuality: 'medium',
    reducedMotion: true,
    uiEffectsEnabled: false,
  });
  assert.deepEqual(normalized, {
    uiAnimationQuality: 'medium',
    reducedMotion: true,
    uiEffectsEnabled: false,
  });
});

test('interface graphics defaults and account-specific storage keys remain stable', () => {
  assert.deepEqual(normalizeGraphicsSettings({}), DEFAULT_GRAPHICS_SETTINGS);
  assert.notEqual(graphicsStorageKeyForUid('uid_A'), graphicsStorageKeyForUid('uid_B'));
  assert.equal(graphicsStorageKeyForUid(null), 'cet_gfx_v2_offline');
});
