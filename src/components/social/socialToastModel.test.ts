import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DM_TOAST_DURATION_MS,
  getSocialToastDurationMs,
  mergeSocialToastNotifications,
  SOCIAL_TOAST_DURATION_MS,
  shouldSuppressIncomingDmToast,
} from './socialToastModel';
import type { SocialToastNotification } from '../../game/types';

function makeDm(id: string, fromUid: string, preview: string, ms = 1000): SocialToastNotification {
  return {
    id,
    type: 'dm',
    title: `Sender ${fromUid}`,
    preview,
    fromUid,
    fromName: `Sender ${fromUid}`,
    ms,
  };
}

test('shouldSuppressIncomingDmToast suppresses only when viewing that sender active DM thread', () => {
  assert.equal(
    shouldSuppressIncomingDmToast({
      type: 'dm',
      fromUid: 'u2',
      activeTab: 'rivals',
      playersSubTab: 'dm',
      activeDmRecipientUid: 'u2',
    }),
    true,
  );
  // Not suppressed when user switched away to Home or Friends tab
  assert.equal(
    shouldSuppressIncomingDmToast({
      type: 'dm',
      fromUid: 'u2',
      activeTab: 'home',
      playersSubTab: 'dm',
      activeDmRecipientUid: 'u2',
    }),
    false,
  );
  assert.equal(
    shouldSuppressIncomingDmToast({
      type: 'dm',
      fromUid: 'u2',
      activeTab: 'rivals',
      playersSubTab: 'friends',
      activeDmRecipientUid: 'u2',
    }),
    false,
  );
  // Not suppressed for a different sender or non-DM notification
  assert.equal(
    shouldSuppressIncomingDmToast({
      type: 'dm',
      fromUid: 'u3',
      activeTab: 'rivals',
      playersSubTab: 'dm',
      activeDmRecipientUid: 'u2',
    }),
    false,
  );
  assert.equal(
    shouldSuppressIncomingDmToast({
      type: 'friend_request',
      fromUid: 'u2',
      activeTab: 'rivals',
      playersSubTab: 'dm',
      activeDmRecipientUid: 'u2',
    }),
    false,
  );
});

test('mergeSocialToastNotifications groups repeated DMs from same sender without blocking non-DM toasts', () => {
  const first = makeDm('n1', 'peerA', 'Hello!', 1000);
  const req: SocialToastNotification = {
    id: 'fr1',
    type: 'friend_request',
    title: 'Friend Request',
    preview: 'New friend request from Nova',
    fromUid: 'peerC',
    fromName: 'Nova',
    ms: 1100,
  };
  const step1 = mergeSocialToastNotifications([], [first, req]);
  assert.equal(step1.length, 2);
  assert.equal(step1[0].count, 1);

  const second = makeDm('n2', 'peerA', 'Are you online?', 2000);
  const step2 = mergeSocialToastNotifications(step1, [second]);
  const dmToast = step2.find((t) => t.type === 'dm' && t.fromUid === 'peerA');
  const reqToast = step2.find((t) => t.id === 'fr1');
  assert.ok(dmToast);
  assert.ok(reqToast);
  assert.equal(dmToast.id, 'n2');
  assert.equal(dmToast.preview, 'Are you online?');
  assert.equal(dmToast.count, 2);
});

test('DM toast duration is 5000ms and general social toast is 7000ms', () => {
  assert.equal(getSocialToastDurationMs('dm'), DM_TOAST_DURATION_MS);
  assert.equal(DM_TOAST_DURATION_MS, 5000);
  assert.equal(getSocialToastDurationMs('friend_accepted'), SOCIAL_TOAST_DURATION_MS);
});
