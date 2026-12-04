import {
  MAX_CAMERA_OFFSET_UV,
  MAX_CAMERA_ROLL_RAD,
  clamp,
  computeMinimumSafeZoom,
  sanitizeMotionSpec,
} from './invariants';
import type { CameraFrameState, CameraMotionSpec } from './models';

const TAU = Math.PI * 2;

function evaluateDirectionalOffset(
  u: number,
  motion: CameraMotionSpec,
  autoOffsetX: number,
): number {
  const amp = MAX_CAMERA_OFFSET_UV * motion.horizontalPan;
  if (amp <= 0) return 0;

  switch (motion.panDirection) {
    case 'center-to-right': {
      if (motion.seamlessLoop) {
        return (0.5 - 0.5 * Math.cos(u * TAU)) * amp;
      }
      const ease = 1 - Math.pow(1 - u, 2.2);
      return ease * amp;
    }

    case 'center-to-left': {
      if (motion.seamlessLoop) {
        return -(0.5 - 0.5 * Math.cos(u * TAU)) * amp;
      }
      const ease = 1 - Math.pow(1 - u, 2.2);
      return -ease * amp;
    }

    case 'left-to-right': {
      if (motion.seamlessLoop) {
        return -Math.cos(u * TAU) * amp;
      }
      const smooth = u * u * (3 - 2 * u);
      return (-1 + 2 * smooth) * amp;
    }

    case 'right-to-left': {
      if (motion.seamlessLoop) {
        return Math.cos(u * TAU) * amp;
      }
      const smooth = u * u * (3 - 2 * u);
      return (1 - 2 * smooth) * amp;
    }

    case 'auto':
      return autoOffsetX * motion.horizontalPan;
  }
}

function evaluateRawPosition(
  u: number,
  motion: CameraMotionSpec,
): { offsetX: number; offsetY: number; zoom: number; rollRad: number } {
  const depthScale = 0.28 + 0.72 * motion.depthIntensity;
  const minZoom = computeMinimumSafeZoom(
    motion.depthIntensity,
    MAX_CAMERA_OFFSET_UV * Math.max(0.35, motion.horizontalPan),
  );

  const cycles = motion.seamlessLoop ? Math.max(1, Math.round(motion.speed)) : motion.speed;
  const phase = u * TAU * cycles;

  let autoOffsetX = 0;
  let offsetY = 0;
  let zoom = minZoom;
  let rollRad = 0;

  switch (motion.profile) {
    case 'horizontal-glide': {
      autoOffsetX = Math.sin(phase) * MAX_CAMERA_OFFSET_UV;
      offsetY = Math.sin(phase * 0.5) * MAX_CAMERA_OFFSET_UV * 0.16 * depthScale;
      zoom = minZoom + (0.5 - 0.5 * Math.cos(phase)) * 0.025 * depthScale;
      rollRad = Math.sin(phase) * MAX_CAMERA_ROLL_RAD * 0.25 * depthScale;
      break;
    }

    case 'orbit-loop': {
      autoOffsetX = Math.sin(phase) * MAX_CAMERA_OFFSET_UV;
      offsetY = (Math.cos(phase) - 1) * 0.5 * MAX_CAMERA_OFFSET_UV * 0.45 * depthScale;
      zoom = minZoom + (0.5 - 0.5 * Math.cos(phase)) * 0.035 * depthScale;
      rollRad = Math.sin(phase) * MAX_CAMERA_ROLL_RAD * 0.45 * depthScale;
      break;
    }

    case 'supernova-drift': {
      autoOffsetX = Math.sin(phase) * MAX_CAMERA_OFFSET_UV;
      offsetY = Math.sin(phase * 2) * MAX_CAMERA_OFFSET_UV * 0.35 * depthScale;
      const breath = 0.5 - 0.5 * Math.cos(phase);
      zoom = minZoom + breath * (0.04 + 0.05 * motion.punchCurve) * depthScale;
      rollRad = Math.sin(phase + 0.7) * MAX_CAMERA_ROLL_RAD * 0.5 * depthScale;
      break;
    }

    case 'punch-zoom': {
      const punchStrength = 0.055 + 0.13 * motion.punchCurve;
      if (motion.seamlessLoop) {
        const envelope = Math.sin(u * Math.PI);
        const fastRise = 1 - Math.exp(-8.5 * Math.min(u, 1 - u));
        zoom = minZoom + punchStrength * envelope * fastRise * depthScale;
        autoOffsetX = Math.sin(phase) * MAX_CAMERA_OFFSET_UV * 0.9;
        offsetY = Math.sin(phase * 2) * MAX_CAMERA_OFFSET_UV * 0.25 * depthScale;
      } else {
        const impact = 1 - Math.exp(-9.0 * u * Math.max(0.7, motion.speed));
        const creep = u * 0.03;
        zoom = minZoom + (impact * punchStrength + creep) * depthScale;
        autoOffsetX = Math.sin(phase * 0.75) * MAX_CAMERA_OFFSET_UV;
        offsetY = Math.sin(phase * 1.1 + 0.4) * MAX_CAMERA_OFFSET_UV * 0.28 * depthScale;
      }
      rollRad = Math.sin(phase * 0.8) * MAX_CAMERA_ROLL_RAD * 0.35 * depthScale;
      break;
    }

    case 'snap-whip': {
      const whip = Math.tanh(Math.sin(phase) * (1.8 + 1.5 * motion.punchCurve));
      autoOffsetX = whip * MAX_CAMERA_OFFSET_UV;
      offsetY = Math.sin(phase * 2) * MAX_CAMERA_OFFSET_UV * 0.3 * depthScale;
      const pulse = Math.pow(0.5 + 0.5 * Math.cos(phase * 2), 2);
      zoom = minZoom + pulse * (0.04 + 0.065 * motion.punchCurve) * depthScale;
      rollRad = whip * MAX_CAMERA_ROLL_RAD * 0.65 * depthScale;
      break;
    }

    case 'zoom-out-reveal': {
      const revealSpan = (0.08 + 0.10 * motion.punchCurve) * depthScale;
      if (motion.seamlessLoop) {
        const wave = 0.5 + 0.5 * Math.cos(u * TAU);
        zoom = minZoom + wave * revealSpan;
      } else {
        const easeOut = 1 - Math.pow(1 - u, 3);
        zoom = minZoom + (1 - easeOut) * revealSpan;
      }
      autoOffsetX = Math.sin(phase * 0.6) * MAX_CAMERA_OFFSET_UV * 0.85;
      offsetY = Math.cos(phase * 0.6) * MAX_CAMERA_OFFSET_UV * 0.25 * depthScale;
      rollRad = Math.sin(phase * 0.5) * MAX_CAMERA_ROLL_RAD * 0.35 * depthScale;
      break;
    }
  }

  let offsetX = evaluateDirectionalOffset(u, motion, autoOffsetX);

  // Deterministic multi-harmonic micro-shake (closed periodicity for loops)
  if (motion.shakeAmplitude > 0) {
    const shakeCycles = motion.seamlessLoop ? Math.max(3, Math.round(motion.speed * 5)) : 5.3 * motion.speed;
    const shakeAngle = u * TAU * shakeCycles;
    const shakeScale = motion.shakeAmplitude * 0.004;
    offsetX += (Math.sin(shakeAngle) * 0.65 + Math.sin(shakeAngle * 2 + 1.1) * 0.35) * shakeScale;
    offsetY += (Math.cos(shakeAngle + 0.5) * 0.6 + Math.cos(shakeAngle * 3) * 0.4) * shakeScale;
    rollRad += Math.sin(shakeAngle * 2) * motion.shakeAmplitude * 0.0022;
  }

  return {
    offsetX: clamp(offsetX, -MAX_CAMERA_OFFSET_UV * 1.15, MAX_CAMERA_OFFSET_UV * 1.15),
    offsetY: clamp(offsetY, -MAX_CAMERA_OFFSET_UV * 0.7, MAX_CAMERA_OFFSET_UV * 0.7),
    zoom: Math.max(minZoom, zoom),
    rollRad: clamp(rollRad, -MAX_CAMERA_ROLL_RAD, MAX_CAMERA_ROLL_RAD),
  };
}

