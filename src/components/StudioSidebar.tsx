import React, { useState } from 'react';
import {
  AppWindow,
  Camera,
  FlipHorizontal2,
  Lock,
  Mic,
  Monitor,
  RefreshCw,
  Scan,
  SlidersHorizontal,
  Unlock,
  Volume2,
} from 'lucide-react';
import type {
  AudioConfig,
  CameraOverlayState,
  CaptureMode,
  MaskPresetId,
  MediaDeviceOption,
  RecordingSettings,
  RecordingStatus,
} from '../types/studio';
import {
  getMaskPolygonPoints,
  getMaskSvgPath,
  MASK_PRESETS,
} from '../utils/maskGeometry';
import { PolygonVertexEditor } from './PolygonVertexEditor';

interface StudioSidebarProps {
  cameras: MediaDeviceOption[];
  microphones: MediaDeviceOption[];
  speakers: MediaDeviceOption[];
  selectedCameraId: string;
  onSelectCameraId: (id: string) => void;
  onRefreshDevices: () => void;
  captureMode: CaptureMode;
  onSelectCaptureMode: (mode: CaptureMode) => void;
  onStartScreenCapture: (mode: CaptureMode) => void;
  hasScreenStream: boolean;
  camera: CameraOverlayState;
  onChangeCamera: (updater: (prev: CameraOverlayState) => CameraOverlayState) => void;
  audioConfig: AudioConfig;
  onChangeAudioConfig: (updater: (prev: AudioConfig) => AudioConfig) => void;
  micLevel: number;
  systemLevel: number;
  hasSystemAudioTrack: boolean;
  settings: RecordingSettings;
  onChangeSettings: (updater: (prev: RecordingSettings) => RecordingSettings) => void;
  recordingStatus: RecordingStatus;
}

type InspectorTab = 'sources' | 'mask' | 'settings';

const BORDER_COLORS = ['#FFFFFF', '#0F172A', '#F43F5E', '#38BDF8', '#F59E0B', '#10B981'];

