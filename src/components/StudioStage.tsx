import React, { useEffect, useId, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Crop,
  Eye,
  Lock,
  Mic,
  MicOff,
  Monitor,
  Pause,
  Play,
  Square,
  Unlock,
  Volume2,
  VolumeX,
  AppWindow,
  Scan,
  FlipHorizontal2,
} from 'lucide-react';
import type {
  AudioConfig,
  CameraOverlayState,
  CaptureMode,
  CropArea,
  RecordingStatus,
} from '../types/studio';
import { getMaskSvgPath } from '../utils/maskGeometry';
import { formatDuration } from '../utils/videoExporter';

interface StudioStageProps {
  screenStream: MediaStream | null;
  cameraStream: MediaStream | null;
  captureMode: CaptureMode;
  onSelectCaptureMode: (mode: CaptureMode) => void;
  onStartScreenCapture: (mode: CaptureMode) => void;
  onStopScreenCapture: () => void;
  displayCaptureBlocked?: boolean;
  cropArea: CropArea;
  onChangeCropArea: (crop: CropArea) => void;
  previewCroppedOutput: boolean;
  onTogglePreviewCropped: (val: boolean) => void;
  camera: CameraOverlayState;
  onChangeCamera: (updater: (prev: CameraOverlayState) => CameraOverlayState) => void;
  recordingStatus: RecordingStatus;
  countdownValue: number;
  elapsedMs: number;
  onStartRecording: () => void;
  onPauseRecording: () => void;
  onResumeRecording: () => void;
  onStopRecording: () => void;
  onCaptureSnapshot: () => void;
  audioConfig: AudioConfig;
  onChangeAudioConfig: (updater: (prev: AudioConfig) => AudioConfig) => void;
  micLevel: number;
  systemLevel: number;
  hasSystemAudio: boolean;
  hasMicAudio: boolean;
  screenVideoSize: { width: number; height: number };
}

