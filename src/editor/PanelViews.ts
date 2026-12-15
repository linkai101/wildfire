/**
 * The scene editor's sidebars, laid out like a design tool's. The left one
 * lists the waypoints in order (drag to reorder; the player's view and play
 * from here on each row). The right one edits what is selected: a waypoint
 * (the player's view and play from here, its position, how the player goes
 * on, what happens if the radio is busy, what it says, with each
 * conversation's lines and answers, a look cue, bounds, a hint, what
 * takes the player on, changes to the world), or with nothing selected, the
 * scene itself (with the world it begins in). Each view returns its content; the editor
 * rebuilds them on a structural change. Help is in tooltips, not captions.
 */
import { config } from '../config';
import type { Choice, Line } from '../story/radio';
import { goalKind, type ConversationData, type Goal, type SceneFile, type Talk, type Transition, type Waypoint, type WorldState } from '../story/sceneFile';
import { icon, type IconName } from './icons';
import { answerName, freeTalkName, lineName, setType, squareAround } from './sceneEdit';
import { LEG_COLORS } from './SceneOverlay';
import { button, checkbox, field, h, numInput, opts, section, segmented, select, textArea, textInput } from './ui';

export type Selection = { kind: 'wp'; index: number } | null;

/** What the sidebars share with the editor. */
export interface EditorCtx {
  file: SceneFile;
  /** Level path ids (trails, roads). */
  paths: string[];
  /** Art presets, fire scenes, vehicle spots and interactable triggers, by id. */
  presets: string[];
  fires: string[];
  spots: string[];
  triggers: string[];
  /** Every scene (what an end can go on to), by id and title. */
  scenes: { id: string; title: string }[];
  readonly sel: Selection;
  select(s: Selection): void;
  /** Something was edited. Structural: the sidebars are rebuilt (an item added, removed or retyped). */
  changed(structural?: boolean): void;
  /** Play a conversation over the radio, here in the editor. */
  preview(conversation: Talk): void;
  /** The player's view at a waypoint: where they stand, looking where the scene would. */
  viewFrom(i: number): void;
  /** Play the scene from a waypoint. */
  playFrom(i: number): void;
  remove(i: number): void;
  move(from: number, to: number): void;
  /** Where a new look target goes for a waypoint (x, z): a little way on along the route. */
  lookSpot(i: number): [number, number];
}

const TYPE_LABEL: Record<Waypoint['type'], string> = { walk: 'Walk', free: 'Free', cut: 'Cut', end: 'End' };
const TYPE_ICON: Record<Waypoint['type'], IconName> = { walk: 'walk', free: 'free', cut: 'cut', end: 'end' };
const TYPE_HELP: Record<Waypoint['type'], string> = {
  walk: 'The player is walked to the next waypoint, along the path where both are on it.',
  free: 'The player walks to the next waypoint themselves.',
  cut: 'A fade to the next waypoint as soon as the radio is quiet; until then the player walks on.',
  end: 'The scene ends here, once the radio is quiet.',
};
const HEAR = 'Hear it (Space goes on; the up and down arrows pick an answer, Space sends it; Esc stops)';

/** Conversations folded shut in the waypoint panel. */
const folded = new WeakSet<Talk>();

const badge = (w: Waypoint, n: number) => h('span', { class: 'se-dot-ico', text: String(n), style: `background:${LEG_COLORS[w.type]}` });

/** What a waypoint does, as small icons. */
function marks(w: Waypoint): HTMLElement {
  const m = h('span', { class: 'se-marks' });
  if (w.wait) m.append(icon('wait'));
  if (w.look) m.append(icon('eye'));
  if (w.bounds) m.append(icon('bounds'));
  if (w.hint) m.append(icon('hint'));
  return m;
}

// --- Left: the waypoints -------------------------------------------------

export function leftPanel(ctx: EditorCtx): HTMLElement[] {
  return [h('div', { class: 'se-list-head', text: 'Waypoints' }), h('div', { class: 'se-scroll' }, waypointLayers(ctx))];
}

