import React, { useState } from 'react';
import {
  ArrowRight,
  Lock,
  LogIn,
  Mail,
  ShieldCheck,
  Sparkles,
  User,
  UserPlus,
  Users,
  Video,
  Mic,
  MessageSquare,
} from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo.jsx';
import { api } from '../lib/api.js';

const AVATAR_COLORS = [
  '#6366F1',
  '#22D3EE',
  '#EC4899',
  '#10B981',
  '#F59E0B',
  '#8B5CF6',
  '#F43F5E',
  '#06B6D4',
];

export function EntryScreen({
  config,
  stats,
  connected,
  onEnterGuest,
  onAuthSuccess,
  onNotify,
}) {
  const guestAllowed = config?.featureFlags?.guestModeEnabled !== false;
  const [tab, setTab] = useState(guestAllowed ? 'guest' : 'login');

  // Guest state
  const [guestName, setGuestName] = useState('');
  const [avatarColor, setAvatarColor] = useState(AVATAR_COLORS[0]);
  const [customInitial, setCustomInitial] = useState('');
  const [acceptedGuidelines, setAcceptedGuidelines] = useState(false);

  // Auth state
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');

  const previewInitial = (
    customInitial.trim() ||
    guestName.trim() ||
    displayName.trim() ||
    username.trim() ||
    'G'
  )
    .slice(0, 1)
    .toUpperCase();

  const handleGuestSubmit = (e) => {
    e.preventDefault();
    if (!acceptedGuidelines) {
      onNotify?.('Please confirm you are 18+ and accept the Community Guidelines.', 'warning');
      return;
    }
    const finalName = guestName.trim().slice(0, 28) || 'Guest';
    onEnterGuest({
      displayName: finalName,
      avatarColor,
      avatarInitial: (customInitial.trim() || finalName).slice(0, 1).toUpperCase(),
    });
  };

  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    setAuthError('');
    if (!acceptedGuidelines && tab === 'signup') {
      setAuthError('Please confirm you are 18+ and agree to the Community Guidelines.');
      return;
    }
    setAuthLoading(true);
    try {
      if (tab === 'signup') {
        const res = await api.register({
          username: username.trim(),
          email: email.trim(),
          displayName: displayName.trim() || username.trim(),
          password,
          avatarColor,
        });
        onAuthSuccess(res);
      } else {
        const res = await api.login({
          identifier: username.trim(),
          password,
        });
        onAuthSuccess(res);
      }
    } catch (err) {
      setAuthError(err?.message || 'Authentication failed.');
    } finally {
      setAuthLoading(false);
    }
  };

  return (
    <div className="min-h-[100dvh] w-full flex flex-col justify-between p-4 sm:p-6 lg:p-8 pt-safe pb-safe animate-screen-in">
      {/* Top Bar */}
      <header className="w-full max-w-5xl mx-auto flex items-center justify-between gap-3">
        <BrandLogo
          size={40}
          appName={config?.appName || 'Duetto'}
          subtitle="Peer-to-Peer Live"
        />
        <div className="flex items-center gap-2">
          <div className="glass-card rounded-full px-3.5 py-1.5 flex items-center gap-2 text-xs sm:text-sm">
            <span
              className={`w-2 h-2 rounded-full ${
                connected ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
              }`}
            />
            <Users className="w-3.5 h-3.5 text-slate-300" />
            <span className="font-semibold text-white tabular-nums">
              {stats?.onlineUsers ?? 0}
            </span>
            <span className="text-slate-400 hidden xs:inline">online now</span>
          </div>
        </div>
      </header>

      {/* Main Split Card */}
      <main className="w-full max-w-5xl mx-auto my-auto py-6 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-center">
        {/* Hero Column */}
        <section className="lg:col-span-6 space-y-5 text-center lg:text-left">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full glass-card text-xs font-medium text-slate-200">
            <Sparkles className="w-3.5 h-3.5 text-cyan-300" />
            <span>100% Real Peer-to-Peer • Zero Bots • Free Forever</span>
          </div>

          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.08] text-white">
            Meet someone new in{' '}
            <span className="accent-text">real time.</span>
          </h1>

          <p className="text-sm sm:text-base text-slate-300 max-w-lg mx-auto lg:mx-0 leading-relaxed">
            {config?.tagline ||
              'Instant 1-on-1 audio or video calls with simultaneous live text chat. Powered by native WebRTC — private, direct, and built for real conversations.'}
          </p>

          <div className="grid grid-cols-3 gap-2.5 sm:gap-3 max-w-md mx-auto lg:mx-0 pt-1">
            {[
              { icon: Video, label: 'HD Video', sub: 'Split-screen' },
              { icon: Mic, label: 'Voice Mode', sub: 'Live rings' },
              { icon: MessageSquare, label: 'Side Chat', sub: 'Simultaneous' },
            ].map(({ icon: Icon, label, sub }) => (
              <div
                key={label}
                className="glass-card rounded-2xl p-3 flex flex-col items-center lg:items-start gap-1"
              >
                <Icon className="w-4 h-4 text-cyan-300" />
                <div className="text-xs sm:text-sm font-semibold text-white">
                  {label}
                </div>
                <div className="text-[11px] text-slate-400">{sub}</div>
              </div>
            ))}
          </div>
        </section>

        {/* Auth / Guest Glass Card */}
        <section className="lg:col-span-6 w-full max-w-md mx-auto">
          <div className="glass-card rounded-3xl p-5 sm:p-6 shadow-2xl border border-white/15">
            {config?.maintenanceMode && (
              <div className="mb-4 rounded-2xl border border-amber-400/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200 flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-amber-300" />
                <span>{config.maintenanceMessage}</span>
              </div>
            )}

            {/* Mode Tabs */}
            <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-black/30 border border-white/10 mb-5">
              {guestAllowed && (
                <button
                  type="button"
                  onClick={() => {
                    setTab('guest');
                    setAuthError('');
                  }}
                  className={`py-2 px-2 rounded-xl text-xs sm:text-sm font-semibold transition cursor-pointer ${
                    tab === 'guest'
                      ? 'accent-gradient text-white shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Guest
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setTab('login');
                  setAuthError('');
                }}
                className={`py-2 px-2 rounded-xl text-xs sm:text-sm font-semibold transition cursor-pointer ${
                  tab === 'login'
                    ? 'accent-gradient text-white shadow'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Login
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('signup');
                  setAuthError('');
                }}
                className={`py-2 px-2 rounded-xl text-xs sm:text-sm font-semibold transition cursor-pointer ${
                  tab === 'signup'
                    ? 'accent-gradient text-white shadow'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Sign Up
              </button>
            </div>

            {tab === 'guest' ? (
              <form onSubmit={handleGuestSubmit} className="space-y-4">
                {/* Avatar Preview & Color Picker */}
                <div className="flex items-center gap-4">
                  <div
                    className="w-16 h-16 rounded-2xl flex items-center justify-center text-2xl font-bold text-white shadow-lg shrink-0 transition-colors border border-white/20"
                    style={{ backgroundColor: avatarColor }}
                  >
                    {previewInitial}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-medium text-slate-300 mb-2">
                      Avatar Color
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {AVATAR_COLORS.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => setAvatarColor(hex)}
                          aria-label={`Select color ${hex}`}
                          className={`w-6 h-6 rounded-full transition cursor-pointer ${
                            avatarColor === hex
                              ? 'ring-2 ring-white ring-offset-2 ring-offset-[#0B0F19] scale-110'
                              : 'opacity-80 hover:opacity-100'
                          }`}
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-12 gap-2.5">
                  <div className="col-span-9">
                    <label
                      htmlFor="guest-name"
                      className="block text-xs font-medium text-slate-300 mb-1.5"
                    >
                      Display Name (optional)
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="guest-name"
                        type="text"
                        maxLength={28}
                        value={guestName}
                        onChange={(e) => setGuestName(e.target.value)}
                        placeholder="e.g. Alex, NightOwl..."
                        className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/60 transition"
                      />
                    </div>
                  </div>
                  <div className="col-span-3">
                    <label
                      htmlFor="guest-initial"
                      className="block text-xs font-medium text-slate-300 mb-1.5"
                    >
                      Initial
                    </label>
                    <input
                      id="guest-initial"
                      type="text"
                      maxLength={1}
                      value={customInitial}
                      onChange={(e) => setCustomInitial(e.target.value.toUpperCase())}
                      placeholder="G"
                      className="w-full text-center py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm font-bold text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/60 transition uppercase"
                    />
                  </div>
                </div>

                <label className="flex items-start gap-2.5 cursor-pointer select-none rounded-xl bg-white/[0.03] border border-white/10 p-3">
                  <input
                    type="checkbox"
                    checked={acceptedGuidelines}
                    onChange={(e) => setAcceptedGuidelines(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded accent-indigo-500 shrink-0"
                  />
                  <span className="text-xs text-slate-300 leading-relaxed">
                    I confirm I am <strong className="text-white">18+ years old</strong>{' '}
                    and agree to be respectful, avoid spam/harassment, and follow the
                    Community Guidelines.
                  </span>
                </label>

                <button
                  type="submit"
                  className="w-full py-3 rounded-2xl accent-gradient accent-glow text-white font-semibold text-sm sm:text-base flex items-center justify-center gap-2 hover:brightness-110 active:scale-[0.99] transition cursor-pointer"
                >
                  <span>Enter Lobby as Guest</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            ) : (
              <form onSubmit={handleAuthSubmit} className="space-y-3.5">
                <div>
                  <label
                    htmlFor="auth-username"
                    className="block text-xs font-medium text-slate-300 mb-1.5"
                  >
                    {tab === 'login' ? 'Username or Email' : 'Username'}
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="auth-username"
                      type="text"
                      required
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder={tab === 'login' ? 'alex or alex@mail.com' : 'alex_99'}
                      className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/60"
                    />
                  </div>
                </div>

                {tab === 'signup' && (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label
                          htmlFor="auth-display"
                          className="block text-xs font-medium text-slate-300 mb-1.5"
                        >
                          Display Name
                        </label>
                        <input
                          id="auth-display"
                          type="text"
                          maxLength={28}
                          value={displayName}
                          onChange={(e) => setDisplayName(e.target.value)}
                          placeholder="Alex"
                          className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/60"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="auth-email"
                          className="block text-xs font-medium text-slate-300 mb-1.5"
                        >
                          Email (optional)
                        </label>
                        <div className="relative">
                          <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            id="auth-email"
                            type="email"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="you@email.com"
                            className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/60"
                          />
                        </div>
                      </div>
                    </div>
                  </>
                )}

                <div>
                  <label
                    htmlFor="auth-password"
                    className="block text-xs font-medium text-slate-300 mb-1.5"
                  >
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="auth-password"
                      type="password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Min 6 characters"
                      className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/60"
                    />
                  </div>
                </div>

                {tab === 'signup' && (
                  <label className="flex items-start gap-2.5 cursor-pointer select-none rounded-xl bg-white/[0.03] border border-white/10 p-2.5">
                    <input
                      type="checkbox"
                      checked={acceptedGuidelines}
                      onChange={(e) => setAcceptedGuidelines(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded accent-indigo-500 shrink-0"
                    />
                    <span className="text-xs text-slate-300">
                      I am 18+ and accept the Community Guidelines.
                    </span>
                  </label>
                )}

                {authError && (
                  <div className="rounded-xl bg-rose-500/15 border border-rose-400/30 px-3 py-2 text-xs text-rose-200">
                    {authError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={authLoading}
                  className="w-full py-3 rounded-2xl accent-gradient accent-glow text-white font-semibold text-sm sm:text-base flex items-center justify-center gap-2 hover:brightness-110 active:scale-[0.99] transition disabled:opacity-60 cursor-pointer"
                >
                  {tab === 'login' ? (
                    <LogIn className="w-4 h-4" />
                  ) : (
                    <UserPlus className="w-4 h-4" />
                  )}
                  <span>
                    {authLoading
                      ? 'Please wait...'
                      : tab === 'login'
                      ? 'Sign In'
                      : 'Create Account'}
                  </span>
                </button>
              </form>
            )}
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="w-full max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <span>
          Direct encrypted WebRTC audio &amp; video • No recordings stored
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" />
          Google STUN + optional TURN
        </span>
      </footer>
    </div>
  );
}