type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export const StudioStage: React.FC<StudioStageProps> = ({
  screenStream,
  cameraStream,
  captureMode,
  onSelectCaptureMode,
  onStartScreenCapture,
  onStopScreenCapture,
  displayCaptureBlocked = false,
  cropArea,
  onChangeCropArea,
  previewCroppedOutput,
  onTogglePreviewCropped,
  camera,
  onChangeCamera,
  recordingStatus,
  countdownValue,
  elapsedMs,
  onStartRecording,
  onPauseRecording,
  onResumeRecording,
  onStopRecording,
  onCaptureSnapshot,
  audioConfig,
  onChangeAudioConfig,
  micLevel,
  systemLevel,
  hasSystemAudio,
  hasMicAudio,
  screenVideoSize,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);
  const cameraVideoRef = useRef<HTMLVideoElement | null>(null);
  const camContainerRef = useRef<HTMLDivElement | null>(null);

  const clipPathId = useId().replace(/:/g, '_');

  const [camPixelSize, setCamPixelSize] = useState({ width: 220, height: 220 });
  const [stageSize, setStageSize] = useState({ width: 960, height: 540 });
  const [cameraSelected, setCameraSelected] = useState(false);
  const [snapGuides, setSnapGuides] = useState<{ x: boolean; y: boolean }>({
    x: false,
    y: false,
  });

  // Attach streams to preview video elements
  useEffect(() => {
    const el = screenVideoRef.current;
    if (!el) return;
    el.srcObject = screenStream;
    if (screenStream) {
      el.play().catch(() => undefined);
    }
  }, [screenStream]);

  useEffect(() => {
    const el = cameraVideoRef.current;
    if (!el) return;
    el.srcObject = cameraStream;
    if (cameraStream) {
      el.play().catch(() => undefined);
    }
  }, [cameraStream, camera.enabled]);

  // Observe stage & camera overlay pixel dimensions for 1:1 SVG mask precision
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setStageSize({
          width: Math.max(1, entry.contentRect.width),
          height: Math.max(1, entry.contentRect.height),
        });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const el = camContainerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setCamPixelSize({
          width: Math.max(1, entry.contentRect.width),
          height: Math.max(1, entry.contentRect.height),
        });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [camera.enabled]);

  // Dragging & resizing camera overlay across the entire stage
  const startCameraDrag = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    setCameraSelected(true);
    const stageEl = stageRef.current;
    if (!stageEl) return;

    const rect = stageEl.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const initX = camera.x;
    const initY = camera.y;
    const camW = camera.width;
    const camH = camera.height;

    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) / rect.width;
      const dy = (ev.clientY - startY) / rect.height;
      let nextX = Math.max(0, Math.min(1 - camW, initX + dx));
      let nextY = Math.max(0, Math.min(1 - camH, initY + dy));

      // Gentle magnetic center snap
      const centerX = nextX + camW / 2;
      const centerY = nextY + camH / 2;
      const snapX = Math.abs(centerX - 0.5) < 0.014;
      const snapY = Math.abs(centerY - 0.5) < 0.014;
      if (snapX) nextX = 0.5 - camW / 2;
      if (snapY) nextY = 0.5 - camH / 2;
      setSnapGuides({ x: snapX, y: snapY });

      onChangeCamera((prev) => ({
        ...prev,
        x: nextX,
        y: nextY,
      }));
    };

    const onUp = () => {
      setSnapGuides({ x: false, y: false });
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startCameraResize = (handle: ResizeHandle, e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    setCameraSelected(true);
    const stageEl = stageRef.current;
    if (!stageEl) return;

    const rect = stageEl.getBoundingClientRect();
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const init = {
      x: camera.x,
      y: camera.y,
      w: camera.width,
      h: camera.height,
    };
    const stageAspect = rect.width / Math.max(1, rect.height);
    const lockedPixelRatio =
      (init.w * rect.width) / Math.max(1, init.h * rect.height);

    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startClientX) / rect.width;
      const dy = (ev.clientY - startClientY) / rect.height;

      let nx = init.x;
      let ny = init.y;
      let nw = init.w;
      let nh = init.h;

      if (handle.includes('e')) nw = init.w + dx;
      if (handle.includes('s')) nh = init.h + dy;
      if (handle.includes('w')) {
        nw = init.w - dx;
        nx = init.x + dx;
      }
      if (handle.includes('n')) {
        nh = init.h - dy;
        ny = init.y + dy;
      }

      const minNorm = 0.08;
      if (nw < minNorm) {
        if (handle.includes('w')) nx -= minNorm - nw;
        nw = minNorm;
      }
      if (nh < minNorm) {
        if (handle.includes('n')) ny -= minNorm - nh;
        nh = minNorm;
      }

      // Preserve visual pixel aspect ratio on corner handles when lockAspect is active
      if (camera.lockAspect && handle.length === 2) {
        if (Math.abs(dx) >= Math.abs(dy)) {
          const targetH = (nw * stageAspect) / lockedPixelRatio;
          if (handle.includes('n')) {
            ny = init.y + (init.h - targetH);
          }
          nh = targetH;
        } else {
          const targetW = (nh * lockedPixelRatio) / stageAspect;
          if (handle.includes('w')) {
            nx = init.x + (init.w - targetW);
          }
          nw = targetW;
        }
      }

      // Clamp inside stage
      nx = Math.max(0, nx);
      ny = Math.max(0, ny);
      if (nx + nw > 1) nw = 1 - nx;
      if (ny + nh > 1) nh = 1 - ny;

      onChangeCamera((prev) => ({
        ...prev,
        x: nx,
        y: ny,
        width: Math.max(minNorm, nw),
        height: Math.max(minNorm, nh),
      }));
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Dragging & resizing custom crop area overlay
  const startCropDrag = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const stageEl = stageRef.current;
    if (!stageEl) return;

    const rect = stageEl.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const init = { ...cropArea };

    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) / rect.width;
      const dy = (ev.clientY - startY) / rect.height;
      onChangeCropArea({
        ...init,
        x: Math.max(0, Math.min(1 - init.width, init.x + dx)),
        y: Math.max(0, Math.min(1 - init.height, init.y + dy)),
      });
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startCropResize = (handle: ResizeHandle, e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const stageEl = stageRef.current;
    if (!stageEl) return;

    const rect = stageEl.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const init = { ...cropArea };

    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) / rect.width;
      const dy = (ev.clientY - startY) / rect.height;

      let nx = init.x;
      let ny = init.y;
      let nw = init.width;
      let nh = init.height;

      if (handle.includes('e')) nw = init.width + dx;
      if (handle.includes('s')) nh = init.height + dy;
      if (handle.includes('w')) {
        nw = init.width - dx;
        nx = init.x + dx;
      }
      if (handle.includes('n')) {
        nh = init.height - dy;
        ny = init.y + dy;
      }

      const minC = 0.12;
      if (nw < minC) {
        if (handle.includes('w')) nx -= minC - nw;
        nw = minC;
      }
      if (nh < minC) {
        if (handle.includes('n')) ny -= minC - nh;
        nh = minC;
      }

      nx = Math.max(0, nx);
      ny = Math.max(0, ny);
      if (nx + nw > 1) nw = 1 - nx;
      if (ny + nh > 1) nh = 1 - ny;

      onChangeCropArea({
        x: nx,
        y: ny,
        width: nw,
        height: nh,
      });
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const applyCropAspectPreset = (ratio: number | null) => {
    if (!ratio) {
      onChangeCropArea({ x: 0.1, y: 0.1, width: 0.8, height: 0.8 });
      return;
    }
    const srcAspect =
      screenVideoSize.width > 0 && screenVideoSize.height > 0
        ? screenVideoSize.width / screenVideoSize.height
        : 16 / 9;

    let w = 0.72;
    let h = (w * srcAspect) / ratio;
    if (h > 0.86) {
      h = 0.86;
      w = (h * ratio) / srcAspect;
    }
    onChangeCropArea({
      x: (1 - w) / 2,
      y: (1 - h) / 2,
      width: w,
      height: h,
    });
  };

  const showCropEditor =
    Boolean(screenStream) &&
    captureMode === 'custom-area' &&
    !previewCroppedOutput &&
    recordingStatus === 'idle';

  const isCroppedView =
    Boolean(screenStream) &&
    captureMode === 'custom-area' &&
    (previewCroppedOutput || recordingStatus !== 'idle');

  const stageAspect = (() => {
    if (!screenStream || screenVideoSize.width === 0) return 16 / 9;
    const base = screenVideoSize.width / screenVideoSize.height;
    if (isCroppedView) {
      return (screenVideoSize.width * cropArea.width) / (screenVideoSize.height * cropArea.height);
    }
    return base;
  })();

  const maskSvgPath = getMaskSvgPath(camera.mask, camPixelSize.width, camPixelSize.height);

  const cropPixelW = Math.round((screenVideoSize.width || 1920) * cropArea.width);
  const cropPixelH = Math.round((screenVideoSize.height || 1080) * cropArea.height);

  const handlePositions: Array<{ id: ResizeHandle; cls: string }> = [
    { id: 'nw', cls: '-top-1.5 -left-1.5 cursor-nwse-resize' },
    { id: 'n', cls: '-top-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize' },
    { id: 'ne', cls: '-top-1.5 -right-1.5 cursor-nesw-resize' },
    { id: 'e', cls: 'top-1/2 -right-1.5 -translate-y-1/2 cursor-ew-resize' },
    { id: 'se', cls: '-bottom-1.5 -right-1.5 cursor-nwse-resize' },
    { id: 's', cls: '-bottom-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize' },
    { id: 'sw', cls: '-bottom-1.5 -left-1.5 cursor-nesw-resize' },
    { id: 'w', cls: 'top-1/2 -left-1.5 -translate-y-1/2 cursor-ew-resize' },
  ];

  return (
    <div className="flex flex-col flex-1 min-w-0 h-full">
      {/* Contextual Stage Bar for Custom Area / Source */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-2.5 border-b border-white/[0.07] bg-[#10141D]">
        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
          <div className="flex items-center gap-1 bg-[#161B26] p-0.5 rounded-md border border-white/[0.07]">
            {(
              [
                { id: 'screen', label: 'Pantalla' },
                { id: 'window', label: 'Ventana' },
                { id: 'custom-area', label: 'Área personalizada' },
              ] as const
            ).map((item) => {
              const active = captureMode === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={recordingStatus !== 'idle'}
                  onClick={() => {
                    if (!screenStream) {
                      onStartScreenCapture(item.id);
                    } else if (item.id === 'custom-area') {
                      onSelectCaptureMode('custom-area');
                    } else if (captureMode === 'custom-area') {
                      onSelectCaptureMode(item.id);
                    } else {
                      onStartScreenCapture(item.id);
                    }
                  }}
                  className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer disabled:opacity-45 ${
                    active
                      ? 'bg-[#252E40] text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          {screenStream ? (
            <span className="font-mono text-slate-300">
              {isCroppedView || captureMode === 'custom-area'
                ? `${cropPixelW} × ${cropPixelH} px`
                : `${screenVideoSize.width || 1920} × ${screenVideoSize.height || 1080} px`}
            </span>
          ) : (
            <span>Sin fuente de pantalla</span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {screenStream && captureMode === 'custom-area' && (
            <>
              <div className="hidden sm:flex items-center gap-1 bg-[#171C28] p-0.5 rounded-md border border-white/[0.07]">
                <button
                  type="button"
                  onClick={() => applyCropAspectPreset(null)}
                  className="px-2 py-1 text-[11px] text-slate-300 hover:text-white rounded transition-colors cursor-pointer whitespace-nowrap"
                >
                  Libre
                </button>
                <button
                  type="button"
                  onClick={() => applyCropAspectPreset(16 / 9)}
                  className="px-2 py-1 text-[11px] text-slate-300 hover:text-white rounded transition-colors cursor-pointer whitespace-nowrap"
                >
                  16:9
                </button>
                <button
                  type="button"
                  onClick={() => applyCropAspectPreset(9 / 16)}
                  className="px-2 py-1 text-[11px] text-slate-300 hover:text-white rounded transition-colors cursor-pointer whitespace-nowrap"
                >
                  9:16
                </button>
                <button
                  type="button"
                  onClick={() => applyCropAspectPreset(1)}
                  className="px-2 py-1 text-[11px] text-slate-300 hover:text-white rounded transition-colors cursor-pointer whitespace-nowrap"
                >
                  1:1
                </button>
              </div>
              <button
                type="button"
                onClick={() => onTogglePreviewCropped(!previewCroppedOutput)}
                disabled={recordingStatus !== 'idle'}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 ${
                  previewCroppedOutput
                    ? 'bg-slate-100 text-slate-900'
                    : 'bg-[#171C28] text-slate-200 hover:bg-[#1E2534] border border-white/[0.08]'
                }`}
              >
                {previewCroppedOutput ? <Crop className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>{previewCroppedOutput ? 'Ajustar recorte' : 'Ver resultado'}</span>
              </button>
            </>
          )}

          {screenStream && (
            <>
              <button
                type="button"
                onClick={() => onStartScreenCapture(captureMode)}
                disabled={recordingStatus !== 'idle'}
                className="px-2.5 py-1.5 rounded-md text-xs font-medium text-slate-200 hover:text-white bg-[#171C28] hover:bg-[#1E2534] border border-white/[0.08] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
              >
                Cambiar fuente
              </button>
              <button
                type="button"
                onClick={onStopScreenCapture}
                disabled={recordingStatus !== 'idle'}
                className="px-2.5 py-1.5 rounded-md text-xs font-medium text-slate-300 hover:text-white bg-[#171C28] hover:bg-[#1E2534] border border-white/[0.08] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
              >
                Detener fuente
              </button>
            </>
          )}
        </div>
      </div>

      {/* Main Viewport Canvas */}
      <div
        className="flex-1 studio-grid-bg flex items-center justify-center p-4 lg:p-6 overflow-hidden relative"
        onPointerDown={() => setCameraSelected(false)}
      >
        <div
          ref={stageRef}
          style={{
            aspectRatio: `${stageAspect}`,
            maxHeight: '100%',
            maxWidth: '100%',
          }}
          className="relative w-full max-w-[1080px] rounded-xl overflow-hidden bg-[#07090D] border border-white/[0.1] shadow-2xl select-none"
        >
          {/* Screen / Window / Cropped Video Feed */}
          {screenStream ? (
            <div className="absolute inset-0 overflow-hidden">
              <video
                ref={screenVideoRef}
                muted
                playsInline
                autoPlay
                style={
                  isCroppedView
                    ? {
                        position: 'absolute',
                        width: `${(1 / cropArea.width) * 100}%`,
                        height: `${(1 / cropArea.height) * 100}%`,
                        left: `${-(cropArea.x / cropArea.width) * 100}%`,
                        top: `${-(cropArea.y / cropArea.height) * 100}%`,
                        maxWidth: 'none',
                        objectFit: 'fill',
                      }
                    : {
                        width: '100%',
                        height: '100%',
                        objectFit: 'contain',
                      }
                }
              />
            </div>
          ) : (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center p-6 text-center pointer-events-auto">
              <div className="max-w-md space-y-5">
                <div className="space-y-1.5">
                  <h2 className="text-xl font-semibold tracking-tight text-white">
                    Selecciona una fuente para comenzar
                  </h2>
                  <p className="text-sm text-slate-400">
                    Elige pantalla completa, una ventana específica o define un área personalizada. Puedes ajustar tu cámara y máscara libremente sobre el lienzo.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    onClick={() => onStartScreenCapture('screen')}
                    className="flex flex-col items-center gap-2 px-4 py-3.5 rounded-lg bg-[#141923] hover:bg-[#1B2230] border border-white/[0.09] text-slate-100 transition-colors cursor-pointer"
                  >
                    <Monitor className="w-5 h-5 text-slate-300" />
                    <span className="text-xs font-medium whitespace-nowrap">Pantalla</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onStartScreenCapture('window')}
                    className="flex flex-col items-center gap-2 px-4 py-3.5 rounded-lg bg-[#141923] hover:bg-[#1B2230] border border-white/[0.09] text-slate-100 transition-colors cursor-pointer"
                  >
                    <AppWindow className="w-5 h-5 text-slate-300" />
                    <span className="text-xs font-medium whitespace-nowrap">Ventana</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onStartScreenCapture('custom-area')}
                    className="flex flex-col items-center gap-2 px-4 py-3.5 rounded-lg bg-[#141923] hover:bg-[#1B2230] border border-white/[0.09] text-slate-100 transition-colors cursor-pointer"
                  >
                    <Scan className="w-5 h-5 text-slate-300" />
                    <span className="text-xs font-medium whitespace-nowrap">Área libre</span>
                  </button>
                </div>

                {displayCaptureBlocked && (
                  <div className="pt-2 space-y-2">
                    <p className="text-xs text-amber-300">
                      La vista previa incrustada restringe la captura de pantalla. Abre el estudio en una pestaña nueva para habilitar Pantalla, Ventana y Área personalizada.
                    </p>
                    <a
                      href={typeof window !== 'undefined' ? window.location.href : '#'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center px-4 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-semibold transition-colors"
                    >
                      Abrir estudio en pestaña nueva
                    </a>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Custom Crop Overlay */}
          {showCropEditor && (
            <div className="absolute inset-0 z-10 pointer-events-none">
              {/* Outer dark scrim around crop box using 4 rectangles */}
              <div
                className="absolute bg-black/60"
                style={{
                  left: 0,
                  top: 0,
                  right: 0,
                  height: `${cropArea.y * 100}%`,
                }}
              />
              <div
                className="absolute bg-black/60"
                style={{
                  left: 0,
                  top: `${(cropArea.y + cropArea.height) * 100}%`,
                  right: 0,
                  bottom: 0,
                }}
              />
              <div
                className="absolute bg-black/60"
                style={{
                  left: 0,
                  top: `${cropArea.y * 100}%`,
                  width: `${cropArea.x * 100}%`,
                  height: `${cropArea.height * 100}%`,
                }}
              />
              <div
                className="absolute bg-black/60"
                style={{
                  left: `${(cropArea.x + cropArea.width) * 100}%`,
                  top: `${cropArea.y * 100}%`,
                  right: 0,
                  height: `${cropArea.height * 100}%`,
                }}
              />

              {/* Interactive Crop Frame */}
              <div
                onPointerDown={startCropDrag}
                style={{
                  left: `${cropArea.x * 100}%`,
                  top: `${cropArea.y * 100}%`,
                  width: `${cropArea.width * 100}%`,
                  height: `${cropArea.height * 100}%`,
                }}
                className="absolute border-2 border-amber-400 pointer-events-auto cursor-move"
              >
                <div className="absolute -top-7 left-0 px-2 py-0.5 rounded bg-amber-400 text-slate-950 font-mono text-[11px] font-semibold whitespace-nowrap">
                  Área: {cropPixelW} × {cropPixelH}
                </div>

                {/* Rule of thirds subtle lines */}
                <div className="absolute inset-0 grid grid-cols-3 grid-rows-3 pointer-events-none opacity-30">
                  <div className="border-r border-b border-amber-200/50" />
                  <div className="border-r border-b border-amber-200/50" />
                  <div className="border-b border-amber-200/50" />
                  <div className="border-r border-b border-amber-200/50" />
                  <div className="border-r border-b border-amber-200/50" />
                  <div className="border-b border-amber-200/50" />
                  <div className="border-r border-amber-200/50" />
                  <div className="border-r border-amber-200/50" />
                  <div />
                </div>

                {handlePositions.map((h) => (
                  <div
                    key={`crop-${h.id}`}
                    onPointerDown={(e) => startCropResize(h.id, e)}
                    className={`absolute w-3 h-3 bg-amber-400 border border-slate-950 rounded-xs ${h.cls}`}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Center Alignment Guides when dragging camera */}
          {snapGuides.x && (
            <div className="absolute top-0 bottom-0 left-1/2 w-px bg-rose-400/70 z-20 pointer-events-none" />
          )}
          {snapGuides.y && (
            <div className="absolute left-0 right-0 top-1/2 h-px bg-rose-400/70 z-20 pointer-events-none" />
          )}

          {/* Draggable & Resizable Masked Camera Overlay */}
          {camera.enabled && (
            <div
              ref={camContainerRef}
              onPointerDown={startCameraDrag}
              style={{
                left: `${camera.x * 100}%`,
                top: `${camera.y * 100}%`,
                width: `${camera.width * 100}%`,
                height: `${camera.height * 100}%`,
              }}
              className="absolute z-30 group cursor-grab active:cursor-grabbing touch-none"
            >
              {/* Hidden SVG clipPath definition sized 1:1 in pixels */}
              <svg
                width="0"
                height="0"
                className="absolute pointer-events-none"
                aria-hidden="true"
              >
                <defs>
                  <clipPath id={clipPathId} clipPathUnits="userSpaceOnUse">
                    <path d={maskSvgPath} />
                  </clipPath>
                </defs>
              </svg>

              {/* Clipped Camera Layer with Opacity & Shadow */}
              <div
                style={{
                  opacity: camera.opacity,
                  filter: camera.mask.shadow
                    ? 'drop-shadow(0 10px 24px rgba(0, 0, 0, 0.55))'
                    : undefined,
                }}
                className="w-full h-full relative"
              >
                <div
                  style={{ clipPath: `url(#${clipPathId})` }}
                  className="w-full h-full bg-slate-900 overflow-hidden relative"
                >
                  {cameraStream ? (
                    <video
                      ref={cameraVideoRef}
                      muted
                      playsInline
                      autoPlay
                      style={{
                        transform: camera.mirrored ? 'scaleX(-1)' : undefined,
                      }}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center bg-[#181E2B] text-slate-400 p-2 text-center">
                      <Camera className="w-6 h-6 mb-1 opacity-75" />
                      <span className="text-[11px] font-medium">Sin cámara</span>
                    </div>
                  )}
                </div>

                {/* Crisp SVG Border Overlay matching exact mask path */}
                {camera.mask.borderWidth > 0 && (
                  <svg
                    viewBox={`0 0 ${camPixelSize.width} ${camPixelSize.height}`}
                    className="absolute inset-0 w-full h-full pointer-events-none overflow-visible"
                  >
                    <path
                      d={maskSvgPath}
                      fill="none"
                      stroke={camera.mask.borderColor}
                      strokeWidth={camera.mask.borderWidth}
                    />
                  </svg>
                )}
              </div>

              {/* Interactive Bounding Frame & 8 Resize Handles */}
              <div
                className={`absolute inset-0 border border-dashed transition-opacity pointer-events-none ${
                  cameraSelected
                    ? 'border-white/70 opacity-100'
                    : 'border-white/40 opacity-0 group-hover:opacity-100'
                }`}
              />
              {handlePositions.map((h) => (
                <div
                  key={`cam-${h.id}`}
                  onPointerDown={(e) => startCameraResize(h.id, e)}
                  className={`absolute w-3 h-3 rounded-full bg-white border-2 border-slate-950 shadow transition-opacity ${
                    cameraSelected
                      ? 'opacity-100'
                      : 'opacity-0 group-hover:opacity-100'
                  } ${h.cls}`}
                />
              ))}

              {/* Compact Floating Quick Controls above/below camera when selected */}
              <div
                onPointerDown={(e) => e.stopPropagation()}
                className={`absolute -top-9 left-1/2 -translate-x-1/2 flex items-center gap-1 px-1.5 py-1 rounded-md bg-[#121620]/95 border border-white/10 shadow-lg transition-opacity ${
                  cameraSelected
                    ? 'opacity-100 pointer-events-auto'
                    : 'opacity-0 group-hover:opacity-100 pointer-events-none group-hover:pointer-events-auto'
                }`}
              >
                <button
                  type="button"
                  onClick={() =>
                    onChangeCamera((prev) => ({ ...prev, mirrored: !prev.mirrored }))
                  }
                  title="Voltear horizontalmente"
                  className={`p-1 rounded hover:bg-white/10 transition-colors cursor-pointer ${
                    camera.mirrored ? 'text-white' : 'text-slate-400'
                  }`}
                >
                  <FlipHorizontal2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onChangeCamera((prev) => ({ ...prev, lockAspect: !prev.lockAspect }))
                  }
                  title={
                    camera.lockAspect ? 'Proporción bloqueada' : 'Proporción libre'
                  }
                  className={`p-1 rounded hover:bg-white/10 transition-colors cursor-pointer ${
                    camera.lockAspect ? 'text-white' : 'text-slate-400'
                  }`}
                >
                  {camera.lockAspect ? (
                    <Lock className="w-3.5 h-3.5" />
                  ) : (
                    <Unlock className="w-3.5 h-3.5" />
                  )}
                </button>
                <span className="font-mono text-[10px] text-slate-300 px-1 whitespace-nowrap">
                  {Math.round(camera.opacity * 100)}%
                </span>
              </div>
            </div>
          )}

          {/* Countdown Overlay */}
          {recordingStatus === 'countdown' && (
            <div className="absolute inset-0 z-40 bg-black/65 backdrop-blur-xs flex flex-col items-center justify-center">
              <div className="text-7xl font-display font-bold text-white tabular-nums">
                {countdownValue}
              </div>
              <p className="text-sm text-slate-300 mt-2">Preparando grabación...</p>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Transport & Mixer Strip */}
      <div className="px-5 py-3.5 border-t border-white/[0.08] bg-[#10141D] flex flex-wrap items-center justify-between gap-4">
        {/* Timer + Live State */}
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2.5">
            {recordingStatus === 'recording' && (
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse" />
            )}
            <span className="font-mono text-xl font-semibold tracking-tight text-white">
              {formatDuration(elapsedMs)}
            </span>
          </div>

          <span className="text-xs text-slate-400 font-medium">
            {recordingStatus === 'idle'
              ? 'Listo para grabar'
              : recordingStatus === 'countdown'
              ? 'Iniciando...'
              : recordingStatus === 'recording'
              ? 'Grabando'
              : 'Grabación en pausa'}
          </span>
        </div>

        {/* Center Primary Transport Controls */}
        <div className="flex items-center gap-2.5">
          {recordingStatus === 'idle' && (
            <button
              type="button"
              onClick={onStartRecording}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <span className="w-2.5 h-2.5 rounded-full bg-white" />
              <span>Iniciar grabación</span>
            </button>
          )}

          {recordingStatus === 'recording' && (
            <>
              <button
                type="button"
                onClick={onPauseRecording}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#1C2230] hover:bg-[#252D40] border border-white/[0.1] text-slate-100 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Pause className="w-4 h-4" />
                <span>Pausar</span>
              </button>
              <button
                type="button"
                onClick={onStopRecording}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>Detener</span>
              </button>
            </>
          )}

          {recordingStatus === 'paused' && (
            <>
              <button
                type="button"
                onClick={onResumeRecording}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Reanudar</span>
              </button>
              <button
                type="button"
                onClick={onStopRecording}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>Detener</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={onCaptureSnapshot}
            disabled={!screenStream && !cameraStream}
            title="Guardar captura instantánea PNG"
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-[#161B26] hover:bg-[#1E2534] border border-white/[0.08] text-slate-200 text-xs font-medium transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            <span>Instantánea PNG</span>
          </button>
        </div>

        {/* Right Quick Input Toggles & Mini VU */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              onChangeAudioConfig((prev) => ({
                ...prev,
                micEnabled: !prev.micEnabled,
              }))
            }
            className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              audioConfig.micEnabled && hasMicAudio
                ? 'bg-[#171C28] border-white/[0.1] text-slate-100'
                : 'bg-[#12151E] border-white/[0.06] text-slate-400'
            }`}
            title="Activar o silenciar micrófono"
          >
            {audioConfig.micEnabled ? (
              <Mic className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <MicOff className="w-3.5 h-3.5 text-rose-400" />
            )}
            <span>Mic</span>
            <span className="w-8 h-1.5 rounded-full bg-slate-800 overflow-hidden">
              <span
                className="block h-full bg-emerald-400 transition-[width] duration-75"
                style={{ width: `${Math.round(micLevel * 100)}%` }}
              />
            </span>
          </button>

          <button
            type="button"
            onClick={() =>
              onChangeAudioConfig((prev) => ({
                ...prev,
                systemAudioEnabled: !prev.systemAudioEnabled,
              }))
            }
            className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              audioConfig.systemAudioEnabled && hasSystemAudio
                ? 'bg-[#171C28] border-white/[0.1] text-slate-100'
                : 'bg-[#12151E] border-white/[0.06] text-slate-400'
            }`}
            title="Activar o silenciar audio del equipo"
          >
            {audioConfig.systemAudioEnabled ? (
              <Volume2 className="w-3.5 h-3.5 text-sky-400" />
            ) : (
              <VolumeX className="w-3.5 h-3.5 text-slate-500" />
            )}
            <span>Equipo</span>
            <span className="w-8 h-1.5 rounded-full bg-slate-800 overflow-hidden">
              <span
                className="block h-full bg-sky-400 transition-[width] duration-75"
                style={{ width: `${Math.round(systemLevel * 100)}%` }}
              />
            </span>
          </button>

          <button
            type="button"
            onClick={() =>
              onChangeCamera((prev) => ({ ...prev, enabled: !prev.enabled }))
            }
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              camera.enabled
                ? 'bg-[#171C28] border-white/[0.1] text-slate-100'
                : 'bg-[#12151E] border-white/[0.06] text-slate-400'
            }`}
            title="Mostrar u ocultar cámara"
          >
            {camera.enabled ? (
              <Camera className="w-3.5 h-3.5 text-slate-200" />
            ) : (
              <CameraOff className="w-3.5 h-3.5 text-slate-500" />
            )}
            <span>Cámara</span>
          </button>
        </div>
      </div>
    </div>
  );
};
