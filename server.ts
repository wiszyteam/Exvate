import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import express from 'express';
import multer from 'multer';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import { db, flushDatabase } from './server/db.ts';
import {
  dispatchEmailCode,
  dispatchPhoneOtp,
  sanitizeOtpChannel,
  subscribeOtpStatus,
} from './server/otpService.ts';
import {
  ADMIN_EMAIL,
  AuthRequest,
  clearSessionCookie,
  createSessionToken,
  hashCode,
  hashPassword,
  optionalAuth,
  requireAdmin,
  requireAuth,
  setSessionCookie,
  verifyFirebaseIdToken,
  verifyPassword,
  verifySessionToken,
} from './server/auth.ts';
import {
  canSendDirectMessage,
  extractHashtags,
  extractMentions,
  sanitizeMediaUrl,
  slugifyCommunityName,
  validateUsername,
} from './src/lib/domainRules.ts';
import {
  sanitizeUserPreferences,
  shouldDeliverNotification,
  type UserPreferences,
} from './src/lib/preferences.ts';

const PORT = Number(process.env.PORT || 3000);
const UPLOAD_DIR = path.resolve(process.cwd(), 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

const ALLOWED_IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);
const ALLOWED_VIDEO_EXT = new Set(['.mp4', '.webm', '.mov']);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const safeExt = ALLOWED_IMAGE_EXT.has(ext) || ALLOWED_VIDEO_EXT.has(ext) ? ext : '.bin';
    cb(null, `${crypto.randomUUID()}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const mimeOk = file.mimetype.startsWith('image/') || file.mimetype.startsWith('video/');
    if (mimeOk && (ALLOWED_IMAGE_EXT.has(ext) || ALLOWED_VIDEO_EXT.has(ext))) {
      cb(null, true);
    } else {
      cb(new Error('Unsupported media format. Upload JPG, PNG, WebP, GIF, MP4, WebM, or MOV files.'));
    }
  },
});

const onlineSockets = new Map<string, Set<WebSocket>>();

function isUserOnline(userId: string): boolean {
  const set = onlineSockets.get(userId);
  return Boolean(set && set.size > 0);
}

function sendWsToUser(userId: string, event: string, payload: unknown): void {
  const sockets = onlineSockets.get(userId);
  if (!sockets) return;
  const serialized = JSON.stringify({ event, payload });
  for (const ws of sockets) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(serialized);
    }
  }
}

function broadcastWs(event: string, payload: unknown, filterUser?: (recipientId: string) => boolean): void {
  const serialized = JSON.stringify({ event, payload });
  for (const [recipientId, sockets] of onlineSockets) {
    if (filterUser && !filterUser(recipientId)) continue;
    for (const ws of sockets) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(serialized);
      }
    }
  }
}

function canRecipientViewAuthor(recipientId: string, authorId: string): boolean {
  if (recipientId === authorId) return true;
  if (isBlockedBetween(recipientId, authorId)) return false;
  const profile = db
    .prepare(`SELECT is_private FROM profiles WHERE user_id = ?`)
    .get(authorId) as { is_private: number } | undefined;
  if (profile?.is_private === 1) {
    return Boolean(
      db.prepare(`SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?`).get(recipientId, authorId),
    );
  }
  return true;
}

function getTrendingTags(q = '', limit = 10): { tag: string; count: number }[] {
  const tagCounts = new Map<string, number>();
  const postTags = db.prepare(`SELECT hashtags_json FROM posts WHERE status = 'published'`).all() as {
    hashtags_json: string;
  }[];
  const vidTags = db.prepare(`SELECT hashtags_json FROM videos WHERE status = 'published'`).all() as {
    hashtags_json: string;
  }[];
  for (const row of [...postTags, ...vidTags]) {
    try {
      const list = JSON.parse(row.hashtags_json || '[]') as string[];
      for (const t of list) {
        tagCounts.set(t, (tagCounts.get(t) || 0) + 1);
      }
    } catch {
      // ignore malformed
    }
  }
  const cleanQ = q.replace(/^#/, '');
  return Array.from(tagCounts.entries())
    .map(([tag, count]) => ({ tag, count }))
    .filter((t) => (!cleanQ ? true : t.tag.includes(cleanQ)))
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}

function getUserPreferences(userId: string): UserPreferences {
  const row = db
    .prepare(`SELECT preferences_json FROM profiles WHERE user_id = ?`)
    .get(userId) as { preferences_json?: string } | undefined;
  try {
    return sanitizeUserPreferences(JSON.parse(row?.preferences_json || '{}'));
  } catch {
    return sanitizeUserPreferences({});
  }
}

function broadcastPresence(userId: string, online: boolean): void {
  const prefs = getUserPreferences(userId);
  const visibleOnline = prefs.showOnlineStatus ? online : false;
  const serialized = JSON.stringify({
    event: 'presence:update',
    payload: { userId, online: visibleOnline },
  });
  for (const [, sockets] of onlineSockets) {
    for (const ws of sockets) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(serialized);
      }
    }
  }
}

function createNotification(
  recipientId: string,
  actorId: string,
  type: 'follow' | 'like' | 'comment' | 'reply' | 'message' | 'community_invite' | 'mention',
  entityType: string | null,
  entityId: string | null,
  message: string,
): void {
  if (!recipientId || recipientId === actorId) return;
  const prefs = getUserPreferences(recipientId);
  if (!shouldDeliverNotification(prefs, type)) return;
  if (type === 'mention') {
    if (prefs.mentionPermission === 'nobody') return;
    if (prefs.mentionPermission === 'followers') {
      const follows = db
        .prepare(`SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?`)
        .get(actorId, recipientId);
      if (!follows) return;
    }
  }

  const id = `notif_${crypto.randomUUID()}`;
  const createdAt = new Date().toISOString();
  db.prepare(`
    INSERT INTO notifications (id, recipient_id, actor_id, type, entity_type, entity_id, message, is_read, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
  `).run(id, recipientId, actorId, type, entityType, entityId, message.slice(0, 300), createdAt);

  const actor = db
    .prepare(`SELECT username, display_name, avatar_url FROM profiles WHERE user_id = ?`)
    .get(actorId) as { username: string; display_name: string; avatar_url: string } | undefined;

  sendWsToUser(recipientId, 'notification:new', {
    id,
    recipientId,
    actorId,
    actorUsername: actor?.username || 'member',
    actorDisplayName: actor?.display_name || 'ConnectMe User',
    actorAvatarUrl: actor?.avatar_url || '',
    type,
    entityType,
    entityId,
    message: message.slice(0, 300),
    isRead: false,
    createdAt,
  });
}

function isBlockedBetween(userA: string | undefined, userB: string | undefined): boolean {
  if (!userA || !userB) return false;
  const row = db
    .prepare(
      `SELECT 1 FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?) LIMIT 1`,
    )
    .get(userA, userB, userB, userA);
  return Boolean(row);
}

function formatPublicUser(userId: string, viewerId?: string) {
  const row = db
    .prepare(`
      SELECT
        u.id, u.role, u.status, u.email_verified, u.phone_verified, u.created_at,
        p.username, p.display_name, p.bio, p.location, p.avatar_url, p.cover_url, p.is_private, p.message_permission, p.preferences_json,
        (SELECT COUNT(*) FROM follows WHERE following_id = u.id) as followers_count,
        (SELECT COUNT(*) FROM follows WHERE follower_id = u.id) as following_count
      FROM users u
      JOIN profiles p ON p.user_id = u.id
      WHERE u.id = ?
    `)
    .get(userId) as Record<string, any> | undefined;

  if (!row) return null;

  let preferences: UserPreferences;
  try {
    preferences = sanitizeUserPreferences(JSON.parse(row.preferences_json || '{}'));
  } catch {
    preferences = sanitizeUserPreferences({});
  }

  const isFollowing = viewerId
    ? Boolean(
        db
          .prepare(`SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?`)
          .get(viewerId, userId),
      )
    : false;
  const isBlocked = viewerId
    ? Boolean(
        db
          .prepare(`SELECT 1 FROM blocks WHERE blocker_id = ? AND blocked_id = ?`)
          .get(viewerId, userId),
      )
    : false;

  const isOnlineVisible = viewerId === row.id || preferences.showOnlineStatus;

  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    bio: row.bio,
    location: row.location,
    avatarUrl: row.avatar_url,
    coverUrl: row.cover_url,
    isPrivate: row.is_private === 1,
    messagePermission: row.message_permission,
    followersCount: row.followers_count,
    followingCount: row.following_count,
    role: row.role,
    status: row.status,
    emailVerified: row.email_verified === 1,
    phoneVerified: row.phone_verified === 1,
    isFollowing,
    isBlocked,
    online: isOnlineVisible ? isUserOnline(row.id) : false,
    createdAt: row.created_at,
    preferences: viewerId === row.id ? preferences : undefined,
  };
}

function hydratePosts(rows: any[], viewerId?: string) {
  return rows.map((row) => {
    const likesCount = (
      db
        .prepare(`SELECT COUNT(*) as c FROM likes WHERE target_type = 'post' AND target_id = ?`)
        .get(row.id) as { c: number }
    ).c;
    const commentsCount = (
      db
        .prepare(`SELECT COUNT(*) as c FROM comments WHERE target_type = 'post' AND target_id = ?`)
        .get(row.id) as { c: number }
    ).c;
    const isLiked = viewerId
      ? Boolean(
          db
            .prepare(`SELECT 1 FROM likes WHERE target_type = 'post' AND target_id = ? AND user_id = ?`)
            .get(row.id, viewerId),
        )
      : false;
    const isBookmarked = viewerId
      ? Boolean(db.prepare(`SELECT 1 FROM bookmarks WHERE post_id = ? AND user_id = ?`).get(row.id, viewerId))
      : false;
    const isFollowingAuthor = viewerId
      ? Boolean(
          db
            .prepare(`SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?`)
            .get(viewerId, row.author_id),
        )
      : false;

    let hashtags: string[] = [];
    try {
      hashtags = JSON.parse(row.hashtags_json || '[]');
    } catch {
      hashtags = [];
    }

    return {
      id: row.id,
      authorId: row.author_id,
      authorUsername: row.author_username,
      authorDisplayName: row.author_display_name,
      authorAvatarUrl: row.author_avatar_url,
      communityId: row.community_id,
      communityName: row.community_name || null,
      communitySlug: row.community_slug || null,
      content: row.content,
      mediaUrl: row.media_url,
      mediaType: row.media_type,
      hashtags,
      likesCount,
      commentsCount,
      sharesCount: row.shares_count,
      isLiked,
      isBookmarked,
      isFollowingAuthor,
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  });
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  // CSRF defense for cookie-authenticated mutations
  app.use('/api', (req, res, next) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      const hasBearer = Boolean(req.headers.authorization?.startsWith('Bearer '));
      const hasCookie = Boolean(req.headers.cookie?.includes('cm_session='));
      if (hasCookie && !hasBearer && req.headers['x-requested-with'] !== 'ConnectMe') {
        res.status(403).json({ error: 'Missing required request verification header.' });
        return;
      }
    }
    next();
  });

  // Serve real uploaded files and generated media assets safely
  app.use('/uploads', express.static(UPLOAD_DIR));
  app.use('/media', express.static(path.resolve(process.cwd(), 'public/media')));

  // ---------------------------------------------------------------------------
  // MEDIA UPLOAD (REAL FILE STORAGE)
  // ---------------------------------------------------------------------------
  app.post('/api/upload', requireAuth, (req: AuthRequest, res) => {
    upload.single('file')(req, res, (err) => {
      if (err) {
        res.status(400).json({ error: err.message || 'Upload failed.' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'No media file attached.' });
        return;
      }
      const mediaType = req.file.mimetype.startsWith('video/') ? 'video' : 'image';
      res.json({
        url: `/uploads/${req.file.filename}`,
        mediaType,
        originalName: req.file.originalname,
        size: req.file.size,
      });
    });
  });

  // ---------------------------------------------------------------------------
  // AUTHENTICATION & REGISTRATION
  // ---------------------------------------------------------------------------
  app.get('/api/auth/me', optionalAuth, (req: AuthRequest, res) => {
    if (!req.user) {
      res.json({ user: null });
      return;
    }
    const profile = formatPublicUser(req.user.id, req.user.id);
    res.json({
      user: {
        ...profile,
        email: req.user.email,
        phone: req.user.phone,
      },
    });
  });

  app.get('/api/auth/admin-claim-status', (_req, res) => {
    const hasEnvPasscode = Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
    const adminRow = db
      .prepare(`SELECT id FROM users WHERE role = 'admin' AND password_hash IS NOT NULL LIMIT 1`)
      .get();
    res.json({
      claimed: hasEnvPasscode || Boolean(adminRow),
      usesEnvPasscode: hasEnvPasscode,
    });
  });

  app.post('/api/auth/admin-claim', (req, res) => {
    const passcode = String(req.body?.password || '').trim();
    const email = String(req.body?.email || ADMIN_EMAIL).trim().toLowerCase();
    if (passcode.length < 8) {
      res.status(400).json({ error: 'Admin password must be at least 8 characters.' });
      return;
    }
    const hasEnvPasscode = Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
    if (hasEnvPasscode) {
      if (passcode !== process.env.ADMIN_PASSCODE) {
        res.status(403).json({ error: 'Invalid admin passcode.' });
        return;
      }
    } else {
      const existingClaimed = db
        .prepare(`SELECT id FROM users WHERE role = 'admin' AND password_hash IS NOT NULL LIMIT 1`)
        .get();
      if (existingClaimed) {
        res.status(409).json({ error: 'Admin account is already claimed. Use standard sign-in.' });
        return;
      }
    }

    const now = new Date().toISOString();
    let adminUser = db.prepare(`SELECT id FROM users WHERE email = ?`).get(email) as { id: string } | undefined;
    if (!adminUser) {
      const id = `admin_${crypto.randomUUID().slice(0, 8)}`;
      const baseUsername = 'connectme_admin';
      const existingUsername = db.prepare(`SELECT user_id FROM profiles WHERE username = ?`).get(baseUsername);
      const username = existingUsername ? `admin_${crypto.randomBytes(2).toString('hex')}` : baseUsername;
      db.prepare(`
        INSERT INTO users (id, email, password_hash, role, status, email_verified, phone_verified, auth_provider, created_at)
        VALUES (?, ?, ?, 'admin', 'active', 1, 0, 'email', ?)
      `).run(id, email, hashPassword(passcode), now);
      db.prepare(`
        INSERT INTO profiles (user_id, username, display_name, bio, location, avatar_url, cover_url, is_private, message_permission, updated_at)
        VALUES (?, ?, 'Platform Administrator', 'ConnectMe Trust, Safety & Platform Governance.', 'Global', '', '/src/assets/images/connectme_hero_banner_1796425664036.jpg', 0, 'everyone', ?)
      `).run(id, username, now);
      adminUser = { id };
    } else {
      db.prepare(`UPDATE users SET role = 'admin', password_hash = ?, email_verified = 1 WHERE id = ?`).run(
        hashPassword(passcode),
        adminUser.id,
      );
    }

    const token = createSessionToken(adminUser.id, 'admin');
    setSessionCookie(req, res, token);
    flushDatabase();
    const profile = formatPublicUser(adminUser.id, adminUser.id);
    res.json({ token, user: { ...profile, email, phone: null } });
  });

  app.get('/api/auth/check-username', (req, res) => {
    const rawUsername = String(req.query?.username || '').trim().toLowerCase();
    if (!validateUsername(rawUsername)) {
      res.json({
        available: false,
        reason: 'Use 3–32 characters: letters, numbers, underscores, or dots.',
      });
      return;
    }
    const taken = db.prepare(`SELECT user_id FROM profiles WHERE username = ?`).get(rawUsername);
    res.json({
      available: !taken,
      reason: taken ? 'That username is already taken.' : undefined,
    });
  });

  app.get('/api/auth/otp-stream/:requestId', (req, res) => {
    const requestId = String(req.params.requestId || '').trim();
    if (!requestId) {
      res.status(400).end();
      return;
    }
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const unsubscribe = subscribeOtpStatus(requestId, (event) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(event)}\n\n`);
      }
    });

    const keepAlive = setInterval(() => {
      if (!res.writableEnded) {
        res.write(': keepalive\n\n');
      }
    }, 15_000);

    req.on('close', () => {
      clearInterval(keepAlive);
      unsubscribe();
    });
  });

  app.post('/api/auth/register', async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const displayName = String(req.body?.displayName || '').trim();
    const rawUsername = String(req.body?.username || '').trim().toLowerCase();

    if (!email || !email.includes('@')) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      return;
    }
    if (!displayName || displayName.length > 80) {
      res.status(400).json({ error: 'Display name is required (1–80 characters).' });
      return;
    }
    if (!validateUsername(rawUsername)) {
      res.status(400).json({ error: 'Username must be 3–32 characters using letters, numbers, underscores, or dots.' });
      return;
    }

    const emailTaken = db.prepare(`SELECT id FROM users WHERE email = ?`).get(email);
    if (emailTaken) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }
    const usernameTaken = db.prepare(`SELECT user_id FROM profiles WHERE username = ?`).get(rawUsername);
    if (usernameTaken) {
      res.status(409).json({ error: 'That username is already taken.' });
      return;
    }

    const userId = `u_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const now = new Date().toISOString();
    const role: 'user' | 'admin' = email === ADMIN_EMAIL ? 'admin' : 'user';

    db.prepare(`
      INSERT INTO users (id, email, password_hash, role, status, email_verified, phone_verified, auth_provider, created_at)
      VALUES (?, ?, ?, ?, 'active', 0, 0, 'email', ?)
    `).run(userId, email, hashPassword(password), role, now);

    db.prepare(`
      INSERT INTO profiles (user_id, username, display_name, bio, location, avatar_url, cover_url, is_private, message_permission, updated_at)
      VALUES (?, ?, ?, '', '', '', '/src/assets/images/connectme_hero_banner_1796425664036.jpg', 0, 'everyone', ?)
    `).run(userId, rawUsername, displayName, now);

    const verifyCode = String(crypto.randomInt(100000, 999999));
    db.prepare(`
      INSERT INTO auth_codes (id, user_id, target, purpose, channel, code_hash, expires_at, created_at)
      VALUES (?, ?, ?, 'email_verify', 'email', ?, ?, ?)
    `).run(
      `code_${crypto.randomUUID()}`,
      userId,
      email,
      hashCode(verifyCode),
      new Date(Date.now() + 15 * 60_000).toISOString(),
      now,
    );

    let emailDeliveryMode: 'live_email' | 'realtime_preview' = 'realtime_preview';
    try {
      const dispatched = await dispatchEmailCode({ email, code: verifyCode, purpose: 'email_verify' });
      emailDeliveryMode = dispatched.deliveryMode;
    } catch {
      emailDeliveryMode = 'realtime_preview';
    }

    const token = createSessionToken(userId, role);
    setSessionCookie(req, res, token);
    flushDatabase();
    const profile = formatPublicUser(userId, userId);
    const publicBroadcastUser = formatPublicUser(userId);
    if (publicBroadcastUser) {
      broadcastWs('user:joined', { user: publicBroadcastUser }, (rid) => rid !== userId);
    }

    res.status(201).json({
      token,
      user: { ...profile, email, phone: null },
      deliveryMode: emailDeliveryMode,
      ...(emailDeliveryMode === 'realtime_preview' ? { verificationHint: verifyCode } : {}),
      message:
        emailDeliveryMode === 'live_email'
          ? `Account created. Verification code emailed to ${email}.`
          : 'Account created. Enter the 6-digit verification code to verify your email.',
    });
  });

  app.post('/api/auth/verify-email', requireAuth, (req: AuthRequest, res) => {
    const code = String(req.body?.code || '').trim();
    if (!code) {
      res.status(400).json({ error: 'Verification code is required.' });
      return;
    }
    const row = db
      .prepare(`
        SELECT id, expires_at FROM auth_codes
        WHERE user_id = ? AND purpose = 'email_verify' AND code_hash = ? AND used_at IS NULL
        ORDER BY created_at DESC LIMIT 1
      `)
      .get(req.user!.id, hashCode(code)) as { id: string; expires_at: string } | undefined;

    if (!row || Date.parse(row.expires_at) < Date.now()) {
      res.status(400).json({ error: 'Invalid or expired verification code.' });
      return;
    }

    const now = new Date().toISOString();
    db.prepare(`UPDATE auth_codes SET used_at = ? WHERE id = ?`).run(now, row.id);
    db.prepare(`UPDATE users SET email_verified = 1 WHERE id = ?`).run(req.user!.id);
    flushDatabase();

    const profile = formatPublicUser(req.user!.id, req.user!.id);
    res.json({ user: { ...profile, email: req.user!.email, phone: req.user!.phone } });
  });

  app.post('/api/auth/resend-verification', requireAuth, async (req: AuthRequest, res) => {
    if (!req.user?.email) {
      res.status(400).json({ error: 'No email address associated with this account.' });
      return;
    }
    const verifyCode = String(crypto.randomInt(100000, 999999));
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO auth_codes (id, user_id, target, purpose, channel, code_hash, expires_at, created_at)
      VALUES (?, ?, ?, 'email_verify', 'email', ?, ?, ?)
    `).run(
      `code_${crypto.randomUUID()}`,
      req.user.id,
      req.user.email,
      hashCode(verifyCode),
      new Date(Date.now() + 15 * 60_000).toISOString(),
      now,
    );
    let deliveryMode: 'live_email' | 'realtime_preview' = 'realtime_preview';
    try {
      const dispatched = await dispatchEmailCode({
        email: req.user.email,
        code: verifyCode,
        purpose: 'email_verify',
      });
      deliveryMode = dispatched.deliveryMode;
    } catch {
      deliveryMode = 'realtime_preview';
    }
    res.json({
      deliveryMode,
      ...(deliveryMode === 'realtime_preview' ? { verificationHint: verifyCode } : {}),
      message:
        deliveryMode === 'live_email'
          ? `Verification code sent to ${req.user.email}.`
          : 'A new 6-digit verification code has been issued.',
    });
  });

  app.post('/api/auth/phone/send-otp', async (req, res) => {
    const rawPhone = String(req.body?.phone || '').replace(/[\s()-]/g, '');
    if (!/^\+?[1-9]\d{7,14}$/.test(rawPhone)) {
      res.status(400).json({ error: 'Enter a valid international phone number (e.g., +14155550199).' });
      return;
    }
    const phone = rawPhone.startsWith('+') ? rawPhone : `+${rawPhone}`;
    const channel = sanitizeOtpChannel(req.body?.channel);
    const otp = String(crypto.randomInt(100000, 999999));
    const requestId = `otp_${crypto.randomUUID()}`;
    const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO auth_codes (id, user_id, target, purpose, channel, code_hash, expires_at, created_at)
      VALUES (?, NULL, ?, 'phone_otp', ?, ?, ?, ?)
    `).run(requestId, phone, channel, hashCode(otp), expiresAt, now);

    try {
      const dispatched = await dispatchPhoneOtp({ requestId, phone, code: otp, channel });
      res.json({
        requestId,
        phone,
        channel,
        deliveryMode: dispatched.deliveryMode,
        expiresAt,
        ...(dispatched.deliveryMode === 'realtime_preview' ? { otpHint: otp } : {}),
        message: dispatched.message,
      });
    } catch (err: any) {
      res.status(502).json({
        error: err?.message || `Unable to dispatch ${channel} OTP to ${phone}.`,
      });
    }
  });

  app.post('/api/auth/phone/verify-otp', (req, res) => {
    const rawPhone = String(req.body?.phone || '').replace(/[\s()-]/g, '');
    const phone = rawPhone ? (rawPhone.startsWith('+') ? rawPhone : `+${rawPhone}`) : '';
    const code = String(req.body?.code || '').trim();
    const displayName = String(req.body?.displayName || '').trim();
    const rawUsername = String(req.body?.username || '').trim().toLowerCase();

    if (!phone || !code) {
      res.status(400).json({ error: 'Phone number and OTP code are required.' });
      return;
    }

    const row = db
      .prepare(`
        SELECT id, expires_at FROM auth_codes
        WHERE target = ? AND purpose = 'phone_otp' AND code_hash = ? AND used_at IS NULL
        ORDER BY created_at DESC LIMIT 1
      `)
      .get(phone, hashCode(code)) as { id: string; expires_at: string } | undefined;

    if (!row || Date.parse(row.expires_at) < Date.now()) {
      res.status(400).json({ error: 'Invalid or expired OTP code.' });
      return;
    }

    const now = new Date().toISOString();
    db.prepare(`UPDATE auth_codes SET used_at = ? WHERE id = ?`).run(now, row.id);

    let existing = db
      .prepare(`SELECT id, role, status, email FROM users WHERE phone = ?`)
      .get(phone) as { id: string; role: 'user' | 'admin'; status: string; email: string | null } | undefined;

    let isNewAccount = false;
    if (!existing) {
      isNewAccount = true;
      const fallbackName = displayName || `Member ${phone.slice(-4)}`;
      const candidateUsername = rawUsername || `user_${phone.replace(/\D/g, '').slice(-6)}_${crypto.randomBytes(2).toString('hex')}`;
      if (!validateUsername(candidateUsername)) {
        res.status(400).json({ error: 'Invalid username format.' });
        return;
      }
      const taken = db.prepare(`SELECT user_id FROM profiles WHERE username = ?`).get(candidateUsername);
      if (taken) {
        res.status(409).json({ error: 'Username already taken. Choose another handle.' });
        return;
      }
      const userId = `u_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
      db.prepare(`
        INSERT INTO users (id, phone, role, status, email_verified, phone_verified, auth_provider, created_at)
        VALUES (?, ?, 'user', 'active', 0, 1, 'phone', ?)
      `).run(userId, phone, now);
      db.prepare(`
        INSERT INTO profiles (user_id, username, display_name, bio, location, avatar_url, cover_url, is_private, message_permission, updated_at)
        VALUES (?, ?, ?, '', '', '', '/src/assets/images/connectme_hero_banner_1796425664036.jpg', 0, 'everyone', ?)
      `).run(userId, candidateUsername, fallbackName, now);
      existing = { id: userId, role: 'user', status: 'active', email: null };
    } else {
      if (existing.status === 'banned' || existing.status === 'suspended') {
        res.status(403).json({ error: `Account is ${existing.status}.` });
        return;
      }
      db.prepare(`UPDATE users SET phone_verified = 1 WHERE id = ?`).run(existing.id);
    }

    const token = createSessionToken(existing.id, existing.role);
    setSessionCookie(req, res, token);
    flushDatabase();
    const profile = formatPublicUser(existing.id, existing.id);
    if (isNewAccount) {
      const publicBroadcastUser = formatPublicUser(existing.id);
      if (publicBroadcastUser) {
        broadcastWs('user:joined', { user: publicBroadcastUser }, (rid) => rid !== existing!.id);
      }
    }
    res.json({ token, isNewAccount, user: { ...profile, email: existing.email, phone } });
  });

  app.post('/api/auth/login', (req, res) => {
    const identifier = String(req.body?.identifier || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!identifier || !password) {
      res.status(400).json({ error: 'Email or username and password are required.' });
      return;
    }

    const row = db
      .prepare(`
        SELECT u.id, u.email, u.phone, u.password_hash, u.role, u.status
        FROM users u
        LEFT JOIN profiles p ON p.user_id = u.id
        WHERE u.email = ? OR p.username = ?
        LIMIT 1
      `)
      .get(identifier, identifier) as
      | {
          id: string;
          email: string | null;
          phone: string | null;
          password_hash: string | null;
          role: 'user' | 'admin';
          status: string;
        }
      | undefined;

    if (!row || !verifyPassword(password, row.password_hash)) {
      res.status(401).json({ error: 'Invalid credentials. Please check your email/username and password.' });
      return;
    }
    if (row.status === 'banned') {
      res.status(403).json({ error: 'This account has been banned.' });
      return;
    }
    if (row.status === 'suspended') {
      res.status(403).json({ error: 'This account is currently suspended.' });
      return;
    }

    const token = createSessionToken(row.id, row.role);
    setSessionCookie(req, res, token);
    const profile = formatPublicUser(row.id, row.id);
    res.json({ token, user: { ...profile, email: row.email, phone: row.phone } });
  });

  app.post('/api/auth/firebase', async (req, res) => {
    const idToken = String(req.body?.idToken || '');
    const cloudProfile = req.body?.cloudProfile && typeof req.body.cloudProfile === 'object' ? req.body.cloudProfile : null;
    if (!idToken) {
      res.status(400).json({ error: 'Firebase ID token is required.' });
      return;
    }
    try {
      const decoded = await verifyFirebaseIdToken(idToken);
      const email = decoded.email?.toLowerCase() || null;
      const now = new Date().toISOString();

      let user = db
        .prepare(`SELECT id, role, status, email, phone FROM users WHERE firebase_uid = ? OR (email IS NOT NULL AND email = ?) LIMIT 1`)
        .get(decoded.uid, email) as
        | { id: string; role: 'user' | 'admin'; status: string; email: string | null; phone: string | null }
        | undefined;

      let isNewFirebaseUser = false;
      if (!user) {
        isNewFirebaseUser = true;
        const userId = `fb_${decoded.uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24)}`;
        const role: 'user' | 'admin' = email === ADMIN_EMAIL && decoded.email_verified ? 'admin' : 'user';
        const requestedUsername =
          typeof cloudProfile?.username === 'string' && validateUsername(cloudProfile.username.trim().toLowerCase())
            ? cloudProfile.username.trim().toLowerCase()
            : '';
        const baseHandle =
          requestedUsername ||
          (email ? email.split('@')[0] : 'member').replace(/[^a-zA-Z0-9_.]/g, '_').slice(0, 22) ||
          'member';
        let username = baseHandle;
        if (db.prepare(`SELECT user_id FROM profiles WHERE username = ?`).get(username)) {
          username = `${baseHandle}_${crypto.randomBytes(2).toString('hex')}`;
        }
        const displayName =
          typeof cloudProfile?.displayName === 'string' && cloudProfile.displayName.trim()
            ? cloudProfile.displayName.trim().slice(0, 80)
            : decoded.name || username;
        const bio = typeof cloudProfile?.bio === 'string' ? cloudProfile.bio.trim().slice(0, 500) : '';
        const location = typeof cloudProfile?.location === 'string' ? cloudProfile.location.trim().slice(0, 100) : '';
        const avatarUrl = sanitizeMediaUrl(cloudProfile?.avatarUrl) || decoded.picture || '';
        const coverUrl =
          sanitizeMediaUrl(cloudProfile?.coverUrl) || '/src/assets/images/connectme_hero_banner_1796425664036.jpg';
        const isPrivate = cloudProfile?.isPrivate === true ? 1 : 0;
        const msgPerm = ['everyone', 'followers', 'nobody'].includes(cloudProfile?.messagePermission)
          ? cloudProfile.messagePermission
          : 'everyone';

        db.prepare(`
          INSERT INTO users (id, email, role, status, email_verified, phone_verified, auth_provider, firebase_uid, created_at)
          VALUES (?, ?, ?, 'active', ?, 0, 'google', ?, ?)
        `).run(userId, email, role, decoded.email_verified ? 1 : 0, decoded.uid, now);
        db.prepare(`
          INSERT INTO profiles (user_id, username, display_name, bio, location, avatar_url, cover_url, is_private, message_permission, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(userId, username, displayName, bio, location, avatarUrl, coverUrl, isPrivate, msgPerm, now);

        user = { id: userId, role, status: 'active', email, phone: null };
      } else {
        if (user.status === 'banned' || user.status === 'suspended') {
          res.status(403).json({ error: `This account is ${user.status}.` });
          return;
        }
        const nextRole: 'user' | 'admin' =
          email === ADMIN_EMAIL && decoded.email_verified ? 'admin' : user.role;
        db.prepare(`UPDATE users SET firebase_uid = COALESCE(firebase_uid, ?), email_verified = CASE WHEN ? = 1 THEN 1 ELSE email_verified END, role = ? WHERE id = ?`).run(
          decoded.uid,
          decoded.email_verified ? 1 : 0,
          nextRole,
          user.id,
        );
        if (decoded.picture) {
          db.prepare(`UPDATE profiles SET avatar_url = ? WHERE user_id = ? AND (avatar_url IS NULL OR avatar_url = '')`).run(
            sanitizeMediaUrl(decoded.picture) || '',
            user.id,
          );
        }
        user.role = nextRole;
      }

      const token = createSessionToken(user.id, user.role);
      setSessionCookie(req, res, token);
      flushDatabase();
      const profile = formatPublicUser(user.id, user.id);
      if (isNewFirebaseUser) {
        const publicBroadcastUser = formatPublicUser(user.id);
        if (publicBroadcastUser) {
          broadcastWs('user:joined', { user: publicBroadcastUser }, (rid) => rid !== user!.id);
        }
      }
      res.json({ token, user: { ...profile, email: user.email, phone: user.phone } });
    } catch (error) {
      console.error('Firebase token verify failed:', error);
      res.status(401).json({ error: 'Unable to verify Google Sign-In session.' });
    }
  });

  app.post('/api/auth/forgot-password', async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!email) {
      res.status(400).json({ error: 'Email address is required.' });
      return;
    }
    const user = db.prepare(`SELECT id FROM users WHERE email = ?`).get(email) as { id: string } | undefined;
    if (!user) {
      res.json({ message: 'If an account matches that email, a 6-digit reset code has been issued.' });
      return;
    }
    const resetCode = String(crypto.randomInt(100000, 999999));
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO auth_codes (id, user_id, target, purpose, channel, code_hash, expires_at, created_at)
      VALUES (?, ?, ?, 'password_reset', 'email', ?, ?, ?)
    `).run(
      `rst_${crypto.randomUUID()}`,
      user.id,
      email,
      hashCode(resetCode),
      new Date(Date.now() + 15 * 60_000).toISOString(),
      now,
    );
    let deliveryMode: 'live_email' | 'realtime_preview' = 'realtime_preview';
    try {
      const dispatched = await dispatchEmailCode({ email, code: resetCode, purpose: 'password_reset' });
      deliveryMode = dispatched.deliveryMode;
    } catch {
      deliveryMode = 'realtime_preview';
    }
    res.json({
      deliveryMode,
      ...(deliveryMode === 'realtime_preview' ? { resetHint: resetCode } : {}),
      message:
        deliveryMode === 'live_email'
          ? `Password reset code emailed to ${email}.`
          : 'Password reset code generated. Enter the 6-digit code and your new password.',
    });
  });

  app.post('/api/auth/reset-password', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const code = String(req.body?.code || '').trim();
    const newPassword = String(req.body?.newPassword || '');
    if (!email || !code || newPassword.length < 8) {
      res.status(400).json({ error: 'Email, 6-digit reset code, and new password (8+ chars) are required.' });
      return;
    }
    const row = db
      .prepare(`
        SELECT id, user_id, expires_at FROM auth_codes
        WHERE target = ? AND purpose = 'password_reset' AND code_hash = ? AND used_at IS NULL
        ORDER BY created_at DESC LIMIT 1
      `)
      .get(email, hashCode(code)) as { id: string; user_id: string; expires_at: string } | undefined;

    if (!row || Date.parse(row.expires_at) < Date.now()) {
      res.status(400).json({ error: 'Invalid or expired password reset code.' });
      return;
    }

    const now = new Date().toISOString();
    db.prepare(`UPDATE auth_codes SET used_at = ? WHERE id = ?`).run(now, row.id);
    db.prepare(`UPDATE users SET password_hash = ? WHERE id = ?`).run(hashPassword(newPassword), row.user_id);
    flushDatabase();
    res.json({ message: 'Password updated successfully. You can now sign in.' });
  });

  app.post('/api/auth/change-password', requireAuth, (req: AuthRequest, res) => {
    const uid = req.user!.id;
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');

    if (newPassword.length < 8) {
      res.status(400).json({ error: 'New password must be at least 8 characters.' });
      return;
    }

    const userRow = db
      .prepare(`SELECT password_hash FROM users WHERE id = ?`)
      .get(uid) as { password_hash: string | null } | undefined;

    if (!userRow) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }

    if (userRow.password_hash && !verifyPassword(currentPassword, userRow.password_hash)) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }

    db.prepare(`UPDATE users SET password_hash = ? WHERE id = ?`).run(hashPassword(newPassword), uid);
    flushDatabase();
    res.json({ message: 'Password updated successfully.' });
  });

  app.post('/api/auth/logout', (req, res) => {
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // PROFILES, SETTINGS, PERSONALIZATION, FOLLOW, BLOCK, DATA EXPORT
  // ---------------------------------------------------------------------------
  app.get('/api/users/suggested', requireAuth, (req: AuthRequest, res) => {
    const viewerId = req.user?.id || '';
    const rows = db
      .prepare(`
        SELECT u.id FROM users u
        JOIN profiles p ON p.user_id = u.id
        WHERE u.status = 'active' AND u.id != ? AND u.role != 'admin'
        ORDER BY (SELECT COUNT(*) FROM follows WHERE following_id = u.id) DESC
        LIMIT 8
      `)
      .all(viewerId) as { id: string }[];
    const list = rows
      .filter((r) => !isBlockedBetween(viewerId, r.id))
      .map((r) => formatPublicUser(r.id, viewerId))
      .filter(Boolean);
    res.json({ users: list });
  });

  app.get('/api/users/blocked', requireAuth, (req: AuthRequest, res) => {
    const uid = req.user!.id;
    const rows = db
      .prepare(`
        SELECT p.user_id as id, p.username, p.display_name as displayName, p.avatar_url as avatarUrl, b.created_at as blockedAt
        FROM blocks b
        JOIN profiles p ON p.user_id = b.blocked_id
        WHERE b.blocker_id = ?
        ORDER BY b.created_at DESC
      `)
      .all(uid);
    res.json({ blockedUsers: rows });
  });

  app.patch('/api/settings', requireAuth, (req: AuthRequest, res) => {
    const uid = req.user!.id;
    const currentRow = db
      .prepare(`SELECT is_private, message_permission, preferences_json FROM profiles WHERE user_id = ?`)
      .get(uid) as
      | { is_private: number; message_permission: string; preferences_json: string }
      | undefined;

    if (!currentRow) {
      res.status(404).json({ error: 'Profile not found.' });
      return;
    }

    let existingPrefs: Record<string, unknown> = {};
    try {
      existingPrefs = JSON.parse(currentRow.preferences_json || '{}');
    } catch {
      existingPrefs = {};
    }

    const incomingPrefs =
      req.body?.preferences && typeof req.body.preferences === 'object' ? req.body.preferences : {};
    const mergedPrefs = sanitizeUserPreferences({
      ...existingPrefs,
      ...incomingPrefs,
      notifications: {
        ...((existingPrefs.notifications as Record<string, unknown>) || {}),
        ...((incomingPrefs.notifications as Record<string, unknown>) || {}),
      },
    });

    const isPrivate =
      typeof req.body?.isPrivate === 'boolean'
        ? req.body.isPrivate
          ? 1
          : 0
        : currentRow.is_private;

    const msgPerm = ['everyone', 'followers', 'nobody'].includes(req.body?.messagePermission)
      ? req.body.messagePermission
      : currentRow.message_permission;

    const now = new Date().toISOString();
    db.prepare(`
      UPDATE profiles
      SET is_private = ?, message_permission = ?, preferences_json = ?, updated_at = ?
      WHERE user_id = ?
    `).run(isPrivate, msgPerm, JSON.stringify(mergedPrefs), now, uid);

    broadcastPresence(uid, isUserOnline(uid));
    flushDatabase();
    const profile = formatPublicUser(uid, uid);
    res.json({ user: { ...profile, email: req.user!.email, phone: req.user!.phone } });
  });

  app.get('/api/account/export', requireAuth, (req: AuthRequest, res) => {
    const uid = req.user!.id;
    const profile = formatPublicUser(uid, uid);
    const posts = db
      .prepare(`SELECT id, content, media_url, media_type, hashtags_json, created_at FROM posts WHERE author_id = ? ORDER BY created_at DESC`)
      .all(uid);
    const videos = db
      .prepare(`SELECT id, title, description, video_url, hashtags_json, created_at FROM videos WHERE author_id = ? ORDER BY created_at DESC`)
      .all(uid);
    const communities = db
      .prepare(`
        SELECT c.id, c.name, c.slug, cm.role, cm.joined_at
        FROM community_members cm
        JOIN communities c ON c.id = cm.community_id
        WHERE cm.user_id = ?
      `)
      .all(uid);
    const messages = db
      .prepare(`SELECT id, conversation_id, text, attachment_url, attachment_type, created_at FROM messages WHERE sender_id = ? ORDER BY created_at DESC`)
      .all(uid);

    res.json({
      exportedAt: new Date().toISOString(),
      account: {
        id: req.user!.id,
        email: req.user!.email,
        phone: req.user!.phone,
        emailVerified: req.user!.emailVerified,
        phoneVerified: req.user!.phoneVerified,
      },
      profile,
      posts,
      videos,
      communities,
      sentMessages: messages,
    });
  });

  app.get('/api/users/:username', requireAuth, (req: AuthRequest, res) => {
    const row = db
      .prepare(`SELECT user_id FROM profiles WHERE lower(username) = lower(?)`)
      .get(req.params.username) as { user_id: string } | undefined;
    if (!row) {
      res.status(404).json({ error: 'User profile not found.' });
      return;
    }
    const profile = formatPublicUser(row.user_id, req.user?.id);
    if (!profile) {
      res.status(404).json({ error: 'User profile not found.' });
      return;
    }
    const isSelf = req.user?.id === row.user_id;
    const canViewPrivate =
      !profile.isPrivate || isSelf || profile.isFollowing || req.user?.role === 'admin';

    const posts = canViewPrivate
      ? hydratePosts(
          db
            .prepare(`
              SELECT p.*, pr.username as author_username, pr.display_name as author_display_name, pr.avatar_url as author_avatar_url,
                     c.name as community_name, c.slug as community_slug
              FROM posts p
              JOIN profiles pr ON pr.user_id = p.author_id
              LEFT JOIN communities c ON c.id = p.community_id
              WHERE p.author_id = ? AND p.status = 'published'
              ORDER BY p.created_at DESC LIMIT 30
            `)
            .all(row.user_id),
          req.user?.id,
        )
      : [];

    const videos = canViewPrivate
      ? (
          db
            .prepare(`
              SELECT v.*, pr.username as author_username, pr.display_name as author_display_name, pr.avatar_url as author_avatar_url,
                     (SELECT COUNT(*) FROM likes WHERE target_type = 'video' AND target_id = v.id) as likes_count,
                     (SELECT COUNT(*) FROM comments WHERE target_type = 'video' AND target_id = v.id) as comments_count
              FROM videos v
              JOIN profiles pr ON pr.user_id = v.author_id
              WHERE v.author_id = ? AND v.status = 'published'
              ORDER BY v.created_at DESC LIMIT 30
            `)
            .all(row.user_id) as any[]
        ).map((v) => ({
          id: v.id,
          authorId: v.author_id,
          authorUsername: v.author_username,
          authorDisplayName: v.author_display_name,
          authorAvatarUrl: v.author_avatar_url,
          title: v.title,
          description: v.description,
          videoUrl: v.video_url,
          hashtags: JSON.parse(v.hashtags_json || '[]'),
          likesCount: v.likes_count,
          commentsCount: v.comments_count,
          sharesCount: v.shares_count,
          createdAt: v.created_at,
        }))
      : [];

    res.json({ profile, canViewPrivate, posts, videos });
  });

  app.put('/api/profile', requireAuth, (req: AuthRequest, res) => {
    const uid = req.user!.id;
    const displayName = String(req.body?.displayName || '').trim();
    const rawUsername = String(req.body?.username || '').trim().toLowerCase();
    const bio = String(req.body?.bio || '').trim().slice(0, 500);
    const location = String(req.body?.location || '').trim().slice(0, 100);
    const avatarUrl = sanitizeMediaUrl(req.body?.avatarUrl) || '';
    const coverUrl = sanitizeMediaUrl(req.body?.coverUrl) || '';
    const isPrivate = req.body?.isPrivate ? 1 : 0;
    const msgPerm = ['everyone', 'followers', 'nobody'].includes(req.body?.messagePermission)
      ? req.body.messagePermission
      : 'everyone';

    if (!displayName || displayName.length > 80) {
      res.status(400).json({ error: 'Display name must be 1–80 characters.' });
      return;
    }
    if (!validateUsername(rawUsername)) {
      res.status(400).json({ error: 'Username must be 3–32 characters (letters, numbers, _, .).' });
      return;
    }

    const clash = db
      .prepare(`SELECT user_id FROM profiles WHERE lower(username) = lower(?) AND user_id != ?`)
      .get(rawUsername, uid);
    if (clash) {
      res.status(409).json({ error: 'That username is already in use.' });
      return;
    }

    const now = new Date().toISOString();
    db.prepare(`
      UPDATE profiles
      SET username = ?, display_name = ?, bio = ?, location = ?, avatar_url = ?, cover_url = ?,
          is_private = ?, message_permission = ?, updated_at = ?
      WHERE user_id = ?
    `).run(rawUsername, displayName, bio, location, avatarUrl, coverUrl, isPrivate, msgPerm, now, uid);

    flushDatabase();
    const profile = formatPublicUser(uid, uid);
    res.json({ user: { ...profile, email: req.user!.email, phone: req.user!.phone } });
  });

  app.post('/api/users/:id/follow', requireAuth, (req: AuthRequest, res) => {
    const targetId = req.params.id;
    const actorId = req.user!.id;
    if (targetId === actorId) {
      res.status(400).json({ error: 'You cannot follow yourself.' });
      return;
    }
    const target = db.prepare(`SELECT id, status FROM users WHERE id = ?`).get(targetId) as
      | { id: string; status: string }
      | undefined;
    if (!target || target.status !== 'active') {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    if (isBlockedBetween(actorId, targetId)) {
      res.status(403).json({ error: 'Action blocked.' });
      return;
    }
    const existing = db
      .prepare(`SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?`)
      .get(actorId, targetId);
    if (existing) {
      db.prepare(`DELETE FROM follows WHERE follower_id = ? AND following_id = ?`).run(actorId, targetId);
      res.json({ following: false });
    } else {
      const now = new Date().toISOString();
      db.prepare(`INSERT INTO follows (follower_id, following_id, created_at) VALUES (?, ?, ?)`).run(
        actorId,
        targetId,
        now,
      );
      const actorProfile = db
        .prepare(`SELECT display_name FROM profiles WHERE user_id = ?`)
        .get(actorId) as { display_name: string } | undefined;
      createNotification(
        targetId,
        actorId,
        'follow',
        'user',
        actorId,
        `${actorProfile?.display_name || 'Someone'} started following you.`,
      );
      res.json({ following: true });
    }
  });

  app.post('/api/users/:id/block', requireAuth, (req: AuthRequest, res) => {
    const targetId = req.params.id;
    const actorId = req.user!.id;
    if (targetId === actorId) {
      res.status(400).json({ error: 'You cannot block yourself.' });
      return;
    }
    const existing = db
      .prepare(`SELECT 1 FROM blocks WHERE blocker_id = ? AND blocked_id = ?`)
      .get(actorId, targetId);
    if (existing) {
      db.prepare(`DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?`).run(actorId, targetId);
      res.json({ blocked: false });
    } else {
      db.prepare(`INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)`).run(
        actorId,
        targetId,
        new Date().toISOString(),
      );
      db.prepare(`DELETE FROM follows WHERE (follower_id = ? AND following_id = ?) OR (follower_id = ? AND following_id = ?)`).run(
        actorId,
        targetId,
        targetId,
        actorId,
      );
      res.json({ blocked: true });
    }
  });

  // ---------------------------------------------------------------------------
  // SOCIAL FEED POSTS, LIKES, COMMENTS, REPLIES, BOOKMARKS, SHARES
  // ---------------------------------------------------------------------------
  app.get('/api/posts', requireAuth, (req: AuthRequest, res) => {
    const filter = String(req.query.filter || 'all');
    const q = String(req.query.q || '').trim().toLowerCase();
    const tag = String(req.query.tag || '').trim().toLowerCase().replace(/^#/, '');
    const communityId = String(req.query.communityId || '').trim();
    const viewerId = req.user?.id;

    let sql = `
      SELECT p.*, pr.username as author_username, pr.display_name as author_display_name, pr.avatar_url as author_avatar_url,
             pr.is_private as author_is_private, c.name as community_name, c.slug as community_slug
      FROM posts p
      JOIN users u ON u.id = p.author_id
      JOIN profiles pr ON pr.user_id = p.author_id
      LEFT JOIN communities c ON c.id = p.community_id
      WHERE p.status = 'published' AND u.status = 'active'
    `;
    const params: any[] = [];

    if (communityId) {
      sql += ` AND p.community_id = ?`;
      params.push(communityId);
    }
    if (filter === 'following' && viewerId) {
      sql += ` AND (p.author_id = ? OR EXISTS (SELECT 1 FROM follows f WHERE f.follower_id = ? AND f.following_id = p.author_id))`;
      params.push(viewerId, viewerId);
    } else if (filter === 'bookmarked' && viewerId) {
      sql += ` AND EXISTS (SELECT 1 FROM bookmarks b WHERE b.post_id = p.id AND b.user_id = ?)`;
      params.push(viewerId);
    }
    if (q) {
      sql += ` AND (lower(p.content) LIKE ? OR lower(pr.username) LIKE ? OR lower(pr.display_name) LIKE ?)`;
      params.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }
    if (tag) {
      sql += ` AND lower(p.hashtags_json) LIKE ?`;
      params.push(`%"${tag}"%`);
    }

    sql += ` ORDER BY p.created_at DESC LIMIT 60`;
    const rows = db.prepare(sql).all(...params) as any[];

    const visibleRows = rows.filter((r) => {
      if (viewerId && isBlockedBetween(viewerId, r.author_id)) return false;
      if (r.author_is_private === 1 && r.author_id !== viewerId) {
        if (!viewerId) return false;
        const follows = db
          .prepare(`SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?`)
          .get(viewerId, r.author_id);
        return Boolean(follows);
      }
      return true;
    });

    res.json({ posts: hydratePosts(visibleRows, viewerId) });
  });

  app.post('/api/posts', requireAuth, (req: AuthRequest, res) => {
    const content = String(req.body?.content || '').trim();
    const mediaUrl = sanitizeMediaUrl(req.body?.mediaUrl);
    const mediaType = mediaUrl
      ? req.body?.mediaType === 'video'
        ? 'video'
        : 'image'
      : 'none';
    const communityId = req.body?.communityId ? String(req.body.communityId) : null;

    if (!content && !mediaUrl) {
      res.status(400).json({ error: 'Write a message or attach media before posting.' });
      return;
    }
    if (content.length > 2000) {
      res.status(400).json({ error: 'Post cannot exceed 2000 characters.' });
      return;
    }

    if (communityId) {
      const comm = db.prepare(`SELECT id FROM communities WHERE id = ? AND status = 'active'`).get(communityId);
      if (!comm) {
        res.status(404).json({ error: 'Community not found.' });
        return;
      }
    }

    const id = `post_${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const hashtags = extractHashtags(content);
    const mentions = extractMentions(content);

    db.prepare(`
      INSERT INTO posts (id, author_id, community_id, content, media_url, media_type, hashtags_json, shares_count, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 0, 'published', ?, ?)
    `).run(id, req.user!.id, communityId, content, mediaUrl, mediaType, JSON.stringify(hashtags), now, now);

    // Notify mentioned users
    const actorProfile = db
      .prepare(`SELECT display_name FROM profiles WHERE user_id = ?`)
      .get(req.user!.id) as { display_name: string } | undefined;
    for (const handle of mentions) {
      const target = db
        .prepare(`SELECT user_id FROM profiles WHERE lower(username) = lower(?)`)
        .get(handle) as { user_id: string } | undefined;
      if (target) {
        createNotification(
          target.user_id,
          req.user!.id,
          'mention',
          'post',
          id,
          `${actorProfile?.display_name || 'Someone'} mentioned you in a post.`,
        );
      }
    }

    const row = db
      .prepare(`
        SELECT p.*, pr.username as author_username, pr.display_name as author_display_name, pr.avatar_url as author_avatar_url,
               c.name as community_name, c.slug as community_slug
        FROM posts p
        JOIN profiles pr ON pr.user_id = p.author_id
        LEFT JOIN communities c ON c.id = p.community_id
        WHERE p.id = ?
      `)
      .get(id);

    const viewerPost = hydratePosts([row], req.user!.id)[0];
    const broadcastPost = hydratePosts([row])[0];
    broadcastWs(
      'post:created',
      { post: broadcastPost, trendingTags: getTrendingTags() },
      (rid) => canRecipientViewAuthor(rid, req.user!.id),
    );

    res.status(201).json({ post: viewerPost });
  });

  app.patch('/api/posts/:id', requireAuth, (req: AuthRequest, res) => {
    const post = db.prepare(`SELECT * FROM posts WHERE id = ?`).get(req.params.id) as any;
    if (!post) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }
    if (post.author_id !== req.user!.id && req.user!.role !== 'admin') {
      res.status(403).json({ error: 'You can only edit your own posts.' });
      return;
    }
    const content = String(req.body?.content || '').trim();
    if (!content || content.length > 2000) {
      res.status(400).json({ error: 'Post content must be 1–2000 characters.' });
      return;
    }
    const hashtags = extractHashtags(content);
    const now = new Date().toISOString();
    db.prepare(`UPDATE posts SET content = ?, hashtags_json = ?, updated_at = ? WHERE id = ?`).run(
      content,
      JSON.stringify(hashtags),
      now,
      post.id,
    );
    const updated = db
      .prepare(`
        SELECT p.*, pr.username as author_username, pr.display_name as author_display_name, pr.avatar_url as author_avatar_url,
               c.name as community_name, c.slug as community_slug
        FROM posts p
        JOIN profiles pr ON pr.user_id = p.author_id
        LEFT JOIN communities c ON c.id = p.community_id
        WHERE p.id = ?
      `)
      .get(post.id);
    const viewerPost = hydratePosts([updated], req.user!.id)[0];
    const broadcastPost = hydratePosts([updated])[0];
    broadcastWs(
      'post:updated',
      { post: broadcastPost, trendingTags: getTrendingTags() },
      (rid) => canRecipientViewAuthor(rid, post.author_id),
    );
    res.json({ post: viewerPost });
  });

  app.delete('/api/posts/:id', requireAuth, (req: AuthRequest, res) => {
    const post = db.prepare(`SELECT author_id FROM posts WHERE id = ?`).get(req.params.id) as
      | { author_id: string }
      | undefined;
    if (!post) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }
    if (post.author_id !== req.user!.id && req.user!.role !== 'admin') {
      res.status(403).json({ error: 'You can only delete your own posts.' });
      return;
    }
    db.prepare(`DELETE FROM posts WHERE id = ?`).run(req.params.id);
    broadcastWs('post:deleted', { postId: req.params.id, trendingTags: getTrendingTags() });
    res.json({ deleted: true });
  });

  app.post('/api/posts/:id/like', requireAuth, (req: AuthRequest, res) => {
    const post = db.prepare(`SELECT id, author_id FROM posts WHERE id = ?`).get(req.params.id) as
      | { id: string; author_id: string }
      | undefined;
    if (!post) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }
    const existing = db
      .prepare(`SELECT 1 FROM likes WHERE target_type = 'post' AND target_id = ? AND user_id = ?`)
      .get(post.id, req.user!.id);
    if (existing) {
      db.prepare(`DELETE FROM likes WHERE target_type = 'post' AND target_id = ? AND user_id = ?`).run(
        post.id,
        req.user!.id,
      );
    } else {
      db.prepare(`INSERT INTO likes (target_type, target_id, user_id, created_at) VALUES ('post', ?, ?, ?)`).run(
        post.id,
        req.user!.id,
        new Date().toISOString(),
      );
      const actorProfile = db
        .prepare(`SELECT display_name FROM profiles WHERE user_id = ?`)
        .get(req.user!.id) as { display_name: string } | undefined;
      createNotification(
        post.author_id,
        req.user!.id,
        'like',
        'post',
        post.id,
        `${actorProfile?.display_name || 'Someone'} liked your post.`,
      );
    }
    const count = (
      db
        .prepare(`SELECT COUNT(*) as c FROM likes WHERE target_type = 'post' AND target_id = ?`)
        .get(post.id) as { c: number }
    ).c;
    broadcastWs(
      'post:engagement',
      { postId: post.id, likesCount: count },
      (rid) => canRecipientViewAuthor(rid, post.author_id),
    );
    res.json({ liked: !existing, likesCount: count });
  });

  app.post('/api/posts/:id/bookmark', requireAuth, (req: AuthRequest, res) => {
    const post = db.prepare(`SELECT id FROM posts WHERE id = ?`).get(req.params.id);
    if (!post) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }
    const existing = db
      .prepare(`SELECT 1 FROM bookmarks WHERE post_id = ? AND user_id = ?`)
      .get(req.params.id, req.user!.id);
    if (existing) {
      db.prepare(`DELETE FROM bookmarks WHERE post_id = ? AND user_id = ?`).run(req.params.id, req.user!.id);
      res.json({ bookmarked: false });
    } else {
      db.prepare(`INSERT INTO bookmarks (post_id, user_id, created_at) VALUES (?, ?, ?)`).run(
        req.params.id,
        req.user!.id,
        new Date().toISOString(),
      );
      res.json({ bookmarked: true });
    }
  });

  app.post('/api/posts/:id/share', requireAuth, (req: AuthRequest, res) => {
    const post = db.prepare(`SELECT id, author_id, shares_count FROM posts WHERE id = ?`).get(req.params.id) as
      | { id: string; author_id: string; shares_count: number }
      | undefined;
    if (!post) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }
    const nextShares = post.shares_count + 1;
    db.prepare(`UPDATE posts SET shares_count = shares_count + 1 WHERE id = ?`).run(post.id);
    broadcastWs(
      'post:engagement',
      { postId: post.id, sharesCount: nextShares },
      (rid) => canRecipientViewAuthor(rid, post.author_id),
    );
    res.json({ sharesCount: nextShares });
  });

  app.get('/api/posts/:id/comments', requireAuth, (req: AuthRequest, res) => {
    const rows = db
      .prepare(`
        SELECT c.*, pr.username as author_username, pr.display_name as author_display_name, pr.avatar_url as author_avatar_url
        FROM comments c
        JOIN profiles pr ON pr.user_id = c.author_id
        WHERE c.target_type = 'post' AND c.target_id = ?
        ORDER BY c.created_at ASC
      `)
      .all(req.params.id) as any[];
    res.json({
      comments: rows.map((r) => ({
        id: r.id,
        targetId: r.target_id,
        authorId: r.author_id,
        authorUsername: r.author_username,
        authorDisplayName: r.author_display_name,
        authorAvatarUrl: r.author_avatar_url,
        parentId: r.parent_id,
        content: r.content,
        createdAt: r.created_at,
      })),
    });
  });

  app.post('/api/posts/:id/comments', requireAuth, (req: AuthRequest, res) => {
    const post = db.prepare(`SELECT id, author_id FROM posts WHERE id = ?`).get(req.params.id) as
      | { id: string; author_id: string }
      | undefined;
    if (!post) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }
    const content = String(req.body?.content || '').trim();
    const parentId = req.body?.parentId ? String(req.body.parentId) : null;
    if (!content || content.length > 1000) {
      res.status(400).json({ error: 'Comment must be 1–1000 characters.' });
      return;
    }

    const id = `cmt_${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO comments (id, target_type, target_id, author_id, parent_id, content, created_at)
      VALUES (?, 'post', ?, ?, ?, ?, ?)
    `).run(id, post.id, req.user!.id, parentId, content, now);

    const actorProfile = db
      .prepare(`SELECT username, display_name, avatar_url FROM profiles WHERE user_id = ?`)
      .get(req.user!.id) as { username: string; display_name: string; avatar_url: string } | undefined;

    if (parentId) {
      const parentComment = db.prepare(`SELECT author_id FROM comments WHERE id = ?`).get(parentId) as
        | { author_id: string }
        | undefined;
      if (parentComment) {
        createNotification(
          parentComment.author_id,
          req.user!.id,
          'reply',
          'post',
          post.id,
          `${actorProfile?.display_name || 'Someone'} replied to your comment.`,
        );
      }
    } else {
      createNotification(
        post.author_id,
        req.user!.id,
        'comment',
        'post',
        post.id,
        `${actorProfile?.display_name || 'Someone'} commented on your post.`,
      );
    }

    const commentPayload = {
      id,
      targetId: post.id,
      authorId: req.user!.id,
      authorUsername: actorProfile?.username || 'member',
      authorDisplayName: actorProfile?.display_name || 'Member',
      authorAvatarUrl: actorProfile?.avatar_url || '',
      parentId,
      content,
      createdAt: now,
    };
    const commentsCount = (
      db
        .prepare(`SELECT COUNT(*) as c FROM comments WHERE target_type = 'post' AND target_id = ?`)
        .get(post.id) as { c: number }
    ).c;

    broadcastWs(
      'post:engagement',
      { postId: post.id, commentsCount, comment: commentPayload },
      (rid) => canRecipientViewAuthor(rid, post.author_id),
    );

    res.status(201).json({ comment: commentPayload });
  });

  // ---------------------------------------------------------------------------
  // CONNECTME VIDEOS
  // ---------------------------------------------------------------------------
  app.get('/api/videos', requireAuth, (req: AuthRequest, res) => {
    const viewerId = req.user?.id;
    const rows = db
      .prepare(`
        SELECT v.*, pr.username as author_username, pr.display_name as author_display_name, pr.avatar_url as author_avatar_url
        FROM videos v
        JOIN users u ON u.id = v.author_id
        JOIN profiles pr ON pr.user_id = v.author_id
        WHERE v.status = 'published' AND u.status = 'active'
        ORDER BY v.created_at DESC LIMIT 40
      `)
      .all() as any[];

    const videos = rows
      .filter((r) => !isBlockedBetween(viewerId, r.author_id))
      .map((r) => {
        const likesCount = (
          db
            .prepare(`SELECT COUNT(*) as c FROM likes WHERE target_type = 'video' AND target_id = ?`)
            .get(r.id) as { c: number }
        ).c;
        const commentsCount = (
          db
            .prepare(`SELECT COUNT(*) as c FROM comments WHERE target_type = 'video' AND target_id = ?`)
            .get(r.id) as { c: number }
        ).c;
        const isLiked = viewerId
          ? Boolean(
              db
                .prepare(`SELECT 1 FROM likes WHERE target_type = 'video' AND target_id = ? AND user_id = ?`)
                .get(r.id, viewerId),
            )
          : false;
        const isFollowingAuthor = viewerId
          ? Boolean(
              db
                .prepare(`SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?`)
                .get(viewerId, r.author_id),
            )
          : false;
        return {
          id: r.id,
          authorId: r.author_id,
          authorUsername: r.author_username,
          authorDisplayName: r.author_display_name,
          authorAvatarUrl: r.author_avatar_url,
          title: r.title,
          description: r.description,
          videoUrl: r.video_url,
          hashtags: JSON.parse(r.hashtags_json || '[]'),
          likesCount,
          commentsCount,
          sharesCount: r.shares_count,
          isLiked,
          isFollowingAuthor,
          createdAt: r.created_at,
        };
      });

    res.json({ videos });
  });

  app.post('/api/videos', requireAuth, (req: AuthRequest, res) => {
    const title = String(req.body?.title || '').trim();
    const description = String(req.body?.description || '').trim().slice(0, 1000);
    const videoUrl = sanitizeMediaUrl(req.body?.videoUrl);

    if (!title || title.length > 160) {
      res.status(400).json({ error: 'Video title must be 1–160 characters.' });
      return;
    }
    if (!videoUrl) {
      res.status(400).json({ error: 'A valid video file upload is required.' });
      return;
    }

    const hashtags = extractHashtags(`${title} ${description}`);
    const id = `vid_${crypto.randomUUID()}`;
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO videos (id, author_id, title, description, video_url, hashtags_json, shares_count, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 0, 'published', ?)
    `).run(id, req.user!.id, title, description, videoUrl, JSON.stringify(hashtags), now);

    const author = db
      .prepare(`SELECT username, display_name, avatar_url FROM profiles WHERE user_id = ?`)
      .get(req.user!.id) as { username: string; display_name: string; avatar_url: string };

    const videoPayload = {
      id,
      authorId: req.user!.id,
      authorUsername: author.username,
      authorDisplayName: author.display_name,
      authorAvatarUrl: author.avatar_url,
      title,
      description,
      videoUrl,
      hashtags,
      likesCount: 0,
      commentsCount: 0,
      sharesCount: 0,
      isLiked: false,
      isFollowingAuthor: false,
      createdAt: now,
    };
    broadcastWs(
      'video:created',
      { video: videoPayload, trendingTags: getTrendingTags() },
      (rid) => !isBlockedBetween(rid, req.user!.id),
    );

    res.status(201).json({ video: videoPayload });
  });

  app.delete('/api/videos/:id', requireAuth, (req: AuthRequest, res) => {
    const video = db.prepare(`SELECT author_id FROM videos WHERE id = ?`).get(req.params.id) as
      | { author_id: string }
      | undefined;
    if (!video) {
      res.status(404).json({ error: 'Video not found.' });
      return;
    }
    if (video.author_id !== req.user!.id && req.user!.role !== 'admin') {
      res.status(403).json({ error: 'You can only delete your own videos.' });
      return;
    }
    db.prepare(`DELETE FROM videos WHERE id = ?`).run(req.params.id);
    broadcastWs('video:deleted', { videoId: req.params.id, trendingTags: getTrendingTags() });
    res.json({ deleted: true });
  });

  app.post('/api/videos/:id/like', requireAuth, (req: AuthRequest, res) => {
    const video = db.prepare(`SELECT id, author_id, title FROM videos WHERE id = ?`).get(req.params.id) as
      | { id: string; author_id: string; title: string }
      | undefined;
    if (!video) {
      res.status(404).json({ error: 'Video not found.' });
      return;
    }
    const existing = db
      .prepare(`SELECT 1 FROM likes WHERE target_type = 'video' AND target_id = ? AND user_id = ?`)
      .get(video.id, req.user!.id);
    if (existing) {
      db.prepare(`DELETE FROM likes WHERE target_type = 'video' AND target_id = ? AND user_id = ?`).run(
        video.id,
        req.user!.id,
      );
    } else {
      db.prepare(`INSERT INTO likes (target_type, target_id, user_id, created_at) VALUES ('video', ?, ?, ?)`).run(
        video.id,
        req.user!.id,
        new Date().toISOString(),
      );
      const actor = db.prepare(`SELECT display_name FROM profiles WHERE user_id = ?`).get(req.user!.id) as
        | { display_name: string }
        | undefined;
      createNotification(
        video.author_id,
        req.user!.id,
        'like',
        'video',
        video.id,
        `${actor?.display_name || 'Someone'} liked your video "${video.title}".`,
      );
    }
    const count = (
      db
        .prepare(`SELECT COUNT(*) as c FROM likes WHERE target_type = 'video' AND target_id = ?`)
        .get(video.id) as { c: number }
    ).c;
    broadcastWs(
      'video:engagement',
      { videoId: video.id, likesCount: count },
      (rid) => !isBlockedBetween(rid, video.author_id),
    );
    res.json({ liked: !existing, likesCount: count });
  });

  app.post('/api/videos/:id/share', requireAuth, (_req: AuthRequest, res) => {
    const video = db.prepare(`SELECT id, author_id, shares_count FROM videos WHERE id = ?`).get(_req.params.id) as
      | { id: string; author_id: string; shares_count: number }
      | undefined;
    if (!video) {
      res.status(404).json({ error: 'Video not found.' });
      return;
    }
    const nextShares = video.shares_count + 1;
    db.prepare(`UPDATE videos SET shares_count = shares_count + 1 WHERE id = ?`).run(video.id);
    broadcastWs(
      'video:engagement',
      { videoId: video.id, sharesCount: nextShares },
      (rid) => !isBlockedBetween(rid, video.author_id),
    );
    res.json({ sharesCount: nextShares });
  });

  app.get('/api/videos/:id/comments', requireAuth, (req: AuthRequest, res) => {
    const rows = db
      .prepare(`
        SELECT c.*, pr.username as author_username, pr.display_name as author_display_name, pr.avatar_url as author_avatar_url
        FROM comments c
        JOIN profiles pr ON pr.user_id = c.author_id
        WHERE c.target_type = 'video' AND c.target_id = ?
        ORDER BY c.created_at ASC
      `)
      .all(req.params.id) as any[];
    res.json({
      comments: rows.map((r) => ({
        id: r.id,
        targetId: r.target_id,
        authorId: r.author_id,
        authorUsername: r.author_username,
        authorDisplayName: r.author_display_name,
        authorAvatarUrl: r.author_avatar_url,
        parentId: r.parent_id,
        content: r.content,
        createdAt: r.created_at,
      })),
    });
  });

  app.post('/api/videos/:id/comments', requireAuth, (req: AuthRequest, res) => {
    const video = db.prepare(`SELECT id, author_id, title FROM videos WHERE id = ?`).get(req.params.id) as
      | { id: string; author_id: string; title: string }
      | undefined;
    if (!video) {
      res.status(404).json({ error: 'Video not found.' });
      return;
    }
    const content = String(req.body?.content || '').trim();
    if (!content || content.length > 1000) {
      res.status(400).json({ error: 'Comment must be 1–1000 characters.' });
      return;
    }
    const id = `vcmt_${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO comments (id, target_type, target_id, author_id, parent_id, content, created_at)
      VALUES (?, 'video', ?, ?, NULL, ?, ?)
    `).run(id, video.id, req.user!.id, content, now);

    const actor = db
      .prepare(`SELECT username, display_name, avatar_url FROM profiles WHERE user_id = ?`)
      .get(req.user!.id) as { username: string; display_name: string; avatar_url: string };

    createNotification(
      video.author_id,
      req.user!.id,
      'comment',
      'video',
      video.id,
      `${actor.display_name} commented on your video "${video.title}".`,
    );

    const commentPayload = {
      id,
      targetId: video.id,
      authorId: req.user!.id,
      authorUsername: actor.username,
      authorDisplayName: actor.display_name,
      authorAvatarUrl: actor.avatar_url,
      parentId: null,
      content,
      createdAt: now,
    };
    const commentsCount = (
      db
        .prepare(`SELECT COUNT(*) as c FROM comments WHERE target_type = 'video' AND target_id = ?`)
        .get(video.id) as { c: number }
    ).c;
    broadcastWs(
      'video:engagement',
      { videoId: video.id, commentsCount, comment: commentPayload },
      (rid) => !isBlockedBetween(rid, video.author_id),
    );

    res.status(201).json({ comment: commentPayload });
  });

  // ---------------------------------------------------------------------------
  // STORIES (24-HOUR EXPIRY + VIEWER TRACKING)
  // ---------------------------------------------------------------------------
  app.get('/api/stories', requireAuth, (req: AuthRequest, res) => {
    const nowIso = new Date().toISOString();
    // Automatically purge expired stories
    db.prepare(`DELETE FROM stories WHERE expires_at <= ?`).run(nowIso);

    const viewerId = req.user?.id;
    const rows = db
      .prepare(`
        SELECT s.*, pr.username as author_username, pr.display_name as author_display_name, pr.avatar_url as author_avatar_url,
               (SELECT COUNT(*) FROM story_views WHERE story_id = s.id) as views_count
        FROM stories s
        JOIN users u ON u.id = s.author_id
        JOIN profiles pr ON pr.user_id = s.author_id
        WHERE s.expires_at > ? AND u.status = 'active'
        ORDER BY s.created_at DESC
      `)
      .all(nowIso) as any[];

    const stories = rows
      .filter((r) => !isBlockedBetween(viewerId, r.author_id))
      .map((r) => ({
        id: r.id,
        authorId: r.author_id,
        authorUsername: r.author_username,
        authorDisplayName: r.author_display_name,
        authorAvatarUrl: r.author_avatar_url,
        mediaUrl: r.media_url,
        mediaType: r.media_type,
        caption: r.caption,
        viewsCount: r.views_count,
        viewedByMe: viewerId
          ? Boolean(db.prepare(`SELECT 1 FROM story_views WHERE story_id = ? AND viewer_id = ?`).get(r.id, viewerId))
          : false,
        expiresAt: r.expires_at,
        createdAt: r.created_at,
      }));

    res.json({ stories });
  });

  app.post('/api/stories', requireAuth, (req: AuthRequest, res) => {
    const mediaUrl = sanitizeMediaUrl(req.body?.mediaUrl);
    const mediaType = req.body?.mediaType === 'video' ? 'video' : 'image';
    const caption = String(req.body?.caption || '').trim().slice(0, 300);

    if (!mediaUrl) {
      res.status(400).json({ error: 'A photo or video upload is required for your story.' });
      return;
    }

    const id = `story_${crypto.randomUUID()}`;
    const now = Date.now();
    const createdAt = new Date(now).toISOString();
    const expiresAt = new Date(now + 24 * 60 * 60_000).toISOString();

    db.prepare(`
      INSERT INTO stories (id, author_id, media_url, media_type, caption, expires_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, req.user!.id, mediaUrl, mediaType, caption, expiresAt, createdAt);

    const author = db
      .prepare(`SELECT username, display_name, avatar_url FROM profiles WHERE user_id = ?`)
      .get(req.user!.id) as { username: string; display_name: string; avatar_url: string };

    const storyPayload = {
      id,
      authorId: req.user!.id,
      authorUsername: author.username,
      authorDisplayName: author.display_name,
      authorAvatarUrl: author.avatar_url,
      mediaUrl,
      mediaType,
      caption,
      viewsCount: 0,
      viewedByMe: false,
      expiresAt,
      createdAt,
    };
    broadcastWs(
      'story:created',
      { story: storyPayload },
      (rid) => canRecipientViewAuthor(rid, req.user!.id),
    );

    res.status(201).json({ story: storyPayload });
  });

  app.post('/api/stories/:id/view', requireAuth, (req: AuthRequest, res) => {
    const story = db.prepare(`SELECT id, author_id FROM stories WHERE id = ?`).get(req.params.id) as
      | { id: string; author_id: string }
      | undefined;
    if (!story) {
      res.status(404).json({ error: 'Story expired or not found.' });
      return;
    }
    if (story.author_id !== req.user!.id) {
      db.prepare(`INSERT OR IGNORE INTO story_views (story_id, viewer_id, viewed_at) VALUES (?, ?, ?)`).run(
        story.id,
        req.user!.id,
        new Date().toISOString(),
      );
    }
    const viewsCount = (
      db.prepare(`SELECT COUNT(*) as c FROM story_views WHERE story_id = ?`).get(story.id) as { c: number }
    ).c;
    broadcastWs('story:viewed', { storyId: story.id, viewsCount });
    res.json({ viewsCount });
  });

  app.get('/api/stories/:id/viewers', requireAuth, (req: AuthRequest, res) => {
    const story = db.prepare(`SELECT id, author_id FROM stories WHERE id = ?`).get(req.params.id) as
      | { id: string; author_id: string }
      | undefined;
    if (!story) {
      res.status(404).json({ error: 'Story not found.' });
      return;
    }
    if (story.author_id !== req.user!.id) {
      res.status(403).json({ error: 'Only the story author can view the viewer list.' });
      return;
    }
    const viewers = db
      .prepare(`
        SELECT sv.viewer_id, sv.viewed_at, pr.username, pr.display_name, pr.avatar_url
        FROM story_views sv
        JOIN profiles pr ON pr.user_id = sv.viewer_id
        WHERE sv.story_id = ?
        ORDER BY sv.viewed_at DESC
      `)
      .all(story.id) as any[];
    res.json({
      viewers: viewers.map((v) => ({
        userId: v.viewer_id,
        username: v.username,
        displayName: v.display_name,
        avatarUrl: v.avatar_url,
        viewedAt: v.viewed_at,
      })),
    });
  });

  app.delete('/api/stories/:id', requireAuth, (req: AuthRequest, res) => {
    const story = db.prepare(`SELECT author_id FROM stories WHERE id = ?`).get(req.params.id) as
      | { author_id: string }
      | undefined;
    if (!story) {
      res.status(404).json({ error: 'Story not found.' });
      return;
    }
    if (story.author_id !== req.user!.id && req.user!.role !== 'admin') {
      res.status(403).json({ error: 'You can only delete your own stories.' });
      return;
    }
    db.prepare(`DELETE FROM stories WHERE id = ?`).run(req.params.id);
    broadcastWs('story:deleted', { storyId: req.params.id });
    res.json({ deleted: true });
  });

  // ---------------------------------------------------------------------------
  // PRIVATE 1-TO-1 MESSAGING (STRICT PARTICIPANT ISOLATION + REAL-TIME WS)
  // ---------------------------------------------------------------------------
  app.get('/api/conversations', requireAuth, (req: AuthRequest, res) => {
    const uid = req.user!.id;
    const rows = db
      .prepare(`
        SELECT c.id, c.updated_at, cp2.user_id as peer_id,
               pr.username as peer_username, pr.display_name as peer_display_name, pr.avatar_url as peer_avatar_url
        FROM conversations c
        JOIN conversation_participants cp1 ON cp1.conversation_id = c.id AND cp1.user_id = ?
        JOIN conversation_participants cp2 ON cp2.conversation_id = c.id AND cp2.user_id != ?
        JOIN profiles pr ON pr.user_id = cp2.user_id
        ORDER BY c.updated_at DESC
      `)
      .all(uid, uid) as any[];

    const conversations = rows.map((r) => {
      const lastMsg = db
        .prepare(`
          SELECT text, attachment_type, created_at, sender_id
          FROM messages WHERE conversation_id = ? ORDER BY created_at DESC LIMIT 1
        `)
        .get(r.id) as any;
      const unreadCount = (
        db
          .prepare(`
            SELECT COUNT(*) as c FROM messages
            WHERE conversation_id = ? AND sender_id != ? AND read_at IS NULL
          `)
          .get(r.id, uid) as { c: number }
      ).c;

      return {
        id: r.id,
        peer: {
          id: r.peer_id,
          username: r.peer_username,
          displayName: r.peer_display_name,
          avatarUrl: r.peer_avatar_url,
          online: getUserPreferences(r.peer_id).showOnlineStatus ? isUserOnline(r.peer_id) : false,
        },
        lastMessage: lastMsg
          ? {
              text: lastMsg.text || (lastMsg.attachment_type !== 'none' ? `Sent a ${lastMsg.attachment_type}` : ''),
              createdAt: lastMsg.created_at,
              senderId: lastMsg.sender_id,
            }
          : null,
        unreadCount,
        updatedAt: r.updated_at,
      };
    });

    res.json({ conversations });
  });

  app.post('/api/conversations', requireAuth, (req: AuthRequest, res) => {
    const senderId = req.user!.id;
    const recipientId = String(req.body?.recipientId || '').trim();
    if (!recipientId) {
      res.status(400).json({ error: 'Recipient user ID is required.' });
      return;
    }

    const recipientRow = db
      .prepare(`
        SELECT u.id, u.status, p.message_permission
        FROM users u JOIN profiles p ON p.user_id = u.id
        WHERE u.id = ?
      `)
      .get(recipientId) as { id: string; status: string; message_permission: 'everyone' | 'followers' | 'nobody' } | undefined;

    if (!recipientRow) {
      res.status(404).json({ error: 'Recipient not found.' });
      return;
    }

    const isFollowing = Boolean(
      db.prepare(`SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?`).get(senderId, recipientId),
    );
    const blocked = isBlockedBetween(senderId, recipientId);
    const check = canSendDirectMessage(
      senderId,
      { id: recipientRow.id, messagePermission: recipientRow.message_permission, status: recipientRow.status },
      isFollowing,
      blocked,
    );
    if (!check.allowed) {
      res.status(403).json({ error: check.reason || 'Messaging not allowed.' });
      return;
    }

    const existing = db
      .prepare(`
        SELECT cp1.conversation_id as id
        FROM conversation_participants cp1
        JOIN conversation_participants cp2 ON cp2.conversation_id = cp1.conversation_id
        WHERE cp1.user_id = ? AND cp2.user_id = ?
        LIMIT 1
      `)
      .get(senderId, recipientId) as { id: string } | undefined;

    if (existing) {
      res.json({ conversationId: existing.id });
      return;
    }

    const id = `conv_${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    db.prepare(`INSERT INTO conversations (id, created_at, updated_at) VALUES (?, ?, ?)`).run(id, now, now);
    db.prepare(`INSERT INTO conversation_participants (conversation_id, user_id, joined_at) VALUES (?, ?, ?)`).run(
      id,
      senderId,
      now,
    );
    db.prepare(`INSERT INTO conversation_participants (conversation_id, user_id, joined_at) VALUES (?, ?, ?)`).run(
      id,
      recipientId,
      now,
    );
    res.status(201).json({ conversationId: id });
  });

  app.get('/api/conversations/:id/messages', requireAuth, (req: AuthRequest, res) => {
    const uid = req.user!.id;
    const convId = req.params.id;
    const isParticipant = db
      .prepare(`SELECT 1 FROM conversation_participants WHERE conversation_id = ? AND user_id = ?`)
      .get(convId, uid);
    if (!isParticipant) {
      res.status(403).json({ error: 'Access denied: you are not a participant in this conversation.' });
      return;
    }

    const now = new Date().toISOString();
    const unreadPeers = db
      .prepare(`SELECT DISTINCT sender_id FROM messages WHERE conversation_id = ? AND sender_id != ? AND read_at IS NULL`)
      .all(convId, uid) as { sender_id: string }[];

    db.prepare(`UPDATE messages SET read_at = ? WHERE conversation_id = ? AND sender_id != ? AND read_at IS NULL`).run(
      now,
      convId,
      uid,
    );

    for (const peer of unreadPeers) {
      sendWsToUser(peer.sender_id, 'message:read', { conversationId: convId, readAt: now, readerId: uid });
    }

    const rows = db
      .prepare(`
        SELECT m.*, pr.username as sender_username, pr.display_name as sender_display_name, pr.avatar_url as sender_avatar_url
        FROM messages m
        JOIN profiles pr ON pr.user_id = m.sender_id
        WHERE m.conversation_id = ?
        ORDER BY m.created_at ASC
      `)
      .all(convId) as any[];

    res.json({
      messages: rows.map((m) => ({
        id: m.id,
        conversationId: m.conversation_id,
        senderId: m.sender_id,
        senderUsername: m.sender_username,
        senderDisplayName: m.sender_display_name,
        senderAvatarUrl: m.sender_avatar_url,
        text: m.text,
        attachmentUrl: m.attachment_url,
        attachmentType: m.attachment_type,
        readAt: m.read_at,
        createdAt: m.created_at,
      })),
    });
  });

  app.post('/api/conversations/:id/messages', requireAuth, (req: AuthRequest, res) => {
    const uid = req.user!.id;
    const convId = req.params.id;
    const isParticipant = db
      .prepare(`SELECT 1 FROM conversation_participants WHERE conversation_id = ? AND user_id = ?`)
      .get(convId, uid);
    if (!isParticipant) {
      res.status(403).json({ error: 'Access denied: you are not a participant in this conversation.' });
      return;
    }

    const peer = db
      .prepare(`SELECT user_id FROM conversation_participants WHERE conversation_id = ? AND user_id != ? LIMIT 1`)
      .get(convId, uid) as { user_id: string } | undefined;

    if (peer && isBlockedBetween(uid, peer.user_id)) {
      res.status(403).json({ error: 'Cannot message this user due to block settings.' });
      return;
    }

    const text = String(req.body?.text || '').trim().slice(0, 2000);
    const attachmentUrl = sanitizeMediaUrl(req.body?.attachmentUrl);
    const attachmentType = attachmentUrl
      ? req.body?.attachmentType === 'video'
        ? 'video'
        : 'image'
      : 'none';

    if (!text && !attachmentUrl) {
      res.status(400).json({ error: 'Message text or media attachment is required.' });
      return;
    }

    const id = `msg_${crypto.randomUUID()}`;
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO messages (id, conversation_id, sender_id, text, attachment_url, attachment_type, read_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, NULL, ?)
    `).run(id, convId, uid, text, attachmentUrl, attachmentType, now);
    db.prepare(`UPDATE conversations SET updated_at = ? WHERE id = ?`).run(now, convId);

    const senderProfile = db
      .prepare(`SELECT username, display_name, avatar_url FROM profiles WHERE user_id = ?`)
      .get(uid) as { username: string; display_name: string; avatar_url: string };

    const msgPayload = {
      id,
      conversationId: convId,
      senderId: uid,
      senderUsername: senderProfile.username,
      senderDisplayName: senderProfile.display_name,
      senderAvatarUrl: senderProfile.avatar_url,
      text,
      attachmentUrl,
      attachmentType,
      readAt: null,
      createdAt: now,
    };

    if (peer) {
      sendWsToUser(peer.user_id, 'message:new', msgPayload);
      createNotification(
        peer.user_id,
        uid,
        'message',
        'conversation',
        convId,
        `${senderProfile.display_name} sent you a message.`,
      );
    }

    res.status(201).json({ message: msgPayload });
  });

  // ---------------------------------------------------------------------------
  // NOTIFICATIONS
  // ---------------------------------------------------------------------------
  app.get('/api/notifications', requireAuth, (req: AuthRequest, res) => {
    const rows = db
      .prepare(`
        SELECT n.*, pr.username as actor_username, pr.display_name as actor_display_name, pr.avatar_url as actor_avatar_url
        FROM notifications n
        JOIN profiles pr ON pr.user_id = n.actor_id
        WHERE n.recipient_id = ?
        ORDER BY n.created_at DESC LIMIT 50
      `)
      .all(req.user!.id) as any[];

    res.json({
      notifications: rows.map((r) => ({
        id: r.id,
        recipientId: r.recipient_id,
        actorId: r.actor_id,
        actorUsername: r.actor_username,
        actorDisplayName: r.actor_display_name,
        actorAvatarUrl: r.actor_avatar_url,
        type: r.type,
        entityType: r.entity_type,
        entityId: r.entity_id,
        message: r.message,
        isRead: r.is_read === 1,
        createdAt: r.created_at,
      })),
    });
  });

  app.post('/api/notifications/read-all', requireAuth, (req: AuthRequest, res) => {
    db.prepare(`UPDATE notifications SET is_read = 1 WHERE recipient_id = ?`).run(req.user!.id);
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // COMMUNITIES
  // ---------------------------------------------------------------------------
  app.get('/api/communities', requireAuth, (req: AuthRequest, res) => {
    const viewerId = req.user?.id;
    const rows = db
      .prepare(`
        SELECT c.*,
               (SELECT COUNT(*) FROM community_members WHERE community_id = c.id) as members_count,
               (SELECT COUNT(*) FROM posts WHERE community_id = c.id AND status = 'published') as posts_count
        FROM communities c
        WHERE c.status = 'active'
        ORDER BY members_count DESC, c.created_at DESC
      `)
      .all() as any[];

    const communities = rows.map((c) => {
      const membership = viewerId
        ? (db
            .prepare(`SELECT role FROM community_members WHERE community_id = ? AND user_id = ?`)
            .get(c.id, viewerId) as { role: string } | undefined)
        : undefined;
      return {
        id: c.id,
        name: c.name,
        slug: c.slug,
        description: c.description,
        rules: c.rules,
        coverUrl: c.cover_url,
        ownerId: c.owner_id,
        membersCount: c.members_count,
        postsCount: c.posts_count,
        myRole: membership?.role || null,
        isMember: Boolean(membership),
        createdAt: c.created_at,
      };
    });

    res.json({ communities });
  });

  app.post('/api/communities', requireAuth, (req: AuthRequest, res) => {
    const name = String(req.body?.name || '').trim();
    const description = String(req.body?.description || '').trim().slice(0, 600);
    const rules = String(req.body?.rules || '').trim().slice(0, 2000);
    const coverUrl =
      sanitizeMediaUrl(req.body?.coverUrl) || '/src/assets/images/community_design_cover_1796425664443.jpg';

    if (name.length < 2 || name.length > 80) {
      res.status(400).json({ error: 'Community name must be 2–80 characters.' });
      return;
    }

    let slug = slugifyCommunityName(name);
    if (db.prepare(`SELECT id FROM communities WHERE slug = ?`).get(slug)) {
      slug = `${slug}-${crypto.randomBytes(2).toString('hex')}`;
    }

    const id = `comm_${crypto.randomUUID().slice(0, 12)}`;
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO communities (id, name, slug, description, rules, cover_url, owner_id, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?)
    `).run(id, name, slug, description, rules, coverUrl, req.user!.id, now);

    db.prepare(`INSERT INTO community_members (community_id, user_id, role, joined_at) VALUES (?, ?, 'owner', ?)`).run(
      id,
      req.user!.id,
      now,
    );

    const createdCommunity = {
      id,
      name,
      slug,
      description,
      rules,
      coverUrl,
      ownerId: req.user!.id,
      membersCount: 1,
      postsCount: 0,
      myRole: 'owner',
      isMember: true,
      createdAt: now,
    };
    broadcastWs('community:created', {
      community: {
        ...createdCommunity,
        myRole: null,
        isMember: false,
      },
    });

    res.status(201).json({ community: createdCommunity });
  });

  app.get('/api/communities/:id', requireAuth, (req: AuthRequest, res) => {
    const c = db.prepare(`SELECT * FROM communities WHERE id = ? OR slug = ?`).get(req.params.id, req.params.id) as any;
    if (!c || c.status !== 'active') {
      res.status(404).json({ error: 'Community not found.' });
      return;
    }
    const viewerId = req.user?.id;
    const membership = viewerId
      ? (db
          .prepare(`SELECT role FROM community_members WHERE community_id = ? AND user_id = ?`)
          .get(c.id, viewerId) as { role: string } | undefined)
      : undefined;

    const members = db
      .prepare(`
        SELECT cm.user_id, cm.role, cm.joined_at, pr.username, pr.display_name, pr.avatar_url
        FROM community_members cm
        JOIN profiles pr ON pr.user_id = cm.user_id
        WHERE cm.community_id = ?
        ORDER BY CASE cm.role WHEN 'owner' THEN 0 WHEN 'moderator' THEN 1 ELSE 2 END, cm.joined_at ASC
      `)
      .all(c.id) as any[];

    const posts = hydratePosts(
      db
        .prepare(`
          SELECT p.*, pr.username as author_username, pr.display_name as author_display_name, pr.avatar_url as author_avatar_url,
                 c.name as community_name, c.slug as community_slug
          FROM posts p
          JOIN profiles pr ON pr.user_id = p.author_id
          LEFT JOIN communities c ON c.id = p.community_id
          WHERE p.community_id = ? AND p.status = 'published'
          ORDER BY p.created_at DESC LIMIT 40
        `)
        .all(c.id),
      viewerId,
    );

    res.json({
      community: {
        id: c.id,
        name: c.name,
        slug: c.slug,
        description: c.description,
        rules: c.rules,
        coverUrl: c.cover_url,
        ownerId: c.owner_id,
        membersCount: members.length,
        myRole: membership?.role || null,
        isMember: Boolean(membership),
        createdAt: c.created_at,
      },
      members: members.map((m) => ({
        userId: m.user_id,
        username: m.username,
        displayName: m.display_name,
        avatarUrl: m.avatar_url,
        role: m.role,
        joinedAt: m.joined_at,
      })),
      posts,
    });
  });

  app.patch('/api/communities/:id', requireAuth, (req: AuthRequest, res) => {
    const c = db.prepare(`SELECT * FROM communities WHERE id = ?`).get(req.params.id) as any;
    if (!c) {
      res.status(404).json({ error: 'Community not found.' });
      return;
    }
    const member = db
      .prepare(`SELECT role FROM community_members WHERE community_id = ? AND user_id = ?`)
      .get(c.id, req.user!.id) as { role: string } | undefined;
    if ((!member || (member.role !== 'owner' && member.role !== 'moderator')) && req.user!.role !== 'admin') {
      res.status(403).json({ error: 'Only community owners or moderators can edit community settings.' });
      return;
    }
    const description = String(req.body?.description ?? c.description).trim().slice(0, 600);
    const rules = String(req.body?.rules ?? c.rules).trim().slice(0, 2000);
    db.prepare(`UPDATE communities SET description = ?, rules = ? WHERE id = ?`).run(description, rules, c.id);
    res.json({ ok: true, description, rules });
  });

  app.post('/api/communities/:id/join', requireAuth, (req: AuthRequest, res) => {
    const c = db.prepare(`SELECT * FROM communities WHERE id = ? AND status = 'active'`).get(req.params.id) as any;
    if (!c) {
      res.status(404).json({ error: 'Community not found.' });
      return;
    }
    const existing = db
      .prepare(`SELECT role FROM community_members WHERE community_id = ? AND user_id = ?`)
      .get(c.id, req.user!.id) as { role: string } | undefined;
    let joined = false;
    if (existing) {
      if (existing.role === 'owner') {
        res.status(400).json({ error: 'Community owners cannot leave without transferring ownership.' });
        return;
      }
      db.prepare(`DELETE FROM community_members WHERE community_id = ? AND user_id = ?`).run(c.id, req.user!.id);
      joined = false;
    } else {
      db.prepare(`INSERT INTO community_members (community_id, user_id, role, joined_at) VALUES (?, ?, 'member', ?)`).run(
        c.id,
        req.user!.id,
        new Date().toISOString(),
      );
      joined = true;
    }
    const membersCount = (
      db.prepare(`SELECT COUNT(*) as c FROM community_members WHERE community_id = ?`).get(c.id) as { c: number }
    ).c;
    const postsCount = (
      db.prepare(`SELECT COUNT(*) as c FROM posts WHERE community_id = ? AND status = 'published'`).get(c.id) as { c: number }
    ).c;
    broadcastWs('community:updated', {
      community: {
        id: c.id,
        name: c.name,
        slug: c.slug,
        description: c.description,
        rules: c.rules,
        coverUrl: c.cover_url,
        ownerId: c.owner_id,
        membersCount,
        postsCount,
        myRole: null,
        isMember: false,
        createdAt: c.created_at,
      },
    });
    res.json({ joined });
  });

  app.post('/api/communities/:id/invite', requireAuth, (req: AuthRequest, res) => {
    const c = db.prepare(`SELECT id, name FROM communities WHERE id = ?`).get(req.params.id) as
      | { id: string; name: string }
      | undefined;
    if (!c) {
      res.status(404).json({ error: 'Community not found.' });
      return;
    }
    const username = String(req.body?.username || '').trim().replace(/^@/, '');
    const target = db
      .prepare(`SELECT user_id, display_name FROM profiles WHERE lower(username) = lower(?)`)
      .get(username) as { user_id: string; display_name: string } | undefined;
    if (!target) {
      res.status(404).json({ error: `User @${username} not found.` });
      return;
    }
    const inviter = db.prepare(`SELECT display_name FROM profiles WHERE user_id = ?`).get(req.user!.id) as
      | { display_name: string }
      | undefined;
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO community_invites (id, community_id, inviter_id, invitee_id, status, created_at)
      VALUES (?, ?, ?, ?, 'pending', ?)
    `).run(`cinv_${crypto.randomUUID()}`, c.id, req.user!.id, target.user_id, now);

    createNotification(
      target.user_id,
      req.user!.id,
      'community_invite',
      'community',
      c.id,
      `${inviter?.display_name || 'A member'} invited you to join ${c.name}.`,
    );
    res.json({ invited: true, username });
  });

  app.post('/api/communities/:id/moderators', requireAuth, (req: AuthRequest, res) => {
    const c = db.prepare(`SELECT id, owner_id FROM communities WHERE id = ?`).get(req.params.id) as
      | { id: string; owner_id: string }
      | undefined;
    if (!c) {
      res.status(404).json({ error: 'Community not found.' });
      return;
    }
    if (c.owner_id !== req.user!.id && req.user!.role !== 'admin') {
      res.status(403).json({ error: 'Only the community owner can appoint or remove moderators.' });
      return;
    }
    const targetUserId = String(req.body?.userId || '');
    const nextRole = req.body?.role === 'moderator' ? 'moderator' : 'member';
    if (targetUserId === c.owner_id) {
      res.status(400).json({ error: 'Cannot change owner role.' });
      return;
    }
    db.prepare(`UPDATE community_members SET role = ? WHERE community_id = ? AND user_id = ?`).run(
      nextRole,
      c.id,
      targetUserId,
    );
    res.json({ ok: true, role: nextRole });
  });

  // ---------------------------------------------------------------------------
  // GLOBAL SEARCH & EXPLORE
  // ---------------------------------------------------------------------------
  app.get('/api/explore', requireAuth, (req: AuthRequest, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const viewerId = req.user?.id;

    const trendingTags = getTrendingTags(q, 10);

    const userRows = db
      .prepare(`
        SELECT u.id FROM users u
        JOIN profiles p ON p.user_id = u.id
        WHERE u.status = 'active'
          AND u.id != ?
          AND (? != '' OR u.role != 'admin')
          AND (? = '' OR lower(p.username) LIKE ? OR lower(p.display_name) LIKE ? OR lower(p.bio) LIKE ?)
        ORDER BY (SELECT COUNT(*) FROM follows WHERE following_id = u.id) DESC
        LIMIT 12
      `)
      .all(viewerId || '', q, q, `%${q}%`, `%${q}%`, `%${q}%`) as { id: string }[];
    const users = userRows
      .filter((r) => !isBlockedBetween(viewerId, r.id))
      .map((r) => formatPublicUser(r.id, viewerId))
      .filter(Boolean);

    const postRows = db
      .prepare(`
        SELECT p.*, pr.username as author_username, pr.display_name as author_display_name, pr.avatar_url as author_avatar_url,
               c.name as community_name, c.slug as community_slug
        FROM posts p
        JOIN users u ON u.id = p.author_id
        JOIN profiles pr ON pr.user_id = p.author_id
        LEFT JOIN communities c ON c.id = p.community_id
        WHERE p.status = 'published' AND u.status = 'active'
          AND (? = '' OR lower(p.content) LIKE ? OR lower(p.hashtags_json) LIKE ? OR lower(pr.username) LIKE ?)
        ORDER BY p.created_at DESC LIMIT 20
      `)
      .all(q, `%${q}%`, `%${q}%`, `%${q}%`) as any[];

    const videoRows = db
      .prepare(`
        SELECT v.*, pr.username as author_username, pr.display_name as author_display_name, pr.avatar_url as author_avatar_url,
               (SELECT COUNT(*) FROM likes WHERE target_type = 'video' AND target_id = v.id) as likes_count
        FROM videos v
        JOIN users u ON u.id = v.author_id
        JOIN profiles pr ON pr.user_id = v.author_id
        WHERE v.status = 'published' AND u.status = 'active'
          AND (? = '' OR lower(v.title) LIKE ? OR lower(v.description) LIKE ? OR lower(v.hashtags_json) LIKE ?)
        ORDER BY likes_count DESC, v.created_at DESC LIMIT 8
      `)
      .all(q, `%${q}%`, `%${q}%`, `%${q}%`) as any[];

    const communityRows = db
      .prepare(`
        SELECT c.*, (SELECT COUNT(*) FROM community_members WHERE community_id = c.id) as members_count
        FROM communities c
        WHERE c.status = 'active'
          AND (? = '' OR lower(c.name) LIKE ? OR lower(c.description) LIKE ?)
        ORDER BY members_count DESC LIMIT 8
      `)
      .all(q, `%${q}%`, `%${q}%`) as any[];

    res.json({
      trendingTags,
      users,
      posts: hydratePosts(postRows, viewerId),
      videos: videoRows.map((v) => ({
        id: v.id,
        authorId: v.author_id,
        authorUsername: v.author_username,
        authorDisplayName: v.author_display_name,
        authorAvatarUrl: v.author_avatar_url,
        title: v.title,
        description: v.description,
        videoUrl: v.video_url,
        hashtags: JSON.parse(v.hashtags_json || '[]'),
        likesCount: v.likes_count,
        createdAt: v.created_at,
      })),
      communities: communityRows.map((c) => ({
        id: c.id,
        name: c.name,
        slug: c.slug,
        description: c.description,
        coverUrl: c.cover_url,
        membersCount: c.members_count,
      })),
    });
  });

  // ---------------------------------------------------------------------------
  // SAFETY & REPORTS
  // ---------------------------------------------------------------------------
  app.post('/api/reports', requireAuth, (req: AuthRequest, res) => {
    const targetType = String(req.body?.targetType || '');
    const targetId = String(req.body?.targetId || '').trim();
    const reason = String(req.body?.reason || '').trim();

    if (!['user', 'post', 'video', 'comment', 'community'].includes(targetType)) {
      res.status(400).json({ error: 'Invalid report target type.' });
      return;
    }
    if (!targetId || reason.length < 3 || reason.length > 500) {
      res.status(400).json({ error: 'Please describe the reason (3–500 characters).' });
      return;
    }

    const id = `rep_${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO reports (id, reporter_id, target_type, target_id, reason, status, created_at)
      VALUES (?, ?, ?, ?, ?, 'open', ?)
    `).run(id, req.user!.id, targetType, targetId, reason, now);

    res.status(201).json({ reportId: id, message: 'Report submitted to the ConnectMe safety team.' });
  });

  // ---------------------------------------------------------------------------
  // ADMIN DASHBOARD (STRICTLY ADMIN-ONLY)
  // ---------------------------------------------------------------------------
  app.get('/api/admin/overview', requireAdmin, (_req: AuthRequest, res) => {
    const stats = {
      totalUsers: (db.prepare(`SELECT COUNT(*) as c FROM users`).get() as { c: number }).c,
      totalPosts: (db.prepare(`SELECT COUNT(*) as c FROM posts`).get() as { c: number }).c,
      totalVideos: (db.prepare(`SELECT COUNT(*) as c FROM videos`).get() as { c: number }).c,
      totalCommunities: (db.prepare(`SELECT COUNT(*) as c FROM communities`).get() as { c: number }).c,
      openReports: (db.prepare(`SELECT COUNT(*) as c FROM reports WHERE status = 'open'`).get() as { c: number }).c,
      totalMessages: (db.prepare(`SELECT COUNT(*) as c FROM messages`).get() as { c: number }).c,
    };

    const users = db
      .prepare(`
        SELECT u.id, u.email, u.phone, u.role, u.status, u.email_verified, u.created_at,
               p.username, p.display_name, p.avatar_url
        FROM users u JOIN profiles p ON p.user_id = u.id
        ORDER BY u.created_at DESC
      `)
      .all() as any[];

    const posts = db
      .prepare(`
        SELECT p.id, p.author_id, p.content, p.media_type, p.status, p.created_at,
               pr.username as author_username, pr.display_name as author_display_name
        FROM posts p JOIN profiles pr ON pr.user_id = p.author_id
        ORDER BY p.created_at DESC LIMIT 50
      `)
      .all() as any[];

    const videos = db
      .prepare(`
        SELECT v.id, v.author_id, v.title, v.status, v.created_at,
               pr.username as author_username, pr.display_name as author_display_name
        FROM videos v JOIN profiles pr ON pr.user_id = v.author_id
        ORDER BY v.created_at DESC LIMIT 50
      `)
      .all() as any[];

    const communities = db
      .prepare(`
        SELECT c.id, c.name, c.slug, c.status, c.created_at,
               pr.username as owner_username,
               (SELECT COUNT(*) FROM community_members WHERE community_id = c.id) as members_count
        FROM communities c JOIN profiles pr ON pr.user_id = c.owner_id
        ORDER BY c.created_at DESC
      `)
      .all() as any[];

    const reports = db
      .prepare(`
        SELECT r.*, pr.username as reporter_username, pr.display_name as reporter_display_name
        FROM reports r JOIN profiles pr ON pr.user_id = r.reporter_id
        ORDER BY CASE r.status WHEN 'open' THEN 0 ELSE 1 END, r.created_at DESC
      `)
      .all() as any[];

    const moderationActions = db
      .prepare(`
        SELECT m.*, pr.username as admin_username
        FROM moderation_actions m JOIN profiles pr ON pr.user_id = m.admin_id
        ORDER BY m.created_at DESC LIMIT 40
      `)
      .all() as any[];

    res.json({ stats, users, posts, videos, communities, reports, moderationActions });
  });

  function logModAction(adminId: string, targetType: string, targetId: string, action: string, notes = '') {
    db.prepare(`
      INSERT INTO moderation_actions (id, admin_id, target_type, target_id, action, notes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(`mod_${crypto.randomUUID()}`, adminId, targetType, targetId, action, notes, new Date().toISOString());
  }

  app.patch('/api/admin/users/:id/status', requireAdmin, (req: AuthRequest, res) => {
    const status = String(req.body?.status || '');
    if (!['active', 'suspended', 'banned'].includes(status)) {
      res.status(400).json({ error: 'Invalid status.' });
      return;
    }
    if (req.params.id === req.user!.id) {
      res.status(400).json({ error: 'Cannot alter your own admin account status.' });
      return;
    }
    db.prepare(`UPDATE users SET status = ? WHERE id = ?`).run(status, req.params.id);
    logModAction(req.user!.id, 'user', req.params.id, `set_user_${status}`);
    res.json({ ok: true, status });
  });

  app.patch('/api/admin/posts/:id/status', requireAdmin, (req: AuthRequest, res) => {
    const status = String(req.body?.status || '');
    if (!['published', 'hidden', 'removed'].includes(status)) {
      res.status(400).json({ error: 'Invalid post status.' });
      return;
    }
    db.prepare(`UPDATE posts SET status = ? WHERE id = ?`).run(status, req.params.id);
    logModAction(req.user!.id, 'post', req.params.id, `set_post_${status}`);
    res.json({ ok: true, status });
  });

  app.patch('/api/admin/videos/:id/status', requireAdmin, (req: AuthRequest, res) => {
    const status = String(req.body?.status || '');
    if (!['published', 'removed'].includes(status)) {
      res.status(400).json({ error: 'Invalid video status.' });
      return;
    }
    db.prepare(`UPDATE videos SET status = ? WHERE id = ?`).run(status, req.params.id);
    logModAction(req.user!.id, 'video', req.params.id, `set_video_${status}`);
    res.json({ ok: true, status });
  });

  app.patch('/api/admin/communities/:id/status', requireAdmin, (req: AuthRequest, res) => {
    const status = String(req.body?.status || '');
    if (!['active', 'archived'].includes(status)) {
      res.status(400).json({ error: 'Invalid community status.' });
      return;
    }
    db.prepare(`UPDATE communities SET status = ? WHERE id = ?`).run(status, req.params.id);
    logModAction(req.user!.id, 'community', req.params.id, `set_community_${status}`);
    res.json({ ok: true, status });
  });

  app.patch('/api/admin/reports/:id', requireAdmin, (req: AuthRequest, res) => {
    const status = String(req.body?.status || '');
    const notes = String(req.body?.notes || '').slice(0, 500);
    if (!['resolved', 'dismissed'].includes(status)) {
      res.status(400).json({ error: 'Invalid report resolution status.' });
      return;
    }
    db.prepare(`UPDATE reports SET status = ?, resolved_at = ? WHERE id = ?`).run(
      status,
      new Date().toISOString(),
      req.params.id,
    );
    logModAction(req.user!.id, 'report', req.params.id, `report_${status}`, notes);
    res.json({ ok: true, status });
  });

  // ---------------------------------------------------------------------------
  // VITE / STATIC SERVING + WEBSOCKET SERVER ON PORT 3000
  // ---------------------------------------------------------------------------
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws, req) => {
    let userId: string | null = null;
    try {
      const url = new URL(req.url || '/ws', `http://${req.headers.host || 'localhost'}`);
      let token = url.searchParams.get('token');
      if (!token && req.headers.cookie) {
        for (const part of req.headers.cookie.split(';')) {
          const idx = part.indexOf('=');
          if (idx > 0 && part.slice(0, idx).trim() === 'cm_session') {
            token = decodeURIComponent(part.slice(idx + 1).trim());
            break;
          }
        }
      }
      const payload = verifySessionToken(token);
      if (payload) {
        userId = payload.uid;
        if (!onlineSockets.has(userId)) onlineSockets.set(userId, new Set());
        onlineSockets.get(userId)!.add(ws);
        broadcastPresence(userId, true);
      }
    } catch {
      // ignore invalid URL
    }

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg?.event === 'auth' && typeof msg.token === 'string') {
          const payload = verifySessionToken(msg.token);
          if (payload) {
            userId = payload.uid;
            if (!onlineSockets.has(userId)) onlineSockets.set(userId, new Set());
            onlineSockets.get(userId)!.add(ws);
            broadcastPresence(userId, true);
          }
        } else if (msg?.event === 'typing' && userId && msg.recipientId) {
          sendWsToUser(String(msg.recipientId), 'typing', {
            conversationId: msg.conversationId,
            userId,
          });
        }
      } catch {
        // ignore malformed WS frames
      }
    });

    ws.on('close', () => {
      if (userId) {
        const set = onlineSockets.get(userId);
        if (set) {
          set.delete(ws);
          if (set.size === 0) {
            onlineSockets.delete(userId);
            broadcastPresence(userId, false);
          }
        }
      }
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`ConnectMe server running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
