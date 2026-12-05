/**
 * Starting layer mixes for new dressing areas in the editor palette, sized
 * for config.editor.newAreaRadius. They are copied into the level, so
 * editing these never changes existing areas. Values follow the hand-tuned
 * areas in level.json. Pure data.
 */
import type { DressingLayer } from '../world/levelTypes';

export interface AreaPreset {
  label: string;
  clearVegetation: boolean;
  layers: DressingLayer[];
}

const grass: DressingLayer = { models: { grassWispy: 3, grassTall: 1 }, clusters: 14, perCluster: [4, 9], spread: 3, scale: [0.45, 0.75], pathMargin: 0.1 };

export const areaPresets: AreaPreset[] = [
  {
    label: 'Wildflowers',
    clearVegetation: false,
    layers: [grass, { models: { poppy: 3, wildflower: 2 }, clusters: 10, perCluster: [5, 12], spread: 2.5, scale: [0.3, 0.46], pathMargin: 0.2 }],
  },
  {
    label: 'Shrubs',
    clearVegetation: false,
    layers: [{ models: { chaparral: 4, bushFlowering: 1 }, clusters: 6, perCluster: [3, 6], spread: 4, scale: [0.9, 1.5], spacing: 1.5 }, grass],
  },
  {
    label: 'Rock outcrop',
    clearVegetation: true,
    layers: [
      { models: { granite: 1 }, clusters: 3, perCluster: [2, 4], spread: 4, scale: [0.9, 2.2], spacing: 2.6, sink: 0.3, tilt: 0.2 },
      { models: { pebble: 1 }, clusters: 6, perCluster: [2, 5], spread: 2, scale: [0.8, 1.8] },
      { models: { chaparral: 1 }, clusters: 3, perCluster: [1, 3], spread: 3, scale: [0.8, 1.3], spacing: 1.4 },
    ],
  },
  {
    label: 'Oak grove',
    clearVegetation: true,
    layers: [
      { models: { oak: 1 }, clusters: 2, perCluster: [1, 2], spread: 6, scale: [0.5, 0.7], spacing: 10 },
      { models: { broadleaf: 1 }, clusters: 2, perCluster: [1, 2], spread: 5, scale: [0.7, 1.0], spacing: 6 },
      { models: { chaparral: 3, bushFlowering: 1 }, clusters: 4, perCluster: [2, 4], spread: 4, scale: [0.9, 1.4], spacing: 1.5 },
      grass,
    ],
  },
];
