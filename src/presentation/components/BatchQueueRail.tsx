import { Archive, CheckCircle2, ImagePlus, Loader2, Trash2, AlertTriangle } from 'lucide-react';
import type { ProjectItem } from '../../domain/models';

export interface QueueItemViewModel {
  readonly item: ProjectItem;
  readonly thumbnailUrl: string;
  readonly backendLabel?: string;
  readonly progressText?: string;
}

interface BatchQueueRailProps {
  readonly items: readonly QueueItemViewModel[];
  readonly selectedId: string | null;
  readonly isExportingBatch: boolean;
  readonly onSelect: (id: string) => void;
  readonly onRemove: (id: string) => void;
  readonly onUploadFiles: (files: FileList | File[]) => void;
  readonly onApplyPresetToAll: () => void;
  readonly onExportBatchZip: () => void;
}

export function BatchQueueRail({
  items,
  selectedId,
  isExportingBatch,
  onSelect,
  onRemove,
  onUploadFiles,
  onApplyPresetToAll,
  onExportBatchZip,
}: BatchQueueRailProps) {
  const readyCount = items.filter((entry) => entry.item.status === 'ready').length;

  return (
    <aside className="studio-rail" aria-label="Fila de imagens">
      <div className="rail-header">
        <span className="section-eyebrow">IMAGENS ({items.length})</span>
        <label className="upload-chip" title="Adicionar uma ou várias fotos">
          <ImagePlus size={14} />
          <span>Adicionar</span>
          <input
            type="file"
            accept="image/*"
            multiple
            hidden
            data-testid="file-upload-input"
            onChange={(ev) => {
              if (ev.target.files && ev.target.files.length > 0) {
                onUploadFiles(ev.target.files);
                ev.target.value = '';
              }
            }}
          />
        </label>
      </div>

      {items.length === 0 ? (
        <label className="drop-empty">
          <ImagePlus size={26} />
          <strong>Arraste suas fotos aqui</strong>
          <span>JPG, PNG ou WEBP — 1 foto ou várias</span>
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
      ) : (
        <ul className="queue-list">
          {items.map(({ item, thumbnailUrl, backendLabel, progressText }) => {
            const isSelected = item.id === selectedId;
            return (
              <li
                key={item.id}
                className={`queue-card ${isSelected ? 'is-selected' : ''}`}
                onClick={() => {
                  onSelect(item.id);
                }}
              >
                <img src={thumbnailUrl} alt={item.fileName} className="queue-thumb" />
                <div className="queue-meta">
                  <span className="queue-name" title={item.fileName}>
                    {item.fileName}
                  </span>
                  <div className="queue-status">
                    {item.status === 'analyzing' || item.status === 'exporting' ? (
                      <>
                        <Loader2 size={12} className="spin" />
                        <span>{progressText ?? 'Processando...'}</span>
                      </>
                    ) : item.status === 'error' ? (
                      <>
                        <AlertTriangle size={12} className="text-danger" />
                        <span className="text-danger">Erro</span>
                      </>
                    ) : item.status === 'ready' ? (
                      <>
                        <CheckCircle2 size={12} className="text-ok" />
                        <span>
                          {item.imageWidth}×{item.imageHeight}
                          {backendLabel ? ` • ${backendLabel}` : ''}
                        </span>
                      </>
                    ) : (
                      <span>Na fila</span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  className="icon-ghost"
                  aria-label={`Remover ${item.fileName}`}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    onRemove(item.id);
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {readyCount > 1 && (
        <div className="batch-actions">
          <button
            type="button"
            className="btn-secondary"
            onClick={onApplyPresetToAll}
            disabled={isExportingBatch}
          >
            Aplicar estética em todas
          </button>
          <button
            type="button"
            className="btn-amber-outline"
            onClick={onExportBatchZip}
            disabled={isExportingBatch}
          >
            {isExportingBatch ? <Loader2 size={14} className="spin" /> : <Archive size={14} />}
            <span>Exportar lote (.zip)</span>
          </button>
        </div>
      )}
    </aside>
  );
}
