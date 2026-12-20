import { useEffect, useState } from 'react';

/**
 * Lightweight Web Audio API AnalyserNode volume hook.
 * Returns normalized level (0..1) and isSpeaking boolean.
 * Safely cleans up AudioContext and animation frame on stream change/unmount.
 */
export function useAudioLevel(stream, active = true) {
  const [level, setLevel] = useState(0);

  useEffect(() => {
    if (!active || !stream) {
      setLevel(0);
      return undefined;
    }

    const audioTracks = stream.getAudioTracks();
    if (!audioTracks || audioTracks.length === 0) {
      setLevel(0);
      return undefined;
    }

    let audioCtx = null;
    let analyser = null;
    let source = null;
    let rafId = null;
    let stopped = false;

    try {
      const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextCtor) return undefined;

      audioCtx = new AudioContextCtor();
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }

      const audioOnlyStream = new MediaStream(audioTracks);
      source = audioCtx.createMediaStreamSource(audioOnlyStream);
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;
      source.connect(analyser);

      const buffer = new Uint8Array(analyser.frequencyBinCount);
      let lastPush = 0;

      const tick = (now) => {
        if (stopped) return;
        rafId = requestAnimationFrame(tick);

        // Throttle React state updates to ~20fps for silky performance on mobile
        if (now - lastPush < 50) return;
        lastPush = now;

        const trackEnabled = audioTracks.some(
          (t) => t.readyState === 'live' && t.enabled
        );
        if (!trackEnabled) {
          setLevel(0);
          return;
        }

        analyser.getByteFrequencyData(buffer);
        let sum = 0;
        for (let i = 0; i < buffer.length; i++) {
          sum += buffer[i] * buffer[i];
        }
        const rms = Math.sqrt(sum / buffer.length) / 255;
        const normalized = Math.min(1, rms * 2.4);
        setLevel(normalized < 0.03 ? 0 : normalized);
      };

      rafId = requestAnimationFrame(tick);
    } catch {
      setLevel(0);
    }

    return () => {
      stopped = true;
      if (rafId) cancelAnimationFrame(rafId);
      try {
        if (source) source.disconnect();
      } catch {}
      try {
        if (analyser) analyser.disconnect();
      } catch {}
      try {
        if (audioCtx && audioCtx.state !== 'closed') {
          audioCtx.close().catch(() => {});
        }
      } catch {}
      setLevel(0);
    };
  }, [stream, active]);

  return {
    level,
    isSpeaking: level > 0.11,
  };
}
