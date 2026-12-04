import { useCallback, useEffect, useRef, useState } from 'react';
import { Clapperboard, Cpu, Sparkles, X } from 'lucide-react';
import { getPresetById } from '../domain/presets';
import type {
  AestheticPresetId,
  CameraMotionSpec,
  ExportRequestDTO,
  OpticsAndGradeSpec,
  ProjectItem,
} from '../domain/models';
import { createStudioContainer, type StudioContainer } from '../infrastructure/container';
import type { PreparedScene } from '../application/useCases';
import { BatchQueueRail, type QueueItemViewModel } from './components/BatchQueueRail';
import { InspectorPanel } from './components/InspectorPanel';
import { ViewportPlayer } from './components/ViewportPlayer';
import {
  createDemoStudioSample,
  decodeImageFile,
  type DecodedImageBuffer,
} from './utils/imageLoader';

interface StoredSceneRecord {
  item: ProjectItem;
  thumbnailUrl: string;
  prepared: PreparedScene | null;
  progressText?: string;
}

interface ToastBanner {
  readonly kind: 'ok' | 'error';
  readonly message: string;
}

const DEFAULT_PRESET = getPresetById('supernova-split');

const DEFAULT_EXPORT_CONFIG: ExportRequestDTO = {
  schemaVersion: '1.0.0',
  aspectRatio: '16:9',
  targetHeightPx: 1080,
  fps: 30,
  durationSec: 4,
  quality: 'high',
};

function triggerBrowserDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 5000);
}

