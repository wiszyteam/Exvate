import React, { useEffect, useState } from 'react';
import {
  Heart,
  MessageCircle,
  Share2,
  Bookmark,
  MoreHorizontal,
  Edit3,
  Trash2,
  Flag,
  Send,
  CornerDownRight,
  Ban,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatCompactCount, formatRelativeTime } from '../lib/domainRules';
import { upsertById } from '../lib/realtime';
import type { CommentItem, PostItem, UserProfile } from '../types';
import { UserAvatar } from './UserAvatar';

interface PostCardProps {
  post: PostItem;
  currentUser: UserProfile | null;
  incomingComment?: { seq: number; comment: CommentItem } | null;
  onRequireAuth: () => void;
  onOpenProfile: (username: string) => void;
  onOpenCommunity?: (communityId: string) => void;
  onHashtagClick?: (tag: string) => void;
  onPostUpdated: (post: PostItem) => void;
  onPostDeleted: (postId: string) => void;
  onReport: (target: { targetType: 'post' | 'user'; targetId: string; label: string }) => void;
  onToast: (message: string, type?: 'success' | 'error') => void;
}

export const PostCard: React.FC<PostCardProps> = ({
  post,
  currentUser,
  incomingComment,
  onRequireAuth,
  onOpenProfile,
  onOpenCommunity,
  onHashtagClick,
  onPostUpdated,
  onPostDeleted,
  onReport,
  onToast,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editContent, setEditContent] = useState(post.content);
  const [savingEdit, setSavingEdit] = useState(false);
  const [mediaFailed, setMediaFailed] = useState(false);

  const [commentsOpen, setCommentsOpen] = useState(false);
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [replyTo, setReplyTo] = useState<CommentItem | null>(null);
  const [submittingComment, setSubmittingComment] = useState(false);

  const isOwner = currentUser?.id === post.authorId;
  const canModerate = isOwner || currentUser?.role === 'admin';

  useEffect(() => {
    if (!incomingComment) return;
    if (incomingComment.comment.targetId !== post.id) return;
    if (!commentsOpen && comments.length === 0) return;
    setComments((prev) => upsertById(prev, incomingComment.comment, 'end'));
  }, [incomingComment?.seq, post.id, commentsOpen, comments.length]);

  async function handleLike() {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      const res = await apiFetch<{ liked: boolean; likesCount: number }>(`/api/posts/${post.id}/like`, {
        method: 'POST',
      });
      onPostUpdated({ ...post, isLiked: res.liked, likesCount: res.likesCount });
    } catch (err: any) {
      onToast(err.message, 'error');
    }
  }

  async function handleBookmark() {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      const res = await apiFetch<{ bookmarked: boolean }>(`/api/posts/${post.id}/bookmark`, {
        method: 'POST',
      });
      onPostUpdated({ ...post, isBookmarked: res.bookmarked });
      onToast(res.bookmarked ? 'Saved to bookmarks.' : 'Removed from bookmarks.');
    } catch (err: any) {
      onToast(err.message, 'error');
    }
  }

  async function handleShare() {
    try {
      const res = await apiFetch<{ sharesCount: number }>(`/api/posts/${post.id}/share`, {
        method: 'POST',
      });
      onPostUpdated({ ...post, sharesCount: res.sharesCount });
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(`${window.location.origin}/?post=${post.id}`).catch(() => {});
      }
      onToast('Post link copied to clipboard.');
    } catch (err: any) {
      onToast(err.message, 'error');
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editContent.trim()) return;
    setSavingEdit(true);
    try {
      const res = await apiFetch<{ post: PostItem }>(`/api/posts/${post.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ content: editContent }),
      });
      onPostUpdated(res.post);
      setEditing(false);
      onToast('Post updated.');
    } catch (err: any) {
      onToast(err.message, 'error');
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleDelete() {
    try {
      await apiFetch(`/api/posts/${post.id}`, { method: 'DELETE' });
      onPostDeleted(post.id);
      onToast('Post deleted.');
    } catch (err: any) {
      onToast(err.message, 'error');
    }
  }

  async function handleBlockAuthor() {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      await apiFetch(`/api/users/${post.authorId}/block`, { method: 'POST' });
      onPostDeleted(post.id);
      onToast(`Blocked @${post.authorUsername}.`);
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
        const res = await apiFetch<{ comments: CommentItem[] }>(`/api/posts/${post.id}/comments`);
        setComments(res.comments);
      } catch (err: any) {
        onToast(err.message, 'error');
      } finally {
        setLoadingComments(false);
      }
    }
  }

  async function handleAddComment(e: React.FormEvent) {
    e.preventDefault();
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    if (!commentText.trim()) return;
    setSubmittingComment(true);
    try {
      const res = await apiFetch<{ comment: CommentItem }>(`/api/posts/${post.id}/comments`, {
        method: 'POST',
        body: JSON.stringify({
          content: commentText.trim(),
          parentId: replyTo?.id || null,
        }),
      });
      setComments((prev) => upsertById(prev, res.comment, 'end'));
      onPostUpdated({ ...post, commentsCount: post.commentsCount + 1 });
      setCommentText('');
      setReplyTo(null);
    } catch (err: any) {
      onToast(err.message, 'error');
    } finally {
      setSubmittingComment(false);
    }
  }

  function renderRichContent(text: string) {
    const tokens = text.split(/(#[a-zA-Z0-9_]+|@[a-zA-Z0-9_.]+)/g);
    return tokens.map((part, idx) => {
      if (part.startsWith('#') && part.length > 1) {
        const cleanTag = part.slice(1).toLowerCase();
        return (
          <button
            key={idx}
            type="button"
            onClick={() => onHashtagClick?.(cleanTag)}
            className="text-[#A78BFA] hover:text-white hover:underline font-medium inline"
          >
            {part}
          </button>
        );
      }
      if (part.startsWith('@') && part.length > 2) {
        const handle = part.slice(1);
        return (
          <button
            key={idx}
            type="button"
            onClick={() => onOpenProfile(handle)}
            className="text-[#A78BFA] hover:text-white hover:underline font-medium inline"
          >
            {part}
          </button>
        );
      }
      return <React.Fragment key={idx}>{part}</React.Fragment>;
    });
  }

  const topComments = comments.filter((c) => !c.parentId);
  const repliesByParent = new Map<string, CommentItem[]>();
  for (const c of comments) {
    if (c.parentId) {
      const list = repliesByParent.get(c.parentId) || [];
      list.push(c);
      repliesByParent.set(c.parentId, list);
    }
  }

  return (
    <article className="cm-card rounded-2xl p-5 transition-colors hover:border-[#8B5CF6]/25">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => onOpenProfile(post.authorUsername)}
            aria-label={`View ${post.authorDisplayName} profile`}
            className="shrink-0 rounded-full focus-visible:outline-2 focus-visible:outline-[#8B5CF6]"
          >
            <UserAvatar src={post.authorAvatarUrl} name={post.authorDisplayName} size="md" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap text-sm">
              <button
                type="button"
                onClick={() => onOpenProfile(post.authorUsername)}
                className="font-display font-semibold text-white hover:text-[#A78BFA] transition-colors truncate"
              >
                {post.authorDisplayName}
              </button>
              <span className="text-zinc-500 truncate">@{post.authorUsername}</span>
              <span className="text-zinc-600" aria-hidden="true">
                ·
              </span>
              <time dateTime={post.createdAt} className="text-xs text-zinc-500 font-mono-num whitespace-nowrap">
                {formatRelativeTime(post.createdAt)}
              </time>
            </div>
            {post.communityName && post.communityId && (
              <button
                type="button"
                onClick={() => onOpenCommunity?.(post.communityId!)}
                className="text-xs text-[#A78BFA] hover:underline mt-0.5 block truncate"
              >
                in {post.communityName}
              </button>
            )}
          </div>
        </div>

        <div className="relative shrink-0">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label={`Post actions for ${post.authorDisplayName}`}
            aria-expanded={menuOpen}
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-white hover:bg-white/5 transition-colors"
          >
            <MoreHorizontal className="w-5 h-5" />
          </button>

          {menuOpen && (
            <div className="absolute right-0 mt-1 w-48 cm-card-accent rounded-xl py-1.5 z-20">
              {canModerate && (
                <>
                  {isOwner && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditing(true);
                        setEditContent(post.content);
                        setMenuOpen(false);
                      }}
                      className="w-full px-3.5 py-2 text-left text-sm text-zinc-200 hover:bg-white/5 flex items-center gap-2.5"
                    >
                      <Edit3 className="w-4 h-4 text-[#A78BFA]" />
                      <span>Edit post</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      void handleDelete();
                    }}
                    className="w-full px-3.5 py-2 text-left text-sm text-red-300 hover:bg-red-500/10 flex items-center gap-2.5"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>Delete post</span>
                  </button>
                </>
              )}
              {!isOwner && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      if (!currentUser) {
                        onRequireAuth();
                        return;
                      }
                      onReport({
                        targetType: 'post',
                        targetId: post.id,
                        label: `${post.authorDisplayName}'s post`,
                      });
                    }}
                    className="w-full px-3.5 py-2 text-left text-sm text-zinc-200 hover:bg-white/5 flex items-center gap-2.5"
                  >
                    <Flag className="w-4 h-4 text-[#A78BFA]" />
                    <span>Report post</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      void handleBlockAuthor();
                    }}
                    className="w-full px-3.5 py-2 text-left text-sm text-red-300 hover:bg-red-500/10 flex items-center gap-2.5"
                  >
                    <Ban className="w-4 h-4" />
                    <span>Block @{post.authorUsername}</span>
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Content */}
      <div className="mt-3.5">
        {editing ? (
          <form onSubmit={handleSaveEdit} className="space-y-2.5">
            <textarea
              value={editContent}
              onChange={(e) => setEditContent(e.target.value)}
              rows={3}
              aria-label="Edit post content"
              className="w-full bg-[#08070D] border border-[#8B5CF6]/50 rounded-xl p-3 text-sm text-white outline-none resize-none"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="px-3 py-1.5 rounded-lg text-xs text-zinc-400 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="cm-glow-btn px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white"
              >
                {savingEdit ? 'Saving...' : 'Save'}
              </button>
            </div>
          </form>
        ) : (
          <p className="text-[15px] leading-relaxed text-zinc-100 whitespace-pre-wrap break-words">
            {renderRichContent(post.content)}
          </p>
        )}
      </div>

      {/* Media */}
      {post.mediaUrl && post.mediaType === 'image' && !mediaFailed && (
        <div className="mt-3.5 rounded-xl overflow-hidden border border-white/10 bg-[#08070D]">
          <img
            src={post.mediaUrl}
            alt={`Media shared by ${post.authorDisplayName}`}
            referrerPolicy="no-referrer"
            onError={() => setMediaFailed(true)}
            className="w-full max-h-[440px] object-cover"
          />
        </div>
      )}

      {post.mediaUrl && post.mediaType === 'video' && (
        <div className="mt-3.5 rounded-xl overflow-hidden border border-white/10 bg-[#08070D]">
          <video
            src={post.mediaUrl}
            controls
            playsInline
            preload="metadata"
            className="w-full max-h-[440px] bg-black"
          />
        </div>
      )}

      {/* Action Bar */}
      <div className="mt-4 pt-3 border-t border-white/[0.06] flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 sm:gap-2">
          <button
            type="button"
            onClick={handleLike}
            aria-label={`Like post by ${post.authorDisplayName}`}
            className={`min-h-[40px] px-3 rounded-xl inline-flex items-center gap-1.5 text-sm transition-colors ${
              post.isLiked
                ? 'text-[#A78BFA] bg-[#8B5CF6]/15'
                : 'text-zinc-400 hover:text-white hover:bg-white/5'
            }`}
          >
            <Heart className={`w-4 h-4 ${post.isLiked ? 'fill-[#8B5CF6] text-[#8B5CF6]' : ''}`} />
            <span className="font-mono-num text-xs">{formatCompactCount(post.likesCount)}</span>
          </button>

          <button
            type="button"
            onClick={toggleComments}
            aria-label={`Comments on post by ${post.authorDisplayName}`}
            aria-expanded={commentsOpen}
            className={`min-h-[40px] px-3 rounded-xl inline-flex items-center gap-1.5 text-sm transition-colors ${
              commentsOpen
                ? 'text-[#A78BFA] bg-[#8B5CF6]/15'
                : 'text-zinc-400 hover:text-white hover:bg-white/5'
            }`}
          >
            <MessageCircle className="w-4 h-4" />
            <span className="font-mono-num text-xs">{formatCompactCount(post.commentsCount)}</span>
          </button>

          <button
            type="button"
            onClick={handleShare}
            aria-label={`Share post by ${post.authorDisplayName}`}
            className="min-h-[40px] px-3 rounded-xl inline-flex items-center gap-1.5 text-sm text-zinc-400 hover:text-white hover:bg-white/5 transition-colors"
          >
            <Share2 className="w-4 h-4" />
            <span className="font-mono-num text-xs">{formatCompactCount(post.sharesCount)}</span>
          </button>
        </div>

        <button
          type="button"
          onClick={handleBookmark}
          aria-label={`Bookmark post by ${post.authorDisplayName}`}
          className={`min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl transition-colors ${
            post.isBookmarked
              ? 'text-[#A78BFA] bg-[#8B5CF6]/15'
              : 'text-zinc-400 hover:text-white hover:bg-white/5'
          }`}
        >
          <Bookmark className={`w-4 h-4 ${post.isBookmarked ? 'fill-[#8B5CF6] text-[#8B5CF6]' : ''}`} />
        </button>
      </div>

      {/* Comments & Replies */}
      {commentsOpen && (
        <div className="mt-4 pt-4 border-t border-white/[0.06] space-y-3.5">
          {loadingComments ? (
            <p className="text-xs text-zinc-500">Loading comments...</p>
          ) : topComments.length === 0 ? (
            <p className="text-xs text-zinc-500">No comments yet. Start the conversation below.</p>
          ) : (
            <div className="space-y-3">
              {topComments.map((comment) => {
                const replies = repliesByParent.get(comment.id) || [];
                return (
                  <div key={comment.id} className="space-y-2">
                    <div className="flex items-start gap-2.5">
                      <UserAvatar
                        src={comment.authorAvatarUrl}
                        name={comment.authorDisplayName}
                        size="xs"
                        className="mt-0.5"
                      />
                      <div className="flex-1 min-w-0 bg-[#08070D] border border-white/[0.06] rounded-xl px-3.5 py-2.5">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <button
                            type="button"
                            onClick={() => onOpenProfile(comment.authorUsername)}
                            className="font-semibold text-white hover:text-[#A78BFA] truncate"
                          >
                            {comment.authorDisplayName}
                          </button>
                          <span className="text-zinc-500 font-mono-num shrink-0">
                            {formatRelativeTime(comment.createdAt)}
                          </span>
                        </div>
                        <p className="text-sm text-zinc-200 mt-1 break-words">{comment.content}</p>
                        <button
                          type="button"
                          onClick={() => setReplyTo(comment)}
                          className="text-xs text-[#A78BFA] hover:text-white mt-1.5 inline-flex items-center gap-1"
                        >
                          <CornerDownRight className="w-3 h-3" />
                          <span>Reply</span>
                        </button>
                      </div>
                    </div>

                    {replies.map((reply) => (
                      <div key={reply.id} className="flex items-start gap-2.5 pl-8">
                        <UserAvatar
                          src={reply.authorAvatarUrl}
                          name={reply.authorDisplayName}
                          size="xs"
                          className="mt-0.5"
                        />
                        <div className="flex-1 min-w-0 bg-[#08070D] border border-white/[0.05] rounded-xl px-3 py-2">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <button
                              type="button"
                              onClick={() => onOpenProfile(reply.authorUsername)}
                              className="font-semibold text-white hover:text-[#A78BFA] truncate"
                            >
                              {reply.authorDisplayName}
                            </button>
                            <span className="text-zinc-500 font-mono-num shrink-0">
                              {formatRelativeTime(reply.createdAt)}
                            </span>
                          </div>
                          <p className="text-sm text-zinc-300 mt-1 break-words">{reply.content}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          )}

          <form onSubmit={handleAddComment} className="space-y-2">
            {replyTo && (
              <div className="flex items-center justify-between text-xs text-[#A78BFA] bg-[#8B5CF6]/10 px-3 py-1.5 rounded-lg">
                <span>Replying to {replyTo.authorDisplayName}</span>
                <button type="button" onClick={() => setReplyTo(null)} className="text-zinc-400 hover:text-white">
                  Cancel
                </button>
              </div>
            )}
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder={replyTo ? `Reply to ${replyTo.authorDisplayName}...` : 'Write a comment...'}
                aria-label="Write a comment"
                className="flex-1 bg-[#08070D] border border-white/10 focus:border-[#8B5CF6] rounded-xl px-3.5 py-2 text-sm text-white outline-none"
              />
              <button
                type="submit"
                disabled={submittingComment || !commentText.trim()}
                aria-label="Send comment"
                className="cm-glow-btn min-w-[40px] min-h-[40px] px-3.5 rounded-xl text-white flex items-center justify-center disabled:opacity-40"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
          </form>
        </div>
      )}
    </article>
  );
};
