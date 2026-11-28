import { ArrayBufferTarget as Mp4ArrayBufferTarget, Muxer as Mp4Muxer } from 'mp4-muxer';
import { ArrayBufferTarget as WebmArrayBufferTarget, Muxer as WebmMuxer } from 'webm-muxer';
import { GIFEncoder, quantize, applyPalette } from 'gifenc';
import type { ExportFormat, ExportQuality } from '../types/studio';

export interface ExportOptions {
  sourceBlob: Blob;
  sourceMimeType: string;
  durationMs: number;
  width: number;
  height: number;
  hasAudio: boolean;
  format: ExportFormat;
  quality: ExportQuality;
  filename: string;
  gifFps?: 10 | 12 | 15;
  gifWidth?: 480 | 640 | 800;
  onProgress?: (progress: number, stageLabel: string) => void;
  signal?: AbortSignal;
}

export interface ExportResult {
  blob: Blob;
  filename: string;
  mimeType: string;
}

export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  return [hrs, mins, secs].map((v) => String(v).padStart(2, '0')).join(':');
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(val >= 100 || idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function getBitrateForQuality(quality: ExportQuality, width: number, height: number): number {
  const pixels = width * height;
  const base = pixels >= 1920 * 1080 ? 6_000_000 : pixels >= 1280 * 720 ? 3_500_000 : 2_000_000;
  if (quality === 'high') return Math.round(base * 1.6);
  if (quality === 'compact') return Math.round(base * 0.45);
  return base;
}

function loadVideoElement(blob: Blob): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.src = url;

    const cleanup = () => {
      video.onloadeddata = null;
      video.onerror = null;
    };

    video.onloadeddata = () => {
      cleanup();
      resolve(video);
    };
    video.onerror = () => {
      cleanup();
      URL.revokeObjectURL(url);
      reject(new Error('No se pudo decodificar el video origen.'));
    };
  });
}

function seekVideo(video: HTMLVideoElement, timeSec: number): Promise<void> {
  return new Promise((resolve) => {
    if (Math.abs(video.currentTime - timeSec) < 0.005 && video.readyState >= 2) {
      resolve();
      return;
    }
    const onSeeked = () => {
      video.removeEventListener('seeked', onSeeked);
      resolve();
    };
    video.addEventListener('seeked', onSeeked, { once: true });
    video.currentTime = Math.max(0, timeSec);
  });
}

async function decodeAudioBuffer(blob: Blob): Promise<AudioBuffer | null> {
  try {
    const arrayBuffer = await blob.arrayBuffer();
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    try {
      const decoded = await ctx.decodeAudioData(arrayBuffer);
      return decoded;
    } finally {
      await ctx.close().catch(() => undefined);
    }
  } catch {
    return null;
  }
}

async function exportToGif(opts: ExportOptions): Promise<ExportResult> {
  const { sourceBlob, durationMs, filename, onProgress, signal } = opts;
  const targetFps = opts.gifFps ?? 12;
  const maxW = opts.gifWidth ?? 640;

  onProgress?.(4, 'Cargando video origen...');
  const video = await loadVideoElement(sourceBlob);
  const srcUrl = video.src;

  try {
    const srcW = video.videoWidth || opts.width || 1280;
    const srcH = video.videoHeight || opts.height || 720;
    const scale = Math.min(1, maxW / srcW);
    const outW = Math.max(64, Math.round((srcW * scale) / 2) * 2);
    const outH = Math.max(64, Math.round((srcH * scale) / 2) * 2);

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('No se pudo inicializar el lienzo para GIF.');

    const totalSec =
      Number.isFinite(video.duration) && video.duration > 0
        ? video.duration
        : Math.max(0.5, durationMs / 1000);

    const frameInterval = 1 / targetFps;
    const totalFrames = Math.max(1, Math.floor(totalSec * targetFps));
    const delayMs = Math.round(1000 / targetFps);

    const gif = GIFEncoder();

    for (let i = 0; i < totalFrames; i++) {
      if (signal?.aborted) {
        throw new DOMException('Exportación cancelada', 'AbortError');
      }
      const t = Math.min(totalSec - 0.01, i * frameInterval);
      await seekVideo(video, t);
      ctx.drawImage(video, 0, 0, outW, outH);
      const { data } = ctx.getImageData(0, 0, outW, outH);
      const palette = quantize(data, 256);
      const index = applyPalette(data, palette);
      gif.writeFrame(index, outW, outH, { palette, delay: delayMs });

      const pct = Math.min(96, Math.round(((i + 1) / totalFrames) * 92) + 5);
      onProgress?.(pct, `Codificando fotograma ${i + 1} de ${totalFrames}...`);
    }

    gif.finish();
    const bytes = gif.bytes();
    const copy = new Uint8Array(bytes.length);
    copy.set(bytes);
    const blob = new Blob([copy.buffer], { type: 'image/gif' });
    onProgress?.(100, 'Archivo GIF listo');
    return {
      blob,
      filename: `${filename}.gif`,
      mimeType: 'image/gif',
    };
  } finally {
    URL.revokeObjectURL(srcUrl);
  }
}

