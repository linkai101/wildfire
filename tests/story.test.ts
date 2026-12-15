import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { FREE_ROAM, SAVE_KEY, chapterLabel, chapterNumbers, complete, emptySave, loadSave, pickScene, sceneLabel, storyOrder, unlocked, writeSave } from '../src/story/campaign';
import { buildRoute } from '../src/story/guide';
import { PathTrack, type Vec2 } from '../src/story/pathProgress';
import { RadioQueue, type Conversation } from '../src/story/radio';
import { PageReader } from '../src/story/pages';
import { arriveFade, edgePointer, mote, moteCount, type SceneHint } from '../src/story/hints';
import type { SceneContext, SceneMarker, WorldChange } from '../src/story/scene';
import { extraScenes, sceneIds, sceneOrder, scenes } from '../src/story/scenes';
import { sceneFiles } from '../src/story/scenes';
import { edgeDistance, followOn, formatScene, sceneTalks, validateScene, type SceneFile, type Talk, type Waypoint } from '../src/story/sceneFile';
import { ScriptRun, sceneFromFile, worldBefore } from '../src/story/sceneScript';
import { waypointView } from '../src/editor/sceneEdit';
import { pointInPolygon } from '../src/world/playArea';
import { HeightSampler, resampleSpline } from '../src/world/HeightSampler';
import { worldSite } from '../src/world/worldDef';
import { worldLevel } from '../src/world/worldDoc';
import { maps, world, worldDoc } from './worldData';
import presetFile from '../src/data/art-presets.json';
import { fireScenes } from '../src/fire/fireScenes';
import { azimuth, formatBearing } from '../src/lookout/bearings';
import { lookoutLayout } from '../src/world/props/lookoutLayout';
import { firehouseLayout } from '../src/world/props/firehouseLayout';

const hank = (text: string) => ({ who: 'Hank', text });
const ask: Conversation = {
  id: 'ask',
  lines: [hank('One.'), hank('Two?')],
  choices: [
    { who: 'Dani', text: 'Yes.', reply: [hank('Good.'), hank('Very good.')] },
    { who: 'Dani', text: 'No.', reply: [] },
  ],
};
/** Questions the player can ask any of, or none, with no line before them. */
const many: Conversation = {
  id: 'many',
  lines: [],
  choices: [
    { who: 'Dani', text: 'A?', reply: [hank('A.')] },
    { who: 'Dani', text: 'B?', reply: [] },
  ],
  many: true,
};

const fast = { gap: 1, lineGap: 0.5, readBase: 1, readPerChar: 0, readMax: 5, talkBase: 1, talkPerChar: 0, choiceDelay: 0.5 };

describe('the radio', () => {
  it('waits out the gap, then shows lines one at a time, each ready after its reading time', () => {
    const r = new RadioQueue(fast);
    r.enqueue({ id: 'a', lines: [hank('Hi.'), hank('Bye.')] });
    expect(r.activity).toBe('pause');
    r.update(0.5);
    expect(r.view).toBeNull();
    r.update(0.6);
    expect(r.view).toMatchObject({ kind: 'line', line: { text: 'Hi.' }, ready: false });
    expect(r.activity).toBe('receiving');
    expect(r.advance()).toBe(false); // too soon to go on
    r.update(1);
    expect(r.view).toMatchObject({ ready: true });
    expect(r.advance()).toBe(true);
    // A natural pause before the next line.
    expect(r.view).toBeNull();
    r.update(0.6);
    expect(r.view).toMatchObject({ line: { text: 'Bye.' } });
    r.update(1);
    r.advance();
    expect(r.view).toBeNull();
    expect(r.idle).toBe(true);
    expect(r.isDone('a')).toBe(true);
  });

  it('knows when the last thing to be said is showing: no more lines, choices or conversations after it', () => {
    const r = new RadioQueue(fast);
    r.enqueue({ id: 'a', lines: [hank('Look.'), hank('Over there.')] });
    r.update(1.1);
    expect(r.lastLine).toBe(false); // a line to come
    r.update(1);
    r.advance();
    r.update(0.6);
    expect(r.view).toMatchObject({ line: { text: 'Over there.' } });
    expect(r.lastLine).toBe(true);
    r.enqueue({ id: 'b', lines: [hank('And more.')] });
    expect(r.lastLine).toBe(false); // another conversation waits
    const q = new RadioQueue(fast);
    q.enqueue({ id: 'c', lines: [hank('Well?')], choices: [{ who: 'Dani', text: 'Yes.', reply: [hank('Good.')] }] });
    q.update(1.1);
    expect(q.lastLine).toBe(false); // the question, with its choices
    q.update(1);
    q.choose(0);
    for (let i = 0; i < 40 && !q.lastLine; i++) q.update(0.1);
    expect(q.view).toMatchObject({ line: { text: 'Good.' } });
  });

  it('holds quiet a while when asked (a title on screen), then plays', () => {
    const r = new RadioQueue(fast);
    r.hold(3);
    r.enqueue({ id: 'a', lines: [hank('Hi.')] });
    r.update(2.9);
    expect(r.view).toBeNull();
    r.update(0.2);
    expect(r.view).toMatchObject({ line: { text: 'Hi.' } });
  });

  it('keeps quiet for a line\'s pause before it, on top of the gap, the first line too', () => {
    const r = new RadioQueue(fast);
    r.enqueue({ id: 'a', lines: [{ ...hank('One.'), pause: 0.5 }, { ...hank('Two.'), pause: 1 }] });
    r.update(1.1); // the gap: the conversation starts
    r.update(0.4);
    expect(r.view).toBeNull();
    r.update(0.2);
    expect(r.view).toMatchObject({ line: { text: 'One.' } });
    r.update(1);
    r.advance();
    r.update(0.5 + 0.9);
    expect(r.view).toBeNull();
    r.update(0.2);
    expect(r.view).toMatchObject({ line: { text: 'Two.' } });
  });

  it('plays each conversation once, and one after another', () => {
    const r = new RadioQueue({ ...fast, gap: 0, readBase: 0 });
    expect(r.enqueue({ id: 'a', lines: [hank('A')] })).toBe(true);
    expect(r.enqueue({ id: 'b', lines: [hank('B')] })).toBe(true);
    expect(r.enqueue({ id: 'a', lines: [hank('A')] })).toBe(false);
    r.update(0);
    expect(r.view?.line?.text).toBe('A');
    r.update(5);
    expect(r.view?.line?.text).toBe('A');
    r.advance();
    r.update(0);
    expect(r.view?.line?.text).toBe('B');
  });

  it('takes an answer straight from a number key once the choices have shown, sends it, then plays the reply', () => {
    const r = new RadioQueue(fast);
    const done: [string, number | null][] = [];
    r.onDone = (id, c) => done.push([id, c]);
    r.enqueue(ask);
    r.update(1.1);
    r.update(1);
    r.advance();
    r.update(0.6);
    expect(r.view).toEqual({ kind: 'choices', conversation: 'ask', line: hank('Two?'), options: ['Yes.', 'No.'], highlight: 0, ready: false, inPerson: false });
    expect(r.activity).toBe('choosing');
    expect(r.choose(0)).toBe(false); // too soon: a stray key does not answer
    r.update(0.5);
    expect(r.choose(5)).toBe(false); // no such choice
    expect(r.choose(0)).toBe(true);
    expect(r.choose(1)).toBe(false); // already answered
    expect(r.view).toEqual({ kind: 'line', conversation: 'ask', line: { who: 'Dani', text: 'Yes.' }, ready: false, auto: true, inPerson: false });
    expect(r.activity).toBe('sending');
    expect(r.advance()).toBe(false); // it goes out by itself
    r.update(1);
    r.update(0.6);
    expect(r.view).toMatchObject({ line: { text: 'Good.' } });
    r.update(1);
    r.advance();
    r.update(0.6);
    r.update(1);
    r.advance();
    expect(done).toEqual([['ask', 0]]);
    expect(r.answers.get('ask')).toBe(0);
  });

  it('opens with the choices when there are no lines, takes one, then asks again, less what was asked, until the player goes on', () => {
    const r = new RadioQueue({ ...fast, gap: 0, done: '(Done.)' });
    const done: [string, number | null][] = [];
    r.onDone = (id, c) => done.push([id, c]);
    r.enqueue(many);
    r.update(0);
    // The first time, one must be asked: no way on yet.
    expect(r.view).toEqual({ kind: 'choices', conversation: 'many', line: null, options: ['A?', 'B?'], highlight: 0, ready: false, inPerson: false });
    r.update(0.5);
    expect(r.choose(2)).toBe(false);
    expect(r.choose(0)).toBe(true);
    expect(r.view).toMatchObject({ kind: 'line', line: { who: 'Dani', text: 'A?' }, auto: true });
    r.update(1.1);
    r.update(0.6);
    expect(r.view).toMatchObject({ line: { who: 'Hank', text: 'A.' } });
    r.update(1);
    r.advance();
    r.update(0.6);
    expect(r.view).toMatchObject({ kind: 'choices', line: null, options: ['B?', '(Done.)'] });
    r.update(0.5);
    expect(r.choose(1)).toBe(true); // goes on
    expect(r.idle).toBe(true);
    expect(done).toEqual([['many', 0]]);
  });

  it('ends asking once every question is asked', () => {
    const r = new RadioQueue({ ...fast, gap: 0 });
    r.enqueue(many);
    r.update(0);
    r.update(0.5);
    r.choose(1);
    r.update(1.1);
    r.update(0.6);
    expect(r.view).toMatchObject({ kind: 'choices', options: ['A?', '(Continue)'] });
    r.update(0.5);
    r.choose(0);
    r.update(1.1);
    r.update(0.6);
    r.update(1);
    r.advance();
    expect(r.idle).toBe(true);
  });

  it('picks an answer with the arrows, round past either end, and sends the one picked', () => {
    const r = new RadioQueue({ ...fast, gap: 0, done: '(Done.)' });
    expect(r.step(1)).toBe(false); // no choices
    r.enqueue(many);
    r.update(0);
    expect(r.view).toMatchObject({ highlight: 0 }); // the first to begin with
    expect(r.step(-1)).toBe(true);
    expect(r.view).toMatchObject({ highlight: 1 }); // up from the first: the last
    r.step(1);
    expect(r.view).toMatchObject({ highlight: 0 }); // down from the last: the first
    r.step(1);
    expect(r.view).toMatchObject({ kind: 'choices', highlight: 1 }); // picked, not sent
    expect(r.chooseHighlighted()).toBe(false); // too soon
    r.update(0.5);
    expect(r.chooseHighlighted()).toBe(true);
    expect(r.view).toMatchObject({ kind: 'line', line: { text: 'B?' }, auto: true });
    r.update(1.1);
    r.update(0.6);
    expect(r.view).toMatchObject({ kind: 'choices', options: ['A?', '(Done.)'], highlight: 0 }); // back at the top
  });

  it('ends after sending a choice with no reply', () => {
    const r = new RadioQueue(fast);
    r.enqueue(ask);
    r.update(1.1);
    r.update(1);
    r.advance();
    r.update(0.6);
    r.update(0.5);
    expect(r.choose(1)).toBe(true);
    r.update(1.1);
    expect(r.idle).toBe(true);
  });
});

