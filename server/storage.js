import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const DATA_DIR = path.resolve(__dirname, '..', 'data');

export const DEFAULT_CONFIG = {
  appName: 'Duetto',
  tagline: 'Real people. Instant voice, video & live chat.',
  accentColor: '#6366F1',
  accentSecondary: '#22D3EE',
  themePreset: 'midnight',
  maintenanceMode: false,
  maintenanceMessage:
    'Duetto is undergoing brief maintenance. Please check back in a few minutes.',
  queueFallbackSeconds: 6,
  maxMessagesPer10s: 12,
  maxMessageLength: 500,
  bannedWords: ['spamlink', 'scam', 'free-crypto'],
  defaultTags: [
    'Music',
    'Gaming',
    'Coding',
    'Movies',
    'Late Night Talk',
    'Study',
    'Casual',
  ],
  featureFlags: {
    videoModeEnabled: true,
    audioModeEnabled: true,
    guestModeEnabled: true,
    customTagsEnabled: true,
    chatEnabled: true,
    proGatingEnabled: false,
    proTagFiltering: false,
    proAdFreeBadge: false,
  },
};

const FILE_DEFAULTS = {
  'config.json': DEFAULT_CONFIG,
  'users.json': [],
  'reports.json': [],
  'history.json': [],
  'bans.json': [],
};

// Simple in-process per-file promise mutex so concurrent read/modify/write calls serialize cleanly.
const fileLocks = new Map();

function withLock(filename, fn) {
  const previous = fileLocks.get(filename) || Promise.resolve();
  const next = previous.then(fn, fn);
  fileLocks.set(
    filename,
    next.catch(() => {})
  );
  return next;
}

function resolveFile(filename) {
  return path.join(DATA_DIR, filename);
}

async function ensureDir() {
  await fs.mkdir(DATA_DIR, { recursive: true });
}

async function writeJsonAtomic(filePath, data) {
  await ensureDir();
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random()
    .toString(36)
    .slice(2)}.tmp`;
  const serialized = JSON.stringify(data, null, 2) + '\n';
  await fs.writeFile(tempPath, serialized, 'utf8');
  await fs.rename(tempPath, filePath);
}

export async function ensureDataFiles() {
  await ensureDir();
  for (const [filename, fallback] of Object.entries(FILE_DEFAULTS)) {
    const filePath = resolveFile(filename);
    try {
      await fs.access(filePath);
    } catch {
      await writeJsonAtomic(filePath, fallback);
    }
  }
}

export async function readJson(filename) {
  return withLock(filename, async () => {
    const filePath = resolveFile(filename);
    try {
      const raw = await fs.readFile(filePath, 'utf8');
      const parsed = JSON.parse(raw);
      if (filename === 'config.json') {
        return {
          ...DEFAULT_CONFIG,
          ...parsed,
          featureFlags: {
            ...DEFAULT_CONFIG.featureFlags,
            ...(parsed?.featureFlags || {}),
          },
        };
      }
      return parsed;
    } catch {
      const fallback = structuredClone(FILE_DEFAULTS[filename] ?? {});
      await writeJsonAtomic(filePath, fallback);
      return fallback;
    }
  });
}

export async function updateJson(filename, updater) {
  return withLock(filename, async () => {
    const filePath = resolveFile(filename);
    let current;
    try {
      const raw = await fs.readFile(filePath, 'utf8');
      current = JSON.parse(raw);
    } catch {
      current = structuredClone(FILE_DEFAULTS[filename] ?? {});
    }

    if (filename === 'config.json') {
      current = {
        ...DEFAULT_CONFIG,
        ...current,
        featureFlags: {
          ...DEFAULT_CONFIG.featureFlags,
          ...(current?.featureFlags || {}),
        },
      };
    }

    const updated = await updater(current);
    await writeJsonAtomic(filePath, updated);
    return updated;
  });
}
