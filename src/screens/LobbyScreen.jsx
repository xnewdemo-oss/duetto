import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Clock,
  Hash,
  LogOut,
  Mic,
  MicOff,
  Plus,
  Sparkles,
  Users,
  Video,
  X,
} from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo.jsx';
import { useAudioLevel } from '../lib/audioMeter.js';

export function LobbyScreen({
  config,
  stats,
  userProfile,
  mode,
  setMode,
  selectedTags,
  setSelectedTags,
  onStartMatching,
  onOpenHistory,
  onSignOut,
  onNotify,
}) {
  const defaultTags =
    Array.isArray(config?.defaultTags) && config.defaultTags.length > 0
      ? config.defaultTags
      : ['Music', 'Gaming', 'Coding', 'Movies', 'Late Night Talk', 'Study', 'Casual'];

  const [customTagInput, setCustomTagInput] = useState('');
  const [micPreviewOn, setMicPreviewOn] = useState(false);
  const [camPreviewOn, setCamPreviewOn] = useState(false);
  const [previewStream, setPreviewStream] = useState(null);
  const previewVideoRef = useRef(null);

  const { level: micLevel } = useAudioLevel(previewStream, micPreviewOn);

  const videoAllowed = config?.featureFlags?.videoModeEnabled !== false;
  const audioAllowed = config?.featureFlags?.audioModeEnabled !== false;
  const customTagsAllowed = config?.featureFlags?.customTagsEnabled !== false;

  // Stop preview tracks cleanly before unmounting / entering a call
  const stopPreview = () => {
    setPreviewStream((current) => {
      if (current) {
        current.getTracks().forEach((t) => t.stop());
      }
      return null;
    });
    setMicPreviewOn(false);
    setCamPreviewOn(false);
  };

  useEffect(() => {
    return () => {
      if (previewStream) {
        previewStream.getTracks().forEach((t) => t.stop());
      }
    };
  }, [previewStream]);

  useEffect(() => {
    if (previewVideoRef.current) {
      previewVideoRef.current.srcObject = camPreviewOn ? previewStream : null;
    }
  }, [camPreviewOn, previewStream]);

  const toggleMicTest = async () => {
    if (micPreviewOn) {
      if (camPreviewOn && previewStream) {
        previewStream.getAudioTracks().forEach((t) => t.stop());
        const remaining = previewStream.getVideoTracks();
        setPreviewStream(remaining.length ? new MediaStream(remaining) : null);
      } else {
        stopPreview();
      }
      setMicPreviewOn(false);
      return;
    }

    try {
      const audioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      setPreviewStream((prev) => {
        const tracks = [...(prev ? prev.getVideoTracks() : []), ...audioStream.getAudioTracks()];
        return new MediaStream(tracks);
      });
      setMicPreviewOn(true);
    } catch {
      onNotify?.('Microphone permission denied or unavailable.', 'error');
    }
  };

  const toggleCamPreview = async () => {
    if (camPreviewOn) {
      if (micPreviewOn && previewStream) {
        previewStream.getVideoTracks().forEach((t) => t.stop());
        const remaining = previewStream.getAudioTracks();
        setPreviewStream(remaining.length ? new MediaStream(remaining) : null);
      } else {
        stopPreview();
      }
      setCamPreviewOn(false);
      return;
    }

    try {
      const videoStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
      });
      setPreviewStream((prev) => {
        const tracks = [...(prev ? prev.getAudioTracks() : []), ...videoStream.getVideoTracks()];
        return new MediaStream(tracks);
      });
      setCamPreviewOn(true);
    } catch {
      onNotify?.('Camera permission denied or unavailable.', 'error');
    }
  };

  const toggleTag = (tag) => {
    const exists = selectedTags.some((t) => t.toLowerCase() === tag.toLowerCase());
    if (exists) {
      setSelectedTags(selectedTags.filter((t) => t.toLowerCase() !== tag.toLowerCase()));
    } else if (selectedTags.length < 8) {
      setSelectedTags([...selectedTags, tag]);
    } else {
      onNotify?.('You can select up to 8 topic tags.', 'info');
    }
  };

  const handleAddCustomTag = (e) => {
    e.preventDefault();
    const cleaned = customTagInput.trim().replace(/\s+/g, ' ').slice(0, 24);
    if (!cleaned) return;
    if (selectedTags.some((t) => t.toLowerCase() === cleaned.toLowerCase())) {
      setCustomTagInput('');
      return;
    }
    if (selectedTags.length >= 8) {
      onNotify?.('Maximum 8 tags allowed.', 'info');
      return;
    }
    setSelectedTags([...selectedTags, cleaned]);
    setCustomTagInput('');
  };

  const handleStart = () => {
    // Release preview hardware handles before WebRTC acquires them
    stopPreview();
    onStartMatching();
  };

  return (
    <div className="min-h-[100dvh] w-full flex flex-col p-4 sm:p-6 pt-safe pb-safe animate-screen-in">
      {/* Header */}
      <header className="w-full max-w-4xl mx-auto flex items-center justify-between gap-2 mb-5">
        <BrandLogo
          size={36}
          appName={config?.appName || 'Duetto'}
          subtitle={`${stats?.onlineUsers ?? 0} online • ${stats?.inQueue ?? 0} searching`}
        />

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenHistory}
            aria-label="Open call history"
            className="glass-card hover:bg-white/10 transition px-3 py-2 rounded-xl text-xs sm:text-sm font-medium text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Clock className="w-4 h-4 text-cyan-300" />
            <span className="hidden sm:inline">History</span>
          </button>
          <div
            className="glass-card rounded-xl px-2.5 py-1.5 flex items-center gap-2 max-w-[140px] sm:max-w-[180px]"
            title={userProfile?.displayName}
          >
            <span
              className="w-6 h-6 rounded-lg flex items-center justify-center text-xs font-bold text-white shrink-0"
              style={{ backgroundColor: userProfile?.avatarColor || '#6366F1' }}
            >
              {userProfile?.avatarInitial || 'G'}
            </span>
            <span className="text-xs font-medium text-slate-200 truncate hidden xs:inline">
              {userProfile?.displayName || 'Guest'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              stopPreview();
              onSignOut();
            }}
            aria-label="Sign out"
            title="Switch account / Sign out"
            className="glass-card hover:bg-rose-500/20 hover:border-rose-400/30 transition p-2 rounded-xl text-slate-300 hover:text-rose-200 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Lobby Content */}
      <main className="w-full max-w-4xl mx-auto my-auto grid grid-cols-1 md:grid-cols-12 gap-5 items-stretch">
        {/* Left: Mode + Tags */}
        <section className="md:col-span-7 glass-card rounded-3xl p-5 sm:p-6 flex flex-col gap-5">
          {config?.maintenanceMode && (
            <div className="rounded-2xl bg-amber-500/15 border border-amber-400/35 px-4 py-3 text-xs sm:text-sm text-amber-100">
              {config.maintenanceMessage}
            </div>
          )}

          {/* Mode Toggle */}
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2.5">
              Call Mode
            </div>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                disabled={!videoAllowed}
                onClick={() => setMode('video')}
                className={`p-3.5 rounded-2xl border text-left transition flex items-center gap-3 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  mode === 'video'
                    ? 'accent-gradient text-white border-transparent accent-glow-sm'
                    : 'bg-white/[0.04] border-white/10 text-slate-300 hover:bg-white/10'
                }`}
              >
                <div className="w-10 h-10 rounded-xl bg-black/20 flex items-center justify-center shrink-0">
                  <Video className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold">Video + Audio</div>
                  <div
                    className={`text-[11px] truncate ${
                      mode === 'video' ? 'text-white/80' : 'text-slate-400'
                    }`}
                  >
                    Split-screen &amp; chat
                  </div>
                </div>
              </button>

              <button
                type="button"
                disabled={!audioAllowed}
                onClick={() => setMode('audio')}
                className={`p-3.5 rounded-2xl border text-left transition flex items-center gap-3 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  mode === 'audio'
                    ? 'accent-gradient text-white border-transparent accent-glow-sm'
                    : 'bg-white/[0.04] border-white/10 text-slate-300 hover:bg-white/10'
                }`}
              >
                <div className="w-10 h-10 rounded-xl bg-black/20 flex items-center justify-center shrink-0">
                  <Mic className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold">Audio Only</div>
                  <div
                    className={`text-[11px] truncate ${
                      mode === 'audio' ? 'text-white/80' : 'text-slate-400'
                    }`}
                  >
                    Voice rings &amp; chat
                  </div>
                </div>
              </button>
            </div>
          </div>

          {/* Topic Tags */}
          <div className="flex-1">
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-400 inline-flex items-center gap-1.5">
                <Hash className="w-3.5 h-3.5 text-cyan-300" />
                Interest Tags
              </div>
              <span className="text-[11px] text-slate-400">
                Fallback after {config?.queueFallbackSeconds ?? 6}s
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              {defaultTags.map((tag) => {
                const active = selectedTags.some(
                  (t) => t.toLowerCase() === tag.toLowerCase()
                );
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleTag(tag)}
                    className={`px-3 py-1.5 rounded-full text-xs sm:text-sm font-medium border transition cursor-pointer ${
                      active
                        ? 'bg-white/15 border-cyan-400/70 text-white shadow-[0_0_16px_-4px_rgba(34,211,238,0.5)]'
                        : 'bg-white/[0.04] border-white/10 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}

              {/* Custom selected tags not in default list */}
              {selectedTags
                .filter(
                  (t) =>
                    !defaultTags.some((d) => d.toLowerCase() === t.toLowerCase())
                )
                .map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleTag(tag)}
                    className="px-3 py-1.5 rounded-full text-xs sm:text-sm font-medium border bg-indigo-500/25 border-indigo-400/60 text-white inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>{tag}</span>
                    <X className="w-3 h-3" />
                  </button>
                ))}
            </div>

            {customTagsAllowed && (
              <form onSubmit={handleAddCustomTag} className="mt-3 flex gap-2">
                <input
                  type="text"
                  maxLength={24}
                  value={customTagInput}
                  onChange={(e) => setCustomTagInput(e.target.value)}
                  placeholder="Add custom topic (e.g. Anime, Cricket)..."
                  className="flex-1 min-w-0 px-3.5 py-2 rounded-xl bg-white/5 border border-white/10 text-xs sm:text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/60"
                />
                <button
                  type="submit"
                  className="px-3.5 py-2 rounded-xl glass-card hover:bg-white/10 text-xs sm:text-sm font-medium text-white inline-flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Add
                </button>
              </form>
            )}
          </div>

          {/* Primary Start CTA */}
          <button
            type="button"
            disabled={config?.maintenanceMode}
            onClick={handleStart}
            className="w-full py-3.5 rounded-2xl accent-gradient accent-glow text-white font-bold text-base flex items-center justify-center gap-2.5 hover:brightness-110 active:scale-[0.99] transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            <Sparkles className="w-5 h-5" />
            <span>Start Matching</span>
          </button>
        </section>

        {/* Right: Device Preview Card */}
        <section className="md:col-span-5 glass-card rounded-3xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Device Check
              </div>
              <div className="inline-flex items-center gap-1.5 text-[11px] text-slate-400">
                <Users className="w-3.5 h-3.5" />
                {stats?.activeRooms ?? 0} active calls
              </div>
            </div>

            <div className="relative aspect-[4/3] w-full rounded-2xl overflow-hidden bg-black/45 border border-white/10 flex items-center justify-center">
              {camPreviewOn ? (
                <video
                  ref={previewVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover -scale-x-100 block"
                />
              ) : (
                <div className="flex flex-col items-center gap-2.5 p-4 text-center">
                  <div
                    className="w-16 h-16 rounded-2xl flex items-center justify-center text-2xl font-bold text-white border border-white/20 transition-transform"
                    style={{
                      backgroundColor: userProfile?.avatarColor || '#6366F1',
                      transform: `scale(${1 + micLevel * 0.22})`,
                      boxShadow:
                        micLevel > 0.08
                          ? `0 0 0 ${Math.round(micLevel * 12)}px rgba(34,211,238,0.28)`
                          : 'none',
                    }}
                  >
                    {userProfile?.avatarInitial || 'G'}
                  </div>
                  <div className="text-xs text-slate-400">
                    {mode === 'audio'
                      ? 'Audio Only mode selected'
                      : 'Camera preview is off'}
                  </div>
                </div>
              )}
            </div>

            {/* Mic Level Meter Bar */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>Microphone level</span>
                <span>{micPreviewOn ? (micLevel > 0.08 ? 'Detecting voice' : 'Listening...') : 'Off'}</span>
              </div>
              <div className="h-2 w-full rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full accent-gradient transition-[width] duration-75"
                  style={{ width: `${micPreviewOn ? Math.round(micLevel * 100) : 0}%` }}
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={toggleMicTest}
              className={`py-2.5 px-3 rounded-xl border text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2 transition cursor-pointer ${
                micPreviewOn
                  ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-100'
                  : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
              }`}
            >
              {micPreviewOn ? (
                <Mic className="w-4 h-4" />
              ) : (
                <MicOff className="w-4 h-4" />
              )}
              <span>{micPreviewOn ? 'Stop Mic' : 'Test Mic'}</span>
            </button>

            <button
              type="button"
              disabled={!videoAllowed}
              onClick={toggleCamPreview}
              className={`py-2.5 px-3 rounded-xl border text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-40 ${
                camPreviewOn
                  ? 'bg-cyan-500/20 border-cyan-400/40 text-cyan-100'
                  : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
              }`}
            >
              {camPreviewOn ? (
                <Camera className="w-4 h-4" />
              ) : (
                <CameraOff className="w-4 h-4" />
              )}
              <span>{camPreviewOn ? 'Hide Cam' : 'Preview Cam'}</span>
            </button>
          </div>
        </section>
      </main>
    </div>
  );
}
