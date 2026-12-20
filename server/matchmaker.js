import crypto from 'node:crypto';
import { readJson, updateJson } from './storage.js';
import {
  checkMessageRateLimit,
  clearRateLimit,
  filterProfanity,
  getClientIp,
  isBanned,
} from './moderation.js';

function normalizeTags(tags) {
  if (!Array.isArray(tags)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of tags) {
    const cleaned = String(raw || '')
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, 24);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= 8) break;
  }
  return out;
}

function getSharedTags(tagsA, tagsB) {
  const mapB = new Map(tagsB.map((t) => [t.toLowerCase(), t]));
  const shared = [];
  for (const t of tagsA) {
    if (mapB.has(t.toLowerCase())) {
      shared.push(t);
    }
  }
  return shared;
}

export class Matchmaker {
  constructor(io) {
    this.io = io;
    // Live connected socket metadata: socketId -> profile + ip
    this.clients = new Map();
    // FIFO waiting queue: [{ socketId, mode, tags, joinedAt, fallbackNotified }]
    this.queue = [];
    // Active 1-on-1 rooms: roomId -> room object
    this.rooms = new Map();
    // Reverse lookup: socketId -> roomId
    this.socketToRoom = new Map();
    // Cached config snapshot kept in sync with disk
    this.cachedConfig = null;
    this.sweepTimer = null;
    this.statsTimer = null;
  }

  async init() {
    this.cachedConfig = await readJson('config.json');
    // Periodic fallback sweep ensures waiting users match as soon as fallback timeout elapses.
    this.sweepTimer = setInterval(() => {
      this.sweepQueue();
    }, 1000);
    // Gentle heartbeat for online stats consistency
    this.statsTimer = setInterval(() => {
      this.broadcastStats();
    }, 15_000);
  }

  stop() {
    if (this.sweepTimer) clearInterval(this.sweepTimer);
    if (this.statsTimer) clearInterval(this.statsTimer);
  }

  setConfig(config) {
    this.cachedConfig = config;
    this.io.emit('config-updated', this.getPublicConfig(config));
    this.sweepQueue();
  }

  getPublicConfig(config = this.cachedConfig) {
    if (!config) return null;
    return {
      appName: config.appName,
      tagline: config.tagline,
      accentColor: config.accentColor,
      accentSecondary: config.accentSecondary,
      themePreset: config.themePreset,
      maintenanceMode: Boolean(config.maintenanceMode),
      maintenanceMessage: config.maintenanceMessage,
      queueFallbackSeconds: Number(config.queueFallbackSeconds) || 6,
      maxMessagesPer10s: Number(config.maxMessagesPer10s) || 12,
      maxMessageLength: Number(config.maxMessageLength) || 500,
      defaultTags: Array.isArray(config.defaultTags) ? config.defaultTags : [],
      featureFlags: config.featureFlags || {},
    };
  }

  getMetrics() {
    // Prune any dead socket IDs lazily
    for (const socketId of Array.from(this.clients.keys())) {
      if (!this.io.sockets.sockets.has(socketId)) {
        this.clients.delete(socketId);
      }
    }
    this.queue = this.queue.filter((entry) => this.io.sockets.sockets.has(entry.socketId));
    return {
      onlineUsers: this.clients.size,
      activeRooms: this.rooms.size,
      inQueue: this.queue.length,
    };
  }

  broadcastStats() {
    const metrics = this.getMetrics();
    this.io.emit('online-stats', metrics);
  }

