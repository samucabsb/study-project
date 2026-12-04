export type SchemaVersion = '1.0.0';

export type AspectRatioPreset = '16:9' | '9:16' | '1:1' | '4:5' | 'original';

export type MotionPresetId =
  | 'supernova-drift'
  | 'punch-zoom'
  | 'snap-whip'
  | 'orbit-loop'
  | 'zoom-out-reveal'
  | 'horizontal-glide';

export type HorizontalPanDirection =
  | 'auto'
  | 'center-to-right'
  | 'center-to-left'
  | 'left-to-right'
  | 'right-to-left';

export type AestheticPresetId =
  | 'supernova-split'
  | 'silver-strobe'
  | 'amber-tape'
  | 'crimson-impact'
  | 'original-pure';

export type InferenceBackend = 'webgpu' | 'wasm' | 'synthetic';

export interface CameraMotionSpec {
  readonly profile: MotionPresetId;
  readonly depthIntensity: number;
  readonly horizontalPan: number;
  readonly panDirection: HorizontalPanDirection;
  readonly speed: number;
  readonly punchCurve: number;
  readonly shakeAmplitude: number;
  readonly seamlessLoop: boolean;
}

export interface OpticsAndGradeSpec {
  readonly presetId: AestheticPresetId;
  readonly focusDepth: number;
  readonly apertureBlur: number;
  readonly motionBlur: number;
  readonly halationBloom: number;
  readonly lightLeak: number;
  readonly flashContrast: number;
  readonly vignette: number;
  readonly chromaticAberration: number;
  readonly filmGrain: number;
  readonly shadowTintHex: string;
  readonly highlightTintHex: string;
  readonly saturation: number;
}

export interface AestheticPresetManifestItem {
  readonly id: AestheticPresetId;
  readonly name: string;
  readonly subtitle: string;
  readonly motion: CameraMotionSpec;
  readonly optics: OpticsAndGradeSpec;
}

export interface DepthMapArtifact {
  readonly width: number;
  readonly height: number;
  readonly depthNormalized: Float32Array;
  readonly suggestedFocusDepth: number;
  readonly backend: InferenceBackend;
  readonly inferenceMs: number;
}

export interface OcclusionTexturesArtifact {
  readonly width: number;
  readonly height: number;
  readonly originalRgba: Uint8ClampedArray;
  readonly backgroundFillRgba: Uint8ClampedArray;
  readonly refinedDepthNormalized: Float32Array;
  readonly refineMs: number;
}

export interface CameraFrameState {
  readonly offsetX: number;
  readonly offsetY: number;
  readonly zoom: number;
  readonly rollRad: number;
  readonly velX: number;
  readonly velY: number;
  readonly velZoom: number;
}

export interface ExportRequestDTO {
  readonly schemaVersion: SchemaVersion;
  readonly aspectRatio: AspectRatioPreset;
  readonly targetHeightPx: 720 | 1080 | 1440;
  readonly fps: 30 | 60;
  readonly durationSec: number;
  readonly quality: 'high' | 'very-high';
}

export interface ExportResultDTO {
  readonly schemaVersion: SchemaVersion;
  readonly blob: Blob;
  readonly mimeType: string;
  readonly fileExtension: 'mp4' | 'webm';
  readonly width: number;
  readonly height: number;
  readonly frameCount: number;
  readonly durationMs: number;
  readonly encoderUsed: 'webcodecs-mp4' | 'mediarecorder-fallback';
}

export interface RenderDimensions {
  readonly width: number;
  readonly height: number;
}

export interface ProjectItem {
  readonly id: string;
  readonly fileName: string;
  readonly imageWidth: number;
  readonly imageHeight: number;
  readonly status: 'queued' | 'analyzing' | 'ready' | 'exporting' | 'error';
  readonly errorMessage?: string;
  readonly motion: CameraMotionSpec;
  readonly optics: OpticsAndGradeSpec;
  readonly exportConfig: ExportRequestDTO;
}