describe('hints', () => {
  const tan = Math.tan(Math.PI / 6); // 60° view

  it('shows no pointer for a place in view', () => {
    expect(edgePointer(0, 0, -10, tan * 1.6, tan, 0.1).inView).toBe(true);
    expect(edgePointer(2, -1, -10, tan * 1.6, tan, 0.1).inView).toBe(true);
  });

  it('points toward a place off to the side, from inside the edge', () => {
    const p = edgePointer(30, 0, -10, tan * 1.6, tan, 0.1);
    expect(p.inView).toBe(false);
    expect(p.x).toBeCloseTo(0.9);
    expect(p.y).toBeCloseTo(0);
    expect(p.angle).toBeCloseTo(0);
    const l = edgePointer(-30, 0, -10, tan * 1.6, tan, 0.1);
    expect(l.x).toBeCloseTo(-0.9);
    expect(Math.abs(l.angle)).toBeCloseTo(Math.PI);
  });

  it('turns the way a place behind is, right when dead behind', () => {
    expect(edgePointer(-1, 0, 10, 1, 1, 0.1).x).toBeCloseTo(-0.9);
    expect(edgePointer(3, 0, 10, 1, 1, 0.1).x).toBeCloseTo(0.9);
    const back = edgePointer(0, 0, 10, 1, 1, 0.1);
    expect(back.inView).toBe(false);
    expect(back.x).toBeCloseTo(0.9);
    // Above and behind: still mostly sideways.
    const up = edgePointer(2, 4, 10, 1, 1, 0.1);
    expect(Math.abs(up.x)).toBeCloseTo(0.9);
    expect(Math.abs(up.y)).toBeLessThan(0.9);
  });

  it('fades out as the player arrives', () => {
    expect(arriveFade(1, 2, 4)).toBe(0);
    expect(arriveFade(4, 2, 4)).toBeCloseTo(0.5);
    expect(arriveFade(10, 2, 4)).toBe(1);
  });

  it('spaces motes along the way, looping, faded at the ends', () => {
    expect(moteCount(20, 2, 100)).toBe(10);
    expect(moteCount(20, 2, 4)).toBe(4);
    const a = mote(0, 0, 20, 2, 1, 2);
    expect(a).toEqual({ s: 0, alpha: 0 });
    expect(mote(0, 5, 20, 2, 1, 2)).toEqual({ s: 5, alpha: 1 });
    expect(mote(3, 5, 20, 2, 1, 2).s).toBe(11);
    expect(mote(0, 21, 20, 2, 1, 2).s).toBeCloseTo(1);
    expect(mote(0, 19, 20, 2, 1, 2).alpha).toBeCloseTo(0.5);
  });
});

