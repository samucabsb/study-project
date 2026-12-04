import { describe, expect, it } from 'vitest';
import { BilateralOcclusionRefiner } from '../../src/infrastructure/depth/BilateralOcclusionRefiner';

describe('BilateralOcclusionRefiner', () => {
  it('preserves 100% of originalRgba while propagating background pixels along depth cliffs', () => {
    const width = 32;
    const height = 32;
    const rgba = new Uint8ClampedArray(width * height * 4);
    const depth = new Float32Array(width * height);

    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const idx = y * width + x;
        const p = idx * 4;
        const isForeground = x >= 10 && x <= 21 && y >= 10 && y <= 21;

        if (isForeground) {
          rgba[p] = 240;
          rgba[p + 1] = 25;
          rgba[p + 2] = 25;
          rgba[p + 3] = 255;
          depth[idx] = 0.95;
        } else {
          rgba[p] = 10;
          rgba[p + 1] = 40;
          rgba[p + 2] = 65;
          rgba[p + 3] = 255;
          depth[idx] = 0.15;
        }
      }
    }

    const originalSnapshot = new Uint8ClampedArray(rgba);
    const refiner = new BilateralOcclusionRefiner();
    const out = refiner.refineAndBuildOcclusionFill(rgba, {
      width,
      height,
      depthNormalized: depth,
      suggestedFocusDepth: 0.95,
      backend: 'synthetic',
      inferenceMs: 1,
    });

    // Original buffer must remain byte-for-byte intact
    expect(out.originalRgba).toEqual(originalSnapshot);

    // At the left foreground cliff edge (x = 10, y = 16), background-priority fill pulls blue-teal
    // background colors rather than red foreground pixels
    const cliffPixelOffset = (16 * width + 10) * 4;
    const fillR = out.backgroundFillRgba[cliffPixelOffset] ?? 255;
    const fillB = out.backgroundFillRgba[cliffPixelOffset + 2] ?? 0;
    expect(fillB).toBeGreaterThan(fillR);

    // Deep interior of the foreground stays sharp and untouched in originalRgba
    const centerOffset = (16 * width + 16) * 4;
    expect(out.originalRgba[centerOffset]).toBe(240);
  });
});
