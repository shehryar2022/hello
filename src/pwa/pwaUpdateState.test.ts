import test from 'node:test';
import assert from 'node:assert/strict';
import {
  consumeAutoOpenWhatsNewVersion,
  markUpdateActivationPendingWhatsNew,
  PWA_LAST_ACTIVE_VER_KEY,
  PWA_PENDING_WHATSNEW_VER_KEY,
} from './pwaUpdateState';

function createMemoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem(k: string): string | null {
      return map.has(k) ? map.get(k)! : null;
    },
    setItem(k: string, v: string): void {
      map.set(k, v);
    },
    removeItem(k: string): void {
      map.delete(k);
    },
    dump(): Record<string, string> {
      return Object.fromEntries(map.entries());
    },
  };
}

test("consumeAutoOpenWhatsNewVersion opens What's New once per version per device on upgrade and preserves all non-PWA storage", () => {
  const storage = createMemoryStorage({
    [PWA_LAST_ACTIVE_VER_KEY]: '2.6',
    cet_save_v1_offline: JSON.stringify({ cash: 9999, gems: 42 }),
  });

  // First boot on 2.6.1 opens What's New once
  assert.equal(consumeAutoOpenWhatsNewVersion('2.6.1', storage), true);
  assert.equal(storage.getItem(PWA_LAST_ACTIVE_VER_KEY), '2.6.1');

  // Subsequent boots/reloads on the same device do NOT re-open automatically
  assert.equal(consumeAutoOpenWhatsNewVersion('2.6.1', storage), false);

  // Offline save/wallet data untouched
  assert.equal(storage.getItem('cet_save_v1_offline'), JSON.stringify({ cash: 9999, gems: 42 }));
});

test('markUpdateActivationPendingWhatsNew triggers single auto-open when activating update from notification or banner', () => {
  const storage = createMemoryStorage({
    [PWA_LAST_ACTIVE_VER_KEY]: '2.6',
  });

  markUpdateActivationPendingWhatsNew('2.6.1', storage);
  assert.equal(storage.getItem(PWA_PENDING_WHATSNEW_VER_KEY), '2.6.1');

  assert.equal(consumeAutoOpenWhatsNewVersion('2.6.1', storage), true);
  assert.equal(storage.getItem(PWA_PENDING_WHATSNEW_VER_KEY), null);
  assert.equal(consumeAutoOpenWhatsNewVersion('2.6.1', storage), false);
});