async function encodeAudioWithWebCodecs(
  audioBuffer: AudioBuffer,
  codec: 'mp4a.40.2' | 'opus',
  bitrate: number,
  onChunk: (chunk: EncodedAudioChunk, meta?: EncodedAudioChunkMetadata) => void
): Promise<boolean> {
  if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') return false;

  const sampleRate = audioBuffer.sampleRate;
  const numberOfChannels = Math.min(2, audioBuffer.numberOfChannels);
  const support = await AudioEncoder.isConfigSupported({
    codec,
    sampleRate,
    numberOfChannels,
    bitrate,
  });

  if (!support.supported) return false;

  const encoder = new AudioEncoder({
    output: (chunk, meta) => onChunk(chunk, meta),
    error: (err) => console.warn('AudioEncoder error:', err),
  });

  encoder.configure({
    codec,
    sampleRate,
    numberOfChannels,
    bitrate,
  });

  const frameCount = audioBuffer.length;
  const chunkFrames = 1024;
  for (let offset = 0; offset < frameCount; offset += chunkFrames) {
    const size = Math.min(chunkFrames, frameCount - offset);
    const planar = new Float32Array(size * numberOfChannels);
    for (let ch = 0; ch < numberOfChannels; ch++) {
      const channelData = audioBuffer.getChannelData(ch);
      planar.set(channelData.subarray(offset, offset + size), ch * size);
    }
    const timestamp = Math.round((offset / sampleRate) * 1_000_000);
    const audioData = new AudioData({
      format: 'f32-planar',
      sampleRate,
      numberOfFrames: size,
      numberOfChannels,
      timestamp,
      data: planar,
    });
    encoder.encode(audioData);
    audioData.close();
  }

  await encoder.flush();
  encoder.close();
  return true;
}

