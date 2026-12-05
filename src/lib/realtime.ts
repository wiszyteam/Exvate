import type {
  CommentItem,
  CommunityItem,
  PostItem,
  StoryItem,
  UserProfile,
  VideoItem,
} from '../types';

export interface PostEngagementPatch {
  postId: string;
  likesCount?: number;
  sharesCount?: number;
  commentsCount?: number;
  comment?: CommentItem;
}

export interface VideoEngagementPatch {
  videoId: string;
  likesCount?: number;
  sharesCount?: number;
  commentsCount?: number;
  comment?: CommentItem;
}

export function upsertById<T extends { id: string }>(
  items: T[],
  incoming: T,
  position: 'start' | 'end' = 'start',
): T[] {
  const idx = items.findIndex((item) => item.id === incoming.id);
  if (idx >= 0) {
    const next = [...items];
    next[idx] = incoming;
    return next;
  }
  return position === 'start' ? [incoming, ...items] : [...items, incoming];
}

export function removeById<T extends { id: string }>(items: T[], id: string): T[] {
  return items.filter((item) => item.id !== id);
}

export function mergeBroadcastPost(
  posts: PostItem[],
  incoming: PostItem,
  viewerId?: string,
  filter: 'all' | 'following' | 'bookmarked' = 'all',
  activeTag: string | null = null,
): PostItem[] {
  if (activeTag && !incoming.hashtags.includes(activeTag.toLowerCase())) {
    return posts;
  }

  const existing = posts.find((p) => p.id === incoming.id);
  if (!existing && filter === 'bookmarked') {
    return posts;
  }
  if (!existing && filter === 'following' && incoming.authorId !== viewerId) {
    return posts;
  }

  const merged: PostItem = existing
    ? {
        ...incoming,
        isLiked: existing.isLiked,
        isBookmarked: existing.isBookmarked,
        isFollowingAuthor: existing.isFollowingAuthor,
      }
    : incoming;

  return upsertById(posts, merged, 'start');
}

export function applyPostEngagement(posts: PostItem[], patch: PostEngagementPatch): PostItem[] {
  return posts.map((p) => {
    if (p.id !== patch.postId) return p;
    return {
      ...p,
      likesCount: typeof patch.likesCount === 'number' ? patch.likesCount : p.likesCount,
      sharesCount: typeof patch.sharesCount === 'number' ? patch.sharesCount : p.sharesCount,
      commentsCount: typeof patch.commentsCount === 'number' ? patch.commentsCount : p.commentsCount,
    };
  });
}

export function applyVideoEngagement(videos: VideoItem[], patch: VideoEngagementPatch): VideoItem[] {
  return videos.map((v) => {
    if (v.id !== patch.videoId) return v;
    return {
      ...v,
      likesCount: typeof patch.likesCount === 'number' ? patch.likesCount : v.likesCount,
      sharesCount: typeof patch.sharesCount === 'number' ? patch.sharesCount : v.sharesCount,
      commentsCount: typeof patch.commentsCount === 'number' ? patch.commentsCount : v.commentsCount,
    };
  });
}

export function mergeSuggestedUser(
  users: UserProfile[],
  incoming: UserProfile,
  viewerId?: string,
): UserProfile[] {
  if (!incoming.id || incoming.id === viewerId) return users;
  return upsertById(users, incoming, 'start');
}

export function mergeCommunity(
  communities: CommunityItem[],
  incoming: CommunityItem,
): CommunityItem[] {
  const existing = communities.find((c) => c.id === incoming.id);
  const merged = existing
    ? {
        ...incoming,
        myRole: existing.myRole,
        isMember: existing.isMember,
      }
    : incoming;
  return upsertById(communities, merged, 'start');
}

export function mergeStory(stories: StoryItem[], incoming: StoryItem): StoryItem[] {
  const existing = stories.find((s) => s.id === incoming.id);
  const merged = existing ? { ...incoming, viewedByMe: existing.viewedByMe } : incoming;
  return upsertById(stories, merged, 'start');
}

export type WsPostEvent =
  | { seq: number; type: 'post:created' | 'post:updated'; payload: { post: PostItem; trendingTags?: { tag: string; count: number }[] } }
  | { seq: number; type: 'post:deleted'; payload: { postId: string; trendingTags?: { tag: string; count: number }[] } }
  | { seq: number; type: 'post:engagement'; payload: PostEngagementPatch };

export type WsVideoEvent =
  | { seq: number; type: 'video:created'; payload: { video: VideoItem; trendingTags?: { tag: string; count: number }[] } }
  | { seq: number; type: 'video:deleted'; payload: { videoId: string; trendingTags?: { tag: string; count: number }[] } }
  | { seq: number; type: 'video:engagement'; payload: VideoEngagementPatch };

export type WsCommunityEvent = {
  seq: number;
  type: 'community:created' | 'community:updated';
  payload: { community: CommunityItem };
};

export type WsUserJoinedEvent = {
  seq: number;
  user: UserProfile;
};

const LIVE_FEED_GATED_EVENTS = new Set([
  'post:created',
  'post:updated',
  'post:deleted',
  'post:engagement',
  'story:created',
  'story:viewed',
  'story:deleted',
  'video:created',
  'video:deleted',
  'video:engagement',
  'community:created',
  'community:updated',
  'user:joined',
]);

export function shouldApplyLiveFeedEvent(liveFeedUpdates: boolean, eventName: string): boolean {
  if (liveFeedUpdates) return true;
  return !LIVE_FEED_GATED_EVENTS.has(eventName);
}

export function isNewContentBroadcast(eventName: string): boolean {
  return (
    eventName === 'post:created' ||
    eventName === 'story:created' ||
    eventName === 'video:created' ||
    eventName === 'community:created'
  );
}
