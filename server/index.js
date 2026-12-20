import 'dotenv/config';
import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { Server as SocketIOServer } from 'socket.io';
import { ensureDataFiles, readJson, updateJson } from './storage.js';
import {
  extractBearerToken,
  hashPassword,
  sanitizeUser,
  signToken,
  verifyAdminPasscode,
  verifyPassword,
  verifyToken,
} from './auth.js';
import { getClientIp, isBanned } from './moderation.js';
import { Matchmaker } from './matchmaker.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DIST_DIR = path.resolve(__dirname, '..', 'dist');

const PORT = Number(process.env.PORT) || 3000;
const CORS_ORIGIN = process.env.CORS_ORIGIN || '*';

const corsOptions = {
  origin:
    CORS_ORIGIN === '*'
      ? true
      : CORS_ORIGIN.split(',')
          .map((s) => s.trim())
          .filter(Boolean),
  credentials: true,
};

function buildIceServers() {
  const iceServers = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ];

  const turnUrl = (process.env.TURN_URL || '').trim();
  const turnUser = (process.env.TURN_USER || '').trim();
  const turnPass = (process.env.TURN_PASS || '').trim();

  if (turnUrl) {
    const urls = turnUrl
      .split(',')
      .map((u) => u.trim())
      .filter(Boolean);
    const server = { urls: urls.length === 1 ? urls[0] : urls };
    if (turnUser) server.username = turnUser;
    if (turnPass) server.credential = turnPass;
    iceServers.push(server);
  }

  return iceServers;
}

function requireUser(req, res, next) {
  const token = extractBearerToken(req);
  const payload = verifyToken(token);
  if (!payload || payload.role !== 'user' || !payload.sub) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  req.userId = payload.sub;
  next();
}

function requireAdmin(req, res, next) {
  const token = extractBearerToken(req);
  const payload = verifyToken(token);
  if (!payload || payload.role !== 'admin') {
    return res.status(401).json({ error: 'Admin passcode session required.' });
  }
  next();
}

