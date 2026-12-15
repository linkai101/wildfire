/**
 * DOM side of input: tracks held actions, edge-triggered presses and mouse
 * look deltas, filtered by the context stack. Systems ask for actions, never
 * raw keys.
 */
import { config } from '../config';
import { RepeatWatch } from './keyRepeat';
import { ContextStack, actionsForCode, defaultBindings, type Action, type Bindings, type InputContext } from './InputContexts';

/** Typing into a form field (the debug panel's search) is not game input. */
function isTextField(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  if (t.isContentEditable || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) return true;
  return t instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'range'].includes(t.type);
}

export interface InputOptions {
  /** Bottom context of the stack (the game starts in gameplay). */
  base?: InputContext;
}

export class Input {
  readonly contexts: ContextStack;
  bindings: Bindings = structuredClone(defaultBindings);
  private held = new Set<string>();
  /** Keys that count for nothing held (`down`, the move axis), though still pressed for their other actions. */
  private muted = new Set<string>();
  private repeats = new RepeatWatch(config.input.repeat);
  /** Actions pressed and not yet read, each with the context generation it was pressed under. */
  private pressedQueue = new Map<Action, number>();
  private lookX = 0;
  private lookY = 0;
  private disposers: (() => void)[] = [];

  constructor(
    private dom: HTMLElement,
    opts: InputOptions = {},
  ) {
    this.contexts = new ContextStack(opts.base ?? 'gameplay');
    // Keys are heard in the capture phase, before anything on the page can stop them.
    const on = <K extends keyof WindowEventMap>(t: K, fn: (e: WindowEventMap[K]) => void, capture = false) => {
      window.addEventListener(t, fn, capture);
      this.disposers.push(() => window.removeEventListener(t, fn, capture));
    };
    // Every key and mouse event says which modifiers are down: one whose keyup was lost is let go of here.
    const sync = (e: KeyboardEvent | MouseEvent) => {
      for (const [on, codes] of [
        [e.shiftKey, ['ShiftLeft', 'ShiftRight']],
        [e.ctrlKey, ['ControlLeft', 'ControlRight']],
        [e.altKey, ['AltLeft', 'AltRight']],
        [e.metaKey, ['MetaLeft', 'MetaRight']],
      ] as const)
        if (!on) for (const c of codes) this.held.delete(c);
    };
    on('keydown', (e) => {
      if (!e.code.startsWith('Shift') && !e.code.startsWith('Control') && !e.code.startsWith('Alt') && !e.code.startsWith('Meta')) sync(e);
      if (isTextField(e.target)) return;
      // A shortcut (Cmd or Ctrl and a key): macOS sends no keyup for the key while Cmd is down, so it is never held.
      if (e.metaKey && !e.code.startsWith('Meta')) return;
      const actions = actionsForCode(this.bindings, e.code);
      if (actions.includes('toggleStats')) e.preventDefault();
      if (!e.repeat) for (const a of actions) if (this.contexts.allows(a)) this.pressedQueue.set(a, this.contexts.generation);
      this.held.add(e.code);
      this.repeats.down(e.code, e.repeat, performance.now() / 1000);
    }, true);
    on('keyup', (e) => {
      this.held.delete(e.code);
      this.repeats.up(e.code);
      sync(e);
      // Letting go of Cmd: macOS sent no keyup for what was pressed with it.
      if (e.code.startsWith('Meta')) this.held.clear();
    }, true);
    // Mouse buttons count as keys "Mouse0" (left), "Mouse2" (right), only while the pointer is captured
    // (the click that captures it does nothing else).
    on('mousedown', (e) => {
      sync(e);
      if (!this.pointerLocked) return;
      const code = `Mouse${e.button}`;
      for (const a of actionsForCode(this.bindings, code)) if (this.contexts.allows(a)) this.pressedQueue.set(a, this.contexts.generation);
      this.held.add(code);
    });
    on('mouseup', (e) => this.held.delete(`Mouse${e.button}`));
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
    // Keys let go of while the page was not listening (another window, a dialog, a context menu) never send keyup.
    on('blur', () => this.held.clear());
    on('focus', () => this.held.clear());
    const hidden = () => document.hidden && this.held.clear();
    document.addEventListener('visibilitychange', hidden);
    this.disposers.push(() => document.removeEventListener('visibilitychange', hidden));
    on('mousemove', (e) => {
      sync(e);
      if (!this.pointerLocked || !this.contexts.allows('look')) return;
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

  /** A key (KeyboardEvent.code) is held, whatever the context. */
  key(code: string): boolean {
    this.expire();
    return this.held.has(code);
  }

  /** The newest key, if its repeats stopped with no keyup: let go of it. */
  private expire(): void {
    const lost = this.repeats.lost(performance.now() / 1000);
    if (lost) this.held.delete(lost);
  }

  /** Forget every key held (when the keys go somewhere else, such as a text field). */
  releaseAll(): void {
    this.held.clear();
  }

  /** Held this frame (and allowed by the current context). */
  down(action: Action): boolean {
    if (!this.contexts.allows(action)) return false;
    this.expire();
    return this.bindings[action].some((c) => this.held.has(c) && !this.muted.has(c));
  }

  /** Keys that hold nothing down for now (the arrows while answers show: they pick, not walk); [] lets them go again. */
  mute(codes: string[]): void {
    if (codes.length === this.muted.size && codes.every((c) => this.muted.has(c))) return;
    this.muted = new Set(codes);
  }

  /** Pressed since the last call (edge-triggered, consumed on read). */
  pressed(action: Action): boolean {
    const gen = this.pressedQueue.get(action);
    if (gen === undefined) return false;
    this.pressedQueue.delete(action);
    // Pressed under another context (an S tapped while walking, read by the fire finder's "step back"): not for this one.
    return gen === this.contexts.generation;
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