/** The waypoints in order, as layers: click to select, double-click for the player's view, drag to reorder. */
function waypointLayers(ctx: EditorCtx): HTMLElement {
  const list = h('div', { class: 'se-layers' });
  let dragging = -1;
  ctx.file.waypoints.forEach((w, i) => {
    const sel = ctx.sel?.kind === 'wp' && ctx.sel.index === i;
    const talk = (w.talk ?? []).map((t) => t.name).join(', ');
    const row = h(
      'div',
      { class: `se-layer-row ${sel ? 'sel' : ''}`, title: `${TYPE_LABEL[w.type]}: ${TYPE_HELP[w.type]}${talk ? `\nSays: ${talk}` : ''}` },
      badge(w, i + 1),
      h('span', { class: 'se-type-ico' }, icon(TYPE_ICON[w.type])),
      h('span', { class: 'se-layer-sub' }, talk ? h('span', { class: 'se-layer-name', text: talk }) : h('span', { text: TYPE_LABEL[w.type] })),
      marks(w),
      h(
        'span',
        { class: 'se-row-act' },
        button('', () => ctx.viewFrom(i), { kind: 'icon', icon: 'eye', title: 'Player view here' }),
        button('', () => ctx.playFrom(i), { kind: 'icon', icon: 'play', title: 'Play from here' }),
      ),
    );
    row.draggable = true;
    row.addEventListener('click', () => ctx.select({ kind: 'wp', index: i }));
    row.addEventListener('dblclick', () => ctx.viewFrom(i));
    row.addEventListener('dragstart', (e) => {
      dragging = i;
      e.dataTransfer?.setData('text/plain', String(i));
    });
    const after = (e: DragEvent) => e.offsetY > row.clientHeight / 2;
    row.addEventListener('dragover', (e) => {
      if (dragging < 0) return;
      e.preventDefault();
      row.classList.toggle('drop-after', after(e));
      row.classList.toggle('drop-before', !after(e));
    });
    row.addEventListener('dragleave', () => row.classList.remove('drop-before', 'drop-after'));
    row.addEventListener('drop', (e) => {
      e.preventDefault();
      row.classList.remove('drop-before', 'drop-after');
      if (dragging < 0) return;
      let to = i + (after(e) ? 1 : 0);
      if (dragging < to) to -= 1;
      ctx.move(dragging, to);
      dragging = -1;
    });
    list.append(row);
  });
  return list;
}

// --- Right: what is selected ----------------------------------------------

export function rightPanel(ctx: EditorCtx): HTMLElement {
  const s = ctx.sel;
  const body = s?.kind === 'wp' && ctx.file.waypoints[s.index] ? waypointProps(ctx, s.index) : sceneProps(ctx);
  return h('div', { class: 'se-scroll' }, body);
}

