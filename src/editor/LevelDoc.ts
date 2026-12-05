/**
 * The level being edited: entity access by reference, edits that record
 * undo snapshots, and change notifications. Pure: no DOM, no Three.js.
 *
 * Editable entities are props, markers, triggers and dressing areas. Each
 * edit reports whether the world (scatter, clearances) must be rebuilt:
 * markers and triggers never need it; props and dressing do.
 */
import type { DressingArea, Level, LevelMarker, LevelProp, LevelTrigger } from '../world/levelTypes';
import { History } from './History';

export type EntityKind = 'prop' | 'marker' | 'trigger' | 'area';

export interface EntityRef {
  kind: EntityKind;
  id: string;
}

export interface EntityMap {
  prop: LevelProp;
  marker: LevelMarker;
  trigger: LevelTrigger;
  area: DressingArea;
}

export type Entity = EntityMap[EntityKind];

export const ENTITY_KINDS: readonly EntityKind[] = ['prop', 'marker', 'trigger', 'area'];

export interface DocChange {
  /** Props or dressing changed: rebuild scatter and clearances. */
  world: boolean;
  /** The whole document was replaced (undo, redo): resync everything. */
  replaced: boolean;
}

export const refKey = (r: EntityRef): string => `${r.kind}:${r.id}`;
export const sameRef = (a: EntityRef | null, b: EntityRef | null): boolean => !!a && !!b && a.kind === b.kind && a.id === b.id;

export class LevelDoc {
  level: Level;
  private history: History;
  private saved: string;
  private listeners: ((c: DocChange) => void)[] = [];

  constructor(level: Level, historyLimit = 200) {
    this.level = structuredClone(level);
    this.history = new History(historyLimit);
    this.saved = this.json();
  }

  json(): string {
    return JSON.stringify(this.level);
  }

  get dirty(): boolean {
    return this.json() !== this.saved;
  }

  get canUndo(): boolean {
    return this.history.canUndo;
  }

  get canRedo(): boolean {
    return this.history.canRedo;
  }

  onChange(fn: (c: DocChange) => void): () => void {
    this.listeners.push(fn);
    return () => (this.listeners = this.listeners.filter((f) => f !== fn));
  }

  /** The live array for a kind (dressing is created on demand for areas). */
  list<K extends EntityKind>(kind: K): EntityMap[K][] {
    const l = this.level;
    switch (kind) {
      case 'prop':
        return l.props as EntityMap[K][];
      case 'marker':
        return l.markers as EntityMap[K][];
      case 'trigger':
        return l.triggers as EntityMap[K][];
      default:
        l.dressing ??= { areas: [], paths: [] };
        return l.dressing.areas as EntityMap[K][];
    }
  }

  get<K extends EntityKind>(ref: { kind: K; id: string }): EntityMap[K] | null {
    return this.list(ref.kind).find((e) => e.id === ref.id) ?? null;
  }

  /** Every entity reference, in document order. */
  refs(): EntityRef[] {
    return ENTITY_KINDS.flatMap((kind) => this.list(kind).map((e) => ({ kind, id: e.id })));
  }

  /**
   * Apply a change as one undo step. Nothing is recorded (or announced) if
   * the change left the document as it was.
   */
  edit(fn: (level: Level) => void): boolean {
    const before = this.json();
    const worldBefore = worldKey(this.level);
    fn(this.level);
    if (this.json() === before) return false;
    this.history.record(before);
    this.emit({ world: worldKey(this.level) !== worldBefore, replaced: false });
    return true;
  }

  /** Add an entity (its id is made unique if taken). Returns its reference. */
  add<K extends EntityKind>(kind: K, entity: EntityMap[K]): EntityRef {
    const e = structuredClone(entity);
    if (this.idTaken(e.id)) e.id = this.uniqueId(e.id);
    this.edit(() => (this.list(kind) as Entity[]).push(e));
    return { kind, id: e.id };
  }

  update<K extends EntityKind>(ref: { kind: K; id: string }, fn: (e: EntityMap[K]) => void): boolean {
    return this.edit(() => {
      const e = this.get(ref);
      if (e) fn(e);
    });
  }

  remove(ref: EntityRef): boolean {
    return this.edit(() => {
      const arr = this.list(ref.kind) as Entity[];
      const i = arr.findIndex((e) => e.id === ref.id);
      if (i >= 0) arr.splice(i, 1);
    });
  }

  /** Copy an entity `dx` metres along +X with a fresh id. */
  duplicate(ref: EntityRef, dx: number): EntityRef | null {
    const src = this.get(ref);
    if (!src) return null;
    const copy = structuredClone(src);
    copy.id = this.uniqueId(src.id);
    if ('center' in copy) copy.center[0] += dx;
    else copy.position[0] += dx;
    return this.add(ref.kind, copy);
  }

  /** Rename; returns an error message, or null on success. */
  rename(ref: EntityRef, id: string): string | null {
    const next = id.trim();
    if (!next) return 'The id cannot be empty.';
    if (next === ref.id) return null;
    if (this.idTaken(next)) return `"${next}" is already used.`;
    this.update(ref, (e) => (e.id = next));
    return null;
  }

  idTaken(id: string): boolean {
    return ENTITY_KINDS.some((k) => this.list(k).some((e) => e.id === id));
  }

  /** `base_N` with the smallest free N (a trailing _N on the base is replaced). */
  uniqueId(base: string): string {
    const stem = (base.replace(/_\d+$/, '').replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || 'item').toLowerCase();
    for (let n = 1; ; n++) {
      const id = `${stem}_${n}`;
      if (!this.idTaken(id)) return id;
    }
  }

  undo(): boolean {
    return this.restore(this.history.undo(this.json()));
  }

  redo(): boolean {
    return this.restore(this.history.redo(this.json()));
  }

  /** The current document is what is on disk now. */
  markSaved(): void {
    this.saved = this.json();
  }

  private restore(snapshot: string | null): boolean {
    if (snapshot === null) return false;
    const worldBefore = worldKey(this.level);
    this.level = JSON.parse(snapshot) as Level;
    this.emit({ world: worldKey(this.level) !== worldBefore, replaced: true });
    return true;
  }

  private emit(c: DocChange): void {
    for (const fn of this.listeners) fn(c);
  }
}

/** The parts of a level whose change needs a world rebuild. */
function worldKey(l: Level): string {
  return JSON.stringify([l.props, l.dressing]);
}
