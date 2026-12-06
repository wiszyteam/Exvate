import React, { useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Image, Video, X, Send, RefreshCw } from 'lucide-react';
import { apiFetch, uploadMedia } from '../lib/api';
import type { CommentItem, CommunityItem, PostItem, StoryItem, UserProfile } from '../types';
import { UserAvatar } from './UserAvatar';
import { StoriesBar } from './StoriesBar';
import { PostCard } from './PostCard';

interface FeedViewProps {
  posts: PostItem[];
  stories: StoryItem[];
  communities: CommunityItem[];
  loading: boolean;
  feedFilter: 'all' | 'following' | 'bookmarked';
  activeTag: string | null;
  currentUser: UserProfile | null;
  incomingComment?: { seq: number; comment: CommentItem } | null;
  liveFeedUpdates?: boolean;
  pendingUpdatesCount?: number;
  onRefreshFeed?: () => void;
  onChangeFilter: (f: 'all' | 'following' | 'bookmarked') => void;
  onClearTag: () => void;
  onHashtagClick: (tag: string) => void;
  onRequireAuth: () => void;
  onPostCreated: (post: PostItem) => void;
  onPostUpdated: (post: PostItem) => void;
  onPostDeleted: (postId: string) => void;
  onStoryCreated: (story: StoryItem) => void;
  onStoryDeleted: (storyId: string) => void;
  onStoryViewed: (storyId: string, viewsCount: number) => void;
  onOpenProfile: (username: string) => void;
  onOpenCommunity: (communityId: string) => void;
  onReport: (target: { targetType: 'post' | 'user'; targetId: string; label: string }) => void;
  onToast: (message: string, type?: 'success' | 'error') => void;
}

