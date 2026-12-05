import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyPostEngagement,
  isNewContentBroadcast,
  mergeBroadcastPost,
  mergeCommunity,
  mergeStory,
  mergeSuggestedUser,
  removeById,
  shouldApplyLiveFeedEvent,
  upsertById,
} from './realtime';
import type { CommunityItem, PostItem, StoryItem, UserProfile } from '../types';

const samplePost = (overrides: Partial<PostItem> = {}): PostItem => ({
  id: 'post_1',
  authorId: 'u_1',
  authorUsername: 'alex',
  authorDisplayName: 'Alex',
  authorAvatarUrl: '',
  communityId: null,
  communityName: null,
  communitySlug: null,
  content: 'Hello #realtime',
  mediaUrl: null,
  mediaType: 'none',
  hashtags: ['realtime'],
  likesCount: 0,
  commentsCount: 0,
  sharesCount: 0,
  isLiked: false,
  isBookmarked: false,
  isFollowingAuthor: false,
  status: 'published',
  createdAt: '2026-12-05T00:00:00.000Z',
  updatedAt: '2026-12-05T00:00:00.000Z',
  ...overrides,
});

test('upsertById is idempotent and prevents duplicate items on reconnection or echo', () => {
  const first = samplePost({ id: 'p1', content: 'First' });
  const list1 = upsertById([], first);
  const list2 = upsertById(list1, { ...first, content: 'Updated' });
  assert.equal(list2.length, 1);
  assert.equal(list2[0].content, 'Updated');
});

test('mergeBroadcastPost preserves viewer flags, filters active hashtags, and handles delete', () => {
  const existing = samplePost({ id: 'p1', isLiked: true, isBookmarked: true });
  const incomingUpdate = samplePost({ id: 'p1', content: 'Edited', isLiked: false, isBookmarked: false });

  const merged = mergeBroadcastPost([existing], incomingUpdate, 'u_viewer', 'all', null);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].content, 'Edited');
  assert.equal(merged[0].isLiked, true);
  assert.equal(merged[0].isBookmarked, true);

  const unrelatedTagPost = samplePost({ id: 'p2', hashtags: ['music'] });
  const filtered = mergeBroadcastPost(merged, unrelatedTagPost, 'u_viewer', 'all', 'realtime');
  assert.equal(filtered.length, 1);

  const afterDelete = removeById(filtered, 'p1');
  assert.equal(afterDelete.length, 0);
});

test('applyPostEngagement updates live counts without clobbering sibling posts', () => {
  const posts = [samplePost({ id: 'p1', likesCount: 1 }), samplePost({ id: 'p2', likesCount: 4 })];
  const updated = applyPostEngagement(posts, { postId: 'p1', likesCount: 2, commentsCount: 3 });
  assert.equal(updated[0].likesCount, 2);
  assert.equal(updated[0].commentsCount, 3);
  assert.equal(updated[1].likesCount, 4);
});

test('mergeSuggestedUser excludes current viewer and avoids duplicates', () => {
  const viewer = { id: 'u_me', username: 'me', displayName: 'Me' } as UserProfile;
  const peer = { id: 'u_peer', username: 'peer', displayName: 'Peer' } as UserProfile;
  const step1 = mergeSuggestedUser([], viewer, 'u_me');
  assert.equal(step1.length, 0);
  const step2 = mergeSuggestedUser(step1, peer, 'u_me');
  const step3 = mergeSuggestedUser(step2, peer, 'u_me');
  assert.equal(step3.length, 1);
});

test('mergeCommunity and mergeStory preserve viewer-local flags', () => {
  const comm = { id: 'c1', name: 'Builders', myRole: 'member', isMember: true, membersCount: 1 } as CommunityItem;
  const incomingComm = { ...comm, myRole: null, isMember: false, membersCount: 2 };
  const mergedComm = mergeCommunity([comm], incomingComm);
  assert.equal(mergedComm[0].membersCount, 2);
  assert.equal(mergedComm[0].isMember, true);

  const story = { id: 's1', viewedByMe: true, viewsCount: 1 } as StoryItem;
  const mergedStory = mergeStory([story], { ...story, viewedByMe: false, viewsCount: 2 });
  assert.equal(mergedStory[0].viewedByMe, true);
  assert.equal(mergedStory[0].viewsCount, 2);
});

test('shouldApplyLiveFeedEvent gates feed updates in static mode while keeping DMs and notifications live', () => {
  assert.equal(shouldApplyLiveFeedEvent(true, 'post:created'), true);
  assert.equal(shouldApplyLiveFeedEvent(true, 'post:engagement'), true);
  assert.equal(shouldApplyLiveFeedEvent(false, 'post:created'), false);
  assert.equal(shouldApplyLiveFeedEvent(false, 'post:engagement'), false);
  assert.equal(shouldApplyLiveFeedEvent(false, 'story:created'), false);
  assert.equal(shouldApplyLiveFeedEvent(false, 'video:created'), false);
  assert.equal(shouldApplyLiveFeedEvent(false, 'community:created'), false);
  assert.equal(shouldApplyLiveFeedEvent(false, 'user:joined'), false);

  // Direct messaging and notifications remain real-time even in static feed mode
  assert.equal(shouldApplyLiveFeedEvent(false, 'message:new'), true);
  assert.equal(shouldApplyLiveFeedEvent(false, 'message:read'), true);
  assert.equal(shouldApplyLiveFeedEvent(false, 'notification:new'), true);
  assert.equal(shouldApplyLiveFeedEvent(false, 'presence:update'), true);

  assert.equal(isNewContentBroadcast('post:created'), true);
  assert.equal(isNewContentBroadcast('post:engagement'), false);
});

