import { describe, expect, it } from 'vitest';
import { evaluateCameraAt, sampleDepthAtViewportClick } from '../../src/domain/cameraKinematics';
import { computeMinimumSafeZoom } from '../../src/domain/invariants';
import type { CameraMotionSpec } from '../../src/domain/models';

const PROFILES: CameraMotionSpec['profile'][] = [
  'supernova-drift',
  'punch-zoom',
  'snap-whip',
  'orbit-loop',
  'zoom-out-reveal',
];

describe('cameraKinematics', () => {
  it('maintains continuous loop closure when seamlessLoop is true', () => {
    for (const profile of PROFILES) {
      const spec: CameraMotionSpec = {
        profile,
        depthIntensity: 0.8,
        speed: 1.0,
        punchCurve: 0.75,
        shakeAmplitude: 0.25,
        seamlessLoop: true,
      };
      const start = evaluateCameraAt(0, spec);
      const end = evaluateCameraAt(1, spec);

      expect(Math.abs(start.offsetX - end.offsetX)).toBeLessThan(1e-5);
      expect(Math.abs(start.offsetY - end.offsetY)).toBeLessThan(1e-5);
      expect(Math.abs(start.zoom - end.zoom)).toBeLessThan(1e-5);
      expect(Math.abs(start.rollRad - end.rollRad)).toBeLessThan(1e-5);
    }
  });

  it('never drops below the safe overscan minimum zoom across t in [0, 1]', () => {
    for (const profile of PROFILES) {
      const spec: CameraMotionSpec = {
        profile,
        depthIntensity: 1.0,
        speed: 1.8,
        punchCurve: 1.0,
        shakeAmplitude: 1.0,
        seamlessLoop: false,
      };
      const minZoom = computeMinimumSafeZoom(spec.depthIntensity);

      for (let i = 0; i <= 50; i += 1) {
        const frame = evaluateCameraAt(i / 50, spec);
        expect(Number.isFinite(frame.offsetX)).toBe(true);
        expect(Number.isFinite(frame.velZoom)).toBe(true);
        expect(frame.zoom).toBeGreaterThanOrEqual(minZoom - 1e-6);
      }
    }
  });

  it('produces strong positive initial velocity on punch-zoom entrance', () => {
    const punch: CameraMotionSpec = {
      profile: 'punch-zoom',
      depthIntensity: 0.8,
      speed: 1.0,
      punchCurve: 0.9,
      shakeAmplitude: 0,
      seamlessLoop: false,
    };
    const early = evaluateCameraAt(0.03, punch);
    const late = evaluateCameraAt(0.85, punch);
    expect(early.velZoom).toBeGreaterThan(late.velZoom * 4);
  });

  it('maps center viewport click to center depth sample', () => {
    const depth = new Float32Array(100);
    depth[50 + 5] = 0.91;
    const camera = evaluateCameraAt(0, {
      profile: 'orbit-loop',
      depthIntensity: 0.5,
      speed: 1,
      punchCurve: 0,
      shakeAmplitude: 0,
      seamlessLoop: true,
    });
    const picked = sampleDepthAtViewportClick(0.5, 0.5, 100, 100, depth, 10, 10, camera);
    expect(picked).toBeCloseTo(0.91, 1);
  });
});
