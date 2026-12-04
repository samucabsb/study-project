import {
  RawImage,
  env,
  pipeline,
  type DepthEstimationPipeline,
  type DepthEstimationPipelineOutput,
} from '@huggingface/transformers';
import type { InferenceBackend } from '../../domain/models';

interface GpuAdapterLike {
  readonly features: { has(name: string): boolean };
}

interface NavigatorGpuLike {
  readonly gpu?: {
    requestAdapter(): Promise<GpuAdapterLike | null>;
  };
}

interface WorkerAnalyzeRequest {
  readonly type: 'analyze';
  readonly requestId: string;
  readonly rgba: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
  readonly forceHeuristic?: boolean;
}

type WorkerOutboundMessage =
  | {
      readonly type: 'progress';
      readonly requestId: string;
      readonly stage: 'loading-model' | 'inferring';
      readonly progressPercent: number;
      readonly detail: string;
    }
  | {
      readonly type: 'result';
      readonly requestId: string;
      readonly depthNormalized: Float32Array;
      readonly depthWidth: number;
      readonly depthHeight: number;
      readonly backend: InferenceBackend;
      readonly inferenceMs: number;
    }
  | {
      readonly type: 'error';
      readonly requestId: string;
      readonly message: string;
    };

const MODEL_ID = 'onnx-community/depth-anything-v2-small';
const MAX_INFER_SIDE = 518;

let cachedPipeline: DepthEstimationPipeline | null = null;
let cachedBackend: InferenceBackend = 'wasm';
let pipelinePromise: Promise<{ pipe: DepthEstimationPipeline; backend: InferenceBackend }> | null =
  null;

function configureTransformersEnv(): void {
  env.allowLocalModels = false;
  env.useBrowserCache = true;
  if (typeof self !== 'undefined' && !self.crossOriginIsolated && env.backends.onnx.wasm) {
    // GitHub Pages and standard static hosts lack COOP/COEP headers for SharedArrayBuffer
    env.backends.onnx.wasm.numThreads = 1;
  }
}

function getWebGpuNavigator(): NavigatorGpuLike['gpu'] | undefined {
  if (typeof navigator === 'undefined') return undefined;
  return (navigator as unknown as NavigatorGpuLike).gpu;
}

async function probeWebGpu(): Promise<{ available: boolean; fp16: boolean }> {
  const gpu = getWebGpuNavigator();
  if (!gpu) return { available: false, fp16: false };
  try {
    const adapter = await gpu.requestAdapter();
    if (!adapter) return { available: false, fp16: false };
    return { available: true, fp16: adapter.features.has('shader-f16') };
  } catch {
    return { available: false, fp16: false };
  }
}

async function getDepthPipeline(
  onProgress: (percent: number, detail: string) => void,
): Promise<{ pipe: DepthEstimationPipeline; backend: InferenceBackend }> {
  if (cachedPipeline) {
    return { pipe: cachedPipeline, backend: cachedBackend };
  }
  if (pipelinePromise) {
    return pipelinePromise;
  }

  const createdPromise: Promise<{ pipe: DepthEstimationPipeline; backend: InferenceBackend }> = (async () => {
    configureTransformersEnv();

    const progressCallback = (info: { status?: string; progress?: number; file?: string }) => {
      if (typeof info.progress === 'number') {
        const fileLabel = info.file ? ` (${info.file})` : '';
        onProgress(Math.round(info.progress), `Baixando modelo Depth Anything V2${fileLabel}`);
      } else if (info.status === 'initiate') {
        onProgress(5, 'Inicializando modelo local de profundidade...');
      }
    };

    const webgpu = await probeWebGpu();
    if (webgpu.available) {
      onProgress(8, 'Carregando pipeline WebGPU...');
      const pipe = await pipeline('depth-estimation', MODEL_ID, {
        device: 'webgpu',
        dtype: webgpu.fp16 ? 'fp16' : 'fp32',
        progress_callback: progressCallback,
      });
      cachedPipeline = pipe;
      cachedBackend = 'webgpu';
      return { pipe, backend: 'webgpu' as const };
    }

    onProgress(10, 'Carregando pipeline universal WASM (CPU)...');
    const wasmPipe = await pipeline('depth-estimation', MODEL_ID, {
      device: 'wasm',
      dtype: 'q8',
      progress_callback: progressCallback,
    });

    cachedPipeline = wasmPipe;
    cachedBackend = 'wasm';
    return { pipe: wasmPipe, backend: 'wasm' as const };
  })().catch((err: unknown) => {
    pipelinePromise = null;
    throw err;
  });

  pipelinePromise = createdPromise;
  return createdPromise;
}

