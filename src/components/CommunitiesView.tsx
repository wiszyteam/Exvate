import React, { useEffect, useState } from 'react';
import { Plus, Users, ShieldCheck, ArrowLeft, UserPlus, X, Send, Settings } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatCompactCount } from '../lib/domainRules';
import {
  applyPostEngagement,
  mergeBroadcastPost,
  mergeCommunity,
  removeById,
  upsertById,
  type WsCommunityEvent,
  type WsPostEvent,
} from '../lib/realtime';
import type { CommentItem, CommunityItem, CommunityMember, PostItem, UserProfile } from '../types';
import { UserAvatar } from './UserAvatar';
import { PostCard } from './PostCard';

interface CommunitiesViewProps {
  currentUser: UserProfile | null;
  selectedCommunityId: string | null;
  wsCommunityEvent?: WsCommunityEvent | null;
  wsPostEvent?: WsPostEvent | null;
  onSelectCommunity: (id: string | null) => void;
  onRequireAuth: () => void;
  onOpenProfile: (username: string) => void;
  onHashtagClick: (tag: string) => void;
  onReport: (target: { targetType: 'post' | 'user' | 'community'; targetId: string; label: string }) => void;
  onToast: (message: string, type?: 'success' | 'error') => void;
}

export const CommunitiesView: React.FC<CommunitiesViewProps> = ({
  currentUser,
  selectedCommunityId,
  wsCommunityEvent,
  wsPostEvent,
  onSelectCommunity,
  onRequireAuth,
  onOpenProfile,
  onHashtagClick,
  onReport,
  onToast,
}) => {
  const [communities, setCommunities] = useState<CommunityItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [detail, setDetail] = useState<{
    community: CommunityItem;
    members: CommunityMember[];
    posts: PostItem[];
  } | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [incomingComment, setIncomingComment] = useState<{
    seq: number;
    comment: CommentItem;
  } | null>(null);

  // Create community modal
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [rules, setRules] = useState('');
  const [creating, setCreating] = useState(false);

  // Community post composer
  const [postText, setPostText] = useState('');
  const [posting, setPosting] = useState(false);

  // Invite user modal
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteUsername, setInviteUsername] = useState('');

  // Edit rules modal
  const [editRulesOpen, setEditRulesOpen] = useState(false);
  const [editDesc, setEditDesc] = useState('');
  const [editRules, setEditRules] = useState('');

  useEffect(() => {
    setLoading(true);
    apiFetch<{ communities: CommunityItem[] }>('/api/communities')
      .then((res) => setCommunities(res.communities))
      .catch((err) => onToast(err.message, 'error'))
      .finally(() => setLoading(false));
  }, [currentUser?.id]);

  useEffect(() => {
    if (!selectedCommunityId) {
      setDetail(null);
      return;
    }
    setLoadingDetail(true);
    apiFetch<{ community: CommunityItem; members: CommunityMember[]; posts: PostItem[] }>(
      `/api/communities/${selectedCommunityId}`,
    )
      .then((res) => {
        setDetail(res);
        setEditDesc(res.community.description);
        setEditRules(res.community.rules);
      })
      .catch((err) => onToast(err.message, 'error'))
      .finally(() => setLoadingDetail(false));
  }, [selectedCommunityId, currentUser?.id]);

  useEffect(() => {
    if (!wsCommunityEvent) return;
    const incoming = wsCommunityEvent.payload.community;
    setCommunities((prev) => mergeCommunity(prev, incoming));
    setDetail((prev) =>
      prev && prev.community.id === incoming.id
        ? {
            ...prev,
            community: {
              ...incoming,
              myRole: prev.community.myRole,
              isMember: prev.community.isMember,
            },
          }
        : prev,
    );
  }, [wsCommunityEvent?.seq]);

  useEffect(() => {
    if (!wsPostEvent) return;
    if (wsPostEvent.type === 'post:created' || wsPostEvent.type === 'post:updated') {
      const incoming = wsPostEvent.payload.post;
      setDetail((prev) =>
        prev && incoming.communityId === prev.community.id
          ? { ...prev, posts: mergeBroadcastPost(prev.posts, incoming, currentUser?.id, 'all', null) }
          : prev,
      );
    } else if (wsPostEvent.type === 'post:deleted') {
      setDetail((prev) =>
        prev ? { ...prev, posts: removeById(prev.posts, wsPostEvent.payload.postId) } : prev,
      );
    } else if (wsPostEvent.type === 'post:engagement') {
      const patch = wsPostEvent.payload;
      setDetail((prev) =>
        prev ? { ...prev, posts: applyPostEngagement(prev.posts, patch) } : prev,
      );
      if (patch.comment) {
        setIncomingComment({ seq: wsPostEvent.seq, comment: patch.comment });
      }
    }
  }, [wsPostEvent?.seq, currentUser?.id]);

  async function handleCreateCommunity(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await apiFetch<{ community: CommunityItem }>('/api/communities', {
        method: 'POST',
        body: JSON.stringify({ name, description, rules }),
      });
      setCommunities((prev) => upsertById(prev, res.community, 'start'));
      setCreateOpen(false);
      setName('');
      setDescription('');
      setRules('');
      onSelectCommunity(res.community.id);
      onToast(`Created community "${res.community.name}".`);
    } catch (err: any) {
      onToast(err.message, 'error');
    } finally {
      setCreating(false);
    }
  }

  async function handleJoinToggle(communityId: string) {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      const res = await apiFetch<{ joined: boolean }>(`/api/communities/${communityId}/join`, {
        method: 'POST',
      });
      setCommunities((prev) =>
        prev.map((c) =>
          c.id === communityId
            ? {
                ...c,
                isMember: res.joined,
                membersCount: c.membersCount + (res.joined ? 1 : -1),
              }
            : c,
        ),
      );
      if (detail && detail.community.id === communityId) {
        const refreshed = await apiFetch<{
          community: CommunityItem;
          members: CommunityMember[];
          posts: PostItem[];
        }>(`/api/communities/${communityId}`);
        setDetail(refreshed);
      }
      onToast(res.joined ? 'Joined community.' : 'Left community.');
    } catch (err: any) {
      onToast(err.message, 'error');
    }
  }

  async function handleCommunityPost(e: React.FormEvent) {
    e.preventDefault();
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    if (!detail || !postText.trim()) return;
    setPosting(true);
    try {
      const res = await apiFetch<{ post: PostItem }>('/api/posts', {
        method: 'POST',
        body: JSON.stringify({
          content: postText.trim(),
          communityId: detail.community.id,
        }),
      });
      setDetail((prev) =>
        prev ? { ...prev, posts: upsertById(prev.posts, res.post, 'start') } : prev,
      );
      setPostText('');
      onToast('Published to community.');
    } catch (err: any) {
      onToast(err.message, 'error');
    } finally {
      setPosting(false);
    }
  }

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    if (!detail || !inviteUsername.trim()) return;
    try {
      await apiFetch(`/api/communities/${detail.community.id}/invite`, {
        method: 'POST',
        body: JSON.stringify({ username: inviteUsername.trim() }),
      });
      setInviteOpen(false);
      setInviteUsername('');
      onToast(`Invited @${inviteUsername.trim().replace(/^@/, '')}.`);
    } catch (err: any) {
      onToast(err.message, 'error');
    }
  }

  async function handleToggleModerator(member: CommunityMember) {
    if (!detail) return;
    const nextRole = member.role === 'moderator' ? 'member' : 'moderator';
    try {
      await apiFetch(`/api/communities/${detail.community.id}/moderators`, {
        method: 'POST',
        body: JSON.stringify({ userId: member.userId, role: nextRole }),
      });
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              members: prev.members.map((m) =>
                m.userId === member.userId ? { ...m, role: nextRole } : m,
              ),
            }
          : prev,
      );
      onToast(
        nextRole === 'moderator'
          ? `Appointed @${member.username} as moderator.`
          : `Removed moderator role from @${member.username}.`,
      );
    } catch (err: any) {
      onToast(err.message, 'error');
    }
  }

  async function handleSaveRules(e: React.FormEvent) {
    e.preventDefault();
    if (!detail) return;
    try {
      await apiFetch(`/api/communities/${detail.community.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ description: editDesc, rules: editRules }),
      });
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              community: { ...prev.community, description: editDesc, rules: editRules },
            }
          : prev,
      );
      setEditRulesOpen(false);
      onToast('Community guidelines updated.');
    } catch (err: any) {
      onToast(err.message, 'error');
    }
  }

  if (selectedCommunityId) {
    return (
      <div className="space-y-5">
        <button
          type="button"
          onClick={() => onSelectCommunity(null)}
          className="inline-flex items-center gap-2 text-sm text-zinc-300 hover:text-white"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>All Communities</span>
        </button>

        {loadingDetail || !detail ? (
          <div className="cm-card rounded-2xl p-10 text-center text-sm text-zinc-400">
            Loading community...
          </div>
        ) : (
          <>
            <div className="cm-card-accent rounded-2xl overflow-hidden">
              <div className="h-40 bg-[#08070D] relative">
                {detail.community.coverUrl && (
                  <img
                    src={detail.community.coverUrl}
                    alt={detail.community.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-[#110F1A] via-black/40 to-transparent" />
              </div>

              <div className="p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <h1 className="font-display text-2xl font-bold text-white">{detail.community.name}</h1>
                    <p className="text-xs text-zinc-400 font-mono-num">
                      {formatCompactCount(detail.community.membersCount)} members · /{detail.community.slug}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => {
                        if (!currentUser) {
                          onRequireAuth();
                          return;
                        }
                        setInviteOpen(true);
                      }}
                      className="px-3.5 py-2 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-medium text-white inline-flex items-center gap-1.5"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>Invite</span>
                    </button>

                    {(detail.community.myRole === 'owner' || detail.community.myRole === 'moderator') && (
                      <button
                        type="button"
                        onClick={() => setEditRulesOpen(true)}
                        className="px-3.5 py-2 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-medium text-white inline-flex items-center gap-1.5"
                      >
                        <Settings className="w-3.5 h-3.5" />
                        <span>Manage Rules</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => void handleJoinToggle(detail.community.id)}
                      className={`px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap ${
                        detail.community.isMember
                          ? 'border border-white/15 bg-white/5 text-zinc-200 hover:bg-white/10'
                          : 'cm-glow-btn text-white'
                      }`}
                    >
                      {detail.community.isMember ? 'Joined' : 'Join Community'}
                    </button>
                  </div>
                </div>

                <p className="text-sm text-zinc-300 leading-relaxed">{detail.community.description}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-[1fr_280px] gap-5 items-start">
              {/* Community Feed */}
              <div className="space-y-4">
                <form onSubmit={handleCommunityPost} className="cm-card rounded-2xl p-4 space-y-3">
                  <textarea
                    value={postText}
                    onChange={(e) => setPostText(e.target.value)}
                    rows={2}
                    placeholder={`Publish a post in ${detail.community.name}...`}
                    aria-label="Community post message"
                    className="w-full bg-[#08070D] border border-white/10 focus:border-[#8B5CF6] rounded-xl p-3 text-sm text-white outline-none resize-none"
                  />
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={posting || !postText.trim()}
                      className="cm-glow-btn px-4 py-2 rounded-xl text-xs font-semibold text-white inline-flex items-center gap-1.5 disabled:opacity-45"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{posting ? 'Publishing...' : 'Post to Community'}</span>
                    </button>
                  </div>
                </form>

                {detail.posts.length === 0 ? (
                  <div className="cm-card rounded-2xl p-8 text-center text-sm text-zinc-400">
                    No posts in this community yet.
                  </div>
                ) : (
                  detail.posts.map((post) => (
                    <PostCard
                      key={post.id}
                      post={post}
                      currentUser={currentUser}
                      incomingComment={incomingComment}
                      onRequireAuth={onRequireAuth}
                      onOpenProfile={onOpenProfile}
                      onHashtagClick={onHashtagClick}
                      onPostUpdated={(u) =>
                        setDetail((prev) =>
                          prev
                            ? { ...prev, posts: prev.posts.map((p) => (p.id === u.id ? u : p)) }
                            : prev,
                        )
                      }
                      onPostDeleted={(id) =>
                        setDetail((prev) =>
                          prev ? { ...prev, posts: prev.posts.filter((p) => p.id !== id) } : prev,
                        )
                      }
                      onReport={(t) => onReport(t)}
                      onToast={onToast}
                    />
                  ))
                )}
              </div>

              {/* Rules & Members Sidebar */}
              <div className="space-y-4">
                <div className="cm-card rounded-2xl p-4 space-y-2">
                  <h2 className="font-display text-sm font-bold text-white">Community Guidelines</h2>
                  <p className="text-xs text-zinc-300 whitespace-pre-line leading-relaxed">
                    {detail.community.rules || 'Respect all creators and follow ConnectMe guidelines.'}
                  </p>
                </div>

                <div className="cm-card rounded-2xl p-4 space-y-3">
                  <h2 className="font-display text-sm font-bold text-white">
                    Members ({detail.members.length})
                  </h2>
                  <div className="space-y-2.5 max-h-80 overflow-y-auto">
                    {detail.members.map((m) => (
                      <div key={m.userId} className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenProfile(m.username)}
                          className="flex items-center gap-2.5 min-w-0 text-left"
                        >
                          <UserAvatar src={m.avatarUrl} name={m.displayName} size="xs" />
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-white truncate">{m.displayName}</p>
                            <p className="text-[11px] text-zinc-400 capitalize">{m.role}</p>
                          </div>
                        </button>

                        {detail.community.myRole === 'owner' && m.role !== 'owner' && (
                          <button
                            type="button"
                            onClick={() => void handleToggleModerator(m)}
                            title={m.role === 'moderator' ? 'Remove moderator' : 'Appoint moderator'}
                            className="text-[11px] text-[#A78BFA] hover:text-white inline-flex items-center gap-1 shrink-0"
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>{m.role === 'moderator' ? 'Mod' : 'Make Mod'}</span>
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </>
        )}

        {/* Invite Modal */}
        {inviteOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="invite-modal-title"
          >
            <div className="w-full max-w-sm cm-card-accent rounded-2xl p-5 relative space-y-4">
              <button
                type="button"
                onClick={() => setInviteOpen(false)}
                aria-label="Close invite dialog"
                className="absolute top-3.5 right-3.5 min-w-[36px] min-h-[36px] flex items-center justify-center text-zinc-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
              <h3 id="invite-modal-title" className="font-display text-lg font-bold text-white">
                Invite Member
              </h3>
              <form onSubmit={handleInvite} className="space-y-3">
                <div>
                  <label htmlFor="invite-handle" className="block text-xs text-zinc-300 mb-1">
                    Username
                  </label>
                  <input
                    id="invite-handle"
                    type="text"
                    required
                    value={inviteUsername}
                    onChange={(e) => setInviteUsername(e.target.value)}
                    placeholder="member.handle"
                    className="w-full bg-[#08070D] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none"
                  />
                </div>
                <button type="submit" className="w-full cm-glow-btn py-2.5 rounded-xl text-sm font-semibold text-white">
                  Send Invitation
                </button>
              </form>
            </div>
          </div>
        )}

        {/* Edit Rules Modal */}
        {editRulesOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-rules-title"
          >
            <div className="w-full max-w-md cm-card-accent rounded-2xl p-6 relative space-y-4">
              <button
                type="button"
                onClick={() => setEditRulesOpen(false)}
                aria-label="Close manage rules dialog"
                className="absolute top-4 right-4 min-w-[36px] min-h-[36px] flex items-center justify-center text-zinc-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
              <h3 id="edit-rules-title" className="font-display text-lg font-bold text-white">
                Manage Community Guidelines
              </h3>
              <form onSubmit={handleSaveRules} className="space-y-3.5">
                <div>
                  <label htmlFor="comm-edit-desc" className="block text-xs text-zinc-300 mb-1">
                    Description
                  </label>
                  <textarea
                    id="comm-edit-desc"
                    rows={2}
                    value={editDesc}
                    onChange={(e) => setEditDesc(e.target.value)}
                    className="w-full bg-[#08070D] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="comm-edit-rules" className="block text-xs text-zinc-300 mb-1">
                    Community Rules
                  </label>
                  <textarea
                    id="comm-edit-rules"
                    rows={4}
                    value={editRules}
                    onChange={(e) => setEditRules(e.target.value)}
                    className="w-full bg-[#08070D] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditRulesOpen(false)}
                    className="px-4 py-2 text-sm text-zinc-300"
                  >
                    Cancel
                  </button>
                  <button type="submit" className="cm-glow-btn px-4 py-2 rounded-xl text-sm font-semibold text-white">
                    Save Changes
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="cm-card-accent rounded-2xl p-5 flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-display text-xl font-bold text-white">Communities</h1>
          <p className="text-sm text-zinc-400 mt-0.5">
            Join focused creative spaces, share discussions, and collaborate worldwide.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            if (!currentUser) {
              onRequireAuth();
              return;
            }
            setCreateOpen(true);
          }}
          className="cm-glow-btn px-4 py-2.5 rounded-xl text-sm font-semibold text-white inline-flex items-center gap-2 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Create Community</span>
        </button>
      </div>

      {loading ? (
        <div className="cm-card rounded-2xl p-10 text-center text-sm text-zinc-400">
          Loading communities...
        </div>
      ) : communities.length === 0 ? (
        <div className="cm-card rounded-2xl p-10 text-center space-y-3">
          <h3 className="font-display text-base font-semibold text-white">No communities yet</h3>
          <p className="text-sm text-zinc-400">
            Create the first community space — new communities appear here in real time.
          </p>
          <button
            type="button"
            onClick={() => {
              if (!currentUser) {
                onRequireAuth();
                return;
              }
              setCreateOpen(true);
            }}
            className="cm-glow-btn px-4 py-2 rounded-xl text-xs font-semibold text-white inline-flex items-center gap-2"
          >
            <Plus className="w-4 h-4" />
            <span>Create First Community</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {communities.map((comm) => (
            <article key={comm.id} className="cm-card rounded-2xl overflow-hidden flex flex-col justify-between">
              <div>
                <div className="h-28 bg-[#08070D] relative">
                  {comm.coverUrl && (
                    <img
                      src={comm.coverUrl}
                      alt={comm.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-[#110F1A] via-black/30 to-transparent" />
                </div>
                <div className="p-4 space-y-2">
                  <button
                    type="button"
                    onClick={() => onSelectCommunity(comm.id)}
                    className="font-display text-base font-bold text-white hover:text-[#A78BFA] text-left block"
                  >
                    {comm.name}
                  </button>
                  <p className="text-xs text-zinc-400 line-clamp-2">{comm.description}</p>
                </div>
              </div>

              <div className="px-4 pb-4 pt-2 flex items-center justify-between gap-3">
                <span className="text-xs text-zinc-400 inline-flex items-center gap-1.5 font-mono-num">
                  <Users className="w-3.5 h-3.5 text-[#A78BFA]" />
                  <span>{formatCompactCount(comm.membersCount)} members</span>
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectCommunity(comm.id)}
                    className="px-3 py-1.5 rounded-lg border border-white/10 text-xs text-zinc-200 hover:bg-white/5"
                  >
                    Open
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleJoinToggle(comm.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                      comm.isMember
                        ? 'bg-white/10 text-white'
                        : 'bg-[#8B5CF6] text-white hover:bg-[#7C3AED]'
                    }`}
                  >
                    {comm.isMember ? 'Joined' : 'Join'}
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-community-title"
        >
          <div className="w-full max-w-md cm-card-accent rounded-2xl p-6 relative">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              aria-label="Close create community dialog"
              className="absolute top-4 right-4 min-w-[36px] min-h-[36px] flex items-center justify-center text-zinc-400 hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>
            <h2 id="create-community-title" className="font-display text-lg font-bold text-white">
              Create a Community
            </h2>
            <form onSubmit={handleCreateCommunity} className="mt-4 space-y-3.5">
              <div>
                <label htmlFor="comm-name" className="block text-xs text-zinc-300 mb-1">
                  Community name
                </label>
                <input
                  id="comm-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Generative Sound Lab"
                  className="w-full bg-[#08070D] border border-white/10 focus:border-[#8B5CF6] rounded-xl px-3.5 py-2.5 text-sm text-white outline-none"
                />
              </div>
              <div>
                <label htmlFor="comm-desc" className="block text-xs text-zinc-300 mb-1">
                  Description
                </label>
                <textarea
                  id="comm-desc"
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="What brings members together?"
                  className="w-full bg-[#08070D] border border-white/10 focus:border-[#8B5CF6] rounded-xl px-3.5 py-2.5 text-sm text-white outline-none"
                />
              </div>
              <div>
                <label htmlFor="comm-rules" className="block text-xs text-zinc-300 mb-1">
                  Community Rules
                </label>
                <textarea
                  id="comm-rules"
                  rows={3}
                  value={rules}
                  onChange={(e) => setRules(e.target.value)}
                  placeholder="1. Be respectful..."
                  className="w-full bg-[#08070D] border border-white/10 focus:border-[#8B5CF6] rounded-xl px-3.5 py-2.5 text-sm text-white outline-none"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 text-sm text-zinc-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="cm-glow-btn px-4 py-2 rounded-xl text-sm font-semibold text-white"
                >
                  {creating ? 'Creating...' : 'Create Community'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