function waypointProps(ctx: EditorCtx, i: number): HTMLElement {
  const f = ctx.file, w = f.waypoints[i];
  const last = i === f.waypoints.length - 1;
  const out = h('div');

  out.append(
    section(
      `Waypoint ${i + 1}`,
      [button('', () => ctx.remove(i), { kind: 'icon', icon: 'trash', title: 'Delete (Delete)', disabled: f.waypoints.length <= 1 })],
      h(
        'div',
        { class: 'se-actions' },
        button('Player view', () => ctx.viewFrom(i), { icon: 'eye', title: 'See what the player sees here, and aim the look' }),
        button('Play from here', () => ctx.playFrom(i), { kind: 'primary', icon: 'play', title: 'Play the scene from this waypoint (Esc comes back)' }),
      ),
      h(
        'div',
        { class: 'se-row' },
        numInput(w.at[0], (v) => ((w.at[0] = v), ctx.changed()), { label: 'X', step: 0.5 }),
        numInput(w.at[1], (v) => ((w.at[1] = v), ctx.changed()), { label: 'Z', step: 0.5 }),
        numInput(w.up ?? 0, (v) => {
          if (v > 0) w.up = v;
          else delete w.up;
          ctx.changed();
        }, { label: 'Up', step: 0.5, min: 0, title: 'Standing on a floor this high above the ground (a lookout’s deck), m' }),
      ),
    ),
  );

  out.append(
    section(
      'Then',
      [],
      last
        ? h('div', { class: 'se-seg', title: TYPE_HELP.end }, button('End', () => {}, { kind: 'on', icon: 'end' }))
        : segmented(w.type as 'walk' | 'free' | 'cut', [
            { value: 'walk', label: 'Walk', title: TYPE_HELP.walk, icon: 'walk' },
            { value: 'free', label: 'Free', title: TYPE_HELP.free, icon: 'free' },
            { value: 'cut', label: 'Cut', title: TYPE_HELP.cut, icon: 'cut' },
          ], (t) => {
            setType(w, t);
            ctx.changed(true);
          }),
    ),
  );

  out.append(
    section(
      'If the radio is busy',
      [],
      segmented(w.wait ? 'wait' : 'queue', [
        { value: 'queue', label: 'Queue', icon: 'queue', title: 'Arriving while the radio talks, this waypoint’s conversations play after it, and the walk goes on' },
        { value: 'wait', label: 'Wait', icon: 'wait', title: 'Arriving while the radio talks, the player stops here until it is quiet; then this waypoint’s conversations start' },
      ], (v) => {
        if (v === 'wait') w.wait = true;
        else delete w.wait;
        ctx.changed(true);
      }),
      ...(w.type === 'walk'
        ? [
            checkbox(!!w.stay, (on) => {
              if (on) w.stay = true;
              else delete w.stay;
              ctx.changed(true);
            }, 'Stays while it talks', 'The player is held here until this waypoint’s conversations are over, then walked on'),
          ]
        : []),
    ),
  );

  const rows = w.talk ?? [];
  out.append(
    section(
      'Says',
      [
        button('', () => {
          w.talk = [...rows, newTalk(f)];
          ctx.changed(true);
        }, { kind: 'icon', icon: 'plus', title: 'Start a conversation here' }),
      ],
      ...rows.map((t, j) => talkCard(ctx, w, t, j)),
    ),
  );

  out.append(
    section(
      'Look',
      [
        w.look ? button('', () => ctx.viewFrom(i), { kind: 'icon', icon: 'aim', title: 'Aim it in the player view' }) : null,
        w.look
          ? button('', () => (delete w.look, ctx.changed(true)), { kind: 'icon', icon: 'minus', title: 'Stop turning the view (it looks down the way ahead)' })
          : button('', () => {
              const [x, z] = ctx.lookSpot(i);
              w.look = [x, 1.5, z];
              ctx.changed(true);
            }, { kind: 'icon', icon: 'plus', title: 'Turn the view to a point here and on the way to the next waypoint (drag the violet pin, or aim it in the player view)' }),
      ],
      w.look
        ? h(
            'div',
            { class: 'se-row' },
            numInput(w.look[0], (v) => ((w.look![0] = v), ctx.changed()), { label: 'X', step: 1 }),
            numInput(w.look[2], (v) => ((w.look![2] = v), ctx.changed()), { label: 'Z', step: 1 }),
            numInput(w.look[1], (v) => ((w.look![1] = v), ctx.changed()), { label: 'H', step: 0.5, title: 'Metres above the ground (or the water) there' }),
          )
        : null,
    ),
  );

  if (w.type === 'free')
    out.append(
      section(
        'Bounds',
        [
          w.bounds
            ? button('', () => {
                delete w.bounds;
                for (const t of w.talk ?? []) delete t.edge;
                ctx.changed(true);
              }, { kind: 'icon', icon: 'minus', title: 'Let the player go anywhere' })
            : button('', () => ((w.bounds = squareAround(w.at, 24)), ctx.changed(true)), { kind: 'icon', icon: 'plus', title: 'Hold the player in an area until they reach the next waypoint (drag its corners; drag a midpoint to add one; Alt-click one to remove it)' }),
        ],
        w.bounds ? h('div', { class: 'se-muted', text: `${w.bounds.length} corners` }) : null,
      ),
      section(
        'Hint',
        [],
        checkbox(!!w.hint, (v) => {
          if (v) w.hint = true;
          else delete w.hint;
          ctx.changed(true);
        }, 'Show the way on', 'A beacon at the next waypoint and motes along the way (or a glow at what to use, the pointer to what to look at), once the radio is quiet after the first talk here'),
      ),
      goalSection(ctx, w),
    );
  out.append(worldSection(ctx, w.set, (s) => {
    if (s) w.set = s;
    else delete w.set;
  }, false));
  if (w.type === 'end') out.append(nextSection(ctx, w));
  return out;
}