async function exportViaWebCodecsMp4OrMov(
  opts: ExportOptions,
  targetExt: 'mp4' | 'mov'
): Promise<ExportResult | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    return null;
  }

  const video = await loadVideoElement(opts.sourceBlob);
  const srcUrl = video.src;

  try {
    const rawW = video.videoWidth || opts.width || 1280;
    const rawH = video.videoHeight || opts.height || 720;
    // H.264 requires even dimensions
    const outW = Math.max(2, Math.floor(rawW / 2) * 2);
    const outH = Math.max(2, Math.floor(rawH / 2) * 2);
    const fps = 30;
    const bitrate = getBitrateForQuality(opts.quality, outW, outH);

    const avcCodecs = ['avc1.4D002A', 'avc1.42001F', 'avc1.640028'];
    let chosenCodec: string | null = null;
    for (const c of avcCodecs) {
      const sup = await VideoEncoder.isConfigSupported({
        codec: c,
        width: outW,
        height: outH,
        bitrate,
        framerate: fps,
      });
      if (sup.supported) {
        chosenCodec = c;
        break;
      }
    }

    if (!chosenCodec) {
      return null;
    }

    onProgressSafe(opts, 6, 'Analizando pista de audio...');
    const audioBuffer = opts.hasAudio ? await decodeAudioBuffer(opts.sourceBlob) : null;
    let includeAudio = false;
    if (audioBuffer && typeof AudioEncoder !== 'undefined') {
      const aacSup = await AudioEncoder.isConfigSupported({
        codec: 'mp4a.40.2',
        sampleRate: audioBuffer.sampleRate,
        numberOfChannels: Math.min(2, audioBuffer.numberOfChannels),
        bitrate: 128_000,
      });
      includeAudio = Boolean(aacSup.supported);
    }

    const target = new Mp4ArrayBufferTarget();
    const muxer = new Mp4Muxer({
      target,
      video: {
        codec: 'avc',
        width: outW,
        height: outH,
        frameRate: fps,
      },
      audio:
        includeAudio && audioBuffer
          ? {
              codec: 'aac',
              numberOfChannels: Math.min(2, audioBuffer.numberOfChannels),
              sampleRate: audioBuffer.sampleRate,
            }
          : undefined,
      fastStart: 'in-memory',
    });

    const videoEncoder = new VideoEncoder({
      output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
      error: (err) => {
        throw err;
      },
    });

    videoEncoder.configure({
      codec: chosenCodec,
      width: outW,
      height: outH,
      bitrate,
      framerate: fps,
    });

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Error al crear lienzo de exportación.');

    const totalSec =
      Number.isFinite(video.duration) && video.duration > 0
        ? video.duration
        : Math.max(0.5, opts.durationMs / 1000);
    const totalFrames = Math.max(1, Math.floor(totalSec * fps));

    for (let i = 0; i < totalFrames; i++) {
      if (opts.signal?.aborted) {
        videoEncoder.close();
        throw new DOMException('Exportación cancelada', 'AbortError');
      }
      const timeSec = Math.min(totalSec - 0.005, i / fps);
      await seekVideo(video, timeSec);
      ctx.drawImage(video, 0, 0, outW, outH);

      const timestampUs = Math.round((i / fps) * 1_000_000);
      const durationUs = Math.round((1 / fps) * 1_000_000);
      const frame = new VideoFrame(canvas, { timestamp: timestampUs, duration: durationUs });
      videoEncoder.encode(frame, { keyFrame: i % (fps * 2) === 0 });
      frame.close();

      while (videoEncoder.encodeQueueSize > 8) {
        await new Promise((r) => setTimeout(r, 8));
      }

      const pct = Math.min(86, Math.round(((i + 1) / totalFrames) * 76) + 10);
      onProgressSafe(opts, pct, `Codificando H.264 (${i + 1}/${totalFrames})...`);
    }

    await videoEncoder.flush();
    videoEncoder.close();

    if (includeAudio && audioBuffer) {
      onProgressSafe(opts, 90, 'Codificando audio AAC...');
      await encodeAudioWithWebCodecs(audioBuffer, 'mp4a.40.2', 128_000, (chunk, meta) => {
        muxer.addAudioChunk(chunk, meta);
      });
    }

    onProgressSafe(opts, 96, `Empaquetando contenedor .${targetExt}...`);
    muxer.finalize();

    const mimeType = targetExt === 'mov' ? 'video/quicktime' : 'video/mp4';
    const blob = new Blob([target.buffer], { type: mimeType });
    onProgressSafe(opts, 100, 'Exportación completada');
    return {
      blob,
      filename: `${opts.filename}.${targetExt}`,
      mimeType,
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    console.warn('WebCodecs MP4/MOV fallback triggered:', err);
    return null;
  } finally {
    URL.revokeObjectURL(srcUrl);
  }
}