export const StudioSidebar: React.FC<StudioSidebarProps> = ({
  cameras,
  microphones,
  speakers,
  selectedCameraId,
  onSelectCameraId,
  onRefreshDevices,
  captureMode,
  onSelectCaptureMode,
  onStartScreenCapture,
  hasScreenStream,
  camera,
  onChangeCamera,
  audioConfig,
  onChangeAudioConfig,
  micLevel,
  systemLevel,
  hasSystemAudioTrack,
  settings,
  onChangeSettings,
  recordingStatus,
}) => {
  const [activeTab, setActiveTab] = useState<InspectorTab>('sources');
  const isLockedDuringRec = recordingStatus !== 'idle';

  const setPreset = (preset: MaskPresetId) => {
    onChangeCamera((prev) => ({
      ...prev,
      mask: {
        ...prev.mask,
        preset,
        cornerRadius:
          preset === 'rounded-rect' && prev.mask.cornerRadius === 0
            ? 14
            : preset !== 'rounded-rect' && preset !== 'circle' && prev.mask.cornerRadius > 20
            ? 0
            : prev.mask.cornerRadius,
      },
    }));
  };

  const convertCurrentShapeToCustom = () => {
    const pts = getMaskPolygonPoints(camera.mask);
    onChangeCamera((prev) => ({
      ...prev,
      mask: {
        ...prev.mask,
        preset: 'custom-polygon',
        customPoints: pts,
      },
    }));
  };

  const snapCameraCorner = (pos: 'tl' | 'tr' | 'center' | 'bl' | 'br') => {
    const margin = 0.03;
    onChangeCamera((prev) => {
      if (pos === 'tl') return { ...prev, x: margin, y: margin };
      if (pos === 'tr') return { ...prev, x: 1 - prev.width - margin, y: margin };
      if (pos === 'bl') return { ...prev, x: margin, y: 1 - prev.height - margin };
      if (pos === 'br') {
        return {
          ...prev,
          x: 1 - prev.width - margin,
          y: 1 - prev.height - margin,
        };
      }
      return {
        ...prev,
        x: (1 - prev.width) / 2,
        y: (1 - prev.height) / 2,
      };
    });
  };

  const updateCameraScale = (scalePct: number) => {
    const targetW = Math.max(0.1, Math.min(0.65, scalePct / 100));
    onChangeCamera((prev) => {
      const ratio = prev.height / Math.max(0.05, prev.width);
      const nextH = prev.lockAspect ? Math.min(0.75, targetW * ratio) : prev.height;
      return {
        ...prev,
        width: targetW,
        height: nextH,
        x: Math.min(prev.x, 1 - targetW),
        y: Math.min(prev.y, 1 - nextH),
      };
    });
  };

  const showPolygonControls =
    camera.mask.preset !== 'circle' && camera.mask.preset !== 'rounded-rect';

  return (
    <aside className="w-full lg:w-[356px] shrink-0 border-t lg:border-t-0 lg:border-l border-white/[0.08] bg-[#10141D] flex flex-col h-full overflow-hidden">
      {/* Segmented Inspector Navigation */}
      <div className="p-3 border-b border-white/[0.08]">
        <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#0B0D12] border border-white/[0.06]">
          <button
            type="button"
            onClick={() => setActiveTab('sources')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'sources'
                ? 'bg-[#1B2230] text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Fuentes
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('mask')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'mask'
                ? 'bg-[#1B2230] text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Máscara
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'settings'
                ? 'bg-[#1B2230] text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Ajustes
          </button>
        </div>
      </div>

      {/* Scrollable Inspector Body */}
      <div className="flex-1 overflow-y-auto studio-scroll p-4 space-y-6">
        {activeTab === 'sources' && (
          <>
            {/* Screen Capture Mode */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-200">Captura de pantalla</h3>
                <span className="text-[11px] text-slate-400">
                  {hasScreenStream ? 'Conectada' : 'Sin señal'}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'screen', label: 'Pantalla', Icon: Monitor },
                    { id: 'window', label: 'Ventana', Icon: AppWindow },
                    { id: 'custom-area', label: 'Área', Icon: Scan },
                  ] as const
                ).map(({ id, label, Icon }) => {
                  const active = captureMode === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      disabled={isLockedDuringRec}
                      onClick={() => {
                        if (!hasScreenStream) {
                          onStartScreenCapture(id);
                        } else if (id === 'custom-area') {
                          onSelectCaptureMode('custom-area');
                        } else if (captureMode === 'custom-area') {
                          onSelectCaptureMode(id);
                        } else {
                          onStartScreenCapture(id);
                        }
                      }}
                      className={`flex flex-col items-center gap-1.5 py-2.5 px-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer disabled:opacity-45 ${
                        active
                          ? 'bg-[#1B2230] border-white/25 text-white'
                          : 'bg-[#141923] border-white/[0.06] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      <span className="whitespace-nowrap">{label}</span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                disabled={isLockedDuringRec}
                onClick={() => onStartScreenCapture(captureMode)}
                className="w-full py-2 px-4 rounded-lg bg-slate-100 hover:bg-white text-slate-950 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap"
              >
                {hasScreenStream
                  ? 'Cambiar pantalla o ventana'
                  : 'Seleccionar fuente de pantalla'}
              </button>
            </section>

            <hr className="border-white/[0.07]" />

            {/* Camera Source */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Camera className="w-3.5 h-3.5 text-slate-400" />
                  <h3 className="text-xs font-semibold text-slate-200">Cámara</h3>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onRefreshDevices}
                    title="Actualizar dispositivos del equipo"
                    className="p-1 text-slate-400 hover:text-white transition-colors cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onChangeCamera((prev) => ({ ...prev, enabled: !prev.enabled }))
                    }
                    className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                      camera.enabled
                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                        : 'bg-[#161B26] text-slate-400 border border-white/[0.08]'
                    }`}
                  >
                    {camera.enabled ? 'Activa' : 'Oculta'}
                  </button>
                </div>
              </div>

              <select
                value={selectedCameraId}
                onChange={(e) => onSelectCameraId(e.target.value)}
                className="w-full bg-[#151A24] border border-white/[0.09] rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-white/30"
              >
                {cameras.length === 0 ? (
                  <option value="">Cámara predeterminada</option>
                ) : (
                  cameras.map((cam) => (
                    <option key={cam.deviceId} value={cam.deviceId}>
                      {cam.label}
                    </option>
                  ))
                )}
              </select>

              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-400">Modo espejo horizontal</span>
                <button
                  type="button"
                  onClick={() =>
                    onChangeCamera((prev) => ({ ...prev, mirrored: !prev.mirrored }))
                  }
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-[11px] font-medium transition-colors cursor-pointer ${
                    camera.mirrored
                      ? 'bg-[#1C2332] border-white/20 text-white'
                      : 'bg-[#141923] border-white/[0.07] text-slate-400'
                  }`}
                >
                  <FlipHorizontal2 className="w-3.5 h-3.5" />
                  <span>{camera.mirrored ? 'Activado' : 'Normal'}</span>
                </button>
              </div>
            </section>

            <hr className="border-white/[0.07]" />

            {/* Microphone Mixer */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Mic className="w-3.5 h-3.5 text-slate-400" />
                  <h3 className="text-xs font-semibold text-slate-200">Micrófono</h3>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onChangeAudioConfig((prev) => ({
                      ...prev,
                      micEnabled: !prev.micEnabled,
                    }))
                  }
                  className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                    audioConfig.micEnabled
                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                      : 'bg-[#161B26] text-slate-400 border border-white/[0.08]'
                  }`}
                >
                  {audioConfig.micEnabled ? 'Activo' : 'Silenciado'}
                </button>
              </div>

              <select
                value={audioConfig.micDeviceId}
                onChange={(e) =>
                  onChangeAudioConfig((prev) => ({
                    ...prev,
                    micDeviceId: e.target.value,
                  }))
                }
                className="w-full bg-[#151A24] border border-white/[0.09] rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-white/30"
              >
                {microphones.length === 0 ? (
                  <option value="">Micrófono predeterminado</option>
                ) : (
                  microphones.map((mic) => (
                    <option key={mic.deviceId} value={mic.deviceId}>
                      {mic.label}
                    </option>
                  ))
                )}
              </select>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span>Ganancia de entrada</span>
                  <span className="font-mono text-slate-200">
                    {Math.round(audioConfig.micGain * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={150}
                  value={Math.round(audioConfig.micGain * 100)}
                  onChange={(e) =>
                    onChangeAudioConfig((prev) => ({
                      ...prev,
                      micGain: Number(e.target.value) / 100,
                    }))
                  }
                  className="w-full studio-range"
                />
                <div className="h-1.5 w-full rounded-full bg-[#0B0D12] overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-emerald-500 via-emerald-400 to-amber-400 transition-[width] duration-75"
                    style={{ width: `${Math.round(micLevel * 100)}%` }}
                  />
                </div>
              </div>
            </section>

            <hr className="border-white/[0.07]" />

            {/* System Audio */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Volume2 className="w-3.5 h-3.5 text-slate-400" />
                  <h3 className="text-xs font-semibold text-slate-200">Audio del equipo</h3>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onChangeAudioConfig((prev) => ({
                      ...prev,
                      systemAudioEnabled: !prev.systemAudioEnabled,
                    }))
                  }
                  className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                    audioConfig.systemAudioEnabled
                      ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                      : 'bg-[#161B26] text-slate-400 border border-white/[0.08]'
                  }`}
                >
                  {audioConfig.systemAudioEnabled ? 'Activo' : 'Silenciado'}
                </button>
              </div>

              <p className="text-[11px] text-slate-400 leading-relaxed">
                {hasSystemAudioTrack
                  ? 'Pista de audio del sistema detectada en la fuente compartida.'
                  : 'Marca "Compartir audio del sistema" en la ventana del navegador al seleccionar pantalla o pestaña.'}
              </p>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span>Nivel de audio del equipo</span>
                  <span className="font-mono text-slate-200">
                    {Math.round(audioConfig.systemAudioGain * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={150}
                  value={Math.round(audioConfig.systemAudioGain * 100)}
                  onChange={(e) =>
                    onChangeAudioConfig((prev) => ({
                      ...prev,
                      systemAudioGain: Number(e.target.value) / 100,
                    }))
                  }
                  className="w-full studio-range"
                />
                <div className="h-1.5 w-full rounded-full bg-[#0B0D12] overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-sky-500 via-sky-400 to-amber-400 transition-[width] duration-75"
                    style={{ width: `${Math.round(systemLevel * 100)}%` }}
                  />
                </div>
              </div>

              {speakers.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <label className="block text-[11px] text-slate-400">
                    Dispositivo de salida / monitoreo
                  </label>
                  <select
                    value={audioConfig.outputDeviceId}
                    onChange={(e) =>
                      onChangeAudioConfig((prev) => ({
                        ...prev,
                        outputDeviceId: e.target.value,
                      }))
                    }
                    className="w-full bg-[#151A24] border border-white/[0.09] rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-white/30"
                  >
                    {speakers.map((sp) => (
                      <option key={sp.deviceId} value={sp.deviceId}>
                        {sp.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </section>
          </>
        )}

        {activeTab === 'mask' && (
          <>
            {/* Mask Shape Selector */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-200">Forma de máscara</h3>
                {showPolygonControls && camera.mask.preset !== 'custom-polygon' && (
                  <button
                    type="button"
                    onClick={convertCurrentShapeToCustom}
                    className="text-[11px] text-rose-400 hover:text-rose-300 transition-colors cursor-pointer"
                  >
                    Editar vértices
                  </button>
                )}
              </div>

              <div className="grid grid-cols-5 gap-1.5">
                {MASK_PRESETS.map((m) => {
                  const active = camera.mask.preset === m.id;
                  const previewMask = {
                    ...camera.mask,
                    preset: m.id,
                    cornerRadius: m.id === 'rounded-rect' ? 12 : 0,
                    polygonRotation: 0,
                  };
                  const d = getMaskSvgPath(previewMask, 32, 32);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setPreset(m.id)}
                      title={m.label}
                      className={`flex flex-col items-center justify-center gap-1 p-2 rounded-lg border transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#1D2434] border-white/35 text-white'
                          : 'bg-[#141923] border-white/[0.06] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <svg viewBox="0 0 32 32" className="w-5 h-5">
                        <path
                          d={d}
                          fill={active ? 'rgba(244,63,94,0.28)' : 'rgba(148,163,184,0.22)'}
                          stroke={active ? '#FB7185' : '#94A3B8'}
                          strokeWidth={1.6}
                        />
                      </svg>
                      <span className="text-[10px] truncate w-full text-center">
                        {m.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Conditional Geometry Controls */}
            {camera.mask.preset !== 'circle' && (
              <section className="space-y-3 pt-1">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-300">
                      {camera.mask.preset === 'rounded-rect'
                        ? 'Redondez de esquinas'
                        : 'Suavizado de esquinas'}
                    </span>
                    <span className="font-mono text-slate-200">
                      {camera.mask.cornerRadius}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={50}
                    value={camera.mask.cornerRadius}
                    onChange={(e) =>
                      onChangeCamera((prev) => ({
                        ...prev,
                        mask: { ...prev.mask, cornerRadius: Number(e.target.value) },
                      }))
                    }
                    className="w-full studio-range"
                  />
                </div>

                {showPolygonControls && (
                  <>
                    {(camera.mask.preset === 'star' ||
                      camera.mask.preset === 'pentagon' ||
                      camera.mask.preset === 'hexagon') && (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-slate-300">
                            {camera.mask.preset === 'star' ? 'Puntas' : 'Lados del polígono'}
                          </span>
                          <span className="font-mono text-slate-200">
                            {camera.mask.polygonSides}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={3}
                          max={12}
                          value={camera.mask.polygonSides}
                          onChange={(e) =>
                            onChangeCamera((prev) => ({
                              ...prev,
                              mask: {
                                ...prev.mask,
                                polygonSides: Number(e.target.value),
                              },
                            }))
                          }
                          className="w-full studio-range"
                        />
                      </div>
                    )}

                    {camera.mask.preset === 'star' && (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-slate-300">Radio interior</span>
                          <span className="font-mono text-slate-200">
                            {Math.round(camera.mask.starInnerRatio * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={25}
                          max={80}
                          value={Math.round(camera.mask.starInnerRatio * 100)}
                          onChange={(e) =>
                            onChangeCamera((prev) => ({
                              ...prev,
                              mask: {
                                ...prev.mask,
                                starInnerRatio: Number(e.target.value) / 100,
                              },
                            }))
                          }
                          className="w-full studio-range"
                        />
                      </div>
                    )}

                    {camera.mask.preset !== 'custom-polygon' && (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-slate-300">Rotación</span>
                          <span className="font-mono text-slate-200">
                            {camera.mask.polygonRotation}°
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={360}
                          value={camera.mask.polygonRotation}
                          onChange={(e) =>
                            onChangeCamera((prev) => ({
                              ...prev,
                              mask: {
                                ...prev.mask,
                                polygonRotation: Number(e.target.value),
                              },
                            }))
                          }
                          className="w-full studio-range"
                        />
                      </div>
                    )}
                  </>
                )}

                {camera.mask.preset === 'custom-polygon' && (
                  <PolygonVertexEditor
                    points={camera.mask.customPoints}
                    onChange={(pts) =>
                      onChangeCamera((prev) => ({
                        ...prev,
                        mask: { ...prev.mask, customPoints: pts },
                      }))
                    }
                  />
                )}
              </section>
            )}

            <hr className="border-white/[0.07]" />

            {/* Opacity, Size & Positioning */}
            <section className="space-y-4">
              <h3 className="text-xs font-semibold text-slate-200">
                Opacidad, tamaño y posición
              </h3>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300">Opacidad de cámara</span>
                  <span className="font-mono text-slate-200">
                    {Math.round(camera.opacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={100}
                  value={Math.round(camera.opacity * 100)}
                  onChange={(e) =>
                    onChangeCamera((prev) => ({
                      ...prev,
                      opacity: Number(e.target.value) / 100,
                    }))
                  }
                  className="w-full studio-range"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300">Tamaño en pantalla</span>
                  <span className="font-mono text-slate-200">
                    {Math.round(camera.width * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={60}
                  value={Math.round(camera.width * 100)}
                  onChange={(e) => updateCameraScale(Number(e.target.value))}
                  className="w-full studio-range"
                />
              </div>

              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300">Bloquear proporción</span>
                <button
                  type="button"
                  onClick={() =>
                    onChangeCamera((prev) => ({ ...prev, lockAspect: !prev.lockAspect }))
                  }
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-[11px] font-medium transition-colors cursor-pointer ${
                    camera.lockAspect
                      ? 'bg-[#1C2332] border-white/20 text-white'
                      : 'bg-[#141923] border-white/[0.07] text-slate-400'
                  }`}
                >
                  {camera.lockAspect ? (
                    <Lock className="w-3.5 h-3.5" />
                  ) : (
                    <Unlock className="w-3.5 h-3.5" />
                  )}
                  <span>{camera.lockAspect ? 'Bloqueada' : 'Libre'}</span>
                </button>
              </div>

              <div className="space-y-1.5">
                <span className="block text-[11px] text-slate-400">Anclaje rápido</span>
                <div className="grid grid-cols-5 gap-1.5">
                  {(
                    [
                      { id: 'tl', label: 'Sup. Izq' },
                      { id: 'tr', label: 'Sup. Der' },
                      { id: 'center', label: 'Centro' },
                      { id: 'bl', label: 'Inf. Izq' },
                      { id: 'br', label: 'Inf. Der' },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => snapCameraCorner(p.id)}
                      className="py-1.5 px-1 rounded bg-[#141923] hover:bg-[#1C2332] border border-white/[0.07] text-[10px] text-slate-300 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
            </section>

            <hr className="border-white/[0.07]" />

            {/* Border & Shadow */}
            <section className="space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300">Borde de máscara</span>
                <span className="font-mono text-slate-200">{camera.mask.borderWidth} px</span>
              </div>
              <input
                type="range"
                min={0}
                max={10}
                value={camera.mask.borderWidth}
                onChange={(e) =>
                  onChangeCamera((prev) => ({
                    ...prev,
                    mask: { ...prev.mask, borderWidth: Number(e.target.value) },
                  }))
                }
                className="w-full studio-range"
              />

              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-400">Color de borde</span>
                <div className="flex items-center gap-1.5">
                  {BORDER_COLORS.map((col) => (
                    <button
                      key={col}
                      type="button"
                      onClick={() =>
                        onChangeCamera((prev) => ({
                          ...prev,
                          mask: { ...prev.mask, borderColor: col },
                        }))
                      }
                      style={{ backgroundColor: col }}
                      className={`w-5 h-5 rounded-full border transition-transform cursor-pointer ${
                        camera.mask.borderColor === col
                          ? 'scale-110 border-rose-400 ring-2 ring-rose-400/40'
                          : 'border-white/20'
                      }`}
                    />
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between text-xs pt-1">
                <span className="text-slate-300">Sombra paralela</span>
                <button
                  type="button"
                  onClick={() =>
                    onChangeCamera((prev) => ({
                      ...prev,
                      mask: { ...prev.mask, shadow: !prev.mask.shadow },
                    }))
                  }
                  className={`px-2.5 py-1 rounded border text-[11px] font-medium transition-colors cursor-pointer ${
                    camera.mask.shadow
                      ? 'bg-[#1C2332] border-white/20 text-white'
                      : 'bg-[#141923] border-white/[0.07] text-slate-400'
                  }`}
                >
                  {camera.mask.shadow ? 'Activada' : 'Desactivada'}
                </button>
              </div>
            </section>
          </>
        )}

        {activeTab === 'settings' && (
          <section className="space-y-5">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
              <h3 className="text-xs font-semibold text-slate-200">
                Calidad de grabación
              </h3>
            </div>

            <div className="space-y-2">
              <label className="block text-xs text-slate-300">Resolución de lienzo</label>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: 'source', label: 'Igual a la fuente' },
                    { id: '1080p', label: '1080p Full HD' },
                    { id: '720p', label: '720p HD' },
                    { id: '4k', label: '4K UHD' },
                  ] as const
                ).map((res) => (
                  <button
                    key={res.id}
                    type="button"
                    disabled={isLockedDuringRec}
                    onClick={() =>
                      onChangeSettings((prev) => ({ ...prev, resolution: res.id }))
                    }
                    className={`py-2 px-3 rounded-lg border text-xs font-medium transition-colors cursor-pointer disabled:opacity-45 ${
                      settings.resolution === res.id
                        ? 'bg-[#1B2230] border-white/30 text-white'
                        : 'bg-[#141923] border-white/[0.06] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {res.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-xs text-slate-300">
                Cuadros por segundo (FPS)
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {([24, 30, 60] as const).map((fps) => (
                  <button
                    key={fps}
                    type="button"
                    disabled={isLockedDuringRec}
                    onClick={() => onChangeSettings((prev) => ({ ...prev, fps }))}
                    className={`py-2 px-3 rounded-lg border font-mono text-xs font-medium transition-colors cursor-pointer disabled:opacity-45 ${
                      settings.fps === fps
                        ? 'bg-[#1B2230] border-white/30 text-white'
                        : 'bg-[#141923] border-white/[0.06] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {fps} FPS
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-xs text-slate-300">Cuenta regresiva</label>
              <div className="grid grid-cols-3 gap-1.5">
                {([0, 3, 5] as const).map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    disabled={isLockedDuringRec}
                    onClick={() =>
                      onChangeSettings((prev) => ({
                        ...prev,
                        countdownSeconds: sec,
                      }))
                    }
                    className={`py-2 px-3 rounded-lg border text-xs font-medium transition-colors cursor-pointer disabled:opacity-45 ${
                      settings.countdownSeconds === sec
                        ? 'bg-[#1B2230] border-white/30 text-white'
                        : 'bg-[#141923] border-white/[0.06] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {sec === 0 ? 'Inmediata' : `${sec} seg`}
                  </button>
                ))}
              </div>
            </div>

            <hr className="border-white/[0.07]" />

            <div className="space-y-1.5 text-xs text-slate-400 leading-relaxed">
              <p className="text-slate-200 font-medium">Motor de composición en vivo</p>
              <p>
                La máscara, opacidad, tamaño, posición de cámara y recorte de área personalizada se renderizan directamente sobre el flujo de video grabado.
              </p>
              <p>
                Al detener la grabación podrás exportar inmediatamente a MP4, WebM, MKV, MOV o GIF animado.
              </p>
            </div>
          </section>
        )}
      </div>
    </aside>
  );
};
