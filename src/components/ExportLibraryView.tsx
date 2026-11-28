import React, { useEffect, useRef, useState } from 'react';
import { Download, Film, FolderUp, Trash2, X } from 'lucide-react';
import type { ExportFormat, ExportQuality, RecordedClip } from '../types/studio';
import {
  exportRecordedVideo,
  formatBytes,
  formatDuration,
  triggerBlobDownload,
} from '../utils/videoExporter';

interface ExportLibraryViewProps {
  clips: RecordedClip[];
  selectedClipId: string | null;
  onSelectClip: (id: string) => void;
  onDeleteClip: (id: string) => void;
  onImportClip: (file: File) => void;
  onGoToStudio: () => void;
  outputDeviceId?: string;
}

const FORMAT_OPTIONS: Array<{
  id: ExportFormat;
  label: string;
  desc: string;
}> = [
  { id: 'mp4', label: 'MP4', desc: 'H.264 + AAC · Máxima compatibilidad' },
  { id: 'webm', label: 'WebM', desc: 'VP9 + Opus · Ideal para web' },
  { id: 'mkv', label: 'MKV', desc: 'Contenedor Matroska de alta calidad' },
  { id: 'mov', label: 'MOV', desc: 'QuickTime / edición profesional' },
  { id: 'gif', label: 'GIF', desc: 'Animación ligera sin audio' },
];