/**
 * Evaluates deterministic camera pose and finite-difference instantaneous velocity
 * at normalized clip progress tNorm in [0, 1].
 */
export function evaluateCameraAt(tNorm: number, rawMotion: CameraMotionSpec): CameraFrameState {
  const motion = sanitizeMotionSpec(rawMotion);
  const u = motion.seamlessLoop ? ((tNorm % 1) + 1) % 1 : clamp(tNorm, 0, 1);

  const curr = evaluateRawPosition(u, motion);

  const dt = 0.004;
  const uPrev = motion.seamlessLoop ? (u - dt + 1) % 1 : Math.max(0, u - dt);
  const uNext = motion.seamlessLoop ? (u + dt) % 1 : Math.min(1, u + dt);
  const span = motion.seamlessLoop ? 2 * dt : Math.max(1e-5, uNext - uPrev);

  const prev = evaluateRawPosition(uPrev, motion);
  const next = evaluateRawPosition(uNext, motion);

  return {
    offsetX: curr.offsetX,
    offsetY: curr.offsetY,
    zoom: curr.zoom,
    rollRad: curr.rollRad,
    velX: (next.offsetX - prev.offsetX) / span,
    velY: (next.offsetY - prev.offsetY) / span,
    velZoom: (next.zoom - prev.zoom) / span,
  };
}

/**
 * Maps a top-left normalized viewport click (clickX, clickY in [0..1])
 * into the depth buffer respecting aspect-cover scaling, roll, pan, and zoom.
 */
export function sampleDepthAtViewportClick(
  clickX: number,
  clickY: number,
  canvasWidth: number,
  canvasHeight: number,
  depthNormalized: Float32Array,
  imageWidth: number,
  imageHeight: number,
  camera: CameraFrameState,
): number {
  const screenU = clamp(clickX, 0, 1);
  const screenV = 1 - clamp(clickY, 0, 1);
  let px = screenU - 0.5;
  let py = screenV - 0.5;

  const canvasAspect = canvasWidth / Math.max(1, canvasHeight);
  const imageAspect = imageWidth / Math.max(1, imageHeight);
  if (canvasAspect > imageAspect) {
    py *= imageAspect / canvasAspect;
  } else {
    px *= canvasAspect / imageAspect;
  }

  const c = Math.cos(camera.rollRad);
  const s = Math.sin(camera.rollRad);
  const rx = (c * px - s * py) / Math.max(1, camera.zoom) + 0.5 - camera.offsetX;
  const ry = (s * px + c * py) / Math.max(1, camera.zoom) + 0.5 + camera.offsetY;

  const imgX = Math.round(clamp(rx, 0, 1) * (imageWidth - 1));
  const imgY = Math.round((1 - clamp(ry, 0, 1)) * (imageHeight - 1));
  return clamp(depthNormalized[imgY * imageWidth + imgX] ?? 0.65, 0, 1);
}
