import { describe, expect, it, vi } from 'vitest';
// A fixed small level, so these tests do not depend on the live level's contents.
import level from './fixtures/level-small.json';
import type { Level } from '../src/world/levelTypes';
import { validateLevel, assertLevel } from '../src/world/levelValidate';
import { formatLevelJson, roundCoord } from '../src/world/levelFormat';
import { History } from '../src/editor/History';
import { LevelDoc } from '../src/editor/LevelDoc';
import { rayGround } from '../src/editor/groundRay';

const base = () => structuredClone(level) as unknown as Level;

describe('level validator', () => {
  it('accepts the shipped level', () => {
    expect(validateLevel(level)).toEqual([]);
    expect(() => assertLevel(level)).not.toThrow();
  });

  it('reports bad fields with their path and id', () => {
    const l = base() as unknown as Record<string, unknown> & Level;
    l.props.push({ id: 'rock_9', type: 'rock', position: [0, 0, 0], rotationY: 0, scale: 0 });
    l.props.push({ id: 'rock_9', type: 'rock', position: [0, 0, 0], rotationY: 0, scale: 1 });
    l.markers.push({ id: 'm', kind: 'nope' as never, position: [0, 0] as never });
    l.triggers.push({ id: 't', shape: 'sphere', position: [0, 0, 0], size: [1, 2, 3], tags: [] });
    const errors = validateLevel(l);
    expect(errors).toContain('props[1] (rock_9).scale must be > 0');
    expect(errors.some((e) => e.includes('duplicate id "rock_9"'))).toBe(true);
    expect(errors.some((e) => e.startsWith('markers[1] (m).kind'))).toBe(true);
    expect(errors.some((e) => e.includes('markers[1] (m).position'))).toBe(true);
    expect(errors.some((e) => e.includes('triggers[0] (t).size must be [radius]'))).toBe(true);
    expect(() => assertLevel(l)).toThrow(/level.json is invalid/);
  });

  it('rejects kit props without a model and non-objects', () => {
    const l = base();
    l.props.push({ id: 'k', type: 'kit', position: [0, 0, 0], rotationY: 0, scale: 1 });
    expect(validateLevel(l)).toContain('props[1] (k): kit props need params.model');
    expect(validateLevel(null)).toEqual(['level is not an object']);
  });
});

describe('level formatter', () => {
  it('round-trips and keeps short primitive arrays inline', () => {
    const text = formatLevelJson(level);
    expect(JSON.parse(text)).toEqual(level);
    expect(text).toContain('"position": [-70, 0, -60]');
    expect(text.endsWith('}\n')).toBe(true);
  });

  it('breaks long arrays and drops undefined fields', () => {
    const text = formatLevelJson({ a: Array.from({ length: 40 }, (_, i) => i * 1000), b: undefined, c: [] });
    expect(text).toContain('"a": [\n');
    expect(text).not.toContain('"b"');
    expect(text).toContain('"c": []');
  });

  it('rounds coordinates to millimetres', () => {
    expect(roundCoord(1.23456789)).toBe(1.235);
    expect(roundCoord(-0.0004)).toBe(-0);
  });
});

describe('History', () => {
  it('undoes and redoes snapshots, and a new edit clears redo', () => {
    const h = new History();
    let doc = 'a';
    h.record(doc);
    doc = 'b';
    h.record(doc);
    doc = 'c';
    doc = h.undo(doc)!;
    expect(doc).toBe('b');
    doc = h.undo(doc)!;
    expect(doc).toBe('a');
    expect(h.undo(doc)).toBeNull();
    doc = h.redo(doc)!;
    expect(doc).toBe('b');
    h.record(doc);
    expect(h.canRedo).toBe(false);
  });

  it('keeps at most `limit` steps', () => {
    const h = new History(2);
    h.record('1');
    h.record('2');
    h.record('3');
    expect(h.undo('4')).toBe('3');
    expect(h.undo('3')).toBe('2');
    expect(h.undo('2')).toBeNull();
  });
});

