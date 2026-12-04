import type { OcclusionRefinerPort } from '../../application/ports';
import type { DepthMapArtifact, OcclusionTexturesArtifact } from '../../domain/models';

const BILATERAL_RADIUS = 2;
const SPATIAL_SIGMA_SQ = 3.2;
const LUMA_SIGMA_SQ = 0.018;
const CLIFF_THRESHOLD = 0.055;
const OCCLUSION_DIFFUSION_PASSES = 14;

function computeLuminanceArray(rgba: Uint8ClampedArray, pixelCount: number): Float32Array {
  const luma = new Float32Array(pixelCount);
  for (let i = 0; i < pixelCount; i += 1) {
    const p = i * 4;
    luma[i] =
      ((rgba[p] ?? 0) * 0.299 + (rgba[p + 1] ?? 0) * 0.587 + (rgba[p + 2] ?? 0) * 0.114) / 255;
  }
  return luma;
}

/**
 * Edge-preserving Joint Bilateral Filter guided by original image luminance.
 * Snaps upsampled monocular depth contours to sharp subject boundaries.
 */
function jointBilateralRefine(
  depth: Float32Array,
  luma: Float32Array,
  width: number,
  height: number,
): Float32Array {
  const refined = new Float32Array(width * height);
  const invSpatialDenom = 1 / (2 * SPATIAL_SIGMA_SQ);
  const invRangeDenom = 1 / (2 * LUMA_SIGMA_SQ);

  for (let y = 0; y < height; y += 1) {
    const y0 = Math.max(0, y - BILATERAL_RADIUS);
    const y1 = Math.min(height - 1, y + BILATERAL_RADIUS);

    for (let x = 0; x < width; x += 1) {
      const centerIdx = y * width + x;
      const centerLuma = luma[centerIdx] ?? 0;
      const centerDepth = depth[centerIdx] ?? 0;

      let weightedSum = 0;
      let totalWeight = 0;

      const x0 = Math.max(0, x - BILATERAL_RADIUS);
      const x1 = Math.min(width - 1, x + BILATERAL_RADIUS);

      for (let ny = y0; ny <= y1; ny += 1) {
        const dy = ny - y;
        const dySq = dy * dy;
        const rowBase = ny * width;
        for (let nx = x0; nx <= x1; nx += 1) {
          const dx = nx - x;
          const nIdx = rowBase + nx;
          const dLuma = (luma[nIdx] ?? 0) - centerLuma;
          const w = Math.exp(-(dx * dx + dySq) * invSpatialDenom - dLuma * dLuma * invRangeDenom);
          weightedSum += (depth[nIdx] ?? centerDepth) * w;
          totalWeight += w;
        }
      }

      refined[centerIdx] = totalWeight > 0 ? weightedSum / totalWeight : centerDepth;
    }
  }

  return refined;
}

/**
 * Generates an auxiliary background-extended texture without touching originalRgba.
 * Uses an active frontier queue around depth cliffs so foreground silhouettes never
 * smear into occluded regions, while remaining O(cliff_pixels) fast even on high-res photos.
 */
function buildBackgroundPriorityFill(
  originalRgba: Uint8ClampedArray,
  depth: Float32Array,
  width: number,
  height: number,
): Uint8ClampedArray {
  const pixelCount = width * height;
  const fill = new Uint8ClampedArray(originalRgba);
  const workDepth = new Float32Array(depth);

  let frontier: number[] = [];
  const inNextFrontier = new Uint8Array(pixelCount);

  for (let y = 1; y < height - 1; y += 1) {
    const rowBase = y * width;
    for (let x = 1; x < width - 1; x += 1) {
      const idx = rowBase + x;
      const d = depth[idx] ?? 0;
      const minN = Math.min(
        depth[idx - 1] ?? d,
        depth[idx + 1] ?? d,
        depth[idx - width] ?? d,
        depth[idx + width] ?? d,
      );
      if (d - minN > CLIFF_THRESHOLD) {
        frontier.push(idx);
      }
    }
  }

  const offsets = [-1, 1, -width, width, -width - 1, -width + 1, width - 1, width + 1];

  for (let pass = 0; pass < OCCLUSION_DIFFUSION_PASSES && frontier.length > 0; pass += 1) {
    const updates: Array<{ idx: number; r: number; g: number; b: number; depth: number }> = [];
    const nextFrontier: number[] = [];
    inNextFrontier.fill(0);

    for (let f = 0; f < frontier.length; f += 1) {
      const idx = frontier[f] ?? 0;
      const x = idx % width;
      const y = (idx - x) / width;
      if (x <= 0 || x >= width - 1 || y <= 0 || y >= height - 1) continue;

      const dCenter = workDepth[idx] ?? 0;
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumDepth = 0;
      let sumW = 0;

      for (let k = 0; k < offsets.length; k += 1) {
        const nIdx = idx + (offsets[k] ?? 0);
        const nDepth = workDepth[nIdx] ?? dCenter;
        if (nDepth < dCenter - 0.015) {
          const w = Math.min(4, (dCenter - nDepth) * 16);
          const p = nIdx * 4;
          sumR += (fill[p] ?? 0) * w;
          sumG += (fill[p + 1] ?? 0) * w;
          sumB += (fill[p + 2] ?? 0) * w;
          sumDepth += nDepth * w;
          sumW += w;
        }
      }

      if (sumW > 0) {
        updates.push({
          idx,
          r: Math.round(sumR / sumW),
          g: Math.round(sumG / sumW),
          b: Math.round(sumB / sumW),
          depth: sumDepth / sumW,
        });

        for (let k = 0; k < 4; k += 1) {
          const nIdx = idx + (offsets[k] ?? 0);
          if (nIdx >= 0 && nIdx < pixelCount && inNextFrontier[nIdx] === 0) {
            if ((workDepth[nIdx] ?? 0) > sumDepth / sumW + 0.025) {
              inNextFrontier[nIdx] = 1;
              nextFrontier.push(nIdx);
            }
          }
        }
      }
    }

    for (let u = 0; u < updates.length; u += 1) {
      const item = updates[u];
      if (!item) continue;
      const p = item.idx * 4;
      fill[p] = item.r;
      fill[p + 1] = item.g;
      fill[p + 2] = item.b;
      fill[p + 3] = 255;
      workDepth[item.idx] = item.depth;
    }

    frontier = nextFrontier;
  }

  return fill;
}

export class BilateralOcclusionRefiner implements OcclusionRefinerPort {
  refineAndBuildOcclusionFill(
    originalRgba: Uint8ClampedArray,
    depthArtifact: DepthMapArtifact,
  ): OcclusionTexturesArtifact {
    const startMs = performance.now();
    const { width, height, depthNormalized } = depthArtifact;
    const pixelCount = width * height;

    const luma = computeLuminanceArray(originalRgba, pixelCount);
    const refinedDepthNormalized = jointBilateralRefine(depthNormalized, luma, width, height);
    const backgroundFillRgba = buildBackgroundPriorityFill(
      originalRgba,
      refinedDepthNormalized,
      width,
      height,
    );

    return {
      width,
      height,
      originalRgba,
      backgroundFillRgba,
      refinedDepthNormalized,
      refineMs: Math.round(performance.now() - startMs),
    };
  }
}
