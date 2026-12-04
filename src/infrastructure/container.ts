import {
  ExportBatchUseCase,
  ExportClipUseCase,
  PrepareSceneUseCase,
} from '../application/useCases';
import { BilateralOcclusionRefiner } from './depth/BilateralOcclusionRefiner';
import { OnnxDepthAdapter } from './depth/OnnxDepthAdapter';
import { JszipArchiverAdapter } from './export/JszipArchiverAdapter';
import { MediabunnyMp4Adapter } from './export/MediabunnyMp4Adapter';
import { WebGL2ParallaxRenderer } from './render/WebGL2ParallaxRenderer';
import { BrowserOtelLogger } from './telemetry/BrowserOtelLogger';

export interface StudioContainer {
  readonly telemetry: BrowserOtelLogger;
  readonly renderer: WebGL2ParallaxRenderer;
  readonly prepareScene: PrepareSceneUseCase;
  readonly exportClip: ExportClipUseCase;
  readonly exportBatch: ExportBatchUseCase;
}

export function createStudioContainer(): StudioContainer {
  const telemetry = new BrowserOtelLogger();
  const depthEstimator = new OnnxDepthAdapter();
  const occlusionRefiner = new BilateralOcclusionRefiner();
  const renderer = new WebGL2ParallaxRenderer();
  const encoder = new MediabunnyMp4Adapter();
  const archiver = new JszipArchiverAdapter();

  const prepareScene = new PrepareSceneUseCase(depthEstimator, occlusionRefiner, telemetry);
  const exportClip = new ExportClipUseCase(renderer, encoder, telemetry);
  const exportBatch = new ExportBatchUseCase(exportClip, archiver);

  return {
    telemetry,
    renderer,
    prepareScene,
    exportClip,
    exportBatch,
  };
}
