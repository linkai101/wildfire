/**
 * The editor's DOM, laid out like Unity:
 *  - toolbar: tools (hand, move, rotate, scale), global/local, Add, undo/redo,
 *    area visibility, time of day, save state, Save and Play
 *  - left: Hierarchy (every entity in the level, grouped, filterable)
 *  - right: Inspector for the selection
 *  - Add menu: a browsable grid of every model and placeable thing, with thumbnails
 * Styled like the debug panel. It holds no level state: `refresh()` redraws from the hooks.
 */
import type { DressingArea, LevelMarker, LevelProp, LevelTrigger, MarkerKind } from '../world/levelTypes';
import { kitModels } from '../world/kit/manifest';
import { ENTITY_KINDS, sameRef, type EntityKind, type EntityMap, type EntityRef, type LevelDoc } from './LevelDoc';
import type { PlaceTemplate } from './palette';

export type Tool = 'view' | 'translate' | 'rotate' | 'scale';
export type Space = 'world' | 'local';

export interface EditorHooks {
  doc: LevelDoc;
  templates: PlaceTemplate[];
  presets: string[];
  currentPreset(): string;
  setPreset(name: string): void;
  selection(): EntityRef | null;
  select(ref: EntityRef | null): void;
  /** Select and frame (double-click in the Hierarchy). */
  frame(ref: EntityRef): void;
  tool(): Tool;
  setTool(t: Tool): void;
  toolAllowed(t: Tool): boolean;
  space(): Space;
  toggleSpace(): void;
  placing(): PlaceTemplate | null;
  startPlacing(t: PlaceTemplate): void;
  cancelPlacing(): void;
  undo(): void;
  redo(): void;
  save(): void;
  remove(): void;
  duplicate(): void;
  focus(): void;
  areasVisible(): boolean;
  setAreasVisible(on: boolean): void;
  /** Edit an entity as one undo step. */
  commit<K extends EntityKind>(ref: { kind: K; id: string }, fn: (e: EntityMap[K]) => void): void;
  rename(ref: EntityRef, id: string): string | null;
  newSeed(): number;
  thumbnail(t: PlaceTemplate): Promise<string | null> | null;
  playUrl: string;
  keys: { keys: string; label: string }[];
  /** The world's maps, the one being edited, and how to open another. */
  maps: { id: string; name: string }[];
  currentMap: string;
  switchMap(id: string): void;
}

const KIND_LABEL: Record<EntityKind, string> = { prop: 'Props', marker: 'Markers', trigger: 'Triggers', area: 'Dressing areas' };
const KIND_ONE: Record<EntityKind, string> = { prop: 'Prop', marker: 'Marker', trigger: 'Trigger', area: 'Dressing area' };
const MARKER_KINDS: MarkerKind[] = ['playerSpawn', 'actorSpawn', 'cameraPoint', 'arrival', 'vehicleSpot'];
const DEG = 180 / Math.PI;

