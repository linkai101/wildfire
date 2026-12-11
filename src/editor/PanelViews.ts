/**
 * The scene editor's sidebars, laid out like a design tool's. The left one
 * lists the waypoints in order (drag to reorder; the player's view and play
 * from here on each row). The right one edits what is selected: a waypoint
 * (the player's view and play from here, its position, how the player goes
 * on, what happens if the radio is busy, what it says, with each
 * conversation's lines and answers, a look cue, bounds, a hint), or with
 * nothing selected, the scene itself. Each view returns its content; the editor
 * rebuilds them on a structural change. Help is in tooltips, not captions.
 */
import { config } from '../config';
import type { Choice, Line } from '../story/radio';
import type { ConversationData, SceneFile, Talk, Waypoint } from '../story/sceneFile';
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
const HEAR = 'Hear it (Space goes on; 1 to 4 pick an answer, Space sends it; Esc stops)';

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
        }, 'Show the way on', 'A beacon at the next waypoint and motes along the way, once the radio is quiet after the first talk here'),
      ),
    );
  return out;
}

/** One conversation a waypoint starts: its name, when, and (unfolded) its lines and answers. */
function talkCard(ctx: EditorCtx, w: Waypoint, t: Talk, j: number): HTMLElement {
  const when = t.edge ? 'edge' : t.after !== undefined ? 'after' : 'arrive';
  const whens = [{ value: 'arrive', label: 'On arrival' }, { value: 'after', label: 'After a while' }, ...(w.bounds ? [{ value: 'edge', label: 'At the edge' }] : [])];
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
        if (v === 'edge') t.edge = true;
        if (v === 'after') t.after = 10;
        ctx.changed(true);
      }, { title: 'On arriving; once the player has been here so long (and the radio is quiet); or when they keep at the edge of the bounds' }),
      t.after !== undefined ? numInput(t.after, (v) => ((t.after = Math.max(0, v)), ctx.changed()), { step: 0.5, min: 0, label: 's', title: 'Seconds after arriving' }) : null,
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
      h(
        'div',
        { class: 'se-line' },
        nameInput(ctx, l),
        textArea(l.text, (v) => ((l.text = v), ctx.changed()), { placeholder: 'What is said' }),
        button('', () => (([lines[i - 1], lines[i]] = [lines[i], lines[i - 1]]), ctx.changed(true)), { kind: 'icon', icon: 'up', title: 'Move up', disabled: i === 0 }),
        button('', () => (lines.splice(i, 1), ctx.changed(true)), { kind: 'icon', icon: 'minus', title: 'Remove' }),
      ),
    );
  });
  box.append(button('Line', () => (lines.push({ who: lines.at(-1)?.who ?? lineName(ctx.file), text: '' }), ctx.changed(true)), { kind: 'small', icon: 'plus', title: 'Add a line ("(a beat)" at the start of one pauses before it)' }));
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
      choices.length < 3 ? button('', () => ((c.choices = [...choices, { who: answerName(f), text: '', reply: [] }]), ctx.changed(true)), { kind: 'icon', icon: 'plus', title: 'Add an answer (the player picks one with the number keys)' }) : null,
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
  );
}
