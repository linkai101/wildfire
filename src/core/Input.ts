/**
 * DOM side of input: tracks held actions, edge-triggered presses and mouse
 * look deltas, filtered by the context stack. Systems ask for actions, never
 * raw keys.
 */
import { config } from '../config';
import { ContextStack, actionsForCode, defaultBindings, type Action, type Bindings, type InputContext } from './InputContexts';

/** Typing into a form field (panel search, editor inspector) is not game input. */
export function isTextField(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  if (t.isContentEditable || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) return true;
  return t instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'range'].includes(t.type);
}

export interface InputOptions {
  /** Bottom context of the stack (the game starts in gameplay; the editor idles in menu). */
  base?: InputContext;
  /** Mouse look without pointer lock, whenever the top context allows `look` (editor: right-drag). */
  dragLook?: boolean;
}

export class Input {
  readonly contexts: ContextStack;
  bindings: Bindings = structuredClone(defaultBindings);
  private held = new Set<string>();
  private pressedQueue = new Set<Action>();
  private lookX = 0;
  private lookY = 0;
  private disposers: (() => void)[] = [];
  private dragLook: boolean;

  constructor(
    private dom: HTMLElement,
    opts: InputOptions = {},
  ) {
    this.contexts = new ContextStack(opts.base ?? 'gameplay');
    this.dragLook = opts.dragLook ?? false;
    const on = <K extends keyof WindowEventMap>(t: K, fn: (e: WindowEventMap[K]) => void) => {
      window.addEventListener(t, fn);
      this.disposers.push(() => window.removeEventListener(t, fn));
    };
    on('keydown', (e) => {
      if (isTextField(e.target)) return;
      const actions = actionsForCode(this.bindings, e.code);
      if (actions.includes('toggleStats')) e.preventDefault();
      if (!e.repeat) for (const a of actions) if (this.contexts.allows(a)) this.pressedQueue.add(a);
      this.held.add(e.code);
    });
    on('keyup', (e) => this.held.delete(e.code));
    // Mouse buttons count as keys "Mouse0" (left), "Mouse2" (right), only while the pointer is captured
    // (the click that captures it does nothing else).
    on('mousedown', (e) => {
      if (!this.pointerLocked) return;
      const code = `Mouse${e.button}`;
      for (const a of actionsForCode(this.bindings, code)) if (this.contexts.allows(a)) this.pressedQueue.add(a);
      this.held.add(code);
    });
    on('mouseup', (e) => this.held.delete(`Mouse${e.button}`));
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
    on('blur', () => this.held.clear());
    on('mousemove', (e) => {
      if ((!this.pointerLocked && !this.dragLook) || !this.contexts.allows('look')) return;
      this.lookX += e.movementX;
      this.lookY += e.movementY;
    });
  }

  get pointerLocked(): boolean {
    return document.pointerLockElement === this.dom;
  }

  requestPointerLock(): void {
    if (!this.pointerLocked) void this.dom.requestPointerLock()?.catch?.(() => {});
  }

  exitPointerLock(): void {
    if (this.pointerLocked) document.exitPointerLock();
  }

  /** Held this frame (and allowed by the current context). */
  down(action: Action): boolean {
    if (!this.contexts.allows(action)) return false;
    return this.bindings[action].some((c) => this.held.has(c));
  }

  /** Pressed since the last call (edge-triggered, consumed on read). */
  pressed(action: Action): boolean {
    if (!this.pressedQueue.has(action)) return false;
    this.pressedQueue.delete(action);
    return true;
  }

  /** Mouse-look delta in radians since the last call (sensitivity and invert applied). */
  consumeLook(): { yaw: number; pitch: number } {
    const s = config.look.sensitivity;
    const out = { yaw: -this.lookX * s, pitch: -this.lookY * s * (config.look.invertY ? -1 : 1) };
    this.lookX = 0;
    this.lookY = 0;
    return out;
  }

  /** Movement intent: x = right, y = forward, each -1..1. */
  moveAxis(): { x: number; y: number } {
    return {
      x: (this.down('moveRight') ? 1 : 0) - (this.down('moveLeft') ? 1 : 0),
      y: (this.down('moveForward') ? 1 : 0) - (this.down('moveBack') ? 1 : 0),
    };
  }

  /** Clear transient state (e.g. on context change). */
  flush(): void {
    this.pressedQueue.clear();
    this.lookX = 0;
    this.lookY = 0;
  }

  dispose(): void {
    this.disposers.forEach((d) => d());
  }
}
