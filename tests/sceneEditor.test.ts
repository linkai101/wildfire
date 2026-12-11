import { describe, expect, it } from 'vitest';
import { History, answerName, freeName, freeTalkName, insertWaypoint, lineName, moveWaypoint, newScene, removeWaypoint, setType, squareAround, waypointView } from '../src/editor/sceneEdit';
import { rayGround } from '../src/editor/groundRay';
import { PathTrack } from '../src/story/pathProgress';
import { sceneFiles } from '../src/story/scenes';
import { validateScene, type SceneFile } from '../src/story/sceneFile';

const trail = () => structuredClone(sceneFiles.find((f) => f.id === 'trail')!) as SceneFile;

describe('scene editor model', () => {
  it('keeps what follows the scene with its end, whatever is added, moved or removed', () => {
    const f = newScene('lookout', 'The Lookout', [0, 0]);
    const next = { scene: 'other', transition: 'here' as const };
    f.waypoints.at(-1)!.next = next;
    insertWaypoint(f, -1, [0, 40]);
    expect(f.waypoints.at(-1)!.next).toEqual(next);
    insertWaypoint(f, -1, [0, 50], 'cut');
    moveWaypoint(f, f.waypoints.length - 1, 0);
    expect(f.waypoints.at(-1)!.next).toEqual(next);
    removeWaypoint(f, f.waypoints.length - 1);
    expect(f.waypoints.at(-1)!.next).toEqual(next);
    expect(f.waypoints.filter((w) => w.next)).toHaveLength(1);
  });

  it('adds waypoints by how the player reaches them, and removes and reorders them, keeping one end, last', () => {
    const f = newScene('lookout', 'The Lookout', [0, 0]);
    expect(validateScene(f)).toEqual([]);
    // Past the end, cut to: the old end cuts to the new one, the new end.
    expect(insertWaypoint(f, 1, [0, 30], 'cut')).toBe(2);
    expect(f.waypoints.map((w) => w.type)).toEqual(['free', 'cut', 'end']);
    // Between: walked to from the one before, then going on as that one did.
    expect(insertWaypoint(f, 1, [0, 20], 'walk')).toBe(2);
    expect(f.waypoints.map((w) => w.type)).toEqual(['free', 'walk', 'cut', 'end']);
    // Nothing picked: last.
    expect(insertWaypoint(f, -1, [0, 40])).toBe(4);
    expect(f.waypoints.map((w) => w.type)).toEqual(['free', 'walk', 'cut', 'walk', 'end']);
    expect(validateScene(f)).toEqual([]);
    moveWaypoint(f, 4, 0);
    expect(f.waypoints.map((w) => w.type)).toEqual(['walk', 'free', 'walk', 'cut', 'end']);
    expect(f.waypoints[0].at).toEqual([0, 40]);
    expect(validateScene(f)).toEqual([]);
    removeWaypoint(f, 4);
    expect(f.waypoints.map((w) => w.type)).toEqual(['walk', 'free', 'walk', 'end']);
    for (let i = 0; i < 5; i++) removeWaypoint(f, 0); // never the last one left
    expect(f.waypoints).toHaveLength(1);
    expect(validateScene(f)).toEqual([]);
  });

  it("drops what only a free waypoint has when it changes type", () => {
    const f = trail();
    const w = f.waypoints[0];
    expect(w.bounds && w.hint && w.talk!.some((t) => t.edge)).toBeTruthy();
    setType(w, 'walk');
    expect(w.bounds).toBeUndefined();
    expect(w.hint).toBeUndefined();
    expect(w.talk!.some((t) => t.edge)).toBe(false);
    expect(validateScene(f)).toEqual([]);
    expect(squareAround([10, 20], 4)).toEqual([[8, 18], [12, 18], [12, 22], [8, 22]]);
  });

  it('names a new conversation apart from the rest, and finds the names lines start with', () => {
    const f = trail();
    expect(freeTalkName(f, 'job')).toBe('job2');
    expect(freeTalkName(f)).toBe('talk');
    expect(lineName(f)).toBe('Hank');
    expect(answerName(f)).toBe('Dani');
    expect(freeName('cp', ['cp', 'cp2'])).toBe('cp3');
    expect(freeName('new', [])).toBe('new');
  });

  it('undoes and redoes, dropping the redo once something new is done', () => {
    const h = new History('a');
    expect(h.push('a')).toBe(false);
    h.push('b');
    h.push('c');
    expect(h.undo()).toBe('b');
    expect(h.undo()).toBe('a');
    expect(h.undo()).toBeNull();
    expect(h.redo()).toBe('b');
    h.push('d');
    expect(h.canRedo).toBe(false);
    expect(h.undo()).toBe('b');
  });

  it('sees what the player would at a waypoint: down the route on, or turned to its look', () => {
    const track = new PathTrack([[0, 0], [0, 100]]);
    const f = newScene('t', 'T', [0, 10], 'p');
    f.waypoints[1].at = [0, 60];
    insertWaypoint(f, 1, [0, 90]);
    f.waypoints[0].type = 'walk';
    f.waypoints[1].look = [100, 0, 60];
    const flat = () => 0;
    const a = waypointView(f, 0, () => track, flat);
    expect(a.eye[0]).toBeCloseTo(0);
    expect(a.eye[2]).toBeCloseTo(10);
    expect(a.at[2]).toBeGreaterThan(10); // down the route
    expect(Math.abs(a.at[0])).toBeLessThan(0.01);
    const b = waypointView(f, 1, () => track, flat);
    expect(b.at[0]).toBeGreaterThan(10); // turned east, to its look
  });

  it('turns all the way to a waypoint’s look there, however close the next one with a look of its own', () => {
    const track = new PathTrack([[0, 0], [0, 100]]);
    const f = newScene('t', 'T', [0, 0], 'p');
    f.waypoints = [
      { at: [0, 0], type: 'walk' },
      { at: [0, 50], type: 'walk', look: [100, 0, 50] },
      { at: [0, 56], type: 'walk', look: [-100, 0, 56] },
      { at: [0, 90], type: 'end' },
    ];
    const flat = () => 0;
    const east = waypointView(f, 1, () => track, flat), west = waypointView(f, 2, () => track, flat);
    expect(Math.abs(east.at[2] - east.eye[2])).toBeLessThan(0.01);
    expect(east.at[0]).toBeGreaterThan(east.eye[0] + 1);
    expect(Math.abs(west.at[2] - west.eye[2])).toBeLessThan(0.01);
    expect(west.at[0]).toBeLessThan(west.eye[0] - 1);
  });
});

describe('rayGround', () => {
  const hill = (x: number, z: number) => 0.1 * x + 0 * z;

  it('finds the first crossing to within a few cm', () => {
    const hit = rayGround(hill, [0, 20, 0], [1, -1, 0], 1, 500)!;
    expect(hit[0]).toBeCloseTo(20 / 1.1, 1);
    expect(hit[1]).toBeCloseTo(hill(hit[0], 0), 5);
  });

  it('misses rays that never come down, and starts on the ground if already below', () => {
    expect(rayGround(() => 0, [0, 10, 0], [0, 1, 0], 1, 100)).toBeNull();
    expect(rayGround(() => 0, [0, 10, 0], [1, 0, 0], 1, 100)).toBeNull();
    expect(rayGround(() => 5, [2, 1, 3], [1, 0, 0], 1, 100)).toEqual([2, 5, 3]);
  });
});
