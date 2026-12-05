import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_USER_PREFERENCES,
  sanitizeUserPreferences,
  shouldDeliverNotification,
} from './preferences';

test('sanitizeUserPreferences preserves valid personalization options and rejects invalid values', () => {
  const valid = sanitizeUserPreferences({
    colorMode: 'light',
    accentTheme: 'magenta',
    surfaceTheme: 'oled',
    feedDensity: 'compact',
    defaultFeed: 'following',
    textScale: 'large',
    autoplayVideos: false,
    liveFeedUpdates: false,
    reducedMotion: true,
    showOnlineStatus: false,
    mentionPermission: 'followers',
    language: 'es',
    notifications: {
      likes: false,
      comments: true,
      follows: false,
      messages: true,
      communityInvites: false,
      mentions: true,
    },
  });

  assert.equal(valid.colorMode, 'light');
  assert.equal(valid.accentTheme, 'magenta');
  assert.equal(valid.surfaceTheme, 'oled');
  assert.equal(valid.feedDensity, 'compact');
  assert.equal(valid.defaultFeed, 'following');
  assert.equal(valid.textScale, 'large');
  assert.equal(valid.autoplayVideos, false);
  assert.equal(valid.liveFeedUpdates, false);
  assert.equal(valid.reducedMotion, true);
  assert.equal(valid.showOnlineStatus, false);
  assert.equal(valid.mentionPermission, 'followers');
  assert.equal(valid.language, 'es');
  assert.equal(valid.notifications.likes, false);
  assert.equal(valid.notifications.follows, false);

  const fallback = sanitizeUserPreferences({
    colorMode: 'sepia-invalid',
    accentTheme: 'neon-garbage',
    surfaceTheme: 'invalid',
    language: 'xx',
  });
  assert.deepEqual(fallback, DEFAULT_USER_PREFERENCES);
});

test('shouldDeliverNotification respects user notification preferences', () => {
  const prefs = sanitizeUserPreferences({
    notifications: {
      likes: false,
      comments: true,
      follows: false,
      messages: true,
      communityInvites: false,
      mentions: false,
    },
  });

  assert.equal(shouldDeliverNotification(prefs, 'like'), false);
  assert.equal(shouldDeliverNotification(prefs, 'comment'), true);
  assert.equal(shouldDeliverNotification(prefs, 'reply'), true);
  assert.equal(shouldDeliverNotification(prefs, 'follow'), false);
  assert.equal(shouldDeliverNotification(prefs, 'message'), true);
  assert.equal(shouldDeliverNotification(prefs, 'community_invite'), false);
  assert.equal(shouldDeliverNotification(prefs, 'mention'), false);
});
