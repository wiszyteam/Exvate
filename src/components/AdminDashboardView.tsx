import React, { useEffect, useState } from 'react';
import { Shield, Users, FileText, Film, Flag, Layers, RefreshCw } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatRelativeTime } from '../lib/domainRules';
import type { AdminOverview, UserProfile } from '../types';

interface AdminDashboardViewProps {
  currentUser: UserProfile | null;
  onToast: (message: string, type?: 'success' | 'error') => void;
}

export const AdminDashboardView: React.FC<AdminDashboardViewProps> = ({ currentUser, onToast }) => {
  const [data, setData] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'reports' | 'users' | 'posts' | 'videos' | 'communities' | 'audit'>('reports');

  function loadOverview() {
    setLoading(true);
    apiFetch<AdminOverview>('/api/admin/overview')
      .then((res) => setData(res))
      .catch((err) => onToast(err.message, 'error'))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    if (currentUser?.role === 'admin') {
      loadOverview();
    } else {
      setLoading(false);
    }
  }, [currentUser?.id, currentUser?.role]);

  if (!currentUser || currentUser.role !== 'admin') {
    return (
      <div className="cm-card-accent rounded-2xl p-10 text-center space-y-2">
        <Shield className="w-8 h-8 text-[#A78BFA] mx-auto" />
        <h2 className="font-display text-xl font-bold text-white">Restricted Access</h2>
        <p className="text-sm text-zinc-400">
          Only authorized ConnectMe administrators can view the moderation and platform governance console.
        </p>
      </div>
    );
  }

  async function setUserStatus(userId: string, status: 'active' | 'suspended' | 'banned') {
    try {
      await apiFetch(`/api/admin/users/${userId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      onToast(`User status updated to ${status}.`);
      loadOverview();
    } catch (err: any) {
      onToast(err.message, 'error');
    }
  }

  async function setPostStatus(postId: string, status: 'published' | 'hidden' | 'removed') {
    try {
      await apiFetch(`/api/admin/posts/${postId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      onToast(`Post updated to ${status}.`);
      loadOverview();
    } catch (err: any) {
      onToast(err.message, 'error');
    }
  }

  async function setVideoStatus(videoId: string, status: 'published' | 'removed') {
    try {
      await apiFetch(`/api/admin/videos/${videoId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      onToast(`Video updated to ${status}.`);
      loadOverview();
    } catch (err: any) {
      onToast(err.message, 'error');
    }
  }

  async function setCommunityStatus(commId: string, status: 'active' | 'archived') {
    try {
      await apiFetch(`/api/admin/communities/${commId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      onToast(`Community updated to ${status}.`);
      loadOverview();
    } catch (err: any) {
      onToast(err.message, 'error');
    }
  }

  async function resolveReport(reportId: string, status: 'resolved' | 'dismissed') {
    try {
      await apiFetch(`/api/admin/reports/${reportId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      onToast(`Report marked as ${status}.`);
      loadOverview();
    } catch (err: any) {
      onToast(err.message, 'error');
    }
  }

  return (
    <div className="space-y-5">
      <div className="cm-card-accent rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-xl font-bold text-white flex items-center gap-2">
            <Shield className="w-5 h-5 text-[#A78BFA] shrink-0" />
            <span>Administrator Console</span>
          </h1>
          <p className="text-sm text-zinc-400 mt-0.5">
            Platform statistics, account governance, content moderation, and report resolution.
          </p>
        </div>
        <button
          type="button"
          onClick={loadOverview}
          className="shrink-0 self-start sm:self-auto px-3.5 py-2 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-medium text-white inline-flex items-center gap-1.5"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh</span>
        </button>
      </div>

      {loading || !data ? (
        <div className="cm-card rounded-2xl p-10 text-center text-sm text-zinc-400">
          Loading platform telemetry...
        </div>
      ) : (
        <>
          {/* KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {[
              { label: 'Users', value: data.stats.totalUsers, icon: Users },
              { label: 'Posts', value: data.stats.totalPosts, icon: FileText },
              { label: 'Videos', value: data.stats.totalVideos, icon: Film },
              { label: 'Communities', value: data.stats.totalCommunities, icon: Layers },
              { label: 'Open Reports', value: data.stats.openReports, icon: Flag },
              { label: 'Messages', value: data.stats.totalMessages, icon: Shield },
            ].map((stat) => (
              <div key={stat.label} className="cm-card rounded-xl p-4 flex items-center justify-between gap-3">
                <div className="space-y-1">
                  <span className="text-xs text-zinc-400 whitespace-nowrap">{stat.label}</span>
                  <p className="font-mono-num text-2xl font-bold text-white">{stat.value}</p>
                </div>
                <stat.icon className="w-4 h-4 text-[#A78BFA]/70 shrink-0" />
              </div>
            ))}
          </div>

          {/* Section Switcher */}
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#110F1A] border border-white/10 overflow-x-auto">
            {(
              [
                { id: 'reports', label: `Reports (${data.reports.length})` },
                { id: 'users', label: `Users (${data.users.length})` },
                { id: 'posts', label: `Posts (${data.posts.length})` },
                { id: 'videos', label: `Videos (${data.videos.length})` },
                { id: 'communities', label: `Communities (${data.communities.length})` },
                { id: 'audit', label: 'Audit Log' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                  tab === item.id ? 'bg-[#8B5CF6] text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* Management Panels */}
          <div className="cm-card rounded-2xl overflow-hidden">
            {tab === 'reports' && (
              <div className="divide-y divide-white/[0.06]">
                {data.reports.length === 0 ? (
                  <p className="p-8 text-center text-sm text-zinc-400">No reports queued.</p>
                ) : (
                  data.reports.map((r) => (
                    <div key={r.id} className="p-4 flex flex-wrap items-center justify-between gap-4">
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex items-center gap-2 text-xs text-zinc-400">
                          <span className="font-semibold text-[#A78BFA] uppercase">{r.target_type}</span>
                          <span>·</span>
                          <span className="font-mono-num">{r.target_id}</span>
                          <span>·</span>
                          <span>Status: {r.status}</span>
                        </div>
                        <p className="text-sm text-white">{r.reason}</p>
                        <p className="text-xs text-zinc-500">
                          Reported by @{r.reporter_username} · {formatRelativeTime(r.created_at)}
                        </p>
                      </div>
                      {r.status === 'open' && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void resolveReport(r.id, 'resolved')}
                            className="px-3 py-1.5 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-semibold text-white"
                          >
                            Resolve
                          </button>
                          <button
                            type="button"
                            onClick={() => void resolveReport(r.id, 'dismissed')}
                            className="px-3 py-1.5 rounded-lg border border-white/15 text-xs text-zinc-300 hover:text-white"
                          >
                            Dismiss
                          </button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}

            {tab === 'users' && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-white/10 text-xs text-zinc-400">
                    <tr>
                      <th className="py-3 px-4">User</th>
                      <th className="py-3 px-4">Role</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {data.users.map((u) => (
                      <tr key={u.id} className="hover:bg-white/[0.02]">
                        <td className="py-3 px-4">
                          <p className="font-medium text-white">{u.display_name}</p>
                          <p className="text-xs text-zinc-400">@{u.username}</p>
                        </td>
                        <td className="py-3 px-4 text-xs text-zinc-300 capitalize">{u.role}</td>
                        <td className="py-3 px-4 text-xs">
                          <span
                            className={
                              u.status === 'active'
                                ? 'text-emerald-400'
                                : u.status === 'suspended'
                                  ? 'text-amber-400'
                                  : 'text-red-400'
                            }
                          >
                            {u.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                          {u.id !== currentUser.id && (
                            <>
                              <button
                                type="button"
                                onClick={() => void setUserStatus(u.id, 'active')}
                                className="px-2.5 py-1 rounded-lg border border-white/10 text-xs text-zinc-200 hover:bg-white/5"
                              >
                                Activate
                              </button>
                              <button
                                type="button"
                                onClick={() => void setUserStatus(u.id, 'suspended')}
                                className="px-2.5 py-1 rounded-lg border border-amber-500/30 text-xs text-amber-300 hover:bg-amber-500/10"
                              >
                                Suspend
                              </button>
                              <button
                                type="button"
                                onClick={() => void setUserStatus(u.id, 'banned')}
                                className="px-2.5 py-1 rounded-lg border border-red-500/30 text-xs text-red-300 hover:bg-red-500/10"
                              >
                                Ban
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {tab === 'posts' && (
              <div className="divide-y divide-white/[0.06]">
                {data.posts.map((p) => (
                  <div key={p.id} className="p-4 flex flex-wrap items-center justify-between gap-4">
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="text-xs text-zinc-400">
                        @{p.author_username} · Status: <span className="text-white">{p.status}</span>
                      </p>
                      <p className="text-sm text-zinc-200 line-clamp-2">{p.content}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void setPostStatus(p.id, 'published')}
                        className="px-2.5 py-1 rounded-lg border border-white/10 text-xs text-zinc-200 hover:bg-white/5"
                      >
                        Publish
                      </button>
                      <button
                        type="button"
                        onClick={() => void setPostStatus(p.id, 'hidden')}
                        className="px-2.5 py-1 rounded-lg border border-amber-500/30 text-xs text-amber-300 hover:bg-amber-500/10"
                      >
                        Hide
                      </button>
                      <button
                        type="button"
                        onClick={() => void setPostStatus(p.id, 'removed')}
                        className="px-2.5 py-1 rounded-lg border border-red-500/30 text-xs text-red-300 hover:bg-red-500/10"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {tab === 'videos' && (
              <div className="divide-y divide-white/[0.06]">
                {data.videos.map((v) => (
                  <div key={v.id} className="p-4 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-medium text-white">{v.title}</p>
                      <p className="text-xs text-zinc-400">
                        @{v.author_username} · Status: {v.status}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void setVideoStatus(v.id, 'published')}
                        className="px-2.5 py-1 rounded-lg border border-white/10 text-xs text-zinc-200 hover:bg-white/5"
                      >
                        Publish
                      </button>
                      <button
                        type="button"
                        onClick={() => void setVideoStatus(v.id, 'removed')}
                        className="px-2.5 py-1 rounded-lg border border-red-500/30 text-xs text-red-300 hover:bg-red-500/10"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {tab === 'communities' && (
              <div className="divide-y divide-white/[0.06]">
                {data.communities.map((c) => (
                  <div key={c.id} className="p-4 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-medium text-white">{c.name}</p>
                      <p className="text-xs text-zinc-400">
                        Owner @{c.owner_username} · {c.members_count} members · Status: {c.status}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void setCommunityStatus(c.id, 'active')}
                        className="px-2.5 py-1 rounded-lg border border-white/10 text-xs text-zinc-200 hover:bg-white/5"
                      >
                        Active
                      </button>
                      <button
                        type="button"
                        onClick={() => void setCommunityStatus(c.id, 'archived')}
                        className="px-2.5 py-1 rounded-lg border border-amber-500/30 text-xs text-amber-300 hover:bg-amber-500/10"
                      >
                        Archive
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {tab === 'audit' && (
              <div className="divide-y divide-white/[0.06]">
                {data.moderationActions.length === 0 ? (
                  <p className="p-8 text-center text-sm text-zinc-400">No moderation actions recorded yet.</p>
                ) : (
                  data.moderationActions.map((m) => (
                    <div key={m.id} className="p-3.5 flex items-center justify-between text-xs">
                      <div>
                        <span className="text-white font-medium">@{m.admin_username}</span>{' '}
                        <span className="text-[#A78BFA]">{m.action}</span>{' '}
                        <span className="text-zinc-400">
                          on {m.target_type} ({m.target_id})
                        </span>
                      </div>
                      <span className="text-zinc-500 font-mono-num">{formatRelativeTime(m.created_at)}</span>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