const STYLE = `
:root{--ed-bg:rgba(30,24,40,.82);--ed-fg:#f3e6cf;--ed-line:rgba(243,230,207,.14);--ed-hi:#ff6b3d}
.ed{font:12px/1.4 var(--font);color:var(--ed-fg);user-select:none}
.ed button,.ed select,.ed input{font:inherit;color:inherit;outline:none}
.ed button{cursor:pointer;border:0;background:rgba(255,255,255,.08);padding:3px 8px}
.ed button:hover:not(:disabled){background:rgba(255,255,255,.18)}
.ed button:disabled{opacity:.35;cursor:default}
.ed button.on{background:rgba(243,230,207,.85);color:#1e1828}
.ed button.primary{background:#e8a25a;color:#1e1828;font-weight:700}
.ed button.primary:disabled{background:rgba(255,255,255,.08);color:var(--ed-fg)}
.ed kbd{display:inline-block;min-width:14px;padding:0 3px;margin-left:5px;font:700 10px/14px var(--font);text-align:center;
  background:rgba(255,255,255,.12);border:1px solid rgba(243,230,207,.3);border-bottom-width:2px;border-radius:3px}
.ed button.on kbd,.ed button.primary kbd{color:#1e1828;border-color:rgba(30,24,40,.4)}
.ed-bar{position:fixed;top:0;left:0;right:0;height:34px;z-index:20;display:flex;align-items:center;gap:4px;padding:0 8px;background:var(--ed-bg);border-bottom:1px solid var(--ed-line)}
.ed-bar h1{margin:0 8px 0 0;font-size:13px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;white-space:nowrap}
.ed-bar .sep{width:1px;height:18px;background:var(--ed-line);margin:0 4px}
.ed-bar .grow{flex:1}
.ed-bar label{display:flex;align-items:center;gap:4px;cursor:pointer;white-space:nowrap}
.ed-bar a{color:inherit;text-decoration:none;padding:3px 8px;background:rgba(255,255,255,.08)}
.ed-bar a:hover{background:rgba(255,255,255,.18)}
.ed select{border:0;background:rgba(255,255,255,.08);padding:3px 6px}
.ed select option{background:#2a2236}
.ed-status{text-align:right;opacity:.85;white-space:nowrap;margin-right:6px}
.ed-status.busy{color:#f2c14e}.ed-status.error{color:#ff8a6b}.ed-status.ok{color:#9be09b}
.ed-dirty{color:#f2c14e;white-space:nowrap;margin-right:4px}
.ed-side{position:fixed;top:42px;bottom:8px;z-index:20;width:250px;display:flex;flex-direction:column;background:var(--ed-bg)}
.ed-left{left:8px}.ed-right{right:8px;bottom:264px;width:290px}
.ed-head{display:flex;align-items:center;gap:6px;padding:6px 8px;border-bottom:1px solid var(--ed-line)}
.ed-head h2{flex:1;margin:0;font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase}
.ed-scroll{flex:1;overflow-y:auto;scrollbar-width:thin;padding:6px 8px 10px}
.ed input[type=text],.ed input[type=number],.ed input[type=search]{width:100%;box-sizing:border-box;border:0;background:rgba(255,255,255,.08);padding:3px 6px;user-select:text}
.ed input[type=number]{font-variant-numeric:tabular-nums}
.ed details{margin-top:6px}.ed summary{cursor:pointer;font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;opacity:.7;padding:2px 0}
.ed .item{display:block;width:100%;text-align:left;background:transparent;padding:2px 6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ed .item.on{background:rgba(255,107,61,.4)}
.ed .count{opacity:.5;font-weight:400}
.ed h3{margin:12px 0 4px;font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;opacity:.6}
.ed .row{display:grid;grid-template-columns:72px 1fr;align-items:center;gap:6px;min-height:24px}
.ed .row > span{opacity:.75}
.ed .vec{display:grid;gap:3px}
.ed .actions{display:flex;flex-wrap:wrap;gap:4px;margin-top:12px}
.ed .err{color:#ff8a6b;min-height:16px}
.ed .help td{padding:1px 8px 1px 0;vertical-align:top}.ed .help td:first-child{white-space:nowrap;opacity:.7}
.ed .note{opacity:.6;margin-top:8px}
.ed-add{position:fixed;inset:0;z-index:30;display:grid;place-items:center;background:rgba(15,12,20,.45)}
.ed-add[hidden]{display:none}
.ed-add .box{width:min(980px,calc(100vw - 80px));height:min(640px,calc(100vh - 100px));display:grid;grid-template-columns:170px 1fr;grid-template-rows:auto 1fr;background:rgba(30,24,40,.96);border:1px solid var(--ed-line)}
.ed-add .top{grid-column:1/3;display:flex;gap:8px;align-items:center;padding:8px 10px;border-bottom:1px solid var(--ed-line)}
.ed-add .top h2{margin:0;font-size:13px;font-weight:700;letter-spacing:.08em;text-transform:uppercase}
.ed-add .top input{flex:1}
.ed-add .cats{overflow-y:auto;padding:6px;border-right:1px solid var(--ed-line)}
.ed-add .cats .item{padding:4px 8px}
.ed-add .grid{overflow-y:auto;padding:10px;display:grid;grid-template-columns:repeat(auto-fill,minmax(112px,1fr));gap:8px;align-content:start}
.ed-add .card{display:flex;flex-direction:column;align-items:stretch;padding:4px;background:rgba(255,255,255,.05);text-align:center}
.ed-add .card:hover{background:rgba(255,255,255,.14);outline:1px solid rgba(243,230,207,.35)}
.ed-add .thumb{aspect-ratio:1;display:grid;place-items:center;background:rgba(0,0,0,.18)}
.ed-add .thumb img{width:100%;height:100%;object-fit:contain}
.ed-add .thumb .dot{width:34%;aspect-ratio:1;border-radius:50%;opacity:.9}
.ed-add .card span{display:block;padding:4px 2px 1px;font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ed-add .group{grid-column:1/-1;margin:6px 0 0;font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;opacity:.6}
`;

