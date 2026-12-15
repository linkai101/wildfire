/**
 * A quiet line low in the frame, shown as the player is let go to walk and
 * look about on their own (src/story/freeWatch.ts says when): the keys to
 * walk and the mouse to look. The bottom slot of the hint dock
 * (src/ui/hintDock.ts).
 */
import { config } from '../config';
import { MOUSE_MOVE } from './HoseHint';
import { dockHint, showDockHint } from './hintDock';

export class FreeHint {
  private on = false;

  constructor() {
    const el = document.createElement('div');
    el.className = 'free-hint';
    el.innerHTML = `<style>
      .free-hint{display:flex;gap:30px;align-items:center;
        font-family:var(--font);font-size:17px;letter-spacing:.04em;color:#f6e7cf;text-shadow:0 1px 6px rgba(20,14,26,.85)}
      .free-hint .ctl{display:inline-flex;align-items:center;gap:9px}
      .free-hint .keys{display:inline-flex;gap:4px}
      .free-hint kbd{font:inherit;font-weight:700;color:#2a1d24;background:#f2b46f;border-radius:2px;
        box-sizing:border-box;min-width:21px;height:21px;padding:0 5px;display:inline-flex;align-items:center;justify-content:center;line-height:1}
      .free-hint .mouse{filter:drop-shadow(0 1px 3px rgba(20,14,26,.8))}
    </style>
    <span class="ctl"><span class="keys"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd></span>Walk</span>
    <span class="ctl"><span class="keys">${MOUSE_MOVE}</span>Look</span>`;
    dockHint('walk', el, config.story.freeHint.opacity);
  }

  show(on: boolean): void {
    if (on === this.on) return;
    this.on = on;
    showDockHint('walk', on);
  }
}
