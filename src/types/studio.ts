export type CaptureMode = 'screen' | 'window' | 'custom-area';

export type RecordingStatus = 'idle' | 'countdown' | 'recording' | 'paused';

export type MaskPresetId =
  | 'circle'
  | 'rounded-rect'
  | 'hexagon'
  | 'octagon'
  | 'diamond'
  | 'triangle'
  | 'pentagon'
  | 'star'
  | 'shield'
  | 'custom-polygon';

export interface Point2D {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
}

export interface CameraMaskConfig {
  preset: MaskPresetId;
  cornerRadius: number; // 0..50 (% of min side for rounded-rect, or smoothing for polygons)
  polygonSides: number; // 3..12
  polygonRotation: number; // 0..360 degrees
  starInnerRatio: number; // 0.25..0.85
  customPoints: Point2D[];
  borderWidth: number; // 0..10 px
  borderColor: string;
  shadow: boolean;
}

export interface CameraOverlayState {
  enabled: boolean;
  x: number; // 0..1 normalized left edge relative to stage
  y: number; // 0..1 normalized top edge relative to stage
  width: number; // 0.08..0.65 normalized relative to stage width
  height: number; // 0.08..0.65 normalized relative to stage height
  lockAspect: boolean;
  opacity: number; // 0.1..1
  mirrored: boolean;
  mask: CameraMaskConfig;
}

export interface CropArea {
  x: number; // 0..1 normalized
  y: number; // 0..1 normalized
  width: number; // 0.1..1 normalized
  height: number; // 0.1..1 normalized
}

export interface AudioConfig {
  micDeviceId: string;
  micEnabled: boolean;
  micGain: number; // 0..1.5
  systemAudioEnabled: boolean;
  systemAudioGain: number; // 0..1.5
  outputDeviceId: string;
}

export interface RecordingSettings {
  fps: 24 | 30 | 60;
  resolution: 'source' | '1080p' | '720p' | '4k';
  countdownSeconds: 0 | 3 | 5;
  captureMode: CaptureMode;
}

export type ExportFormat = 'mp4' | 'webm' | 'mkv' | 'mov' | 'gif';

export type ExportQuality = 'high' | 'balanced' | 'compact';

export interface RecordedClip {
  id: string;
  title: string;
  blob: Blob;
  url: string;
  mimeType: string;
  durationMs: number;
  width: number;
  height: number;
  createdAt: number;
  sizeBytes: number;
  hasAudio: boolean;
}

export interface MediaDeviceOption {
  deviceId: string;
  label: string;
  kind: MediaDeviceKind;
}
