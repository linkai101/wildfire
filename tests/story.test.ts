import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { FREE_ROAM, SAVE_KEY, complete, emptySave, loadSave, pickScene, unlocked, writeSave } from '../src/story/campaign';
import { buildRoute } from '../src/story/guide';
import { PathTrack, type Vec2 } from '../src/story/pathProgress';
import { RadioQueue, leadingBeat, type Conversation } from '../src/story/radio';
import { arriveFade, edgePointer, mote, moteCount, type SceneHint } from '../src/story/hints';
import type { SceneContext, SceneMarker } from '../src/story/scene';
import { sceneOrder, scenes } from '../src/story/scenes';
import { sceneFiles } from '../src/story/scenes';
import { edgeDistance, formatScene, validateScene, type SceneFile, type Talk } from '../src/story/sceneFile';
import { ScriptRun, sceneFromFile } from '../src/story/sceneScript';
import { waypointView } from '../src/editor/sceneEdit';
import { pointInPolygon } from '../src/world/playArea';
import { HeightSampler, resampleSpline } from '../src/world/HeightSampler';
import { worldSite } from '../src/world/worldDef';
import { worldLevel } from '../src/world/worldDoc';
import { maps, world, worldDoc } from './worldData';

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

const fast = { gap: 1, lineGap: 0.5, beat: 1, longBeat: 2, readBase: 1, readPerChar: 0, readMax: 5, talkBase: 1, talkPerChar: 0, choiceDelay: 0.5 };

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

  it('pauses for a leading beat, and does not show it', () => {
    expect(leadingBeat('(a long beat) Okay.', fast)).toEqual({ pause: 2, text: 'Okay.' });
    expect(leadingBeat('Yeah. (a beat) That.', fast)).toEqual({ pause: 0, text: 'Yeah. (a beat) That.' });
    const r = new RadioQueue(fast);
    r.enqueue({ id: 'a', lines: [hank('One.'), hank('(a beat) Two.')] });
    r.update(1.1);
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
    expect(r.view).toEqual({ kind: 'choices', conversation: 'ask', line: hank('Two?'), options: ['Yes.', 'No.'], highlight: 0, ready: false });
    expect(r.activity).toBe('choosing');
    expect(r.choose(0)).toBe(false); // too soon: a stray key does not answer
    r.update(0.5);
    expect(r.choose(5)).toBe(false); // no such choice
    expect(r.choose(0)).toBe(true);
    expect(r.choose(1)).toBe(false); // already answered
    expect(r.view).toEqual({ kind: 'line', conversation: 'ask', line: { who: 'Dani', text: 'Yes.' }, ready: false, auto: true });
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
    expect(r.view).toEqual({ kind: 'choices', conversation: 'many', line: null, options: ['A?', 'B?'], highlight: 0, ready: false });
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

  it('picks an answer with a number key, and sends the one picked', () => {
    const r = new RadioQueue({ ...fast, gap: 0, done: '(Done.)' });
    expect(r.highlight(1)).toBe(false); // no choices
    r.enqueue(many);
    r.update(0);
    expect(r.view).toMatchObject({ highlight: 0 }); // the first to begin with
    expect(r.highlight(2)).toBe(false); // no such option
    expect(r.highlight(1)).toBe(true);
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
    expect(new Set(sceneOrder).size).toBe(scenes.length);
  });
});

const site = worldSite(world, maps, { basinMargin: config.height.basinMargin });
const sampler = new HeightSampler(worldLevel(worldDoc, site.span), config.height, site.basin);
const surface = (x: number, z: number) => Math.max(sampler.height(x, z), sampler.waterLevel ?? -Infinity);


/** A SceneContext over the real world (paths, markers, ground), with the player moved by the walk it is given, or by the test. */
function fakeContext(opts: { answer?: boolean } = {}) {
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
  };
  const player = { x: 0, z: 0, speed: 0 };
  let guide: { x: number; z: number; speed: number } | null = null;
  const ctx = {
    time: 0,
    player: () => ({ ...player }),
    height: surface,
    path: (id: string) => tracks.get(id) ?? null,
    marker: (id: string) => markers.get(id) ?? null,
    radio,
    setBounds: (b: Vec2[] | null) => void log.bounds.push(b),
    walk: (g: typeof guide) => void (guide = g),
    look: (at: [number, number, number] | null) => void log.looks.push(at),
    place: (x: number, z: number) => void (Object.assign(player, { x, z }), log.placed.push([x, z])),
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
      scene.update(dt);
      const v = radio.view;
      if (v && !log.heard.includes(v.conversation)) log.heard.push(v.conversation);
      if (v?.kind === 'choices' && opts.answer !== false) radio.choose(0);
      else if (v?.kind === 'line') radio.advance();
    }
  };
  return { ctx, log, player, run, guide: () => guide };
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
    expect(log.completed).toBe(true);
    expect(log.heard).toEqual(['intro', ...hikeTalk]);
    // Each cut fades only once the radio is quiet (one reached on foot first needs none).
    expect(log.cuts).toBeGreaterThan(0);
    expect(log.cuts).toBeLessThanOrEqual(wps.filter((w) => w.type === 'cut').length);
    expect(log.cutQuiet.every(Boolean)).toBe(true);
    expect(scene.index).toBe(wps.length - 1);
    expect(scene.guide.s).toBeGreaterThan(scene.route.at[wps.length - 1] - 1);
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

  it('can be played from a waypoint, skipping what comes before', () => {
    const { ctx, log, player, run } = fakeContext();
    const k = saying('lake');
    const scene = new ScriptRun(ctx, trail, { waypoint: k });
    expect(player).toMatchObject({ x: wps[k].at[0], z: wps[k].at[1] });
    expect(log.bounds.at(-1)).toBeNull();
    run(scene, 2000);
    expect(log.completed).toBe(true);
    expect(log.heard).toEqual(['lake', 'town', 'job', 'top']);
  });
});

describe('The Trail fits the world', () => {
  const { ctx } = fakeContext();

  it('goes on along the trail, every waypoint after the lot on it or near enough to be walked along it, in order, ending near its end', () => {
    for (let i = 1; i < wps.length; i++) {
      // Within the route's snap, its legs follow the trail (easing out to a waypoint a little off it).
      expect(trailTrack.project(wps[i].at[0], wps[i].at[1]).d, `waypoint ${i}`).toBeLessThan(config.story.guide.snap);
      if (i > 1) expect(along(i), `waypoint ${i}`).toBeGreaterThan(along(i - 1));
    }
    expect(along(wps.length - 1)).toBeLessThan(trailTrack.length);
    // Every leg on the trail follows it: the route between two waypoints is as long as the trail between them, plus
    // at most the way out to and back from any just off it.
    const { route } = new ScriptRun(ctx, trail, { waypoint: 1 });
    const off = (i: number) => trailTrack.project(wps[i].at[0], wps[i].at[1]).d;
    for (let i = 1; i < wps.length - 1; i++) {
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

  it('ends within sight of the tower, looking at it', () => {
    const tower = worldDoc.props.find((p) => p.type === 'lookoutTower')!;
    const end = wps[wps.length - 1];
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

describe('scene files', () => {
  const world = { paths: new Set(worldDoc.paths.map((p) => p.id)) };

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