async function start() {
  await ensureDataFiles();

  const app = express();
  app.set('trust proxy', 1);
  app.use(cors(corsOptions));
  app.use(express.json({ limit: '1mb' }));

  const server = http.createServer(app);
  const io = new SocketIOServer(server, {
    cors: corsOptions,
    pingTimeout: 20_000,
    pingInterval: 10_000,
    maxHttpBufferSize: 1e6,
  });

  const matchmaker = new Matchmaker(io);
  await matchmaker.init();

  io.on('connection', async (socket) => {
    const ip = getClientIp(socket);
    const ban = await isBanned({ ip });
    if (ban) {
      socket.emit('banned-notice', {
        reason: ban.reason || 'Your IP address has been suspended.',
      });
      socket.disconnect(true);
      return;
    }
    matchmaker.attachSocket(socket);
  });

  // ---------------------------------------------------------------------------
  // Public Health, Config & ICE Server Endpoints
  // ---------------------------------------------------------------------------
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      uptime: Math.round(process.uptime()),
      ...matchmaker.getMetrics(),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/config/public', async (_req, res) => {
    const config = await readJson('config.json');
    res.json({
      config: matchmaker.getPublicConfig(config),
      stats: matchmaker.getMetrics(),
    });
  });

  app.get('/api/ice-servers', (_req, res) => {
    const iceServers = buildIceServers();
    res.json({
      iceServers,
      hasTurn: iceServers.some((s) => {
        const urls = Array.isArray(s.urls) ? s.urls : [s.urls];
        return urls.some((u) => String(u).toLowerCase().startsWith('turn'));
      }),
    });
  });

  // ---------------------------------------------------------------------------
  // User Authentication (Zero-cost scrypt + JSON store)
  // ---------------------------------------------------------------------------
  app.post('/api/auth/register', async (req, res) => {
    const ip = getClientIp(req);
    const ban = await isBanned({ ip });
    if (ban) {
      return res.status(403).json({ error: ban.reason || 'Access suspended.' });
    }

    const rawUsername = String(req.body?.username || '').trim();
    const rawEmail = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const displayName =
      String(req.body?.displayName || rawUsername).trim().slice(0, 28) || 'User';
    const avatarColor = /^#[0-9a-fA-F]{6}$/.test(String(req.body?.avatarColor || ''))
      ? req.body.avatarColor
      : '#6366F1';

    if (rawUsername.length < 3 || rawUsername.length > 24) {
      return res
        .status(400)
        .json({ error: 'Username must be between 3 and 24 characters.' });
    }
    if (!/^[a-zA-Z0-9._-]+$/.test(rawUsername)) {
      return res
        .status(400)
        .json({ error: 'Username can only contain letters, numbers, . _ -' });
    }
    if (rawEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
      return res.status(400).json({ error: 'Please provide a valid email address.' });
    }
    if (password.length < 6) {
      return res
        .status(400)
        .json({ error: 'Password must be at least 6 characters.' });
    }

    let createdUser = null;
    let conflictError = null;

    await updateJson('users.json', (users) => {
      const list = Array.isArray(users) ? users : [];
      const uLower = rawUsername.toLowerCase();
      if (list.some((u) => u.username.toLowerCase() === uLower)) {
        conflictError = 'That username is already taken.';
        return list;
      }
      if (rawEmail && list.some((u) => u.email && u.email.toLowerCase() === rawEmail)) {
        conflictError = 'An account with that email already exists.';
        return list;
      }

      createdUser = {
        id: `usr_${crypto.randomUUID().slice(0, 12)}`,
        username: rawUsername,
        email: rawEmail,
        displayName,
        avatarColor,
        avatarInitial: displayName.slice(0, 1).toUpperCase(),
        passwordHash: hashPassword(password),
        warnings: 0,
        lastIp: ip,
        createdAt: new Date().toISOString(),
      };
      list.push(createdUser);
      return list;
    });

    if (conflictError) {
      return res.status(409).json({ error: conflictError });
    }

    const token = signToken({ role: 'user', sub: createdUser.id });
    res.status(201).json({
      token,
      user: sanitizeUser(createdUser),
    });
  });

  app.post('/api/auth/login', async (req, res) => {
    const ip = getClientIp(req);
    const identifier = String(req.body?.identifier || req.body?.username || req.body?.email || '')
      .trim()
      .toLowerCase();
    const password = String(req.body?.password || '');

    if (!identifier || !password) {
      return res.status(400).json({ error: 'Enter your username/email and password.' });
    }

    const users = await readJson('users.json');
    const found = (Array.isArray(users) ? users : []).find(
      (u) =>
        u.username.toLowerCase() === identifier ||
        (u.email && u.email.toLowerCase() === identifier)
    );

    if (!found || !verifyPassword(password, found.passwordHash)) {
      return res.status(401).json({ error: 'Invalid credentials.' });
    }

    const ban = await isBanned({ ip, userId: found.id });
    if (ban) {
      return res.status(403).json({
        error: ban.reason || 'This account or IP address has been suspended.',
      });
    }

    const token = signToken({ role: 'user', sub: found.id });
    res.json({ token, user: sanitizeUser(found) });
  });

  app.get('/api/auth/me', requireUser, async (req, res) => {
    const users = await readJson('users.json');
    const found = (Array.isArray(users) ? users : []).find((u) => u.id === req.userId);
    if (!found) {
      return res.status(404).json({ error: 'Account not found.' });
    }
    res.json({ user: sanitizeUser(found) });
  });

  // ---------------------------------------------------------------------------
  // User History Endpoints (persisted for logged-in users)
  // ---------------------------------------------------------------------------
  app.get('/api/history', requireUser, async (req, res) => {
    const all = await readJson('history.json');
    const mine = (Array.isArray(all) ? all : []).filter(
      (item) => item.userId === req.userId
    );
    res.json({ history: mine.slice(0, 100) });
  });

  app.delete('/api/history', requireUser, async (req, res) => {
    await updateJson('history.json', (all) => {
      return (Array.isArray(all) ? all : []).filter(
        (item) => item.userId !== req.userId
      );
    });
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // Admin CMS & Moderation Endpoints
  // ---------------------------------------------------------------------------
  app.post('/api/admin/login', (req, res) => {
    const passcode = String(req.body?.passcode || '');
    if (!verifyAdminPasscode(passcode)) {
      return res.status(401).json({ error: 'Incorrect admin passcode.' });
    }
    const token = signToken({ role: 'admin', sub: 'admin' }, 60 * 60 * 12);
    res.json({ ok: true, token });
  });

  app.get('/api/admin/overview', requireAdmin, async (_req, res) => {
    const [config, reports, bans, users, history] = await Promise.all([
      readJson('config.json'),
      readJson('reports.json'),
      readJson('bans.json'),
      readJson('users.json'),
      readJson('history.json'),
    ]);

    res.json({
      metrics: {
        ...matchmaker.getMetrics(),
        totalReports: Array.isArray(reports) ? reports.length : 0,
        pendingReports: Array.isArray(reports)
          ? reports.filter((r) => r.status === 'pending').length
          : 0,
        totalUsers: Array.isArray(users) ? users.length : 0,
        totalBans: Array.isArray(bans) ? bans.length : 0,
        totalSessionsRecorded: Array.isArray(history) ? history.length : 0,
      },
      config,
      reports: Array.isArray(reports) ? reports.slice(0, 150) : [],
      bans: Array.isArray(bans) ? bans : [],
    });
  });

  app.put('/api/admin/config', requireAdmin, async (req, res) => {
    const body = req.body || {};

    const updated = await updateJson('config.json', (current) => {
      const accentColor = /^#[0-9a-fA-F]{6}$/.test(String(body.accentColor || ''))
        ? body.accentColor
        : current.accentColor;
      const accentSecondary = /^#[0-9a-fA-F]{6}$/.test(
        String(body.accentSecondary || '')
      )
        ? body.accentSecondary
        : current.accentSecondary;

      const themePreset = ['midnight', 'oled', 'slate'].includes(body.themePreset)
        ? body.themePreset
        : current.themePreset;

      const bannedWords = Array.isArray(body.bannedWords)
        ? body.bannedWords
            .map((w) => String(w || '').trim().toLowerCase())
            .filter(Boolean)
            .slice(0, 200)
        : current.bannedWords;

      const defaultTags = Array.isArray(body.defaultTags)
        ? body.defaultTags
            .map((t) => String(t || '').trim().slice(0, 24))
            .filter(Boolean)
            .slice(0, 20)
        : current.defaultTags;

      return {
        ...current,
        appName:
          String(body.appName ?? current.appName).trim().slice(0, 32) || 'Duetto',
        tagline:
          String(body.tagline ?? current.tagline).trim().slice(0, 120) ||
          current.tagline,
        accentColor,
        accentSecondary,
        themePreset,
        maintenanceMode: Boolean(body.maintenanceMode ?? current.maintenanceMode),
        maintenanceMessage:
          String(body.maintenanceMessage ?? current.maintenanceMessage)
            .trim()
            .slice(0, 240) || current.maintenanceMessage,
        queueFallbackSeconds: Math.max(
          2,
          Math.min(60, Number(body.queueFallbackSeconds) || current.queueFallbackSeconds)
        ),
        maxMessagesPer10s: Math.max(
          2,
          Math.min(60, Number(body.maxMessagesPer10s) || current.maxMessagesPer10s)
        ),
        maxMessageLength: Math.max(
          50,
          Math.min(2000, Number(body.maxMessageLength) || current.maxMessageLength)
        ),
        bannedWords,
        defaultTags,
        featureFlags: {
          ...current.featureFlags,
          ...(body.featureFlags && typeof body.featureFlags === 'object'
            ? {
                videoModeEnabled: Boolean(
                  body.featureFlags.videoModeEnabled ??
                    current.featureFlags.videoModeEnabled
                ),
                audioModeEnabled: Boolean(
                  body.featureFlags.audioModeEnabled ??
                    current.featureFlags.audioModeEnabled
                ),
                guestModeEnabled: Boolean(
                  body.featureFlags.guestModeEnabled ??
                    current.featureFlags.guestModeEnabled
                ),
                customTagsEnabled: Boolean(
                  body.featureFlags.customTagsEnabled ??
                    current.featureFlags.customTagsEnabled
                ),
                chatEnabled: Boolean(
                  body.featureFlags.chatEnabled ?? current.featureFlags.chatEnabled
                ),
                proGatingEnabled: Boolean(
                  body.featureFlags.proGatingEnabled ??
                    current.featureFlags.proGatingEnabled
                ),
                proTagFiltering: Boolean(
                  body.featureFlags.proTagFiltering ??
                    current.featureFlags.proTagFiltering
                ),
                proAdFreeBadge: Boolean(
                  body.featureFlags.proAdFreeBadge ??
                    current.featureFlags.proAdFreeBadge
                ),
              }
            : {}),
        },
      };
    });

    matchmaker.setConfig(updated);
    res.json({ ok: true, config: updated });
  });

  app.post('/api/admin/reports/:id/action', requireAdmin, async (req, res) => {
    const reportId = req.params.id;
    const action = String(req.body?.action || '').trim();
    const note = String(req.body?.note || '').trim().slice(0, 200);

    if (!['dismiss', 'warn', 'ban-ip', 'ban-user'].includes(action)) {
      return res.status(400).json({ error: 'Invalid moderation action.' });
    }

    let targetReport = null;
    await updateJson('reports.json', (list) => {
      const reports = Array.isArray(list) ? list : [];
      const found = reports.find((r) => r.id === reportId);
      if (found) {
        found.status = action === 'dismiss' ? 'dismissed' : 'resolved';
        found.actionTaken = action;
        found.actionNote = note;
        found.resolvedAt = new Date().toISOString();
        targetReport = found;
      }
      return reports;
    });

    if (!targetReport) {
      return res.status(404).json({ error: 'Report not found.' });
    }

    if (action === 'warn') {
      if (targetReport.reported?.userId) {
        await updateJson('users.json', (users) => {
          const list = Array.isArray(users) ? users : [];
          const u = list.find((item) => item.id === targetReport.reported.userId);
          if (u) u.warnings = (u.warnings || 0) + 1;
          return list;
        });
      }
      matchmaker.warnUser({
        userId: targetReport.reported?.userId,
        ip: targetReport.reported?.ip,
      });
    }

    if (action === 'ban-ip' || action === 'ban-user') {
      const type =
        action === 'ban-user' && targetReport.reported?.userId
          ? 'userId'
          : action === 'ban-user' && targetReport.reported?.guestId
          ? 'guestId'
          : 'ip';
      const value =
        type === 'userId'
          ? targetReport.reported.userId
          : type === 'guestId'
          ? targetReport.reported.guestId
          : targetReport.reported?.ip;

      if (!value || value === 'unknown') {
        return res
          .status(400)
          .json({ error: 'No valid IP or user identifier found on this report.' });
      }

      const banRecord = {
        id: `ban_${crypto.randomUUID().slice(0, 10)}`,
        type,
        value,
        reason: note || `Banned due to report (${targetReport.reason})`,
        reportId: targetReport.id,
        createdAt: new Date().toISOString(),
        active: true,
      };

      await updateJson('bans.json', (list) => {
        const next = Array.isArray(list) ? list : [];
        if (!next.some((b) => b.type === type && b.value === value)) {
          next.unshift(banRecord);
        }
        return next;
      });

      matchmaker.disconnectBanned(banRecord);
    }

    res.json({ ok: true, report: targetReport });
  });

  app.post('/api/admin/bans', requireAdmin, async (req, res) => {
    const type = ['ip', 'userId', 'guestId'].includes(req.body?.type)
      ? req.body.type
      : 'ip';
    const value = String(req.body?.value || '').trim();
    const reason = String(req.body?.reason || 'Suspended by admin').trim().slice(0, 200);

    if (!value) {
      return res.status(400).json({ error: 'Provide an IP or user ID to ban.' });
    }

    const banRecord = {
      id: `ban_${crypto.randomUUID().slice(0, 10)}`,
      type,
      value,
      reason,
      createdAt: new Date().toISOString(),
      active: true,
    };

    await updateJson('bans.json', (list) => {
      const next = Array.isArray(list) ? list : [];
      if (!next.some((b) => b.type === type && b.value === value)) {
        next.unshift(banRecord);
      }
      return next;
    });

    matchmaker.disconnectBanned(banRecord);
    res.status(201).json({ ok: true, ban: banRecord });
  });

  app.delete('/api/admin/bans/:id', requireAdmin, async (req, res) => {
    const banId = req.params.id;
    await updateJson('bans.json', (list) => {
      return (Array.isArray(list) ? list : []).filter((b) => b.id !== banId);
    });
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // Serve Built Frontend SPA (supports / and /admin routes cleanly)
  // ---------------------------------------------------------------------------
  if (fs.existsSync(DIST_DIR)) {
    app.use(express.static(DIST_DIR));
    app.get(/^(?!\/api\/|\/socket\.io\/).*/, (_req, res) => {
      res.sendFile(path.join(DIST_DIR, 'index.html'));
    });
  } else {
    app.get('/', (_req, res) => {
      res
        .status(200)
        .send(
          '<h1>Duetto Signaling Server Running</h1><p>Run <code>npm run build</code> to build the frontend, or <code>npm run dev</code> for development.</p>'
        );
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[Duetto] Server listening on http://localhost:${PORT}`);
    console.log(`[Duetto] Admin panel available at http://localhost:${PORT}/admin`);
  });

  const shutdown = () => {
    matchmaker.stop();
    io.close();
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start().catch((err) => {
  console.error('[Duetto] Fatal startup error:', err);
  process.exit(1);
});