export function App() {
  const [container, setContainer] = useState<StudioContainer | null>(null);
  const [records, setRecords] = useState<StoredSceneRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [exportProgress01, setExportProgress01] = useState<number | null>(null);
  const [isExportingBatch, setIsExportingBatch] = useState(false);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [toast, setToast] = useState<ToastBanner | null>(null);

  const recordsRef = useRef<StoredSceneRecord[]>(records);
  recordsRef.current = records;

  useEffect(() => {
    const created = createStudioContainer();
    setContainer(created);
    return () => {
      created.renderer.dispose();
    };
  }, []);

  const selectedRecord = records.find((r) => r.item.id === selectedId) ?? records[0] ?? null;

  const enqueueDecodedBuffer = useCallback(
    async (decoded: DecodedImageBuffer) => {
      if (!container) return;
      const id = `scene-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
      const initialItem: ProjectItem = {
        id,
        fileName: decoded.fileName,
        imageWidth: decoded.width,
        imageHeight: decoded.height,
        status: 'analyzing',
        motion: { ...DEFAULT_PRESET.motion },
        optics: { ...DEFAULT_PRESET.optics },
        exportConfig: { ...DEFAULT_EXPORT_CONFIG },
      };

      setRecords((prev) => [
        ...prev,
        {
          item: initialItem,
          thumbnailUrl: decoded.thumbnailUrl,
          prepared: null,
          progressText: 'Iniciando IA local...',
        },
      ]);
      setSelectedId((prev) => prev ?? id);

      try {
        const prepared = await container.prepareScene.execute(
          decoded.rgba,
          decoded.width,
          decoded.height,
          (progress) => {
            setRecords((prev) =>
              prev.map((rec) =>
                rec.item.id === id
                  ? {
                      ...rec,
                      progressText: `${progress.progressPercent}%`,
                    }
                  : rec,
              ),
            );
          },
        );

        setRecords((prev) =>
          prev.map((rec) =>
            rec.item.id === id
              ? {
                  ...rec,
                  prepared,
                  progressText: undefined,
                  item: {
                    ...rec.item,
                    status: 'ready',
                    optics: {
                      ...rec.item.optics,
                      focusDepth: prepared.depthArtifact.suggestedFocusDepth,
                    },
                  },
                }
              : rec,
          ),
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Falha ao processar imagem.';
        setRecords((prev) =>
          prev.map((rec) =>
            rec.item.id === id
              ? {
                  ...rec,
                  item: { ...rec.item, status: 'error', errorMessage: message },
                }
              : rec,
          ),
        );
        setToast({ kind: 'error', message });
      }
    },
    [container],
  );

  const handleUploadFiles = useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files);
      for (const file of list) {
        try {
          const decoded = await decodeImageFile(file);
          void enqueueDecodedBuffer(decoded);
        } catch (err) {
          setToast({
            kind: 'error',
            message: err instanceof Error ? err.message : 'Erro ao decodificar arquivo.',
          });
        }
      }
    },
    [enqueueDecodedBuffer],
  );

  const handleLoadDemo = useCallback(() => {
    const sample = createDemoStudioSample();
    void enqueueDecodedBuffer(sample);
  }, [enqueueDecodedBuffer]);

  const updateSelectedItem = useCallback(
    (updater: (item: ProjectItem) => ProjectItem) => {
      const targetId = selectedRecord?.item.id;
      if (!targetId) return;
      setRecords((prev) =>
        prev.map((rec) => (rec.item.id === targetId ? { ...rec, item: updater(rec.item) } : rec)),
      );
    },
    [selectedRecord?.item.id],
  );

  const handleSelectPreset = useCallback(
    (presetId: AestheticPresetId) => {
      const preset = getPresetById(presetId);
      updateSelectedItem((item) => ({
        ...item,
        motion: { ...preset.motion },
        optics: {
          ...preset.optics,
          focusDepth: item.optics.focusDepth,
        },
      }));
    },
    [updateSelectedItem],
  );

  const handleChangeMotion = useCallback(
    (next: CameraMotionSpec) => {
      updateSelectedItem((item) => ({ ...item, motion: next }));
    },
    [updateSelectedItem],
  );

  const handleChangeOptics = useCallback(
    (next: OpticsAndGradeSpec) => {
      updateSelectedItem((item) => ({ ...item, optics: next }));
    },
    [updateSelectedItem],
  );

  const handleChangeExport = useCallback(
    (next: ExportRequestDTO) => {
      updateSelectedItem((item) => ({ ...item, exportConfig: next }));
    },
    [updateSelectedItem],
  );

  const handleApplyPresetToAll = useCallback(() => {
    if (!selectedRecord) return;
    const { motion, optics, exportConfig } = selectedRecord.item;
    setRecords((prev) =>
      prev.map((rec) => ({
        ...rec,
        item: {
          ...rec.item,
          motion: { ...motion },
          optics: { ...optics, focusDepth: rec.item.optics.focusDepth },
          exportConfig: { ...exportConfig },
        },
      })),
    );
    setToast({ kind: 'ok', message: 'Estética e câmera aplicadas a todas as fotos da fila.' });
  }, [selectedRecord]);

  const handleExportMp4 = useCallback(async () => {
    if (!container || !selectedRecord?.prepared) return;
    const targetId = selectedRecord.item.id;
    setExportProgress01(0);

    try {
      const result = await container.exportClip.execute(
        selectedRecord.prepared.textures,
        selectedRecord.item.motion,
        selectedRecord.item.optics,
        selectedRecord.item.exportConfig,
        (progress01) => {
          setExportProgress01(progress01);
        },
      );

      const cleanBase = selectedRecord.item.fileName.replace(/\.[^/.]+$/, '');
      const outName = `${cleanBase}-${selectedRecord.item.optics.presetId}.${result.fileExtension}`;
      triggerBrowserDownload(result.blob, outName);

      const mb = (result.blob.size / (1024 * 1024)).toFixed(2);
      setToast({
        kind: 'ok',
        message: `Vídeo pronto: ${outName} (${mb} MB, ${result.width}×${result.height}, ${(result.durationMs / 1000).toFixed(1)}s via ${result.encoderUsed})`,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erro ao exportar vídeo.';
      setToast({ kind: 'error', message });
    } finally {
      setExportProgress01(null);
      setRecords((prev) =>
        prev.map((rec) =>
          rec.item.id === targetId && rec.item.status === 'exporting'
            ? { ...rec, item: { ...rec.item, status: 'ready' } }
            : rec,
        ),
      );
    }
  }, [container, selectedRecord]);

  const handleExportBatchZip = useCallback(async () => {
    if (!container) return;
    const batchInputs = recordsRef.current.flatMap((r) =>
      r.item.status === 'ready' && r.prepared
        ? [
            {
              id: r.item.id,
              baseFileName: r.item.fileName,
              textures: r.prepared.textures,
              motion: r.item.motion,
              optics: r.item.optics,
              exportRequest: r.item.exportConfig,
            },
          ]
        : [],
    );
    if (batchInputs.length === 0) return;

    setIsExportingBatch(true);
    setExportProgress01(0);
    try {
      const { zipBlob, results } = await container.exportBatch.execute(
        batchInputs,
        (index, total, itemProgress) => {
          setExportProgress01((index + itemProgress) / Math.max(1, total));
        },
      );

      triggerBrowserDownload(zipBlob, `parallax-lote-${results.length}-clipes.zip`);
      setToast({
        kind: 'ok',
        message: `Lote exportado com ${results.length} vídeos (.zip pronto para edição)!`,
      });
    } catch (err) {
      setToast({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Falha na exportação em lote.',
      });
    } finally {
      setIsExportingBatch(false);
      setExportProgress01(null);
    }
  }, [container]);

  const queueViewModels: QueueItemViewModel[] = records.map((r) => ({
    item: r.item,
    thumbnailUrl: r.thumbnailUrl,
    backendLabel: r.prepared?.depthArtifact.backend.toUpperCase(),
    progressText: r.progressText,
  }));

  const activeMotion = selectedRecord?.item.motion ?? DEFAULT_PRESET.motion;
  const activeOptics = selectedRecord?.item.optics ?? DEFAULT_PRESET.optics;
  const activeExport = selectedRecord?.item.exportConfig ?? DEFAULT_EXPORT_CONFIG;

  return (
    <div
      className={`studio-shell ${isDraggingOver ? 'is-drag-over' : ''}`}
      onDragOver={(ev) => {
        ev.preventDefault();
        setIsDraggingOver(true);
      }}
      onDragLeave={() => {
        setIsDraggingOver(false);
      }}
      onDrop={(ev) => {
        ev.preventDefault();
        setIsDraggingOver(false);
        if (ev.dataTransfer.files.length > 0) {
          void handleUploadFiles(ev.dataTransfer.files);
        }
      }}
    >
      <header className="studio-topbar">
        <div className="brand-cluster">
          <div className="brand-icon">
            <Clapperboard size={17} />
          </div>
          <div className="brand-text">
            <strong>PARALLAX STUDIO</strong>
            <span>2.5D Depth Engine • Estética Flash &amp; Split-Tone</span>
          </div>
        </div>

        <div className="topbar-right">
          <div className="cost-pill" title="Processamento local no navegador">
            <Cpu size={13} />
            <span>
              {selectedRecord?.prepared
                ? `Local ${selectedRecord.prepared.depthArtifact.backend.toUpperCase()} • ${selectedRecord.prepared.depthArtifact.inferenceMs}ms • R$ 0`
                : 'R$ 0 / vídeo • 100% no navegador'}
            </span>
          </div>
          <button
            type="button"
            className="btn-secondary small"
            data-testid="load-demo-btn"
            onClick={handleLoadDemo}
          >
            <Sparkles size={13} />
            <span>Foto Demo</span>
          </button>
        </div>
      </header>

      {toast && (
        <div className={`toast-bar is-${toast.kind}`} role="status">
          <span>{toast.message}</span>
          <button
            type="button"
            className="icon-ghost"
            aria-label="Fechar aviso"
            onClick={() => {
              setToast(null);
            }}
          >
            <X size={14} />
          </button>
        </div>
      )}

      <main className="studio-workspace">
        <BatchQueueRail
          items={queueViewModels}
          selectedId={selectedRecord?.item.id ?? null}
          isExportingBatch={isExportingBatch}
          onSelect={setSelectedId}
          onRemove={(id) => {
            setRecords((prev) => prev.filter((r) => r.item.id !== id));
            if (selectedId === id) {
              setSelectedId(null);
            }
          }}
          onUploadFiles={(files) => {
            void handleUploadFiles(files);
          }}
          onApplyPresetToAll={handleApplyPresetToAll}
          onExportBatchZip={() => {
            void handleExportBatchZip();
          }}
        />

        <ViewportPlayer
          renderer={container?.renderer ?? null}
          textures={selectedRecord?.prepared?.textures ?? null}
          motion={activeMotion}
          optics={activeOptics}
          exportConfig={activeExport}
          isAnalyzing={selectedRecord?.item.status === 'analyzing'}
          analyzeStatusText={selectedRecord?.progressText ?? ''}
          exportProgress01={exportProgress01}
          onPickFocusDepth={(depth) => {
            handleChangeOptics({ ...activeOptics, focusDepth: depth });
          }}
          onLoadDemo={handleLoadDemo}
          onUploadFiles={(files) => {
            void handleUploadFiles(files);
          }}
        />

        <InspectorPanel
          hasScene={Boolean(selectedRecord?.prepared)}
          isExporting={exportProgress01 !== null}
          motion={activeMotion}
          optics={activeOptics}
          exportConfig={activeExport}
          onSelectPreset={handleSelectPreset}
          onChangeMotion={handleChangeMotion}
          onChangeOptics={handleChangeOptics}
          onChangeExport={handleChangeExport}
          onExportMp4={() => {
            void handleExportMp4();
          }}
        />
      </main>
    </div>
  );
}
