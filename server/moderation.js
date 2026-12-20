import { readJson } from './storage.js';

// Per-socket sliding-window rate limiter (default: 10s window)
const rateBuckets = new Map();

export function getClientIp(input) {
  // Works for both Express req and Socket.io socket
  const headers = input?.headers || input?.handshake?.headers || {};
  const forwarded = headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  const realIp = headers['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim()) {
    return realIp.trim();
  }
  const raw =
    input?.handshake?.address ||
    input?.socket?.remoteAddress ||
    input?.ip ||
    'unknown';
  return String(raw).replace(/^::ffff:/, '');
}

export function checkMessageRateLimit(socketId, maxPer10s = 12) {
  const now = Date.now();
  const windowMs = 10_000;
  const limit = Math.max(1, Number(maxPer10s) || 12);
  let timestamps = rateBuckets.get(socketId) || [];
  timestamps = timestamps.filter((ts) => now - ts < windowMs);

  if (timestamps.length >= limit) {
    rateBuckets.set(socketId, timestamps);
    return { allowed: false, retryAfterMs: windowMs - (now - timestamps[0]) };
  }

  timestamps.push(now);
  rateBuckets.set(socketId, timestamps);
  return { allowed: true, remaining: limit - timestamps.length };
}

export function clearRateLimit(socketId) {
  rateBuckets.delete(socketId);
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function filterProfanity(text, bannedWords = []) {
  const raw = String(text ?? '');
  if (!Array.isArray(bannedWords) || bannedWords.length === 0) {
    return { text: raw, flagged: false };
  }

  let output = raw;
  let flagged = false;

  for (const word of bannedWords) {
    const cleaned = String(word || '').trim();
    if (!cleaned) continue;
    const regex = new RegExp(`\\b${escapeRegex(cleaned)}\\b`, 'gi');
    if (regex.test(output)) {
      flagged = true;
      output = output.replace(regex, (match) => '*'.repeat(Math.max(3, match.length)));
    }
  }

  return { text: output, flagged };
}

export async function isBanned({ ip, userId, guestId } = {}) {
  const bans = await readJson('bans.json');
  if (!Array.isArray(bans) || bans.length === 0) return null;

  for (const ban of bans) {
    if (!ban || ban.active === false) continue;
    if (ban.type === 'ip' && ip && ban.value === ip) return ban;
    if (ban.type === 'userId' && userId && ban.value === userId) return ban;
    if (ban.type === 'guestId' && guestId && ban.value === guestId) return ban;
  }
  return null;
}
