export function extractHashtags(text: string): string[] {
  if (!text) return [];
  const matches = text.match(/#[a-zA-Z0-9_]{1,40}/g) || [];
  const unique = new Set<string>();
  for (const raw of matches) {
    const clean = raw.slice(1).toLowerCase();
    if (clean) unique.add(clean);
    if (unique.size >= 10) break;
  }
  return Array.from(unique);
}

export function extractMentions(text: string): string[] {
  if (!text) return [];
  const matches = text.match(/@[a-zA-Z0-9_.]{2,32}/g) || [];
  const unique = new Set<string>();
  for (const raw of matches) {
    const clean = raw.slice(1).toLowerCase();
    if (clean) unique.add(clean);
    if (unique.size >= 10) break;
  }
  return Array.from(unique);
}

export function slugifyCommunityName(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'community';
}

export function isStoryExpired(expiresAtIso: string, nowMs = Date.now()): boolean {
  const parsed = Date.parse(expiresAtIso);
  if (Number.isNaN(parsed)) return true;
  return parsed <= nowMs;
}

export type MessagePermission = 'everyone' | 'followers' | 'nobody';

export function canSendDirectMessage(
  senderId: string,
  recipient: { id: string; messagePermission: MessagePermission; status: string },
  isFollowingRecipient: boolean,
  isBlockedEitherWay: boolean,
): { allowed: boolean; reason?: string } {
  if (!senderId || senderId === recipient.id) {
    return { allowed: false, reason: 'Cannot message this account.' };
  }
  if (recipient.status !== 'active') {
    return { allowed: false, reason: 'This account is currently unavailable.' };
  }
  if (isBlockedEitherWay) {
    return { allowed: false, reason: 'Messaging is disabled due to block settings.' };
  }
  if (recipient.messagePermission === 'nobody') {
    return { allowed: false, reason: 'This user has disabled direct messages.' };
  }
  if (recipient.messagePermission === 'followers' && !isFollowingRecipient) {
    return { allowed: false, reason: 'Only followers can message this user.' };
  }
  return { allowed: true };
}

export function sanitizeMediaUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (
    trimmed.startsWith('/uploads/') ||
    trimmed.startsWith('/media/') ||
    trimmed.startsWith('/src/assets/')
  ) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function validateUsername(username: string): boolean {
  return /^[a-zA-Z0-9_.]{3,32}$/.test(username);
}

export function formatCompactCount(count: number): string {
  if (count >= 1_000_000) {
    const val = Math.round((count / 1_000_000) * 10) / 10;
    return `${String(val)}M`;
  }
  if (count >= 1_000) {
    const val = Math.round((count / 1_000) * 10) / 10;
    return `${String(val)}K`;
  }
  return String(Math.max(0, count));
}

export function formatRelativeTime(iso: string, nowMs = Date.now()): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return 'just now';
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d`;
  return new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