function downsampleRgba(
  rgba: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  maxSide: number,
): { data: Uint8ClampedArray; width: number; height: number } {
  const longest = Math.max(srcW, srcH);
  if (longest <= maxSide) {
    return { data: rgba, width: srcW, height: srcH };
  }

  const scale = maxSide / longest;
  const dstW = Math.max(32, Math.round(srcW * scale));
  const dstH = Math.max(32, Math.round(srcH * scale));
  const out = new Uint8ClampedArray(dstW * dstH * 4);

  for (let y = 0; y < dstH; y += 1) {
    const sy = ((y + 0.5) * srcH) / dstH - 0.5;
    const y0 = Math.max(0, Math.min(srcH - 1, Math.floor(sy)));
    const y1 = Math.min(srcH - 1, y0 + 1);
    const fy = sy - y0;

    for (let x = 0; x < dstW; x += 1) {
      const sx = ((x + 0.5) * srcW) / dstW - 0.5;
      const x0 = Math.max(0, Math.min(srcW - 1, Math.floor(sx)));
      const x1 = Math.min(srcW - 1, x0 + 1);
      const fx = sx - x0;

      const i00 = (y0 * srcW + x0) * 4;
      const i10 = (y0 * srcW + x1) * 4;
      const i01 = (y1 * srcW + x0) * 4;
      const i11 = (y1 * srcW + x1) * 4;
      const dstIdx = (y * dstW + x) * 4;

      for (let c = 0; c < 4; c += 1) {
        const top = (rgba[i00 + c] ?? 0) * (1 - fx) + (rgba[i10 + c] ?? 0) * fx;
        const bot = (rgba[i01 + c] ?? 0) * (1 - fx) + (rgba[i11 + c] ?? 0) * fx;
        out[dstIdx + c] = Math.round(top * (1 - fy) + bot * fy);
      }
    }
  }

  return { data: out, width: dstW, height: dstH };
}

function buildHeuristicDepth(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): Float32Array {
  const depth = new Float32Array(width * height);
  for (let y = 0; y < height; y += 1) {
    const ny = y / Math.max(1, height - 1) - 0.5;
    for (let x = 0; x < width; x += 1) {
      const nx = x / Math.max(1, width - 1) - 0.5;
      const idx = y * width + x;
      const p = idx * 4;
      const luma =
        ((rgba[p] ?? 0) * 0.299 + (rgba[p + 1] ?? 0) * 0.587 + (rgba[p + 2] ?? 0) * 0.114) / 255;
      const radial = Math.max(0, 1 - Math.hypot(nx * 1.35, ny * 1.15) * 1.45);
      depth[idx] = Math.min(1, Math.max(0, radial * 0.72 + luma * 0.28));
    }
  }
  return depth;
}