/** The end: what follows the scene (another scene, straight on or after a fade; or free roam). */
function nextSection(ctx: EditorCtx, w: Waypoint): HTMLElement {
  const others = ctx.scenes.filter((s) => s.id !== ctx.file.id);
  return section(
    'Then',
    [],
    field(
      'Scene',
      select(w.next?.scene ?? '', [{ value: '', label: 'Free roam' }, ...others.map((s) => ({ value: s.id, label: s.title }))], (v) => {
        if (v) w.next = { scene: v, transition: w.next?.transition ?? 'fade' };
        else delete w.next;
        ctx.changed(true);
      }, { class: 'se-grow', title: 'The scene that follows this one when it ends (or free roam)' }),
    ),
    w.next
      ? field(
          'How',
          select(w.next.transition, [
            { value: 'here', label: 'Straight on, from here' },
            { value: 'fade', label: 'After a fade' },
          ], (v) => ((w.next!.transition = v as Transition), ctx.changed()), { class: 'se-grow', title: `Straight on from where the player is (no fade; if they are more than ${config.story.chainReach} m from where it begins, after a fade), or after a fade with the player put where it begins` }),
        )
      : null,
  );
}

const GOAL_LABEL = { walk: 'Walk to the next', use: 'Use something', look: 'Look at a point', sight: 'Fire finder reading', wait: 'A while passing', drive: 'Drive the engine there', out: 'A fire put out' } as const;
const GOAL_HELP = 'What takes the player on to the next waypoint: walking there; using an interaction (an engine part, a person); looking at a point (once the radio is quiet); a fire finder reading on a place; a while passing, with the radio quiet; driving the engine to a place; or a fire area put out';

/** A free waypoint: what takes the player on. */
function goalSection(ctx: EditorCtx, w: Waypoint): HTMLElement {
  const kind = w.goal ? goalKind(w.goal) : 'walk';
  const set = (g: Goal | null) => {
    if (g) {
      w.goal = g;
      delete w.near;
    } else delete w.goal;
    if (!(g && 'sight' in g)) for (const t of w.talk ?? []) delete t.miss;
    ctx.changed(true);
  };
  const [lx, lz] = ctx.lookSpot(ctx.file.waypoints.indexOf(w));
  const fresh: Record<keyof typeof GOAL_LABEL, () => Goal | null> = {
    walk: () => null,
    use: () => ({ use: ctx.triggers[0] ?? '' }),
    look: () => ({ look: [lx, 1.5, lz] }),
    sight: () => ({ sight: [lx, lz] }),
    wait: () => ({ wait: 10 }),
    drive: () => ({ drive: [lx, lz] }),
    out: () => ({ out: '' }),
  };
  const g = w.goal as Record<string, unknown> | undefined;
  const fields: (HTMLElement | null)[] = [];
  if (kind === 'walk')
    fields.push(numInput(w.near, (v) => {
      if (v > 0) w.near = v;
      else delete w.near;
      ctx.changed();
    }, { label: 'm', step: 0.1, min: 0, placeholder: String(config.story.guide.reach), title: 'The next counts as reached this near (m); blank: the usual' }));
  if (kind === 'use') fields.push(select(String(g!.use), opts(ctx.triggers), (v) => ((g!.use = v), ctx.changed()), { class: 'se-grow', title: 'The interaction to use' }));
  if (kind === 'out') fields.push(textInput(String(g!.out), (v) => ((g!.out = v.trim()), ctx.changed()), { class: 'se-grow', placeholder: 'Fire area id', title: 'A fire area of the scene’s fire (src/data/fire-scenes.json), by id' }));
  if (kind === 'look' || kind === 'sight' || kind === 'drive') {
    const pt = (kind === 'look' ? g!.look : kind === 'sight' ? g!.sight : g!.drive) as number[];
    const zi = kind === 'look' ? 2 : 1;
    fields.push(
      numInput(pt[0], (v) => ((pt[0] = v), ctx.changed()), { label: 'X', step: 1 }),
      numInput(pt[zi], (v) => ((pt[zi] = v), ctx.changed()), { label: 'Z', step: 1 }),
      kind === 'look'
        ? numInput(pt[1], (v) => ((pt[1] = v), ctx.changed()), { label: 'H', step: 1, title: 'Metres above the ground there' })
        : numInput(g!.within as number | undefined, (v) => {
            if (v > 0) g!.within = v;
            else delete g!.within;
            ctx.changed();
          }, kind === 'sight'
            ? { label: '°', step: 0.5, min: 0, placeholder: String(config.story.finder.within), title: 'How near the bearing to the place a reading must be (degrees)' }
            : { label: 'm', step: 0.5, min: 0, placeholder: String(config.story.goal.driveWithin), title: 'How near the place the engine must come (m)' }),
    );
  }
  if (kind === 'wait') fields.push(numInput(g!.wait as number, (v) => ((g!.wait = Math.max(0, v)), ctx.changed()), { label: 's', step: 1, min: 0, title: 'Seconds here, with the radio quiet' }));
  return section(
    'Goes on when',
    [],
    select(kind, Object.entries(GOAL_LABEL).map(([value, label]) => ({ value, label })), (v) => set(fresh[v as keyof typeof GOAL_LABEL]()), { class: 'se-grow', title: GOAL_HELP }),
    fields.length ? h('div', { class: 'se-row' }, ...fields) : null,
  );
}

