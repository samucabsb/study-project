import presetsManifest from '../../contracts/presets.v1.json';
import type { AestheticPresetId, AestheticPresetManifestItem } from './models';

export const AESTHETIC_PRESETS: readonly AestheticPresetManifestItem[] =
  presetsManifest.presets as readonly AestheticPresetManifestItem[];

export function getPresetById(id: AestheticPresetId): AestheticPresetManifestItem {
  const found = AESTHETIC_PRESETS.find((preset) => preset.id === id);
  if (!found) {
    const fallback = AESTHETIC_PRESETS[0];
    if (!fallback) {
      throw new Error('Preset catalog cannot be empty.');
    }
    return fallback;
  }
  return found;
}
