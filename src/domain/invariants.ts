import type {
  AspectRatioPreset,
  CameraMotionSpec,
  ExportRequestDTO,
  OpticsAndGradeSpec,
  RenderDimensions,
} from './models';

export const MAX_PARALLAX_SHIFT_UV = 0.048;
export const MAX_CAMERA_OFFSET_UV = 0.042;
export const MAX_CAMERA_ROLL_RAD = 0.018;

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function hexToRgbNormalized(hex: string): readonly [number, number, number] {
  const clean = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    return [0, 0, 0];
  }
  const intVal = Number.parseInt(clean, 16);
  const r = ((intVal >> 16) & 255) / 255;
  const g = ((intVal >> 8) & 255) / 255;
  const b = (intVal & 255) / 255;
  return [r, g, b];
}

/**
 * Computes the strict minimum zoom needed so relief parallax + roll never
 * samples outside the [0, 1] UV bounds (zero black border invariant).
 */
export function computeMinimumSafeZoom(
  depthIntensity: number,
  maxOffsetX: number = MAX_CAMERA_OFFSET_UV,
  maxOffsetY: number = MAX_CAMERA_OFFSET_UV * 0.6,
  maxRollRad: number = MAX_CAMERA_ROLL_RAD,
): number {
  const safeIntensity = clamp(depthIntensity, 0, 1);
  // Accounts for camera pan + differential depth separation around focus plane + roll
  const parallaxMargin = safeIntensity * MAX_PARALLAX_SHIFT_UV;
  const rollMargin = Math.abs(Math.sin(maxRollRad)) * 0.5;
  const worstCaseShift = Math.max(Math.abs(maxOffsetX), Math.abs(maxOffsetY)) + parallaxMargin + rollMargin;
  const denominator = Math.max(0.55, 1 - 2 * worstCaseShift);
  return 1 / denominator + 0.01;
}

export function sanitizeMotionSpec(motion: CameraMotionSpec): CameraMotionSpec {
  return {
    profile: motion.profile,
    depthIntensity: clamp(motion.depthIntensity, 0, 1),
    horizontalPan: clamp(motion.horizontalPan, 0, 1),
    panDirection: motion.panDirection,
    speed: clamp(motion.speed, 0.25, 2.5),
    punchCurve: clamp(motion.punchCurve, 0, 1),
    shakeAmplitude: clamp(motion.shakeAmplitude, 0, 1),
    seamlessLoop: motion.seamlessLoop,
  };
}

export function sanitizeOpticsSpec(optics: OpticsAndGradeSpec): OpticsAndGradeSpec {
  return {
    presetId: optics.presetId,
    focusDepth: clamp(optics.focusDepth, 0, 1),
    apertureBlur: clamp(optics.apertureBlur, 0, 1),
    motionBlur: clamp(optics.motionBlur, 0, 1),
    halationBloom: clamp(optics.halationBloom, 0, 1),
    lightLeak: clamp(optics.lightLeak, 0, 1),
    flashContrast: clamp(optics.flashContrast, 0, 1),
    vignette: clamp(optics.vignette, 0, 1),
    chromaticAberration: clamp(optics.chromaticAberration, 0, 1),
    filmGrain: clamp(optics.filmGrain, 0, 1),
    shadowTintHex: /^#[0-9a-fA-F]{6}$/.test(optics.shadowTintHex) ? optics.shadowTintHex : '#0A2533',
    highlightTintHex: /^#[0-9a-fA-F]{6}$/.test(optics.highlightTintHex) ? optics.highlightTintHex : '#F7BA63',
    saturation: clamp(optics.saturation, 0, 1.5),
  };
}

export function sanitizeExportRequest(req: ExportRequestDTO): ExportRequestDTO {
  return {
    schemaVersion: '1.0.0',
    aspectRatio: req.aspectRatio,
    targetHeightPx: req.targetHeightPx,
    fps: req.fps,
    durationSec: clamp(Math.round(req.durationSec * 10) / 10, 2, 10),
    quality: req.quality,
  };
}

/**
 * Ensures H.264-compatible even dimensions across all aspect ratio presets.
 */
export function resolveExportDimensions(
  aspectRatio: AspectRatioPreset,
  targetHeightPx: number,
  sourceWidth: number,
  sourceHeight: number,
): RenderDimensions {
  const safeHeight = Math.max(360, Math.round(targetHeightPx));
  let ratio = sourceWidth > 0 && sourceHeight > 0 ? sourceWidth / sourceHeight : 16 / 9;

  switch (aspectRatio) {
    case '16:9':
      ratio = 16 / 9;
      break;
    case '9:16':
      ratio = 9 / 16;
      break;
    case '1:1':
      ratio = 1;
      break;
    case '4:5':
      ratio = 4 / 5;
      break;
    case 'original':
      break;
  }

  let width = Math.round(safeHeight * ratio);
  let height = safeHeight;

  if (aspectRatio === '9:16' || aspectRatio === '4:5') {
    const shortSide = Math.min(safeHeight, 1080);
    width = shortSide;
    height = Math.round(shortSide / ratio);
  }

  // H.264 / YUV420 requires even pixel dimensions
  width = Math.max(256, width - (width % 2));
  height = Math.max(256, height - (height % 2));

  return { width, height };
}