export const FeedView: React.FC<FeedViewProps> = ({
  posts,
  stories,
  communities,
  loading,
  feedFilter,
  activeTag,
  currentUser,
  incomingComment,
  liveFeedUpdates = true,
  pendingUpdatesCount = 0,
  onRefreshFeed,
  onChangeFilter,
  onClearTag,
  onHashtagClick,
  onRequireAuth,
  onPostCreated,
  onPostUpdated,
  onPostDeleted,
  onStoryCreated,
  onStoryDeleted,
  onStoryViewed,
  onOpenProfile,
  onOpenCommunity,
  onReport,
  onToast,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const [content, setContent] = useState('');
  const [mediaUrl, setMediaUrl] = useState<string | null>(null);
  const [mediaType, setMediaType] = useState<'none' | 'image' | 'video'>('none');
  const [communityId, setCommunityId] = useState<string>('');
  const [uploading, setUploading] = useState(false);
  const [posting, setPosting] = useState(false);

  async function handleMediaUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    setUploading(true);
    try {
      const uploaded = await uploadMedia(file);
      setMediaUrl(uploaded.url);
      setMediaType(uploaded.mediaType);
      onToast('Media ready to post.');
    } catch (err: any) {
      onToast(err.message, 'error');
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmitPost(e: React.FormEvent) {
    e.preventDefault();
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    if (!content.trim() && !mediaUrl) return;
    setPosting(true);
    try {
      const res = await apiFetch<{ post: PostItem }>('/api/posts', {
        method: 'POST',
        body: JSON.stringify({
          content: content.trim(),
          mediaUrl,
          mediaType,
          communityId: communityId || null,
        }),
      });
      onPostCreated(res.post);
      setContent('');
      setMediaUrl(null);
      setMediaType('none');
      setCommunityId('');
      onToast('Post published.');
    } catch (err: any) {
      onToast(err.message, 'error');
    } finally {
      setPosting(false);
    }
  }

  return (
    <div className="space-y-5">
      <StoriesBar
        stories={stories}
        currentUser={currentUser}
        onRequireAuth={onRequireAuth}
        onStoryCreated={onStoryCreated}
        onStoryDeleted={onStoryDeleted}
        onStoryViewed={onStoryViewed}
        onToast={onToast}
      />

      {/* Post Composer */}
      <form onSubmit={handleSubmitPost} className="cm-card-accent rounded-2xl p-4 sm:p-5 space-y-3.5">
        <div className="flex items-start gap-3">
          <UserAvatar
            src={currentUser?.avatarUrl}
            name={currentUser?.displayName || 'Guest'}
            size="md"
          />
          <div className="flex-1 min-w-0">
            <textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              onFocus={() => {
                if (!currentUser) onRequireAuth();
              }}
              rows={3}
              maxLength={2000}
              placeholder={
                currentUser
                  ? `Share an update, photo, or #topic with ConnectMe, ${currentUser.displayName.split(' ')[0]}...`
                  : 'Sign in to publish posts, upload videos, and join communities...'
              }
              aria-label="Create a new post"
              className="w-full bg-[#08070D] border border-white/10 focus:border-[#8B5CF6] rounded-xl p-3 text-sm text-white placeholder:text-zinc-500 outline-none resize-none transition-colors"
            />
          </div>
        </div>

        {mediaUrl && (
          <div className="relative rounded-xl overflow-hidden border border-white/10 bg-black">
            <button
              type="button"
              onClick={() => {
                setMediaUrl(null);
                setMediaType('none');
              }}
              aria-label="Remove attached media"
              className="absolute top-2.5 right-2.5 z-10 min-w-[36px] min-h-[36px] rounded-full bg-black/75 text-white flex items-center justify-center hover:bg-black"
            >
              <X className="w-4 h-4" />
            </button>
            {mediaType === 'video' ? (
              <video src={mediaUrl} controls className="w-full max-h-64" />
            ) : (
              <img src={mediaUrl} alt="Upload preview" className="w-full max-h-64 object-cover" />
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-1 flex-wrap">
            <label className="min-h-[40px] px-2.5 rounded-xl inline-flex items-center gap-1.5 text-xs font-medium text-zinc-300 hover:text-white hover:bg-white/5 cursor-pointer transition-colors">
              <input type="file" accept="image/*" onChange={handleMediaUpload} className="sr-only" />
              <Image className="w-4 h-4 text-[#A78BFA]" />
              <span>Photo</span>
            </label>

            <label className="min-h-[40px] px-2.5 rounded-xl inline-flex items-center gap-1.5 text-xs font-medium text-zinc-300 hover:text-white hover:bg-white/5 cursor-pointer transition-colors">
              <input type="file" accept="video/*" onChange={handleMediaUpload} className="sr-only" />
              <Video className="w-4 h-4 text-[#A78BFA]" />
              <span>Video</span>
            </label>

            {communities.length > 0 && (
              <select
                value={communityId}
                onChange={(e) => setCommunityId(e.target.value)}
                aria-label="Target community"
                className="max-w-[140px] sm:max-w-none truncate bg-[#08070D] border border-white/10 rounded-xl px-2.5 py-2 text-xs text-zinc-300 outline-none focus:border-[#8B5CF6]"
              >
                <option value="">Public Feed</option>
                {communities.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <button
            type="submit"
            disabled={posting || uploading || (!content.trim() && !mediaUrl)}
            className="cm-glow-btn min-h-[40px] px-4 py-2 rounded-xl text-sm font-semibold text-white inline-flex items-center gap-2 disabled:opacity-45 whitespace-nowrap shrink-0 ml-auto"
          >
            <Send className="w-4 h-4" />
            <span>{uploading ? 'Uploading...' : posting ? 'Posting...' : 'Publish'}</span>
          </button>
        </div>
      </form>

      {/* Feed Filter Tabs */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#110F1A] border border-white/10">
          <button
            type="button"
            onClick={() => onChangeFilter('all')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
              feedFilter === 'all' ? 'bg-[#8B5CF6] text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            For You
          </button>
          <button
            type="button"
            onClick={() => {
              if (!currentUser) {
                onRequireAuth();
                return;
              }
              onChangeFilter('following');
            }}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
              feedFilter === 'following' ? 'bg-[#8B5CF6] text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            Following
          </button>
          <button
            type="button"
            onClick={() => {
              if (!currentUser) {
                onRequireAuth();
                return;
              }
              onChangeFilter('bookmarked');
            }}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
              feedFilter === 'bookmarked' ? 'bg-[#8B5CF6] text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            Bookmarks
          </button>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {!liveFeedUpdates && onRefreshFeed && (
            <button
              type="button"
              onClick={onRefreshFeed}
              disabled={loading}
              aria-label="Refresh feed manually"
              className={`inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-xl border transition-colors ${
                pendingUpdatesCount > 0
                  ? 'cm-accent-pill text-white'
                  : 'border-white/10 bg-[var(--cm-surface)] text-zinc-300 hover:text-white'
              }`}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>
                {pendingUpdatesCount > 0
                  ? `Refresh (${pendingUpdatesCount} new)`
                  : 'Static mode · Refresh'}
              </span>
            </button>
          )}

          {activeTag && (
            <button
              type="button"
              onClick={onClearTag}
              className="inline-flex items-center gap-1.5 text-xs text-[#A78BFA] hover:text-white bg-[#8B5CF6]/15 px-3 py-1.5 rounded-lg"
            >
              <span>Filtered by #{activeTag}</span>
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Feed List */}
      {loading ? (
        <div className="space-y-4">
          {[1, 2].map((i) => (
            <div key={i} className="cm-card rounded-2xl p-5 space-y-3 animate-pulse">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-white/10" />
                <div className="space-y-1.5 flex-1">
                  <div className="h-3.5 w-32 bg-white/10 rounded" />
                  <div className="h-3 w-20 bg-white/5 rounded" />
                </div>
              </div>
              <div className="h-4 w-full bg-white/10 rounded" />
              <div className="h-40 w-full bg-white/5 rounded-xl" />
            </div>
          ))}
        </div>
      ) : posts.length === 0 ? (
        <div className="cm-card rounded-2xl p-10 text-center space-y-2">
          <h3 className="font-display text-base font-semibold text-white">
            {activeTag ? `No posts tagged #${activeTag} yet` : 'No posts yet'}
          </h3>
          <p className="text-sm text-zinc-400">
            {activeTag
              ? `Publish a post with #${activeTag} or clear the hashtag filter.`
              : feedFilter === 'following'
                ? 'Follow creators in Explore or refresh later to see updates from people you follow.'
                : feedFilter === 'bookmarked'
                  ? 'Bookmark posts you want to revisit later.'
                  : liveFeedUpdates
                    ? 'Be the first to share a post, photo, or #topic — new posts stream in live.'
                    : 'Be the first to share a post, photo, or #topic — live feed updates are paused for static browsing.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {posts.map((post, index) => {
            const isLatest = index === 0 && pendingUpdatesCount > 0;
            return (
              <motion.div
                key={post.id}
                initial={
                  prefersReducedMotion
                    ? false
                    : isLatest
                      ? { opacity: 0, y: -18, scale: 0.985 }
                      : { opacity: 0, y: 10 }
                }
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={
                  prefersReducedMotion
                    ? { duration: 0.01 }
                    : { duration: 0.35, ease: [0.16, 1, 0.3, 1] }
                }
              >
                <PostCard
                  post={post}
                  currentUser={currentUser}
                  incomingComment={incomingComment}
                  onRequireAuth={onRequireAuth}
                  onOpenProfile={onOpenProfile}
                  onOpenCommunity={onOpenCommunity}
                  onHashtagClick={onHashtagClick}
                  onPostUpdated={onPostUpdated}
                  onPostDeleted={onPostDeleted}
                  onReport={onReport}
                  onToast={onToast}
                />
              </motion.div>
            );
          })}
        </div>
      )}
    </div>
  );
};
