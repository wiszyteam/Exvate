import React, { useEffect, useState } from 'react';
import {
  Home,
  Compass,
  Film,
  MessageSquare,
  Users,
  Bell,
  Bookmark,
  User,
  Shield,
  Palette,
  Lock,
  Sliders,
  Download,
  KeyRound,
  LogOut,
  LogIn,
  Check,
  Ban,
  MailCheck,
  Phone,
  BookOpen,
  Sparkles,
  ChevronRight,
  Eye,
  Sun,
  Moon,
  Radio,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import {
  ACCENT_THEMES,
  SURFACE_THEMES,
  SUPPORTED_LANGUAGES,
  type AccentThemeId,
  type MentionPermission,
  type SurfaceThemeId,
  type UserPreferences,
} from '../lib/preferences';
import type { AppTab, MessagePermission, UserProfile } from '../types';
import { UserAvatar } from './UserAvatar';

export type MenuSection =
  | 'overview'
  | 'personalization'
  | 'privacy'
  | 'notifications'
  | 'security';

interface BlockedUser {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  blockedAt: string;
}

interface MenuViewProps {
  currentUser: UserProfile | null;
  preferences: UserPreferences;
  unreadMessages: number;
  unreadNotifs: number;
  onUpdatePreferences: (partial: Partial<UserPreferences>) => Promise<void>;
  onUpdatePrivacy: (patch: {
    isPrivate?: boolean;
    messagePermission?: MessagePermission;
  }) => Promise<void>;
  onNavigateTab: (tab: AppTab, opts?: { feedFilter?: 'all' | 'following' | 'bookmarked' }) => void;
  onOpenProfile: (username: string) => void;
  onRequireAuth: () => void;
  onVerifyEmail: () => void;
  onLogout: () => void;
  onToast: (message: string, type?: 'success' | 'error') => void;
}

export const MenuView: React.FC<MenuViewProps> = ({
  currentUser,
  preferences,
  unreadMessages,
  unreadNotifs,
  onUpdatePreferences,
  onUpdatePrivacy,
  onNavigateTab,
  onOpenProfile,
  onRequireAuth,
  onVerifyEmail,
  onLogout,
  onToast,
}) => {
  const [section, setSection] = useState<MenuSection>('overview');
  const [blockedUsers, setBlockedUsers] = useState<BlockedUser[]>([]);
  const [loadingBlocked, setLoadingBlocked] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changingPass, setChangingPass] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [guidelinesOpen, setGuidelinesOpen] = useState(false);

  useEffect(() => {
    if (!currentUser || section !== 'privacy') return;
    setLoadingBlocked(true);
    apiFetch<{ blockedUsers: BlockedUser[] }>('/api/users/blocked')
      .then((res) => setBlockedUsers(res.blockedUsers))
      .catch(() => {})
      .finally(() => setLoadingBlocked(false));
  }, [currentUser?.id, section]);

  async function handleUnblock(user: BlockedUser) {
    try {
      await apiFetch(`/api/users/${user.id}/block`, { method: 'POST' });
      setBlockedUsers((prev) => prev.filter((u) => u.id !== user.id));
      onToast(`Unblocked @${user.username}`);
    } catch (err: any) {
      onToast(err.message, 'error');
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    if (newPassword.length < 8) {
      onToast('New password must be at least 8 characters.', 'error');
      return;
    }
    if (newPassword !== confirmPassword) {
      onToast('New passwords do not match.', 'error');
      return;
    }
    setChangingPass(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      onToast(res.message);
    } catch (err: any) {
      onToast(err.message, 'error');
    } finally {
      setChangingPass(false);
    }
  }

  async function handleExportData() {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    setExporting(true);
    try {
      const archive = await apiFetch('/api/account/export');
      const blob = new Blob([JSON.stringify(archive, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `connectme-archive-${currentUser.username}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onToast('Your ConnectMe archive has been downloaded.');
    } catch (err: any) {
      onToast(err.message, 'error');
    } finally {
      setExporting(false);
    }
  }

  const featureShortcuts: {
    id: string;
    label: string;
    description: string;
    icon: React.FC<{ className?: string }>;
    badge?: number;
    onClick: () => void;
  }[] = [
    {
      id: 'feed',
      label: 'Social Feed',
      description: 'Posts, photos, polls, and stories',
      icon: Home,
      onClick: () => onNavigateTab('home', { feedFilter: 'all' }),
    },
    {
      id: 'bookmarks',
      label: 'Saved Bookmarks',
      description: 'Posts you bookmarked for later',
      icon: Bookmark,
      onClick: () => onNavigateTab('home', { feedFilter: 'bookmarked' }),
    },
    {
      id: 'videos',
      label: 'ConnectMe Videos',
      description: 'Vertical short-form creator reels',
      icon: Film,
      onClick: () => onNavigateTab('videos'),
    },
    {
      id: 'messages',
      label: 'Private Messages',
      description: 'Real-time 1-to-1 encrypted chats',
      icon: MessageSquare,
      badge: unreadMessages,
      onClick: () => onNavigateTab('messages'),
    },
    {
      id: 'communities',
      label: 'Communities',
      description: 'Interest circles, invites & moderation',
      icon: Users,
      onClick: () => onNavigateTab('communities'),
    },
    {
      id: 'explore',
      label: 'Explore & Discovery',
      description: 'Trending hashtags, people & reels',
      icon: Compass,
      onClick: () => onNavigateTab('explore'),
    },
    {
      id: 'notifications',
      label: 'Notifications',
      description: 'Likes, replies, follows & mentions',
      icon: Bell,
      badge: unreadNotifs,
      onClick: () => onNavigateTab('notifications'),
    },
    {
      id: 'profile',
      label: 'Your Profile',
      description: 'Cover photo, bio & media gallery',
      icon: User,
      onClick: () => {
        if (currentUser) onOpenProfile(currentUser.username);
        else onNavigateTab('profile');
      },
    },
  ];

  if (currentUser?.role === 'admin') {
    featureShortcuts.push({
      id: 'admin',
      label: 'Admin Console',
      description: 'Moderation, reports & platform stats',
      icon: Shield,
      onClick: () => onNavigateTab('admin'),
    });
  }

  return (
    <div className="space-y-5">
      {/* Header & Account Identity Banner */}
      <div className="cm-card-accent rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-xl font-bold text-white flex items-center gap-2">
              <Sliders className="w-5 h-5 cm-accent-text shrink-0" />
              <span>Menu & Settings</span>
            </h1>
            <p className="text-sm text-zinc-400 mt-0.5">
              All ConnectMe features, appearance personalization, privacy controls, and security.
            </p>
          </div>
          {currentUser ? (
            <button
              type="button"
              onClick={onLogout}
              className="self-start sm:self-auto shrink-0 whitespace-nowrap min-h-[40px] px-3.5 py-2 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-medium text-zinc-200 inline-flex items-center gap-1.5"
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" />
              <span>Sign Out</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onRequireAuth}
              className="self-start sm:self-auto cm-glow-btn min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold text-white inline-flex items-center gap-1.5"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Sign In / Join</span>
            </button>
          )}
        </div>

        {currentUser && (
          <div className="p-3.5 rounded-xl bg-black/30 border border-white/10 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => onOpenProfile(currentUser.username)}
              className="flex items-center gap-3 min-w-0 text-left group"
            >
              <UserAvatar src={currentUser.avatarUrl} name={currentUser.displayName} size="md" online />
              <div className="min-w-0">
                <p className="font-display text-sm font-bold text-white truncate group-hover:underline">
                  {currentUser.displayName}
                </p>
                <p className="text-xs text-zinc-400 truncate">
                  @{currentUser.username} · {currentUser.isPrivate ? 'Private account' : 'Public account'}
                </p>
              </div>
            </button>
            <button
              type="button"
              onClick={() => onOpenProfile(currentUser.username)}
              className="text-xs font-medium cm-accent-text hover:text-white inline-flex items-center gap-1"
            >
              <span>Open Profile</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Menu Category Tabs */}
        <div
          role="tablist"
          aria-label="Menu sections"
          className="flex items-center sm:flex-wrap gap-1 p-1 rounded-xl bg-black/40 border border-white/10 overflow-x-auto sm:overflow-visible"
        >
          {(
            [
              { id: 'overview', label: 'All Features', icon: Sparkles },
              { id: 'personalization', label: 'Personalization', icon: Palette },
              { id: 'privacy', label: 'Privacy & Safety', icon: Lock },
              { id: 'notifications', label: 'Notifications', icon: Bell },
              { id: 'security', label: 'Account & Data', icon: KeyRound },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setSection(item.id)}
                className={`min-h-[38px] px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap inline-flex items-center gap-1.5 transition-colors ${
                  active ? 'cm-accent-solid text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* SECTION 1: ALL FEATURES LAUNCHER */}
      {section === 'overview' && (
        <div className="space-y-5">
          <section className="cm-card rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-sm font-bold text-white">All Platform Features</h2>
              <span className="text-xs text-zinc-500">Quick launcher</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {featureShortcuts.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={item.onClick}
                    className="p-3.5 rounded-xl bg-black/30 border border-white/[0.07] hover:border-white/25 text-left flex items-center justify-between gap-3 transition-colors group"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl cm-accent-pill border flex items-center justify-center shrink-0">
                        <Icon className="w-4 h-4 cm-accent-text" />
                      </div>
                      <div className="min-w-0">
                        <p className="font-display text-sm font-semibold text-white truncate group-hover:underline">
                          {item.label}
                        </p>
                        <p className="text-xs text-zinc-400 truncate">{item.description}</p>
                      </div>
                    </div>
                    {item.badge && item.badge > 0 ? (
                      <span className="font-mono-num text-[11px] font-bold cm-accent-solid text-white px-2 py-0.5 rounded-full shrink-0">
                        {item.badge}
                      </span>
                    ) : (
                      <ChevronRight className="w-4 h-4 text-zinc-500 group-hover:text-white shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Quick Personalization & Safety Shortcuts */}
          <section className="cm-card rounded-2xl p-5 space-y-3">
            <h2 className="font-display text-sm font-bold text-white">Quick Controls</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() =>
                  void onUpdatePreferences({
                    colorMode: preferences.colorMode === 'dark' ? 'light' : 'dark',
                  })
                }
                className="p-3.5 rounded-xl bg-black/30 border border-white/[0.07] hover:border-white/20 text-left space-y-1"
              >
                {preferences.colorMode === 'dark' ? (
                  <Sun className="w-4 h-4 cm-accent-text" />
                ) : (
                  <Moon className="w-4 h-4 cm-accent-text" />
                )}
                <p className="text-xs font-semibold text-white">
                  {preferences.colorMode === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                </p>
                <p className="text-[11px] text-zinc-400">
                  Active: {preferences.colorMode === 'dark' ? 'Dark' : 'Light'} ·{' '}
                  {ACCENT_THEMES[preferences.accentTheme].label}
                </p>
              </button>

              <button
                type="button"
                onClick={() =>
                  void onUpdatePreferences({
                    liveFeedUpdates: !preferences.liveFeedUpdates,
                  })
                }
                aria-pressed={preferences.liveFeedUpdates}
                className="p-3.5 rounded-xl bg-black/30 border border-white/[0.07] hover:border-white/20 text-left space-y-1"
              >
                <Radio className="w-4 h-4 cm-accent-text" />
                <p className="text-xs font-semibold text-white">
                  {preferences.liveFeedUpdates ? 'Live Feed Updates: On' : 'Static Browsing: On'}
                </p>
                <p className="text-[11px] text-zinc-400">
                  {preferences.liveFeedUpdates
                    ? 'Streaming new posts & activity live'
                    : 'Paused — refresh manually when ready'}
                </p>
              </button>

              <button
                type="button"
                onClick={() => setSection('privacy')}
                className="p-3.5 rounded-xl bg-black/30 border border-white/[0.07] hover:border-white/20 text-left space-y-1"
              >
                <Lock className="w-4 h-4 cm-accent-text" />
                <p className="text-xs font-semibold text-white">Privacy & Blocks</p>
                <p className="text-[11px] text-zinc-400">
                  {currentUser?.isPrivate ? 'Private' : 'Public'} · DMs: {currentUser?.messagePermission || 'everyone'}
                </p>
              </button>

              <button
                type="button"
                onClick={() => setGuidelinesOpen((v) => !v)}
                className="p-3.5 rounded-xl bg-black/30 border border-white/[0.07] hover:border-white/20 text-left space-y-1"
              >
                <BookOpen className="w-4 h-4 cm-accent-text" />
                <p className="text-xs font-semibold text-white">Community Guidelines</p>
                <p className="text-[11px] text-zinc-400">Safety & moderation rules</p>
              </button>
            </div>

            {guidelinesOpen && (
              <div className="mt-3 p-4 rounded-xl bg-black/40 border border-white/10 space-y-2 text-xs text-zinc-300 leading-relaxed">
                <p className="font-semibold text-white">ConnectMe Worldwide Community Standards</p>
                <p>1. Respect creators and members — zero harassment, hate speech, or targeted abuse.</p>
                <p>2. Share authentic media — credit collaborators and never impersonate other people.</p>
                <p>3. Keep communities safe — use in-app reporting and blocking tools whenever needed.</p>
              </div>
            )}
          </section>
        </div>
      )}

      {/* SECTION 2: PERSONALIZATION */}
      {section === 'personalization' && (
        <div className="cm-card rounded-2xl p-5 space-y-6">
          {/* Dark & Light Mode */}
          <div className="space-y-3">
            <div>
              <h2 className="font-display text-sm font-bold text-white">Appearance Mode</h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Switch seamlessly between Dark Mode and Light Mode — saved to your account across devices.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => void onUpdatePreferences({ colorMode: 'dark' })}
                aria-pressed={preferences.colorMode === 'dark'}
                className={`p-4 rounded-xl border text-left flex items-center justify-between gap-3 transition-colors ${
                  preferences.colorMode === 'dark'
                    ? 'cm-accent-pill border'
                    : 'border-white/10 bg-black/30 hover:border-white/25'
                }`}
              >
                <div className="flex items-center gap-3">
                  <div className="cm-on-dark w-10 h-10 rounded-xl bg-[#08070D] border border-white/15 flex items-center justify-center shrink-0">
                    <Moon className="w-4 h-4 text-[#A78BFA]" />
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-white">Dark Mode</p>
                    <p className="text-[11px] text-zinc-400">Deep obsidian backdrop & glowing violet</p>
                  </div>
                </div>
                {preferences.colorMode === 'dark' && <Check className="w-4 h-4 cm-accent-text shrink-0" />}
              </button>

              <button
                type="button"
                onClick={() => void onUpdatePreferences({ colorMode: 'light' })}
                aria-pressed={preferences.colorMode === 'light'}
                className={`p-4 rounded-xl border text-left flex items-center justify-between gap-3 transition-colors ${
                  preferences.colorMode === 'light'
                    ? 'cm-accent-pill border'
                    : 'border-white/10 bg-black/30 hover:border-white/25'
                }`}
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#F4F2FA] border border-zinc-300 flex items-center justify-center shrink-0">
                    <Sun className="w-4 h-4 text-[#6D28D9]" />
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-white">Light Mode</p>
                    <p className="text-[11px] text-zinc-400">Crisp bright paper & soft lavender surfaces</p>
                  </div>
                </div>
                {preferences.colorMode === 'light' && <Check className="w-4 h-4 cm-accent-text shrink-0" />}
              </button>
            </div>
          </div>

          {/* Accent Theme */}
          <div className="space-y-3 pt-4 border-t border-white/10">
            <div>
              <h2 className="font-display text-sm font-bold text-white">Accent Color</h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Customize highlights, interactive buttons, and active states across ConnectMe.
              </p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              {(Object.keys(ACCENT_THEMES) as AccentThemeId[]).map((id) => {
                const theme = ACCENT_THEMES[id];
                const selected = preferences.accentTheme === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => void onUpdatePreferences({ accentTheme: id })}
                    aria-pressed={selected}
                    className={`p-3 rounded-xl border text-left space-y-2 transition-colors ${
                      selected
                        ? 'cm-accent-pill border'
                        : 'border-white/10 bg-black/30 hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className="w-5 h-5 rounded-full inline-block border border-white/20"
                        style={{ backgroundColor: theme.primary }}
                      />
                      {selected && <Check className="w-3.5 h-3.5 cm-accent-text" />}
                    </div>
                    <p className="text-xs font-medium text-white truncate">{theme.label}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Surface Contrast */}
          <div className="space-y-3 pt-4 border-t border-white/10">
            <div>
              <h2 className="font-display text-sm font-bold text-white">Surface Atmosphere</h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                {preferences.colorMode === 'light'
                  ? 'Choose the daylight surface tone for your backdrop and cards.'
                  : 'Choose the darkness depth for your workspace backdrop and cards.'}
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {(Object.keys(SURFACE_THEMES) as SurfaceThemeId[]).map((id) => {
                const surface = SURFACE_THEMES[id];
                const selected = preferences.surfaceTheme === id;
                const isLight = preferences.colorMode === 'light';
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => void onUpdatePreferences({ surfaceTheme: id })}
                    aria-pressed={selected}
                    className={`p-3.5 rounded-xl border text-left space-y-1.5 transition-colors ${
                      selected
                        ? 'cm-accent-pill border'
                        : 'border-white/10 bg-black/30 hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-white">
                        {isLight ? surface.lightLabel : surface.label}
                      </span>
                      <span
                        className="w-4 h-4 rounded-md border border-white/25"
                        style={{ backgroundColor: isLight ? surface.light.bg : surface.bg }}
                      />
                    </div>
                    <p className="text-[11px] text-zinc-400 leading-snug">
                      {isLight ? surface.lightDescription : surface.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Feed Layout & Typography */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-white/10">
            <div className="space-y-2">
              <label htmlFor="pref-default-feed" className="block text-xs font-semibold text-white">
                Default Home Feed
              </label>
              <select
                id="pref-default-feed"
                value={preferences.defaultFeed}
                onChange={(e) =>
                  void onUpdatePreferences({ defaultFeed: e.target.value as 'all' | 'following' })
                }
                className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2.5 text-xs text-white outline-none"
              >
                <option value="all">For You (All Posts)</option>
                <option value="following">Following Only</option>
              </select>
            </div>

            <div className="space-y-2">
              <label htmlFor="pref-density" className="block text-xs font-semibold text-white">
                Feed Density
              </label>
              <select
                id="pref-density"
                value={preferences.feedDensity}
                onChange={(e) =>
                  void onUpdatePreferences({ feedDensity: e.target.value as 'comfortable' | 'compact' })
                }
                className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2.5 text-xs text-white outline-none"
              >
                <option value="comfortable">Comfortable</option>
                <option value="compact">Compact</option>
              </select>
            </div>

            <div className="space-y-2">
              <label htmlFor="pref-text-scale" className="block text-xs font-semibold text-white">
                Text Size
              </label>
              <select
                id="pref-text-scale"
                value={preferences.textScale}
                onChange={(e) =>
                  void onUpdatePreferences({ textScale: e.target.value as 'default' | 'large' })
                }
                className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2.5 text-xs text-white outline-none"
              >
                <option value="default">Standard</option>
                <option value="large">Large Reading Size</option>
              </select>
            </div>
          </div>

          {/* Language & Media Toggles */}
          <div className="space-y-3 pt-4 border-t border-white/10">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-white">Interface Language</p>
                <p className="text-[11px] text-zinc-400">Preferred regional display setting</p>
              </div>
              <select
                aria-label="Interface Language"
                value={preferences.language}
                onChange={(e) => void onUpdatePreferences({ language: e.target.value })}
                className="sm:w-52 bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none"
              >
                {SUPPORTED_LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.label}
                  </option>
                ))}
              </select>
            </div>

            <ToggleRow
              label="Automatic Real-Time Feed Updates"
              description="Stream new posts, stories, videos, and engagement automatically (turn off for static browsing)"
              checked={preferences.liveFeedUpdates}
              onChange={(checked) => void onUpdatePreferences({ liveFeedUpdates: checked })}
            />

            <ToggleRow
              label="Autoplay Short Videos"
              description="Play ConnectMe video reels automatically when opened"
              checked={preferences.autoplayVideos}
              onChange={(checked) => void onUpdatePreferences({ autoplayVideos: checked })}
            />

            <ToggleRow
              label="Reduced Motion"
              description="Minimize interface animations and transitions"
              checked={preferences.reducedMotion}
              onChange={(checked) => void onUpdatePreferences({ reducedMotion: checked })}
            />
          </div>
        </div>
      )}

      {/* SECTION 3: PRIVACY & SAFETY */}
      {section === 'privacy' && (
        <div className="space-y-5">
          {!currentUser ? (
            <GuestSignInNotice onRequireAuth={onRequireAuth} feature="privacy and blocking controls" />
          ) : (
            <>
              <section className="cm-card rounded-2xl p-5 space-y-4">
                <h2 className="font-display text-sm font-bold text-white">Privacy & Audience Controls</h2>

                <ToggleRow
                  label="Private Account"
                  description="Only approved followers can view your posts, videos, and full profile gallery"
                  checked={currentUser.isPrivate}
                  onChange={(checked) => void onUpdatePrivacy({ isPrivate: checked })}
                />

                <ToggleRow
                  label="Show Online Activity Status"
                  description="Allow friends and message contacts to see when you are active on ConnectMe"
                  checked={preferences.showOnlineStatus}
                  onChange={(checked) => void onUpdatePreferences({ showOnlineStatus: checked })}
                />

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-white/10">
                  <div>
                    <p className="text-xs font-semibold text-white">Who can send you direct messages</p>
                    <p className="text-[11px] text-zinc-400">Filter incoming 1-to-1 message requests</p>
                  </div>
                  <select
                    aria-label="Direct message permissions"
                    value={currentUser.messagePermission}
                    onChange={(e) =>
                      void onUpdatePrivacy({ messagePermission: e.target.value as MessagePermission })
                    }
                    className="sm:w-48 bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none"
                  >
                    <option value="everyone">Everyone</option>
                    <option value="followers">People you follow</option>
                    <option value="nobody">Nobody</option>
                  </select>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-white/10">
                  <div>
                    <p className="text-xs font-semibold text-white">Who can @mention you</p>
                    <p className="text-[11px] text-zinc-400">Control mention alerts from public posts</p>
                  </div>
                  <select
                    aria-label="Mention permissions"
                    value={preferences.mentionPermission}
                    onChange={(e) =>
                      void onUpdatePreferences({
                        mentionPermission: e.target.value as MentionPermission,
                      })
                    }
                    className="sm:w-48 bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none"
                  >
                    <option value="everyone">Everyone</option>
                    <option value="followers">Followers only</option>
                    <option value="nobody">No one</option>
                  </select>
                </div>
              </section>

              <section className="cm-card rounded-2xl p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-sm font-bold text-white flex items-center gap-2">
                    <Ban className="w-4 h-4 text-red-400" />
                    <span>Blocked Accounts</span>
                  </h2>
                  <span className="font-mono-num text-xs text-zinc-500">{blockedUsers.length}</span>
                </div>

                {loadingBlocked ? (
                  <p className="text-xs text-zinc-400">Loading blocked accounts...</p>
                ) : blockedUsers.length === 0 ? (
                  <p className="text-xs text-zinc-500">
                    You have not blocked any accounts. You can block accounts anytime from their profile.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {blockedUsers.map((u) => (
                      <div
                        key={u.id}
                        className="p-3 rounded-xl bg-black/30 border border-white/[0.07] flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <UserAvatar src={u.avatarUrl} name={u.displayName} size="sm" />
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-white truncate">{u.displayName}</p>
                            <p className="text-[11px] text-zinc-400 truncate">@{u.username}</p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleUnblock(u)}
                          className="px-3 py-1.5 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-medium text-white"
                        >
                          Unblock
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      )}

      {/* SECTION 4: NOTIFICATION PREFERENCES */}
      {section === 'notifications' && (
        <div className="cm-card rounded-2xl p-5 space-y-4">
          {!currentUser ? (
            <GuestSignInNotice onRequireAuth={onRequireAuth} feature="notification preferences" />
          ) : (
            <>
              <div>
                <h2 className="font-display text-sm font-bold text-white">Notification Channels</h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Choose which real-time alerts and activity updates you want to receive.
                </p>
              </div>

              <div className="space-y-3">
                <ToggleRow
                  label="Likes & Reactions"
                  description="Notify when someone likes your posts or videos"
                  checked={preferences.notifications.likes}
                  onChange={(checked) =>
                    void onUpdatePreferences({
                      notifications: { ...preferences.notifications, likes: checked },
                    })
                  }
                />
                <ToggleRow
                  label="Comments & Replies"
                  description="Notify when members comment on your posts or reply to you"
                  checked={preferences.notifications.comments}
                  onChange={(checked) =>
                    void onUpdatePreferences({
                      notifications: { ...preferences.notifications, comments: checked },
                    })
                  }
                />
                <ToggleRow
                  label="New Followers"
                  description="Notify when someone starts following your profile"
                  checked={preferences.notifications.follows}
                  onChange={(checked) =>
                    void onUpdatePreferences({
                      notifications: { ...preferences.notifications, follows: checked },
                    })
                  }
                />
                <ToggleRow
                  label="Direct Messages"
                  description="Real-time alerts for incoming private messages"
                  checked={preferences.notifications.messages}
                  onChange={(checked) =>
                    void onUpdatePreferences({
                      notifications: { ...preferences.notifications, messages: checked },
                    })
                  }
                />
                <ToggleRow
                  label="Community Invitations"
                  description="Notify when you are invited to join a community"
                  checked={preferences.notifications.communityInvites}
                  onChange={(checked) =>
                    void onUpdatePreferences({
                      notifications: { ...preferences.notifications, communityInvites: checked },
                    })
                  }
                />
                <ToggleRow
                  label="@Mentions"
                  description="Notify when creators tag your @username in a post"
                  checked={preferences.notifications.mentions}
                  onChange={(checked) =>
                    void onUpdatePreferences({
                      notifications: { ...preferences.notifications, mentions: checked },
                    })
                  }
                />
              </div>
            </>
          )}
        </div>
      )}

      {/* SECTION 5: ACCOUNT, SECURITY & DATA EXPORT */}
      {section === 'security' && (
        <div className="space-y-5">
          {!currentUser ? (
            <GuestSignInNotice onRequireAuth={onRequireAuth} feature="account security and data archive" />
          ) : (
            <>
              <section className="cm-card rounded-2xl p-5 space-y-3">
                <h2 className="font-display text-sm font-bold text-white">Account Verification</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3.5 rounded-xl bg-black/30 border border-white/[0.07] flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white flex items-center gap-1.5">
                        <MailCheck className="w-3.5 h-3.5 cm-accent-text" />
                        <span>Email</span>
                      </p>
                      <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                        {currentUser.email || 'Not linked'}
                      </p>
                    </div>
                    {currentUser.email && !currentUser.emailVerified ? (
                      <button
                        type="button"
                        onClick={onVerifyEmail}
                        className="px-2.5 py-1 rounded-lg cm-accent-solid text-[11px] font-semibold text-white"
                      >
                        Verify
                      </button>
                    ) : (
                      <span className="text-[11px] text-emerald-400 font-medium">
                        {currentUser.emailVerified ? 'Verified' : '—'}
                      </span>
                    )}
                  </div>

                  <div className="p-3.5 rounded-xl bg-black/30 border border-white/[0.07] flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white flex items-center gap-1.5">
                        <Phone className="w-3.5 h-3.5 cm-accent-text" />
                        <span>Phone OTP</span>
                      </p>
                      <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                        {currentUser.phone || 'Not linked'}
                      </p>
                    </div>
                    <span className="text-[11px] text-emerald-400 font-medium">
                      {currentUser.phoneVerified ? 'Verified' : '—'}
                    </span>
                  </div>
                </div>
              </section>

              <section className="cm-card rounded-2xl p-5 space-y-4">
                <h2 className="font-display text-sm font-bold text-white flex items-center gap-2">
                  <KeyRound className="w-4 h-4 cm-accent-text" />
                  <span>Change Password</span>
                </h2>
                <form onSubmit={handleChangePassword} className="space-y-3">
                  <div>
                    <label htmlFor="sec-current-pw" className="block text-xs text-zinc-400 mb-1">
                      Current password
                    </label>
                    <input
                      id="sec-current-pw"
                      type="password"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="Enter current password"
                      className="w-full bg-black/40 border border-white/10 focus:border-white/40 rounded-xl px-3.5 py-2 text-sm text-white outline-none"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="sec-new-pw" className="block text-xs text-zinc-400 mb-1">
                        New password (8+ chars)
                      </label>
                      <input
                        id="sec-new-pw"
                        type="password"
                        required
                        minLength={8}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="New password"
                        className="w-full bg-black/40 border border-white/10 focus:border-white/40 rounded-xl px-3.5 py-2 text-sm text-white outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="sec-confirm-pw" className="block text-xs text-zinc-400 mb-1">
                        Confirm new password
                      </label>
                      <input
                        id="sec-confirm-pw"
                        type="password"
                        required
                        minLength={8}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Confirm password"
                        className="w-full bg-black/40 border border-white/10 focus:border-white/40 rounded-xl px-3.5 py-2 text-sm text-white outline-none"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={changingPass}
                      className="cm-glow-btn px-4 py-2 rounded-xl text-xs font-semibold text-white"
                    >
                      {changingPass ? 'Updating...' : 'Update Password'}
                    </button>
                  </div>
                </form>
              </section>

              <section className="cm-card rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="font-display text-sm font-bold text-white flex items-center gap-2">
                    <Eye className="w-4 h-4 cm-accent-text" />
                    <span>Your Data & Portability</span>
                  </h2>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Download a JSON copy of your profile, posts, videos, communities, and sent messages.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={exporting}
                  onClick={() => void handleExportData()}
                  className="shrink-0 self-start sm:self-auto px-4 py-2 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-semibold text-white inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{exporting ? 'Preparing...' : 'Download Data'}</span>
                </button>
              </section>
            </>
          )}
        </div>
      )}
    </div>
  );
};

interface ToggleRowProps {
  label: string;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

const ToggleRow: React.FC<ToggleRowProps> = ({ label, description, checked, onChange }) => (
  <label className="flex items-center justify-between gap-4 py-2 cursor-pointer">
    <div className="min-w-0">
      <p className="text-xs font-semibold text-white">{label}</p>
      <p className="text-[11px] text-zinc-400">{description}</p>
    </div>
    <input
      type="checkbox"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      aria-label={label}
      className="w-4 h-4 accent-[var(--cm-accent)] rounded cursor-pointer shrink-0"
    />
  </label>
);

const GuestSignInNotice: React.FC<{ onRequireAuth: () => void; feature: string }> = ({
  onRequireAuth,
  feature,
}) => (
  <div className="cm-card rounded-2xl p-6 text-center space-y-3">
    <p className="text-sm text-zinc-300">Sign in to manage your {feature}.</p>
    <button
      type="button"
      onClick={onRequireAuth}
      className="cm-glow-btn px-4 py-2 rounded-xl text-xs font-semibold text-white"
    >
      Sign In / Join ConnectMe
    </button>
  </div>
);