/** The world: as the scene begins (`setup`: left out is the default) or changed at a waypoint (`set`: left out stays). */
function worldSection(ctx: EditorCtx, state: WorldState | undefined, put: (s: WorldState | undefined) => void, setup: boolean): HTMLElement {
  const s: WorldState = { ...(state ?? {}) };
  const save = (structural = true) => {
    for (const k of Object.keys(s) as (keyof WorldState)[]) if (s[k] === undefined) delete s[k];
    put(Object.keys(s).length ? s : undefined);
    ctx.changed(structural);
  };
  const KEEP = '@keep', NONE = '@none';
  const pick = (none: string, list: string[]) => [
    ...(setup ? [] : [{ value: KEEP, label: 'As it is' }]),
    { value: NONE, label: none },
    ...opts(list),
  ];
  const val = (v: string | null | undefined) => (v === undefined ? (setup ? NONE : KEEP) : v === null ? NONE : v);
  const read = (v: string): string | null | undefined => (v === KEEP ? undefined : v === NONE ? (setup ? undefined : null) : v);
  const row = (label: string, title: string, key: 'preset' | 'fire' | 'engine', none: string, list: string[]) =>
    field(label, select(val(s[key]), pick(none, list), (v) => {
      s[key] = read(v);
      if (key === 'preset' && s.preset === undefined) delete s.blend;
      save();
    }, { class: 'se-grow', title }));
  return section(
    setup ? 'The world' : 'Changes the world',
    [],
    row('Time', 'The art preset: the time of day', 'preset', 'The world’s default', ctx.presets),
    !setup && s.preset !== undefined
      ? field('Blend', numInput(s.blend ?? 0, (v) => {
          if (v > 0) s.blend = v;
          else delete s.blend;
          save(false);
        }, { label: 's', step: 5, min: 0, title: 'Seconds the time of day takes to change (0: at once)' }))
      : null,
    row('Fire', 'A fire scene (src/data/fire-scenes.json)', 'fire', 'No fire', ctx.fires),
    row('Engine', 'The fire engine at a vehicle spot', 'engine', 'Off the map', ctx.spots),
    field(
      'Locked',
      ...(setup || s.lock !== undefined
        ? [
            textInput((s.lock ?? []).join(', '), (v) => {
              const ids = v.split(',').map((x) => x.trim()).filter(Boolean);
              s.lock = setup && !ids.length ? undefined : ids;
              save(false);
            }, { class: 'se-grow', placeholder: setup ? 'Nothing' : 'Nothing (every one works)', title: `Interactions that do not work, by trigger id, comma-separated: ${ctx.triggers.join(', ')}` }),
          ]
        : []),
      setup
        ? null
        : checkbox(s.lock !== undefined, (on) => {
            s.lock = on ? [] : undefined;
            save();
          }, 'Change', 'Change which interactions do not work, from here on'),
    ),
  );
}

