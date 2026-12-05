import React, { useEffect, useState } from 'react';
import { Search, Hash, Film, Users, UserPlus, UserCheck } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatCompactCount } from '../lib/domainRules';
import {
  applyPostEngagement,
  mergeBroadcastPost,
  mergeCommunity,
  mergeSuggestedUser,
  removeById,
  upsertById,
  type WsCommunityEvent,
  type WsPostEvent,
  type WsUserJoinedEvent,
  type WsVideoEvent,
} from '../lib/realtime';
import type { CommentItem, ExploreData, UserProfile } from '../types';
import { UserAvatar } from './UserAvatar';
import { PostCard } from './PostCard';

interface ExploreViewProps {
  initialQuery?: string;
  currentUser: UserProfile | null;
  wsPostEvent?: WsPostEvent | null;
  wsVideoEvent?: WsVideoEvent | null;
  wsCommunityEvent?: WsCommunityEvent | null;
  wsUserJoinedEvent?: WsUserJoinedEvent | null;
  onRequireAuth: () => void;
  onOpenProfile: (username: string) => void;
  onOpenCommunity: (communityId: string) => void;
  onOpenVideos: () => void;
  onHashtagClick: (tag: string) => void;
  onReport: (target: { targetType: 'post' | 'user'; targetId: string; label: string }) => void;
  onToast: (message: string, type?: 'success' | 'error') => void;
}

