import React, { useEffect, useRef, useState } from 'react';
import { Send, Paperclip, CheckCheck, Check, Plus, X, ArrowLeft } from 'lucide-react';
import { apiFetch, uploadMedia } from '../lib/api';
import { formatRelativeTime } from '../lib/domainRules';
import type { ConversationSummary, MessageItem, UserProfile } from '../types';
import { UserAvatar } from './UserAvatar';

interface MessagesViewProps {
  currentUser: UserProfile | null;
  activeConversationId: string | null;
  conversations: ConversationSummary[];
  incomingWsMessage: MessageItem | null;
  readReceiptUpdate: { conversationId: string; readAt: string; readerId: string } | null;
  onSelectConversation: (convId: string | null) => void;
  onRefreshConversations: () => void;
  onRequireAuth: () => void;
  onOpenProfile: (username: string) => void;
  onToast: (message: string, type?: 'success' | 'error') => void;
}

export const MessagesView: React.FC<MessagesViewProps> = ({
  currentUser,
  activeConversationId,
  conversations,
  incomingWsMessage,
  readReceiptUpdate,
  onSelectConversation,
  onRefreshConversations,
  onRequireAuth,
  onOpenProfile,
  onToast,
}) => {
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [text, setText] = useState('');
  const [attachmentUrl, setAttachmentUrl] = useState<string | null>(null);
  const [attachmentType, setAttachmentType] = useState<'none' | 'image' | 'video'>('none');
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);

  const [newChatOpen, setNewChatOpen] = useState(false);
  const [suggestedPeers, setSuggestedPeers] = useState<UserProfile[]>([]);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const activeConv = conversations.find((c) => c.id === activeConversationId) || null;

  useEffect(() => {
    if (!currentUser || !activeConversationId) {
      setMessages([]);
      return;
    }
    setLoadingMsgs(true);
    apiFetch<{ messages: MessageItem[] }>(`/api/conversations/${activeConversationId}/messages`)
      .then((res) => {
        setMessages(res.messages);
        onRefreshConversations();
      })
      .catch((err) => onToast(err.message, 'error'))
      .finally(() => setLoadingMsgs(false));
  }, [activeConversationId, currentUser?.id]);

  useEffect(() => {
    if (!incomingWsMessage) return;
    if (incomingWsMessage.conversationId === activeConversationId) {
      setMessages((prev) =>
        prev.some((m) => m.id === incomingWsMessage.id) ? prev : [...prev, incomingWsMessage],
      );
      apiFetch(`/api/conversations/${activeConversationId}/messages`).catch(() => {});
    }
  }, [incomingWsMessage, activeConversationId]);

  useEffect(() => {
    if (!readReceiptUpdate || readReceiptUpdate.conversationId !== activeConversationId) return;
    setMessages((prev) =>
      prev.map((m) =>
        m.senderId === currentUser?.id && !m.readAt ? { ...m, readAt: readReceiptUpdate.readAt } : m,
      ),
    );
  }, [readReceiptUpdate, activeConversationId, currentUser?.id]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  if (!currentUser) {
    return (
      <div className="cm-card-accent rounded-2xl p-10 text-center space-y-3">
        <h2 className="font-display text-xl font-bold text-white">Private Messaging</h2>
        <p className="text-sm text-zinc-400 max-w-md mx-auto">
          Sign in to send real-time direct messages, photos, and videos with read receipts.
        </p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="cm-glow-btn px-5 py-2.5 rounded-xl text-sm font-semibold text-white"
        >
          Sign In to Message
        </button>
      </div>
    );
  }

  async function handleOpenNewChat() {
    setNewChatOpen(true);
    try {
      const res = await apiFetch<{ users: UserProfile[] }>('/api/users/suggested');
      setSuggestedPeers(res.users);
    } catch (err: any) {
      onToast(err.message, 'error');
    }
  }

  async function handleStartConversation(recipientId: string) {
    try {
      const res = await apiFetch<{ conversationId: string }>('/api/conversations', {
        method: 'POST',
        body: JSON.stringify({ recipientId }),
      });
      setNewChatOpen(false);
      onRefreshConversations();
      onSelectConversation(res.conversationId);
    } catch (err: any) {
      onToast(err.message, 'error');
    }
  }

  async function handleAttachFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const uploaded = await uploadMedia(file);
      setAttachmentUrl(uploaded.url);
      setAttachmentType(uploaded.mediaType);
      onToast('Attachment ready.');
    } catch (err: any) {
      onToast(err.message, 'error');
    } finally {
      setUploading(false);
    }
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!activeConversationId || (!text.trim() && !attachmentUrl)) return;
    setSending(true);
    try {
      const res = await apiFetch<{ message: MessageItem }>(
        `/api/conversations/${activeConversationId}/messages`,
        {
          method: 'POST',
          body: JSON.stringify({
            text: text.trim(),
            attachmentUrl,
            attachmentType,
          }),
        },
      );
      setMessages((prev) => [...prev, res.message]);
      setText('');
      setAttachmentUrl(null);
      setAttachmentType('none');
      onRefreshConversations();
    } catch (err: any) {
      onToast(err.message, 'error');
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="cm-card rounded-2xl overflow-hidden grid grid-cols-1 md:grid-cols-[290px_1fr] min-h-[600px] max-h-[78vh]">
      {/* Conversation List */}
      <div
        className={`border-r border-white/10 flex flex-col ${
          activeConversationId ? 'hidden md:flex' : 'flex'
        }`}
      >
        <div className="p-4 border-b border-white/10 flex items-center justify-between gap-2">
          <h1 className="font-display text-lg font-bold text-white">Messages</h1>
          <button
            type="button"
            onClick={handleOpenNewChat}
            aria-label="Start new conversation"
            className="min-w-[38px] min-h-[38px] rounded-xl bg-[#8B5CF6]/15 hover:bg-[#8B5CF6]/25 text-[#A78BFA] flex items-center justify-center transition-colors"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-white/[0.05]">
          {conversations.length === 0 ? (
            <div className="p-6 text-center space-y-2">
              <p className="text-sm text-zinc-400">No conversations yet.</p>
              <button
                type="button"
                onClick={handleOpenNewChat}
                className="text-xs text-[#A78BFA] hover:text-white font-medium"
              >
                Start a conversation
              </button>
            </div>
          ) : (
            conversations.map((conv) => (
              <button
                key={conv.id}
                type="button"
                onClick={() => onSelectConversation(conv.id)}
                className={`w-full p-3.5 text-left flex items-center gap-3 transition-colors ${
                  conv.id === activeConversationId
                    ? 'bg-[#8B5CF6]/15 border-r-2 border-[#8B5CF6]'
                    : 'hover:bg-white/[0.03]'
                }`}
              >
                <UserAvatar
                  src={conv.peer.avatarUrl}
                  name={conv.peer.displayName}
                  size="md"
                  online={conv.peer.online}
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-sm font-semibold text-white truncate">
                      {conv.peer.displayName}
                    </span>
                    {conv.lastMessage && (
                      <span className="text-[11px] text-zinc-500 font-mono-num shrink-0">
                        {formatRelativeTime(conv.lastMessage.createdAt)}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-2 mt-0.5">
                    <span className="text-xs text-zinc-400 truncate">
                      {conv.lastMessage?.text || 'No messages yet'}
                    </span>
                    {conv.unreadCount > 0 && (
                      <span className="font-mono-num text-[11px] font-bold text-white bg-[#8B5CF6] rounded-full px-1.5 py-0.5 leading-none shrink-0">
                        {conv.unreadCount}
                      </span>
                    )}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      </div>

      {/* Active Chat Thread */}
      <div className={`flex flex-col min-h-0 ${!activeConversationId ? 'hidden md:flex' : 'flex'}`}>
        {activeConv ? (
          <>
            <div className="p-4 border-b border-white/10 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => onSelectConversation(null)}
                  aria-label="Back to conversations"
                  className="md:hidden min-w-[36px] min-h-[36px] rounded-xl flex items-center justify-center text-zinc-300 hover:bg-white/5"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onOpenProfile(activeConv.peer.username)}
                  className="flex items-center gap-3 min-w-0 text-left"
                >
                  <UserAvatar
                    src={activeConv.peer.avatarUrl}
                    name={activeConv.peer.displayName}
                    size="sm"
                    online={activeConv.peer.online}
                  />
                  <div className="min-w-0">
                    <p className="font-display text-sm font-semibold text-white truncate">
                      {activeConv.peer.displayName}
                    </p>
                    <p className="text-xs text-zinc-400">
                      @{activeConv.peer.username} · {activeConv.peer.online ? 'Online' : 'Offline'}
                    </p>
                  </div>
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#08070D]/60">
              {loadingMsgs ? (
                <p className="text-xs text-zinc-500 text-center py-8">Loading messages...</p>
              ) : messages.length === 0 ? (
                <p className="text-xs text-zinc-500 text-center py-8">
                  Say hello to {activeConv.peer.displayName}.
                </p>
              ) : (
                messages.map((msg) => {
                  const isMine = msg.senderId === currentUser.id;
                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className={`max-w-[78%] rounded-2xl px-3.5 py-2.5 text-sm space-y-2 ${
                          isMine
                            ? 'bg-[#8B5CF6] text-white'
                            : 'bg-[#171424] border border-white/10 text-zinc-100'
                        }`}
                      >
                        {msg.attachmentUrl && msg.attachmentType === 'image' && (
                          <img
                            src={msg.attachmentUrl}
                            alt="Message attachment"
                            referrerPolicy="no-referrer"
                            className="rounded-xl max-h-56 w-full object-cover"
                          />
                        )}
                        {msg.attachmentUrl && msg.attachmentType === 'video' && (
                          <video
                            src={msg.attachmentUrl}
                            controls
                            className="rounded-xl max-h-56 w-full bg-black"
                          />
                        )}
                        {msg.text && <p className="whitespace-pre-wrap break-words">{msg.text}</p>}
                      </div>
                      <div className="flex items-center gap-1.5 mt-1 text-[11px] text-zinc-500 font-mono-num">
                        <span>
                          {new Date(msg.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                        {isMine && (
                          <span className="inline-flex items-center gap-0.5 text-[#A78BFA]">
                            {msg.readAt ? (
                              <>
                                <CheckCheck className="w-3.5 h-3.5" />
                                <span>Read</span>
                              </>
                            ) : (
                              <>
                                <Check className="w-3.5 h-3.5 text-zinc-500" />
                                <span className="text-zinc-500">Sent</span>
                              </>
                            )}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={bottomRef} />
            </div>

            {attachmentUrl && (
              <div className="px-4 py-2 border-t border-white/10 bg-[#110F1A] flex items-center justify-between text-xs text-zinc-300">
                <span>Attached {attachmentType}</span>
                <button
                  type="button"
                  onClick={() => {
                    setAttachmentUrl(null);
                    setAttachmentType('none');
                  }}
                  className="text-red-300 hover:text-red-200"
                >
                  Remove
                </button>
              </div>
            )}

            <form onSubmit={handleSend} className="p-3 border-t border-white/10 flex items-center gap-2">
              <label
                className="min-w-[40px] min-h-[40px] rounded-xl border border-white/10 hover:bg-white/5 flex items-center justify-center text-zinc-300 cursor-pointer"
                aria-label="Attach image or video"
              >
                <input
                  type="file"
                  accept="image/*,video/*"
                  onChange={handleAttachFile}
                  className="sr-only"
                />
                <Paperclip className="w-4 h-4 text-[#A78BFA]" />
              </label>
              <input
                type="text"
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={uploading ? 'Uploading media...' : `Message ${activeConv.peer.displayName}...`}
                aria-label="Message text"
                className="flex-1 bg-[#08070D] border border-white/10 focus:border-[#8B5CF6] rounded-xl px-3.5 py-2.5 text-sm text-white outline-none"
              />
              <button
                type="submit"
                disabled={sending || uploading || (!text.trim() && !attachmentUrl)}
                aria-label="Send message"
                className="cm-glow-btn min-w-[44px] min-h-[42px] px-4 rounded-xl text-white flex items-center justify-center disabled:opacity-45"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
            <h2 className="font-display text-lg font-semibold text-white">Select a conversation</h2>
            <p className="text-sm text-zinc-400 max-w-xs">
              Choose an existing thread on the left or start a new private 1-to-1 chat.
            </p>
            <button
              type="button"
              onClick={handleOpenNewChat}
              className="cm-glow-btn px-4 py-2 rounded-xl text-sm font-semibold text-white"
            >
              New Message
            </button>
          </div>
        )}
      </div>

      {/* New Chat Picker Modal */}
      {newChatOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-chat-title"
        >
          <div className="w-full max-w-sm cm-card-accent rounded-2xl p-5 relative space-y-4">
            <button
              type="button"
              onClick={() => setNewChatOpen(false)}
              aria-label="Close new conversation dialog"
              className="absolute top-3.5 right-3.5 min-w-[36px] min-h-[36px] rounded-xl flex items-center justify-center text-zinc-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
            <h2 id="new-chat-title" className="font-display text-lg font-bold text-white">
              Start a Conversation
            </h2>
            <div className="space-y-2 max-h-72 overflow-y-auto">
              {suggestedPeers.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => void handleStartConversation(u.id)}
                  className="w-full p-2.5 rounded-xl bg-[#08070D] hover:bg-white/5 border border-white/10 flex items-center gap-3 text-left transition-colors"
                >
                  <UserAvatar src={u.avatarUrl} name={u.displayName} size="sm" online={u.online} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-white truncate">{u.displayName}</p>
                    <p className="text-xs text-zinc-400 truncate">@{u.username}</p>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
