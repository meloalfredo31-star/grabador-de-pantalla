import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AudioConfig,
  CameraOverlayState,
  CaptureMode,
  CropArea,
  RecordedClip,
  RecordingSettings,
  RecordingStatus,
} from './types/studio';
import { DEFAULT_CUSTOM_POINTS, traceMaskPathOnCanvas } from './utils/maskGeometry';
import { triggerBlobDownload } from './utils/videoExporter';
import { useMediaDevices } from './hooks/useMediaDevices';
import { useAudioMixer } from './hooks/useAudioMixer';
import { StudioStage } from './components/StudioStage';
import { StudioSidebar } from './components/StudioSidebar';
import { ExportLibraryView } from './components/ExportLibraryView';

type AppView = 'studio' | 'library' | 'guide';

const INITIAL_CAMERA_STATE: CameraOverlayState = {
  enabled: true,
  x: 0.74,
  y: 0.64,
  width: 0.22,
  height: 0.31,
  lockAspect: true,
  opacity: 1,
  mirrored: true,
  mask: {
    preset: 'circle',
    cornerRadius: 16,
    polygonSides: 6,
    polygonRotation: 0,
    starInnerRatio: 0.48,
    customPoints: DEFAULT_CUSTOM_POINTS,
    borderWidth: 3,
    borderColor: '#FFFFFF',
    shadow: true,
  },
};

const INITIAL_CROP_AREA: CropArea = {
  x: 0.12,
  y: 0.12,
  width: 0.76,
  height: 0.76,
};

function computeOutputDimensions(
  srcW: number,
  srcH: number,
  resolution: RecordingSettings['resolution']
): { width: number; height: number } {
  const safeW = Math.max(320, srcW || 1920);
  const safeH = Math.max(240, srcH || 1080);
  const aspect = safeW / safeH;

  let targetH = safeH;
  if (resolution === '720p') targetH = 720;
  else if (resolution === '1080p') targetH = 1080;
  else if (resolution === '4k') targetH = 2160;

  const outH = Math.max(240, Math.round(targetH / 2) * 2);
  const outW = Math.max(320, Math.round((outH * aspect) / 2) * 2);
  return { width: outW, height: outH };
}

function getBestRecordingMimeType(): string {
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=h264,opus',
    'video/webm',
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4',
  ];
  return candidates.find((m) => MediaRecorder.isTypeSupported(m)) || 'video/webm';
}