/** One conversation a waypoint starts: its name, when, and (unfolded) its lines and answers. */
function talkCard(ctx: EditorCtx, w: Waypoint, t: Talk, j: number): HTMLElement {
  const when = t.edge ? 'edge' : t.miss ? 'miss' : t.after !== undefined ? 'after' : 'arrive';
  const sight = !!w.goal && 'sight' in w.goal;
  const whens = [
    { value: 'arrive', label: 'On arrival' },
    { value: 'after', label: 'After a while' },
    ...(w.bounds ? [{ value: 'edge', label: 'At the edge' }] : []),
    ...(sight ? [{ value: 'miss', label: 'On a missed reading' }] : []),
  ];
  const open = !folded.has(t);
  const toggle = button('', () => {
    if (open) folded.add(t);
    else folded.delete(t);
    ctx.changed(true);
  }, { kind: 'icon', icon: open ? 'down' : 'right', title: open ? 'Fold' : 'Show its lines' });
  return h(
    'div',
    { class: 'se-card' },
    h(
      'div',
      { class: 'se-card-head' },
      toggle,
      talkName(ctx, t),
      button('', () => ctx.preview(t), { kind: 'icon', icon: 'ear', title: HEAR }),
      button('', () => {
        const said = t.lines.some((l) => l.text.trim()) || !!t.choices?.length;
        if (said && !confirm(`Delete the conversation "${t.name}"?`)) return;
        w.talk!.splice(j, 1);
        if (!w.talk!.length) delete w.talk;
        ctx.changed(true);
      }, { kind: 'icon', icon: 'trash', title: 'Delete the conversation' }),
    ),
    h(
      'div',
      { class: 'se-row', style: 'padding:0 6px 6px 28px' },
      select(when, whens, (v) => {
        delete t.edge;
        delete t.after;
        delete t.miss;
        if (v === 'edge') t.edge = true;
        if (v === 'miss') t.miss = true;
        if (v === 'after') t.after = 10;
        ctx.changed(true);
      }, { title: 'On arriving; once the player has been here so long (and the radio is quiet); when they keep at the edge of the bounds; or each time a fire finder reading misses' }),
      t.after !== undefined ? numInput(t.after, (v) => ((t.after = Math.max(0, v)), ctx.changed()), { step: 0.5, min: 0, label: 's', title: 'Seconds after arriving' }) : null,
      checkbox(!!t.inPerson, (on) => {
        if (on) t.inPerson = true;
        else delete t.inPerson;
        ctx.changed();
      }, 'In person', 'Said face to face, not over the radio (no radio on screen)'),
    ),
    open ? h('div', { class: 'se-card-body' }, ...conversationBody(ctx, t)) : null,
  );
}

function newTalk(f: SceneFile): Talk {
  return { name: freeTalkName(f), lines: [{ who: lineName(f), text: '' }] };
}

/** A conversation's name (unique in the scene; a name taken already is refused). */
function talkName(ctx: EditorCtx, t: Talk): HTMLInputElement {
  const input = textInput(t.name, (v) => {
    v = v.trim().replace(/\s+/g, '_');
    const taken = ctx.file.waypoints.some((w) => w.talk?.some((o) => o !== t && o.name === v));
    if (!v || taken) input.value = t.name;
    else if (v !== t.name) {
      t.name = v;
      ctx.changed(true);
    }
  }, { class: 'se-grow se-talk-name', title: 'Its name (unique in the scene)' });
  return input;
}

/** A speaker's name, typed in. */
const nameInput = (ctx: EditorCtx, l: Line | Choice) =>
  textInput(l.who, (v) => ((l.who = v.trim()), ctx.changed()), { class: 'se-name', placeholder: 'Name', title: 'The name shown with the line' });