  attachSocket(socket) {
    const ip = getClientIp(socket);
    this.clients.set(socket.id, {
      socketId: socket.id,
      ip,
      userId: null,
      guestId: null,
      displayName: 'Stranger',
      avatarColor: '#6366F1',
      avatarInitial: 'S',
      isGuest: true,
      connectedAt: Date.now(),
    });

    // Send immediate real stats and live public config
    socket.emit('online-stats', this.getMetrics());
    if (this.cachedConfig) {
      socket.emit('config-updated', this.getPublicConfig(this.cachedConfig));
    }
    this.broadcastStats();

    socket.on('register-profile', (profile = {}, ack) => {
      const current = this.clients.get(socket.id);
      if (!current) return;
      const displayName =
        String(profile.displayName || '').trim().slice(0, 28) || 'Stranger';
      const avatarColor = /^#[0-9a-fA-F]{6}$/.test(String(profile.avatarColor || ''))
        ? profile.avatarColor
        : '#6366F1';
      const avatarInitial =
        String(profile.avatarInitial || displayName)
          .trim()
          .slice(0, 1)
          .toUpperCase() || 'S';

      current.userId = profile.userId ? String(profile.userId) : null;
      current.guestId = profile.guestId ? String(profile.guestId) : null;
      current.displayName = displayName;
      current.avatarColor = avatarColor;
      current.avatarInitial = avatarInitial;
      current.isGuest = !current.userId;

      if (typeof ack === 'function') ack({ ok: true });
    });

    socket.on('join-queue', async (payload = {}, ack) => {
      try {
        const result = await this.handleJoinQueue(socket, payload);
        if (typeof ack === 'function') ack(result);
      } catch (err) {
        if (typeof ack === 'function') {
          ack({ ok: false, error: err?.message || 'Could not enter queue' });
        }
      }
    });

    socket.on('cancel-search', (ack) => {
      this.removeFromQueue(socket.id);
      this.broadcastStats();
      if (typeof ack === 'function') ack({ ok: true });
    });

    socket.on('leave-call', async (payload = {}, ack) => {
      const reason = payload?.reason === 'next' ? 'next' : 'left';
      await this.leaveRoom(socket.id, { reason });
      this.removeFromQueue(socket.id);
      this.broadcastStats();
      if (typeof ack === 'function') ack({ ok: true });
    });

    // Strict peer-to-peer WebRTC signaling relays (verified against active room)
    socket.on('webrtc-offer', (payload = {}) => {
      this.relayToPartner(socket, payload.roomId, 'webrtc-offer', {
        roomId: payload.roomId,
        sdp: payload.sdp,
        isIceRestart: Boolean(payload.isIceRestart),
      });
    });

    socket.on('webrtc-answer', (payload = {}) => {
      this.relayToPartner(socket, payload.roomId, 'webrtc-answer', {
        roomId: payload.roomId,
        sdp: payload.sdp,
      });
    });

    socket.on('webrtc-ice-candidate', (payload = {}) => {
      this.relayToPartner(socket, payload.roomId, 'webrtc-ice-candidate', {
        roomId: payload.roomId,
        candidate: payload.candidate,
      });
    });

    socket.on('webrtc-ice-restart', (payload = {}) => {
      this.relayToPartner(socket, payload.roomId, 'webrtc-ice-restart', {
        roomId: payload.roomId,
      });
    });

    socket.on('switch-to-audio', (payload = {}) => {
      const room = this.getVerifiedRoom(socket.id, payload.roomId);
      if (!room) return;
      room.mode = 'audio';
      this.relayToPartner(socket, payload.roomId, 'partner-switched-audio', {
        roomId: room.id,
      });
    });

    socket.on('typing-start', (payload = {}) => {
      this.relayToPartner(socket, payload.roomId, 'partner-typing', {
        roomId: payload.roomId,
        isTyping: true,
      });
    });

    socket.on('typing-stop', (payload = {}) => {
      this.relayToPartner(socket, payload.roomId, 'partner-typing', {
        roomId: payload.roomId,
        isTyping: false,
      });
    });

    socket.on('chat-message', (payload = {}, ack) => {
      this.handleChatMessage(socket, payload, ack);
    });

    socket.on('report-user', async (payload = {}, ack) => {
      try {
        const result = await this.handleReportUser(socket, payload);
        if (typeof ack === 'function') ack(result);
      } catch (err) {
        if (typeof ack === 'function') {
          ack({ ok: false, error: err?.message || 'Failed to submit report' });
        }
      }
    });

    socket.on('disconnect', async () => {
      this.removeFromQueue(socket.id);
      await this.leaveRoom(socket.id, { reason: 'disconnected' });
      this.clients.delete(socket.id);
      clearRateLimit(socket.id);
      this.broadcastStats();
    });
  }

