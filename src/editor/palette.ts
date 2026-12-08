/**
 * What the editor can place: every kit model (grouped by category), the
 * procedural prop types, marker kinds, triggers and dressing-area presets.
 * Each template makes a fresh entity at a ground point. Pure: no Three.js.
 */
import { config } from '../config';
import { kitModels, kitSets, type KitCategory } from '../world/kit/manifest';
import { townModels, type TownModelKind } from '../world/town/townManifest';
import type { MarkerKind } from '../world/levelTypes';
import { roundCoord } from '../world/levelFormat';
import { areaPresets } from './areaPresets';
import type { Entity, EntityKind } from './LevelDoc';
import type { ThumbSource } from './Thumbnails';

export interface PlaceTemplate {
  kind: EntityKind;
  group: string;
  label: string;
  /** Id stem; the document appends _N. */
  idBase: string;
  /** Random yaw for each placement (kit models). */
  randomYaw: boolean;
  /** Model to draw a thumbnail of; entries without one show a coloured icon. */
  thumb?: ThumbSource;
  icon?: string;
  /** A new entity at ground point (x, z), facing `yaw` (id is filled in by the caller). */
  make(x: number, z: number, yaw: number, seed: number): Entity;
}

const CATEGORY_GROUPS: Record<KitCategory, string> = {
  tree: 'Trees',
  bush: 'Bushes',
  rock: 'Rocks',
  grass: 'Grass and ferns',
  flower: 'Flowers',
  ground: 'Ground',
};

const MARKERS: { kind: MarkerKind; label: string }[] = [
  { kind: 'playerSpawn', label: 'Player spawn' },
  { kind: 'actorSpawn', label: 'Actor spawn' },
  { kind: 'cameraPoint', label: 'Camera point' },
  { kind: 'arrival', label: 'Arrival (interaction target)' },
  { kind: 'vehicleSpot', label: 'Vehicle spot (where a vehicle parks)' },
];

const PROP_LABELS: Record<string, string> = {
  lookoutTower: 'Lookout tower',
  lookoutInterior: 'Lookout cab interior',
  rock: 'Rock (procedural)',
  boulder: 'Boulder (procedural)',
};

/** Default placement scale for a kit model: from the first set it belongs to. */
export function kitPlaceScale(model: string): number {
  for (const [set, members] of Object.entries(kitSets)) {
    if (members.includes(model) && config.editor.placeScale[set] !== undefined) return config.editor.placeScale[set];
  }
  return 1;
}

const r = roundCoord;

export function buildPalette(propTypeNames: string[]): PlaceTemplate[] {
  const out: PlaceTemplate[] = [];
  const e = config.editor;

  // Kit models, in category order.
  for (const cat of Object.keys(CATEGORY_GROUPS) as KitCategory[]) {
    for (const [model, def] of Object.entries(kitModels)) {
      if (def.category !== cat) continue;
      out.push({
        kind: 'prop',
        group: CATEGORY_GROUPS[cat],
        label: model.replace(/_/g, ' '),
        idBase: model,
        randomYaw: e.randomKitRotation,
        thumb: { kit: model },
        make: (x, z, yaw) => ({ id: '', type: 'kit', position: [r(x), 0, r(z)], rotationY: r(yaw), scale: kitPlaceScale(model), params: { model } }),
      });
    }
  }

  // Imported town models, one entry each.
  const TOWN_GROUPS: Record<TownModelKind, string> = { house: 'Houses', store: 'Stores', civic: 'Buildings', streetProp: 'Street furniture', sign: 'Road signs', fixture: 'Street furniture', car: 'Cars', furniture: 'Interior', tabletop: 'Interior' };
  for (const [model, def] of Object.entries(townModels)) {
    out.push({
      kind: 'prop',
      group: TOWN_GROUPS[def.kind],
      label: def.label,
      idBase: model.replace(/_withoutBase$/, ''),
      randomYaw: false,
      thumb: { prop: 'model', params: { model } },
      make: (x, z, yaw) => ({ id: '', type: 'model', position: [r(x), 0, r(z)], rotationY: r(yaw), scale: 1, params: { model } }),
    });
  }

  for (const type of propTypeNames) {
    if (type === 'model') continue;
    out.push({
      kind: 'prop',
      group: 'Structures',
      label: PROP_LABELS[type] ?? type,
      idBase: type,
      randomYaw: false,
      thumb: { prop: type },
      make: (x, z, yaw) => ({ id: '', type, position: [r(x), 0, r(z)], rotationY: r(yaw), scale: 1 }),
    });
  }

  for (const m of MARKERS) {
    out.push({
      kind: 'marker',
      group: 'Markers',
      label: m.label,
      idBase: m.kind,
      randomYaw: false,
      icon: config.minimap.markerColors[m.kind],
      make: (x, z, yaw) => ({ id: '', kind: m.kind, position: [r(x), m.kind === 'arrival' || m.kind === 'vehicleSpot' ? 0 : config.camera.eyeHeight, r(z)], rotationY: r(yaw) }),
    });
  }

  out.push(
    {
      kind: 'trigger',
      group: 'Triggers',
      label: 'Box trigger',
      idBase: 'trigger',
      randomYaw: false,
      icon: e.triggerColor,
      make: (x, z) => ({ id: '', shape: 'box', position: [r(x), e.newBoxSize[1] / 2, r(z)], size: [...e.newBoxSize], tags: [] }),
    },
    {
      kind: 'trigger',
      group: 'Triggers',
      label: 'Sphere trigger',
      idBase: 'trigger',
      randomYaw: false,
      icon: e.triggerColor,
      make: (x, z) => ({ id: '', shape: 'sphere', position: [r(x), 0, r(z)], size: [e.newSphereRadius], tags: [] }),
    },
  );

  for (const p of areaPresets) {
    out.push({
      kind: 'area',
      group: 'Dressing areas',
      label: p.label,
      idBase: p.label.toLowerCase().replace(/\s+/g, '_'),
      randomYaw: false,
      icon: e.areaColor,
      make: (x, z, _yaw, seed) => ({
        id: '',
        center: [r(x), r(z)],
        radius: e.newAreaRadius,
        seed,
        ...(p.clearVegetation ? { clearVegetation: true } : {}),
        layers: structuredClone(p.layers),
      }),
    });
  }
  return out;
}