export class EditorUI {
  private bar: HTMLDivElement;
  private left: HTMLDivElement;
  private right: HTMLDivElement;
  private add: HTMLDivElement;
  private status: HTMLSpanElement;
  private filter = '';
  private addFilter = '';
  private addCategory = 'All';
  private closedGroups = new Set<string>();
  private renameError = '';
  private refreshers: (() => void)[] = [];

  constructor(private h: EditorHooks) {
    const style = document.createElement('style');
    style.textContent = STYLE;
    document.head.appendChild(style);
    this.bar = div('ed ed-bar');
    this.left = div('ed ed-side ed-left');
    this.right = div('ed ed-side ed-right');
    this.add = div('ed ed-add');
    this.add.hidden = true;
    this.status = el('span', 'ed-status');
    for (const p of [this.bar, this.left, this.right, this.add]) {
      // Clicks on panels never reach the viewport.
      p.addEventListener('pointerdown', (e) => e.stopPropagation());
      document.body.appendChild(p);
    }
    this.add.addEventListener('pointerdown', (e) => {
      if (e.target === this.add) this.closeAdd();
    });
    this.buildBar();
    this.refresh();
  }

  get addOpen(): boolean {
    return !this.add.hidden;
  }

  setStatus(text: string, kind: 'info' | 'busy' | 'error' | 'ok' = 'info'): void {
    this.status.textContent = text;
    this.status.className = `ed-status ${kind}`;
  }

  /** Redraw everything from the hooks. */
  refresh(): void {
    this.refreshers.forEach((f) => f());
    this.drawHierarchy();
    this.drawInspector();
    const name = this.h.maps.find((m) => m.id === this.h.currentMap)?.name ?? this.h.currentMap;
    document.title = `${this.h.doc.dirty ? '• ' : ''}${name} · Wildfire Editor`;
  }

  openAdd(): void {
    this.add.hidden = false;
    this.drawAdd();
    (this.add.querySelector('input[type=search]') as HTMLInputElement | null)?.focus();
  }

  closeAdd(): void {
    this.add.hidden = true;
  }

  // ---- Toolbar ------------------------------------------------------------

