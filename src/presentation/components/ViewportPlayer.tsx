import { useEffect, useMemo, useRef, useState } from 'react';
import { Crosshair, Eye, Layers, Pause, Play, Sparkles } from 'lucide-react';
import { evaluateCameraAt, sampleDepthAtViewportClick } from '../../domain/cameraKinematics';
import { resolveExportDimensions } from '../../domain/invariants';
import type {
  CameraMotionSpec,
  ExportRequestDTO,
  OcclusionTexturesArtifact,
  OpticsAndGradeSpec,
} from '../../domain/models';
import type { ParallaxRendererPort } from '../../application/ports';

type ViewMode = 'final' | 'original' | 'depth';

interface ViewportPlayerProps {
  readonly renderer: ParallaxRendererPort | null;
  readonly textures: OcclusionTexturesArtifact | null;
  readonly motion: CameraMotionSpec;
  readonly optics: OpticsAndGradeSpec;
  readonly exportConfig: ExportRequestDTO;
  readonly isAnalyzing: boolean;
  readonly analyzeStatusText: string;
  readonly exportProgress01: number | null;
  readonly onPickFocusDepth: (focusDepth: number) => void;
  readonly onLoadDemo: () => void;
  readonly onUploadFiles: (files: FileList | File[]) => void;
}

