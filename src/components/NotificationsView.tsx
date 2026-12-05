import React from 'react';
import { Bell, Heart, MessageCircle, UserPlus, Users, Mail, AtSign, CheckCheck } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatRelativeTime } from '../lib/domainRules';
import type { NotificationItem, UserProfile } from '../types';
import { UserAvatar } from './UserAvatar';

interface NotificationsViewProps {
  currentUser: UserProfile | null;
  notifications: NotificationItem[];
  onMarkAllRead: () => void;
  onRequireAuth: () => void;
  onNavigateNotification: (n: NotificationItem) => void;
  onToast: (message: string, type?: 'success' | 'error') => void;
}

const ICON_MAP = {
  follow: UserPlus,
  like: Heart,
  comment: MessageCircle,
  reply: MessageCircle,
  message: Mail,
  community_invite: Users,
  mention: AtSign,
};

export const NotificationsView: React.FC<NotificationsViewProps> = ({
  currentUser,
  notifications,
  onMarkAllRead,
  onRequireAuth,
  onNavigateNotification,
  onToast,
}) => {
  if (!currentUser) {
    return (
      <div className="cm-card-accent rounded-2xl p-10 text-center space-y-3">
        <Bell className="w-8 h-8 text-[#A78BFA] mx-auto" />
        <h2 className="font-display text-xl font-bold text-white">Notifications</h2>
        <p className="text-sm text-zinc-400">
          Sign in to receive real-time alerts for followers, likes, comments, replies, messages, and community invitations.
        </p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="cm-glow-btn px-5 py-2.5 rounded-xl text-sm font-semibold text-white"
        >
          Sign In
        </button>
      </div>
    );
  }

  async function handleReadAll() {
    try {
      await apiFetch('/api/notifications/read-all', { method: 'POST' });
      onMarkAllRead();
      onToast('All notifications marked as read.');
    } catch (err: any) {
      onToast(err.message, 'error');
    }
  }

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  return (
    <div className="space-y-4">
      <div className="cm-card-accent rounded-2xl p-5 flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold text-white">Notifications</h1>
          <p className="text-xs text-zinc-400 mt-0.5 font-mono-num">
            {unreadCount} unread updates
          </p>
        </div>
        {unreadCount > 0 && (
          <button
            type="button"
            onClick={() => void handleReadAll()}
            className="px-3.5 py-2 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-medium text-white inline-flex items-center gap-1.5"
          >
            <CheckCheck className="w-4 h-4 text-[#A78BFA]" />
            <span>Mark all read</span>
          </button>
        )}
      </div>

      <div className="cm-card rounded-2xl divide-y divide-white/[0.06] overflow-hidden">
        {notifications.length === 0 ? (
          <div className="p-10 text-center text-sm text-zinc-400">
            You are all caught up. Activity will appear here in real time.
          </div>
        ) : (
          notifications.map((n) => {
            const Icon = ICON_MAP[n.type] || Bell;
            return (
              <button
                key={n.id}
                type="button"
                onClick={() => onNavigateNotification(n)}
                className={`w-full p-4 text-left flex items-start gap-3.5 transition-colors hover:bg-white/[0.03] ${
                  !n.isRead ? 'bg-[#8B5CF6]/[0.07]' : ''
                }`}
              >
                <div className="relative shrink-0">
                  <UserAvatar src={n.actorAvatarUrl} name={n.actorDisplayName} size="md" />
                  <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-[#110F1A] border border-white/15 flex items-center justify-center text-[#A78BFA]">
                    <Icon className="w-3 h-3" />
                  </span>
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-zinc-100 leading-snug">{n.message}</p>
                  <p className="text-xs text-zinc-500 mt-1 font-mono-num">
                    @{n.actorUsername} · {formatRelativeTime(n.createdAt)}
                  </p>
                </div>
                {!n.isRead && (
                  <span className="w-2 h-2 rounded-full bg-[#8B5CF6] mt-2 shrink-0" aria-label="Unread" />
                )}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
};