  async handleJoinQueue(socket, payload = {}) {
    const config = this.cachedConfig || (await readJson('config.json'));
    const profile = this.clients.get(socket.id);
    if (!profile) return { ok: false, error: 'Session not ready.' };

    // Update profile metadata inline so rapid guest entry/edits are always fresh
    if (payload.profile) {
      const p = payload.profile;
      profile.userId = p.userId ? String(p.userId) : profile.userId;
      profile.guestId = p.guestId ? String(p.guestId) : profile.guestId;
      profile.displayName =
        String(p.displayName || profile.displayName).trim().slice(0, 28) || 'Stranger';
      if (/^#[0-9a-fA-F]{6}$/.test(String(p.avatarColor || ''))) {
        profile.avatarColor = p.avatarColor;
      }
      profile.avatarInitial =
        String(p.avatarInitial || profile.displayName).trim().slice(0, 1).toUpperCase() ||
        'S';
      profile.isGuest = !profile.userId;
    }

    // Enforce live bans before matching
    const activeBan = await isBanned({
      ip: profile.ip,
      userId: profile.userId,
      guestId: profile.guestId,
    });
    if (activeBan) {
      socket.emit('banned-notice', {
        reason: activeBan.reason || 'Your access has been suspended by moderation.',
      });
      return {
        ok: false,
        code: 'BANNED',
        error: activeBan.reason || 'Your access has been suspended.',
      };
    }

    // Maintenance mode check
    if (config.maintenanceMode) {
      return {
        ok: false,
        code: 'MAINTENANCE',
        error:
          config.maintenanceMessage ||
          'Matching is temporarily paused for maintenance.',
      };
    }

    const mode = payload.mode === 'audio' ? 'audio' : 'video';
    if (mode === 'video' && config.featureFlags?.videoModeEnabled === false) {
      return { ok: false, error: 'Video mode is currently disabled by admin.' };
    }
    if (mode === 'audio' && config.featureFlags?.audioModeEnabled === false) {
      return { ok: false, error: 'Audio mode is currently disabled by admin.' };
    }

    const tags = normalizeTags(payload.tags);

    // Atomic cleanup: ensure socket isn't already in an active room or duplicated in queue
    if (this.socketToRoom.has(socket.id)) {
      await this.leaveRoom(socket.id, { reason: 'next' });
    }
    this.removeFromQueue(socket.id);

    // Add once and run synchronous atomic matchmaker
    const entry = {
      socketId: socket.id,
      mode,
      tags,
      joinedAt: Date.now(),
      fallbackNotified: false,
    };
    this.queue.push(entry);
    socket.emit('queue-joined', {
      mode,
      tags,
      fallbackSeconds: Math.max(2, Number(config.queueFallbackSeconds) || 6),
    });

    this.sweepQueue();
    this.broadcastStats();
    return { ok: true, mode, tags };
  }

  removeFromQueue(socketId) {
    this.queue = this.queue.filter((item) => item.socketId !== socketId);
  }

