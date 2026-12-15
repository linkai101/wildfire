/**
 * The scene editor's DOM helpers and its styles: small builders for
 * elements, inputs and selects. No framework: views rebuild their part of
 * the panel when something structural changes, and write values straight
 * into the scene as they are edited.
 */

import { icon, type IconName } from './icons';

type Child = Node | string | null | undefined | false;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: { class?: string; text?: string; title?: string; style?: string } = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props.class) el.className = props.class;
  if (props.text !== undefined) el.textContent = props.text;
  if (props.title) el.title = props.title;
  if (props.style) el.style.cssText = props.style;
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

/** A button: a label, an icon before it (`icon`), or an icon alone (an empty label, with a title to say what it does). */
export function button(label: string, onClick: () => void, opts: { title?: string; kind?: 'primary' | 'danger' | 'ghost' | 'small' | 'on' | 'icon'; disabled?: boolean; icon?: IconName } = {}): HTMLButtonElement {
  const b = h('button', { class: `se-btn ${opts.kind ?? ''}`, title: opts.title }, opts.icon ? icon(opts.icon) : null, label ? h('span', { text: label }) : null);
  b.type = 'button';
  b.disabled = !!opts.disabled;
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    // Off the button at once, so Space (up, in the view) does not press it again.
    b.blur();
    onClick();
  });
  return b;
}

/** A text field: `onChange` when it is committed (Enter or leaving it). */
export function textInput(value: string, onChange: (v: string) => void, opts: { placeholder?: string; class?: string; title?: string } = {}): HTMLInputElement {
  const i = h('input', { class: `se-in ${opts.class ?? ''}`, title: opts.title });
  i.type = 'text';
  i.value = value;
  if (opts.placeholder) i.placeholder = opts.placeholder;
  i.addEventListener('change', () => onChange(i.value));
  i.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === 'Escape') i.blur();
  });
  return i;
}

/** A text area that grows with its text. */
export function textArea(value: string, onChange: (v: string) => void, opts: { placeholder?: string } = {}): HTMLTextAreaElement {
  const t = h('textarea', { class: 'se-in se-area' });
  t.value = value;
  t.rows = 1;
  if (opts.placeholder) t.placeholder = opts.placeholder;
  const fit = () => {
    t.style.height = 'auto';
    t.style.height = `${t.scrollHeight + 2}px`;
  };
  t.addEventListener('input', fit);
  t.addEventListener('change', () => onChange(t.value));
  t.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') t.blur();
  });
  requestAnimationFrame(fit);
  return t;
}

/** A number field, with a label inside it on the left (as X and Y in a design tool). */
export function numInput(value: number | undefined, onChange: (v: number) => void, opts: { step?: number; min?: number; label?: string; title?: string; placeholder?: string } = {}): HTMLElement {
  const i = h('input', { class: 'se-num-in', title: opts.title });
  i.type = 'number';
  i.step = String(opts.step ?? 1);
  if (opts.min !== undefined) i.min = String(opts.min);
  if (opts.placeholder) i.placeholder = opts.placeholder;
  i.value = value === undefined ? '' : String(Math.round(value * 100) / 100);
  i.addEventListener('change', () => {
    const v = parseFloat(i.value);
    if (Number.isFinite(v)) onChange(v);
  });
  i.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === 'Escape') i.blur();
  });
  return h('label', { class: 'se-in se-num', title: opts.title }, opts.label ? h('span', { class: 'se-num-label', text: opts.label }) : null, i);
}

export interface Option {
  value: string;
  label: string;
}

/** A dropdown. A value that is not among the options is kept, marked missing. */
export function select(value: string, options: Option[], onChange: (v: string) => void, opts: { class?: string; title?: string } = {}): HTMLSelectElement {
  const s = h('select', { class: `se-in se-sel ${opts.class ?? ''}`, title: opts.title });
  const all = options.some((o) => o.value === value) ? options : [{ value, label: value ? `${value} (missing)` : '(pick one)' }, ...options];
  for (const o of all) {
    const el = h('option', { text: o.label });
    el.value = o.value;
    s.append(el);
  }
  s.value = value;
  s.classList.toggle('missing', !options.some((o) => o.value === value));
  s.addEventListener('change', () => {
    onChange(s.value);
    s.blur();
  });
  return s;
}

export function checkbox(on: boolean, onChange: (v: boolean) => void, label: string, title?: string): HTMLLabelElement {
  const c = h('input');
  c.type = 'checkbox';
  c.checked = on;
  c.addEventListener('change', () => {
    onChange(c.checked);
    c.blur();
  });
  return h('label', { class: 'se-check', title }, c, label);
}

