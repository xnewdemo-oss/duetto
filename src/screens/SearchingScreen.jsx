import React, { useEffect, useState } from 'react';
import { Globe2, Hash, Mic, Users, Video, X } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo.jsx';
import { formatDuration } from '../lib/historyStore.js';

export function SearchingScreen({
  config,
  stats,
  mode,
  selectedTags,
  fallbackNotice,
  onCancel,
}) {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const start = Date.now();
    const timer = setInterval(() => {
      setElapsed(Math.floor((Date.now() - start) / 1000));
    }, 500);
    return () => clearInterval(timer);
  }, []);

  const fallbackAfter = config?.queueFallbackSeconds ?? 6;

  return (
    <div className="h-[100dvh] w-full flex flex-col justify-between p-4 sm:p-6 pt-safe pb-safe animate-screen-in overflow-hidden">
      <header className="w-full max-w-4xl mx-auto flex items-center justify-between">
        <BrandLogo size={36} appName={config?.appName || 'Duetto'} />
        <div className="glass-card rounded-full px-3.5 py-1.5 inline-flex items-center gap-2 text-xs sm:text-sm">
          <Users className="w-3.5 h-3.5 text-cyan-300" />
          <span className="font-semibold text-white tabular-nums">
            {stats?.onlineUsers ?? 0}
          </span>
          <span className="text-slate-400">online</span>
        </div>
      </header>

      <main className="my-auto flex flex-col items-center text-center gap-6 px-2">
        {/* Animated Radar */}
        <div className="relative w-56 h-56 sm:w-64 sm:h-64 flex items-center justify-center">
          <div className="radar-ring" />
          <div className="radar-ring radar-ring-2" />
          <div className="radar-ring radar-ring-3" />
          <div className="absolute inset-4 rounded-full border border-white/10 overflow-hidden bg-white/[0.02]">
            <div className="w-full h-full radar-sweep" />
          </div>
          <div className="relative z-10 w-20 h-20 rounded-full accent-gradient accent-glow flex items-center justify-center text-white shadow-2xl">
            {mode === 'audio' ? (
              <Mic className="w-8 h-8" />
            ) : (
              <Video className="w-8 h-8" />
            )}
          </div>
        </div>

        <div className="space-y-2 max-w-md">
          <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
            {fallbackNotice ? 'Searching all available peers...' : 'Looking for a real match'}
          </h1>
          <p className="text-sm text-slate-300 flex items-center justify-center gap-2">
            <span>{mode === 'audio' ? 'Audio Only' : 'Video + Audio'}</span>
            <span className="text-slate-600">•</span>
            <span className="font-mono text-cyan-300 tabular-nums">
              {formatDuration(elapsed)}
            </span>
          </p>

          {fallbackNotice ? (
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-cyan-500/15 border border-cyan-400/30 text-xs text-cyan-200 mt-1">
              <Globe2 className="w-3.5 h-3.5" />
              <span>{fallbackNotice}</span>
            </div>
          ) : (
            selectedTags.length > 0 && (
              <div className="text-xs text-slate-400">
                Prioritizing shared tags (broadens after {fallbackAfter}s)
              </div>
            )
          )}
        </div>

        {selectedTags.length > 0 && (
          <div className="flex flex-wrap justify-center gap-2 max-w-md">
            {selectedTags.map((tag) => (
              <span
                key={tag}
                className="px-3 py-1 rounded-full glass-card text-xs font-medium text-slate-200 inline-flex items-center gap-1"
              >
                <Hash className="w-3 h-3 text-cyan-300" />
                {tag}
              </span>
            ))}
          </div>
        )}

        <button
          type="button"
          onClick={onCancel}
          className="mt-2 px-6 py-3 rounded-2xl glass-card hover:bg-rose-500/20 hover:border-rose-400/40 text-sm font-semibold text-white inline-flex items-center gap-2 transition cursor-pointer"
        >
          <X className="w-4 h-4" />
          Cancel Search
        </button>
      </main>

      <footer className="text-center text-xs text-slate-500">
        Open a second browser tab or connect another device to match instantly.
      </footer>
    </div>
  );
}