/** Lines, editable: who says it and what. */
function linesView(ctx: EditorCtx, lines: Line[]): HTMLElement {
  const box = h('div');
  lines.forEach((l, i) => {
    box.append(
      // Two rows: who, the pause before it and the buttons; then what is said, the full width.
      h(
        'div',
        { class: 'se-line-block' },
        h(
          'div',
          { class: 'se-line se-line-head' },
          nameInput(ctx, l),
          h('span', { class: 'se-grow' }),
          h('span', { class: 'se-line-pause-label', text: 'Pause' }),
          numInput(l.pause, (v) => {
            if (v > 0) l.pause = Math.round(v * 10) / 10;
            else delete l.pause;
            ctx.changed();
          }, { step: 0.1, min: 0, label: 's', placeholder: '0', title: 'Silence before the line, on top of the usual gap (a beat: about 1 s; a long one: about 2 s)' }),
          button('', () => (([lines[i - 1], lines[i]] = [lines[i], lines[i - 1]]), ctx.changed(true)), { kind: 'icon', icon: 'up', title: 'Move up', disabled: i === 0 }),
          button('', () => (lines.splice(i, 1), ctx.changed(true)), { kind: 'icon', icon: 'minus', title: 'Remove' }),
        ),
        textArea(l.text, (v) => ((l.text = v), ctx.changed()), { placeholder: 'What is said' }),
      ),
    );
  });
  box.append(button('Line', () => (lines.push({ who: lines.at(-1)?.who ?? lineName(ctx.file), text: '' }), ctx.changed(true)), { kind: 'small', icon: 'plus', title: 'Add a line' }));
  return box;
}

/** A conversation's lines and answers. */
function conversationBody(ctx: EditorCtx, c: ConversationData): HTMLElement[] {
  const f = ctx.file;
  const choices = c.choices ?? [];
  return [
    h('div', { class: 'se-sub', text: 'Lines' }),
    linesView(ctx, c.lines),
    h(
      'div',
      { class: 'se-row', style: 'margin:8px 0 0' },
      h('span', { class: 'se-sub se-grow', style: 'margin:0', text: 'Answers' }),
      choices.length
        ? checkbox(!!c.many, (v) => {
            if (v) c.many = true;
            else delete c.many;
            ctx.changed(true);
          }, 'More than one', 'After the first, the answers come back after each reply, less the ones asked, with “Continue” to go on. Off: the player picks one.')
        : null,
      choices.length < 3 ? button('', () => ((c.choices = [...choices, { who: answerName(f), text: '', reply: [] }]), ctx.changed(true)), { kind: 'icon', icon: 'plus', title: 'Add an answer (the player picks one with the up and down arrows)' }) : null,
    ),
    ...choices.map((ch, i) =>
      h(
        'div',
        { class: 'se-answer' },
        h(
          'div',
          { class: 'se-line' },
          h('span', { class: 'se-kw', text: String(i + 1) }),
          nameInput(ctx, ch),
          textArea(ch.text, (v) => ((ch.text = v), ctx.changed()), { placeholder: 'What the player answers' }),
          button('', () => {
            choices.splice(i, 1);
            if (!choices.length) delete c.choices;
            ctx.changed(true);
          }, { kind: 'icon', icon: 'minus', title: 'Remove the answer' }),
        ),
        linesView(ctx, ch.reply),
      ),
    ),
  ];
}

/** Nothing selected: the scene itself. */
function sceneProps(ctx: EditorCtx): HTMLElement {
  const f = ctx.file;
  const { minPace, maxPace } = config.story.guide;
  const walk = config.player.walkSpeed;
  return h(
    'div',
    {},
    section(
      'Scene',
      [],
      field('File', h('span', { class: 'se-muted', text: `scenes/${f.id}.json` })),
      field('Title', textInput(f.title, (v) => ((f.title = v), ctx.changed()), { class: 'se-grow' })),
    ),
    section(
      'Walking',
      [],
      field(
        'Path',
        select(f.path ?? '', [{ value: '', label: 'None (straight lines)' }, ...opts(ctx.paths)], (v) => {
          if (v) f.path = v;
          else delete f.path;
          ctx.changed(true);
        }, { class: 'se-grow', title: 'A leg follows this path where both its waypoints are on it' }),
      ),
      field(
        'Pace',
        numInput(f.pace, (v) => ((f.pace = Math.round(Math.min(maxPace, Math.max(minPace, v)) * 10) / 10), ctx.changed(true)), { step: 0.1, min: minPace, label: 'm/s', title: `The guided walking pace, ${minPace} to ${maxPace} m/s (the player's own walk is ${walk}, a sprint ${config.player.sprintSpeed})` }),
        h('span', { class: 'se-inline', text: `${Math.round((f.pace / walk) * 100)}% of a walk` }),
      ),
    ),
    worldSection(ctx, f.setup, (s) => {
      if (s) f.setup = s;
      else delete f.setup;
    }, true),
  );
}
