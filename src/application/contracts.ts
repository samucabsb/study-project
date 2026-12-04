import { z } from 'zod';

export const AspectRatioSchema = z.enum(['16:9', '9:16', '1:1', '4:5', 'original']);

export const MotionPresetIdSchema = z.enum([
  'supernova-drift',
  'punch-zoom',
  'snap-whip',
  'orbit-loop',
  'zoom-out-reveal',
  'horizontal-glide',
]);

export const HorizontalPanDirectionSchema = z.enum([
  'auto',
  'center-to-right',
  'center-to-left',
  'left-to-right',
  'right-to-left',
]);

export const AestheticPresetIdSchema = z.enum([
  'supernova-split',
  'silver-strobe',
  'amber-tape',
  'crimson-impact',
  'original-pure',
]);

export const CameraMotionSchema = z.object({
  profile: MotionPresetIdSchema,
  depthIntensity: z.number().min(0).max(1),
  horizontalPan: z.number().min(0).max(1),
  panDirection: HorizontalPanDirectionSchema,
  speed: z.number().min(0.25).max(2.5),
  punchCurve: z.number().min(0).max(1),
  shakeAmplitude: z.number().min(0).max(1),
  seamlessLoop: z.boolean(),
});

export const OpticsAndGradeSchema = z.object({
  presetId: AestheticPresetIdSchema,
  focusDepth: z.number().min(0).max(1),
  apertureBlur: z.number().min(0).max(1),
  motionBlur: z.number().min(0).max(1),
  halationBloom: z.number().min(0).max(1),
  lightLeak: z.number().min(0).max(1),
  flashContrast: z.number().min(0).max(1),
  vignette: z.number().min(0).max(1),
  chromaticAberration: z.number().min(0).max(1),
  filmGrain: z.number().min(0).max(1),
  shadowTintHex: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  highlightTintHex: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  saturation: z.number().min(0).max(1.5),
});

export const ExportRequestSchema = z.object({
  schemaVersion: z.literal('1.0.0'),
  aspectRatio: AspectRatioSchema,
  targetHeightPx: z.union([z.literal(720), z.literal(1080), z.literal(1440)]),
  fps: z.union([z.literal(30), z.literal(60)]),
  durationSec: z.number().min(2).max(10),
  quality: z.enum(['high', 'very-high']),
});

export const PresetManifestSchema = z.object({
  schemaVersion: z.literal('1.0.0'),
  presets: z
    .array(
      z.object({
        id: AestheticPresetIdSchema,
        name: z.string().min(1),
        subtitle: z.string().min(1),
        motion: CameraMotionSchema,
        optics: OpticsAndGradeSchema,
      }),
    )
    .min(1),
});