export default function App() {
  const [activeView, setActiveView] = useState<AppView>('studio');
  const [notice, setNotice] = useState<string | null>(null);
  const [displayCaptureBlocked, setDisplayCaptureBlocked] = useState(false);

  // Device enumeration
  const { cameras, microphones, speakers, refreshDevices } = useMediaDevices();
  const [selectedCameraId, setSelectedCameraId] = useState('');

  // Media streams
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [micStream, setMicStream] = useState<MediaStream | null>(null);
  const [screenVideoSize, setScreenVideoSize] = useState({ width: 1920, height: 1080 });

  // Studio configuration
  const [settings, setSettings] = useState<RecordingSettings>({
    fps: 30,
    resolution: '1080p',
    countdownSeconds: 3,
    captureMode: 'screen',
  });
  const [cropArea, setCropArea] = useState<CropArea>(INITIAL_CROP_AREA);
  const [previewCroppedOutput, setPreviewCroppedOutput] = useState(false);
  const [camera, setCamera] = useState<CameraOverlayState>(INITIAL_CAMERA_STATE);
  const [audioConfig, setAudioConfig] = useState<AudioConfig>({
    micDeviceId: '',
    micEnabled: true,
    micGain: 1,
    systemAudioEnabled: true,
    systemAudioGain: 1,
    outputDeviceId: '',
  });

  // Recording state
  const [recordingStatus, setRecordingStatus] = useState<RecordingStatus>('idle');
  const [countdownValue, setCountdownValue] = useState(3);
  const [elapsedMs, setElapsedMs] = useState(0);

  // Session clips library
  const [clips, setClips] = useState<RecordedClip[]>([]);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);

  // Audio mixer hook
  const { micLevel, systemLevel, getMixedAudioTracks, hasSystemAudioTrack, hasMicAudioTrack } =
    useAudioMixer(micStream, screenStream, audioConfig);

  // Refs for background-safe compositing and recording
  const screenVideoHiddenRef = useRef<HTMLVideoElement | null>(null);
  const cameraVideoHiddenRef = useRef<HTMLVideoElement | null>(null);
  const compositorCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const tickerWorkerRef = useRef<Worker | null>(null);
  const countdownTimerRef = useRef<number | null>(null);
  const accumulatedMsRef = useRef(0);
  const segmentStartPerfRef = useRef(0);
  const recordingStatusRef = useRef<RecordingStatus>('idle');

  // Keep latest state in refs for real-time compositor access during active recording
  const latestCameraRef = useRef(camera);
  latestCameraRef.current = camera;
  const latestCropRef = useRef(cropArea);
  latestCropRef.current = cropArea;
  const latestSettingsRef = useRef(settings);
  latestSettingsRef.current = settings;
  const latestScreenStreamRef = useRef(screenStream);
  latestScreenStreamRef.current = screenStream;
  const latestCameraStreamRef = useRef(cameraStream);
  latestCameraStreamRef.current = cameraStream;

  useEffect(() => {
    recordingStatusRef.current = recordingStatus;
  }, [recordingStatus]);

  // Initialize hidden <video> elements and compositor canvas once
  useEffect(() => {
    const sv = document.createElement('video');
    sv.muted = true;
    sv.playsInline = true;
    sv.autoplay = true;
    screenVideoHiddenRef.current = sv;

    const cv = document.createElement('video');
    cv.muted = true;
    cv.playsInline = true;
    cv.autoplay = true;
    cameraVideoHiddenRef.current = cv;

    const canvas = document.createElement('canvas');
    canvas.width = 1920;
    canvas.height = 1080;
    compositorCanvasRef.current = canvas;

    return () => {
      sv.srcObject = null;
      cv.srcObject = null;
    };
  }, []);

  // Connect camera stream when enabled or device changes
  useEffect(() => {
    let cancelled = false;
    if (!camera.enabled) {
      setCameraStream((prev) => {
        prev?.getTracks().forEach((t) => t.stop());
        return null;
      });
      return;
    }

    const startCam = async () => {
      if (!navigator.mediaDevices?.getUserMedia) return;
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: selectedCameraId
            ? { deviceId: { exact: selectedCameraId }, width: { ideal: 1280 }, height: { ideal: 720 } }
            : { width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        setCameraStream((prev) => {
          prev?.getTracks().forEach((t) => t.stop());
          return stream;
        });
        if (cameraVideoHiddenRef.current) {
          cameraVideoHiddenRef.current.srcObject = stream;
          cameraVideoHiddenRef.current.play().catch(() => undefined);
        }
        refreshDevices();
      } catch (err) {
        if (!cancelled) {
          console.warn('No se pudo acceder a la cámara:', err);
        }
      }
    };

    startCam();
    return () => {
      cancelled = true;
    };
  }, [camera.enabled, selectedCameraId, refreshDevices]);

  // Connect microphone stream when enabled or device changes
  useEffect(() => {
    let cancelled = false;
    if (!audioConfig.micEnabled) {
      setMicStream((prev) => {
        prev?.getTracks().forEach((t) => t.stop());
        return null;
      });
      return;
    }

    const startMic = async () => {
      if (!navigator.mediaDevices?.getUserMedia) return;
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: audioConfig.micDeviceId
            ? {
                deviceId: { exact: audioConfig.micDeviceId },
                echoCancellation: true,
                noiseSuppression: true,
              }
            : {
                echoCancellation: true,
                noiseSuppression: true,
              },
          video: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        setMicStream((prev) => {
          prev?.getTracks().forEach((t) => t.stop());
          return stream;
        });
        refreshDevices();
      } catch (err) {
        if (!cancelled) {
          console.warn('No se pudo acceder al micrófono:', err);
        }
      }
    };

    startMic();
    return () => {
      cancelled = true;
    };
  }, [audioConfig.micEnabled, audioConfig.micDeviceId, refreshDevices]);

  // Sync hidden screen video element
  useEffect(() => {
    const sv = screenVideoHiddenRef.current;
    if (!sv) return;
    sv.srcObject = screenStream;
    if (!screenStream) {
      setScreenVideoSize({ width: 1920, height: 1080 });
      return;
    }
    sv.play().catch(() => undefined);
    const updateDims = () => {
      if (sv.videoWidth > 0 && sv.videoHeight > 0) {
        setScreenVideoSize({ width: sv.videoWidth, height: sv.videoHeight });
      }
    };
    sv.addEventListener('loadedmetadata', updateDims);
    sv.addEventListener('resize', updateDims);
    return () => {
      sv.removeEventListener('loadedmetadata', updateDims);
      sv.removeEventListener('resize', updateDims);
    };
  }, [screenStream]);

  // Stop screen capture helper
  const stopScreenCapture = useCallback(() => {
    setScreenStream((prev) => {
      prev?.getTracks().forEach((t) => t.stop());
      return null;
    });
    setPreviewCroppedOutput(false);
  }, []);

  // Start screen/window/custom-area capture
  const startScreenCapture = useCallback(
    async (mode: CaptureMode) => {
      setSettings((prev) => ({ ...prev, captureMode: mode }));
      setNotice(null);

      if (!navigator.mediaDevices?.getDisplayMedia) {
        setDisplayCaptureBlocked(true);
        setNotice(
          'Tu navegador o vista incrustada no admite getDisplayMedia. Abre la aplicación en una nueva pestaña para capturar pantalla o ventana.'
        );
        return;
      }

      const tryGetDisplay = async (): Promise<MediaStream> => {
        const displaySurface =
          mode === 'window' ? 'window' : mode === 'screen' ? 'monitor' : undefined;

        const attempts: DisplayMediaStreamOptions[] = [
          {
            video: {
              frameRate: { ideal: settings.fps },
              ...(displaySurface ? { displaySurface } : {}),
            } as MediaTrackConstraints,
            audio: true,
          },
          { video: true, audio: true },
          { video: true, audio: false },
        ];

        let lastErr: unknown;
        for (const constraints of attempts) {
          try {
            return await navigator.mediaDevices.getDisplayMedia(constraints);
          } catch (err) {
            lastErr = err;
            if (err instanceof DOMException && err.name === 'NotAllowedError') {
              throw err;
            }
          }
        }
        throw lastErr;
      };

      try {
        const stream = await tryGetDisplay();
        setDisplayCaptureBlocked(false);

        // Clean up previous stream
        setScreenStream((prev) => {
          prev?.getTracks().forEach((t) => t.stop());
          return stream;
        });

        if (mode === 'custom-area') {
          setPreviewCroppedOutput(false);
        }

        const videoTrack = stream.getVideoTracks()[0];
        if (videoTrack) {
          videoTrack.onended = () => {
            setScreenStream(null);
            if (
              recordingStatusRef.current === 'recording' ||
              recordingStatusRef.current === 'paused'
            ) {
              stopRecordingInternal();
            }
          };
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message.toLowerCase() : '';
        const isPolicyBlock =
          msg.includes('policy') ||
          msg.includes('disallowed') ||
          msg.includes('permission') && msg.includes('frame');

        if (isPolicyBlock) {
          setDisplayCaptureBlocked(true);
          setNotice(
            'El entorno incrustado bloquea la captura de pantalla por política de permisos. Ábrelo en una nueva pestaña para elegir pantalla, ventana o área.'
          );
        } else if (err instanceof DOMException && err.name === 'NotAllowedError') {
          setNotice('Se canceló la selección de pantalla o ventana.');
        } else {
          setNotice(
            'No se pudo iniciar la captura de pantalla. Verifica los permisos del navegador o abre en una pestaña nueva.'
          );
        }
      }
    },
    [settings.fps]
  );

  // Draw one composite frame onto the offscreen canvas
  const drawCompositeFrame = useCallback(() => {
    const canvas = compositorCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = '#07090D';
    ctx.fillRect(0, 0, w, h);

    const sv = screenVideoHiddenRef.current;
    const hasScreen = Boolean(
      latestScreenStreamRef.current && sv && sv.readyState >= 2 && sv.videoWidth > 0
    );

    if (hasScreen && sv) {
      if (latestSettingsRef.current.captureMode === 'custom-area') {
        const crop = latestCropRef.current;
        const sx = Math.max(0, Math.round(crop.x * sv.videoWidth));
        const sy = Math.max(0, Math.round(crop.y * sv.videoHeight));
        const sw = Math.max(16, Math.round(crop.width * sv.videoWidth));
        const sh = Math.max(16, Math.round(crop.height * sv.videoHeight));
        ctx.drawImage(sv, sx, sy, sw, sh, 0, 0, w, h);
      } else {
        // Aspect-fit screen inside canvas
        const srcAspect = sv.videoWidth / sv.videoHeight;
        const dstAspect = w / h;
        let dw = w;
        let dh = h;
        let dx = 0;
        let dy = 0;
        if (srcAspect > dstAspect) {
          dh = w / srcAspect;
          dy = (h - dh) / 2;
        } else if (srcAspect < dstAspect) {
          dw = h * srcAspect;
          dx = (w - dw) / 2;
        }
        ctx.drawImage(sv, dx, dy, dw, dh);
      }
    }

    // Draw camera overlay with exact mask, opacity, mirror, border & shadow
    const camState = latestCameraRef.current;
    const cv = cameraVideoHiddenRef.current;
    const hasCam = Boolean(
      camState.enabled && latestCameraStreamRef.current && cv && cv.readyState >= 2 && cv.videoWidth > 0
    );

    if (hasCam && cv) {
      const cx = camState.x * w;
      const cy = camState.y * h;
      const cw = camState.width * w;
      const ch = camState.height * h;

      ctx.save();
      ctx.globalAlpha = camState.opacity;

      // Cast drop shadow prior to clipping
      if (camState.mask.shadow) {
        ctx.save();
        traceMaskPathOnCanvas(ctx, cx, cy, cw, ch, camState.mask);
        ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
        ctx.shadowBlur = Math.max(12, w * 0.015);
        ctx.shadowOffsetY = Math.max(4, h * 0.008);
        ctx.fillStyle = '#0B0D12';
        ctx.fill();
        ctx.restore();
      }

      // Clip & cover-draw camera video
      ctx.save();
      traceMaskPathOnCanvas(ctx, cx, cy, cw, ch, camState.mask);
      ctx.clip();

      const camAspect = cv.videoWidth / cv.videoHeight;
      const boxAspect = cw / ch;
      let sx = 0;
      let sy = 0;
      let sw = cv.videoWidth;
      let sh = cv.videoHeight;

      if (camAspect > boxAspect) {
        sw = cv.videoHeight * boxAspect;
        sx = (cv.videoWidth - sw) / 2;
      } else {
        sh = cv.videoWidth / boxAspect;
        sy = (cv.videoHeight - sh) / 2;
      }

      if (camState.mirrored) {
        ctx.translate(cx + cw, cy);
        ctx.scale(-1, 1);
        ctx.drawImage(cv, sx, sy, sw, sh, 0, 0, cw, ch);
      } else {
        ctx.drawImage(cv, sx, sy, sw, sh, cx, cy, cw, ch);
      }
      ctx.restore();

      // Stroke border if configured
      if (camState.mask.borderWidth > 0) {
        traceMaskPathOnCanvas(ctx, cx, cy, cw, ch, camState.mask);
        ctx.lineWidth = camState.mask.borderWidth * (w / 960);
        ctx.strokeStyle = camState.mask.borderColor;
        ctx.stroke();
      }

      ctx.restore();
    }
  }, []);

  const stopWorkerTicker = useCallback(() => {
    if (tickerWorkerRef.current) {
      tickerWorkerRef.current.terminate();
      tickerWorkerRef.current = null;
    }
  }, []);

  const startWorkerTicker = useCallback(
    (fps: number) => {
      stopWorkerTicker();
      const intervalMs = Math.max(15, Math.round(1000 / fps));
      const workerCode = `
        let timer = setInterval(() => postMessage('tick'), ${intervalMs});
        onmessage = (e) => { if (e.data === 'stop') clearInterval(timer); };
      `;
      const blob = new Blob([workerCode], { type: 'application/javascript' });
      const workerUrl = URL.createObjectURL(blob);
      const worker = new Worker(workerUrl);
      URL.revokeObjectURL(workerUrl);

      worker.onmessage = () => {
        if (recordingStatusRef.current === 'recording') {
          drawCompositeFrame();
          const now = performance.now();
          setElapsedMs(accumulatedMsRef.current + (now - segmentStartPerfRef.current));
        }
      };
      tickerWorkerRef.current = worker;
    },
    [drawCompositeFrame, stopWorkerTicker]
  );

  const stopRecordingInternal = useCallback(() => {
    if (countdownTimerRef.current !== null) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    stopWorkerTicker();

    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    } else {
      setRecordingStatus('idle');
    }
  }, [stopWorkerTicker]);

  const beginActualRecording = useCallback(() => {
    const canvas = compositorCanvasRef.current;
    if (!canvas) return;

    const sv = screenVideoHiddenRef.current;
    const rawSrcW =
      latestScreenStreamRef.current && sv && sv.videoWidth > 0 ? sv.videoWidth : 1920;
    const rawSrcH =
      latestScreenStreamRef.current && sv && sv.videoHeight > 0 ? sv.videoHeight : 1080;

    let effectiveSrcW = rawSrcW;
    let effectiveSrcH = rawSrcH;
    if (latestSettingsRef.current.captureMode === 'custom-area' && latestScreenStreamRef.current) {
      effectiveSrcW = Math.round(rawSrcW * latestCropRef.current.width);
      effectiveSrcH = Math.round(rawSrcH * latestCropRef.current.height);
    }

    const { width: outW, height: outH } = computeOutputDimensions(
      effectiveSrcW,
      effectiveSrcH,
      latestSettingsRef.current.resolution
    );

    canvas.width = outW;
    canvas.height = outH;
    drawCompositeFrame();

    const canvasStream = canvas.captureStream(latestSettingsRef.current.fps);
    const mixedAudioTracks = getMixedAudioTracks();
    const combinedTracks = [...canvasStream.getVideoTracks(), ...mixedAudioTracks];
    const combinedStream = new MediaStream(combinedTracks);

    const mimeType = getBestRecordingMimeType();
    recordedChunksRef.current = [];

    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(combinedStream, {
        mimeType,
        videoBitsPerSecond: outW >= 3840 ? 12_000_000 : outW >= 1920 ? 6_500_000 : 3_500_000,
      });
    } catch {
      recorder = new MediaRecorder(combinedStream);
    }

    const finalMime = recorder.mimeType || mimeType;
    const hasAudio = mixedAudioTracks.length > 0;

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        recordedChunksRef.current.push(ev.data);
      }
    };

    recorder.onstop = () => {
      stopWorkerTicker();
      const totalDuration =
        recordingStatusRef.current === 'paused'
          ? accumulatedMsRef.current
          : accumulatedMsRef.current + (performance.now() - segmentStartPerfRef.current);

      const blob = new Blob(recordedChunksRef.current, { type: finalMime });
      const url = URL.createObjectURL(blob);
      const now = new Date();
      const timeLabel = now.toLocaleTimeString('es-ES', {
        hour: '2-digit',
        minute: '2-digit',
      });

      const newClip: RecordedClip = {
        id: `clip-${Date.now()}`,
        title: `Grabación ${timeLabel}`,
        blob,
        url,
        mimeType: finalMime,
        durationMs: Math.max(500, totalDuration),
        width: outW,
        height: outH,
        createdAt: Date.now(),
        sizeBytes: blob.size,
        hasAudio,
      };

      setClips((prev) => [newClip, ...prev]);
      setSelectedClipId(newClip.id);
      setRecordingStatus('idle');
      setElapsedMs(0);
      accumulatedMsRef.current = 0;
      setActiveView('library');
    };

    mediaRecorderRef.current = recorder;
    accumulatedMsRef.current = 0;
    segmentStartPerfRef.current = performance.now();
    setElapsedMs(0);
    setRecordingStatus('recording');
    recordingStatusRef.current = 'recording';

    recorder.start(250);
    startWorkerTicker(latestSettingsRef.current.fps);
  }, [drawCompositeFrame, getMixedAudioTracks, startWorkerTicker, stopWorkerTicker]);

  const handleStartRecording = useCallback(async () => {
    setNotice(null);
    // If neither screen nor camera is connected, prompt for screen capture first
    if (!screenStream && !cameraStream) {
      setNotice('Conecta al menos una fuente de pantalla o activa la cámara antes de grabar.');
      return;
    }

    if (settings.countdownSeconds === 0) {
      beginActualRecording();
      return;
    }

    let remaining = settings.countdownSeconds;
    setCountdownValue(remaining);
    setRecordingStatus('countdown');

    if (countdownTimerRef.current !== null) {
      window.clearInterval(countdownTimerRef.current);
    }

    countdownTimerRef.current = window.setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        if (countdownTimerRef.current !== null) {
          window.clearInterval(countdownTimerRef.current);
          countdownTimerRef.current = null;
        }
        beginActualRecording();
      } else {
        setCountdownValue(remaining);
      }
    }, 1000);
  }, [beginActualRecording, cameraStream, screenStream, settings.countdownSeconds]);

  const handlePauseRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state !== 'recording') return;
    accumulatedMsRef.current += performance.now() - segmentStartPerfRef.current;
    setElapsedMs(accumulatedMsRef.current);
    recorder.pause();
    setRecordingStatus('paused');
  }, []);

  const handleResumeRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state !== 'paused') return;
    segmentStartPerfRef.current = performance.now();
    recorder.resume();
    setRecordingStatus('recording');
  }, []);

  const handleCaptureSnapshot = useCallback(() => {
    const canvas = compositorCanvasRef.current;
    if (!canvas) return;
    const sv = screenVideoHiddenRef.current;
    const rawW = screenStream && sv && sv.videoWidth > 0 ? sv.videoWidth : 1920;
    const rawH = screenStream && sv && sv.videoHeight > 0 ? sv.videoHeight : 1080;
    const effW =
      settings.captureMode === 'custom-area' && screenStream
        ? Math.round(rawW * cropArea.width)
        : rawW;
    const effH =
      settings.captureMode === 'custom-area' && screenStream
        ? Math.round(rawH * cropArea.height)
        : rawH;

    const { width, height } = computeOutputDimensions(effW, effH, settings.resolution);
    canvas.width = width;
    canvas.height = height;
    drawCompositeFrame();

    canvas.toBlob((blob) => {
      if (!blob) return;
      triggerBlobDownload(blob, `captura-${Date.now()}.png`);
    }, 'image/png');
  }, [cropArea, drawCompositeFrame, screenStream, settings.captureMode, settings.resolution]);

  const handleImportClip = useCallback((file: File) => {
    const url = URL.createObjectURL(file);
    const probe = document.createElement('video');
    probe.preload = 'metadata';
    probe.src = url;
    probe.onloadedmetadata = () => {
      const clip: RecordedClip = {
        id: `clip-${Date.now()}`,
        title: file.name.replace(/\.[^.]+$/, ''),
        blob: file,
        url,
        mimeType: file.type || 'video/webm',
        durationMs: Math.round((probe.duration || 1) * 1000),
        width: probe.videoWidth || 1280,
        height: probe.videoHeight || 720,
        createdAt: Date.now(),
        sizeBytes: file.size,
        hasAudio: true,
      };
      setClips((prev) => [clip, ...prev]);
      setSelectedClipId(clip.id);
    };
  }, []);

  const handleDeleteClip = useCallback((id: string) => {
    setClips((prev) => {
      const target = prev.find((c) => c.id === id);
      if (target) URL.revokeObjectURL(target.url);
      const next = prev.filter((c) => c.id !== id);
      setSelectedClipId((cur) => (cur === id ? next[0]?.id ?? null : cur));
      return next;
    });
  }, []);

  // Global Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 'r') {
        e.preventDefault();
        if (recordingStatus === 'idle') handleStartRecording();
        else stopRecordingInternal();
      } else if (key === 'p') {
        e.preventDefault();
        if (recordingStatus === 'recording') handlePauseRecording();
        else if (recordingStatus === 'paused') handleResumeRecording();
      } else if (key === 'm') {
        e.preventDefault();
        setAudioConfig((prev) => ({ ...prev, micEnabled: !prev.micEnabled }));
      } else if (key === 'c') {
        e.preventDefault();
        setCamera((prev) => ({ ...prev, enabled: !prev.enabled }));
      } else if (key === 's') {
        e.preventDefault();
        handleCaptureSnapshot();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleCaptureSnapshot,
    handlePauseRecording,
    handleResumeRecording,
    handleStartRecording,
    recordingStatus,
    stopRecordingInternal,
  ]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopWorkerTicker();
      if (countdownTimerRef.current !== null) {
        window.clearInterval(countdownTimerRef.current);
      }
    };
  }, [stopWorkerTicker]);

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[#0B0D12] text-slate-100">
      {/* Top Bar — Strict 3-Zone Contract */}
      <header className="h-14 shrink-0 px-6 border-b border-white/[0.08] bg-[#0E1118] flex items-center justify-between gap-8">
        {/* Zone 1: Brand Wordmark */}
        <button
          type="button"
          onClick={() => setActiveView('studio')}
          className="text-base font-display font-bold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          FrameCast Studio
        </button>

        {/* Zone 2: Concise Navigation Links */}
        <nav className="hidden md:flex items-center gap-7 text-sm font-medium">
          <button
            type="button"
            onClick={() => setActiveView('studio')}
            className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeView === 'studio'
                ? 'border-rose-500 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            Estudio
          </button>
          <button
            type="button"
            onClick={() => setActiveView('library')}
            className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeView === 'library'
                ? 'border-rose-500 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            Grabaciones y exportación{clips.length > 0 ? ` (${clips.length})` : ''}
          </button>
          <button
            type="button"
            onClick={() => setActiveView('guide')}
            className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeView === 'guide'
                ? 'border-rose-500 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            Atajos
          </button>
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="shrink-0">
          {activeView !== 'studio' ? (
            <button
              type="button"
              onClick={() => setActiveView('studio')}
              className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-white text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Volver al estudio
            </button>
          ) : recordingStatus === 'idle' ? (
            <button
              type="button"
              onClick={handleStartRecording}
              className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Iniciar grabación
            </button>
          ) : (
            <button
              type="button"
              onClick={stopRecordingInternal}
              className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Detener grabación
            </button>
          )}
        </div>
      </header>

      {/* Mobile Navigation Strip */}
      <div className="flex md:hidden items-center justify-around border-b border-white/[0.07] bg-[#10141D] py-2 px-3 text-xs font-medium">
        <button
          type="button"
          onClick={() => setActiveView('studio')}
          className={activeView === 'studio' ? 'text-white' : 'text-slate-400'}
        >
          Estudio
        </button>
        <button
          type="button"
          onClick={() => setActiveView('library')}
          className={activeView === 'library' ? 'text-white' : 'text-slate-400'}
        >
          Exportar ({clips.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveView('guide')}
          className={activeView === 'guide' ? 'text-white' : 'text-slate-400'}
        >
          Atajos
        </button>
      </div>

      {/* Inline Notice Bar */}
      {notice && (
        <div className="px-6 py-2.5 bg-amber-500/10 border-b border-amber-500/25 text-amber-200 text-xs flex flex-wrap items-center justify-between gap-4">
          <span>{notice}</span>
          <div className="flex items-center gap-3 shrink-0">
            {displayCaptureBlocked && (
              <a
                href={typeof window !== 'undefined' ? window.location.href : '#'}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1 rounded-md bg-amber-400 text-slate-950 font-semibold hover:bg-amber-300 transition-colors whitespace-nowrap"
              >
                Abrir en nueva pestaña
              </a>
            )}
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="text-amber-300 hover:text-white font-medium cursor-pointer"
            >
              Cerrar
            </button>
          </div>
        </div>
      )}

      {/* Main Workspace */}
      {activeView === 'studio' && (
        <main className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
          <StudioStage
            screenStream={screenStream}
            cameraStream={cameraStream}
            captureMode={settings.captureMode}
            onSelectCaptureMode={(mode) => {
              setSettings((prev) => ({ ...prev, captureMode: mode }));
              if (mode === 'custom-area') setPreviewCroppedOutput(false);
            }}
            onStartScreenCapture={startScreenCapture}
            onStopScreenCapture={stopScreenCapture}
            displayCaptureBlocked={displayCaptureBlocked}
            cropArea={cropArea}
            onChangeCropArea={setCropArea}
            previewCroppedOutput={previewCroppedOutput}
            onTogglePreviewCropped={setPreviewCroppedOutput}
            camera={camera}
            onChangeCamera={setCamera}
            recordingStatus={recordingStatus}
            countdownValue={countdownValue}
            elapsedMs={elapsedMs}
            onStartRecording={handleStartRecording}
            onPauseRecording={handlePauseRecording}
            onResumeRecording={handleResumeRecording}
            onStopRecording={stopRecordingInternal}
            onCaptureSnapshot={handleCaptureSnapshot}
            audioConfig={audioConfig}
            onChangeAudioConfig={setAudioConfig}
            micLevel={micLevel}
            systemLevel={systemLevel}
            hasSystemAudio={hasSystemAudioTrack}
            hasMicAudio={hasMicAudioTrack}
            screenVideoSize={screenVideoSize}
          />

          <StudioSidebar
            cameras={cameras}
            microphones={microphones}
            speakers={speakers}
            selectedCameraId={selectedCameraId}
            onSelectCameraId={setSelectedCameraId}
            onRefreshDevices={refreshDevices}
            captureMode={settings.captureMode}
            onSelectCaptureMode={(mode) => {
              setSettings((prev) => ({ ...prev, captureMode: mode }));
              if (mode === 'custom-area') setPreviewCroppedOutput(false);
            }}
            onStartScreenCapture={startScreenCapture}
            hasScreenStream={Boolean(screenStream)}
            camera={camera}
            onChangeCamera={setCamera}
            audioConfig={audioConfig}
            onChangeAudioConfig={setAudioConfig}
            micLevel={micLevel}
            systemLevel={systemLevel}
            hasSystemAudioTrack={hasSystemAudioTrack}
            settings={settings}
            onChangeSettings={setSettings}
            recordingStatus={recordingStatus}
          />
        </main>
      )}

      {activeView === 'library' && (
        <ExportLibraryView
          clips={clips}
          selectedClipId={selectedClipId}
          onSelectClip={setSelectedClipId}
          onDeleteClip={handleDeleteClip}
          onImportClip={handleImportClip}
          onGoToStudio={() => setActiveView('studio')}
          outputDeviceId={audioConfig.outputDeviceId}
        />
      )}

      {activeView === 'guide' && (
        <main className="flex-1 overflow-y-auto studio-scroll studio-grid-bg p-6 lg:p-10">
          <div className="max-w-3xl mx-auto space-y-8">
            <div className="space-y-2">
              <h1 className="text-2xl font-display font-bold text-white">
                Atajos de teclado y flujo de trabajo
              </h1>
              <p className="text-sm text-slate-400">
                Controla el estudio rápidamente durante una presentación o grabación en directo.
              </p>
            </div>

            <div className="rounded-xl border border-white/[0.08] bg-[#10141D] divide-y divide-white/[0.07]">
              {[
                { keys: 'Alt + R', desc: 'Iniciar o detener la grabación actual' },
                { keys: 'Alt + P', desc: 'Pausar o reanudar la grabación sin perder el progreso' },
                { keys: 'Alt + M', desc: 'Activar o silenciar el micrófono' },
                { keys: 'Alt + C', desc: 'Mostrar u ocultar la superposición de cámara' },
                { keys: 'Alt + S', desc: 'Capturar una instantánea PNG del lienzo compuesto' },
              ].map((item) => (
                <div
                  key={item.keys}
                  className="px-5 py-3.5 flex items-center justify-between gap-4 text-sm"
                >
                  <span className="text-slate-200">{item.desc}</span>
                  <kbd className="font-mono text-xs px-2.5 py-1 rounded bg-[#181E2B] border border-white/10 text-slate-100 whitespace-nowrap">
                    {item.keys}
                  </kbd>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              <div className="rounded-xl border border-white/[0.08] bg-[#10141D] p-5 space-y-2">
                <h2 className="text-sm font-semibold text-white">Máscaras y polígonos</h2>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Elige entre forma circular, cuadrada con redondez configurable, hexágono, estrella o polígono libre con vértices editables. Arrastra la cámara por toda la pantalla y redimensiónala desde sus bordes.
                </p>
              </div>
              <div className="rounded-xl border border-white/[0.08] bg-[#10141D] p-5 space-y-2">
                <h2 className="text-sm font-semibold text-white">Área personalizada</h2>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Selecciona el modo Área en Fuentes para encuadrar con exactitud una región específica de la pantalla o aplicar proporciones rápidas como 16:9, 9:16 o 1:1.
                </p>
              </div>
              <div className="rounded-xl border border-white/[0.08] bg-[#10141D] p-5 space-y-2">
                <h2 className="text-sm font-semibold text-white">Exportación directa</h2>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Al detener la grabación, convierte y descarga directamente en MP4, WebM, MKV, MOV o GIF animado desde el panel de Grabaciones y exportación.
                </p>
              </div>
            </div>
          </div>
        </main>
      )}
    </div>
  );
}
