import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Flag,
  Hash,
  MessageSquare,
  Mic,
  MicOff,
  PhoneOff,
  RefreshCw,
  Send,
  SkipForward,
  SwitchCamera,
  Volume2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { useAudioLevel } from '../lib/audioMeter.js';
import { formatDuration } from '../lib/historyStore.js';
import { ReportModal } from '../components/ReportModal.jsx';

function AudioAvatarCard({ name, initial, color, level, isSpeaking, badge, muted }) {
  const ringScale = 1 + Math.min(0.45, level * 0.65);
  const outerRingOpacity = isSpeaking ? Math.min(0.9, 0.35 + level) : 0;

  return (
    <div className="glass-card rounded-3xl p-5 sm:p-8 flex flex-col items-center justify-center gap-4 relative overflow-hidden min-h-[165px] sm:min-h-[240px]">
      <div
        className="absolute inset-0 pointer-events-none transition-opacity duration-150"
        style={{
          opacity: isSpeaking ? 0.25 : 0,
          background: `radial-gradient(circle at center, ${color || '#6366F1'}, transparent 70%)`,
        }}
      />

      <div className="relative flex items-center justify-center">
        {/* Reactive speaking pulse ring */}
        <div
          className="absolute inset-0 rounded-full transition-transform duration-100 pointer-events-none"
          style={{
            transform: `scale(${ringScale + 0.16})`,
            border: `2px solid ${color || '#22D3EE'}`,
            opacity: outerRingOpacity,
          }}
        />
        <div
          className="absolute inset-0 rounded-full transition-transform duration-75 pointer-events-none"
          style={{
            transform: `scale(${ringScale})`,
            boxShadow: isSpeaking
              ? `0 0 28px 6px ${color || '#6366F1'}88`
              : '0 0 0 0 transparent',
          }}
        />
        <div
          className="relative w-20 h-20 sm:w-28 sm:h-28 rounded-full flex items-center justify-center text-3xl sm:text-4xl font-bold text-white border-2 border-white/25 shadow-2xl select-none"
          style={{ backgroundColor: color || '#6366F1' }}
        >
          {initial || 'S'}
        </div>
        {muted && (
          <div className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-rose-500 border-2 border-[#0B0F19] flex items-center justify-center">
            <MicOff className="w-3.5 h-3.5 text-white" />
          </div>
        )}
      </div>

      <div className="text-center z-10 space-y-1">
        <div className="text-base sm:text-lg font-semibold text-white truncate max-w-[180px]">
          {name || 'Stranger'}
        </div>
        <div className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-white/10 text-slate-300">
          {isSpeaking ? (
            <>
              <Volume2 className="w-3 h-3 text-cyan-300" />
              <span className="text-cyan-200">Speaking</span>
            </>
          ) : (
            <span>{badge}</span>
          )}
        </div>
      </div>

      {/* Live EQ Bars */}
      <div className="flex items-end gap-1 h-4 z-10" aria-hidden="true">
        {[0.55, 0.9, 1.0, 0.78, 0.48].map((mult, idx) => (
          <span
            key={idx}
            className="w-1 rounded-full transition-[height] duration-75"
            style={{
              height: `${Math.max(4, Math.round(level * mult * 16))}px`,
              backgroundColor: isSpeaking ? color || '#22D3EE' : 'rgba(255,255,255,0.2)',
            }}
          />
        ))}
      </div>
    </div>
  );
}

export function ActiveCallScreen({
  config,
  match,
  userProfile,
  webrtc,
  messages,
  partnerTyping,
  onSendMessage,
  onTypingChange,
  onNext,
  onEndCall,
  onReport,
}) {
  const {
    localStream,
    remoteStream,
    iceState,
    isMuted,
    isCameraOff,
    facingMode,
    activeMode,
    toggleMute,
    toggleCamera,
    switchCamera,
    switchToAudioOnly,
    retryConnection,
  } = webrtc;

  const remoteVideoRef = useRef(null);
  const localVideoRef = useRef(null);
  const remoteAudioRef = useRef(null);
  const chatScrollRef = useRef(null);
  const typingTimeoutRef = useRef(null);

  const [elapsed, setElapsed] = useState(0);
  const [draft, setDraft] = useState('');
  const [reportOpen, setReportOpen] = useState(false);
  const [chatOpenMobile, setChatOpenMobile] = useState(false);
  const [chatOpenDesktop, setChatOpenDesktop] = useState(true);
  const [unreadCount, setUnreadCount] = useState(0);
  const [remoteVideoPlaying, setRemoteVideoPlaying] = useState(false);

  const chatEnabled = config?.featureFlags?.chatEnabled !== false;

  const { level: localLevel, isSpeaking: localSpeaking } = useAudioLevel(
    localStream,
    !isMuted
  );
  const { level: remoteLevel, isSpeaking: remoteSpeaking } = useAudioLevel(
    remoteStream,
    true
  );

  // Elapsed timer
  useEffect(() => {
    const start = match?.startedAt || Date.now();
    const timer = setInterval(() => {
      setElapsed(Math.max(0, Math.floor((Date.now() - start) / 1000)));
    }, 1000);
    return () => clearInterval(timer);
  }, [match?.startedAt]);

  // Attach remote & local streams safely
  useEffect(() => {
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = activeMode === 'video' ? remoteStream : null;
      if (activeMode === 'video' && remoteStream) {
        remoteVideoRef.current.play?.().catch(() => {});
      }
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = remoteStream || null;
      if (remoteStream) {
        remoteAudioRef.current.play?.().catch(() => {});
      }
    }
  }, [remoteStream, activeMode]);

  useEffect(() => {
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = activeMode === 'video' ? localStream : null;
      if (activeMode === 'video' && localStream) {
        localVideoRef.current.play?.().catch(() => {});
      }
    }
  }, [localStream, activeMode]);

  // Auto-scroll chat & track unread count when mobile chat sheet is closed
  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
    if (messages.length > 0) {
      const latest = messages[messages.length - 1];
      if (!latest.self && !chatOpenMobile && window.innerWidth < 1024) {
        setUnreadCount((c) => c + 1);
      }
    }
  }, [messages, partnerTyping, chatOpenMobile]);

  useEffect(() => {
    if (chatOpenMobile) {
      setUnreadCount(0);
    }
  }, [chatOpenMobile]);

  useEffect(() => {
    return () => {
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    };
  }, []);

  const handleDraftChange = (value) => {
    setDraft(value);
    if (value.trim()) {
      onTypingChange(true);
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = setTimeout(() => {
        onTypingChange(false);
      }, 1500);
    } else {
      onTypingChange(false);
    }
  };

  const handleSend = (e) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    onSendMessage(text);
    setDraft('');
    onTypingChange(false);
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
  };

  const partner = match?.partner || {
    displayName: 'Stranger',
    avatarColor: '#22D3EE',
    avatarInitial: 'S',
  };

  // Reset remoteVideoPlaying when stream clears
  useEffect(() => {
    if (!remoteStream || remoteStream.getVideoTracks().length === 0) {
      setRemoteVideoPlaying(false);
    }
  }, [remoteStream]);

  const remoteHasVideo =
    activeMode === 'video' &&
    (remoteVideoPlaying ||
      remoteStream?.getVideoTracks().some((t) => t.readyState === 'live'));

  const isConnectionIssue = iceState === 'failed' || iceState === 'disconnected';
  const isConnecting = iceState === 'new' || iceState === 'checking';

  const lastPartnerMessage = [...messages].reverse().find((m) => !m.self)?.text || '';

  const chatPanelContent = (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex items-center justify-between px-4 py-3 border-b border-white/10 shrink-0">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-white truncate">
            Live Chat
          </div>
          <div className="text-[11px] text-slate-400 truncate">
            Connected with {partner.displayName}
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setChatOpenMobile(false);
            if (window.innerWidth >= 1024) setChatOpenDesktop(false);
          }}
          aria-label="Close chat panel"
          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Messages List */}
      <div
        ref={chatScrollRef}
        className="flex-1 min-h-0 custom-scroll px-3.5 py-3 space-y-2.5"
      >
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4 py-8 text-slate-400">
            <MessageSquare className="w-8 h-8 mb-2 opacity-40" />
            <p className="text-xs sm:text-sm font-medium text-slate-300">
              Say hello to {partner.displayName}!
            </p>
            <p className="text-[11px] text-slate-500 mt-1">
              Messages are live and disappear after you leave (unless saved in your account history).
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            if (msg.system) {
              return (
                <div
                  key={msg.id}
                  className="text-center text-[11px] text-slate-400 py-1"
                >
                  <span className="px-2.5 py-0.5 rounded-full bg-white/5 border border-white/10">
                    {msg.text}
                  </span>
                </div>
              );
            }
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  msg.self ? 'items-end' : 'items-start'
                }`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm break-words leading-snug ${
                    msg.self
                      ? 'accent-gradient text-white rounded-br-md'
                      : 'bg-white/10 border border-white/10 text-slate-100 rounded-bl-md'
                  }`}
                >
                  {msg.text}
                </div>
                <span className="text-[10px] text-slate-500 mt-1 px-1">
                  {new Date(msg.timestamp).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
            );
          })
        )}

        {partnerTyping && (
          <div className="flex items-center gap-2 text-xs text-slate-400 px-1 pt-1">
            <span className="inline-flex gap-1 items-center bg-white/10 px-2.5 py-1.5 rounded-full">
              <span className="w-1.5 h-1.5 rounded-full bg-cyan-300 typing-dot" />
              <span className="w-1.5 h-1.5 rounded-full bg-cyan-300 typing-dot" />
              <span className="w-1.5 h-1.5 rounded-full bg-cyan-300 typing-dot" />
            </span>
            <span>{partner.displayName} is typing...</span>
          </div>
        )}
      </div>

      {/* Chat Input */}
      <form
        onSubmit={handleSend}
        className="p-3 border-t border-white/10 flex items-center gap-2 shrink-0 bg-black/20"
      >
        <input
          type="text"
          value={draft}
          maxLength={config?.maxMessageLength || 500}
          onChange={(e) => handleDraftChange(e.target.value)}
          placeholder="Type a message..."
          className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/60"
        />
        <button
          type="submit"
          disabled={!draft.trim()}
          aria-label="Send message"
          className="w-10 h-10 rounded-xl accent-gradient flex items-center justify-center text-white disabled:opacity-40 hover:brightness-110 transition shrink-0 cursor-pointer"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );

  return (
    <div className="h-[100dvh] w-full flex flex-col overflow-hidden bg-[#060911] animate-screen-in">
      {/* Always keep a dedicated hidden audio sink so remote voice never drops when video is off/switched */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      {/* Top Status Strip */}
      <header className="shrink-0 z-20 flex items-center justify-between gap-2 px-3 sm:px-5 py-2.5 pt-safe border-b border-white/10 glass-strong">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className="w-8 h-8 rounded-xl flex items-center justify-center text-sm font-bold text-white shrink-0 border border-white/20"
            style={{ backgroundColor: partner.avatarColor || '#22D3EE' }}
          >
            {partner.avatarInitial || 'S'}
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-white truncate">
              {partner.displayName || 'Stranger'}
            </div>
            <div className="flex items-center gap-2 text-[11px] text-slate-400">
              <span className="inline-flex items-center gap-1">
                {isConnectionIssue ? (
                  <WifiOff className="w-3 h-3 text-rose-400" />
                ) : (
                  <Wifi
                    className={`w-3 h-3 ${
                      isConnecting ? 'text-amber-300 animate-pulse' : 'text-emerald-400'
                    }`}
                  />
                )}
                <span>
                  {isConnectionIssue
                    ? iceState === 'failed'
                      ? 'Connection lost'
                      : 'Reconnecting...'
                    : isConnecting
                    ? 'Connecting...'
                    : 'Live P2P'}
                </span>
              </span>
              <span className="text-slate-600">•</span>
              <span className="font-mono tabular-nums text-slate-300">
                {formatDuration(elapsed)}
              </span>
            </div>
          </div>
        </div>

        {/* Shared tags */}
        <div className="flex items-center gap-1.5 overflow-hidden">
          {Array.isArray(match?.sharedTags) &&
            match.sharedTags.slice(0, 2).map((tag) => (
              <span
                key={tag}
                className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-cyan-500/15 border border-cyan-400/30 text-[11px] font-medium text-cyan-200"
              >
                <Hash className="w-3 h-3" />
                {tag}
              </span>
            ))}

          <button
            type="button"
            onClick={() => setReportOpen(true)}
            aria-label="Report user"
            title="Report user"
            className="p-2 rounded-xl bg-white/5 hover:bg-rose-500/20 border border-white/10 hover:border-rose-400/40 text-slate-300 hover:text-rose-200 transition cursor-pointer"
          >
            <Flag className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Split Stage: Media + Simultaneous Side Chat */}
      <div className="flex-1 min-h-0 flex relative overflow-hidden">
        {/* Media Area */}
        <div className="flex-1 min-w-0 min-h-0 relative flex flex-col">
          {/* Non-blocking Network Fallback Status Pill */}
          {isConnectionIssue && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30 w-[calc(100%-1.5rem)] max-w-md">
              <div className="glass-strong rounded-2xl border border-amber-400/40 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 shadow-2xl">
                <div className="flex items-center gap-2 text-xs text-amber-200">
                  <WifiOff className="w-4 h-4 shrink-0" />
                  <span>Weak/blocked NAT connection ({iceState})</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={retryConnection}
                    className="px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-medium text-white inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    Retry
                  </button>
                  {activeMode === 'video' && (
                    <button
                      type="button"
                      onClick={switchToAudioOnly}
                      className="px-2.5 py-1 rounded-lg bg-cyan-500/25 hover:bg-cyan-500/35 border border-cyan-400/40 text-xs font-medium text-cyan-100 cursor-pointer"
                    >
                      Audio Only
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {activeMode === 'video' ? (
            /* VIDEO SPLIT-SCREEN */
            <div className="flex-1 min-h-0 relative grid grid-cols-1 xl:grid-cols-2 gap-0 xl:gap-2 xl:p-2 bg-black">
              {/* Remote Video Tile */}
              <div className="relative w-full h-full min-h-0 overflow-hidden bg-slate-950 xl:rounded-2xl xl:border xl:border-white/10">
                <video
                  ref={remoteVideoRef}
                  autoPlay
                  playsInline
                  muted /* Audio played through dedicated remoteAudioRef to avoid double playback */
                  onLoadedMetadata={(e) => {
                    e.currentTarget.play?.().catch(() => {});
                  }}
                  onPlaying={() => setRemoteVideoPlaying(true)}
                  className={`w-full h-full object-cover block ${
                    remoteHasVideo ? 'opacity-100' : 'opacity-0'
                  } transition-opacity duration-300`}
                />
                {!remoteHasVideo && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-4">
                    <div
                      className="w-20 h-20 rounded-full flex items-center justify-center text-3xl font-bold text-white border border-white/20"
                      style={{
                        backgroundColor: partner.avatarColor || '#22D3EE',
                        boxShadow: remoteSpeaking
                          ? `0 0 0 10px ${partner.avatarColor || '#22D3EE'}44`
                          : 'none',
                      }}
                    >
                      {partner.avatarInitial || 'S'}
                    </div>
                    <div className="text-xs sm:text-sm text-slate-300">
                      {isConnecting
                        ? 'Establishing direct peer connection...'
                        : 'Partner video is off or loading'}
                    </div>
                  </div>
                )}

                <div className="absolute bottom-3 left-3 px-2.5 py-1 rounded-full bg-black/55 backdrop-blur-md border border-white/10 text-xs font-medium text-white flex items-center gap-1.5">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      remoteSpeaking ? 'bg-emerald-400 animate-pulse' : 'bg-slate-400'
                    }`}
                  />
                  {partner.displayName}
                </div>
              </div>

              {/* Local Video Tile: PIP on smaller screens, equal split on XL desktop */}
              <div className="absolute top-3 right-3 w-28 sm:w-36 aspect-[3/4] sm:aspect-video xl:static xl:w-full xl:h-full xl:aspect-auto z-10 rounded-2xl overflow-hidden bg-slate-900 border border-white/20 shadow-2xl">
                <video
                  ref={localVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`w-full h-full object-cover block ${
                    facingMode === 'user' ? '-scale-x-100' : ''
                  } ${isCameraOff ? 'opacity-0' : 'opacity-100'}`}
                />
                {isCameraOff && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-slate-900/95">
                    <div
                      className="w-10 h-10 xl:w-20 xl:h-20 rounded-full flex items-center justify-center text-sm xl:text-3xl font-bold text-white"
                      style={{ backgroundColor: userProfile?.avatarColor || '#6366F1' }}
                    >
                      {userProfile?.avatarInitial || 'Y'}
                    </div>
                    <span className="text-[10px] xl:text-xs text-slate-400">
                      Camera off
                    </span>
                  </div>
                )}
                <div className="absolute bottom-2 left-2 px-2 py-0.5 rounded-full bg-black/55 backdrop-blur-md text-[10px] sm:text-xs text-white flex items-center gap-1">
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      localSpeaking ? 'bg-cyan-300' : 'bg-slate-400'
                    }`}
                  />
                  You
                </div>
              </div>
            </div>
          ) : (
            /* AUDIO ONLY MODE */
            <div className="flex-1 min-h-0 ambient-bg flex flex-col items-center justify-center p-4 sm:p-8 overflow-y-auto">
              <div className="w-full max-w-2xl grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6">
                <AudioAvatarCard
                  name={partner.displayName}
                  initial={partner.avatarInitial}
                  color={partner.avatarColor}
                  level={remoteLevel}
                  isSpeaking={remoteSpeaking}
                  badge={isConnecting ? 'Connecting...' : 'Listening'}
                />
                <AudioAvatarCard
                  name={`${userProfile?.displayName || 'You'} (You)`}
                  initial={userProfile?.avatarInitial}
                  color={userProfile?.avatarColor}
                  level={localLevel}
                  isSpeaking={localSpeaking}
                  muted={isMuted}
                  badge={isMuted ? 'Muted' : 'Mic active'}
                />
              </div>
            </div>
          )}

          {/* Mobile Collapsible Live Chat Overlay Sheet (stays in call screen!) */}
          {chatEnabled && chatOpenMobile && (
            <div className="lg:hidden absolute inset-x-0 bottom-0 z-30 h-[58%] min-h-[260px] glass-strong border-t border-white/15 rounded-t-3xl shadow-2xl flex flex-col animate-screen-in">
              {chatPanelContent}
            </div>
          )}
        </div>

        {/* Desktop / Tablet Persistent Side Chat Panel */}
        {chatEnabled && chatOpenDesktop && (
          <aside className="hidden lg:flex w-[340px] xl:w-[370px] shrink-0 flex-col border-l border-white/10 glass-strong min-h-0">
            {chatPanelContent}
          </aside>
        )}
      </div>

      {/* Bottom Thumb-Friendly Control Bar */}
      <footer className="shrink-0 z-20 px-2.5 sm:px-5 py-3 pb-safe border-t border-white/10 glass-strong">
        <div className="max-w-3xl mx-auto flex items-center justify-center gap-2 sm:gap-3 flex-wrap">
          <button
            type="button"
            onClick={toggleMute}
            aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
            title={isMuted ? 'Unmute' : 'Mute'}
            className={`w-11 h-11 sm:w-12 sm:h-12 rounded-2xl border flex items-center justify-center transition cursor-pointer ${
              isMuted
                ? 'bg-rose-500/25 border-rose-400/50 text-rose-200'
                : 'bg-white/10 border-white/15 text-white hover:bg-white/15'
            }`}
          >
            {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
          </button>

          {activeMode === 'video' && (
            <>
              <button
                type="button"
                onClick={toggleCamera}
                aria-label={isCameraOff ? 'Turn camera on' : 'Turn camera off'}
                title={isCameraOff ? 'Camera On' : 'Camera Off'}
                className={`w-11 h-11 sm:w-12 sm:h-12 rounded-2xl border flex items-center justify-center transition cursor-pointer ${
                  isCameraOff
                    ? 'bg-rose-500/25 border-rose-400/50 text-rose-200'
                    : 'bg-white/10 border-white/15 text-white hover:bg-white/15'
                }`}
              >
                {isCameraOff ? (
                  <CameraOff className="w-5 h-5" />
                ) : (
                  <Camera className="w-5 h-5" />
                )}
              </button>

              <button
                type="button"
                onClick={switchCamera}
                aria-label="Switch front or back camera"
                title="Switch Camera"
                className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl border bg-white/10 border-white/15 text-white hover:bg-white/15 flex items-center justify-center transition cursor-pointer"
              >
                <SwitchCamera className="w-5 h-5" />
              </button>
            </>
          )}

          {chatEnabled && (
            <button
              type="button"
              onClick={() => {
                if (window.innerWidth < 1024) {
                  setChatOpenMobile((v) => !v);
                } else {
                  setChatOpenDesktop((v) => !v);
                }
              }}
              aria-label="Toggle live chat"
              title="Live Chat"
              className={`relative w-11 h-11 sm:w-12 sm:h-12 rounded-2xl border flex items-center justify-center transition cursor-pointer ${
                chatOpenMobile || chatOpenDesktop
                  ? 'bg-cyan-500/20 border-cyan-400/40 text-cyan-200'
                  : 'bg-white/10 border-white/15 text-white hover:bg-white/15'
              }`}
            >
              <MessageSquare className="w-5 h-5" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-[10px] font-bold text-white flex items-center justify-center">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={onNext}
            className="h-11 sm:h-12 px-4 sm:px-5 rounded-2xl accent-gradient accent-glow-sm text-white text-sm font-semibold inline-flex items-center gap-1.5 hover:brightness-110 active:scale-[0.98] transition cursor-pointer"
          >
            <SkipForward className="w-4 h-4" />
            <span>Next</span>
          </button>

          <button
            type="button"
            onClick={onEndCall}
            aria-label="End call"
            title="End Call"
            className="h-11 sm:h-12 px-3.5 sm:px-4 rounded-2xl bg-rose-500 hover:bg-rose-600 text-white text-sm font-semibold inline-flex items-center gap-1.5 transition cursor-pointer"
          >
            <PhoneOff className="w-4 h-4" />
            <span className="hidden xs:inline">End</span>
          </button>
        </div>
      </footer>

      <ReportModal
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        partnerName={partner.displayName}
        lastMessageText={lastPartnerMessage}
        onSubmit={onReport}
      />
    </div>
  );
}
