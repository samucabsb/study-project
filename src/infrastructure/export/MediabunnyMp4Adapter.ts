import {
  BufferTarget,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  Quality,
  canEncodeVideo,
} from 'mediabunny';
import type { VideoEncoderPort } from '../../application/ports';
import type { ExportRequestDTO, ExportResultDTO, RenderDimensions } from '../../domain/models';

async function encodeViaMediaRecorderFallback(
  dimensions: RenderDimensions,
  request: ExportRequestDTO,
  sourceCanvas: HTMLCanvasElement,
  renderFrameAt: (tNorm: number) => void,
  onProgress?: (progress01: number) => void,
): Promise<ExportResultDTO> {
  const startMs = performance.now();
  sourceCanvas.width = dimensions.width;
  sourceCanvas.height = dimensions.height;

  const mimeCandidates = [
    'video/mp4;codecs=avc1',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  const selectedMime =
    mimeCandidates.find((mime) => MediaRecorder.isTypeSupported(mime)) ?? 'video/webm';

  const stream = sourceCanvas.captureStream(request.fps);
  const recorder = new MediaRecorder(stream, {
    mimeType: selectedMime,
    videoBitsPerSecond: request.quality === 'very-high' ? 14_000_000 : 8_000_000,
  });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data.size > 0) chunks.push(ev.data);
  };

  const totalFrames = Math.max(2, Math.round(request.durationSec * request.fps));
  const frameIntervalMs = 1000 / request.fps;

  const donePromise = new Promise<Blob>((resolve) => {
    recorder.onstop = () => {
      resolve(new Blob(chunks, { type: selectedMime }));
    };
  });

  recorder.start();
  for (let i = 0; i < totalFrames; i += 1) {
    const tNorm = i / Math.max(1, totalFrames - 1);
    renderFrameAt(tNorm);
    onProgress?.((i + 1) / totalFrames);
    await new Promise<void>((resolve) => {
      setTimeout(resolve, frameIntervalMs);
    });
  }
  recorder.stop();
  const blob = await donePromise;

  return {
    schemaVersion: '1.0.0',
    blob,
    mimeType: selectedMime,
    fileExtension: selectedMime.includes('mp4') ? 'mp4' : 'webm',
    width: dimensions.width,
    height: dimensions.height,
    frameCount: totalFrames,
    durationMs: Math.round(performance.now() - startMs),
    encoderUsed: 'mediarecorder-fallback',
  };
}

export class MediabunnyMp4Adapter implements VideoEncoderPort {
  async encodeSequence(
    dimensions: RenderDimensions,
    request: ExportRequestDTO,
    sourceCanvas: HTMLCanvasElement,
    renderFrameAt: (tNorm: number) => void,
    onProgress?: (progress01: number) => void,
  ): Promise<ExportResultDTO> {
    const startMs = performance.now();
    const quality = new Quality(request.quality);

    const hasWebCodecs = typeof VideoEncoder !== 'undefined';
    let selectedCodec: 'avc' | 'vp9' | null = null;

    if (hasWebCodecs) {
      if (
        await canEncodeVideo('avc', {
          width: dimensions.width,
          height: dimensions.height,
          frameRate: request.fps,
          quality,
        })
      ) {
        selectedCodec = 'avc';
      } else if (
        await canEncodeVideo('vp9', {
          width: dimensions.width,
          height: dimensions.height,
          frameRate: request.fps,
          quality,
        })
      ) {
        selectedCodec = 'vp9';
      }
    }

    if (!selectedCodec) {
      return encodeViaMediaRecorderFallback(
        dimensions,
        request,
        sourceCanvas,
        renderFrameAt,
        onProgress,
      );
    }

    sourceCanvas.width = dimensions.width;
    sourceCanvas.height = dimensions.height;

    const target = new BufferTarget();
    const output = new Output({
      format: new Mp4OutputFormat({ fastStart: 'in-memory' }),
      target,
    });

    const source = new CanvasSource(sourceCanvas, {
      codec: selectedCodec,
      quality,
      keyFrameInterval: 1,
    });

    output.addVideoTrack(source);
    await output.start();

    const totalFrames = Math.max(2, Math.round(request.durationSec * request.fps));
    const frameDuration = 1 / request.fps;

    for (let i = 0; i < totalFrames; i += 1) {
      const tNorm = i / Math.max(1, totalFrames - 1);
      renderFrameAt(tNorm);
      await source.add(i * frameDuration, frameDuration);
      onProgress?.((i + 1) / totalFrames);
    }

    await output.finalize();
    if (!target.buffer) {
      throw new Error('Buffer MP4 final veio vazio após finalização.');
    }

    const blob = new Blob([target.buffer], { type: 'video/mp4' });
    return {
      schemaVersion: '1.0.0',
      blob,
      mimeType: 'video/mp4',
      fileExtension: 'mp4',
      width: dimensions.width,
      height: dimensions.height,
      frameCount: totalFrames,
      durationMs: Math.round(performance.now() - startMs),
      encoderUsed: 'webcodecs-mp4',
    };
  }
}
