import { useState } from 'react';
import { Download, Film, Sliders, Sparkles } from 'lucide-react';
import type {
  AestheticPresetId,
  AspectRatioPreset,
  CameraMotionSpec,
  ExportRequestDTO,
  HorizontalPanDirection,
  MotionPresetId,
  OpticsAndGradeSpec,
} from '../../domain/models';
import { AESTHETIC_PRESETS } from '../../domain/presets';

interface InspectorPanelProps {
  readonly hasScene: boolean;
  readonly isExporting: boolean;
  readonly motion: CameraMotionSpec;
  readonly optics: OpticsAndGradeSpec;
  readonly exportConfig: ExportRequestDTO;
  readonly onSelectPreset: (presetId: AestheticPresetId) => void;
  readonly onChangeMotion: (next: CameraMotionSpec) => void;
  readonly onChangeOptics: (next: OpticsAndGradeSpec) => void;
  readonly onChangeExport: (next: ExportRequestDTO) => void;
  readonly onExportMp4: () => void;
}

const MOTION_OPTIONS: ReadonlyArray<{ id: MotionPresetId; label: string }> = [
  { id: 'punch-zoom', label: 'Punch Zoom + Pan (Clipe)' },
  { id: 'horizontal-glide', label: 'Pan Horizontal 2.5D' },
  { id: 'supernova-drift', label: 'Supernova Drift 2.5D' },
  { id: 'snap-whip', label: 'Snap Whip (Impacto)' },
  { id: 'orbit-loop', label: 'Órbita 3D Loop' },
  { id: 'zoom-out-reveal', label: 'Zoom Out Reveal' },
];

const PAN_DIRECTION_OPTIONS: ReadonlyArray<{ id: HorizontalPanDirection; label: string }> = [
  { id: 'center-to-right', label: 'Centro → Direita' },
  { id: 'center-to-left', label: 'Centro → Esquerda' },
  { id: 'left-to-right', label: 'Esquerda → Direita' },
  { id: 'right-to-left', label: 'Direita → Esquerda' },
  { id: 'auto', label: 'Vaivém Automático' },
];

const ASPECT_OPTIONS: ReadonlyArray<{ id: AspectRatioPreset; label: string }> = [
  { id: '16:9', label: '16:9' },
  { id: '9:16', label: '9:16' },
  { id: '1:1', label: '1:1' },
  { id: '4:5', label: '4:5' },
  { id: 'original', label: 'Original' },
];

interface SliderRowProps {
  readonly label: string;
  readonly value: number;
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  readonly display?: string;
  readonly onChange: (val: number) => void;
}

function SliderRow({
  label,
  value,
  min = 0,
  max = 1,
  step = 0.01,
  display,
  onChange,
}: SliderRowProps) {
  return (
    <label className="slider-row">
      <div className="slider-head">
        <span>{label}</span>
        <span className="slider-val">{display ?? `${Math.round(value * 100)}%`}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(ev) => {
          onChange(Number(ev.target.value));
        }}
      />
    </label>
  );
}

