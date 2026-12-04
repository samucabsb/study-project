import type {
  CameraMotionSpec,
  DepthMapArtifact,
  ExportRequestDTO,
  ExportResultDTO,
  OcclusionTexturesArtifact,
  OpticsAndGradeSpec,
  RenderDimensions,
} from '../domain/models';

export interface DepthEstimationProgress {
  readonly stage: 'loading-model' | 'inferring';
  readonly progressPercent: number;
  readonly detail: string;
}

export interface DepthEstimatorPort {
  estimateDepth(
    rgba: Uint8ClampedArray,
    width: number,
    height: number,
    onProgress?: (progress: DepthEstimationProgress) => void,
  ): Promise<DepthMapArtifact>;
}

export interface OcclusionRefinerPort {
  refineAndBuildOcclusionFill(
    originalRgba: Uint8ClampedArray,
    depthArtifact: DepthMapArtifact,
  ): OcclusionTexturesArtifact;
}

export interface RenderFramePayload {
  readonly textures: OcclusionTexturesArtifact;
  readonly motion: CameraMotionSpec;
  readonly optics: OpticsAndGradeSpec;
  readonly tNorm: number;
  readonly showDepthOnly?: boolean;
  readonly showOriginalOnly?: boolean;
}

export interface ParallaxRendererPort {
  getRenderCanvas(): HTMLCanvasElement;
  renderDirect(dimensions: RenderDimensions, payload: RenderFramePayload): void;
  renderToCanvas(
    canvas: HTMLCanvasElement | OffscreenCanvas,
    dimensions: RenderDimensions,
    payload: RenderFramePayload,
  ): void;
  dispose(): void;
}

export interface VideoEncoderPort {
  encodeSequence(
    dimensions: RenderDimensions,
    request: ExportRequestDTO,
    sourceCanvas: HTMLCanvasElement,
    renderFrameAt: (tNorm: number) => void,
    onProgress?: (progress01: number) => void,
  ): Promise<ExportResultDTO>;
}

export interface BatchZipEntry {
  readonly fileName: string;
  readonly blob: Blob;
}

export interface BatchArchiverPort {
  createZip(entries: readonly BatchZipEntry[]): Promise<Blob>;
}

export interface TelemetryEvent {
  readonly traceId: string;
  readonly stage: string;
  readonly status: 'ok' | 'error';
  readonly durationMs?: number;
  readonly attributes?: Record<string, string | number | boolean>;
}

export interface TelemetryPort {
  createTraceId(): string;
  record(event: TelemetryEvent): void;
}