  sweepQueue() {
    const config = this.cachedConfig || {};
    const fallbackMs = Math.max(2, Number(config.queueFallbackSeconds) || 6) * 1000;
    const now = Date.now();

    // Remove dead sockets first
    this.queue = this.queue.filter(
      (entry) =>
        this.io.sockets.sockets.has(entry.socketId) &&
        !this.socketToRoom.has(entry.socketId)
    );

    // Notify any entry whose wait crossed fallback timeout
    for (const entry of this.queue) {
      if (!entry.fallbackNotified && now - entry.joinedAt >= fallbackMs) {
        entry.fallbackNotified = true;
        const sock = this.io.sockets.sockets.get(entry.socketId);
        if (sock) {
          sock.emit('queue-fallback', {
            message: 'Broadening search to any available peer...',
          });
        }
      }
    }

    // Attempt synchronous atomic pairing
    let matched = true;
    while (matched && this.queue.length >= 2) {
      matched = false;

      // Pass 1: Prioritize shared topic tags (same mode)
      for (let i = 0; i < this.queue.length; i++) {
        const a = this.queue[i];
        let bestIdx = -1;
        let bestShared = 0;
        for (let j = i + 1; j < this.queue.length; j++) {
          const b = this.queue[j];
          if (a.socketId === b.socketId || a.mode !== b.mode) continue;
          const sharedCount = getSharedTags(a.tags, b.tags).length;
          if (sharedCount > bestShared) {
            bestShared = sharedCount;
            bestIdx = j;
          }
        }
        if (bestIdx !== -1) {
          const b = this.queue[bestIdx];
          // Remove higher index first so index i remains valid
          this.queue.splice(bestIdx, 1);
          this.queue.splice(i, 1);
          this.createRoom(a, b);
          matched = true;
          break;
        }
      }

      if (matched) continue;

      // Pass 2: Fallback random match when either peer has waited >= fallbackMs (or both have no tags)
      for (let i = 0; i < this.queue.length; i++) {
        const a = this.queue[i];
        const aReady = a.tags.length === 0 || now - a.joinedAt >= fallbackMs;
        for (let j = i + 1; j < this.queue.length; j++) {
          const b = this.queue[j];
          if (a.socketId === b.socketId || a.mode !== b.mode) continue;
          const bReady = b.tags.length === 0 || now - b.joinedAt >= fallbackMs;
          if (aReady || bReady) {
            this.queue.splice(j, 1);
            this.queue.splice(i, 1);
            this.createRoom(a, b);
            matched = true;
            break;
          }
        }
        if (matched) break;
      }
    }
  }

  createRoom(entryA, entryB) {
    const sockA = this.io.sockets.sockets.get(entryA.socketId);
    const sockB = this.io.sockets.sockets.get(entryB.socketId);
    if (!sockA || !sockB) {
      if (sockA) this.queue.unshift(entryA);
      if (sockB) this.queue.unshift(entryB);
      return;
    }

    const profA = this.clients.get(entryA.socketId);
    const profB = this.clients.get(entryB.socketId);
    if (!profA || !profB) return;

    const roomId = `room_${crypto.randomUUID().slice(0, 12)}`;
    const sharedTags = getSharedTags(entryA.tags, entryB.tags);

    const room = {
      id: roomId,
      mode: entryA.mode,
      sharedTags,
      startedAt: Date.now(),
      peers: [
        {
          socketId: sockA.id,
          userId: profA.userId,
          guestId: profA.guestId,
          displayName: profA.displayName,
          avatarColor: profA.avatarColor,
          avatarInitial: profA.avatarInitial,
          ip: profA.ip,
          tags: entryA.tags,
        },
        {
          socketId: sockB.id,
          userId: profB.userId,
          guestId: profB.guestId,
          displayName: profB.displayName,
          avatarColor: profB.avatarColor,
          avatarInitial: profB.avatarInitial,
          ip: profB.ip,
          tags: entryB.tags,
        },
      ],
      transcript: [],
    };

    this.rooms.set(roomId, room);
    this.socketToRoom.set(sockA.id, roomId);
    this.socketToRoom.set(sockB.id, roomId);
    sockA.join(roomId);
    sockB.join(roomId);

    // Deterministic initiator assignment prevents SDP glare.
    sockA.emit('match-found', {
      roomId,
      mode: room.mode,
      sharedTags,
      initiator: true,
      partner: {
        displayName: profB.displayName,
        avatarColor: profB.avatarColor,
        avatarInitial: profB.avatarInitial,
        tags: entryB.tags,
      },
      startedAt: room.startedAt,
    });

    sockB.emit('match-found', {
      roomId,
      mode: room.mode,
      sharedTags,
      initiator: false,
      partner: {
        displayName: profA.displayName,
        avatarColor: profA.avatarColor,
        avatarInitial: profA.avatarInitial,
        tags: entryA.tags,
      },
      startedAt: room.startedAt,
    });

    this.broadcastStats();
  }

  getVerifiedRoom(socketId, requestedRoomId) {
    const actualRoomId = this.socketToRoom.get(socketId);
    if (!actualRoomId) return null;
    if (requestedRoomId && requestedRoomId !== actualRoomId) return null;
    return this.rooms.get(actualRoomId) || null;
  }

