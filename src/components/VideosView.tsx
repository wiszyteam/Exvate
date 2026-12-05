import React, { useEffect, useRef, useState } from 'react';
import {
  Heart,
  MessageCircle,
  Share2,
  Upload,
  Volume2,
  VolumeX,
  Play,
  Pause,
  Trash2,
  X,
  Send,
  UserPlus,
  UserCheck,
  Flag,
} from 'lucide-react';
import { apiFetch, uploadMedia } from '../lib/api';
import { formatCompactCount, formatRelativeTime } from '../lib/domainRules';
import {
  applyVideoEngagement,
  removeById,
  upsertById,
  type WsVideoEvent,
} from '../lib/realtime';
import type { CommentItem, UserProfile, VideoItem } from '../types';
import { UserAvatar } from './UserAvatar';

interface VideosViewProps {
  currentUser: UserProfile | null;
  autoplayDefault?: boolean;
  wsVideoEvent?: WsVideoEvent | null;
  onRequireAuth: () => void;
  onOpenProfile: (username: string) => void;
  onHashtagClick: (tag: string) => void;
  onReport: (target: { targetType: 'video'; targetId: string; label: string }) => void;
  onToast: (message: string, type?: 'success' | 'error') => void;
}

const VideoReelCard: React.FC<{
  video: VideoItem;
  currentUser: UserProfile | null;
  autoplayDefault?: boolean;
  muted: boolean;
  incomingComment?: { seq: number; comment: CommentItem } | null;
  onToggleMute: () => void;
  onRequireAuth: () => void;
  onOpenProfile: (username: string) => void;
  onHashtagClick: (tag: string) => void;
  onVideoUpdated: (video: VideoItem) => void;
  onVideoDeleted: (videoId: string) => void;
  onReport: (target: { targetType: 'video'; targetId: string; label: string }) => void;
  onToast: (message: string, type?: 'success' | 'error') => void;
}> = ({
  video,
  currentUser,
  autoplayDefault = true,
  muted,
  incomingComment,
  onToggleMute,
  onRequireAuth,
  onOpenProfile,
  onHashtagClick,
  onVideoUpdated,
  onVideoDeleted,
  onReport,
  onToast,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [commentText, setCommentText] = useState('');
  const [loadingComments, setLoadingComments] = useState(false);

  const isOwner = currentUser?.id === video.authorId;
  const canDelete = isOwner || currentUser?.role === 'admin';

  useEffect(() => {
    if (!incomingComment) return;
    if (incomingComment.comment.targetId !== video.id) return;
    if (!commentsOpen && comments.length === 0) return;
    setComments((prev) => upsertById(prev, incomingComment.comment, 'end'));
  }, [incomingComment?.seq, video.id, commentsOpen, comments.length]);

  function togglePlay() {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      void el.play().catch(() => {});
      setPlaying(true);
    } else {
      el.pause();
      setPlaying(false);
    }
  }

  async function handleLike() {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      const res = await apiFetch<{ liked: boolean; likesCount: number }>(`/api/videos/${video.id}/like`, {
        method: 'POST',
      });
      onVideoUpdated({ ...video, isLiked: res.liked, likesCount: res.likesCount });
    } catch (err: any) {
      onToast(err.message, 'error');
    }
  }

  async function handleFollow() {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      const res = await apiFetch<{ following: boolean }>(`/api/users/${video.authorId}/follow`, {
        method: 'POST',
      });
      onVideoUpdated({ ...video, isFollowingAuthor: res.following });
      onToast(res.following ? `Following @${video.authorUsername}` : `Unfollowed @${video.authorUsername}`);
    } catch (err: any) {
      onToast(err.message, 'error');
    }
  }

  async function handleShare() {
    try {
      const res = await apiFetch<{ sharesCount: number }>(`/api/videos/${video.id}/share`, {
        method: 'POST',
      });
      onVideoUpdated({ ...video, sharesCount: res.sharesCount });
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(`${window.location.origin}/?video=${video.id}`).catch(() => {});
      }
      onToast('Video link copied.');
    } catch (err: any) {
      onToast(err.message, 'error');
    }
  }

  async function handleDelete() {
    try {
      await apiFetch(`/api/videos/${video.id}`, { method: 'DELETE' });
      onVideoDeleted(video.id);
      onToast('Video removed.');
    } catch (err: any) {
      onToast(err.message, 'error');
    }
  }

  async function toggleComments() {
    const next = !commentsOpen;
    setCommentsOpen(next);
    if (next && comments.length === 0) {
      setLoadingComments(true);
      try {
        const res = await apiFetch<{ comments: CommentItem[] }>(`/api/videos/${video.id}/comments`);
        setComments(res.comments);
      } catch (err: any) {
        onToast(err.message, 'error');
      } finally {
        setLoadingComments(false);
      }
    }
  }

  async function handlePostComment(e: React.FormEvent) {
    e.preventDefault();
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    if (!commentText.trim()) return;
    try {
      const res = await apiFetch<{ comment: CommentItem }>(`/api/videos/${video.id}/comments`, {
        method: 'POST',
        body: JSON.stringify({ content: commentText.trim() }),
      });
      setComments((prev) => upsertById(prev, res.comment, 'end'));
      onVideoUpdated({ ...video, commentsCount: video.commentsCount + 1 });
      setCommentText('');
    } catch (err: any) {
      onToast(err.message, 'error');
    }
  }

  return (
    <article className="cm-card rounded-2xl overflow-hidden grid grid-cols-1 md:grid-cols-[minmax(280px,360px)_1fr]">
      {/* Vertical Video Stage */}
      <div className="cm-on-dark relative bg-black aspect-[9/16] max-h-[620px] w-full flex items-center justify-center overflow-hidden">
        <video
          ref={videoRef}
          src={video.videoUrl}
          loop
          autoPlay={autoplayDefault}
          muted={muted}
          playsInline
          preload="metadata"
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onClick={togglePlay}
          className="w-full h-full object-cover cursor-pointer"
        />

        {/* Contrast scrim */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-black/85 via-black/40 to-transparent" />

        {/* Playback Controls */}
        <div className="absolute top-3 right-3 flex items-center gap-2">
          <button
            type="button"
            onClick={togglePlay}
            aria-label={playing ? `Pause ${video.title}` : `Play ${video.title}`}
            className="min-w-[40px] min-h-[40px] rounded-full bg-black/60 backdrop-blur-md text-white flex items-center justify-center hover:bg-black/80 border border-white/10"
          >
            {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute video' : 'Mute video'}
            className="min-w-[40px] min-h-[40px] rounded-full bg-black/60 backdrop-blur-md text-white flex items-center justify-center hover:bg-black/80 border border-white/10"
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
        </div>

        {/* Bottom Overlay Info */}
        <div className="absolute inset-x-0 bottom-0 p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => onOpenProfile(video.authorUsername)}
              className="flex items-center gap-2 min-w-0"
            >
              <UserAvatar src={video.authorAvatarUrl} name={video.authorDisplayName} size="sm" />
              <span className="text-sm font-semibold text-white truncate">@{video.authorUsername}</span>
            </button>
            {!isOwner && (
              <button
                type="button"
                onClick={handleFollow}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors inline-flex items-center gap-1 ${
                  video.isFollowingAuthor
                    ? 'bg-white/15 text-white'
                    : 'bg-[#8B5CF6] text-white hover:bg-[#7C3AED]'
                }`}
              >
                {video.isFollowingAuthor ? (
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
          <p className="font-display text-sm font-bold text-white leading-snug">{video.title}</p>
        </div>
      </div>

      {/* Details & Interaction Column */}
      <div className="p-5 flex flex-col justify-between gap-4">
        <div className="space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="font-display text-lg font-bold text-white">{video.title}</h3>
              <p className="text-xs text-zinc-400 mt-0.5">
                {video.authorDisplayName} · @{video.authorUsername} ·{' '}
                <span className="font-mono-num">{formatRelativeTime(video.createdAt)}</span>
              </p>
            </div>
            <div className="flex items-center gap-1">
              {canDelete && (
                <button
                  type="button"
                  onClick={handleDelete}
                  aria-label={`Delete video ${video.title}`}
                  className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-red-300 hover:bg-red-500/10"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
              {!isOwner && (
                <button
                  type="button"
                  onClick={() => {
                    if (!currentUser) {
                      onRequireAuth();
                      return;
                    }
                    onReport({ targetType: 'video', targetId: video.id, label: video.title });
                  }}
                  aria-label={`Report video ${video.title}`}
                  className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-white hover:bg-white/5"
                >
                  <Flag className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {video.description && <p className="text-sm text-zinc-300 leading-relaxed">{video.description}</p>}

          {video.hashtags.length > 0 && (
            <div className="flex items-center flex-wrap gap-2.5 text-xs">
              {video.hashtags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => onHashtagClick(tag)}
                  className="text-[#A78BFA] hover:text-white hover:underline font-medium"
                >
                  #{tag}
                </button>
              ))}
            </div>
          )}

          {/* Engagement Controls */}
          <div className="flex items-center gap-2 pt-2">
            <button
              type="button"
              onClick={handleLike}
              aria-label={`Like video ${video.title}`}
              className={`min-h-[40px] px-3.5 rounded-xl inline-flex items-center gap-2 text-xs font-medium border transition-colors ${
                video.isLiked
                  ? 'border-[#8B5CF6]/50 bg-[#8B5CF6]/15 text-[#A78BFA]'
                  : 'border-white/10 bg-[#08070D] text-zinc-300 hover:text-white'
              }`}
            >
              <Heart className={`w-4 h-4 ${video.isLiked ? 'fill-[#8B5CF6] text-[#8B5CF6]' : ''}`} />
              <span className="font-mono-num">{formatCompactCount(video.likesCount)}</span>
            </button>

            <button
              type="button"
              onClick={toggleComments}
              aria-label={`Comments on ${video.title}`}
              className={`min-h-[40px] px-3.5 rounded-xl inline-flex items-center gap-2 text-xs font-medium border transition-colors ${
                commentsOpen
                  ? 'border-[#8B5CF6]/50 bg-[#8B5CF6]/15 text-[#A78BFA]'
                  : 'border-white/10 bg-[#08070D] text-zinc-300 hover:text-white'
              }`}
            >
              <MessageCircle className="w-4 h-4" />
              <span className="font-mono-num">{formatCompactCount(video.commentsCount)}</span>
            </button>

            <button
              type="button"
              onClick={handleShare}
              aria-label={`Share ${video.title}`}
              className="min-h-[40px] px-3.5 rounded-xl inline-flex items-center gap-2 text-xs font-medium border border-white/10 bg-[#08070D] text-zinc-300 hover:text-white transition-colors"
            >
              <Share2 className="w-4 h-4" />
              <span className="font-mono-num">{formatCompactCount(video.sharesCount)}</span>
            </button>
          </div>
        </div>

        {/* Comments Panel */}
        {commentsOpen && (
          <div className="pt-3 border-t border-white/10 space-y-3">
            <div className="max-h-48 overflow-y-auto space-y-2.5 pr-1">
              {loadingComments ? (
                <p className="text-xs text-zinc-500">Loading comments...</p>
              ) : comments.length === 0 ? (
                <p className="text-xs text-zinc-500">No comments yet. Be first to respond.</p>
              ) : (
                comments.map((c) => (
                  <div key={c.id} className="bg-[#08070D] border border-white/[0.06] rounded-xl px-3 py-2">
                    <div className="flex items-center justify-between text-xs">
                      <button
                        type="button"
                        onClick={() => onOpenProfile(c.authorUsername)}
                        className="font-semibold text-white hover:text-[#A78BFA]"
                      >
                        {c.authorDisplayName}
                      </button>
                      <span className="text-zinc-500 font-mono-num">{formatRelativeTime(c.createdAt)}</span>
                    </div>
                    <p className="text-sm text-zinc-300 mt-1">{c.content}</p>
                  </div>
                ))
              )}
            </div>

            <form onSubmit={handlePostComment} className="flex items-center gap-2">
              <input
                type="text"
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder="Comment on this video..."
                aria-label="Comment on video"
                className="flex-1 bg-[#08070D] border border-white/10 focus:border-[#8B5CF6] rounded-xl px-3 py-2 text-sm text-white outline-none"
              />
              <button
                type="submit"
                disabled={!commentText.trim()}
                aria-label="Send video comment"
                className="cm-glow-btn min-w-[40px] min-h-[40px] rounded-xl text-white flex items-center justify-center disabled:opacity-40"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        )}
      </div>
    </article>
  );
};

export const VideosView: React.FC<VideosViewProps> = ({
  currentUser,
  autoplayDefault = true,
  wsVideoEvent,
  onRequireAuth,
  onOpenProfile,
  onHashtagClick,
  onReport,
  onToast,
}) => {
  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [muted, setMuted] = useState(true);
  const [incomingComment, setIncomingComment] = useState<{
    seq: number;
    comment: CommentItem;
  } | null>(null);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [uploading, setUploading] = useState(false);
  const [publishing, setPublishing] = useState(false);

  useEffect(() => {
    setLoading(true);
    apiFetch<{ videos: VideoItem[] }>('/api/videos')
      .then((res) => setVideos(res.videos))
      .catch((err) => onToast(err.message, 'error'))
      .finally(() => setLoading(false));
  }, [currentUser?.id]);

  useEffect(() => {
    if (!wsVideoEvent) return;
    if (wsVideoEvent.type === 'video:created') {
      const incoming = wsVideoEvent.payload.video;
      setVideos((prev) => {
        const existing = prev.find((v) => v.id === incoming.id);
        const merged = existing
          ? { ...incoming, isLiked: existing.isLiked, isFollowingAuthor: existing.isFollowingAuthor }
          : incoming;
        return upsertById(prev, merged, 'start');
      });
    } else if (wsVideoEvent.type === 'video:deleted') {
      setVideos((prev) => removeById(prev, wsVideoEvent.payload.videoId));
    } else if (wsVideoEvent.type === 'video:engagement') {
      const patch = wsVideoEvent.payload;
      setVideos((prev) => applyVideoEngagement(prev, patch));
      if (patch.comment) {
        setIncomingComment({ seq: wsVideoEvent.seq, comment: patch.comment });
      }
    }
  }, [wsVideoEvent?.seq]);

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const uploaded = await uploadMedia(file);
      if (uploaded.mediaType !== 'video') {
        onToast('Please select a video file (MP4, WebM, MOV).', 'error');
        return;
      }
      setVideoUrl(uploaded.url);
      onToast('Video uploaded and ready to publish.');
    } catch (err: any) {
      onToast(err.message, 'error');
    } finally {
      setUploading(false);
    }
  }

  async function handlePublishVideo(e: React.FormEvent) {
    e.preventDefault();
    if (!videoUrl) {
      onToast('Upload a video file first.', 'error');
      return;
    }
    setPublishing(true);
    try {
      const res = await apiFetch<{ video: VideoItem }>('/api/videos', {
        method: 'POST',
        body: JSON.stringify({ title, description, videoUrl }),
      });
      setVideos((prev) => upsertById(prev, res.video, 'start'));
      setUploadOpen(false);
      setTitle('');
      setDescription('');
      setVideoUrl('');
      onToast('Video published to ConnectMe Videos.');
    } catch (err: any) {
      onToast(err.message, 'error');
    } finally {
      setPublishing(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="cm-card-accent rounded-2xl p-5 flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-display text-xl font-bold text-white">ConnectMe Videos</h1>
          <p className="text-sm text-zinc-400 mt-0.5">
            Short-form vertical reels from creators worldwide.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            if (!currentUser) {
              onRequireAuth();
              return;
            }
            setUploadOpen(true);
          }}
          className="cm-glow-btn px-4 py-2.5 rounded-xl text-sm font-semibold text-white inline-flex items-center gap-2 whitespace-nowrap shrink-0"
        >
          <Upload className="w-4 h-4" />
          <span>Upload Video</span>
        </button>
      </div>

      {loading ? (
        <div className="cm-card rounded-2xl p-10 text-center text-sm text-zinc-400">
          Loading ConnectMe Videos...
        </div>
      ) : videos.length === 0 ? (
        <div className="cm-card rounded-2xl p-10 text-center space-y-3">
          <h3 className="font-display text-base font-semibold text-white">No videos yet</h3>
          <p className="text-sm text-zinc-400">
            Upload the first vertical reel to ConnectMe Videos — new uploads stream in live.
          </p>
          <button
            type="button"
            onClick={() => {
              if (!currentUser) {
                onRequireAuth();
                return;
              }
              setUploadOpen(true);
            }}
            className="cm-glow-btn px-4 py-2 rounded-xl text-xs font-semibold text-white inline-flex items-center gap-2"
          >
            <Upload className="w-4 h-4" />
            <span>Upload First Video</span>
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          {videos.map((v, idx) => (
            <VideoReelCard
              key={v.id}
              video={v}
              currentUser={currentUser}
              autoplayDefault={autoplayDefault && idx === 0}
              muted={muted}
              incomingComment={incomingComment}
              onToggleMute={() => setMuted((m) => !m)}
              onRequireAuth={onRequireAuth}
              onOpenProfile={onOpenProfile}
              onHashtagClick={onHashtagClick}
              onVideoUpdated={(updated) =>
                setVideos((prev) => prev.map((item) => (item.id === updated.id ? updated : item)))
              }
              onVideoDeleted={(id) => setVideos((prev) => prev.filter((item) => item.id !== id))}
              onReport={onReport}
              onToast={onToast}
            />
          ))}
        </div>
      )}

      {uploadOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="upload-video-title"
        >
          <div className="w-full max-w-md cm-card-accent rounded-2xl p-6 relative">
            <button
              type="button"
              onClick={() => setUploadOpen(false)}
              aria-label="Close upload video dialog"
              className="absolute top-4 right-4 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>

            <h2 id="upload-video-title" className="font-display text-lg font-bold text-white">
              Upload ConnectMe Video
            </h2>
            <p className="text-xs text-zinc-400 mt-1">MP4, WebM, or MOV up to 50MB.</p>

            <form onSubmit={handlePublishVideo} className="mt-4 space-y-4">
              <label className="block border border-dashed border-[#8B5CF6]/40 hover:border-[#8B5CF6] rounded-xl p-5 text-center cursor-pointer bg-[#08070D]">
                <input type="file" accept="video/*" onChange={handleFileSelect} className="sr-only" />
                <Upload className="w-6 h-6 text-[#A78BFA] mx-auto mb-2" />
                <span className="text-sm font-medium text-white block">
                  {uploading ? 'Processing & uploading...' : videoUrl ? 'Replace video file' : 'Select video file'}
                </span>
              </label>

              {videoUrl && (
                <video src={videoUrl} controls className="w-full max-h-48 rounded-xl border border-white/10 bg-black" />
              )}

              <div>
                <label htmlFor="video-title-input" className="block text-xs font-medium text-zinc-300 mb-1">
                  Title
                </label>
                <input
                  id="video-title-input"
                  type="text"
                  required
                  maxLength={160}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Midnight synth performance"
                  className="w-full bg-[#08070D] border border-white/10 focus:border-[#8B5CF6] rounded-xl px-3.5 py-2.5 text-sm text-white outline-none"
                />
              </div>

              <div>
                <label htmlFor="video-desc-input" className="block text-xs font-medium text-zinc-300 mb-1">
                  Description & #hashtags
                </label>
                <textarea
                  id="video-desc-input"
                  rows={3}
                  maxLength={1000}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe your video and add #hashtags..."
                  className="w-full bg-[#08070D] border border-white/10 focus:border-[#8B5CF6] rounded-xl px-3.5 py-2.5 text-sm text-white outline-none resize-none"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setUploadOpen(false)}
                  className="px-4 py-2 rounded-xl text-sm text-zinc-300 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={publishing || uploading || !videoUrl}
                  className="cm-glow-btn px-4 py-2 rounded-xl text-sm font-semibold text-white disabled:opacity-45"
                >
                  {publishing ? 'Publishing...' : 'Publish Video'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
