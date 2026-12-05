import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { signOut } from 'firebase/auth';
import {
  Home,
  Compass,
  Film,
  MessageSquare,
  Users,
  Bell,
  User,
  Shield,
  Search,
  Hash,
  UserPlus,
  UserCheck,
  CheckCircle2,
  AlertCircle,
  Menu as MenuIcon,
  Sun,
  Moon,
} from 'lucide-react';
import { apiFetch, getAuthToken, setAuthToken } from './lib/api';
import { auth } from './lib/firebase';
import { resolveGatewayStage } from './lib/authFlow';
import { syncCurrentUserToFirestore } from './lib/firebaseSync';
import { formatCompactCount } from './lib/domainRules';
import {
  applyPostEngagement,
  isNewContentBroadcast,
  mergeBroadcastPost,
  mergeCommunity,
  mergeStory,
  mergeSuggestedUser,
  removeById,
  shouldApplyLiveFeedEvent,
  upsertById,
  type WsCommunityEvent,
  type WsPostEvent,
  type WsUserJoinedEvent,
  type WsVideoEvent,
} from './lib/realtime';
import {
  ACCENT_THEMES,
  DEFAULT_USER_PREFERENCES,
  SURFACE_THEMES,
  sanitizeUserPreferences,
  type UserPreferences,
} from './lib/preferences';
import type {
  AppTab,
  CommentItem,
  CommunityItem,
  ConversationSummary,
  ExploreData,
  MessageItem,
  MessagePermission,
  NotificationItem,
  PostItem,
  StoryItem,
  UserProfile,
} from './types';
import { ConnectMeLogo } from './components/ConnectMeLogo';
import { UserAvatar } from './components/UserAvatar';
import { AuthModal, AuthMode } from './components/AuthModal';
import { WelcomeAuthGateway } from './components/WelcomeAuthGateway';
import { ReportModal } from './components/ReportModal';
import { FeedView } from './components/FeedView';
import { ExploreView } from './components/ExploreView';
import { VideosView } from './components/VideosView';
import { MessagesView } from './components/MessagesView';
import { CommunitiesView } from './components/CommunitiesView';
import { NotificationsView } from './components/NotificationsView';
import { ProfileView } from './components/ProfileView';
import { MenuView } from './components/MenuView';
import { AdminDashboardView } from './components/AdminDashboardView';

interface ToastState {
  id: number;
  message: string;
  type: 'success' | 'error';
}