describe('LevelDoc', () => {
  it('adds with unique ids and reports world changes', () => {
    const doc = new LevelDoc(base());
    const fn = vi.fn();
    doc.onChange(fn);
    const a = doc.add('prop', { id: 'tower_1', type: 'rock', position: [0, 0, 0], rotationY: 0, scale: 1 });
    expect(a.id).toBe('tower_2');
    expect(fn).toHaveBeenLastCalledWith({ world: true, replaced: false });
    doc.add('marker', { id: 'cam', kind: 'cameraPoint', position: [1, 2, 3] });
    expect(fn).toHaveBeenLastCalledWith({ world: false, replaced: false });
    expect(doc.dirty).toBe(true);
  });

  it('undoes, redoes and tracks the saved state', () => {
    const doc = new LevelDoc(base());
    const ref = { kind: 'prop' as const, id: 'tower_1' };
    doc.update(ref, (p) => (p.position = [1, 0, 2]));
    expect(doc.get(ref)!.position).toEqual([1, 0, 2]);
    doc.markSaved();
    expect(doc.dirty).toBe(false);
    expect(doc.undo()).toBe(true);
    expect(doc.get(ref)!.position).toEqual([-70, 0, -60]);
    expect(doc.dirty).toBe(true);
    expect(doc.redo()).toBe(true);
    expect(doc.dirty).toBe(false);
  });

  it('records nothing for an edit that changes nothing', () => {
    const doc = new LevelDoc(base());
    const fn = vi.fn();
    doc.onChange(fn);
    expect(doc.update({ kind: 'prop', id: 'tower_1' }, (p) => (p.scale = 1))).toBe(false);
    expect(doc.canUndo).toBe(false);
    expect(fn).not.toHaveBeenCalled();
  });

  it('duplicates, renames and removes', () => {
    const doc = new LevelDoc(base());
    const copy = doc.duplicate({ kind: 'area', id: 'summit' }, 5)!;
    expect(copy.id).toBe('summit_1');
    const src = doc.get({ kind: 'area', id: 'summit' })!;
    expect(doc.get({ kind: 'area', id: copy.id })!.center[0]).toBe(src.center[0] + 5);
    expect(doc.rename(copy, 'spawn')).toMatch(/already used/);
    expect(doc.rename(copy, ' ')).toMatch(/empty/);
    expect(doc.rename(copy, 'ridge')).toBeNull();
    expect(doc.remove({ kind: 'area', id: 'ridge' })).toBe(true);
    expect(doc.get({ kind: 'area', id: 'ridge' })).toBeNull();
    expect(doc.refs().length).toBe(doc.level.props.length + doc.level.markers.length + doc.level.triggers.length + doc.level.dressing!.areas.length);
  });

  it('does not mutate the level it was given', () => {
    const l = base();
    const doc = new LevelDoc(l);
    doc.remove({ kind: 'prop', id: 'tower_1' });
    expect(l.props.length).toBe(1);
  });
});

describe('rayGround', () => {
  const hill = (x: number, z: number) => 0.1 * x + 0 * z;

  it('finds the first crossing to within a few cm', () => {
    const hit = rayGround(hill, [0, 20, 0], [1, -1, 0], 1, 500)!;
    // y = 20 - t and ground = 0.1 t  ->  t = 20 / 1.1
    expect(hit[0]).toBeCloseTo(20 / 1.1, 1);
    expect(hit[1]).toBeCloseTo(hill(hit[0], 0), 5);
  });

  it('misses rays that never come down, and starts on the ground if already below', () => {
    expect(rayGround(() => 0, [0, 10, 0], [0, 1, 0], 1, 100)).toBeNull();
    expect(rayGround(() => 0, [0, 10, 0], [1, 0, 0], 1, 100)).toBeNull();
    expect(rayGround(() => 5, [2, 1, 3], [1, 0, 0], 1, 100)).toEqual([2, 5, 3]);
  });
});