export const ExportLibraryView: React.FC<ExportLibraryViewProps> = ({
  clips,
  selectedClipId,
  onSelectClip,
  onDeleteClip,
  onImportClip,
  onGoToStudio,
  outputDeviceId,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoPlayerRef = useRef<HTMLVideoElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const selectedClip = clips.find((c) => c.id === selectedClipId) || clips[0] || null;

  const [format, setFormat] = useState<ExportFormat>('mp4');
  const [quality, setQuality] = useState<ExportQuality>('high');
  const [filename, setFilename] = useState('grabacion-framecast');
  const [gifFps, setGifFps] = useState<10 | 12 | 15>(12);
  const [gifWidth, setGifWidth] = useState<480 | 640 | 800>(640);

  const [isExporting, setIsExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stageLabel, setStageLabel] = useState('');
  const [exportError, setExportError] = useState<string | null>(null);
  const [lastExportInfo, setLastExportInfo] = useState<string | null>(null);

  useEffect(() => {
    const el = videoPlayerRef.current as (HTMLVideoElement & { setSinkId?: (id: string) => Promise<void> }) | null;
    if (el && outputDeviceId && typeof el.setSinkId === 'function') {
      el.setSinkId(outputDeviceId).catch(() => undefined);
    }
  }, [outputDeviceId, selectedClip?.id]);

  useEffect(() => {
    if (selectedClip) {
      const cleanName = selectedClip.title
        .toLowerCase()
        .replace(/[^a-z0-9-_]+/gi, '-')
        .replace(/^-|-$/g, '');
      setFilename(cleanName || 'grabacion-framecast');
      setExportError(null);
      setLastExportInfo(null);
    }
  }, [selectedClip?.id]);

  const handleExport = async () => {
    if (!selectedClip || isExporting) return;
    setIsExporting(true);
    setProgress(2);
    setStageLabel('Preparando exportación...');
    setExportError(null);
    setLastExportInfo(null);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const result = await exportRecordedVideo({
        sourceBlob: selectedClip.blob,
        sourceMimeType: selectedClip.mimeType,
        durationMs: selectedClip.durationMs,
        width: selectedClip.width,
        height: selectedClip.height,
        hasAudio: selectedClip.hasAudio,
        format,
        quality,
        filename: filename.trim() || 'grabacion-framecast',
        gifFps,
        gifWidth,
        onProgress: (pct, msg) => {
          setProgress(pct);
          setStageLabel(msg);
        },
        signal: controller.signal,
      });

      triggerBlobDownload(result.blob, result.filename);
      setLastExportInfo(
        `Descargado ${result.filename} (${formatBytes(result.blob.size)})`
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setStageLabel('Exportación cancelada');
      } else {
        setExportError(
          err instanceof Error
            ? err.message
            : 'Ocurrió un error al exportar el video.'
        );
      }
    } finally {
      setIsExporting(false);
      abortRef.current = null;
    }
  };

  const handleCancelExport = () => {
    abortRef.current?.abort();
  };

  const handleFileImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onImportClip(file);
    }
    e.target.value = '';
  };

  if (clips.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center studio-grid-bg">
        <div className="max-w-md space-y-5">
          <div className="w-12 h-12 rounded-xl bg-[#141923] border border-white/[0.08] flex items-center justify-center mx-auto text-slate-300">
            <Film className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-xl font-semibold text-white">
              Aún no hay grabaciones en esta sesión
            </h2>
            <p className="text-sm text-slate-400">
              Graba tu pantalla, ventana o área personalizada en el estudio, o importa un video local para convertirlo a MP4, WebM, MKV, MOV o GIF.
            </p>
          </div>
          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={onGoToStudio}
              className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              Ir al estudio de grabación
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#161B26] hover:bg-[#1E2534] border border-white/[0.08] text-slate-200 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
            >
              <FolderUp className="w-3.5 h-3.5" />
              <span>Importar video</span>
            </button>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept="video/*"
            onChange={handleFileImport}
            className="hidden"
          />
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden bg-[#0B0D12]">
      {/* Left Clip List */}
      <div className="w-full lg:w-[320px] shrink-0 border-b lg:border-b-0 lg:border-r border-white/[0.08] bg-[#10141D] flex flex-col max-h-[260px] lg:max-h-none">
        <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between">
          <h2 className="text-xs font-semibold text-slate-200">
            Grabaciones ({clips.length})
          </h2>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1 text-xs text-slate-300 hover:text-white transition-colors cursor-pointer"
          >
            <FolderUp className="w-3.5 h-3.5" />
            <span>Importar</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="video/*"
            onChange={handleFileImport}
            className="hidden"
          />
        </div>

        <div className="flex-1 overflow-y-auto studio-scroll divide-y divide-white/[0.06]">
          {clips.map((clip) => {
            const active = selectedClip?.id === clip.id;
            return (
              <div
                key={clip.id}
                onClick={() => onSelectClip(clip.id)}
                className={`p-3.5 flex items-start justify-between gap-3 cursor-pointer transition-colors ${
                  active ? 'bg-[#19202E]' : 'hover:bg-[#141924]'
                }`}
              >
                <div className="min-w-0 space-y-1">
                  <div className="text-sm font-medium text-slate-100 truncate">
                    {clip.title}
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-400 font-mono">
                    <span>{formatDuration(clip.durationMs)}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {clip.width}×{clip.height}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{formatBytes(clip.sizeBytes)}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteClip(clip.id);
                  }}
                  title="Eliminar grabación"
                  className="p-1.5 text-slate-500 hover:text-rose-400 transition-colors cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Center Video Preview + Right Export Controls */}
      {selectedClip && (
        <div className="flex-1 flex flex-col xl:flex-row min-w-0 overflow-y-auto studio-scroll">
          {/* Video Player Stage */}
          <div className="flex-1 studio-grid-bg flex flex-col items-center justify-center p-5 lg:p-8 min-h-[300px]">
            <div className="w-full max-w-4xl space-y-3">
              <div className="rounded-xl overflow-hidden bg-black border border-white/[0.1] shadow-2xl aspect-video">
                <video
                  ref={videoPlayerRef}
                  key={selectedClip.id}
                  src={selectedClip.url}
                  controls
                  playsInline
                  className="w-full h-full object-contain"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                <span className="text-slate-200 font-medium">{selectedClip.title}</span>
                <div className="flex items-center gap-2 font-mono">
                  <span>{formatDuration(selectedClip.durationMs)}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {selectedClip.width} × {selectedClip.height} px
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{formatBytes(selectedClip.sizeBytes)}</span>
                  <span aria-hidden="true">·</span>
                  <span>{selectedClip.hasAudio ? 'Con audio' : 'Solo video'}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Export Studio Panel */}
          <div className="w-full xl:w-[360px] shrink-0 border-t xl:border-t-0 xl:border-l border-white/[0.08] bg-[#10141D] p-5 space-y-5">
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-white">Exportar video</h3>
              <p className="text-xs text-slate-400">
                Convierte y descarga directamente en el formato que necesites.
              </p>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium text-slate-300">
                Formato de salida
              </label>
              <div className="space-y-1.5">
                {FORMAT_OPTIONS.map((opt) => {
                  const active = format === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={isExporting}
                      onClick={() => setFormat(opt.id)}
                      className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg border text-left transition-colors cursor-pointer disabled:opacity-50 ${
                        active
                          ? 'bg-[#1B2230] border-white/30 text-white'
                          : 'bg-[#141923] border-white/[0.06] text-slate-300 hover:border-white/[0.14]'
                      }`}
                    >
                      <div>
                        <div className="text-xs font-semibold">{opt.label}</div>
                        <div className="text-[11px] text-slate-400">{opt.desc}</div>
                      </div>
                      <span className="font-mono text-[11px] text-slate-400">
                        .{opt.id}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {format !== 'gif' ? (
              <div className="space-y-2">
                <label className="block text-xs font-medium text-slate-300">
                  Calidad y compresión
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'high', label: 'Alta' },
                      { id: 'balanced', label: 'Equilibrada' },
                      { id: 'compact', label: 'Ligera' },
                    ] as const
                  ).map((q) => (
                    <button
                      key={q.id}
                      type="button"
                      disabled={isExporting}
                      onClick={() => setQuality(q.id)}
                      className={`py-2 px-2.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                        quality === q.id
                          ? 'bg-[#1B2230] border-white/30 text-white'
                          : 'bg-[#141923] border-white/[0.06] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {q.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-300">
                    Fluidez GIF (FPS)
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {([10, 12, 15] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        disabled={isExporting}
                        onClick={() => setGifFps(f)}
                        className={`py-1.5 rounded-lg border font-mono text-xs transition-colors cursor-pointer ${
                          gifFps === f
                            ? 'bg-[#1B2230] border-white/30 text-white'
                            : 'bg-[#141923] border-white/[0.06] text-slate-400'
                        }`}
                      >
                        {f} fps
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-300">
                    Ancho máximo GIF
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {([480, 640, 800] as const).map((w) => (
                      <button
                        key={w}
                        type="button"
                        disabled={isExporting}
                        onClick={() => setGifWidth(w)}
                        className={`py-1.5 rounded-lg border font-mono text-xs transition-colors cursor-pointer ${
                          gifWidth === w
                            ? 'bg-[#1B2230] border-white/30 text-white'
                            : 'bg-[#141923] border-white/[0.06] text-slate-400'
                        }`}
                      >
                        {w} px
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-300">
                Nombre del archivo
              </label>
              <div className="flex items-center rounded-lg bg-[#151A24] border border-white/[0.09] overflow-hidden">
                <input
                  type="text"
                  value={filename}
                  disabled={isExporting}
                  onChange={(e) => setFilename(e.target.value)}
                  className="flex-1 bg-transparent px-3 py-2 text-xs text-slate-100 focus:outline-none min-w-0"
                />
                <span className="px-2.5 text-xs font-mono text-slate-400 border-l border-white/[0.08]">
                  .{format}
                </span>
              </div>
            </div>

            {isExporting && (
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between text-[11px] text-slate-300">
                  <span className="truncate">{stageLabel}</span>
                  <span className="font-mono shrink-0">{progress}%</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-[#0B0D12] overflow-hidden">
                  <div
                    className="h-full bg-rose-500 transition-[width] duration-150"
                    style={{ width: `${progress}%` }}
                  />
                </div>
              </div>
            )}

            {exportError && (
              <p className="text-xs text-rose-400 leading-relaxed">{exportError}</p>
            )}

            {lastExportInfo && !isExporting && (
              <p className="text-xs text-emerald-400 leading-relaxed">{lastExportInfo}</p>
            )}

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleExport}
                disabled={isExporting}
                className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>
                  {isExporting ? 'Exportando...' : `Exportar como .${format.toUpperCase()}`}
                </span>
              </button>

              {isExporting && (
                <button
                  type="button"
                  onClick={handleCancelExport}
                  title="Cancelar exportación"
                  className="p-2.5 rounded-lg bg-[#161B26] hover:bg-[#1E2534] border border-white/[0.08] text-slate-300 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
