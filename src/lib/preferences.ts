export type ColorMode = 'dark' | 'light';
export type AccentThemeId = 'violet' | 'indigo' | 'magenta' | 'cyan' | 'emerald';
export type SurfaceThemeId = 'obsidian' | 'oled' | 'midnight';
export type FeedDensity = 'comfortable' | 'compact';
export type DefaultFeedTab = 'all' | 'following';
export type TextScale = 'default' | 'large';
export type MentionPermission = 'everyone' | 'followers' | 'nobody';

export interface NotificationPrefs {
  likes: boolean;
  comments: boolean;
  follows: boolean;
  messages: boolean;
  communityInvites: boolean;
  mentions: boolean;
}

export interface UserPreferences {
  colorMode: ColorMode;
  accentTheme: AccentThemeId;
  surfaceTheme: SurfaceThemeId;
  feedDensity: FeedDensity;
  defaultFeed: DefaultFeedTab;
  textScale: TextScale;
  autoplayVideos: boolean;
  liveFeedUpdates: boolean;
  reducedMotion: boolean;
  showOnlineStatus: boolean;
  mentionPermission: MentionPermission;
  language: string;
  notifications: NotificationPrefs;
}

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  colorMode: 'dark',
  accentTheme: 'violet',
  surfaceTheme: 'obsidian',
  feedDensity: 'comfortable',
  defaultFeed: 'all',
  textScale: 'default',
  autoplayVideos: true,
  liveFeedUpdates: true,
  reducedMotion: false,
  showOnlineStatus: true,
  mentionPermission: 'everyone',
  language: 'en',
  notifications: {
    likes: true,
    comments: true,
    follows: true,
    messages: true,
    communityInvites: true,
    mentions: true,
  },
};

export const ACCENT_THEMES: Record<
  AccentThemeId,
  { label: string; primary: string; hover: string; soft: string; textOnLight: string; rgb: string }
> = {
  violet: {
    label: 'Electric Violet',
    primary: '#8B5CF6',
    hover: '#7C3AED',
    soft: '#A78BFA',
    textOnLight: '#6D28D9',
    rgb: '139, 92, 246',
  },
  indigo: {
    label: 'Royal Indigo',
    primary: '#6366F1',
    hover: '#4F46E5',
    soft: '#818CF8',
    textOnLight: '#4338CA',
    rgb: '99, 102, 241',
  },
  magenta: {
    label: 'Magenta Pulse',
    primary: '#D946EF',
    hover: '#C026D3',
    soft: '#E879F9',
    textOnLight: '#A21CAF',
    rgb: '217, 70, 239',
  },
  cyan: {
    label: 'Cyan Horizon',
    primary: '#06B6D4',
    hover: '#0891B2',
    soft: '#22D3EE',
    textOnLight: '#0E7490',
    rgb: '6, 182, 212',
  },
  emerald: {
    label: 'Emerald Studio',
    primary: '#10B981',
    hover: '#059669',
    soft: '#34D399',
    textOnLight: '#047857',
    rgb: '16, 185, 129',
  },
};

export const SURFACE_THEMES: Record<
  SurfaceThemeId,
  {
    label: string;
    lightLabel: string;
    description: string;
    lightDescription: string;
    bg: string;
    surface: string;
    elevated: string;
    light: { bg: string; surface: string; elevated: string };
  }
> = {
  obsidian: {
    label: 'Obsidian',
    lightLabel: 'Lavender Mist',
    description: 'Signature deep obsidian black & dark plum cards',
    lightDescription: 'Soft daylight lavender backdrop with crisp white cards',
    bg: '#08070D',
    surface: '#110F1A',
    elevated: '#171424',
    light: {
      bg: '#F4F2FA',
      surface: '#FFFFFF',
      elevated: '#ECE8F7',
    },
  },
  oled: {
    label: 'Pure OLED',
    lightLabel: 'Pure Paper',
    description: 'True #000000 black canvas for maximum contrast',
    lightDescription: 'Clean bright white paper surface with soft neutral borders',
    bg: '#000000',
    surface: '#0B0B10',
    elevated: '#13131B',
    light: {
      bg: '#FAFAFC',
      surface: '#FFFFFF',
      elevated: '#F1F0F6',
    },
  },
  midnight: {
    label: 'Midnight Slate',
    lightLabel: 'Daylight Slate',
    description: 'Cool deep-indigo slate backdrop',
    lightDescription: 'Cool daylight slate tone with clean high-contrast cards',
    bg: '#090D18',
    surface: '#111827',
    elevated: '#192236',
    light: {
      bg: '#EFF3F8',
      surface: '#FFFFFF',
      elevated: '#E4EAF2',
    },
  },
};

export const SUPPORTED_LANGUAGES = [
  { code: 'en', label: 'English (Global)' },
  { code: 'es', label: 'Español' },
  { code: 'fr', label: 'Français' },
  { code: 'de', label: 'Deutsch' },
  { code: 'pt', label: 'Português' },
  { code: 'ja', label: '日本語' },
];

