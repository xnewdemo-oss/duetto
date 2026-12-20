import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';

const DEFAULT_ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

export function useWebRTC({ socket, onRemoteSwitchedAudio, onMediaError }) {
  const pcRef = useRef(null);
  const localStreamRef = useRef(null);
  const remoteStreamRef = useRef(null);
  const activeRoomRef = useRef(null);
  const iceQueueRef = useRef([]);
  const pendingOfferRef = useRef(null);
  const iceTimeoutRef = useRef(null);
  const iceServersRef = useRef(DEFAULT_ICE_SERVERS);
  const facingModeRef = useRef('user');
  const activeModeRef = useRef('video');
  const isInitiatorRef = useRef(false);

  const [localStream, setLocalStream] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);
  const [iceState, setIceState] = useState('new'); // new | checking | connected | completed | disconnected | failed | closed
  const [isMuted, setIsMuted] = useState(false);
  const [isCameraOff, setIsCameraOff] = useState(false);
  const [facingMode, setFacingMode] = useState('user');
  const [hasTurn, setHasTurn] = useState(false);
  const [activeMode, setActiveMode] = useState('video');

  // Fetch STUN + optional env TURN config once on mount
  useEffect(() => {
    let cancelled = false;
    api
      .getIceServers()
      .then((res) => {
        if (cancelled) return;
        if (Array.isArray(res?.iceServers) && res.iceServers.length > 0) {
          iceServersRef.current = res.iceServers;
        }
        setHasTurn(Boolean(res?.hasTurn));
      })
      .catch(() => {
        if (!cancelled) {
          iceServersRef.current = DEFAULT_ICE_SERVERS;
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  /**
   * Dedicated race-condition-safe teardown:
   * Clears listeners, stops tracks, closes RTCPeerConnection, resets remote UI state.
   */
  const cleanupPeerConnection = useCallback(({ stopLocal = true } = {}) => {
    if (iceTimeoutRef.current) {
      clearTimeout(iceTimeoutRef.current);
      iceTimeoutRef.current = null;
    }

    const pc = pcRef.current;
    if (pc) {
      pc.ontrack = null;
      pc.onicecandidate = null;
      pc.oniceconnectionstatechange = null;
      pc.onconnectionstatechange = null;
      pc.onnegotiationneeded = null;
      try {
        pc.getSenders().forEach((sender) => {
          try {
            if (sender.track && stopLocal) {
              sender.track.stop();
            }
          } catch {}
        });
        pc.close();
      } catch {}
      pcRef.current = null;
    }

    if (remoteStreamRef.current) {
      remoteStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
      remoteStreamRef.current = null;
    }

    if (stopLocal && localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
      localStreamRef.current = null;
      setLocalStream(null);
      setIsMuted(false);
      setIsCameraOff(false);
    }

    iceQueueRef.current = [];
    pendingOfferRef.current = null;
    activeRoomRef.current = null;
    isInitiatorRef.current = false;
    setRemoteStream(null);
    setIceState('new');
  }, []);

  const acquireLocalMedia = useCallback(async (mode, preferredFacing = 'user') => {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error(
        'Camera/Microphone API requires HTTPS (or localhost) in a modern browser.'
      );
    }

    const constraints = {
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video:
        mode === 'video'
          ? {
              facingMode: { ideal: preferredFacing },
              width: { ideal: 1280 },
              height: { ideal: 720 },
              frameRate: { ideal: 30, max: 30 },
            }
          : false,
    };

    try {
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      return stream;
    } catch (err) {
      // Graceful fallback if video camera fails or is busy in video mode
      if (mode === 'video') {
        const audioOnlyStream = await navigator.mediaDevices.getUserMedia({
          audio: constraints.audio,
          video: false,
        });
        onMediaError?.(
          'Camera unavailable — joined with microphone audio only.'
        );
        return audioOnlyStream;
      }
      throw err;
    }
  }, [onMediaError]);

  const flushIceQueue = useCallback(async (pc, roomId) => {
    if (!pc || !pc.remoteDescription) return;
    const remaining = [];
    while (iceQueueRef.current.length > 0) {
      const item = iceQueueRef.current.shift();
      const targetRoom = item?.roomId;
      const candidate = item?.candidate || item;
      if (targetRoom && roomId && targetRoom !== roomId) continue;
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // Ignore stale candidates from prior negotiation
      }
    }
    iceQueueRef.current = remaining;
  }, []);

  const answerOffer = useCallback(
    async (pc, roomId, sdp) => {
      if (!pc || activeRoomRef.current !== roomId || !sdp || !socket) return;
      try {
        // Handle rare glare cleanly if both sides sent an offer simultaneously
        if (pc.signalingState !== 'stable') {
          await Promise.all([
            pc.setLocalDescription({ type: 'rollback' }),
            pc.setRemoteDescription(new RTCSessionDescription(sdp)),
          ]);
        } else {
          await pc.setRemoteDescription(new RTCSessionDescription(sdp));
        }
        await flushIceQueue(pc, roomId);
        const answer = await pc.createAnswer();
        if (activeRoomRef.current !== roomId) return;
        await pc.setLocalDescription(answer);
        socket.emit('webrtc-answer', {
          roomId,
          sdp: pc.localDescription,
        });
      } catch {
        setIceState('failed');
      }
    },
    [flushIceQueue, socket]
  );

  const startCall = useCallback(
    async ({ roomId, mode, initiator }) => {
      // Preserve any early offer/ICE candidates that already arrived for THIS roomId
      const savedOffer =
        pendingOfferRef.current?.roomId === roomId ? pendingOfferRef.current : null;
      const savedIce = iceQueueRef.current.filter(
        (item) => item?.roomId === roomId
      );

      // Always wipe any leftover connection first before starting a new match
      cleanupPeerConnection({ stopLocal: true });

      if (savedOffer) pendingOfferRef.current = savedOffer;
      if (savedIce.length > 0) iceQueueRef.current = savedIce;

      activeRoomRef.current = roomId;
      activeModeRef.current = mode;
      isInitiatorRef.current = Boolean(initiator);
      setActiveMode(mode);
      setIceState('checking');

      let stream = null;
      try {
        stream = await acquireLocalMedia(mode, facingModeRef.current);
      } catch (err) {
        // Continue with receive-only peer connection so the user can still see/hear partner
        stream = new MediaStream();
        onMediaError?.(
          err?.message ||
            'Mic/Camera unavailable — joining in view-only mode.'
        );
      }

      // Guard if user hit Next/Cancel while getUserMedia prompt was open
      if (activeRoomRef.current !== roomId) {
        stream.getTracks().forEach((t) => t.stop());
        return false;
      }

      localStreamRef.current = stream;
      setLocalStream(stream);
      const hasAudioTrack = stream.getAudioTracks().length > 0;
      const hasVideoTrack = stream.getVideoTracks().length > 0;
      setIsMuted(!hasAudioTrack);
      setIsCameraOff(!hasVideoTrack);

      const pc = new RTCPeerConnection({
        iceServers: iceServersRef.current,
        iceCandidatePoolSize: 4,
      });
      pcRef.current = pc;

      const remote = new MediaStream();
      remoteStreamRef.current = remote;
      setRemoteStream(remote);

      stream.getTracks().forEach((track) => {
        pc.addTrack(track, stream);
      });

      // Ensure initiator negotiates recvonly tracks when local hardware is missing/busy
      if (initiator) {
        if (!hasAudioTrack) {
          try {
            pc.addTransceiver('audio', { direction: 'recvonly' });
          } catch {}
        }
        if (mode === 'video' && !hasVideoTrack) {
          try {
            pc.addTransceiver('video', { direction: 'recvonly' });
          } catch {}
        }
      }

      const refreshRemoteStream = () => {
        if (activeRoomRef.current !== roomId || !remoteStreamRef.current) return;
        setRemoteStream(new MediaStream(remoteStreamRef.current.getTracks()));
      };

      pc.ontrack = (event) => {
        if (activeRoomRef.current !== roomId) return;
        const incomingTracks = event.streams?.[0]?.getTracks() || (event.track ? [event.track] : []);
        incomingTracks.forEach((track) => {
          if (!remote.getTracks().some((t) => t.id === track.id)) {
            remote.addTrack(track);
            track.onunmute = refreshRemoteStream;
            track.onmute = refreshRemoteStream;
            track.onended = refreshRemoteStream;
          }
        });
        refreshRemoteStream();
      };

      pc.onicecandidate = (event) => {
        if (!event.candidate || !socket || activeRoomRef.current !== roomId) return;
        socket.emit('webrtc-ice-candidate', {
          roomId,
          candidate: event.candidate.toJSON(),
        });
      };

      const clearIceTimer = () => {
        if (iceTimeoutRef.current) {
          clearTimeout(iceTimeoutRef.current);
          iceTimeoutRef.current = null;
        }
      };

      pc.oniceconnectionstatechange = () => {
        if (activeRoomRef.current !== roomId || !pcRef.current) return;
        const state = pc.iceConnectionState;
        if (state === 'connected' || state === 'completed') {
          clearIceTimer();
        }
        setIceState(state);
      };

      pc.onconnectionstatechange = () => {
        if (activeRoomRef.current !== roomId || !pcRef.current) return;
        if (pc.connectionState === 'connected') {
          clearIceTimer();
          setIceState('connected');
        } else if (pc.connectionState === 'failed') {
          clearIceTimer();
          setIceState('failed');
        } else if (pc.connectionState === 'disconnected') {
          setIceState('disconnected');
        }
      };

      // Surface retry/fallback UI cleanly if ICE stays stuck in checking (>12s)
      iceTimeoutRef.current = setTimeout(() => {
        if (
          activeRoomRef.current === roomId &&
          pcRef.current &&
          pcRef.current.iceConnectionState !== 'connected' &&
          pcRef.current.iceConnectionState !== 'completed'
        ) {
          setIceState('disconnected');
        }
      }, 12_000);

      if (initiator && socket) {
        try {
          const offer = await pc.createOffer({
            offerToReceiveAudio: true,
            offerToReceiveVideo: mode === 'video',
          });
          if (activeRoomRef.current !== roomId) return false;
          await pc.setLocalDescription(offer);
          socket.emit('webrtc-offer', {
            roomId,
            sdp: pc.localDescription,
          });
        } catch {
          setIceState('failed');
        }
      } else if (pendingOfferRef.current?.roomId === roomId) {
        // Process offer that arrived while getUserMedia() was still initializing!
        const buffered = pendingOfferRef.current;
        pendingOfferRef.current = null;
        await answerOffer(pc, buffered.roomId, buffered.sdp);
      }

      return true;
    },
    [acquireLocalMedia, answerOffer, cleanupPeerConnection, onMediaError, socket]
  );

  const retryConnection = useCallback(async () => {
    const pc = pcRef.current;
    const roomId = activeRoomRef.current;
    if (!pc || !roomId || !socket) return;

    setIceState('checking');
    try {
      const offer = await pc.createOffer({ iceRestart: true });
      await pc.setLocalDescription(offer);
      socket.emit('webrtc-offer', {
        roomId,
        sdp: pc.localDescription,
        isIceRestart: true,
      });
    } catch {
      // If local ICE restart failed, ask partner to initiate one
      socket.emit('webrtc-ice-restart', { roomId });
    }
  }, [socket]);

  // Attach Socket.io WebRTC signaling handlers
  useEffect(() => {
    if (!socket) return undefined;

    const handleOffer = async ({ roomId, sdp }) => {
      if (!sdp || activeRoomRef.current !== roomId) {
        // Buffer offer if match-found hasn't set activeRoomRef yet or pc isn't ready
        if (sdp && roomId && !activeRoomRef.current) {
          pendingOfferRef.current = { roomId, sdp };
        }
        return;
      }
      const pc = pcRef.current;
      if (!pc) {
        // Buffer offer while local getUserMedia() is still resolving!
        pendingOfferRef.current = { roomId, sdp };
        return;
      }
      await answerOffer(pc, roomId, sdp);
    };

    const handleAnswer = async ({ roomId, sdp }) => {
      const pc = pcRef.current;
      if (!pc || activeRoomRef.current !== roomId || !sdp) return;
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(sdp));
        await flushIceQueue(pc, roomId);
      } catch {
        // Ignore stale answer
      }
    };

    const handleIceCandidate = async ({ roomId, candidate }) => {
      const pc = pcRef.current;
      if (!candidate) return;
      if (activeRoomRef.current && activeRoomRef.current !== roomId) return;
      if (!pc || !pc.remoteDescription) {
        iceQueueRef.current.push({ roomId, candidate });
        return;
      }
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // Ignore invalid candidate
      }
    };

    const handleIceRestartRequest = async ({ roomId }) => {
      if (activeRoomRef.current !== roomId) return;
      await retryConnection();
    };

    const handlePartnerSwitchedAudio = ({ roomId }) => {
      if (activeRoomRef.current !== roomId) return;
      activeModeRef.current = 'audio';
      setActiveMode('audio');
      onRemoteSwitchedAudio?.();
    };

    socket.on('webrtc-offer', handleOffer);
    socket.on('webrtc-answer', handleAnswer);
    socket.on('webrtc-ice-candidate', handleIceCandidate);
    socket.on('webrtc-ice-restart', handleIceRestartRequest);
    socket.on('partner-switched-audio', handlePartnerSwitchedAudio);

    return () => {
      socket.off('webrtc-offer', handleOffer);
      socket.off('webrtc-answer', handleAnswer);
      socket.off('webrtc-ice-candidate', handleIceCandidate);
      socket.off('webrtc-ice-restart', handleIceRestartRequest);
      socket.off('partner-switched-audio', handlePartnerSwitchedAudio);
    };
  }, [answerOffer, flushIceQueue, onRemoteSwitchedAudio, retryConnection, socket]);

  const toggleMute = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const nextMuted = !isMuted;
    stream.getAudioTracks().forEach((track) => {
      track.enabled = !nextMuted;
    });
    setIsMuted(nextMuted);
  }, [isMuted]);

  const toggleCamera = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream || activeModeRef.current !== 'video') return;
    const videoTracks = stream.getVideoTracks();
    if (videoTracks.length === 0) return;
    const nextOff = !isCameraOff;
    videoTracks.forEach((track) => {
      track.enabled = !nextOff;
    });
    setIsCameraOff(nextOff);
  }, [isCameraOff]);

  const switchCamera = useCallback(async () => {
    const stream = localStreamRef.current;
    const pc = pcRef.current;
    if (!stream || activeModeRef.current !== 'video') return;
    const nextFacing = facingModeRef.current === 'user' ? 'environment' : 'user';

    try {
      const tempStream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { exact: nextFacing },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      const newTrack = tempStream.getVideoTracks()[0];
      if (!newTrack) return;

      newTrack.enabled = !isCameraOff;

      const oldTrack = stream.getVideoTracks()[0];
      if (pc) {
        const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (sender) {
          await sender.replaceTrack(newTrack);
        }
      }

      if (oldTrack) {
        stream.removeTrack(oldTrack);
        oldTrack.stop();
      }
      stream.addTrack(newTrack);
      facingModeRef.current = nextFacing;
      setFacingMode(nextFacing);
      setLocalStream(new MediaStream(stream.getTracks()));
    } catch {
      // Fallback with ideal constraint for devices that reject exact facingMode
      try {
        const tempStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: nextFacing } },
          audio: false,
        });
        const newTrack = tempStream.getVideoTracks()[0];
        if (!newTrack) return;
        newTrack.enabled = !isCameraOff;
        const oldTrack = stream.getVideoTracks()[0];
        if (pc) {
          const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
          if (sender) await sender.replaceTrack(newTrack);
        }
        if (oldTrack) {
          stream.removeTrack(oldTrack);
          oldTrack.stop();
        }
        stream.addTrack(newTrack);
        facingModeRef.current = nextFacing;
        setFacingMode(nextFacing);
        setLocalStream(new MediaStream(stream.getTracks()));
      } catch {
        onMediaError?.('Could not switch camera on this device.');
      }
    }
  }, [isCameraOff, onMediaError]);

  const switchToAudioOnly = useCallback(() => {
    const stream = localStreamRef.current;
    const pc = pcRef.current;
    if (stream) {
      stream.getVideoTracks().forEach((track) => {
        track.enabled = false;
        track.stop();
        stream.removeTrack(track);
      });
      setLocalStream(new MediaStream(stream.getTracks()));
    }
    if (pc) {
      pc.getSenders().forEach((sender) => {
        if (sender.track?.kind === 'video') {
          sender.replaceTrack(null).catch(() => {});
        }
      });
    }
    activeModeRef.current = 'audio';
    setActiveMode('audio');
    setIsCameraOff(true);
    if (socket && activeRoomRef.current) {
      socket.emit('switch-to-audio', { roomId: activeRoomRef.current });
    }
  }, [socket]);

  // Safety cleanup on unmount
  useEffect(() => {
    return () => {
      cleanupPeerConnection({ stopLocal: true });
    };
  }, [cleanupPeerConnection]);

  return {
    localStream,
    remoteStream,
    iceState,
    isMuted,
    isCameraOff,
    facingMode,
    hasTurn,
    activeMode,
    startCall,
    cleanupPeerConnection,
    toggleMute,
    toggleCamera,
    switchCamera,
    switchToAudioOnly,
    retryConnection,
  };
}
