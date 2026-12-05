import type { UserPreferences } from './lib/preferences';

export type MessagePermission = 'everyone' | 'followers' | 'nobody';

export interface UserProfile {
  id: string;
  username: string;
  displayName: string;
  bio: string;
  location: string;
  avatarUrl: string;
  coverUrl: string;
  isPrivate: boolean;
  messagePermission: MessagePermission;
  followersCount: number;
  followingCount: number;
  role: 'user' | 'admin';
  status: 'active' | 'suspended' | 'banned';
  emailVerified: boolean;
  phoneVerified: boolean;
  isFollowing?: boolean;
  isBlocked?: boolean;
  online?: boolean;
  createdAt: string;
  email?: string | null;
  phone?: string | null;
  preferences?: UserPreferences;
}

export interface PostItem {
  id: string;
  authorId: string;
  authorUsername: string;
  authorDisplayName: string;
  authorAvatarUrl: string;
  communityId: string | null;
  communityName: string | null;
  communitySlug: string | null;
  content: string;
  mediaUrl: string | null;
  mediaType: 'none' | 'image' | 'video';
  hashtags: string[];
  likesCount: number;
  commentsCount: number;
  sharesCount: number;
  isLiked: boolean;
  isBookmarked: boolean;
  isFollowingAuthor: boolean;
  status: 'published' | 'hidden' | 'removed';
  createdAt: string;
  updatedAt: string;
}

export interface CommentItem {
  id: string;
  targetId: string;
  authorId: string;
  authorUsername: string;
  authorDisplayName: string;
  authorAvatarUrl: string;
  parentId: string | null;
  content: string;
  createdAt: string;
}

export interface VideoItem {
  id: string;
  authorId: string;
  authorUsername: string;
  authorDisplayName: string;
  authorAvatarUrl: string;
  title: string;
  description: string;
  videoUrl: string;
  hashtags: string[];
  likesCount: number;
  commentsCount: number;
  sharesCount: number;
  isLiked: boolean;
  isFollowingAuthor: boolean;
  createdAt: string;
}

export interface StoryItem {
  id: string;
  authorId: string;
  authorUsername: string;
  authorDisplayName: string;
  authorAvatarUrl: string;
  mediaUrl: string;
  mediaType: 'image' | 'video';
  caption: string;
  viewsCount: number;
  viewedByMe: boolean;
  expiresAt: string;
  createdAt: string;
}

export interface StoryViewer {
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  viewedAt: string;
}

export interface ConversationSummary {
  id: string;
  peer: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string;
    online: boolean;
  };
  lastMessage: {
    text: string;
    createdAt: string;
    senderId: string;
  } | null;
  unreadCount: number;
  updatedAt: string;
}

export interface MessageItem {
  id: string;
  conversationId: string;
  senderId: string;
  senderUsername: string;
  senderDisplayName: string;
  senderAvatarUrl: string;
  text: string;
  attachmentUrl: string | null;
  attachmentType: 'none' | 'image' | 'video';
  readAt: string | null;
  createdAt: string;
}

export interface NotificationItem {
  id: string;
  recipientId: string;
  actorId: string;
  actorUsername: string;
  actorDisplayName: string;
  actorAvatarUrl: string;
  type: 'follow' | 'like' | 'comment' | 'reply' | 'message' | 'community_invite' | 'mention';
  entityType: string | null;
  entityId: string | null;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export interface CommunityItem {
  id: string;
  name: string;
  slug: string;
  description: string;
  rules: string;
  coverUrl: string;
  ownerId: string;
  membersCount: number;
  postsCount?: number;
  myRole: 'owner' | 'moderator' | 'member' | null;
  isMember: boolean;
  createdAt: string;
}

export interface CommunityMember {
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  role: 'owner' | 'moderator' | 'member';
  joinedAt: string;
}

export interface ExploreData {
  trendingTags: { tag: string; count: number }[];
  users: UserProfile[];
  posts: PostItem[];
  videos: VideoItem[];
  communities: CommunityItem[];
}

export interface AdminOverview {
  stats: {
    totalUsers: number;
    totalPosts: number;
    totalVideos: number;
    totalCommunities: number;
    openReports: number;
    totalMessages: number;
  };
  users: {
    id: string;
    email: string | null;
    phone: string | null;
    role: string;
    status: 'active' | 'suspended' | 'banned';
    email_verified: number;
    created_at: string;
    username: string;
    display_name: string;
    avatar_url: string;
  }[];
  posts: {
    id: string;
    author_id: string;
    content: string;
    media_type: string;
    status: 'published' | 'hidden' | 'removed';
    created_at: string;
    author_username: string;
    author_display_name: string;
  }[];
  videos: {
    id: string;
    author_id: string;
    title: string;
    status: 'published' | 'removed';
    created_at: string;
    author_username: string;
    author_display_name: string;
  }[];
  communities: {
    id: string;
    name: string;
    slug: string;
    status: 'active' | 'archived';
    created_at: string;
    owner_username: string;
    members_count: number;
  }[];
  reports: {
    id: string;
    reporter_id: string;
    target_type: string;
    target_id: string;
    reason: string;
    status: 'open' | 'resolved' | 'dismissed';
    created_at: string;
    reporter_username: string;
    reporter_display_name: string;
  }[];
  moderationActions: {
    id: string;
    admin_id: string;
    admin_username: string;
    target_type: string;
    target_id: string;
    action: string;
    notes: string;
    created_at: string;
  }[];
}

export type AppTab =
  | 'home'
  | 'explore'
  | 'videos'
  | 'messages'
  | 'communities'
  | 'notifications'
  | 'profile'
  | 'menu'
  | 'admin';