async function exportViaWebCodecsWebmOrMkv(
  opts: ExportOptions,
  targetExt: 'webm' | 'mkv'
): Promise<ExportResult | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    return null;
  }

  const video = await loadVideoElement(opts.sourceBlob);
  const srcUrl = video.src;

  try {
    const rawW = video.videoWidth || opts.width || 1280;
    const rawH = video.videoHeight || opts.height || 720;
    const outW = Math.max(2, Math.floor(rawW / 2) * 2);
    const outH = Math.max(2, Math.floor(rawH / 2) * 2);
    const fps = 30;
    const bitrate = getBitrateForQuality(opts.quality, outW, outH);

    const vp9Sup = await VideoEncoder.isConfigSupported({
      codec: 'vp09.00.10.08',
      width: outW,
      height: outH,
      bitrate,
      framerate: fps,
    });
    const vp8Sup = !vp9Sup.supported
      ? await VideoEncoder.isConfigSupported({
          codec: 'vp8',
          width: outW,
          height: outH,
          bitrate,
          framerate: fps,
        })
      : { supported: false };

    const chosenCodec = vp9Sup.supported
      ? 'vp09.00.10.08'
      : vp8Sup.supported
      ? 'vp8'
      : null;

    if (!chosenCodec) return null;

    const muxerVideoCodec = vp9Sup.supported ? 'V_VP9' : 'V_VP8';
    const audioBuffer = opts.hasAudio ? await decodeAudioBuffer(opts.sourceBlob) : null;
    let includeAudio = false;

    if (audioBuffer && typeof AudioEncoder !== 'undefined') {
      const opusSup = await AudioEncoder.isConfigSupported({
        codec: 'opus',
        sampleRate: audioBuffer.sampleRate,
        numberOfChannels: Math.min(2, audioBuffer.numberOfChannels),
        bitrate: 128_000,
      });
      includeAudio = Boolean(opusSup.supported);
    }

    const target = new WebmArrayBufferTarget();
    const muxer = new WebmMuxer({
      target,
      type: targetExt === 'mkv' ? 'matroska' : 'webm',
      video: {
        codec: muxerVideoCodec,
        width: outW,
        height: outH,
        frameRate: fps,
      },
      audio:
        includeAudio && audioBuffer
          ? {
              codec: 'A_OPUS',
              numberOfChannels: Math.min(2, audioBuffer.numberOfChannels),
              sampleRate: audioBuffer.sampleRate,
            }
          : undefined,
    });

    const videoEncoder = new VideoEncoder({
      output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
      error: (err) => {
        throw err;
      },
    });

    videoEncoder.configure({
      codec: chosenCodec,
      width: outW,
      height: outH,
      bitrate,
      framerate: fps,
    });

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No se pudo crear el lienzo de exportación.');

    const totalSec =
      Number.isFinite(video.duration) && video.duration > 0
        ? video.duration
        : Math.max(0.5, opts.durationMs / 1000);
    const totalFrames = Math.max(1, Math.floor(totalSec * fps));

    for (let i = 0; i < totalFrames; i++) {
      if (opts.signal?.aborted) {
        videoEncoder.close();
        throw new DOMException('Exportación cancelada', 'AbortError');
      }
      const timeSec = Math.min(totalSec - 0.005, i / fps);
      await seekVideo(video, timeSec);
      ctx.drawImage(video, 0, 0, outW, outH);

      const timestampUs = Math.round((i / fps) * 1_000_000);
      const durationUs = Math.round((1 / fps) * 1_000_000);
      const frame = new VideoFrame(canvas, { timestamp: timestampUs, duration: durationUs });
      videoEncoder.encode(frame, { keyFrame: i % (fps * 2) === 0 });
      frame.close();

      while (videoEncoder.encodeQueueSize > 8) {
        await new Promise((r) => setTimeout(r, 8));
      }

      const pct = Math.min(86, Math.round(((i + 1) / totalFrames) * 76) + 10);
      onProgressSafe(
        opts,
        pct,
        `Codificando ${vp9Sup.supported ? 'VP9' : 'VP8'} (${i + 1}/${totalFrames})...`
      );
    }

    await videoEncoder.flush();
    videoEncoder.close();

    if (includeAudio && audioBuffer) {
      onProgressSafe(opts, 90, 'Codificando audio Opus...');
      await encodeAudioWithWebCodecs(audioBuffer, 'opus', 128_000, (chunk, meta) => {
        muxer.addAudioChunk(chunk, meta);
      });
    }

    onProgressSafe(opts, 96, `Empaquetando contenedor .${targetExt}...`);
    muxer.finalize();

    const mimeType = targetExt === 'mkv' ? 'video/x-matroska' : 'video/webm';
    const blob = new Blob([target.buffer], { type: mimeType });
    onProgressSafe(opts, 100, 'Exportación completada');
    return {
      blob,
      filename: `${opts.filename}.${targetExt}`,
      mimeType,
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    console.warn('WebCodecs WebM/MKV fallback triggered:', err);
    return null;
  } finally {
    URL.revokeObjectURL(srcUrl);
  }
}