  relayToPartner(socket, requestedRoomId, event, data) {
    const room = this.getVerifiedRoom(socket.id, requestedRoomId);
    if (!room) return false;
    const partner = room.peers.find((p) => p.socketId !== socket.id);
    if (!partner) return false;
    const partnerSocket = this.io.sockets.sockets.get(partner.socketId);
    if (!partnerSocket) return false;
    partnerSocket.emit(event, data);
    return true;
  }

  handleChatMessage(socket, payload = {}, ack) {
    const config = this.cachedConfig || {};
    if (config.featureFlags?.chatEnabled === false) {
      if (typeof ack === 'function') {
        ack({ ok: false, error: 'Chat is temporarily disabled.' });
      }
      return;
    }

    const room = this.getVerifiedRoom(socket.id, payload.roomId);
    if (!room) {
      if (typeof ack === 'function') {
        ack({ ok: false, error: 'You are not in an active call.' });
      }
      return;
    }

    const rate = checkMessageRateLimit(socket.id, config.maxMessagesPer10s || 12);
    if (!rate.allowed) {
      if (typeof ack === 'function') {
        ack({
          ok: false,
          error: 'Slow down! You are sending messages too fast.',
        });
      }
      return;
    }

    const maxLen = Math.max(50, Math.min(2000, Number(config.maxMessageLength) || 500));
    const trimmed = String(payload.text || '').trim().slice(0, maxLen);
    if (!trimmed) {
      if (typeof ack === 'function') ack({ ok: false, error: 'Empty message.' });
      return;
    }

    const filtered = filterProfanity(trimmed, config.bannedWords || []);
    const sender = room.peers.find((p) => p.socketId === socket.id);
    const partner = room.peers.find((p) => p.socketId !== socket.id);

    const msg = {
      id: `msg_${crypto.randomUUID().slice(0, 10)}`,
      roomId: room.id,
      senderId: socket.id,
      senderName: sender?.displayName || 'Stranger',
      text: filtered.text,
      flagged: filtered.flagged,
      timestamp: Date.now(),
    };

    // Keep capped transcript for history & moderation context
    room.transcript.push({
      senderSocketId: socket.id,
      senderName: msg.senderName,
      text: msg.text,
      timestamp: msg.timestamp,
    });
    if (room.transcript.length > 100) {
      room.transcript.shift();
    }

    // Echo cleanly to sender & partner
    socket.emit('chat-message', { ...msg, self: true });
    if (partner) {
      const partnerSock = this.io.sockets.sockets.get(partner.socketId);
      if (partnerSock) {
        partnerSock.emit('chat-message', { ...msg, self: false });
        partnerSock.emit('partner-typing', { roomId: room.id, isTyping: false });
      }
    }

    if (typeof ack === 'function') {
      ack({ ok: true, message: msg, filtered: filtered.flagged });
    }
  }

  async handleReportUser(socket, payload = {}) {
    const room = this.getVerifiedRoom(socket.id, payload.roomId);
    const reporter = this.clients.get(socket.id);
    const allowedReasons = [
      'Harassment',
      'Spam',
      'Inappropriate Content',
      'Other',
    ];
    const reason = allowedReasons.includes(payload.reason)
      ? payload.reason
      : 'Other';
    const details = String(payload.details || '').trim().slice(0, 400);

    const reportedPeer = room
      ? room.peers.find((p) => p.socketId !== socket.id)
      : null;

    const recentMessages = room
      ? room.transcript.slice(-12).map((m) => ({
          senderName: m.senderName,
          text: m.text,
          timestamp: m.timestamp,
          isReportedPeer: reportedPeer
            ? m.senderSocketId === reportedPeer.socketId
            : false,
        }))
      : [];

    const report = {
      id: `rpt_${crypto.randomUUID().slice(0, 10)}`,
      roomId: room?.id || payload.roomId || 'unknown',
      reason,
      details,
      messageContext: String(payload.messageContext || '').trim().slice(0, 300),
      recentMessages,
      reporter: {
        userId: reporter?.userId || null,
        guestId: reporter?.guestId || null,
        displayName: reporter?.displayName || 'Stranger',
        ip: reporter?.ip || 'unknown',
      },
      reported: {
        userId: reportedPeer?.userId || null,
        guestId: reportedPeer?.guestId || null,
        displayName: reportedPeer?.displayName || 'Unknown',
        ip: reportedPeer?.ip || 'unknown',
      },
      status: 'pending',
      createdAt: new Date().toISOString(),
      actionTaken: null,
    };

    await updateJson('reports.json', (list) => {
      const next = Array.isArray(list) ? list : [];
      next.unshift(report);
      return next.slice(0, 500);
    });

    if (room) {
      await this.leaveRoom(socket.id, { reason: 'reported' });
    }

    return { ok: true, reportId: report.id };
  }

