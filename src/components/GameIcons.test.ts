import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  BOOSTERS,
  BUILDINGS,
  GOVS,
  NATIONAL_POLICIES,
  RANKS,
  STICKERS,
  SUBSCRIPTIONS,
  TAB_META,
  TECH_CATEGORY_META,
} from '../game/constants';
import { ALL_COSMETIC_ITEMS, COSMETIC_BUNDLES } from '../game/cosmetics';
import { DYNAMIC_EVENTS_16, RESOURCE_CATALOG_16 } from '../game/dataExpansion16';
import { STICKER_COLLECTIONS } from '../game/dataUpdate2';
import type { NotificationType, TabId } from '../game/types';
import {
  BoosterIcon,
  BuddyCoinIcon,
  BuildingIcon,
  CashCoinIcon,
  CosmeticItemIcon,
  DynamicEventIcon,
  GemDiamondIcon,
  GovTypeIcon,
  InfraIcon,
  LoaderSpinnerIcon,
  NotifIcon,
  PolicyCategoryIcon,
  PolicyIcon,
  RankEmblem,
  RarityStars,
  ResourceIcon,
  StickerArt,
  StickerCollectionIcon,
  SubIcon,
  TabIcon,
  TechCategoryIcon,
} from './GameIcons';

const EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

function renderMarkup(el: React.ReactElement): string {
  const html = renderToStaticMarkup(el);
  assert.ok(html.includes('<svg'), `Expected <svg> markup, got: ${html.slice(0, 120)}`);
  assert.equal(EMOJI_RE.test(html), false, `Unexpected raw emoji in markup: ${html}`);
  return html;
}

test('TabIcon renders unified Liquid Glass SVG with active state across all tabs', () => {
  const tabIds = Object.keys(TAB_META) as TabId[];
  assert.ok(tabIds.length >= 10);
  for (const tab of tabIds) {
    const inactive = renderMarkup(React.createElement(TabIcon, { tab, size: 18, active: false }));
    assert.ok(inactive.includes('lg-ic'), `TabIcon(${tab}) should apply lg-ic class`);

    const active = renderMarkup(React.createElement(TabIcon, { tab, size: 18, active: true }));
    assert.ok(active.includes('lg-ic--active'), `TabIcon(${tab}) active should apply lg-ic--active class`);
  }
});

test('Currency, rank, rarity, and loader icons render crisp SVG without star/emoji glyphs', () => {
  const cash = renderMarkup(React.createElement(CashCoinIcon, { size: 18, className: 'li-cash-surge' }));
  assert.ok(cash.includes('li-cash-surge'));

  const gem = renderMarkup(React.createElement(GemDiamondIcon, { size: 18, className: 'li-gem-gleam' }));
  assert.ok(gem.includes('li-gem-gleam'));

  const buddy = renderMarkup(React.createElement(BuddyCoinIcon, { size: 18, className: 'li-buddy-gleam' }));
  assert.ok(buddy.includes('li-buddy-gleam'));

  const spinner = renderMarkup(React.createElement(LoaderSpinnerIcon, { size: 16 }));
  assert.ok(spinner.includes('li-spin'));

  for (const stars of [1, 2, 3]) {
    const rarityHtml = renderMarkup(React.createElement(RarityStars, { filled: stars, size: 12 }));
    assert.equal(rarityHtml.includes('★'), false);
    assert.equal(rarityHtml.includes('☆'), false);
  }

  for (const r of RANKS.slice(1)) {
    renderMarkup(React.createElement(RankEmblem, { rank: r.id, size: 28 }));
  }
});

test('Domain catalogs (buildings, tech, resources, events, policies, boosters, stickers, cosmetics) render unified SVGs', () => {
  for (const b of BUILDINGS) {
    renderMarkup(React.createElement(BuildingIcon, { id: b.id, size: 22, active: true }));
  }

  for (const tc of TECH_CATEGORY_META) {
    renderMarkup(React.createElement(TechCategoryIcon, { category: tc.id, size: 15, color: tc.color }));
  }

  for (const col of STICKER_COLLECTIONS) {
    renderMarkup(React.createElement(StickerCollectionIcon, { collectionId: col.id, size: 15 }));
  }

  for (const res of RESOURCE_CATALOG_16) {
    renderMarkup(React.createElement(ResourceIcon, { id: res.id, size: 14 }));
  }

  for (const ev of DYNAMIC_EVENTS_16) {
    renderMarkup(React.createElement(DynamicEventIcon, { id: ev.id, category: ev.category, size: 18 }));
  }

  for (const booster of BOOSTERS) {
    renderMarkup(React.createElement(BoosterIcon, { id: booster.id, size: 22 }));
  }

  for (const polCat of NATIONAL_POLICIES) {
    renderMarkup(React.createElement(PolicyCategoryIcon, { id: polCat.id, size: 18 }));
  }

  for (const gov of GOVS) {
    renderMarkup(React.createElement(GovTypeIcon, { id: gov.id, size: 18 }));
  }

  for (const sub of SUBSCRIPTIONS) {
    renderMarkup(React.createElement(SubIcon, { tier: sub.id, size: 22 }));
  }

  for (const item of ALL_COSMETIC_ITEMS) {
    renderMarkup(React.createElement(CosmeticItemIcon, { id: item.id, category: item.category, size: 16 }));
  }

  for (const bundle of COSMETIC_BUNDLES) {
    renderMarkup(React.createElement(CosmeticItemIcon, { id: bundle.id, category: 'bundle', size: 16 }));
  }

  for (const sticker of STICKERS.slice(0, 20)) {
    renderMarkup(React.createElement(StickerArt, { id: sticker.id, size: 32 }));
  }

  for (const infraId of ['parl', 'gov', 'hosp', 'sch', 'road', 'hway', 'bridge', 'spaceport', 'fusion_grid']) {
    renderMarkup(React.createElement(InfraIcon, { id: infraId, size: 22 }));
  }

  for (const polKey of ['tax', 'fuel', 'carbon', 'luxury', 'corp', 'gst', 'prop', 'duty', 'wel', 'edu', 'rd', 'green']) {
    renderMarkup(React.createElement(PolicyIcon, { k: polKey, size: 16 }));
  }

  const notifTypes: NotificationType[] = [
    'dm',
    'new_offer',
    'accepted',
    'rejected',
    'cancelled',
    'expired',
    'friend_request',
    'friend_accepted',
    'streak_maintained',
    'streak_at_risk',
    'buddy_coin_reward',
  ];
  for (const type of notifTypes) {
    renderMarkup(React.createElement(NotifIcon, { type, size: 18 }));
  }
});