function normalizeDepthTensor(output: DepthEstimationPipelineOutput): {
  depthNormalized: Float32Array;
  depthWidth: number;
  depthHeight: number;
  hasFiniteSpread: boolean;
} {
  const tensor = output.predicted_depth;
  const dims = tensor.dims;
  const height = dims[dims.length - 2] ?? output.depth.height;
  const width = dims[dims.length - 1] ?? output.depth.width;
  const rawData = tensor.data as ArrayLike<number>;
  const count = width * height;
  const out = new Float32Array(count);

  let minVal = Infinity;
  let maxVal = -Infinity;
  let finiteCount = 0;
  for (let i = 0; i < count; i += 1) {
    const val = rawData[i] ?? 0;
    if (!Number.isFinite(val)) continue;
    finiteCount += 1;
    if (val < minVal) minVal = val;
    if (val > maxVal) maxVal = val;
  }

  const hasFiniteSpread = finiteCount > count * 0.5 && maxVal - minVal > 1e-6;
  const range = Math.max(1e-6, maxVal - minVal);
  for (let i = 0; i < count; i += 1) {
    const raw = rawData[i] ?? minVal;
    const clamped = Number.isFinite(raw) ? raw : minVal;
    out[i] = Math.min(1, Math.max(0, (clamped - minVal) / range));
  }

  return { depthNormalized: out, depthWidth: width, depthHeight: height, hasFiniteSpread };
}

self.onmessage = async (event: MessageEvent<WorkerAnalyzeRequest>) => {
  const req = event.data;

  const startMs = performance.now();
  try {
    const resized = downsampleRgba(req.rgba, req.width, req.height, MAX_INFER_SIDE);

    if (req.forceHeuristic) {
      const depthNormalized = buildHeuristicDepth(resized.data, resized.width, resized.height);
      const msg: WorkerOutboundMessage = {
        type: 'result',
        requestId: req.requestId,
        depthNormalized,
        depthWidth: resized.width,
        depthHeight: resized.height,
        backend: 'synthetic',
        inferenceMs: Math.round(performance.now() - startMs),
      };
      self.postMessage(msg, { transfer: [depthNormalized.buffer] });
      return;
    }

    const { pipe, backend } = await getDepthPipeline((percent, detail) => {
      const progressMsg: WorkerOutboundMessage = {
        type: 'progress',
        requestId: req.requestId,
        stage: 'loading-model',
        progressPercent: percent,
        detail,
      };
      self.postMessage(progressMsg);
    });

    self.postMessage({
      type: 'progress',
      requestId: req.requestId,
      stage: 'inferring',
      progressPercent: 90,
      detail: `Estimando profundidade (${backend.toUpperCase()})...`,
    } satisfies WorkerOutboundMessage);

    const rawImg = new RawImage(resized.data, resized.width, resized.height, 4).rgb();
    let activeBackend = backend;
    const rawResult = await pipe(rawImg);
    const single = Array.isArray(rawResult) ? rawResult[0] : rawResult;
    if (!single) {
      throw new Error('Modelo não retornou mapa de profundidade.');
    }

    let normalized = normalizeDepthTensor(single);

    // Some WebGPU fp16 drivers produce NaN/degenerate depth on certain inputs;
    // automatically retry on universal WASM q8 so the user never gets a blank depth map.
    if (!normalized.hasFiniteSpread && activeBackend === 'webgpu') {
      const wasmPipe = await pipeline('depth-estimation', MODEL_ID, {
        device: 'wasm',
        dtype: 'q8',
      });
      cachedPipeline = wasmPipe;
      cachedBackend = 'wasm';
      activeBackend = 'wasm';
      const fallbackRaw = await wasmPipe(rawImg);
      const fallbackSingle = Array.isArray(fallbackRaw) ? fallbackRaw[0] : fallbackRaw;
      if (!fallbackSingle) {
        throw new Error('Fallback WASM não retornou mapa de profundidade.');
      }
      normalized = normalizeDepthTensor(fallbackSingle);
    }

    const msg: WorkerOutboundMessage = {
      type: 'result',
      requestId: req.requestId,
      depthNormalized: normalized.depthNormalized,
      depthWidth: normalized.depthWidth,
      depthHeight: normalized.depthHeight,
      backend: activeBackend,
      inferenceMs: Math.round(performance.now() - startMs),
    };
    self.postMessage(msg, { transfer: [normalized.depthNormalized.buffer] });
  } catch (err) {
    const errorMsg: WorkerOutboundMessage = {
      type: 'error',
      requestId: req.requestId,
      message: err instanceof Error ? err.message : String(err),
    };
    self.postMessage(errorMsg);
  }
};
