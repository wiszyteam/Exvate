import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractHashtags,
  extractMentions,
  slugifyCommunityName,
  isStoryExpired,
  canSendDirectMessage,
  sanitizeMediaUrl,
  validateUsername,
  formatCompactCount,
  formatRelativeTime,
} from './domainRules';

test('extractHashtags deduplicates, lowercases, and caps at 10', () => {
  const tags = extractHashtags('Hello #Design #design #Code2026 #AI');
  assert.deepEqual(tags, ['design', 'code2026', 'ai']);
});

test('extractMentions parses handles cleanly', () => {
  assert.deepEqual(extractMentions('Collab with @maya.lin and @Kieran!'), ['maya.lin', 'kieran']);
});

test('slugifyCommunityName produces clean URL slugs', () => {
  assert.equal(slugifyCommunityName('Dark UI & Motion Studio!'), 'dark-ui-motion-studio');
});

test('isStoryExpired accurately checks 24h cutoff', () => {
  const now = Date.parse('2026-12-04T12:00:00Z');
  assert.equal(isStoryExpired('2026-12-04T11:59:59Z', now), true);
  assert.equal(isStoryExpired('2026-12-04T12:00:01Z', now), false);
});

test('canSendDirectMessage enforces privacy and block rules', () => {
  const target = { id: 'u2', messagePermission: 'followers' as const, status: 'active' };
  assert.equal(canSendDirectMessage('u1', target, false, false).allowed, false);
  assert.equal(canSendDirectMessage('u1', target, true, false).allowed, true);
  assert.equal(canSendDirectMessage('u1', target, true, true).allowed, false);
  assert.equal(
    canSendDirectMessage('u1', { id: 'u2', messagePermission: 'nobody', status: 'active' }, true, false).allowed,
    false,
  );
});

test('sanitizeMediaUrl blocks javascript: and data: XSS URLs while permitting local uploads and https', () => {
  assert.equal(sanitizeMediaUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeMediaUrl('data:text/html,<script>'), null);
  assert.equal(sanitizeMediaUrl('/uploads/pic.jpg'), '/uploads/pic.jpg');
  assert.equal(sanitizeMediaUrl('https://cdn.example.com/v.mp4'), 'https://cdn.example.com/v.mp4');
});

test('validateUsername and formatting helpers work reliably', () => {
  assert.equal(validateUsername('maya_lin.26'), true);
  assert.equal(validateUsername('a'), false);
  assert.equal(formatCompactCount(1450), '1.5K');
  const now = Date.parse('2026-12-04T12:05:00Z');
  assert.equal(formatRelativeTime('2026-12-04T12:00:00Z', now), '5m');
});
