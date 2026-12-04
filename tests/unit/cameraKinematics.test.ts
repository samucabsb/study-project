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
  'horizontal-glide',
];

describe('cameraKinematics', () => {
  it('maintains continuous loop closure when seamlessLoop is true', () => {
    for (const profile of PROFILES) {
      const spec: CameraMotionSpec = {
        profile,
        depthIntensity: 0.8,
        horizontalPan: 0.8,
        panDirection: 'auto',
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
        horizontalPan: 1.0,
        panDirection: 'left-to-right',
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

  it('slides cleanly from center toward right or left when directional pan is set', () => {
    const base: CameraMotionSpec = {
      profile: 'horizontal-glide',
      depthIntensity: 0.75,
      horizontalPan: 0.9,
      panDirection: 'center-to-right',
      speed: 1.0,
      punchCurve: 0,
      shakeAmplitude: 0,
      seamlessLoop: false,
    };

    const startRight = evaluateCameraAt(0, base);
    const midRight = evaluateCameraAt(0.5, base);
    const endRight = evaluateCameraAt(1, base);
    expect(startRight.offsetX).toBeCloseTo(0, 5);
    expect(midRight.offsetX).toBeGreaterThan(0.015);
    expect(endRight.offsetX).toBeGreaterThan(midRight.offsetX);

    const toLeft: CameraMotionSpec = { ...base, panDirection: 'center-to-left' };
    const startLeft = evaluateCameraAt(0, toLeft);
    const endLeft = evaluateCameraAt(1, toLeft);
    expect(startLeft.offsetX).toBeCloseTo(0, 5);
    expect(endLeft.offsetX).toBeLessThan(-0.02);
  });

  it('produces strong positive initial velocity on punch-zoom entrance', () => {
    const punch: CameraMotionSpec = {
      profile: 'punch-zoom',
      depthIntensity: 0.8,
      horizontalPan: 0.8,
      panDirection: 'center-to-right',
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
      horizontalPan: 0.5,
      panDirection: 'auto',
      speed: 1,
      punchCurve: 0,
      shakeAmplitude: 0,
      seamlessLoop: true,
    });
    const picked = sampleDepthAtViewportClick(0.5, 0.5, 100, 100, depth, 10, 10, camera);
    expect(picked).toBeCloseTo(0.91, 1);
  });
});
