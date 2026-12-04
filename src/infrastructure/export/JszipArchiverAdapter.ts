import JSZip from 'jszip';
import type { BatchArchiverPort, BatchZipEntry } from '../../application/ports';

export class JszipArchiverAdapter implements BatchArchiverPort {
  async createZip(entries: readonly BatchZipEntry[]): Promise<Blob> {
    const zip = new JSZip();
    for (const entry of entries) {
      zip.file(entry.fileName, entry.blob);
    }
    return zip.generateAsync({ type: 'blob', compression: 'STORE' });
  }
}