export function sanitizeUserPreferences(input: unknown): UserPreferences {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const rawNotifs = (
    raw.notifications && typeof raw.notifications === 'object' ? raw.notifications : {}
  ) as Record<string, unknown>;

  const colorMode: ColorMode =
    raw.colorMode === 'light' || raw.colorMode === 'dark'
      ? raw.colorMode
      : DEFAULT_USER_PREFERENCES.colorMode;

  const accentTheme: AccentThemeId =
    typeof raw.accentTheme === 'string' && raw.accentTheme in ACCENT_THEMES
      ? (raw.accentTheme as AccentThemeId)
      : DEFAULT_USER_PREFERENCES.accentTheme;

  const surfaceTheme: SurfaceThemeId =
    typeof raw.surfaceTheme === 'string' && raw.surfaceTheme in SURFACE_THEMES
      ? (raw.surfaceTheme as SurfaceThemeId)
      : DEFAULT_USER_PREFERENCES.surfaceTheme;

  const feedDensity: FeedDensity =
    raw.feedDensity === 'compact' || raw.feedDensity === 'comfortable'
      ? raw.feedDensity
      : DEFAULT_USER_PREFERENCES.feedDensity;

  const defaultFeed: DefaultFeedTab =
    raw.defaultFeed === 'following' || raw.defaultFeed === 'all'
      ? raw.defaultFeed
      : DEFAULT_USER_PREFERENCES.defaultFeed;

  const textScale: TextScale =
    raw.textScale === 'large' || raw.textScale === 'default'
      ? raw.textScale
      : DEFAULT_USER_PREFERENCES.textScale;

  const mentionPermission: MentionPermission =
    raw.mentionPermission === 'everyone' ||
    raw.mentionPermission === 'followers' ||
    raw.mentionPermission === 'nobody'
      ? raw.mentionPermission
      : DEFAULT_USER_PREFERENCES.mentionPermission;

  const validLang = SUPPORTED_LANGUAGES.some((l) => l.code === raw.language)
    ? (raw.language as string)
    : DEFAULT_USER_PREFERENCES.language;

  return {
    colorMode,
    accentTheme,
    surfaceTheme,
    feedDensity,
    defaultFeed,
    textScale,
    autoplayVideos:
      typeof raw.autoplayVideos === 'boolean'
        ? raw.autoplayVideos
        : DEFAULT_USER_PREFERENCES.autoplayVideos,
    liveFeedUpdates:
      typeof raw.liveFeedUpdates === 'boolean'
        ? raw.liveFeedUpdates
        : DEFAULT_USER_PREFERENCES.liveFeedUpdates,
    reducedMotion:
      typeof raw.reducedMotion === 'boolean'
        ? raw.reducedMotion
        : DEFAULT_USER_PREFERENCES.reducedMotion,
    showOnlineStatus:
      typeof raw.showOnlineStatus === 'boolean'
        ? raw.showOnlineStatus
        : DEFAULT_USER_PREFERENCES.showOnlineStatus,
    mentionPermission,
    language: validLang,
    notifications: {
      likes:
        typeof rawNotifs.likes === 'boolean'
          ? rawNotifs.likes
          : DEFAULT_USER_PREFERENCES.notifications.likes,
      comments:
        typeof rawNotifs.comments === 'boolean'
          ? rawNotifs.comments
          : DEFAULT_USER_PREFERENCES.notifications.comments,
      follows:
        typeof rawNotifs.follows === 'boolean'
          ? rawNotifs.follows
          : DEFAULT_USER_PREFERENCES.notifications.follows,
      messages:
        typeof rawNotifs.messages === 'boolean'
          ? rawNotifs.messages
          : DEFAULT_USER_PREFERENCES.notifications.messages,
      communityInvites:
        typeof rawNotifs.communityInvites === 'boolean'
          ? rawNotifs.communityInvites
          : DEFAULT_USER_PREFERENCES.notifications.communityInvites,
      mentions:
        typeof rawNotifs.mentions === 'boolean'
          ? rawNotifs.mentions
          : DEFAULT_USER_PREFERENCES.notifications.mentions,
    },
  };
}

export function shouldDeliverNotification(
  prefs: UserPreferences,
  type: 'follow' | 'like' | 'comment' | 'reply' | 'message' | 'community_invite' | 'mention',
): boolean {
  switch (type) {
    case 'like':
      return prefs.notifications.likes;
    case 'comment':
    case 'reply':
      return prefs.notifications.comments;
    case 'follow':
      return prefs.notifications.follows;
    case 'message':
      return prefs.notifications.messages;
    case 'community_invite':
      return prefs.notifications.communityInvites;
    case 'mention':
      return prefs.notifications.mentions;
    default:
      return true;
  }
}
