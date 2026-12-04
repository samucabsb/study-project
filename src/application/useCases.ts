import {
  resolveExportDimensions,
  sanitizeExportRequest,
  sanitizeMotionSpec,
  sanitizeOpticsSpec,
} from '../domain/invariants';
import type {
  CameraMotionSpec,
  DepthMapArtifact,
  ExportRequestDTO,
  ExportResultDTO,
  OcclusionTexturesArtifact,
  OpticsAndGradeSpec,
} from '../domain/models';
import { ExportRequestSchema } from './contracts';
import type {
  BatchArchiverPort,
  BatchZipEntry,
  DepthEstimationProgress,
  DepthEstimatorPort,
  OcclusionRefinerPort,
  ParallaxRendererPort,
  TelemetryPort,
  VideoEncoderPort,
} from './ports';

export interface PreparedScene {
  readonly traceId: string;
  readonly depthArtifact: DepthMapArtifact;
  readonly textures: OcclusionTexturesArtifact;
}

export interface BatchExportInputItem {
  readonly id: string;
  readonly baseFileName: string;
  readonly textures: OcclusionTexturesArtifact;
  readonly motion: CameraMotionSpec;
  readonly optics: OpticsAndGradeSpec;
  readonly exportRequest: ExportRequestDTO;
}

export class PrepareSceneUseCase {
  private readonly depthEstimator: DepthEstimatorPort;
  private readonly occlusionRefiner: OcclusionRefinerPort;
  private readonly telemetry: TelemetryPort;

  constructor(
    depthEstimator: DepthEstimatorPort,
    occlusionRefiner: OcclusionRefinerPort,
    telemetry: TelemetryPort,
  ) {
    this.depthEstimator = depthEstimator;
    this.occlusionRefiner = occlusionRefiner;
    this.telemetry = telemetry;
  }

  async execute(
    rgba: Uint8ClampedArray,
    width: number,
    height: number,
    onProgress?: (progress: DepthEstimationProgress) => void,
  ): Promise<PreparedScene> {
    const traceId = this.telemetry.createTraceId();
    const startMs = performance.now();

    try {
      const depthArtifact = await this.depthEstimator.estimateDepth(
        rgba,
        width,
        height,
        onProgress,
      );
      const textures = this.occlusionRefiner.refineAndBuildOcclusionFill(rgba, depthArtifact);
      const totalMs = Math.round(performance.now() - startMs);

      this.telemetry.record({
        traceId,
        stage: 'prepare_scene',
        status: 'ok',
        durationMs: totalMs,
        attributes: {
          width,
          height,
          backend: depthArtifact.backend,
          inferenceMs: depthArtifact.inferenceMs,
          refineMs: textures.refineMs,
        },
      });

      return { traceId, depthArtifact, textures };
    } catch (error) {
      this.telemetry.record({
        traceId,
        stage: 'prepare_scene',
        status: 'error',
        durationMs: Math.round(performance.now() - startMs),
        attributes: {
          error: error instanceof Error ? error.message : String(error),
        },
      });
      throw error;
    }
  }
}

export class ExportClipUseCase {
  private readonly renderer: ParallaxRendererPort;
  private readonly encoder: VideoEncoderPort;
  private readonly telemetry: TelemetryPort;

  constructor(
    renderer: ParallaxRendererPort,
    encoder: VideoEncoderPort,
    telemetry: TelemetryPort,
  ) {
    this.renderer = renderer;
    this.encoder = encoder;
    this.telemetry = telemetry;
  }

  async execute(
    textures: OcclusionTexturesArtifact,
    motion: CameraMotionSpec,
    optics: OpticsAndGradeSpec,
    rawRequest: ExportRequestDTO,
    onProgress?: (progress01: number) => void,
  ): Promise<ExportResultDTO> {
    const traceId = this.telemetry.createTraceId();
    const startMs = performance.now();
    const parsedRequest = ExportRequestSchema.parse(sanitizeExportRequest(rawRequest));
    const safeMotion = sanitizeMotionSpec(motion);
    const safeOptics = sanitizeOpticsSpec(optics);
    const dimensions = resolveExportDimensions(
      parsedRequest.aspectRatio,
      parsedRequest.targetHeightPx,
      textures.width,
      textures.height,
    );

    try {
      const result = await this.encoder.encodeSequence(
        dimensions,
        parsedRequest,
        this.renderer.getRenderCanvas(),
        (tNorm) => {
          this.renderer.renderDirect(dimensions, {
            textures,
            motion: safeMotion,
            optics: safeOptics,
            tNorm,
          });
        },
        onProgress,
      );

      this.telemetry.record({
        traceId,
        stage: 'export_clip',
        status: 'ok',
        durationMs: Math.round(performance.now() - startMs),
        attributes: {
          width: result.width,
          height: result.height,
          frameCount: result.frameCount,
          encoderUsed: result.encoderUsed,
        },
      });

      return result;
    } catch (error) {
      this.telemetry.record({
        traceId,
        stage: 'export_clip',
        status: 'error',
        durationMs: Math.round(performance.now() - startMs),
        attributes: {
          error: error instanceof Error ? error.message : String(error),
        },
      });
      throw error;
    }
  }
}

export class ExportBatchUseCase {
  private readonly exportClip: ExportClipUseCase;
  private readonly archiver: BatchArchiverPort;

  constructor(exportClip: ExportClipUseCase, archiver: BatchArchiverPort) {
    this.exportClip = exportClip;
    this.archiver = archiver;
  }

  async execute(
    items: readonly BatchExportInputItem[],
    onItemProgress?: (index: number, total: number, itemProgress01: number) => void,
  ): Promise<{ zipBlob: Blob; results: readonly ExportResultDTO[] }> {
    const entries: BatchZipEntry[] = [];
    const results: ExportResultDTO[] = [];

    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (!item) continue;

      const result = await this.exportClip.execute(
        item.textures,
        item.motion,
        item.optics,
        item.exportRequest,
        (p) => {
          onItemProgress?.(i, items.length, p);
        },
      );
      results.push(result);
      const cleanName = item.baseFileName.replace(/\.[^/.]+$/, '');
      entries.push({
        fileName: `${cleanName}-25d.${result.fileExtension}`,
        blob: result.blob,
      });
    }

    const zipBlob = await this.archiver.createZip(entries);
    return { zipBlob, results };
  }
}
