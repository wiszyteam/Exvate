import React, { useState } from 'react';
import { Plus, X, Eye, Trash2, Upload, Clock } from 'lucide-react';
import { apiFetch, uploadMedia } from '../lib/api';
import { formatRelativeTime } from '../lib/domainRules';
import type { StoryItem, StoryViewer, UserProfile } from '../types';
import { UserAvatar } from './UserAvatar';

interface StoriesBarProps {
  stories: StoryItem[];
  currentUser: UserProfile | null;
  onRequireAuth: () => void;
  onStoryCreated: (story: StoryItem) => void;
  onStoryDeleted: (storyId: string) => void;
  onStoryViewed: (storyId: string, viewsCount: number) => void;
  onToast: (message: string, type?: 'success' | 'error') => void;
}

export const StoriesBar: React.FC<StoriesBarProps> = ({
  stories,
  currentUser,
  onRequireAuth,
  onStoryCreated,
  onStoryDeleted,
  onStoryViewed,
  onToast,
}) => {
  const [activeStory, setActiveStory] = useState<StoryItem | null>(null);
  const [viewers, setViewers] = useState<StoryViewer[]>([]);
  const [showViewers, setShowViewers] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [caption, setCaption] = useState('');
  const [mediaUrl, setMediaUrl] = useState('');
  const [mediaType, setMediaType] = useState<'image' | 'video'>('image');
  const [uploading, setUploading] = useState(false);
  const [publishing, setPublishing] = useState(false);

  async function openStory(story: StoryItem) {
    setActiveStory(story);
    setShowViewers(false);
    setViewers([]);

    if (currentUser) {
      try {
        const res = await apiFetch<{ viewsCount: number }>(`/api/stories/${story.id}/view`, {
          method: 'POST',
        });
        onStoryViewed(story.id, res.viewsCount);
        setActiveStory((prev) => (prev && prev.id === story.id ? { ...prev, viewsCount: res.viewsCount } : prev));
      } catch {
        // ignore view count failure
      }
      if (currentUser.id === story.authorId) {
        try {
          const vRes = await apiFetch<{ viewers: StoryViewer[] }>(`/api/stories/${story.id}/viewers`);
          setViewers(vRes.viewers);
        } catch {
          // ignore
        }
      }
    }
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const uploaded = await uploadMedia(file);
      setMediaUrl(uploaded.url);
      setMediaType(uploaded.mediaType);
      onToast('Story media uploaded.');
    } catch (err: any) {
      onToast(err.message, 'error');
    } finally {
      setUploading(false);
    }
  }

  async function handleCreateStory(e: React.FormEvent) {
    e.preventDefault();
    if (!mediaUrl) {
      onToast('Upload a photo or video first.', 'error');
      return;
    }
    setPublishing(true);
    try {
      const res = await apiFetch<{ story: StoryItem }>('/api/stories', {
        method: 'POST',
        body: JSON.stringify({ mediaUrl, mediaType, caption }),
      });
      onStoryCreated(res.story);
      setCreateOpen(false);
      setCaption('');
      setMediaUrl('');
      onToast('Story shared (expires in 24 hours).');
    } catch (err: any) {
      onToast(err.message, 'error');
    } finally {
      setPublishing(false);
    }
  }

  async function handleDeleteStory(storyId: string) {
    try {
      await apiFetch(`/api/stories/${storyId}`, { method: 'DELETE' });
      onStoryDeleted(storyId);
      setActiveStory(null);
      onToast('Story deleted.');
    } catch (err: any) {
      onToast(err.message, 'error');
    }
  }

  return (
    <section aria-label="24-hour stories" className="cm-card rounded-2xl p-4">
      <div className="flex items-center gap-3.5 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => {
            if (!currentUser) {
              onRequireAuth();
              return;
            }
            setCreateOpen(true);
          }}
          className="flex flex-col items-center gap-1.5 shrink-0 group min-w-[68px]"
        >
          <span className="w-14 h-14 rounded-full border-2 border-dashed border-[#8B5CF6]/60 bg-[#8B5CF6]/10 group-hover:bg-[#8B5CF6]/20 flex items-center justify-center text-[#A78BFA] transition-colors">
            <Plus className="w-6 h-6" />
          </span>
          <span className="text-xs font-medium text-zinc-300 group-hover:text-white whitespace-nowrap">
            Add Story
          </span>
        </button>

        {stories.length === 0 ? (
          <div className="flex-1 min-w-[200px] px-3.5 py-2.5 rounded-xl border border-dashed border-white/10 bg-[#08070D]/60">
            <p className="text-xs font-medium text-zinc-300">No active stories yet</p>
            <p className="text-[11px] text-zinc-500 mt-0.5">
              Share the first 24-hour photo or video story — updates appear live.
            </p>
          </div>
        ) : (
          stories.map((story) => (
            <button
              key={story.id}
              type="button"
              onClick={() => void openStory(story)}
              className="flex flex-col items-center gap-1.5 shrink-0 group min-w-[68px]"
            >
              <UserAvatar
                src={story.authorAvatarUrl}
                name={story.authorDisplayName}
                size="lg"
                ring={!story.viewedByMe}
              />
              <span className="text-xs text-zinc-300 group-hover:text-white max-w-[72px] truncate">
                {story.authorDisplayName.split(' ')[0]}
              </span>
            </button>
          ))
        )}
      </div>

      {/* Create Story Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-story-title"
        >
          <div className="w-full max-w-md cm-card-accent rounded-2xl p-6 relative">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              aria-label="Close add story dialog"
              className="absolute top-4 right-4 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-white hover:bg-white/5"
            >
              <X className="w-5 h-5" />
            </button>
            <h3 id="create-story-title" className="font-display text-lg font-bold text-white">
              Add 24-Hour Story
            </h3>
            <p className="text-xs text-zinc-400 mt-1">
              Upload a photo or short video. Stories expire automatically after 24 hours.
            </p>

            <form onSubmit={handleCreateStory} className="mt-4 space-y-4">
              <label className="block border border-dashed border-[#8B5CF6]/40 hover:border-[#8B5CF6] rounded-xl p-5 text-center cursor-pointer bg-[#08070D] transition-colors">
                <input
                  type="file"
                  accept="image/*,video/*"
                  onChange={handleFileSelect}
                  className="sr-only"
                />
                <Upload className="w-6 h-6 text-[#A78BFA] mx-auto mb-2" />
                <span className="text-sm font-medium text-white block">
                  {uploading ? 'Uploading media...' : mediaUrl ? 'Replace photo or video' : 'Choose photo or video'}
                </span>
                <span className="text-xs text-zinc-500">JPG, PNG, WebP, MP4, WebM up to 50MB</span>
              </label>

              {mediaUrl && (
                <div className="rounded-xl overflow-hidden border border-white/10 max-h-56 bg-black flex items-center justify-center">
                  {mediaType === 'video' ? (
                    <video src={mediaUrl} controls className="max-h-56 w-full" />
                  ) : (
                    <img src={mediaUrl} alt="Story preview" className="max-h-56 w-full object-cover" />
                  )}
                </div>
              )}

              <div>
                <label htmlFor="story-caption" className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Caption (optional)
                </label>
                <input
                  id="story-caption"
                  type="text"
                  maxLength={300}
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="Share a moment..."
                  className="w-full bg-[#08070D] border border-white/10 focus:border-[#8B5CF6] rounded-xl px-3.5 py-2.5 text-sm text-white outline-none"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 rounded-xl text-sm text-zinc-300 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={publishing || uploading || !mediaUrl}
                  className="cm-glow-btn px-4 py-2 rounded-xl text-sm font-semibold text-white disabled:opacity-50"
                >
                  {publishing ? 'Sharing...' : 'Share Story'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Story Viewer Modal */}
      {activeStory && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-md p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Story by ${activeStory.authorDisplayName}`}
        >
          <div className="cm-on-dark w-full max-w-md bg-[#110F1A] border border-white/15 rounded-2xl overflow-hidden relative">
            <div className="p-4 flex items-center justify-between gap-3 bg-gradient-to-b from-black/70 to-transparent">
              <div className="flex items-center gap-2.5 min-w-0">
                <UserAvatar src={activeStory.authorAvatarUrl} name={activeStory.authorDisplayName} size="sm" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white truncate">{activeStory.authorDisplayName}</p>
                  <p className="text-xs text-zinc-400 flex items-center gap-1.5">
                    <span>@{activeStory.authorUsername}</span>
                    <span>·</span>
                    <span>{formatRelativeTime(activeStory.createdAt)}</span>
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1">
                {currentUser?.id === activeStory.authorId && (
                  <button
                    type="button"
                    onClick={() => void handleDeleteStory(activeStory.id)}
                    aria-label="Delete story"
                    className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-red-300 hover:bg-red-500/15"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActiveStory(null)}
                  aria-label="Close story viewer"
                  className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-zinc-300 hover:bg-white/10"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="bg-black flex items-center justify-center min-h-[360px] max-h-[65vh]">
              {activeStory.mediaType === 'video' ? (
                <video
                  src={activeStory.mediaUrl}
                  controls
                  autoPlay
                  playsInline
                  className="w-full max-h-[65vh] object-contain"
                />
              ) : (
                <img
                  src={activeStory.mediaUrl}
                  alt={activeStory.caption || activeStory.authorDisplayName}
                  referrerPolicy="no-referrer"
                  className="w-full max-h-[65vh] object-contain"
                />
              )}
            </div>

            <div className="p-4 space-y-2.5 border-t border-white/10">
              {activeStory.caption && <p className="text-sm text-zinc-100">{activeStory.caption}</p>}
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-[#A78BFA]" />
                  <span>Expires 24h after posting</span>
                </span>
                {currentUser?.id === activeStory.authorId ? (
                  <button
                    type="button"
                    onClick={() => setShowViewers((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-[#A78BFA] hover:text-white font-medium"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span className="font-mono-num">{activeStory.viewsCount} viewers</span>
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1.5 font-mono-num">
                    <Eye className="w-3.5 h-3.5" />
                    <span>{activeStory.viewsCount} views</span>
                  </span>
                )}
              </div>

              {showViewers && currentUser?.id === activeStory.authorId && (
                <div className="pt-2 border-t border-white/10 space-y-2 max-h-36 overflow-y-auto">
                  {viewers.length === 0 ? (
                    <p className="text-xs text-zinc-500">No viewers recorded yet.</p>
                  ) : (
                    viewers.map((v) => (
                      <div key={v.userId} className="flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2">
                          <UserAvatar src={v.avatarUrl} name={v.displayName} size="xs" />
                          <span className="text-white font-medium">{v.displayName}</span>
                          <span className="text-zinc-500">@{v.username}</span>
                        </div>
                        <span className="text-zinc-500 font-mono-num">{formatRelativeTime(v.viewedAt)}</span>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