  private buildBar(): void {
    const h = this.h;
    this.bar.append(el('h1', '', 'Editor'));
    const map = el('select');
    map.title = 'Map (the others stand around it as scenery)';
    for (const m of h.maps) {
      const o = el('option', '', m.name);
      o.value = m.id;
      map.append(o);
    }
    map.addEventListener('change', () => {
      h.switchMap(map.value);
      map.blur();
    });
    this.refreshers.push(() => (map.value = h.currentMap));
    this.bar.append(map, div('sep'));
    const tools: [Tool, string, string][] = [
      ['view', 'Hand', 'Q'],
      ['translate', 'Move', 'W'],
      ['rotate', 'Rotate', 'E'],
      ['scale', 'Scale', 'R'],
    ];
    for (const [t, label, key] of tools) {
      const b = button(label, () => h.setTool(t), key);
      this.refreshers.push(() => {
        b.classList.toggle('on', h.tool() === t);
        b.disabled = !h.toolAllowed(t);
      });
      this.bar.append(b);
    }
    const space = button('', () => h.toggleSpace(), 'X');
    space.title = 'Gizmo axes: world or the object’s own';
    this.refreshers.push(() => {
      space.firstChild?.remove();
      space.prepend(h.space() === 'world' ? 'Global' : 'Local');
    });
    this.bar.append(space, div('sep'));

    const add = button('+ Add', () => (this.addOpen ? this.closeAdd() : this.openAdd()), '⇧A');
    this.bar.append(add, div('sep'));

    const undo = button('Undo', () => h.undo());
    const redo = button('Redo', () => h.redo());
    this.refreshers.push(() => {
      undo.disabled = !h.doc.canUndo;
      redo.disabled = !h.doc.canRedo;
    });
    this.bar.append(undo, redo, div('sep'));

    const areas = el('label');
    const cb = el('input');
    cb.type = 'checkbox';
    cb.addEventListener('change', () => h.setAreasVisible(cb.checked));
    this.refreshers.push(() => (cb.checked = h.areasVisible()));
    areas.append(cb, 'Show areas');
    this.bar.append(areas, div('sep'));

    const preset = el('select');
    preset.title = 'Time of day';
    for (const n of h.presets) {
      const o = el('option', '', n.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase()));
      o.value = n;
      preset.append(o);
    }
    preset.addEventListener('change', () => {
      h.setPreset(preset.value);
      preset.blur();
    });
    this.refreshers.push(() => (preset.value = h.currentPreset()));
    this.bar.append(preset, div('grow'), this.status);

