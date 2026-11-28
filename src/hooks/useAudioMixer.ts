import { useEffect, useRef, useState } from 'react';
import type { AudioConfig } from '../types/studio';

export function useAudioMixer(
  micStream: MediaStream | null,
  screenStream: MediaStream | null,
  config: AudioConfig
) {
  const [micLevel, setMicLevel] = useState(0);
  const [systemLevel, setSystemLevel] = useState(0);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const destRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const micGainRef = useRef<GainNode | null>(null);
  const sysGainRef = useRef<GainNode | null>(null);
  const micAnalyserRef = useRef<AnalyserNode | null>(null);
  const sysAnalyserRef = useRef<AnalyserNode | null>(null);

  const ensureContext = () => {
    if (!audioCtxRef.current) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const dest = ctx.createMediaStreamDestination();
      audioCtxRef.current = ctx;
      destRef.current = dest;
    }
    if (audioCtxRef.current.state === 'suspended') {
      audioCtxRef.current.resume().catch(() => undefined);
    }
    return {
      ctx: audioCtxRef.current,
      dest: destRef.current!,
    };
  };

  // Wire microphone stream into Web Audio mixer
  useEffect(() => {
    const audioTracks = micStream?.getAudioTracks() ?? [];
    if (audioTracks.length === 0) {
      micGainRef.current?.disconnect();
      micGainRef.current = null;
      micAnalyserRef.current = null;
      setMicLevel(0);
      return;
    }

    const { ctx, dest } = ensureContext();
    const source = ctx.createMediaStreamSource(new MediaStream(audioTracks));
    const gain = ctx.createGain();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    gain.gain.value = config.micEnabled ? config.micGain : 0;

    source.connect(gain);
    gain.connect(analyser);
    gain.connect(dest);

    micGainRef.current = gain;
    micAnalyserRef.current = analyser;

    return () => {
      source.disconnect();
      gain.disconnect();
      analyser.disconnect();
    };
  }, [micStream]);

  // Wire system audio track from screen capture into Web Audio mixer
  useEffect(() => {
    const audioTracks = screenStream?.getAudioTracks() ?? [];
    if (audioTracks.length === 0) {
      sysGainRef.current?.disconnect();
      sysGainRef.current = null;
      sysAnalyserRef.current = null;
      setSystemLevel(0);
      return;
    }

    const { ctx, dest } = ensureContext();
    const source = ctx.createMediaStreamSource(new MediaStream(audioTracks));
    const gain = ctx.createGain();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    gain.gain.value = config.systemAudioEnabled ? config.systemAudioGain : 0;

    source.connect(gain);
    gain.connect(analyser);
    gain.connect(dest);

    sysGainRef.current = gain;
    sysAnalyserRef.current = analyser;

    return () => {
      source.disconnect();
      gain.disconnect();
      analyser.disconnect();
    };
  }, [screenStream]);

  // Update gains dynamically without tearing down nodes
  useEffect(() => {
    if (micGainRef.current && audioCtxRef.current) {
      micGainRef.current.gain.setTargetAtTime(
        config.micEnabled ? config.micGain : 0,
        audioCtxRef.current.currentTime,
        0.02
      );
    }
  }, [config.micEnabled, config.micGain]);

  useEffect(() => {
    if (sysGainRef.current && audioCtxRef.current) {
      sysGainRef.current.gain.setTargetAtTime(
        config.systemAudioEnabled ? config.systemAudioGain : 0,
        audioCtxRef.current.currentTime,
        0.02
      );
    }
  }, [config.systemAudioEnabled, config.systemAudioGain]);

  // Live VU metering loop
  useEffect(() => {
    let raf = 0;
    let lastTick = 0;
    const micBuf = new Uint8Array(128);
    const sysBuf = new Uint8Array(128);

    const computeRms = (analyser: AnalyserNode | null, buf: Uint8Array<ArrayBuffer>): number => {
      if (!analyser) return 0;
      analyser.getByteTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) {
        const norm = (buf[i] - 128) / 128;
        sum += norm * norm;
      }
      const rms = Math.sqrt(sum / buf.length);
      return Math.min(1, rms * 3.2);
    };

    const tick = (ts: number) => {
      if (ts - lastTick >= 50) {
        lastTick = ts;
        setMicLevel(config.micEnabled ? computeRms(micAnalyserRef.current, micBuf) : 0);
        setSystemLevel(config.systemAudioEnabled ? computeRms(sysAnalyserRef.current, sysBuf) : 0);
      }
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [config.micEnabled, config.systemAudioEnabled]);

  useEffect(() => {
    return () => {
      audioCtxRef.current?.close().catch(() => undefined);
    };
  }, []);

  const getMixedAudioTracks = (): MediaStreamTrack[] => {
    const hasMic = Boolean(micStream?.getAudioTracks().length && config.micEnabled);
    const hasSys = Boolean(screenStream?.getAudioTracks().length && config.systemAudioEnabled);
    if (!hasMic && !hasSys) return [];
    ensureContext();
    return destRef.current?.stream.getAudioTracks() ?? [];
  };

  return {
    micLevel,
    systemLevel,
    getMixedAudioTracks,
    hasSystemAudioTrack: Boolean(screenStream?.getAudioTracks().length),
    hasMicAudioTrack: Boolean(micStream?.getAudioTracks().length),
  };
}
