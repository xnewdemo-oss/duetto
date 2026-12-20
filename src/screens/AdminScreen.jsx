import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  CheckCircle2,
  Flag,
  Lock,
  Radio,
  RefreshCw,
  Save,
  Settings,
  Shield,
  Trash2,
  Users,
} from 'lucide-react';
import { api } from '../lib/api.js';
import { BrandLogo } from '../components/BrandLogo.jsx';
import { formatRelativeTime } from '../lib/historyStore.js';

const ADMIN_TOKEN_KEY = 'duetto_admin_token';

export function AdminScreen({ onBackHome, onConfigChanged, onNotify }) {
  const [token, setToken] = useState(() => sessionStorage.getItem(ADMIN_TOKEN_KEY) || '');
  const [passcode, setPasscode] = useState('');
  const [authError, setAuthError] = useState('');
  const [loading, setLoading] = useState(false);

  const [activeTab, setActiveTab] = useState('config'); // config | reports | bans
  const [metrics, setMetrics] = useState(null);
  const [configDraft, setConfigDraft] = useState(null);
  const [bannedWordsText, setBannedWordsText] = useState('');
  const [defaultTagsText, setDefaultTagsText] = useState('');
  const [reports, setReports] = useState([]);
  const [bans, setBans] = useState([]);
  const [saving, setSaving] = useState(false);

  // Manual ban form
  const [newBanType, setNewBanType] = useState('ip');
  const [newBanValue, setNewBanValue] = useState('');
  const [newBanReason, setNewBanReason] = useState('');

  const loadOverview = useCallback(
    async (activeToken = token) => {
      if (!activeToken) return;
      setLoading(true);
      try {
        const res = await api.adminOverview(activeToken);
        setMetrics(res.metrics);
        setConfigDraft(res.config);
        setBannedWordsText((res.config?.bannedWords || []).join(', '));
        setDefaultTagsText((res.config?.defaultTags || []).join(', '));
        setReports(res.reports || []);
        setBans(res.bans || []);
      } catch (err) {
        if (err.status === 401) {
          sessionStorage.removeItem(ADMIN_TOKEN_KEY);
          setToken('');
        } else {
          onNotify?.(err.message || 'Failed to load admin overview.', 'error');
        }
      } finally {
        setLoading(false);
      }
    },
    [onNotify, token]
  );

  useEffect(() => {
    if (token) {
      loadOverview(token);
      const timer = setInterval(() => loadOverview(token), 10_000);
      return () => clearInterval(timer);
    }
    return undefined;
  }, [token, loadOverview]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setAuthError('');
    setLoading(true);
    try {
      const res = await api.adminLogin(passcode);
      sessionStorage.setItem(ADMIN_TOKEN_KEY, res.token);
      setToken(res.token);
      setPasscode('');
    } catch (err) {
      setAuthError(err.message || 'Invalid passcode.');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveConfig = async (e) => {
    e.preventDefault();
    if (!configDraft) return;
    setSaving(true);
    try {
      const payload = {
        ...configDraft,
        bannedWords: bannedWordsText
          .split(',')
          .map((w) => w.trim())
          .filter(Boolean),
        defaultTags: defaultTagsText
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
      };
      const res = await api.adminUpdateConfig(token, payload);
      setConfigDraft(res.config);
      onConfigChanged?.(res.config);
      onNotify?.('Configuration saved and broadcast live!', 'success');
    } catch (err) {
      onNotify?.(err.message || 'Failed to save configuration.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleReportAction = async (reportId, action) => {
    try {
      await api.adminReportAction(token, reportId, { action });
      onNotify?.(`Report action "${action}" applied.`, 'success');
      loadOverview(token);
    } catch (err) {
      onNotify?.(err.message || 'Failed to apply moderation action.', 'error');
    }
  };

  const handleAddBan = async (e) => {
    e.preventDefault();
    if (!newBanValue.trim()) return;
    try {
      await api.adminAddBan(token, {
        type: newBanType,
        value: newBanValue.trim(),
        reason: newBanReason.trim() || 'Suspended by admin',
      });
      setNewBanValue('');
      setNewBanReason('');
      onNotify?.('Ban added and active sockets disconnected.', 'success');
      loadOverview(token);
    } catch (err) {
      onNotify?.(err.message || 'Failed to add ban.', 'error');
    }
  };

  const handleUnban = async (banId) => {
    try {
      await api.adminDeleteBan(token, banId);
      onNotify?.('Ban removed.', 'success');
      loadOverview(token);
    } catch (err) {
      onNotify?.(err.message || 'Failed to remove ban.', 'error');
    }
  };

  if (!token) {
    return (
      <div className="min-h-[100dvh] w-full flex flex-col items-center justify-center p-4 ambient-bg">
        <div className="w-full max-w-sm glass-card rounded-3xl p-6 space-y-5 shadow-2xl border border-white/15 animate-screen-in">
          <div className="flex flex-col items-center text-center gap-2">
            <div className="w-12 h-12 rounded-2xl accent-gradient flex items-center justify-center text-white shadow-lg">
              <Shield className="w-6 h-6" />
            </div>
            <h1 className="text-xl font-bold text-white">Admin CMS</h1>
            <p className="text-xs text-slate-400">
              Enter your admin passcode to manage configuration, moderation, and bans.
            </p>
          </div>

          <form onSubmit={handleLogin} className="space-y-3">
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                required
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="Admin passcode"
                className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/60"
              />
            </div>

            {authError && (
              <div className="text-xs text-rose-200 bg-rose-500/15 border border-rose-400/30 rounded-xl px-3 py-2">
                {authError}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 rounded-xl accent-gradient text-white text-sm font-semibold hover:brightness-110 transition cursor-pointer disabled:opacity-50"
            >
              {loading ? 'Verifying...' : 'Unlock Panel'}
            </button>
          </form>

          <button
            type="button"
            onClick={onBackHome}
            className="w-full py-2 text-xs text-slate-400 hover:text-white inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to {configDraft?.appName || 'Duetto'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] w-full ambient-bg p-4 sm:p-6 pb-safe">
      <div className="max-w-6xl mx-auto space-y-5 animate-screen-in">
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <BrandLogo
              size={38}
              appName={configDraft?.appName || 'Duetto'}
              subtitle="Admin CMS & Moderation"
            />
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => loadOverview(token)}
              className="glass-card hover:bg-white/10 px-3 py-2 rounded-xl text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={onBackHome}
              className="glass-card hover:bg-white/10 px-3 py-2 rounded-xl text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              App
            </button>
            <button
              type="button"
              onClick={() => {
                sessionStorage.removeItem(ADMIN_TOKEN_KEY);
                setToken('');
              }}
              className="px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-400/30 text-rose-200 hover:bg-rose-500/25 text-xs sm:text-sm font-medium cursor-pointer"
            >
              Lock
            </button>
          </div>
        </header>

        {/* Live Metrics */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            {
              label: 'Online Users',
              value: metrics?.onlineUsers ?? 0,
              icon: Users,
              color: 'text-emerald-300',
            },
            {
              label: 'Active 1-on-1 Rooms',
              value: metrics?.activeRooms ?? 0,
              icon: Radio,
              color: 'text-cyan-300',
            },
            {
              label: 'Users in Queue',
              value: metrics?.inQueue ?? 0,
              icon: RefreshCw,
              color: 'text-indigo-300',
            },
            {
              label: 'Reports (Pending)',
              value: `${metrics?.totalReports ?? 0} (${metrics?.pendingReports ?? 0})`,
              icon: Flag,
              color: 'text-rose-300',
            },
          ].map(({ label, value, icon: Icon, color }) => (
            <div key={label} className="glass-card rounded-2xl p-4 space-y-1.5">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>{label}</span>
                <Icon className={`w-4 h-4 ${color}`} />
              </div>
              <div className="text-2xl font-bold text-white tabular-nums">
                {value}
              </div>
            </div>
          ))}
        </section>

        {/* Tabs */}
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'config', label: 'Config & Theme', icon: Settings },
            {
              id: 'reports',
              label: `Reports (${metrics?.pendingReports ?? 0} pending)`,
              icon: Flag,
            },
            { id: 'bans', label: `Bans (${bans.length})`, icon: Ban },
          ].map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`px-4 py-2 rounded-xl text-sm font-medium inline-flex items-center gap-2 transition cursor-pointer ${
                activeTab === id
                  ? 'accent-gradient text-white shadow'
                  : 'glass-card text-slate-300 hover:bg-white/10'
              }`}
            >
              <Icon className="w-4 h-4" />
              {label}
            </button>
          ))}
        </div>

        {/* CONFIG TAB */}
        {activeTab === 'config' && configDraft && (
          <form onSubmit={handleSaveConfig} className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 glass-card rounded-3xl p-5 sm:p-6 space-y-4">
              <h2 className="text-base font-semibold text-white">
                Branding, Theme &amp; Matchmaking
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">App Name</label>
                  <input
                    type="text"
                    value={configDraft.appName}
                    onChange={(e) =>
                      setConfigDraft({ ...configDraft, appName: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-sm text-white focus:outline-none focus:border-cyan-400/60"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Theme Preset</label>
                  <select
                    value={configDraft.themePreset}
                    onChange={(e) =>
                      setConfigDraft({ ...configDraft, themePreset: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-xl bg-[#111728] border border-white/10 text-sm text-white focus:outline-none focus:border-cyan-400/60"
                  >
                    <option value="midnight">Midnight Glass (#0B0F19)</option>
                    <option value="oled">Deep OLED (#030407)</option>
                    <option value="slate">Frosted Slate (#0F172A)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">Tagline</label>
                <input
                  type="text"
                  value={configDraft.tagline}
                  onChange={(e) =>
                    setConfigDraft({ ...configDraft, tagline: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-sm text-white focus:outline-none focus:border-cyan-400/60"
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    Primary Accent
                  </label>
                  <input
                    type="color"
                    value={configDraft.accentColor}
                    onChange={(e) =>
                      setConfigDraft({ ...configDraft, accentColor: e.target.value })
                    }
                    className="w-full h-10 rounded-xl bg-white/5 border border-white/10 cursor-pointer p-1"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    Secondary Accent
                  </label>
                  <input
                    type="color"
                    value={configDraft.accentSecondary}
                    onChange={(e) =>
                      setConfigDraft({
                        ...configDraft,
                        accentSecondary: e.target.value,
                      })
                    }
                    className="w-full h-10 rounded-xl bg-white/5 border border-white/10 cursor-pointer p-1"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    Queue Fallback (s)
                  </label>
                  <input
                    type="number"
                    min={2}
                    max={60}
                    value={configDraft.queueFallbackSeconds}
                    onChange={(e) =>
                      setConfigDraft({
                        ...configDraft,
                        queueFallbackSeconds: Number(e.target.value),
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-sm text-white focus:outline-none focus:border-cyan-400/60"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    Max Msg / 10s
                  </label>
                  <input
                    type="number"
                    min={2}
                    max={60}
                    value={configDraft.maxMessagesPer10s}
                    onChange={(e) =>
                      setConfigDraft({
                        ...configDraft,
                        maxMessagesPer10s: Number(e.target.value),
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-sm text-white focus:outline-none focus:border-cyan-400/60"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">
                  Default Topic Tags (comma-separated)
                </label>
                <input
                  type="text"
                  value={defaultTagsText}
                  onChange={(e) => setDefaultTagsText(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-sm text-white focus:outline-none focus:border-cyan-400/60"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">
                  Banned Words Filter (comma-separated)
                </label>
                <textarea
                  rows={2}
                  value={bannedWordsText}
                  onChange={(e) => setBannedWordsText(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-sm text-white focus:outline-none focus:border-cyan-400/60 resize-none"
                />
              </div>

              {/* Maintenance Mode */}
              <div className="rounded-2xl border border-amber-400/25 bg-amber-500/10 p-4 space-y-2.5">
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="inline-flex items-center gap-2 text-sm font-semibold text-amber-100">
                    <AlertTriangle className="w-4 h-4 text-amber-300" />
                    Maintenance Mode
                  </span>
                  <input
                    type="checkbox"
                    checked={Boolean(configDraft.maintenanceMode)}
                    onChange={(e) =>
                      setConfigDraft({
                        ...configDraft,
                        maintenanceMode: e.target.checked,
                      })
                    }
                    className="h-4 w-4 accent-amber-400"
                  />
                </label>
                <input
                  type="text"
                  value={configDraft.maintenanceMessage}
                  onChange={(e) =>
                    setConfigDraft({
                      ...configDraft,
                      maintenanceMessage: e.target.value,
                    })
                  }
                  placeholder="Maintenance banner message..."
                  className="w-full px-3 py-2 rounded-xl bg-black/30 border border-white/10 text-xs text-white focus:outline-none"
                />
              </div>
            </div>

            {/* Feature Flags */}
            <div className="lg:col-span-5 glass-card rounded-3xl p-5 sm:p-6 flex flex-col justify-between gap-5">
              <div className="space-y-3">
                <h2 className="text-base font-semibold text-white">
                  Feature Flags (All Free by Default)
                </h2>
                <p className="text-xs text-slate-400">
                  Toggle core features or future freemium/pro gating flags instantaneously.
                </p>

                <div className="space-y-2.5 pt-1">
                  {[
                    ['videoModeEnabled', 'Video + Audio Mode'],
                    ['audioModeEnabled', 'Audio Only Mode'],
                    ['guestModeEnabled', 'Guest Entry (No Signup)'],
                    ['customTagsEnabled', 'Custom Topic Tags'],
                    ['chatEnabled', 'Simultaneous Live Text Chat'],
                    ['proGatingEnabled', 'Pro Tier Gating (Future)'],
                    ['proTagFiltering', 'Pro-Only Tag Filtering (Future)'],
                    ['proAdFreeBadge', 'Pro Supporter Badge (Future)'],
                  ].map(([key, label]) => (
                    <label
                      key={key}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-white/[0.04] border border-white/10 cursor-pointer hover:bg-white/[0.07] transition"
                    >
                      <span className="text-xs sm:text-sm text-slate-200">{label}</span>
                      <input
                        type="checkbox"
                        checked={Boolean(configDraft.featureFlags?.[key])}
                        onChange={(e) =>
                          setConfigDraft({
                            ...configDraft,
                            featureFlags: {
                              ...configDraft.featureFlags,
                              [key]: e.target.checked,
                            },
                          })
                        }
                        className="h-4 w-4 accent-indigo-500"
                      />
                    </label>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={saving}
                className="w-full py-3 rounded-2xl accent-gradient accent-glow-sm text-white font-semibold text-sm inline-flex items-center justify-center gap-2 hover:brightness-110 transition cursor-pointer disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                {saving ? 'Saving...' : 'Save & Broadcast Live'}
              </button>
            </div>
          </form>
        )}

        {/* REPORTS TAB */}
        {activeTab === 'reports' && (
          <section className="space-y-3">
            {reports.length === 0 ? (
              <div className="glass-card rounded-3xl p-10 text-center text-slate-400">
                <CheckCircle2 className="w-8 h-8 mx-auto mb-2 text-emerald-400 opacity-70" />
                <div className="text-sm font-medium text-white">No reports yet</div>
                <p className="text-xs mt-1">Submitted user reports will appear here.</p>
              </div>
            ) : (
              reports.map((report) => (
                <div
                  key={report.id}
                  className="glass-card rounded-2xl p-4 sm:p-5 space-y-3 border border-white/10"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-500/20 border border-rose-400/35 text-rose-200">
                          {report.reason}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                            report.status === 'pending'
                              ? 'bg-amber-500/20 text-amber-200'
                              : 'bg-white/10 text-slate-400'
                          }`}
                        >
                          {report.status}
                          {report.actionTaken ? ` (${report.actionTaken})` : ''}
                        </span>
                        <span className="text-xs text-slate-400 font-mono">
                          {report.roomId}
                        </span>
                      </div>
                      <div className="text-xs text-slate-300">
                        Reported:{' '}
                        <strong className="text-white">
                          {report.reported?.displayName || 'Unknown'}
                        </strong>{' '}
                        <span className="text-slate-500 font-mono">
                          (IP: {report.reported?.ip || 'n/a'}
                          {report.reported?.userId
                            ? ` • ID: ${report.reported.userId}`
                            : ''}
                          )
                        </span>
                      </div>
                    </div>
                    <span className="text-xs text-slate-500">
                      {formatRelativeTime(report.createdAt)}
                    </span>
                  </div>

                  {(report.details || report.messageContext) && (
                    <div className="rounded-xl bg-black/25 border border-white/10 p-3 text-xs space-y-1 text-slate-300">
                      {report.details && (
                        <div>
                          <span className="text-slate-400">Details: </span>
                          {report.details}
                        </div>
                      )}
                      {report.messageContext && (
                        <div>
                          <span className="text-slate-400">Flagged msg: </span>
                          <span className="italic">“{report.messageContext}”</span>
                        </div>
                      )}
                    </div>
                  )}

                  {report.status === 'pending' && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handleReportAction(report.id, 'dismiss')}
                        className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-slate-200 cursor-pointer"
                      >
                        Dismiss
                      </button>
                      <button
                        type="button"
                        onClick={() => handleReportAction(report.id, 'warn')}
                        className="px-3 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/30 text-xs font-medium text-amber-100 cursor-pointer"
                      >
                        Warn
                      </button>
                      <button
                        type="button"
                        onClick={() => handleReportAction(report.id, 'ban-user')}
                        className="px-3 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/30 text-xs font-medium text-rose-100 cursor-pointer"
                      >
                        Ban User ID
                      </button>
                      <button
                        type="button"
                        onClick={() => handleReportAction(report.id, 'ban-ip')}
                        className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-xs font-semibold text-white cursor-pointer"
                      >
                        Ban IP
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </section>
        )}

        {/* BANS TAB */}
        {activeTab === 'bans' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <form
              onSubmit={handleAddBan}
              className="lg:col-span-4 glass-card rounded-3xl p-5 space-y-3 h-fit"
            >
              <h2 className="text-base font-semibold text-white">Add Manual Ban</h2>
              <select
                value={newBanType}
                onChange={(e) => setNewBanType(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#111728] border border-white/10 text-sm text-white"
              >
                <option value="ip">IP Address</option>
                <option value="userId">User ID</option>
                <option value="guestId">Guest ID</option>
              </select>
              <input
                type="text"
                required
                value={newBanValue}
                onChange={(e) => setNewBanValue(e.target.value)}
                placeholder={newBanType === 'ip' ? 'e.g. 203.0.113.5' : 'usr_...'}
                className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-sm text-white placeholder:text-slate-500"
              />
              <input
                type="text"
                value={newBanReason}
                onChange={(e) => setNewBanReason(e.target.value)}
                placeholder="Reason (optional)"
                className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-sm text-white placeholder:text-slate-500"
              />
              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-rose-500 hover:bg-rose-600 text-white text-sm font-semibold cursor-pointer"
              >
                Ban Now
              </button>
            </form>

            <div className="lg:col-span-8 space-y-2.5">
              {bans.length === 0 ? (
                <div className="glass-card rounded-3xl p-10 text-center text-slate-400">
                  <Ban className="w-8 h-8 mx-auto mb-2 opacity-40" />
                  <div className="text-sm font-medium text-white">No active bans</div>
                </div>
              ) : (
                bans.map((ban) => (
                  <div
                    key={ban.id}
                    className="glass-card rounded-2xl p-4 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="px-2 py-0.5 rounded-md bg-rose-500/20 text-[11px] font-semibold text-rose-200 uppercase">
                          {ban.type}
                        </span>
                        <span className="text-sm font-mono text-white truncate">
                          {ban.value}
                        </span>
                      </div>
                      <div className="text-xs text-slate-400 mt-1">
                        {ban.reason} • {formatRelativeTime(ban.createdAt)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleUnban(ban.id)}
                      className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-emerald-500/25 hover:text-emerald-200 text-xs font-medium inline-flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Unban
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