describe('path progress', () => {
  const L: Vec2[] = [[0, 0], [0, 10], [10, 10]];

  it('measures and projects', () => {
    const t = new PathTrack(L);
    expect(t.length).toBe(20);
    expect(t.project(2, 5)).toEqual({ s: 5, d: 2 });
    expect(t.project(5, 13)).toEqual({ s: 15, d: 3 });
    expect(t.at(15)).toMatchObject({ x: 5, z: 10 });
    expect(t.at(15).heading).toBeCloseTo(Math.PI / 2);
    expect(t.slice(20, 10, 5)).toEqual([[10, 10], [5, 10], [0, 10]]);
    // Only the stretch asked for: a point by the second leg, searched on the first.
    expect(t.projectBetween(5, 11, 0, 8).s).toBe(8);
    expect(t.projectBetween(5, 11, 0, 20).s).toBe(15);
    // A route that turns back on itself: a point by the way back is not taken as past the turn.
    const back = new PathTrack([[0, 0], [0, 4], [0, 2]]);
    expect(back.projectBetween(0, 3, 0, 4).s).toBe(3);
    expect(back.projectBetween(0, 3, 0, 6).s).toBe(3);
  });

  it('routes through waypoints, following the path where both ends of a leg are on it', () => {
    const path = new PathTrack([[0, 0], [0, 50], [50, 50]]);
    const r = buildRoute([[0, 10], [10, 50], [30, 50], [30, 80]], path, 2);
    // Along the path round the corner (40 + 10 m), along it again (20 m), then straight off it (30 m).
    expect(r.at).toEqual([0, 50, 70, 100]);
    expect(r.track.length).toBeCloseTo(100);
    expect(r.track.project(0, 50).d).toBeLessThan(1e-9);
    // Off the path, or going back along it: a straight line.
    expect(buildRoute([[20, 20], [0, 40]], path, 2).at[1]).toBeCloseTo(Math.hypot(20, 20));
    expect(buildRoute([[0, 40], [0, 10]], path, 2).at[1]).toBeCloseTo(30);
  });

  it('eases off and onto the path round a waypoint a little off it, with no spike', () => {
    const path = new PathTrack([[0, 0], [0, 100]]);
    const r = buildRoute([[0, 0], [2, 50], [0, 100]], path, 3, 8);
    const pts = r.track.points;
    // Through the waypoint, and never turning sharply on the way (a step across to it would turn 90°).
    expect(r.track.project(2, 50).d).toBeLessThan(1e-6);
    let worst = 0;
    for (let i = 1; i + 1 < pts.length; i++) {
      const h1 = Math.atan2(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      const h2 = Math.atan2(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
      worst = Math.max(worst, Math.abs(Math.atan2(Math.sin(h2 - h1), Math.cos(h2 - h1))));
    }
    expect(worst).toBeLessThan(0.35);
    // Back on the path well away from it.
    expect(r.track.project(0, 30).d).toBeLessThan(1e-6);
    expect(r.at[1]).toBeGreaterThan(50);
    expect(r.at[1]).toBeLessThan(51);
  });
});

describe('campaign progress', () => {
  it('numbers the missions as chapters, in order, and leaves other scenes (a prologue) unnumbered', () => {
    const n = chapterNumbers([
      { id: 'pro', kind: 'scene' },
      { id: 'a', kind: 'mission' },
      { id: 'b', kind: 'mission' },
    ]);
    expect([...n]).toEqual([['pro', null], ['a', 1], ['b', 2]]);
    expect(chapterLabel(2)).toBe('Chapter Two');
    expect(chapterLabel(13)).toBe('Chapter 13');
    expect(chapterLabel(null)).toBeNull();
    // The real campaign: the prologue first, then Orientation as the first chapter.
    const real = chapterNumbers(scenes);
    expect(real.get('prologue')).toBeNull();
    expect(real.get('orientation')).toBe(1);
  });

  it('keeps extras out of the story: not numbered, not in its order, labelled "Extra"', () => {
    const list = [
      { id: 'a', kind: 'mission' as const },
      { id: 'x', kind: 'extra' as const },
      { id: 'b', kind: 'mission' as const },
    ];
    expect(storyOrder(list)).toEqual(['a', 'b']);
    expect([...chapterNumbers(list)]).toEqual([['a', 1], ['x', null], ['b', 2]]);
    expect(sceneLabel('extra', null)).toBe('Extra');
    expect(sceneLabel('mission', 2)).toBe('Chapter Two');
    expect(sceneLabel('scene', null)).toBeNull();
    // The real list: the extras after the story, and none of them progress.
    expect(sceneIds).toEqual([...sceneOrder, ...extraScenes]);
    expect(extraScenes).toContain('fire-on-the-hill');
    expect(sceneOrder).not.toContain('fire-on-the-hill');
  });

  const order = ['a', 'b', 'c'];
  const store = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  };

  it('reads nothing, or junk, as a fresh start', () => {
    const s = store();
    expect(loadSave(s)).toEqual(emptySave());
    s.setItem(SAVE_KEY, '{nope');
    expect(loadSave(s)).toEqual(emptySave());
    writeSave(s, { current: 'b', completed: ['a'], flags: { x: 1 } });
    expect(loadSave(s)).toEqual({ current: 'b', completed: ['a'], flags: { x: 1 } });
  });

  it('moves on to the next scene not done', () => {
    let s = complete(emptySave(), order, 'b');
    expect(s).toMatchObject({ completed: ['b'], current: 'c' });
    s = complete(s, order, 'c');
    expect(s.current).toBe('a');
    s = complete(s, order, 'a');
    expect(s.current).toBeNull();
  });

  it('picks what was asked for, then the saved scene, then the first not done', () => {
    const s = { ...emptySave(), current: 'b', completed: ['a'] };
    expect(pickScene(order, s, 'c', 'a')).toBe('c');
    expect(pickScene(order, s, null, 'a')).toBe('a');
    expect(pickScene(order, s, FREE_ROAM, 'a')).toBeNull();
    expect(pickScene(order, s, 'zzz', null)).toBe('b');
    expect(pickScene(order, { ...emptySave(), completed: ['a'] })).toBe('b');
    expect(pickScene(order, { ...emptySave(), completed: order })).toBeNull();
  });

  it('unlocks everything, or what is done and current', () => {
    const s = { ...emptySave(), current: 'b', completed: ['a'] };
    expect(unlocked(order, s, true)).toEqual(order);
    expect(unlocked(order, s, false)).toEqual(['a', 'b']);
  });

  it('can name any marker or path: ids are unique across the whole world', () => {
    for (const list of [worldDoc.markers, worldDoc.paths]) {
      const ids = list.map((e) => e.id);
      expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
    }
  });

  it('lists every scene once', () => {
    expect(new Set(sceneIds).size).toBe(scenes.length);
  });
});

const site = worldSite(world, maps, { basinMargin: config.height.basinMargin });
const sampler = new HeightSampler(worldLevel(worldDoc, site.span), config.height, site.basin);
const surface = (x: number, z: number) => Math.max(sampler.height(x, z), sampler.waterLevel ?? -Infinity);


/** A SceneContext over the real world (paths, markers, ground), with the player moved by the walk it is given, or by the test. */
function fakeContext(opts: { answer?: boolean; read?: boolean } = {}) {
  const tracks = new Map<string, PathTrack>();
  for (const p of worldDoc.paths) tracks.set(p.id, new PathTrack(resampleSpline(p.points, 1) as Vec2[], p.width));
  const markers = new Map<string, SceneMarker>(worldDoc.markers.map((m) => [m.id, { x: m.position[0], y: m.position[1], z: m.position[2], yaw: m.rotationY ?? 0 }]));
  const radio = new RadioQueue(config.story.radio);
  const log = {
    completed: false,
    heard: [] as string[],
    bounds: [] as (Vec2[] | null)[],
    cuts: 0,
    /** Whether the radio was quiet at each cut. */
    cutQuiet: [] as boolean[],
    looks: [] as ([number, number, number] | null)[],
    hints: [] as (SceneHint | null)[],
    placed: [] as Vec2[],
    world: [] as WorldChange[],
    /** Every line shown and answer offered, as it reads. */
    texts: [] as string[],
  };
  /** Where the player stands (`up` m over the ground: a deck), the way they look, the instrument they are at. */
  const player = { x: 0, z: 0, speed: 0, up: 0, forward: [0, 0, -1] as [number, number, number], using: null as string | null, driving: false };
  /** The engine (where it stands, or null), and the fire areas burning (by id, their centres). */
  const stage = { engine: null as { x: number; z: number } | null, fires: new Map<string, { x: number; z: number; burning: boolean }>() };
  const pages = new PageReader(config.story.pages);
  let guide: { x: number; z: number; speed: number } | null = null;
  const triggers = new Map<string, SceneMarker>(worldDoc.triggers.map((t) => [t.id, { x: t.position[0], y: t.position[1], z: t.position[2], yaw: 0 }]));
  const ctx = {
    time: 0,
    player: () => {
      const y = surface(player.x, player.z) + player.up;
      return { x: player.x, z: player.z, y, speed: player.speed, eye: [player.x, y + config.player.eyeHeight, player.z] as [number, number, number], forward: player.forward, using: player.using, driving: player.driving };
    },
    pages,
    engine: () => stage.engine,
    fire: (id: string) => stage.fires.get(id) ?? null,
    height: surface,
    path: (id: string) => tracks.get(id) ?? null,
    marker: (id: string) => markers.get(id) ?? null,
    trigger: (id: string) => triggers.get(id) ?? null,
    setWorld: (c: WorldChange) => void log.world.push(c),
    radio,
    setBounds: (b: Vec2[] | null) => void log.bounds.push(b),
    walk: (g: typeof guide) => void (guide = g),
    look: (at: [number, number, number] | null) => void log.looks.push(at),
    place: (x: number, z: number, _toward?: Vec2, up = 0) => void (Object.assign(player, { x, z, up }), log.placed.push([x, z])),
    cut: (atDark: () => void) => (log.cuts++, log.cutQuiet.push(radio.idle), atDark(), true),
    cutting: false,
    hint: (h: SceneHint | null) => void log.hints.push(h),
    flag: () => undefined,
    complete: () => void (log.completed = true),
  } satisfies SceneContext;
  /** Run `seconds` of play: the player goes where they are led; each line is read as soon as it can be, each question answered with its first choice (unless `answer` is false). */
  const run = (scene: ScriptRun, seconds: number, move?: () => void) => {
    const dt = 1 / 20;
    for (let t = 0; t < seconds && !log.completed; t += dt) {
      move?.();
      if (guide) {
        player.x += guide.x * guide.speed * dt;
        player.z += guide.z * guide.speed * dt;
        player.speed = guide.speed;
      }
      ctx.time += dt;
      radio.update(dt);
      pages.update(dt);
      scene.update(dt);
      const pg = pages.view;
      if (pg && pg.text !== log.texts.at(-1)) log.texts.push(pg.text);
      if (pg?.choices && opts.answer !== false) pages.choose(0);
      else if (pg && opts.read !== false) pages.advance();
      const v = radio.view;
      if (v && !log.heard.includes(v.conversation)) log.heard.push(v.conversation);
      if (v?.kind === 'line' && v.line.text !== log.texts.at(-1)) log.texts.push(v.line.text);
      if (v?.kind === 'choices' && v.options[0] !== log.texts.at(-1)) log.texts.push(v.options[0]);
      if (v?.kind === 'choices' && opts.answer !== false) radio.choose(0);
      else if (v?.kind === 'line' && opts.read !== false) radio.advance();
    }
  };
  return { ctx, log, player, stage, pages, run, guide: () => guide };
}

const trail = sceneFiles.find((f) => f.id === 'trail')!;
const wps = trail.waypoints;
/** Where the trail bench stands (m along the trail; scripts/build-world.ts TRAIL_BENCH.at). */
const BENCH_AT = 165;
const trailTrack = (() => {
  const p = worldDoc.paths.find((q) => q.id === trail.path)!;
  return new PathTrack(resampleSpline(p.points, 1) as Vec2[], p.width);
})();
/** How far along the trail a waypoint is (m). */
const along = (i: number) => trailTrack.project(wps[i].at[0], wps[i].at[1]).s;
/** The waypoint that starts a conversation. */
const saying = (id: string) => wps.findIndex((w) => w.talk?.some((t) => t.name === id));
/** The conversations the hike plays (every one started on arriving at a waypoint, in order). */
/** Climb the tower (E at its foot): up on the deck at the stair head, a moment on. */
const climb = (scene: ScriptRun, player: { x: number; z: number; up: number }, run: (s: ScriptRun, t: number) => void) => {
  const top = worldDoc.markers.find((m) => m.id === 'tower_top')!;
  scene.onEvent({ kind: 'use', trigger: 'tower_climb' });
  Object.assign(player, { x: top.position[0], z: top.position[2], up: top.position[1] });
  run(scene, 5);
};
/** The summit's timed nudges, in the order they come. */
const summitTimed = (wps.at(-2)!.talk ?? []).filter((t) => t.after !== undefined).sort((a, b) => a.after! - b.after!).map((t) => t.name);
const hikeTalk = wps.flatMap((w) => (w.talk ?? []).filter((t) => t.after === undefined && !t.edge).map((t) => t.name));
const lot = wps[0].bounds!;
const at = (s: number) => {
  const p = trailTrack.at(s);
  return { x: p.x, z: p.z };
};

describe('The Trail', () => {
  it('starts the player in the lot, held inside it, shows the way once Hank is done, and leads the hike once they reach the trail', () => {
    const { ctx, log, player, run } = fakeContext();
    const scene = new ScriptRun(ctx, trail);
    expect(player).toMatchObject({ x: wps[0].at[0], z: wps[0].at[1] });
    expect(log.bounds.at(-1)).toEqual(lot);
    run(scene, 2);
    expect(log.hints.filter(Boolean)).toEqual([]);
    run(scene, 6); // Hank's intro is done: the way onto the trail shows
    expect(log.heard).toEqual(['intro']);
    const hint = log.hints.at(-1)!;
    expect(hint.kind).toBe('walk');
    expect(hint.at).toEqual([wps[1].at[0], 0, wps[1].at[1]]);
    expect(hint.route!.length).toBeGreaterThan(4);
    Object.assign(player, { x: wps[1].at[0] + 1, z: wps[1].at[1] });
    run(scene, 0.1);
    expect(scene.index).toBe(1);
    expect(log.bounds.at(-1)).toBeNull();
    expect(log.hints.at(-1)).toBeNull();
    run(scene, 2000);
    // At the summit, under the tower: it ends only with the climb.
    expect(log.completed).toBe(false);
    expect(scene.index).toBe(wps.length - 2);
    expect(log.heard).toEqual(['intro', ...hikeTalk, ...summitTimed]);
    climb(scene, player, run);
    expect(log.completed).toBe(true);
    // Each cut fades only once the radio is quiet (one reached on foot first needs none).
    expect(log.cuts).toBeGreaterThan(0);
    expect(log.cuts).toBeLessThanOrEqual(wps.filter((w) => w.type === 'cut').length);
    expect(log.cutQuiet.every(Boolean)).toBe(true);
    expect(scene.index).toBe(wps.length - 1);
  });

  it('walks on through a cut while a question waits, and is held where a waypoint waits, looking where it says', () => {
    const { ctx, log, player, run } = fakeContext({ answer: false });
    const scene = new ScriptRun(ctx, trail, { waypoint: 1 });
    run(scene, 600);
    // Never answered: no fade; the walk goes on along the trail to the first waypoint that waits.
    const stop = wps.findIndex((w, i) => i > saying('cameras') && w.wait);
    expect(ctx.radio.choosing).toBe(true);
    expect(log.cuts).toBe(0);
    expect(scene.index).toBe(stop);
    expect(Math.hypot(player.x - wps[stop].at[0], player.z - wps[stop].at[1])).toBeLessThan(1);
    // Turned to the lake on the way to the cut, where the lake is looked at.
    const look = wps.findIndex((w) => w.look);
    const cue = new ScriptRun(fakeContext().ctx, trail, { waypoint: look + 1 });
    const v = cue.guide.view(), [ex, ez] = wps[look + 1].at;
    const [lx, , lz] = wps[look].look!;
    const toward = Math.atan2(lx - ex, lz - ez), seen = Math.atan2(v[0] - wps[look + 1].at[0], v[2] - wps[look + 1].at[1]);
    expect(Math.abs(Math.atan2(Math.sin(toward - seen), Math.cos(toward - seen)))).toBeLessThan(0.6);
    expect(log.looks.at(-1)).not.toBeNull();
  });

  it('hurries the player out of the lot, and points the way from the lot edge', () => {
    const { ctx, log, player, run } = fakeContext();
    const scene = new ScriptRun(ctx, trail);
    run(scene, 19);
    expect(log.heard).toContain('lotIdle');
    expect(log.heard).not.toContain('offTrail');
    // Against the lot's top corner (by the drive), away from the trail.
    Object.assign(player, { x: lot[0][0] * 0.9 + lot[7][0] * 0.1, z: lot[0][1] * 0.9 + lot[7][1] * 0.1 });
    run(scene, 8);
    expect(log.heard).toContain('offTrail');
    expect(log.completed).toBe(false);
  });

  it('turns the view to the summit after the cut there, and lets go once Hank has had his say', () => {
    const { ctx, log, run } = fakeContext();
    const k = wps.length - 2;
    const [x, up, z] = wps[k].look!;
    const scene = new ScriptRun(ctx, trail, { waypoint: k - 1 });
    run(scene, 1);
    expect(scene.index).toBe(k);
    expect(log.cuts).toBe(1);
    expect(log.looks.at(-1)).toEqual([x, surface(x, z) + up, z]);
    run(scene, 12);
    expect(log.heard).toContain('top');
    expect(log.looks.at(-1)).toBeNull();
  });

  it('can be played from a waypoint, skipping what comes before', () => {
    const { ctx, log, player, run } = fakeContext();
    const k = saying('lake');
    const scene = new ScriptRun(ctx, trail, { waypoint: k });
    expect(player).toMatchObject({ x: wps[k].at[0], z: wps[k].at[1] });
    expect(log.bounds.at(-1)).toBeNull();
    run(scene, 2000);
    climb(scene, player, run);
    expect(log.completed).toBe(true);
    expect(log.heard).toEqual(['lake', 'town', 'job', 'top', ...summitTimed]);
  });
});

describe('The Trail fits the world', () => {
  const { ctx } = fakeContext();

  it('goes on along the trail, every waypoint after the lot on it or near enough to be walked along it, in order, ending near its end', () => {
    // Up to the summit (the end is up the tower, after the climb).
    const hike = wps.length - 1;
    for (let i = 1; i < hike; i++) {
      // Within the route's snap, its legs follow the trail (easing out to a waypoint a little off it).
      expect(trailTrack.project(wps[i].at[0], wps[i].at[1]).d, `waypoint ${i}`).toBeLessThan(config.story.guide.snap);
      if (i > 1) expect(along(i), `waypoint ${i}`).toBeGreaterThan(along(i - 1));
    }
    expect(along(hike - 1)).toBeLessThan(trailTrack.length);
    // Every leg on the trail follows it: the route between two waypoints is as long as the trail between them, plus
    // at most the way out to and back from any just off it.
    const { route } = new ScriptRun(ctx, trail, { waypoint: 1 });
    const off = (i: number) => trailTrack.project(wps[i].at[0], wps[i].at[1]).d;
    for (let i = 1; i < hike - 1; i++) {
      const leg = route.at[i + 1] - route.at[i], on = along(i + 1) - along(i);
      expect(leg, `leg ${i}`).toBeGreaterThan(on - 0.5);
      expect(leg, `leg ${i}`).toBeLessThan(on + off(i) + off(i + 1) + 0.5);
    }
  });

  it('holds the player in the lot, with the way onto the trail open', () => {
    expect(wps[0].type).toBe('free');
    expect(pointInPolygon(wps[0].at[0], wps[0].at[1], lot)).toBe(true);
    // The first waypoint on the trail is in the lot, clear of its edge, and Hank does not call the player back there.
    expect(pointInPolygon(wps[1].at[0], wps[1].at[1], lot)).toBe(true);
    expect(edgeDistance(lot, wps[1].at[0], wps[1].at[1])).toBeGreaterThan(1);
    expect(config.story.guide.edgeClear).toBeGreaterThan(config.story.guide.reach + 2);
    // Not up the drive to the highway, nor far along the trail.
    const drive = ctx.path('lot_drive')!.points[0];
    expect(pointInPolygon(drive[0], drive[1], lot)).toBe(false);
    const on = at(20);
    expect(pointInPolygon(on.x, on.z, lot)).toBe(false);
  });

  it('puts the bench by the trail where the scene says', () => {
    const bench = worldDoc.props.find((p) => p.id === 'trail_bench')!;
    expect(bench).toBeDefined();
    const on = trailTrack.project(bench.position[0], bench.position[2]);
    expect(Math.abs(on.s - BENCH_AT)).toBeLessThan(3);
    expect(on.d).toBeLessThan(4);
  });

  it('looks right at each waypoint’s look on reaching it, close waypoints and all', () => {
    const track = (id: string) => (id === trail.path ? trailTrack : null);
    const yaw = (a: number[], b: number[]) => Math.atan2(b[0] - a[0], b[2] - a[2]);
    wps.forEach((w, i) => {
      if (!w.look) return;
      const v = waypointView(trail, i, track, surface);
      const target = [w.look[0], surface(w.look[0], w.look[2]) + w.look[1], w.look[2]];
      const off = Math.abs(Math.atan2(Math.sin(yaw(v.eye, v.at) - yaw(v.eye, target)), Math.cos(yaw(v.eye, v.at) - yaw(v.eye, target))));
      expect(off, `waypoint ${i + 1}`).toBeLessThan(0.02);
    });
  });

  it('reaches the tower, looking at it, holds the player on the summit until they climb it, and ends at the top of its stairs', () => {
    const tower = worldDoc.props.find((p) => p.type === 'lookoutTower')!;
    const end = wps[wps.length - 2];
    expect(end.type).toBe('free');
    expect(end.goal).toEqual({ use: 'tower_climb' });
    expect(end.talk![0].choices![0].reply.map((l) => l.text).join(' ')).toContain('Climb up');
    const b = end.bounds!;
    expect(pointInPolygon(end.at[0], end.at[1], b)).toBe(true);
    const [gx, , gz] = trig('tower_climb').position;
    expect(pointInPolygon(gx, gz, b)).toBe(true);
    const top = worldDoc.markers.find((m) => m.id === 'tower_top')!;
    const last = wps[wps.length - 1];
    expect(last.type).toBe('end');
    expect(Math.hypot(last.at[0] - top.position[0], last.at[1] - top.position[2])).toBeLessThan(0.5);
    expect(last.up).toBe(top.position[1]);
    expect(Math.hypot(end.at[0] - tower.position[0], end.at[1] - tower.position[2])).toBeLessThan(30);
    // Turned to the tower (its bearing; the look may be a far point up at its top).
    const bearing = (x: number, z: number) => Math.atan2(x - end.at[0], z - end.at[1]);
    const off = Math.abs(bearing(end.look![0], end.look![2]) - bearing(tower.position[0], tower.position[2]));
    expect(Math.min(off, 2 * Math.PI - off)).toBeLessThan((10 * Math.PI) / 180);
  });

  it('brings the lake into view while Hank asks about it, and looks at it', () => {
    const s = sampler;
    const k = saying('lake');
    const outline = worldDoc.lake!.outline;
    const cx = outline.reduce((a, p) => a + p[0], 0) / outline.length, cz = outline.reduce((a, p) => a + p[1], 0) / outline.length;
    // Some open water (the centre, and points halfway to the shore) in a clear line over the ground.
    const targets: Vec2[] = [[cx, cz], ...outline.map((p) => [(p[0] + cx) / 2, (p[1] + cz) / 2] as Vec2)];
    const sees = (px: number, pz: number) => {
      const eye = s.height(px, pz) + 1.7;
      return targets.some(([x, z]) => {
        if (s.waterDepth(x, z) <= 0) return false;
        const y = s.waterLevel!;
        for (let i = 1; i < 100; i++) {
          const f = i / 100;
          if (s.height(px + (x - px) * f, pz + (z - pz) * f) > eye + (y - eye) * f) return false;
        }
        return true;
      });
    };
    // Somewhere on the way from where he asks to the next waypoint.
    const from = along(k), to = along(k + 1);
    let seen = false;
    for (let d = from; d <= to && !seen; d += 2) seen = sees(at(d).x, at(d).z);
    expect(seen).toBe(true);
    const look = wps[saying('lake')].look!;
    expect(s.waterDepth(look[0], look[2])).toBeGreaterThan(0);
  });

  it('can see the town from where Dani says so, and looks at it', () => {
    const s = sampler;
    const k = saying('town');
    const [px, pz] = wps[k].at;
    const eye = s.height(px, pz) + 1.7;
    const area = worldDoc.areas.find((a) => a.id === 'town')!;
    const town = area.center!;
    const look = wps[k].look!;
    // The look lands in the town's square.
    expect(Math.max(Math.abs(look[0] - town[0]), Math.abs(look[2] - town[1]))).toBeLessThan(area.size / 2);
    // A clear line over the ground to the roofs (a few metres up) in the middle of town.
    const ty = s.height(town[0], town[1]) + 6;
    for (let i = 1; i < 400; i++) {
      const f = i / 400;
      expect(s.height(px + (town[0] - px) * f, pz + (town[1] - pz) * f), `${f}`).toBeLessThan(eye + (ty - eye) * f);
    }
  });
});

/** The scene files as saved. */
const sceneTexts = import.meta.glob<string>('../src/data/scenes/*.json', { query: '?raw', import: 'default', eager: true });

/** What a scene can name in the world: paths, art presets, fire scenes, vehicle spots, interactable triggers. */
const refs = {
  paths: new Set(worldDoc.paths.map((p) => p.id)),
  presets: new Set(Object.keys(presetFile.presets)),
  fires: new Set(fireScenes.map((f) => f.id)),
  spots: new Set(worldDoc.markers.filter((m) => m.kind === 'vehicleSpot').map((m) => m.id)),
  triggers: new Set(worldDoc.triggers.filter((t) => t.tags.includes('interact')).map((t) => t.id)),
  scenes: new Set(sceneFiles.map((f) => f.id)),
  actorSpots: new Set(worldDoc.markers.filter((m) => m.kind === 'actorSpawn').map((m) => m.id)),
};

describe('scene files', () => {
  const world = refs;

  it('are valid against the world, and saved as the editor saves them', () => {
    for (const f of sceneFiles) {
      expect(validateScene(f, world), f.id).toEqual([]);
      expect(sceneTexts[`../src/data/scenes/${f.id}.json`], `${f.id}: run it through formatScene`).toBe(formatScene(f));
      expect(sceneFromFile(f).id).toBe(f.id);
    }
  });

  it('reports what is wrong, and where', () => {
    const bad: SceneFile = structuredClone(trail);
    bad.path = 'nowhere';
    bad.pace = 16;
    const talk = (name: string) => bad.waypoints[saying(name)].talk!.find((t) => t.name === name)!;
    const [ci, gi] = [saying('cameras'), saying('goodTime')];
    const [cj, gj] = [wps[ci].talk!.findIndex((t) => t.name === 'cameras'), wps[gi].talk!.findIndex((t) => t.name === 'goodTime')];
    talk('cameras').lines[0].who = ' ';
    talk('cameras').choices!.push({ who: 'Dani', text: 'a', reply: [] }, { who: 'Dani', text: 'b', reply: [] }, { who: 'Dani', text: 'c', reply: [] });
    talk('goodTime').many = true;
    talk('goodTime').lines.push({ ...hank('(a beat) Old way.') }, { ...hank('Back.'), pause: -1 });
    bad.waypoints[1].talk = [{ name: 'cameras', lines: [hank('Again.')] }, { name: 'bad name', edge: true, lines: [] }];
    bad.waypoints[2].bounds = [[0, 0], [1, 1], [2, 0]];
    bad.waypoints[3].type = 'end';
    bad.waypoints[4].look = [1, 2] as unknown as [number, number, number];
    bad.waypoints[0].bounds = [[0, 0], [1, 1]];
    bad.waypoints[bad.waypoints.length - 1].type = 'walk';
    const errs = validateScene(bad, world);
    const has = (s: string) => expect(errs.some((e) => e.includes(s)), `${s} in\n${errs.join('\n')}`).toBe(true);
    has('path: no path "nowhere"');
    has('pace: 0.5 to 5 m/s');
    has(`waypoints[${ci}].talk[${cj}].lines[0]: no name`);
    has(`waypoints[${ci}].talk[${cj}].choices: one to three`);
    has(`waypoints[${gi}].talk[${gj}].many: needs choices`);
    const n = talk('goodTime').lines.length;
    has(`waypoints[${gi}].talk[${gj}].lines[${n - 2}].text: a pause is the line's pause (s), not "(a beat)"`);
    has(`waypoints[${gi}].talk[${gj}].lines[${n - 1}].pause: 0 or more seconds`);
    has('"cameras" is used twice');
    has('waypoints[1].talk[1].name: letters, digits');
    has('waypoints[1].talk[1]: nothing said');
    has('waypoints[1].talk[1]: at the edge needs bounds');
    has('waypoints[2].bounds: only a free waypoint');
    has('waypoints[3].type: only the last waypoint is the end');
    has('waypoints[4].look: [x, height, z]');
    has('waypoints[0].bounds: at least 3');
    has(`waypoints[${bad.waypoints.length - 1}].type: the last waypoint is the end`);
  });

  it('reports what is wrong with the world it sets and the goals, and where', () => {
    const f: SceneFile = {
      id: 'x',
      title: 'X',
      kind: 'scene',
      pace: 2,
      setup: { preset: 'teatime', fire: 'nope', engine: 'nowhere', lock: ['door'], colour: 1 } as never,
      waypoints: [
        { at: [0, 0], type: 'free', goal: { use: 'door' } },
        { at: [0, 0], type: 'walk', goal: { wait: 3 }, near: 2 },
        { at: [0, 0], type: 'free', goal: { look: [1, 2] } as never, set: { blend: 5 } },
        { at: [0, 0], type: 'free', goal: { sight: [1, 2], within: -1 }, talk: [{ name: 'm', miss: true, after: 2, lines: [hank('No.')] }] },
        { at: [0, 0], up: -1, type: 'free', goal: { use: 'tower_climb', wait: 2 } as never, talk: [{ name: 'n', miss: true, lines: [hank('No.')] }] },
        { at: [0, 0], type: 'end' },
      ],
    };
    const errs = validateScene(f, refs);
    const has = (s: string) => expect(errs.some((e) => e.includes(s)), `${s} in\n${errs.join('\n')}`).toBe(true);
    has('setup.preset: no art preset "teatime"');
    has('setup.fire: no fire scene "nope"');
    has('setup.engine: no vehicle spot "nowhere"');
    has('setup.lock[0]: no trigger "door"');
    has('setup.colour: not a setting');
    has('waypoints[0].goal.use: no trigger "door"');
    has('waypoints[1].goal: only a free waypoint');
    has('waypoints[1].near: more than 0 m, on a free waypoint');
    has('waypoints[2].goal.look: [x, height, z]');
    has('waypoints[2].set.blend: blends a preset');
    has('waypoints[3].goal.within: more than 0 degrees');
    has('waypoints[3].talk[0].miss: not with after or edge');
    has('waypoints[4].up: 0 or more metres');
    has('waypoints[4].goal: one of use, look, sight, wait');
    has('waypoints[4].talk[0].miss: needs a sight goal');
  });

  it('keeps a formatted file the same when read back', () => {
    const text = formatScene(trail);
    expect(JSON.parse(text)).toEqual(trail);
    expect(text).toContain('"lines": [{"who": "Hank", "text": "It\'s boots from here. I\'ll be on radio the whole way."}]');
  });
});

describe('waypoints', () => {
  /** Conversation `name` (q: a question). */
  const say = (name: string, more: Partial<Talk> = {}): Talk => ({
    name,
    lines: [hank(`${name.toUpperCase()}${name === 'q' ? '?' : '.'}`)],
    ...(name === 'q' ? { choices: [{ who: 'Dani', text: 'Yes.', reply: [] }] } : {}),
    ...more,
  });
  const base = (waypoints: SceneFile['waypoints']): SceneFile => ({
    id: 'test',
    title: 'Test',
    kind: 'scene',
    pace: 2,
    waypoints,
  });

  it('walks the player on in a straight line off any path, through a cut, to the end', () => {
    const { ctx, log, player, run } = fakeContext();
    const r = new ScriptRun(ctx, base([
      { at: [0, 0], type: 'walk', talk: [say('a')] },
      { at: [0, 20], type: 'cut', wait: true },
      { at: [100, 100], type: 'walk', talk: [say('b')] },
      { at: [100, 110], type: 'end' },
    ]));
    // Facing the way on.
    expect(log.placed[0]).toEqual([0, 0]);
    run(r, 1);
    expect(player.z).toBeGreaterThan(0.5);
    expect(Math.abs(player.x)).toBeLessThan(0.01);
    run(r, 30);
    expect(log.cuts).toBe(1);
    expect(log.placed[1]).toEqual([100, 100]);
    run(r, 30);
    expect(log.heard).toEqual(['a', 'b']);
    expect(log.completed).toBe(true);
    expect(player.z).toBeGreaterThan(109);
  });

  it('lets the player walk a free waypoint, at their own pace', () => {
    const { ctx, log, player, run, guide } = fakeContext();
    const r = new ScriptRun(ctx, base([
      { at: [0, 0], type: 'free', talk: [say('a', { after: 1 })] },
      { at: [0, 30], type: 'end' },
    ]));
    run(r, 0.5);
    expect(guide()).toBeNull();
    run(r, 2);
    expect(log.heard).toEqual(['a']);
    expect(guide()).toBeNull();
    run(r, 10);
    expect(r.index).toBe(0);
    Object.assign(player, { x: 0, z: 28 });
    run(r, 0.1);
    expect(r.index).toBe(1);
    run(r, 1);
    expect(log.completed).toBe(true);
  });

  /** A question left unanswered keeps the radio busy. */
  const busy = base;

  it('queues a waypoint’s talk behind a busy radio and walks on, or holds the player there when it waits', () => {
    for (const wait of [false, true]) {
      const { ctx, run, guide } = fakeContext({ answer: false });
      const r = new ScriptRun(ctx, busy([
        { at: [0, 0], type: 'walk', talk: [say('q')] },
        { at: [0, 20], type: 'walk', talk: [say('b')], ...(wait ? { wait: true } : {}) },
        { at: [0, 60], type: 'end' },
      ]));
      run(r, 40);
      expect(r.index, `wait ${wait}`).toBe(wait ? 1 : 2);
      expect(ctx.radio.has('b'), `wait ${wait}`).toBe(!wait);
      if (wait) expect(guide()?.speed).toBe(0);
      // Answered: the held one starts its talk and goes on.
      ctx.radio.chooseHighlighted();
      run(r, 40);
      expect(ctx.radio.has('b')).toBe(true);
    }
  });

  it('cuts as soon as the radio is quiet, walking on while it talks', () => {
    const { ctx, log, player, run, guide } = fakeContext({ answer: false });
    const r = new ScriptRun(ctx, busy([
      { at: [0, 0], type: 'walk', talk: [say('q')] },
      { at: [0, 10], type: 'cut' },
      { at: [0, 300], type: 'walk' },
      { at: [0, 310], type: 'end' },
    ]));
    run(r, 15);
    expect(r.index).toBe(1);
    expect(log.cuts).toBe(0);
    expect(guide()?.speed).toBeGreaterThan(0); // on along the way meanwhile
    expect(player.z).toBeGreaterThan(10);
    ctx.radio.chooseHighlighted();
    run(r, 3);
    expect(log.cuts).toBe(1);
    expect(log.cutQuiet).toEqual([true]);
    expect(r.index).toBe(2);
    expect(log.placed.at(-1)).toEqual([0, 300]);
  });
});

const DECK = config.buildings.lookout.deckHeight;
const towerProp = worldDoc.props.find((p) => p.type === 'lookoutTower')!;
const trig = (id: string) => worldDoc.triggers.find((t) => t.id === id)!;
/** A world point in the tower's own frame (+Z its front). */
const towerLocal = (x: number, z: number): Vec2 => {
  const r = towerProp.rotationY, dx = x - towerProp.position[0], dz = z - towerProp.position[2];
  return [dx * Math.cos(r) - dz * Math.sin(r), dx * Math.sin(r) + dz * Math.cos(r)];
};
/** Face the player toward a point (x, height above the ground, z). */
const faceToward = (player: { x: number; z: number; up: number; forward: [number, number, number] }, [x, up, z]: [number, number, number]) => {
  const ey = surface(player.x, player.z) + player.up + config.player.eyeHeight;
  const d = [x - player.x, surface(x, z) + up - ey, z - player.z];
  const l = Math.hypot(d[0], d[1], d[2]);
  player.forward = [d[0] / l, d[1] / l, d[2] / l];
};

describe('scene transitions', () => {
  const scene = (id: string, end: Partial<Waypoint> = {}): SceneFile => ({ id, title: id, kind: 'scene', pace: 2, waypoints: [{ at: [10, 10], type: 'end', ...end }] });
  const next = scene('next');
  const ending = (transition: 'here' | 'fade') => scene('from', { at: [0, 0], next: { scene: 'next', transition } });
  const ids = { ...refs, scenes: new Set(['from', 'next']) };

  it('goes on from its end to the scene it names: straight on where that one begins, after a fade from farther, or after a fade', () => {
    expect(followOn(ending('here'), next, [12, 11])).toBe('here');
    expect(followOn(ending('here'), next, [10 + config.story.chainReach + 1, 10])).toBe('fade');
    expect(followOn(ending('fade'), next, [10, 10])).toBe('fade');
    // An end with no next goes on to nothing (free roam), nor to a scene it does not name.
    expect(followOn(scene('from'), next, [10, 10])).toBeNull();
    expect(followOn(ending('here'), scene('other'), [10, 10])).toBeNull();
  });

  it('checks what follows: from the end only, a scene there is (not itself), a transition it knows', () => {
    expect(validateScene(ending('here'), ids)).toEqual([]);
    const has = (f: SceneFile, msg: string) => expect(validateScene(f, ids).join('\n')).toContain(msg);
    has(scene('from', { next: { scene: 'nowhere', transition: 'here' } }), 'waypoints[0].next.scene: no scene "nowhere"');
    has(scene('from', { next: { scene: 'from', transition: 'here' } }), 'waypoints[0].next.scene: not itself');
    has(scene('from', { next: { scene: 'next', transition: 'wipe' as never } }), 'waypoints[0].next.transition: one of here, fade');
    const f: SceneFile = { ...scene('from'), waypoints: [{ at: [0, 0], type: 'free', next: { scene: 'next', transition: 'here' } }, { at: [1, 1], type: 'end' }] };
    has(f, 'waypoints[0].next: only the end says what follows');
  });

  it('goes straight on without moving the player, blending its time of day in when its setup says', () => {
    const { ctx, log, player } = fakeContext();
    Object.assign(player, { x: 3, z: 4 });
    new ScriptRun(ctx, { ...next, setup: { preset: 'dusk', blend: 20 } }, { here: true });
    expect(player).toMatchObject({ x: 3, z: 4 });
    expect(log.world[0]).toMatchObject({ preset: 'dusk', blend: 20 });
    new ScriptRun(ctx, { ...next, setup: { preset: 'dusk', blend: 20 } });
    expect(log.world[1]).toMatchObject({ preset: 'dusk', blend: 0 });
  });
});

describe('free waypoints with goals', () => {
  const [gx, , gz] = trig('tower_climb').position;
  const top = worldDoc.markers.find((m) => m.id === 'tower_top')!;
  const SMOKE: Vec2 = [-360, -820];
  const file: SceneFile = {
    id: 'goals',
    title: 'Goals',
    kind: 'scene',
    pace: 2,
    setup: { lock: ['tower_descend'] },
    waypoints: [
      { at: [gx + 2, gz + 2], type: 'free', hint: true, goal: { use: 'tower_climb' } },
      { at: [top.position[0], top.position[2]], up: DECK, type: 'free', hint: true },
      { at: [102, -159.8], up: DECK, type: 'free', hint: true, goal: { look: [SMOKE[0], 200, SMOKE[1]] }, talk: [{ name: 'look', lines: [hank('Look.')] }] },
      { at: [102, -159.8], up: DECK, type: 'free', goal: { sight: SMOKE }, talk: [{ name: 'miss', miss: true, lines: [hank('Missed.')] }] },
      { at: [102, -159.8], up: DECK, type: 'cut', talk: [{ name: 'got', lines: [hank('Got {reading}.')] }] },
      { at: [102.5, -158], up: DECK, type: 'end' },
    ],
  };

  it('is valid', () => expect(validateScene(file, refs)).toEqual([]));

  it('goes on when its goal is met: an interaction used, a deck reached (not from under it), a look held, a reading on target', () => {
    const { ctx, log, player, run, guide } = fakeContext();
    const scene = new ScriptRun(ctx, file);
    expect(log.world[0]).toEqual({ preset: null, fire: null, engine: null, lock: ['tower_descend'], actors: { hank: null }, blend: 0 });
    run(scene, 1);
    // The way to something to use at the foot of the tower: a beacon, seen from afar.
    const [cx, , cz] = trig('tower_climb').position;
    expect(log.hints.at(-1)).toEqual({ kind: 'walk', at: [cx, 0, cz], route: [file.waypoints[0].at, [cx, cz]], routeUp: undefined });
    scene.onEvent({ kind: 'use', trigger: 'tower_descend' });
    run(scene, 0.2);
    expect(scene.index).toBe(0);
    scene.onEvent({ kind: 'use', trigger: 'tower_climb' });
    Object.assign(player, { x: top.position[0], z: top.position[2], up: DECK });
    run(scene, 0.2);
    expect(scene.index).toBe(1);
    // Up on the deck the way on is a glow there, not a beacon.
    run(scene, 0.5);
    expect(log.hints.at(-1)).toMatchObject({ kind: 'spot', at: [102, DECK + config.story.hint.spot.height, -159.8] });
    // Under the cab, on the ground: not there yet.
    Object.assign(player, { x: 102, z: -159.8, up: 0 });
    run(scene, 0.5);
    expect(scene.index).toBe(1);
    player.up = DECK;
    run(scene, 0.1);
    expect(scene.index).toBe(2);
    // Looking at the smoke already: it counts only once the radio is quiet, and held a moment.
    faceToward(player, [SMOKE[0], 200, SMOKE[1]]);
    run(scene, 0.5);
    expect(scene.index).toBe(2);
    run(scene, 5);
    expect(log.heard).toContain('look');
    expect(scene.index).toBe(3);
    // Readings: off the smoke, Hank says so (each time); on it, the scene goes on, the reading said back.
    const target = azimuth(102, -159, SMOKE[0], SMOKE[1]);
    scene.onEvent({ kind: 'reading', bearing: Math.round(target + 40), x: 102, z: -159 });
    run(scene, 4);
    scene.onEvent({ kind: 'reading', bearing: Math.round(target - 30), x: 102, z: -159 });
    run(scene, 4);
    expect(log.heard.filter((h) => h.startsWith('miss~'))).toEqual(['miss~1', 'miss~2']);
    expect(scene.index).toBe(3);
    scene.onEvent({ kind: 'reading', bearing: Math.round(target + 2), x: 102, z: -159 });
    run(scene, 0.1);
    expect(scene.index).toBe(4);
    // A cut from a free waypoint: the player is not walked meanwhile.
    expect(guide()).toBeNull();
    run(scene, 20);
    expect(log.texts).toContain(`Got ${formatBearing(target + 2)}.`);
    expect(log.cuts).toBe(1);
    expect(log.completed).toBe(true);
    expect(guide()).toBeNull();
    // Free roam again: every interaction works.
    expect(log.world.at(-1)).toEqual({ lock: [] });
  });

  it('counts a look while the asking line is still up, anywhere along the column, but not well off it', () => {
    const { ctx, log, player, run } = fakeContext({ read: false });
    const scene = new ScriptRun(ctx, file, { waypoint: 2 });
    // Looking at the column's foot, low over the land (the goal's point is higher up it).
    faceToward(player, [SMOKE[0] + 200, 40, SMOKE[1]]);
    run(scene, 4);
    expect(scene.index).toBe(2); // well off to the side
    faceToward(player, [SMOKE[0], 40, SMOKE[1]]);
    run(scene, 4);
    expect(log.hints).toContainEqual(expect.objectContaining({ kind: 'look' })); // shown with the line still up
    expect(scene.index).toBe(3);
    expect(ctx.radio.view).toMatchObject({ line: { text: 'Look.' } }); // never read on
  });

  it('puts the world as it is by the waypoint it starts at, and the player up on the deck', () => {
    const { ctx, log, player } = fakeContext();
    new ScriptRun(ctx, file, { waypoint: 2 });
    expect(log.world[0]).toMatchObject({ lock: ['tower_descend'], blend: 0 });
    expect(player).toMatchObject({ x: 102, z: -159.8, up: DECK });
  });

  it('goes on from where the player stands when it runs on from another scene', () => {
    const { ctx, log, player } = fakeContext();
    Object.assign(player, { x: 5, z: 5 });
    new ScriptRun(ctx, file, { here: true });
    expect(log.placed).toEqual([]);
    expect(player).toMatchObject({ x: 5, z: 5 });
  });
});

const smoke = sceneFiles.find((f) => f.id === 'first-smoke')!;
const sw = smoke.waypoints;
const goalIndex = (kind: 'use' | 'look' | 'sight' | 'wait', what?: string) => sw.findIndex((w) => w.goal && kind in w.goal && (what === undefined || (w.goal as Record<string, unknown>)[kind] === what));

describe('First Smoke fits the world', () => {
  const lk = config.buildings.lookout;
  const reportScene = fireScenes.find((f) => f.id === worldBefore(smoke, goalIndex('sight')).fire)!;

  it('comes after the Trail, straight on from the top of the stairs where the climb ends it', () => {
    expect(sceneOrder.indexOf('first-smoke')).toBe(sceneOrder.indexOf('trail') + 1);
    expect(trail.waypoints.at(-1)!.next).toEqual({ scene: 'first-smoke', transition: 'here' });
    const top = worldDoc.markers.find((m) => m.id === 'tower_top')!;
    expect(followOn(trail, smoke, [top.position[0], top.position[2]])).toBe('here');
    expect(sw[0].up).toBe(top.position[1]);
    expect(worldBefore(smoke, 0).preset).toBe(worldDoc.defaultArtPreset);
  });

  it('keeps everything after the climb up on the deck: the catwalk, then inside the cab, the way down locked', () => {
    const L = lookoutLayout(lk);
    for (let i = 0; i < sw.length; i++) {
      expect(sw[i].up, `waypoint ${i}`).toBe(DECK);
      const [lx, lz] = towerLocal(sw[i].at[0], sw[i].at[1]);
      const reach = i === 0 ? lk.deckHalf : lk.cabHalf - 0.5;
      expect(worldBefore(smoke, i).lock).toContain('tower_descend');
      expect(Math.max(Math.abs(lx), Math.abs(lz)), `waypoint ${i} in tower space`).toBeLessThan(reach);
      expect(worldBefore(smoke, i + 1).lock).toContain('tower_descend');
    }
    // Into the cab by its door: the waypoint inside is close to it.
    const [dx, dz] = L.doorCentre;
    const [ix, iz] = towerLocal(sw[1].at[0], sw[1].at[1]);
    expect(Math.hypot(ix - dx, iz - dz)).toBeLessThan(1.5);
  });

  it('cuts to dusk with smoke over the big hill, and the light goes at the end', () => {
    const cut = sw.findIndex((w) => w.type === 'cut');
    expect(worldBefore(smoke, cut + 1)).toMatchObject({ preset: worldDoc.defaultArtPreset, fire: null });
    expect(sw[cut + 1].set).toEqual({ preset: 'dusk', fire: 'smoke-report' });
    expect(sw.at(-1)!.set).toMatchObject({ preset: 'night' });
    expect(sw.at(-1)!.set!.blend).toBeGreaterThan(60);
  });

  it('locks the fire finder until Hank asks for it', () => {
    const use = goalIndex('use', 'tower_firefinder');
    for (let i = 0; i <= use; i++) expect(worldBefore(smoke, i).lock).toContain('tower_firefinder');
    expect(worldBefore(smoke, use + 1).lock).not.toContain('tower_firefinder');
    expect(worldBefore(smoke, use + 1).lock).toContain('tower_descend');
  });

  it('has Dani see the smoke first, the way to it shown, then call it in to Hank', () => {
    const k = goalIndex('look');
    expect(sw[k].hint).toBe(true);
    const first = sw[k].talk!.find((t) => t.after === undefined && !t.edge)!;
    expect(first.lines.every((l) => l.who === 'Dani')).toBe(true);
    expect(sw[k + 1].talk![0].lines[0].who).toBe('Dani');
    // The bed is in the cab.
    expect(lk.interior.models.some((m) => m.model === 'furniture_bed')).toBe(true);
  });

  it('asks for a look at the smoke and a reading on it, the column the fire scene puts up, about 325 from the finder', () => {
    const look = sw[goalIndex('look')].goal as { look: [number, number, number] };
    const sight = sw[goalIndex('sight')].goal as { sight: Vec2; within?: number };
    const col = reportScene.columns!.find((c) => c.position[0] === sight.sight[0] && c.position[1] === sight.sight[1]);
    expect(col).toBeDefined();
    expect([look.look[0], look.look[2]]).toEqual(sight.sight);
    expect(look.look[1]).toBeLessThan(col!.height!);
    const [fx, , fz] = trig('tower_firefinder').position;
    expect(formatBearing(azimuth(fx, fz, sight.sight[0], sight.sight[1]))).toBe('325');
    // A reading only has to land on the column itself.
    const halfWidth = (Math.atan2(col!.radius!, Math.hypot(sight.sight[0] - fx, sight.sight[1] - fz)) * 180) / Math.PI;
    expect(sight.within ?? config.story.finder.within).toBeLessThanOrEqual(halfWidth + 0.5);
    // The finder is to be used before the reading.
    expect(goalIndex('use', 'tower_firefinder')).toBe(goalIndex('sight') - 1);
  });

  it('shows the column over the land from the cab, out of the windows by the door', () => {
    const [fx, , fz] = trig('tower_firefinder').position;
    const [sx, sz] = (sw[goalIndex('sight')].goal as { sight: Vec2 }).sight;
    const eye = surface(fx, fz) + DECK + config.player.eyeHeight;
    const ty = sampler.height(sx, sz) + 30;
    for (let t = 0.03; t < 1; t += 0.005) {
      const x = fx + (sx - fx) * t, z = fz + (sz - fz) * t;
      expect(eye + (ty - eye) * t, `at ${t.toFixed(3)}`).toBeGreaterThan(sampler.height(x, z));
    }
    // The door is on the right wall: the smoke is within 45 degrees of the way it faces.
    const r = towerProp.rotationY;
    const doorFaces = azimuth(0, 0, Math.cos(r), -Math.sin(r));
    const off = Math.abs(((azimuth(fx, fz, sx, sz) - doorFaces + 540) % 360) - 180);
    expect(off).toBeLessThan(45);
  });

  it('plays through: into the cab, the smoke, the finder, a miss, the reading, the report', () => {
    const { ctx, log, player, run } = fakeContext();
    const scene = new ScriptRun(ctx, smoke);
    const [fx, , fz] = trig('tower_firefinder').position;
    const SMOKE = (sw[goalIndex('sight')].goal as { sight: Vec2 }).sight;
    const target = azimuth(fx, fz, SMOKE[0], SMOKE[1]);
    let missed = false;
    for (let step = 0; step < 400 && !log.completed; step++) {
      run(scene, 1);
      const i = scene.index, w = sw[i], g = w.goal;
      if (i === 0) Object.assign(player, { x: sw[1].at[0], z: sw[1].at[1] });
      else if (g && 'look' in g) faceToward(player, g.look);
      else if (g && 'use' in g && log.hints.at(-1)) {
        // Once shown the way to it.
        player.using = g.use;
        scene.onEvent({ kind: 'use', trigger: g.use });
      } else if (g && 'sight' in g && ctx.radio.idle) {
        scene.onEvent({ kind: 'reading', bearing: Math.round(missed ? target : target + 30), x: fx, z: fz });
        missed = true;
      }
    }
    expect(log.completed).toBe(true);
    expect(log.cuts).toBe(1);
    const talks = sceneTalks(smoke).map((t) => t.talk);
    const arriving = talks.filter((t) => t.after === undefined && !t.edge && !t.miss).map((t) => t.name);
    expect(log.heard.filter((h) => arriving.includes(h))).toEqual(arriving);
    expect(log.heard).toContain('miss~1');
    // Up in the cab, the fire finder is marked with a glow at it.
    expect(log.hints).toContainEqual({ kind: 'spot', at: trig('tower_firefinder').position });
    expect(log.texts).toContain(`Smoke, bearing ${formatBearing(target)}.`);
    expect(log.texts.some((t) => t.includes('{'))).toBe(false);
    expect(log.world.some((c) => c.preset === 'dusk' && c.fire === 'smoke-report')).toBe(true);
    expect(log.world.at(-1)).toEqual({ lock: [] });
  });
});

describe('pages', () => {
  const o = { readBase: 1, readPerChar: 0, readMax: 2, choiceDelay: 0.5 };

  it('shows each page once it has been read, its colour carried on to the pages after it', () => {
    const r = new PageReader(o);
    expect(r.idle).toBe(true);
    r.start([{ text: 'One.', color: '#111111' }, { text: 'Two.' }, { text: 'Three.', color: '#222222' }]);
    expect(r.view).toMatchObject({ text: 'One.', color: '#111111', choices: null, ready: false });
    expect(r.advance()).toBe(false); // not read yet
    r.update(1);
    expect(r.advance()).toBe(true);
    expect(r.view).toMatchObject({ text: 'Two.', color: '#111111', ready: false });
    r.update(1);
    r.advance();
    expect(r.view).toMatchObject({ text: 'Three.', color: '#222222' });
    r.update(1);
    r.advance();
    expect(r.idle).toBe(true);
    expect(r.view).toBeNull();
  });

  it('waits for an answer, keeps it under the page’s name, and reads the answer’s own pages next', () => {
    const r = new PageReader(o);
    const taken: [string, number][] = [];
    r.onChoice = (name, i) => taken.push([name, i]);
    r.start([{ text: 'Pick.', name: 'pick', color: '#333333', choices: [{ text: 'A.', then: ['After A.'] }, { text: 'B.', then: ['After B.', 'More B.'] }] }, { text: 'End.' }]);
    expect(r.view).toMatchObject({ choices: ['A.', 'B.'], highlight: 0 });
    expect(r.advance()).toBe(false); // an answer, not Space alone
    expect(r.choose(1)).toBe(false); // not shown long enough
    r.update(0.5);
    expect(r.step(1)).toBe(true);
    expect(r.view).toMatchObject({ highlight: 1 });
    expect(r.step(1)).toBe(true);
    expect(r.view).toMatchObject({ highlight: 0 }); // round from the last to the first
    r.step(-1);
    expect(r.chooseHighlighted()).toBe(true);
    expect(taken).toEqual([['pick', 1]]);
    const seen: string[] = [];
    while (!r.idle) {
      seen.push(r.view!.text);
      expect(r.view!.color).toBe('#333333');
      r.update(1);
      r.advance();
    }
    expect(seen).toEqual(['After B.', 'More B.', 'End.']);
  });

  it('types an answer with words of its own into the sentence, the page staying up until it is read', () => {
    const r = new PageReader({ ...o, typePerChar: 0.1 });
    r.start([
      { text: 'You were studying…', name: 'major', choices: [{ text: 'Nursing.', fill: 'nursing.', then: ['After.'] }, { text: 'Still undecided.', fill: '… still undecided.' }] },
      { text: 'End.' },
    ]);
    const index = r.view!.index;
    r.update(0.5);
    r.choose(0);
    expect(r.view).toMatchObject({ text: 'You were studying nursing.', choices: null, index, shown: 'You were studying '.length, ready: false });
    r.update(0.45);
    expect(r.view!.shown).toBe('You were studying nurs'.length);
    expect(r.advance()).toBe(false);
    r.update(0.4 + o.readBase);
    expect(r.view!.ready).toBe(true);
    r.advance();
    expect(r.view!.text).toBe('After.');
    const k = new PageReader(o);
    k.start([{ text: 'You were studying…', name: 'major', choices: [{ text: 'Still undecided.', fill: '… still undecided.' }] }]);
    k.update(0.5);
    k.choose(0);
    expect(k.view!.text).toBe('You were studying… still undecided.');
  });

  it('holds a waypoint (its conversations and what follows) until they are read', () => {
    const { ctx, log, pages, run } = fakeContext({ read: false });
    const f: SceneFile = {
      id: 'p', title: 'P', kind: 'scene', pace: 2,
      waypoints: [{ at: [0, 0], type: 'end', pages: [{ text: 'Words.' }], talk: [{ name: 'after', lines: [{ who: 'A', text: 'Hi.' }] }] }],
    };
    expect(validateScene(f)).toEqual([]);
    const scene = new ScriptRun(ctx, f);
    run(scene, 5);
    expect(pages.view).toMatchObject({ text: 'Words.' });
    expect(log.heard).toEqual([]);
    expect(log.completed).toBe(false);
    pages.advance();
    run(scene, 5);
    expect(log.heard).toEqual(['after']);
  });

  it('are checked: text, colours, up to three answers, a name for a page with answers, used once', () => {
    const f = (pages: unknown): SceneFile => ({ id: 'p', title: 'P', kind: 'scene', pace: 2, waypoints: [{ at: [0, 0], type: 'end', pages: pages as never, talk: [{ name: 'dup', lines: [{ who: 'A', text: 'Hi.' }] }] }] });
    const errs = (pages: unknown) => validateScene(f(pages)).join('\n');
    expect(errs([{ text: 'Fine.', color: '#102030' }])).toBe('');
    expect(errs([])).toContain('a list of pages');
    expect(errs([{ text: ' ' }])).toContain('no text');
    expect(errs([{ text: 'x', color: 'red' }])).toContain('#rrggbb');
    expect(errs([{ text: 'x', choices: [{ text: 'a' }] }])).toContain('has a name');
    expect(errs([{ text: 'x', name: 'n' }])).toContain('only a page with choices');
    expect(errs([{ text: 'x', name: 'dup', choices: [{ text: 'a' }] }])).toContain('used twice');
    expect(errs([{ text: 'x', name: 'n', choices: [1, 2, 3, 4].map((i) => ({ text: `${i}` })) }])).toContain('one to three');
  });
});

describe('drive and out goals, people, in person', () => {
  const base = (goal: Waypoint['goal']): SceneFile => ({ id: 'g', title: 'G', kind: 'scene', pace: 2, waypoints: [{ at: [0, 0], type: 'free', goal }, { at: [0, 0], type: 'end' }] });

  it('goes on once the engine is driven to the place, with the player at the wheel', () => {
    const { ctx, stage, player, run } = fakeContext();
    const scene = new ScriptRun(ctx, base({ drive: [50, 0], within: 4 }));
    stage.engine = { x: 48, z: 1 };
    run(scene, 0.5);
    expect(scene.index).toBe(0); // not driving: pushed there, or someone else at the wheel
    player.driving = true;
    run(scene, 0.5);
    expect(scene.index).toBe(1);
  });

  it('goes on once the fire area is out (or gone)', () => {
    const { ctx, stage, run } = fakeContext();
    stage.fires.set('a', { x: 3, z: 4, burning: true });
    const scene = new ScriptRun(ctx, base({ out: 'a' }));
    run(scene, 1);
    expect(scene.index).toBe(0);
    stage.fires.set('a', { x: 3, z: 4, burning: false });
    run(scene, 0.1);
    expect(scene.index).toBe(1);
  });

  it('names engine parts and people as things to use, and people only at actorSpawn markers', () => {
    const f = (goal: Waypoint['goal'], set?: Waypoint['set']): SceneFile => ({ ...base(goal), waypoints: [{ ...base(goal).waypoints[0], set }, base(goal).waypoints[1]] });
    expect(validateScene(f({ use: 'engine:reel' }), refs)).toEqual([]);
    expect(validateScene(f({ use: 'actor:hank' }), refs)).toEqual([]);
    expect(validateScene(f({ use: 'actor:nobody' }), refs).join()).toContain('no trigger');
    expect(validateScene(f({ out: '' }), refs).join()).toContain('a fire area id');
    expect(validateScene(f({ drive: [1, 2], within: -1 }), refs).join()).toContain('more than 0 m');
    expect(validateScene(f(undefined, { actors: { hank: 'hank_bay' } }), refs)).toEqual([]);
    expect(validateScene(f(undefined, { actors: { hank: 'engine_yard' } }), refs).join()).toContain('no actorSpawn marker');
    expect(validateScene(f(undefined, { actors: { nobody: null } }), refs).join()).toContain('no such person');
  });

  it('keeps people where they were put, waypoint to waypoint', () => {
    const f: SceneFile = {
      id: 'a', title: 'A', kind: 'scene', pace: 2, setup: { actors: { hank: 'hank_bay' } },
      waypoints: [{ at: [0, 0], type: 'walk' }, { at: [1, 0], type: 'walk', set: { fire: null } }, { at: [2, 0], type: 'end', set: { actors: { hank: null } } }],
    };
    expect(worldBefore(f, 0).actors).toEqual({ hank: 'hank_bay' });
    expect(worldBefore(f, 2).actors).toEqual({ hank: 'hank_bay' });
    expect(worldBefore(f, 3).actors).toEqual({ hank: null });
  });

  it('says a conversation in person when the scene says so', () => {
    const r = new RadioQueue(config.story.radio);
    r.enqueue({ id: 'face', lines: [{ who: 'Hank', text: 'Hi.' }], inPerson: true });
    r.update(10);
    expect(r.view).toMatchObject({ kind: 'line', inPerson: true });
  });
});

const prologue = sceneFiles.find((f) => f.id === 'prologue')!;
const orientation = sceneFiles.find((f) => f.id === 'orientation')!;
const ow = orientation.waypoints;
const marker = (id: string) => worldDoc.markers.find((m) => m.id === id)!;

describe('the Prologue and Orientation', () => {
  it('open the campaign, in order, each running on into the next', () => {
    expect(sceneOrder.slice(0, 4)).toEqual(['prologue', 'orientation', 'trail', 'first-smoke']);
    const at = prologue.waypoints.at(-1)!.at;
    // The prologue's pages fade onto the station, where Orientation begins: straight on.
    expect(followOn(prologue, orientation, at)).toBe('here');
    expect(prologue.setup).toEqual(orientation.setup);
    expect(followOn(orientation, trail, ow.at(-1)!.at)).toBe('fade');
  });

  it('reads the prologue through, every answer kept, and ends where Orientation starts', () => {
    const { ctx, log, run } = fakeContext();
    const flags: Record<string, unknown> = {};
    ctx.pages.onChoice = (name, i) => (flags[name] = i);
    const scene = new ScriptRun(ctx, prologue);
    run(scene, 400);
    expect(log.completed).toBe(true);
    const named = prologue.waypoints.flatMap((w) => w.pages ?? []).filter((p) => p.choices).map((p) => p.name);
    expect(Object.keys(flags)).toEqual(named);
    // The first answer's own page was read.
    expect(log.texts).toContain(prologue.waypoints[0].pages![2].choices![0].then![0]);
    expect(log.texts.at(-1)).toBe('Today is your first day.');
    // An answer types itself into the sentence.
    expect(log.texts).toContain('You were studying nursing.');
  });

  it('stands Hank in the empty bay, clear of the engine', () => {
    const L = firehouseLayout(config.buildings.firehouse);
    const [sx, , sz] = worldDoc.props.find((p) => p.id === 'fire_station')!.position;
    const bay = marker('hank_bay').position;
    const [lx, lz] = [bay[0] - sx, bay[2] - sz];
    expect(lx > L.inner.x0 && lx < L.inner.x1 && lz > L.inner.z0 && lz < L.inner.z1).toBe(true);
    // In front of the first bay's door, well clear of the engine in the second.
    expect(Math.abs(lx - L.doors[0].x)).toBeLessThan(1);
    expect(Math.abs(lx - L.engine.x)).toBeGreaterThan(config.vehicles.fireEngine.bodyWidth / 2 + 1.5);
    expect(marker('hank_bay').kind).toBe('actorSpawn');
  });

  it('is all talk: go to Hank, hear about the town, the dry, and the cameras, and never touch the engine or the fire', () => {
    const goals = ow.flatMap((w) => (w.goal ? [Object.values(w.goal)[0]] : []));
    expect(goals).toEqual(['actor:hank']);
    const world = worldBefore(orientation, ow.length);
    expect(world.engine).toBe('engine_station');
    expect(world.fire ?? null).toBeNull();
    expect(sceneTalks(orientation).map((t) => t.talk.name)).toEqual(expect.arrayContaining(['welcome', 'town', 'dry', 'cameras']));
  });

  it('plays through: Hank, the town, the dry, cut off by the call, then the trail', () => {
    const { ctx, log, run } = fakeContext();
    const scene = new ScriptRun(ctx, orientation);
    for (let step = 0; step < 600 && !log.completed; step++) {
      run(scene, 1);
      const g = ow[scene.index].goal;
      if (g && ctx.radio.idle && 'use' in g) scene.onEvent({ kind: 'use', trigger: g.use });
    }
    expect(log.completed).toBe(true);
    const arriving = sceneTalks(orientation).map((t) => t.talk).filter((t) => t.after === undefined && !t.edge && !t.miss).map((t) => t.name);
    expect(log.heard.filter((h) => arriving.includes(h))).toEqual(arriving);
    // The orientation breaks off mid-sentence for the phone, and ends on the way to the trailhead.
    expect(log.texts.join(' ')).toMatch(/what I want you to do is—/);
    expect(log.heard.indexOf('drills')).toBeLessThan(log.heard.indexOf('cameras'));
    expect(log.texts.join(' ')).toMatch(/drive you to the trailhead/);
    expect(log.texts.at(-1)).toMatch(/when the cameras are back/);
  });

  it('cuts Hank’s call short as he is talked to, offers him no more, and walks Dani up to him, held while he talks', () => {
    const { ctx, log, player, run } = fakeContext({ read: false, answer: false });
    const scene = new ScriptRun(ctx, orientation);
    run(scene, 4);
    expect(ctx.radio.view?.conversation).toBe('callOut'); // still up, waiting for Space
    // E on Hank from the doorway.
    Object.assign(player, { x: -1036.8, z: 81.2 });
    scene.onEvent({ kind: 'use', trigger: 'actor:hank' });
    run(scene, 0.1);
    expect(ctx.radio.view?.conversation).not.toBe('callOut');
    expect(log.world.some((c) => c.lock?.includes('actor:hank'))).toBe(true);
    // Walked up to him; there, held still (not walked on to the doors) while he talks, the view on him.
    run(scene, 8);
    const spot = ow[2].at;
    expect(scene.index).toBe(2);
    expect(Math.hypot(player.x - spot[0], player.z - spot[1])).toBeLessThan(0.6);
    expect(ctx.radio.idle).toBe(false);
    const view = log.looks.at(-1)!, eye = [player.x, player.z];
    const hank = marker('hank_bay').position;
    const off = Math.atan2(hank[0] - eye[0], hank[2] - eye[1]) - Math.atan2(view[0] - eye[0], view[2] - eye[1]);
    expect(Math.abs(Math.atan2(Math.sin(off), Math.cos(off)))).toBeLessThan(0.1);
  });

  it('moves Hank to the doors behind Dani, out of sight as she looks at the hills, and turns her to him for the call', () => {
    const door = marker('hank_door').position;
    expect(marker('hank_door').kind).toBe('actorSpawn');
    const at = ow.findIndex((w) => w.set?.actors?.hank === 'hank_door');
    const w = ow[at];
    expect(w.type).toBe('walk');
    expect(w.stay).toBe(true);
    // Well behind the view out at the hills (past the soft look limit and half the field of view).
    const toHank = Math.atan2(door[0] - w.at[0], door[2] - w.at[1]);
    const toHills = Math.atan2(w.look![0] - w.at[0], w.look![2] - w.at[1]);
    const off = Math.abs(Math.atan2(Math.sin(toHank - toHills), Math.cos(toHank - toHills)));
    expect(off).toBeGreaterThan(config.story.view.yaw + (55 * Math.PI) / 180);
    // The call: looking at him, where he now stands.
    const end = ow.at(-1)!;
    expect([end.look![0], end.look![2]]).toEqual([door[0], door[2]]);
  });

  it('says all of Hank’s lines in person', () => {
    for (const t of sceneTalks(orientation)) expect(t.talk.inPerson, t.talk.name).toBe(true);
  });
});

describe('Fire on the Hill (an extra)', () => {
  const hill = sceneFiles.find((f) => f.id === 'fire-on-the-hill')!;
  const blaze = fireScenes.find((f) => f.id === 'camp-blaze')!;
  const start = hill.waypoints[0].at;
  const area = (id: string) => blaze.areas.find((a) => a.id === id)!;
  const centre = (id: string): Vec2 => {
    const s = area(id).shape;
    if (s.kind === 'circle') return s.center as Vec2;
    const pts = s.points as Vec2[];
    return [pts.reduce((t, p) => t + p[0], 0) / pts.length, pts.reduce((t, p) => t + p[1], 0) / pts.length];
  };
  const dist = (a: Vec2, b: Vec2) => Math.hypot(a[0] - b[0], a[1] - b[1]);

  it('sets up a smoky sky, the camp ablaze and the engine, then leaves the player free', () => {
    expect(hill.kind).toBe('extra');
    expect(hill.setup).toEqual({ preset: 'smokeOrange', fire: 'camp-blaze', engine: 'engine_staging' });
    const { ctx, log, run } = fakeContext();
    run(new ScriptRun(ctx, hill), 2);
    expect(log.completed).toBe(true);
    expect(log.placed[0]).toEqual(start);
    expect(log.world[0]).toMatchObject(hill.setup!);
  });

  it('burns the landing cabin and the hill above it, with burned ground behind', () => {
    expect(area('landing-cabin').state).toBe('burning');
    expect(area('hill').state).toBe('burning');
    expect(area('burned-back').state).toBe('burned');
    // Behind: the burned ground lies past the burning hill, seen from the start.
    expect(dist(start, centre('burned-back'))).toBeGreaterThan(dist(start, centre('hill')) + 100);
  });

  it('starts in the Fire Camp beside the engine, clear of the fire', () => {
    const camp = worldDoc.areas.find((a) => a.id === 'fire-camp')!;
    expect(Math.max(Math.abs(start[0] - camp.center![0]), Math.abs(start[1] - camp.center![1]))).toBeLessThan(camp.size / 2);
    const spot = marker('engine_staging').position;
    const d = dist(start, [spot[0], spot[2]]);
    expect(d).toBeGreaterThan(config.vehicles.fireEngine.bodyWidth / 2 + 1);
    expect(d).toBeLessThan(10);
    for (const a of blaze.areas.filter((q) => q.state === 'burning')) expect(dist(start, centre(a.id)), a.id).toBeGreaterThan(40);
  });
});
