import React, { useEffect, useState } from 'react';
import {
  MapPin,
  Edit3,
  MessageSquare,
  UserPlus,
  UserCheck,
  Ban,
  Flag,
  Lock,
  ShieldCheck,
  Upload,
  X,
  LogOut,
  MailCheck,
} from 'lucide-react';
import { apiFetch, uploadMedia } from '../lib/api';
import { formatCompactCount } from '../lib/domainRules';
import type { MessagePermission, PostItem, UserProfile, VideoItem } from '../types';
import { UserAvatar } from './UserAvatar';
import { PostCard } from './PostCard';

interface ProfileViewProps {
  username: string | null;
  currentUser: UserProfile | null;
  onRequireAuth: () => void;
  onVerifyEmail: () => void;
  onUserUpdated: (user: UserProfile) => void;
  onOpenProfile: (username: string) => void;
  onOpenCommunity: (communityId: string) => void;
  onStartMessage: (userId: string) => void;
  onHashtagClick: (tag: string) => void;
  onOpenVideos: () => void;
  onLogout: () => void;
  onReport: (target: { targetType: 'user' | 'post'; targetId: string; label: string }) => void;
  onToast: (message: string, type?: 'success' | 'error') => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  username,
  currentUser,
  onRequireAuth,
  onVerifyEmail,
  onUserUpdated,
  onOpenProfile,
  onOpenCommunity,
  onStartMessage,
  onHashtagClick,
  onOpenVideos,
  onLogout,
  onReport,
  onToast,
}) => {
  const targetHandle = username || currentUser?.username || null;
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [canViewPrivate, setCanViewPrivate] = useState(true);
  const [posts, setPosts] = useState<PostItem[]>([]);
  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [galleryTab, setGalleryTab] = useState<'posts' | 'videos'>('posts');

  const [editOpen, setEditOpen] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [bio, setBio] = useState('');
  const [location, setLocation] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  const [isPrivate, setIsPrivate] = useState(false);
  const [messagePermission, setMessagePermission] = useState<MessagePermission>('everyone');
  const [uploadingField, setUploadingField] = useState<'avatar' | 'cover' | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!targetHandle) {
      setLoading(false);
      setProfile(null);
      return;
    }
    setLoading(true);
    apiFetch<{
      profile: UserProfile;
      canViewPrivate: boolean;
      posts: PostItem[];
      videos: VideoItem[];
    }>(`/api/users/${encodeURIComponent(targetHandle)}`)
      .then((res) => {
        setProfile(res.profile);
        setCanViewPrivate(res.canViewPrivate);
        setPosts(res.posts);
        setVideos(res.videos);
      })
      .catch((err) => onToast(err.message, 'error'))
      .finally(() => setLoading(false));
  }, [targetHandle, currentUser?.id]);

  if (!targetHandle) {
    return (
      <div className="cm-card-accent rounded-2xl p-10 text-center space-y-3">
        <h2 className="font-display text-xl font-bold text-white">Your ConnectMe Profile</h2>
        <p className="text-sm text-zinc-400">
          Sign in or register to customize your profile, cover photo, privacy controls, and gallery.
        </p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="cm-glow-btn px-5 py-2.5 rounded-xl text-sm font-semibold text-white"
        >
          Sign In or Register
        </button>
      </div>
    );
  }

  if (loading || !profile) {
    return (
      <div className="cm-card rounded-2xl p-10 text-center text-sm text-zinc-400">
        Loading profile...
      </div>
    );
  }

  const isSelf = currentUser?.id === profile.id;

  function openEditModal() {
    if (!profile) return;
    setDisplayName(profile.displayName);
    setEditUsername(profile.username);
    setBio(profile.bio);
    setLocation(profile.location);
    setAvatarUrl(profile.avatarUrl);
    setCoverUrl(profile.coverUrl);
    setIsPrivate(profile.isPrivate);
    setMessagePermission(profile.messagePermission);
    setEditOpen(true);
  }

  async function handleImageUpload(field: 'avatar' | 'cover', e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingField(field);
    try {
      const res = await uploadMedia(file);
      if (field === 'avatar') setAvatarUrl(res.url);
      else setCoverUrl(res.url);
      onToast(`${field === 'avatar' ? 'Profile picture' : 'Cover photo'} uploaded.`);
    } catch (err: any) {
      onToast(err.message, 'error');
    } finally {
      setUploadingField(null);
    }
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/profile', {
        method: 'PUT',
        body: JSON.stringify({
          displayName,
          username: editUsername,
          bio,
          location,
          avatarUrl,
          coverUrl,
          isPrivate,
          messagePermission,
        }),
      });
      setProfile(res.user);
      onUserUpdated(res.user);
      setEditOpen(false);
      onToast('Profile and privacy settings saved.');
    } catch (err: any) {
      onToast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleFollowToggle() {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      const res = await apiFetch<{ following: boolean }>(`/api/users/${profile!.id}/follow`, {
        method: 'POST',
      });
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              isFollowing: res.following,
              followersCount: prev.followersCount + (res.following ? 1 : -1),
            }
          : prev,
      );
      onToast(res.following ? `Following @${profile!.username}` : `Unfollowed @${profile!.username}`);
    } catch (err: any) {
      onToast(err.message, 'error');
    }
  }

  async function handleBlockToggle() {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      const res = await apiFetch<{ blocked: boolean }>(`/api/users/${profile!.id}/block`, {
        method: 'POST',
      });
      setProfile((prev) =>
        prev ? { ...prev, isBlocked: res.blocked, isFollowing: res.blocked ? false : prev.isFollowing } : prev,
      );
      onToast(res.blocked ? `Blocked @${profile!.username}` : `Unblocked @${profile!.username}`);
    } catch (err: any) {
      onToast(err.message, 'error');
    }
  }

  return (
    <div className="space-y-5">
      {/* Cover & Identity Card */}
      <div className="cm-card-accent rounded-2xl overflow-hidden">
        <div className="h-44 sm:h-52 bg-gradient-to-br from-[#231942] via-[#120F1D] to-[#08070D] relative">
          {profile.coverUrl && (
            <img
              src={profile.coverUrl}
              alt={`${profile.displayName} cover`}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#110F1A] via-transparent to-black/25" />
        </div>

        <div className="px-5 pb-5">
          <div className="flex flex-wrap items-end justify-between gap-4 -mt-12 relative z-10">
            <UserAvatar
              src={profile.avatarUrl}
              name={profile.displayName}
              size="xl"
              ring
              online={profile.online}
            />

            <div className="flex items-center gap-2 flex-wrap pt-2">
              {isSelf ? (
                <>
                  {!currentUser?.emailVerified && currentUser?.email && (
                    <button
                      type="button"
                      onClick={onVerifyEmail}
                      className="px-3.5 py-2 rounded-xl border border-[#8B5CF6]/50 bg-[#8B5CF6]/15 text-xs font-semibold text-[#A78BFA] hover:text-white inline-flex items-center gap-1.5"
                    >
                      <MailCheck className="w-3.5 h-3.5" />
                      <span>Verify Email</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={openEditModal}
                    className="cm-glow-btn px-4 py-2 rounded-xl text-xs font-semibold text-white inline-flex items-center gap-1.5"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit Profile</span>
                  </button>
                  <button
                    type="button"
                    onClick={onLogout}
                    className="px-3.5 py-2 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-medium text-zinc-200 inline-flex items-center gap-1.5"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign Out</span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => void handleFollowToggle()}
                    className={`px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ${
                      profile.isFollowing
                        ? 'border border-white/15 bg-white/10 text-white'
                        : 'cm-glow-btn text-white'
                    }`}
                  >
                    {profile.isFollowing ? (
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

                  <button
                    type="button"
                    onClick={() => {
                      if (!currentUser) {
                        onRequireAuth();
                        return;
                      }
                      onStartMessage(profile.id);
                    }}
                    className="px-3.5 py-2 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-medium text-white inline-flex items-center gap-1.5"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>Message</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleBlockToggle()}
                    aria-label={profile.isBlocked ? 'Unblock user' : 'Block user'}
                    className="px-3 py-2 rounded-xl border border-white/15 bg-white/5 hover:bg-red-500/15 text-xs text-zinc-300 hover:text-red-200 inline-flex items-center gap-1.5"
                  >
                    <Ban className="w-3.5 h-3.5" />
                    <span>{profile.isBlocked ? 'Unblock' : 'Block'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (!currentUser) {
                        onRequireAuth();
                        return;
                      }
                      onReport({
                        targetType: 'user',
                        targetId: profile.id,
                        label: `@${profile.username}`,
                      });
                    }}
                    aria-label="Report user"
                    className="min-w-[36px] min-h-[36px] rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 flex items-center justify-center text-zinc-300"
                  >
                    <Flag className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="mt-4 space-y-2">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="font-display text-2xl font-bold text-white">{profile.displayName}</h1>
              {profile.role === 'admin' && (
                <span className="inline-flex items-center gap-1 text-xs text-[#A78BFA] font-medium">
                  <ShieldCheck className="w-4 h-4" />
                  <span>Admin</span>
                </span>
              )}
              {profile.isPrivate && (
                <span className="inline-flex items-center gap-1 text-xs text-zinc-400">
                  <Lock className="w-3.5 h-3.5" />
                  <span>Private</span>
                </span>
              )}
            </div>

            <p className="text-sm text-zinc-400">@{profile.username}</p>

            {profile.bio && <p className="text-sm text-zinc-200 leading-relaxed max-w-2xl">{profile.bio}</p>}

            <div className="flex items-center flex-wrap gap-4 pt-1 text-xs text-zinc-400">
              {profile.location && (
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-[#A78BFA]" />
                  <span>{profile.location}</span>
                </span>
              )}
              <span className="font-mono-num">
                <strong className="text-white">{formatCompactCount(profile.followersCount)}</strong> Followers
              </span>
              <span className="font-mono-num">
                <strong className="text-white">{formatCompactCount(profile.followingCount)}</strong> Following
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Posts & Videos Gallery */}
      {!canViewPrivate ? (
        <div className="cm-card rounded-2xl p-10 text-center space-y-2">
          <Lock className="w-7 h-7 text-[#A78BFA] mx-auto" />
          <h2 className="font-display text-base font-bold text-white">This account is private</h2>
          <p className="text-sm text-zinc-400">Follow @{profile.username} to view their posts and video gallery.</p>
        </div>
      ) : (
        <>
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#110F1A] border border-white/10">
            <button
              type="button"
              onClick={() => setGalleryTab('posts')}
              className={`px-4 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                galleryTab === 'posts' ? 'bg-[#8B5CF6] text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              Posts ({posts.length})
            </button>
            <button
              type="button"
              onClick={() => setGalleryTab('videos')}
              className={`px-4 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                galleryTab === 'videos' ? 'bg-[#8B5CF6] text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              Video Gallery ({videos.length})
            </button>
          </div>

          {galleryTab === 'posts' ? (
            posts.length === 0 ? (
              <div className="cm-card rounded-2xl p-8 text-center text-sm text-zinc-400">
                No posts shared yet.
              </div>
            ) : (
              <div className="space-y-4">
                {posts.map((post) => (
                  <PostCard
                    key={post.id}
                    post={post}
                    currentUser={currentUser}
                    onRequireAuth={onRequireAuth}
                    onOpenProfile={onOpenProfile}
                    onOpenCommunity={onOpenCommunity}
                    onHashtagClick={onHashtagClick}
                    onPostUpdated={(u) => setPosts((prev) => prev.map((p) => (p.id === u.id ? u : p)))}
                    onPostDeleted={(id) => setPosts((prev) => prev.filter((p) => p.id !== id))}
                    onReport={(t) => onReport(t)}
                    onToast={onToast}
                  />
                ))}
              </div>
            )
          ) : videos.length === 0 ? (
            <div className="cm-card rounded-2xl p-8 text-center text-sm text-zinc-400">
              No videos uploaded yet.
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {videos.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={onOpenVideos}
                  className="rounded-xl overflow-hidden bg-black border border-white/10 hover:border-[#8B5CF6]/60 text-left relative aspect-[9/12]"
                >
                  <video src={v.videoUrl} muted playsInline preload="metadata" className="w-full h-full object-cover" />
                  <div className="cm-on-dark absolute inset-x-0 bottom-0 p-2.5 bg-gradient-to-t from-black/85 to-transparent">
                    <p className="text-xs font-semibold text-white truncate">{v.title}</p>
                    <p className="text-[11px] text-zinc-300 font-mono-num">{v.likesCount} likes</p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </>
      )}

      {/* Edit Profile & Privacy Modal */}
      {editOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-profile-title"
        >
          <div className="w-full max-w-lg cm-card-accent rounded-2xl p-6 relative my-auto">
            <button
              type="button"
              onClick={() => setEditOpen(false)}
              aria-label="Close edit profile dialog"
              className="absolute top-4 right-4 min-w-[36px] min-h-[36px] flex items-center justify-center text-zinc-400 hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>

            <h2 id="edit-profile-title" className="font-display text-lg font-bold text-white">
              Edit Profile & Privacy
            </h2>

            <form onSubmit={handleSaveProfile} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="border border-dashed border-white/15 hover:border-[#8B5CF6] rounded-xl p-3 text-center cursor-pointer bg-[#08070D]">
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handleImageUpload('avatar', e)}
                    className="sr-only"
                  />
                  <Upload className="w-4 h-4 text-[#A78BFA] mx-auto mb-1" />
                  <span className="text-xs text-white block">
                    {uploadingField === 'avatar' ? 'Uploading...' : 'Upload Profile Picture'}
                  </span>
                </label>

                <label className="border border-dashed border-white/15 hover:border-[#8B5CF6] rounded-xl p-3 text-center cursor-pointer bg-[#08070D]">
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handleImageUpload('cover', e)}
                    className="sr-only"
                  />
                  <Upload className="w-4 h-4 text-[#A78BFA] mx-auto mb-1" />
                  <span className="text-xs text-white block">
                    {uploadingField === 'cover' ? 'Uploading...' : 'Upload Cover Photo'}
                  </span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="edit-display-name" className="block text-xs text-zinc-300 mb-1">
                    Display name
                  </label>
                  <input
                    id="edit-display-name"
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="w-full bg-[#08070D] border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="edit-username" className="block text-xs text-zinc-300 mb-1">
                    Username
                  </label>
                  <input
                    id="edit-username"
                    type="text"
                    required
                    value={editUsername}
                    onChange={(e) => setEditUsername(e.target.value)}
                    className="w-full bg-[#08070D] border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white outline-none"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="edit-bio" className="block text-xs text-zinc-300 mb-1">
                  Biography
                </label>
                <textarea
                  id="edit-bio"
                  rows={3}
                  maxLength={500}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  className="w-full bg-[#08070D] border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white outline-none resize-none"
                />
              </div>

              <div>
                <label htmlFor="edit-location" className="block text-xs text-zinc-300 mb-1">
                  Location (optional)
                </label>
                <input
                  id="edit-location"
                  type="text"
                  maxLength={100}
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="City, Country"
                  className="w-full bg-[#08070D] border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white outline-none"
                />
              </div>

              <div className="pt-2 border-t border-white/10 space-y-3">
                <h3 className="text-xs font-semibold text-[#A78BFA]">Privacy & Safety Controls</h3>

                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <div>
                    <span className="text-sm text-white block">Private Account</span>
                    <span className="text-xs text-zinc-400">Only followers can view your posts and videos</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={isPrivate}
                    onChange={(e) => setIsPrivate(e.target.checked)}
                    className="w-4 h-4 accent-[#8B5CF6]"
                  />
                </label>

                <div>
                  <label htmlFor="msg-perm" className="block text-xs text-zinc-300 mb-1">
                    Who can message you
                  </label>
                  <select
                    id="msg-perm"
                    value={messagePermission}
                    onChange={(e) => setMessagePermission(e.target.value as MessagePermission)}
                    className="w-full bg-[#08070D] border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white outline-none"
                  >
                    <option value="everyone">Everyone on ConnectMe</option>
                    <option value="followers">People you follow / followers</option>
                    <option value="nobody">Nobody (disable direct messages)</option>
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditOpen(false)}
                  className="px-4 py-2 rounded-xl text-sm text-zinc-300 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="cm-glow-btn px-4 py-2 rounded-xl text-sm font-semibold text-white"
                >
                  {saving ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