    // Saving is manual only: the button is live when there are unsaved changes.
    const dirty = el('span', 'ed-dirty', 'Unsaved changes');
    const save = button('Save', () => h.save(), '⌘S');
    save.classList.add('primary');
    this.refreshers.push(() => {
      const d = h.doc.dirty;
      dirty.hidden = !d;
      save.disabled = !d;
    });
    const play = el('a', '', 'Play ↗');
    play.href = h.playUrl;
    play.target = '_blank';
    play.title = 'Open the game (it loads the saved level)';
    this.bar.append(dirty, save, play);
  }

  // ---- Hierarchy ----------------------------------------------------------

  private drawHierarchy(): void {
    const h = this.h;
    const root = this.left;
    const prevScroll = root.querySelector('.ed-scroll')?.scrollTop ?? 0;
    root.replaceChildren();
    const head = div('ed-head');
    const plus = button('+', () => this.openAdd());
    plus.title = 'Add (Shift+A)';
    head.append(el('h2', '', 'Hierarchy'), plus);
    const searchWrap = div('');
    searchWrap.style.padding = '6px 8px 0';
    const search = el('input');
    search.type = 'search';
    search.placeholder = 'Search…';
    search.value = this.filter;
    search.addEventListener('input', () => {
      this.filter = search.value;
      this.drawHierarchy();
      const s = this.left.querySelector('input[type=search]') as HTMLInputElement | null;
      s?.focus();
      s?.setSelectionRange(s.value.length, s.value.length);
    });
    searchWrap.append(search);
    const scroll = div('ed-scroll');
    root.append(head, searchWrap, scroll);

    const sel = h.selection();
    const f = this.filter.trim().toLowerCase();
    for (const kind of ENTITY_KINDS) {
      const list = h.doc.list(kind).filter((e) => !f || describe(kind, e).toLowerCase().includes(f));
      const d = el('details');
      d.open = !this.closedGroups.has(kind) || !!f;
      d.addEventListener('toggle', () => (d.open ? this.closedGroups.delete(kind) : this.closedGroups.add(kind)));
      const s = el('summary', '', KIND_LABEL[kind]);
      s.append(el('span', 'count', ` ${list.length}`));
      d.append(s);
      for (const e of list) {
        const ref = { kind, id: e.id };
        const b = el('button', `item${sameRef(sel, ref) ? ' on' : ''}`, describe(kind, e));
        b.title = 'Click to select, double-click to frame';
        b.addEventListener('click', () => h.select(ref));
        b.addEventListener('dblclick', () => h.frame(ref));
        d.append(b);
      }
      scroll.append(d);
    }
    if (h.doc.refs().length === 0) scroll.append(el('div', 'note', 'The level is empty. Use + Add.'));
    scroll.scrollTop = prevScroll;
  }

  // ---- Add menu -----------------------------------------------------------

  private drawAdd(): void {
    const h = this.h;
    const box = div('box');
    this.add.replaceChildren(box);

    const top = div('top');
    const search = el('input');
    search.type = 'search';
    search.placeholder = 'Search models…';
    search.value = this.addFilter;
    search.addEventListener('input', () => {
      this.addFilter = search.value;
      this.drawGrid(grid);
    });
    const close = button('✕', () => this.closeAdd());
    close.title = 'Close (Esc)';
    top.append(el('h2', '', 'Add'), search, close);

    const cats = div('cats');
    const groups = ['All', ...new Set(h.templates.map((t) => t.group))];
    for (const g of groups) {
      const b = el('button', `item${g === this.addCategory ? ' on' : ''}`, g);
      b.addEventListener('click', () => {
        this.addCategory = g;
        cats.querySelectorAll('.item').forEach((x) => x.classList.toggle('on', x === b));
        this.drawGrid(grid);
      });
      cats.append(b);
    }
    const grid = div('grid');
    box.append(top, cats, grid);
    this.drawGrid(grid);
  }

  private drawGrid(grid: HTMLDivElement): void {
    const h = this.h;
    grid.replaceChildren();
    const f = this.addFilter.trim().toLowerCase();
    let group = '';
    let shown = 0;
    for (const t of h.templates) {
      if (this.addCategory !== 'All' && t.group !== this.addCategory) continue;
      if (f && !`${t.group} ${t.label}`.toLowerCase().includes(f)) continue;
      if (t.group !== group && this.addCategory === 'All') {
        group = t.group;
        grid.append(el('div', 'group', group));
      }
      const card = el('button', 'card');
      card.title = `${t.label}: click, then click the ground to place`;
      const thumb = div('thumb');
      const promise = h.thumbnail(t);
      if (promise) {
        const img = el('img');
        img.alt = '';
        img.style.visibility = 'hidden';
        void promise.then((url) => {
          if (url) {
            img.src = url;
            img.style.visibility = '';
          }
        });
        thumb.append(img);
      } else {
        const dot = div('dot');
        dot.style.background = t.icon ?? '#ccc';
        thumb.append(dot);
      }
      card.append(thumb, el('span', '', t.label));
      card.addEventListener('click', () => {
        this.closeAdd();
        h.startPlacing(t);
      });
      grid.append(card);
      shown++;
    }
    if (shown === 0) grid.append(el('div', 'note', 'Nothing matches.'));
  }

  // ---- Inspector ----------------------------------------------------------

  private drawInspector(): void {
    const h = this.h;
    const root = this.right;
    root.replaceChildren();
    const head = div('ed-head');
    head.append(el('h2', '', 'Inspector'));
    const scroll = div('ed-scroll');
    root.append(head, scroll);
    const ref = h.selection();
    const e = ref ? h.doc.get(ref) : null;
    if (!ref || !e) {
      scroll.append(el('div', 'note', 'Nothing selected.'));
      scroll.append(el('h3', '', 'Controls'));
      const t = el('table', 'help');
      for (const k of h.keys) {
        const tr = el('tr');
        tr.append(el('td', '', k.keys), el('td', '', k.label));
        t.append(tr);
      }
      scroll.append(t);
      return;
    }

    scroll.append(el('h3', '', KIND_ONE[ref.kind]));
    const id = el('input');
    id.type = 'text';
    id.value = e.id;
    id.addEventListener('change', () => {
      this.renameError = h.rename(ref, id.value) ?? '';
      this.drawInspector();
    });
    scroll.append(row('Name', id), el('div', 'err', this.renameError));
    this.renameError = '';

    const commit = <K extends EntityKind>(fn: (x: EntityMap[K]) => void) => h.commit(ref as { kind: K; id: string }, fn);

    if (ref.kind === 'prop') {
      const p = e as LevelProp;
      if (p.type === 'kit') {
        const model = el('select');
        const names = Object.keys(kitModels);
        const current = String(p.params?.model ?? '');
        if (!names.includes(current)) names.unshift(current);
        for (const n of names) {
          const o = el('option', '', n);
          o.value = n;
          model.append(o);
        }
        model.value = current;
        model.addEventListener('change', () => commit<'prop'>((x) => (x.params = { ...x.params, model: model.value })));
        scroll.append(row('Model', model));
      } else scroll.append(row('Type', el('span', '', p.type)));
      scroll.append(el('h3', '', 'Transform'));
      scroll.append(row('Position', vec(['x', 'y', 'z'], p.position, 0.1, (i, v) => commit<'prop'>((x) => (x.position[i] = v)))));
      scroll.append(row('Rotation', num(p.rotationY * DEG, 1, (v) => commit<'prop'>((x) => (x.rotationY = v / DEG)), '°')));
      scroll.append(row('Scale', num(p.scale, 0.05, (v) => v > 0 && commit<'prop'>((x) => (x.scale = v)))));
      scroll.append(el('div', 'note', 'y is the height above the ground (negative sinks it). Rotation is around the vertical axis.'));
    } else if (ref.kind === 'marker') {
      const m = e as LevelMarker;
      const kind = select(MARKER_KINDS, m.kind, (v) => commit<'marker'>((x) => (x.kind = v as MarkerKind)));
      scroll.append(row('Kind', kind));
      scroll.append(el('h3', '', 'Transform'));
      scroll.append(row('Position', vec(['x', 'y', 'z'], m.position, 0.1, (i, v) => commit<'marker'>((x) => (x.position[i] = v)))));
      scroll.append(row('Facing', num((m.rotationY ?? 0) * DEG, 1, (v) => commit<'marker'>((x) => (x.rotationY = v / DEG)), '°')));
    } else if (ref.kind === 'trigger') {
      const t = e as LevelTrigger;
      const shape = select(['box', 'sphere'], t.shape, (v) =>
        commit<'trigger'>((x) => {
          x.shape = v as 'box' | 'sphere';
          x.size = x.shape === 'sphere' ? [Math.max(...x.size) / 2] : [x.size[0] * 2, x.size[0] * 2, x.size[0] * 2];
        }),
      );
      scroll.append(row('Shape', shape));
      scroll.append(el('h3', '', 'Transform'));
      scroll.append(row('Position', vec(['x', 'y', 'z'], t.position, 0.1, (i, v) => commit<'trigger'>((x) => (x.position[i] = v)))));
      if (t.shape === 'sphere') scroll.append(row('Radius', num(t.size[0], 0.1, (v) => v > 0 && commit<'trigger'>((x) => (x.size = [v])))));
      else scroll.append(row('Size', vec(['x', 'y', 'z'], t.size, 0.1, (i, v) => v > 0 && commit<'trigger'>((x) => (x.size[i] = v)))));
      const tags = el('input');
      tags.type = 'text';
      tags.value = t.tags.join(', ');
      tags.placeholder = 'comma, separated';
      tags.addEventListener('change', () =>
        commit<'trigger'>(
          (x) =>
            (x.tags = tags.value
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)),
        ),
      );
      scroll.append(row('Tags', tags));
    } else {
      const a = e as DressingArea;
      scroll.append(el('h3', '', 'Transform'));
      scroll.append(row('Centre', vec(['x', 'z'], a.center, 0.5, (i, v) => commit<'area'>((x) => (x.center[i] = v)))));
      scroll.append(row('Radius', num(a.radius, 0.5, (v) => v > 0 && commit<'area'>((x) => (x.radius = v)), ' m')));
      scroll.append(el('h3', '', 'Scatter'));
      const seed = num(a.seed, 1, (v) => commit<'area'>((x) => (x.seed = Math.round(v))));
      const reroll = button('Reroll', () => commit<'area'>((x) => (x.seed = h.newSeed())));
      const seedRow = div('vec');
      seedRow.style.gridTemplateColumns = '1fr auto';
      seedRow.append(seed, reroll);
      scroll.append(row('Seed', seedRow));
      const clear = el('input');
      clear.type = 'checkbox';
      clear.checked = !!a.clearVegetation;
      clear.addEventListener('change', () => commit<'area'>((x) => (clear.checked ? (x.clearVegetation = true) : delete x.clearVegetation)));
      scroll.append(row('Clear trees', clear));
      scroll.append(el('div', 'note', `${a.layers.length} layer${a.layers.length === 1 ? '' : 's'}: ${a.layers.map((l) => Object.keys(l.models).join('/')).join(', ')}. Edit layers in level.json.`));
    }

    const actions = div('actions');
    actions.append(button('Frame', () => h.focus(), 'F'), button('Duplicate', () => h.duplicate(), '⌘D'), button('Delete', () => h.remove(), '⌫'));
    scroll.append(actions);
  }
}

