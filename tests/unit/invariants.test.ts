import { describe, expect, it } from 'vitest';
import presetsJson from '../../contracts/presets.v1.json';
import { ExportRequestSchema, PresetManifestSchema } from '../../src/application/contracts';
import {
  computeMinimumSafeZoom,
  resolveExportDimensions,
  sanitizeExportRequest,
  sanitizeMotionSpec,
  sanitizeOpticsSpec,
} from '../../src/domain/invariants';

describe('contracts and domain invariants', () => {
  it('validates canonical presets.v1.json against PresetManifestSchema', () => {
    const parsed = PresetManifestSchema.parse(presetsJson);
    expect(parsed.presets.length).toBe(5);
    expect(parsed.presets[0]?.id).toBe('supernova-split');
  });

  it('guarantees even pixel dimensions for H.264 video across all aspect ratios', () => {
    const ratios = ['16:9', '9:16', '1:1', '4:5', 'original'] as const;
    for (const ratio of ratios) {
      const dims = resolveExportDimensions(ratio, 1080, 1501, 999);
      expect(dims.width % 2).toBe(0);
      expect(dims.height % 2).toBe(0);
      expect(dims.width).toBeGreaterThanOrEqual(256);
      expect(dims.height).toBeGreaterThanOrEqual(256);
    }
  });

  it('clamps out-of-range inputs and keeps safe overscan zoom strictly >= 1.0', () => {
    expect(computeMinimumSafeZoom(0)).toBeGreaterThan(1.0);
    expect(computeMinimumSafeZoom(1)).toBeGreaterThan(computeMinimumSafeZoom(0.2));

    const motion = sanitizeMotionSpec({
      profile: 'punch-zoom',
      depthIntensity: 99,
      horizontalPan: -2,
      panDirection: 'center-to-right',
      speed: -5,
      punchCurve: Number.NaN,
      shakeAmplitude: 2,
      seamlessLoop: true,
    });
    expect(motion.depthIntensity).toBe(1);
    expect(motion.horizontalPan).toBe(0);
    expect(motion.speed).toBe(0.25);
    expect(motion.punchCurve).toBe(0);
    expect(motion.shakeAmplitude).toBe(1);

    const optics = sanitizeOpticsSpec({
      presetId: 'supernova-split',
      focusDepth: 2,
      apertureBlur: -1,
      motionBlur: 0.5,
      halationBloom: 0.5,
      lightLeak: 0.5,
      flashContrast: 0.5,
      vignette: 0.5,
      chromaticAberration: 0.5,
      filmGrain: 0.5,
      shadowTintHex: 'invalid',
      highlightTintHex: '#F7BA63',
      saturation: 5,
    });
    expect(optics.focusDepth).toBe(1);
    expect(optics.apertureBlur).toBe(0);
    expect(optics.shadowTintHex).toBe('#0A2533');
    expect(optics.saturation).toBe(1.5);

    const exportReq = ExportRequestSchema.parse(
      sanitizeExportRequest({
        schemaVersion: '1.0.0',
        aspectRatio: '9:16',
        targetHeightPx: 1080,
        fps: 30,
        durationSec: 40,
        quality: 'high',
      }),
    );
    expect(exportReq.durationSec).toBe(10);
  });
});
