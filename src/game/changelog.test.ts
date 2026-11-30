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
  assert.ok(CHANGELOG_ENTRIES.length >= 1);
  assert.ok(latest.sections.length >= 3);
  for (const sec of latest.sections) {
    assert.ok(sec.items.length > 0, `Section ${sec.title} should have items`);
  }
});

test('hasUnreadChangelog returns true when unviewed or older version and false once viewed', () => {
  assert.equal(hasUnreadChangelog(undefined), true);
  assert.equal(hasUnreadChangelog(''), true);
  assert.equal(hasUnreadChangelog('1.6.0'), true);
  assert.equal(hasUnreadChangelog(CURRENT_APP_VERSION), false);
});

test('resolveViewedChangelogVersion honors current viewed version safely', () => {
  assert.equal(resolveViewedChangelogVersion(CURRENT_APP_VERSION, 'u1'), CURRENT_APP_VERSION);
  assert.equal(resolveViewedChangelogVersion('1.6.0', 'u1'), '1.6.0');
  assert.equal(resolveViewedChangelogVersion(undefined, null), '');
});