export function ViewportPlayer({
  renderer,
  textures,
  motion,
  optics,
  exportConfig,
  isAnalyzing,
  analyzeStatusText,
  exportProgress01,
  onPickFocusDepth,
  onLoadDemo,
  onUploadFiles,
}: ViewportPlayerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(true);
  const [tNorm, setTNorm] = useState(0);
  const [viewMode, setViewMode] = useState<ViewMode>('final');
  const [focusReticle, setFocusReticle] = useState<{ x: number; y: number; depth: number } | null>(
    null,
  );

  const tNormRef = useRef(0);
  tNormRef.current = tNorm;

  const previewDimensions = useMemo(
    () =>
      textures
        ? resolveExportDimensions(
            exportConfig.aspectRatio,
            Math.min(720, exportConfig.targetHeightPx),
            textures.width,
            textures.height,
          )
        : { width: 960, height: 540 },
    [textures, exportConfig.aspectRatio, exportConfig.targetHeightPx],
  );

  // Continuous 60fps deterministic loop while playing (paused during export to avoid FBO contention)
  useEffect(() => {
    if (!renderer || !textures || exportProgress01 !== null) return;
    let rafId = 0;
    let lastTs = performance.now();

    const renderCurrent = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        renderer.renderToCanvas(canvas, previewDimensions, {
          textures,
          motion,
          optics,
          tNorm: tNormRef.current,
          showDepthOnly: viewMode === 'depth',
          showOriginalOnly: viewMode === 'original',
        });
      }
    };

    renderCurrent();

    const tick = (now: number) => {
      const dtSec = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;

      if (isPlaying) {
        const nextT = (tNormRef.current + dtSec / exportConfig.durationSec) % 1;
        tNormRef.current = nextT;
        setTNorm(nextT);
      }

      renderCurrent();
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [
    renderer,
    textures,
    motion,
    optics,
    exportConfig.durationSec,
    previewDimensions,
    isPlaying,
    viewMode,
    exportProgress01,
  ]);

  const handleCanvasClick = (ev: React.MouseEvent<HTMLCanvasElement>) => {
    if (!textures || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const clickX = (ev.clientX - rect.left) / Math.max(1, rect.width);
    const clickY = (ev.clientY - rect.top) / Math.max(1, rect.height);
    const camera = evaluateCameraAt(tNormRef.current, motion);
    const depth = sampleDepthAtViewportClick(
      clickX,
      clickY,
      previewDimensions.width,
      previewDimensions.height,
      textures.refinedDepthNormalized,
      textures.width,
      textures.height,
      camera,
    );
    onPickFocusDepth(depth);
    setFocusReticle({ x: clickX * 100, y: clickY * 100, depth });
    setTimeout(() => {
      setFocusReticle(null);
    }, 1200);
  };

  return (
    <section className="studio-viewport" aria-label="Preview 2.5D">
      <div className="viewport-toolbar">
        <div className="segmented-control" role="tablist" aria-label="Modo de visualização">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'final'}
            className={viewMode === 'final' ? 'is-active' : ''}
            onClick={() => {
              setViewMode('final');
            }}
          >
            <Sparkles size={13} />
            <span>Estética 2.5D</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'original'}
            className={viewMode === 'original' ? 'is-active' : ''}
            onClick={() => {
              setViewMode('original');
            }}
          >
            <Eye size={13} />
            <span>Original</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'depth'}
            className={viewMode === 'depth' ? 'is-active' : ''}
            onClick={() => {
              setViewMode('depth');
            }}
          >
            <Layers size={13} />
            <span>Depth Map</span>
          </button>
        </div>

        {textures && (
          <span className="focus-hint">
            <Crosshair size={13} />
            Clique na foto para focar Z-Blur ({Math.round(optics.focusDepth * 100)}%)
          </span>
        )}
      </div>

      <div className="viewport-stage">
        {!textures && !isAnalyzing ? (
          <div className="empty-stage">
            <div className="empty-badge">MOTOR 2.5D • R$ 0 POR VÍDEO</div>
            <h1>Envie uma foto e gere seu clipe 2.5D</h1>
            <p>
              Estima profundidade localmente no seu navegador via WebGPU/WASM, mantém o sujeito
              original intacto e aplica a estética Flash, Teal &amp; Orange, Z-Blur, Motion Blur e
              Halation.
            </p>
            <div className="empty-cta-row">
              <label className="btn-primary">
                Escolher Foto
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  hidden
                  onChange={(ev) => {
                    if (ev.target.files && ev.target.files.length > 0) {
                      onUploadFiles(ev.target.files);
                      ev.target.value = '';
                    }
                  }}
                />
              </label>
              <button type="button" className="btn-secondary" onClick={onLoadDemo}>
                Testar com Foto Demo
              </button>
            </div>
          </div>
        ) : (
          <div
            className="canvas-frame"
            style={
              {
                '--frame-aspect': String(previewDimensions.width / Math.max(1, previewDimensions.height)),
                aspectRatio: `${previewDimensions.width} / ${previewDimensions.height}`,
              } as React.CSSProperties
            }
          >
            <canvas
              ref={canvasRef}
              width={previewDimensions.width}
              height={previewDimensions.height}
              className="preview-canvas"
              data-testid="parallax-canvas"
              onClick={handleCanvasClick}
            />

            {focusReticle && (
              <div
                className="focus-reticle"
                style={{ left: `${focusReticle.x}%`, top: `${focusReticle.y}%` }}
              >
                <span>Foco {Math.round(focusReticle.depth * 100)}%</span>
              </div>
            )}

            {(isAnalyzing || exportProgress01 !== null) && (
              <div className="stage-overlay">
                <div className="overlay-card">
                  <div className="spinner-ring" />
                  <strong>
                    {exportProgress01 !== null
                      ? `Renderizando MP4 (${Math.round(exportProgress01 * 100)}%)`
                      : analyzeStatusText || 'Analisando mapa de profundidade...'}
                  </strong>
                  {exportProgress01 !== null && (
                    <div className="progress-track">
                      <div
                        className="progress-fill"
                        style={{ width: `${Math.round(exportProgress01 * 100)}%` }}
                      />
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {textures && (
        <div className="transport-bar">
          <button
            type="button"
            className="play-btn"
            aria-label={isPlaying ? 'Pausar preview' : 'Reproduzir preview'}
            onClick={() => {
              setIsPlaying((prev) => !prev);
            }}
          >
            {isPlaying ? <Pause size={15} /> : <Play size={15} />}
          </button>

          <input
            type="range"
            min={0}
            max={1}
            step={0.002}
            value={tNorm}
            aria-label="Linha do tempo do clipe"
            className="timeline-scrubber"
            onChange={(ev) => {
              const val = Number(ev.target.value);
              setIsPlaying(false);
              setTNorm(val);
            }}
          />

          <span className="time-readout">
            {(tNorm * exportConfig.durationSec).toFixed(1)}s / {exportConfig.durationSec.toFixed(1)}
            s
          </span>
        </div>
      )}
    </section>
  );
}