/** A segmented control: one of a few, side by side. */
export function segmented<T extends string>(value: T, items: { value: T; label: string; title?: string; icon?: IconName }[], onChange: (v: T) => void): HTMLElement {
  return h(
    'div',
    { class: 'se-seg' },
    ...items.map((it) => button(it.label, () => it.value !== value && onChange(it.value), { kind: it.value === value ? 'on' : undefined, title: it.title, icon: it.icon })),
  );
}

/** A panel section: a title, buttons at its right (add, remove), then its content. */
export function section(title: string, actions: (Node | null)[], ...children: (Node | string | null | false)[]): HTMLElement {
  return h('div', { class: 'se-section' }, h('div', { class: 'se-section-head' }, h('span', { class: 'se-section-title', text: title }), ...actions), ...children);
}

/** A label and its control on one row. */
export function field(label: string, ...children: (Node | null)[]): HTMLElement {
  return h('div', { class: 'se-field' }, h('span', { class: 'se-field-label', text: label }), ...children);
}

export const opts = (ids: Iterable<string>): Option[] => [...ids].map((v) => ({ value: v, label: v }));

/** The panels' widths and their gap from the edges (px). */
export const GAP = 10;
export const LEFT = 248;
export const RIGHT = 288;

export const STYLE = `
.se-ui{--bg:rgba(24,19,28,.94);--bg2:rgba(255,255,255,.07);--bg3:rgba(255,255,255,.13);--line:rgba(255,255,255,.1);--text:#efe3d0;--muted:#a89c8c;--faint:#80766a;
  --accent:#f2b46f;--on-accent:#2a1d24;--accent-soft:rgba(242,180,111,.17);--radius:14px;
  font:12px/16px var(--font-tools, system-ui, sans-serif);color:var(--text);-webkit-font-smoothing:antialiased}
.se-ui *{box-sizing:border-box}
.se-left,.se-right{position:fixed;top:${GAP}px;bottom:${GAP}px;z-index:30;background:var(--bg);display:flex;flex-direction:column;overflow:hidden;
  border:1px solid var(--line);border-radius:var(--radius);box-shadow:0 10px 32px rgba(0,0,0,.4);backdrop-filter:blur(8px)}
.se-left{left:${GAP}px;width:${LEFT}px}
.se-right{right:${GAP}px;width:${RIGHT}px}
.se-head{display:flex;align-items:center;gap:4px;padding:10px 10px 8px;border-bottom:1px solid var(--line)}
.se-panel-body{flex:1;min-height:0;display:flex;flex-direction:column}
.se-scene{font-weight:700;font-size:13px;background:transparent !important}
.se-tools{position:fixed;bottom:${GAP + 6}px;left:calc(${GAP + LEFT}px + (100vw - ${2 * GAP + LEFT + RIGHT}px) / 2);transform:translateX(-50%);z-index:30;
  display:flex;gap:4px;padding:5px;background:var(--bg);border:1px solid var(--line);border-radius:12px;box-shadow:0 10px 32px rgba(0,0,0,.4)}
.se-grow{flex:1;min-width:0}
.se-scroll{flex:1;overflow:auto;padding:0 0 24px}
.se-list-head{padding:12px 14px 6px;color:var(--accent);font-size:11px;font-weight:700;letter-spacing:.1em;text-transform:uppercase}
.se-talk-name{font-weight:600}
.se-btn{font:inherit;color:var(--text);background:transparent;border:1px solid transparent;border-radius:7px;height:26px;padding:0 9px;cursor:pointer;white-space:nowrap;display:inline-flex;align-items:center;gap:4px}
.se-btn:hover:not(:disabled){background:var(--bg2)}
.se-btn:disabled{opacity:.35;cursor:default}
.se-btn.primary{background:var(--accent);color:var(--on-accent);font-weight:700}
.se-btn.primary:hover:not(:disabled){background:#f6c286}
.se-btn.danger{color:#ff9a8a}
.se-btn.ghost,.se-btn.icon{color:var(--muted);padding:0 6px}
.se-btn.ghost:hover:not(:disabled),.se-btn.icon:hover:not(:disabled){color:var(--text)}
.se-btn.icon{width:26px;justify-content:center;padding:0;font-size:13px}
.se-btn.small{height:24px;padding:0 7px;color:var(--muted)}
.se-btn.on{background:var(--bg2);border-color:var(--line);color:var(--text)}
.se-tool{height:34px;padding:0 12px;border-radius:8px}
.se-tool.on{background:var(--accent);color:var(--on-accent);border-color:transparent;font-weight:700}
.se-tool.on:hover:not(:disabled){background:#f6c286}
.se-in{font:inherit;color:var(--text);background:transparent;border:1px solid transparent;border-radius:7px;height:26px;padding:0 7px;min-width:0}
.se-in:hover{border-color:var(--line)}
.se-in:focus,.se-in:focus-within{outline:none;border-color:var(--accent)}
.se-sel{background:var(--bg2);max-width:100%}
.se-sel option{background:#1c1620;color:var(--text)}
.se-sel.missing{border-color:#ff7a6a;color:#ffb3a8}
.se-num{display:inline-flex;align-items:center;gap:4px;background:var(--bg2);width:78px;padding:0 5px 0 7px}
.se-num-label{color:var(--faint);flex:none}
.se-num-in{flex:1;min-width:0;width:100%;background:none;border:0;color:inherit;font:inherit;outline:none;padding:0}
.se-area{width:100%;height:auto;min-height:26px;resize:none;overflow:hidden;padding:5px 7px;background:var(--bg2);line-height:16px}
.se-check{display:inline-flex;align-items:center;gap:6px;color:var(--text);cursor:pointer;height:26px}
.se-check input{accent-color:var(--accent);margin:0}
.se-section{padding:10px 12px 12px;border-bottom:1px solid var(--line)}
.se-section:last-child{border-bottom:0}
.se-section-head{display:flex;align-items:center;gap:2px;min-height:26px;margin:0 0 4px}
.se-section-title{flex:1;font-weight:700;font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:var(--accent)}
.se-field{display:flex;align-items:center;gap:6px;margin:0 0 4px}
.se-field-label{width:56px;flex:none;color:var(--muted)}
.se-row{display:flex;gap:4px;align-items:center;flex-wrap:wrap}
.se-help{color:var(--muted);margin:4px 0 0}
.se-muted{color:var(--muted)}
.se-seg{display:flex;background:var(--bg2);border-radius:8px;padding:2px;gap:2px}
.se-seg .se-btn{flex:1;justify-content:center;height:24px;color:var(--muted)}
.se-seg .se-btn.on{background:var(--accent);color:var(--on-accent);border-color:transparent;font-weight:700}
.se-layers{padding:2px 6px}
.se-layer-row{display:flex;align-items:center;gap:8px;height:30px;padding:0 8px;cursor:default;border-radius:7px}
.se-layer-row:hover{background:var(--bg2)}
.se-layer-row.sel{background:var(--accent-soft)}
.se-layer-row.drop-before{box-shadow:inset 0 2px 0 var(--accent)}
.se-layer-row.drop-after{box-shadow:inset 0 -2px 0 var(--accent)}
.se-dot-ico{width:18px;height:18px;flex:none;border-radius:5px;color:#1d1620;font-weight:700;font-size:10px;display:flex;align-items:center;justify-content:center}
.se-layer-name{font-weight:600;flex:none}
.se-layer-sub{color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1}
.se-chip{display:inline-flex;align-items:center;height:22px;padding:0 7px;border-radius:6px;background:var(--bg2);color:var(--text);cursor:pointer}
.se-chip:hover{background:var(--bg3)}
.se-talk{display:grid;grid-template-columns:1fr auto auto auto;gap:4px;align-items:center;margin:0 0 4px}
.se-talk .se-num{width:56px}
.se-line{display:flex;gap:4px;align-items:flex-start;margin:0 0 4px}
.se-line .se-sel{width:76px;flex:none}
.se-name{width:50px;flex:none;padding:0 4px;color:var(--muted);font-weight:600}
.se-line .se-area{flex:1}
.se-line-block{margin:0 0 8px}
.se-line-head{align-items:center;margin:0 0 3px}
.se-line-head .se-name{width:auto;flex:0 1 120px;min-width:50px}
.se-line-pause-label{color:var(--faint);font-size:11px}
.se-line-block>.se-area{display:block}
.se-card-body .se-answer{padding-left:6px}
.se-answer{border-left:2px solid var(--line);padding:0 0 0 8px;margin:8px 0 0}
.se-kw{color:var(--accent);font-weight:700;width:12px;flex:none;text-align:center;line-height:30px}
.se-status{height:26px;padding:0 9px;border-radius:7px;display:inline-flex;align-items:center;cursor:pointer}
.se-status.ok{color:#9fe0a0}.se-status.bad{color:#ff9a8a;background:rgba(255,138,128,.12)}
.se-pop{position:fixed;z-index:40;background:rgba(24,19,28,.98);border:1px solid var(--line);border-radius:12px;box-shadow:0 12px 32px rgba(0,0,0,.5);padding:6px;min-width:230px}
.se-pop-item{display:flex;align-items:center;gap:9px;padding:7px 9px;border-radius:8px;cursor:pointer}
.se-pop-item:hover{background:var(--accent-soft)}
.se-pop-item .se-grow{display:flex;flex-direction:column}
.se-pop-errors{max-width:420px;max-height:260px;overflow:auto;color:#ffb3a8;padding:4px 6px}
.se-empty{color:var(--muted);padding:12px}
.se-layer{position:fixed;inset:0;z-index:25;pointer-events:none;overflow:hidden}
body.se-map canvas{cursor:grab}
body.se-panning, body.se-panning *{cursor:grabbing !important}
body.se-placing canvas{cursor:crosshair}
.se-cross{position:fixed;top:50%;left:50%;width:18px;height:18px;margin:-9px 0 0 -9px;z-index:25;pointer-events:none;
  background:linear-gradient(#fff,#fff) center/2px 100% no-repeat,linear-gradient(#fff,#fff) center/100% 2px no-repeat;opacity:.85;filter:drop-shadow(0 0 1px rgba(0,0,0,.9))}
.se-pin{position:absolute;transform:translate(-50%,-100%);pointer-events:auto;cursor:pointer;white-space:nowrap;font:700 11px/1 var(--font, system-ui);
  color:#1d1620;background:#efe3d0;padding:3px 6px;border-radius:5px;box-shadow:0 1px 4px rgba(0,0,0,.5);user-select:none}
.se-pin.wp{cursor:grab}.se-pin.walk{background:#a6e3a0}.se-pin.free{background:#ffc47a}.se-pin.cut{background:#ff8a7a}.se-pin.end{background:#efe3d0}
.se-pin.look{background:#d6bcff;cursor:grab}
.se-pin.ghost{opacity:.8;pointer-events:none;outline:2px dashed #f2b46f}
.se-pin.sel{outline:2px solid #fff;outline-offset:1px}
.se-dot{position:absolute;width:10px;height:10px;margin:-5px 0 0 -5px;background:#fff;border:2px solid #f2b46f;border-radius:2px;pointer-events:auto;cursor:grab}
.se-dot.mid{width:8px;height:8px;margin:-4px 0 0 -4px;border-radius:50%;background:rgba(255,255,255,.4);border-color:rgba(242,180,111,.8)}
.se-banner{position:fixed;top:${GAP + 6}px;left:calc(${GAP + LEFT}px + (100vw - ${2 * GAP + LEFT + RIGHT}px) / 2);transform:translateX(-50%);z-index:40;background:var(--bg, rgba(24,19,28,.9));
  color:#f6e7cf;padding:7px 14px;border-radius:10px;border:1px solid rgba(255,255,255,.1);pointer-events:none;white-space:nowrap;font:12px var(--font, system-ui)}
.se-ico{display:inline-flex;width:14px;height:14px;flex:none}
.se-sep{width:1px;align-self:stretch;margin:4px 3px;background:var(--line)}
.se-tool-label{display:inline-flex;align-items:center;padding:0 6px;color:var(--muted);font-weight:600;white-space:nowrap}
.se-tool.icon{width:34px}
.se-pop-item .se-dot-ico{width:22px;height:22px;color:#1d1620}
.se-ico svg{width:100%;height:100%}
.se-btn.icon .se-ico{width:15px;height:15px}
.se-actions{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:2px 0 8px}
.se-actions .se-btn{height:32px;justify-content:center;background:var(--bg2);border-color:var(--line)}
.se-actions .se-btn.primary{background:var(--accent);border-color:transparent}
.se-row-act{display:flex;gap:0;opacity:0;transition:opacity .12s}
.se-layer-row:hover .se-row-act,.se-layer-row.sel .se-row-act{opacity:1}
.se-layer-row:hover .se-marks,.se-layer-row.sel .se-marks{display:none}
.se-row-act .se-btn{width:22px;height:22px}
.se-type-ico{color:var(--muted);display:inline-flex}
.se-marks{display:inline-flex;gap:3px;color:var(--faint)}
.se-marks .se-ico{width:12px;height:12px}
.se-card{background:rgba(255,255,255,.035);border:1px solid var(--line);border-radius:10px;margin:0 0 8px;overflow:hidden}
.se-card-head{display:flex;align-items:center;gap:2px;padding:4px 4px 4px 2px}
.se-card-head .se-sel{flex:1}
.se-card-body{padding:4px 8px 8px;border-top:1px solid var(--line)}
.se-sub{font-weight:700;font-size:10px;letter-spacing:.1em;text-transform:uppercase;color:var(--faint);margin:8px 0 4px}
.se-inline{color:var(--faint);white-space:nowrap}
.se-pin .se-ico{width:11px;height:11px;vertical-align:-2px;margin-left:2px}
.se-status .se-ico{margin-right:5px}
.se-hide{display:none !important}
`;
