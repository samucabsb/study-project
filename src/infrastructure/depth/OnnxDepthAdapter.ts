import type { DepthEstimationProgress, DepthEstimatorPort } from '../../application/ports';
import type { DepthMapArtifact, InferenceBackend } from '../../domain/models';

interface WorkerProgressPayload {
  readonly type: 'progress';
  readonly requestId: string;
  readonly stage: 'loading-model' | 'inferring';
  readonly progressPercent: number;
  readonly detail: string;
}

interface WorkerResultPayload {
  readonly type: 'result';
  readonly requestId: string;
  readonly depthNormalized: Float32Array;
  readonly depthWidth: number;
  readonly depthHeight: number;
  readonly backend: InferenceBackend;
  readonly inferenceMs: number;
}

interface WorkerErrorPayload {
  readonly type: 'error';
  readonly requestId: string;
  readonly message: string;
}

type WorkerInbound = WorkerProgressPayload | WorkerResultPayload | WorkerErrorPayload;

export function bilinearUpsampleDepth(
  src: Float32Array,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
): Float32Array {
  if (srcW === dstW && srcH === dstH) {
    return new Float32Array(src);
  }

  const out = new Float32Array(dstW * dstH);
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

      const d00 = src[y0 * srcW + x0] ?? 0;
      const d10 = src[y0 * srcW + x1] ?? 0;
      const d01 = src[y1 * srcW + x0] ?? 0;
      const d11 = src[y1 * srcW + x1] ?? 0;

      const top = d00 * (1 - fx) + d10 * fx;
      const bot = d01 * (1 - fx) + d11 * fx;
      out[y * dstW + x] = top * (1 - fy) + bot * fy;
    }
  }
  return out;
}

export function estimateSuggestedFocusDepth(
  depth: Float32Array,
  width: number,
  height: number,
): number {
  const bins = new Float32Array(20);
  const xMin = Math.floor(width * 0.2);
  const xMax = Math.ceil(width * 0.8);
  const yMin = Math.floor(height * 0.15);
  const yMax = Math.ceil(height * 0.85);

  for (let y = yMin; y < yMax; y += 2) {
    for (let x = xMin; x < xMax; x += 2) {
      const d = depth[y * width + x] ?? 0.5;
      const bin = Math.min(19, Math.max(0, Math.floor(d * 20)));
      // Slight bias toward foreground/midground subject planes (0.45 .. 0.90)
      const foregroundWeight = 0.5 + d * 1.25;
      bins[bin] = (bins[bin] ?? 0) + foregroundWeight;
    }
  }

  let bestBin = 13;
  let bestScore = -1;
  for (let i = 6; i < 19; i += 1) {
    const score = bins[i] ?? 0;
    if (score > bestScore) {
      bestScore = score;
      bestBin = i;
    }
  }
  return (bestBin + 0.5) / 20;
}

export class OnnxDepthAdapter implements DepthEstimatorPort {
  private worker: Worker | null = null;
  private readonly forceHeuristic: boolean;

  constructor(forceHeuristic?: boolean) {
    const search = typeof window !== 'undefined' ? window.location.search : '';
    const hasFlag = new URLSearchParams(search).get('depthMode') === 'heuristic';
    this.forceHeuristic = forceHeuristic ?? hasFlag;
  }

  private getWorker(): Worker {
    if (!this.worker) {
      this.worker = new Worker(new URL('./depth.worker.ts', import.meta.url), {
        type: 'module',
      });
    }
    return this.worker;
  }

  async estimateDepth(
    rgba: Uint8ClampedArray,
    width: number,
    height: number,
    onProgress?: (progress: DepthEstimationProgress) => void,
  ): Promise<DepthMapArtifact> {
    const worker = this.getWorker();
    const requestId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    // Copy pixel buffer for safe transfer into worker without detaching caller's originalRgba
    const workerRgba = new Uint8ClampedArray(rgba);

    return new Promise<DepthMapArtifact>((resolve, reject) => {
      const handleMessage = (event: MessageEvent<WorkerInbound>) => {
        const data = event.data;
        if (data.requestId !== requestId) return;

        if (data.type === 'progress') {
          onProgress?.({
            stage: data.stage,
            progressPercent: data.progressPercent,
            detail: data.detail,
          });
          return;
        }

        cleanup();
        if (data.type === 'error') {
          reject(new Error(data.message));
          return;
        }

        const upsampled = bilinearUpsampleDepth(
          data.depthNormalized,
          data.depthWidth,
          data.depthHeight,
          width,
          height,
        );
        const suggestedFocusDepth = estimateSuggestedFocusDepth(upsampled, width, height);

        resolve({
          width,
          height,
          depthNormalized: upsampled,
          suggestedFocusDepth,
          backend: data.backend,
          inferenceMs: data.inferenceMs,
        });
      };

      const handleError = (err: ErrorEvent) => {
        cleanup();
        reject(new Error(err.message || 'Erro inesperado no worker de profundidade.'));
      };

      const cleanup = () => {
        worker.removeEventListener('message', handleMessage);
        worker.removeEventListener('error', handleError);
      };

      worker.addEventListener('message', handleMessage);
      worker.addEventListener('error', handleError);

      worker.postMessage(
        {
          type: 'analyze',
          requestId,
          rgba: workerRgba,
          width,
          height,
          forceHeuristic: this.forceHeuristic,
        },
        [workerRgba.buffer],
      );
    });
  }
}
