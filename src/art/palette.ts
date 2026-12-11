/**
 * Surface palettes per biome (sRGB hex). Baked into vertex colours, so editing
 * them in the tuning panel triggers a world rebuild. Biome scatter rules live
 * here too: same code, different data.
 */
export interface Palette {
  grassDry: string;
  grassWarm: string;
  grassGreen: string;
  forestFloor: string;
  forestFloorDark: string;
  dirt: string;
  trail: string;
  /** Gravel streets. */
  gravel: string;
  /** Ground under paved roads (they are meshes, see Roads.ts): road grey, so ground poking through a road never shows. */
  underRoad: string;
  rockLit: string;
  rockShade: string;
  lakeBed: string;
  pineDark: string;
  pineMid: string;
  pineTip: string;
  bark: string;
  oakDark: string;
  oakLight: string;
  woodLight: string;
  woodDark: string;
  roof: string;
  window: string;
  waterDeep: string;
  waterShallow: string;
  foam: string;
  tuftDry: string;
  tuftGreen: string;
  /** Leaf and needle litter dabs on the forest floor. */
  litter: string;
  /** Dusty, trampled grass beside trails. */
  trampled: string;
  /** Wet mud at the waterline, and the damp green band behind it. */
  mudWet: string;
  shoreGreen: string;
  /** The dried lakebed's cracked mud, and the bleached ring just under the old high-water line. */
  mudDry: string;
  lakeRing: string;
}

export interface BiomeDef {
  palette: Palette;
  /** Global multiplier on zone densities. */
  density: number;
  /** Species weights used where a zone does not specify its own. */
  defaultSpecies: Record<string, number>;
  /** Species mix in the outer landscape. */
  outerSpecies: Record<string, number>;
  /** 0..1: how much of the terrain is dry meadow vs green. */
  dryness: number;
  /** Multiplier on organic clearings (1 = default). */
  clearings: number;
  /**
   * Replaces the clearing threshold (config.vegetation.clearingThreshold x
   * clearings): above about 0, most ground is open and trees gather in groves.
   */
  groveThreshold?: number;
  /** Re-map zone species for this biome, e.g. pines become mostly oaks in the foothills. */
  speciesRemap?: Record<string, Record<string, number>>;
}

const pineMeadowPalette: Palette = {
  grassDry: '#D2A64C',
  grassWarm: '#A97A3A',
  grassGreen: '#9A9A4A',
  forestFloor: '#6E6A38',
  forestFloorDark: '#4E5232',
  dirt: '#9E7448',
  trail: '#C0905C',
  gravel: '#B09A7A',
  underRoad: '#5E5862',
  rockLit: '#A08070',
  rockShade: '#5C5A78',
  lakeBed: '#5A6A58',
  pineDark: '#1F3A34',
  pineMid: '#2F5249',
  pineTip: '#7E9050',
  bark: '#5A3E2B',
  oakDark: '#4E5A2A',
  oakLight: '#8E9440',
  woodLight: '#C9A76A',
  woodDark: '#7A5A3A',
  roof: '#4A4E5E',
  window: '#2A2C3A',
  waterDeep: '#25505E',
  waterShallow: '#4F8A88',
  foam: '#EADFC2',
  tuftDry: '#E0B04E',
  tuftGreen: '#9AA040',
  litter: '#8A6438',
  trampled: '#B39A62',
  mudWet: '#5A4A36',
  shoreGreen: '#6E8C3A',
  mudDry: '#977E62',
  lakeRing: '#DDD2BC',
};

export const biomes: Record<'pineMeadow' | 'californiaFoothills', BiomeDef> = {
  pineMeadow: {
    palette: pineMeadowPalette,
    density: 1,
    defaultSpecies: { pine: 0.9, rock: 0.04, oak: 0.06 },
    outerSpecies: { pine: 1 },
    dryness: 0.58,
    clearings: 1,
  },
  californiaFoothills: {
    palette: {
      ...pineMeadowPalette,
      grassDry: '#C9B45A',
      grassWarm: '#A99A44',
      grassGreen: '#7E9A42',
      forestFloor: '#6C6838',
      forestFloorDark: '#4C4E2C',
      // Far tree cards: matched to the kit leaf tints (config.kit.materials).
      oakDark: '#5A6E30',
      oakLight: '#86A040',
      pineDark: '#56685A',
      pineMid: '#728470',
      pineTip: '#98A880',
      tuftDry: '#C8BC62',
      tuftGreen: '#8AA346',
    },
    density: 0.8,
    defaultSpecies: { oak: 0.75, pine: 0.15, rock: 0.1 },
    outerSpecies: { oak: 0.8, pine: 0.2 },
    dryness: 0.45,
    clearings: 1,
    groveThreshold: -0.08,
    speciesRemap: { pine: { oak: 0.8, pine: 0.2 } },
  },
};

export type BiomeName = keyof typeof biomes;