export const ExploreView: React.FC<ExploreViewProps> = ({
  initialQuery = '',
  currentUser,
  wsPostEvent,
  wsVideoEvent,
  wsCommunityEvent,
  wsUserJoinedEvent,
  onRequireAuth,
  onOpenProfile,
  onOpenCommunity,
  onOpenVideos,
  onHashtagClick,
  onReport,
  onToast,
}) => {
  const [query, setQuery] = useState(initialQuery);
  const [section, setSection] = useState<'all' | 'people' | 'posts' | 'videos' | 'communities'>('all');
  const [data, setData] = useState<ExploreData | null>(null);
  const [loading, setLoading] = useState(true);
  const [incomingComment, setIncomingComment] = useState<{
    seq: number;
    comment: CommentItem;
  } | null>(null);

  useEffect(() => {
    setQuery(initialQuery);
  }, [initialQuery]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setLoading(true);
      apiFetch<ExploreData>(`/api/explore?q=${encodeURIComponent(query)}`)
        .then((res) => setData(res))
        .catch((err) => onToast(err.message, 'error'))
        .finally(() => setLoading(false));
    }, 180);
    return () => clearTimeout(timer);
  }, [query, currentUser?.id]);

  useEffect(() => {
    if (!wsPostEvent || query.trim()) return;
    if (wsPostEvent.type === 'post:created' || wsPostEvent.type === 'post:updated') {
      const { post, trendingTags } = wsPostEvent.payload;
      setData((prev) =>
        prev
          ? {
              ...prev,
              posts: mergeBroadcastPost(prev.posts, post, currentUser?.id, 'all', null),
              trendingTags: trendingTags ?? prev.trendingTags,
            }
          : prev,
      );
    } else if (wsPostEvent.type === 'post:deleted') {
      const { postId, trendingTags } = wsPostEvent.payload;
      setData((prev) =>
        prev
          ? {
              ...prev,
              posts: removeById(prev.posts, postId),
              trendingTags: trendingTags ?? prev.trendingTags,
            }
          : prev,
      );
    } else if (wsPostEvent.type === 'post:engagement') {
      const patch = wsPostEvent.payload;
      setData((prev) =>
        prev ? { ...prev, posts: applyPostEngagement(prev.posts, patch) } : prev,
      );
      if (patch.comment) {
        setIncomingComment({ seq: wsPostEvent.seq, comment: patch.comment });
      }
    }
  }, [wsPostEvent?.seq, query, currentUser?.id]);

  useEffect(() => {
    if (!wsVideoEvent || query.trim()) return;
    if (wsVideoEvent.type === 'video:created') {
      const { video, trendingTags } = wsVideoEvent.payload;
      setData((prev) =>
        prev
          ? {
              ...prev,
              videos: upsertById(prev.videos, video, 'start'),
              trendingTags: trendingTags ?? prev.trendingTags,
            }
          : prev,
      );
    } else if (wsVideoEvent.type === 'video:deleted') {
      const { videoId, trendingTags } = wsVideoEvent.payload;
      setData((prev) =>
        prev
          ? {
              ...prev,
              videos: removeById(prev.videos, videoId),
              trendingTags: trendingTags ?? prev.trendingTags,
            }
          : prev,
      );
    }
  }, [wsVideoEvent?.seq, query]);

  useEffect(() => {
    if (!wsCommunityEvent || query.trim()) return;
    setData((prev) =>
      prev
        ? { ...prev, communities: mergeCommunity(prev.communities, wsCommunityEvent.payload.community) }
        : prev,
    );
  }, [wsCommunityEvent?.seq, query]);

  useEffect(() => {
    if (!wsUserJoinedEvent || query.trim()) return;
    setData((prev) =>
      prev
        ? { ...prev, users: mergeSuggestedUser(prev.users, wsUserJoinedEvent.user, currentUser?.id) }
        : prev,
    );
  }, [wsUserJoinedEvent?.seq, query, currentUser?.id]);

  async function handleFollowToggle(user: UserProfile) {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      const res = await apiFetch<{ following: boolean }>(`/api/users/${user.id}/follow`, {
        method: 'POST',
      });
      setData((prev) =>
        prev
          ? {
              ...prev,
              users: prev.users.map((u) =>
                u.id === user.id
                  ? {
                      ...u,
                      isFollowing: res.following,
                      followersCount: u.followersCount + (res.following ? 1 : -1),
                    }
                  : u,
              ),
            }
          : prev,
      );
      onToast(res.following ? `Following @${user.username}` : `Unfollowed @${user.username}`);
    } catch (err: any) {
      onToast(err.message, 'error');
    }
  }

  return (
    <div className="space-y-5">
      {/* Global Search Header */}
      <div className="cm-card-accent rounded-2xl p-5 space-y-4">
        <div>
          <h1 className="font-display text-xl font-bold text-white">Explore & Discover</h1>
          <p className="text-sm text-zinc-400 mt-0.5">
            Search users, posts, #hashtags, trending videos, and communities across ConnectMe.
          </p>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-zinc-400 absolute left-4 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search @users, posts, #hashtags, communities..."
            aria-label="Global search"
            className="w-full bg-[#08070D] border border-white/15 focus:border-[#8B5CF6] rounded-xl pl-11 pr-4 py-3 text-sm text-white outline-none"
          />
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-[#08070D] border border-white/10 overflow-x-auto">
          {(['all', 'people', 'posts', 'videos', 'communities'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setSection(tab)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium capitalize whitespace-nowrap transition-colors ${
                section === tab ? 'bg-[#8B5CF6] text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {loading || !data ? (
        <div className="cm-card rounded-2xl p-10 text-center text-sm text-zinc-400">
          Searching ConnectMe...
        </div>
      ) : (
        <div className="space-y-5">
          {/* Trending Hashtags */}
          {(section === 'all' || section === 'posts') && data.trendingTags.length > 0 && (
            <section className="cm-card rounded-2xl p-5 space-y-3">
              <h2 className="font-display text-sm font-bold text-white flex items-center gap-2">
                <Hash className="w-4 h-4 text-[#A78BFA]" />
                <span>Trending Topics</span>
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {data.trendingTags.map((t) => (
                  <button
                    key={t.tag}
                    type="button"
                    onClick={() => onHashtagClick(t.tag)}
                    className="p-3 rounded-xl bg-[#08070D] border border-white/[0.07] hover:border-[#8B5CF6]/50 text-left transition-colors"
                  >
                    <p className="text-sm font-semibold text-[#A78BFA] truncate">#{t.tag}</p>
                    <p className="text-xs text-zinc-500 font-mono-num mt-0.5">
                      {t.count === 1 ? '1 post' : `${t.count} posts`}
                    </p>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* People / Suggested Accounts */}
          {(section === 'all' || section === 'people') && (
            <section className="cm-card rounded-2xl p-5 space-y-3">
              <h2 className="font-display text-sm font-bold text-white">Accounts</h2>
              {data.users.length === 0 ? (
                <p className="text-xs text-zinc-500">
                  {query.trim()
                    ? 'No matching users found.'
                    : 'No other accounts registered yet. New creators appear live as they join.'}
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {data.users.map((u) => (
                    <div
                      key={u.id}
                      className="p-3.5 rounded-xl bg-[#08070D] border border-white/[0.07] flex items-center justify-between gap-3"
                    >
                      <button
                        type="button"
                        onClick={() => onOpenProfile(u.username)}
                        className="flex items-center gap-3 min-w-0 text-left"
                      >
                        <UserAvatar src={u.avatarUrl} name={u.displayName} size="md" />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-white truncate">{u.displayName}</p>
                          <p className="text-xs text-zinc-400 truncate">
                            @{u.username} ·{' '}
                            <span className="font-mono-num">{formatCompactCount(u.followersCount)}</span>{' '}
                            {u.followersCount === 1 ? 'follower' : 'followers'}
                          </p>
                        </div>
                      </button>
                      {currentUser?.id !== u.id && (
                        <button
                          type="button"
                          onClick={() => void handleFollowToggle(u)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1 ${
                            u.isFollowing
                              ? 'bg-white/10 text-white'
                              : 'bg-[#8B5CF6] text-white hover:bg-[#7C3AED]'
                          }`}
                        >
                          {u.isFollowing ? (
                            <>
                              <UserCheck className="w-3.5 h-3.5" />
                              <span>Following</span>
                            </>
                          ) : (
                            <>
                              <UserPlus className="w-3.5 h-3.5" />
                              <span>Follow</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Trending Videos */}
          {(section === 'all' || section === 'videos') && (data.videos.length > 0 || section === 'videos') && (
            <section className="cm-card rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-bold text-white flex items-center gap-2">
                  <Film className="w-4 h-4 text-[#A78BFA]" />
                  <span>Trending Videos</span>
                </h2>
                <button
                  type="button"
                  onClick={onOpenVideos}
                  className="text-xs text-[#A78BFA] hover:text-white"
                >
                  {data.videos.length > 0 ? 'Watch all' : 'Upload video'}
                </button>
              </div>
              {data.videos.length === 0 ? (
                <p className="text-xs text-zinc-500">
                  {query.trim()
                    ? 'No videos matched your search.'
                    : 'No videos uploaded yet. Uploaded reels appear here live.'}
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {data.videos.slice(0, 3).map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={onOpenVideos}
                      className="rounded-xl overflow-hidden bg-[#08070D] border border-white/10 hover:border-[#8B5CF6]/50 text-left group"
                    >
                      <div className="aspect-[9/12] bg-black relative overflow-hidden">
                        <video
                          src={v.videoUrl}
                          muted
                          playsInline
                          preload="metadata"
                          className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform"
                        />
                        <div className="absolute inset-x-0 bottom-0 p-3 bg-gradient-to-t from-black/85 to-transparent">
                          <p className="text-xs font-semibold text-white truncate">{v.title}</p>
                          <p className="text-[11px] text-zinc-300">@{v.authorUsername}</p>
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Popular Communities */}
          {(section === 'all' || section === 'communities') &&
            (data.communities.length > 0 || section === 'communities') && (
              <section className="cm-card rounded-2xl p-5 space-y-3">
                <h2 className="font-display text-sm font-bold text-white flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#A78BFA]" />
                  <span>Popular Communities</span>
                </h2>
                {data.communities.length === 0 ? (
                  <p className="text-xs text-zinc-500">
                    {query.trim()
                      ? 'No communities matched your search.'
                      : 'No communities created yet. New communities appear here live.'}
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {data.communities.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => onOpenCommunity(c.id)}
                        className="p-3.5 rounded-xl bg-[#08070D] border border-white/[0.07] hover:border-[#8B5CF6]/50 text-left space-y-1 transition-colors"
                      >
                        <p className="font-display text-sm font-bold text-white">{c.name}</p>
                        <p className="text-xs text-zinc-400 line-clamp-2">{c.description}</p>
                        <p className="text-[11px] text-[#A78BFA] font-mono-num">
                          {formatCompactCount(c.membersCount)} members
                        </p>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            )}

          {/* Matching Posts */}
          {(section === 'all' || section === 'posts') && (
            <section className="space-y-3">
              <h2 className="font-display text-sm font-bold text-zinc-300 px-1">Posts</h2>
              {data.posts.length === 0 ? (
                <div className="cm-card rounded-2xl p-8 text-center text-sm text-zinc-400">
                  {query.trim()
                    ? 'No posts matched your search.'
                    : 'No posts published yet. Posts from members stream in here in real time.'}
                </div>
              ) : (
                data.posts.map((post) => (
                  <PostCard
                    key={post.id}
                    post={post}
                    currentUser={currentUser}
                    incomingComment={incomingComment}
                    onRequireAuth={onRequireAuth}
                    onOpenProfile={onOpenProfile}
                    onOpenCommunity={onOpenCommunity}
                    onHashtagClick={onHashtagClick}
                    onPostUpdated={(u) =>
                      setData((prev) =>
                        prev
                          ? { ...prev, posts: prev.posts.map((p) => (p.id === u.id ? u : p)) }
                          : prev,
                      )
                    }
                    onPostDeleted={(id) =>
                      setData((prev) =>
                        prev ? { ...prev, posts: prev.posts.filter((p) => p.id !== id) } : prev,
                      )
                    }
                    onReport={onReport}
                    onToast={onToast}
                  />
                ))
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
};