export default function App() {
  const prefersReducedMotion = useReducedMotion();
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [gatewayStep, setGatewayStep] = useState<'welcome' | 'auth'>('welcome');
  const skipWelcomeParam =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('autostart') === '1';

  const [activeTab, setActiveTab] = useState<AppTab>('home');
  const [profileUsername, setProfileUsername] = useState<string | null>(null);
  const [selectedCommunityId, setSelectedCommunityId] = useState<string | null>(null);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [exploreQuery, setExploreQuery] = useState('');

  // Feed state
  const [posts, setPosts] = useState<PostItem[]>([]);
  const [stories, setStories] = useState<StoryItem[]>([]);
  const [communities, setCommunities] = useState<CommunityItem[]>([]);
  const [feedFilter, setFeedFilter] = useState<'all' | 'following' | 'bookmarked'>('all');
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [loadingFeed, setLoadingFeed] = useState(true);
  const [preferences, setPreferences] = useState<UserPreferences>(DEFAULT_USER_PREFERENCES);
  const userSelectedFeedRef = useRef(false);

  // Sidebar discovery
  const [suggestedUsers, setSuggestedUsers] = useState<UserProfile[]>([]);
  const [trendingTags, setTrendingTags] = useState<{ tag: string; count: number }[]>([]);
  const [sidebarSearch, setSidebarSearch] = useState('');

  // Real-time Messaging & Notifications & Live Streams
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [incomingWsMessage, setIncomingWsMessage] = useState<MessageItem | null>(null);
  const [readReceiptUpdate, setReadReceiptUpdate] = useState<{
    conversationId: string;
    readAt: string;
    readerId: string;
  } | null>(null);
  const [incomingFeedComment, setIncomingFeedComment] = useState<{
    seq: number;
    comment: CommentItem;
  } | null>(null);
  const [wsPostEvent, setWsPostEvent] = useState<WsPostEvent | null>(null);
  const [wsVideoEvent, setWsVideoEvent] = useState<WsVideoEvent | null>(null);
  const [wsCommunityEvent, setWsCommunityEvent] = useState<WsCommunityEvent | null>(null);
  const [wsUserJoinedEvent, setWsUserJoinedEvent] = useState<WsUserJoinedEvent | null>(null);
  const [pendingStaticFeedCount, setPendingStaticFeedCount] = useState(0);

  // Modals & Toasts
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<AuthMode>('login');
  const [reportTarget, setReportTarget] = useState<{
    targetType: 'user' | 'post' | 'video' | 'comment' | 'community';
    targetId: string;
    label: string;
  } | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const wsSeqRef = useRef(0);
  const feedFilterRef = useRef(feedFilter);
  const activeTagRef = useRef(activeTag);
  const liveFeedUpdatesRef = useRef(preferences.liveFeedUpdates);
  feedFilterRef.current = feedFilter;
  activeTagRef.current = activeTag;
  liveFeedUpdatesRef.current = preferences.liveFeedUpdates;

  const showToast = useCallback((message: string, type: 'success' | 'error' = 'success') => {
    const id = Date.now();
    setToast({ id, message, type });
    setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 3600);
  }, []);

  const refreshConversations = useCallback(() => {
    if (!currentUser) {
      setConversations([]);
      return;
    }
    apiFetch<{ conversations: ConversationSummary[] }>('/api/conversations')
      .then((res) => setConversations(res.conversations))
      .catch(() => {});
  }, [currentUser?.id]);

  const refreshNotifications = useCallback(() => {
    if (!currentUser) {
      setNotifications([]);
      return;
    }
    apiFetch<{ notifications: NotificationItem[] }>('/api/notifications')
      .then((res) => setNotifications(res.notifications))
      .catch(() => {});
  }, [currentUser?.id]);

  // Initial session hydration
  useEffect(() => {
    apiFetch<{ user: UserProfile | null }>('/api/auth/me')
      .then((res) => setCurrentUser(res.user))
      .catch(() => setCurrentUser(null))
      .finally(() => setAuthChecked(true));
  }, []);

  // Sync user preferences when authenticated profile updates
  useEffect(() => {
    if (currentUser?.preferences) {
      const sanitized = sanitizeUserPreferences(currentUser.preferences);
      setPreferences(sanitized);
      if (!userSelectedFeedRef.current) {
        setFeedFilter(sanitized.defaultFeed);
      }
    }
  }, [currentUser]);

  // Apply personalization CSS variables & document traits in real time
  useEffect(() => {
    const root = document.documentElement;
    const isLight = preferences.colorMode === 'light';
    const accent = ACCENT_THEMES[preferences.accentTheme] || ACCENT_THEMES.violet;
    const surface = SURFACE_THEMES[preferences.surfaceTheme] || SURFACE_THEMES.obsidian;
    const palette = isLight ? surface.light : surface;

    root.dataset.theme = preferences.colorMode;
    root.classList.toggle('dark', !isLight);
    root.classList.toggle('light', isLight);
    root.style.setProperty('--cm-bg', palette.bg);
    root.style.setProperty('--cm-surface', palette.surface);
    root.style.setProperty('--cm-surface-elevated', palette.elevated);
    root.style.setProperty('--cm-accent', accent.primary);
    root.style.setProperty('--cm-accent-hover', accent.hover);
    root.style.setProperty('--cm-accent-soft', isLight ? accent.textOnLight : accent.soft);
    root.style.setProperty('--cm-accent-rgb', accent.rgb);
    root.dataset.density = preferences.feedDensity;
    root.dataset.textScale = preferences.textScale;
    root.dataset.reducedMotion = preferences.reducedMotion ? 'true' : 'false';
    root.lang = preferences.language || 'en';
  }, [preferences]);

  // Load feed, stories, communities, discovery (only when signed in)
  const loadHomeData = useCallback(() => {
    if (!currentUser) return;
    setLoadingFeed(true);
    setPendingStaticFeedCount(0);
    const params = new URLSearchParams({ filter: feedFilter });
    if (activeTag) params.set('tag', activeTag);

    Promise.all([
      apiFetch<{ posts: PostItem[] }>(`/api/posts?${params.toString()}`),
      apiFetch<{ stories: StoryItem[] }>('/api/stories'),
      apiFetch<{ communities: CommunityItem[] }>('/api/communities'),
      apiFetch<{ users: UserProfile[] }>('/api/users/suggested'),
      apiFetch<ExploreData>('/api/explore'),
    ])
      .then(([pRes, sRes, cRes, uRes, eRes]) => {
        setPosts(pRes.posts);
        setStories(sRes.stories);
        setCommunities(cRes.communities);
        setSuggestedUsers(uRes.users);
        setTrendingTags(eRes.trendingTags);
      })
      .catch((err) => showToast(err.message, 'error'))
      .finally(() => setLoadingFeed(false));
  }, [feedFilter, activeTag, currentUser?.id, showToast]);

  useEffect(() => {
    if (!authChecked || !currentUser) return;
    loadHomeData();
    refreshConversations();
    refreshNotifications();
  }, [authChecked, currentUser?.id, loadHomeData, refreshConversations, refreshNotifications]);

  // Live WebSocket connection for real-time messages, read receipts, notifications & presence
  useEffect(() => {
    if (!currentUser) {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      return;
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const token = getAuthToken();
    const qs = token ? `?token=${encodeURIComponent(token)}` : '';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws${qs}`);
    wsRef.current = ws;

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        const seq = ++wsSeqRef.current;

        if (!shouldApplyLiveFeedEvent(liveFeedUpdatesRef.current, msg.event)) {
          if (isNewContentBroadcast(msg.event)) {
            const creatorId =
              msg.payload?.post?.authorId ||
              msg.payload?.story?.authorId ||
              msg.payload?.video?.authorId ||
              msg.payload?.community?.ownerId;
            if (!creatorId || creatorId !== currentUser.id) {
              setPendingStaticFeedCount((c) => c + 1);
            }
          }
          return;
        }

        if (msg.event === 'message:new') {
          setIncomingWsMessage(msg.payload as MessageItem);
          refreshConversations();
        } else if (msg.event === 'message:read') {
          setReadReceiptUpdate(msg.payload);
        } else if (msg.event === 'notification:new') {
          const notif = msg.payload as NotificationItem;
          setNotifications((prev) => upsertById(prev, notif, 'start'));
        } else if (msg.event === 'presence:update') {
          const { userId, online } = msg.payload as { userId: string; online: boolean };
          setConversations((prev) =>
            prev.map((c) => (c.peer.id === userId ? { ...c, peer: { ...c.peer, online } } : c)),
          );
          setSuggestedUsers((prev) =>
            prev.map((u) => (u.id === userId ? { ...u, online } : u)),
          );
        } else if (msg.event === 'user:joined') {
          const user = msg.payload?.user as UserProfile | undefined;
          if (user) {
            setSuggestedUsers((prev) => mergeSuggestedUser(prev, user, currentUser.id));
            setWsUserJoinedEvent({ seq, user });
          }
        } else if (msg.event === 'post:created' || msg.event === 'post:updated') {
          const post = msg.payload?.post as PostItem | undefined;
          if (post) {
            setPosts((prev) =>
              mergeBroadcastPost(
                prev,
                post,
                currentUser.id,
                feedFilterRef.current,
                activeTagRef.current,
              ),
            );
            if (Array.isArray(msg.payload?.trendingTags)) {
              setTrendingTags(msg.payload.trendingTags);
            }
            setWsPostEvent({ seq, type: msg.event, payload: msg.payload });
          }
        } else if (msg.event === 'post:deleted') {
          const postId = msg.payload?.postId as string | undefined;
          if (postId) {
            setPosts((prev) => removeById(prev, postId));
            if (Array.isArray(msg.payload?.trendingTags)) {
              setTrendingTags(msg.payload.trendingTags);
            }
            setWsPostEvent({ seq, type: 'post:deleted', payload: msg.payload });
          }
        } else if (msg.event === 'post:engagement') {
          if (msg.payload?.postId) {
            setPosts((prev) => applyPostEngagement(prev, msg.payload));
            if (msg.payload.comment) {
              setIncomingFeedComment({ seq, comment: msg.payload.comment });
            }
            setWsPostEvent({ seq, type: 'post:engagement', payload: msg.payload });
          }
        } else if (msg.event === 'story:created') {
          const story = msg.payload?.story as StoryItem | undefined;
          if (story) {
            setStories((prev) => mergeStory(prev, story));
          }
        } else if (msg.event === 'story:viewed') {
          const { storyId, viewsCount } = msg.payload || {};
          if (storyId) {
            setStories((prev) =>
              prev.map((s) => (s.id === storyId ? { ...s, viewsCount } : s)),
            );
          }
        } else if (msg.event === 'story:deleted') {
          const storyId = msg.payload?.storyId as string | undefined;
          if (storyId) {
            setStories((prev) => removeById(prev, storyId));
          }
        } else if (
          msg.event === 'video:created' ||
          msg.event === 'video:deleted' ||
          msg.event === 'video:engagement'
        ) {
          if (Array.isArray(msg.payload?.trendingTags)) {
            setTrendingTags(msg.payload.trendingTags);
          }
          setWsVideoEvent({ seq, type: msg.event, payload: msg.payload });
        } else if (msg.event === 'community:created' || msg.event === 'community:updated') {
          const community = msg.payload?.community as CommunityItem | undefined;
          if (community) {
            setCommunities((prev) => mergeCommunity(prev, community));
            setWsCommunityEvent({ seq, type: msg.event, payload: { community } });
          }
        }
      } catch {
        // ignore malformed frames
      }
    };

    return () => {
      ws.close();
    };
  }, [currentUser?.id, refreshConversations]);

  function openAuth(mode: AuthMode = 'login') {
    setAuthModalMode(mode);
    setAuthModalOpen(true);
  }

  function handleOpenProfile(username: string) {
    setProfileUsername(username);
    setActiveTab('profile');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleOpenCommunity(communityId: string) {
    setSelectedCommunityId(communityId);
    setActiveTab('communities');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleHashtagClick(tag: string) {
    setActiveTag(tag);
    setFeedFilter('all');
    setActiveTab('home');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleStartMessage(recipientId: string) {
    if (!currentUser) {
      openAuth('login');
      return;
    }
    try {
      const res = await apiFetch<{ conversationId: string }>('/api/conversations', {
        method: 'POST',
        body: JSON.stringify({ recipientId }),
      });
      refreshConversations();
      setActiveConversationId(res.conversationId);
      setActiveTab('messages');
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  }

  async function handleLogout() {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    await signOut(auth).catch(() => {});
    setAuthToken(null);
    setCurrentUser(null);
    setPosts([]);
    setStories([]);
    setCommunities([]);
    setSuggestedUsers([]);
    setTrendingTags([]);
    setConversations([]);
    setNotifications([]);
    setIncomingWsMessage(null);
    setReadReceiptUpdate(null);
    setIncomingFeedComment(null);
    setWsPostEvent(null);
    setWsVideoEvent(null);
    setWsCommunityEvent(null);
    setWsUserJoinedEvent(null);
    setPendingStaticFeedCount(0);
    setActiveTag(null);
    setProfileUsername(null);
    setSelectedCommunityId(null);
    setActiveConversationId(null);
    setExploreQuery('');
    setSidebarSearch('');
    setAuthModalOpen(false);
    setReportTarget(null);
    setPreferences(DEFAULT_USER_PREFERENCES);
    userSelectedFeedRef.current = false;
    setFeedFilter('all');
    setActiveTab('home');
    setGatewayStep('welcome');
    showToast('Signed out.');
  }

  async function handleUpdatePreferences(partial: Partial<UserPreferences>) {
    const prevPrefs = preferences;
    const next = sanitizeUserPreferences({
      ...preferences,
      ...partial,
      notifications: partial.notifications
        ? { ...preferences.notifications, ...partial.notifications }
        : preferences.notifications,
    });
    setPreferences(next);
    liveFeedUpdatesRef.current = next.liveFeedUpdates;
    if (partial.defaultFeed) {
      userSelectedFeedRef.current = true;
      setFeedFilter(next.defaultFeed);
    }
    if (partial.liveFeedUpdates === true && currentUser) {
      loadHomeData();
    } else if (partial.liveFeedUpdates === false) {
      setPendingStaticFeedCount(0);
    }
    if (!currentUser) {
      showToast('Appearance preview applied. Sign in to save across devices.');
      return;
    }
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify({ preferences: next }),
      });
      setCurrentUser(res.user);
      if (partial.liveFeedUpdates !== undefined) {
        showToast(
          next.liveFeedUpdates
            ? 'Automatic real-time feed updates enabled.'
            : 'Static browsing mode enabled — refresh manually anytime.',
        );
      } else {
        showToast('Preferences saved.');
      }
    } catch (err: any) {
      setPreferences(prevPrefs);
      liveFeedUpdatesRef.current = prevPrefs.liveFeedUpdates;
      showToast(err.message, 'error');
    }
  }

  async function handleUpdatePrivacy(patch: {
    isPrivate?: boolean;
    messagePermission?: MessagePermission;
  }) {
    if (!currentUser) {
      openAuth('login');
      return;
    }
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setCurrentUser(res.user);
      void syncCurrentUserToFirestore(res.user);
      showToast('Privacy settings updated.');
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  }

  async function handleSidebarFollow(user: UserProfile) {
    if (!currentUser) {
      openAuth('login');
      return;
    }
    try {
      const res = await apiFetch<{ following: boolean }>(`/api/users/${user.id}/follow`, {
        method: 'POST',
      });
      setSuggestedUsers((prev) =>
        prev.map((u) =>
          u.id === user.id
            ? {
                ...u,
                isFollowing: res.following,
                followersCount: u.followersCount + (res.following ? 1 : -1),
              }
            : u,
        ),
      );
      showToast(res.following ? `Following @${user.username}` : `Unfollowed @${user.username}`);
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  }

  const unreadMessages = conversations.reduce((sum, c) => sum + c.unreadCount, 0);
  const unreadNotifs = notifications.filter((n) => !n.isRead).length;

  const navItems: {
    id: AppTab;
    label: string;
    icon: React.FC<{ className?: string }>;
    badge?: number;
  }[] = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'explore', label: 'Explore', icon: Compass },
    { id: 'videos', label: 'Videos', icon: Film },
    { id: 'messages', label: 'Messages', icon: MessageSquare, badge: unreadMessages },
    { id: 'communities', label: 'Communities', icon: Users },
    { id: 'notifications', label: 'Notifications', icon: Bell, badge: unreadNotifs },
    { id: 'profile', label: 'Profile', icon: User },
    { id: 'menu', label: 'Menu', icon: MenuIcon },
  ];

  if (currentUser?.role === 'admin') {
    navItems.push({ id: 'admin', label: 'Admin', icon: Shield });
  }

  const stage = resolveGatewayStage({
    authChecked,
    isAuthenticated: Boolean(currentUser),
    requestedStep: gatewayStep,
    skipWelcomeParam,
  });

  const stageTransition = prefersReducedMotion
    ? { duration: 0.01 }
    : { duration: 0.34, ease: [0.16, 1, 0.3, 1] as const };

  return (
    <div className="min-h-screen cm-shell-bg text-[#F4F3F8]">
      <AnimatePresence mode="wait">
        {stage === 'loading' && (
          <motion.div
            key="stage-loading"
            initial={prefersReducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={prefersReducedMotion ? undefined : { opacity: 0 }}
            transition={stageTransition}
            className="min-h-screen cm-shell-bg flex flex-col items-center justify-center gap-4 px-6"
          >
            <ConnectMeLogo size={42} />
            <div className="flex items-center gap-2 text-xs text-zinc-400">
              <span className="w-2 h-2 rounded-full cm-accent-solid animate-pulse" />
              <span>Checking your session...</span>
            </div>
          </motion.div>
        )}

        {(stage === 'welcome' || stage === 'auth') && (
          <motion.div
            key="stage-gateway"
            initial={prefersReducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={prefersReducedMotion ? undefined : { opacity: 0, scale: 0.99 }}
            transition={stageTransition}
          >
            <WelcomeAuthGateway
              stage={stage}
              colorMode={preferences.colorMode}
              onToggleColorMode={() =>
                void handleUpdatePreferences({
                  colorMode: preferences.colorMode === 'dark' ? 'light' : 'dark',
                })
              }
              onChangeStage={setGatewayStep}
              onSuccess={(user, _token, message) => {
                setCurrentUser(user);
                setActiveTab('home');
                if (message) showToast(message);
              }}
            />
          </motion.div>
        )}

        {stage === 'app' && currentUser && (
          <motion.div
            key="stage-app"
            initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReducedMotion ? undefined : { opacity: 0, y: 10 }}
            transition={stageTransition}
          >
      {/* Mobile Compact Top Header (<= 56px) */}
      <header className="lg:hidden sticky top-0 z-30 h-14 px-4 bg-[var(--cm-bg)]/90 backdrop-blur-md border-b border-white/10 flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={() => {
            setActiveTab('home');
            setSelectedCommunityId(null);
          }}
          aria-label="ConnectMe Home"
        >
          <ConnectMeLogo size={30} />
        </button>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTab('communities')}
            aria-label="Communities"
            className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-zinc-300 hover:text-white"
          >
            <Users className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('notifications')}
            aria-label="Notifications"
            className="relative min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-zinc-300 hover:text-white"
          >
            <Bell className="w-5 h-5" />
            {unreadNotifs > 0 && (
              <span className="absolute top-2 right-2 w-2 h-2 rounded-full cm-accent-solid" />
            )}
          </button>
          {currentUser.role === 'admin' && (
            <button
              type="button"
              onClick={() => setActiveTab('admin')}
              aria-label="Admin Console"
              className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center cm-accent-text"
            >
              <Shield className="w-5 h-5" />
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              void handleUpdatePreferences({
                colorMode: preferences.colorMode === 'dark' ? 'light' : 'dark',
              })
            }
            aria-label={preferences.colorMode === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-zinc-300 hover:text-white"
          >
            {preferences.colorMode === 'dark' ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('menu')}
            aria-label="Open Menu & Settings"
            className={`min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center ${
              activeTab === 'menu' ? 'cm-accent-text bg-white/10' : 'text-zinc-300 hover:text-white'
            }`}
          >
            <MenuIcon className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Main 3-Column Desktop Shell */}
      <div className="max-w-[1380px] mx-auto px-3 sm:px-6 lg:px-8 flex gap-6 pb-24 lg:pb-10 pt-4 lg:pt-6">
        {/* Left Navigation Sidebar (Desktop) */}
        <aside className="hidden lg:flex flex-col w-64 shrink-0 sticky top-6 self-start max-h-[calc(100vh-3rem)] justify-between gap-6">
          <div className="space-y-6">
            <div className="px-2 flex items-start justify-between gap-2">
              <div>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('home');
                    setSelectedCommunityId(null);
                    setActiveTag(null);
                  }}
                  aria-label="ConnectMe Home"
                >
                  <ConnectMeLogo size={34} />
                </button>
                <p className="text-xs text-zinc-500 mt-2 pl-1">Connect. Share. Discover.</p>
              </div>
              <button
                type="button"
                onClick={() =>
                  void handleUpdatePreferences({
                    colorMode: preferences.colorMode === 'dark' ? 'light' : 'dark',
                  })
                }
                aria-label={preferences.colorMode === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                title={preferences.colorMode === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                className="min-w-[36px] min-h-[36px] rounded-xl border border-white/10 bg-white/[0.04] hover:bg-white/10 flex items-center justify-center text-zinc-300 hover:text-white transition-colors shrink-0"
              >
                {preferences.colorMode === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
            </div>

            <nav aria-label="Primary navigation" className="space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      if (item.id === 'profile' && currentUser) {
                        setProfileUsername(currentUser.username);
                      }
                      if (item.id === 'communities') {
                        setSelectedCommunityId(null);
                      }
                      setActiveTab(item.id);
                    }}
                    className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl flex items-center justify-between gap-3 text-sm font-medium transition-colors ${
                      active
                        ? 'cm-accent-pill text-white border'
                        : 'text-zinc-400 hover:text-white hover:bg-white/[0.04] border border-transparent'
                    }`}
                  >
                    <span className="inline-flex items-center gap-3 whitespace-nowrap">
                      <Icon className={`w-5 h-5 ${active ? 'cm-accent-text' : ''}`} />
                      <span>{item.label}</span>
                    </span>
                    {item.badge && item.badge > 0 ? (
                      <span className="font-mono-num text-[11px] font-bold cm-accent-solid text-white px-2 py-0.5 rounded-full">
                        {item.badge}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Account Card */}
          <div className="cm-card rounded-2xl p-3.5">
            <button
              type="button"
              onClick={() => handleOpenProfile(currentUser.username)}
              className="w-full flex items-center gap-3 text-left group"
            >
              <UserAvatar
                src={currentUser.avatarUrl}
                name={currentUser.displayName}
                size="md"
                online
              />
              <div className="min-w-0 flex-1">
                <p className="font-display text-sm font-semibold text-white truncate group-hover:text-[var(--cm-accent-soft)]">
                  {currentUser.displayName}
                </p>
                <p className="text-xs text-zinc-400 truncate">@{currentUser.username}</p>
              </div>
            </button>
          </div>
        </aside>

        {/* Center Content Viewport */}
        <main className="flex-1 min-w-0 max-w-2xl mx-auto w-full">
          {activeTab === 'home' && (
            <FeedView
              posts={posts}
              stories={stories}
              communities={communities}
              loading={loadingFeed}
              feedFilter={feedFilter}
              activeTag={activeTag}
              currentUser={currentUser}
              incomingComment={incomingFeedComment}
              liveFeedUpdates={preferences.liveFeedUpdates}
              pendingUpdatesCount={pendingStaticFeedCount}
              onRefreshFeed={loadHomeData}
              onChangeFilter={(nextFilter) => {
                userSelectedFeedRef.current = true;
                setFeedFilter(nextFilter);
              }}
              onClearTag={() => setActiveTag(null)}
              onHashtagClick={handleHashtagClick}
              onRequireAuth={() => openAuth('login')}
              onPostCreated={(newPost) =>
                setPosts((prev) =>
                  mergeBroadcastPost(prev, newPost, currentUser.id, feedFilterRef.current, activeTagRef.current),
                )
              }
              onPostUpdated={(updated) =>
                setPosts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)))
              }
              onPostDeleted={(id) => setPosts((prev) => removeById(prev, id))}
              onStoryCreated={(s) => setStories((prev) => mergeStory(prev, s))}
              onStoryDeleted={(id) => setStories((prev) => removeById(prev, id))}
              onStoryViewed={(id, viewsCount) =>
                setStories((prev) =>
                  prev.map((s) => (s.id === id ? { ...s, viewedByMe: true, viewsCount } : s)),
                )
              }
              onOpenProfile={handleOpenProfile}
              onOpenCommunity={handleOpenCommunity}
              onReport={(t) => setReportTarget(t)}
              onToast={showToast}
            />
          )}

          {activeTab === 'explore' && (
            <ExploreView
              initialQuery={exploreQuery}
              currentUser={currentUser}
              wsPostEvent={wsPostEvent}
              wsVideoEvent={wsVideoEvent}
              wsCommunityEvent={wsCommunityEvent}
              wsUserJoinedEvent={wsUserJoinedEvent}
              onRequireAuth={() => openAuth('login')}
              onOpenProfile={handleOpenProfile}
              onOpenCommunity={handleOpenCommunity}
              onOpenVideos={() => setActiveTab('videos')}
              onHashtagClick={handleHashtagClick}
              onReport={(t) => setReportTarget(t)}
              onToast={showToast}
            />
          )}

          {activeTab === 'videos' && (
            <VideosView
              currentUser={currentUser}
              autoplayDefault={preferences.autoplayVideos}
              wsVideoEvent={wsVideoEvent}
              onRequireAuth={() => openAuth('login')}
              onOpenProfile={handleOpenProfile}
              onHashtagClick={handleHashtagClick}
              onReport={(t) => setReportTarget(t)}
              onToast={showToast}
            />
          )}

          {activeTab === 'messages' && (
            <MessagesView
              currentUser={currentUser}
              activeConversationId={activeConversationId}
              conversations={conversations}
              incomingWsMessage={incomingWsMessage}
              readReceiptUpdate={readReceiptUpdate}
              onSelectConversation={setActiveConversationId}
              onRefreshConversations={refreshConversations}
              onRequireAuth={() => openAuth('login')}
              onOpenProfile={handleOpenProfile}
              onToast={showToast}
            />
          )}

          {activeTab === 'communities' && (
            <CommunitiesView
              currentUser={currentUser}
              selectedCommunityId={selectedCommunityId}
              wsCommunityEvent={wsCommunityEvent}
              wsPostEvent={wsPostEvent}
              onSelectCommunity={setSelectedCommunityId}
              onRequireAuth={() => openAuth('login')}
              onOpenProfile={handleOpenProfile}
              onHashtagClick={handleHashtagClick}
              onReport={(t) => setReportTarget(t)}
              onToast={showToast}
            />
          )}

          {activeTab === 'notifications' && (
            <NotificationsView
              currentUser={currentUser}
              notifications={notifications}
              onMarkAllRead={() =>
                setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })))
              }
              onRequireAuth={() => openAuth('login')}
              onNavigateNotification={(n) => {
                if (n.entityType === 'conversation' && n.entityId) {
                  setActiveConversationId(n.entityId);
                  setActiveTab('messages');
                } else if (n.entityType === 'community' && n.entityId) {
                  handleOpenCommunity(n.entityId);
                } else if (n.entityType === 'video') {
                  setActiveTab('videos');
                } else {
                  handleOpenProfile(n.actorUsername);
                }
              }}
              onToast={showToast}
            />
          )}

          {activeTab === 'profile' && (
            <ProfileView
              username={profileUsername}
              currentUser={currentUser}
              onRequireAuth={() => openAuth('login')}
              onVerifyEmail={() => openAuth('verify_email')}
              onUserUpdated={(u) => {
                setCurrentUser(u);
                void syncCurrentUserToFirestore(u);
              }}
              onOpenProfile={handleOpenProfile}
              onOpenCommunity={handleOpenCommunity}
              onStartMessage={(uid) => void handleStartMessage(uid)}
              onHashtagClick={handleHashtagClick}
              onOpenVideos={() => setActiveTab('videos')}
              onLogout={() => void handleLogout()}
              onReport={(t) => setReportTarget(t)}
              onToast={showToast}
            />
          )}

          {activeTab === 'menu' && (
            <MenuView
              currentUser={currentUser}
              preferences={preferences}
              unreadMessages={unreadMessages}
              unreadNotifs={unreadNotifs}
              onUpdatePreferences={handleUpdatePreferences}
              onUpdatePrivacy={handleUpdatePrivacy}
              onNavigateTab={(tab, opts) => {
                if (opts?.feedFilter) {
                  userSelectedFeedRef.current = true;
                  setFeedFilter(opts.feedFilter);
                }
                if (tab === 'profile' && currentUser) {
                  setProfileUsername(currentUser.username);
                }
                if (tab === 'communities') {
                  setSelectedCommunityId(null);
                }
                setActiveTab(tab);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onOpenProfile={handleOpenProfile}
              onRequireAuth={() => openAuth('login')}
              onVerifyEmail={() => openAuth('verify_email')}
              onLogout={() => void handleLogout()}
              onToast={showToast}
            />
          )}

          {activeTab === 'admin' && (
            <AdminDashboardView currentUser={currentUser} onToast={showToast} />
          )}
        </main>

        {/* Right Discovery Sidebar (Desktop xl+) */}
        <aside className="hidden xl:flex flex-col w-80 shrink-0 sticky top-6 self-start space-y-5">
          {/* Quick Global Search */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setExploreQuery(sidebarSearch);
              setActiveTab('explore');
            }}
            className="relative"
          >
            <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={sidebarSearch}
              onChange={(e) => setSidebarSearch(e.target.value)}
              placeholder="Search ConnectMe..."
              aria-label="Quick search ConnectMe"
              className="w-full bg-[var(--cm-surface)] border border-white/10 focus:border-[var(--cm-accent)] rounded-xl pl-10 pr-4 py-2.5 text-sm text-white outline-none"
            />
          </form>

          {/* Suggested Accounts */}
          <section className="cm-card rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold text-white">Suggested Creators</h2>
              <button
                type="button"
                onClick={() => setActiveTab('explore')}
                className="text-xs cm-accent-text hover:text-white"
              >
                See all
              </button>
            </div>
            <div className="space-y-3">
              {suggestedUsers.length === 0 ? (
                <p className="text-xs text-zinc-500 leading-relaxed">
                  No other members have joined yet. New accounts appear here live as people sign up.
                </p>
              ) : (
                suggestedUsers.slice(0, 4).map((u) => (
                  <div key={u.id} className="flex items-center justify-between gap-2.5">
                    <button
                      type="button"
                      onClick={() => handleOpenProfile(u.username)}
                      className="flex items-center gap-2.5 min-w-0 text-left"
                    >
                      <UserAvatar src={u.avatarUrl} name={u.displayName} size="sm" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">{u.displayName}</p>
                        <p className="text-[11px] text-zinc-400 truncate">@{u.username}</p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSidebarFollow(u)}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap inline-flex items-center gap-1 ${
                        u.isFollowing
                          ? 'bg-white/10 text-white'
                          : 'cm-accent-solid hover:opacity-90 text-white'
                      }`}
                    >
                      {u.isFollowing ? (
                        <>
                          <UserCheck className="w-3 h-3" />
                          <span>Following</span>
                        </>
                      ) : (
                        <>
                          <UserPlus className="w-3 h-3" />
                          <span>Follow</span>
                        </>
                      )}
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>

          {/* Trending Topics */}
          <section className="cm-card rounded-2xl p-4 space-y-3">
            <h2 className="font-display text-sm font-bold text-white flex items-center gap-1.5">
              <Hash className="w-4 h-4 cm-accent-text" />
              <span>Trending Topics</span>
            </h2>
            <div className="space-y-2">
              {trendingTags.length === 0 ? (
                <p className="text-xs text-zinc-500 leading-relaxed">
                  No trending hashtags yet. Include #hashtags in posts or videos to spark trends.
                </p>
              ) : (
                trendingTags.slice(0, 5).map((t) => (
                  <button
                    key={t.tag}
                    type="button"
                    onClick={() => handleHashtagClick(t.tag)}
                    className="w-full flex items-center justify-between text-left py-1 hover:text-white group"
                  >
                    <span className="text-xs font-medium cm-accent-text group-hover:underline">
                      #{t.tag}
                    </span>
                    <span className="text-[11px] text-zinc-500 font-mono-num">
                      {t.count === 1 ? '1 post' : `${t.count} posts`}
                    </span>
                  </button>
                ))
              )}
            </div>
          </section>

          {/* Popular Communities */}
          <section className="cm-card rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold text-white">Communities</h2>
              <button
                type="button"
                onClick={() => {
                  setSelectedCommunityId(null);
                  setActiveTab('communities');
                }}
                className="text-xs cm-accent-text hover:text-white"
              >
                Explore
              </button>
            </div>
            <div className="space-y-2.5">
              {communities.length === 0 ? (
                <div className="space-y-2">
                  <p className="text-xs text-zinc-500 leading-relaxed">
                    No communities created yet. Start the first space for your topic.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCommunityId(null);
                      setActiveTab('communities');
                    }}
                    className="text-xs font-medium cm-accent-text hover:underline"
                  >
                    Create a community
                  </button>
                </div>
              ) : (
                communities.slice(0, 3).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => handleOpenCommunity(c.id)}
                    className="w-full p-2.5 rounded-xl bg-[var(--cm-bg)] border border-white/[0.06] hover:border-[rgba(var(--cm-accent-rgb),0.45)] text-left transition-colors"
                  >
                    <p className="text-xs font-semibold text-white truncate">{c.name}</p>
                    <p className="text-[11px] text-zinc-400 font-mono-num mt-0.5">
                      {formatCompactCount(c.membersCount)} members
                    </p>
                  </button>
                ))
              )}
            </div>
          </section>
        </aside>
      </div>

      {/* Mobile Fixed Bottom Navigation Bar (h-16 = 64px) */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 h-16 bg-[var(--cm-bg)]/95 backdrop-blur-md border-t border-white/10 grid grid-cols-5 items-center"
      >
        {(
          [
            { id: 'home', label: 'Home', icon: Home },
            { id: 'explore', label: 'Explore', icon: Compass },
            { id: 'videos', label: 'Videos', icon: Film },
            { id: 'messages', label: 'Messages', icon: MessageSquare, badge: unreadMessages },
            { id: 'profile', label: 'Profile', icon: User },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                if (item.id === 'profile' && currentUser) {
                  setProfileUsername(currentUser.username);
                }
                setActiveTab(item.id);
              }}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 relative ${
                active ? 'cm-accent-text' : 'text-zinc-400'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] font-medium">{item.label}</span>
              {'badge' in item && item.badge && item.badge > 0 ? (
                <span className="absolute top-1.5 right-1/4 w-2 h-2 rounded-full cm-accent-solid" />
              ) : null}
            </button>
          );
        })}
      </nav>

      {/* Modals */}
      <AuthModal
        open={authModalOpen}
        initialMode={authModalMode}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={(user, _token, message) => {
          setCurrentUser(user);
          if (message) showToast(message);
        }}
      />

      <ReportModal
        target={reportTarget}
        onClose={() => setReportTarget(null)}
        onSubmitted={(msg) => showToast(msg)}
      />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Toast Feedback */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-20 lg:bottom-6 right-4 sm:right-6 z-50 px-4 py-3 rounded-xl border shadow-xl flex items-center gap-2.5 text-sm ${
            toast.type === 'error'
              ? 'bg-[#1D0F16] border-red-500/40 text-red-100'
              : 'bg-[var(--cm-surface-elevated)] border-[rgba(var(--cm-accent-rgb),0.5)] text-white'
          }`}
        >
          {toast.type === 'error' ? (
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 cm-accent-text shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}