function describe(kind: EntityKind, e: EntityMap[EntityKind]): string {
  if (kind === 'prop') {
    const p = e as LevelProp;
    return p.type === 'kit' ? `${p.id} · ${String(p.params?.model ?? '')}` : `${p.id} · ${p.type}`;
  }
  if (kind === 'marker') return `${e.id} · ${(e as LevelMarker).kind}`;
  if (kind === 'trigger') return `${e.id} · ${(e as LevelTrigger).tags.join(', ') || (e as LevelTrigger).shape}`;
  return `${e.id} · r ${(e as DressingArea).radius}`;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function div(cls: string): HTMLDivElement {
  return el('div', cls);
}

function button(label: string, fn: () => void, key?: string): HTMLButtonElement {
  const b = el('button', '', label);
  if (key) b.append(el('kbd', '', key));
  b.addEventListener('click', () => {
    fn();
    b.blur();
  });
  return b;
}

function row(label: string, control: HTMLElement): HTMLDivElement {
  const r = div('row');
  r.append(el('span', '', label), control);
  return r;
}

function select(options: string[], value: string, onChange: (v: string) => void): HTMLSelectElement {
  const s = el('select');
  for (const o of options) {
    const opt = el('option', '', o);
    opt.value = o;
    s.append(opt);
  }
  s.value = value;
  s.addEventListener('change', () => onChange(s.value));
  return s;
}

/** A number field that commits on change (Enter or blur). */
function num(value: number, step: number, onCommit: (v: number) => unknown, suffix = ''): HTMLInputElement {
  const i = el('input');
  i.type = 'number';
  i.step = String(step);
  i.value = String(Math.round(value * 1000) / 1000);
  if (suffix) i.title = suffix.trim();
  i.addEventListener('change', () => {
    const v = Number(i.value);
    if (Number.isFinite(v)) onCommit(v);
  });
  return i;
}

function vec(labels: string[], values: number[], step: number, onCommit: (i: number, v: number) => unknown): HTMLDivElement {
  const d = div('vec');
  d.style.gridTemplateColumns = `repeat(${labels.length}, 1fr)`;
  labels.forEach((l, i) => {
    const n = num(values[i], step, (v) => onCommit(i, v));
    n.title = l;
    n.placeholder = l;
    d.append(n);
  });
  return d;
}