export function InspectorPanel({
  hasScene,
  isExporting,
  motion,
  optics,
  exportConfig,
  onSelectPreset,
  onChangeMotion,
  onChangeOptics,
  onChangeExport,
  onExportMp4,
}: InspectorPanelProps) {
  const [activeTab, setActiveTab] = useState<'camera' | 'optics'>('camera');

  return (
    <aside className="studio-inspector" aria-label="Controles de estética e exportação">
      <div className="inspector-scroll">
        <section className="inspector-block">
          <div className="section-eyebrow">PRESETS SUPERNOVA</div>
          <div className="preset-grid">
            {AESTHETIC_PRESETS.map((preset) => {
              const active = optics.presetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  data-testid={`preset-${preset.id}`}
                  className={`preset-card ${active ? 'is-active' : ''}`}
                  onClick={() => {
                    onSelectPreset(preset.id);
                  }}
                >
                  <span
                    className="preset-swatch"
                    style={{
                      background: `linear-gradient(135deg, ${preset.optics.shadowTintHex}, ${preset.optics.highlightTintHex})`,
                    }}
                  />
                  <div className="preset-copy">
                    <strong>{preset.name}</strong>
                    <span>{preset.subtitle}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        <section className="inspector-block">
          <div className="tabs-header">
            <button
              type="button"
              className={activeTab === 'camera' ? 'is-active' : ''}
              onClick={() => {
                setActiveTab('camera');
              }}
            >
              <Film size={13} />
              <span>Câmera 2.5D</span>
            </button>
            <button
              type="button"
              className={activeTab === 'optics' ? 'is-active' : ''}
              onClick={() => {
                setActiveTab('optics');
              }}
            >
              <Sliders size={13} />
              <span>Óptica &amp; Cor</span>
            </button>
          </div>

          {activeTab === 'camera' ? (
            <div className="controls-stack">
              <label className="select-row">
                <span>Movimento</span>
                <select
                  value={motion.profile}
                  onChange={(ev) => {
                    onChangeMotion({
                      ...motion,
                      profile: ev.target.value as MotionPresetId,
                    });
                  }}
                >
                  {MOTION_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="select-row">
                <span>Direção Horizontal</span>
                <select
                  value={motion.panDirection}
                  onChange={(ev) => {
                    onChangeMotion({
                      ...motion,
                      panDirection: ev.target.value as HorizontalPanDirection,
                    });
                  }}
                >
                  {PAN_DIRECTION_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <SliderRow
                label="Movimento Horizontal"
                value={motion.horizontalPan}
                onChange={(v) => {
                  onChangeMotion({ ...motion, horizontalPan: v });
                }}
              />
              <SliderRow
                label="Profundidade 2.5D"
                value={motion.depthIntensity}
                onChange={(v) => {
                  onChangeMotion({ ...motion, depthIntensity: v });
                }}
              />
              <SliderRow
                label="Velocidade"
                value={motion.speed}
                min={0.25}
                max={2.5}
                step={0.05}
                display={`${motion.speed.toFixed(2)}×`}
                onChange={(v) => {
                  onChangeMotion({ ...motion, speed: v });
                }}
              />
              <SliderRow
                label="Curva de Impacto"
                value={motion.punchCurve}
                onChange={(v) => {
                  onChangeMotion({ ...motion, punchCurve: v });
                }}
              />
              <SliderRow
                label="Shake Orgânico"
                value={motion.shakeAmplitude}
                onChange={(v) => {
                  onChangeMotion({ ...motion, shakeAmplitude: v });
                }}
              />

              <label className="toggle-row">
                <span>Loop Perfeito (início = fim)</span>
                <input
                  type="checkbox"
                  checked={motion.seamlessLoop}
                  onChange={(ev) => {
                    onChangeMotion({ ...motion, seamlessLoop: ev.target.checked });
                  }}
                />
              </label>
            </div>
          ) : (
            <div className="controls-stack">
              <SliderRow
                label="Plano de Foco (Z-Blur)"
                value={optics.focusDepth}
                onChange={(v) => {
                  onChangeOptics({ ...optics, focusDepth: v });
                }}
              />
              <SliderRow
                label="Desfoque de Profundidade"
                value={optics.apertureBlur}
                onChange={(v) => {
                  onChangeOptics({ ...optics, apertureBlur: v });
                }}
              />
              <SliderRow
                label="Motion Blur"
                value={optics.motionBlur}
                onChange={(v) => {
                  onChangeOptics({ ...optics, motionBlur: v });
                }}
              />
              <SliderRow
                label="Halation / Bloom"
                value={optics.halationBloom}
                onChange={(v) => {
                  onChangeOptics({ ...optics, halationBloom: v });
                }}
              />
              <SliderRow
                label="Light Leaks"
                value={optics.lightLeak}
                onChange={(v) => {
                  onChangeOptics({ ...optics, lightLeak: v });
                }}
              />
              <SliderRow
                label="Contraste Flash"
                value={optics.flashContrast}
                onChange={(v) => {
                  onChangeOptics({ ...optics, flashContrast: v });
                }}
              />
              <SliderRow
                label="Vinheta"
                value={optics.vignette}
                onChange={(v) => {
                  onChangeOptics({ ...optics, vignette: v });
                }}
              />
              <SliderRow
                label="Aberração Cromática"
                value={optics.chromaticAberration}
                onChange={(v) => {
                  onChangeOptics({ ...optics, chromaticAberration: v });
                }}
              />
              <SliderRow
                label="Grão 35mm"
                value={optics.filmGrain}
                onChange={(v) => {
                  onChangeOptics({ ...optics, filmGrain: v });
                }}
              />
              <SliderRow
                label="Saturação"
                value={optics.saturation}
                min={0}
                max={1.5}
                display={`${Math.round(optics.saturation * 100)}%`}
                onChange={(v) => {
                  onChangeOptics({ ...optics, saturation: v });
                }}
              />

              <div className="color-pickers">
                <label>
                  <span>Sombras</span>
                  <input
                    type="color"
                    value={optics.shadowTintHex}
                    onChange={(ev) => {
                      onChangeOptics({ ...optics, shadowTintHex: ev.target.value });
                    }}
                  />
                </label>
                <label>
                  <span>Altas Luzes</span>
                  <input
                    type="color"
                    value={optics.highlightTintHex}
                    onChange={(ev) => {
                      onChangeOptics({ ...optics, highlightTintHex: ev.target.value });
                    }}
                  />
                </label>
              </div>
            </div>
          )}
        </section>

        <section className="inspector-block">
          <div className="section-eyebrow">EXPORTAÇÃO MP4</div>

          <div className="aspect-pills">
            {ASPECT_OPTIONS.map((ar) => (
              <button
                key={ar.id}
                type="button"
                className={exportConfig.aspectRatio === ar.id ? 'is-active' : ''}
                onClick={() => {
                  onChangeExport({ ...exportConfig, aspectRatio: ar.id });
                }}
              >
                {ar.label}
              </button>
            ))}
          </div>

          <div className="export-grid">
            <label className="select-row compact">
              <span>Resolução</span>
              <select
                value={exportConfig.targetHeightPx}
                onChange={(ev) => {
                  onChangeExport({
                    ...exportConfig,
                    targetHeightPx: Number(ev.target.value) as 720 | 1080 | 1440,
                  });
                }}
              >
                <option value={720}>720p Rápido</option>
                <option value={1080}>1080p Full HD</option>
                <option value={1440}>1440p QHD</option>
              </select>
            </label>

            <label className="select-row compact">
              <span>FPS</span>
              <select
                value={exportConfig.fps}
                onChange={(ev) => {
                  onChangeExport({ ...exportConfig, fps: Number(ev.target.value) as 30 | 60 });
                }}
              >
                <option value={30}>30 fps</option>
                <option value={60}>60 fps</option>
              </select>
            </label>
          </div>

          <SliderRow
            label="Duração do clipe"
            value={exportConfig.durationSec}
            min={2}
            max={10}
            step={0.5}
            display={`${exportConfig.durationSec.toFixed(1)}s`}
            onChange={(v) => {
              onChangeExport({ ...exportConfig, durationSec: v });
            }}
          />
        </section>
      </div>

      <div className="inspector-footer">
        <button
          type="button"
          className="btn-export"
          data-testid="export-mp4-btn"
          disabled={!hasScene || isExporting}
          onClick={onExportMp4}
        >
          {isExporting ? <Sparkles size={16} className="spin" /> : <Download size={16} />}
          <span>{isExporting ? 'Exportando...' : 'Exportar MP4'}</span>
        </button>
      </div>
    </aside>
  );
}