  async leaveRoom(socketId, { reason = 'left' } = {}) {
    const roomId = this.socketToRoom.get(socketId);
    if (!roomId) return null;

    const room = this.rooms.get(roomId);
    this.socketToRoom.delete(socketId);
    if (!room) return null;

    this.rooms.delete(roomId);

    const endedAt = Date.now();
    const durationSeconds = Math.max(0, Math.round((endedAt - room.startedAt) / 1000));

    // Persist session history for registered users
    await this.persistRoomHistory(room, endedAt, durationSeconds);

    for (const peer of room.peers) {
      this.socketToRoom.delete(peer.socketId);
      const sock = this.io.sockets.sockets.get(peer.socketId);
      if (sock) {
        sock.leave(roomId);
        if (peer.socketId !== socketId) {
          sock.emit('partner-left', {
            roomId,
            reason,
          });
        }
      }
    }

    return room;
  }

  async persistRoomHistory(room, endedAt, durationSeconds) {
    const registeredPeers = room.peers.filter((p) => Boolean(p.userId));
    if (registeredPeers.length === 0) return;

    const newEntries = registeredPeers.map((peer) => {
      const partner = room.peers.find((p) => p.socketId !== peer.socketId);
      return {
        id: `hist_${crypto.randomUUID().slice(0, 10)}`,
        userId: peer.userId,
        roomId: room.id,
        mode: room.mode,
        sharedTags: room.sharedTags,
        partnerName: partner?.displayName || 'Stranger',
        partnerColor: partner?.avatarColor || '#6366F1',
        partnerInitial: partner?.avatarInitial || 'S',
        startedAt: new Date(room.startedAt).toISOString(),
        endedAt: new Date(endedAt).toISOString(),
        durationSeconds,
        messageCount: room.transcript.length,
        transcript: room.transcript.slice(-60).map((m) => ({
          self: m.senderSocketId === peer.socketId,
          senderName: m.senderName,
          text: m.text,
          timestamp: m.timestamp,
        })),
      };
    });

    await updateJson('history.json', (list) => {
      const next = Array.isArray(list) ? list : [];
      next.unshift(...newEntries);
      return next.slice(0, 1000);
    });
  }

  disconnectBanned(ban) {
    for (const [socketId, client] of this.clients.entries()) {
      const matches =
        (ban.type === 'ip' && client.ip === ban.value) ||
        (ban.type === 'userId' && client.userId && client.userId === ban.value) ||
        (ban.type === 'guestId' && client.guestId && client.guestId === ban.value);
      if (matches) {
        const sock = this.io.sockets.sockets.get(socketId);
        if (sock) {
          sock.emit('banned-notice', {
            reason: ban.reason || 'You have been banned by moderation.',
          });
          this.removeFromQueue(socketId);
          this.leaveRoom(socketId, { reason: 'banned' });
          sock.disconnect(true);
        }
      }
    }
  }

  warnUser({ userId, ip }) {
    for (const [socketId, client] of this.clients.entries()) {
      if ((userId && client.userId === userId) || (ip && client.ip === ip)) {
        const sock = this.io.sockets.sockets.get(socketId);
        if (sock) {
          sock.emit('moderation-warning', {
            message:
              'You received a warning from moderation. Please follow the community guidelines.',
          });
        }
      }
    }
  }
}
