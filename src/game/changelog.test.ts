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
  assert.equal(CURRENT_APP_VERSION, '2.19.2');
  assert.equal(latest.releaseDate, 'Dec 14, 2026');
  assert.ok(CHANGELOG_ENTRIES.length >= 2);
  assert.ok(latest.sections.length >= 1);
  const validCategories = new Set(['features', 'improvements', 'fixes', 'removed', 'notices']);
  for (const entry of CHANGELOG_ENTRIES) {
    for (const sec of entry.sections) {
      assert.ok(validCategories.has(sec.category), `Invalid category ${sec.category}`);
      assert.ok(sec.items.length > 0, `Section ${sec.title} should have items`);
    }
  }
  const latestCopy = latest.sections
    .flatMap((s) => s.items)
    .map((i) => `${i.title} ${i.description}`)
    .join(' ')
    .toLowerCase();
  assert.match(latestCopy, /two minutes/);
  assert.match(latestCopy, /six-character code/);
  assert.match(latestCopy, /remains signed in/);
  assert.match(latestCopy, /level 20/);
  assert.match(latestCopy, /owner-access/);

  const v2191 = CHANGELOG_ENTRIES.find((e) => e.version === '2.19.1');
  assert.ok(v2191);
  const v2191Copy = v2191.sections
    .flatMap((s) => s.items)
    .map((i) => `${i.title} ${i.description}`)
    .join(' ')
    .toLowerCase();
  assert.match(v2191Copy, /timer/);
  assert.match(v2191Copy, /liquid glass/);
  assert.match(v2191Copy, /claymorphism/);
  assert.match(v2191Copy, /futuristic neon/);
  assert.match(v2191Copy, /fintech pro/);
  assert.match(v2191Copy, /aurora glass/);
  assert.match(v2191Copy, /neumorphism/);

  const v2190 = CHANGELOG_ENTRIES.find((e) => e.version === '2.19.0');
  assert.ok(v2190);
  const v2190Copy = v2190.sections
    .flatMap((s) => s.items)
    .map((i) => `${i.title} ${i.description}`)
    .join(' ')
    .toLowerCase();
  assert.match(v2190Copy, /liquid glass/);
  assert.match(v2190Copy, /claymorphism/);
  assert.match(v2190Copy, /futuristic neon/);
  assert.match(v2190Copy, /fintech pro/);
  assert.match(v2190Copy, /aurora glass/);
  assert.match(v2190Copy, /neumorphism/);
  assert.match(v2190Copy, /mobile/);

  const v2180 = CHANGELOG_ENTRIES.find((e) => e.version === '2.18.0');
  assert.ok(v2180);
  const v2180Copy = v2180.sections
    .flatMap((s) => s.items)
    .map((i) => `${i.title} ${i.description}`)
    .join(' ')
    .toLowerCase();
  assert.match(v2180Copy, /fintech pro/);
  assert.match(v2180Copy, /aurora glass/);
  assert.match(v2180Copy, /neumorphism/);
  assert.match(v2180Copy, /liquid glass/);
  assert.match(v2180Copy, /claymorphism/);
  assert.match(v2180Copy, /futuristic neon/);
  assert.match(v2180Copy, /removed minimal modern/);

  const v2170 = CHANGELOG_ENTRIES.find((e) => e.version === '2.17.0');
  assert.ok(v2170);
  const v2170Copy = v2170.sections
    .flatMap((s) => s.items)
    .map((i) => `${i.title} ${i.description}`)
    .join(' ')
    .toLowerCase();
  assert.match(v2170Copy, /liquid glass/);
  assert.match(v2170Copy, /claymorphism/);
  assert.match(v2170Copy, /futuristic neon/);
  assert.match(v2170Copy, /minimal modern/);
  assert.match(v2170Copy, /2 hours & 3 days/);

  const v2160 = CHANGELOG_ENTRIES.find((e) => e.version === '2.16.0');
  assert.ok(v2160);
  const v2160Copy = v2160.sections
    .flatMap((s) => s.items)
    .map((i) => `${i.title} ${i.description}`)
    .join(' ')
    .toLowerCase();
  assert.match(v2160Copy, /mandatory update/);
  assert.match(v2160Copy, /per-player essential synchronization/);
  assert.match(v2160Copy, /background/);
  assert.match(v2160Copy, /retry/);

  const v2152 = CHANGELOG_ENTRIES.find((e) => e.version === '2.15.2');
  assert.ok(v2152);
  const v2152Copy = v2152.sections
    .flatMap((s) => s.items)
    .map((i) => `${i.title} ${i.description}`)
    .join(' ');
  assert.match(v2152Copy.toLowerCase(), /canonical reward identity/);
  assert.match(v2152Copy.toLowerCase(), /permanent claim history/);
  assert.match(v2152Copy.toLowerCase(), /zero resets/);

  const v2151 = CHANGELOG_ENTRIES.find((e) => e.version === '2.15.1');
  assert.ok(v2151);
  const v2151Copy = v2151.sections
    .flatMap((s) => s.items)
    .map((i) => `${i.title} ${i.description}`)
    .join(' ');
  assert.match(
    v2151Copy,
    /Public profiles now display Buddy Coins, with improved economy monitoring\./,
  );
  assert.match(v2151Copy.toLowerCase(), /transaction/);
  assert.match(v2151Copy.toLowerCase(), /leaderboard/);

  const v2150 = CHANGELOG_ENTRIES.find((e) => e.version === '2.15.0');
  assert.ok(v2150);
  const v2150Copy = v2150.sections
    .flatMap((s) => s.items)
    .map((i) => `${i.title} ${i.description}`)
    .join(' ')
    .toLowerCase();
  assert.match(v2150Copy, /bonus pts/);
  assert.match(v2150Copy, /1,600/);
  assert.match(v2150Copy, /10,000/);
  assert.match(v2150Copy, /50,000/);
  assert.match(v2150Copy, /preserved/);

  const v2142 = CHANGELOG_ENTRIES.find((e) => e.version === '2.14.2');
  assert.ok(v2142);
  const v2142Copy = v2142.sections
    .flatMap((s) => s.items)
    .map((i) => `${i.title} ${i.description}`)
    .join(' ')
    .toLowerCase();
  assert.match(v2142Copy, /firebase admin/);
  assert.match(v2142Copy, /pakora-tab/);
  assert.match(v2142Copy, /sync-session-tick/);
  assert.match(v2142Copy, /403/);

  const v2141 = CHANGELOG_ENTRIES.find((e) => e.version === '2.14.1');
  assert.ok(v2141);
  const v2141Copy = v2141.sections
    .flatMap((s) => s.items)
    .map((i) => `${i.title} ${i.description}`)
    .join(' ')
    .toLowerCase();
  assert.match(v2141Copy, /firebase admin/);
  assert.match(v2141Copy, /admin_not_configured/);
  assert.match(v2141Copy, /sync-session-tick/);
  assert.match(v2141Copy, /winter event/);

  const v2140 = CHANGELOG_ENTRIES.find((e) => e.version === '2.14.0');
  assert.ok(v2140);
  const v2140Copy = v2140.sections
    .flatMap((s) => s.items)
    .map((i) => `${i.title} ${i.description}`)
    .join(' ')
    .toLowerCase();
  assert.match(v2140Copy, /10 buddy coins/);
  assert.match(v2140Copy, /150 diamonds/);
  assert.match(v2140Copy, /500,000 sovereign coins/);
  assert.match(v2140Copy, /firebase admin/);
  assert.match(v2140Copy, /automatically registers/);
  assert.match(v2140Copy, /automatic buddy coin week leaderboard entry/);

  const v2130 = CHANGELOG_ENTRIES.find((e) => e.version === '2.13.0');
  assert.ok(v2130);
  const v2130Copy = v2130.sections
    .flatMap((s) => s.items)
    .map((i) => `${i.title} ${i.description}`)
    .join(' ')
    .toLowerCase();
  assert.match(v2130Copy, /50,000/);
  assert.match(v2130Copy, /10 distinct 3d crates/);
  assert.match(v2130Copy, /ultimate plan/);
  assert.match(v2130Copy, /adaptive/);

  const v2120 = CHANGELOG_ENTRIES.find((e) => e.version === '2.12.0');
  assert.ok(v2120);
  const v2120Copy = v2120.sections
    .flatMap((s) => s.items)
    .map((i) => `${i.title} ${i.description}`)
    .join(' ')
    .toLowerCase();
  assert.match(v2120Copy, /50 diamonds/);
  assert.match(v2120Copy, /5 buddy coins/);
  assert.match(v2120Copy, /30 verified ads/);
  assert.match(v2120Copy, /daily/i);

  const v2110 = CHANGELOG_ENTRIES.find((e) => e.version === '2.11.0');
  assert.ok(v2110);
  const v2110Copy = v2110.sections
    .flatMap((s) => s.items)
    .map((i) => `${i.title} ${i.description}`)
    .join(' ')
    .toLowerCase();
  assert.match(v2110Copy, /winter festival/);
  assert.match(v2110Copy, /10 buddy coins/);
  assert.match(v2110Copy, /frozen castle/);

  const v2102 = CHANGELOG_ENTRIES.find((e) => e.version === '2.10.2');
  assert.ok(v2102);
  const v2102Copy = v2102.sections
    .flatMap((s) => s.items)
    .map((i) => `${i.title} ${i.description}`)
    .join(' ')
    .toLowerCase();
  assert.match(v2102Copy, /recovery/);
  assert.match(v2102Copy, /slowdown/);
  assert.match(v2102Copy, /live citizens/);

  const v2101 = CHANGELOG_ENTRIES.find((e) => e.version === '2.10.1');
  assert.ok(v2101);
  const v2101Copy = v2101.sections
    .flatMap((s) => s.items)
    .map((i) => `${i.title} ${i.description}`)
    .join(' ')
    .toLowerCase();
  assert.match(v2101Copy, /txid/);
  assert.match(v2101Copy, /lastbuddyclaimday/);
  assert.match(v2101Copy, /avatars/);

  const v2100 = CHANGELOG_ENTRIES.find((e) => e.version === '2.10.0');
  assert.ok(v2100);
  const v2100Copy = v2100.sections
    .flatMap((s) => s.items)
    .map((i) => `${i.title} ${i.description}`)
    .join(' ')
    .toLowerCase();
  assert.match(v2100Copy, /inflation/);
  assert.match(v2100Copy, /deflation/);
  assert.match(v2100Copy, /value-added gdp/);

  const v291 = CHANGELOG_ENTRIES.find((e) => e.version === '2.9.1');
  assert.ok(v291);
  const v291Copy = v291.sections
    .flatMap((s) => s.items)
    .map((i) => `${i.title} ${i.description}`)
    .join(' ')
    .toLowerCase();
  assert.match(v291Copy, /vercel\.json/);
  assert.match(v291Copy, /api\/ads\/\*\.ts/);

  const v290 = CHANGELOG_ENTRIES.find((e) => e.version === '2.9.0');
  assert.ok(v290);
  const v290Copy = v290.sections
    .flatMap((s) => s.items)
    .map((i) => `${i.title} ${i.description}`)
    .join(' ')
    .toLowerCase();
  assert.match(v290Copy, /citizen/);
  assert.match(v290Copy, /20%/);
  assert.match(v290Copy, /30-minute/);
  assert.match(v290Copy, /inactivity/);

  const v281 = CHANGELOG_ENTRIES.find((e) => e.version === '2.8.1');
  assert.ok(v281);
  const v281Copy = v281.sections
    .flatMap((s) => s.items)
    .map((i) => `${i.title} ${i.description}`)
    .join(' ')
    .toLowerCase();
  assert.match(v281Copy, /request spikes|deduplication/);
  assert.match(v281Copy, /401\/403/);
  assert.match(v281Copy, /firebase admin sdk/);

  const v280 = CHANGELOG_ENTRIES.find((e) => e.version === '2.8.0');
  assert.ok(v280);
  const v280Copy = v280.sections
    .flatMap((s) => s.items)
    .map((i) => `${i.title} ${i.description}`)
    .join(' ')
    .toLowerCase();
  assert.match(v280Copy, /cety ai promotional videos/);
  assert.match(v280Copy, /5-video|5 verified videos|5\/day/);
  assert.match(v280Copy, /adsense/);

  const v270 = CHANGELOG_ENTRIES.find((e) => e.version === '2.7.0');
  assert.ok(v270);
  const v270Copy = v270.sections
    .flatMap((s) => s.items)
    .map((i) => `${i.title} ${i.description}`)
    .join(' ')
    .toLowerCase();
  assert.match(v270Copy, /low-poly/);
  assert.match(v270Copy, /5-stage|5 stages/);
  assert.match(v270Copy, /227/);

  const v266 = CHANGELOG_ENTRIES.find((e) => e.version === '2.6.6');
  assert.ok(v266);
  const v266Copy = v266.sections
    .flatMap((s) => s.items)
    .map((i) => `${i.title} ${i.description}`)
    .join(' ')
    .toLowerCase();
  assert.match(v266Copy, /cety ai promotional videos/);
  assert.match(v266Copy, /50/);
  assert.match(v266Copy, /asia\/karachi/);

  const v265 = CHANGELOG_ENTRIES.find((e) => e.version === '2.6.5');
  assert.ok(v265);
  const v265Copy = v265.sections
    .flatMap((s) => s.items)
    .map((i) => `${i.title} ${i.description}`)
    .join(' ')
    .toLowerCase();
  assert.match(v265Copy, /avatarver/);
  assert.match(v265Copy, /\/avatars\/\{uid\}/);
  assert.match(v265Copy, /permission-denied/);

  const v264 = CHANGELOG_ENTRIES.find((e) => e.version === '2.6.4');
  assert.ok(v264);
  const v264Copy = v264.sections
    .flatMap((s) => s.items)
    .map((i) => `${i.title} ${i.description}`)
    .join(' ')
    .toLowerCase();
  assert.match(v264Copy, /offline earnings/);
  assert.match(v264Copy, /real gdp/);
  assert.match(v264Copy, /medium/);

  const v262 = CHANGELOG_ENTRIES.find((e) => e.version === '2.6.2');
  assert.ok(v262);
  const v262Copy = v262.sections
    .flatMap((s) => s.items)
    .map((i) => `${i.title} ${i.description}`)
    .join(' ')
    .toLowerCase();
  assert.match(v262Copy, /ads\.txt/);
  assert.match(v262Copy, /fail-closed/);
  assert.match(v262Copy, /adsense/);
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
