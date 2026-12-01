import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHANGELOG_ENTRIES,
  CURRENT_APP_VERSION,
  getLatestChangelogEntry,
  hasUnreadChangelog,
  resolveViewedChangelogVersion,
} from './changelog';

test('changelog defines current version and truthful non-empty sections', () => {
  const latest = getLatestChangelogEntry();
  assert.equal(latest.version, CURRENT_APP_VERSION);
  assert.equal(CURRENT_APP_VERSION, '2.6.2');
  assert.equal(latest.releaseDate, 'Dec 1, 2026');
  assert.ok(CHANGELOG_ENTRIES.length >= 1);
  assert.ok(latest.sections.length >= 1);
  const validCategories = new Set(['features', 'improvements', 'fixes', 'removed', 'notices']);
  for (const entry of CHANGELOG_ENTRIES) {
    for (const sec of entry.sections) {
      assert.ok(validCategories.has(sec.category), `Invalid category ${sec.category}`);
      assert.ok(sec.items.length > 0, `Section ${sec.title} should have items`);
    }
  }
  const combinedCopy = latest.sections
    .flatMap((s) => s.items)
    .map((i) => `${i.title} ${i.description}`)
    .join(' ')
    .toLowerCase();
  assert.match(combinedCopy, /ads\.txt/);
  assert.match(combinedCopy, /fail-closed/);
  assert.match(combinedCopy, /adsense/);
});

test('hasUnreadChangelog returns true when unviewed or older version and false once viewed', () => {
  assert.equal(hasUnreadChangelog(undefined), true);
  assert.equal(hasUnreadChangelog(''), true);
  assert.equal(hasUnreadChangelog('2.6'), true);
  assert.equal(hasUnreadChangelog(CURRENT_APP_VERSION), false);
});

test('resolveViewedChangelogVersion honors current viewed version safely', () => {
  assert.equal(resolveViewedChangelogVersion(CURRENT_APP_VERSION, 'u1'), CURRENT_APP_VERSION);
  assert.equal(resolveViewedChangelogVersion('2.6', 'u1'), '2.6');
  assert.equal(resolveViewedChangelogVersion(undefined, null), '');
});
