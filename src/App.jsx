import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './lib/api.js';
import { createSocket } from './lib/socket.js';
import {
  clearGuestHistory,
  loadGuestHistory,
  saveGuestHistoryItem,
} from './lib/historyStore.js';
import { useWebRTC } from './hooks/useWebRTC.js';
import { Toast } from './components/Toast.jsx';
import { EntryScreen } from './screens/EntryScreen.jsx';
import { LobbyScreen } from './screens/LobbyScreen.jsx';
import { SearchingScreen } from './screens/SearchingScreen.jsx';
import { ActiveCallScreen } from './screens/ActiveCallScreen.jsx';
import { HistoryDrawer } from './screens/HistoryDrawer.jsx';
import { AdminScreen } from './screens/AdminScreen.jsx';

const USER_TOKEN_KEY = 'duetto_user_token';
const GUEST_ID_KEY = 'duetto_guest_id';

function hexToRgb(hex) {
  const clean = String(hex || '').replace('#', '');
  if (clean.length !== 6) return '99, 102, 241';
  const num = parseInt(clean, 16);
  if (Number.isNaN(num)) return '99, 102, 241';
  return `${(num >> 16) & 255}, ${(num >> 8) & 255}, ${num & 255}`;
}

function getOrCreateGuestId() {
  try {
    let existing = localStorage.getItem(GUEST_ID_KEY);
    if (!existing) {
      existing = `gst_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
      localStorage.setItem(GUEST_ID_KEY, existing);
    }
    return existing;
  } catch {
    return `gst_${Math.random().toString(36).slice(2, 10)}`;
  }
}

export default function App() {
  const [route, setRoute] = useState(() =>
    window.location.pathname.startsWith('/admin') ? 'admin' : 'app'
  );
  const [screen, setScreen] = useState('entry'); // entry | lobby | searching | call

  const [config, setConfig] = useState({
    appName: 'Duetto',
    tagline: 'Real people. Instant voice, video & live chat.',
    accentColor: '#6366F1',
    accentSecondary: '#22D3EE',
    themePreset: 'midnight',
    maintenanceMode: false,
    maintenanceMessage: '',
    queueFallbackSeconds: 6,
    maxMessagesPer10s: 12,
    maxMessageLength: 500,
    defaultTags: ['Music', 'Gaming', 'Coding', 'Movies', 'Late Night Talk', 'Study', 'Casual'],
    featureFlags: {
      videoModeEnabled: true,
      audioModeEnabled: true,
      guestModeEnabled: true,
      customTagsEnabled: true,
      chatEnabled: true,
    },
  });

  const [stats, setStats] = useState({ onlineUsers: 0, activeRooms: 0, inQueue: 0 });
  const [socketConnected, setSocketConnected] = useState(false);
  const [socket, setSocket] = useState(null);

  const [authToken, setAuthToken] = useState(() => localStorage.getItem(USER_TOKEN_KEY) || '');
  const [userProfile, setUserProfile] = useState(null);

  const [mode, setMode] = useState('video');
  const [selectedTags, setSelectedTags] = useState([]);
  const [fallbackNotice, setFallbackNotice] = useState('');

  const [activeMatch, setActiveMatch] = useState(null);
  const [messages, setMessages] = useState([]);
  const [partnerTyping, setPartnerTyping] = useState(false);

  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState([]);

  const [toast, setToast] = useState(null);
  const toastTimerRef = useRef(null);
  const activeMatchRef = useRef(null);
  const messagesRef = useRef([]);
  const userProfileRef = useRef(null);
  const autoRequeueRef = useRef(false);

  activeMatchRef.current = activeMatch;
  messagesRef.current = messages;
  userProfileRef.current = userProfile;

  const notify = useCallback((message, type = 'info') => {
    setToast({ message, type, id: Date.now() });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 4000);
  }, []);

  // Apply dynamic theme from CMS config
  useEffect(() => {
    const root = document.documentElement;
    if (config.accentColor) {
      root.style.setProperty('--accent', config.accentColor);
      root.style.setProperty('--accent-rgb', hexToRgb(config.accentColor));
    }
    if (config.accentSecondary) {
      root.style.setProperty('--accent-2', config.accentSecondary);
      root.style.setProperty('--accent-2-rgb', hexToRgb(config.accentSecondary));
    }
    root.dataset.theme = config.themePreset || 'midnight';
    if (config.appName) {
      document.title = `${config.appName} — Live 1-on-1 Audio, Video & Chat`;
    }
  }, [config]);

  // Listen to browser back/forward for /admin vs /
  useEffect(() => {
    const onPop = () => {
      setRoute(window.location.pathname.startsWith('/admin') ? 'admin' : 'app');
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = useCallback((target) => {
    const nextPath = target === 'admin' ? '/admin' : '/';
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setRoute(target);
  }, []);

  // Load initial public config + restore logged-in session if token exists
  useEffect(() => {
    api
      .getPublicConfig()
      .then((res) => {
        if (res?.config) setConfig((prev) => ({ ...prev, ...res.config }));
        if (res?.stats) setStats(res.stats);
      })
      .catch(() => {});

    if (authToken) {
      api
        .me(authToken)
        .then((res) => {
          if (res?.user) {
            setUserProfile({ ...res.user, isGuest: false });
            setScreen('lobby');
          }
        })
        .catch(() => {
          localStorage.removeItem(USER_TOKEN_KEY);
          setAuthToken('');
        });
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Initialize Socket.io connection
  useEffect(() => {
    const s = createSocket();
    setSocket(s);

    s.on('connect', () => {
      setSocketConnected(true);
      if (userProfileRef.current) {
        s.emit('register-profile', userProfileRef.current);
      }
    });
    s.on('disconnect', () => {
      setSocketConnected(false);
    });
    s.on('online-stats', (data) => {
      if (data) setStats(data);
    });
    s.on('config-updated', (cfg) => {
      if (cfg) setConfig((prev) => ({ ...prev, ...cfg }));
    });
    s.on('banned-notice', (payload) => {
      notify(payload?.reason || 'Your access has been suspended.', 'error');
    });
    s.on('moderation-warning', (payload) => {
      notify(
        payload?.message || 'Please follow the community guidelines.',
        'warning'
      );
    });

    return () => {
      s.disconnect();
    };
  }, [notify]);

  const handleRemoteSwitchedAudio = useCallback(() => {
    setMessages((prev) => [
      ...prev,
      {
        id: `sys_${Date.now()}`,
        system: true,
        text: 'Switched to Audio Only mode',
        timestamp: Date.now(),
      },
    ]);
    notify('Partner switched call to Audio Only.', 'info');
  }, [notify]);

  const handleMediaError = useCallback(
    (msg) => {
      notify(msg, 'warning');
    },
    [notify]
  );

  const webrtc = useWebRTC({
    socket,
    onRemoteSwitchedAudio: handleRemoteSwitchedAudio,
    onMediaError: handleMediaError,
  });

  const webrtcRef = useRef(webrtc);
  webrtcRef.current = webrtc;

  const saveGuestSessionSnapshot = useCallback(() => {
    const match = activeMatchRef.current;
    const profile = userProfileRef.current;
    if (!match || !profile?.isGuest) return;
    const durationSeconds = Math.max(
      0,
      Math.round((Date.now() - (match.startedAt || Date.now())) / 1000)
    );
    const transcript = messagesRef.current
      .filter((m) => !m.system)
      .slice(-60)
      .map((m) => ({
        self: Boolean(m.self),
        senderName: m.senderName || (m.self ? profile.displayName : match.partner?.displayName),
        text: m.text,
        timestamp: m.timestamp,
      }));
    saveGuestHistoryItem({
      id: `gst_hist_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      mode: match.mode,
      sharedTags: match.sharedTags || [],
      partnerName: match.partner?.displayName || 'Stranger',
      partnerColor: match.partner?.avatarColor || '#22D3EE',
      partnerInitial: match.partner?.avatarInitial || 'S',
      startedAt: new Date(match.startedAt || Date.now()).toISOString(),
      durationSeconds,
      messageCount: transcript.length,
      transcript,
    });
  }, []);

  const enterQueue = useCallback(
    (targetMode = mode, targetTags = selectedTags) => {
      if (!socket || !userProfileRef.current) return;
      setFallbackNotice('');
      setMessages([]);
      setPartnerTyping(false);
      setActiveMatch(null);
      setScreen('searching');

      socket.emit(
        'join-queue',
        {
          mode: targetMode,
          tags: targetTags,
          profile: userProfileRef.current,
        },
        (res) => {
          if (res && !res.ok) {
            notify(res.error || 'Could not join matchmaking queue.', 'error');
            setScreen('lobby');
          }
        }
      );
    },
    [mode, notify, selectedTags, socket]
  );

  // Wire matchmaking & chat Socket.io events
  useEffect(() => {
    if (!socket) return undefined;

    const handleQueueFallback = (data) => {
      setFallbackNotice(data?.message || 'Searching all available peers...');
    };

    const handleMatchFound = async (payload) => {
      autoRequeueRef.current = false;
      setFallbackNotice('');
      setMessages([
        {
          id: `sys_match_${Date.now()}`,
          system: true,
          text:
            payload.sharedTags?.length > 0
              ? `Matched on: ${payload.sharedTags.join(', ')}`
              : 'Connected with a random peer',
          timestamp: Date.now(),
        },
      ]);
      setPartnerTyping(false);
      setActiveMatch(payload);
      setScreen('call');

      await webrtcRef.current.startCall({
        roomId: payload.roomId,
        mode: payload.mode,
        initiator: payload.initiator,
      });
    };

    const handlePartnerLeft = ({ reason }) => {
      saveGuestSessionSnapshot();
      webrtcRef.current.cleanupPeerConnection({ stopLocal: true });
      setActiveMatch(null);
      setPartnerTyping(false);

      const reasonLabel =
        reason === 'next'
          ? 'Stranger skipped to the next match.'
          : reason === 'reported'
          ? 'Call ended.'
          : 'Stranger disconnected.';
      notify(reasonLabel, 'info');

      // Re-enter queue smoothly so user doesn't get stranded
      enterQueue();
    };

    const handleChatMessage = (msg) => {
      setMessages((prev) => [...prev, msg]);
    };

    const handlePartnerTyping = ({ isTyping }) => {
      setPartnerTyping(Boolean(isTyping));
    };

    socket.on('queue-fallback', handleQueueFallback);
    socket.on('match-found', handleMatchFound);
    socket.on('partner-left', handlePartnerLeft);
    socket.on('chat-message', handleChatMessage);
    socket.on('partner-typing', handlePartnerTyping);

    return () => {
      socket.off('queue-fallback', handleQueueFallback);
      socket.off('match-found', handleMatchFound);
      socket.off('partner-left', handlePartnerLeft);
      socket.off('chat-message', handleChatMessage);
      socket.off('partner-typing', handlePartnerTyping);
    };
  }, [enterQueue, notify, saveGuestSessionSnapshot, socket]);

  // History loader
  const refreshHistory = useCallback(async () => {
    if (userProfile && !userProfile.isGuest && authToken) {
      try {
        const res = await api.getHistory(authToken);
        setHistory(res.history || []);
      } catch {
        setHistory([]);
      }
    } else {
      setHistory(loadGuestHistory());
    }
  }, [authToken, userProfile]);

  const handleOpenHistory = () => {
    refreshHistory();
    setHistoryOpen(true);
  };

  const handleClearHistory = async () => {
    if (userProfile && !userProfile.isGuest && authToken) {
      try {
        await api.clearHistory(authToken);
        setHistory([]);
        notify('Account history cleared.', 'success');
      } catch {
        notify('Could not clear history.', 'error');
      }
    } else {
      clearGuestHistory();
      setHistory([]);
      notify('Local guest history cleared.', 'success');
    }
  };

  // Entry handlers
  const handleEnterGuest = ({ displayName, avatarColor, avatarInitial }) => {
    const profile = {
      guestId: getOrCreateGuestId(),
      userId: null,
      displayName,
      avatarColor,
      avatarInitial,
      isGuest: true,
    };
    setUserProfile(profile);
    socket?.emit('register-profile', profile);
    setScreen('lobby');
  };

  const handleAuthSuccess = ({ token, user }) => {
    localStorage.setItem(USER_TOKEN_KEY, token);
    setAuthToken(token);
    const profile = { ...user, isGuest: false };
    setUserProfile(profile);
    socket?.emit('register-profile', profile);
    setScreen('lobby');
    notify(`Welcome, ${user.displayName}!`, 'success');
  };

  const handleSignOut = () => {
    webrtc.cleanupPeerConnection({ stopLocal: true });
    socket?.emit('leave-call', { reason: 'left' });
    localStorage.removeItem(USER_TOKEN_KEY);
    setAuthToken('');
    setUserProfile(null);
    setActiveMatch(null);
    setMessages([]);
    setScreen('entry');
  };

  // Matchmaking & Call actions
  const handleCancelSearch = () => {
    socket?.emit('cancel-search');
    setFallbackNotice('');
    setScreen('lobby');
  };

  const handleNext = () => {
    saveGuestSessionSnapshot();
    webrtc.cleanupPeerConnection({ stopLocal: true });
    autoRequeueRef.current = true;
    socket?.emit('leave-call', { reason: 'next' }, () => {
      if (autoRequeueRef.current) {
        autoRequeueRef.current = false;
        enterQueue();
      }
    });
    // Fallback in case ack is delayed
    setTimeout(() => {
      if (autoRequeueRef.current) {
        autoRequeueRef.current = false;
        enterQueue();
      }
    }, 350);
  };

  const handleEndCall = () => {
    saveGuestSessionSnapshot();
    webrtc.cleanupPeerConnection({ stopLocal: true });
    socket?.emit('leave-call', { reason: 'left' });
    setActiveMatch(null);
    setMessages([]);
    setPartnerTyping(false);
    setScreen('lobby');
  };

  const handleSendMessage = (text) => {
    if (!socket || !activeMatch?.roomId) return;
    socket.emit('chat-message', { roomId: activeMatch.roomId, text }, (res) => {
      if (res && !res.ok) {
        notify(res.error || 'Message could not be sent.', 'warning');
      } else if (res?.filtered) {
        notify('Some words in your message were filtered.', 'info');
      }
    });
  };

  const handleTypingChange = (isTyping) => {
    if (!socket || !activeMatch?.roomId) return;
    socket.emit(isTyping ? 'typing-start' : 'typing-stop', {
      roomId: activeMatch.roomId,
    });
  };

  const handleReport = ({ reason, details, messageContext }) => {
    return new Promise((resolve) => {
      if (!socket || !activeMatch?.roomId) {
        resolve();
        return;
      }
      saveGuestSessionSnapshot();
      socket.emit(
        'report-user',
        { roomId: activeMatch.roomId, reason, details, messageContext },
        (res) => {
          webrtc.cleanupPeerConnection({ stopLocal: true });
          if (res?.ok) {
            notify('Report submitted. Searching for someone new...', 'success');
          } else {
            notify(res?.error || 'Could not submit report.', 'error');
          }
          enterQueue();
          resolve();
        }
      );
    });
  };

  return (
    <div className="min-h-[100dvh] w-full ambient-bg text-slate-100">
      <Toast toast={toast} onDismiss={() => setToast(null)} />

      {route === 'admin' ? (
        <AdminScreen
          onBackHome={() => navigate('app')}
          onConfigChanged={(updated) => setConfig((prev) => ({ ...prev, ...updated }))}
          onNotify={notify}
        />
      ) : screen === 'entry' ? (
        <EntryScreen
          config={config}
          stats={stats}
          connected={socketConnected}
          onEnterGuest={handleEnterGuest}
          onAuthSuccess={handleAuthSuccess}
          onNotify={notify}
        />
      ) : screen === 'lobby' ? (
        <LobbyScreen
          config={config}
          stats={stats}
          userProfile={userProfile}
          mode={mode}
          setMode={setMode}
          selectedTags={selectedTags}
          setSelectedTags={setSelectedTags}
          onStartMatching={() => enterQueue(mode, selectedTags)}
          onOpenHistory={handleOpenHistory}
          onSignOut={handleSignOut}
          onNotify={notify}
        />
      ) : screen === 'searching' ? (
        <SearchingScreen
          config={config}
          stats={stats}
          mode={mode}
          selectedTags={selectedTags}
          fallbackNotice={fallbackNotice}
          onCancel={handleCancelSearch}
        />
      ) : (
        <ActiveCallScreen
          config={config}
          match={activeMatch}
          userProfile={userProfile}
          webrtc={webrtc}
          messages={messages}
          partnerTyping={partnerTyping}
          onSendMessage={handleSendMessage}
          onTypingChange={handleTypingChange}
          onNext={handleNext}
          onEndCall={handleEndCall}
          onReport={handleReport}
        />
      )}

      <HistoryDrawer
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        userProfile={userProfile}
        history={history}
        onClearHistory={handleClearHistory}
      />
    </div>
  );
}
