/**
 * The control hints at the bottom centre of the screen, stacked in one column
 * so they never sit on each other: from the top, the radio's keys (answering),
 * the controls of what is in hand (the hose, the engine, the fire finder), and
 * the walk keys as the player is let go. Each has its slot, which opens and
 * closes as its hint comes and goes (the others slide, nothing jumps).
 *
 * The column's top, in px from the bottom of the screen, is kept in the CSS
 * variable `--dock-top`, so what sits above it (the interact prompt, the
 * subtitles) can keep clear of it.
 */
import { config } from '../config';

/** Slot order, top to bottom. */
export type DockSlot = 'reply' | 'controls' | 'walk';
const ORDER: DockSlot[] = ['reply', 'controls', 'walk'];

let dock: HTMLDivElement | null = null;
const slots = new Map<DockSlot, HTMLDivElement>();

function build(): HTMLDivElement {
  const c = config.ui.dock;
  const el = document.createElement('div');
  el.className = 'hint-dock';
  el.innerHTML = `<style>
    .hint-dock{position:fixed;left:50%;bottom:${c.bottom}%;transform:translateX(-50%);z-index:15;pointer-events:none;
      display:flex;flex-direction:column;align-items:center;white-space:nowrap}
    .hint-dock .slot{display:grid;grid-template-rows:0fr;opacity:0;transition:grid-template-rows ${c.slide}s ease,opacity ${c.fade}s ease}
    .hint-dock .slot.on{grid-template-rows:1fr;opacity:var(--slot-opacity,1)}
    .hint-dock .slot>div{min-height:0;overflow:hidden;display:flex;justify-content:center}
    .hint-dock .slot>div>*{margin-top:${c.gap}px}
  </style>`;
  for (const id of ORDER) {
    const slot = document.createElement('div');
    slot.className = 'slot';
    slot.append(document.createElement('div'));
    el.append(slot);
    slots.set(id, slot);
  }
  document.body.appendChild(el);
  // Where its top is, for what sits above it.
  const publish = () => document.documentElement.style.setProperty('--dock-top', `${Math.round(window.innerHeight - el.getBoundingClientRect().top)}px`);
  new ResizeObserver(publish).observe(el);
  window.addEventListener('resize', publish);
  publish();
  return el;
}

/** Put a hint's element in its slot of the dock (made on first use). */
export function dockHint(id: DockSlot, content: HTMLElement, opacity = 1): void {
  dock ??= build();
  const slot = slots.get(id)!;
  slot.style.setProperty('--slot-opacity', String(opacity));
  slot.firstElementChild!.replaceChildren(content);
}

/** Show or hide a slot's hint (it opens or closes, fading). */
export function showDockHint(id: DockSlot, on: boolean): void {
  slots.get(id)?.classList.toggle('on', on);
}