async function exportViaMediaRecorderFallback(
  opts: ExportOptions,
  targetExt: 'mp4' | 'webm' | 'mkv' | 'mov'
): Promise<ExportResult> {
  const candidatesByExt: Record<'mp4' | 'webm' | 'mkv' | 'mov', string[]> = {
    mp4: ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'],
    mov: ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'],
    mkv: ['video/x-matroska;codecs=avc1,opus', 'video/webm;codecs=vp9,opus', 'video/webm'],
    webm: ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'],
  };

  const supportedMime =
    candidatesByExt[targetExt].find((m) => MediaRecorder.isTypeSupported(m)) || 'video/webm';

  // If the original recording is already compatible and user requested balanced/high same container, fast-return
  if (
    (targetExt === 'webm' && opts.sourceMimeType.includes('webm')) ||
    (targetExt === 'mp4' && opts.sourceMimeType.includes('mp4'))
  ) {
    onProgressSafe(opts, 100, 'Exportación directa completada');
    return {
      blob: opts.sourceBlob,
      filename: `${opts.filename}.${targetExt}`,
      mimeType: opts.sourceMimeType || supportedMime,
    };
  }

  onProgressSafe(opts, 10, 'Transcodificando mediante flujo en tiempo real...');
  const video = await loadVideoElement(opts.sourceBlob);
  const srcUrl = video.src;

  try {
    const outW = video.videoWidth || opts.width || 1280;
    const outH = video.videoHeight || opts.height || 720;
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Error al crear lienzo de transcodificación.');

    const stream = canvas.captureStream(30);
    const bitrate = getBitrateForQuality(opts.quality, outW, outH);
    const recorder = new MediaRecorder(stream, {
      mimeType: supportedMime,
      videoBitsPerSecond: bitrate,
    });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };

    const totalSec =
      Number.isFinite(video.duration) && video.duration > 0
        ? video.duration
        : Math.max(0.5, opts.durationMs / 1000);

    return await new Promise<ExportResult>((resolve, reject) => {
      let rafId = 0;

      const finish = () => {
        cancelAnimationFrame(rafId);
        if (recorder.state !== 'inactive') {
          recorder.stop();
        }
      };

      opts.signal?.addEventListener('abort', () => {
        finish();
        reject(new DOMException('Exportación cancelada', 'AbortError'));
      });

      recorder.onstop = () => {
        const finalMime = targetExt === 'mkv' ? 'video/x-matroska' : supportedMime;
        const outBlob = new Blob(chunks, { type: finalMime });
        onProgressSafe(opts, 100, 'Exportación completada');
        resolve({
          blob: outBlob,
          filename: `${opts.filename}.${targetExt}`,
          mimeType: finalMime,
        });
      };

      video.onended = finish;

      const drawLoop = () => {
        if (video.paused || video.ended) return;
        ctx.drawImage(video, 0, 0, outW, outH);
        const pct = Math.min(95, Math.round((video.currentTime / totalSec) * 85) + 10);
        onProgressSafe(opts, pct, 'Procesando pista de video...');
        rafId = requestAnimationFrame(drawLoop);
      };

      recorder.start(200);
      video.currentTime = 0;
      video
        .play()
        .then(() => {
          rafId = requestAnimationFrame(drawLoop);
        })
        .catch(reject);
    });
  } finally {
    URL.revokeObjectURL(srcUrl);
  }
}

function onProgressSafe(opts: ExportOptions, pct: number, msg: string) {
  opts.onProgress?.(pct, msg);
}

export async function exportRecordedVideo(opts: ExportOptions): Promise<ExportResult> {
  if (opts.format === 'gif') {
    return exportToGif(opts);
  }

  // Fast direct passthrough when source already matches target container & balanced/high quality
  if (
    opts.quality === 'high' &&
    ((opts.format === 'webm' && opts.sourceMimeType.includes('webm')) ||
      (opts.format === 'mp4' && opts.sourceMimeType.includes('mp4')))
  ) {
    onProgressSafe(opts, 100, 'Exportación directa lista');
    return {
      blob: opts.sourceBlob,
      filename: `${opts.filename}.${opts.format}`,
      mimeType: opts.sourceMimeType,
    };
  }

  if (opts.format === 'mp4' || opts.format === 'mov') {
    const webCodecsResult = await exportViaWebCodecsMp4OrMov(opts, opts.format);
    if (webCodecsResult) return webCodecsResult;
    return exportViaMediaRecorderFallback(opts, opts.format);
  }

  if (opts.format === 'webm' || opts.format === 'mkv') {
    const webCodecsResult = await exportViaWebCodecsWebmOrMkv(opts, opts.format);
    if (webCodecsResult) return webCodecsResult;
    return exportViaMediaRecorderFallback(opts, opts.format);
  }

  throw new Error('Formato de exportación no soportado.');
}
